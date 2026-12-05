"""The plan of the book: loss dates, splits, fraud typologies, trap cohorts and claim types.

Everything here is decided before any location, person or amount exists, so later stages can
build each claim to fit its role. Index codes refer to the tuples in ``params``.
"""

from __future__ import annotations

import zlib
from dataclasses import dataclass
from datetime import date

import numpy as np
from numpy.typing import NDArray

from claimscope.simulate import params as prm

EPOCH = date(1970, 1, 1)
IntArray = NDArray[np.int64]
SmallArray = NDArray[np.int8]
BoolArray = NDArray[np.bool_]

NOT_CLAIMED, CLAIMED_REAL, CLAIMED_FAKE, CLAIMED_UNRECORDED = 0, 1, 2, 3
# Attendance codes whose claim must sit where STATS19 holds no collision: a fabricated claim
# (CLAIMED_FAKE) and an honest one that is misremembered or unrecorded (CLAIMED_UNRECORDED).
NO_RECORD = (CLAIMED_FAKE, CLAIMED_UNRECORDED)
ODD_NEW_POLICY, ODD_HIGH_AMOUNT, ODD_LATE_REPORT, ODD_NIGHT_LOW_SPEED = 1, 2, 4, 8
OWN_DAMAGE, INJURY, THEFT, WINDSCREEN = 0, 1, 2, 3
HONEST_ODD_CODE = prm.TRAPS.index("honest_but_odd")
RING_CODE = prm.TYPOLOGIES.index(prm.RING)
TARIFF_CODE = prm.TYPOLOGIES.index(prm.TARIFF_GAMING)
MISMATCH_CODE = prm.TYPOLOGIES.index(prm.LOCATION_MISMATCH)
PHANTOM_CODE = prm.TYPOLOGIES.index("phantom_passengers")
COLLISION_TYPES = (OWN_DAMAGE, INJURY)


def stream(seed: int, name: str) -> np.random.Generator:
    """An independent, reproducible random stream per stage, so editing one stage never
    shifts the draws of another."""
    return np.random.default_rng([seed, zlib.crc32(name.encode("utf-8"))])


def to_days(day: date) -> int:
    return (day - EPOCH).days


@dataclass(frozen=True)
class Plan:
    days: IntArray
    split: SmallArray
    drifted: BoolArray
    typology: SmallArray
    trap: SmallArray
    claim_type: SmallArray
    attendance: SmallArray
    odd_traits: SmallArray


def split_of(days: IntArray) -> SmallArray:
    train = days <= to_days(prm.TRAIN_END)
    valid = days <= to_days(prm.VALID_END)
    return np.where(train, 0, np.where(valid, 1, 2)).astype(np.int8)


def fraud_mix(drifted: bool) -> NDArray[np.float64]:
    """Typology probabilities among fraud claims, before or after the drift date.

    After the drift the ring share is multiplied and the tariff-gaming share reduced, and the
    other typologies share what is left in their original proportions."""
    mix = np.array([prm.FRAUD_MIX[name] for name in prm.TYPOLOGIES], dtype=np.float64)
    mix /= mix.sum()
    if not drifted:
        return mix
    ring = mix[RING_CODE] * prm.DRIFT_RING_MULTIPLIER
    tariff = mix[TARIFF_CODE] * prm.DRIFT_TARIFF_MULTIPLIER
    others = np.ones(len(mix), dtype=bool)
    others[[RING_CODE, TARIFF_CODE]] = False
    mix[others] *= (1.0 - ring - tariff) / mix[others].sum()
    mix[RING_CODE], mix[TARIFF_CODE] = ring, tariff
    return mix


def assign_typologies(
    rng: np.random.Generator, drifted: BoolArray, fraud_rate: float
) -> SmallArray:
    """Exactly round(n * fraud_rate) fraud claims, typology drawn from the period's mix."""
    n = len(drifted)
    fraud = rng.choice(n, size=round(n * fraud_rate), replace=False)
    typology = np.full(n, -1, dtype=np.int8)
    for after_drift in (False, True):
        chosen = fraud[drifted[fraud] == after_drift]
        typology[chosen] = rng.choice(
            len(prm.TYPOLOGIES), size=len(chosen), p=fraud_mix(after_drift)
        )
    return typology


def _take(rng: np.random.Generator, eligible: BoolArray, quota: int, label: str) -> IntArray:
    candidates = np.flatnonzero(eligible)
    if quota > len(candidates):
        raise ValueError(f"cannot place {quota} {label} claims among {len(candidates)} eligible")
    return rng.choice(candidates, size=quota, replace=False).astype(np.int64)


def trap_quota(name: str, scale: float, claims_in_split: int) -> int:
    return round(min(0.5, prm.TRAP_SHARES[name] * scale) * claims_in_split)


def assign_traps(
    rng: np.random.Generator,
    scale: float,
    split: SmallArray,
    drifted: BoolArray,
    typology: SmallArray,
) -> SmallArray:
    """Pick cohort members per split so every split holds its quota. Ring members never carry a
    cohort label because their wording and contacts are generated as a group."""
    trap = np.full(len(split), -1, dtype=np.int8)
    honest = typology < 0
    fraud_single = (typology >= 0) & (typology != RING_CODE)
    free = typology != RING_CODE
    for name in prm.TRAP_SHARES:
        for part in range(3):
            in_split = split == part
            quota = trap_quota(name, scale, int(in_split.sum()))
            honest_quota = round(quota * prm.TRAP_HONEST_FRACTION[name])
            chosen = np.concatenate(
                [
                    _take(rng, free & honest & in_split, honest_quota, name),
                    _take(rng, free & fraud_single & in_split, quota - honest_quota, name),
                ]
            )
            trap[chosen] = prm.TRAPS.index(name)
            free[chosen] = False
    late_share = min(0.5, prm.LATE_DRIFT_SHARE * scale)
    late = _take(rng, free & drifted, round(late_share * int(drifted.sum())), "late_drift")
    trap[late] = prm.TRAPS.index("late_drift")
    return trap


