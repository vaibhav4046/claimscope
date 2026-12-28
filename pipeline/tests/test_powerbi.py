"""The Power BI export and project: keys join up, the claim queue never shows the simulated truth,
and the committed files are what the generator writes."""

from __future__ import annotations

import gzip
import io
import json
import re
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import polars as pl
import pytest
from models_fixtures import SCHEMA, claim

from claimscope.models.scenarios import SCENARIO_CODES
from claimscope.paths import REPO_ROOT
from claimscope.powerbi import export
from claimscope.powerbi.export import check_keys, expected_values, queue_rings, star_schema
from claimscope.powerbi.project import (
    MEASURES,
    PAGES,
    QUALITY_PAGE,
    QUEUE_PAGE,
    project_files,
)
from claimscope.powerbi.schema import TABLES, TRUTH_TABLES, table

COMMITTED = REPO_ROOT / "powerbi"
BLOCK = {"value": 0.5, "low": 0.4, "high": 0.6}


def inputs(book: pl.DataFrame | None = None) -> dict[str, Any]:
    rows = [
        claim(i, split="test" if i else "train", truth_is_fraud=i == 1, narrative=f"n{i}")
        for i in range(5)
    ]
    claims = pl.DataFrame(rows, schema=SCHEMA) if book is None else book
    ids = claims["claim_id"]
    scores = pl.DataFrame(
        {
            "claim_id": ids,
            "probability": [0.1, 0.9, 0.2, 0.2, 0.01],
            "band": ["low", "critical", "medium", "medium", "low"],
            "conformal": ["clear", "flag", "uncertain", "uncertain", "clear"],
        }
    )
    features = pl.DataFrame(
        {
            "claim_id": ids,
            **{f"fired_{c}": [False, c == "early_claim"] + [False] * 3 for c in SCENARIO_CODES},
        }
    )
    rings = [{"id": "RING-1", "claimIds": [ids[1], ids[2]], "size": 2, "weakLinksOnly": False}]
    point = [{"recall": 0.0, "precision": 1.0}]
    bins = [{"bin": 0, "meanPredicted": 0.1, "observedRate": 0.1, "n": 4}]
    metrics = {
        "models": [
            {"name": n, "prAuc": 0.5, "rocAuc": 0.5} for n in ("rules", "anomaly", "lightgbm")
        ],
        "prCurves": [{"model": n, "points": point} for n in ("rules", "anomaly", "lightgbm")],
        "calibration": bins,
        "holdout": [{"typology": "early_claim", "recall": {"rules": 0.1, "lightgbm": 0.2}}],
    }
    comparison = {
        "test": {"models": {n: {"prAuc": BLOCK, "rocAuc": BLOCK} for n in ("pytorch", "lightgbm")}},
        "prCurves": {"pytorch": point},
        "calibrationBins": {"pytorch": bins},
    }
    return {
        "claims": claims,
        "scores": scores,
        "features": features,
        "rings": rings,
        "metrics": metrics,
        "comparison": comparison,
    }


def test_the_export_has_the_schema_and_orders_the_queue_by_probability() -> None:
    tables = star_schema(**inputs())
    for spec in TABLES:
        assert tables[spec.name].columns == [c.name for c in spec.columns]
    check_keys(tables)
    fact = tables["FactClaim"]
    assert fact["probability"].to_list() == [0.9, 0.2, 0.2, 0.01]
    assert fact["queue_rank"].to_list() == [1, 2, 3, 4]
    assert fact["ring_id"].to_list() == ["RING-1", "RING-1", "None", "None"]
    assert fact["top_reasons"][0] == "Early claim after policy start"
    assert tables["BridgeClaimScenario"].height == 1
    values = expected_values(tables)
    assert values["Claims"] == 4
    assert values["Precision High or Critical (simulated)"] == 1.0


def test_a_claim_without_a_score_stops_the_export() -> None:
    data = inputs()
    data["scores"] = data["scores"].head(3)
    with pytest.raises(ValueError, match="test claims"):
        star_schema(**data)


def test_a_claim_in_two_rings_stops_the_export() -> None:
    data = inputs()
    data["rings"] = data["rings"] * 2
    with pytest.raises(ValueError, match="two rings"):
        star_schema(**data)


def test_a_stale_model_comparison_stops_the_export() -> None:
    data = inputs()
    data["metrics"]["models"][2]["prAuc"] = 0.9
    with pytest.raises(ValueError, match="stale"):
        star_schema(**data)


@pytest.mark.parametrize(
    ("name", "broken", "message"),
    [
        ("DimRegion", lambda t: t.head(0), "missing from DimRegion"),
        ("FactClaim", lambda t: pl.concat([t, t.head(1)]), "duplicate key"),
        ("FactOutcome", lambda t: t.head(2), "one row each"),
    ],
)
def test_broken_keys_are_refused(name: str, broken: Any, message: str) -> None:
    tables = star_schema(**inputs())
    tables[name] = broken(tables[name])
    with pytest.raises(ValueError, match=message):
        check_keys(tables)


def references(node: Any) -> Iterator[tuple[str, str, str]]:
    """(kind, table, property) of every field a visual uses."""
    if isinstance(node, dict):
        for kind in ("Column", "Measure"):
            if kind in node:
                yield kind, node[kind]["Expression"]["SourceRef"]["Entity"], node[kind]["Property"]
        for value in node.values():
            yield from references(value)
    elif isinstance(node, list):
        for value in node:
            yield from references(value)


