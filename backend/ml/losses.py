"""Loss functions used by the admin "fine-tune" job.

Origin: copied from `marsvision/losses.py` of the MarsVision AI deep-learning project.
The final model was trained with weighted cross-entropy + Dice, so fine-tuning uses the same.
"""
from __future__ import annotations

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

from . import config as C


class DiceLoss(nn.Module):
    """1 - mean soft Dice over the classes present in the batch (ignored pixels excluded).

    Dice measures the overlap between the predicted and the true region of each class, so a
    small class (big rock) counts as much as a large one.
    """

    def __init__(self, num_classes: int = C.NUM_CLASSES, ignore_index: int = C.IGNORE_INDEX,
                 smooth: float = 1.0):
        super().__init__()
        self.num_classes = num_classes
        self.ignore_index = ignore_index
        self.smooth = smooth

    def forward(self, logits: torch.Tensor, target: torch.Tensor) -> torch.Tensor:
        probs = logits.float().softmax(dim=1)
        valid = target != self.ignore_index
        safe_target = torch.where(valid, target, torch.zeros_like(target))
        onehot = F.one_hot(safe_target, self.num_classes).permute(0, 3, 1, 2).float()
        v = valid.unsqueeze(1).float()
        probs, onehot = probs * v, onehot * v
        dims = (0, 2, 3)
        inter = (probs * onehot).sum(dims)
        denom = probs.sum(dims) + onehot.sum(dims)
        dice = (2 * inter + self.smooth) / (denom + self.smooth)
        present = onehot.sum(dims) > 0
        if not present.any():
            return logits.sum() * 0.0
        return 1.0 - dice[present].mean()


class CEDiceLoss(nn.Module):
    """(Weighted) cross-entropy + Dice."""

    def __init__(self, weight: torch.Tensor | None = None, dice_weight: float = 1.0):
        super().__init__()
        self.ce = nn.CrossEntropyLoss(weight=weight, ignore_index=C.IGNORE_INDEX)
        self.dice = DiceLoss()
        self.dice_weight = dice_weight

    def forward(self, logits, target):
        return self.ce(logits, target) + self.dice_weight * self.dice(logits, target)


def median_frequency_weights(class_counts, clip: float | None = 10.0) -> np.ndarray:
    """Median-frequency balancing: w_c = median(freq) / freq_c, clipped at `clip`.

    Common classes get weights below 1, rare classes above 1.
    """
    counts = np.asarray(class_counts, dtype=np.float64)
    freq = counts / max(counts.sum(), 1.0)
    w = np.median(freq) / np.maximum(freq, 1e-12)
    if clip:
        w = np.minimum(w, clip)
    return w
