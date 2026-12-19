"""Administrator-only environment configuration."""

from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict, Field

from backend.dependencies import Admin, Store
from backend.services.environment import configure, environment

router = APIRouter(prefix="/admin")


class Node(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    id: str | None = None
    name: str = Field(min_length=1, max_length=64)
    address: str = Field(max_length=128)
    sshUser: str = Field(default="", max_length=64)
    dmiSudo: bool = False
    source: Literal["ssh", "local", "feed"] = "ssh"


class Settings(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    revision: str
    serviceCpu: int | None = Field(default=None, ge=0)
    nodes: list[Node] = Field(min_length=1, max_length=96)


@router.get("/nodes")
def settings(store: Store, user: Admin) -> dict:
    return environment(store.inventory)


@router.post("/nodes")
def save(payload: Settings, store: Store, user: Admin) -> dict:
    return configure(
        store.inventory,
        store.calendar,
        payload.revision,
        [row.model_dump(exclude_unset=True) | {"source": row.source} for row in payload.nodes],
        **payload.model_dump(include={"serviceCpu"}, exclude_unset=True),
    )
