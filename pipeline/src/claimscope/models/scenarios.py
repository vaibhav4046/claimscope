"""The 13 fixed fraud scenarios: transparent rules with documented thresholds.

Each scenario is a pure function of feature columns, so it runs on a whole book or on one claim.
A scenario returns whether it fired and a severity in [0, 1]: 0.4 at the threshold rising to 1.0
at the saturation value, 0 when it did not fire. Severity 0.6 or more counts as strong for the
harness. The thresholds below come from the domain (policy wording, the whiplash tariff,
STATS19) and a look at the train split, never from the evaluation split.

The wording of each evidence sentence lives in scenario_text.py.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping
from dataclasses import dataclass

import numpy as np
from numpy.typing import NDArray

from claimscope.models.features_claim import TARIFF_EDGE_MAX, TARIFF_EDGE_MIN
from claimscope.models.features_graph import NEAR_DUPLICATE_SIMILARITY

FloatArray = NDArray[np.float64]
BoolArray = NDArray[np.bool_]
Columns = Mapping[str, FloatArray]
Outcome = tuple[BoolArray, FloatArray]

EARLY_POLICY_DAYS = 30
EARLY_AMOUNT_GBP = 3000.0
EARLY_AMOUNT_SATURATION_GBP = 10000.0
OUTLIER_RATIO = 2.0
OUTLIER_SATURATION = 4.0
IMPLAUSIBLE_TAIL_SHARE = 0.01
SHARED_KINDS = 2
SHARED_CLAIMS = 3
HOTSPOT_MIN_CLAIMS = 12
REPAIRER_HOTSPOT_SHARE = 0.08
REPAIRER_SATURATION_SHARE = 0.2
SOLICITOR_HOTSPOT_SHARE = 0.12
SOLICITOR_SATURATION_SHARE = 0.4
REPEAT_PRIOR_CLAIMS = 2
LATE_REPORT_DAYS = 30
LATE_REPORT_SATURATION_DAYS = 70
NIGHT_SPEED_LIMIT_MPH = 30
SEVERITY_FLOOR = 0.4
FLAG_PREFIX = "scenario_"
COUNT_FEATURE = "scenario_count"


def ramp(value: FloatArray, low: float, high: float) -> FloatArray:
    """0 at `low`, 1 at `high`, clipped."""
    return np.clip((value - low) / (high - low), 0.0, 1.0)


def _severity(fired: BoolArray, strength: FloatArray) -> FloatArray:
    scaled = SEVERITY_FLOOR + (1.0 - SEVERITY_FLOOR) * strength
    return np.where(fired, np.round(scaled, 4), 0.0)


def early_claim(c: Columns) -> Outcome:
    age, amount = c["policy_age_days"], c["amount_claimed"]
    fired = (age < EARLY_POLICY_DAYS) & (amount >= EARLY_AMOUNT_GBP)
    youth = np.clip(1.0 - age / EARLY_POLICY_DAYS, 0.0, 1.0)
    size = ramp(amount, EARLY_AMOUNT_GBP, EARLY_AMOUNT_SATURATION_GBP)
    return fired, _severity(fired, 0.5 * youth + 0.5 * size)


def amount_outlier(c: Columns) -> Outcome:
    ratio = c["amount_over_benchmark"]
    fired = ratio >= OUTLIER_RATIO
    return fired, _severity(fired, ramp(ratio, OUTLIER_RATIO, OUTLIER_SATURATION))


def phantom_occupants(c: Columns) -> Outcome:
    excess = c["injured_count"] - c["declared_occupants"]
    tail = c["injured_tail_probability"]
    fired = (excess > 0) | (tail < IMPLAUSIBLE_TAIL_SHARE)
    rarity = ramp(-np.log10(tail), -np.log10(IMPLAUSIBLE_TAIL_SHARE), 5.0)
    return fired, _severity(fired, np.maximum(ramp(excess, 0.0, 3.0), rarity))


def collision_not_found(c: Columns) -> Outcome:
    fired = (c["lookup_applies"] > 0) & (c["collision_found"] == 0)
    return fired, np.where(fired, 0.8, 0.0)


def shared_contact_cluster(c: Columns) -> Outcome:
    total = (
        c["phone_prior_claims"]
        + c["email_prior_claims"]
        + c["bank_prior_claims"]
        + c["vehicle_prior_claims"]
    )
    fired = (c["strong_link_kinds"] >= SHARED_KINDS) | (total >= SHARED_CLAIMS)
    return fired, _severity(fired, ramp(total, 1.0, 6.0))


def _hotspot(claims: FloatArray, hits: FloatArray, threshold: float, saturation: float) -> Outcome:
    share = hits / np.maximum(claims, 1.0)
    fired = (claims >= HOTSPOT_MIN_CLAIMS) & (share >= threshold)
    return fired, _severity(fired, ramp(share, threshold, saturation))


def repairer_hotspot(c: Columns) -> Outcome:
    return _hotspot(
        c["repairer_claims_180d"],
        c["repairer_hits_180d"],
        REPAIRER_HOTSPOT_SHARE,
        REPAIRER_SATURATION_SHARE,
    )


def solicitor_hotspot(c: Columns) -> Outcome:
    return _hotspot(
        c["solicitor_claims_180d"],
        c["solicitor_hits_180d"],
        SOLICITOR_HOTSPOT_SHARE,
        SOLICITOR_SATURATION_SHARE,
    )


def repeat_claimant(c: Columns) -> Outcome:
    prior = c["claimant_prior_claims_730d"]
    fired = prior >= REPEAT_PRIOR_CLAIMS
    return fired, _severity(fired, ramp(prior, float(REPEAT_PRIOR_CLAIMS), 4.0))


def narrative_duplicate(c: Columns) -> Outcome:
    count, closest = c["narrative_near_dup_count"], c["narrative_max_similarity"]
    fired = count >= 1
    strength = 0.5 * ramp(closest, NEAR_DUPLICATE_SIMILARITY, 1.0) + 0.5 * ramp(count, 1.0, 4.0)
    return fired, _severity(fired, strength)


def identity_mismatch(c: Columns) -> Outcome:
    count = c["identity_variant_prior_count"]
    fired = count >= 1
    return fired, _severity(fired, ramp(count, 1.0, 3.0))


def tariff_boundary(c: Columns) -> Outcome:
    excess = c["tariff_excess_ratio"]
    fired = (excess > TARIFF_EDGE_MIN) & (excess <= TARIFF_EDGE_MAX)
    closeness = 1.0 - ramp(excess, TARIFF_EDGE_MIN, TARIFF_EDGE_MAX)
    return fired, _severity(fired, closeness)


def late_reporting(c: Columns) -> Outcome:
    lag = c["report_lag_days"]
    fired = lag >= LATE_REPORT_DAYS
    return fired, _severity(fired, ramp(lag, float(LATE_REPORT_DAYS), LATE_REPORT_SATURATION_DAYS))


def night_low_speed(c: Columns) -> Outcome:
    speed = c["speed_limit"]
    low = (speed > 0) & (speed <= NIGHT_SPEED_LIMIT_MPH)
    fired = (c["night_loss"] > 0) & low
    strength = 0.5 * (speed <= 20).astype(np.float64) + 0.5 * c["junction_staged_type"]
    return fired, _severity(fired, strength)


@dataclass(frozen=True)
class ScenarioSpec:
    code: str
    label: str
    evaluate: Callable[[Columns], Outcome]


SCENARIOS: tuple[ScenarioSpec, ...] = (
    ScenarioSpec("early_claim", "Early claim after policy start", early_claim),
    ScenarioSpec("amount_outlier", "Amount far above benchmark", amount_outlier),
    ScenarioSpec("phantom_occupants", "Implausible injured occupants", phantom_occupants),
    ScenarioSpec(
        "collision_not_found",
        "Police-attended injury claim with no collision record",
        collision_not_found,
    ),
    ScenarioSpec(
        "shared_contact_cluster",
        "Contact, bank or vehicle shared across claims",
        shared_contact_cluster,
    ),
    ScenarioSpec("repairer_hotspot", "Repairer hotspot", repairer_hotspot),
    ScenarioSpec("solicitor_hotspot", "Solicitor hotspot", solicitor_hotspot),
    ScenarioSpec("repeat_claimant", "Repeat claimant", repeat_claimant),
    ScenarioSpec("narrative_duplicate", "Near-duplicate narrative", narrative_duplicate),
    ScenarioSpec(
        "identity_mismatch", "Identity reuse with inconsistent details", identity_mismatch
    ),
    ScenarioSpec("tariff_boundary", "Injury amount just above tariff band edge", tariff_boundary),
    ScenarioSpec("late_reporting", "Late reporting", late_reporting),
    ScenarioSpec("night_low_speed", "Night-time low-speed loss", night_low_speed),
)
SCENARIO_CODES: tuple[str, ...] = tuple(spec.code for spec in SCENARIOS)
FLAG_FEATURES: tuple[str, ...] = tuple(FLAG_PREFIX + code for code in SCENARIO_CODES)


@dataclass(frozen=True)
class ScenarioResult:
    """Fired flags and severities, one column per scenario in SCENARIO_CODES order."""

    fired: NDArray[np.bool_]
    severity: FloatArray


def evaluate_scenarios(columns: Columns) -> ScenarioResult:
    outcomes = [spec.evaluate(columns) for spec in SCENARIOS]
    return ScenarioResult(
        np.column_stack([fired for fired, _ in outcomes]),
        np.column_stack([severity for _, severity in outcomes]),
    )


def scenario_columns(result: ScenarioResult) -> dict[str, FloatArray]:
    """The 13 fired flags and their count as model features."""
    flags = result.fired.astype(np.float64)
    columns = {name: flags[:, i] for i, name in enumerate(FLAG_FEATURES)}
    columns[COUNT_FEATURE] = flags.sum(axis=1)
    return columns
