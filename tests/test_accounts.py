"""Loopback tests for registration, administrative access and live node changes."""

import json
import time
from http.cookiejar import CookieJar
from urllib import error, request

import pytest

from backend.db.database import connection
from backend.services import inventory
from backend.services.bookings import Calendar
from tests.server import fixture_app, serve
from tests.test_booking import inventory as populated
from tests.test_booking import sample


class Browser:
    def __init__(self, port):
        self.root = f"http://127.0.0.1:{port}"
        self.jar = CookieJar()
        self.http = request.build_opener(
            request.ProxyHandler({}), request.HTTPCookieProcessor(self.jar)
        )

    def call(self, path, data=None, expect=200):
        req = request.Request(
            self.root + "/api/v1/" + path,
            None if data is None else json.dumps(data).encode(),
            {"Content-Type": "application/json", "Origin": self.root},
        )
        try:
            response = self.http.open(req, timeout=5)
        except error.HTTPError as exc:
            response = exc
        with response:
            assert response.status == expect
            body = json.load(response)
            assert "staff" not in json.dumps(body) and "password" not in json.dumps(body)
            return body

    def online(self):
        deadline = time.monotonic() + 3
        while time.monotonic() < deadline:
            nodes = self.call("state")["nodes"]
            if all(n["online"] for n in nodes):
                return nodes
            time.sleep(0.025)
        raise AssertionError("worker failed to produce a fresh sample")

    def admin(self):
        return self.call("login", dict(name="Administrator", password="fixture-access"))


@pytest.fixture
def empty(tmp_path):
    inventory_path = tmp_path / "nodes.json"
    pool = inventory.Inventory(
        dict(title="NodeBoard", nodes=[], interval=10), tmp_path, inventory_path
    )
    return pool, Calendar(tmp_path / "schedule.sqlite")


def test_registration_required_and_saved_identity_owns_reservations(tmp_path):
    now = int(time.time())
    pool = populated(tmp_path, now)
    calendar = Calendar(tmp_path / "calendar.sqlite")
    with serve(fixture_app(pool, calendar, sample=False)) as port:
        user = Browser(port)
        for path in ["state", "availability", "reservations", "admin/nodes"]:
            user.call(path, expect=401)
        user.call("login", dict(name="Person", staff=""), 400)
        login = dict(name="Person", staff="T100")
        user.call("login", login)
        assert user.call("session") == {"user": {"name": "Person", "admin": False}}
        user.call("admin/nodes", expect=403)
        user.call("admin/nodes", dict(revision="empty", nodes=[]), 403)
        user.call("profile", dict(name=" ADMINISTRATOR ", staff="T100"), 403)
        user.call("admin/password", dict(current="no", new="no"), 403)
        data = dict(purpose="Verify", start=now + 30, end=now + 400, keys=["a:nv0"])
        user.call("reservations", dict(data, name="Fake", staff="XX"), 400)
        key = user.call("reservations", data)["id"]
        user.call("profile", dict(name="New", staff="T200"))
        user.call("reservations", dict(data, keys=["b:pmu"]))
        rows = user.call("reservations")["bookings"]
        assert {x["name"] for x in rows} == {"New", "Person"} and all(x["mine"] for x in rows)
        with connection(calendar.path) as db:
            assert db.execute("SELECT name,staff FROM bookings ORDER BY id").fetchall() == [
                ("Person", "T100"),
                ("New", "T200"),
            ]
        user.call("logout", {})
        user.call("state", expect=401)
        user.call("login", dict(name="Other", staff="T500"))
        user.call(f"reservations/{key}/release", {}, 403)
        user.call("logout", {})
        user.call("login", dict(name="New", staff="T200"))
        assert all(x["mine"] for x in user.call("reservations")["bookings"])
        user.call(f"reservations/{key}/release", {})
        with connection(tmp_path / "accounts.sqlite", write=True) as db:
            db.execute("UPDATE sessions SET expires=0")
        user.call("state", expect=401)


def test_admin_password_rotation_and_revocation(empty):
    pool, calendar = empty
    with serve(fixture_app(pool, calendar, sample=False)) as port:
        one, two = Browser(port), Browser(port)
        one.call("login", dict(name="administrator", staff="T111"), 401)
        one.call("login", dict(name="Administrator", password="bad"), 401)
        assert one.admin()["user"]["admin"] is True
        two.admin()
        one.call("admin/password", dict(current="bad", new="new-fixture"), 401)
        one.call("admin/password", dict(current="fixture-access", new="new-fixture"))
        two.call("admin/nodes", expect=401)
        one.call("admin/nodes")
    with serve(fixture_app(pool, calendar, sample=False)) as port:
        browser = Browser(port)
        browser.call("login", dict(name="Administrator", password="fixture-access"), 401)
        browser.call("login", dict(name="Administrator", password="new-fixture"))
        assert browser.call("admin/nodes") == dict(nodes=[], revision="empty", serviceCpu=None)


