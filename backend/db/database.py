"""SQLite persistence for one application server and concurrent API clients."""

import sqlite3
from collections.abc import Iterator
from contextlib import closing, contextmanager
from pathlib import Path


def initialize(path: Path) -> None:
    with closing(sqlite3.connect(path)) as db, db:
        db.execute("""CREATE TABLE IF NOT EXISTS bookings (
                id INTEGER PRIMARY KEY, owner TEXT NOT NULL, name TEXT NOT NULL,
                staff TEXT NOT NULL, purpose TEXT NOT NULL, resources TEXT NOT NULL,
                start INTEGER NOT NULL, end INTEGER NOT NULL, released INTEGER)""")
        db.execute("CREATE INDEX IF NOT EXISTS by_end ON bookings(end)")

        db.execute("""CREATE TABLE IF NOT EXISTS requests (
                owner TEXT, request TEXT, digest TEXT NOT NULL, reservation INTEGER NOT NULL,
                PRIMARY KEY(owner, request))""")
        db.execute("""CREATE TABLE IF NOT EXISTS batch_receipts (
                first_id INTEGER PRIMARY KEY, ids TEXT NOT NULL)""")


@contextmanager
def connection(path: Path, *, write: bool = False) -> Iterator[sqlite3.Connection]:
    with closing(sqlite3.connect(path, timeout=5)) as db, db:
        if write:
            db.execute("BEGIN IMMEDIATE")
        yield db
