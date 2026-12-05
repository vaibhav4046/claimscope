"""As-of graph and history features: what a claim shares with claims reported before it.

The frame is in as-of order, so "earlier" means "reported on or before, ties by claim id". The
model never sees a later claim, which is what a live system could know on the day. Retrospective
rings (rings.py) use the whole book instead and are not model inputs.
"""

from __future__ import annotations

import numpy as np
import polars as pl
from numpy.typing import NDArray
from rapidfuzz.distance import JaroWinkler

from claimscope.models.asof import (
    count_per_row,
    factorize,
    link_pairs,
    prior_counts,
    window_totals,
)
from claimscope.models.features_claim import TARIFF_EDGE_MAX, TARIFF_EDGE_MIN
from claimscope.models.shingle import similar_pairs

FloatArray = NDArray[np.float64]
IntArray = NDArray[np.int64]
Columns = dict[str, FloatArray]

STRONG_KINDS = ("phone", "email", "bank", "vehicle")
ENTITY_COLUMNS = {
    "phone": "phone_id",
    "email": "email_id",
    "bank": "bank_id",
    "vehicle": "vehicle_id",
    "address": "address_id",
    "claimant": "claimant_id",
    "repairer": "repairer_id",
    "solicitor": "solicitor_id",
}
SUPPLIER_WINDOW_DAYS = 180
REPEAT_WINDOW_DAYS = 730
INFLATED_RATIO = 1.5
# Pseudo-claims added to a supplier's window so that one odd claim out of one is not a 100% rate.
SUPPLIER_SHRINK = 3.0
NEAR_DUPLICATE_SIMILARITY = 0.6
NAME_SIMILARITY = 0.85
BIRTH_YEAR_GAP = 3


def entity_codes(frame: pl.DataFrame) -> dict[str, IntArray]:
    return {kind: factorize(frame[column]) for kind, column in ENTITY_COLUMNS.items()}


def sharing_columns(codes: dict[str, IntArray]) -> Columns:
    """Earlier claims sharing each kind of entity, and how many strong kinds are shared."""
    prior = {
        kind: prior_counts(codes[kind]).astype(np.float64) for kind in (*STRONG_KINDS, "address")
    }
    strong_kinds = sum((prior[kind] > 0).astype(np.float64) for kind in STRONG_KINDS)
    return {
        "phone_prior_claims": prior["phone"],
        "email_prior_claims": prior["email"],
        "bank_prior_claims": prior["bank"],
        "vehicle_prior_claims": prior["vehicle"],
        "address_prior_claims": prior["address"],
        "strong_link_kinds": np.asarray(strong_kinds, dtype=np.float64),
    }


def _name_parts(frame: pl.DataFrame) -> tuple[list[str], IntArray]:
    parts = frame.select(
        pl.col("claimant_name").str.splitn(" ", 2).struct.field("field_0").alias("forename"),
        pl.col("claimant_name").str.splitn(" ", 2).struct.field("field_1").alias("surname"),
    ).with_columns(pl.col("surname").fill_null(pl.col("forename")))
    return parts["forename"].to_list(), factorize(parts["surname"])


def _bank_phone_pairs(codes: dict[str, IntArray], size: int) -> tuple[IntArray, IntArray]:
    pairs = [link_pairs(codes["bank"]), link_pairs(codes["phone"])]
    keys = np.unique(np.concatenate([a * size + b for a, b in pairs]))
    return keys // size, keys % size


