"""Re-evaluating one model (e.g. after a fine-tune) keeps the other models in the summary."""
from __future__ import annotations

from datetime import datetime, timezone

from pipeline.common import DATASET_VERSION
from pipeline.evaluate import merge_with_previous


def test_partial_evaluation_keeps_other_models(sync_db):
    sync_db.pipeline_runs.insert_one({
        "stage": "evaluate", "dataset_version": DATASET_VERSION,
        "created_at": datetime.now(timezone.utc),
        "models": {"model_a": {"miou_test_min3": 0.80}, "model_b": {"miou_test_min3": 0.70}},
    })
    summary = {"models": {"model_b": {"miou_test_min3": 0.75}, "model_new": {"miou_test_min3": 0.77}}}

    merged = merge_with_previous(summary, sync_db)

    assert merged["models"]["model_a"]["miou_test_min3"] == 0.80   # kept from the last run
    assert merged["models"]["model_b"]["miou_test_min3"] == 0.75   # replaced by the new score
    assert merged["models"]["model_new"]["miou_test_min3"] == 0.77  # added
    assert sorted(merged["evaluated_in_this_run"]) == ["model_b", "model_new"]
