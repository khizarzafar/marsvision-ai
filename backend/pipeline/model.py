"""Stage 4 — The AI model (requirement B4).

`ModelRegistry` is created ONCE when FastAPI starts (lifespan in app/main.py). It loads:
  * every checkpoint in backend/models/ (the 4 models trained in our DL project) plus any
    fine-tuned versions made from the admin page, and
  * the transformers saved by stage 3 (artifacts/preprocess.joblib).
Requests then call `predict()`, which reuses the models already in memory.

Prediction steps for one photo:
  1. stage-3 transformations: grayscale, resize to 256, 3 channels, ImageNet standardisation
  2. model forward pass -> class scores (logits) for every pixel
  3. logits upsampled to 512 x 512 (smoother borders), softmax -> probabilities
  4. class of each pixel = argmax; confidence of each pixel = its highest probability
  5. summaries: % of the image per class, mean confidence, drivability / hazard score

Fine-tuning (admin): trains only the decoder of a model for a few hundred steps on the
gathered training images (CPU-friendly), saves it as a new model version and evaluates it.
"""
from __future__ import annotations

import base64
import hashlib
import io
import logging
import threading
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F
from PIL import Image

from ml import config as C
from ml.models import count_params, load_checkpoint

from .features import (image_stats, load_preprocess_artifact, open_image, quality_check,
                       resize_image, to_model_input)

log = logging.getLogger("marsvision.model")

OUTPUT_SIZE = 512  # size of the returned mask / heatmap images

# What we know about the DL project's checkpoints (file stem -> description).
KNOWN_MODELS = {
    "segformer_b0_wce_dice": {"display_name": "SegFormer-B0 (WCE + Dice)", "loss": "Weighted CE + Dice",
                              "family": "Vision Transformer", "is_final": True},
    "segformer_b0": {"display_name": "SegFormer-B0 (CE)", "loss": "Cross-entropy",
                     "family": "Vision Transformer", "is_final": False},
    "unet_effb0": {"display_name": "U-Net + EfficientNet-B0", "loss": "Cross-entropy",
                   "family": "Modern CNN (transfer learning)", "is_final": False},
    "unet_scratch_baseline": {"display_name": "U-Net (scratch)", "loss": "Cross-entropy",
                              "family": "Conventional CNN", "is_final": False},
}


@dataclass
class LoadedModel:
    key: str
    display_name: str
    architecture: str
    loss: str
    family: str
    path: Path
    version: str                 # first 12 hex digits of the checkpoint's SHA-256
    params: int
    val_miou: float | None
    epoch: int | None
    source: str                  # "dl_project" or "finetuned"
    is_final: bool
    model: torch.nn.Module
    loaded_at: datetime = field(default_factory=lambda: datetime.now(timezone.utc))
    parent: str | None = None    # fine-tuned from which model

    def info(self) -> dict:
        return {"key": self.key, "display_name": self.display_name,
                "architecture": C.MODEL_DISPLAY_NAMES.get(self.architecture, self.architecture),
                "loss": self.loss, "family": self.family, "version": self.version,
                "params_millions": round(self.params / 1e6, 2), "val_miou": self.val_miou,
                "epoch": self.epoch, "source": self.source, "is_final": self.is_final,
                "parent": self.parent, "loaded_at": self.loaded_at}


def file_version(path: Path) -> str:
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()[:12]


# ---------------------------------------------------------------------------------------
# Image helpers for the API responses
# ---------------------------------------------------------------------------------------
_PALETTE = np.array(list(C.CLASS_COLORS), dtype=np.uint8)
# Sequential colour scale for confidence: dark purple (unsure) -> yellow (sure).
_CONF_STOPS = np.array([[48, 18, 59], [70, 107, 227], [41, 187, 236], [164, 252, 60],
                        [251, 185, 56], [255, 240, 160]], dtype=np.float32)


def colorize_mask(mask: np.ndarray) -> Image.Image:
    """Class ids -> RGBA image; ignored pixels (255) are transparent."""
    rgba = np.zeros((*mask.shape, 4), np.uint8)
    valid = mask < C.NUM_CLASSES
    rgba[valid, :3] = _PALETTE[mask[valid]]
    rgba[valid, 3] = 255
    return Image.fromarray(rgba, "RGBA")


