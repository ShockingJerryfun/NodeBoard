"""Isolated two-node fixture. Never use the live collector or the user's calendar."""

import tempfile
import threading
import time
from pathlib import Path

import uvicorn

from app import create_app
from backend.services.bookings import Calendar
from backend.services.inventory import Inventory
from tests.test_booking import config, sample


def run() -> None:
    with tempfile.TemporaryDirectory() as d:
        directory = Path(d)
        conf = config()
        conf["links"] = [{"kind": "RDMA", "from": "a:RDMA-a/1", "to": "b:RDMA-a/1"}]
        pool = Inventory(conf, directory)
        stopped = threading.Event()

        def tick() -> None:
            while not stopped.is_set():
                for node in ("a", "b"):
                    row = sample(int(time.time()))
                    row["gpus"][0].update(used=32768, bridges=["0000:00:01.0"])
                    row["ports"][0].update(
                        interface="eth0",
                        address="192.0.2.1/24",
                        rx=100,
                        tx=60,
                        rxTotal=3000,
                        txTotal=500,
                    )
                    row["disks"][0].update(filesystem="ext4", device="/dev/test")
                    row["load"] = [1, 2, 3]
                    pool.record(node, row)
                stopped.wait(2)

        worker = threading.Thread(target=tick, daemon=True)
        worker.start()
        try:
            uvicorn.run(
                create_app(
                    pool,
                    Calendar(directory / "test.sqlite"),
                    sample=False,
                    initial_password=lambda: "test-only-fixture",
                ),
                host="127.0.0.1",
                port=18529,
                log_level="error",
            )
        finally:
            stopped.set()
            worker.join(3)


if __name__ == "__main__":
    run()
