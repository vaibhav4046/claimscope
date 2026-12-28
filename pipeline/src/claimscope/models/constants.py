"""Paths, seeds and fixed assumptions of the model stage.

Every number that shapes a result lives here or in a module docstring next to its use, so a
reader can audit the whole stage from a handful of files. Nothing in this module reads labels.
"""

from __future__ import annotations

from datetime import date
from typing import Final

from claimscope.paths import INTERIM_DIR, REPO_ROOT, WEB_DATA_DIR
from claimscope.simulate import params as sim_params

SEED: Final = sim_params.SEED
TYPOLOGIES: Final = sim_params.TYPOLOGIES
TRAPS: Final = sim_params.TRAPS
SPLITS: Final = sim_params.SPLITS

CLAIMS_PATH: Final = INTERIM_DIR / "claims.parquet"
CASUALTIES_PER_CAR_PATH: Final = INTERIM_DIR / "stats19_casualties_per_car.json"
FEATURES_PATH: Final = INTERIM_DIR / "model_features.parquet"
MODEL_DIR: Final = INTERIM_DIR / "model"
BUILD_REPORT_PATH: Final = INTERIM_DIR / "model_build_report.json"
BOOSTER_PATH: Final = MODEL_DIR / "lightgbm.txt"
SCORES_PATH: Final = MODEL_DIR / "scores.parquet"
HOLDOUT_PATH: Final = MODEL_DIR / "holdout.json"
ABLATION_PATH: Final = MODEL_DIR / "ablation.json"
SHIPPED_RINGS_PATH: Final = MODEL_DIR / "shipped_rings.json"

CASES_PATH: Final = WEB_DATA_DIR / "cases.json"
RINGS_PATH: Final = WEB_DATA_DIR / "rings.json"
MODEL_PATH: Final = WEB_DATA_DIR / "model.json"
METRICS_PATH: Final = WEB_DATA_DIR / "metrics_model.json"
GOLDEN_PATH: Final = REPO_ROOT / "web" / "tests" / "fixtures" / "model_golden.json"
SANCTIONS_INDEX_PATH: Final = WEB_DATA_DIR / "sanctions_index.json"

# Fixed so a rebuild is byte-identical. Fitting uses the train and valid splits only, which are
# chosen by loss date. The trees see no claim reported after 2023-09-02. But 431 valid claims in
# the shipped book were reported from January to March 2024, so a few facts dated 2024 do reach
# early stopping, the blend weights, calibration, the band cuts and the review rate.
TRAINED_AT: Final = "2024-01-01T00:00:00Z"

# Calibration and conformal prediction.
ISOTONIC_FLOOR: Final = 0.0005
# Share of sigmoid(raw) blended into the isotonic map so that it is strictly increasing.
ISOTONIC_SLOPE: Final = 0.01
CONFORMAL_ALPHA: Final = 0.1
# Share of the valid split flagged at each band edge. These choose the band cut points.
BAND_FLAG_RATES: Final = {"medium": 0.05, "high": 0.02, "critical": 0.005}

# cases.json must stay under this many bytes. SAMPLE_SCALE multiplies every stratum's sample size.
MAX_CASES_BYTES: Final = 25 * 1024 * 1024
SAMPLE_SCALE: Final = 1.0

# Fixed so a rebuild is byte-identical: the day after the last simulated claim.
METRICS_AS_OF: Final = "2025-01-01T00:00:00Z"

# Evaluation.
TOP_PERCENTS: Final = (1, 2, 5, 10)
REVIEW_PERCENT_GRID: Final = (1, 2, 3, 5, 7.5, 10, 15, 20, 30, 50, 75, 100)
HOLDOUT_FLAG_PERCENT: Final = 5
INVESTIGATION_COST_GBP: Final = 150.0
RECOVERY_SHARE: Final = 0.7
LAST_TEST_QUARTER_START: Final = date(2024, 10, 1)
CALIBRATION_EDGES: Final = (0.0, 0.01, 0.03, 0.1, 0.2, 0.4, 0.6, 0.8, 0.95, 1.0)
PR_CURVE_POINTS: Final = 80
PSI_BINS: Final = 10
PSI_FLOOR: Final = 1e-4

# Fairness attributes are audit-only. They are never model inputs.
FAIRNESS_ATTRIBUTES: Final = {"region": "region", "age_band": "claimant_age_band"}
