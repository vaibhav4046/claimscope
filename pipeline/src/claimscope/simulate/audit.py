"""Leakage audit of the simulated claims table.

A simulator that labels its own fraud can leak the label through details no real insurer could
use: the numbering of its ids or the wording of its text. The audit scores each such detail alone
against ``truth_is_fraud`` on the training split. An AUC of 0.5 means the detail carries no
signal. Ids must stay inside ID_BAND. Text and raw numeric columns are reported, not judged,
because planted patterns (shared wording inside a ring, an amount far above its benchmark) are
legitimate signals that a detector is meant to find.

Run it with ``uv run python -m claimscope.simulate audit``.
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass
from pathlib import Path
from typing import Final

import numpy as np
import polars as pl
from numpy.typing import NDArray
from sklearn.metrics import roc_auc_score

from claimscope.paths import INTERIM_DIR
from claimscope.simulate import params as prm
from claimscope.simulate.audit_text import documents_text, text_scores

FloatArray = NDArray[np.float64]
BoolArray = NDArray[np.bool_]

AUDIT_PATH: Final = INTERIM_DIR / "leakage_audit.json"
ID_COLUMNS: Final = (
    "claim_id",
    "claimant_id",
    "address_id",
    "phone_id",
    "email_id",
    "bank_id",
    "vehicle_id",
    "repairer_id",
    "solicitor_id",
)
ID_BAND: Final = (0.47, 0.53)
NARRATIVE_BAND: Final = (0.65, 0.80)
INJURY_TYPE: Final = "third_party_injury"
ID_DIGITS: Final = r"(\d+)$"


def _days(later: str, earlier: str) -> pl.Expr:
    return (pl.col(later) - pl.col(earlier)).dt.total_days()


NUMERIC_PROBES: Final[tuple[tuple[str, pl.Expr], ...]] = (
    ("amount_claimed", pl.col("amount_claimed")),
    ("amount_over_benchmark", pl.col("amount_claimed") / pl.col("amount_benchmark")),
    ("report_lag_days", _days("reported_date", "loss_date")),
    ("policy_age_days", _days("loss_date", "policy_inception_date")),
    ("injured_count", pl.col("injured_count")),
    ("declared_occupants", pl.col("declared_occupants")),
    ("injured_over_declared", pl.col("injured_count") / pl.col("declared_occupants")),
    ("speed_limit", pl.col("speed_limit")),
    ("loss_hour", pl.col("loss_hour")),
    ("collision_distance_m", pl.col("collision_distance_m")),
    ("claimant_dob_year", pl.col("claimant_dob_year")),
)


@dataclass(frozen=True)
class Probe:
    """One single-signal probe: its name, AUC against the fraud label and what it means."""

    probe: str
    auc: float
    note: str

    def as_json(self) -> dict[str, object]:
        return {"probe": self.probe, "auc": round(self.auc, 4), "note": self.note}


def auc_of(values: FloatArray, label: BoolArray) -> float:
    """AUC of `values` as a fraud score over the rows that have a value."""
    keep = np.isfinite(values)
    kept = label[keep]
    if not kept.any() or kept.all():
        raise ValueError("a probe needs fraud and honest claims that both have a value")
    return float(roc_auc_score(kept, values[keep]))


def numeric_part(ids: pl.Series) -> FloatArray:
    """The digits at the end of each id, NaN where the id is missing. An id with no digits is
    an error, since it would silently drop out of the probe."""
    digits = ids.str.extract(ID_DIGITS, 1)
    if int((ids.is_not_null() & digits.is_null()).sum()):
        raise ValueError(f"{ids.name} holds ids without a numeric part")
    values: FloatArray = digits.cast(pl.Float64).to_numpy()
    return values


def id_aucs(frame: pl.DataFrame) -> dict[str, float]:
    """AUC of the numeric part of every id column against the fraud label."""
    label = frame["truth_is_fraud"].to_numpy()
    return {column: auc_of(numeric_part(frame[column]), label) for column in ID_COLUMNS}


def outside_band(aucs: dict[str, float]) -> list[str]:
    low, high = ID_BAND
    return [f"{name}: {value:.4f}" for name, value in aucs.items() if not low <= value <= high]


def id_probes(frame: pl.DataFrame) -> tuple[list[Probe], list[str]]:
    """Leak checks on the id numbering. Returns the probes (train split) and every column whose
    train or full-table AUC leaves the band."""
    train = id_aucs(frame.filter(pl.col("split") == "train"))
    full = id_aucs(frame)
    low, high = ID_BAND
    probes = [
        Probe(
            f"id_numeric:{column}",
            train[column],
            f"Leak check: numeric part of {column} as a fraud score, rows with an id, train "
            f"split. Must stay within {low} to {high}; full-table AUC {full[column]:.4f}.",
        )
        for column in ID_COLUMNS
    ]
    return probes, outside_band(train) + [f"{item} (full table)" for item in outside_band(full)]


def numeric_probes(frame: pl.DataFrame) -> list[Probe]:
    """Raw columns taken alone. Reported as strength (AUC folded above 0.5) with the direction."""
    train = frame.filter(pl.col("split") == "train")
    label = train["truth_is_fraud"].to_numpy()
    probes: list[Probe] = []
    for name, expression in NUMERIC_PROBES:
        values: FloatArray = train.select(expression.cast(pl.Float64).alias("v"))["v"].to_numpy()
        raw = auc_of(values, label)
        direction = "higher" if raw >= 0.5 else "lower"
        probes.append(
            Probe(
                f"numeric:{name}",
                max(raw, 1.0 - raw),
                f"Legitimate signal: {name} alone, train split; {direction} values indicate "
                "fraud. A detector may use this column, so it is not a leak.",
            )
        )
    return probes


def narrative_texts(frame: pl.DataFrame) -> list[str]:
    return [str(text) for text in frame["narrative"].to_list()]


def document_texts(frame: pl.DataFrame) -> list[str]:
    return [documents_text(raw) for raw in frame["documents_json"].to_list()]


def text_probes(frame: pl.DataFrame) -> list[Probe]:
    """Wording alone, fitted on train and scored on the test split."""
    train = frame.filter(pl.col("split") == "train")
    test = frame.filter(pl.col("split") == "test")
    probes: list[Probe] = []
    for name, texts in (("narrative_text", narrative_texts), ("documents_text", document_texts)):
        score = text_scores(
            texts(train),
            train["truth_is_fraud"].to_numpy(),
            texts(test),
            test["truth_is_fraud"].to_numpy(),
            prm.SEED,
        )
        probes.append(
            Probe(
                name,
                score.test_auc,
                "Legitimate signal if modest, leak if near 1. Cue sentences and ring members "
                "sharing wording are planted. TF-IDF plus logistic regression, 5-fold "
                f"cross-validated on train (CV AUC {score.cv_auc:.4f}, inflated because ring "
                "members straddle folds), fitted on train and scored on the test split.",
            )
        )
    return probes


def amount_drift(frame: pl.DataFrame) -> dict[str, object]:
    """How far amounts rise after the drift date.

    The measure is the ratio of geometric means of amount over benchmark for honest claims that
    are not statutory whiplash tariff claims (everything except third party injury claims),
    after the drift date against before it. Benchmarks do not drift and amounts differ from
    them by a 15 percent lognormal error, so the estimate is tight. The all-claims ratio of mean
    amounts is reported next to it because injury tariff amounts are fixed by statute and
    dilute the headline."""
    honest = frame.filter(~pl.col("truth_is_fraud") & (pl.col("claim_type") != INJURY_TYPE))
    log_ratio = (pl.col("amount_claimed") / pl.col("amount_benchmark")).log()
    after = pl.col("loss_date") >= prm.DRIFT_START
    gap = honest.select(
        log_ratio.filter(after).mean().alias("after"),
        log_ratio.filter(~after).mean().alias("before"),
    ).row(0)
    amounts = frame.select(
        pl.col("amount_claimed").filter(after).mean().alias("after"),
        pl.col("amount_claimed").filter(~after).mean().alias("before"),
    ).row(0)
    return {
        "method": "geometric mean of amount over benchmark, honest non-injury claims, after "
        f"{prm.DRIFT_START.isoformat()} against before",
        "configuredMultiplier": prm.DRIFT_AMOUNT_MULTIPLIER,
        "measuredNonTariffRatio": round(math.exp(gap[0] - gap[1]), 4),
        "allClaimsMeanAmountRatio": round(amounts[0] / amounts[1], 4),
        "claimsAfterDrift": int(frame.select(after.sum()).item()),
    }


def run_probes(frame: pl.DataFrame) -> tuple[list[Probe], list[str]]:
    """Every probe, and the findings that leave their band (ids, and the narrative target)."""
    ids, violations = id_probes(frame)
    probes = [*ids, *text_probes(frame), *numeric_probes(frame)]
    narrative = next(p.auc for p in probes if p.probe == "narrative_text")
    low, high = NARRATIVE_BAND
    if not low <= narrative <= high:
        violations.append(f"narrative_text: {narrative:.4f} (target {low} to {high})")
    return probes, violations


def run_audit(claims: Path, out: Path) -> bool:
    """Audit the claims file, write the report and print it. True when no band is violated."""
    if not claims.exists():
        raise FileNotFoundError(f"{claims} is missing, run python -m claimscope.simulate first")
    frame = pl.read_parquet(claims)
    probes, violations = run_probes(frame)
    drift = amount_drift(frame)
    report: dict[str, object] = {
        "seed": prm.SEED,
        "claims": frame.height,
        "trainClaims": int((frame["split"] == "train").sum()),
        "testClaims": int((frame["split"] == "test").sum()),
        "idBand": list(ID_BAND),
        "narrativeTargetBand": list(NARRATIVE_BAND),
        "violations": violations,
        "probes": [probe.as_json() for probe in probes],
        "amountDrift": drift,
    }
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(report, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    for probe in probes:
        print(f"  {probe.probe}: {probe.auc:.4f}")
    print(f"amount drift: {drift}")
    for problem in violations:
        print(f"VIOLATION {problem}")
    print(f"wrote {out}")
    return not violations
