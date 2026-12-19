"""Accept metrics on standard input from an approved SSH session."""

import argparse
import os
import sys
from pathlib import Path

from .probe import allowed_cpus, bind_background
from .services.inventory import read_config, store_feed


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("node")
    parser.add_argument("--config", type=Path, default=Path("nodes.json"))
    parser.add_argument("--state", type=Path, default=Path("state"))
    args = parser.parse_args()
    allowed = allowed_cpus()

    def configure() -> int:
        stamp = args.config.stat().st_mtime_ns
        config = read_config(args.config)
        if not any(n["id"] == args.node and n["source"] == "feed" for n in config["nodes"]):
            parser.error("This feed does not exist")
        bind_background(allowed, config.get("serviceCpu"))
        return stamp

    version = configure()
    os.umask(0o077)
    args.state.mkdir(exist_ok=True)
    for line in sys.stdin:
        if len(line) > 200_000:
            parser.error("Metric payload too large")
        if args.config.stat().st_mtime_ns != version:
            version = configure()
        store_feed(args.state, args.node, line)


if __name__ == "__main__":
    main()
