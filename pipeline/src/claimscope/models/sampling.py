"""Which claims ship in cases.json, and with what weight.

The file is capped at 25 MB, so it holds a sample, not the book. The design is a stratified
Horvitz-Thompson sample whose inclusion probabilities are known exactly:

1. Certainty set. Whole retrospective rings of test claims, taken in a fixed pseudo-random
   order up to RING_CLAIMS claims, so an investigator who opens one finds every member's case.
   These claims have inclusion probability 1. The choice reads no truth_* column.
2. Strata over all other claims, partitioned by split and then, in priority order, trap cohort,
   fraud typology, or (for honest claims) risk band. Each stratum is drawn by simple random
   sampling of a fixed size, so every claim in it has inclusion probability n/N exactly.

Ring membership comes from the ring finder alone (rings.py). The demo lists every ring that has a
sampled claim, with all its members, so some members of a ring outside the certainty set have no
case of their own.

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

RING_CLAIMS = 660


def stable_key(claim_id: str) -> int:
    """A fixed pseudo-random order over claims, independent of row order and of the seed."""
    return int.from_bytes(blake2b(claim_id.encode(), digest_size=8).digest(), "big")


def _ordered(groups: list[RingGroup], ids: list[str]) -> list[RingGroup]:
    return sorted(groups, key=lambda g: stable_key(ids[int(g.rows[0])]))


def _take(groups: list[RingGroup], budget: int) -> list[RingGroup]:
    chosen: list[RingGroup] = []
    claims = 0
    for group in groups:
        if claims + len(group.rows) <= budget:
            chosen.append(group)
            claims += len(group.rows)
    return chosen


def select_rings(frame: pl.DataFrame, groups: list[RingGroup]) -> list[RingGroup]:
    """Rings whose every member ships as a case: all-test groups in the stable order, up to
    RING_CLAIMS claims. Reads no truth_* column."""
    ids = frame["claim_id"].to_list()
    in_test = (frame["split"] == "test").to_numpy()
    test_groups = [g for g in groups if in_test[g.rows].all()]
    chosen = _take(_ordered(test_groups, ids), RING_CLAIMS)
    return sorted(chosen, key=lambda g: int(g.rows[0]))


def groups_of(groups: list[RingGroup], rows: IntArray) -> list[RingGroup]:
    """Every group that holds at least one of `rows`, complete and in the given order."""
    wanted = set(rows.tolist())
    return [g for g in groups if not wanted.isdisjoint(g.rows.tolist())]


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
