"""The build stages that measure the model: the hold-one-typology-out refits, the feature-group
ablation, then metrics_model.json.

Every figure is computed on the test split (loss dates in 2024) with models fitted only on train
and valid, except the drift figures, which compare train with the last test quarter by design.
The leakage audit rows are single-signal probes of the simulated book itself. The data is
simulated, so these are benchmarks on injected patterns, not a prediction of performance on real
claims.
"""

from __future__ import annotations

import lightgbm as lgb
import numpy as np
import polars as pl
from numpy.typing import NDArray

from claimscope.models import evaluation as ev
from claimscope.models.ablation import ablation_rows
from claimscope.models.bundle import JsonDict
from claimscope.models.constants import (
    ABLATION_PATH,
    BOOSTER_PATH,
    FAIRNESS_ATTRIBUTES,
    HOLDOUT_PATH,
    INVESTIGATION_COST_GBP,
    LAST_TEST_QUARTER_START,
    METRICS_AS_OF,
    METRICS_PATH,
    MODEL_PATH,
    RECOVERY_SHARE,
    SCORES_PATH,
    TYPOLOGIES,
)
from claimscope.models.diagnostics import (
    FLAGGED_BANDS,
    UNKNOWN_GROUP,
    drift_rows,
    fairness_rows,
    holdout_rows,
    importance_rows,
    trap_rows,
)
from claimscope.models.features import FEATURE_NAMES
from claimscope.models.jsonio import read_json, write_json
from claimscope.models.schema import validate_metrics
from claimscope.models.stages import Loaded, load_all, update_report
from claimscope.models.suite import MODEL_ORDER
from claimscope.models.train import kept_rounds
from claimscope.simulate.audit import amount_drift, run_probes

FloatArray = NDArray[np.float64]
SCORE_COLUMN = {"rules": "rules", "anomaly": "anomaly", "lightgbm": "raw", "hybrid": "hybrid"}


def load_booster() -> lgb.Booster:
    return lgb.Booster(model_file=str(BOOSTER_PATH))


def typology_masks(frame: pl.DataFrame) -> dict[str, NDArray[np.bool_]]:
    """Boolean row mask of each typology. Honest claims have a null typology, which compares as
    null, so nulls are filled to False before the masks become numpy arrays."""
    typology = frame["truth_typology"]
    return {name: (typology == name).fill_null(False).to_numpy() for name in TYPOLOGIES}


def stage_holdout() -> None:
    """Slow: refits every model once per typology. Writes the results for stage_metrics."""
    loaded = load_all()
    booster = load_booster()
    rows = holdout_rows(
        loaded.inputs, loaded.splits, typology_masks(loaded.frame), kept_rounds(booster)
    )
    write_json(HOLDOUT_PATH, rows, 2)


def stage_ablation() -> None:
    """Slow: one LightGBM refit per feature group. Writes the results for stage_metrics."""
    loaded = load_all()
    write_json(ABLATION_PATH, ablation_rows(loaded.inputs, loaded.splits), 2)


def stage_review_rate() -> None:
    """Choose the review rate on the valid split: the rate with the largest net saving there."""
    loaded = load_all()
    rows = loaded.splits.fit_valid
    curve = ev.cost_curve(
        pl.read_parquet(SCORES_PATH)["raw"].to_numpy()[rows],
        loaded.inputs.is_fraud[rows],
        loaded.frame["amount_claimed"].to_numpy()[rows],
    )
    chosen = max(curve, key=lambda row: row["netSavingGbp"])
    for row in curve:
        print(f"valid {row['reviewPct']:g}%: net saving GBP {row['netSavingGbp']:,.0f}")
    print(f"chosen on valid: {chosen['reviewPct']:g}% (simulated claims)")
    update_report("reviewRate", {"split": "valid", "chosen": chosen, "curve": curve})


def dataset_block(loaded: Loaded) -> JsonDict:
    frame, fraud = loaded.frame, loaded.inputs.is_fraud
    splits: JsonDict = {}
    for name in ("train", "valid", "test"):
        rows = loaded.splits.of(name)
        dates = frame[rows.tolist()]["loss_date"]
        splits[name] = {
            "n": len(rows),
            "fraudRate": ev.rounded(fraud[rows].mean()),
            "from": dates.min().isoformat(),
            "to": dates.max().isoformat(),
        }
    return {
        "claims": frame.height,
        "fraudRate": ev.rounded(fraud.mean()),
        "features": len(FEATURE_NAMES),
        "trapCases": int(frame["truth_trap"].is_not_null().sum()),
        "splits": splits,
    }


