"""Device-bound identities and expiring, server-side login sessions."""

import hashlib
import hmac
import secrets
import sqlite3
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from backend.db.database import connection
from backend.services.bookings import RequestError, identity

ADMIN = "Administrator"
SESSION_SECONDS = 12 * 3600


def password_hash(value: str, salt: bytes) -> bytes:
    return hashlib.pbkdf2_hmac("sha256", value.encode(), salt, 600_000)


def fingerprint(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


@dataclass(frozen=True)
class User:
    owner: str
    name: str
    staff: str

    @property
    def admin(self) -> bool:
        return self.name == ADMIN

    def public(self) -> dict:
        return {"name": self.name, "admin": self.admin}


class Accounts:
    def __init__(self, path: Path, initial_password: Callable[[], str]):
        self.path = path
        self.lock = threading.Lock()
        self.failures = 0
        self.cooldown = 0.0
        with connection(path, write=True) as db:
            db.execute("""CREATE TABLE IF NOT EXISTS administrator (
                id INTEGER PRIMARY KEY CHECK(id=1), salt BLOB NOT NULL, digest BLOB NOT NULL)""")
            if db.execute("SELECT 1 FROM administrator WHERE id=1").fetchone() is None:
                password = initial_password()
                if not 8 <= len(password) <= 128 or not password.strip():
                    raise ValueError("管理员初始密码需要 8 至 128 位字符")
                salt = secrets.token_bytes(16)
                db.execute(
                    "INSERT INTO administrator VALUES(1,?,?)", (salt, password_hash(password, salt))
                )
            db.execute("""CREATE TABLE IF NOT EXISTS profiles (
                owner TEXT PRIMARY KEY, device TEXT NOT NULL, name TEXT NOT NULL,
                staff TEXT NOT NULL, UNIQUE(device,name,staff))""")
            db.execute("""CREATE TABLE IF NOT EXISTS sessions (
                device TEXT PRIMARY KEY, token TEXT UNIQUE NOT NULL,
                owner TEXT NOT NULL, expires INTEGER NOT NULL)""")

    def lookup(self, token: str) -> User | None:
        if not token:
            return None
        with connection(self.path) as db:
            row = db.execute(
                """SELECT p.owner,p.name,p.staff FROM profiles p JOIN sessions s USING(owner)
                WHERE s.token=? AND s.expires>?""",
                (fingerprint(token), int(time.time())),
            ).fetchone()
        return User(*row) if row else None

    def verify(self, password: str) -> None:
        if self.cooldown > time.monotonic():
            raise RequestError("尝试次数过多，请稍后再试", 429)
        with connection(self.path) as db:
            salt, digest = db.execute("SELECT salt,digest FROM administrator WHERE id=1").fetchone()
        if not password or not hmac.compare_digest(password_hash(password, salt), digest):
            self.failures += 1
            if self.failures >= 5:
                self.cooldown = time.monotonic() + 30
                self.failures = 0
            raise RequestError("管理员密码错误", 401)
        self.failures = 0

    def login(self, device: str, name: str, staff: str, password: str) -> tuple[User, str]:
        admin = name.strip().casefold() == ADMIN.casefold()
        if not admin:
            name, staff = identity(name, staff)
        with self.lock:
            if admin:
                self.verify(password)
                name, staff = ADMIN, ""
            with connection(self.path, write=True) as db:
                row = db.execute(
                    "SELECT owner FROM profiles WHERE device=? AND name=? AND staff=?",
                    (device, name, staff),
                ).fetchone()
                if row:
                    owner = row[0]
                else:
                    # Keep the initial personal profile's existing calendar ownership.
                    claimed = db.execute(
                        "SELECT 1 FROM profiles WHERE owner=?", (device,)
                    ).fetchone()
                    owner = secrets.token_hex(32) if admin or claimed else device
                    db.execute("INSERT INTO profiles VALUES(?,?,?,?)", (owner, device, name, staff))
                token = secrets.token_hex(32)
                now = int(time.time())
                db.execute("DELETE FROM sessions WHERE expires<=? OR device=?", (now, device))
                db.execute(
                    "INSERT INTO sessions VALUES(?,?,?,?)",
                    (device, fingerprint(token), owner, now + SESSION_SECONDS),
                )
        return User(owner, name, staff), token

    def edit(self, user: User, name: str, staff: str) -> User:
        if user.admin or name.strip().casefold() == ADMIN.casefold():
            raise RequestError("Administrator 为管理员专用，请退出后使用密码登录", 403)
        name, staff = identity(name, staff or user.staff)
        try:
            with connection(self.path, write=True) as db:
                db.execute(
                    "UPDATE profiles SET name=?,staff=? WHERE owner=?", (name, staff, user.owner)
                )
        except sqlite3.IntegrityError as exc:
            raise RequestError("该身份已在本机登记，请退出后重新登录", 409) from exc
        return User(user.owner, name, staff)

    def change_password(self, current: str, new: str, token: str) -> None:
        if not 8 <= len(new) <= 128 or not new.strip() or new == current:
            raise RequestError("请使用与原密码不同的 8 至 128 位新密码")
        with self.lock:
            self.verify(current)
            salt = secrets.token_bytes(16)
            digest = password_hash(new, salt)
            with connection(self.path, write=True) as db:
                db.execute("UPDATE administrator SET salt=?,digest=? WHERE id=1", (salt, digest))
                db.execute(
                    """DELETE FROM sessions WHERE token<>? AND owner IN
                    (SELECT owner FROM profiles WHERE name=?)""",
                    (fingerprint(token), ADMIN),
                )

    def logout(self, token: str) -> None:
        with connection(self.path, write=True) as db:
            db.execute("DELETE FROM sessions WHERE token=?", (fingerprint(token),))
