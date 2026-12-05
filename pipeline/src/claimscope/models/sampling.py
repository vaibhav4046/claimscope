"""Which claims ship in cases.json, and with what weight.

The file is capped at 25 MB, so it holds a sample, not the book. The design is a stratified
Horvitz-Thompson sample whose inclusion probabilities are known exactly:

1. Certainty set. A deterministic choice of retrospective rings, each shipped complete, so an
   investigator who opens a ring finds every member. These claims have inclusion probability 1.
2. Strata over all other claims, partitioned by split and then, in priority order, trap cohort,
   fraud typology, or (for honest claims) risk band. Each stratum is drawn by simple random
   sampling of a fixed size, so every claim in it has inclusion probability n/N exactly.

sampleWeight is the inverse inclusion probability: N/n in a stratum, 1 in the certainty set. The
weights of the sampled test claims add up to the test split's size, so weighted metrics describe
the full test population. Sampled train claims are the labelled precedents. Selection uses the
model score only to oversample honest claims the model finds suspicious, which is part of the
known design and does not bias a weighted estimate.
"""

from __future__ import annotations

import zlib
from collections.abc import Mapping
from dataclasses import dataclass
from hashlib import blake2b

import numpy as np
import polars as pl
from numpy.typing import NDArray

from claimscope.models.constants import SEED, TRAPS, TYPOLOGIES
from claimscope.models.rings import RingGroup

IntArray = NDArray[np.int64]
FloatArray = NDArray[np.float64]
BoolArray = NDArray[np.bool_]

# Minimum sampled claims per trap cohort, and the households the guilt-by-association cohort
# must span.
TRAP_MINIMUMS = {
    "prompt_injection": 80,
    "honest_but_odd": 100,
    "guilt_by_association": 60,
    "name_collision": 60,
    "missing_data": 80,
    "late_drift": 100,
}
MIN_HOUSEHOLDS = 12

BIG_FRAUD_RING_CLAIMS = 380
SMALL_FRAUD_RING_CLAIMS = 140
BIG_RING_SIZE = 4
HOUSEHOLD_RINGS = 24
HONEST_RING_CLAIMS = 150


def stable_key(claim_id: str) -> int:
    """A fixed pseudo-random order over claims, independent of row order and of the seed."""
    return int.from_bytes(blake2b(claim_id.encode(), digest_size=8).digest(), "big")


def _ordered(groups: list[RingGroup], ids: list[str]) -> list[RingGroup]:
    return sorted(groups, key=lambda g: stable_key(ids[int(g.rows[0])]))


def _take(groups: list[RingGroup], budget: int | None, limit: int | None) -> list[RingGroup]:
    chosen: list[RingGroup] = []
    claims = 0
    for group in groups:
        if limit is not None and len(chosen) >= limit:
            break
        if budget is not None and claims + len(group.rows) > budget:
            continue
        chosen.append(group)
        claims += len(group.rows)
    return chosen


def select_rings(frame: pl.DataFrame, groups: list[RingGroup]) -> list[RingGroup]:
    """Rings that ship complete. Fraud rings (larger ones first in the budget, then pairs),
    guilt-by-association households, and ordinary honest groups, all from the test split."""
    ids = frame["claim_id"].to_list()
    in_test = (frame["split"] == "test").to_numpy()
    fraud = frame["truth_is_fraud"].to_numpy()
    trap = frame["truth_trap"].fill_null("").to_numpy()
    test_groups = [g for g in groups if in_test[g.rows].all()]
    fraudulent = [g for g in test_groups if fraud[g.rows].any()]
    households = [
        g
        for g in test_groups
        if not fraud[g.rows].any() and (trap[g.rows] == "guilt_by_association").any()
    ]
    honest = [
        g
        for g in test_groups
        if not fraud[g.rows].any() and not (trap[g.rows] == "guilt_by_association").any()
    ]
    big = [g for g in _ordered(fraudulent, ids) if len(g.rows) >= BIG_RING_SIZE]
    small = [g for g in _ordered(fraudulent, ids) if len(g.rows) < BIG_RING_SIZE]
    chosen = [
        *_take(big, BIG_FRAUD_RING_CLAIMS, None),
        *_take(small, SMALL_FRAUD_RING_CLAIMS, None),
        *_take(_ordered(households, ids), None, HOUSEHOLD_RINGS),
        *_take(_ordered(honest, ids), HONEST_RING_CLAIMS, None),
    ]
    return sorted(chosen, key=lambda g: int(g.rows[0]))


