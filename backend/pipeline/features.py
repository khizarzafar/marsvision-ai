"""Stage 3 — Feature engineering (requirement B3).

Transformations applied to every image (the same functions are used at prediction time, so
an uploaded photo is prepared exactly like the evaluation images):

  T1  resize        any size -> 256 x 256 (bilinear for photos, nearest-neighbour for label
                    masks so class ids are never averaged), colour uploads -> grayscale
  T2  masking       rover-body pixels and pixels further than 30 m -> label 255 (ignored)
  T3  channel copy  grayscale (1 channel) -> 3 identical channels, the input the pretrained
                    encoders expect
  T4  standardise   pixel / 255, then (x - ImageNet mean) / ImageNet std per channel
  T5  StandardScaler on the per-image statistics (brightness, contrast, ...) — fitted on
                    the TRAINING images only, saved with joblib. At prediction time it turns an
                    upload's statistics into z-scores, so the API can warn when a photo looks
                    unlike anything in the training data.

Outputs: data/processed/v1/{images,labels_*}_{train,test}.npy, index_{split}.csv,
features_{split}.csv (scaled statistics) and artifacts/preprocess.joblib.

Run:  .venv\\Scripts\\python -m pipeline.features
"""
from __future__ import annotations

import io
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import torch
from PIL import Image, ImageOps
from sklearn.preprocessing import StandardScaler

from ml import config as C

from .common import (DATASET_VERSION, Progress, get_paths, print_progress, read_json,
                     save_stage_summary, utcnow)

# Per-image statistics: the numeric features of each image record.
STAT_FEATURES = ["mean_brightness", "contrast_std", "pct_black", "pct_saturated",
                 "sharpness", "entropy"]


# ---------------------------------------------------------------------------------------
# Transformations
# ---------------------------------------------------------------------------------------
def open_image(source: str | Path | bytes) -> Image.Image:
    """Open a photo from a path or raw bytes, apply EXIF rotation, convert to grayscale."""
    img = Image.open(io.BytesIO(source) if isinstance(source, bytes) else source)
    img = ImageOps.exif_transpose(img)
    return img.convert("L")


def resize_image(img: Image.Image, size: int = C.IMG_SIZE) -> np.ndarray:
    """T1 for photos: bilinear resize to size x size, uint8 array."""
    return np.asarray(img.resize((size, size), Image.BILINEAR), dtype=np.uint8)


def _read_gray(path: Path) -> np.ndarray:
    arr = np.asarray(Image.open(path))
    return arr[..., 0] if arr.ndim == 3 else arr


def mask_label(label: np.ndarray, mxy: np.ndarray | None, rng: np.ndarray | None) -> np.ndarray:
    """T2: rover-body (mxy) and >30 m (rng) pixels become IGNORE_INDEX; so do invalid values.

    Same rule as the DL project (marsvision/data.py, load_label): a mask pixel > 0 marks a
    pixel to ignore.
    """
    lab = label.astype(np.uint8).copy()
    for aux in (mxy, rng):
        if aux is not None and aux.shape == lab.shape:
            lab[aux > 0] = C.IGNORE_INDEX
    invalid = ~((lab < C.NUM_CLASSES) | (lab == C.IGNORE_INDEX))
    lab[invalid] = C.IGNORE_INDEX
    return lab


def resize_label(label: np.ndarray, size: int = C.IMG_SIZE) -> np.ndarray:
    """T1 for masks: nearest-neighbour, so a pixel keeps one of the original class ids."""
    return np.asarray(Image.fromarray(label).resize((size, size), Image.NEAREST), dtype=np.uint8)


def to_model_input(images_uint8: np.ndarray) -> torch.Tensor:
    """T3 + T4: (N,H,W) or (H,W) uint8 -> (N,3,H,W) float tensor, ImageNet-standardised."""
    x = torch.from_numpy(np.asarray(images_uint8, dtype=np.float32) / 255.0)
    if x.ndim == 2:
        x = x[None]
    x = x[:, None].expand(-1, 3, -1, -1)                  # T3: copy gray into 3 channels
    mean = torch.tensor(C.IMAGENET_MEAN).view(1, 3, 1, 1)
    std = torch.tensor(C.IMAGENET_STD).view(1, 3, 1, 1)
    return (x - mean) / std                                # T4: standardise


def image_stats(gray: np.ndarray) -> dict[str, float]:
    """Statistics of one 256 x 256 grayscale image (used for cleaning and quality checks)."""
    g = gray.astype(np.float32)
    # Sharpness = variance of the Laplacian (an edge detector): blurry images score low.
    lap = (-4 * g[1:-1, 1:-1] + g[:-2, 1:-1] + g[2:, 1:-1] + g[1:-1, :-2] + g[1:-1, 2:])
    hist = np.bincount(gray.ravel(), minlength=256) / gray.size
    nz = hist[hist > 0]
    return {
        "mean_brightness": float(g.mean() / 255),
        "contrast_std": float(g.std() / 255),
        "pct_black": float((gray <= 5).mean()),
        "pct_saturated": float((gray >= 250).mean()),
        "sharpness": float(lap.var() / 255),
        "entropy": float(-(nz * np.log2(nz)).sum()),        # 0 = flat image, 8 = max detail
    }


# ---------------------------------------------------------------------------------------
# T5: scaler fitted on training data only
# ---------------------------------------------------------------------------------------
def fit_preprocess_artifact(train_stats: pd.DataFrame, extra: dict | None = None) -> dict:
    scaler = StandardScaler().fit(train_stats[STAT_FEATURES].to_numpy())
    return {
        "scaler": scaler,
        "feature_names": STAT_FEATURES,
        "img_size": C.IMG_SIZE,
        "imagenet_mean": C.IMAGENET_MEAN,
        "imagenet_std": C.IMAGENET_STD,
        "fitted_on": f"train split, {len(train_stats)} images (dataset {DATASET_VERSION})",
        "created_at": utcnow().isoformat(),
        **(extra or {}),
    }


