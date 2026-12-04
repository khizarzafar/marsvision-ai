"""Fetch a subset of the Kaggle dataset as ONE zip (used by the gather stage).

Why not download file by file? The Kaggle API rate-limits single-file downloads
(HTTP 429 "Too Many Requests") after a few dozen calls, so ~7,100 files would take more
than a day. The whole dataset is 16 GB, far more than the 1,610 images we need.

So we let Kaggle do the selecting, next to the data:
  1. build a tiny private Kaggle *script* whose only job is to copy the listed files into
     /kaggle/working/<ZIP_NAME> (the list is embedded in the script, compressed);
  2. `kaggle kernels push` runs it on Kaggle's servers (CPU, no internet needed);
  3. `kaggle kernels status` is polled until it finishes;
  4. `kaggle kernels output` downloads the single zip, which we extract into data/raw/v1.

Same pattern the DL project used to run its notebooks on Kaggle. Authentication is done
by the kaggle CLI itself from ~/.kaggle; this code never reads the token.
"""
from __future__ import annotations

import base64
import json
import re
import shutil
import subprocess
import sys
import time
import zipfile
import zlib
from pathlib import Path

from .common import Progress, print_progress

KERNEL_SLUG = "marsvision-ai-web-data-subset"
KERNEL_TITLE = "MarsVision AI Web Data Subset"
ZIP_NAME = "marsvision_subset.zip"

# The script that runs on Kaggle. __FILES__ is replaced by the compressed file list.
KERNEL_SCRIPT = r'''
# MarsVision AI - web app data subset: copies the listed AI4Mars files into one zip.
import base64, json, os, zipfile, zlib
ROOT_NAME = "__ROOT__"
FILES = json.loads(zlib.decompress(base64.b64decode("__FILES__")).decode())

root = None
for dirpath, dirnames, _ in os.walk("/kaggle/input"):
    if os.path.basename(dirpath) == ROOT_NAME:
        root = dirpath
        break
    if dirpath.count(os.sep) > 6:
        dirnames[:] = []
if root is None:
    raise SystemExit("dataset folder %s not found under /kaggle/input" % ROOT_NAME)

missing = 0
with zipfile.ZipFile("/kaggle/working/__ZIP__", "w", zipfile.ZIP_STORED) as z:
    for i, rel in enumerate(FILES):
        src = os.path.join(root, rel)
        if os.path.exists(src):
            z.write(src, rel)  # JPG / PNG are already compressed: store, don't deflate
        else:
            missing += 1
        if (i + 1) % 1000 == 0:
            print("packed", i + 1, "of", len(FILES), flush=True)
print("done:", len(FILES) - missing, "files packed,", missing, "missing", flush=True)
'''


def _kaggle_exe() -> str:
    exe = Path(sys.executable).parent / ("kaggle.exe" if sys.platform == "win32" else "kaggle")
    found = str(exe) if exe.exists() else shutil.which("kaggle")
    if not found:
        raise RuntimeError("Kaggle CLI not found (pip install kaggle).")
    return found


def _kaggle(*args: str) -> str:
    # explicit UTF-8: Windows' default code page can't decode the CLI's progress-bar characters
    res = subprocess.run([_kaggle_exe(), *args], capture_output=True, text=True,
                         encoding="utf-8", errors="replace")
    out = (res.stdout or "") + (res.stderr or "")
    if res.returncode != 0:
        raise RuntimeError(f"kaggle {args[0]} {args[1]} failed: {out.strip()[-400:]}")
    return out


def _username() -> str:
    import kaggle  # authenticates on import from ~/.kaggle

    name = kaggle.api.config_values.get("username")
    if not name:
        raise RuntimeError("Could not read the Kaggle username from the local Kaggle login.")
    return name


def _status(kernel_id: str) -> str:
    text = _kaggle("kernels", "status", kernel_id).strip()
    m = re.search(r'status "?([A-Za-z_.]+)"?', text)
    return (m.group(1) if m else text).split(".")[-1].lower()


def fetch_files(files: list[str], dataset: str, dataset_root: str, raw_dir: Path,
                progress: Progress = print_progress, poll_s: int = 20,
                timeout_min: int = 60) -> set[str]:
    """Bring `files` (paths inside `dataset_root`) into raw_dir. Returns the files received."""
    work = raw_dir.parent / f"_kaggle_{raw_dir.name}"
    kernel_dir, download_dir = work / "kernel", work / "download"
    shutil.rmtree(work, ignore_errors=True)
    kernel_dir.mkdir(parents=True)
    download_dir.mkdir(parents=True)

    kernel_id = f"{_username()}/{KERNEL_SLUG}"
    packed = base64.b64encode(zlib.compress(json.dumps(files).encode(), 9)).decode()
    script = (KERNEL_SCRIPT.replace("__ROOT__", dataset_root).replace("__ZIP__", ZIP_NAME)
              .replace("__FILES__", packed))
    (kernel_dir / "pack_subset.py").write_text(script, encoding="utf-8")
    (kernel_dir / "kernel-metadata.json").write_text(json.dumps({
        "id": kernel_id, "title": KERNEL_TITLE, "code_file": "pack_subset.py",
        "language": "python", "kernel_type": "script", "is_private": True,
        "enable_gpu": False, "enable_tpu": False, "enable_internet": False,
        "dataset_sources": [dataset], "competition_sources": [], "kernel_sources": [],
        "model_sources": [],
    }, indent=2))

    progress(0.02, f"Pushing a private Kaggle script that packs {len(files)} files into one zip")
    _kaggle("kernels", "push", "-p", str(kernel_dir))

    t0, last = time.time(), ""
    while True:
        time.sleep(poll_s)
        try:
            st = _status(kernel_id)
        except RuntimeError as exc:  # a network blip must not end the wait
            st = f"unknown ({str(exc).splitlines()[-1][:80]})"
        minutes = (time.time() - t0) / 60
        if st != last:
            progress(min(0.05 + minutes / timeout_min * 0.5, 0.55),
                     f"Kaggle script status: {st} ({minutes:.1f} min)")
            last = st
        if st == "complete":
            break
        if st in ("error", "cancelacknowledged", "cancelrequested"):
            raise RuntimeError(f"Kaggle script ended with status '{st}'. "
                               f"See https://www.kaggle.com/code/{kernel_id}")
        if minutes > timeout_min:
            raise RuntimeError("Kaggle script did not finish in time")

    progress(0.6, f"Downloading {ZIP_NAME} from the Kaggle script output")
    args = ["kernels", "output", kernel_id, "-p", str(download_dir), "--force"]
    try:
        _kaggle(*args, "--file-pattern", rf"^{re.escape(ZIP_NAME)}$")
    except RuntimeError as exc:
        if "file-pattern" not in str(exc) and "unrecognized" not in str(exc):
            raise
        _kaggle(*args)
    zip_path = next(download_dir.rglob(ZIP_NAME), None)
    if zip_path is None:
        raise RuntimeError(f"{ZIP_NAME} was not in the Kaggle script output")

    # Extract only names we asked for: a zip entry like "../../x" can never escape raw_dir.
    wanted, received = set(files), set()
    progress(0.8, "Extracting the zip into data/raw")
    with zipfile.ZipFile(zip_path) as z:
        for name in z.namelist():
            if name in wanted:
                dest = raw_dir / name
                dest.parent.mkdir(parents=True, exist_ok=True)
                with z.open(name) as src, dest.open("wb") as out:
                    shutil.copyfileobj(src, out)
                received.add(name)
    shutil.rmtree(work, ignore_errors=True)
    return received
