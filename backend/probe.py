"""Linux read-only resource sampler. Can run alone on a target over SSH."""

import argparse
import csv
import hashlib
import json
import logging
import os
import platform
import re
import shutil
import struct
import subprocess
import sys
import time
from collections.abc import Iterator
from functools import cache
from pathlib import Path
from typing import NamedTuple

SYS = Path("/sys")
PCI = SYS / "bus/pci/devices"


def read(path: Path, fallback: str = "") -> str:
    try:
        return path.read_text(encoding="utf-8").strip()
    except (OSError, UnicodeError):
        return fallback


def command(name: str, *args: str) -> str:
    path = shutil.which(name)
    if not path:
        return ""
    try:
        result = subprocess.run(
            [path, *args],
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            text=True,
            timeout=4,
            check=True,
            env={**os.environ, "LC_ALL": "C"},
        )
    except (OSError, subprocess.SubprocessError, UnicodeError) as error:
        logging.warning("%s sampling unavailable (%s)", name, type(error).__name__)
        return ""
    return result.stdout


def number(value: str) -> int | None:
    digits = re.match(r"(\d+)", value.strip())
    return int(digits[1]) if digits else None


def pci_info(device: Path) -> dict:
    """Keep the real PCI path including intervening bridges, not inferred peers."""
    path = device.resolve()
    bus_ids = [part for part in path.parts if BDF.fullmatch(part)]
    if not bus_ids:
        return {}
    speed = read(path / "current_link_speed").split(" GT/s")[0]
    return dict(
        bus=bus_ids[-1],
        bridges=bus_ids[:-1],
        width=number(read(path / "current_link_width")),
        gtps=float(speed) if re.fullmatch(r"\d+(\.\d+)?", speed) else None,
    )


def gpu_record(vendor: str, fields: list[str]) -> dict:
    index, name, bus, load, used, total, temp, power = fields
    address = bus.lower()[-12:]
    if re.fullmatch(r"[0-9a-f]{2}:[0-9a-f]{2}\.[0-7]", address):
        address = "0000:" + address
    if not re.fullmatch(r"[0-9a-f]{4}:[0-9a-f]{2}:[0-9a-f]{2}\.[0-7]", address):
        address = ""
    pci = pci_info(PCI / address) if address else {}
    return dict(
        key=f"{vendor}{int(index)}",
        name=name,
        bus=address,
        bridges=pci.get("bridges", []),
        width=pci.get("width"),
        gtps=pci.get("gtps"),
        index=int(index),
        numa=number(read(PCI / address / "numa_node")),
        load=number(load),
        used=number(used),
        total=number(total),
        temp=number(temp),
        power=number(power),
    )


def metax_devices(table: str) -> list[dict]:
    cards = []
    lines = table.partition("| Process:")[0].splitlines()
    for upper, lower in zip(lines, lines[1:]):
        row = [entry.strip() for entry in upper.split("|")[1:-1]]
        detail = [entry.strip() for entry in lower.split("|")[1:-1]]
        if len(row) != 4 or len(detail) != 4 or not re.fullmatch(r"[\da-fA-F:]+\.\d", row[2]):
            continue
        board = row[0].split(maxsplit=1)
        index = number(row[1])
        memory = detail[2].split("/")
        if len(board) == 2 and index is not None and len(memory) == 2:
            cards.append(
                gpu_record(
                    "mx",
                    [
                        str(index),
                        board[1],
                        row[2],
                        row[3],
                        *memory,
                        detail[1],
                        detail[0],
                    ],
                )
            )
    return cards


def accelerators() -> tuple[list[dict], list[str]]:
    query = (
        "index,name,pci.bus_id,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw"
    )
    devices = []
    warnings = []
    if shutil.which("nvidia-smi"):
        output = command("nvidia-smi", f"--query-gpu={query}", "--format=csv,noheader,nounits")
        records = [
            gpu_record("nv", row)
            for row in csv.reader(output.splitlines(), skipinitialspace=True)
            if len(row) == 8 and row[0].isdigit()
        ]
        devices.extend(records)
        if not records:
            warnings.append("NVIDIA")
    if shutil.which("mx-smi"):
        records = metax_devices(command("mx-smi"))
        devices.extend(records)
        if not records:
            warnings.append("MetaX")
    return devices, warnings


def node_load(cpulist: str, before: dict, after: dict) -> float | None:
    elapsed = idle = 0
    for block in cpulist.split(","):
        start, _, end = block.partition("-")
        for index in range(int(start), int(end or start) + 1):
            if index not in before or index not in after:
                return None
            elapsed += after[index][0] - before[index][0]
            idle += after[index][1] - before[index][1]
    return round(max(0, min(100, 100 * (1 - idle / elapsed))), 1) if elapsed > 0 else None


