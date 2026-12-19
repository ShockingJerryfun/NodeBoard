"""NodeBoard JSON v1. Public keys are unique across the whole dashboard."""

from urllib.parse import parse_qs

from .bookings import RequestError, cpus, intersects, interval


def available(state: dict, query: str) -> dict:
    try:
        params = parse_qs(query, strict_parsing=True, max_num_fields=2)
        values = {k: int(params[k][0]) for k in ("start", "end")}
    except (KeyError, ValueError) as error:
        raise RequestError("start 和 end 需为 Unix 秒") from error
    start, end = interval(values, state["at"])
    bookings = [
        b for b in state["bookings"] if not b["released"] and b["start"] < end and b["end"] > start
    ]
    resources = []
    for node in state["nodes"]:
        for r in (node["metrics"] or {}).get("resources", []):
            key = node["id"] + ":" + r["key"]
            conflicts = [b["id"] for b in bookings if intersects([key], b["keys"])]
            details = {}
            if r["group"] == "cpu":
                spec = next(
                    g["cpus"] for g in node["metrics"]["nodes"] if r["key"] == "numa" + str(g["id"])
                )
                details["freeCpus"] = [
                    cpu
                    for cpu in cpus(spec)
                    if node["online"]
                    and not any(
                        intersects([f"{key}/cpu{cpu}"], b["keys"])
                        for b in bookings
                        if b["id"] in conflicts
                    )
                ]
            if r["group"] == "gpu":
                details["telemetry"] = next(
                    g for g in node["metrics"]["gpus"] if r["key"] == g["key"]
                )
            resources.append(
                dict(
                    **details,
                    key=key,
                    label=r["label"],
                    group=r["group"],
                    conflicts=conflicts,
                    bookable=node["online"] and not r.get("down") and not conflicts,
                    offline=not node["online"],
                    down=r.get("down", False),
                )
            )
    return dict(
        at=state["at"],
        start=start,
        end=end,
        resources=resources,
        bookings=bookings,
        offline=[n["id"] for n in state["nodes"] if not n["online"]],
    )
