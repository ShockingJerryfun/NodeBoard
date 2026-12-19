"""Transactional multi-machine scheduling. Times are UTC seconds, intervals are [start,end)."""

import hashlib
import json
import re
import sqlite3
from pathlib import Path

from backend.db.database import connection, initialize

DAY = 86400


class RequestError(ValueError):
    def __init__(self, detail: str, status: int = 400):
        super().__init__(detail)
        self.status = status


def field(data: dict, key: str, maximum: int) -> str:
    value = data.get(key)
    if (
        not isinstance(value, str)
        or not value.strip()
        or len(value) > maximum
        or not value.isprintable()
    ):
        raise RequestError("请填写有效的姓名、工号和用途")
    return value.strip()


def identity(name: str, staff: str) -> tuple[str, str]:
    fields = dict(name=name, staff=staff)
    name = field(fields, "name", 32)
    staff = field(fields, "staff", 32)
    if not re.fullmatch(r"[a-zA-Z0-9._-]{2,32}", staff):
        raise RequestError("工号需为 2 至 32 位字母、数字、点、横杠或下划线")
    return name, staff


def interval(data: dict, now: int) -> tuple[int, int]:
    start, end = data.get("start"), data.get("end")
    if type(start) is not int or type(end) is not int:
        raise RequestError("请选择起止时间")
    if start >= end:
        raise RequestError("结束时间需晚于开始时间")
    start = max(start, now) if start >= now - 300 else start
    if start < now or start > now + DAY * 90 or end <= start or end > start + 7 * DAY:
        raise RequestError("可预约未来 90 天内的时间段，单次最长 7 天，结束时间需晚于开始时间")
    return start, end


def reservation_interval(data: dict, now: int) -> tuple[int, int]:
    if "durationMinutes" in data:
        minutes = data["durationMinutes"]
        if (
            type(minutes) is not int
            or not 1 <= minutes <= 7 * 24 * 60
            or "start" in data
            or "end" in data
        ):
            raise RequestError("请选择占用时长或结束时间")
        return now, now + minutes * 60
    return interval({"start": data.get("start", now), "end": data.get("end")}, now)


def cpus(spec: str) -> list[int]:
    result = []
    for block in spec.split(","):
        start, _, end = block.partition("-")
        result.extend(range(int(start), int(end or start) + 1))
    return result


def validate_resources(keys: object, nodes: list[dict]) -> list[str]:
    if (
        not isinstance(keys, list)
        or not 1 <= len(keys) <= 128
        or any(not isinstance(r, str) for r in keys)
    ):
        raise RequestError("单次请选择 1 至 128 项资源")
    available = set()
    for node in nodes:
        if not node["online"]:
            continue
        prefix = node["id"] + ":"
        available.update(
            prefix + r["key"] for r in node["metrics"]["resources"] if not r.get("down")
        )
        for group in node["metrics"]["nodes"]:
            available.update(f"{prefix}numa{group['id']}/cpu{cpu}" for cpu in cpus(group["cpus"]))
    if not set(keys) <= available:
        raise RequestError("资源未在线或端口已断开，请刷新后重新选择", 409)
    return sorted(
        {
            key
            for key in keys
            if (key.endswith(":all") or key.partition(":")[0] + ":all" not in keys)
            and not ("/cpu" in key and key.partition("/cpu")[0] in keys)
        }
    )


def intersects(left: list[str], right: list[str]) -> bool:
    left_set, right_set = set(left), set(right)
    if left_set & right_set:
        return True
    for source, target in ((left_set, right_set), (right_set, left_set)):
        for key in source:
            if key.partition(":")[0] + ":all" in target or key.partition("/cpu")[0] in target:
                return True
    return False


def ensure_free(
    db: sqlite3.Connection, keys: list[str], start: int, end: int, ignore: int = 0
) -> None:
    candidates = db.execute(
        "SELECT resources FROM bookings WHERE released IS NULL AND id != ? AND start < ? AND end > ?",
        (ignore, end, start),
    )
    for row in candidates:
        if intersects(keys, json.loads(row[0])):
            raise RequestError("该时段已有预约冲突，请更换资源或调整时间", 409)


