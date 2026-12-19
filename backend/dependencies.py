"""Client identity and application services shared by the API routes."""

import re
from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, Request

from .services.accounts import Accounts, User
from .services.bookings import Calendar, RequestError
from .services.inventory import Inventory


@dataclass(frozen=True)
class Services:
    inventory: Inventory
    calendar: Calendar
    accounts: Accounts


def services(request: Request) -> Services:
    return request.app.state.services


Store = Annotated[Services, Depends(services)]


def session_token(request: Request) -> str:
    return request.cookies.get("nb_session", "")


def logged_in(request: Request, store: Store) -> User:
    user = store.accounts.lookup(session_token(request))
    if user is None:
        raise RequestError("请先登录", 401)
    return user


Client = Annotated[User, Depends(logged_in)]


def administrator(user: Client) -> User:
    if not user.admin:
        raise RequestError("仅管理员可以执行此操作", 403)
    return user


Admin = Annotated[User, Depends(administrator)]


def validate_write(request: Request) -> None:
    headers = request.headers
    origin = headers.get("origin")
    agent = not origin and headers.get("x-nodeboard-client") == "agent"
    same_site = origin == "http://" + headers.get("host", "")
    if (
        not (agent or same_site)
        or headers.get("content-type", "").partition(";")[0].strip().lower() != "application/json"
    ):
        raise RequestError("请通过本机入口提交 JSON 请求", 403)
    if agent and not headers.get("idempotency-key"):
        raise RequestError("Agent 需要提供 Idempotency-Key 请求编号")
    length = headers.get("content-length", "")
    if (
        not re.fullmatch("[0-9]{1,5}", length)
        or int(length) > 16384
        or "transfer-encoding" in headers
    ):
        raise RequestError("请求体过大", 413)
