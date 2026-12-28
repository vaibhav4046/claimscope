"""The star schema, in one place. The CSV export and the semantic model are both built from it,
so a column cannot exist in one and be missing from the other."""

from __future__ import annotations

from dataclasses import dataclass

STRING = "string"
INTEGER = "int64"
DECIMAL = "double"
DATE = "dateTime"


@dataclass(frozen=True)
class Column:
    name: str
    kind: str
    hidden: bool = False
    sort_by: str | None = None


@dataclass(frozen=True)
class Table:
    name: str
    file: str
    columns: tuple[Column, ...]
    key: tuple[str, ...]


@dataclass(frozen=True)
class Relationship:
    """Many rows of `source` point at one row of `target`, unless `one_to_one`."""

    source: tuple[str, str]
    target: tuple[str, str]
    one_to_one: bool = False


def cols(*pairs: tuple[str, str]) -> tuple[Column, ...]:
    return tuple(Column(name, kind) for name, kind in pairs)


TABLES: tuple[Table, ...] = (
    Table(
        "FactClaim",
        "fact_claim.csv.gz",
        cols(
            ("claim_id", STRING),
            ("queue_rank", INTEGER),
            ("date_key", INTEGER),
            ("claim_type", STRING),
            ("region", STRING),
            ("band", STRING),
            ("claimant_id", STRING),
            ("repairer_id", STRING),
            ("solicitor_id", STRING),
            ("ring_id", STRING),
            ("probability", DECIMAL),
            ("conformal", STRING),
            ("amount_claimed", DECIMAL),
            ("amount_benchmark", DECIMAL),
            ("scenarios_fired", INTEGER),
            ("top_reasons", STRING),
        ),
        ("claim_id",),
    ),
    Table(
        "DimDate",
        "dim_date.csv.gz",
        (
            Column("date_key", INTEGER, hidden=True),
            Column("date", DATE),
            Column("year", INTEGER),
            Column("quarter", STRING),
            Column("month_number", INTEGER, hidden=True),
            Column("month", STRING, sort_by="month_number"),
        ),
        ("date_key",),
    ),
    Table("DimClaimType", "dim_claim_type.csv.gz", cols(("claim_type", STRING)), ("claim_type",)),
    Table("DimRegion", "dim_region.csv.gz", cols(("region", STRING)), ("region",)),
    Table(
        "DimBand",
        "dim_band.csv.gz",
        (Column("band", STRING, sort_by="band_order"), Column("band_order", INTEGER, hidden=True)),
        ("band",),
    ),
    Table(
        "DimClaimant",
        "dim_claimant.csv.gz",
        cols(("claimant_id", STRING), ("age_band", STRING)),
        ("claimant_id",),
    ),
    Table(
        "DimRepairer",
        "dim_repairer.csv.gz",
        cols(("repairer_id", STRING), ("repairer_name", STRING)),
        ("repairer_id",),
    ),
    Table(
        "DimSolicitor",
        "dim_solicitor.csv.gz",
        cols(("solicitor_id", STRING), ("solicitor_name", STRING)),
        ("solicitor_id",),
    ),
    Table(
        "DimRing",
        "dim_ring.csv.gz",
        cols(("ring_id", STRING), ("ring_size", INTEGER), ("weak_links_only", STRING)),
        ("ring_id",),
    ),
    Table(
        "DimScenario",
        "dim_scenario.csv.gz",
        cols(("scenario_code", STRING), ("scenario", STRING)),
        ("scenario_code",),
    ),
    Table(
        "BridgeClaimScenario",
        "bridge_claim_scenario.csv.gz",
        cols(("claim_id", STRING), ("scenario_code", STRING)),
        ("claim_id", "scenario_code"),
    ),
    Table(
        "FactOutcome",
        "fact_outcome.csv.gz",
        cols(("claim_id", STRING), ("is_fraud", INTEGER), ("typology", STRING), ("trap", STRING)),
        ("claim_id",),
    ),
    Table(
        "ModelMetric",
        "model_metric.csv.gz",
        cols(
            ("model", STRING),
            ("metric", STRING),
            ("value", DECIMAL),
            ("ci_low", DECIMAL),
            ("ci_high", DECIMAL),
        ),
        ("model", "metric"),
    ),
    Table(
        "PrCurve",
        "pr_curve.csv.gz",
        cols(("model", STRING), ("recall", DECIMAL), ("precision", DECIMAL)),
        ("model", "recall"),
    ),
    Table(
        "CalibrationBin",
        "calibration_bin.csv.gz",
        (
            Column("model", STRING),
            Column("bin", INTEGER, hidden=True),
            Column("bin_label", STRING, sort_by="bin"),
            Column("mean_predicted", DECIMAL),
            Column("observed_rate", DECIMAL),
            Column("claims", INTEGER),
        ),
        ("model", "bin"),
    ),
    Table(
        "HoldoutRecall",
        "holdout_recall.csv.gz",
        cols(("typology", STRING), ("model", STRING), ("recall", DECIMAL)),
        ("typology", "model"),
    ),
)

RELATIONSHIPS: tuple[Relationship, ...] = (
    Relationship(("FactClaim", "date_key"), ("DimDate", "date_key")),
    Relationship(("FactClaim", "claim_type"), ("DimClaimType", "claim_type")),
    Relationship(("FactClaim", "region"), ("DimRegion", "region")),
    Relationship(("FactClaim", "band"), ("DimBand", "band")),
    Relationship(("FactClaim", "claimant_id"), ("DimClaimant", "claimant_id")),
    Relationship(("FactClaim", "repairer_id"), ("DimRepairer", "repairer_id")),
    Relationship(("FactClaim", "solicitor_id"), ("DimSolicitor", "solicitor_id")),
    Relationship(("FactClaim", "ring_id"), ("DimRing", "ring_id")),
    Relationship(("BridgeClaimScenario", "claim_id"), ("FactClaim", "claim_id")),
    Relationship(("BridgeClaimScenario", "scenario_code"), ("DimScenario", "scenario_code")),
    Relationship(("FactOutcome", "claim_id"), ("FactClaim", "claim_id"), one_to_one=True),
)

TRUTH_TABLES = frozenset({"FactOutcome"})


def table(name: str) -> Table:
    return next(t for t in TABLES if t.name == name)
