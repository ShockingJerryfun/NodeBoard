"""NodeBoard web application and command line entry point."""

import argparse
import os
import re
import sqlite3
import sys
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from getpass import getpass
from pathlib import Path

import uvicorn
from fastapi import FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from backend import api, routes
from backend.dependencies import Services, validate_write
from backend.services.accounts import Accounts
from backend.services.bookings import Calendar, RequestError
from backend.services.inventory import Inventory, read_config


def failure(message: str, status: int) -> JSONResponse:
    return JSONResponse({"error": message}, status_code=status)


async def local_client(
    request: Request, call_next: Callable[[Request], Awaitable[Response]]
) -> Response:
    if not re.fullmatch(
        r"(?:127\.0\.0\.1|localhost)(?::[0-9]{1,5})?", request.headers.get("host", "")
    ):
        return failure("仅允许本机入口", 403)
    try:
        if request.method == "POST":
            validate_write(request)
        response = await call_next(request)
    except RequestError as error:
        return failure(str(error), error.status)
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
        "frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
    )
    return response


def initial_admin_password(password_file: Path | None = None) -> str:
    """Read the administrator password only when creating a new account database."""
    if password_file is not None:
        try:
            return password_file.read_text(encoding="utf-8").rstrip("\r\n")
        except (OSError, UnicodeError) as error:
            raise ValueError("无法读取管理员密码文件，请检查文件权限与 UTF-8 编码") from error
    if not sys.stdin.isatty():
        raise ValueError("首次启动请在终端设置管理员密码，或指定 --admin-password-file")
    password = getpass("设置 Administrator 密码（8 至 128 位）: ")
    if password != getpass("再次输入密码: "):
        raise ValueError("两次输入的密码不一致")
    return password


def create_app(
    inventory: Inventory,
    calendar: Calendar,
    *,
    sample: bool = True,
    initial_password: Callable[[], str] = initial_admin_password,
) -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        if sample:
            inventory.start()
        try:
            yield
        finally:
            if sample:
                inventory.stop()

    app = FastAPI(
        title="NodeBoard", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None
    )
    app.state.services = Services(
        inventory, calendar, Accounts(inventory.state / "accounts.sqlite", initial_password)
    )
    app.middleware("http")(local_client)

    @app.exception_handler(RequestError)
    async def invalid(request: Request, error: RequestError) -> JSONResponse:
        return failure(str(error), error.status)

    @app.exception_handler(RequestValidationError)
    async def malformed(request: Request, error: RequestValidationError) -> JSONResponse:
        return failure("请求格式错误，请检查资源、人员与起止时间", 400)

    @app.exception_handler(sqlite3.Error)
    async def unavailable(request: Request, error: sqlite3.Error) -> JSONResponse:
        return failure("预约数据暂时不可用，请刷新确认", 503)

    app.include_router(api.router)
    app.include_router(routes.router)
    app.mount("/static", StaticFiles(directory=routes.STATIC), name="static")
    return app


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--config", type=Path, default=Path("nodes.json"))
    parser.add_argument("--state", type=Path, default=Path("state"))
    parser.add_argument("--port", type=int, default=18520)
    parser.add_argument("--admin-password-file", type=Path, help="首次初始化时从文件读取管理员密码")
    args = parser.parse_args()
    os.umask(0o077)
    config = (
        read_config(args.config)
        if args.config.exists()
        else dict(title="NodeBoard", interval=10, nodes=[])
    )
    args.state.mkdir(parents=True, exist_ok=True)
    inventory = Inventory(config, args.state, args.config)
    calendar = Calendar(args.state / "calendar.sqlite")
    try:
        app = create_app(
            inventory,
            calendar,
            initial_password=lambda: initial_admin_password(args.admin_password_file),
        )
    except ValueError as error:
        parser.error(str(error))
    inventory.bind_service()
    uvicorn.run(
        app,
        host="127.0.0.1",
        port=args.port,
        proxy_headers=False,
        access_log=False,
    )


if __name__ == "__main__":
    main()
