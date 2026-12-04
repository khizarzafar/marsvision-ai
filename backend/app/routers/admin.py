"""Admin-only routes (requirement C4). A logged-in user without the admin role gets 403.

Users        GET /admin/users   PATCH /admin/users/{id}   DELETE /admin/users/{id}
Logs         GET /admin/logs              every user's requests and events
Predictions  GET /admin/predictions       every user's predictions
Model        POST /admin/models/reload    reload checkpoints from disk
             PUT  /admin/models/active    switch the model used by default
             POST /admin/models/finetune  "retrain": fine-tune a decoder (background job)
Pipeline     POST /admin/pipeline/run     run pipeline stages (background job)
             GET  /admin/jobs             recent jobs
"""
from __future__ import annotations

import re
from typing import Annotated, Literal

from fastapi import APIRouter, Query, Request, status
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from ..audit import log_event
from ..core.deps import AdminUser, Db, parse_object_id
from ..errors import Conflict, Forbidden, NotFound, Unprocessable
from ..schemas.auth import UserOut, UserUpdate
from ..services import predictions as svc
from ..services.jobs import STAGES, finetune_work, jobs, pipeline_work

router = APIRouter(prefix="/admin", tags=["admin"])


# ---------------------------------------------------------------------------------------
# users
# ---------------------------------------------------------------------------------------
@router.get("/users")
async def list_users(admin: AdminUser, db: Db,
                     q: Annotated[str | None, Query(max_length=60)] = None,
                     role: Literal["user", "admin"] | None = None,
                     skip: Annotated[int, Query(ge=0)] = 0,
                     limit: Annotated[int, Query(ge=1, le=100)] = 50):
    flt: dict = {}
    if q:
        rx = {"$regex": re.escape(q), "$options": "i"}
        flt["$or"] = [{"username": rx}, {"email": rx}]
    if role:
        flt["role"] = role
    total = await db.users.count_documents(flt)
    users = []
    async for u in db.users.find(flt).sort("created_at", -1).skip(skip).limit(limit):
        count = await db.predictions.count_documents({"user_id": u["_id"]})
        users.append(UserOut.from_doc(u, prediction_count=count))
    return {"items": users, "total": total, "skip": skip, "limit": limit}


@router.patch("/users/{user_id}", response_model=UserOut)
async def update_user(user_id: str, body: UserUpdate, admin: AdminUser, db: Db):
    oid = parse_object_id(user_id, "user id")
    if oid == admin["_id"] and (body.role == "user" or body.is_active is False):
        raise Forbidden("You can't demote or disable your own account")
    changes = body.model_dump(exclude_none=True)
    if not changes:
        raise Unprocessable("Nothing to change")
    user = await db.users.find_one_and_update({"_id": oid}, {"$set": changes}, return_document=True)
    if user is None:
        raise NotFound("User not found")
    if changes.get("is_active") is False:  # log them out everywhere
        await db.refresh_tokens.delete_many({"user_id": oid})
    await log_event(db, "admin_user_updated", user_id=str(admin["_id"]), username=admin["username"],
                    details={"target": user["username"], "changes": changes})
    return UserOut.from_doc(user)