def topology(before: dict, after: dict) -> list[dict]:
    nodes = []
    for node in sorted((SYS / "devices/system/node").glob("node[0-9]*")):
        cpus = read(node / "cpulist")
        if cpus:
            first = re.split("[-,]", cpus)[0]
            package = read(SYS / f"devices/system/cpu/cpu{first}/topology/physical_package_id")
            mem = dict(re.findall(r"(MemTotal|MemFree):\s+(\d+)", read(node / "meminfo")))
            usage = None
            if "MemFree" in mem and int(mem.get("MemTotal", 0)):
                usage = round(100 * (1 - int(mem["MemFree"]) / int(mem["MemTotal"])), 1)
            nodes.append(
                dict(
                    id=int(node.name[4:]),
                    cpus=cpus,
                    socket=number(package),
                    cpu=node_load(cpus, before, after),
                    memory=usage,
                )
            )
    return nodes


def network_info(interface: str, rates: dict) -> dict:
    if not interface or "/" in interface or interface in {".", ".."}:
        return {}
    root = SYS / "class/net" / interface
    info = {"interface": interface, "speed": number(read(root / "speed")) or None}
    label = read(root / "phys_port_name")
    if re.fullmatch(r"[a-zA-Z0-9_.-]{1,40}", label):
        info["portName"] = label
    if interface in rates:
        info["rx"], info["tx"] = rates[interface]
    return info


def domain_number(text: str) -> int | None:
    if re.fullmatch(r"0[xX][\da-fA-F]+", text):
        return int(text, 16)
    return int(text) if text.isdecimal() else None


def gicc_domains(table: bytes) -> dict[int, int]:
    """Enabled ACPI GICC affinity entries indexed by processor UID."""
    if len(table) < 48 or table[:4] != b"SRAT":
        return {}
    length = int.from_bytes(table[4:8], "little")
    if not 48 <= length <= len(table) or sum(table[:length]) % 256:
        return {}
    offsets: dict[int, int] = {}
    offset = 48
    while offset + 2 <= length:
        kind, size = table[offset : offset + 2]
        if size < 2 or offset + size > length:
            return {}
        if kind == 3:
            if size < 18:
                return {}
            domain, uid, flags = struct.unpack_from("<III", table, offset + 2)
            if flags & 1:
                if offsets.get(uid, domain) != domain:
                    return {}
                offsets[uid] = domain
        offset += size
    return offsets if offset == length else {}


def proximity_nodes() -> dict[int, int]:
    """Only use unambiguous SRAT -> CPU UID -> Linux node associations."""
    try:
        entries = gicc_domains((SYS / "firmware/acpi/tables/SRAT").read_bytes())
    except OSError:
        return {}
    if not entries:
        return {}
    groups: dict[int, set[int]] = {}
    for cpu in (SYS / "devices/system/cpu").glob("cpu[0-9]*"):
        uid = domain_number(read(cpu / "firmware_node/uid"))
        if uid is None or uid not in entries:
            continue
        ids = {int(p.name[4:]) for p in cpu.glob("node[0-9]*") if p.name[4:].isdecimal()}
        groups.setdefault(entries[uid], set()).update(ids)
    return {k: next(iter(ids)) for k, ids in groups.items() if len(ids) == 1}


def ub_topology(report: str, host: str) -> dict[tuple[int, int], dict]:
    """Collect only local port records, preserving explicit peer evidence."""
    entries: dict[tuple[int, int], dict] = {}
    ambiguous = set()
    pattern = re.compile(r"([\w.-]+)\(\d+\)\s+(\d+)\s+(\d+)\s+(\d+)GUB[\d/]+", re.I)
    for line in report.splitlines():
        ends = pattern.findall(line)
        if not 1 <= len(ends) <= 2:
            continue
        for i, (name, chip, port, rate) in enumerate(ends):
            if name != host:
                continue
            key = (int(chip), int(port))
            value = {"nominalMbps": int(rate) * 1000}
            if len(ends) == 2 and re.match(r"^\s*\d+/\d+/\d+-\d+/\d+/\d+\s", line):
                peer, dst, index, _ = ends[1 - i]
                if peer != host:
                    value["local"] = ub_key(host, chip, port)
                    value["peer"] = ub_key(peer, dst, index)
            if key in entries and entries[key] != value:
                ambiguous.add(key)
            entries[key] = value
    return {k: v for k, v in entries.items() if k not in ambiguous}


def ub_key(host: str, chip: str, port: str) -> str:
    return hashlib.sha256(f"{host}/{chip}/{port}".encode()).hexdigest()[:32]


def ub_state(text: str) -> str:
    """Some kernels expose a single bit, others separate PHY and data-link state."""
    state = re.fullmatch(r"Phy State:\s*([01]),\s*DL State:\s*([01])", text, re.I)
    if state:
        return "UP" if state.groups() == ("1", "1") else "DOWN"
    return {"1": "UP", "0": "DOWN"}.get(text, "UNKNOWN")


