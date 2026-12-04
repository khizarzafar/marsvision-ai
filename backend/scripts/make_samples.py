"""Build the sample gallery (backend/samples/) from the gathered expert-test photos.

Picks 12 varied photos from the 322 expert-labelled test images, so visitors can try the
model without uploading anything and compare it with the experts' labels:
  * every label is first masked (rover body, far range) and measured; only photos where at
    least 20% of the ground stays labelled are eligible;
  * then the photos richest in sand, bedrock and soil, up to three with big rocks (rare),
    and a few seeded random ones, one photo per rover position;
  * each photo is saved as a 512 x 512 JPEG, and its "min3" expert label (rover body and
    far range masked out, resized to 256 x 256 with nearest neighbour) as a PNG.

The photos come from AI4Mars (NASA JPL), licensed CC BY 4.0; samples.json says so.

Run after the gather stage:  .venv\\Scripts\\python -m scripts.make_samples
"""
from __future__ import annotations

import json
import random
from pathlib import Path

import numpy as np
from PIL import Image

from ml import config as C
from pipeline.common import get_paths, read_json
from pipeline.features import _read_gray, mask_label, open_image, resize_label

OUT = Path(__file__).resolve().parents[1] / "samples"
N_TOTAL = 12
SEED = 7
LABELS = dict(zip(C.CLASS_NAMES, ("soil", "bedrock", "sand", "big rock")))


MIN_LABELLED = 0.2  # a sample is only useful for the expert comparison if enough ground is labelled


def pick(records: list[dict]) -> list[dict]:
    """records carry "class_fractions" and "labelled" measured on the masked label."""
    records = [r for r in records if r["labelled"] >= MIN_LABELLED]
    chosen: list[dict] = []

    def sequence(r):  # photos from one rover position (F-number) look alike: keep one each
        return r["stem"].split("EDR_")[1][:8]

    def take(rows, n):
        """Add the first n rows from a rover position not chosen yet."""
        for r in rows:
            if n == 0:
                break
            if sequence(r) not in {sequence(c) for c in chosen}:
                chosen.append(r)
                n -= 1

    by = lambda cls: sorted(records, key=lambda r: -r["class_fractions"][cls])  # noqa: E731
    take([r for r in records if r["class_fractions"]["big_rock"] > 0.005], 3)
    take(by("sand"), 3)
    take(by("bedrock"), 2)
    take(by("soil"), 2)
    rest = [r for r in records if r not in chosen]
    random.Random(SEED).shuffle(rest)
    take(rest, N_TOTAL - len(chosen))
    return chosen


def label_stats(label: np.ndarray) -> tuple[dict[str, float], float]:
    """Class shares among labelled pixels, and the labelled share of the photo, measured on
    the masked 256 x 256 label we ship, so the text matches what the app compares against."""
    valid = label != C.IGNORE_INDEX
    n = int(valid.sum())
    fr = {name: (float((label == i).sum()) / n if n else 0.0) for i, name in enumerate(C.CLASS_NAMES)}
    return fr, n / label.size


def describe(rec: dict, fr: dict[str, float], labelled: float) -> tuple[str, str, list[str]]:
    ranked = sorted(fr, key=fr.get, reverse=True)
    main = ranked[0]
    tags = [LABELS[c] for c in ranked if fr[c] >= 0.1] or [LABELS[main]]
    if fr["big_rock"] > 0.005 and "big rock" not in tags:
        tags.append("big rock")
    title = f"Sol {rec['sol']} · {LABELS[main]}"
    parts = ", ".join(f"{LABELS[c]} {fr[c] * 100:.0f}%" for c in ranked if fr[c] >= 0.01)
    text = (f"Curiosity NavCam, about sol {rec['sol']}. Expert labels: {parts} "
            f"(of the {labelled * 100:.0f}% of pixels the experts labelled, rover and far range excluded).")
    return title, text, tags


def main() -> None:
    paths = get_paths()
    records = [r for r in read_json(paths.raw_manifest)["records"] if r["split"] == "test"]
    if not records:
        raise SystemExit("No test records: run the gather stage first.")
    OUT.mkdir(exist_ok=True)
    for old in OUT.glob("*.*"):
        if old.suffix in (".jpg", ".png"):
            old.unlink()

    # Measure every test photo on the label we would ship (rover body and far range masked).
    labels: dict[str, np.ndarray] = {}
    measured = []
    for rec in records:
        label = mask_label(_read_gray(paths.raw / rec["label_paths"]["min3"]),
                           _read_gray(paths.raw / rec["mxy_path"]), _read_gray(paths.raw / rec["rng_path"]))
        small = resize_label(label)
        fr, labelled = label_stats(small)
        labels[rec["stem"]] = small
        measured.append({**rec, "class_fractions": fr, "labelled": labelled})

    samples = []
    for i, rec in enumerate(pick(measured), start=1):
        sid = f"s{i:02d}"
        img = open_image(paths.raw / rec["image_path"]).resize((512, 512), Image.BILINEAR)
        img.save(OUT / f"{sid}.jpg", "JPEG", quality=88)
        Image.fromarray(labels[rec["stem"]]).save(OUT / f"{sid}_gt.png", optimize=True)
        title, text, tags = describe(rec, rec["class_fractions"], rec["labelled"])
        samples.append({"id": sid, "title": title, "description": text, "sol": rec["sol"], "tags": tags,
                        "has_ground_truth": True, "image": f"{sid}.jpg", "ground_truth": f"{sid}_gt.png",
                        "source_stem": rec["stem"]})
        print(f"{sid}  {rec['stem']}  {title}  [{', '.join(tags)}]")

    (OUT / "samples.json").write_text(json.dumps({
        "credit": "AI4Mars dataset, NASA Jet Propulsion Laboratory, CC BY 4.0 "
                  "(Kaggle mirror darshannnnnn/ai4mars-raw). Photos resized; labels = expert min3 set.",
        "samples": samples}, indent=2))
    print(f"wrote {len(samples)} samples to {OUT}")


if __name__ == "__main__":
    main()