def quality_check(stats: dict[str, float], artifact: dict | None, z_limit: float = 3.0) -> dict:
    """Z-score an image's statistics with the saved scaler; flag values far from training."""
    if not artifact:
        return {"z_scores": {}, "warnings": [], "in_distribution": True}
    names = artifact["feature_names"]
    z = artifact["scaler"].transform(np.array([[stats[n] for n in names]]))[0]
    zs = {n: round(float(v), 2) for n, v in zip(names, z)}
    messages = {
        "mean_brightness": ("much darker", "much brighter"),
        "contrast_std": ("much flatter (low contrast)", "much higher in contrast"),
        "sharpness": ("much blurrier", "much noisier or sharper"),
        "entropy": ("much less detailed", "more detailed"),
        "pct_black": (None, "mostly black"),
        "pct_saturated": (None, "over-exposed"),
    }
    warnings = []
    for n, v in zs.items():
        low, high = messages.get(n, (None, None))
        if v < -z_limit and low:
            warnings.append(f"This photo is {low} than the training images.")
        elif v > z_limit and high:
            warnings.append(f"This photo is {high} than the training images.")
    return {"z_scores": zs, "warnings": warnings, "in_distribution": not warnings}


def load_preprocess_artifact(path: Path) -> dict | None:
    return joblib.load(path) if path.exists() else None


# ---------------------------------------------------------------------------------------
# Stage entry point
# ---------------------------------------------------------------------------------------
LABEL_KEYS = {"train": ["train"], "test": ["min1", "min2", "min3"]}


def _prepare(rec: dict, raw: Path) -> tuple[np.ndarray, dict[str, np.ndarray]]:
    img = resize_image(open_image(raw / rec["image_path"]))
    mxy, rng = _read_gray(raw / rec["mxy_path"]), _read_gray(raw / rec["rng_path"])
    labels = {k: resize_label(mask_label(_read_gray(raw / p), mxy, rng))
              for k, p in rec["label_paths"].items()}
    return img, labels


def run(progress: Progress = print_progress, db=None) -> dict:
    paths = get_paths()
    clean = read_json(paths.clean_manifest)
    records = clean["records"]          # kept records
    removed_test = clean["removed_test_records"]  # kept aside for the uncleaned cross-check
    out = paths.processed
    summary = {"transformations": ["T1 resize 1024->256 (bilinear / nearest)",
                                   "T2 rover + range masks -> ignore (255)",
                                   "T3 grayscale -> 3 channels",
                                   "T4 ImageNet standardisation",
                                   "T5 StandardScaler on per-image statistics (fit on train)"]}

    for split in ("train", "test"):
        recs = [r for r in records if r["split"] == split]
        kept = [True] * len(recs)
        if split == "test":  # keep removed test images too, flagged kept=False
            recs = recs + removed_test
            kept += [False] * len(removed_test)
        n = len(recs)
        start, share = (0.0, 0.6) if split == "train" else (0.6, 0.3)
        images = np.zeros((n, C.IMG_SIZE, C.IMG_SIZE), np.uint8)
        labels = {k: np.full((n, C.IMG_SIZE, C.IMG_SIZE), C.IGNORE_INDEX, np.uint8)
                  for k in LABEL_KEYS[split]}
        for i, rec in enumerate(recs):
            images[i], labs = _prepare(rec, paths.raw)
            for k, lab in labs.items():
                labels[k][i] = lab
            if (i + 1) % 100 == 0 or i + 1 == n:
                progress(start + share * (i + 1) / n, f"Preprocessed {i + 1}/{n} {split} images")
        np.save(out / f"images_{split}.npy", images)
        for k, arr in labels.items():
            np.save(out / f"labels_{k}_{split}.npy" if split == "test" else out / f"labels_{split}.npy", arr)
        index = pd.DataFrame([{"stem": r["stem"], "sol": r["sol"], "kept": k,
                               **{f: r["stats"][f] for f in STAT_FEATURES}}
                              for r, k in zip(recs, kept)])
        index.to_csv(out / f"index_{split}.csv", index=False)
        summary[f"{split}_images"] = n

    # T5: fit the scaler on training statistics only, then apply it to both splits.
    train_index = pd.read_csv(out / "index_train.csv")
    artifact = fit_preprocess_artifact(train_index, {"iqr_bounds": clean.get("iqr_bounds", {})})
    joblib.dump(artifact, paths.preprocess_artifact)
    for split in ("train", "test"):
        idx = pd.read_csv(out / f"index_{split}.csv")
        scaled = artifact["scaler"].transform(idx[STAT_FEATURES].to_numpy())
        feats = pd.DataFrame(scaled, columns=[f"z_{f}" for f in STAT_FEATURES])
        pd.concat([idx[["stem", "kept"]], feats], axis=1).to_csv(out / f"features_{split}.csv",
                                                                 index=False)
    summary["scaler_mean"] = dict(zip(STAT_FEATURES, np.round(artifact["scaler"].mean_, 4).tolist()))
    summary["scaler_std"] = dict(zip(STAT_FEATURES, np.round(artifact["scaler"].scale_, 4).tolist()))
    summary["artifact"] = str(paths.preprocess_artifact.name)
    save_stage_summary("features", summary, db)
    progress(1.0, f"Features done: scaler fitted on {len(train_index)} training images, "
                  f"saved to {paths.preprocess_artifact.name}")
    return summary


if __name__ == "__main__":
    run()
