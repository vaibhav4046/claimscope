"""Checks that the simulator no longer leaks its labels: opaque ids, honest cue wording,
household wording, the amount drift and the honest claims that have no STATS19 record."""

from __future__ import annotations

import numpy as np
import polars as pl
import pytest
from sklearn.metrics import roc_auc_score
from test_simulate_fixtures import run_small
from test_simulate_units import facts

from claimscope.simulate import params as prm
from claimscope.simulate.audit import ID_COLUMNS, id_aucs, outside_band
from claimscope.simulate.frame import ident
from claimscope.simulate.money import build_amounts
from claimscope.simulate.opaque import (
    BALANCE_HALF_WIDTH,
    entity_auc,
    opaque_numbers,
    view_counts,
)
from claimscope.simulate.params import SimParams
from claimscope.simulate.plan import (
    INJURY,
    OWN_DAMAGE,
    THEFT,
    WINDSCREEN,
    Plan,
    assign_unrecorded,
    stream,
)
from claimscope.simulate.text_narrative import (
    CUES,
    FAMILY_SLOTS,
    SLOTS,
    choose_cue,
    share_household_wording,
)

CUE_DRAWS = 6000


@pytest.fixture(scope="module")
def frame(tmp_path_factory: pytest.TempPathFactory) -> pl.DataFrame:
    # A high fraud rate gives a small book enough fraud claims for the AUC band to be a fair test.
    params = SimParams(n_claims=6000, fraud_rate=0.19)
    return run_small(tmp_path_factory.mktemp("ids"), params).simulated.claims


def test_id_numbering_carries_no_label(frame: pl.DataFrame) -> None:
    aucs = id_aucs(frame)
    assert set(aucs) == set(ID_COLUMNS)
    assert outside_band(aucs) == []


def test_the_audit_flags_ids_numbered_in_label_order() -> None:
    """The old simulator numbered fraud entities after honest ones, which this must catch."""
    fraud = [False] * 800 + [True] * 200
    ids = [f"X-{n:06d}" for n in range(1, 1001)]
    leaky = pl.DataFrame({"truth_is_fraud": fraud, **dict.fromkeys(ID_COLUMNS, ids)})
    assert min(id_aucs(leaky).values()) > 0.9
    assert len(outside_band(id_aucs(leaky))) == len(ID_COLUMNS)


def hotspot_book() -> tuple[dict[str, np.ndarray], dict[str, int], np.ndarray, np.ndarray]:
    """Two id prefixes over 20000 claims. Most fraud sits with 3 of 100 suppliers (the kind of
    column whose numbering can leak by chance), and every claim has its own claimant."""
    rng = np.random.default_rng(21)
    claims = 20_000
    fraud = rng.random(claims) < 0.1
    supplier = np.where(fraud & (rng.random(claims) < 0.8), rng.integers(0, 3, claims), -1)
    supplier = np.where(supplier < 0, rng.integers(3, 100, claims), supplier)
    entities = {"REP": supplier.astype(np.int64), "PER": np.arange(claims, dtype=np.int64)}
    train = np.arange(claims) < claims // 2
    return entities, {"REP": 100, "PER": claims}, fraud, train


def test_opaque_numbers_are_a_seeded_balanced_shuffle_per_prefix() -> None:
    entities, sizes, fraud, train = hotspot_book()
    first = opaque_numbers(7, entities, sizes, fraud, train)
    again = opaque_numbers(7, entities, sizes, fraud, train)
    other = opaque_numbers(8, entities, sizes, fraud, train)
    for prefix, size in sizes.items():
        assert sorted(first[prefix].tolist()) == list(range(1, size + 1))
        assert first[prefix].tolist() == again[prefix].tolist()
        assert first[prefix].tolist() != other[prefix].tolist()
        assert first[prefix].tolist() != list(range(1, size + 1))


