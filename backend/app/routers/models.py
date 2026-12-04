"""GET /models — the models loaded in memory and which one is active (login required)."""
from __future__ import annotations

from fastapi import APIRouter, Request

from ..core.deps import CurrentUser
from ..services.predictions import get_registry

router = APIRouter(prefix="/models", tags=["models"])


@router.get("")
async def list_models(request: Request, user: CurrentUser):
    registry = get_registry(request)
    return {"active": registry.active_key,
            "preprocess_loaded": registry.preprocess is not None,
            "models": [m.info() for m in registry.models.values()]}
