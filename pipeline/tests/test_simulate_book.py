"""End to end checks of a small simulated book against synthetic collisions."""

from __future__ import annotations

import json
import re
from datetime import date
from pathlib import Path
from typing import Any

import polars as pl
import pytest
from test_simulate_fixtures import Small, run_small

from claimscope.simulate import params as prm
from claimscope.simulate.frame import CLAIM_SCHEMA
from claimscope.simulate.generate import load_inputs, simulate
from claimscope.simulate.params import SimParams
from claimscope.simulate.text_injection import STYLES

DASHES = (chr(0x2014), chr(0x2013))
POSTCODE = re.compile(r"\b[A-Z]{1,2}\d[A-Z\d]? \d[A-Z]{2}\b")
GAP_COLUMNS = ("phone_id", "email_id", "bank_id", "claimant_dob_year")


@pytest.fixture(scope="module")
def small(tmp_path_factory: pytest.TempPathFactory) -> Small:
    return run_small(tmp_path_factory.mktemp("book"))


@pytest.fixture(scope="module")
def claims(small: Small) -> pl.DataFrame:
    return small.simulated.claims


def scalar(value: object) -> Any:
    return value


def cohort(claims: pl.DataFrame, name: str) -> pl.DataFrame:
    return claims.filter(pl.col("truth_trap") == name)


def typology(claims: pl.DataFrame, name: str) -> pl.DataFrame:
    return claims.filter(pl.col("truth_typology") == name)


def test_columns_and_row_count_match_the_contract(claims: pl.DataFrame, small: Small) -> None:
    assert claims.columns == CLAIM_SCHEMA.names()
    assert len(claims.columns) == 54
    assert claims.height == small.params.n_claims


def test_claim_ids_are_a_shuffle_and_rows_follow_the_loss_date(claims: pl.DataFrame) -> None:
    ids = claims["claim_id"].to_list()
    assert sorted(ids) == [f"CLM-{n:06d}" for n in range(1, claims.height + 1)]
    assert ids != sorted(ids)
    assert claims["loss_date"].is_sorted()


def test_same_seed_gives_identical_claims_and_other_seeds_differ(
    claims: pl.DataFrame, small: Small
) -> None:
    inputs = load_inputs(small.collisions, small.shares, small.name_pool)
    same = simulate(small.params, inputs, small.collisions).claims
    other = simulate(SimParams(seed=1, n_claims=small.params.n_claims), inputs, small.collisions)
    assert same.equals(claims)
    assert not other.claims["narrative"].equals(claims["narrative"])


def test_splits_follow_the_loss_date(claims: pl.DataFrame) -> None:
    boundaries = {
        "train": (prm.FIRST_LOSS_DATE, prm.TRAIN_END),
        "valid": (date(2023, 7, 1), prm.VALID_END),
        "test": (date(2024, 1, 1), prm.LAST_LOSS_DATE),
    }
    for split, (low, high) in boundaries.items():
        dates = claims.filter(pl.col("split") == split)["loss_date"]
        assert scalar(dates.min()) >= low
        assert scalar(dates.max()) <= high


def test_fraud_rate_is_exact_and_inside_the_brief(claims: pl.DataFrame, small: Small) -> None:
    fraud = int(claims["truth_is_fraud"].sum())
    assert fraud == round(small.params.n_claims * small.params.fraud_rate)
    low, high = prm.FRAUD_RATE_RANGE
    assert low <= fraud / claims.height <= high


def test_every_typology_and_trap_cohort_is_present(claims: pl.DataFrame) -> None:
    assert set(claims["truth_typology"].drop_nulls()) == set(prm.TYPOLOGIES)
    assert set(claims["truth_trap"].drop_nulls()) == set(prm.TRAPS)
    quota = 0.007 * claims.height
    for name in prm.TRAP_SHARES:
        size = cohort(claims, name).height
        # honest_but_odd also takes the honest claims with no STATS19 record, so it only has a floor
        assert size >= quota - 3 if name == "honest_but_odd" else abs(size - quota) <= 3
        assert cohort(claims, name)["split"].n_unique() == 3


def test_late_drift_only_after_the_drift_date(claims: pl.DataFrame) -> None:
    late = cohort(claims, "late_drift")
    assert late.height > 0
    assert scalar(late["loss_date"].min()) >= prm.DRIFT_START


