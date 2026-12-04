"""Background jobs: pipeline runs and fine-tuning, started from the admin page.

A job runs in ONE worker thread (heavy CPU work must not block the web server, and two
heavy jobs at once would make both crawl on a laptop). Its progress is kept in memory for
the live stream (server-sent events) and copied to MongoDB `jobs` so it survives a page
reload.
"""
from __future__ import annotations

import logging
import threading
import time
import traceback
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Callable

from bson import ObjectId

from ..core.config import get_settings
from ..core.security import utcnow

log = logging.getLogger("marsvision.jobs")

STAGES = ["gather", "clean", "features", "evaluate"]


class JobManager:
    def __init__(self):
        self._executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="job")
        self._state: dict[str, dict] = {}
        self._lock = threading.Lock()
        self.running_id: str | None = None

    def state(self, job_id: str) -> dict | None:
        with self._lock:
            s = self._state.get(job_id)
            return dict(s, events=list(s["events"])) if s else None

    def is_busy(self) -> bool:
        return self.running_id is not None

    def start(self, kind: str, params: dict, user: dict, work: Callable[[Callable, dict], dict]) -> str:
        """Register a job and run `work(progress, params)` in the worker thread."""
        from pipeline.common import get_sync_db

        job_id = str(ObjectId())
        doc = {"_id": ObjectId(job_id), "kind": kind, "params": params, "status": "queued",
               "progress": 0.0, "message": "Queued", "created_by": user["username"],
               "created_at": utcnow(), "finished_at": None, "result": None, "error": None}
        sync_db = get_sync_db()
        sync_db.jobs.insert_one(doc)
        with self._lock:
            self._state[job_id] = {"id": job_id, "kind": kind, "status": "queued", "progress": 0.0,
                                   "message": "Queued", "events": [], "seq": 0, "result": None, "error": None}
            self.running_id = job_id
        last_db_write = [0.0]

        def progress(fraction: float, message: str) -> None:
            fraction = max(0.0, min(1.0, float(fraction)))
            with self._lock:
                s = self._state[job_id]
                s.update(status="running", progress=fraction, message=message)
                s["seq"] += 1  # numbered, so the live stream knows which lines it already sent
                s["events"].append({"seq": s["seq"], "t": round(time.time(), 2),
                                    "progress": round(fraction, 4), "message": message})
                del s["events"][:-200]  # keep the last 200 lines in memory
            if time.time() - last_db_write[0] > 2 or fraction >= 1:  # at most every 2 s
                last_db_write[0] = time.time()
                sync_db.jobs.update_one({"_id": ObjectId(job_id)}, {"$set": {
                    "status": "running", "progress": fraction, "message": message}})

        def runner():
            try:
                progress(0.0, f"Started {kind}")
                result = work(progress, params)
                status, error = "done", None
            except Exception as exc:  # report the failure instead of crashing the server
                log.error("Job %s failed:\n%s", job_id, traceback.format_exc())
                result, status, error = None, "failed", f"{type(exc).__name__}: {exc}"
            with self._lock:
                s = self._state[job_id]
                s.update(status=status, result=result, error=error,
                         message=error or "Finished", progress=1.0 if status == "done" else s["progress"])
                s["seq"] += 1
                s["events"].append({"seq": s["seq"], "t": round(time.time(), 2),
                                    "progress": s["progress"], "message": s["message"]})
                self.running_id = None
            sync_db.jobs.update_one({"_id": ObjectId(job_id)}, {"$set": {
                "status": status, "result": _jsonable(result), "error": error,
                "progress": 1.0 if status == "done" else None, "message": error or "Finished",
                "finished_at": utcnow()}})

        self._executor.submit(runner)
        return job_id


def _jsonable(x):
    """Make a result safe to store in MongoDB (keys must be strings, no numpy types)."""
    import numpy as np
    if isinstance(x, dict):
        return {str(k): _jsonable(v) for k, v in x.items()}
    if isinstance(x, (list, tuple)):
        return [_jsonable(v) for v in x]
    if isinstance(x, (np.integer,)):
        return int(x)
    if isinstance(x, (np.floating,)):
        return float(x)
    return x


jobs = JobManager()


# ---------------------------------------------------------------------------------------
# Job bodies
# ---------------------------------------------------------------------------------------
def pipeline_work(registry):
    """Run the chosen pipeline stages in order, each reporting into its share of the bar."""

    def work(progress, params) -> dict:
        from pipeline import clean, evaluate, features, gather
        from pipeline.common import get_paths
        from pipeline.features import load_preprocess_artifact

        stages = [s for s in STAGES if s in params["stages"]]
        results = {}
        for i, stage in enumerate(stages):
            def sub(f, m, _i=i, _stage=stage):
                progress((_i + f) / len(stages), f"[{_stage}] {m}")
            if stage == "gather":
                results[stage] = gather.run(sub, limit=params.get("limit"))
            elif stage == "clean":
                results[stage] = clean.run(sub)
            elif stage == "features":
                results[stage] = features.run(sub)
                if registry is not None:  # the API starts using the new scaler at once
                    registry.preprocess = load_preprocess_artifact(get_paths().preprocess_artifact)
            elif stage == "evaluate":
                results[stage] = evaluate.run(sub, registry=registry,
                                              model_keys=params.get("models"),
                                              include_train=params.get("include_train", True))
        return {"stages": stages, "summaries": results}

    return work


def finetune_work(registry):
    def work(progress, params) -> dict:
        from pipeline import evaluate
        from pipeline.common import get_sync_db
        from pipeline.model import finetune

        out_dir = get_settings().artifacts_dir / "finetuned"
        info = finetune(registry, params["base_key"], out_dir, steps=params["steps"],
                        progress=lambda f, m: progress(0.75 * f, f"[train] {m}"))
        registry.add_model(Path(info["path"]), info["key"], info)
        db = get_sync_db()
        db.model_versions.insert_one({**info, "status": "ready", "created_at": utcnow(),
                                      "version": registry.get(info["key"]).version})
        summary = evaluate.run(lambda f, m: progress(0.75 + 0.25 * f, f"[evaluate] {m}"),
                               registry=registry, model_keys=[info["key"]], include_train=False)
        info["evaluation"] = summary["models"][info["key"]]
        return info

    return work
