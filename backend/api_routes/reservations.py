import time
from typing import Annotated, Literal

from fastapi import APIRouter, Path, Request
from pydantic import BaseModel, ConfigDict, Field

from backend.dependencies import Client, Services, Store
from backend.services.accounts import User

router = APIRouter(prefix="/reservations")


class Period(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    keys: list[str]
    start: int
    end: int


class Reservation(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    keys: list[str]
    purpose: str
    start: int | None = None
    end: int | None = None
    durationMinutes: int | None = None


class Batch(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    slots: list[Period] = Field(min_length=1, max_length=64)
    purpose: str


Receipt = dict[str, int | list[int]]


def write(request: Request, store: Services, client: User, command: dict) -> Receipt:
    with store.inventory.lock:
        now = int(time.time())
        key = store.calendar.update(
            command,
            client.owner,
            store.inventory.view(now),
            now,
            request.headers.get("idempotency-key", ""),
        )
    return {"ids": key} if isinstance(key, list) else {"id": key}


@router.post("")
def create(request: Request, payload: Reservation, store: Store, client: Client) -> Receipt:
    return write(
        request,
        store,
        client,
        dict(
            payload.model_dump(exclude_unset=True),
            name=client.name,
            staff=client.staff,
            action="create",
        ),
    )


@router.post("/batch")
def batch(request: Request, payload: Batch, store: Store, client: Client) -> Receipt:
    return write(
        request,
        store,
        client,
        dict(payload.model_dump(), name=client.name, staff=client.staff, action="batch"),
    )


@router.post("/{key}/{action}")
def change(
    request: Request,
    key: Annotated[int, Path(gt=0, le=10**18 - 1)],
    action: Literal["release", "extend"],
    payload: dict,
    store: Store,
    client: Client,
) -> Receipt:
    return write(request, store, client, dict(id=key, action=action))
