"""Our own metric code (pipeline/evaluate.py) must agree with scikit-learn."""
from __future__ import annotations

import numpy as np
from sklearn.metrics import (accuracy_score, confusion_matrix as sk_confusion, f1_score,
                             jaccard_score, precision_score, recall_score, roc_auc_score)

from ml import config as C
from pipeline.evaluate import RocAccumulator, confusion_matrix, scores_from_confusion
from pipeline.model import hazard_assessment


def _random_case(seed=0, n=20000):
    rng = np.random.default_rng(seed)
    target = rng.integers(0, 4, n)
    pred = np.where(rng.random(n) < 0.7, target, rng.integers(0, 4, n))  # 70% correct-ish
    target[rng.random(n) < 0.1] = C.IGNORE_INDEX                          # 10% ignored
    return pred, target


def test_confusion_and_scores_match_sklearn():
    pred, target = _random_case()
    keep = target != C.IGNORE_INDEX
    p, t = pred[keep], target[keep]
    cm = confusion_matrix(pred, target)
    np.testing.assert_array_equal(cm, sk_confusion(t, p, labels=[0, 1, 2, 3]))
    s = scores_from_confusion(cm)
    assert abs(s["pixel_accuracy"] - accuracy_score(t, p)) < 1e-6
    for avg in ("macro", "weighted"):
        assert abs(s[avg]["precision"] - precision_score(t, p, average=avg)) < 1e-6
        assert abs(s[avg]["recall"] - recall_score(t, p, average=avg)) < 1e-6
        assert abs(s[avg]["f1"] - f1_score(t, p, average=avg)) < 1e-6
    per_class_iou = jaccard_score(t, p, average=None)
    for c in range(4):
        assert abs(s["per_class"][c]["iou"] - per_class_iou[c]) < 1e-6
    assert abs(s["miou"] - per_class_iou.mean()) < 1e-6


def test_absent_class_is_not_averaged():
    target = np.array([0, 0, 1, 1])
    pred = np.array([0, 0, 1, 0])
    s = scores_from_confusion(confusion_matrix(pred, target))
    assert s["per_class"][3]["recall"] is None   # no true big-rock pixels: undefined, not 0
    assert abs(s["miou"] - np.mean([2 / 3, 1 / 2])) < 1e-6


def test_roc_auc_matches_sklearn():
    rng = np.random.default_rng(1)
    n = 4 * 32 * 32
    target = rng.integers(0, 4, n)
    logits = rng.normal(0, 1, (n, 4))
    logits[np.arange(n), target] += 1.5         # informative but imperfect scores
    probs = np.exp(logits) / np.exp(logits).sum(1, keepdims=True)
    acc = RocAccumulator(bins=100_000)          # fine bins -> almost exact
    acc.update(probs.T.reshape(1, 4, 4 * 32, 32), target.reshape(1, 4 * 32, 32))
    curves = acc.curves()
    for c, name in enumerate(C.CLASS_NAMES):
        expected = roc_auc_score(target == c, probs[:, c])
        assert abs(curves[name]["auc"] - expected) < 2e-3
        assert curves[name]["fpr"][0] == 0 and curves[name]["tpr"][-1] == 1


def test_hazard_score():
    assert hazard_assessment({"sand": 0.0, "big_rock": 0.0})["drivability"] == 100
    h = hazard_assessment({"sand": 0.3, "big_rock": 0.1})
    assert h["drivability"] == 40.0 and h["hazard_level"] == "high"
    assert hazard_assessment({"sand": 1.0, "big_rock": 1.0})["drivability"] == 0
