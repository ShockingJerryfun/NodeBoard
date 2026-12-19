"""Optional local SSH connection for a dashboard node and extra read-only probes."""

import argparse
import logging
import re
import shlex
import signal
import subprocess
import threading

SSH = [
    "ssh",
    "-T",
    "-o",
    "BatchMode=yes",
    "-o",
    "StrictHostKeyChecking=yes",
    "-o",
    "UpdateHostKeys=no",
    "-o",
    "ConnectTimeout=8",
    "-o",
    "ServerAliveInterval=15",
    "-o",
    "ServerAliveCountMax=3",
    "-o",
    "ForwardAgent=no",
]


def stop(process: subprocess.Popen) -> None:
    if process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=4)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


def relay(args: argparse.Namespace, key: str, source: str, finished: threading.Event) -> None:
    directory = shlex.quote(args.directory)
    probe = f"cd {directory} && exec /usr/bin/python3 -IBu probe.py --interval {args.interval}"
    if key in args.dmi_sudo_feed:
        probe += " --dmi-sudo"
    feed = f"cd {directory} && exec /usr/bin/python3 -B -m backend.feed {key}"
    while not finished.is_set():
        with subprocess.Popen(
            [*SSH, source, probe], stdout=subprocess.PIPE, stdin=subprocess.DEVNULL
        ) as src:
            with subprocess.Popen([*SSH, args.hub, feed], stdin=src.stdout) as dest:
                src.stdout.close()
                while src.poll() is None and dest.poll() is None and not finished.wait(1):
                    continue
                stop(src)
                stop(dest)
        if not finished.is_set():
            logging.warning("Feed %s disconnected. Next attempt in 45s", key)
            finished.wait(45)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("hub", help="SSH alias for the dashboard server")
    parser.add_argument("--directory", required=True, help="Remote project directory")
    parser.add_argument("--feed", nargs=2, metavar=("ID", "SSH_ALIAS"), action="append", default=[])
    parser.add_argument("--dmi-sudo-feed", action="append", default=[], metavar="ID")
    parser.add_argument("--interval", type=int, default=10)
    parser.add_argument("--port", type=int, default=18520)
    args = parser.parse_args()
    if not all(
        re.fullmatch(r"[A-Za-z0-9_][A-Za-z0-9_.-]*", x)
        for x in [args.hub, *(entry[1] for entry in args.feed)]
    ):
        parser.error("Use simple SSH aliases")
    if not all(re.fullmatch(r"[A-Za-z0-9_-]{1,32}", key) for key, _ in args.feed):
        parser.error("Invalid node id")
    if not set(args.dmi_sudo_feed).issubset({key for key, _ in args.feed}):
        parser.error("Unknown feed")
    if not args.directory.startswith("/") or not 5 <= args.interval <= 300:
        parser.error("Use an absolute directory and a sampling interval of 5 to 300s")
    done = threading.Event()
    signal.signal(signal.SIGTERM, lambda *_: done.set())
    signal.signal(signal.SIGINT, lambda *_: done.set())
    bind = f"127.0.0.1:{args.port}"
    threads = [
        threading.Thread(target=relay, args=(args, key, alias, done)) for key, alias in args.feed
    ]
    with subprocess.Popen(
        [*SSH, "-o", "ExitOnForwardFailure=yes", "-NL", bind + ":" + bind, args.hub],
        stdin=subprocess.DEVNULL,
    ) as tunnel:
        for worker in threads:
            worker.start()
        while tunnel.poll() is None and not done.wait(1):
            continue
        unexpected = not done.is_set()
        done.set()
        stop(tunnel)
        for worker in threads:
            worker.join()
    if unexpected:
        raise SystemExit("The dashboard SSH connection ended")


if __name__ == "__main__":
    main()