def assign_claim_types(rng: np.random.Generator, typology: SmallArray) -> SmallArray:
    claim_type = np.empty(len(typology), dtype=np.int8)
    groups = [(-1, prm.HONEST_CLAIM_TYPE_MIX)] + [
        (code, prm.CLAIM_TYPE_MIX[name]) for code, name in enumerate(prm.TYPOLOGIES)
    ]
    for code, mix in groups:
        members = np.flatnonzero(typology == code)
        claim_type[members] = rng.choice(len(mix), size=len(members), p=mix)
    return claim_type


def assign_odd_traits(
    rng: np.random.Generator, trap: SmallArray, claim_type: SmallArray
) -> SmallArray:
    """Risky-looking but innocent traits for the honest_but_odd cohort (a bit mask)."""
    traits = np.zeros(len(trap), dtype=np.int8)
    members = np.flatnonzero(trap == prm.TRAPS.index("honest_but_odd"))
    bits = (ODD_NEW_POLICY, ODD_HIGH_AMOUNT, ODD_LATE_REPORT, ODD_NIGHT_LOW_SPEED)
    drawn = rng.random((len(members), len(bits))) < np.array(prm.ODD_TRAIT_PROBS)
    mask = (drawn * np.array(bits)).sum(axis=1).astype(np.int8)
    needs_collision = np.isin(claim_type[members], COLLISION_TYPES)
    mask = np.where(needs_collision, mask, mask & ~np.int8(ODD_NIGHT_LOW_SPEED))
    traits[members] = np.where(mask == 0, ODD_NEW_POLICY | ODD_HIGH_AMOUNT, mask)
    return traits


def assign_attendance(
    rng: np.random.Generator,
    claim_type: SmallArray,
    typology: SmallArray,
    odd_traits: SmallArray,
) -> SmallArray:
    """Whether the claim says police attended, and whether a real collision backs it up."""
    n = len(claim_type)
    claimed = rng.random(n) < np.array(prm.POLICE_ATTENDED_PROB)[claim_type]
    attendance = np.where(claimed, CLAIMED_REAL, NOT_CLAIMED).astype(np.int8)
    collision_type = np.isin(claim_type, COLLISION_TYPES)
    ring_fake = (typology == RING_CODE) & collision_type
    attendance[ring_fake] = np.where(
        rng.random(int(ring_fake.sum())) < prm.RING_FAKE_ATTENDED_PROB, CLAIMED_FAKE, NOT_CLAIMED
    )
    phantom = (typology == PHANTOM_CODE) & (claim_type == INJURY)
    attendance[phantom] = np.where(
        rng.random(int(phantom.sum())) < prm.PHANTOM_ATTENDED_PROB, CLAIMED_REAL, NOT_CLAIMED
    )
    attendance[typology == MISMATCH_CODE] = CLAIMED_FAKE
    night_low = (odd_traits & ODD_NIGHT_LOW_SPEED) > 0
    attendance[night_low] = CLAIMED_REAL
    return attendance


def assign_unrecorded(
    rng: np.random.Generator,
    trap: SmallArray,
    typology: SmallArray,
    claim_type: SmallArray,
    attendance: SmallArray,
) -> tuple[SmallArray, SmallArray]:
    """Turn a share of the honest police-attended injury claims into honest_but_odd claims whose
    attendance has no STATS19 record. Only claims outside every cohort are taken, so the other
    cohorts keep their quotas, and the share is taken of all honest attended injury claims."""
    attended = (typology < 0) & (claim_type == INJURY) & (attendance == CLAIMED_REAL)
    quota = round(prm.UNRECORDED_ATTENDANCE_SHARE * int(attended.sum()))
    chosen = _take(rng, attended & (trap < 0), quota, "unrecorded attendance")
    new_trap, new_attendance = trap.copy(), attendance.copy()
    new_trap[chosen] = HONEST_ODD_CODE
    new_attendance[chosen] = CLAIMED_UNRECORDED
    return new_trap, new_attendance


def build_plan(
    seed: int, n_claims: int, fraud_rate: float, trap_scale: float, pool_days: IntArray
) -> Plan:
    """Draw loss dates from the real collision calendar and label every claim."""
    rng = stream(seed, "plan")
    days = rng.choice(pool_days, size=n_claims).astype(np.int64)
    split = split_of(days)
    drifted = days >= to_days(prm.DRIFT_START)
    typology = assign_typologies(rng, drifted, fraud_rate)
    trap = assign_traps(rng, trap_scale, split, drifted, typology)
    claim_type = assign_claim_types(rng, typology)
    odd = assign_odd_traits(rng, trap, claim_type)
    attendance = assign_attendance(rng, claim_type, typology, odd)
    trap, attendance = assign_unrecorded(rng, trap, typology, claim_type, attendance)
    return Plan(days, split, drifted, typology, trap, claim_type, attendance, odd)