def colorize_confidence(conf: np.ndarray) -> Image.Image:
    """Confidence in [0.25, 1] -> colour image (4 classes: 0.25 = pure guess)."""
    t = np.clip((conf - 0.25) / 0.75, 0, 1) * (len(_CONF_STOPS) - 1)
    lo = np.floor(t).astype(int)
    hi = np.minimum(lo + 1, len(_CONF_STOPS) - 1)
    w = (t - lo)[..., None]
    rgb = _CONF_STOPS[lo] * (1 - w) + _CONF_STOPS[hi] * w
    return Image.fromarray(rgb.astype(np.uint8), "RGB")


def to_data_url(img: Image.Image, fmt: str = "PNG", quality: int = 85) -> str:
    buf = io.BytesIO()
    img.save(buf, format=fmt, **({"quality": quality} if fmt == "JPEG" else {"optimize": True}))
    mime = "image/png" if fmt == "PNG" else "image/jpeg"
    return f"data:{mime};base64,{base64.b64encode(buf.getvalue()).decode()}"


def hazard_assessment(fractions: dict[str, float]) -> dict:
    """Drivability score 0-100 from the terrain mix (our own simple heuristic).

    Sand can trap wheels and big rocks are obstacles, so both lower the score; rocks count
    three times as much because a rover must drive around every one of them.
        risk = sand share + 3 x big-rock share   (capped at 1)
        drivability = 100 x (1 - risk)
    """
    sand, rock = fractions.get("sand", 0.0), fractions.get("big_rock", 0.0)
    risk = min(1.0, sand + 3 * rock)
    score = round(100 * (1 - risk), 1)
    level = "low" if score >= 75 else ("moderate" if score >= 50 else "high")
    return {"drivability": score, "hazard_level": level,
            "sand_pct": round(100 * sand, 2), "big_rock_pct": round(100 * rock, 2)}


def class_fractions(mask: np.ndarray) -> dict[str, float]:
    counts = np.bincount(mask.ravel(), minlength=C.NUM_CLASSES)[:C.NUM_CLASSES]
    total = max(int(counts.sum()), 1)
    return {n: float(counts[i] / total) for i, n in enumerate(C.CLASS_NAMES)}


