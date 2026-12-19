"""Read local metrics or a named SSH feed, and expose the booking inventory."""

import hashlib
import ipaddress
import json
import logging
import os
import re
import shlex
import subprocess
import threading
from collections import deque
from collections.abc import Iterator
from contextlib import closing, nullcontext
from pathlib import Path

from backend.link import SSH, stop
from backend.probe import ProcessUsage, allowed_cpus, samples


def valid_user(value: object) -> bool:
    return isinstance(value, str) and bool(re.fullmatch(r"[A-Za-z_][A-Za-z0-9_.-]{0,63}", value))


def ssh_target(node: dict) -> str:
    if "alias" in node:
        alias = node["alias"]
        if isinstance(alias, str) and re.fullmatch(r"[a-zA-Z0-9_][a-zA-Z0-9_.-]*", alias):
            return alias
        raise ValueError("Use an existing SSH alias")
    address = node.get("address")
    if not isinstance(address, str) or "%" in address:
        raise ValueError("Specify a node IP address or SSH alias")
    return str(ipaddress.ip_address(address))


def read_config(path: Path) -> dict:
    config = json.loads(path.read_text(encoding="utf-8"))
    config.setdefault("title", "NodeBoard")
    interval = config.setdefault("interval", 10)
    cpu = config.get("serviceCpu")
    if cpu is not None and (type(cpu) is not int or cpu < 0):
        raise ValueError("Invalid service CPU")
    ids = set()
    for node in config["nodes"]:
        key = node["id"]
        if not re.fullmatch(r"[a-zA-Z0-9_-]{1,32}", key) or key in ids:
            raise ValueError("Each node must have a unique simple id")
        node.setdefault("name", key)
        node.setdefault("source", "ssh")
        if not isinstance(node.get("dmiSudo", False), bool) or (
            node.get("dmiSudo") and node["source"] == "feed"
        ):
            raise ValueError("Enable dmiSudo only in local or SSH collectors")
        if "sshUser" in node and (node["source"] != "ssh" or not valid_user(node["sshUser"])):
            raise ValueError("Invalid SSH user")
        if node["source"] == "ssh":
            node["alias"] = ssh_target(node)
            if "probe" in node and (
                not isinstance(node["probe"], str) or not node["probe"].startswith("/")
            ):
                raise ValueError("Specify an absolute probe path")
        if node["source"] not in {"local", "feed", "ssh"}:
            raise ValueError("Unknown node source")
        node.setdefault("address", node.get("alias", key))
        if "cluster" in node and (
            not isinstance(node["cluster"], str) or not node["cluster"].strip()
        ):
            raise ValueError("Provide a cluster name")
        ids.add(key)
    pins = set()
    for link in config.get("links", []):
        if link.get("kind") not in {"RDMA", "UB", "NVLink"}:
            raise ValueError("Unsupported interconnect type")
        for endpoint in ("from", "to"):
            host, _, resource = link[endpoint].partition(":")
            if host not in ids or not resource or link["from"] == link["to"]:
                raise ValueError("Specify two different node:resource endpoints")
            if "fromPort" in link or "toPort" in link:
                index = link.get(endpoint + "Port")
                if (
                    link["kind"] != "UB"
                    or not resource.startswith("URMA-")
                    or type(index) is not int
                    or index < 0
                ):
                    raise ValueError("Specify both physical UB port indices")
                pin = (link[endpoint], index)
                if pin in pins:
                    raise ValueError("Physical UB port already connected")
                pins.add(pin)
    if not ids or not isinstance(interval, int) or not 5 <= interval <= 300:
        raise ValueError("Set an interval between 5 and 300 seconds and at least one node")
    return config


def resources(snapshot: dict) -> list[dict]:
    items = [
        dict(key="all", label="整机", group="host"),
        dict(key="pmu", label="PMU", group="pmu"),
    ]
    if snapshot.get("total"):
        items.append(dict(key="memory", label="内存", group="memory"))
    for disk in snapshot.get("disks", []):
        mount = disk["path"]
        items.append(
            dict(
                key="disk-" + (mount.lstrip("/") or "root"),
                label="磁盘 " + mount,
                group="disk",
            )
        )
    for node in snapshot["nodes"]:
        items.append(dict(key="numa" + str(node["id"]), group="cpu", label=f"NUMA {node['id']}"))
    for gpu in snapshot["gpus"]:
        items.append(dict(key=gpu["key"], label=f"GPU {gpu['index']} · {gpu['name']}", group="gpu"))
    for port in snapshot["ports"]:
        items.append(
            dict(
                key=port["kind"] + "-" + port["name"],
                group=port["kind"],
                label=port["name"],
                down=port["state"] not in {"ACTIVE", "UP"},
            )
        )
    return items