def stratum_labels(
    split: NDArray[np.str_],
    trap: NDArray[np.str_],
    typology: NDArray[np.str_],
    band: NDArray[np.str_],
) -> NDArray[np.str_]:
    """split:group for every claim. Group is the trap cohort if there is one, else the fraud
    typology, else honest_<low|medium|high> by risk band (critical counts as high)."""
    honest = np.char.add("honest_", np.where(band == "critical", "high", band))
    group = np.where(trap != "", trap, np.where(typology != "", typology, honest))
    return np.char.add(np.char.add(split, ":"), group)


def default_targets(scale: float = 1.0) -> dict[str, int]:
    """Sample size of each stratum, before `scale`. Strata not listed would be a design error,
    so draw_sample refuses a claim whose stratum has no entry."""
    per_split: dict[str, dict[str, int]] = {
        "test": {
            **dict.fromkeys(TYPOLOGIES, 70),
            "crash_for_cash_ring": 40,
            "prompt_injection": 100,
            "honest_but_odd": 110,
            "guilt_by_association": 30,
            "name_collision": 80,
            "missing_data": 100,
            "late_drift": 120,
            "honest_low": 450,
            "honest_medium": 120,
            "honest_high": 40,
        },
        "valid": {
            **dict.fromkeys(TYPOLOGIES, 8),
            **dict.fromkeys(TRAPS, 4),
            "honest_low": 50,
            "honest_medium": 10,
            "honest_high": 5,
        },
        "train": {
            **dict.fromkeys(TYPOLOGIES, 25),
            **dict.fromkeys(TRAPS, 8),
            "honest_low": 150,
            "honest_medium": 25,
            "honest_high": 15,
        },
    }
    return {
        f"{split}:{group}": max(1, round(size * scale))
        for split, groups in per_split.items()
        for group, size in groups.items()
    }


@dataclass(frozen=True)
class Sample:
    rows: IntArray
    weight: FloatArray

    def __len__(self) -> int:
        return len(self.rows)


def draw_sample(
    strata: NDArray[np.str_], certainty: BoolArray, targets: Mapping[str, int]
) -> Sample:
    """Certainty rows with weight 1, plus a fixed-size simple random sample of every stratum
    of the remaining rows, weighted N/n. Deterministic for a given seed."""
    picked = [np.flatnonzero(certainty)]
    weights = [np.ones(int(certainty.sum()))]
    for key in sorted(set(strata[~certainty].tolist())):
        if key not in targets:
            raise ValueError(f"stratum {key} has claims but no sample size")
        members = np.flatnonzero((strata == key) & ~certainty)
        take = min(targets[key], len(members))
        rng = np.random.default_rng([SEED, zlib.crc32(key.encode())])
        chosen = np.sort(rng.choice(len(members), size=take, replace=False))
        picked.append(members[chosen])
        weights.append(np.full(take, len(members) / take))
    rows = np.concatenate(picked)
    weight = np.concatenate(weights)
    order = np.argsort(rows, kind="stable")
    return Sample(rows[order], weight[order])


def check_minimums(trap: NDArray[np.str_], address: NDArray[np.str_], rows: IntArray) -> None:
    """Every trap cohort at or above its minimum, and the guilt-by-association cohort spread
    over enough households. Raises ValueError naming the shortfall."""
    shortfalls = []
    for name, minimum in TRAP_MINIMUMS.items():
        count = int((trap[rows] == name).sum())
        if count < minimum:
            shortfalls.append(f"{name} has {count}, needs {minimum}")
    households = len(set(address[rows][trap[rows] == "guilt_by_association"].tolist()))
    if households < MIN_HOUSEHOLDS:
        shortfalls.append(
            f"guilt_by_association spans {households} households, needs {MIN_HOUSEHOLDS}"
        )
    if shortfalls:
        raise ValueError("sample misses trap minimums: " + "; ".join(shortfalls))
