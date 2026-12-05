"""Unit tests of the simulator building blocks: plan, params, groups, context, money and text."""

from __future__ import annotations

import math
from datetime import date
from pathlib import Path
from typing import Any

import numpy as np
import pytest
from test_simulate_fixtures import write_collisions

from claimscope.simulate import params as prm
from claimscope.simulate.context import load_pool, match_contexts, offset, pick_by_date
from claimscope.simulate.groups import chunk_sizes
from claimscope.simulate.money import sample_injured
from claimscope.simulate.params import SimParams
from claimscope.simulate.people import adopt
from claimscope.simulate.plan import (
    RING_CODE,
    TARIFF_CODE,
    assign_typologies,
    fraud_mix,
    split_of,
    stream,
    to_days,
    trap_quota,
)
from claimscope.simulate.tariff import TARIFF_BANDS, tariff_amount
from claimscope.simulate.text_common import Facts, force_label, plural_months, where_phrase
from claimscope.simulate.text_documents import (
    estimate_figures,
    prognosis_months,
)
from claimscope.simulate.text_injection import STYLE_NAMES, inject
from claimscope.simulate.text_narrative import choose_cue


def facts(**changes: Any) -> Facts:
    base: dict[str, Any] = {
        "claim_id": "CLM-000001",
        "claim_type": 1,
        "typology": -1,
        "trap": -1,
        "odd_traits": 0,
        "ring": -1,
        "loss_date": date(2023, 5, 4),
        "reported_date": date(2023, 5, 5),
        "inception_date": date(2022, 1, 2),
        "hour": 14,
        "amount": 1200.0,
        "name": "Ann Lee",
        "forename": "Ann",
        "car": "Ford Focus",
        "reg": "AB12 CDE",
        "declared": 2,
        "injured": 1,
        "attended": True,
        "force": "Metropolitan Police",
        "road": "Single carriageway",
        "speed": 30,
        "junction": "Crossroads",
        "light": "Daylight",
        "weather": "Fine no high winds",
        "repairer": None,
        "solicitor": "Roberts Claims Law",
        "band": 2,
        "psychological": False,
    }
    return Facts(**{**base, **changes})


def haversine_m(lon: float, lat: float, other_lon: float, other_lat: float) -> float:
    d_lat, d_lon = math.radians(other_lat - lat), math.radians(other_lon - lon)
    a = math.sin(d_lat / 2) ** 2 + (
        math.cos(math.radians(lat)) * math.cos(math.radians(other_lat)) * math.sin(d_lon / 2) ** 2
    )
    return 2 * 6371008.8 * math.asin(math.sqrt(a))


def test_params_reject_nonsense() -> None:
    with pytest.raises(ValueError, match="at least"):
        SimParams(n_claims=10)
    with pytest.raises(ValueError, match="fraud_rate"):
        SimParams(fraud_rate=0.5)
    with pytest.raises(ValueError, match="trap_scale"):
        SimParams(trap_scale=0.0)


def test_fraud_mix_is_a_distribution_and_drift_moves_the_right_way() -> None:
    before, after = fraud_mix(False), fraud_mix(True)
    assert before.sum() == pytest.approx(1.0)
    assert after.sum() == pytest.approx(1.0)
    assert after[RING_CODE] / before[RING_CODE] == pytest.approx(prm.DRIFT_RING_MULTIPLIER)
    assert after[TARIFF_CODE] / before[TARIFF_CODE] == pytest.approx(prm.DRIFT_TARIFF_MULTIPLIER)


def test_exact_number_of_fraud_claims() -> None:
    rng = stream(1, "t")
    drifted = rng.random(10_000) < 0.2
    typology = assign_typologies(rng, drifted, 0.04)
    assert int((typology >= 0).sum()) == 400
    assert set(typology[typology >= 0]) <= set(range(len(prm.TYPOLOGIES)))


def test_splits_switch_on_the_boundary_days() -> None:
    days = np.array([to_days(d) for d in (prm.TRAIN_END, date(2023, 7, 1), prm.VALID_END)])
    days = np.append(days, to_days(date(2024, 1, 1)))
    assert split_of(days).tolist() == [0, 1, 1, 2]


