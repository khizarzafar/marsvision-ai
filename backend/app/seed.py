"""Demo snapshot: lets the app show real metrics on a fresh machine.

The full pipeline needs a ~570 MB download from Kaggle. So that the instructor can run the
app from the README without it, the newest evaluation results and pipeline summaries are
exported to `data/exports/snapshot.json` (committed to Git). At startup, if the `metrics`
collection is empty, that snapshot is loaded. Running the pipeline later replaces it with
fresh results.

Export (after running the pipeline):  .venv\\Scripts\\python -m app.seed export
"""
from __future__ import annotations

import json
import logging
import sys
from datetime import datetime

from .core.config import get_settings

log = logging.getLogger("marsvision")


def snapshot_path():
    return get_settings().data_dir / "exports" / "snapshot.json"


def _restore_dates(doc: dict) -> dict:
    for key in ("created_at",):
        if isinstance(doc.get(key), str):
            doc[key] = datetime.fromisoformat(doc[key])
    return doc


async def seed_if_empty(db) -> None:
    path = snapshot_path()
    if not path.exists() or await db.metrics.estimated_document_count() > 0:
        return
    data = json.loads(path.read_text())
    if data.get("metrics"):
        await db.metrics.insert_many([_restore_dates(d) for d in data["metrics"]])
    if data.get("pipeline_runs") and await db.pipeline_runs.estimated_document_count() == 0:
        await db.pipeline_runs.insert_many([_restore_dates(d) for d in data["pipeline_runs"]])
    log.info("Loaded demo snapshot: %d metric documents", len(data.get("metrics", [])))


def export() -> None:
    """Write the newest metrics per (model, split) and newest summary per stage."""
    from pipeline.common import get_sync_db

    db = get_sync_db()
    latest = db.metrics.aggregate([
        {"$sort": {"created_at": -1}},
        {"$group": {"_id": {"m": "$model_key", "s": "$split"}, "doc": {"$first": "$$ROOT"}}},
        {"$replaceRoot": {"newRoot": "$doc"}}, {"$project": {"_id": 0}},
        {"$sort": {"model_key": 1, "split": 1}}])
    runs = [db.pipeline_runs.find_one({"stage": s}, sort=[("created_at", -1)], projection={"_id": 0})
            for s in ("gather", "clean", "features", "evaluate")]
    data = {"metrics": list(latest), "pipeline_runs": [r for r in runs if r]}
    path = snapshot_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, default=lambda o: o.isoformat() if hasattr(o, "isoformat") else str(o)))
    print(f"Exported {len(data['metrics'])} metric documents and {len(data['pipeline_runs'])} "
          f"stage summaries to {path}")


if __name__ == "__main__" and len(sys.argv) > 1 and sys.argv[1] == "export":
    export()
