"""Amounts, benchmarks, occupants, injuries, report lags and policy ages.

Honest amounts follow the claim type: repair cost scaled by vehicle value, tariff-aware injury
damages under the Civil Liability Act whiplash tariff, total-loss theft. The independent
benchmark is the honest amount times a 15 percent lognormal error. Fraud typologies then bend
the amount, never the benchmark.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from numpy.typing import NDArray

from claimscope.simulate import params as prm
from claimscope.simulate.plan import (
    INJURY,
    ODD_HIGH_AMOUNT,
    ODD_LATE_REPORT,
    ODD_NEW_POLICY,
    OWN_DAMAGE,
    PHANTOM_CODE,
    RING_CODE,
    TARIFF_CODE,
    THEFT,
    WINDSCREEN,
    IntArray,
    Plan,
)
from claimscope.simulate.tariff import TARIFF_BANDS

FloatArray = NDArray[np.float64]
BoolArray = NDArray[np.bool_]
EARLY_CODE = prm.TYPOLOGIES.index("early_claim")
INFLATED_CODE = prm.TYPOLOGIES.index("inflated_repair")
SOFT_CODES = tuple(prm.TYPOLOGIES.index(n) for n in ("identity_inconsistency", "location_mismatch"))
WHIPLASH_AMOUNTS = np.array(
    [[b.whiplash, b.whiplash_with_psychological] for b in TARIFF_BANDS], dtype=np.float64
)


@dataclass(frozen=True)
class Money:
    amount: FloatArray
    benchmark: FloatArray
    declared: IntArray
    injured: IntArray
    band: IntArray
    psychological: BoolArray
    report_lag: IntArray
    inception_gap: IntArray


def _lognormal(
    rng: np.random.Generator, median: FloatArray | float, sigma: float, size: int
) -> FloatArray:
    return np.asarray(median) * np.exp(rng.normal(0.0, sigma, size))


def _uniform(rng: np.random.Generator, bounds: tuple[float, float], size: int) -> FloatArray:
    return rng.uniform(bounds[0], bounds[1], size)


def sample_injured(
    rng: np.random.Generator, shares: NDArray[np.float64], upper: IntArray
) -> IntArray:
    """Injured occupants from the real casualties-per-car distribution, at least 1 and at most
    ``upper``. ``shares[k]`` is the real share of cars with k injured occupants."""
    cumulative = np.cumsum(shares[1:])
    cap = np.clip(upper, 1, len(cumulative))
    return (
        np.searchsorted(cumulative, rng.random(len(upper)) * cumulative[cap - 1], side="right") + 1
    )


def occupants_and_injured(
    rng: np.random.Generator,
    plan: Plan,
    shares: NDArray[np.float64],
    context_casualties: IntArray,
    backed: BoolArray,
) -> tuple[IntArray, IntArray]:
    n = len(plan.days)
    declared = (
        rng.choice(len(prm.DECLARED_OCCUPANT_PROBS), size=n, p=prm.DECLARED_OCCUPANT_PROBS) + 1
    )
    ring = plan.typology == RING_CODE
    declared[ring] = (
        rng.choice(len(prm.RING_OCCUPANT_PROBS), size=int(ring.sum()), p=prm.RING_OCCUPANT_PROBS)
        + 1
    )
    cap = np.where(backed, np.maximum(context_casualties, 1), declared)
    injured = sample_injured(rng, shares, np.minimum(declared, cap))
    injured = np.where(plan.claim_type == INJURY, injured, 0)
    minor = (plan.claim_type == OWN_DAMAGE) & (rng.random(n) < prm.OWN_DAMAGE_INJURY_SHARE)
    injured = np.where(minor, 1, injured)
    all_hurt = ring & (plan.claim_type == INJURY) & (rng.random(n) < prm.RING_INJURED_ALL_SHARE)
    injured = np.where(
        ring & (plan.claim_type == INJURY),
        np.where(all_hurt, declared, np.maximum(declared - 1, 1)),
        injured,
    )
    single = (plan.typology == TARIFF_CODE) & (rng.random(n) < 0.85)
    injured = np.where(single, 1, injured)
    return phantom_passengers(
        rng, plan, declared, injured, context_casualties=context_casualties, backed=backed
    )


def phantom_passengers(
    rng: np.random.Generator,
    plan: Plan,
    declared: IntArray,
    injured: IntArray,
    *,
    context_casualties: IntArray,
    backed: BoolArray,
) -> tuple[IntArray, IntArray]:
    """Phantom-passenger claims either injure more people than the car held, or fill a large car
    with injured people (a real but rare tail), and exceed the real record when one exists."""
    phantom = np.flatnonzero((plan.typology == PHANTOM_CODE) & (plan.claim_type == INJURY))
    impossible = rng.random(len(phantom)) >= prm.PHANTOM_TAIL_SHARE
    extra = rng.integers(
        prm.PHANTOM_EXTRA_INJURED[0], prm.PHANTOM_EXTRA_INJURED[1], len(phantom), endpoint=True
    )
    tail_size = rng.integers(3, 6, len(phantom))
    new_declared = np.where(impossible, declared[phantom], tail_size)
    new_injured = np.where(impossible, declared[phantom] + extra, tail_size)
    new_injured = np.where(
        backed[phantom], np.maximum(new_injured, context_casualties[phantom] + 1), new_injured
    )
    out_declared, out_injured = declared.copy(), injured.copy()
    out_declared[phantom], out_injured[phantom] = new_declared, new_injured
    return out_declared, out_injured


def injury_fair(
    rng: np.random.Generator, plan: Plan, injured: IntArray
) -> tuple[FloatArray, IntArray, BoolArray, FloatArray]:
    """Honest injury damages: tariff band plus specials for whiplash, lognormal otherwise.
    Returns amount, band index (-1 when not tariff), psychological flag and the tariff total."""
    n = len(plan.days)
    gaming = plan.typology == TARIFF_CODE
    honest_band = rng.choice(len(TARIFF_BANDS), size=n, p=prm.INJURY_BAND_WEIGHTS)
    gaming_band = rng.choice(len(TARIFF_BANDS), size=n, p=prm.GAMING_BAND_WEIGHTS)
    band = np.where(gaming, gaming_band, honest_band)
    psych = rng.random(n) < prm.PSYCHOLOGICAL_SHARE
    whiplash = gaming | (rng.random(n) < prm.WHIPLASH_SHARE)
    tariff = WHIPLASH_AMOUNTS[band, psych.astype(np.int64)]
    specials = np.where(
        rng.random(n) < prm.SPECIALS_SHARE,
        np.maximum(_lognormal(rng, prm.SPECIALS_MEDIAN, prm.SPECIALS_SIGMA, n), prm.SPECIALS_MIN),
        0.0,
    )
    serious = _lognormal(rng, prm.SERIOUS_INJURY_MEDIAN, prm.SERIOUS_INJURY_SIGMA, n)
    per_person = np.where(whiplash, tariff + np.where(gaming, 0.0, specials), serious)
    return per_person * injured, np.where(whiplash, band, -1), psych, tariff * injured


def repair_fair(
    rng: np.random.Generator, plan: Plan, value: FloatArray, severity_factor: FloatArray
) -> FloatArray:
    n = len(plan.days)
    scale = (value / prm.OWN_DAMAGE_REFERENCE_VALUE) ** prm.OWN_DAMAGE_VALUE_EXPONENT
    repair = (
        _lognormal(rng, prm.OWN_DAMAGE_MEDIAN * scale, prm.OWN_DAMAGE_SIGMA, n) * severity_factor
    )
    repair = np.minimum(repair, value * 0.98)
    total_loss = rng.random(n) < prm.TOTAL_LOSS_SHARE
    repair = np.where(total_loss, value * _uniform(rng, prm.TOTAL_LOSS_RANGE, n), repair)
    glass = _lognormal(rng, prm.WINDSCREEN_MEDIAN * scale**0.5, prm.WINDSCREEN_SIGMA, n)
    theft = value * _uniform(rng, prm.THEFT_VALUE_RANGE, n)
    fair = np.select(
        [plan.claim_type == OWN_DAMAGE, plan.claim_type == WINDSCREEN, plan.claim_type == THEFT],
        [repair, np.clip(glass, 90.0, 1400.0), theft],
        default=0.0,
    )
    early = (plan.typology == EARLY_CODE) & (plan.claim_type == OWN_DAMAGE)
    return np.where(early, value * _uniform(rng, prm.EARLY_CLAIM_VALUE_RANGE, n), fair)


def build_amounts(
    rng: np.random.Generator,
    plan: Plan,
    value: FloatArray,
    severity_factor: FloatArray,
    injured: IntArray,
) -> tuple[FloatArray, FloatArray, IntArray, BoolArray]:
    """Claimed amount, independent benchmark, tariff band index and psychological flag."""
    n = len(plan.days)
    injury_amount, band, psych, tariff_total = injury_fair(rng, plan, injured)
    is_injury = plan.claim_type == INJURY
    fair = np.where(is_injury, injury_amount, repair_fair(rng, plan, value, severity_factor))
    odd_high = (plan.odd_traits & ODD_HIGH_AMOUNT) > 0
    boost = _uniform(rng, prm.HIGH_AMOUNT_RANGE, n)
    serious = _lognormal(rng, prm.HIGH_AMOUNT_INJURY_MEDIAN, 0.4, n)
    fair = np.where(odd_high, np.where(is_injury, serious, fair * boost), fair)
    band = np.where(odd_high & is_injury, -1, band)
    claimed = fair
    non_injury = ~is_injury
    inflated = (plan.typology == INFLATED_CODE) & non_injury
    claimed = np.where(inflated, claimed * _uniform(rng, prm.INFLATION_RANGE, n), claimed)
    soft = np.isin(plan.typology, (*SOFT_CODES, RING_CODE, PHANTOM_CODE)) & non_injury
    claimed = np.where(soft, claimed * _uniform(rng, prm.SOFT_FRAUD_UPLIFT, n), claimed)
    gaming = (
        (plan.typology == TARIFF_CODE) | ((plan.typology == RING_CODE) & (rng.random(n) < 0.35))
    ) & is_injury
    uplift = 1.0 + _uniform(rng, prm.GAMING_UPLIFT, n)
    claimed = np.where(gaming & (band >= 0), tariff_total * uplift, claimed)
    benchmark = fair * np.exp(rng.normal(0.0, prm.BENCHMARK_SIGMA, n))
    # The tariff band only means something for injury claims, so a stale band on a repair or
    # theft claim must not exempt it from the drift. Statutory tariff amounts stay fixed.
    band = np.where(is_injury, band, -1)
    drifting = plan.drifted & (band < 0)
    claimed = np.where(drifting, claimed * prm.DRIFT_AMOUNT_MULTIPLIER, claimed)
    return np.round(claimed, 2), np.round(benchmark, 2), band, psych


def report_lags(rng: np.random.Generator, plan: Plan) -> IntArray:
    """Days from loss to report: mostly same day or a few days, a thin long tail, and a fatter
    tail for some fraud typologies."""
    n = len(plan.days)
    long_share = np.full(n, prm.LAG_LONG_SHARE)
    for code, name in enumerate(prm.TYPOLOGIES):
        long_share[plan.typology == code] = prm.FRAUD_LONG_LAG_SHARE[name]
    draw = rng.random(n)
    geometric = np.minimum(rng.geometric(prm.LAG_GEOMETRIC_P, n), prm.LAG_GEOMETRIC_MAX)
    medium = rng.integers(prm.LAG_MEDIUM_RANGE[0], prm.LAG_MEDIUM_RANGE[1], n, endpoint=True)
    long = rng.integers(prm.LAG_LONG_RANGE[0], prm.LAG_LONG_RANGE[1], n, endpoint=True)
    lag = np.select(
        [
            draw < long_share,
            draw < long_share + prm.LAG_MEDIUM_SHARE,
            draw < long_share + prm.LAG_MEDIUM_SHARE + prm.LAG_ZERO_SHARE,
        ],
        [long, medium, 0],
        default=geometric,
    )
    odd = rng.integers(prm.ODD_LATE_REPORT_RANGE[0], prm.ODD_LATE_REPORT_RANGE[1], n, endpoint=True)
    return np.where((plan.odd_traits & ODD_LATE_REPORT) > 0, odd, lag).astype(np.int64)


def inception_gaps(rng: np.random.Generator, plan: Plan) -> IntArray:
    """Days between policy inception and loss."""
    n = len(plan.days)
    draw = rng.random(n)
    new = rng.integers(prm.INCEPTION_NEW_RANGE[0], prm.INCEPTION_NEW_RANGE[1], n, endpoint=True)
    recent = rng.integers(
        prm.INCEPTION_RECENT_RANGE[0], prm.INCEPTION_RECENT_RANGE[1], n, endpoint=True
    )
    settled = rng.integers(
        prm.INCEPTION_SETTLED_RANGE[0], prm.INCEPTION_SETTLED_RANGE[1], n, endpoint=True
    )
    gap = np.select(
        [
            draw < prm.INCEPTION_NEW_SHARE,
            draw < prm.INCEPTION_NEW_SHARE + prm.INCEPTION_RECENT_SHARE,
        ],
        [new, recent],
        default=settled,
    )
    early = rng.integers(prm.EARLY_CLAIM_RANGE[0], prm.EARLY_CLAIM_RANGE[1], n, endpoint=True)
    odd = rng.integers(prm.ODD_NEW_POLICY_RANGE[0], prm.ODD_NEW_POLICY_RANGE[1], n, endpoint=True)
    gap = np.where(plan.typology == EARLY_CODE, early, gap)
    return np.where((plan.odd_traits & ODD_NEW_POLICY) > 0, odd, gap).astype(np.int64)


def build_money(
    rng: np.random.Generator,
    plan: Plan,
    shares: NDArray[np.float64],
    *,
    value: FloatArray,
    severity_factor: FloatArray,
    context_casualties: IntArray,
    backed: BoolArray,
) -> Money:
    declared, injured = occupants_and_injured(rng, plan, shares, context_casualties, backed)
    amount, benchmark, band, psych = build_amounts(rng, plan, value, severity_factor, injured)
    return Money(
        amount,
        benchmark,
        declared,
        injured,
        band,
        psych,
        report_lags(rng, plan),
        inception_gaps(rng, plan),
    )
