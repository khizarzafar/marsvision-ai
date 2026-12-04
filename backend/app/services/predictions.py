"""Running predictions and storing them (used by the predict and predictions routers).

Files (input photo, coloured masks, heatmaps) are written to storage/<prediction id>/ and
the MongoDB document keeps their names. API responses embed the images as base64 "data
URLs", so the browser can show them without a second, separately authorised request.
"""
from __future__ import annotations

import base64
import io
import json
import shutil
from pathlib import Path

import numpy as np
from bson import ObjectId
from fastapi import Request, UploadFile
from PIL import Image, UnidentifiedImageError
from starlette.concurrency import run_in_threadpool

from ..core.config import get_settings
from ..core.security import utcnow
from ..errors import (NotFound, PayloadTooLarge, ServiceUnavailable, Unprocessable,
                      UnsupportedMedia)

ALLOWED_TYPES = {"image/jpeg", "image/png", "image/webp", "image/tiff", "image/bmp"}
MAX_PIXELS = 40_000_000           # refuse "decompression bombs"
MIN_SIDE = 64
Image.MAX_IMAGE_PIXELS = MAX_PIXELS


def get_registry(request: Request):
    registry = getattr(request.app.state, "registry", None)
    if registry is None:
        raise ServiceUnavailable("The model is not loaded yet. Try again in a moment.")
    return registry


def resolve_model_key(registry, key: str | None) -> str:
    key = key or registry.active_key
    if key not in registry.keys():
        raise Unprocessable(f"Unknown model '{key}'", details={"available": registry.keys()})
    return key


async def read_upload(file: UploadFile) -> tuple[bytes, Image.Image]:
    """Validate an uploaded photo: type, size, decodable image, sensible dimensions."""
    max_bytes = get_settings().max_upload_mb * 1024 * 1024
    if (file.content_type or "").lower() not in ALLOWED_TYPES:
        raise UnsupportedMedia("Upload a JPEG, PNG, WebP, TIFF or BMP image")
    data = await file.read(max_bytes + 1)
    if len(data) > max_bytes:
        raise PayloadTooLarge(f"The file is larger than {get_settings().max_upload_mb} MB")
    if not data:
        raise Unprocessable("The file is empty")
    try:
        img = Image.open(io.BytesIO(data))
        img.load()
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError):
        raise UnsupportedMedia("The file is not a readable image")
    if min(img.size) < MIN_SIDE:
        raise Unprocessable(f"The image must be at least {MIN_SIDE} x {MIN_SIDE} pixels")
    return data, img


# ---------------------------------------------------------------------------------------
# samples (gallery)
# ---------------------------------------------------------------------------------------
def load_samples() -> list[dict]:
    path = get_settings().samples_dir / "samples.json"
    return json.loads(path.read_text())["samples"] if path.exists() else []


def get_sample(sample_id: str) -> tuple[dict, bytes, np.ndarray | None]:
    sample = next((s for s in load_samples() if s["id"] == sample_id), None)
    if sample is None:
        raise NotFound("Sample not found")
    folder = get_settings().samples_dir
    data = (folder / sample["image"]).read_bytes()
    gt = None
    if sample.get("ground_truth"):
        gt = np.asarray(Image.open(folder / sample["ground_truth"]), dtype=np.uint8)
    return sample, data, gt


# ---------------------------------------------------------------------------------------
# saving
# ---------------------------------------------------------------------------------------
def storage_dir(pred_id: ObjectId) -> Path:
    return get_settings().storage_dir / str(pred_id)


def _thumbnail(input_img: Image.Image, mask_img: Image.Image, size: int = 160) -> str:
    base = input_img.convert("RGBA").resize((size, size))
    over = mask_img.resize((size, size), Image.NEAREST)
    alpha = np.asarray(over)[..., 3:4] * 0.5
    mixed = np.asarray(base)[..., :3] * (1 - alpha / 255) + np.asarray(over)[..., :3] * (alpha / 255)
    buf = io.BytesIO()
    Image.fromarray(mixed.astype(np.uint8)).save(buf, "JPEG", quality=70)
    return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()


def _public_output(result: dict, files: dict) -> dict:
    keep = ("model_key", "model_name", "model_version", "class_percentages", "confidence",
            "low_confidence_pct", "class_confidence", "hazard", "near_field_hazard", "latency_ms",
            "ground_truth")
    out = {k: result[k] for k in keep if k in result}
    out["files"] = files
    return out


