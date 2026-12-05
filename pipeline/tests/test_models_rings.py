"""Retrospective rings: which claims join, what is only weak support, and the ring score."""

from __future__ import annotations

from typing import Any

import numpy as np
import pytest
from models_fixtures import claim, claims_frame

from claimscope.models import rings
from claimscope.models.rings import (
    RingGroup,
    chain_edges,
    component_labels,
    find_groups,
    louvain_split,
    ring_json,
    shared_entities,
)


def frame_of(rows: list[dict[str, Any]]) -> Any:
    return claims_frame(rows)


def test_chain_edges_link_each_row_to_the_next_with_the_same_code() -> None:
    codes = np.array([0, 1, 0, -1, 0], dtype=np.int64)
    left, right = chain_edges(codes)
    assert sorted(zip(left.tolist(), right.tolist(), strict=True)) == [(0, 2), (2, 4)]
    empty_left, _ = chain_edges(np.array([-1, -1, 0], dtype=np.int64))
    assert empty_left.size == 0


def test_strong_and_medium_links_join_claims_but_weak_links_do_not() -> None:
    frame = frame_of(
        [
            claim(0, phone_id="TEL-A"),
            claim(1, phone_id="TEL-A"),
            claim(2, address_id="ADR-SHARED"),
            claim(3, address_id="ADR-SHARED"),
            claim(4, repairer_id="REP-1", solicitor_id="SOL-1"),
            claim(5, repairer_id="REP-1", solicitor_id="SOL-1"),
        ]
    )
    labels = component_labels(frame)
    assert labels[0] == labels[1]
    assert labels[2] == labels[3]
    assert labels[4] != labels[5]
    assert len({labels[0], labels[2], labels[4], labels[5]}) == 4


def test_a_chain_of_different_links_forms_one_component() -> None:
    frame = frame_of(
        [
            claim(0, phone_id="TEL-A", bank_id="ACC-X"),
            claim(1, phone_id="TEL-A", vehicle_id="VEH-Y"),
            claim(2, vehicle_id="VEH-Y", email_id="EML-Z"),
            claim(3, email_id="EML-Z"),
        ]
    )
    assert len(set(component_labels(frame).tolist())) == 1


def test_one_claimant_claiming_twice_is_not_a_ring() -> None:
    repeat = [claim(i, claimant_id="PER-REPEAT", phone_id="TEL-R") for i in range(3)]
    pair = [claim(3, phone_id="TEL-P"), claim(4, phone_id="TEL-P")]
    groups = find_groups(frame_of([*repeat, *pair]))
    assert [g.rows.tolist() for g in groups] == [[3, 4]]


def test_groups_are_ordered_by_first_claim_and_rows_are_sorted() -> None:
    rows = [
        claim(0, phone_id="TEL-B"),
        claim(1, phone_id="TEL-A"),
        claim(2, phone_id="TEL-B"),
        claim(3, phone_id="TEL-A"),
    ]
    groups = find_groups(frame_of(rows))
    assert [g.rows.tolist() for g in groups] == [[0, 2], [1, 3]]


def two_cliques() -> Any:
    rows = [claim(i, phone_id="TEL-LEFT") for i in range(5)]
    rows += [claim(i, phone_id="TEL-RIGHT") for i in range(5, 10)]
    rows[4] = {**rows[4], "address_id": "ADR-BRIDGE"}
    rows[5] = {**rows[5], "address_id": "ADR-BRIDGE"}
    return frame_of(rows)


def test_a_small_group_stays_whole() -> None:
    groups = find_groups(two_cliques())
    assert [g.rows.tolist() for g in groups] == [list(range(10))]