def test_initialize_and_reconfigure_while_sampling(empty, monkeypatch):
    pool, calendar = empty
    targets = []

    def collect(node, interval, worker):
        targets.append(node["alias"])
        row = sample(int(time.time()))
        row["model"] = node["alias"]
        yield row
        worker.cancelled.wait(5)

    monkeypatch.setattr(inventory, "remote_samples", collect)
    with serve(fixture_app(pool, calendar)) as port:
        admin = Browser(port)
        admin.admin()
        env = admin.call("admin/nodes")
        env["nodes"] = [
            dict(name="First", address="192.0.2.1"),
            dict(name="Second", address="192.0.2.2"),
        ]
        settings = admin.call("admin/nodes", env)
        assert inventory.read_config(pool.path) == pool.config
        assert "probe" not in pool.path.read_text()
        admin.call("admin/nodes", env, 409)
        first, second = settings["nodes"]
        current = admin.online()
        assert [n["metrics"]["model"] for n in current] == ["192.0.2.1", "192.0.2.2"]
        assert all(n["online"] for n in current)
        first["name"] = "Renamed"
        settings["nodes"].reverse()
        changed = admin.call("admin/nodes", settings)
        assert [n["id"] for n in changed["nodes"]] == [second["id"], first["id"]]
        assert len(targets) == 2
        prev = pool.workers[first["id"]]
        changed["nodes"][1]["address"] = "192.0.2.3"
        revised = admin.call("admin/nodes", changed)
        assert prev.cancelled.is_set()
        assert admin.online()[1]["metrics"]["model"] == "192.0.2.3"
        now = int(time.time())
        admin.call(
            "reservations",
            dict(keys=[first["id"] + ":nv0"], purpose="Hold", start=now + 1, end=now + 300),
        )
        revision = pool.path.read_bytes()
        admin.call("admin/nodes", dict(revised, nodes=[second]), 409)
        admin.call(
            "admin/nodes",
            dict(revised, nodes=[second, dict(first, address=second["address"])]),
            400,
        )
        admin.call("admin/nodes", dict(revised, nodes=[dict(second, alias="untrusted")]), 400)
        assert pool.path.read_bytes() == revision
        final = admin.call("admin/nodes", dict(revised, nodes=[revised["nodes"][1]]))
        assert final["nodes"][0]["name"] == "Renamed" and second["id"] not in pool.history
        pool.path.write_bytes(pool.path.read_bytes() + b"\n")
        admin.call("admin/nodes", final, 409)


def test_failed_collector_shows_retry_and_can_be_replaced(empty, monkeypatch):
    pool, calendar = empty

    def fail(node, interval, worker):
        raise ConnectionError("No SSH connection")

    monkeypatch.setattr(inventory, "remote_samples", fail)
    with serve(fixture_app(pool, calendar)) as port:
        admin = Browser(port)
        admin.admin()
        settings = admin.call(
            "admin/nodes", dict(revision="empty", nodes=[dict(name="r1", address="192.0.2.7")])
        )
        deadline = time.monotonic() + 3
        while time.monotonic() < deadline:
            node = admin.call("state")["nodes"][0]
            if node["retrying"]:
                assert not node["online"] and node["metrics"] is None
                break
            time.sleep(0.02)
        else:
            raise AssertionError("Unavailable collector never marked for retry")

        def local(*args, **kwargs):
            yield sample(int(time.time()))
            pool.workers[settings["nodes"][0]["id"]].cancelled.wait(3)

        monkeypatch.setattr(inventory, "samples", local)
        settings["nodes"][0].update(source="local", address="")
        admin.call("admin/nodes", settings)
        assert admin.online()[0]["retrying"] is False


def test_ssh_account_and_affinity_settings(empty, monkeypatch):
    pool, calendar = empty
    pool.cpus = {2, 6}
    changes = []
    monkeypatch.setattr(pool, "set_cpu", changes.append)
    with serve(fixture_app(pool, calendar, sample=False)) as port:
        admin = Browser(port)
        admin.admin()
        target = dict(name="Node", address="192.0.2.3", sshUser="metrics", dmiSudo=True)
        payload = dict(nodes=[target], revision="empty", serviceCpu=2)
        for invalid in (
            dict(sshUser="-bad"),
            dict(sshUser="me@box"),
            dict(password="test"),
            dict(sshUser="ab cd"),
        ):
            admin.call("admin/nodes", dict(payload, nodes=[{**target, **invalid}]), 400)
        admin.call("admin/nodes", dict(payload, serviceCpu=3), 400)
        assert not pool.path.exists() and not changes
        result = admin.call("admin/nodes", payload)
        assert result["serviceCpu"] == 2 and changes == [2]
        assert result["nodes"][0]["sshUser"] == "metrics" and pool.config["nodes"][0]["dmiSudo"]
        assert "sshUser" not in json.dumps(admin.call("state"))
        result["nodes"][0].update(sshUser="", dmiSudo=False)
        result = admin.call("admin/nodes", dict(result, serviceCpu=None))
        assert "sshUser" not in pool.config["nodes"][0] and "dmiSudo" not in result["nodes"][0]
        assert changes == [2, None] and "serviceCpu" not in inventory.read_config(pool.path)
        with monkeypatch.context() as m:

            def fail(*args):
                raise OSError("read only")

            m.setattr(inventory.os, "replace", fail)
            admin.call("admin/nodes", dict(result, serviceCpu=6), 503)
        assert changes[-2:] == [6, None] and admin.call("admin/nodes") == result
