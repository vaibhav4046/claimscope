"""Build the star-schema tables from the built claims book and model results.

The claim queue is the 2024 test claims ordered by the deployed model's calibrated probability.
"""

from __future__ import annotations

import gzip
import json
from itertools import pairwise
from pathlib import Path
from typing import Any

import numpy as np
import polars as pl

from claimscope.models.calibration import BANDS
from claimscope.models.constants import (
    CALIBRATION_EDGES,
    CLAIMS_PATH,
    FEATURES_PATH,
    METRICS_PATH,
    SCORES_PATH,
)
from claimscope.models.loading import as_of_order
from claimscope.models.rings import STRONG_KINDS, find_groups, shared_entities
from claimscope.models.scenarios import SCENARIOS
from claimscope.powerbi.schema import RELATIONSHIPS, TABLES, table

NONE = "None"
REASONS_SHOWN = 3
BIN_LABELS = [f"{low * 100:g}-{high * 100:g}%" for low, high in pairwise(CALIBRATION_EDGES)]
POLARS_KINDS = {"string": pl.String, "int64": pl.Int64, "double": pl.Float64, "dateTime": pl.Date}


def queue(claims: pl.DataFrame, scores: pl.DataFrame, fired: pl.DataFrame) -> pl.DataFrame:
    """Test claims with their score and fired scenarios, highest probability first."""
    joined = (
        claims.filter(pl.col("split") == "test")
        .join(scores.select("claim_id", "probability", "band", "conformal"), on="claim_id")
        .join(fired, on="claim_id")
        .sort(["probability", "claim_id"], descending=[True, False])
    )
    expected = claims.filter(pl.col("split") == "test").height
    if joined.height != expected:
        raise ValueError(f"{expected} test claims but {joined.height} have scores and features")
    return joined.with_row_index("queue_rank", offset=1)


def dimension(values: pl.Series, name: str) -> pl.DataFrame:
    return pl.DataFrame({name: values.unique().sort()})


def named_dimension(claims: pl.DataFrame, key: str, label: str) -> pl.DataFrame:
    return (
        claims.select(pl.col(key).fill_null(NONE), pl.col(label).fill_null(NONE).alias(label))
        .unique(subset=key)
        .sort(key)
    )


def queue_rings(claims: pl.DataFrame) -> list[dict[str, Any]]:
    """The rings of the claim queue, from the truth-free ring finder over the whole book.

    web/data/rings.json is not an input: the web demo picks that subset with the simulated truth,
    so it would tell the queue which claims are fraud. `claimIds` are the test claims of a ring
    and `size` counts all its claims. The ids differ from the web demo's RING- ids on purpose.
    """
    frame = as_of_order(claims)
    in_test = (frame["split"] == "test").to_numpy()
    rings: list[dict[str, Any]] = []
    for group in find_groups(frame):
        rows = group.rows[in_test[group.rows]]
        if not len(rows):
            continue
        shared = shared_entities(frame[group.rows.tolist()])
        rings.append(
            {
                "id": f"LINK-{len(rings) + 1:04d}",
                "claimIds": frame["claim_id"].gather(rows.tolist()).to_list(),
                "size": len(group.rows),
                "weakLinksOnly": not any(kind in shared for kind in STRONG_KINDS),
            }
        )
    return rings


def ring_members(rings: list[dict[str, Any]]) -> dict[str, str]:
    members: dict[str, str] = {}
    for ring in rings:
        for claim_id in ring["claimIds"]:
            if claim_id in members:
                raise ValueError(f"{claim_id} is in two rings")
            members[claim_id] = ring["id"]
    return members


