"""Case sampling: strata, inclusion weights, shipped rings and the trap minimums."""

from __future__ import annotations

from typing import Any

import numpy as np
import polars as pl
import pytest
from models_fixtures import claim, claims_frame

from claimscope.models.constants import SPLITS, TRAPS, TYPOLOGIES
from claimscope.models.rings import RingGroup, find_groups
from claimscope.models.sampling import (
    MIN_HOUSEHOLDS,
    RING_CLAIMS,
    TRAP_MINIMUMS,
    check_minimums,
    default_targets,
    draw_sample,
    groups_of,
    select_rings,
    stable_key,
    stratum_labels,
)


def strings(*values: str) -> Any:
    return np.array(values, dtype=str)


def test_stable_key_depends_only_on_the_claim_id() -> None:
    assert stable_key("CLM-000001") == stable_key("CLM-000001")
    assert stable_key("CLM-000001") != stable_key("CLM-000002")
    assert 0 <= stable_key("CLM-000001") < 2**64


def test_stratum_priority_is_trap_then_typology_then_risk_band() -> None:
    split = strings("test", "test", "valid", "train", "test")
    trap = strings("missing_data", "", "", "", "")
    typology = strings("early_claim", "early_claim", "", "", "")
    band = strings("low", "low", "critical", "medium", "high")
    labels = stratum_labels(split, trap, typology, band)
    assert labels.tolist() == [
        "test:missing_data",
        "test:early_claim",
        "valid:honest_high",
        "train:honest_medium",
        "test:honest_high",
    ]


def test_every_possible_stratum_has_a_target() -> None:
    targets = default_targets()
    groups = [*TYPOLOGIES, *TRAPS, "honest_low", "honest_medium", "honest_high"]
    assert {f"{s}:{g}" for s in SPLITS for g in groups} <= set(targets)
    assert all(size >= 1 for size in targets.values())
    scaled = default_targets(0.5)
    assert scaled["test:honest_low"] == round(targets["test:honest_low"] * 0.5)
    assert min(default_targets(0.001).values()) == 1


def test_weights_in_each_stratum_add_up_to_its_size() -> None:
    strata = np.array(["a"] * 100 + ["b"] * 30 + ["c"] * 5, dtype=str)
    sample = draw_sample(strata, np.zeros(135, dtype=bool), {"a": 10, "b": 10, "c": 10})
    kept = strata[sample.rows]
    for key, size in (("a", 100), ("b", 30), ("c", 5)):
        assert sample.weight[kept == key].sum() == pytest.approx(size)
    assert (kept == "c").sum() == 5
    assert sample.weight[kept == "c"].tolist() == [1.0] * 5
    assert sample.weight[kept == "a"].tolist() == [10.0] * 10
    assert len(sample) == 25


def test_certainty_rows_ship_with_weight_one_and_leave_their_stratum_smaller() -> None:
    strata = np.array(["a"] * 50, dtype=str)
    certainty = np.zeros(50, dtype=bool)
    certainty[:10] = True
    sample = draw_sample(strata, certainty, {"a": 8})
    assert set(range(10)) <= set(sample.rows.tolist())
    assert sample.weight[sample.rows < 10].tolist() == [1.0] * 10
    others = sample.rows >= 10
    assert others.sum() == 8
    assert sample.weight[others].sum() == pytest.approx(40.0)
    assert sample.weight.sum() == pytest.approx(50.0)


def test_the_sample_is_deterministic_sorted_and_without_repeats() -> None:
    strata = np.array(["a", "b"] * 200, dtype=str)
    certainty = np.zeros(400, dtype=bool)
    first = draw_sample(strata, certainty, {"a": 20, "b": 30})
    second = draw_sample(strata, certainty, {"a": 20, "b": 30})
    assert first.rows.tolist() == second.rows.tolist()
    assert first.rows.tolist() == sorted(set(first.rows.tolist()))
    assert (first.weight == second.weight).all()


def test_a_stratum_without_a_target_is_a_design_error() -> None:
    with pytest.raises(ValueError, match="stratum b has claims but no sample size"):
        draw_sample(strings("a", "b"), np.zeros(2, dtype=bool), {"a": 1})