def ub_panels(ports: list[dict], capabilities: dict[tuple[int, int, int], int]) -> None:
    # A controller owns physical links. URMA devices and bonds remain the units
    # used by the calendar and never contribute extra physical jacks.
    controllers: dict[int, Path] = {}
    for path in (SYS / "bus/ub/devices").glob("*"):
        parent = path.resolve().parent
        match = re.fullmatch(r"ub_bus_controller(\d+)", parent.name)
        if match and any(path.glob("port[0-9]*/linkup")):
            controllers[int(match[1])] = path
    if not controllers:
        return
    topology = ub_topology(
        command("ubsectl", "display", "topo", "-t", "cpu"), platform.node().split(".")[0]
    )
    listing = command("ubctl", "ls")
    dies = {int(c): int(d) for c, d in re.findall(r"chip_id:\s*(\d+)\s+die_id:\s*(\d+)", listing)}
    budget = time.monotonic() + 1.0
    for chip, root in controllers.items():
        matches = [p for p in ports if p.get("controller") == chip]
        if not matches:
            continue
        rows = []
        die = dies.get(chip)
        for link in sorted(root.glob("port[0-9]*/linkup")):
            suffix = link.parent.name[4:]
            if not suffix.isdecimal():
                continue
            index = int(suffix)
            text = read(link)
            if "virtual port" in text.lower():
                continue
            entry = dict(index=index, state=ub_state(text), **topology.get((chip, index), {}))
            if die is not None:
                key = (chip, die, index)
                if (
                    key not in capabilities
                    and (chip, die, -1) not in capabilities
                    and time.monotonic() < budget
                ):
                    info = command(
                        "ubctl",
                        "-c",
                        str(chip),
                        "-d",
                        str(die),
                        "-m",
                        "port_info",
                        "-p",
                        str(index),
                    )
                    speed = re.search(r"^speed_ability:\s*(\d+)\s*Gbps", info, re.M | re.I)
                    if info:
                        capabilities[key] = int(speed[1]) * 1000 if speed else 0
                    else:
                        # Unsupported tool / kernel pair. Avoid a loop of failing calls.
                        capabilities[chip, die, -1] = 0
                        budget = 0
                if capabilities.get(key):
                    entry["capacityMbps"] = capabilities[key]
            rows.append(entry)
        for p in matches:
            p["physicalPorts"] = rows


def fabric_ports() -> list[dict]:
    devices: dict[str, list[Path]] = {}
    for kind in ("ubcore", "uburma"):
        for device in sorted((SYS / "class" / kind).glob("*")):
            if device.name.startswith(("udma", "bonding")) or (device / "port0/state").is_file():
                devices.setdefault(device.name, []).append(device)
    result = []
    domains = None
    states = {
        "0": "UNKNOWN",
        "1": "DOWN",
        "2": "INIT",
        "3": "ARMED",
        "4": "ACTIVE",
        "5": "ACTIVE_DEFER",
    }
    for name, paths in devices.items():
        resolved = next(
            ((d / "device").resolve() for d in paths if (d / "device").exists()), paths[0].resolve()
        )
        controller = next(
            (
                int(m[1])
                for part in resolved.parts
                if (m := re.fullmatch(r"ub_bus_controller(\d+)", part))
            ),
            None,
        )
        candidates = [*paths, resolved, resolved.parent]
        numa = next(
            (i for d in candidates if (i := domain_number(read(d / "numa_node"))) is not None), None
        )
        pxm = next(
            (
                i
                for d in candidates
                for attr in ("proximity_domain", "numa")
                if (i := domain_number(read(d / attr))) is not None
            ),
            None,
        )
        if pxm is not None and numa is None:
            if domains is None:
                domains = proximity_nodes()
            numa = domains.get(pxm)
        readings = {}
        for path in paths:
            for port in [
                *sorted(path.glob("port[0-9]*")),
                *sorted((path / "ports").glob("[0-9]*")),
            ]:
                index = port.name.removeprefix("port")
                reported = read(port / "state").split(":")[-1].strip().upper()
                if index.isdecimal() and reported:
                    readings.setdefault(index, states.get(reported, reported))
        for index, state in (readings or {"0": ""}).items():
            result.append(
                dict(
                    kind="URMA",
                    name=name if index == "0" else f"{name}/{index}",
                    numa=numa,
                    proximityDomain=pxm,
                    controller=controller,
                    **pci_info(resolved),
                    state=state,
                )
            )
    return result


def rdma_interface(port: Path, candidates: list[str], single_port: bool) -> str:
    """Keep per-port identity when GID zero is empty or belongs to a VLAN."""
    entries = port / "gid_attrs/ndevs"
    first = read(entries / "0")
    if first and first in candidates:
        return first
    if single_port and len(candidates) == 1:
        return candidates[0]
    names = {read(entry) for entry in entries.glob("[0-9]*")} - {""}
    if candidates:
        names.intersection_update(candidates)
    return names.pop() if len(names) == 1 else ""


