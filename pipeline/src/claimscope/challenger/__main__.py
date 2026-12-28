"""Train the PyTorch challenger and compare it with LightGBM on the same test claims.

    uv run --group torch python -m claimscope.challenger

Needs the built features and LightGBM scores (``python -m claimscope.models`` first). Writes
pipeline/eval/pytorch_comparison.json. The claims are simulated.
"""

from __future__ import annotations

import argparse
from collections.abc import Sequence
from pathlib import Path
from typing import Any

import numpy as np
import polars as pl
import torch
from numpy.typing import NDArray

from claimscope.challenger import leakage
from claimscope.challenger.bootstrap import bootstrap, score_metrics
from claimscope.challenger.network import BATCH_SIZE, DROPOUT, HIDDEN, fit_network
from claimscope.models import evaluation as ev
from claimscope.models.calibration import fit_calibration
from claimscope.models.constants import SCORES_PATH, SEED
from claimscope.models.features import FEATURE_NAMES
from claimscope.models.jsonio import write_json
from claimscope.models.stages import load_all
from claimscope.models.train import Splits
from claimscope.paths import REPO_ROOT

REPORT_PATH = REPO_ROOT / "pipeline" / "eval" / "pytorch_comparison.json"
DRAWS = 2000
# Networks trained with other seeds, to show how far training luck moves the score.
SEEDS = 5

FloatArray = NDArray[np.float64]
BoolArray = NDArray[np.bool_]


def verdict(difference: dict[str, float]) -> str:
    """The challenger replaces LightGBM only if the whole interval of the gain is above zero."""
    if difference["low"] > 0:
        return "PyTorch scores higher; review before any change to production"
    if difference["high"] < 0:
        return "PyTorch loses; LightGBM stays in production"
    return "No clear difference; LightGBM stays in production"


def without_links(
    raw: dict[str, FloatArray], y: BoolArray, rows: NDArray[np.intp]
) -> dict[str, Any]:
    """Both models again, without the test claims that share an entity with a train fraud claim.
    The metrics are left out when what remains does not hold both fraud and honest claims."""
    block: dict[str, Any] = {"claims": len(rows)}
    if y[rows].any() and not y[rows].all():
        for name, values in raw.items():
            metrics = score_metrics(values[rows], y[rows])
            block[name] = {m: ev.rounded(v) for m, v in metrics.items()}
    return block