def star_schema(
    *,
    claims: pl.DataFrame,
    scores: pl.DataFrame,
    features: pl.DataFrame,
    rings: list[dict[str, Any]],
    metrics: dict[str, Any],
    comparison: dict[str, Any],
) -> dict[str, pl.DataFrame]:
    """Every table of schema.TABLES, with exactly its columns, in order."""
    codes = [spec.code for spec in SCENARIOS]
    labels = {spec.code: spec.label for spec in SCENARIOS}
    fired = features.select(
        "claim_id", *(pl.col(f"fired_{code}").cast(pl.Boolean).alias(code) for code in codes)
    )
    rows = queue(claims, scores, fired)
    members = ring_members(rings)
    flags = rows.select(codes).to_numpy().astype(bool)
    reasons = [
        "; ".join(labels[c] for c, hit in zip(codes, row, strict=True) if hit) for row in flags
    ]
    fact = rows.with_columns(
        pl.col("loss_date").dt.strftime("%Y%m%d").cast(pl.Int64).alias("date_key"),
        pl.col("repairer_id").fill_null(NONE),
        pl.col("solicitor_id").fill_null(NONE),
        pl.col("region").fill_null("Unknown"),
        pl.Series("ring_id", [members.get(c, NONE) for c in rows["claim_id"].to_list()]),
        pl.Series("scenarios_fired", flags.sum(axis=1)),
        pl.Series(
            "top_reasons",
            ["; ".join(r.split("; ")[:REASONS_SHOWN]) if r else NONE for r in reasons],
        ),
    )
    days = fact.select("date_key", pl.col("loss_date").alias("date")).unique().sort("date_key")
    in_queue = set(fact["ring_id"].to_list())
    bridge = pl.DataFrame(
        {
            "claim_id": np.repeat(fact["claim_id"].to_numpy(), flags.sum(axis=1)),
            "scenario_code": [codes[j] for row in flags for j in np.flatnonzero(row)],
        },
        schema={"claim_id": pl.String, "scenario_code": pl.String},
    )
    built = {
        "FactClaim": fact,
        "DimDate": days.with_columns(
            pl.col("date").dt.year().alias("year"),
            pl.format("Q{}", pl.col("date").dt.quarter()).alias("quarter"),
            pl.col("date").dt.month().alias("month_number"),
            pl.col("date").dt.strftime("%b").alias("month"),
        ),
        "DimClaimType": dimension(fact["claim_type"], "claim_type"),
        "DimRegion": dimension(fact["region"], "region"),
        "DimBand": pl.DataFrame({"band": list(BANDS), "band_order": range(len(BANDS))}),
        "DimClaimant": fact.select(
            "claimant_id", pl.col("claimant_age_band").fill_null("Unknown").alias("age_band")
        )
        .unique(subset="claimant_id")
        .sort("claimant_id"),
        "DimRepairer": named_dimension(fact, "repairer_id", "repairer_name"),
        "DimSolicitor": named_dimension(fact, "solicitor_id", "solicitor_name"),
        "DimRing": pl.DataFrame(
            [{"ring_id": NONE, "ring_size": 0, "weak_links_only": "No ring"}]
            + [
                {
                    "ring_id": r["id"],
                    "ring_size": r["size"],
                    "weak_links_only": "Weak links only" if r["weakLinksOnly"] else "Strong link",
                }
                for r in rings
                if r["id"] in in_queue
            ]
        ),
        "DimScenario": pl.DataFrame(
            {"scenario_code": codes, "scenario": [labels[c] for c in codes]}
        ),
        "BridgeClaimScenario": bridge,
        "FactOutcome": fact.select(
            "claim_id",
            pl.col("truth_is_fraud").cast(pl.Int64).alias("is_fraud"),
            pl.col("truth_typology").fill_null("honest").alias("typology"),
            pl.col("truth_trap").fill_null(NONE).alias("trap"),
        ),
        **model_tables(metrics, comparison),
    }
    out = {}
    for spec in TABLES:
        out[spec.name] = built[spec.name].select(
            pl.col(c.name).cast(POLARS_KINDS[c.kind]) for c in spec.columns
        )
    return out


