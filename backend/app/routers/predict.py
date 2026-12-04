"""Protected prediction endpoints (requirement B4).

POST /predict           upload a photo (multipart/form-data)    -> PredictionDetail
POST /predict/sample    predict on a gallery photo (JSON)       -> PredictionDetail
POST /predict/compare   run every model on one photo (multipart or sample) -> PredictionDetail

All three need a valid access token (401 otherwise). Every prediction is saved to MongoDB
with the user, the input, the output and a timestamp.
"""
from __future__ import annotations

import hashlib
from typing import Annotated

from fastapi import APIRouter, File, Form, Request, UploadFile, status
from starlette.concurrency import run_in_threadpool

from ..audit import log_event
from ..core.deps import CurrentUser, Db
from ..errors import Unprocessable
from ..schemas.predictions import PredictForm, PredictionDetail, SamplePredictRequest
from ..services import predictions as svc

router = APIRouter(prefix="/predict", tags=["predict"])


def _input_info(filename: str, content_type: str, data: bytes, size) -> dict:
    return {"filename": (filename or "upload")[:120], "content_type": content_type,
            "bytes": len(data), "width": size[0], "height": size[1],
            "sha256": hashlib.sha256(data).hexdigest()}


@router.post("", response_model=PredictionDetail, status_code=status.HTTP_201_CREATED)
async def predict_upload(request: Request, user: CurrentUser, db: Db,
                         file: Annotated[UploadFile, File(description="NavCam photo")],
                         form: Annotated[PredictForm, Form()]):
    registry = svc.get_registry(request)
    key = svc.resolve_model_key(registry, form.model_key)
    data, img = await svc.read_upload(file)
    # The model runs in a worker thread so the server keeps answering other requests.
    result = await run_in_threadpool(registry.predict, img, key)
    doc = await svc.create_prediction(
        db, user, [result], kind="single", source="upload", title=form.title, sample_id=None,
        input_info=_input_info(file.filename, file.content_type, data, img.size))
    await log_event(db, "prediction", user_id=str(user["_id"]), username=user["username"],
                    details={"prediction_id": str(doc["_id"]), "model": key,
                             "latency_ms": result["latency_ms"]})
    return await svc.detail_from_doc(doc)


@router.post("/sample", response_model=PredictionDetail, status_code=status.HTTP_201_CREATED)
async def predict_sample(body: SamplePredictRequest, request: Request, user: CurrentUser, db: Db):
    registry = svc.get_registry(request)
    key = svc.resolve_model_key(registry, body.model_key)
    sample, data, gt = svc.get_sample(body.sample_id)
    from pipeline.features import open_image

    img = open_image(data)
    result = await run_in_threadpool(registry.predict, img, key, gt)
    doc = await svc.create_prediction(
        db, user, [result], kind="single", source="sample", title=sample["title"],
        sample_id=sample["id"], input_info=_input_info(sample["image"], "image/jpeg", data, img.size))
    await log_event(db, "prediction", user_id=str(user["_id"]), username=user["username"],
                    details={"prediction_id": str(doc["_id"]), "model": key, "sample": sample["id"]})
    return await svc.detail_from_doc(doc)


@router.post("/compare", response_model=PredictionDetail, status_code=status.HTTP_201_CREATED)
async def predict_compare(request: Request, user: CurrentUser, db: Db,
                          file: Annotated[UploadFile | None, File()] = None,
                          sample_id: Annotated[str | None, Form(max_length=40)] = None):
    """Run every loaded model on the same photo, for the side-by-side comparison page."""
    registry = svc.get_registry(request)
    gt = None
    if sample_id:
        sample, data, gt = svc.get_sample(sample_id)
        from pipeline.features import open_image
        img = open_image(data)
        info = _input_info(sample["image"], "image/jpeg", data, img.size)
        title, source = f"Compare: {sample['title']}", "sample"
    elif file is not None:
        data, img = await svc.read_upload(file)
        info = _input_info(file.filename, file.content_type, data, img.size)
        title, source, sample_id = None, "upload", None
    else:
        raise Unprocessable("Send a photo or a sample_id")
    # the active model first, then the others
    keys = [registry.active_key] + [k for k in registry.keys() if k != registry.active_key]
    results = [await run_in_threadpool(registry.predict, img, k, gt) for k in keys]
    doc = await svc.create_prediction(db, user, results, kind="compare", source=source,
                                      title=title, sample_id=sample_id, input_info=info)
    await log_event(db, "prediction_compare", user_id=str(user["_id"]), username=user["username"],
                    details={"prediction_id": str(doc["_id"]), "models": keys})
    return await svc.detail_from_doc(doc)
