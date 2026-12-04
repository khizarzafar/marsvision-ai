"""Stage 2 — Data cleaning (requirement B2).

Input: data/raw/v1/manifest.json (validated records from stage 1).
Output: data/processed/v1/clean_manifest.json + a before/after summary (console, logs/,
MongoDB `pipeline_runs`).

Steps, in order:
 1. Normalise structure and text: trim whitespace, file-name stems upper-case, split names
    lower-case, numbers as integers, paths with forward slashes.
 2. Missing values:
    * a record whose photo, label or mask file is missing on disk is REMOVED. A
      segmentation label is a hand-drawn map of the whole photo; there is no sound way to
      impute (invent) one, and a wrong label would teach / score the model wrongly;
    * a missing sol-group (test images have none) is IMPUTED from the spacecraft clock with
      the same rule the DL project used for its split (5-sol blocks), because it can be
      computed exactly.
 3. Duplicates: the same stem twice, or byte-identical photos (same MD5 hash). A training
    photo identical to a test photo is removed from train (it would leak the test answer).
 4. Per-image statistics (brightness, contrast, black / saturated pixels, sharpness, entropy;
    see features.image_stats) are computed for every photo.
 5. Outliers, two kinds:
    * hard rules for broken frames: > 50 % black pixels (blank), > 20 % saturated pixels
      (over-exposed), < 2 % labelled pixels (nothing to learn or score);
    * IQR fences fitted on the TRAINING images for brightness, contrast and sharpness:
      outside [Q1 − 3·IQR, Q3 + 3·IQR] is an outlier. We use 3·IQR ("extreme" outliers in
      Tukey's rule) instead of 1.5·IQR because Mars photos naturally vary with the time of
      day; 1.5 would throw away normal dark evening shots. Z-scores (|z| > 3) are reported
      alongside for comparison. The same train-fitted fences are applied to test images.

Run:  .venv\\Scripts\\python -m pipeline.clean
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from ml import config as C

from .common import (Progress, get_paths, print_progress, read_json, save_stage_summary,
                     write_json)
from .features import STAT_FEATURES, image_stats, open_image, resize_image

GROUP_SOLS = 5
IQR_K = 3.0
IQR_FEATURES = ["mean_brightness", "contrast_std", "sharpness"]
MAX_BLACK, MAX_SATURATED, MIN_LABELLED = 0.50, 0.20, 0.02


def normalise(df: pd.DataFrame) -> pd.DataFrame:
    df = df.copy()
    df["stem"] = df["stem"].astype(str).str.strip().str.upper()
    df["split"] = df["split"].astype(str).str.strip().str.lower()
    for col in ("sclk", "sol", "width", "height", "file_bytes"):
        df[col] = pd.to_numeric(df[col], errors="coerce").astype("Int64")
    for col in ("image_path", "mxy_path", "rng_path"):
        df[col] = df[col].astype(str).str.strip().str.replace("\\", "/", regex=False)
    df["label_paths"] = df["label_paths"].apply(
        lambda d: {str(k).strip().lower(): str(v).strip().replace("\\", "/") for k, v in d.items()})
    df["group"] = df["group"].replace({"": None, "nan": None})
    return df


def iqr_bounds(values: pd.Series, k: float = IQR_K) -> tuple[float, float]:
    q1, q3 = np.percentile(values, [25, 75])
    iqr = q3 - q1
    return float(q1 - k * iqr), float(q3 + k * iqr)


def _summary_row(df: pd.DataFrame) -> dict:
    return {"rows": int(len(df)), "train": int((df["split"] == "train").sum()),
            "test": int((df["split"] == "test").sum()),
            "nulls": {c: int(v) for c, v in df.isna().sum().items() if v}}


def run(progress: Progress = print_progress, db=None) -> dict:
    paths = get_paths()
    raw = read_json(paths.raw_manifest)
    df = pd.DataFrame(raw["records"])
    before = _summary_row(df)
    progress(0.02, f"Loaded {len(df)} raw records")
    removed: list[dict] = []

    def drop(mask: pd.Series, reason: str) -> None:
        nonlocal df
        for r in df[mask].itertuples():
            removed.append({"stem": r.stem, "split": r.split, "reason": reason})
        df = df[~mask].reset_index(drop=True)

    # 1. normalise
    df = normalise(df)

    # 2. missing values
    files_missing = df.apply(lambda r: not all((paths.raw / p).exists() for p in
                                               [r.image_path, r.mxy_path, r.rng_path,
                                                *r.label_paths.values()]), axis=1)
    drop(files_missing | df["sclk"].isna(), "missing file or clock value")
    group_len = C.MARS_SOL_SECONDS * GROUP_SOLS
    n_imputed = int(df["group"].isna().sum())
    df.loc[df["group"].isna(), "group"] = df.loc[df["group"].isna(), "sclk"].apply(
        lambda s: f"msl_{int(s) // group_len}")
    progress(0.05, f"Missing values: {sum(r['reason'].startswith('missing') for r in removed)} "
                   f"removed, {n_imputed} sol-groups imputed")

    # 3. duplicates
    drop(df.duplicated("stem", keep="first"), "duplicate stem")
    test_md5 = set(df.loc[df["split"] == "test", "md5"])
    drop((df["split"] == "train") & df["md5"].isin(test_md5), "train photo identical to a test photo")
    drop(df.duplicated("md5", keep="first"), "duplicate photo (same MD5)")

    # 4. per-image statistics
    stats = []
    for i, r in enumerate(df.itertuples()):
        stats.append(image_stats(resize_image(open_image(paths.raw / r.image_path))))
        if (i + 1) % 100 == 0 or i + 1 == len(df):
            progress(0.05 + 0.85 * (i + 1) / len(df), f"Statistics for {i + 1}/{len(df)} photos")
    stats_df = pd.DataFrame(stats)
    df = pd.concat([df.reset_index(drop=True), stats_df], axis=1)

    # 5. outliers
    drop(df["pct_black"] > MAX_BLACK, "blank frame (>50% black)")
    drop(df["pct_saturated"] > MAX_SATURATED, "over-exposed (>20% saturated)")
    drop(df["labelled_fraction"] < MIN_LABELLED, "almost no labelled pixels (<2%)")
    train = df[df["split"] == "train"]
    bounds = {f: iqr_bounds(train[f]) for f in IQR_FEATURES}
    z_counts = {}
    for f in IQR_FEATURES:
        mu, sd = train[f].mean(), train[f].std()
        z_counts[f] = int(((df[f] - mu).abs() / sd > 3).sum())  # reported, not used to drop
    for f, (lo, hi) in bounds.items():
        drop((df[f] < lo) | (df[f] > hi), f"IQR outlier: {f}")

    # Save: kept records + the removed test records (stage 5 cross-checks the uncleaned set).
    removed_stems = {r["stem"] for r in removed}
    raw_by_stem = {r["stem"].strip().upper(): r for r in raw["records"]}
    records = []
    for r in df.to_dict("records"):
        rec = {k: r[k] for k in ("stem", "split", "sclk", "sol", "group", "image_path", "label_paths",
                                 "mxy_path", "rng_path", "md5", "labelled_fraction", "class_fractions")}
        rec["sclk"], rec["sol"] = int(rec["sclk"]), int(rec["sol"])
        rec["stats"] = {f: float(r[f]) for f in STAT_FEATURES}
        records.append(rec)
    removed_test = []
    for r in removed:
        if r["split"] == "test" and r["stem"] in raw_by_stem:
            src = raw_by_stem[r["stem"]]
            img = paths.raw / src["image_path"]
            if img.exists():
                st = image_stats(resize_image(open_image(img)))
                removed_test.append({**{k: src[k] for k in ("stem", "split", "sclk", "sol",
                                                           "image_path", "label_paths",
                                                           "mxy_path", "rng_path")},
                                     "stats": st, "removed_reason": r["reason"]})

    after = _summary_row(df)
    reasons = pd.Series([r["reason"] for r in removed]).value_counts().to_dict() if removed else {}
    write_json(paths.clean_manifest, {"records": records, "removed": removed,
                                      "removed_test_records": removed_test,
                                      "iqr_bounds": bounds, "iqr_k": IQR_K})
    summary = {"before": before, "after": after, "removed_total": len(removed),
               "removed_by_reason": reasons, "sol_groups_imputed": n_imputed,
               "iqr_bounds": {f: [round(lo, 4), round(hi, 4)] for f, (lo, hi) in bounds.items()},
               "zscore_over_3_counts": z_counts,
               "stat_means_after": {f: round(float(df[f].mean()), 4) for f in STAT_FEATURES}}
    save_stage_summary("clean", summary, db)

    # Before / after table on the console
    print_table(before, after, reasons, n_imputed)
    progress(1.0, f"Clean done: {before['rows']} -> {after['rows']} rows "
                  f"({len(removed)} removed, {len(removed_stems & set(raw_by_stem))} distinct)")
    return summary


def print_table(before: dict, after: dict, reasons: dict, imputed: int) -> None:
    print("\n=== Cleaning summary ===============================")
    print(f"{'':22}{'before':>10}{'after':>10}")
    for key in ("rows", "train", "test"):
        print(f"{key:22}{before[key]:>10}{after[key]:>10}")
    print(f"{'null cells':22}{sum(before['nulls'].values()):>10}{sum(after['nulls'].values()):>10}")
    print(f"sol-groups imputed: {imputed}")
    for reason, n in reasons.items():
        print(f"  removed {n:4d}  {reason}")
    print("=====================================================\n")


if __name__ == "__main__":
    run()
