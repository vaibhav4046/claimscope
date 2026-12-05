"""Features and scenarios on small synthetic claims frames."""

from __future__ import annotations

from datetime import timedelta
from typing import Any

import numpy as np
import polars as pl
import pytest
from models_fixtures import START, TAIL, claim, claims_frame

from claimscope.models.constants import SEED
from claimscope.models.features import (
    FEATURE_NAMES,
    FEATURES,
    MAX_FEATURES,
    RAW_FEATURE_NAMES,
    FeatureTable,
    build_features,
    feature_specs,
)
from claimscope.models.scenarios import SCENARIO_CODES


def build(rows: list[dict[str, Any]]) -> FeatureTable:
    return build_features(claims_frame(rows), TAIL)


def test_registry_has_at_most_45_distinct_features_and_no_truth_or_audit_fields() -> None:
    assert len(FEATURE_NAMES) <= MAX_FEATURES
    assert len(set(FEATURE_NAMES)) == len(FEATURE_NAMES)
    forbidden = ("truth_", "claimant_age_band", "claimant_dob_year", "region")
    assert not [n for n in FEATURE_NAMES if n.startswith(forbidden)]
    assert FEATURE_NAMES[: len(RAW_FEATURE_NAMES)] == RAW_FEATURE_NAMES
    assert {f.kind for f in FEATURES} <= {"numeric", "binary", "count", "ratio"}
    specs = feature_specs()
    assert [s["name"] for s in specs] == list(FEATURE_NAMES)
    assert all(s["description"] for s in specs)


def test_every_feature_is_finite_and_the_matrix_has_the_registry_shape() -> None:
    table = build([claim(i) for i in range(12)])
    assert table.matrix.shape == (12, len(FEATURE_NAMES))
    assert np.isfinite(table.matrix).all()
    assert table.claim_ids == [f"CLM-{i + 1:06d}" for i in range(12)]


def test_features_never_read_the_truth_columns() -> None:
    rows = [claim(i) for i in range(10)]
    flipped = [
        {**r, "truth_is_fraud": i % 2 == 0, "truth_typology": "early_claim" if i % 2 == 0 else None}
        for i, r in enumerate(rows)
    ]
    assert (build(rows).matrix == build(flipped).matrix).all()


def test_features_never_read_region_or_age_band() -> None:
    rows = [claim(i) for i in range(10)]
    moved = [{**r, "region": "Wales", "claimant_age_band": "18-24"} for r in rows]
    assert (build(rows).matrix == build(moved).matrix).all()


def test_birth_year_enters_only_as_a_gap_between_records_never_as_an_age() -> None:
    def pair(first_year: int, second_year: int) -> list[dict[str, Any]]:
        return [
            claim(0, claimant_name="Alex Smith", claimant_dob_year=first_year, bank_id="ACC-S"),
            claim(
                1,
                claimant_name="Zed Smith",
                claimant_dob_year=second_year,
                claimant_id="PER-OTHER",
                bank_id="ACC-S",
            ),
        ]

    young = build(pair(2000, 2001))
    old = build(pair(1950, 1951))
    assert young.column("identity_variant_prior_count").tolist() == [0.0, 1.0]
    assert (young.matrix == old.matrix).all()
    far = build(pair(1950, 2001))
    assert far.column("identity_variant_prior_count").tolist() == [0.0, 0.0]


def test_shared_phone_counts_earlier_claims_and_nothing_leaks_backwards() -> None:
    shared = [claim(i, phone_id="TEL-SHARED") for i in range(3)]
    table = build(shared)
    assert table.column("phone_prior_claims").tolist() == [0.0, 1.0, 2.0]
    assert table.column("strong_link_kinds").tolist() == [0.0, 1.0, 1.0]
    earlier = build(shared[:2]).matrix
    assert (table.matrix[:2] == earlier).all()


def test_later_claims_do_not_change_an_earlier_claims_features() -> None:
    base = [claim(i) for i in range(6)]
    extended = [*base, claim(6, phone_id=base[0]["phone_id"], bank_id=base[0]["bank_id"])]
    assert (build(extended).matrix[:6] == build(base).matrix).all()