def identity_columns(frame: pl.DataFrame, codes: dict[str, IntArray]) -> Columns:
    """Earlier claims that share a bank account or phone with this claim, under a different
    claimant record that carries the same surname and a near-identical forename or a birth year
    within three years: one person using slightly different details."""
    size = frame.height
    earlier, later = _bank_phone_pairs(codes, size)
    forenames, surnames = _name_parts(frame)
    years = frame["claimant_dob_year"].fill_null(-1).to_numpy().astype(np.int64)
    different = codes["claimant"][earlier] != codes["claimant"][later]
    candidate = np.flatnonzero(different & (surnames[earlier] == surnames[later]))
    hits = []
    for pair in candidate:
        a, b = int(earlier[pair]), int(later[pair])
        close_year = years[a] > 0 and years[b] > 0 and abs(years[a] - years[b]) <= BIRTH_YEAR_GAP
        similar = JaroWinkler.normalized_similarity(forenames[a], forenames[b]) >= NAME_SIMILARITY
        if close_year or similar:
            hits.append(b)
    counts = count_per_row(np.array(hits, dtype=np.int64), size)
    return {"identity_variant_prior_count": counts}


def history_columns(codes: dict[str, IntArray], days: IntArray) -> Columns:
    counts, _ = window_totals(codes["claimant"], days, REPEAT_WINDOW_DAYS, np.zeros(len(days)))
    return {"claimant_prior_claims_730d": counts.astype(np.float64)}


def supplier_columns(
    codes: dict[str, IntArray], days: IntArray, ratio: FloatArray, tariff_excess: FloatArray
) -> tuple[Columns, Columns]:
    """Share of a repairer's recent claims that look inflated, and of a solicitor's recent claims
    that sit just above a tariff figure, over the previous 180 days and shrunk towards zero."""
    inflated = (ratio >= INFLATED_RATIO).astype(np.float64)
    edge = ((tariff_excess > TARIFF_EDGE_MIN) & (tariff_excess <= TARIFF_EDGE_MAX)).astype(
        np.float64
    )
    r_count, r_hits = window_totals(codes["repairer"], days, SUPPLIER_WINDOW_DAYS, inflated)
    s_count, s_hits = window_totals(codes["solicitor"], days, SUPPLIER_WINDOW_DAYS, edge)
    features = {
        "repairer_inflated_share_180d": np.round(r_hits / (r_count + SUPPLIER_SHRINK), 6),
        "solicitor_tariff_edge_share_180d": np.round(s_hits / (s_count + SUPPLIER_SHRINK), 6),
    }
    aux = {
        "repairer_claims_180d": r_count.astype(np.float64),
        "repairer_hits_180d": r_hits,
        "solicitor_claims_180d": s_count.astype(np.float64),
        "solicitor_hits_180d": s_hits,
    }
    return features, aux


def narrative_columns(signatures: NDArray[np.uint32], loss_days: IntArray) -> Columns:
    """Earlier narratives that retell the same story: how many reach 0.6 estimated similarity
    and the highest similarity found, among claims with loss dates within three days."""
    pairs = similar_pairs(signatures, loss_days)
    later, similarity = pairs[1], pairs[2]
    size = len(loss_days)
    duplicates = count_per_row(later, size, (similarity >= NEAR_DUPLICATE_SIMILARITY).astype(float))
    highest = np.zeros(size, dtype=np.float64)
    np.maximum.at(highest, later, similarity)
    return {"narrative_near_dup_count": duplicates, "narrative_max_similarity": highest}


def graph_columns(
    frame: pl.DataFrame, claim: Columns, signatures: NDArray[np.uint32]
) -> tuple[Columns, Columns]:
    """Graph and history features plus the auxiliary counts scenarios quote as evidence."""
    codes = entity_codes(frame)
    report_days = frame["reported_date"].cast(pl.Int32).to_numpy().astype(np.int64)
    loss_days = frame["loss_date"].cast(pl.Int32).to_numpy().astype(np.int64)
    suppliers, aux = supplier_columns(
        codes, report_days, claim["amount_over_benchmark"], claim["tariff_excess_ratio"]
    )
    features: Columns = {
        **sharing_columns(codes),
        **history_columns(codes, report_days),
        **identity_columns(frame, codes),
        **narrative_columns(signatures, loss_days),
        **suppliers,
    }
    return features, aux
