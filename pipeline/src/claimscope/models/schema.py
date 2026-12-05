"""Pydantic mirrors of the zod contracts the model stage writes, so every row is validated
before it reaches disk.

Field names are snake_case and aliased to the contract's camelCase, so the dicts the stage
builds are validated exactly as they will be serialised. Unknown keys are errors. The mirrors
cover CaseFile, Ring and ModelMetrics; the ModelBundle has its own structural checks in bundle.py.
The contract marks featureGroupAblation and leakageAudit optional; the mirror requires them, so a
build that forgets either fails here.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter
from pydantic.alias_generators import to_camel

Unit = Annotated[float, Field(ge=0.0, le=1.0)]
IsoDate = Annotated[str, Field(pattern=r"^\d{4}-\d{2}-\d{2}$")]
IsoDateTime = Annotated[str, Field(pattern=r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$")]
Band = Literal["low", "medium", "high", "critical"]
Conformal = Literal["flag", "clear", "uncertain"]
Typology = Literal[
    "crash_for_cash_ring",
    "phantom_passengers",
    "early_claim",
    "inflated_repair",
    "identity_inconsistency",
    "location_mismatch",
    "whiplash_tariff_gaming",
]
Trap = Literal[
    "prompt_injection",
    "honest_but_odd",
    "guilt_by_association",
    "name_collision",
    "missing_data",
    "late_drift",
]
ScenarioCode = Literal[
    "early_claim",
    "amount_outlier",
    "phantom_occupants",
    "collision_not_found",
    "shared_contact_cluster",
    "repairer_hotspot",
    "solicitor_hotspot",
    "repeat_claimant",
    "narrative_duplicate",
    "identity_mismatch",
    "tariff_boundary",
    "late_reporting",
    "night_low_speed",
]
NodeKind = Literal[
    "claim", "claimant", "address", "phone", "email", "bank", "vehicle", "repairer", "solicitor"
]
ModelName = Literal["rules", "anomaly", "lightgbm", "hybrid"]


class Contract(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, extra="forbid", strict=True)


class Party(Contract):
    id: str
    name: str
    dob_year: int | None
    address_id: str
    address_line: str
    postcode_district: str
    phone_id: str | None
    email_id: str | None
    bank_id: str | None


class Vehicle(Contract):
    id: str
    reg: str
    make: str
    model: str
    model_year: int
    declared_occupants: Annotated[int, Field(ge=1)]
    injured_count: Annotated[int, Field(ge=0)]


class Supplier(Contract):
    id: str
    name: str


class CaseDocument(Contract):
    id: str
    kind: Literal["repair_estimate", "medical_report", "police_reference", "correspondence"]
    title: str
    text: str


class Location(Contract):
    lat: float
    lon: float
    police_force: str
    road_type: str
    speed_limit: int | None
    junction_detail: str
    light_conditions: str
    weather: str
    postcode_district: str


class CollisionMatch(Contract):
    found: bool
    distance_m: float | None
    days_diff: int | None
    collision_index: str | None
    severity: Literal["fatal", "serious", "slight"] | None
    vehicles_in_record: int | None
    casualties_in_record: int | None


class Scenario(Contract):
    code: ScenarioCode
    label: str
    fired: bool
    severity: Unit
    evidence: str


class Contribution(Contract):
    feature: str
    value: float
    contribution: float


class Risk(Contract):
    raw: float
    probability: Unit
    band: Band
    conformal: Conformal
    anomaly: Unit
    rank: Annotated[int, Field(ge=1)]
    expected_loss: Annotated[float, Field(ge=0.0)]
    contributions: Annotated[list[Contribution], Field(max_length=12)]


class Truth(Contract):
    is_fraud: bool
    typology: Typology | None
    trap: Trap | None


class ScreenReasons(Contract):
    name_score: Unit
    dob_match: bool | None
    country_match: bool | None


class ScreenMatch(Contract):
    entry_id: str
    sanction_list: Literal["UK", "OFAC"] = Field(alias="list")
    primary_name: str
    matched_name: str
    matched_kind: str
    score: Unit
    reasons: ScreenReasons
    type: str
    programs: list[str]
    designated_on: IsoDate | None
    source_url: Annotated[str, Field(pattern=r"^https?://")]


class Thresholds(Contract):
    review: Unit
    hit: Unit


class ScreenResult(Contract):
    decision: Literal["clear", "review", "hit"]
    top_score: Unit
    matches: Annotated[list[ScreenMatch], Field(max_length=10)]
    thresholds: Thresholds


class CaseFile(Contract):
    id: Annotated[str, Field(pattern=r"^CLM-\d{6}$")]
    split: Literal["train", "valid", "test"]
    sample_weight: Annotated[float, Field(ge=1.0)]
    claim_type: Literal["own_damage", "third_party_injury", "theft", "windscreen"]
    loss_date: IsoDate
    reported_date: IsoDate
    policy_inception_date: IsoDate
    amount_claimed: Annotated[float, Field(ge=0.0)]
    amount_benchmark: Annotated[float, Field(ge=0.0)]
    location: Location
    police_attended_claimed: bool
    collision_match: CollisionMatch
    claimant: Party
    vehicle: Vehicle
    repairer: Supplier | None
    solicitor: Supplier | None
    payee_name: str
    narrative: str
    documents: list[CaseDocument]
    features: dict[str, float]
    risk: Risk
    scenarios: list[Scenario]
    ring_id: str | None
    screening: ScreenResult
    truth: Truth


class RingNode(Contract):
    id: str
    kind: NodeKind
    label: str


class RingLink(Contract):
    source: str
    target: str
    kind: NodeKind


class Ring(Contract):
    id: Annotated[str, Field(pattern=r"^RING-\d{4}$")]
    claim_ids: Annotated[list[str], Field(min_length=2)]
    size: Annotated[int, Field(ge=2)]
    total_claimed: Annotated[float, Field(ge=0.0)]
    score: Unit
    link_summary: dict[str, int]
    weak_links_only: bool
    nodes: list[RingNode]
    links: list[RingLink]
    truth_fraud_share: Unit


class SplitStats(Contract):
    n: int
    fraud_rate: Unit
    from_: IsoDate = Field(alias="from")
    to: IsoDate


class Splits(Contract):
    train: SplitStats
    valid: SplitStats
    test: SplitStats


class Dataset(Contract):
    claims: int
    fraud_rate: Unit
    features: int
    trap_cases: int
    splits: Splits


class TopPoint(Contract):
    top_pct: float
    precision: Unit
    recall: Unit
    lift: float


class ModelScore(Contract):
    name: ModelName
    pr_auc: Unit
    roc_auc: Unit
    top: list[TopPoint]


class CurvePoint(Contract):
    recall: Unit
    precision: Unit


class PrCurve(Contract):
    model: ModelName
    points: list[CurvePoint]


class CalibrationBin(Contract):
    bin: int
    mean_predicted: Unit
    observed_rate: Unit
    n: int


class CostPoint(Contract):
    review_pct: float
    fraud_value_caught_share: Unit
    net_saving_gbp: float


class CostAssumptions(Contract):
    investigation_cost_gbp: float
    recovery_share: Unit


class Holdout(Contract):
    typology: Typology
    recall: dict[str, Unit]
    flagged_share: Unit


class Importance(Contract):
    feature: str
    gain: float


class GroupAblation(Contract):
    group: str
    features_removed: int
    pr_auc: Unit
    roc_auc: Unit


class LeakageProbe(Contract):
    probe: str
    auc: Unit
    note: str


class Drift(Contract):
    feature: str
    psi: float


class ConformalSummary(Contract):
    alpha: Unit
    coverage: Unit
    flag_share: Unit
    clear_share: Unit
    uncertain_share: Unit


class Fairness(Contract):
    attribute: str
    group: str
    n: int
    flag_rate: Unit
    fraud_rate: Unit


class TrapRow(Contract):
    trap: Trap
    n: int
    flagged_share: Unit
    fraud_rate: Unit
    note: str


class ModelMetrics(Contract):
    generated_at: IsoDateTime
    version: str
    dataset: Dataset
    models: list[ModelScore]
    pr_curves: list[PrCurve]
    calibration: list[CalibrationBin]
    cost_curve: list[CostPoint]
    cost_assumptions: CostAssumptions
    holdout: list[Holdout]
    feature_importance: list[Importance]
    feature_group_ablation: list[GroupAblation]
    leakage_audit: list[LeakageProbe]
    drift: list[Drift]
    conformal: ConformalSummary
    fairness: list[Fairness]
    traps: list[TrapRow]


_CASES = TypeAdapter(list[CaseFile])
_RINGS = TypeAdapter(list[Ring])


def validate_cases(rows: Iterable[Mapping[str, Any]], feature_names: list[str]) -> None:
    """Every row against the CaseFile contract, and every features dict against the model's."""
    cases = _CASES.validate_python(list(rows))
    expected = sorted(feature_names)
    for case in cases:
        if sorted(case.features) != expected:
            raise ValueError(f"{case.id}: feature keys differ from the model's features")


def validate_rings(rows: Iterable[Mapping[str, Any]]) -> None:
    _RINGS.validate_python(list(rows))


def validate_metrics(metrics: Mapping[str, Any]) -> None:
    ModelMetrics.model_validate(metrics)