def model_blocks(
    scores: pl.DataFrame, test: np.ndarray, fraud: np.ndarray
) -> tuple[list[JsonDict], list[JsonDict]]:
    """Headline scores and PR curves for the four models on the test split."""
    summary, curves = [], []
    for name in MODEL_ORDER:
        values = scores[SCORE_COLUMN[name]].to_numpy()[test]
        summary.append(
            {
                "name": name,
                "prAuc": ev.rounded(ev.pr_auc(values, fraud)),
                "rocAuc": ev.rounded(ev.roc_auc(values, fraud)),
                "top": [p.as_json() for p in ev.top_points(values, fraud)],
            }
        )
        curves.append({"model": name, "points": ev.pr_curve(values, fraud)})
    return summary, curves


def audit_blocks(loaded: Loaded, scores: pl.DataFrame) -> tuple[list[JsonDict], list[JsonDict]]:
    """Fairness rows (region, age band) and trap rows, both using the high or critical band as
    the flag."""
    test = loaded.splits.test
    sub = loaded.frame[test.tolist()]
    flag = np.isin(scores["band"].to_numpy()[test], FLAGGED_BANDS)
    fraud = loaded.inputs.is_fraud[test]
    groups = {
        attribute: np.asarray(sub[column].fill_null(UNKNOWN_GROUP).to_list(), dtype=str)
        for attribute, column in FAIRNESS_ATTRIBUTES.items()
    }
    traps = np.asarray(sub["truth_trap"].fill_null("").to_list(), dtype=str)
    return fairness_rows(groups, flag, fraud), trap_rows(traps, flag, fraud)


def drift_block(loaded: Loaded, scores: pl.DataFrame) -> list[JsonDict]:
    """Train against the last test quarter, for every feature and for the raw score."""
    splits = loaded.splits
    late = splits.test[
        (loaded.frame[splits.test.tolist()]["loss_date"] >= LAST_TEST_QUARTER_START).to_numpy()
    ]
    raw = scores["raw"].to_numpy()
    x = loaded.inputs.x
    return drift_rows(x[splits.train], x[late], raw[splits.train], raw[late])


def build_metrics(
    loaded: Loaded,
    scores: pl.DataFrame,
    bundle: JsonDict,
    holdout: list[JsonDict],
    *,
    ablation: list[JsonDict],
    leakage: list[JsonDict],
) -> JsonDict:
    test = loaded.splits.test
    fraud = loaded.inputs.is_fraud[test]
    probability = scores["probability"].to_numpy()[test]
    raw = scores["raw"].to_numpy()[test]
    amounts = loaded.frame["amount_claimed"].to_numpy()[test]
    summary, curves = model_blocks(scores, test, fraud)
    fairness, traps = audit_blocks(loaded, scores)
    return {
        "generatedAt": METRICS_AS_OF,
        "version": bundle["version"],
        "dataset": dataset_block(loaded),
        "models": summary,
        "prCurves": curves,
        "calibration": ev.calibration_bins(probability, fraud),
        "costCurve": ev.cost_curve(raw, fraud, amounts),
        "costAssumptions": {
            "investigationCostGbp": INVESTIGATION_COST_GBP,
            "recoveryShare": RECOVERY_SHARE,
        },
        "holdout": holdout,
        "featureImportance": importance_rows(load_booster()),
        "featureGroupAblation": ablation,
        "leakageAudit": leakage,
        "drift": drift_block(loaded, scores),
        "conformal": ev.conformal_summary(
            probability, fraud, bundle["conformal"]["qhat"], bundle["conformal"]["alpha"]
        ),
        "fairness": fairness,
        "traps": traps,
    }


def stage_metrics() -> None:
    loaded = load_all()
    scores = pl.read_parquet(SCORES_PATH)
    bundle = read_json(MODEL_PATH)
    probes, violations = run_probes(loaded.frame)
    metrics = build_metrics(
        loaded,
        scores,
        bundle,
        read_json(HOLDOUT_PATH),
        ablation=read_json(ABLATION_PATH),
        leakage=[probe.as_json() for probe in probes],
    )
    validate_metrics(metrics)
    size = write_json(METRICS_PATH, metrics, 2)
    update_report(
        "metrics",
        {
            "bytes": size,
            "models": metrics["models"],
            "conformal": metrics["conformal"],
            "leakageViolations": violations,
            "amountDrift": amount_drift(loaded.frame),
        },
    )
