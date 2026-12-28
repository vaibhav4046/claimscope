"""The feature groups partition the 45 features, and the ablation really removes each group."""

from __future__ import annotations

from collections import Counter

import numpy as np
import pytest

from claimscope.models.ablation import (
    COUNT_GROUP,
    GROUPS,
    ablation_row,
    ablation_rows,
    kept_columns,
    removed_features,
)
from claimscope.models.features import FEATURE_NAMES
from claimscope.models.scenarios import COUNT_FEATURE, FLAG_FEATURES
from claimscope.models.schema import GroupAblation
from claimscope.models.suite import ModelInputs
from claimscope.models.train import Splits

FEATURE_COUNT = len(FEATURE_NAMES)
SIGNAL_COLUMN = FEATURE_NAMES.index("amount_over_benchmark")


def test_the_groups_partition_the_feature_list() -> None:
    members = [name for names in GROUPS.values() for name in names]
    assert Counter(members) == Counter(FEATURE_NAMES)
    assert len(members) == len(set(members)) == FEATURE_COUNT


def test_every_scenario_flag_sits_with_one_group_and_the_count_stands_alone() -> None:
    for flag in FLAG_FEATURES:
        assert sum(flag in names for names in GROUPS.values()) == 1
    assert GROUPS[COUNT_GROUP] == (COUNT_FEATURE,)


def test_the_documented_groups_are_all_present() -> None:
    assert {"link and graph", "collision", "narrative and text"} <= set(GROUPS)
    assert {"amount and benchmark", "timing"} <= set(GROUPS)
    assert all(names for names in GROUPS.values())


def test_every_ablation_also_drops_the_flag_count() -> None:
    for group in GROUPS:
        dropped = removed_features(group)
        assert COUNT_FEATURE in dropped
        assert set(GROUPS[group]) <= set(dropped)
        kept = [FEATURE_NAMES[index] for index in kept_columns(group)]
        assert len(kept) + len(dropped) == FEATURE_COUNT
        assert not set(kept) & set(dropped)
    assert len(removed_features(COUNT_GROUP)) == 1


def toy_inputs() -> tuple[ModelInputs, Splits]:
    """Fraud is decided by one feature (amount over benchmark) plus noise, so removing the amount
    group must hurt and removing any other group must not."""
    rng = np.random.default_rng(5)
    rows = 6000
    x = rng.normal(size=(rows, FEATURE_COUNT))
    fraud = (2.5 * x[:, SIGNAL_COLUMN] + rng.normal(scale=0.8, size=rows)) > 2.4
    inputs = ModelInputs(x, fraud, np.zeros((rows, 13), dtype=np.bool_), np.zeros((rows, 13)))
    index = np.arange(rows, dtype=np.int64)
    return inputs, Splits(index[:3600], index[3600:4400], index[4400:], index[3600:4400])


@pytest.fixture(scope="module")
def rows() -> list[dict[str, object]]:
    inputs, splits = toy_inputs()
    return [dict(row) for row in ablation_rows(inputs, splits)]


def test_one_valid_row_per_group_in_order(rows: list[dict[str, object]]) -> None:
    assert [row["group"] for row in rows] == list(GROUPS)
    for row in rows:
        GroupAblation.model_validate(row)
        group = str(row["group"])
        assert row["featuresRemoved"] == len(removed_features(group))


def test_removing_the_group_that_holds_the_signal_hurts_and_others_do_not(
    rows: list[dict[str, object]],
) -> None:
    pr = {str(row["group"]): float(str(row["prAuc"])) for row in rows}
    assert pr["amount and benchmark"] < 0.5
    for group, value in pr.items():
        if group != "amount and benchmark":
            assert value > 0.8


def test_an_ablation_is_deterministic() -> None:
    inputs, splits = toy_inputs()
    assert ablation_row("timing", inputs, splits) == ablation_row("timing", inputs, splits)