def cohort(trap: str, count: int, households: int) -> tuple[list[str], list[str]]:
    return [trap] * count, [f"ADR-{trap}-{i % households}" for i in range(count)]


def test_minimums_pass_when_every_cohort_is_big_enough() -> None:
    traps: list[str] = []
    addresses: list[str] = []
    for name, minimum in TRAP_MINIMUMS.items():
        t, a = cohort(name, minimum, MIN_HOUSEHOLDS)
        traps += t
        addresses += a
    rows = np.arange(len(traps), dtype=np.int64)
    check_minimums(np.array(traps, dtype=str), np.array(addresses, dtype=str), rows)


def test_minimums_name_every_shortfall() -> None:
    traps = np.array(["prompt_injection"] * 5 + ["guilt_by_association"] * 70, dtype=str)
    addresses = np.array(["ADR-X"] * 5 + ["ADR-G"] * 70, dtype=str)
    with pytest.raises(ValueError, match="needs 80") as error:
        check_minimums(traps, addresses, np.arange(75, dtype=np.int64))
    message = str(error.value)
    assert "prompt_injection has 5, needs 80" in message
    assert "honest_but_odd has 0, needs 100" in message
    assert "guilt_by_association spans 1 households, needs 12" in message
    assert "guilt_by_association has" not in message


def test_minimums_count_only_the_sampled_rows() -> None:
    traps = np.array(["prompt_injection"] * 200, dtype=str)
    addresses = np.array(["ADR"] * 200, dtype=str)
    with pytest.raises(ValueError, match="prompt_injection has 10, needs 80"):
        check_minimums(traps, addresses, np.arange(10, dtype=np.int64))


def group(start: int, size: int) -> RingGroup:
    return RingGroup(np.arange(start, start + size, dtype=np.int64))


def test_select_rings_ships_only_groups_of_test_claims() -> None:
    rows = [claim(i, split="test") for i in range(8)]
    rows[6] = {**rows[6], "split": "valid"}
    frame = claims_frame(rows)
    chosen = select_rings(frame, [group(0, 2), group(2, 2), group(4, 2), group(6, 2)])
    assert [int(g.rows[0]) for g in chosen] == [0, 2, 4]


def test_select_rings_caps_the_claims_it_ships() -> None:
    count = RING_CLAIMS + 20
    frame = claims_frame([claim(i, split="test") for i in range(count)])
    groups = [group(i, 2) for i in range(0, count, 2)]
    chosen = select_rings(frame, groups)
    assert sum(len(g.rows) for g in chosen) == RING_CLAIMS
    again = select_rings(frame, groups)
    assert [g.rows.tolist() for g in again] == [g.rows.tolist() for g in chosen]


def test_groups_of_lists_each_group_with_a_shipped_claim_in_full() -> None:
    found = groups_of([group(0, 2), group(2, 3), group(5, 2)], np.array([3, 9], dtype=np.int64))
    assert [g.rows.tolist() for g in found] == [[2, 3, 4]]


def test_ring_membership_does_not_change_when_the_truth_is_shuffled_or_dropped() -> None:
    rows = [claim(i, split="test", phone_id=f"PH-{i // 2}") for i in range(600)]
    for i in range(0, 120, 2):
        rows[i] = {**rows[i], "truth_is_fraud": True, "truth_typology": "crash_for_cash_ring"}
    for i in range(120, 140, 2):
        rows[i] = {**rows[i], "truth_trap": "guilt_by_association"}
    frame = claims_frame(rows)
    truth = [c for c in frame.columns if c.startswith("truth_")]

    def membership(claims: pl.DataFrame) -> list[list[int]]:
        groups = find_groups(claims)
        listed = [*select_rings(claims, groups), *groups_of(groups, np.array([7, 130, 599]))]
        return [g.rows.tolist() for g in listed]

    shuffled = frame.with_columns(pl.col(c).shuffle(seed=1) for c in truth)
    expected = membership(frame)
    assert expected
    assert membership(shuffled) == expected
    assert membership(frame.drop(truth)) == expected