def test_balancing_holds_a_hotspot_column_at_half_where_plain_shuffles_drift() -> None:
    """Plain shuffles of a column with 3 fraud hotspots often score far from 0.5, which is why the
    numbering is redrawn until it does not."""
    entities, sizes, fraud, train = hotspot_book()
    views = view_counts(entities["REP"], sizes["REP"], fraud, [np.ones_like(train), train])
    plain = [
        abs(entity_auc(np.random.default_rng(seed).permutation(100), views[0]) - 0.5)
        for seed in range(30)
    ]
    assert max(plain) > 0.05
    balanced = opaque_numbers(7, entities, sizes, fraud, train)["REP"]
    assert all(abs(entity_auc(balanced, counts) - 0.5) <= BALANCE_HALF_WIDTH for counts in views)


def test_entity_auc_matches_the_claim_level_auc_including_ties() -> None:
    entity = np.array([0, 0, 1, 1, 1, 2, 2, 3])
    fraud = np.array([True, False, True, True, False, False, False, True])
    numbers = np.array([30, 10, 40, 20])
    views = view_counts(entity, 4, fraud, [np.ones(8, dtype=np.bool_)])
    claim_scores = numbers[entity].astype(np.float64)
    assert entity_auc(numbers, views[0]) == pytest.approx(roc_auc_score(fraud, claim_scores))
    assert entity_auc(numbers, (np.zeros(4, dtype=np.int64), views[0][1])) == 0.5


def test_ident_maps_indices_through_the_shuffle_and_keeps_gaps() -> None:
    numbers = {"PER": np.array([3, 1, 2])}
    assert ident("PER", np.array([0, 2, -1, 0]), numbers) == [
        "PER-000003",
        "PER-000002",
        None,
        "PER-000003",
    ]


def test_ids_that_share_an_entity_still_match(frame: pl.DataFrame) -> None:
    rings = frame.filter(pl.col("truth_ring_id").is_not_null())
    shared = rings.group_by("truth_ring_id").agg(
        pl.col("phone_id").n_unique().alias("phones"), pl.len().alias("members")
    )
    fewer_phones = (shared["phones"] < shared["members"]).to_numpy()
    assert float(fewer_phones.mean()) > 0.6


def cue_rate(**changes: object) -> float:
    rng = np.random.default_rng(11)
    picks = rng.integers(0, 2**31 - 1, size=(CUE_DRAWS, SLOTS + 2))
    claim = facts(**changes)
    return sum(choose_cue(claim, row) is not None for row in picks) / CUE_DRAWS


def test_honest_cohorts_carry_cues_less_often_than_fraud_and_more_often_than_plain_honest() -> None:
    odd = prm.TRAPS.index("honest_but_odd")
    family = prm.TRAPS.index("guilt_by_association")
    plain, odd_rate = cue_rate(typology=-1), cue_rate(typology=-1, trap=odd)
    family_rate, fraud = cue_rate(typology=-1, trap=family), cue_rate(typology=0)
    assert abs(odd_rate - prm.CUE_PROB_HONEST_BY_TRAP["honest_but_odd"]) < 0.03
    assert abs(family_rate - prm.CUE_PROB_HONEST_BY_TRAP["guilt_by_association"]) < 0.03
    assert plain < family_rate < odd_rate < fraud
    assert fraud < 0.5


def test_honest_cues_fit_the_claim_type() -> None:
    rng = np.random.default_rng(12)
    picks = rng.integers(0, 2**31 - 1, size=(4000, SLOTS + 2))
    injury_only = {*CUES[1], *CUES[6]}
    repair_only = set(CUES[3])
    for kind, banned in (
        (THEFT, injury_only | repair_only),
        (WINDSCREEN, injury_only | repair_only),
        (OWN_DAMAGE, injury_only),
        (INJURY, repair_only),
    ):
        claim = facts(typology=-1, trap=prm.TRAPS.index("honest_but_odd"), claim_type=kind)
        cues = {choose_cue(claim, row) for row in picks} - {None}
        assert cues
        assert not cues & banned


