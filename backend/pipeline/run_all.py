"""Run the pipeline stages in order from the command line.

    .venv\\Scripts\\python -m pipeline.run_all                       # all five stages
    .venv\\Scripts\\python -m pipeline.run_all --stages clean features
    .venv\\Scripts\\python -m pipeline.run_all --limit 40             # quick test run

Stage 4 (the model) has no separate step here: evaluation loads the models itself, and the
web server loads them at startup.
"""
from __future__ import annotations

import argparse
import time

from . import clean, evaluate, features, gather
from .common import print_progress

STAGES = {"gather": gather, "clean": clean, "features": features, "evaluate": evaluate}


def main() -> None:
    ap = argparse.ArgumentParser(description="MarsVision AI pipeline")
    ap.add_argument("--stages", nargs="+", choices=list(STAGES), default=list(STAGES))
    ap.add_argument("--limit", type=int, default=None, help="gather only this many images")
    ap.add_argument("--no-train-eval", action="store_true", help="evaluate on the test set only")
    args = ap.parse_args()
    for name in [s for s in STAGES if s in args.stages]:
        t0 = time.time()
        print(f"\n######## Stage: {name} ########")
        if name == "gather":
            gather.run(print_progress, limit=args.limit)
        elif name == "evaluate":
            evaluate.run(print_progress, include_train=not args.no_train_eval)
        else:
            STAGES[name].run(print_progress)
        print(f"######## {name} finished in {time.time() - t0:.0f} s ########")


if __name__ == "__main__":
    main()