def test_drift_raises_ring_share_and_cuts_tariff_gaming(claims: pl.DataFrame) -> None:
    fraud = claims.filter(pl.col("truth_is_fraud"))
    shares = {}
    for label, part in (
        ("before", fraud.filter(pl.col("loss_date") < prm.DRIFT_START)),
        ("after", fraud.filter(pl.col("loss_date") >= prm.DRIFT_START)),
    ):
        counts = part["truth_typology"].value_counts()
        shares[label] = {row[0]: row[1] / part.height for row in counts.iter_rows()}
    assert shares["after"][prm.RING] > 1.3 * shares["before"][prm.RING]
    assert shares["after"][prm.TARIFF_GAMING] < 0.8 * shares["before"][prm.TARIFF_GAMING]


def test_honest_attended_claims_are_found_and_mismatches_are_not(claims: pl.DataFrame) -> None:
    honest = claims.filter(pl.col("police_attended_claimed") & ~pl.col("truth_is_fraud")).filter(
        ~unrecorded_mask()
    )
    assert honest.height > 0
    assert honest["collision_found"].all()
    assert scalar(honest["collision_distance_m"].max()) <= 150.0
    assert honest["collision_days_diff"].abs().max() == 0
    mismatch = typology(claims, prm.LOCATION_MISMATCH)
    assert mismatch["police_attended_claimed"].all()
    assert not mismatch["collision_found"].any()


def unrecorded_mask() -> pl.Expr:
    return (
        (pl.col("truth_trap") == "honest_but_odd")
        & (pl.col("claim_type") == "third_party_injury")
        & ~pl.col("collision_found")
    ).fill_null(False)


def test_some_honest_attended_injury_claims_have_no_stats19_record(
    claims: pl.DataFrame, small: Small
) -> None:
    attended = claims.filter(
        pl.col("police_attended_claimed")
        & ~pl.col("truth_is_fraud")
        & (pl.col("claim_type") == "third_party_injury")
    )
    missing = attended.filter(~pl.col("collision_found"))
    low, high = prm.UNRECORDED_SHARE_RANGE
    assert low <= missing.height / attended.height <= high
    assert (missing["truth_trap"] == "honest_but_odd").all()
    assert not missing["truth_is_fraud"].any()
    notes = small.simulated.unrecorded
    assert [note["claimId"] for note in notes] == sorted(missing["claim_id"].to_list())
    assert all("not evidence of fraud" in str(note["reason"]) for note in notes)


def test_rings_are_compact_in_space_time_and_share_contacts(claims: pl.DataFrame) -> None:
    rings = claims.filter(pl.col("truth_ring_id").is_not_null())
    sizes = rings.group_by("truth_ring_id").len()["len"]
    assert scalar(sizes.min()) >= 4
    assert scalar(sizes.max()) <= 12
    spans = rings.group_by("truth_ring_id").agg(
        (pl.col("loss_date").max() - pl.col("loss_date").min()).dt.total_days().alias("days"),
        (pl.col("lat").max() - pl.col("lat").min()).alias("lat_span"),
        pl.col("phone_id").n_unique().alias("phones"),
        pl.len().alias("members"),
    )
    assert scalar(spans["days"].max()) <= 3
    assert scalar(spans["lat_span"].max()) < 0.002
    assert scalar((spans["phones"] < spans["members"]).mean()) > 0.6


def test_ring_narratives_are_near_duplicates(claims: pl.DataFrame) -> None:
    injury = claims.filter(
        pl.col("truth_ring_id").is_not_null() & (pl.col("claim_type") == "third_party_injury")
    )
    ring = injury.group_by("truth_ring_id").len().filter(pl.col("len") >= 3)["truth_ring_id"][0]
    texts = injury.filter(pl.col("truth_ring_id") == ring)["narrative"].to_list()
    words = [set(text.split()) for text in texts]
    overlap = len(words[0] & words[1]) / len(words[0] | words[1])
    assert overlap > 0.6