class Calendar:
    def __init__(self, path: Path):
        self.path = path
        initialize(path)

    def list_for(self, owner: str, now: int) -> list[dict]:
        with connection(self.path) as db:
            rows = db.execute(
                """SELECT id,owner,name,purpose,resources,start,end,released
                               FROM bookings WHERE end>? AND (released IS NULL OR owner=?)
                               ORDER BY start""",
                (now - 30 * DAY, owner),
            )
            return [
                dict(
                    id=i,
                    mine=secret == owner,
                    name=name,
                    purpose=text,
                    keys=json.loads(keys),
                    start=start,
                    end=end,
                    released=released,
                )
                for i, secret, name, text, keys, start, end, released in rows
            ]

    def update(
        self, data: dict, owner: str, nodes: list[dict], now: int, request_id: str = ""
    ) -> int | list[int]:
        if request_id and not re.fullmatch(r"[A-Za-z0-9._-]{8,96}", request_id):
            raise RequestError("无效的请求编号")
        digest = hashlib.sha256(json.dumps(data, sort_keys=True).encode()).hexdigest()
        with connection(self.path, write=True) as db:
            if request_id:
                prev = db.execute(
                    "SELECT digest,reservation FROM requests WHERE owner=? AND request=?",
                    (owner, request_id),
                ).fetchone()
                if prev:
                    if digest != prev[0]:
                        raise RequestError("同一请求编号对应的内容发生了变化", 409)
                    if data.get("action") == "batch":
                        receipt = db.execute(
                            "SELECT ids FROM batch_receipts WHERE first_id=?", (prev[1],)
                        ).fetchone()
                        return json.loads(receipt[0])
                    return prev[1]
            if data.get("action") == "batch":
                result = apply_batch(db, data, owner, nodes, now)
                key = result[0]
                if request_id:
                    db.execute("INSERT INTO batch_receipts VALUES(?,?)", (key, json.dumps(result)))
            else:
                result = key = apply_request(db, data, owner, nodes, now)
            if request_id:
                db.execute(
                    "INSERT INTO requests VALUES(?,?,?,?)",
                    (owner, request_id, digest, key),
                )
            return result


def apply_batch(
    db: sqlite3.Connection, data: dict, owner: str, nodes: list[dict], now: int
) -> list[int]:
    """Each insert sees earlier slots. A conflict rolls back the entire transaction."""
    slots = data.get("slots")
    if not isinstance(slots, list) or not 1 <= len(slots) <= 64:
        raise RequestError("一次可提交 1 至 64 个时段")
    ids = []
    common = {k: data[k] for k in ("name", "staff", "purpose")}
    for index, slot in enumerate(slots, 1):
        if not isinstance(slot, dict) or set(slot) != {"keys", "start", "end"}:
            raise RequestError(f"第 {index} 段需要选择资源和起止时间")
        try:
            ids.append(apply_request(db, dict(common, action="create", **slot), owner, nodes, now))
        except RequestError as exc:
            raise RequestError(f"第 {index} 段 · {exc}，整单未提交", exc.status) from exc
    return ids


def apply_request(
    db: sqlite3.Connection, data: dict, owner: str, nodes: list[dict], now: int
) -> int:
    action = data.get("action")
    if action == "create":
        name, staff = data.get("name"), data.get("staff")
        if name != "Administrator" or staff != "":
            name, staff = identity(name, staff)
        text = field(data, "purpose", 80)
        keys = validate_resources(data.get("keys"), nodes)
        start, end = reservation_interval(data, now)
        ensure_free(db, keys, start, end)
        result = db.execute(
            """INSERT INTO bookings(owner,name,staff,purpose,resources,start,end)
                             VALUES (?,?,?,?,?,?,?)""",
            (owner, name, staff, text, json.dumps(keys), start, end),
        )
        return result.lastrowid
    if action not in ("release", "extend") or type(data.get("id")) is not int:
        raise RequestError("无效操作")
    key = data["id"]
    row = db.execute(
        """SELECT resources,start,end FROM bookings
                     WHERE id=? AND owner=? AND released IS NULL AND end>?""",
        (key, owner, now),
    ).fetchone()
    if not row:
        raise RequestError("预约已结束或不属于当前客户端", 403)
    if action == "release":
        db.execute("UPDATE bookings SET released=? WHERE id=?", (now, key))
        return key
    keys = validate_resources(json.loads(row[0]), nodes)
    new_end = row[2] + 3600
    if new_end > row[1] + 7 * DAY:
        raise RequestError("延长后总时长超过 7 天")
    ensure_free(db, keys, row[2], new_end, key)
    db.execute("UPDATE bookings SET end=? WHERE id=?", (new_end, key))
    return key
