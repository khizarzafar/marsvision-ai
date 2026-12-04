"""Secure metrics endpoints read by the dashboard charts (requirement B5).

GET /metrics?model=&split=     latest evaluation of one model on one split (default: the
                               active model on test_min3), incl. confusion matrix and ROC
GET /metrics/summary           latest headline numbers for every model and split
GET /metrics/history?model=    every evaluation run of a model (version + timestamp)
"""
from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, Query, Request

from ..core.deps import CurrentUser, Db
from ..errors import NotFound

router = APIRouter(prefix="/metrics", tags=["metrics"])

Split = Literal["test_min3", "test_min2", "test_min1", "test_min3_uncleaned", "train"]


def _clean(doc: dict) -> dict:
    doc = dict(doc)
    doc["id"] = str(doc.pop("_id"))
    return doc


@router.get("")
async def get_metrics(request: Request, user: CurrentUser, db: Db,
                      model: Annotated[str | None, Query(max_length=80)] = None,
                      split: Split = "test_min3"):
    registry = request.app.state.registry
    model = model or (registry.active_key if registry else "segformer_b0_wce_dice")
    doc = await db.metrics.find_one({"model_key": model, "split": split},
                                    sort=[("created_at", -1)])
    if doc is None:
        raise NotFound(f"No metrics for '{model}' on {split} yet. An admin can run the evaluation.")
    return _clean(doc)


@router.get("/summary")
async def metrics_summary(user: CurrentUser, db: Db):
    """Headline numbers (no matrices or curves) of the newest run of each model + split."""
    pipeline = [
        {"$sort": {"created_at": -1}},
        {"$group": {"_id": {"model_key": "$model_key", "split": "$split"}, "doc": {"$first": "$$ROOT"}}},
        {"$replaceRoot": {"newRoot": "$doc"}},
        {"$project": {"_id": 0, "model_key": 1, "model_name": 1, "model_version": 1, "split": 1,
                      "miou": 1, "pixel_accuracy": 1, "macro": 1, "n_images": 1,
                      "seconds_per_image": 1, "created_at": 1,
                      "per_class": {"class": 1, "iou": 1, "f1": 1, "auc": 1}}},
        {"$sort": {"model_key": 1, "split": 1}},
    ]
    return [d async for d in await db.metrics.aggregate(pipeline)]


@router.get("/history")
async def metrics_history(user: CurrentUser, db: Db,
                          model: Annotated[str | None, Query(max_length=80)] = None,
                          split: Split = "test_min3",
                          limit: Annotated[int, Query(ge=1, le=100)] = 20):
    flt = {"split": split, **({"model_key": model} if model else {})}
    cursor = db.metrics.find(flt, {"model_key": 1, "model_name": 1, "model_version": 1, "miou": 1,
                                   "pixel_accuracy": 1, "macro": 1, "created_at": 1,
                                   "dataset_version": 1}).sort("created_at", -1).limit(limit)
    return [_clean(d) async for d in cursor]
