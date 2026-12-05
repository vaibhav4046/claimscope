"""Repairers and solicitors: popularity-skewed regional pools, fraud hotspots and payees.

Honest claims pick suppliers by a Zipf popularity law, so some honest suppliers are very busy.
Hotspots are ordinary-looking suppliers that fraud concentrates on, one body shop and two
solicitors per region.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np
from numpy.typing import NDArray

from claimscope.simulate import params as prm
from claimscope.simulate.geo import REGION_TOWNS, REGIONS
from claimscope.simulate.names import (
    BODY_SHOP_SUFFIXES,
    GLASS_SUFFIXES,
    SOLICITOR_PREFIXES,
    SOLICITOR_SUFFIXES,
)
from claimscope.simulate.plan import (
    INJURY,
    OWN_DAMAGE,
    RING_CODE,
    TARIFF_CODE,
    WINDSCREEN,
    IntArray,
    Plan,
)
from claimscope.simulate.surnames import SURNAMES

NONE = -1
BODY, GLASS = 0, 1
INFLATED_CODE = prm.TYPOLOGIES.index("inflated_repair")


@dataclass(frozen=True)
class Pools:
    """Suppliers indexed by id. Repairer kind is 0 for body shops and 1 for glass fitters."""

    repairer_names: list[str]
    repairer_region: IntArray
    repairer_kind: IntArray
    solicitor_names: list[str]
    solicitor_region: IntArray
    hot_repairer: IntArray
    hot_solicitors: NDArray[Any]


def _unique_name(rng: np.random.Generator, seen: set[str], parts: list[str], town: str) -> str:
    name = rng.choice(parts)
    candidate = str(name)
    if candidate in seen:
        candidate = f"{name} {town}"
    counter = 2
    while candidate in seen:
        candidate = f"{name} {town} {counter}"
        counter += 1
    seen.add(candidate)
    return candidate


def _zipf(count: int) -> NDArray[np.float64]:
    weight = 1.0 / (np.arange(count) + 1.0) ** prm.SUPPLIER_ZIPF
    return weight / weight.sum()


def build_pools(rng: np.random.Generator) -> Pools:
    seen: set[str] = set()
    repairers: list[str] = []
    rep_region: list[int] = []
    rep_kind: list[int] = []
    solicitors: list[str] = []
    sol_region: list[int] = []
    for region, name in enumerate(REGIONS):
        towns = [town for town, _ in REGION_TOWNS[name]]
        for kind, count, suffixes in (
            (BODY, prm.BODY_SHOPS_PER_REGION, BODY_SHOP_SUFFIXES),
            (GLASS, prm.GLASS_FITTERS_PER_REGION, GLASS_SUFFIXES),
        ):
            for _ in range(count):
                town = str(rng.choice(towns))
                stem = town if rng.random() < 0.5 else str(rng.choice(SURNAMES))
                options = [f"{stem} {suffix}" for suffix in suffixes]
                repairers.append(_unique_name(rng, seen, options, town))
                rep_region.append(region)
                rep_kind.append(kind)
        for _ in range(prm.SOLICITORS_PER_REGION):
            town = str(rng.choice(towns))
            stem = str(rng.choice(SOLICITOR_PREFIXES + tuple(SURNAMES)))
            options = [f"{stem} {suffix}" for suffix in SOLICITOR_SUFFIXES]
            solicitors.append(_unique_name(rng, seen, options, town))
            sol_region.append(region)
    rep_region_arr = np.array(rep_region, dtype=np.int64)
    rep_kind_arr = np.array(rep_kind, dtype=np.int64)
    sol_region_arr = np.array(sol_region, dtype=np.int64)
    hot_rep = np.array(
        [
            np.flatnonzero((rep_region_arr == r) & (rep_kind_arr == BODY))[
                prm.HOTSPOT_BODY_SHOP_RANK - 1
            ]
            for r in range(len(REGIONS))
        ]
    )
    hot_sol = np.array(
        [
            [np.flatnonzero(sol_region_arr == r)[rank - 1] for rank in prm.HOTSPOT_SOLICITOR_RANKS]
            for r in range(len(REGIONS))
        ]
    )
    return Pools(
        repairers, rep_region_arr, rep_kind_arr, solicitors, sol_region_arr, hot_rep, hot_sol
    )


def _draw(rng: np.random.Generator, ids: IntArray, size: int) -> IntArray:
    return rng.choice(ids, size=size, p=_zipf(len(ids))).astype(np.int64)


def _honest_draw(
    rng: np.random.Generator, pools: Pools, members: IntArray, region: IntArray, kind: int | None
) -> IntArray:
    """Popularity-weighted supplier id for each member claim in its own region."""
    out = np.full(len(members), NONE, dtype=np.int64)
    for r in range(len(REGIONS)):
        here = region[members] == r
        if not here.any():
            continue
        if kind is None:
            ids = np.flatnonzero(pools.solicitor_region == r)
        else:
            ids = np.flatnonzero((pools.repairer_region == r) & (pools.repairer_kind == kind))
        out[here] = _draw(rng, ids, int(here.sum()))
    return out


def _ring_choice(
    rng: np.random.Generator,
    ring: IntArray,
    pick_per_ring: IntArray,
    chance: float,
    current: IntArray,
) -> IntArray:
    """Ring members use the ring's shared supplier with the given probability."""
    members = np.flatnonzero(ring >= 0)
    use = rng.random(len(members)) < chance
    out = current.copy()
    out[members[use]] = pick_per_ring[ring[members[use]]]
    return out