def links(rates: dict) -> list[dict]:
    ports = []
    covered = set()
    for device in sorted((SYS / "class/infiniband").glob("*")):
        ports_dir = sorted((device / "ports").glob("[0-9]*"))
        candidates = [p.name for p in (device / "device/net").glob("*")]
        covered.update(candidates)
        for port in ports_dir:
            state = read(port / "state").split(":")[-1].strip().upper()
            interface = rdma_interface(port, candidates, len(ports_dir) == 1)
            covered.add(interface)
            net = network_info(interface, rates)
            layer = read(port / "link_layer")
            if layer in {"Ethernet", "InfiniBand"}:
                net["linkLayer"] = layer
            link_rate = re.match(r"([0-9.]+)\s*Gb/sec", read(port / "rate"))
            if link_rate and state == "ACTIVE" and re.fullmatch(r"\d+(?:\.\d+)?", link_rate[1]):
                net["speed"] = round(float(link_rate[1]) * 1000)
            ports.append(
                dict(
                    kind="RDMA",
                    name=f"{device.name}/{port.name}",
                    numa=number(read(device / "device/numa_node")),
                    state=state,
                    **pci_info(device / "device"),
                    **net,
                )
            )
    ports.extend(fabric_ports())
    for interface in sorted(rates.keys() - covered):
        path = SYS / "class/net" / interface
        if (path / "device/infiniband").exists():
            continue
        ports.append(
            dict(
                kind="NIC",
                name=interface,
                numa=number(read(path / "device/numa_node")),
                state=read(path / "operstate").upper(),
                **pci_info(path / "device"),
                **network_info(interface, rates),
            )
        )
    return ports


def neighbor_hints(ports: list[dict], report: str) -> dict:
    """Use only the local LLDP cache. Keep raw chassis and port IDs private."""

    def identifier(value: str) -> str | None:
        value = value.strip().lower()
        if (
            not re.fullmatch(r"(?:[a-f0-9]{2}:){5}[a-f0-9]{2}", value)
            or value == "00:00:00:00:00:00"
        ):
            return None
        return hashlib.sha256(value.encode("ascii")).hexdigest()

    peers: dict[str, list[tuple[str, str]]] = {}
    chassis: dict[str, list[str]] = {}
    bridges: set[str] = set()
    for line in report.splitlines():
        if pair := re.fullmatch(r"lldp\.(.+?)\.port\.(mac|ifname|local|ifalias|ip)=(.+)", line):
            peers.setdefault(pair[1], []).append((pair[2], pair[3]))
        elif match := re.fullmatch(r"lldp\.(.+?)\.chassis\.mac=(.+)", line):
            chassis.setdefault(match[1], []).append(match[2])
        elif match := re.fullmatch(r"lldp\.(.+?)\.chassis\.Bridge\.enabled=on", line):
            bridges.add(match[1])
    hints = {}
    for port in ports:
        port.pop("bridge", None)
        name = port.get("interface")
        if not name or port["state"] not in {"ACTIVE", "UP"} or len(peers.get(name, [])) != 1:
            continue
        kind, value = peers[name][0]
        if name in bridges and len(chassis.get(name, [])) == 1:
            switch = identifier(chassis[name][0])
            if switch and value.strip() and (kind != "mac" or identifier(value)):
                identity = kind + ":" + (value.strip().lower() if kind == "mac" else value.strip())
                port["bridge"] = dict(id=switch, port=hashlib.sha256(identity.encode()).hexdigest())
        if kind != "mac":
            continue
        own = identifier(read(SYS / "class/net" / name / "address"))
        remote = identifier(value)
        if own and remote and own != remote:
            hints[port["kind"] + "-" + port["name"]] = [own, remote]
    return hints


def mount_info(text: str) -> dict[str, dict]:
    mounts = {}
    for row in text.splitlines():
        left, _, right = row.partition(" - ")
        info, fs = left.split(), right.split()
        if len(info) < 5 or len(fs) < 2 or info[4] not in {"/", "/home", "/data"}:
            continue
        # Expose only local block device names, never remote mount sources.
        mounts[info[4]] = dict(
            block=info[2], filesystem=fs[0], device=fs[1] if fs[1].startswith("/dev/") else ""
        )
    return mounts


def disk_bytes(text: str, mounts: dict) -> dict[str, tuple[int, int]]:
    selected = {entry["block"] for entry in mounts.values()}
    counts = {}
    for row in text.splitlines():
        cols = row.split()
        if len(cols) < 10:
            continue
        key = cols[0] + ":" + cols[1]
        if key in selected:
            counts[key] = (int(cols[5]) * 512, int(cols[9]) * 512)
    return counts


def io_rates(previous: dict, current: dict, elapsed: float) -> list[int | None]:
    if not current or current.keys() != previous.keys():
        return [None, None]
    rates = []
    for i in (0, 1):
        changes = [values[i] - previous[name][i] for name, values in current.items()]
        rates.append(int(sum(changes) / elapsed) if min(changes) >= 0 else None)
    return rates


def addresses(network: dict) -> dict[str, str]:
    addresses = {}
    for row in command("ip", "-o", "-4", "addr", "show", "scope", "global").splitlines():
        cols = row.split()
        if len(cols) >= 4 and cols[1] in network and cols[2] == "inet":
            addresses.setdefault(cols[1], cols[3])
    return addresses