def model_tables(metrics: dict[str, Any], comparison: dict[str, Any]) -> dict[str, pl.DataFrame]:
    """Results for the model quality page. Intervals exist only for the two compared models."""
    names = {"rules": "Rules", "anomaly": "IsolationForest", "lightgbm": "LightGBM (deployed)"}
    names["pytorch"] = "PyTorch (challenger)"
    tested = comparison["test"]["models"]
    for metric in ("prAuc", "rocAuc"):
        published = next(m for m in metrics["models"] if m["name"] == "lightgbm")[metric]
        if abs(tested["lightgbm"][metric]["value"] - published) > 1e-5:
            raise ValueError("the PyTorch comparison is stale: rerun claimscope.challenger")
    metric_rows = [
        {
            "model": names[model],
            "metric": metric,
            "value": block["value"],
            "ci_low": block["low"],
            "ci_high": block["high"],
        }
        for model, blocks in tested.items()
        for metric, block in blocks.items()
    ] + [
        {
            "model": names[m["name"]],
            "metric": metric,
            "value": m[metric],
            "ci_low": None,
            "ci_high": None,
        }
        for m in metrics["models"]
        if m["name"] in ("rules", "anomaly")
        for metric in ("prAuc", "rocAuc")
    ]
    curves = {c["model"]: c["points"] for c in metrics["prCurves"] if c["model"] != "hybrid"}
    curves["pytorch"] = comparison["prCurves"]["pytorch"]
    bins = {"lightgbm": metrics["calibration"], "pytorch": comparison["calibrationBins"]["pytorch"]}
    return {
        "ModelMetric": pl.DataFrame(metric_rows, infer_schema_length=None),
        "PrCurve": pl.DataFrame(
            [{"model": names[m], **point} for m, points in curves.items() for point in points]
        ),
        "CalibrationBin": pl.DataFrame(
            [
                {
                    "model": names[m],
                    "bin": b["bin"],
                    "bin_label": BIN_LABELS[b["bin"]],
                    "mean_predicted": b["meanPredicted"],
                    "observed_rate": b["observedRate"],
                    "claims": b["n"],
                }
                for m, rows in bins.items()
                for b in rows
            ]
        ),
        "HoldoutRecall": pl.DataFrame(
            [
                {"typology": h["typology"], "model": names[m], "recall": value}
                for h in metrics["holdout"]
                for m, value in h["recall"].items()
                if m != "hybrid"
            ]
        ),
    }


def check_keys(tables: dict[str, pl.DataFrame]) -> None:
    """Primary keys are unique and complete, and every foreign key finds its row."""
    for spec in TABLES:
        keys = tables[spec.name].select(spec.key)
        if keys.null_count().sum_horizontal().item():
            raise ValueError(f"{spec.name} has an empty key")
        if keys.is_duplicated().any():
            raise ValueError(f"{spec.name} has a duplicate key {spec.key}")
    for rel in RELATIONSHIPS:
        (source, column), (target, key) = rel.source, rel.target
        if table(target).key != (key,):
            raise ValueError(f"{target}.{key} is not the key of {target}")
        orphans = set(tables[source][column].to_list()) - set(tables[target][key].to_list())
        if orphans or tables[source][column].null_count():
            raise ValueError(f"{source}.{column} has values missing from {target}")
        if rel.one_to_one and tables[source].height != tables[target].height:
            raise ValueError(f"{source} and {target} must have one row each per claim")


def expected_values(tables: dict[str, pl.DataFrame]) -> dict[str, Any]:
    """What the report cards should show, computed without Power BI, to check the DAX against."""
    joined = tables["FactClaim"].join(tables["FactOutcome"], on="claim_id")
    flagged = joined.filter(pl.col("band").is_in(["high", "critical"]))
    fraud = int(joined["is_fraud"].sum())
    flagged_fraud = int(flagged["is_fraud"].sum())
    return {
        "note": "Simulated claims. Values the report measures should show with no filter.",
        "Claims": joined.height,
        "High or Critical Claims": flagged.height,
        "Amount Claimed GBP": round(float(joined["amount_claimed"].sum()), 2),
        "Fraud Claims (simulated)": fraud,
        "Precision High or Critical (simulated)": round(flagged_fraud / flagged.height, 4)
        if flagged.height
        else 0.0,
        "Recall High or Critical (simulated)": round(flagged_fraud / fraud, 4) if fraud else 0.0,
    }


def write_csv_gz(frame: pl.DataFrame, path: Path) -> None:
    """Deterministic gzip: no timestamp, so an unchanged table gives an unchanged file."""
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(gzip.compress(frame.write_csv().encode("utf-8"), mtime=0))


def load_and_build(comparison_path: Path) -> dict[str, pl.DataFrame]:
    claims = pl.read_parquet(CLAIMS_PATH)
    return star_schema(
        claims=claims,
        scores=pl.read_parquet(SCORES_PATH),
        features=pl.read_parquet(FEATURES_PATH),
        rings=queue_rings(claims),
        metrics=json.loads(METRICS_PATH.read_text(encoding="utf-8")),
        comparison=json.loads(comparison_path.read_text(encoding="utf-8")),
    )