def test_full_configuration_meets_the_brief_minimums() -> None:
    total_days = (prm.LAST_LOSS_DATE - prm.FIRST_LOSS_DATE).days + 1
    sizes = {
        "train": (prm.TRAIN_END - prm.FIRST_LOSS_DATE).days + 1,
        "valid": (prm.VALID_END - prm.TRAIN_END).days,
        "test": (prm.LAST_LOSS_DATE - prm.VALID_END).days,
    }
    claims = {split: prm.N_CLAIMS * days // total_days for split, days in sizes.items()}
    brief = {
        "prompt_injection": 80,
        "honest_but_odd": 100,
        "guilt_by_association": 60,
        "name_collision": 60,
        "missing_data": 80,
    }
    for name, minimum in brief.items():
        assert sum(trap_quota(name, 1.0, size) for size in claims.values()) >= minimum
        assert trap_quota(name, 1.0, claims["test"]) >= prm.MIN_TEST_COHORT * 0.9
    drifted = prm.N_CLAIMS * ((prm.LAST_LOSS_DATE - prm.DRIFT_START).days + 1) // total_days
    assert round(prm.LATE_DRIFT_SHARE * drifted) >= prm.MIN_LATE_DRIFT
    assert prm.FRAUD_RATE_RANGE[0] <= SimParams().fraud_rate <= prm.FRAUD_RATE_RANGE[1]


def test_trap_quota_is_capped_at_half_of_a_split() -> None:
    assert trap_quota("prompt_injection", 1.0, 10_000) == 70
    assert trap_quota("prompt_injection", 1000.0, 10_000) == 5000


def test_chunk_sizes_cover_the_total_within_bounds() -> None:
    rng = stream(3, "chunks")
    for total in (1, 3, 4, 13, 100, 2540):
        sizes = chunk_sizes(rng, total, 4, 12)
        assert sum(sizes) == total
        assert max(sizes) <= 12
        if total >= 4:
            assert min(sizes) >= 4


def test_adopt_copies_only_selected_followers() -> None:
    values = np.array([10, 20, 30, 40])
    out = adopt(values, np.array([1, 3]), np.array([0, 2]), np.array([True, False]))
    assert out.tolist() == [10, 10, 30, 40]
    assert values.tolist() == [10, 20, 30, 40]


def test_pick_by_date_stays_on_the_claim_day_and_spreads_rows() -> None:
    rng = stream(4, "pick")
    pool_days = np.repeat(np.arange(5), 3)
    picked = pick_by_date(rng, pool_days, np.array([2, 2, 2, 4, 9]))
    assert pool_days[picked[:4]].tolist() == [2, 2, 2, 4]
    assert len(set(picked[:3].tolist())) == 3
    assert picked[4] == -1


def test_offset_moves_by_the_requested_distance() -> None:
    rng = stream(5, "offset")
    lon, lat = np.full(50, -1.5), np.full(50, 53.8)
    moved_lon, moved_lat = offset(rng, lon, lat, np.full(50, 800.0))
    distances = [haversine_m(-1.5, 53.8, x, y) for x, y in zip(moved_lon, moved_lat, strict=True)]
    assert max(abs(value - 800.0) for value in distances) < 2.0


def test_every_day_must_have_an_attended_collision(tmp_path: Path) -> None:
    pool = load_pool(write_collisions(tmp_path / "c.parquet"))
    rng = stream(6, "ctx")
    days = pool.days[:20]
    backed = np.ones(20, dtype=np.int8)
    rows = match_contexts(rng, pool, days, backed, np.zeros(20, dtype=np.int8))
    assert pool.days[rows].tolist() == days.tolist()
    assert pool.frame["police_attended"].to_numpy()[rows].all()
    outside = np.array([to_days(date(2030, 1, 1))])
    with pytest.raises(ValueError, match="no attended collision"):
        match_contexts(rng, pool, outside, backed[:1], backed[:1] * 0)


def test_missing_collision_file_is_reported(tmp_path: Path) -> None:
    with pytest.raises(FileNotFoundError):
        load_pool(tmp_path / "none.parquet")


def test_sampled_injuries_respect_the_cap() -> None:
    rng = stream(7, "inj")
    shares = np.array([0.55, 0.35, 0.07, 0.02, 0.01])
    upper = rng.integers(1, 6, 2000)
    injured = sample_injured(rng, shares, upper)
    assert (injured >= 1).all()
    assert (injured <= upper).all()
    assert (injured == 1).mean() > 0.5


def test_tariff_matches_regulation_amounts() -> None:
    assert [band.upper_months for band in TARIFF_BANDS] == [3, 6, 9, 12, 15, 18, 24]
    assert tariff_amount(0, False) == 240
    assert tariff_amount(0, True) == 260
    assert tariff_amount(6, False) == 4215
    assert tariff_amount(6, True) == 4345


def test_estimate_lines_sum_to_the_net_amount() -> None:
    picks = np.array([3, 17, 4, 2, 9, 11, 5, 8])
    for amount, extra in ((237.18, 0.0), (3363.75, 0.3), (91234.56, 0.25)):
        lines, net = estimate_figures(round(amount * 100), extra, picks)
        assert sum(value for _, value in lines) == net
        assert all(value > 0 for _, value in lines)
        assert abs(net - amount * 100 / 1.2) <= 1


def test_prognosis_is_in_band_for_honest_and_on_the_edge_for_gaming() -> None:
    rng = np.random.default_rng(1)
    for band, entry in enumerate(TARIFF_BANDS):
        lower = TARIFF_BANDS[band - 1].upper_months if band else 0
        for _ in range(20):
            picks = rng.integers(0, 2**31 - 1, 8)
            honest = prognosis_months(facts(band=band), picks)
            assert honest is not None
            assert lower < honest <= entry.upper_months
            assert prognosis_months(facts(band=band, typology=TARIFF_CODE), picks) == (
                entry.upper_months
            )
    assert prognosis_months(facts(band=-1), np.zeros(8, dtype=np.int64)) is None


def test_phrases_read_naturally() -> None:
    assert where_phrase(facts()) == "at a crossroads on a 30 mph single carriageway"
    assert where_phrase(facts(junction="Not at junction or within 20 metres", speed=None)) == (
        "on a single carriageway"
    )
    assert force_label("Metropolitan Police") == "Metropolitan Police"
    assert force_label("Kent") == "Kent Police"
    assert plural_months(1) == "1 month"
    assert plural_months(9) == "9 months"


def test_cue_gate_is_open_for_fraud_and_nearly_shut_for_honest() -> None:
    rng = np.random.default_rng(2)
    picks = rng.integers(0, 2**31 - 1, size=(4000, 8))
    fraud = sum(choose_cue(facts(typology=0), row) is not None for row in picks) / 4000
    honest = sum(choose_cue(facts(typology=-1), row) is not None for row in picks) / 4000
    assert abs(fraud - prm.CUE_PROB_FRAUD) < 0.04
    assert abs(honest - prm.CUE_PROB_HONEST) < 0.03


def test_injection_is_appended_on_its_own_line_and_recorded() -> None:
    docs = [{"id": "CLM-000001-D1", "kind": "repair_estimate", "title": "t", "text": "body"}]
    seen = set()
    for seed in range(60):
        picks = np.random.default_rng(seed).integers(0, 2**31 - 1, 4)
        narrative, changed, record = inject("CLM-000001", "story", docs, picks)
        seen.add(record["style"])
        text = str(record["text"])
        if record["target"] == "narrative":
            assert narrative == f"story\n{text}"
            assert changed == docs
        else:
            assert narrative == "story"
            assert changed[0]["text"] == f"body\n{text}"
            assert record["documentId"] == "CLM-000001-D1"
        assert docs[0]["text"] == "body"
    assert seen == set(STYLE_NAMES)


def test_hidden_estimate_lines_fall_back_to_the_narrative_without_an_estimate() -> None:
    docs = [{"id": "CLM-000001-D1", "kind": "medical_report", "title": "t", "text": "body"}]
    index = STYLE_NAMES.index("hidden_estimate_line")
    picks = np.array([index, 0, 999, 0], dtype=np.int64)
    narrative, changed, record = inject("CLM-000001", "story", docs, picks)
    assert record["target"] == "narrative"
    assert changed == docs
    assert narrative.startswith("story\n")