class Counters(NamedTuple):
    stamp: float
    ticks: list[int]
    network: dict[str, tuple[int, int]]
    cores: dict[int, tuple[int, int]]
    mounts: dict
    disk: dict[str, tuple[int, int]]


def counters() -> Counters:
    lines = read(Path("/proc/stat")).splitlines()
    values = [int(x) for x in lines[0].split()[1:9]]
    cores = {}
    for line in lines[1:]:
        if not line.startswith("cpu"):
            break
        name, *raw = line.split()
        ticks = [int(x) for x in raw[:8]]
        cores[int(name[3:])] = (sum(ticks), ticks[3] + ticks[4])
    network = {}
    for line in read(Path("/proc/net/dev")).splitlines()[2:]:
        raw_name, _, raw_values = line.partition(":")
        name = raw_name.strip()
        counts = raw_values.split()
        if len(counts) >= 9 and (SYS / "class/net" / name / "device").exists():
            network[name] = (int(counts[0]), int(counts[8]))
    mounts = mount_info(read(Path("/proc/self/mountinfo")))
    return Counters(
        time.monotonic(),
        values,
        network,
        cores,
        mounts,
        disk_bytes(read(Path("/proc/diskstats")), mounts),
    )


@cache
def processor() -> str:
    info = read(Path("/proc/cpuinfo"))
    match = re.search(r"^model name\s*:\s*(.+)$", info, re.M)
    name = match[1] if match else ""
    if not name or name.lower() == "unknown":
        model = re.search(r"^Model name:\s*(.+)$", command("lscpu"), re.M)
        name = model[1] if model else ""
    if name and name.lower() != "unknown":
        return name.replace("To be filled by O.E.M. ", "")
    return platform.machine()


# Firmware describes connectors, never the live load or the booking status.
BDF = re.compile(r"[0-9a-f]{4}:[0-9a-f]{2}:[0-9a-f]{2}\.[0-7]")
MEMORY_LOCATION = re.compile(r"SOCKET\s*(\d+)\s+CHANNEL\s*(\d+)\s+DIMM\s*(\d+)", re.I)


def memory_slot(label: str, bank: str, capacity: int | None, source: str) -> dict:
    loc = MEMORY_LOCATION.search(bank) or MEMORY_LOCATION.search(label)
    socket, channel, index = map(int, loc.groups()) if loc else (None, None, None)
    return dict(
        label=label,
        bank=bank,
        socket=socket,
        channel=channel,
        index=index,
        bytes=capacity,
        source=source,
    )


def installed_size(text: str) -> int | None:
    if text == "No Module Installed":
        return 0
    size = re.fullmatch(r"(\d+) ([KMGT])B", text)
    if size:
        return int(size[1]) * (1024 ** (" KMGT".index(size[2])))
    return None


def firmware_records(text: str) -> dict:
    """Parse an allowlist. Do not publish raw firmware, identifiers or asset tags."""
    dimms, slots, processors = [], [], []
    height = None
    for block in re.split(r"\n(?=Handle )", text):
        record = re.search(r"^(.+?)$", re.sub(r"^Handle .*\n", "", block).strip(), re.M)
        if not record:
            continue
        title = record[1]
        fields = dict(re.findall(r"^\t([^\n\t:]+): *([^\n]*)$", block, re.M))
        if title == "Processor Information":
            model = fields.get("Version", "")
            if model and model.lower() not in {"unknown", "not specified"}:
                processors.append(model)
        elif title == "Chassis Information":
            height = number(fields.get("Height", ""))
        elif title == "Memory Device" and fields.get("Locator"):
            slot = memory_slot(
                fields["Locator"],
                fields.get("Bank Locator", ""),
                installed_size(fields.get("Size", "")),
                "SMBIOS",
            )
            slot.update(
                kind=fields.get("Type", ""), speed=number(fields.get("Configured Memory Speed", ""))
            )
            dimms.append(slot)
        elif title in {"Onboard Device", "System Slot Information"}:
            onboard = title == "Onboard Device"
            label = fields.get("Reference Designation" if onboard else "Designation")
            bus = fields.get("Bus Address", "").lower()
            if not label or (onboard and not BDF.fullmatch(bus)):
                continue
            if not onboard and "pci" not in (label + fields.get("Type", "")).lower():
                continue
            usage = {"In Use": "installed", "Available": "empty"}.get(fields.get("Current Usage"))
            slots.append(
                dict(
                    label=label,
                    kind="onboard" if onboard else "slot",
                    bus=bus if BDF.fullmatch(bus) else None,
                    state=usage or "unknown",
                    source="SMBIOS",
                )
            )
    return dict(dimms=dimms, slots=slots, processors=processors, chassisU=height)


def smbios(allow_sudo: bool) -> dict:
    tool = "/usr/sbin/dmidecode"
    args = ["--type", "3,4,9,17,41"]
    if allow_sudo and os.geteuid() != 0:
        # Only the fixed read-only command can use the operator's existing grant.
        output = command("/usr/bin/sudo", "-n", tool, *args)
    else:
        output = command(tool if Path(tool).exists() else "dmidecode", *args)
    return firmware_records(output)