class Collector:
    """Stop one stream without interrupting other nodes in the same inventory."""

    def __init__(self):
        self.cancelled = threading.Event()
        self.process: subprocess.Popen | None = None
        self.failed = False

    def cancel(self) -> None:
        self.cancelled.set()
        process = self.process
        if process is not None and process.poll() is None:
            process.terminate()


def feed_reader(path: Path, interval: int, worker: Collector) -> Iterator[dict]:
    while not worker.cancelled.is_set():
        try:
            raw = path.read_text(encoding="utf-8")
        except FileNotFoundError:
            worker.cancelled.wait(1)
            continue
        yield json.loads(raw)
        worker.cancelled.wait(min(2, interval))


def remote_samples(node: dict, interval: int, worker: Collector | None = None) -> Iterator[dict]:
    """Stream the bundled probe over SSH unless a preinstalled path was specified."""
    installed = node.get("probe")
    path = shlex.quote(installed) if installed else "-"
    dmi_option = " --dmi-sudo" if node.get("dmiSudo") else ""
    cmd = [
        *SSH,
        *(["-l", node["sshUser"]] if node.get("sshUser") else []),
        node["alias"],
        f"exec /usr/bin/python3 -IBu {path} --interval {interval}{dmi_option}",
    ]
    probe = Path(__file__).resolve().parents[1] / "probe.py"
    with (
        nullcontext(subprocess.DEVNULL) if installed else probe.open("rb") as source,
        subprocess.Popen(cmd, stdin=source, stdout=subprocess.PIPE) as client,
    ):
        try:
            if worker:
                worker.process = client
                if worker.cancelled.is_set():
                    return
            for line in client.stdout:
                yield json.loads(line)
        finally:
            if worker:
                worker.process = None
            stop(client)
    raise ConnectionError("SSH feed stopped")


def revision(path: Path) -> str:
    try:
        return hashlib.sha256(path.read_bytes()).hexdigest()
    except FileNotFoundError:
        return "empty"