def assign_repairers(
    rng: np.random.Generator, pools: Pools, plan: Plan, ring: IntArray, region: IntArray
) -> IntArray:
    repairer = np.full(len(region), NONE, dtype=np.int64)
    glass = np.flatnonzero(plan.claim_type == WINDSCREEN)
    repairer[glass] = _honest_draw(rng, pools, glass, region, GLASS)
    body = np.flatnonzero(
        (plan.claim_type == OWN_DAMAGE)
        & ((rng.random(len(region)) < prm.HONEST_REPAIRER_PROB) | (plan.typology >= 0))
    )
    repairer[body] = _honest_draw(rng, pools, body, region, BODY)
    inflated = np.flatnonzero((plan.typology == INFLATED_CODE) & (repairer >= 0))
    hot = rng.random(len(inflated)) < prm.INFLATED_HOTSPOT_PROB
    repairer[inflated[hot]] = pools.hot_repairer[region[inflated[hot]]]
    n_rings = int(ring.max()) + 1 if (ring >= 0).any() else 0
    if n_rings:
        first = np.full(n_rings, -1, dtype=np.int64)
        first[ring[ring >= 0]] = np.flatnonzero(ring >= 0)
        ring_region = region[first]
        shop = _honest_draw(rng, pools, np.arange(n_rings), ring_region, BODY)
        hot_ring = rng.random(n_rings) < 0.5
        shop = np.where(hot_ring, pools.hot_repairer[ring_region], shop)
        needs = repairer >= 0
        chosen = _ring_choice(rng, ring, shop, prm.RING_SUPPLIER_PROB, repairer)
        repairer = np.where(needs, chosen, repairer)
    return repairer


def assign_solicitors(
    rng: np.random.Generator, pools: Pools, plan: Plan, ring: IntArray, region: IntArray
) -> IntArray:
    n = len(region)
    solicitor = np.full(n, NONE, dtype=np.int64)
    injury = plan.claim_type == INJURY
    honest_chance = np.where(plan.typology >= 0, 0.9, prm.HONEST_SOLICITOR_PROB)
    has = np.flatnonzero(injury & (rng.random(n) < honest_chance))
    solicitor[has] = _honest_draw(rng, pools, has, region, None)
    gaming = np.flatnonzero((plan.typology == TARIFF_CODE) & (solicitor >= 0))
    hot = rng.random(len(gaming)) < prm.TARIFF_HOTSPOT_SOLICITOR_PROB
    which = rng.integers(0, len(prm.HOTSPOT_SOLICITOR_RANKS), size=len(gaming))
    solicitor[gaming[hot]] = pools.hot_solicitors[region[gaming[hot]], which[hot]]
    ring_members = np.flatnonzero((plan.typology == RING_CODE) & (solicitor >= 0))
    if len(ring_members):
        n_rings = int(ring.max()) + 1
        first = np.full(n_rings, -1, dtype=np.int64)
        first[ring[ring >= 0]] = np.flatnonzero(ring >= 0)
        ring_region = region[first]
        firm = _honest_draw(rng, pools, np.arange(n_rings), ring_region, None)
        hot_ring = rng.random(n_rings) < 0.6
        firm = np.where(hot_ring, pools.hot_solicitors[ring_region, 0], firm)
        use = rng.random(len(ring_members)) < prm.RING_SOLICITOR_PROB
        solicitor[ring_members[use]] = firm[ring[ring_members[use]]]
    return solicitor


def choose_payees(
    rng: np.random.Generator,
    claimant_names: list[str],
    repairer_names: list[str | None],
    solicitor_names: list[str | None],
    forced: dict[int, str],
) -> list[str]:
    """Who is paid: usually the claimant, sometimes the repairer or solicitor paid direct.
    ``forced`` maps claim index to a payee that must not be overridden."""
    chance = rng.random(len(claimant_names))
    payees: list[str] = []
    for index, name in enumerate(claimant_names):
        garage, firm = repairer_names[index], solicitor_names[index]
        if index in forced:
            payees.append(forced[index])
        elif firm is not None and chance[index] < 0.85:
            payees.append(firm)
        elif garage is not None and chance[index] < 0.10:
            payees.append(garage)
        else:
            payees.append(name)
    return payees
