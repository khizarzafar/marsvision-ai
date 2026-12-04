"""Stage 1 — Data gathering (requirement B1).

Source: AI4Mars Merged v0.6 (NASA JPL, CC BY 4.0), Kaggle mirror `darshannnnnn/ai4mars-raw`.
We use only Curiosity NavCam (`msl/ncam`), the camera the rover drives with.

What this stage does:
  1. Reads `data/source_manifest.csv` (every NavCam train image and all 322 expert-test
     images, with the paths of their label and mask files; see scripts/make_source_manifest.py).
  2. Selects the subset: all 322 test images + 1,288 training images (fixed random seed,
     spread over all sol-groups) = 1,610 images, an exact 80 / 20 train / test split.
  3. Fetches the files with the official Kaggle CLI into `data/raw/v1/`, keeping the
     dataset's folder structure (this is the versioned raw-data folder). A small private
     Kaggle script packs exactly these files into one zip next to the data, and we download
     that zip (pipeline/kaggle_pack.py). Files already present are skipped, so it can resume.
  4. Builds one `RawImageRecord` per image and validates it with Pydantic. A record that
     fails (missing or unreadable file, wrong image size, label values outside the
     documented set) is written to `logs/gather_rejected.jsonl` and left out.
  5. Saves the valid records to `data/raw/v1/manifest.json` and MongoDB `dataset_records`.

Authentication: the kaggle package reads the API token from the user's ~/.kaggle folder by
itself; this code never reads or prints it.

Run:  .venv\\Scripts\\python -m pipeline.gather            (add --limit 20 for a quick test)
"""
from __future__ import annotations

import argparse
import hashlib
import json
import random
import shutil
from datetime import datetime
from pathlib import Path
from typing import Literal

import numpy as np
import pandas as pd
from PIL import Image
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator, model_validator

from ml import config as C

from . import kaggle_pack
from .common import (DATASET_VERSION, Progress, get_paths, get_sync_db, log, print_progress,
                     save_stage_summary, utcnow, write_json)

DATASET = "darshannnnnn/ai4mars-raw"
DATASET_ROOT = "ai4mars-dataset-merged-0.6"
N_TRAIN = 1288          # 1,288 train + 322 test = 1,610 images -> 80 / 20
SEED = 42
SOURCE_MANIFEST = Path(__file__).resolve().parents[1] / "data" / "source_manifest.csv"

# Curiosity's spacecraft clock read about 397,502,280 s at landing (6 Aug 2012, ~15:00
# local Mars time, i.e. 0.62 of sol 0 had passed). Used only for an *approximate* sol number.
LANDING_SCLK = 397_502_280
LANDING_SOL_FRACTION = 0.62
VALID_LABEL_VALUES = set(range(C.NUM_CLASSES)) | {C.IGNORE_INDEX}


class RawImageRecord(BaseModel):
    """One gathered NavCam image = one row of our dataset.

    The 13 fields after `split` are the row's features (metadata + label statistics).
    """

    model_config = ConfigDict(extra="forbid")

    stem: str = Field(pattern=r"^N[LR][A-Z]_\d{9}EDR_\w+$")  # e.g. NLA_397586934EDR_F0010008AUT_04096M1
    rover: Literal["msl"] = "msl"
    camera: Literal["ncam"] = "ncam"
    split: Literal["train", "test"]
    sclk: int = Field(gt=397_000_000, lt=1_000_000_000)      # spacecraft clock (s)
    sol: int = Field(ge=0)                                     # approximate Martian day
    group: str | None = None                                   # 5-sol block used by the DL split
    image_path: str                                            # relative to data/raw/v1
    label_paths: dict[str, str]                                # {"train": ...} or {"min1","min2","min3"}
    mxy_path: str                                              # rover-body mask
    rng_path: str                                              # "further than 30 m" mask
    width: int
    height: int
    file_bytes: int = Field(gt=1000)
    md5: str = Field(min_length=32, max_length=32)
    label_values: list[int]
    labelled_fraction: float = Field(ge=0, le=1)
    class_fractions: dict[str, float]                          # share of labelled pixels per class
    gathered_at: datetime

    @field_validator("label_values")
    @classmethod
    def only_documented_values(cls, v: list[int]) -> list[int]:
        bad = sorted(set(v) - VALID_LABEL_VALUES)
        if bad:
            raise ValueError(f"label contains undocumented values {bad}")
        return v

    @model_validator(mode="after")
    def check_record(self):
        if (self.width, self.height) != (1024, 1024):
            raise ValueError(f"NavCam images are 1024x1024, got {self.width}x{self.height}")
        expected = {"train"} if self.split == "train" else {"min1", "min2", "min3"}
        if set(self.label_paths) != expected:
            raise ValueError(f"{self.split} record needs labels {sorted(expected)}")
        return self


