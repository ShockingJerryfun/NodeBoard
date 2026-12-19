"""Hardware model tests use temporary Linux trees, never deployed hosts."""

import json
import struct
from pathlib import Path
from unittest.mock import Mock

import pytest

from backend import probe
from backend.services.inventory import Inventory, read_config
from tests.test_booking import NOW, config, sample

FIRMWARE = """Handle 0x0011, DMI type 17, 88 bytes
Memory Device
\tSize: 16 GB
\tLocator: P2-D1
\tBank Locator: SOCKET 2 CHANNEL 4 DIMM 1
\tSerial Number: not-for-export
\tType: DDR5
\tConfigured Memory Speed: 5000 MT/s

Handle 0x0012, DMI type 17, 88 bytes
Memory Device
\tSize: No Module Installed
\tLocator: P2-D2

Handle 0x0013, DMI type 17, 88 bytes
Memory Device
\tSize: Unknown
\tLocator: P2-D3

Handle 0x0014, DMI type 9, 19 bytes
System Slot Information
\tDesignation: PCIe FLEX-8
\tCurrent Usage: In Use
\tBus Address: 0001:07:04.0
"""


def put(path: Path, text: str) -> None:
    path.parent.mkdir(exist_ok=True, parents=True)
    path.write_text(text, encoding="utf-8")


