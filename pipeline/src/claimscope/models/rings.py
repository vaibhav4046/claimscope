"""Retrospective claim rings: connected groups of claims over the whole book.

Unlike the as-of graph features, this uses every claim, early or late, because an investigator
opening a ring wants the full picture. Rings are never a model input.

Claims join a ring through a shared phone, email, bank account or vehicle (strong links) or a
shared address (medium link). A shared repairer or solicitor is only weak support: it is listed
in the ring's graph but never joins two claims, because a busy garage links thousands of
strangers. A group needs at least two claimants, so one person's repeat claims are not a ring.
A group above MAX_RING_CLAIMS is split with Louvain community detection on the bipartite graph
of claims and shared entities, strong links weighing more than addresses.
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass

import networkx as nx
import numpy as np
import polars as pl
from numpy.typing import NDArray
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

from claimscope.models.asof import factorize
from claimscope.models.constants import SEED

IntArray = NDArray[np.int64]
FloatArray = NDArray[np.float64]

STRONG_KINDS = ("phone", "email", "bank", "vehicle")
MEDIUM_KINDS = ("address",)
WEAK_KINDS = ("repairer", "solicitor")
LINK_COLUMNS = {
    "phone": "phone_id",
    "email": "email_id",
    "bank": "bank_id",
    "vehicle": "vehicle_id",
    "address": "address_id",
    "repairer": "repairer_id",
    "solicitor": "solicitor_id",
    "claimant": "claimant_id",
}
KIND_WEIGHT = {"phone": 3.0, "email": 3.0, "bank": 3.0, "vehicle": 3.0, "address": 1.0}
MAX_RING_CLAIMS = 60
MIN_CLAIMANTS = 2


@dataclass(frozen=True)
class RingGroup:
    """Row indices (into the claims frame) of one retrospective group."""

    rows: IntArray


def chain_edges(codes: IntArray) -> tuple[IntArray, IntArray]:
    """Edges joining each row to the next row of the same code, so a group of k rows becomes a
    path and has the same connectivity as a clique at O(k) cost. Null codes (-1) join nothing."""
    rows = np.flatnonzero(codes >= 0)
    order = rows[np.argsort(codes[rows], kind="stable")]
    same = codes[order[1:]] == codes[order[:-1]]
    return order[:-1][same], order[1:][same]


def component_labels(frame: pl.DataFrame) -> IntArray:
    """Connected component of each claim over strong and medium links."""
    size = frame.height
    pairs = [
        chain_edges(factorize(frame[LINK_COLUMNS[kind]])) for kind in (*STRONG_KINDS, *MEDIUM_KINDS)
    ]
    left = np.concatenate([a for a, _ in pairs])
    right = np.concatenate([b for _, b in pairs])
    graph = coo_matrix((np.ones(len(left)), (left, right)), shape=(size, size))
    return np.asarray(connected_components(graph, directed=False)[1], dtype=np.int64)


def louvain_split(frame: pl.DataFrame, rows: IntArray) -> list[IntArray]:
    """Communities of one oversized group, as row arrays. Claims and the entities they share
    are the nodes of a bipartite graph, so a community is a set of claims tied together more
    densely than to the rest. An entity used by one claim ties nothing together and would only
    make every claim look self-contained, so it is left out; every claim of a connected group
    still shares at least one entity."""
    graph = nx.Graph()
    sub = frame[rows.tolist()]
    for kind, weight in KIND_WEIGHT.items():
        entities = sub[LINK_COLUMNS[kind]].to_list()
        uses = Counter(entity for entity in entities if entity is not None)
        for position, entity in enumerate(entities):
            if entity is not None and uses[entity] > 1:
                graph.add_edge(("claim", position), (kind, entity), weight=weight)
    found = nx.community.louvain_communities(graph, weight="weight", seed=SEED)
    parts = [
        np.array(sorted(pos for tag, pos in community if tag == "claim"), dtype=np.int64)
        for community in found
    ]
    return [rows[part] for part in parts if len(part) > 0]


def enough_claimants(frame: pl.DataFrame, rows: IntArray) -> bool:
    return frame["claimant_id"].gather(rows.tolist()).n_unique() >= MIN_CLAIMANTS


def find_groups(frame: pl.DataFrame) -> list[RingGroup]:
    """Every retrospective group with at least two claimants, oversized ones split. Groups are
    ordered by their first claim id so the result is stable."""
    labels = component_labels(frame)
    order = np.argsort(labels, kind="stable")
    cuts = np.flatnonzero(np.diff(labels[order])) + 1
    groups: list[IntArray] = [g for g in np.split(order, cuts) if len(g) >= MIN_CLAIMANTS]
    final: list[IntArray] = []
    for rows in groups:
        parts = louvain_split(frame, rows) if len(rows) > MAX_RING_CLAIMS else [rows]
        final.extend(part for part in parts if len(part) >= MIN_CLAIMANTS)
    kept = [np.sort(rows) for rows in final if enough_claimants(frame, rows)]
    kept.sort(key=lambda rows: int(rows[0]))
    return [RingGroup(rows) for rows in kept]


def _label(kind: str, row: dict[str, object], entity: str) -> str:
    """What a reviewer reads on a graph node: a name or address where the book has one."""
    return {
        "address": str(row["address_line"]),
        "claimant": str(row["claimant_name"]),
        "vehicle": str(row["vehicle_reg"]),
        "repairer": str(row["repairer_name"]),
        "solicitor": str(row["solicitor_name"]),
    }.get(kind, entity)


def shared_entities(sub: pl.DataFrame) -> dict[str, dict[str, tuple[str, list[str]]]]:
    """For each link kind, the entities that two or more claims of the group share, each with
    its label and the claim ids that use it."""
    rows = sub.to_dicts()
    found: dict[str, dict[str, tuple[str, list[str]]]] = {}
    for kind, column in LINK_COLUMNS.items():
        members: dict[str, tuple[str, list[str]]] = {}
        for row in rows:
            entity = row[column]
            if entity is not None:
                _, claims = members.setdefault(entity, (_label(kind, row, entity), []))
                claims.append(str(row["claim_id"]))
        shared = {e: v for e, v in members.items() if len(set(v[1])) >= 2}
        if shared:
            found[kind] = shared
    return found


def ring_json(
    frame: pl.DataFrame, group: RingGroup, ring_id: str, probability: FloatArray
) -> dict[str, object]:
    """One Ring of web/lib/contracts/rings.ts. `probability` is the calibrated probability of
    every claim in `frame`; the ring score is the chance that at least one member is fraud if
    members were independent (noisy-OR), so it grows with size and with any strong member."""
    sub = frame[group.rows.tolist()]
    claim_ids = [str(c) for c in sub["claim_id"].to_list()]
    shared = shared_entities(sub)
    nodes = [{"id": c, "kind": "claim", "label": c} for c in claim_ids]
    links: list[dict[str, str]] = []
    for kind, entities in shared.items():
        for entity, (label, claims) in entities.items():
            nodes.append({"id": entity, "kind": kind, "label": label})
            links.extend({"source": c, "target": entity, "kind": kind} for c in sorted(set(claims)))
    member_p = probability[group.rows]
    return {
        "id": ring_id,
        "claimIds": claim_ids,
        "size": len(claim_ids),
        "totalClaimed": round(float(sub["amount_claimed"].sum()), 2),
        "score": round(float(1.0 - np.prod(1.0 - member_p)), 6),
        "linkSummary": {kind: len(entities) for kind, entities in shared.items()},
        "weakLinksOnly": not any(kind in shared for kind in STRONG_KINDS),
        "nodes": nodes,
        "links": links,
        "truthFraudShare": round(float(sub["truth_is_fraud"].mean() or 0.0), 6),
    }
