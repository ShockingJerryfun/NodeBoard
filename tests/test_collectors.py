"""Exercise NodeBoard's configured SSH inputs without opening connections."""

import json
import subprocess
from pathlib import Path
from unittest.mock import MagicMock

import pytest

from backend import probe
from backend.services.inventory import Inventory, read_config, remote_samples


def test_node_addresses_and_ssh_stream(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    config = tmp_path / "nodes.json"
    config.write_text(
        json.dumps(
            {
                "nodes": [
                    {"id": "slot_a", "address": "192.0.2.42"},
                    {"id": "slot_b", "address": "2001:db8::9", "sshUser": "metrics"},
                    {"id": "slot_c", "alias": "node-c", "probe": "/opt/node board/probe.py"},
                ]
            }
        )
    )
    settings = read_config(config)
    pool = Inventory(settings, tmp_path)
    nodes = settings["nodes"]
    assert nodes[0]["source"] == "ssh"
    assert nodes[1]["alias"] == "2001:db8::9"
    assert [n["name"] for n in pool.view(0)] == ["slot_a", "slot_b", "slot_c"]
    launches = []

    def start(cmd, stdin, stdout):
        assert stdout == subprocess.PIPE
        launches.append((cmd, stdin if stdin == subprocess.DEVNULL else stdin.read()))
        client = MagicMock()
        client.__enter__.return_value.stdout = [b'{"stamp":42}\n']
        return client

    monkeypatch.setattr(subprocess, "Popen", start)
    for node in nodes:
        feed = remote_samples(node, settings["interval"])
        try:
            assert next(feed) == {"stamp": 42}
        finally:
            feed.close()
    for index in (0, 1):
        cmd, source = launches[index]
        assert cmd[-2] == nodes[index]["address"]
        assert cmd[-1] == "exec /usr/bin/python3 -IBu - --interval 10"
        assert "StrictHostKeyChecking=yes" in cmd and "BatchMode=yes" in cmd
        assert source == Path(probe.__file__).read_bytes()
    assert "-l" not in launches[0][0]
    assert launches[1][0][-4:-2] == ["-l", "metrics"]
    cmd, source = launches[2]
    assert cmd[-2] == "node-c" and "'/opt/node board/probe.py'" in cmd[-1]
    assert source == subprocess.DEVNULL


@pytest.mark.parametrize("address", ["", "请选择", "192.0.2.0/24", "192.0.2.1:22"])
def test_missing_or_non_ip_address_requires_explicit_alias(tmp_path: Path, address: str) -> None:
    path = tmp_path / "nodes.json"
    path.write_text(json.dumps({"nodes": [{"id": "b", "address": address}]}))
    with pytest.raises(ValueError):
        read_config(path)


def test_auto_cpu_excludes_isolated_and_respects_affinity(tmp_path, monkeypatch):
    monkeypatch.setattr(probe.os, "sched_getaffinity", lambda _: {1, 4, 5, 6, 7, 9}, raising=False)
    monkeypatch.setattr(probe, "read", lambda _: "5-7,9")
    assert probe.allowed_cpus() == {1, 4}
    pool = Inventory(dict(nodes=[], interval=10), tmp_path)
    pool.cpus = {1, 4}
    monkeypatch.setattr(Path, "iterdir", lambda _: iter((Path("100"), Path("101"))))
    calls = []

    def bind(tid, mask):
        if tid == 101:
            raise OSError("CPU offline")
        calls.append((tid, mask))

    monkeypatch.setattr(probe.os, "sched_setaffinity", bind, raising=False)
    with pytest.raises(OSError):
        pool.set_cpu(None)
    assert calls == [(100, {4}), (100, {1, 4, 5, 6, 7, 9})]


def test_feed_follows_service_cpu_on_config_change(tmp_path, monkeypatch):
    from backend import feed
    from tests.test_booking import sample

    config = tmp_path / "nodes.json"
    data = dict(nodes=[dict(id="r", source="feed")])
    config.write_text(json.dumps(data))
    cpus = []
    monkeypatch.setattr(feed, "allowed_cpus", lambda: {1, 2})
    monkeypatch.setattr(
        probe.os, "sched_setaffinity", lambda pid, mask: cpus.append((pid, mask)), raising=False
    )
    monkeypatch.setattr(
        feed.sys, "argv", ["feed", "r", "--state", str(tmp_path), "--config", str(config)]
    )
    monkeypatch.setattr(feed.os, "umask", lambda _: None)

    def stream():
        yield json.dumps(sample(100))
        stamp = config.stat().st_mtime_ns + 1000000000
        config.write_text(json.dumps(dict(data, serviceCpu=1)))
        probe.os.utime(config, ns=(stamp, stamp))
        yield json.dumps(sample(200))

    monkeypatch.setattr(feed.sys, "stdin", stream())
    feed.main()
    assert cpus == [(0, {2}), (0, {1})]
    assert json.loads((tmp_path / "r.json").read_text())["stamp"] == 200
