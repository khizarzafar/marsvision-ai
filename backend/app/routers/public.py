"""Public (no login) endpoints used by the statically generated / ISR pages.

GET /public/leaderboard          newest test_min3 result per model (the ISR leaderboard)
GET /public/pipeline-summary     latest summary of each pipeline stage (the SSR pipeline page)
GET /public/samples              gallery photos (expert test set, CC BY 4.0)
GET /public/samples/{id}/image   a gallery photo as a JPEG thumbnail

Only aggregate numbers and public dataset photos are exposed here; predictions, users and
logs always need a token.
"""
from __future__ import annotations

import io
from typing import Annotated

from fastapi import APIRouter, Path, Query
from fastapi.responses import Response
from PIL import Image
from starlette.concurrency import run_in_threadpool

from ..core.config import get_settings
from ..core.deps import Db
from ..errors import NotFound
from ..services.predictions import load_samples

router = APIRouter(prefix="/public", tags=["public"])


@router.get("/leaderboard")
async def leaderboard(db: Db):
    pipeline = [
        {"$match": {"split": "test_min3"}},
        {"$sort": {"created_at": -1}},
        {"$group": {"_id": "$model_key", "doc": {"$first": "$$ROOT"}}},
        {"$replaceRoot": {"newRoot": "$doc"}},
        {"$sort": {"miou": -1}},
    ]
    rows = []
    async for d in await db.metrics.aggregate(pipeline):
        train = await db.metrics.find_one({"model_key": d["model_key"], "split": "train"},
                                          sort=[("created_at", -1)], projection={"miou": 1})
        rows.append({
            "model_key": d["model_key"], "model_name": d["model_name"],
            "model_version": d["model_version"], "miou": d["miou"],
            "pixel_accuracy": d["pixel_accuracy"], "macro_f1": d["macro"]["f1"],
            "macro_precision": d["macro"]["precision"], "macro_recall": d["macro"]["recall"],
            "big_rock_iou": next((c["iou"] for c in d["per_class"] if c["class"] == "big_rock"), None),
            "train_miou": train["miou"] if train else None,
            "seconds_per_image": d.get("seconds_per_image"), "n_images": d["n_images"],
            "evaluated_at": d["created_at"]})
    return {"split": "test_min3", "rows": rows}


@router.get("/pipeline-summary")
async def pipeline_summary(db: Db):
    out = {}
    for stage in ("gather", "clean", "features", "evaluate"):
        doc = await db.pipeline_runs.find_one({"stage": stage}, sort=[("created_at", -1)],
                                              projection={"_id": 0})
        out[stage] = doc
    return out


@router.get("/samples")
async def samples():
    return [{k: s[k] for k in ("id", "title", "description", "sol", "tags", "has_ground_truth")}
            for s in load_samples()]


@router.get("/samples/{sample_id}/image")
async def sample_image(sample_id: Annotated[str, Path(pattern=r"^[a-z0-9_-]+$", max_length=40)],
                       size: Annotated[int, Query(ge=64, le=1024)] = 320):
    sample = next((s for s in load_samples() if s["id"] == sample_id), None)
    if sample is None:
        raise NotFound("Sample not found")

    def thumb() -> bytes:
        img = Image.open(get_settings().samples_dir / sample["image"]).convert("L")
        img.thumbnail((size, size))
        buf = io.BytesIO()
        img.save(buf, "JPEG", quality=82)
        return buf.getvalue()

    return Response(await run_in_threadpool(thumb), media_type="image/jpeg",
                    headers={"Cache-Control": "public, max-age=86400"})