# ---------------------------------------------------------------------------------------
# 1. Select the subset
# ---------------------------------------------------------------------------------------
def select_subset(limit: int | None = None) -> pd.DataFrame:
    """All expert-test images + N_TRAIN training images spread over the sol-groups."""
    src = pd.read_csv(SOURCE_MANIFEST, dtype=str, keep_default_na=False)
    test = src[src["split"] == "test"]
    train = src[src["split"] == "train"]
    # Shuffle inside each 5-sol group, then take images round-robin across groups, so the
    # sample covers the whole mission instead of a few busy days.
    rng = random.Random(SEED)
    by_group = {g: list(df.index) for g, df in train.groupby("group", sort=True)}
    for idx in by_group.values():
        rng.shuffle(idx)
    chosen, round_no = [], 0
    while len(chosen) < N_TRAIN:
        for idx in by_group.values():
            if round_no < len(idx) and len(chosen) < N_TRAIN:
                chosen.append(idx[round_no])
        round_no += 1
    subset = pd.concat([test, train.loc[chosen]]).reset_index(drop=True)
    if limit:  # quick test: a few of each split
        subset = pd.concat([subset[subset.split == "test"].head(max(1, limit // 5)),
                            subset[subset.split == "train"].head(limit - max(1, limit // 5))])
    return subset.reset_index(drop=True)


def files_of(row) -> list[str]:
    files = [row["image"], row["mxy"], row["rng"]]
    files += [row[c] for c in ("label_train", "label_min1", "label_min2", "label_min3") if row[c]]
    return files


# ---------------------------------------------------------------------------------------
# 2. Download
# ---------------------------------------------------------------------------------------
def download_missing(all_files: list[str], raw_dir: Path, progress: Progress) -> dict[str, str]:
    """Fetch every file not yet in raw_dir. Returns {path: error} for files still missing.

    Files already on disk are skipped, so the stage can resume. The rest arrive as one zip
    packed on Kaggle (see kaggle_pack.py for why: single-file downloads are rate-limited).
    """
    missing = [f for f in all_files
               if not ((raw_dir / f).exists() and (raw_dir / f).stat().st_size > 0)]
    progress(0.01, f"{len(all_files) - len(missing)} files already present, {len(missing)} to fetch")
    if not missing:
        return {}
    try:
        received = kaggle_pack.fetch_files(missing, DATASET, DATASET_ROOT, raw_dir,
                                           progress=lambda f, m: progress(0.9 * f, m))
    except RuntimeError as exc:
        return {f: str(exc)[:200] for f in missing}
    return {f: "not in the Kaggle dataset" for f in missing if f not in received}


# ---------------------------------------------------------------------------------------
# 3. Validate
# ---------------------------------------------------------------------------------------
def _md5(path: Path) -> str:
    return hashlib.md5(path.read_bytes()).hexdigest()


def build_record(row, raw_dir: Path) -> dict:
    """Read the downloaded files and collect the record's fields (validation comes after)."""
    img_path = raw_dir / row["image"]
    with Image.open(img_path) as im:
        width, height = im.size
        im.load()  # forces a full decode: a truncated JPEG fails here
    labels = ({"train": row["label_train"]} if row["split"] == "train" else
              {lvl: row[f"label_{lvl}"] for lvl in ("min1", "min2", "min3") if row[f"label_{lvl}"]})
    for p in [row["mxy"], row["rng"], *labels.values()]:
        if not (raw_dir / p).exists():
            raise FileNotFoundError(p)
    # Label statistics from the most inclusive label (train label, or the min1 expert label).
    main_label = labels.get("train") or labels.get("min1") or next(iter(labels.values()))
    lab = np.asarray(Image.open(raw_dir / main_label))
    if lab.ndim == 3:
        lab = lab[..., 0]
    values, counts = np.unique(lab, return_counts=True)
    count = dict(zip(values.tolist(), counts.tolist()))
    labelled = sum(count.get(c, 0) for c in range(C.NUM_CLASSES))
    sclk = int(row["sclk"])
    return dict(
        stem=row["stem"], split=row["split"], sclk=sclk,
        sol=int((sclk - LANDING_SCLK) / C.MARS_SOL_SECONDS + LANDING_SOL_FRACTION),
        group=row["group"] or None, image_path=row["image"], label_paths=labels,
        mxy_path=row["mxy"], rng_path=row["rng"], width=width, height=height,
        file_bytes=img_path.stat().st_size, md5=_md5(img_path), label_values=sorted(count),
        labelled_fraction=round(labelled / lab.size, 5),
        class_fractions={n: round(count.get(c, 0) / labelled, 5) if labelled else 0.0
                         for c, n in enumerate(C.CLASS_NAMES)},
        gathered_at=utcnow())


# ---------------------------------------------------------------------------------------
# Stage entry point
# ---------------------------------------------------------------------------------------
def run(progress: Progress = print_progress, limit: int | None = None, db=None) -> dict:
    paths = get_paths()
    subset = select_subset(limit)
    all_files = sorted({f for _, r in subset.iterrows() for f in files_of(r)})
    progress(0.0, f"Selected {len(subset)} images ({(subset.split == 'train').sum()} train, "
                  f"{(subset.split == 'test').sum()} test) = {len(all_files)} files")

    failed = download_missing(all_files, paths.raw, progress)

    # Validate every record; reject (and log) the invalid ones.
    rejected_log = paths.logs / "gather_rejected.jsonl"
    records, rejected = [], []
    for i, row in subset.iterrows():
        try:
            missing = [f for f in files_of(row) if f in failed]
            if missing:
                raise FileNotFoundError(f"download failed: {missing[0]} ({failed[missing[0]]})")
            record = RawImageRecord.model_validate(build_record(row, paths.raw))
            records.append(record.model_dump(mode="json"))
        except (ValidationError, OSError, ValueError) as exc:
            reason = (exc.errors()[0]["msg"] if isinstance(exc, ValidationError)
                      else f"{type(exc).__name__}: {exc}")
            rejected.append({"stem": row["stem"], "split": row["split"], "reason": str(reason)[:300],
                             "ts": utcnow().isoformat()})
        if (i + 1) % 100 == 0:
            progress(0.9 + 0.09 * (i + 1) / len(subset), f"Validated {i + 1}/{len(subset)} records")
    shutil.rmtree(paths.raw / "_incoming", ignore_errors=True)  # left over from older runs
    with rejected_log.open("w") as f:
        for r in rejected:
            f.write(json.dumps(r) + "\n")

    write_json(paths.raw_manifest, {"dataset": DATASET, "dataset_version": DATASET_VERSION,
                                    "licence": "CC BY 4.0 (NASA JPL AI4Mars)", "records": records})
    db = db if db is not None else get_sync_db()
    db.dataset_records.delete_many({"dataset_version": DATASET_VERSION})
    if records:
        db.dataset_records.insert_many([{**r, "dataset_version": DATASET_VERSION} for r in records])

    n_train = sum(r["split"] == "train" for r in records)
    summary = {"selected": len(subset), "files": len(all_files), "download_failures": len(failed),
               "valid_records": len(records), "rejected_records": len(rejected),
               "valid_train": n_train, "valid_test": len(records) - n_train,
               "rejected_examples": rejected[:5]}
    save_stage_summary("gather", summary, db)
    progress(1.0, f"Gather done: {len(records)} valid, {len(rejected)} rejected "
                  f"(see {rejected_log.name})")
    log.info("gather summary %s", summary)
    return summary


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--limit", type=int, default=None, help="only gather this many images (testing)")
    args = ap.parse_args()
    run(limit=args.limit)
