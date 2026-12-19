import time
from typing import Annotated

from fastapi import APIRouter, Depends, Request

from backend.dependencies import Client, Store
from backend.services.availability import available

router = APIRouter()


def snapshot(store: Store, client: Client) -> dict:
    now = int(time.time())
    pool = store.inventory
    with pool.lock:
        nodes = pool.view(now)
        links = pool.connections(nodes)
        service = pool.usage.sample()
        service["autoCpu"] = max(pool.cpus, default=None)
    return dict(
        title=pool.config["title"],
        at=now,
        service=service,
        interval=pool.config["interval"],
        nodes=nodes,
        links=links,
        bookings=store.calendar.list_for(client.owner, now),
    )


State = Annotated[dict, Depends(snapshot)]


@router.get("/state")
def status(state: State) -> dict:
    return state


@router.get("/availability")
def availability(request: Request, state: State) -> dict:
    return available(state, request.url.query)


@router.get("/reservations")
def reservations(state: State) -> dict:
    return {"at": state["at"], "bookings": state["bookings"]}