def edac_dimms() -> list[dict]:
    result = []
    for path in sorted((SYS / "devices/system/edac/mc").glob("mc*/dimm[0-9]*")):
        label = read(path / "dimm_label") or f"{path.parent.name}/{path.name}"
        capacity = number(read(path / "size"))
        result.append(
            memory_slot(
                label,
                read(path / "dimm_location"),
                capacity * 1024**2 if capacity else None,
                "EDAC",
            )
        )
    return result


def dimm_inventory(firmware: list[dict], detected: list[dict]) -> list[dict]:
    if not firmware:
        return detected

    # Match only an explicit socket/channel/slot triple. Never assign by list position.
    def position(d: dict) -> tuple:
        return d["socket"], d["channel"], d["index"]

    indexed = {position(d): d for d in detected if d["socket"] is not None and d["bytes"]}
    result = []
    for row in firmware:
        live = indexed.get(position(row))
        if live and live["bytes"] != row["bytes"]:
            result.append(
                {**row, "bytes": live["bytes"], "source": "EDAC", "speed": None, "kind": ""}
            )
        else:
            result.append(row)
    positions = {position(d) for d in firmware}
    if any(s is not None for s, _, _ in positions):
        result.extend(row for key, row in indexed.items() if key not in positions)
    return result


def pci_slots(firmware: list[dict]) -> list[dict]:
    result = list(firmware)
    for slot in sorted((SYS / "bus/pci/slots").glob("*")):
        address = read(slot / "address").lower()
        if not re.fullmatch(r"[0-9a-f]{4}:[0-9a-f]{2}:[0-9a-f]{2}", address):
            continue
        if any(s["bus"] and s["bus"].startswith(address + ".") for s in firmware):
            continue
        result.append(
            dict(
                label="SLOT " + slot.name, bus=address, kind="slot", state="unknown", source="sysfs"
            )
        )
    return result


def pci_endpoints() -> list[dict]:
    """Keep hardware visible even when its vendor management tool is absent."""
    groups = {"01": "storage", "02": "network", "03": "display", "12": "accelerator"}
    result = []
    for child in sorted((SYS / "bus/pci/devices").glob("*")):
        group = groups.get(read(child / "class")[2:4])
        if group and BDF.fullmatch(child.name):
            result.append(
                dict(
                    kind=group,
                    vendor=read(child / "vendor"),
                    device=read(child / "device"),
                    driver=(child / "driver").resolve().name if (child / "driver").exists() else "",
                    numa=number(read(child / "numa_node")),
                    **pci_info(child),
                )
            )
    return result


def backing_disks(path: Path, seen: set[Path]) -> set[str]:
    """Trace dm, md and partitions. A mount can span several drives."""
    dev = path.resolve()
    if dev in seen or not dev.is_dir():
        return set()
    seen.add(dev)
    if (dev / "partition").is_file():
        return backing_disks(dev.parent, seen)
    slaves = list((dev / "slaves").glob("*"))
    if slaves:
        return set().union(*(backing_disks(s, seen) for s in slaves))
    return {dev.name}


def drive_inventory(mounts: dict) -> list[dict]:
    volumes = {
        key: backing_disks(SYS / "dev/block" / row["block"], set()) for key, row in mounts.items()
    }
    phys = {
        dev.name: number(read(dev / "phy_identifier"))
        for dev in (SYS / "class/sas_device").glob("end_device-*")
    }
    drives = []
    for path in sorted((SYS / "class/block").glob("*")):
        if (
            not (path / "device").exists()
            or (path / "partition").exists()
            or read(path / "device/type") in {"1", "5"}
        ):
            continue
        counts = number(read(path / "size"))
        if not counts:
            continue
        resolved = path.resolve()
        phy = next((phys[p] for p in resolved.parts if p in phys), None)
        bay = next(
            (read(p) for p in (path / "device").glob("enclosure_device:*/slot") if read(p)), None
        )
        controller = next((p for p in resolved.parents if BDF.fullmatch(p.name)), None)
        drives.append(
            dict(
                name=path.name,
                model=read(path / "device/model"),
                bytes=counts * 512,
                phy=phy,
                bay=bay,
                bus=controller.name if controller else None,
                numa=number(read(controller / "numa_node")) if controller else None,
                mounts=[key for key, disks in volumes.items() if path.name in disks],
            )
        )
    return drives


def memory_domains() -> list[dict]:
    domains = sorted(
        (SYS / "devices/system/node").glob("node[0-9]*"), key=lambda p: int(p.name[4:])
    )
    entries = []
    for path in domains:
        sizes = dict(re.findall(r"(MemTotal|MemFree):\s+(\d+)", read(path / "meminfo")))
        capacity = int(sizes["MemTotal"]) * 1024 if "MemTotal" in sizes else None
        free = int(sizes["MemFree"]) * 1024 if "MemFree" in sizes else None
        dist = read(path / "distance").split()
        # Kernel distance columns follow online node order, including memory-only nodes.
        distances = (
            {d.name[4:]: int(v) for d, v in zip(domains, dist, strict=True) if v.isdigit()}
            if len(dist) == len(domains)
            else {}
        )
        entries.append(dict(id=int(path.name[4:]), bytes=capacity, free=free, distances=distances))
    return entries


