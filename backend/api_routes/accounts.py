"""Access and profile endpoints. Only the server reads saved staff numbers."""

import re
import secrets

from fastapi import APIRouter, Request, Response
from pydantic import BaseModel, ConfigDict, Field

from backend.dependencies import Admin, Client, Store, session_token
from backend.services.accounts import SESSION_SECONDS, fingerprint

router = APIRouter()


class Profile(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    name: str = Field(max_length=32)
    staff: str = Field(default="", max_length=32)


class Login(Profile):
    password: str = Field(default="", max_length=128)


class Password(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    current: str = Field(max_length=128)
    new: str = Field(max_length=128)


@router.get("/session")
def session(request: Request, store: Store) -> dict:
    user = store.accounts.lookup(session_token(request))
    return {"user": user.public() if user else None}


@router.post("/login")
def login(request: Request, response: Response, payload: Login, store: Store) -> dict:
    device = request.cookies.get("nb_owner", "")
    if not re.fullmatch(r"[a-f0-9]{64}", device):
        device = secrets.token_hex(32)
    user, token = store.accounts.login(
        fingerprint(device), payload.name, payload.staff, payload.password
    )
    response.set_cookie(
        "nb_session", token, path="/api", httponly=True, samesite="strict", max_age=SESSION_SECONDS
    )
    response.set_cookie(
        "nb_owner", device, path="/api", httponly=True, samesite="strict", max_age=15552000
    )
    return {"user": user.public()}


@router.post("/logout")
def logout(request: Request, response: Response, store: Store) -> dict:
    store.accounts.logout(session_token(request))
    response.delete_cookie("nb_session", path="/api", httponly=True, samesite="strict")
    return {"user": None}


@router.post("/profile")
def profile(payload: Profile, store: Store, user: Client) -> dict:
    return {"user": store.accounts.edit(user, payload.name, payload.staff).public()}


@router.post("/admin/password")
def password(request: Request, payload: Password, store: Store, user: Admin) -> dict:
    store.accounts.change_password(payload.current, payload.new, session_token(request))
    return {"user": user.public()}
