"""Entry point: ``uv run python -m claimscope.models [stage ...]``.

Stages run in this order, and each reads the output of the one before from disk, so any can be
rerun alone. With no argument, or ``all``, every stage runs.

    features  as-of features and scenarios for every claim
    train     fit the four models, calibrate, export web/data/model.json
    golden    golden vectors for the TypeScript parity test
    rings     retrospective rings of the sampled claims, web/data/rings.json
    cases     stratified case sample, web/data/cases.json
    review_rate  cost curve on the valid split, and the review rate it chooses
    holdout   hold-one-typology-out refits (slow)
    ablation  leave-one-feature-group-out LightGBM refits (slow)
    metrics   web/data/metrics_model.json, with the leakage audit of the claims book
"""

from __future__ import annotations

import argparse
import time
from collections.abc import Callable, Sequence

from claimscope.models.stages import stage_features, stage_golden, stage_train
from claimscope.models.stages_metrics import (
    stage_ablation,
    stage_holdout,
    stage_metrics,
    stage_review_rate,
)
from claimscope.models.stages_ship import stage_cases, stage_rings
from claimscope.paths import ensure_dirs

STAGES: dict[str, Callable[[], None]] = {
    "features": stage_features,
    "train": stage_train,
    "golden": stage_golden,
    "rings": stage_rings,
    "cases": stage_cases,
    "review_rate": stage_review_rate,
    "holdout": stage_holdout,
    "ablation": stage_ablation,
    "metrics": stage_metrics,
}
ALL = "all"


def main(argv: Sequence[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="python -m claimscope.models", description=__doc__)
    parser.add_argument("stages", nargs="*", choices=[ALL, *STAGES], metavar="stage")
    chosen = parser.parse_args(argv).stages
    names = list(STAGES) if not chosen or ALL in chosen else [n for n in STAGES if n in chosen]
    ensure_dirs()
    for name in names:
        started = time.perf_counter()
        STAGES[name]()
        print(f"{name}: done in {time.perf_counter() - started:.1f} s")


if __name__ == "__main__":
    main()
