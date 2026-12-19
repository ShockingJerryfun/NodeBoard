"""Public API assembly and versioned contract for clients."""

from pathlib import Path

from fastapi import APIRouter
from fastapi.responses import FileResponse

from .api_routes import accounts, environment, inventory, reservations

router = APIRouter(prefix="/api/v1")
router.include_router(accounts.router)
router.include_router(environment.router)
router.include_router(inventory.router)
router.include_router(reservations.router)


@router.get("/openapi.json")
def specification() -> FileResponse:
    return FileResponse(Path(__file__).with_name("openapi.json"), media_type="application/json")
