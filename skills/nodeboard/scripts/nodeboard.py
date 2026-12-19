"""Local NodeBoard v1 client. JSON input/output, no shell or third-party packages."""

import argparse
import http.client
import json
import os
import re
import secrets
import sys
import tempfile
from datetime import datetime
from http.cookies import SimpleCookie
from pathlib import Path
from urllib.parse import urlencode


def seconds(value: object) -> int:
    if type(value) is int:
        return value
    if not isinstance(value, str):
        raise ValueError("时间需为 Unix 秒或含时区的 ISO 8601")
    if re.fullmatch(r"\d{9,11}", value):
        return int(value)
    date = datetime.fromisoformat(value)
    if date.tzinfo is None:
        raise ValueError("请写明时区，例如 +08:00")
    return int(date.timestamp())


def client_dir() -> Path:
    return Path(os.environ.get("NODEBOARD_STATE", Path.home() / ".local/state/nodeboard"))


def marker(port: int, create: bool, kind: str = "client") -> str:
    home = client_dir()
    path = home / f"{kind}-{port}"
    if create and not path.exists():
        home.mkdir(mode=0o700, parents=True, exist_ok=True)
        try:
            fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        except FileExistsError:
            # Another client has just initialized the same local identity.
            fd = None
        if fd is not None:
            with os.fdopen(fd, "w", encoding="ascii") as out:
                out.write(secrets.token_hex(32))
    if not path.exists():
        return ""
    if path.is_symlink() or (os.name == "posix" and path.stat().st_mode & 0o077):
        raise ValueError("请检查本机客户端标识文件的权限")
    identifier = path.read_text(encoding="ascii")
    if not re.fullmatch("[a-f0-9]{64}", identifier):
        raise ValueError("本机客户端标识不可用")
    return identifier


def update_session(port: int, response: http.client.HTTPResponse, login: bool) -> None:
    home = client_dir()
    path = home / f"session-{port}"
    if not login:
        path.unlink(missing_ok=True)
        return
    cookies = SimpleCookie()
    for name, value in response.getheaders():
        if name.lower() == "set-cookie":
            cookies.load(value)
    token = cookies.get("nb_session")
    if token is None or not re.fullmatch("[a-f0-9]{64}", token.value):
        raise ValueError("登录回执缺少会话")
    with tempfile.NamedTemporaryFile(dir=home, delete=False) as pending:
        pending.write(token.value.encode("ascii"))
    os.replace(pending.name, path)


def request(
    port: int, path: str, data: dict | None = None, request_id: str = ""
) -> tuple[int, dict]:
    write = data is not None
    client = marker(port, path == "login")
    session = marker(port, False, "session")
    headers = {"X-NodeBoard-Client": "agent", "Accept": "application/json"}
    if client:
        headers["Cookie"] = "nb_owner=" + client
        if session:
            headers["Cookie"] += "; nb_session=" + session
    if write:
        if not re.fullmatch(r"[A-Za-z0-9._-]{8,96}", request_id):
            raise ValueError("请求编号使用 8 至 96 位数字、字母、点、下划线或横线")
        headers["Content-Type"] = "application/json"
        headers["Idempotency-Key"] = request_id
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=8)
    try:
        connection.request(
            "POST" if write else "GET",
            "/api/v1/" + path,
            json.dumps(data).encode() if write else None,
            headers,
        )
        response = connection.getresponse()
        result = json.loads(response.read())
        if not isinstance(result, dict):
            raise ValueError("接口响应格式异常")
        if response.status == 200 and path in {"login", "logout"}:
            update_session(port, response, path == "login")
        return response.status, result
    finally:
        connection.close()


def execute(args: argparse.Namespace) -> tuple[int, dict]:
    if args.command in {"login", "logout"}:
        payload = json.load(sys.stdin) if args.command == "login" else {}
        if not isinstance(payload, dict):
            raise ValueError("请通过标准输入提供登录信息")
        return request(args.port, args.command, payload, secrets.token_hex(16))
    if args.command == "status":
        status, result = request(args.port, "state")
        if status == 200 and not args.details:
            for node in result["nodes"]:
                node.pop("history", None)
        return status, result
    if args.command == "availability":
        query = urlencode({"start": seconds(args.start), "end": seconds(args.end)})
        return request(args.port, "availability?" + query)
    if args.command == "list":
        status, result = request(args.port, "reservations")
        if args.mine and status == 200:
            result["bookings"] = [b for b in result["bookings"] if b["mine"]]
        return status, result
    if args.command == "apply":
        body = json.load(sys.stdin)
        if not isinstance(body, dict):
            raise ValueError("请用标准输入提供申请单 JSON 对象")
        batch = "slots" in body
        slots = body["slots"] if batch else [body]
        if not isinstance(slots, list) or not all(isinstance(item, dict) for item in slots):
            raise ValueError("请提供预约时段列表")
        for slot in slots:
            for name in ("start", "end"):
                if name in slot:
                    slot[name] = seconds(slot[name])
        path = "reservations/batch" if batch else "reservations"
        return request(args.port, path, body, args.request_id)
    return request(args.port, f"reservations/{args.id}/{args.command}", {}, args.request_id)


def main() -> int:
    parser = argparse.ArgumentParser(description="NodeBoard 资源与预约")
    parser.add_argument("--port", type=int, default=18520)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("login")
    commands.add_parser("logout")
    commands.add_parser("status").add_argument("--details", action="store_true")
    query = commands.add_parser("availability")
    for option in ("--start", "--end"):
        query.add_argument(option, required=True)
    commands.add_parser("list").add_argument("--mine", action="store_true")
    for name in ("apply", "extend", "release"):
        command = commands.add_parser(name)
        command.add_argument("--request-id", required=True)
        if name != "apply":
            command.add_argument("id", type=int)
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error("Invalid local port")
    try:
        code, response = execute(args)
    except (OSError, http.client.HTTPException):
        code, response = (
            0,
            {"error": "连接或本地文件异常，写入结果待确认。请先查预约记录。"},
        )
    except (ValueError, KeyError, OverflowError):
        code, response = (
            0,
            {"error": "请检查请求、时间及时区、客户端标识或接口返回格式"},
        )
    success = 200 <= code < 300
    sys.stdout.write(json.dumps({"status": code, **response}, ensure_ascii=False) + "\n")
    return 0 if success else 1


if __name__ == "__main__":
    raise SystemExit(main())