def save_files(pred_id: ObjectId, results: list[dict]) -> tuple[dict, list[dict]]:
    """Write images for every model result; return (shared files, per-result file names)."""
    folder = storage_dir(pred_id)
    folder.mkdir(parents=True, exist_ok=True)
    first = results[0]["_images"]
    first["input"].save(folder / "input.jpg", "JPEG", quality=88)
    shared = {"input": "input.jpg"}
    if "ground_truth" in first:
        first["ground_truth"].save(folder / "ground_truth.png", optimize=True)
        shared["ground_truth"] = "ground_truth.png"
    per_result = []
    for r in results:
        key = r["model_key"]
        r["_images"]["mask"].save(folder / f"mask_{key}.png", optimize=True)
        r["_images"]["heatmap"].save(folder / f"heatmap_{key}.png", optimize=True)
        per_result.append({"mask": f"mask_{key}.png", "heatmap": f"heatmap_{key}.png"})
    return shared, per_result


async def create_prediction(db, user: dict, results: list[dict], *, kind: str, source: str,
                            input_info: dict, title: str | None, sample_id: str | None) -> dict:
    pred_id = ObjectId()
    shared, per_result = await run_in_threadpool(save_files, pred_id, results)
    main = results[0]
    now = utcnow()
    default_title = (f"Compare: {input_info['filename']}" if kind == "compare"
                     else input_info["filename"])
    doc = {
        "_id": pred_id, "user_id": user["_id"], "username": user["username"],
        "kind": kind, "source": source, "sample_id": sample_id,
        "title": (title or default_title)[:80], "notes": "",
        "input": input_info,
        "quality": main["quality"],
        "output": _public_output(main, per_result[0]),
        "comparison": ([_public_output(r, f) for r, f in zip(results, per_result)]
                       if kind == "compare" else []),
        "files": shared,
        "thumbnail": _thumbnail(main["_images"]["input"], main["_images"]["mask"]),
        "created_at": now, "updated_at": now,
    }
    await db.predictions.insert_one(doc)
    return doc


# ---------------------------------------------------------------------------------------
# reading
# ---------------------------------------------------------------------------------------
def _data_url(path: Path) -> str | None:
    if not path.exists():
        return None
    mime = "image/png" if path.suffix == ".png" else "image/jpeg"
    return f"data:{mime};base64,{base64.b64encode(path.read_bytes()).decode()}"


def summary_from_doc(doc: dict, with_username: bool = False) -> dict:
    o = doc["output"]
    return {"id": str(doc["_id"]), "kind": doc["kind"], "source": doc["source"],
            "sample_id": doc.get("sample_id"), "title": doc["title"], "notes": doc.get("notes", ""),
            "model_key": "all" if doc["kind"] == "compare" else o["model_key"],
            "model_name": ("All models" if doc["kind"] == "compare" else o["model_name"]),
            "class_percentages": o["class_percentages"], "confidence": o["confidence"],
            "hazard": o["hazard"], "thumbnail": doc.get("thumbnail"),
            "created_at": doc["created_at"], "updated_at": doc["updated_at"],
            "username": doc.get("username") if with_username else None}


def _output_with_images(folder: Path, out: dict) -> dict:
    files = out.get("files", {})
    images = {k: _data_url(folder / name) for k, name in files.items()}
    return {**{k: v for k, v in out.items() if k != "files"},
            "images": {k: v for k, v in images.items() if v}}


def _detail_from_doc_sync(doc: dict) -> dict:
    folder = storage_dir(doc["_id"])
    detail = summary_from_doc(doc)
    detail.update({
        "input": doc["input"], "quality": doc["quality"],
        "output": _output_with_images(folder, doc["output"]),
        "comparison": [_output_with_images(folder, c) for c in doc.get("comparison", [])],
        "images": {k: v for k, v in ((k, _data_url(folder / n)) for k, n in doc["files"].items()) if v},
    })
    return detail


async def detail_from_doc(doc: dict) -> dict:
    return await run_in_threadpool(_detail_from_doc_sync, doc)


async def delete_files(pred_id: ObjectId) -> None:
    await run_in_threadpool(shutil.rmtree, storage_dir(pred_id), True)
