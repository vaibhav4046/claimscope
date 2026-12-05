"""One evidence sentence per scenario, built from the claim's real numbers.

The sentences state the value, the threshold and what the rule needs, so an investigator can
check the rule against the file without trusting the score. They are plain text with no dashes
and no currency symbols, and every figure in them is a number from the claim or a threshold.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping

import numpy as np

from claimscope.models import scenarios as rule
from claimscope.models.features_claim import TARIFF_AMOUNTS, TARIFF_EDGE_MAX, TARIFF_EDGE_MIN
from claimscope.models.features_graph import NEAR_DUPLICATE_SIMILARITY, SUPPLIER_WINDOW_DAYS

Context = Mapping[str, float | str | None]

COLLISION_RADIUS_M = 500
COLLISION_DAYS = 1


def number(value: float) -> str:
    """A figure with at most two decimals and no trailing zeros."""
    return f"{value:.2f}".rstrip("0").rstrip(".")


def gbp(value: float) -> str:
    return f"GBP {number(value)}"


def _num(ctx: Context, key: str) -> float:
    value = ctx[key]
    if isinstance(value, str) or value is None:
        raise ValueError(f"evidence context value {key} must be a number")
    return float(value)


def _name(ctx: Context, key: str) -> str | None:
    value = ctx.get(key)
    return value if isinstance(value, str) and value else None


def early_claim(ctx: Context) -> str:
    return (
        f"Policy started {number(_num(ctx, 'policy_age_days'))} days before the loss and the claim "
        f"is {gbp(_num(ctx, 'amount_claimed'))} (fires under {rule.EARLY_POLICY_DAYS} days with a "
        f"claim from {gbp(rule.EARLY_AMOUNT_GBP)})."
    )


def amount_outlier(ctx: Context) -> str:
    return (
        f"Claimed {gbp(_num(ctx, 'amount_claimed'))} against a benchmark of "
        f"{gbp(_num(ctx, 'amount_benchmark'))}, {number(_num(ctx, 'amount_over_benchmark'))} times "
        f"(fires from {number(rule.OUTLIER_RATIO)} times)."
    )


def phantom_occupants(ctx: Context) -> str:
    injured, declared = int(_num(ctx, "injured_count")), int(_num(ctx, "declared_occupants"))
    if injured == 0:
        return f"No injured occupants declared among {declared} declared occupants."
    share = _num(ctx, "injured_tail_probability") * 100
    return (
        f"{injured} injured of {declared} declared occupants, and {number(share)} percent of "
        f"STATS19 cars have {injured} or more casualties (fires when injured exceed declared "
        f"occupants or under {number(rule.IMPLAUSIBLE_TAIL_SHARE * 100)} percent of cars have that "
        "many)."
    )


def collision_not_found(ctx: Context) -> str:
    if _num(ctx, "is_injury_claim") == 0:
        return "Not an injury claim, so a missing collision record is not evidence."
    if _num(ctx, "police_attended_claimed") == 0:
        return "No police attendance is claimed, so a missing collision record is not evidence."
    if _num(ctx, "collision_found") > 0:
        return (
            f"STATS19 holds a collision {number(_num(ctx, 'collision_distance_m'))} m and "
            f"{number(_num(ctx, 'collision_days_diff'))} days from the claim (fires with none "
            f"within {COLLISION_RADIUS_M} m and {COLLISION_DAYS} day)."
        )
    return (
        f"Injury claim asserting police attendance: no STATS19 collision within "
        f"{COLLISION_RADIUS_M} m and {COLLISION_DAYS} day."
    )


def shared_contact_cluster(ctx: Context) -> str:
    return (
        f"Phone shared with {number(_num(ctx, 'phone_prior_claims'))} earlier claims, email with "
        f"{number(_num(ctx, 'email_prior_claims'))}, bank account with "
        f"{number(_num(ctx, 'bank_prior_claims'))} and vehicle with "
        f"{number(_num(ctx, 'vehicle_prior_claims'))} as of the report date (fires from "
        f"{rule.SHARED_KINDS} shared kinds or {rule.SHARED_CLAIMS} earlier claims)."
    )


def _supplier(ctx: Context, prefix: str, noun: str, what: str, threshold: float) -> str:
    name = _name(ctx, f"{prefix}_name")
    if name is None:
        return f"No {noun} is named on the claim."
    claims, hits = _num(ctx, f"{prefix}_claims_180d"), _num(ctx, f"{prefix}_hits_180d")
    return (
        f"{name} had {number(claims)} claims reported in the previous {SUPPLIER_WINDOW_DAYS} days, "
        f"{number(hits)} of them {what} (fires from {number(threshold * 100)} percent of at "
        f"least {rule.HOTSPOT_MIN_CLAIMS} claims)."
    )


def repairer_hotspot(ctx: Context) -> str:
    return _supplier(
        ctx,
        "repairer",
        "repairer",
        "at least 1.5 times their benchmark",
        rule.REPAIRER_HOTSPOT_SHARE,
    )


def solicitor_hotspot(ctx: Context) -> str:
    return _supplier(
        ctx, "solicitor", "solicitor", "just above a tariff figure", rule.SOLICITOR_HOTSPOT_SHARE
    )


def repeat_claimant(ctx: Context) -> str:
    return (
        f"{number(_num(ctx, 'claimant_prior_claims_730d'))} earlier claims by the same claimant in "
        f"the previous 24 months (fires from {rule.REPEAT_PRIOR_CLAIMS})."
    )


def narrative_duplicate(ctx: Context) -> str:
    return (
        f"{number(_num(ctx, 'narrative_near_dup_count'))} earlier narratives reach an estimated "
        f"similarity of {number(NEAR_DUPLICATE_SIMILARITY)} and the closest scores "
        f"{number(_num(ctx, 'narrative_max_similarity'))} (fires from one such narrative among "
        f"claims with loss dates within 3 days)."
    )


def identity_mismatch(ctx: Context) -> str:
    return (
        f"{number(_num(ctx, 'identity_variant_prior_count'))} earlier claims share a phone or bank "
        f"account under a different claimant record with the same surname and a similar forename "
        f"or a birth year within 3 years (fires from 1)."
    )


def tariff_boundary(ctx: Context) -> str:
    if _num(ctx, "is_injury_claim") == 0:
        return "Not an injury claim, so the whiplash tariff does not apply."
    per_person = _num(ctx, "amount_claimed") / max(_num(ctx, "injured_count"), 1.0)
    excess = _num(ctx, "tariff_excess_ratio")
    if excess < 0:
        return (
            f"Injury amount of {gbp(per_person)} per person is under the lowest tariff figure of "
            f"{gbp(float(TARIFF_AMOUNTS[0]))}."
        )
    base = float(TARIFF_AMOUNTS[np.searchsorted(TARIFF_AMOUNTS, per_person, side="right") - 1])
    return (
        f"Injury amount of {gbp(per_person)} per person is {number(excess * 100)} percent above "
        f"the {gbp(base)} tariff figure (fires from {number(TARIFF_EDGE_MIN * 100)} up to "
        f"{number(TARIFF_EDGE_MAX * 100)} percent above)."
    )


def late_reporting(ctx: Context) -> str:
    return (
        f"Reported {number(_num(ctx, 'report_lag_days'))} days after the loss "
        f"(fires from {rule.LATE_REPORT_DAYS} days)."
    )


def night_low_speed(ctx: Context) -> str:
    speed = int(_num(ctx, "speed_limit"))
    if speed <= 0:
        return "The speed limit is not recorded, so the night-time low-speed rule cannot apply."
    hour = int(_num(ctx, "loss_hour"))
    return (
        f"Loss in the hour starting {hour:02d}:00 on a road with a {speed} mph limit (fires from "
        f"22:00 to 04:59 on roads of {rule.NIGHT_SPEED_LIMIT_MPH} mph or less)."
    )


EVIDENCE: dict[str, Callable[[Context], str]] = {
    "early_claim": early_claim,
    "amount_outlier": amount_outlier,
    "phantom_occupants": phantom_occupants,
    "collision_not_found": collision_not_found,
    "shared_contact_cluster": shared_contact_cluster,
    "repairer_hotspot": repairer_hotspot,
    "solicitor_hotspot": solicitor_hotspot,
    "repeat_claimant": repeat_claimant,
    "narrative_duplicate": narrative_duplicate,
    "identity_mismatch": identity_mismatch,
    "tariff_boundary": tariff_boundary,
    "late_reporting": late_reporting,
    "night_low_speed": night_low_speed,
}


def evidence(code: str, ctx: Context) -> str:
    """The evidence sentence of one scenario for one claim's context."""
    return EVIDENCE[code](ctx)
