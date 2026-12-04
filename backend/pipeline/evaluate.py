"""Stage 5 — Model accuracy and performance metrics (requirement B5).

All metrics are computed by our own code below (scikit-learn is used only in the tests, to
check that our numbers are right). Segmentation is classification of every pixel, so the
classification metrics apply per pixel; ignored pixels (label 255) never count.

  confusion matrix  cm[true class, predicted class] = number of pixels
  pixel accuracy    correct pixels / all labelled pixels          (= "Accuracy")
  precision_c       TP / (TP + FP)   of the pixels predicted c, how many really are c
  recall_c          TP / (TP + FN)   of the pixels that are c, how many we found
  F1_c              2·P·R / (P + R)  balance of the two
  IoU_c             TP / (TP + FP + FN); mIoU = mean over classes (the main DL metric)
  ROC (one-vs-rest) for each class, the true-positive rate against the false-positive rate
                    when the threshold on that class's probability moves from 1 to 0;
                    AUC = area under that curve (1 = perfect ranking, 0.5 = random)

Held-out test set: the 322 expert-labelled images (labels at three agreement levels; min3,
all three experts agree, is the primary one) vs 1,288 training images = 80 / 20. The
training images are scored too, to show the train / test gap.

Results go to MongoDB `metrics` with the model version (checkpoint hash), dataset version
and timestamp; GET /metrics serves them to the dashboard.

Run:  .venv\\Scripts\\python -m pipeline.evaluate            (all models)
"""
from __future__ import annotations

import argparse
import time

import numpy as np
import torch

from ml import config as C

from .common import (DATASET_VERSION, Progress, get_paths, get_sync_db, print_progress,
                     save_stage_summary, utcnow, write_json)
from .features import to_model_input

ROC_BINS = 1000           # probabilities are counted in 1,000 bins of width 0.001
ROC_POINTS = 120          # points kept per curve for the charts


# ---------------------------------------------------------------------------------------
# Metric code
# ---------------------------------------------------------------------------------------
def confusion_matrix(pred: np.ndarray, target: np.ndarray, k: int = C.NUM_CLASSES,
                     ignore_index: int = C.IGNORE_INDEX) -> np.ndarray:
    """k x k matrix, rows = true class, columns = predicted class (ignored pixels skipped).

    Trick: the pair (true t, predicted p) is encoded as the single number t*k + p, so one
    bincount counts all k*k combinations at once.
    """
    pred = np.asarray(pred).ravel().astype(np.int64)
    target = np.asarray(target).ravel().astype(np.int64)
    valid = target != ignore_index
    idx = target[valid] * k + pred[valid]
    return np.bincount(idx, minlength=k * k).reshape(k, k)


def _safe_div(a, b):
    a, b = np.asarray(a, dtype=np.float64), np.asarray(b, dtype=np.float64)
    out = np.full_like(a, np.nan)
    np.divide(a, b, out=out, where=b > 0)
    return out


def _clean(x):
    """NaN (e.g. precision of a class never predicted) -> None, so it becomes JSON null."""
    if isinstance(x, (list, tuple, np.ndarray)):
        return [_clean(v) for v in x]
    x = float(x)
    return None if np.isnan(x) else round(x, 6)


def scores_from_confusion(cm: np.ndarray) -> dict:
    """Every classification score, from the confusion matrix alone."""
    cm = np.asarray(cm, dtype=np.float64)
    tp = np.diag(cm)
    fp = cm.sum(axis=0) - tp          # predicted as c but really another class
    fn = cm.sum(axis=1) - tp          # really c but predicted as another class
    support = tp + fn                 # true pixels of each class
    precision = _safe_div(tp, tp + fp)
    recall = _safe_div(tp, tp + fn)
    f1 = _safe_div(2 * precision * recall, precision + recall)
    iou = _safe_div(tp, tp + fp + fn)
    present = support > 0             # classes absent from the labels are not averaged
    weights = support / max(support.sum(), 1)

    def macro(v):
        v = v[present]
        return float(np.nanmean(v)) if v.size and not np.all(np.isnan(v)) else float("nan")

    def weighted(v):
        return float(np.nansum(np.nan_to_num(v) * weights))

    total = cm.sum()
    return {
        "pixel_accuracy": _clean(tp.sum() / total if total else np.nan),
        "miou": _clean(macro(iou)),
        "macro": {"precision": _clean(macro(precision)), "recall": _clean(macro(recall)),
                  "f1": _clean(macro(f1))},
        "weighted": {"precision": _clean(weighted(precision)), "recall": _clean(weighted(recall)),
                     "f1": _clean(weighted(f1))},
        "per_class": [{"class": name, "label": C.CLASS_LABELS[i], "precision": _clean(precision[i]),
                       "recall": _clean(recall[i]), "f1": _clean(f1[i]), "iou": _clean(iou[i]),
                       "support": int(support[i])} for i, name in enumerate(C.CLASS_NAMES)],
        "confusion_matrix": cm.astype(np.int64).tolist(),
        "n_pixels": int(total),
    }


