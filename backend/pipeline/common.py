"""Helpers shared by the pipeline stages: folders, database access and progress reporting."""
from __future__ import annotations

import json
import logging
import sys
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable

from pymongo import MongoClient

from app.core.config import get_settings

log = logging.getLogger("marsvision.pipeline")

DATASET_VERSION = "v1"  # bump when the gathered subset changes -> new data/raw/<version>/


@dataclass(frozen=True)
class Paths:
    data: Path
    raw: Path          # data/raw/v1           downloaded files, mirrored dataset structure
    processed: Path    # data/processed/v1     cleaned + preprocessed arrays
    artifacts: Path    # artifacts/            fitted transformers (joblib), exports
    logs: Path         # logs/                 rejected records, stage logs

    @property
    def raw_manifest(self) -> Path:
        return self.raw / "manifest.json"

    @property
    def clean_manifest(self) -> Path:
        return self.processed / "clean_manifest.json"

    @property
    def preprocess_artifact(self) -> Path:
        return self.artifacts / "preprocess.joblib"


def get_paths() -> Paths:
    s = get_settings()
    p = Paths(data=s.data_dir, raw=s.data_dir / "raw" / DATASET_VERSION,
              processed=s.data_dir / "processed" / DATASET_VERSION,
              artifacts=s.artifacts_dir, logs=s.logs_dir)
    for d in (p.raw, p.processed, p.artifacts, p.logs):
        d.mkdir(parents=True, exist_ok=True)
    return p


def get_sync_db():
    """The pipeline runs as plain (non-async) Python, so it uses PyMongo's normal client."""
    s = get_settings()
    client = MongoClient(s.mongodb_uri, serverSelectionTimeoutMS=5000, tz_aware=True)
    return client[s.mongodb_db]


# progress(fraction between 0 and 1, short message). The admin page shows it live.
Progress = Callable[[float, str], None]


def print_progress(fraction: float, message: str) -> None:
    # sys.__stdout__ = the real console, even while a stage hides a library's own printing
    print(f"[{fraction * 100:5.1f}%] {message}", file=sys.__stdout__, flush=True)


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def save_stage_summary(stage: str, summary: dict, db=None) -> dict:
    """Store a stage's before/after summary in MongoDB (`pipeline_runs`) and as JSON."""
    doc = {"stage": stage, "dataset_version": DATASET_VERSION, "created_at": utcnow(), **summary}
    out = get_paths().logs / f"{stage}_summary.json"
    out.write_text(json.dumps(doc, indent=2, default=str))
    try:
        (db if db is not None else get_sync_db()).pipeline_runs.insert_one(dict(doc))
    except Exception:
        log.exception("Could not save %s summary to MongoDB", stage)
    return doc


def write_json(path: Path, data) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, indent=1, default=str))
    tmp.replace(path)  # write-then-rename: a crash never leaves a half-written file


def read_json(path: Path):
    return json.loads(path.read_text())
