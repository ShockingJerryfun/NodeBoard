"""Apply an administrator's node list, preserving the stable IDs used by the calendar."""

import ipaddress
import json
import os
import secrets
import tempfile
import time
from pathlib import Path

from backend.services.bookings import Calendar, RequestError
from backend.services.inventory import Inventory, read_config, revision, valid_user


def environment(pool: Inventory) -> dict:
    with pool.lock:
        return dict(
            revision=pool.revision,
            serviceCpu=pool.config.get("serviceCpu"),
            nodes=[
                {
                    k: node[k]
                    for k in ("id", "name", "address", "source", "sshUser", "dmiSudo")
                    if k in node
                }
                for node in pool.config["nodes"]
            ],
        )


def address(value: str) -> str:
    try:
        ip = ipaddress.ip_address(value)
    except ValueError as error:
        raise RequestError("请输入单个有效的 IPv4 或 IPv6 地址") from error
    if (
        "%" in value
        or ip.is_multicast
        or ip.is_unspecified
        or ip.is_loopback
        or str(ip) == "255.255.255.255"
    ):
        raise RequestError("远端节点需要可连接的单播 IP 地址，本机请选择本机采集")
    return str(ip)


def plan(config: dict, rows: list[dict]) -> tuple[dict, set[str]]:
    old = {n["id"]: n for n in config["nodes"]}
    result = []
    seen, names, addresses = set(), set(), set()
    replaced = set(old)
    local = False
    for row in rows:
        key = row.get("id")
        if key is not None and (key not in old or key in seen):
            raise RequestError("节点标识无效或重复，请重新读取配置", 409)
        previous = old.get(key)
        name = row["name"].strip()
        if not name or not name.isprintable() or name.casefold() in names:
            raise RequestError("请为每台机器填写不同的节点名称")
        source, ip = row["source"], row["address"].strip()
        if source == "feed" and (not previous or previous["source"] != "feed"):
            raise RequestError("转发节点需要先在服务端配置采集源")
        if source == "local":
            if local:
                raise RequestError("每个环境只能选择一台本机")
            local = True
        if not previous or (source, ip) != (previous["source"], previous["address"]):
            if source == "feed":
                raise RequestError("转发节点的地址由采集源管理")
            ip = address(ip) if source == "ssh" or ip not in ("", "本机") else "本机"
            node = dict(id=key or "n_" + secrets.token_hex(6), name=name, address=ip, source=source)
            if previous and "cluster" in previous:
                node["cluster"] = previous["cluster"]
            if source == "local" and previous and previous["source"] == "local":
                node = dict(previous, name=name, address=ip)
                replaced.discard(key)
        else:
            node = dict(previous, name=name)
            replaced.discard(key)
        if source == "ssh" and node.get("alias") == ip:
            node.pop("alias")
        if "sshUser" in row:
            username = row["sshUser"].strip()
            if username and (source != "ssh" or not valid_user(username)):
                raise RequestError("请为远端 SSH 节点填写有效的登录用户名")
            if username:
                node["sshUser"] = username
            else:
                node.pop("sshUser", None)
        if "dmiSudo" in row:
            if row["dmiSudo"]:
                if source == "feed":
                    raise RequestError("转发节点的采集权限由管理机配置")
                node["dmiSudo"] = True
            else:
                node.pop("dmiSudo", None)
        if ip in addresses:
            raise RequestError("节点 IP 地址不能重复")
        seen.add(node["id"])
        names.add(name.casefold())
        addresses.add(ip)
        result.append(node)
    updated = dict(config, nodes=result)
    if "links" in updated:
        updated["links"] = [
            link
            for link in config["links"]
            if all(link[end].split(":", 1)[0] not in replaced for end in ("from", "to"))
        ]
    return updated, replaced


def configure(
    pool: Inventory, calendar: Calendar, version: str, rows: list[dict], **settings: int | None
) -> dict:
    with pool.lock:
        if version != pool.revision:
            raise RequestError("配置已更新，请关闭后重新打开", 409)
        config, replaced = plan(pool.config, rows)
        previous = pool.config.get("serviceCpu")
        requested = settings.get("serviceCpu", previous)
        if requested != previous and requested is not None and requested not in pool.cpus:
            raise RequestError("该逻辑 CPU 不在服务可用范围内，请更换编号或留空自动选择")
        if requested is None:
            config.pop("serviceCpu", None)
        else:
            config["serviceCpu"] = requested
        now = int(time.time())
        if replaced and any(
            key.partition(":")[0] in replaced
            for b in calendar.list_for("", now)
            if not b["released"] and b["end"] > now
            for key in b["keys"]
        ):
            raise RequestError("节点存在未结束的预约，暂时不能移除或切换采集目标", 409)
        path = pool.path
        try:
            with tempfile.NamedTemporaryFile(
                dir=path.parent, prefix=".nodes-", delete=False
            ) as file:
                pending = Path(file.name)
            try:
                pending.write_text(
                    json.dumps(config, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
                )
                validated = read_config(pending)
                next_version = revision(pending)
                if path.is_symlink() or revision(path) != version:
                    raise RequestError("服务器配置已在外部变更，请核对配置并重启服务", 409)
                if requested != previous:
                    try:
                        pool.set_cpu(requested)
                    except OSError as error:
                        raise RequestError("该 CPU 暂时无法绑定，请更换编号", 409) from error
                try:
                    os.replace(pending, path)
                except OSError:
                    if requested != previous:
                        pool.set_cpu(previous if previous in pool.cpus else None)
                    raise
            finally:
                pending.unlink(missing_ok=True)
        except OSError as error:
            raise RequestError("无法保存节点配置，请检查配置目录权限", 503) from error
        except RequestError:
            raise
        except ValueError as error:
            raise RequestError("节点配置无法加载，请检查填写内容") from error
        pool.apply(validated, next_version, replaced)
        return environment(pool)
