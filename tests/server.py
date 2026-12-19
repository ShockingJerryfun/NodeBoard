"""Serve real loopback HTTP for browser and CLI integration tests."""

import socket
import threading
import time
from collections.abc import Iterator
from contextlib import contextmanager

import uvicorn
from fastapi import FastAPI

from app import create_app
from backend.services.bookings import Calendar
from backend.services.inventory import Inventory


def fixture_app(pool: Inventory, calendar: Calendar, *, sample: bool = True) -> FastAPI:
    return create_app(pool, calendar, sample=sample, initial_password=lambda: "fixture-access")


@contextmanager
def serve(app: FastAPI) -> Iterator[int]:
    server = uvicorn.Server(uvicorn.Config(app, log_level="error", proxy_headers=False))
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        thread = threading.Thread(target=server.run, kwargs={"sockets": [listener]}, daemon=True)
        thread.start()
        try:
            deadline = time.monotonic() + 5
            while not server.started:
                if not thread.is_alive() or time.monotonic() > deadline:
                    raise RuntimeError("could not start test server")
                time.sleep(0.01)
            yield listener.getsockname()[1]
        finally:
            server.should_exit = True
            thread.join(timeout=5)