class RocAccumulator:
    """One-vs-rest ROC curves for every class, built from probability histograms.

    Storing the probability of millions of pixels would need gigabytes, so for each class we
    only count how many positive pixels (really this class) and negative pixels (another
    class) fall into each of 1,000 probability bins. Sweeping the threshold from the top bin
    down to 0 then gives every (FPR, TPR) point.
    """

    def __init__(self, k: int = C.NUM_CLASSES, bins: int = ROC_BINS):
        self.k, self.bins = k, bins
        self.pos = np.zeros((k, bins), np.int64)
        self.neg = np.zeros((k, bins), np.int64)

    def update(self, probs: np.ndarray, target: np.ndarray) -> None:
        """probs (N, k, H, W) float, target (N, H, W) with ignore pixels."""
        valid = target != C.IGNORE_INDEX
        t = target[valid]
        for c in range(self.k):
            p = probs[:, c][valid]
            b = np.minimum((p * self.bins).astype(np.int64), self.bins - 1)
            is_c = t == c
            self.pos[c] += np.bincount(b[is_c], minlength=self.bins)
            self.neg[c] += np.bincount(b[~is_c], minlength=self.bins)

    def curves(self, points: int = ROC_POINTS) -> dict:
        out = {}
        for c, name in enumerate(C.CLASS_NAMES):
            P, N = self.pos[c].sum(), self.neg[c].sum()
            if P == 0 or N == 0:
                out[name] = {"fpr": [], "tpr": [], "auc": None}
                continue
            # cumulative counts from the highest probability bin downwards
            tpr = np.concatenate([[0.0], np.cumsum(self.pos[c][::-1]) / P])
            fpr = np.concatenate([[0.0], np.cumsum(self.neg[c][::-1]) / N])
            auc = float(np.trapezoid(tpr, fpr))  # area under the curve (trapezoid rule)
            keep = _thin_curve(fpr, tpr, points)
            out[name] = {"fpr": np.round(fpr[keep], 5).tolist(), "tpr": np.round(tpr[keep], 5).tolist(),
                         "auc": round(auc, 6)}
        return out


def _thin_curve(fpr: np.ndarray, tpr: np.ndarray, points: int) -> np.ndarray:
    """Pick about `points` indices spread along the curve (both axes), always keeping ends."""
    dist = np.concatenate([[0.0], np.cumsum(np.hypot(np.diff(fpr), np.diff(tpr)))])
    targets = np.linspace(0, dist[-1], points)
    idx = np.unique(np.searchsorted(dist, targets).clip(0, len(fpr) - 1))
    return np.unique(np.concatenate([[0], idx, [len(fpr) - 1]]))


@torch.inference_mode()
def predict_batches(model: torch.nn.Module, images: np.ndarray, batch_size: int = 8):
    """Yield (start index, probabilities (B, k, 256, 256)) for an array of uint8 images."""
    for i in range(0, len(images), batch_size):
        x = to_model_input(np.asarray(images[i:i + batch_size]))
        yield i, model(x).softmax(dim=1).numpy()


def evaluate_arrays(model, images: np.ndarray, label_sets: dict[str, np.ndarray],
                    progress: Progress | None = None, batch_size: int = 8) -> dict:
    """Score one model on one image array against one or more label arrays.

    The forward pass runs once; each label set gets its own confusion matrix, ROC counts and
    per-image mIoU.
    """
    k = C.NUM_CLASSES
    cms = {name: np.zeros((k, k), np.int64) for name in label_sets}
    rocs = {name: RocAccumulator() for name in label_sets}
    per_image = {name: [] for name in label_sets}
    t0 = time.perf_counter()
    for start, probs in predict_batches(model, images, batch_size):
        pred = probs.argmax(axis=1)
        for name, labels in label_sets.items():
            y = np.asarray(labels[start:start + len(pred)])
            for p_img, y_img in zip(pred, y):
                cm_img = confusion_matrix(p_img, y_img)
                cms[name] += cm_img
                per_image[name].append(scores_from_confusion(cm_img)["miou"])
            rocs[name].update(probs, y)
        if progress:
            progress(min(1.0, (start + len(pred)) / len(images)), f"{start + len(pred)}/{len(images)} images")
    seconds = time.perf_counter() - t0
    out = {}
    for name in label_sets:
        s = scores_from_confusion(cms[name])
        curves = rocs[name].curves()
        for row in s["per_class"]:
            row["auc"] = curves[row["class"]]["auc"]
        scored = [v for v in per_image[name] if v is not None]
        s.update({"roc": curves, "n_images": len(images), "eval_seconds": round(seconds, 1),
                  "seconds_per_image": round(seconds / max(len(images), 1), 4),
                  "per_image_miou": [None if v is None else round(v, 4) for v in per_image[name]],
                  "per_image_miou_median": round(float(np.median(scored)), 4) if scored else None})
        out[name] = s
    return out