# ---------------------------------------------------------------------------------------
# Registry
# ---------------------------------------------------------------------------------------
class ModelRegistry:
    """Holds every loaded model and the preprocessing artifact in memory."""

    def __init__(self, settings):
        self.settings = settings
        self.models: dict[str, LoadedModel] = {}
        self.preprocess: dict | None = None
        self.active_key: str = settings.default_model
        self._lock = threading.Lock()   # guards swapping models while requests run
        torch.set_num_threads(max(1, settings.torch_threads))

    # ---- loading -------------------------------------------------------------------
    def _load_file(self, path: Path, key: str, source: str, meta: dict | None = None) -> LoadedModel:
        t0 = time.perf_counter()
        model, ckpt = load_checkpoint(path, "cpu")
        known = KNOWN_MODELS.get(key, {})
        meta = meta or {}
        lm = LoadedModel(
            key=key, display_name=meta.get("display_name") or known.get("display_name", key),
            architecture=ckpt["model_name"], loss=meta.get("loss") or known.get("loss", "unknown"),
            family=known.get("family", meta.get("family", "")), path=path,
            version=file_version(path), params=count_params(model),
            val_miou=ckpt.get("val_miou"), epoch=ckpt.get("epoch"), source=source,
            is_final=known.get("is_final", False), model=model, parent=meta.get("parent"))
        log.info("Loaded %s (%s) in %.1fs", key, lm.version, time.perf_counter() - t0)
        return lm

    def load_all(self) -> None:
        """Load every checkpoint in models/ and the stage-3 artifact (called at startup)."""
        loaded = {}
        wanted = {k.strip() for k in self.settings.model_keys.split(",") if k.strip()}
        for path in sorted(Path(self.settings.model_dir).glob("*.pt")):
            if wanted and path.stem not in wanted:
                continue                      # not asked for (saves memory on small hosts)
            loaded[path.stem] = self._load_file(path, path.stem, "dl_project")
        if not loaded:
            raise RuntimeError(f"No checkpoints found in {self.settings.model_dir}")
        artifact = load_preprocess_artifact(Path(self.settings.artifacts_dir) / "preprocess.joblib")
        with self._lock:
            # keep fine-tuned models that were loaded earlier
            loaded.update({k: m for k, m in self.models.items() if m.source == "finetuned"})
            self.models = loaded
            self.preprocess = artifact
            if self.active_key not in self.models:
                self.active_key = next(iter(self.models))

    async def load_finetuned(self, db) -> None:
        """Load fine-tuned model versions recorded in MongoDB (if their files still exist)."""
        async for doc in db.model_versions.find({"status": "ready"}):
            path = Path(doc["path"])
            if path.exists() and doc["key"] not in self.models:
                try:
                    lm = self._load_file(path, doc["key"], "finetuned", doc)
                    with self._lock:
                        self.models[lm.key] = lm
                except Exception:
                    log.exception("Could not load fine-tuned model %s", doc["key"])
        setting = await db.settings.find_one({"_id": "active_model"})
        if setting and setting.get("key") in self.models:
            self.active_key = setting["key"]

    def add_model(self, path: Path, key: str, meta: dict) -> LoadedModel:
        lm = self._load_file(path, key, "finetuned", meta)
        with self._lock:
            self.models[key] = lm
        return lm

    def reload(self) -> list[str]:
        self.load_all()
        return self.keys()

    # ---- lookup ----------------------------------------------------------------------
    def keys(self) -> list[str]:
        return list(self.models)

    def get(self, key: str | None) -> LoadedModel:
        key = key or self.active_key
        if key not in self.models:
            raise KeyError(key)
        return self.models[key]

    def set_active(self, key: str) -> None:
        if key not in self.models:
            raise KeyError(key)
        self.active_key = key

    # ---- inference -------------------------------------------------------------------
    @torch.inference_mode()
    def probabilities(self, gray256: np.ndarray, key: str | None = None,
                      size: int = OUTPUT_SIZE) -> torch.Tensor:
        """(256,256) uint8 photo -> (4, size, size) class probabilities."""
        lm = self.get(key)
        x = to_model_input(gray256)                     # stage 3: T3 + T4
        logits = lm.model(x)                            # (1, 4, 256, 256)
        if size != logits.shape[-1]:
            logits = F.interpolate(logits, size=(size, size), mode="bilinear", align_corners=False)
        return logits.softmax(dim=1)[0]

    def predict(self, image: bytes | Image.Image | np.ndarray, key: str | None = None,
                ground_truth: np.ndarray | None = None) -> dict:
        """Run one photo through a model and build everything the API returns."""
        t0 = time.perf_counter()
        lm = self.get(key)
        if isinstance(image, np.ndarray):
            gray = image
            orig_size = image.shape[::-1]
        else:
            img = image if isinstance(image, Image.Image) else open_image(image)
            orig_size = img.size
            gray = resize_image(img)                    # stage 3: T1
        stats = image_stats(gray)
        quality = quality_check(stats, self.preprocess)

        probs = self.probabilities(gray, lm.key)        # (4, 512, 512)
        conf, pred = probs.max(dim=0)
        pred = pred.numpy().astype(np.uint8)
        conf = conf.numpy()

        fractions = class_fractions(pred)
        h = pred.shape[0]
        near_field = class_fractions(pred[int(h * 2 / 3):])  # bottom third = ground just ahead
        per_class_conf = {n: (float(conf[pred == i].mean()) if (pred == i).any() else None)
                          for i, n in enumerate(C.CLASS_NAMES)}
        input_img = Image.fromarray(gray).resize((OUTPUT_SIZE, OUTPUT_SIZE), Image.BILINEAR)

        result = {
            "model_key": lm.key, "model_name": lm.display_name, "model_version": lm.version,
            "input_size": {"width": orig_size[0], "height": orig_size[1]},
            "class_percentages": {n: round(100 * v, 2) for n, v in fractions.items()},
            "confidence": round(float(conf.mean()), 4),           # mean max-softmax
            "low_confidence_pct": round(float((conf < 0.6).mean() * 100), 2),
            "class_confidence": {n: (round(v, 4) if v is not None else None)
                                 for n, v in per_class_conf.items()},
            "hazard": hazard_assessment(fractions),
            "near_field_hazard": hazard_assessment(near_field),
            "quality": {**quality, "stats": {k: round(v, 4) for k, v in stats.items()}},
            "_images": {"input": input_img, "mask": colorize_mask(pred),
                        "heatmap": colorize_confidence(conf)},
            "_mask": pred,
            "_confidence": conf,
        }
        if ground_truth is not None:
            result["ground_truth"] = self.compare_with_ground_truth(gray, lm.key, ground_truth)
            result["_images"]["ground_truth"] = colorize_mask(
                np.asarray(Image.fromarray(ground_truth).resize((OUTPUT_SIZE, OUTPUT_SIZE),
                                                                Image.NEAREST)))
        result["latency_ms"] = round((time.perf_counter() - t0) * 1000, 1)
        return result

    def compare_with_ground_truth(self, gray: np.ndarray, key: str, gt256: np.ndarray) -> dict:
        """Per-image scores against an expert label (at the 256 x 256 evaluation size)."""
        from .evaluate import confusion_matrix, scores_from_confusion

        pred256 = self.probabilities(gray, key, size=C.IMG_SIZE).argmax(dim=0).numpy()
        cm = confusion_matrix(pred256, gt256)
        s = scores_from_confusion(cm)
        return {"label_set": "expert min3", "pixel_accuracy": s["pixel_accuracy"],
                "miou": s["miou"], "labelled_pct": round(100 * float((gt256 != C.IGNORE_INDEX).mean()), 1),
                "per_class_iou": {c["class"]: c["iou"] for c in s["per_class"]}}


