"""The build stages that fit and export the model: features, train, golden.

Each stage reads the output of the one before from disk, so a stage can be rerun alone. Every
stage records what it measured in data/interim/model_build_report.json, including results that
are weak, so the report is the place to read how well the build did.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np
import polars as pl

from claimscope.models import evaluation as ev
from claimscope.models.bundle import JsonDict, build_bundle
from claimscope.models.calibration import (
    BANDS,
    Calibration,
    band_labels,
    conformal_labels,
    fit_calibration,
)
from claimscope.models.constants import (
    BOOSTER_PATH,
    BUILD_REPORT_PATH,
    FEATURES_PATH,
    GOLDEN_PATH,
    MODEL_PATH,
    SCORES_PATH,
)
from claimscope.models.features import (
    FEATURE_NAMES,
    FeatureTable,
    build_features,
    load_table,
    save_table,
)
from claimscope.models.golden import build_golden
from claimscope.models.jsonio import read_json, write_json
from claimscope.models.loading import load_casualty_tail, load_claims
from claimscope.models.reference import ReferenceModel
from claimscope.models.scenarios import SCENARIO_CODES
from claimscope.models.suite import ModelInputs, Suite, fit_suite, score_rows
from claimscope.models.train import Splits, split_rows

REPORT_INDENT = 2


@dataclass(frozen=True)
class Loaded:
    """The claims, their features and the split indices, as every later stage needs them."""

    frame: pl.DataFrame
    table: FeatureTable
    inputs: ModelInputs
    splits: Splits


def update_report(section: str, data: JsonDict) -> None:
    """Replace one section of the build report, keeping the others."""
    report: JsonDict = read_json(BUILD_REPORT_PATH) if BUILD_REPORT_PATH.exists() else {}
    report[section] = data
    write_json(BUILD_REPORT_PATH, report, REPORT_INDENT)


def load_all() -> Loaded:
    """Claims in as-of order with the saved feature table, which must describe the same claims."""
    frame = load_claims()
    table = load_table(FEATURES_PATH)
    if table.claim_ids != frame["claim_id"].to_list():
        raise ValueError("the feature table does not match the claims; rerun the features stage")
    inputs = ModelInputs(
        table.matrix,
        frame["truth_is_fraud"].to_numpy(),
        table.scenarios.fired,
        table.scenarios.severity,
    )
    return Loaded(frame, table, inputs, split_rows(frame))


def stage_features() -> None:
    frame = load_claims()
    table = build_features(frame, load_casualty_tail())
    save_table(table, FEATURES_PATH)
    rates = table.scenarios.fired.mean(axis=0)
    update_report(
        "features",
        {
            "claims": frame.height,
            "features": len(FEATURE_NAMES),
            "scenarioFireRate": {
                c: round(float(r), 6) for c, r in zip(SCENARIO_CODES, rates, strict=True)
            },
        },
    )


def score_table(loaded: Loaded, suite: Suite, calibration: Calibration) -> pl.DataFrame:
    """Every claim's score under each model, and the deployed model's probability, band and
    conformal label. The hybrid ranks within each split."""
    size = loaded.frame.height
    columns = {name: np.zeros(size) for name in ("raw", "rules", "anomaly", "hybrid")}
    for rows in (loaded.splits.train, loaded.splits.valid, loaded.splits.test):
        scores = score_rows(suite, loaded.inputs, rows)
        columns["raw"][rows] = scores["lightgbm"]
        for name in ("rules", "anomaly", "hybrid"):
            columns[name][rows] = scores[name]
    probability = calibration.calibrator.probability(columns["raw"])
    return pl.DataFrame(
        {
            "claim_id": loaded.frame["claim_id"],
            "split": loaded.frame["split"],
            **columns,
            "probability": probability,
            "band": band_labels(probability, calibration.cuts),
            "conformal": conformal_labels(probability, calibration.qhat),
        }
    )


def _band_shares(scores: pl.DataFrame, rows: np.ndarray[Any, Any]) -> dict[str, float]:
    bands = scores["band"].to_numpy()[rows]
    return {band: round(float((bands == band).mean()), 6) for band in BANDS}


def train_report(
    loaded: Loaded, suite: Suite, calibration: Calibration, scores: pl.DataFrame, bundle: JsonDict
) -> JsonDict:
    """What the fit produced, with the realised flag rates of the bands on valid and test."""
    y, splits = loaded.inputs.is_fraud, loaded.splits
    prob = scores["probability"].to_numpy()
    return {
        "version": bundle["version"],
        "trees": len(bundle["trees"]),
        "boostingRounds": suite.rounds,
        "blendWeightsLightgbmRulesAnomaly": list(suite.blend_weights),
        "ruleWeights": {
            c: round(float(w), 4) for c, w in zip(SCENARIO_CODES, suite.rule_weights, strict=True)
        },
        "calibration": {
            "knots": len(calibration.calibrator.x),
            "fitRows": calibration.fit_rows,
            "conformalRows": calibration.conformal_rows,
            "qhat": calibration.qhat,
            "bandCuts": calibration.cuts,
            "bandMethod": "cut points midway between the claims at the 95th, 98th and 99.5th "
            "percentile of valid probability; isotonic output blended with 1 percent of "
            "sigmoid(raw) so that it is strictly increasing",
        },
        "bandShares": {n: _band_shares(scores, splits.of(n)) for n in ("valid", "test")},
        "conformalClassCoverage": ev.class_coverage(
            prob[splits.test], y[splits.test], calibration.qhat
        ),
        "expectedCalibrationError": {
            n: round(ev.expected_calibration_error(prob[splits.of(n)], y[splits.of(n)]), 6)
            for n in ("valid", "test")
        },
    }


def stage_train() -> None:
    loaded = load_all()
    inputs, splits = loaded.inputs, loaded.splits
    suite = fit_suite(inputs, splits.train, splits.fit_valid)
    valid_frame = loaded.frame[splits.fit_valid.tolist()]
    raw_valid = suite.booster.predict(inputs.x[splits.fit_valid], raw_score=True)
    calibration = fit_calibration(
        np.asarray(raw_valid), inputs.is_fraud[splits.fit_valid], valid_frame["loss_date"]
    )
    bundle = build_bundle(suite.booster, calibration)
    write_json(MODEL_PATH, bundle)
    BOOSTER_PATH.parent.mkdir(parents=True, exist_ok=True)
    suite.booster.save_model(str(BOOSTER_PATH))
    scores = score_table(loaded, suite, calibration)
    scores.write_parquet(SCORES_PATH)
    update_report("train", train_report(loaded, suite, calibration, scores, bundle))


def stage_golden() -> None:
    loaded = load_all()
    model = ReferenceModel(read_json(MODEL_PATH))
    golden = build_golden(model, loaded.table.matrix, loaded.splits)
    size = write_json(GOLDEN_PATH, golden.payload)
    update_report(
        "golden",
        {
            "vectors": len(golden.payload["vectors"]),
            "droppedNearBoundary": golden.dropped,
            "bytes": size,
        },
    )