def merge_with_previous(summary: dict, db) -> dict:
    """A partial run (one model, e.g. after a fine-tune) must not wipe the other models from
    the latest evaluate summary: keep their previous results, replace only what was re-scored."""
    evaluated = dict(summary["models"])
    previous = db.pipeline_runs.find_one({"stage": "evaluate", "dataset_version": DATASET_VERSION},
                                         sort=[("created_at", -1)])
    summary["models"] = {**(previous or {}).get("models", {}), **evaluated}
    summary["evaluated_in_this_run"] = list(evaluated)
    return summary


# ---------------------------------------------------------------------------------------
# Stage entry point
# ---------------------------------------------------------------------------------------
def run(progress: Progress = print_progress, registry=None, model_keys: list[str] | None = None,
        include_train: bool = True, db=None) -> dict:
    """Evaluate models on the held-out expert test set (and the training images)."""
    paths = get_paths()
    out = paths.processed
    if registry is None:  # command-line use: load the models here
        from app.core.config import get_settings

        from .model import ModelRegistry
        registry = ModelRegistry(get_settings())
        registry.load_all()
    keys = model_keys or registry.keys()
    db = db if db is not None else get_sync_db()

    import pandas as pd
    test_index = pd.read_csv(out / "index_test.csv")
    kept = test_index["kept"].to_numpy().astype(bool)
    test_images = np.load(out / "images_test.npy")
    test_labels = {lvl: np.load(out / f"labels_{lvl}_test.npy") for lvl in ("min1", "min2", "min3")}
    train_images = np.load(out / "images_train.npy", mmap_mode="r")
    train_labels = np.load(out / "labels_train.npy", mmap_mode="r")

    created = utcnow()
    summary = {"models": {}, "test_images_cleaned": int(kept.sum()), "test_images_all": len(kept),
               "train_images": len(train_images)}
    n_jobs = len(keys) * (2 if include_train else 1)
    job = 0
    for key in keys:
        lm = registry.get(key)

        def sub(frac, msg, _job=job, _key=key, _part="test"):
            progress((_job + frac) / n_jobs, f"{_key} [{_part}] {msg}")

        # One forward pass over all 322 test images; the cleaned subset is selected after.
        res_all = evaluate_arrays(lm.model, test_images,
                                  {f"{lvl}": lab for lvl, lab in test_labels.items()}, sub)
        res_clean = evaluate_arrays_subset(res_all, test_images, test_labels, kept, lm.model)
        results = {f"test_{lvl}": res_clean[lvl] for lvl in ("min1", "min2", "min3")}
        results["test_min3_uncleaned"] = res_all["min3"]
        job += 1
        if include_train:
            def sub_train(frac, msg, _job=job, _key=key):
                progress((_job + frac) / n_jobs, f"{_key} [train] {msg}")
            results["train"] = evaluate_arrays(lm.model, train_images, {"train": train_labels},
                                               sub_train)["train"]
            job += 1

        docs = []
        for split, s in results.items():
            docs.append({
                "model_key": key, "model_name": lm.display_name, "architecture": lm.architecture,
                "model_version": lm.version, "dataset_version": DATASET_VERSION, "split": split,
                "label_set": {"train": "crowd (train)", "test_min1": "expert ≥1",
                              "test_min2": "expert ≥2", "test_min3": "expert ≥3 (primary)",
                              "test_min3_uncleaned": "expert ≥3, before cleaning"}[split],
                "created_at": created, **s})
        db.metrics.insert_many(docs)
        write_json(paths.artifacts / "metrics" / f"{key}.json",
                   [{k: v for k, v in d.items() if k != "_id"} for d in docs])
        primary = results["test_min3"]
        summary["models"][key] = {"miou_test_min3": primary["miou"],
                                  "pixel_accuracy_test_min3": primary["pixel_accuracy"],
                                  "macro_f1_test_min3": primary["macro"]["f1"],
                                  "miou_test_min3_uncleaned": results["test_min3_uncleaned"]["miou"],
                                  "miou_train": results.get("train", {}).get("miou"),
                                  "version": lm.version}
    if model_keys:
        merge_with_previous(summary, db)
    save_stage_summary("evaluate", summary, db)
    progress(1.0, "Evaluation done: " + ", ".join(
        f"{k} mIoU {summary['models'][k]['miou_test_min3']:.3f}" for k in keys))
    return summary


def evaluate_arrays_subset(res_all: dict, images, labels: dict, kept: np.ndarray, model) -> dict:
    """Scores on the cleaned test subset. If cleaning removed nothing, reuse the full result;
    otherwise score the kept images again (cheap: 322 images at most)."""
    if kept.all():
        return res_all
    idx = np.flatnonzero(kept)
    return evaluate_arrays(model, images[idx], {lvl: lab[idx] for lvl, lab in labels.items()})


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="Evaluate models on the held-out test set")
    ap.add_argument("--models", nargs="*", help="model keys (default: all)")
    ap.add_argument("--no-train", action="store_true", help="skip scoring the training images")
    args = ap.parse_args()
    run(model_keys=args.models, include_train=not args.no_train)