def test_an_oversized_group_is_split_along_its_weak_bridge(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(rings, "MAX_RING_CLAIMS", 6)
    frame = two_cliques()
    groups = find_groups(frame)
    assert [g.rows.tolist() for g in groups] == [[0, 1, 2, 3, 4], [5, 6, 7, 8, 9]]
    again = find_groups(frame)
    assert [g.rows.tolist() for g in again] == [g.rows.tolist() for g in groups]


def test_louvain_split_returns_row_indices_of_the_parent_frame() -> None:
    frame = two_cliques()
    parts = louvain_split(frame, np.arange(10, dtype=np.int64))
    assert sorted(sorted(p.tolist()) for p in parts) == [[0, 1, 2, 3, 4], [5, 6, 7, 8, 9]]


def test_shared_entities_lists_only_what_two_claims_share() -> None:
    sub = frame_of(
        [
            claim(0, phone_id="TEL-A", repairer_id="REP-1", repairer_name="Fast Fix"),
            claim(1, phone_id="TEL-A", repairer_id="REP-1", repairer_name="Fast Fix"),
        ]
    )
    shared = shared_entities(sub)
    assert set(shared) == {"phone", "repairer"}
    assert shared["phone"]["TEL-A"][1] == ["CLM-000001", "CLM-000002"]
    assert shared["repairer"]["REP-1"][0] == "Fast Fix"


def test_ring_json_for_a_strong_link_ring() -> None:
    frame = frame_of(
        [
            claim(0, phone_id="TEL-A", amount_claimed=1000.0, truth_is_fraud=True),
            claim(1, phone_id="TEL-A", amount_claimed=2500.5, truth_is_fraud=False),
        ]
    )
    group = RingGroup(np.array([0, 1], dtype=np.int64))
    ring = ring_json(frame, group, "RING-0001", np.array([0.5, 0.5]))
    assert ring["id"] == "RING-0001"
    assert ring["size"] == 2
    assert ring["totalClaimed"] == 3500.5
    assert ring["score"] == 0.75
    assert ring["weakLinksOnly"] is False
    assert ring["linkSummary"] == {"phone": 1}
    assert ring["truthFraudShare"] == 0.5
    links = ring["links"]
    assert isinstance(links, list)
    assert {(link["source"], link["target"], link["kind"]) for link in links} == {
        ("CLM-000001", "TEL-A", "phone"),
        ("CLM-000002", "TEL-A", "phone"),
    }


def test_a_ring_held_together_only_by_a_supplier_is_flagged_weak() -> None:
    frame = frame_of(
        [
            claim(i, repairer_id="REP-1", repairer_name="Fast Fix", solicitor_id=None)
            for i in range(2)
        ]
    )
    ring = ring_json(frame, RingGroup(np.array([0, 1], dtype=np.int64)), "RING-0002", np.zeros(2))
    assert ring["weakLinksOnly"] is True
    assert ring["linkSummary"] == {"repairer": 1}
    assert ring["score"] == 0.0


def test_address_links_count_as_a_medium_not_a_weak_link() -> None:
    frame = frame_of(
        [claim(i, address_id="ADR-SHARED", address_line="1 High Street, Leeds") for i in range(2)]
    )
    ring = ring_json(frame, RingGroup(np.array([0, 1], dtype=np.int64)), "RING-0003", np.zeros(2))
    assert ring["linkSummary"] == {"address": 1}
    assert ring["weakLinksOnly"] is True
    nodes = ring["nodes"]
    assert isinstance(nodes, list)
    assert {n["label"] for n in nodes if n["kind"] == "address"} == {"1 High Street, Leeds"}


def test_ring_score_grows_with_members_and_with_a_strong_member() -> None:
    frame = frame_of([claim(i, phone_id="TEL-A") for i in range(3)])
    group = RingGroup(np.arange(3, dtype=np.int64))
    weak = ring_json(frame, group, "RING-0004", np.array([0.1, 0.1, 0.1]))["score"]
    strong = ring_json(frame, group, "RING-0004", np.array([0.1, 0.1, 0.9]))["score"]
    assert isinstance(weak, float)
    assert isinstance(strong, float)
    assert weak == pytest.approx(1 - 0.9**3, abs=1e-6)
    assert strong > weak