def compare(
    frame: pl.DataFrame,
    x: FloatArray,
    y: BoolArray,
    splits: Splits,
    scores: pl.DataFrame,
    *,
    draws: int = DRAWS,
    seeds: int = SEEDS,
) -> dict[str, Any]:
    """Both models on the same claims. `scores` is the LightGBM score table, claim for claim."""
    train, valid, test = splits.train, splits.fit_valid, splits.test
    if scores["claim_id"].to_list() != frame["claim_id"].to_list():
        raise ValueError("LightGBM scores do not match the claims; rerun the train stage")

    fitted = fit_network(x[train], y[train], x[valid], y[valid], seed=SEED)
    raw = {"pytorch": fitted.logits(x), "lightgbm": scores["raw"].to_numpy()}

    valid_dates = frame[valid.tolist()]["loss_date"]
    calibrated: dict[str, dict[str, float]] = {}
    curves: dict[str, list[dict[str, float]]] = {}
    bins: dict[str, list[dict[str, float | int]]] = {}
    for name, values in raw.items():
        calibration = fit_calibration(values[valid], y[valid], valid_dates)
        probability = calibration.calibrator.probability(values[test])
        curves[name] = ev.pr_curve(values[test], y[test])
        bins[name] = ev.calibration_bins(probability, y[test])
        calibrated[name] = {
            "expectedCalibrationError": ev.rounded(
                ev.expected_calibration_error(probability, y[test])
            ),
            "brier": ev.rounded(float(np.mean((probability - y[test]) ** 2))),
            "conformalCoverage": ev.conformal_summary(
                probability, y[test], calibration.qhat, calibration.alpha
            )["coverage"],
            **{
                f"{group}Coverage": value
                for group, value in ev.class_coverage(
                    probability, y[test], calibration.qhat
                ).items()
            },
        }

    ring_or_claimant = frame.select(pl.coalesce("truth_ring_id", "claimant_id").alias("cluster"))[
        "cluster"
    ]
    clusters = np.asarray(ring_or_claimant.to_list(), dtype=str)
    result = bootstrap(
        {name: values[test] for name, values in raw.items()},
        y[test],
        clusters[test],
        pair=("pytorch", "lightgbm"),
        draws=draws,
        seed=SEED,
    )

    run_seeds = [SEED + offset for offset in range(seeds)]
    by_seed = [ev.rounded(ev.pr_auc(raw["pytorch"][test], y[test]))]
    for other in run_seeds[1:]:
        again = fit_network(x[train], y[train], x[valid], y[valid], seed=other)
        by_seed.append(ev.rounded(ev.pr_auc(again.logits(x[test]), y[test])))

    checks = leakage.hard_checks(frame, FEATURE_NAMES, fit_rows=np.concatenate([train, valid]))
    if not all(checks.values()):
        raise ValueError(f"leakage check failed: {checks}")
    unlinked = test[~leakage.linked_to_train_fraud(frame)[test]]
    difference = result["difference"]["prAuc"]  # type: ignore[index]
    return {
        "dataIsSimulated": True,
        "note": "Claims are simulated with planted fraud. These figures compare two models on "
        "those patterns and say nothing about performance on real claims.",
        "split": {
            name: {"claims": len(rows), "fraud": int(y[rows].sum())}
            for name, rows in (
                ("train", train),
                ("valid", splits.valid),
                ("validUsedForFitting", valid),
                ("test", test),
            )
        },
        "seed": SEED,
        "torchVersion": torch.__version__,
        "network": {
            "features": len(FEATURE_NAMES),
            "hidden": list(HIDDEN),
            "dropout": DROPOUT,
            "batchSize": BATCH_SIZE,
            "epochsKept": fitted.best_epoch,
            "validPrAuc": ev.rounded(fitted.valid_pr_auc),
        },
        "test": result,
        "seedSpread": {
            "note": "PyTorch test PR-AUC when only the training seed changes. The bootstrap "
            "intervals do not include this.",
            "seeds": run_seeds,
            "testPrAuc": by_seed,
            "min": min(by_seed),
            "max": max(by_seed),
        },
        "calibrationOnTest": calibrated,
        "prCurves": curves,
        "calibrationBins": bins,
        "verdict": verdict(difference),
        "leakage": {
            "checks": checks,
            "findings": leakage.findings(frame),
            "testWithoutClaimsLinkedToTrainFraud": without_links(raw, y, unlinked),
        },
    }


def main(argv: Sequence[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="python -m claimscope.challenger", description=__doc__)
    parser.add_argument("--draws", type=int, default=DRAWS, help="bootstrap samples")
    parser.add_argument("--seeds", type=int, default=SEEDS, help="training seeds to try")
    parser.add_argument("--out", type=Path, default=REPORT_PATH)
    args = parser.parse_args(argv)
    loaded = load_all()
    report = compare(
        loaded.frame,
        loaded.inputs.x,
        loaded.inputs.is_fraud,
        loaded.splits,
        pl.read_parquet(SCORES_PATH),
        draws=args.draws,
        seeds=args.seeds,
    )
    write_json(args.out, report, 2)
    for name, block in report["test"]["models"].items():
        value = block["prAuc"]
        print(f"{name}: test PR-AUC {value['value']} [{value['low']}, {value['high']}]")
    spread = report["seedSpread"]
    print(f"pytorch across {args.seeds} seeds: PR-AUC {spread['min']} to {spread['max']}")
    print(report["verdict"], "(simulated claims)")


if __name__ == "__main__":
    main()
