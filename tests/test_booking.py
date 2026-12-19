"""Calendar behavior and real HTTP client tests, isolated from any deployed data."""

import http.client
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from backend.probe import metax_devices
from backend.services.availability import available
from backend.services.bookings import Calendar, RequestError
from backend.services.inventory import Inventory
from tests.server import fixture_app, serve

NOW = 1800000000
CLIENT = Path(__file__).parents[1] / "skills/nodeboard/scripts/nodeboard.py"


def config() -> dict:
    return dict(
        title="Test",
        interval=10,
        nodes=[
            dict(id=key, name="Node-" + key, address="local-" + key, source="feed")
            for key in ("a", "b")
        ],
    )


def sample(at: int) -> dict:
    return dict(
        stamp=at,
        model="test",
        system="test",
        kernel="test",
        uptime=3000,
        cpu=4.3,
        cores=8,
        total=4096,
        used=1024,
        disks=[dict(path="/", total=8192, used=4096, free=4096)],
        rx=200,
        tx=100,
        alerts=[],
        nodes=[dict(id=0, cpus="0-3,6", socket=0), dict(id=1, cpus="4-5,7", socket=1)],
        ports=[
            dict(kind="RDMA", name="a/1", state="ACTIVE", numa=0),
            dict(kind="RDMA", name="b/1", state="DOWN", numa=0),
        ],
        gpus=[
            dict(
                key="nv0",
                name="test GPU",
                bus="0000:00:00.0",
                index=0,
                numa=0,
                load=0,
                used=0,
                total=40960,
                power=None,
                temp=42,
            )
        ],
    )


def inventory(folder: Path, at: int) -> Inventory:
    pool = Inventory(config(), folder)
    for key in ("a", "b"):
        pool.record(key, sample(at))
    return pool


def form(keys: list[str], start: int = NOW, end: int = NOW + 1800) -> dict:
    return dict(
        action="create",
        name="Test",
        staff="T001",
        purpose="Verify",
        keys=keys,
        start=start,
        end=end,
    )


class CalendarTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.calendar = Calendar(self.root / "test.db")
        self.pool = inventory(self.root, NOW)
        self.nodes = self.pool.view(NOW)

    def update(self, data: dict, owner: str = "owner", request_id: str = "") -> int:
        return self.calendar.update(data, owner, self.nodes, NOW, request_id)

    def test_only_one_simultaneous_client_can_get_a_card(self):
        barrier = threading.Barrier(10)

        def claim(number: int) -> int:
            barrier.wait(timeout=4)
            try:
                self.update(form(["a:nv0", "b:pmu"]), str(number))
            except RequestError as error:
                return error.status
            return 200

        with ThreadPoolExecutor(max_workers=10) as pool:
            result = list(pool.map(claim, range(10)))
        self.assertEqual(result.count(200), 1)
        self.assertEqual(result.count(409), 9)
        self.assertEqual(len(self.calendar.list_for("observer", NOW)), 1)

    def test_overlap_boundaries_and_atomic_multi_host(self):
        self.update(form(["b:all"]))
        with self.assertRaises(RequestError):
            self.update(form(["a:nv0", "b:numa0"]))
        self.update(form(["a:nv0"]))
        self.update(form(["b:nv0"], NOW + 1800, NOW + 3600))
        with self.assertRaises(RequestError):
            self.update(form(["a:all"]))
        self.assertEqual(len(self.calendar.list_for("owner", NOW)), 3)

    def test_cpu_group_and_individual_core_exclusion(self):
        self.update(form(["b:numa0/cpu6", "b:numa0/cpu0"]))
        self.update(form(["b:numa0/cpu1"]))
        with self.assertRaises(RequestError):
            self.update(form(["b:numa0"]))
        with self.assertRaises(RequestError):
            self.update(form(["b:numa0/cpu4"]))
        state = dict(at=NOW, nodes=self.nodes, bookings=self.calendar.list_for("test", NOW))
        result = available(state, f"start={NOW}&end={NOW + 10}")
        group = next(r for r in result["resources"] if r["key"] == "b:numa0")
        self.assertEqual(group["freeCpus"], [2, 3])
        self.assertFalse(group["bookable"])
        self.update(form(["b:numa1"]))
        with self.assertRaises(RequestError):
            self.update(form(["b:numa1/cpu5"]))

    def test_retry_ownership_and_persistence(self):
        booking = form(["a:pmu"])
        key = self.update(booking, request_id="sample-01")
        self.assertEqual(key, self.update(booking, request_id="sample-01"))
        with self.assertRaises(RequestError):
            self.update(form(["a:all"]), request_id="sample-01")
        extend = dict(action="extend", id=key)
        self.update(extend, request_id="sample-02")
        self.update(extend, request_id="sample-02")
        reloaded = Calendar(self.root / "test.db")
        row = reloaded.list_for("other", NOW)[0]
        self.assertFalse(row["mine"])
        self.assertNotIn("staff", row)
        self.assertNotIn("owner", row)
        self.assertEqual(row["end"], NOW + 5400)
        with self.assertRaises(RequestError) as result:
            self.update(dict(action="release", id=key), "other")
        self.assertEqual(result.exception.status, 403)
        self.update(dict(action="release", id=key))
        self.assertEqual(reloaded.list_for("other", NOW), [])
        self.update(booking, "other")

    def test_conflicting_extension_and_invalid_times(self):
        key = self.update(form(["a:pmu"]))
        self.update(form(["a:all"], NOW + 2000, NOW + 6000))
        with self.assertRaises(RequestError):
            self.update(dict(action="extend", id=key))
        for start, end in [
            (NOW - 600, NOW + 100),
            (NOW, NOW),
            (NOW, NOW + 604801),
            (NOW + 91 * 86400, NOW + 92 * 86400),
        ]:
            with self.assertRaises(RequestError):
                self.update(form(["b:pmu"], start, end))

    def test_offline_down_port_stale_and_recovered_feed(self):
        for keys in [["a:RDMA-b/1"], ["a:missing"], ["b:pmu", "a:numa5"]]:
            with self.assertRaises(RequestError):
                self.update(form(keys))
        self.nodes = self.pool.view(NOW + 36)
        self.assertFalse(self.nodes[0]["online"])
        with self.assertRaises(RequestError):
            self.update(form(["a:all"]))
        self.pool.record("a", sample(NOW + 50))
        self.nodes = self.pool.view(NOW + 50)
        self.assertTrue(self.nodes[0]["online"])
        self.assertEqual(len(self.nodes[0]["history"]), 1)
        self.update(form(["a:RDMA-a/1"]))

    def test_mx_smi_sample(self):
        table = """| 0     MetaX C500 | 0           N/A | 0000:21:00.0        | 0%          Disabled |
| 50W / 350W       | 54C         N/A | 860/65536 MiB       | Available            |
| 1     MetaX C500 | 1           Off | 0000:26:00.0        | 22%         Disabled |
| 46W / 350W       | 48C          P0 | 860/65536 MiB       | Available            |"""
        result = metax_devices(table)
        self.assertEqual([g["key"] for g in result], ["mx0", "mx1"])
        self.assertEqual(
            (result[1]["temp"], result[1]["load"], result[1]["total"]), (48, 22, 65536)
        )


class ApiTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.now = int(time.time())
        api = fixture_app(inventory(self.root, self.now), Calendar(self.root / "db"), sample=False)
        self.port = self.enterContext(serve(api))

    def cli(self, *args: str, data: dict | None = None, owner: str = "a") -> dict:
        command = [sys.executable, "-B", str(CLIENT), "--port", str(self.port), *args]
        result = subprocess.run(
            command,
            env={**os.environ, "NODEBOARD_STATE": str(self.root / owner)},
            capture_output=True,
            text=True,
            timeout=10,
            input=json.dumps(data),
            check=False,
        )
        reply = json.loads(result.stdout)
        self.assertEqual(result.returncode, 0 if reply["status"] == 200 else 1)
        return reply

    def test_agent_immediate_and_batch(self):
        self.cli("login", data={"name": "Test", "staff": "T001"})
        quick = self.cli(
            "apply",
            "--request-id",
            "instant-test",
            data=dict(purpose="Test", keys=["b:pmu"], durationMinutes=30),
        )
        slots = [
            dict(
                keys=["a:nv0"],
                start=time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(self.now + 60)),
                end=self.now + 300,
            ),
            dict(keys=["b:nv0"], start=self.now + 60, end=self.now + 90),
        ]
        data = dict(purpose="Test", slots=slots)
        batch = self.cli("apply", "--request-id", "periods-test", data=data)
        self.assertEqual(
            batch["ids"], self.cli("apply", "--request-id", "periods-test", data=data)["ids"]
        )
        entries = self.cli("list", "--mine")["bookings"]
        self.assertEqual({e["id"] for e in entries}, {quick["id"], *batch["ids"]})
        self.assertEqual(entries[1]["start"], self.now + 60)

    def test_agent_full_cycle_and_duplicate(self):
        data = form(["a:nv0", "b:nv0"], self.now + 60, self.now + 3660)
        for k in ("action", "name", "staff"):
            data.pop(k)
        self.assertEqual(self.cli("status")["status"], 401)
        for key in ("a", "b"):
            result = self.cli("login", data={"name": "Test", "staff": "T001"}, owner=key)
            self.assertEqual(result["status"], 200)
            self.assertNotIn("staff", result["user"])
        self.assertEqual(self.cli("status")["status"], 200)
        args = ("apply", "--request-id", "reservation-test")
        first = self.cli(*args, data=data)
        self.assertEqual(first["id"], self.cli(*args, data=data)["id"])
        self.assertEqual(self.cli(*args, data=data, owner="b")["status"], 409)
        availability = self.cli(
            "availability", "--start", str(self.now + 70), "--end", str(self.now + 90)
        )
        self.assertEqual(availability["bookings"][0]["id"], first["id"])
        key = str(first["id"])
        self.assertEqual(self.cli("extend", key, "--request-id", "extension-test")["status"], 200)
        booking = self.cli("list", "--mine")["bookings"][0]
        self.assertEqual(booking["end"], data["end"] + 3600)
        release = ("release", key, "--request-id", "release-1")
        self.assertEqual(self.cli(*release, owner="b")["status"], 403)
        self.assertEqual(self.cli(*release)["status"], 200)
        self.assertEqual(self.cli("list", owner="b")["bookings"], [])
        self.assertIsNotNone(self.cli("list", "--mine")["bookings"][0]["released"])

        self.assertEqual(self.cli("logout")["status"], 200)
        self.assertEqual(self.cli("status")["status"], 401)

    def test_web_cookie_origin_and_agent_conflict(self):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        self.addCleanup(conn.close)
        headers = {"Origin": f"http://127.0.0.1:{self.port}", "Content-Type": "application/json"}
        account = {"name": "Test", "staff": "T001"}
        self.assertEqual(self.cli("login", data=account)["status"], 200)
        conn.request("POST", "/api/v1/login", json.dumps(account), headers)
        result = conn.getresponse()
        cookie = result.getheader("Set-Cookie").split(";")[0]
        result.read()
        fields = form(["a:nv0", "b:pmu"], self.now + 5, self.now + 1800)
        for k in ("action", "name", "staff"):
            fields.pop(k)
        content = json.dumps(fields)
        url = "/api/v1/reservations"
        headers = {
            "Content-Type": "application/json",
            "Cookie": cookie,
            "Origin": "http://another.invalid",
        }
        conn.request("POST", url, content, headers)
        response = conn.getresponse()
        response.read()
        self.assertEqual(response.status, 403)
        headers["Origin"] = f"http://127.0.0.1:{self.port}"
        conn.request("POST", url, content, headers)
        response = conn.getresponse()
        response.read()
        self.assertEqual(response.status, 200)
        self.assertEqual(
            self.cli("apply", "--request-id", "conflict-test", data=fields)["status"],
            409,
        )
        conn.request("GET", "/api/v1/state", headers={"Host": "another.invalid"})
        response = conn.getresponse()
        response.read()
        self.assertEqual(response.status, 403)
        conn.request("GET", "/api/v1/openapi.json")
        self.assertEqual(json.load(conn.getresponse())["openapi"], "3.1.0")