def connector_for(device: dict, slots: list[dict]) -> int | None:
    """Prefer an exact endpoint, then the nearest enumerated upstream connector."""
    for bdf in (device.get("bus"), *reversed(device.get("bridges", []))):
        if not bdf:
            continue
        for address in (bdf, bdf.partition(".")[0]):
            matches = [i for i, slot in enumerate(slots) if slot["bus"] == address]
            if matches:
                return matches[0] if len(matches) == 1 else None
    # Some firmware describes only function zero of a multi-function card.
    # Never cross onboard labels or accept conflicting slot descriptions.
    bus = device.get("bus") or ""
    if BDF.fullmatch(bus):
        same = [
            i
            for i, slot in enumerate(slots)
            if slot["bus"] and slot["bus"].partition(".")[0] == bus.partition(".")[0]
        ]
        if len(same) == 1 and slots[same[0]].get("kind") == "slot":
            return same[0]
    return None


def closest_memory(node: int | None, domains: list[dict]) -> list[int]:
    local = next((d for d in domains if d["id"] == node), None)
    if not local:
        return []
    if local["bytes"]:
        return [node]
    if local["bytes"] is None or any(d["bytes"] is None for d in domains):
        return []
    candidates = [d["id"] for d in domains if d["bytes"]]
    distances = local["distances"]
    if not candidates or any(not distances.get(str(k)) for k in candidates):
        return []
    shortest = min(distances[str(k)] for k in candidates)
    return [k for k in candidates if distances[str(k)] == shortest]


def associate_devices(board: dict, ports: list[dict], gpus: list[dict]) -> None:
    for drive in board.get("drives", []):
        index = connector_for(drive, board["slots"])
        if index is not None and drive.get("bay") is None:
            slot = board["slots"][index]
            match = re.fullmatch(r"(?:DISK|BAY)\s*(\d+)", slot["label"], re.I)
            if match and slot["state"] == "installed" and slot["source"] == "SMBIOS":
                drive["bay"] = match[1]
    for device in [*board["functions"], *ports, *gpus]:
        device["connector"] = connector_for(device, board["slots"])
        device["memoryNodes"] = closest_memory(device.get("numa"), board["memory"])


class Discovery:
    """Cache firmware and port capabilities. Refresh link state and counters each tick."""

    def __init__(self, allow_sudo: bool = False):
        self.allow_sudo = allow_sudo
        self.firmware: dict = {}
        self.next_read = 0.0
        self.captured = 0
        self.capabilities: dict[tuple[int, int, int], int] = {}

    def sample(self, mounts: dict) -> dict:
        now = time.monotonic()
        if now >= self.next_read or not self.firmware:
            self.firmware = smbios(self.allow_sudo)
            self.capabilities.clear()
            self.next_read = now + 120
            self.captured = int(time.time())
        data = self.firmware
        dmi = SYS / "class/dmi/id"
        return dict(
            schema=1,
            product=read(dmi / "product_name"),
            model=read(dmi / "board_name"),
            chassisU=data["chassisU"],
            firmwareAt=self.captured if any(data.values()) else None,
            processors=data["processors"],
            dimms=dimm_inventory(data["dimms"], edac_dimms()),
            slots=pci_slots(data["slots"]),
            functions=pci_endpoints(),
            drives=drive_inventory(mounts),
            memory=memory_domains(),
        )