@router.delete("/users/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_user(user_id: str, admin: AdminUser, db: Db):
    oid = parse_object_id(user_id, "user id")
    if oid == admin["_id"]:
        raise Forbidden("You can't delete your own account")
    user = await db.users.find_one({"_id": oid})
    if user is None:
        raise NotFound("User not found")
    async for p in db.predictions.find({"user_id": oid}, {"_id": 1}):
        await svc.delete_files(p["_id"])
    await db.predictions.delete_many({"user_id": oid})
    await db.refresh_tokens.delete_many({"user_id": oid})
    await db.users.delete_one({"_id": oid})
    await log_event(db, "admin_user_deleted", user_id=str(admin["_id"]), username=admin["username"],
                    details={"target": user["username"]})


# ---------------------------------------------------------------------------------------
# logs and predictions of every user
# ---------------------------------------------------------------------------------------
@router.get("/logs")
async def list_logs(admin: AdminUser, db: Db,
                    type: Literal["request", "event"] | None = None,
                    level: Literal["info", "warning", "error"] | None = None,
                    username: Annotated[str | None, Query(max_length=30)] = None,
                    skip: Annotated[int, Query(ge=0)] = 0,
                    limit: Annotated[int, Query(ge=1, le=200)] = 50):
    flt: dict = {}
    if type:
        flt["type"] = type
    if level:
        flt["level"] = level
    if username:
        u = await db.users.find_one({"username": username.lower()}, {"_id": 1})
        flt["$or"] = [{"username": username.lower()}]
        if u:  # request lines only store the user id
            flt["$or"].append({"user_id": str(u["_id"])})
    total = await db.logs.count_documents(flt)
    items = []
    async for d in db.logs.find(flt).sort("ts", -1).skip(skip).limit(limit):
        d["id"] = str(d.pop("_id"))
        items.append(d)
    return {"items": items, "total": total, "skip": skip, "limit": limit}


@router.get("/predictions")
async def all_predictions(admin: AdminUser, db: Db,
                          username: Annotated[str | None, Query(max_length=30)] = None,
                          skip: Annotated[int, Query(ge=0)] = 0,
                          limit: Annotated[int, Query(ge=1, le=100)] = 20):
    flt = {"username": username.lower()} if username else {}
    total = await db.predictions.count_documents(flt)
    cursor = db.predictions.find(flt).sort("created_at", -1).skip(skip).limit(limit)
    items = [svc.summary_from_doc(d, with_username=True) async for d in cursor]
    return {"items": items, "total": total, "skip": skip, "limit": limit}


# ---------------------------------------------------------------------------------------
# model management
# ---------------------------------------------------------------------------------------
class ActiveModelBody(BaseModel):
    key: str = Field(min_length=1, max_length=80)


class FinetuneBody(BaseModel):
    base_key: str = Field(min_length=1, max_length=80)
    steps: int = Field(default=200, ge=10, le=2000)


class PipelineBody(BaseModel):
    stages: list[Literal["gather", "clean", "features", "evaluate"]] = Field(min_length=1)
    models: list[str] | None = None
    include_train: bool = True
    limit: int | None = Field(default=None, ge=5, le=2000)


@router.post("/models/reload")
async def reload_models(request: Request, admin: AdminUser, db: Db):
    registry = svc.get_registry(request)
    if jobs.is_busy():
        raise Conflict("A background job is running; reload after it finishes")
    keys = await run_in_threadpool(registry.reload)
    await registry.load_finetuned(db)
    await log_event(db, "admin_models_reloaded", user_id=str(admin["_id"]), username=admin["username"])
    return {"active": registry.active_key, "models": [m.info() for m in registry.models.values()],
            "reloaded": keys}


@router.put("/models/active")
async def set_active_model(body: ActiveModelBody, request: Request, admin: AdminUser, db: Db):
    registry = svc.get_registry(request)
    try:
        registry.set_active(body.key)
    except KeyError:
        raise NotFound(f"Model '{body.key}' is not loaded")
    await db.settings.update_one({"_id": "active_model"}, {"$set": {"key": body.key}}, upsert=True)
    await log_event(db, "admin_active_model", user_id=str(admin["_id"]), username=admin["username"],
                    details={"key": body.key})
    return {"active": registry.active_key}


def _require_idle():
    if jobs.is_busy():
        raise Conflict("Another background job is still running")


@router.post("/models/finetune", status_code=status.HTTP_202_ACCEPTED)
async def start_finetune(body: FinetuneBody, request: Request, admin: AdminUser, db: Db):
    registry = svc.get_registry(request)
    _require_idle()
    if body.base_key not in registry.keys():
        raise NotFound(f"Model '{body.base_key}' is not loaded")
    from pipeline.common import get_paths
    if not (get_paths().processed / "images_train.npy").exists():
        raise Conflict("Run the pipeline (gather, clean, features) first: no training images yet")
    job_id = jobs.start("finetune", body.model_dump(), admin, finetune_work(registry))
    await log_event(db, "admin_finetune_started", user_id=str(admin["_id"]), username=admin["username"],
                    details={**body.model_dump(), "job_id": job_id})
    return {"job_id": job_id}


@router.post("/pipeline/run", status_code=status.HTTP_202_ACCEPTED)
async def run_pipeline(body: PipelineBody, request: Request, admin: AdminUser, db: Db):
    _require_idle()
    registry = request.app.state.registry
    if "evaluate" in body.stages and registry is None:
        raise Conflict("Models are not loaded, so evaluation can't run")
    params = body.model_dump()
    params["stages"] = [s for s in STAGES if s in body.stages]
    job_id = jobs.start("pipeline", params, admin, pipeline_work(registry))
    await log_event(db, "admin_pipeline_started", user_id=str(admin["_id"]), username=admin["username"],
                    details={"stages": params["stages"], "job_id": job_id})
    return {"job_id": job_id}


@router.get("/jobs")
async def list_jobs(admin: AdminUser, db: Db, limit: Annotated[int, Query(ge=1, le=50)] = 10):
    items = []
    async for d in db.jobs.find({}, {"result.summaries.evaluate.models": 0}).sort("created_at", -1).limit(limit):
        d["id"] = str(d.pop("_id"))
        items.append(d)
    return {"items": items, "running": jobs.running_id}