def test_household_wording_is_shared_by_some_households_only() -> None:
    rng = np.random.default_rng(13)
    picks = rng.integers(0, 2**31 - 1, size=(66, SLOTS + 2))
    household = np.append(np.repeat(np.arange(10), 6), np.full(6, -1))
    out = share_household_wording(stream(1, "household"), picks, household)
    shared = 0
    for group in range(10):
        rows = out[household == group]
        same = (rows[:, :FAMILY_SLOTS] == rows[0, :FAMILY_SLOTS]).all()
        shared += int(same)
        if not same:
            assert (rows == picks[household == group]).all()
    assert 2 <= shared <= 8
    assert (out[:, FAMILY_SLOTS:] == picks[:, FAMILY_SLOTS:]).all()
    assert (out[household < 0] == picks[household < 0]).all()


def test_household_wording_without_households_changes_nothing() -> None:
    picks = np.arange(24, dtype=np.int64).reshape(3, 8)
    out = share_household_wording(stream(1, "none"), picks, np.full(3, -1))
    assert out.tolist() == picks.tolist()


def plan_of(claim_type: np.ndarray, drifted: bool) -> Plan:
    n = len(claim_type)
    zeros = np.zeros(n, dtype=np.int8)
    return Plan(
        days=np.zeros(n, dtype=np.int64),
        split=zeros,
        drifted=np.full(n, drifted),
        typology=np.full(n, -1, dtype=np.int8),
        trap=np.full(n, -1, dtype=np.int8),
        claim_type=claim_type.astype(np.int8),
        attendance=zeros,
        odd_traits=zeros,
    )


def test_drift_raises_every_non_tariff_amount_by_the_configured_multiplier() -> None:
    """The old mask looked at a tariff band that every claim type draws, so about 85 percent of
    repair, theft and windscreen claims escaped the drift."""
    n = 4000
    kinds = np.arange(n) % 4
    value, severity, injured = np.full(n, 9000.0), np.ones(n), np.ones(n, dtype=np.int64)
    results = {}
    for drifted in (False, True):
        results[drifted] = build_amounts(
            stream(5, "money"), plan_of(kinds, drifted), value, severity, injured
        )
    before, after, band = results[False][0], results[True][0], results[True][2]
    ratio = after / before
    tariff = (kinds == INJURY) & (band >= 0)
    assert tariff.any()
    assert (ratio[tariff] == 1.0).all()
    assert np.allclose(ratio[~tariff], prm.DRIFT_AMOUNT_MULTIPLIER, atol=1e-3)
    assert (~tariff & (kinds != INJURY)).sum() == 3 * n // 4
    assert band[kinds != INJURY].max() == -1


def test_unrecorded_attendance_takes_the_configured_share_outside_every_cohort() -> None:
    rng = stream(3, "unrecorded")
    n = 20_000
    typology = np.where(rng.random(n) < 0.04, 0, -1).astype(np.int8)
    claim_type = rng.choice([OWN_DAMAGE, INJURY], size=n).astype(np.int8)
    attendance = np.where((claim_type == INJURY) & (rng.random(n) < 0.75), 1, 0).astype(np.int8)
    trap = np.where(rng.random(n) < 0.05, 0, -1).astype(np.int8)
    new_trap, new_attendance = assign_unrecorded(rng, trap, typology, claim_type, attendance)
    honest_attended = (typology < 0) & (claim_type == INJURY) & (attendance == 1)
    moved = new_attendance != attendance
    assert moved.sum() == round(prm.UNRECORDED_ATTENDANCE_SHARE * honest_attended.sum())
    assert honest_attended[moved].all()
    assert (trap[moved] == -1).all()
    assert (new_trap[moved] == prm.TRAPS.index("honest_but_odd")).all()
    assert (new_trap[~moved] == trap[~moved]).all()