@pytest.fixture
def sys_root(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> Path:
    monkeypatch.setattr(probe, "SYS", tmp_path)
    return tmp_path


def test_distinguish_empty_unknown_and_installed() -> None:
    firmware = probe.firmware_records(FIRMWARE)
    dimms = firmware["dimms"]
    assert [d["bytes"] for d in dimms] == [16 * 1024**3, 0, None]
    assert dimms[0]["channel"] == 4 and dimms[0]["speed"] == 5000
    assert "not-for-export" not in json.dumps(firmware)
    assert len(firmware["slots"]) == 1
    assert probe.installed_size("32768 MB") == 32 * 1024**3


def test_connector_precedence_and_ambiguity() -> None:
    endpoint = dict(bus="0001:51:00.0", bridges=["0001:07:04.0", "0001:29:04.0"])
    slots = probe.firmware_records(FIRMWARE)["slots"]
    assert probe.connector_for(endpoint, slots) == 0
    slots.append(dict(bus="0001:29:04.0"))
    assert probe.connector_for(endpoint, slots) == 1
    slots.append(dict(bus="0001:51:00"))
    assert probe.connector_for(endpoint, slots) == 2
    slots.append(dict(bus="0001:51:00.0"))
    assert probe.connector_for(endpoint, slots) == 3
    slots.append(slots[-1])
    assert probe.connector_for(endpoint, slots) is None
    assert probe.connector_for(dict(bus="0000:51:00.0"), slots) is None


def test_reload_devices_without_overwriting_cache(
    sys_root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    firmware = Mock(return_value=probe.firmware_records(FIRMWARE))
    clock = Mock(side_effect=[10, 15, 131])
    monkeypatch.setattr(probe, "smbios", firmware)
    monkeypatch.setattr(probe.time, "monotonic", clock)
    probe_state = probe.Discovery()
    first = probe_state.sample({})
    put(sys_root / "class/dmi/id/product_name", "Different Board")
    device = sys_root / "bus/pci/devices/0000:08:00.0"
    put(device / "class", "0x030200")
    put(device / "numa_node", "2")
    mem = sys_root / "devices/system/edac/mc/mc1/dimm0"
    put(mem / "size", "65536")
    put(mem / "dimm_label", "SOCKET 2 CHANNEL 4 DIMM 1")
    second = probe_state.sample({})
    firmware.assert_called_once_with(False)
    assert not first["functions"] and first["dimms"][0]["bytes"] == 16 * 1024**3
    assert second["functions"][0]["bus"] == "0000:08:00.0"
    assert second["product"] == "Different Board" and second["dimms"][0]["source"] == "EDAC"
    firmware.return_value = probe.firmware_records("")
    (device / "class").unlink()
    after = probe_state.sample({})
    assert firmware.call_count == 2 and not after["functions"] and not after["slots"]
    assert after["firmwareAt"] is None and len(after["dimms"]) == 1


def test_physical_drives_and_shared_volumes(sys_root: Path) -> None:
    volumes = sys_root / "dev/block"
    volumes.mkdir(parents=True)
    for idx, dev in enumerate(("xvda", "xvdb")):
        disk = sys_root / f"devices/0001:2a:00.0/end_device-4:{idx}/block/{dev}"
        put(disk / "device/model", "test drive")
        put(disk / "size", "1024")
        put(disk / (dev + "1") / "partition", "1")
        put(sys_root / f"class/sas_device/end_device-4:{idx}/phy_identifier", str(3 + idx))
        (sys_root / "class/block").mkdir(exist_ok=True, parents=True)
        (sys_root / "class/block" / dev).symlink_to(disk)
        (volumes / "254:0/slaves").mkdir(exist_ok=True, parents=True)
        (volumes / "254:0/slaves" / dev).symlink_to(disk / (dev + "1"))
        if idx == 0:
            (volumes / "8:1").symlink_to(disk / (dev + "1"))
            put(disk / "device/enclosure_device:0/slot", "9")
    a, b = probe.drive_inventory({"/": dict(block="8:1"), "/data": dict(block="254:0")})
    assert a["mounts"] == ["/", "/data"] and b["mounts"] == ["/data"]
    assert a["bay"] == "9" and b["bay"] is None and (a["phy"], b["phy"]) == (3, 4)
    assert a["bus"] == "0001:2a:00.0" and a["bytes"] == 524288


def test_nearest_memory_includes_cpu_less_nodes_and_ties(sys_root: Path) -> None:
    for idx in (2, 4, 7):
        path = sys_root / f"devices/system/node/node{idx}"
        put(path / "meminfo", f"MemTotal: {0 if idx == 2 else 100} kB")
        put(path / "distance", "10 17 17" if idx == 2 else "")
    nodes = probe.memory_domains()
    assert probe.closest_memory(2, nodes) == [4, 7]
    assert probe.closest_memory(4, nodes) == [4]
    assert probe.closest_memory(None, nodes) == []
    nodes[0]["distances"].clear()
    assert probe.closest_memory(2, nodes) == []


def test_ubcore_port_with_verified_or_ambiguous_domain(sys_root: Path) -> None:
    root = sys_root / "devices/fabric/entity"
    put(root / "numa", "0x0a")
    for driver in ("ubcore", "uburma"):
        dev = sys_root / f"class/{driver}/udmaX"
        put(dev / "port0/state", "4")
        (dev / "device").symlink_to(root)
    assert probe.fabric_ports()[0]["numa"] is None
    srat = bytearray(48)
    srat[:4] = b"SRAT"
    for uid in (9, 13):
        srat.extend(struct.pack("<BBIIII", 3, 18, 10, uid, 1, 0))
        cpu = sys_root / f"devices/system/cpu/cpu{uid}"
        put(cpu / "firmware_node/uid", str(uid))
        (cpu / "node6").mkdir()
    struct.pack_into("<I", srat, 4, len(srat))
    srat[9] = (-sum(srat)) % 256
    file = sys_root / "firmware/acpi/tables/SRAT"
    file.parent.mkdir(parents=True)
    file.write_bytes(srat)
    (port,) = probe.fabric_ports()
    assert port["numa"] == 6 and port["proximityDomain"] == 10 and port["state"] == "ACTIVE"
    (sys_root / "devices/system/cpu/cpu9/node3").mkdir()
    assert probe.fabric_ports()[0]["numa"] is None
    srat[-1] ^= 1
    assert not probe.gicc_domains(srat)


def test_links_require_unique_fresh_mutual_ports(sys_root: Path) -> None:
    pool = Inventory(config(), sys_root)
    a, b = "02:00:00:00:00:11", "02:00:00:00:00:12"
    for key, mac, peer in [("a", a, b), ("b", b, a)]:
        row = sample(NOW)
        row["ports"][0]["interface"] = "eth0"
        put(sys_root / "class/net/eth0/address", mac)
        report = "lldp.eth0.port.mac=" + peer
        row["_neighbors"] = probe.neighbor_hints(row["ports"], report)
        assert not probe.neighbor_hints(row["ports"], report + "\n" + report)
        pool.record(key, row)
        if key == "a":
            assert not pool.connections(pool.view(NOW))
    nodes = pool.view(NOW)
    assert "_neighbors" not in json.dumps(nodes)
    assert pool.connections(nodes) == [
        {"kind": "Ethernet", "source": "LLDP", "from": "a:RDMA-a/1", "to": "b:RDMA-a/1"}
    ]
    assert not pool.connections(pool.view(NOW + 100))
    pool.record("a", sample(NOW + 1))
    assert not pool.connections(pool.view(NOW + 1))


def test_elevation_is_explicit(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    cmd = Mock(return_value="")
    monkeypatch.setattr(probe, "command", cmd)
    monkeypatch.setattr(probe.os, "geteuid", lambda: 1000)
    probe.smbios(False)
    assert "sudo" not in str(cmd.call_args)
    probe.smbios(True)
    cmd.assert_called_with("/usr/bin/sudo", "-n", "/usr/sbin/dmidecode", "--type", "3,4,9,17,41")
    cfg = tmp_path / "test.json"
    put(cfg, json.dumps({"interval": 10, "nodes": [dict(id="lab", source="local", dmiSudo="yes")]}))
    with pytest.raises(ValueError):
        read_config(cfg)


def test_controller_ports_are_distinct_from_urma_devices(
    sys_root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    root = sys_root / "devices/ub_bus_controller2/00427"
    put(root / "port3/linkup", "Phy State: 1, DL State: 1")
    put(root / "port6/linkup", "0")
    put(root / "port7/linkup", "unavailable")
    put(root / "port10/linkup", "Virtual port does not have real link")
    (root / "01000").mkdir()
    link = sys_root / "bus/ub/devices/00427"
    link.parent.mkdir(parents=True)
    link.symlink_to(root)
    dev = sys_root / "class/ubcore/accelerator"
    put(dev / "port0/state", "4")
    (dev / "device").symlink_to(root / "01000")
    monkeypatch.setattr(probe.platform, "node", lambda: "test-x")
    report = "5/2/3-6/4/2 test-x(5) 2 3 200GUB5/3/4 test-y(6) 4 2 200GUB6/5/3"
    command = Mock(
        side_effect=[report, "chip_id: 2\ndie_id: 1", "speed_ability: 400Gbps", "", report, ""]
    )
    monkeypatch.setattr(probe, "command", command)
    ports = probe.fabric_ports()
    assert len(ports) == 1 and ports[0]["controller"] == 2
    cache: dict[tuple[int, int, int], int] = {}
    probe.ub_panels(ports, cache)
    a, b, c = ports[0]["physicalPorts"]
    assert a["index"] == 3 and a["state"] == "UP"
    assert a["nominalMbps"] == 200000 and a["capacityMbps"] == 400000
    assert a["peer"] == probe.ub_topology(report, "test-y")[4, 2]["local"]
    assert b == {"index": 6, "state": "DOWN"}
    assert c == {"index": 7, "state": "UNKNOWN"}
    put(root / "port3/linkup", "Phy State: 1, DL State: 0")
    probe.ub_panels(ports, cache)
    assert ports[0]["physicalPorts"][0]["state"] == "DOWN"
    assert ports[0]["state"] == "ACTIVE"


def test_slot_functions_and_storage_bays_require_matching_evidence() -> None:
    bus = "0003:09:00."
    card = dict(kind="slot", bus=bus + "0", label="PCIe SLOT 2", state="installed", source="SMBIOS")
    port = dict(bus=bus + "1")
    assert probe.connector_for(port, [card]) == 0
    assert probe.connector_for(port, [dict(card, kind="onboard")]) is None
    assert probe.connector_for(port, [card, dict(card, bus=bus + "2")]) is None
    drive = dict(bus="0003:18:00.0", bay=None)
    slots = [card, dict(card, label="DISK17", bus=drive["bus"])]
    probe.associate_devices(dict(functions=[], slots=slots, memory=[], drives=[drive]), [], [])
    assert drive["bay"] == "17"


def test_rdma_multiport_identity_without_counters(sys_root: Path) -> None:
    root = sys_root / "class/infiniband/hca"
    for number in (1, 2):
        port = root / f"ports/{number}"
        put(port / "state", "4: ACTIVE")
        put(port / "link_layer", "Ethernet")
        put(port / "rate", "200 Gb/sec (4X HDR)")
        put(port / "gid_attrs/ndevs/3", f"lan{number}")
        put(sys_root / f"class/net/lan{number}/phys_port_name", f"p{number - 1}")
        (root / f"device/net/lan{number}").mkdir(parents=True)
    put(root / "ports/2/gid_attrs/ndevs/0", "lan2.10")
    first, second = probe.links({})
    assert (first["interface"], second["interface"]) == ("lan1", "lan2")
    assert (first["portName"], second["portName"]) == ("p0", "p1")
    assert first["speed"] == second["speed"] == 200000
    assert first["linkLayer"] == "Ethernet" and "rx" not in first
    put(root / "ports/1/gid_attrs/ndevs/4", "lan2")
    assert "interface" not in probe.links({})[0]


def test_lldp_bridge_requires_distinct_port_evidence_and_keeps_ids_private(sys_root: Path) -> None:
    switch = "02:00:00:00:00:01"
    ports = [
        dict(kind="RDMA", name=f"card/{i}", interface=f"en{i}", state="ACTIVE") for i in (1, 2)
    ]
    report = "\n".join(
        f"lldp.en{i}.chassis.mac={switch}\nlldp.en{i}.chassis.Bridge.enabled=on\n"
        f"lldp.en{i}.port.ifname=private-port-{i}"
        for i in (1, 2)
    )
    assert not probe.neighbor_hints(ports, report)
    assert ports[0]["bridge"]["id"] == ports[1]["bridge"]["id"]
    assert ports[0]["bridge"]["port"] != ports[1]["bridge"]["port"]
    assert switch not in json.dumps(ports) and "private-port" not in json.dumps(ports)
    probe.neighbor_hints(ports, "")
    assert all("bridge" not in port for port in ports)
    for invalid in (
        report + "\n" + report,
        report.replace("=on", "=off"),
        report.replace(switch, "bad"),
    ):
        row = dict(kind="RDMA", name="card/1", interface="en1", state="ACTIVE")
        probe.neighbor_hints([row], invalid)
        assert "bridge" not in row
    down = dict(kind="RDMA", name="card/1", interface="en1", state="DOWN")
    probe.neighbor_hints([down], report)
    assert "bridge" not in down


def test_explicit_ub_cables_can_share_a_controller_but_not_a_socket(tmp_path: Path) -> None:
    config_path = tmp_path / "nodes.json"
    cabling = {"kind": "UB", "from": "a:URMA-x", "to": "b:URMA-y", "fromPort": 0, "toPort": 4}
    cables = [cabling, dict(cabling, fromPort=4, toPort=1)]
    config_path.write_text(json.dumps(dict(config(), links=cables)))
    inventory = Inventory(read_config(config_path), tmp_path)
    assert inventory.connections([]) == cables
    for change in (
        {"fromPort": None},
        {"fromPort": -1},
        {"fromPort": True},
        {"toPort": 4},
        {"kind": "RDMA"},
    ):
        config_path.write_text(
            json.dumps(dict(config(), links=[cabling, dict(cables[1], **change)]))
        )
        with pytest.raises(ValueError):
            read_config(config_path)
    del cabling["toPort"]
    config_path.write_text(json.dumps(dict(config(), links=[cabling])))
    with pytest.raises(ValueError):
        read_config(config_path)