def test_every_visual_and_measure_refers_to_something_that_exists() -> None:
    columns = {(t.name, c.name) for t in TABLES for c in t.columns}
    measures = {(m.table, m.name) for m in MEASURES}
    for _, _, visuals in PAGES:
        for visual in visuals:
            for kind, entity, prop in references([visual.roles, visual.sort]):
                assert (entity, prop) in (columns if kind == "Column" else measures)
    names = {m.name for m in MEASURES}
    for m in MEASURES:
        for entity, prop in re.findall(r"(\w+)\[([^\]]+)\]", m.dax):
            assert (entity, prop) in columns
        for bare in re.findall(r"(?<![\w\]])\[([^\]]+)\]", m.dax):
            assert bare in names


def test_the_claim_queue_page_never_uses_the_simulated_truth() -> None:
    truth_columns = {c.name for t in TRUTH_TABLES for c in table(t).columns} - {"claim_id"}
    for visual in QUEUE_PAGE:
        for kind, entity, prop in references([visual.roles, visual.sort]):
            assert entity not in TRUTH_TABLES
            assert prop not in truth_columns
            if kind == "Measure":
                dax = next(m.dax for m in MEASURES if m.name == prop)
                assert "simulated" not in prop
                assert not any(t in dax for t in TRUTH_TABLES)


def test_every_page_says_the_data_is_simulated() -> None:
    for _, _, visuals in PAGES:
        assert any("SIMULATED" in v.text for v in visuals)


def test_the_committed_project_is_what_the_generator_writes() -> None:
    for relative, content in project_files().items():
        assert (COMMITTED / relative).read_text(encoding="utf-8") == content, relative
    written = {
        str(p.relative_to(COMMITTED)).replace("\\", "/")
        for folder in ("ClaimScope.Report", "ClaimScope.SemanticModel")
        for p in (COMMITTED / folder).rglob("*")
        if p.is_file() and ".pbi" not in p.parts
    }
    assert written == set(project_files()) - {"ClaimScope.pbip"}


def test_the_committed_data_joins_up_and_matches_the_expected_values() -> None:
    kinds = {"string": pl.String, "int64": pl.Int64, "double": pl.Float64, "dateTime": pl.Date}
    tables = {}
    for spec in TABLES:
        raw = gzip.decompress((COMMITTED / "data" / spec.file).read_bytes())
        tables[spec.name] = pl.read_csv(
            io.BytesIO(raw), schema={c.name: kinds[c.kind] for c in spec.columns}
        )
    check_keys(tables)
    committed = json.loads((COMMITTED / "expected_values.json").read_text(encoding="utf-8"))
    assert committed == expected_values(tables)


def linked_book() -> pl.DataFrame:
    """Two test claims share a phone. One test claim shares a bank account with a train claim."""
    rows = [
        claim(0),
        claim(1, split="test", phone_id="PHONE-shared"),
        claim(2, split="test", phone_id="PHONE-shared", truth_is_fraud=True),
        claim(3, bank_id="BANK-shared"),
        claim(4, split="test", bank_id="BANK-shared", truth_trap="guilt_by_association"),
    ]
    return pl.DataFrame(rows, schema=SCHEMA)


def test_ring_membership_never_reads_the_simulated_truth() -> None:
    book = linked_book()
    truth = [c for c in book.columns if c.startswith("truth_")]
    rings = queue_rings(book)
    assert [r["claimIds"] for r in rings] == [["CLM-000002", "CLM-000003"], ["CLM-000005"]]
    assert [r["size"] for r in rings] == [2, 2]
    assert queue_rings(book.drop(truth)) == rings
    assert queue_rings(book.with_columns(pl.col(truth).reverse())) == rings


def test_the_export_takes_rings_from_the_claims_not_from_the_web_sample(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    data = inputs(linked_book())
    for name in ("claims", "scores", "features"):
        data[name].write_parquet(tmp_path / f"{name}.parquet")
        monkeypatch.setattr(export, f"{name.upper()}_PATH", tmp_path / f"{name}.parquet")
    for name in ("metrics", "comparison"):
        (tmp_path / f"{name}.json").write_text(json.dumps(data[name]), encoding="utf-8")
    (tmp_path / "rings.json").write_text("[]", encoding="utf-8")
    monkeypatch.setattr(export, "METRICS_PATH", tmp_path / "metrics.json")
    monkeypatch.setattr(export, "RINGS_PATH", tmp_path / "rings.json", raising=False)
    fact = export.load_and_build(tmp_path / "comparison.json")["FactClaim"]
    ring = dict(zip(fact["claim_id"].to_list(), fact["ring_id"].to_list(), strict=True))
    assert ring["CLM-000002"] == ring["CLM-000003"] != "None"
    assert ring["CLM-000005"] not in ("None", ring["CLM-000002"])


def test_the_calibration_chart_x_axis_is_a_sorted_bin_label() -> None:
    visual = next(v for v in QUALITY_PAGE if v.title.startswith("Calibration"))
    [(_, entity, prop)] = references(visual.roles["Category"])
    axis = next(c for c in table(entity).columns if c.name == prop)
    assert (axis.kind, axis.sort_by) == ("string", "bin")
    assert visual.sort is not None
    assert list(references(visual.sort)) == [("Column", entity, prop)]
    data = inputs()
    point = {"meanPredicted": 0.5, "observedRate": 0.5, "n": 1}
    data["metrics"]["calibration"] = [{"bin": b, **point} for b in (0, 3, 8)]
    built = star_schema(**data)[entity].filter(pl.col("model") == "LightGBM (deployed)")
    assert built[prop].to_list() == ["0-1%", "10-20%", "95-100%"]