class Inventory:
    def __init__(self, config: dict, state: Path, path: Path | None = None):
        self.config = config
        self.state = state
        self.path = path or state / "nodes.json"
        self.usage = ProcessUsage()
        self.cpus: set[int] = set()
        self.revision = revision(self.path)
        self.lock = threading.RLock()
        self.running = False
        self.workers: dict[str, Collector] = {}
        self.snapshots = {}
        self.neighbors: dict[str, dict] = {}
        self.load_history = {n["id"]: deque(maxlen=60) for n in config["nodes"]}
        self.history = {n["id"]: deque(maxlen=60) for n in config["nodes"]}

    def bind_service(self) -> None:
        """Called once by the CLI before starting worker threads."""
        self.cpus = allowed_cpus()
        if not self.cpus:
            return
        cpu = self.config.get("serviceCpu")
        if cpu is not None and cpu not in self.cpus:
            logging.warning("Configured CPU unavailable, using automatic selection")
            cpu = None
        try:
            self.set_cpu(cpu)
        except OSError:
            logging.warning("Cannot bind service CPU, keeping inherited affinity")
            self.cpus.clear()

    def set_cpu(self, cpu: int | None) -> None:
        if cpu is None and not self.cpus:
            return
        if cpu is not None and cpu not in self.cpus:
            raise ValueError("CPU unavailable")
        target = {max(self.cpus) if cpu is None else cpu}
        # Linux applies affinity per thread. Include the event loop and existing pool workers.
        changed = {}
        try:
            for task in Path("/proc/self/task").iterdir():
                tid = int(task.name)
                try:
                    old = os.sched_getaffinity(tid)
                    if old != target:
                        os.sched_setaffinity(tid, target)
                        changed[tid] = old
                except ProcessLookupError:
                    continue
        except OSError:
            for tid, mask in changed.items():
                try:
                    os.sched_setaffinity(tid, mask)
                except ProcessLookupError:
                    pass
            raise

    def start(self) -> None:
        with self.lock:
            self.running = True
            for node in self.config["nodes"]:
                if node["id"] in self.workers:
                    continue
                worker = Collector()
                self.workers[node["id"]] = worker
                threading.Thread(target=self.watch, args=(node, worker), daemon=True).start()

    def stop(self) -> None:
        with self.lock:
            self.running = False
            for worker in self.workers.values():
                worker.cancel()
            self.workers.clear()

    def apply(self, config: dict, version: str, replaced: set[str]) -> None:
        with self.lock:
            prior = {n["id"]: n for n in self.config["nodes"]}
            reconnect = {
                n["id"]
                for n in config["nodes"]
                if n["id"] in prior
                and any(n.get(k) != prior[n["id"]].get(k) for k in ("sshUser", "dmiSudo"))
            }
            for key in replaced | reconnect:
                old = self.workers.pop(key, None)
                if old:
                    old.cancel()
                for table in (self.snapshots, self.neighbors, self.load_history, self.history):
                    table.pop(key, None)
            self.config = config
            self.revision = version
            for node in config["nodes"]:
                self.load_history.setdefault(node["id"], deque(maxlen=60))
                self.history.setdefault(node["id"], deque(maxlen=60))
            if self.running:
                self.start()

    def watch(self, node: dict, worker: Collector) -> None:
        interval = self.config["interval"]
        key = node["id"]
        while not worker.cancelled.is_set():
            try:
                if node["source"] == "local":
                    stream = samples(interval, dmi_sudo=node.get("dmiSudo", False))
                elif node["source"] == "ssh":
                    stream = remote_samples(node, interval, worker)
                else:
                    stream = feed_reader(self.state / (key + ".json"), interval, worker)
                with closing(stream):
                    for row in stream:
                        with self.lock:
                            if worker.cancelled.is_set():
                                return
                            self.record(key, row)
                            worker.failed = False
            except (OSError, ValueError, TypeError, IndexError, KeyError) as error:
                if worker.cancelled.is_set():
                    return
                worker.failed = True
                logging.warning("Sampler %s interrupted: %s", key, type(error).__name__)
                worker.cancelled.wait(max(45, interval) if node["source"] == "ssh" else interval)

    def record(self, key: str, row: dict) -> None:
        latest = {**row, "resources": resources(row)}
        point = [row[x] for x in ("stamp", "cpu", "rx", "tx")]
        with self.lock:
            if self.snapshots.get(key, {}).get("stamp") == row["stamp"]:
                return
            if (
                self.history[key]
                and not 0 < point[0] - self.history[key][-1][0] <= self.config["interval"] * 3 + 5
            ):
                self.history[key].clear()
                self.load_history[key].clear()
            if isinstance(row.get("load"), list) and len(row["load"]) == 3:
                self.load_history[key].append([row["stamp"], *row["load"]])
            self.history[key].append(point)
            evidence = latest.pop("_neighbors", {})
            self.neighbors[key] = evidence if isinstance(evidence, dict) else {}
            self.snapshots[key] = latest

    def connections(self, nodes: list[dict]) -> list[dict]:
        """Augment known connections only for fresh, unique and reciprocal LLDP matches."""
        links = [
            {k: link[k] for k in ("kind", "from", "to", "fromPort", "toPort") if k in link}
            for link in self.config.get("links", [])
        ]
        manual = {endpoint for link in links for endpoint in (link["from"], link["to"])}
        by_mac: dict[str, list[tuple[str, str, str]]] = {}
        with self.lock:
            for node in nodes:
                row = self.snapshots.get(node["id"])
                if not node["online"] or not row or row["stamp"] != node["metrics"]["stamp"]:
                    continue
                keys = {
                    r["key"]
                    for r in row["resources"]
                    if r["group"] in {"RDMA", "NIC"} and not r.get("down")
                }
                for key, pair in self.neighbors.get(node["id"], {}).items():
                    if (
                        key not in keys
                        or not isinstance(pair, list)
                        or len(pair) != 2
                        or not all(isinstance(v, str) for v in pair)
                    ):
                        continue
                    endpoint = node["id"] + ":" + key
                    by_mac.setdefault(pair[0], []).append((endpoint, pair[1], node["id"]))
        for mac, records in by_mac.items():
            if len(records) != 1:
                continue
            a, neighbor, source = records[0]
            reverse = by_mac.get(neighbor, [])
            if len(reverse) != 1:
                continue
            b, other, target = reverse[0]
            if source != target and mac == other and a < b and not manual.intersection((a, b)):
                links.append({"from": a, "to": b, "kind": "Ethernet", "source": "LLDP"})
        return links

    def view(self, now: int) -> list[dict]:
        data = []
        with self.lock:
            for node in self.config["nodes"]:
                key = node["id"]
                sample = self.snapshots.get(key)
                online = bool(
                    sample and -5 <= now - sample["stamp"] <= self.config["interval"] * 3 + 5
                )
                data.append(
                    dict(
                        id=key,
                        name=node["name"],
                        cluster=node.get("cluster", self.config["title"]),
                        address=node["address"],
                        online=online,
                        retrying=key in self.workers and self.workers[key].failed,
                        history=list(self.history[key]),
                        loadHistory=list(self.load_history[key]),
                        metrics=sample,
                    )
                )
        return data


def store_feed(directory: Path, key: str, data: str) -> None:
    row = json.loads(data)
    if not isinstance(row, dict) or not isinstance(row.get("stamp"), int):
        raise ValueError("Invalid snapshot")
    resources(row)
    pending = directory / f".{key}-{os.getpid()}.new"
    pending.write_text(json.dumps(row, allow_nan=False), encoding="utf-8")
    pending.replace(directory / f"{key}.json")
