"""Immediate and multi-period reservations use the same calendar and identity."""

import time

import pytest

from backend.services.bookings import Calendar, RequestError
from tests.server import fixture_app, serve
from tests.test_accounts import Browser
from tests.test_booking import NOW, form, inventory


def slot(resource, start=0, end=1800):
    return dict(keys=[resource], start=NOW + start, end=NOW + end)


def batch(*slots):
    return dict(action="batch", name="Test", staff="T001", purpose="Test", slots=list(slots))


def test_quick_server_time_and_retry(tmp_path):
    cal = Calendar(tmp_path / "test.sqlite")
    nodes = inventory(tmp_path, NOW).view(NOW)
    quick = {k: v for k, v in form(["a:nv0"]).items() if k not in ("start", "end")}
    for invalid in (
        dict(durationMinutes=1.5),
        dict(durationMinutes=True),
        dict(durationMinutes=0),
        dict(durationMinutes=10081),
        dict(durationMinutes=1, end=NOW + 300),
        dict(durationMinutes=1, start=NOW),
        {},
    ):
        with pytest.raises(RequestError):
            cal.update({**quick, **invalid}, "owner", nodes, NOW)
    immediate = dict(quick, durationMinutes=120)
    key = cal.update(immediate, "owner", nodes, NOW, "instant-1")
    assert key == cal.update(immediate, "owner", nodes, NOW + 45, "instant-1")
    cal.update(dict(quick, keys=["b:nv0"], end=NOW + 1000), "owner", nodes, NOW + 2)
    rows = cal.list_for("owner", NOW)
    assert [(r["start"], r["end"]) for r in rows] == [(NOW, NOW + 7200), (NOW + 2, NOW + 1000)]


def test_batch_rollback_for_internal_or_existing_conflicts(tmp_path):
    cal = Calendar(tmp_path / "test.sqlite")
    nodes = inventory(tmp_path, NOW).view(NOW)
    cal.update(form(["b:all"]), "peer", nodes, NOW)
    for second in (
        slot("a:numa0/cpu2"),
        slot("b:nv0"),
        slot("a:RDMA-b/1"),
        slot("a:pmu", 500, 500),
    ):
        with pytest.raises(RequestError, match="第 2 段"):
            cal.update(batch(slot("a:numa0"), second), "owner", nodes, NOW, "batch-failed")
        assert len(cal.list_for("owner", NOW)) == 1
    for invalid in ([], [slot("a:nv0")] * 65):
        with pytest.raises(RequestError, match="64"):
            cal.update(batch(*invalid), "owner", nodes, NOW)


def test_batch_adjacent_and_replay_after_restart(tmp_path):
    path = tmp_path / "test.sqlite"
    cal = Calendar(path)
    nodes = inventory(tmp_path, NOW).view(NOW)
    command = batch(slot("a:all"), slot("b:nv0"), slot("a:nv0", 1800, 2000))
    ids = cal.update(command, "owner", nodes, NOW, "batch-01")
    assert len(set(ids)) == 3
    cal = Calendar(path)
    assert cal.update(command, "owner", [], NOW + 60, "batch-01") == ids
    with pytest.raises(RequestError, match="请求编号"):
        cal.update(batch(slot("b:pmu")), "owner", nodes, NOW + 60, "batch-01")
    cal.update(dict(action="release", id=ids[1]), "owner", nodes, NOW + 60)
    cal.update(dict(action="extend", id=ids[2]), "owner", nodes, NOW + 60)
    remaining = cal.list_for("peer", NOW + 60)
    assert [r["id"] for r in remaining] == [ids[0], ids[2]]
    assert remaining[1]["end"] == NOW + 5600


def test_batch_http_authenticated_shared_owner(tmp_path):
    now = int(time.time())
    pool = inventory(tmp_path, now)
    with serve(fixture_app(pool, Calendar(tmp_path / "test.sqlite"), sample=False)) as port:
        client = Browser(port)
        data = dict(
            purpose="排期",
            slots=[
                dict(keys=["a:nv0", "b:pmu"], start=now + 10, end=now + 90),
                dict(keys=["b:pmu"], start=now + 90, end=now + 110),
            ],
        )
        client.call("reservations/batch", data, 401)
        client.call("login", dict(name="测试", staff="T001"))
        client.call("reservations/batch", dict(data, slots=[]), 400)
        client.call("reservations/batch", dict(data, name="替换"), 400)
        receipt = client.call("reservations/batch", data)
        rows = client.call("reservations")["bookings"]
        assert len(rows) == 2 and all(r["mine"] and r["name"] == "测试" for r in rows)
        assert [r["id"] for r in rows] == receipt["ids"]
        client.call("reservations", dict(purpose="冲突", keys=["a:nv0"], durationMinutes=60), 409)