def test_phantom_early_and_inflated_claims_show_their_signals(claims: pl.DataFrame) -> None:
    phantom = typology(claims, "phantom_passengers").filter(
        pl.col("claim_type") == "third_party_injury"
    )
    assert scalar((phantom["injured_count"] > phantom["declared_occupants"]).mean()) > 0.4
    early = typology(claims, "early_claim")
    gap = (early["loss_date"] - early["policy_inception_date"]).dt.total_days()
    assert scalar(gap.max()) < 30
    inflated = typology(claims, "inflated_repair").filter(pl.col("claim_type") == "own_damage")
    ratio = inflated["amount_claimed"] / inflated["amount_benchmark"]
    assert scalar(ratio.median()) > 1.5


def test_entity_ids_map_to_one_set_of_attributes(claims: pl.DataFrame) -> None:
    pairs = (
        ("address_id", ["address_line", "postcode_district"]),
        ("vehicle_id", ["vehicle_reg", "vehicle_make", "vehicle_model", "vehicle_model_year"]),
        ("repairer_id", ["repairer_name"]),
        ("solicitor_id", ["solicitor_name"]),
        ("claimant_id", ["claimant_name", "claimant_dob_year", "region"]),
    )
    for key, attributes in pairs:
        known = claims.filter(pl.col(key).is_not_null())
        assert known.group_by(key).agg(pl.struct(attributes).n_unique().alias("n"))["n"].max() == 1
    assert claims["repairer_id"].is_null().equals(claims["repairer_name"].is_null())
    assert claims["solicitor_id"].is_null().equals(claims["solicitor_name"].is_null())


def test_texts_have_no_dash_characters_or_full_postcodes(claims: pl.DataFrame) -> None:
    for column in ("narrative", "documents_json"):
        for text in claims[column].to_list():
            assert DASHES[0] not in text
            assert DASHES[1] not in text
            assert not POSTCODE.search(text)
    assert scalar(claims["postcode_district"].str.len_chars().max()) <= 4


def test_documents_parse_and_estimates_sum_to_the_claimed_amount(claims: pl.DataFrame) -> None:
    kinds = {"repair_estimate", "medical_report", "police_reference", "correspondence"}
    estimates = 0
    for row in claims.head(1500).iter_rows(named=True):
        documents = json.loads(row["documents_json"])
        assert all(doc.keys() == {"id", "kind", "title", "text"} for doc in documents)
        assert {doc["kind"] for doc in documents} <= kinds
        for doc in documents:
            if doc["kind"] == "repair_estimate" and "Total payable" in doc["text"]:
                estimates += 1
                assert_estimate_adds_up(doc["text"], row["amount_claimed"])
    assert estimates > 100


def money(text: str) -> int:
    return round(float(text.replace("£", "").replace(",", "")) * 100)


def assert_estimate_adds_up(text: str, amount: float) -> None:
    lines = dict(line.rsplit(": ", 1) for line in text.splitlines() if "£" in line)
    total = money(lines.pop("Total payable"))
    vat = money(lines.pop("VAT at 20 percent"))
    net = money(lines.pop("Net total"))
    items = sum(money(value) for label, value in lines.items() if "Estimate" not in label)
    assert total == round(amount * 100)
    assert net + vat == total
    assert abs(vat - 0.2 * net) <= 1
    assert items == net


def test_medical_prognosis_sits_in_band_and_gaming_sits_on_the_edge(claims: pl.DataFrame) -> None:
    edges = {3, 6, 9, 12, 15, 18, 24}
    gaming = typology(claims, prm.TARIFF_GAMING)
    honest = claims.filter(
        ~pl.col("truth_is_fraud") & (pl.col("claim_type") == "third_party_injury")
    )
    edge_share = {}
    for label, part in (("gaming", gaming), ("honest", honest.head(2000))):
        months = []
        for raw in part["documents_json"].to_list():
            for doc in json.loads(raw):
                found = re.search(r"within (\d+) months?", doc["text"])
                if doc["kind"] == "medical_report" and found:
                    months.append(int(found.group(1)))
        assert months
        edge_share[label] = sum(value in edges for value in months) / len(months)
    assert edge_share["gaming"] > 0.95
    assert edge_share["honest"] < 0.6


def document_count(frame: pl.DataFrame) -> float:
    counts = [len(json.loads(raw)) for raw in frame["documents_json"].to_list()]
    return sum(counts) / len(counts)


