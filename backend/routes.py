"""Use Vite's manifest at request time so a refresh picks up the latest build."""

import json
from pathlib import Path

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import HTMLResponse
from fastapi.templating import Jinja2Templates

BASE = Path(__file__).resolve().parents[1]
STATIC = BASE / "static"
MANIFEST = STATIC / "dist" / ".vite" / "manifest.json"
templates = Jinja2Templates(directory=BASE / "templates")
router = APIRouter()


def assets() -> dict:
    try:
        manifest = json.loads(MANIFEST.read_bytes())
        main = manifest["frontend/main.ts"]
        css = list(
            dict.fromkeys(
                [
                    *main.get("css", []),
                    *(v["file"] for v in manifest.values() if v["file"].endswith(".css")),
                ]
            )
        )
        if not css or not all((STATIC / "dist" / v["file"]).is_file() for v in manifest.values()):
            raise ValueError("incomplete build")
        return dict(
            entry="/static/dist/" + main["file"], styles=["/static/dist/" + name for name in css]
        )
    except (OSError, KeyError, ValueError) as error:
        raise HTTPException(503, "请先构建前端资源") from error


@router.get("/")
@router.get("/topology")
@router.get("/calendar")
@router.get("/mine")
def board(request: Request) -> HTMLResponse:
    return templates.TemplateResponse(request=request, name="index.html", context=assets())
