"""One-off provenance script: copy the DL project's learning curves for the docs page.

Reads the per-epoch training histories saved by our deep-learning project
(results/<experiment>/outputs/.../*_history.json) and writes the curves the frontend's
model-documentation page draws (frontend/content/dl-curves.json). Run once with:

    .venv\\Scripts\\python scripts\\export_dl_curves.py "E:\\DL Project\\results"
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

OUT = Path(__file__).resolve().parents[2] / "frontend" / "content" / "dl-curves.json"

RUNS = {
    "architectures": {
        "U-Net (scratch)": "05_architecture_comparison/outputs/05_architectures/unet_scratch_history.json",
        "U-Net + EfficientNet-B0": "05_architecture_comparison/outputs/05_architectures/unet_effb0_history.json",
        "SegFormer-B0": "05_architecture_comparison/outputs/05_architectures/segformer_b0_history.json",
    },
    "optimizers": {
        "SGD (lr 0.1)": "03_optimizer_comparison/outputs/03_optimizers/full_sgd_history.json",
        "SGD + momentum (lr 0.03)": "03_optimizer_comparison/outputs/03_optimizers/full_sgd_momentum_history.json",
        "Adam (lr 1e-3)": "03_optimizer_comparison/outputs/03_optimizers/full_adam_history.json",
    },
    "losses": {
        "CE": "05_architecture_comparison/outputs/05_architectures/segformer_b0_history.json",
        "WCE": "07_improvement_class_imbalance/outputs/07_improvement/segformer_b0_wce_history.json",
        "WCE + Dice": "07_improvement_class_imbalance/outputs/07_improvement/segformer_b0_wce_dice_history.json",
    },
}


def main(results_dir: str) -> None:
    root = Path(results_dir)
    out = {}
    for group, runs in RUNS.items():
        rows: dict[int, dict] = {}
        for name, rel in runs.items():
            hist = json.loads((root / rel).read_text())
            for e in hist["epochs"]:
                row = rows.setdefault(e["epoch"], {"epoch": e["epoch"]})
                row[f"{name}|val_miou"] = round(e["val_miou"], 4)
                row[f"{name}|train_loss"] = round(e["train_loss"], 4)
                row[f"{name}|val_loss"] = round(e["val_loss"], 4)
        out[group] = {"series": list(runs), "rows": [rows[k] for k in sorted(rows)]}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, indent=1))
    print(f"Wrote {OUT}")


if __name__ == "__main__":
    main(sys.argv[1])