# ---------------------------------------------------------------------------------------
# Fine-tuning (admin "retrain")
# ---------------------------------------------------------------------------------------
def finetune(registry: ModelRegistry, base_key: str, out_dir: Path, steps: int = 200,
             batch_size: int = 4, lr: float = 1e-4, progress=None, seed: int = 42) -> dict:
    """Fine-tune the decoder of `base_key` on the gathered training images (CPU).

    The pretrained encoder is frozen (so only a small part of the network learns and it
    runs on a laptop CPU), loss = weighted cross-entropy + Dice as in the DL project.
    The base model in the registry is not changed: we train a copy.
    """
    import copy

    from ml.losses import CEDiceLoss, median_frequency_weights

    from .common import get_paths

    progress = progress or (lambda f, m: None)
    paths = get_paths()
    images = np.load(paths.processed / "images_train.npy", mmap_mode="r")
    labels = np.load(paths.processed / "labels_train.npy", mmap_mode="r")
    base = registry.get(base_key)
    model = copy.deepcopy(base.model).train()
    encoder = getattr(model, "encoder", None)
    if encoder is not None:
        for p in encoder.parameters():
            p.requires_grad = False
        encoder.eval()  # keep BatchNorm statistics of the frozen encoder fixed
    trainable = [p for p in model.parameters() if p.requires_grad]

    counts = np.bincount(np.asarray(labels).ravel(), minlength=256)[:C.NUM_CLASSES]
    weights = torch.tensor(median_frequency_weights(counts), dtype=torch.float32)
    loss_fn = CEDiceLoss(weight=weights)
    opt = torch.optim.Adam(trainable, lr=lr)
    gen = np.random.default_rng(seed)
    losses, t0 = [], time.perf_counter()
    for step in range(1, steps + 1):
        idx = gen.choice(len(images), size=batch_size, replace=False)
        x = to_model_input(np.asarray(images[idx]))
        y = torch.from_numpy(np.asarray(labels[idx]).astype(np.int64))
        if gen.random() < 0.5:  # augmentation: horizontal flip
            x, y = x.flip(-1), y.flip(-1)
        loss = loss_fn(model(x), y)
        opt.zero_grad()
        loss.backward()
        opt.step()
        losses.append(loss.item())
        if step % 10 == 0 or step == steps:
            progress(step / steps, f"Step {step}/{steps}, loss {np.mean(losses[-10:]):.3f}")

    model.eval()
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    key = f"{base_key}_ft_{stamp}"
    out_dir.mkdir(parents=True, exist_ok=True)
    path = out_dir / f"{key}.pt"
    torch.save({"model_name": base.architecture, "state_dict": model.state_dict(),
                "num_classes": C.NUM_CLASSES, "class_names": C.CLASS_NAMES, "img_size": C.IMG_SIZE,
                "epoch": None, "val_miou": None, "run_name": key, "parent": base_key,
                "finetune": {"steps": steps, "batch_size": batch_size, "lr": lr,
                             "frozen_encoder": encoder is not None}}, path)
    # Average the first and last quarter of the run (at most 20 steps each), so even a short
    # run compares different steps.
    window = max(1, min(20, steps // 4))
    return {"key": key, "path": str(path), "parent": base_key, "steps": steps,
            "batch_size": batch_size, "lr": lr,
            "final_loss": round(float(np.mean(losses[-window:])), 4),
            "first_loss": round(float(np.mean(losses[:window])), 4),
            "seconds": round(time.perf_counter() - t0, 1),
            "display_name": f"{base.display_name} fine-tuned {stamp[:8]}",
            "loss": "Weighted CE + Dice (decoder fine-tune)"}