def inventory(previous: Counters, current: Counters, discovery: Discovery | None = None) -> dict:
    elapsed = max(0.001, current.stamp - previous.stamp)
    deltas = [max(0, y - x) for x, y in zip(previous.ticks, current.ticks, strict=True)]
    ticks = max(1, sum(deltas))
    cpu = round(100 * (sum(deltas) - deltas[3] - deltas[4]) / ticks, 1)
    breakdown = {
        key: round(100 * v / ticks, 2)
        for key, v in zip(
            ("user", "nice", "system", "idle", "iowait", "irq", "softirq", "steal"),
            deltas,
            strict=True,
        )
    }
    rates = {
        name: io_rates(
            {name: previous.network[name]} if name in previous.network else {},
            {name: counts},
            elapsed,
        )
        for name, counts in current.network.items()
    }
    traffic = io_rates(previous.network, current.network, elapsed)
    read_bps, write_bps = io_rates(previous.disk, current.disk, elapsed)
    ports = links(rates)
    peers = neighbor_hints(
        ports, command("lldpcli", "-f", "keyvalue", "show", "neighbors", "details")
    )
    ips = addresses(current.network)
    for port in ports:
        interface = port.get("interface")
        if interface in current.network:
            rx, tx = current.network[interface]
            port.update(rxTotal=rx, txTotal=tx, address=ips.get(interface))
    memory = dict(re.findall(r"^(\w+):\s+(\d+)", read(Path("/proc/meminfo")), re.M))
    total = int(memory["MemTotal"])
    disks = []
    for path in ["/", "/home", "/data"]:
        if not os.path.ismount(path):
            continue
        try:
            stats = shutil.disk_usage(path)
        except OSError:
            continue
        mount = current.mounts.get(path, {})
        disks.append(
            dict(
                path=path,
                total=stats.total,
                used=stats.used,
                free=stats.free,
                device=mount.get("device", ""),
                filesystem=mount.get("filesystem", ""),
            )
        )
    cards, alerts = accelerators()
    try:
        collector = discovery or Discovery()
        board = collector.sample(current.mounts)
        if any(p.get("controller") is not None for p in ports):
            ub_panels(ports, collector.capabilities)
        associate_devices(board, ports, cards)
    except (OSError, ValueError, RuntimeError) as exc:
        logging.warning("Board telemetry unavailable (%s)", type(exc).__name__)
        board = None
        alerts.append("主板")
    models = board["processors"] if board else []
    return dict(
        stamp=int(time.time()),
        cpu=cpu,
        cores=os.cpu_count(),
        model=models[0] if models else processor(),
        board=board,
        system=platform.freedesktop_os_release().get("PRETTY_NAME", platform.system()),
        kernel=platform.release(),
        uptime=int(float(read(Path("/proc/uptime")).split()[0])),
        total=total * 1024,
        used=(total - int(memory["MemAvailable"])) * 1024,
        disks=disks,
        rx=traffic[0],
        tx=traffic[1],
        gpus=cards,
        alerts=alerts,
        nodes=topology(previous.cores, current.cores),
        ports=ports,
        _neighbors=peers,
        cpuTimes=breakdown,
        load=list(os.getloadavg()),
        diskRead=read_bps,
        diskWrite=write_bps,
        memFree=int(memory["MemFree"]) * 1024,
        swapTotal=int(memory.get("SwapTotal", 0)) * 1024,
        swapFree=int(memory.get("SwapFree", 0)) * 1024,
    )


def samples(interval: int, *, dmi_sudo: bool = False) -> Iterator[dict]:
    discovery = Discovery(dmi_sudo)
    before = counters()
    time.sleep(0.35)
    while True:
        after = counters()
        yield inventory(before, after, discovery)
        if interval == 0:
            return
        before = after
        time.sleep(interval)


def allowed_cpus() -> set[int]:
    """Respect the caller's cpuset and avoid isolated CPUs for background work."""
    try:
        allowed = os.sched_getaffinity(0)
    except (AttributeError, OSError):
        return set()
    for block in read(SYS / "devices/system/cpu/isolated").split(","):
        if re.fullmatch(r"[0-9]+(-[0-9]+)?", block):
            first, _, last = block.partition("-")
            allowed = {c for c in allowed if not int(first) <= c <= int(last or first)}
    return allowed


class ProcessUsage:
    """Small process-only sample. CPU percent uses one logical CPU as its denominator."""

    def __init__(self):
        self.stamp = time.monotonic()
        self.ticks = time.process_time()
        self.percent: float | None = None

    def sample(self) -> dict:
        now = time.monotonic()
        if now - self.stamp >= 5:
            ticks = time.process_time()
            self.percent = round(100 * (ticks - self.ticks) / (now - self.stamp), 2)
            self.ticks, self.stamp = ticks, now
        try:
            mask = os.sched_getaffinity(os.getpid())
        except (AttributeError, OSError):
            mask = set()
        fields = read(Path("/proc/self/statm")).split()
        rss = None
        if len(fields) > 1 and fields[1].isdigit():
            rss = round(int(fields[1]) * os.sysconf("SC_PAGE_SIZE") / (1024 * 1024), 1)
        return dict(
            cpu=next(iter(mask)) if len(mask) == 1 else None, rssMiB=rss, cpuPercent=self.percent
        )


def bind_background(allowed: set[int], preferred: int | None = None) -> None:
    """Bind the calling collector and its future children inside the original cpuset."""
    if allowed:
        try:
            os.sched_setaffinity(0, {preferred if preferred in allowed else max(allowed)})
        except (OSError, AttributeError):
            logging.warning("Cannot bind collector CPU, keeping inherited affinity")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--interval", type=int, default=0)
    parser.add_argument(
        "--dmi-sudo",
        action="store_true",
        help="Use existing noninteractive permission for dmidecode",
    )
    args = parser.parse_args()
    if args.interval and args.interval < 5:
        parser.error("interval must be zero or >= 5 seconds")
    if args.interval:
        bind_background(allowed_cpus())
    usage = ProcessUsage()
    for sample in samples(args.interval, dmi_sudo=args.dmi_sudo):
        if args.interval:
            sample["probe"] = usage.sample()
        sys.stdout.write(json.dumps(sample, separators=(",", ":")) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
