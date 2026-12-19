"""Sampling and booking invariants for the two hardware views."""

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from backend import probe
from backend.services.availability import available
from backend.services.bookings import Calendar, RequestError
from backend.services.inventory import Inventory, read_config
from tests.test_booking import NOW, config, form, sample


class TopologyTests(unittest.TestCase):
    def setUp(self) -> None:
        folder = tempfile.TemporaryDirectory()
        self.root = Path(folder.name)
        self.addCleanup(folder.cleanup)
        system = patch.object(probe, "SYS", self.root)
        system.start()
        self.addCleanup(system.stop)

    def put(self, key: str, value: str) -> None:
        p = self.root / key
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(value, encoding="utf-8")

    def test_numa_load_and_unknown_socket(self) -> None:
        self.put("devices/system/node/node2/cpulist", "1,3-4")
        self.put(
            "devices/system/node/node2/meminfo",
            "Node 2 MemTotal: 400 kB\nNode 2 MemFree: 100 kB",
        )
        before = {1: (5, 2), 3: (4, 1), 4: (4, 1)}
        after = {1: (20, 12), 3: (9, 3), 4: (14, 10)}
        (node,) = probe.topology(before, after)
        self.assertEqual(node, dict(id=2, socket=None, cpus="1,3-4", cpu=30.0, memory=75.0))
        self.assertIsNone(probe.node_load("0,1", before, after))

    def test_bridge_chain_and_port_rate(self) -> None:
        device = "class/infiniband/test"
        path = "devices/0000:01:00.0/0000:02:00.0/0000:03:00.1"
        self.put(path + "/current_link_width", "16")
        self.put(path + "/current_link_speed", "16.0 GT/s PCIe")
        self.put(path + "/numa_node", "1")
        self.put(device + "/ports/1/state", "4: ACTIVE")
        self.put(device + "/ports/1/gid_attrs/ndevs/0", "eth0")
        (self.root / device / "device").symlink_to(self.root / path)
        self.put("class/net/eth0/speed", "100000")
        (port,) = probe.links({"eth0": [1024, 23]})
        self.assertEqual(port["bridges"], ["0000:01:00.0", "0000:02:00.0"])
        self.assertEqual(port["bus"], "0000:03:00.1")
        self.assertEqual((port["gtps"], port["width"], port["numa"]), (16, 16, 1))
        self.assertEqual((port["speed"], port["rx"], port["tx"]), (100000, 1024, 23))

    def test_unknown_port_blocked_high_load_separate_from_reservations(self) -> None:
        row = sample(NOW)
        row["ports"].append(dict(kind="URMA", name="udmac0", state="", numa=None))
        row["gpus"][0]["load"] = 95
        pool = Inventory(config(), self.root)
        pool.record("a", row)
        nodes = pool.view(NOW)
        state = dict(at=NOW, nodes=nodes, bookings=[])
        result = available(state, f"start={NOW}&end={NOW + 100}")
        found = {r["key"]: r for r in result["resources"]}
        self.assertTrue(found["a:nv0"]["bookable"])
        self.assertFalse(found["a:URMA-udmac0"]["bookable"])
        calendar = Calendar(self.root / "calendar.db")
        with self.assertRaises(RequestError):
            calendar.update(form(["a:URMA-udmac0", "a:nv0"]), "x", nodes, NOW)
        calendar.update(form(["a:memory", "a:disk-root", "a:nv0"]), "x", nodes, NOW)
        with self.assertRaises(RequestError):
            calendar.update(form(["a:all"]), "y", nodes, NOW)

    def test_configured_links_require_two_known_endpoints(self) -> None:
        settings = config()
        settings["nodes"][0]["cluster"] = "Lab"
        link = {"kind": "RDMA", "from": "a:RDMA-a/1", "to": "b:RDMA-a/1"}
        settings["links"] = [link]
        path = self.root / "nodes.json"
        self.put(path.name, json.dumps(settings))
        self.assertEqual(Inventory(read_config(path), self.root).view(NOW)[0]["cluster"], "Lab")
        for target in ["other:RDMA-a/1", "b:", link["from"]]:
            link["to"] = target
            self.put(path.name, json.dumps(settings))
            with self.assertRaises(ValueError):
                read_config(path)
