"""One-off provenance script: build data/source_manifest.csv from the DL project's split file.

Our deep-learning project audited the whole AI4Mars dataset on Kaggle and saved a split file
(`results/01_data_audit_eda_preprocess/outputs/01_data/splits.csv`): every Curiosity NavCam
image with its label, rover-body mask (mxy) and range mask (rng-30m), and whether it belongs
to train, validation or the expert test sets.

This script keeps only what the web pipeline needs (train + expert test rows), strips the
Kaggle mount prefix so the paths are relative to the dataset root, and writes one row per
image. The output CSV is committed to this repository, so the pipeline does not depend on
the DL project folder. It was run once with:

    .venv\\Scripts\\python scripts\\make_source_manifest.py "E:\\DL Project\\results\\01_data_audit_eda_preprocess\\outputs\\01_data\\splits.csv"
"""
from __future__ import annotations

import sys
from pathlib import Path

import pandas as pd

ROOT = "ai4mars-dataset-merged-0.6/"
OUT = Path(__file__).resolve().parents[1] / "data" / "source_manifest.csv"


def rel(p) -> str:
    if not isinstance(p, str) or not p:
        return ""
    i = p.find(ROOT)
    return p[i + len(ROOT):] if i >= 0 else p


def main(splits_csv: str) -> None:
    df = pd.read_csv(splits_csv)
    train = df[df["split"] == "train"]
    test = df[df["split"].str.startswith("test")]

    rows = []
    for r in train.itertuples():
        rows.append(dict(stem=r.stem, split="train", sclk=r.sclk, group=r.group,
                         image=rel(r.image_path), mxy=rel(r.mxy_path), rng=rel(r.rng_path),
                         label_train=rel(r.label_path), label_min1="", label_min2="", label_min3=""))
    for stem, g in test.groupby("stem", sort=True):
        first = g.iloc[0]
        row = dict(stem=stem, split="test", sclk=first.sclk, group="",
                   image=rel(first.image_path), mxy=rel(first.mxy_path), rng=rel(first.rng_path),
                   label_train="", label_min1="", label_min2="", label_min3="")
        for r in g.itertuples():
            row[f"label_{r.level}"] = rel(r.label_path)
        rows.append(row)

    out = pd.DataFrame(rows)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    out.to_csv(OUT, index=False)
    print(f"Wrote {len(out)} rows ({(out.split == 'train').sum()} train, "
          f"{(out.split == 'test').sum()} test) to {OUT}")


if __name__ == "__main__":
    main(sys.argv[1])
