"""One CaseFile (web/lib/contracts/case.ts) per sampled claim.

Narratives and documents are stored exactly as the simulator wrote them, including the text of
the prompt-injection cohort, because the harness is tested against it. Risk comes from the
reference scorer, the same arithmetic as the TypeScript scorer, so the stored risk equals what
the app computes from the stored features. Train and valid claims were used to fit the model,
so their risk is in-sample; only test claims are out-of-sample.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any

import numpy as np
import polars as pl
from numpy.typing import NDArray

from claimscope.models.features import FEATURE_NAMES, FeatureTable
from claimscope.models.reference import ReferenceModel
from claimscope.models.scenario_text import evidence
from claimscope.models.scenarios import SCENARIOS
from claimscope.models.screening import Screener, payee_request

FloatArray = NDArray[np.float64]
Row = dict[str, Any]

MAX_CONTRIBUTIONS = 12


@dataclass(frozen=True)
class RiskScale:
    """The test split's raw scores and anomaly scores, sorted, so any claim can be placed in
    the test distribution: anomaly as a percentile, rank as 1 plus the test claims above it."""

    raw: FloatArray
    anomaly: FloatArray

    @staticmethod
    def of(raw: FloatArray, anomaly: FloatArray) -> RiskScale:
        return RiskScale(np.sort(raw), np.sort(anomaly))

    def percentile(self, anomaly: float) -> float:
        return float(np.searchsorted(self.anomaly, anomaly, side="right")) / len(self.anomaly)

    def rank(self, raw: float) -> int:
        return len(self.raw) - int(np.searchsorted(self.raw, raw, side="right")) + 1


@dataclass(frozen=True)
class CaseContext:
    frame: pl.DataFrame
    table: FeatureTable
    model: ReferenceModel
    scale: RiskScale
    anomaly: FloatArray
    ring_of_row: dict[int, str]
    screener: Screener


def _party(row: Row) -> Row:
    return {
        "id": row["claimant_id"],
        "name": row["claimant_name"],
        "dobYear": row["claimant_dob_year"],
        "addressId": row["address_id"],
        "addressLine": row["address_line"],
        "postcodeDistrict": row["postcode_district"],
        "phoneId": row["phone_id"],
        "emailId": row["email_id"],
        "bankId": row["bank_id"],
    }


def _vehicle(row: Row) -> Row:
    return {
        "id": row["vehicle_id"],
        "reg": row["vehicle_reg"],
        "make": row["vehicle_make"],
        "model": row["vehicle_model"],
        "modelYear": row["vehicle_model_year"],
        "declaredOccupants": row["declared_occupants"],
        "injuredCount": row["injured_count"],
    }


def _location(row: Row) -> Row:
    """The book stores one postcode district per claim, so the loss location repeats it."""
    return {
        "lat": row["lat"],
        "lon": row["lon"],
        "policeForce": row["police_force"],
        "roadType": row["road_type"],
        "speedLimit": row["speed_limit"],
        "junctionDetail": row["junction_detail"],
        "lightConditions": row["light_conditions"],
        "weather": row["weather"],
        "postcodeDistrict": row["postcode_district"],
    }


def _collision(row: Row) -> Row:
    return {
        "found": bool(row["collision_found"]),
        "distanceM": row["collision_distance_m"],
        "daysDiff": row["collision_days_diff"],
        "collisionIndex": row["collision_index"],
        "severity": row["collision_severity"],
        "vehiclesInRecord": row["collision_vehicles"],
        "casualtiesInRecord": row["collision_casualties"],
    }


def _supplier(row: Row, prefix: str) -> Row | None:
    supplier_id = row[f"{prefix}_id"]
    return None if supplier_id is None else {"id": supplier_id, "name": row[f"{prefix}_name"]}


def _scenarios(ctx: CaseContext, index: int, row: Row, features: dict[str, float]) -> list[Row]:
    """All 13 scenarios, fired or not, each with the sentence that states its numbers."""
    context: dict[str, float | str | None] = {
        **features,
        **{name: float(values[index]) for name, values in ctx.table.aux.items()},
        "amount_benchmark": row["amount_benchmark"],
        "repairer_name": row["repairer_name"],
        "solicitor_name": row["solicitor_name"],
    }
    result = ctx.table.scenarios
    return [
        {
            "code": spec.code,
            "label": spec.label,
            "fired": bool(result.fired[index, position]),
            "severity": float(result.severity[index, position]),
            "evidence": evidence(spec.code, context),
        }
        for position, spec in enumerate(SCENARIOS)
    ]


def _risk(ctx: CaseContext, index: int, amount: float) -> tuple[Row, dict[str, float]]:
    vector = ctx.table.matrix[index]
    scored = ctx.model.score_vector(vector.tolist())
    risk = {
        "raw": scored.raw,
        "probability": scored.probability,
        "band": scored.band,
        "conformal": scored.conformal,
        "anomaly": ctx.scale.percentile(float(ctx.anomaly[index])),
        "rank": ctx.scale.rank(scored.raw),
        "expectedLoss": round(scored.probability * amount, 2),
        "contributions": [c.as_json() for c in scored.contributions[:MAX_CONTRIBUTIONS]],
    }
    return risk, {name: float(v) for name, v in zip(FEATURE_NAMES, vector, strict=True)}


def build_case(ctx: CaseContext, index: int, weight: float) -> Row:
    """The CaseFile of the claim at row `index` of the claims frame."""
    row = ctx.frame.row(index, named=True)
    risk, features = _risk(ctx, index, float(row["amount_claimed"]))
    request = payee_request(
        row["payee_name"], row["claimant_name"], row["postcode_district"], row["claimant_dob_year"]
    )
    return {
        "id": row["claim_id"],
        "split": row["split"],
        "sampleWeight": weight,
        "claimType": row["claim_type"],
        "lossDate": row["loss_date"].isoformat(),
        "reportedDate": row["reported_date"].isoformat(),
        "policyInceptionDate": row["policy_inception_date"].isoformat(),
        "amountClaimed": row["amount_claimed"],
        "amountBenchmark": row["amount_benchmark"],
        "location": _location(row),
        "policeAttendedClaimed": bool(row["police_attended_claimed"]),
        "collisionMatch": _collision(row),
        "claimant": _party(row),
        "vehicle": _vehicle(row),
        "repairer": _supplier(row, "repairer"),
        "solicitor": _supplier(row, "solicitor"),
        "payeeName": row["payee_name"],
        "narrative": row["narrative"],
        "documents": json.loads(row["documents_json"]),
        "features": features,
        "risk": risk,
        "scenarios": _scenarios(ctx, index, row, features),
        "ringId": ctx.ring_of_row.get(index),
        "screening": ctx.screener.screen(request),
        "truth": {
            "isFraud": bool(row["truth_is_fraud"]),
            "typology": row["truth_typology"],
            "trap": row["truth_trap"],
        },
    }
