"""The leakage audit: its probes, its bands and the report it writes."""

from __future__ import annotations

import json
from datetime import timedelta
from pathlib import Path

import numpy as np
import polars as pl
import pytest
from test_simulate_fixtures import run_small

from claimscope.simulate import params as prm
from claimscope.simulate.__main__ import main
from claimscope.simulate.audit import (
    ID_BAND,
    ID_COLUMNS,
    NUMERIC_PROBES,
    amount_drift,
    auc_of,
    numeric_part,
    outside_band,
    run_audit,
    run_probes,
)
from claimscope.simulate.audit_text import documents_text, text_scores
from claimscope.simulate.params import SimParams

SEED = 3


@pytest.fixture(scope="module")
def frame(tmp_path_factory: pytest.TempPathFactory) -> pl.DataFrame:
    params = SimParams(n_claims=6000, fraud_rate=0.19)
    return run_small(tmp_path_factory.mktemp("audit"), params).simulated.claims


def test_auc_of_ranks_a_perfect_and_a_reversed_score() -> None:
    label = np.array([False, False, True, True])
    assert auc_of(np.array([1.0, 2.0, 3.0, 4.0]), label) == 1.0
    assert auc_of(np.array([4.0, 3.0, 2.0, 1.0]), label) == 0.0


def test_auc_of_skips_rows_without_a_value_and_refuses_a_single_class() -> None:
    label = np.array([False, True, False, True, True])
    assert auc_of(np.array([1.0, 2.0, np.nan, 3.0, np.nan]), label) == 1.0
    with pytest.raises(ValueError, match="both have a value"):
        auc_of(np.array([1.0, np.nan, 2.0, np.nan, np.nan]), label)


def test_numeric_part_reads_trailing_digits_and_leaves_gaps_as_nan() -> None:
    values = numeric_part(pl.Series("phone_id", ["PHN-000042", None, "PHN-7"]))
    assert values[0] == 42.0
    assert np.isnan(values[1])
    assert values[2] == 7.0


def test_numeric_part_rejects_an_id_without_digits() -> None:
    with pytest.raises(ValueError, match="without a numeric part"):
        numeric_part(pl.Series("phone_id", ["PHN-000042", "PHN-ABC"]))


def test_outside_band_names_only_the_columns_that_leave_it() -> None:
    low, high = ID_BAND
    middle = (low + high) / 2
    found = outside_band({"a": middle, "b": high + 0.01, "c": low - 0.01, "d": low})
    assert [item.split(":")[0] for item in found] == ["b", "c"]


def drift_frame(multiplier: float) -> pl.DataFrame:
    """Honest repair claims whose amounts are exactly the benchmark times the multiplier after the
    drift date, plus rows the measure must ignore: fraud, injury claims and a wild outlier."""
    rng = np.random.default_rng(SEED)
    rows = 4000
    days = [prm.DRIFT_START + timedelta(days=int(d)) for d in rng.integers(-300, 300, size=rows)]
    benchmark = rng.uniform(800.0, 4000.0, size=rows)
    noise = np.exp(rng.normal(0.0, 0.15, size=rows))
    after = np.array([day >= prm.DRIFT_START for day in days])
    amount = benchmark * noise * np.where(after, multiplier, 1.0)
    kind = np.where(np.arange(rows) % 5 == 0, "third_party_injury", "own_damage")
    fraud = np.arange(rows) % 7 == 0
    amount = np.where(fraud | (kind == "third_party_injury"), amount * 3.0, amount)
    return pl.DataFrame(
        {
            "loss_date": days,
            "claim_type": kind,
            "truth_is_fraud": fraud,
            "amount_claimed": amount,
            "amount_benchmark": benchmark,
        }
    )


def test_amount_drift_recovers_the_multiplier_from_honest_non_tariff_claims() -> None:
    report = amount_drift(drift_frame(1.08))
    assert report["configuredMultiplier"] == prm.DRIFT_AMOUNT_MULTIPLIER
    measured = report["measuredNonTariffRatio"]
    assert isinstance(measured, float)
    assert abs(measured - 1.08) < 0.01
    flat = amount_drift(drift_frame(1.0))["measuredNonTariffRatio"]
    assert isinstance(flat, float)
    assert abs(flat - 1.0) < 0.01


def test_documents_text_joins_every_document_body() -> None:
    raw = json.dumps([{"text": "first body"}, {"text": "second body"}])
    assert documents_text(raw) == "first body second body"
    assert documents_text("[]") == ""


def corpus(rng: np.random.Generator, size: int, signal: bool) -> tuple[list[str], np.ndarray]:
    words = [f"w{n}" for n in range(300)]
    label = rng.random(size) < 0.3
    texts = []
    for flag in label:
        body = " ".join(rng.choice(words, size=14))
        texts.append(body + (" zanzibar telegram" if signal and flag else ""))
    return texts, label


def test_text_scores_find_a_planted_phrase_and_find_nothing_in_noise() -> None:
    rng = np.random.default_rng(SEED)
    for signal, floor, ceiling in ((True, 0.95, 1.0), (False, 0.35, 0.65)):
        train_text, train_label = corpus(rng, 1200, signal)
        test_text, test_label = corpus(rng, 600, signal)
        score = text_scores(train_text, train_label, test_text, test_label, SEED)
        assert floor <= score.test_auc <= ceiling
        assert floor <= score.cv_auc <= ceiling


def test_every_probe_is_reported_with_a_judgement_where_one_applies(frame: pl.DataFrame) -> None:
    probes, violations = run_probes(frame)
    names = [probe.probe for probe in probes]
    expected = [f"id_numeric:{column}" for column in ID_COLUMNS]
    expected += ["narrative_text", "documents_text"]
    expected += [f"numeric:{name}" for name, _ in NUMERIC_PROBES]
    assert names == expected
    assert all(0.0 <= probe.auc <= 1.0 for probe in probes)
    assert not any(item.startswith(tuple(ID_COLUMNS)) for item in violations)
    notes = {probe.probe: probe.note for probe in probes}
    assert notes["id_numeric:claim_id"].startswith("Leak check")
    assert notes["numeric:amount_claimed"].startswith("Legitimate signal")


def test_the_audit_writes_its_report_and_exits_by_the_violations(
    frame: pl.DataFrame, tmp_path: Path
) -> None:
    claims, out = tmp_path / "claims.parquet", tmp_path / "audit" / "leakage_audit.json"
    frame.write_parquet(claims)
    assert run_audit(claims, out) is (json.loads(out.read_text("utf-8"))["violations"] == [])
    report = json.loads(out.read_text("utf-8"))
    assert report["claims"] == frame.height
    assert report["idBand"] == list(ID_BAND)
    assert len(report["probes"]) == len(ID_COLUMNS) + 2 + len(NUMERIC_PROBES)
    assert set(report["amountDrift"]) >= {"method", "measuredNonTariffRatio", "claimsAfterDrift"}
    code = main(["audit", "--claims", str(claims), "--out", str(out)])
    assert code == (0 if not report["violations"] else 1)


def test_the_audit_refuses_a_missing_claims_file(tmp_path: Path) -> None:
    with pytest.raises(FileNotFoundError, match=r"python -m claimscope\.simulate"):
        run_audit(tmp_path / "absent.parquet", tmp_path / "out.json")