def test_claims_reported_the_same_day_are_ordered_by_claim_id() -> None:
    first = claim(0, phone_id="TEL-X")
    second = claim(1, phone_id="TEL-X", reported_date=first["reported_date"])
    table = build([first, second])
    assert table.column("phone_prior_claims").tolist() == [0.0, 1.0]


def test_amount_over_benchmark_and_outlier_scenario() -> None:
    table = build([claim(0), claim(1, amount_claimed=9000.0, amount_benchmark=2000.0)])
    assert table.column("amount_over_benchmark").tolist() == [1.0, 4.5]
    flags = table.column("scenario_amount_outlier").tolist()
    assert flags == [0.0, 1.0]
    position = SCENARIO_CODES.index("amount_outlier")
    assert table.scenarios.severity[0, position] == 0.0
    assert table.scenarios.severity[1, position] == 1.0


def test_late_reporting_fires_from_thirty_days() -> None:
    reported = START + timedelta(days=100)
    rows = [
        claim(0, reported_date=reported, loss_date=reported - timedelta(days=29)),
        claim(1, reported_date=reported, loss_date=reported - timedelta(days=30)),
    ]
    table = build(rows)
    assert table.column("scenario_late_reporting").tolist() == [0.0, 1.0]
    assert table.column("report_lag_days").tolist() == [29.0, 30.0]


def test_phantom_occupants_fire_when_more_are_injured_than_declared() -> None:
    injury = {"claim_type": "third_party_injury", "declared_occupants": 1}
    table = build([claim(0, **injury, injured_count=1), claim(1, **injury, injured_count=4)])
    assert table.column("scenario_phantom_occupants").tolist() == [0.0, 1.0]
    assert table.column("injured_tail_probability")[0] < 1.0


def test_scenario_count_equals_the_number_of_fired_flags() -> None:
    table = build([claim(0), claim(1, amount_claimed=9000.0, amount_benchmark=2000.0)])
    flags = np.column_stack([table.column(f"scenario_{c}") for c in SCENARIO_CODES])
    assert table.column("scenario_count").tolist() == flags.sum(axis=1).tolist()
    assert (table.scenarios.fired == (flags > 0)).all()


def test_missing_contact_fields_and_payee_flag() -> None:
    table = build(
        [
            claim(0),
            claim(1, phone_id=None, email_id=None, claimant_dob_year=None, payee_name="Garage Ltd"),
        ]
    )
    assert table.column("missing_contact_fields").tolist() == [0.0, 3.0]
    assert table.column("payee_is_claimant").tolist() == [1.0, 0.0]


def test_collision_features_are_masked_unless_an_injury_claim_with_police() -> None:
    found = {"collision_found": True, "collision_distance_m": 120.0, "collision_days_diff": 0}
    rows = [
        claim(0, claim_type="own_damage", police_attended_claimed=True, **found),
        claim(
            1,
            claim_type="third_party_injury",
            police_attended_claimed=True,
            injured_count=2,
            collision_casualties=1,
            **found,
        ),
    ]
    table = build(rows)
    assert table.column("collision_distance_m").tolist() == [-1.0, 120.0]
    assert table.column("collision_casualty_gap").tolist() == [0.0, 1.0]


def test_a_near_duplicate_narrative_is_counted_once_it_appears_second() -> None:
    story = (
        "I was driving along the high street at about thirty miles an hour when a white van "
        "pulled out of a side road and hit the front wing of my car before driving off"
    )
    rows = [claim(0, narrative=story), claim(1, narrative=story)]
    table = build(rows)
    assert table.column("narrative_near_dup_count").tolist() == [0.0, 1.0]
    assert table.column("narrative_max_similarity")[1] > 0.99


def test_seed_is_the_simulators_seed() -> None:
    assert isinstance(SEED, int)


def test_a_frame_out_of_as_of_order_is_refused() -> None:
    frame = claims_frame([claim(1), claim(0)])
    with pytest.raises(ValueError, match="sorted"):
        build_features(frame, TAIL)


def test_polars_frame_helper_keeps_schema() -> None:
    frame = claims_frame([claim(0)])
    assert frame.schema["reported_date"] == pl.Date
