"""Prediction history — full CRUD on the `predictions` collection (requirement B6).

Create  POST   /predict, /predict/sample, /predict/compare   (see predict.py)
Read    GET    /predictions?skip=&limit=&sort=&q=&model=&kind=   (query parameters)
        GET    /predictions/{id}                                  (path parameter)
Update  PUT    /predictions/{id}     replace title and notes
Delete  DELETE /predictions/{id}

A user only ever sees and changes their own predictions: every query includes the user id,
so someone else's id gives 404 (we don't even reveal that it exists).
"""
from __future__ import annotations

import re
from typing import Annotated, Literal

from fastapi import APIRouter, Query, status

from ..audit import log_event
from ..core.deps import CurrentUser, Db, parse_object_id
from ..core.security import utcnow
from ..errors import NotFound
from ..schemas.predictions import PredictionDetail, PredictionList, PredictionUpdate
from ..services import predictions as svc

router = APIRouter(prefix="/predictions", tags=["predictions"])

SORTS = {"-created_at": [("created_at", -1)], "created_at": [("created_at", 1)],
         "title": [("title", 1), ("created_at", -1)], "-confidence": [("output.confidence", -1)],
         "confidence": [("output.confidence", 1)]}
SortOption = Literal["-created_at", "created_at", "title", "-confidence", "confidence"]


def build_filter(base: dict, q: str | None, model: str | None, kind: str | None) -> dict:
    flt = dict(base)
    if q:
        # re.escape: the search text is matched literally, never as a pattern
        flt["$or"] = [{"title": {"$regex": re.escape(q), "$options": "i"}},
                      {"notes": {"$regex": re.escape(q), "$options": "i"}}]
    if model:
        flt["output.model_key"] = model
    if kind:
        flt["kind"] = kind
    return flt


@router.get("", response_model=PredictionList)
async def list_predictions(
    user: CurrentUser, db: Db,
    skip: Annotated[int, Query(ge=0, le=100_000)] = 0,
    limit: Annotated[int, Query(ge=1, le=100)] = 12,
    sort: SortOption = "-created_at",
    q: Annotated[str | None, Query(max_length=80)] = None,
    model: Annotated[str | None, Query(max_length=80)] = None,
    kind: Literal["single", "compare"] | None = None,
):
    flt = build_filter({"user_id": user["_id"]}, q, model, kind)
    total = await db.predictions.count_documents(flt)
    cursor = db.predictions.find(flt).sort(SORTS[sort]).skip(skip).limit(limit)
    items = [svc.summary_from_doc(d) async for d in cursor]
    return {"items": items, "total": total, "skip": skip, "limit": limit}


async def _own(db, user, pred_id: str) -> dict:
    doc = await db.predictions.find_one({"_id": parse_object_id(pred_id, "prediction id"),
                                         "user_id": user["_id"]})
    if doc is None:
        raise NotFound("Prediction not found")
    return doc


@router.get("/{pred_id}", response_model=PredictionDetail)
async def get_prediction(pred_id: str, user: CurrentUser, db: Db):
    return await svc.detail_from_doc(await _own(db, user, pred_id))


@router.put("/{pred_id}", response_model=PredictionDetail)
async def update_prediction(pred_id: str, body: PredictionUpdate, user: CurrentUser, db: Db):
    doc = await _own(db, user, pred_id)
    changes = {"title": body.title, "notes": body.notes, "updated_at": utcnow()}
    await db.predictions.update_one({"_id": doc["_id"]}, {"$set": changes})
    doc.update(changes)
    return await svc.detail_from_doc(doc)


@router.delete("/{pred_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_prediction(pred_id: str, user: CurrentUser, db: Db):
    doc = await _own(db, user, pred_id)
    await db.predictions.delete_one({"_id": doc["_id"]})
    await svc.delete_files(doc["_id"])
    await log_event(db, "prediction_deleted", user_id=str(user["_id"]), username=user["username"],
                    details={"prediction_id": pred_id})