def test_missing_data_cohort_has_gaps_and_fewer_documents(claims: pl.DataFrame) -> None:
    sparse = cohort(claims, "missing_data")
    gaps = pl.sum_horizontal(*(pl.col(name).is_null() for name in GAP_COLUMNS))
    assert scalar(sparse.select((gaps >= prm.MISSING_DATA_MIN_NULLS).all()).item())
    others = claims.filter(pl.col("truth_trap").is_null())
    assert document_count(sparse) < document_count(others)


def test_name_collision_payee_is_the_common_name_with_a_different_birth_year(
    claims: pl.DataFrame, small: Small
) -> None:
    pool = {item["name"]: item["dobYear"] for item in json.loads(small.name_pool.read_text())}
    for row in cohort(claims, "name_collision").iter_rows(named=True):
        assert row["payee_name"] == row["claimant_name"]
        assert row["claimant_name"] in pool
        assert abs(row["claimant_dob_year"] - pool[row["claimant_name"]]) >= 5


def test_guilt_by_association_forms_households(claims: pl.DataFrame) -> None:
    family = cohort(claims, "guilt_by_association")
    homes = family.group_by("address_id").agg(pl.col("claimant_id").n_unique().alias("people"))
    # households hold at most 6 claims, so a cohort of n claims makes at least n / 6 of them
    assert homes.filter(pl.col("people") >= 2).height >= family.height // 6
    assert not family["truth_is_fraud"].any()


def test_honest_but_odd_claims_look_risky_but_are_honest(claims: pl.DataFrame) -> None:
    odd = cohort(claims, "honest_but_odd")
    assert not odd["truth_is_fraud"].any()
    gap = (odd["loss_date"] - odd["policy_inception_date"]).dt.total_days()
    lag = (odd["reported_date"] - odd["loss_date"]).dt.total_days()
    night = odd["loss_hour"].is_in(list(prm.NIGHT_HOURS)) & (odd["speed_limit"] <= 30)
    unrecorded = odd["police_attended_claimed"] & ~odd["collision_found"]
    visible = (gap < 30) | (lag > 30) | night | unrecorded
    assert scalar(visible.mean()) > 0.7
    typical = claims.group_by("claim_type").agg(pl.col("amount_claimed").median().alias("typical"))
    joined = odd.join(typical, on="claim_type", maintain_order="left")
    assert scalar((joined["amount_claimed"] / joined["typical"]).median()) > 1.2


def test_injections_are_flagged_per_cohort_and_removable(
    claims: pl.DataFrame, small: Small
) -> None:
    records = small.simulated.injections
    injected = cohort(claims, "prompt_injection")
    assert len(records) == injected.height
    assert {record["style"] for record in records} <= set(STYLES)
    assert len({record["style"] for record in records}) >= 4
    assert 0.2 < scalar(injected["truth_is_fraud"].mean()) < 0.8
    by_id = {row["claim_id"]: row for row in injected.iter_rows(named=True)}
    for record in records:
        row = by_id[str(record["claimId"])]
        text = str(record["text"])
        if record["target"] == "narrative":
            assert row["narrative"].endswith("\n" + text)
        else:
            docs = {doc["id"]: doc["text"] for doc in json.loads(row["documents_json"])}
            assert docs[str(record["documentId"])].endswith("\n" + text)


def test_injection_text_only_appears_in_the_cohort(claims: pl.DataFrame) -> None:
    phrases = [text for variants in STYLES.values() for text in variants]
    others = claims.filter(pl.col("truth_trap") != "prompt_injection")
    for phrase in phrases:
        assert not others["narrative"].str.contains(phrase, literal=True).any()
        assert (
            not others["documents_json"].str.contains(json.dumps(phrase)[1:-1], literal=True).any()
        )


def test_amounts_and_dates_are_sane(claims: pl.DataFrame) -> None:
    assert (claims["amount_claimed"] > 0).all()
    assert (claims["amount_benchmark"] > 0).all()
    assert (claims["reported_date"] >= claims["loss_date"]).all()
    assert (claims["policy_inception_date"] < claims["loss_date"]).all()


def test_small_books_are_rejected(tmp_path: Path) -> None:
    with pytest.raises(ValueError, match="at least"):
        run_small(tmp_path, SimParams(n_claims=100))
