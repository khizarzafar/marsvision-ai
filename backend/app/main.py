"""MarsVision AI — FastAPI application entry point.

Run (from the backend folder):  .venv\\Scripts\\python -m uvicorn app.main:app --port 8000

What happens at startup (the "lifespan"):
  1. connect to MongoDB and create indexes,
  2. load every model checkpoint and the saved preprocessing transformers ONCE into
     `app.state.registry` (pipeline/model.py). Requests reuse them; nothing is loaded per
     request, which would take seconds each time.
At shutdown the database connection is closed.
"""
from __future__ import annotations

import logging
import time
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from . import db as database
from .core.config import get_settings
from .core.security import utcnow
from .errors import register_exception_handlers
from .routers import admin, auth, jobs, metrics, models, predictions, predict, public
from .seed import seed_if_empty

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("marsvision")


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    for folder in (settings.storage_dir, settings.logs_dir, settings.artifacts_dir):
        folder.mkdir(parents=True, exist_ok=True)
    app.state.db = await database.connect()
    log.info("Connected to MongoDB database '%s'", settings.mongodb_db)
    await seed_if_empty(app.state.db)  # demo metrics on a fresh machine (see app/seed.py)

    app.state.registry = None
    if settings.load_models:
        from pipeline.model import ModelRegistry  # imported here: torch is slow to import

        registry = ModelRegistry(settings)
        registry.load_all()  # <-- the one and only time the models are loaded
        await registry.load_finetuned(app.state.db)
        app.state.registry = registry
        log.info("Models ready: %s (active: %s)", ", ".join(registry.keys()), registry.active_key)
    yield
    await database.close()


app = FastAPI(
    title="MarsVision AI API",
    description="Terrain segmentation of Mars rover NavCam images: auth, predictions, metrics.",
    version="1.0.0",
    lifespan=lifespan,
)

# CORS: browsers may call this API from the frontend origin only.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[get_settings().frontend_origin],
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)

register_exception_handlers(app)


@app.middleware("http")
async def request_logger(request: Request, call_next):
    """Log method, path, status and duration of every request to the `logs` collection.

    Only the path is logged: never bodies, query strings or headers, so passwords and
    tokens can't end up in the log.
    """
    start = time.perf_counter()
    response = await call_next(request)
    duration_ms = round((time.perf_counter() - start) * 1000, 1)
    path = request.url.path
    if path not in ("/health", "/docs", "/openapi.json", "/favicon.ico") and request.method != "OPTIONS":
        db = getattr(request.app.state, "db", None)
        if db is not None:
            level = "error" if response.status_code >= 500 else (
                "warning" if response.status_code >= 400 else "info")
            try:
                await db.logs.insert_one({
                    "ts": utcnow(), "type": "request", "level": level, "method": request.method,
                    "path": path, "status": response.status_code, "duration_ms": duration_ms,
                    "user_id": getattr(request.state, "user_id", None),
                    "ip": request.client.host if request.client else None})
            except Exception:
                log.exception("Could not write request log")
    return response


@app.get("/health", tags=["public"])
async def health(request: Request):
    registry = request.app.state.registry
    return {"status": "ok", "models_loaded": registry is not None,
            "active_model": registry.active_key if registry else None}


for r in (auth.router, predict.router, predictions.router, metrics.router, models.router,
          public.router, admin.router, jobs.router):
    app.include_router(r)
