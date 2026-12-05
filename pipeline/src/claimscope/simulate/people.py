"""Synthetic people, addresses, contacts and vehicles, and who is behind each claim.

Claimants are rows of column arrays. Phone, email, bank and vehicle ids are indices, so two
claimants that share one share the same id and graph links appear by construction. Honest
repeat claimants, benign households and every fraud-ring sharing pattern are applied here.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np
from numpy.typing import NDArray

from claimscope.simulate import params as prm
from claimscope.simulate.catalogue import PLATE_LETTERS, VEHICLES
from claimscope.simulate.geo import REGION_TOWNS, REGIONS
from claimscope.simulate.groups import Groups
from claimscope.simulate.names import (
    FEMALE_FORENAMES,
    MALE_FORENAMES,
    NICKNAMES,
    STREETS,
)
from claimscope.simulate.plan import IntArray, Plan
from claimscope.simulate.surnames import SURNAMES

Attrs = dict[str, NDArray[Any]]
BoolArray = NDArray[np.bool_]
NULL = -1
KIND_HOUSEHOLD, KIND_RING, KIND_IDENTITY = 0, 1, 2
KEY_SPAN = 10**7
HONEST_MODE, FRAUD_MODE, DEDICATED_MODE = 0, 1, 2
DEDICATED_TRAPS = tuple(
    prm.TRAPS.index(name) for name in ("guilt_by_association", "name_collision", "missing_data")
)


@dataclass(frozen=True)
class Book:
    """All entity tables. ``attrs`` and ``region`` are indexed by claimant."""

    attrs: Attrs
    region: IntArray
    birth_year: IntArray
    address_line: NDArray[np.object_]
    address_district: NDArray[np.object_]
    vehicle_make: NDArray[np.object_]
    vehicle_model: NDArray[np.object_]
    vehicle_year: IntArray
    vehicle_reg: NDArray[np.object_]
    vehicle_value: NDArray[np.float64]


@dataclass(frozen=True)
class NamePoolEntry:
    name: str
    dob_year: int | None


def claimant_mode(plan: Plan, groups: Groups) -> IntArray:
    """0 honest repeat claimant, 1 fraud repeat claimant, 2 one claimant per claim."""
    mode = np.where(plan.typology >= 0, FRAUD_MODE, HONEST_MODE)
    dedicated = (
        (groups.ring >= 0)
        | (groups.identity >= 0)
        | (groups.household >= 0)
        | np.isin(plan.trap, DEDICATED_TRAPS)
    )
    return np.where(dedicated, DEDICATED_MODE, mode).astype(np.int64)


def assign_claimants(
    rng: np.random.Generator, mode: IntArray, region: IntArray
) -> tuple[IntArray, int]:
    """Claimant index per claim. Repeat claimants come from region-local slot draws, so a
    claimant's claims always sit in one region."""
    keys = np.empty(len(mode), dtype=np.int64)
    for code, ratio in (
        (HONEST_MODE, prm.HONEST_SLOTS_PER_CLAIM),
        (FRAUD_MODE, prm.FRAUD_SLOTS_PER_CLAIM),
    ):
        members = np.flatnonzero(mode == code)
        per_region = np.bincount(region[members], minlength=len(REGIONS))
        slots = np.floor(rng.random(len(members)) * ratio * per_region[region[members]])
        keys[members] = code * 10**9 + region[members] * KEY_SPAN + slots.astype(np.int64)
    dedicated = np.flatnonzero(mode == DEDICATED_MODE)
    keys[dedicated] = DEDICATED_MODE * 10**9 + dedicated
    unique, inverse = np.unique(keys, return_inverse=True)
    return inverse.astype(np.int64), len(unique)


def _weighted(rng: np.random.Generator, names: tuple[str, ...], size: int) -> NDArray[np.object_]:
    weights = 1.0 / (np.arange(len(names)) + 4.0) ** 0.6
    picked = rng.choice(len(names), size=size, p=weights / weights.sum())
    return np.array(names, dtype=object)[picked]


def _birth_years(rng: np.random.Generator, size: int) -> IntArray:
    edges = np.array([*prm.AGE_BAND_EDGES, 90], dtype=np.int64)
    band = rng.choice(len(prm.AGE_BAND_WEIGHTS), size=size, p=prm.AGE_BAND_WEIGHTS)
    low, high = edges[:-1][band], edges[1:][band]
    age = low + np.floor(rng.random(size) * (high - low)).astype(np.int64)
    years: IntArray = np.clip(2023 - age, prm.MIN_DOB_YEAR, prm.MAX_DOB_YEAR)
    return years


def new_addresses(
    rng: np.random.Generator, region: IntArray
) -> tuple[NDArray[np.object_], NDArray[np.object_]]:
    """One synthetic address per claimant: number, street, town and postcode district only."""
    lines = np.empty(len(region), dtype=object)
    districts = np.empty(len(region), dtype=object)
    for index, name in enumerate(REGIONS):
        members = np.flatnonzero(region == index)
        towns = REGION_TOWNS[name]
        weight = 1.0 / (np.arange(len(towns)) + 1.0)
        town_pick = rng.choice(len(towns), size=len(members), p=weight / weight.sum())
        numbers = rng.integers(1, 240, size=len(members))
        streets = rng.integers(0, len(STREETS), size=len(members))
        picks = rng.random(len(members))
        for slot, member in enumerate(members):
            town, options = towns[town_pick[slot]]
            lines[member] = f"{numbers[slot]} {STREETS[streets[slot]]}, {town}"
            districts[member] = options[int(picks[slot] * len(options))]
    return lines, districts


def _plate(picked: list[int], ident: int) -> str:
    """A UK-style registration: two area letters, age identifier, three random letters."""
    first, second, *tail = (PLATE_LETTERS[index] for index in picked)
    return f"{first}{second}{ident:02d} {''.join(tail)}"


def new_vehicles(rng: np.random.Generator, size: int) -> dict[str, NDArray[Any]]:
    popularity = np.array([model.popularity for model in VEHICLES])
    model_index = rng.choice(len(VEHICLES), size=size, p=popularity / popularity.sum())
    shape, scale = prm.VEHICLE_AGE_GAMMA
    age = np.clip(rng.gamma(shape, scale, size=size), 0, prm.VEHICLE_MAX_AGE).astype(np.int64)
    year = prm.VEHICLE_BASE_YEAR - age
    new_price = np.array([VEHICLES[i].new_price for i in range(len(VEHICLES))])[model_index]
    value = np.maximum(
        new_price * prm.VEHICLE_DEPRECIATION ** (2024 - year), prm.VEHICLE_VALUE_FLOOR
    )
    letters = rng.integers(0, len(PLATE_LETTERS), size=(size, 5))
    second_half = rng.random(size) < 0.5
    age_id = np.where(second_half, year % 100 + 50, year % 100)
    plates = [
        _plate(picked, ident)
        for picked, ident in zip(letters.tolist(), age_id.tolist(), strict=True)
    ]
    return {
        "make": np.array([VEHICLES[i].make for i in model_index], dtype=object),
        "model": np.array([VEHICLES[i].model for i in model_index], dtype=object),
        "year": year.astype(np.int64),
        "reg": np.array(plates, dtype=object),
        "value": value.astype(np.float64),
    }


def base_attributes(rng: np.random.Generator, region: IntArray) -> Attrs:
    size = len(region)
    male = rng.random(size) < 0.5
    forename = np.where(
        male, _weighted(rng, MALE_FORENAMES, size), _weighted(rng, FEMALE_FORENAMES, size)
    )
    ids = np.arange(size, dtype=np.int64)
    return {
        "forename": forename,
        "surname": _weighted(rng, SURNAMES, size),
        "dob": _birth_years(rng, size),
        "address": ids.copy(),
        "phone": ids.copy(),
        "email": ids.copy(),
        "bank": ids.copy(),
        "vehicle": ids.copy(),
    }


def with_nulls(rng: np.random.Generator, attrs: Attrs, eligible: BoolArray) -> Attrs:
    """Ordinary missing values: some honest claimants have no email, bank or phone on file."""
    out = dict(attrs)
    for name, chance in prm.NULL_PROB.items():
        gone = eligible & (rng.random(len(eligible)) < chance)
        out[name] = np.where(gone, NULL, attrs[name])
    return out


def adopt(
    values: NDArray[Any], followers: IntArray, leaders: IntArray, take: BoolArray
) -> NDArray[Any]:
    """Copy of ``values`` where selected followers take their leader's value."""
    out = values.copy()
    out[followers[take]] = values[leaders[take]]
    return out


def benign_households(
    rng: np.random.Generator, attrs: Attrs, region: IntArray, eligible: BoolArray
) -> Attrs:
    """A few percent of honest claimants live with another claimant: same address, often the
    same phone, sometimes the same car or bank account."""
    people = np.flatnonzero(eligible)
    followers = people[rng.random(len(people)) < prm.BENIGN_HOUSEHOLD_SHARE]
    leaders_pool = np.setdiff1d(people, followers)
    ordered = leaders_pool[np.argsort(region[leaders_pool], kind="stable")]
    sorted_region = region[ordered]
    start = np.searchsorted(sorted_region, region[followers], side="left")
    count = np.searchsorted(sorted_region, region[followers], side="right") - start
    has_leader = count > 0
    followers, start, count = followers[has_leader], start[has_leader], count[has_leader]
    leaders = ordered[start + np.floor(rng.random(len(followers)) * count).astype(np.int64)]
    out = dict(attrs)
    out["address"] = adopt(
        attrs["address"], followers, leaders, np.ones(len(followers), dtype=bool)
    )
    for name, chance in prm.BENIGN_HOUSEHOLD_SHARE_PROB.items():
        take = rng.random(len(followers)) < chance
        out[name] = adopt(out[name], followers, leaders, take)
    return out


def group_keys(groups: Groups, claimant_of: IntArray, size: int) -> tuple[IntArray, IntArray]:
    """Group key and kind per claimant (dedicated claimants belong to at most one group)."""
    key = np.full(size, -1, dtype=np.int64)
    kind = np.full(size, -1, dtype=np.int64)
    for code, labels in (
        (KIND_HOUSEHOLD, groups.household),
        (KIND_RING, groups.ring),
        (KIND_IDENTITY, groups.identity),
    ):
        members = np.flatnonzero(labels >= 0)
        key[claimant_of[members]] = code * KEY_SPAN + labels[members]
        kind[claimant_of[members]] = code
    return key, kind


def group_leaders(key: IntArray, mask: BoolArray) -> tuple[IntArray, IntArray]:
    """Members of the selected groups and, for each, the member with the lowest claimant index."""
    members = np.flatnonzero(mask)
    _, first, inverse = np.unique(key[members], return_index=True, return_inverse=True)
    return members, members[first][inverse]


def share_in_groups(
    rng: np.random.Generator, attrs: Attrs, key: IntArray, kind: IntArray, weak: BoolArray
) -> Attrs:
    """Group members take their leader's address, phone, email, bank, vehicle and surname with
    kind-specific probabilities. Weak-only rings share nothing strong, only an address."""
    members, leaders = group_leaders(key, key >= 0)
    out = dict(attrs)
    for name, by_kind in prm.SHARE_PROB.items():
        chance = np.array(by_kind)[kind[members]]
        strong = name in ("phone", "email", "bank", "vehicle")
        weak_ring = weak[members] & (kind[members] == KIND_RING)
        chance = np.where(weak_ring & strong, 0.0, chance)
        chance = np.where(weak_ring & (name == "address"), prm.WEAK_RING_ADDRESS_PROB, chance)
        take = (rng.random(len(members)) < chance) & (leaders != members)
        out[name] = adopt(out[name], members, leaders, take)
    return out


def _name_variant(rng: np.random.Generator, forename: str) -> str:
    if forename in NICKNAMES and rng.random() < 0.6:
        return NICKNAMES[forename]
    cut = max(2, len(forename) - 1)
    swapped = forename[: cut - 1] + forename[cut] + forename[cut - 1] + forename[cut + 1 :]
    return swapped if swapped != forename else forename + "e"


def identity_variants(
    rng: np.random.Generator, attrs: Attrs, key: IntArray, kind: IntArray
) -> Attrs:
    """Identity clusters reuse one person under variants: a changed forename, a shifted birth
    year, or a different address. The bank account (usually) stays the same."""
    members, leaders = group_leaders(key, kind == KIND_IDENTITY)
    forename, surname, dob = attrs["forename"].copy(), attrs["surname"].copy(), attrs["dob"].copy()
    address = attrs["address"].copy()
    for member, leader in zip(members.tolist(), leaders.tolist(), strict=True):
        if member == leader:
            continue
        forename[member], surname[member], dob[member] = (
            forename[leader],
            surname[leader],
            dob[leader],
        )
        mode = rng.choice(len(prm.IDENTITY_MODE_PROBS), p=prm.IDENTITY_MODE_PROBS)
        if mode == 0:
            forename[member] = _name_variant(rng, str(forename[leader]))
        elif mode == 1:
            dob[member] = dob[leader] + int(rng.choice([-3, -2, -1, 1, 2, 3]))
        keeps_address = mode != 2 and rng.random() < prm.IDENTITY_SHARED_ADDRESS_PROB
        address[member] = address[leader] if keeps_address else address[member]
    return {**attrs, "forename": forename, "surname": surname, "dob": dob, "address": address}


def apply_name_pool(
    rng: np.random.Generator, attrs: Attrs, claimants: IntArray, pool: list[NamePoolEntry]
) -> Attrs:
    """Name-collision claimants carry a very common name taken from the screening pool, with a
    birth year that does not match the pool entry."""
    forename, surname, dob = attrs["forename"].copy(), attrs["surname"].copy(), attrs["dob"].copy()
    low, high = prm.NAME_COLLISION_DOB_GAP
    for claimant in claimants.tolist():
        entry = pool[int(rng.integers(0, len(pool)))]
        first, _, last = entry.name.partition(" ")
        forename[claimant], surname[claimant] = first, last or first
        if entry.dob_year is None:
            dob[claimant] = int(rng.integers(prm.MIN_DOB_YEAR + 10, prm.MAX_DOB_YEAR))
        else:
            gap = int(rng.integers(low, high + 1)) * (1 if rng.random() < 0.5 else -1)
            dob[claimant] = int(np.clip(entry.dob_year + gap, prm.MIN_DOB_YEAR, prm.MAX_DOB_YEAR))
    return {**attrs, "forename": forename, "surname": surname, "dob": dob}


def apply_missing_data(rng: np.random.Generator, attrs: Attrs, claimants: IntArray) -> Attrs:
    """Missing-data cohort: phone, email, bank and birth year are each gone with high chance,
    and at least two of them are always missing."""
    fields = ("phone", "email", "bank", "dob")
    gone = rng.random((len(claimants), len(fields))) < prm.MISSING_DATA_NULL_PROB
    short = gone.sum(axis=1) < prm.MISSING_DATA_MIN_NULLS
    for row in np.flatnonzero(short):
        gone[row, rng.choice(len(fields), size=prm.MISSING_DATA_MIN_NULLS, replace=False)] = True
    out = dict(attrs)
    for column, name in enumerate(fields):
        out[name] = attrs[name].copy()
        out[name][claimants[gone[:, column]]] = NULL
    return out


def build_book(
    rng: np.random.Generator,
    plan: Plan,
    groups: Groups,
    claim_region: IntArray,
    name_pool: list[NamePoolEntry],
) -> tuple[Book, IntArray, dict[int, str]]:
    """Create every claimant, then layer on sharing, variants and cohort quirks.

    Returns the book, the claimant index of each claim and the payee name override per
    claimant (identity-cluster members are paid under the cluster leader's name)."""
    mode = claimant_mode(plan, groups)
    claimant_of, size = assign_claimants(rng, mode, claim_region)
    region = np.zeros(size, dtype=np.int64)
    region[claimant_of] = claim_region
    attrs = base_attributes(rng, region)
    birth_year = attrs["dob"].copy()
    in_group = np.zeros(size, dtype=bool)
    in_group[claimant_of[(groups.ring >= 0) | (groups.identity >= 0)]] = True
    attrs = with_nulls(rng, attrs, ~in_group)
    honest = np.zeros(size, dtype=bool)
    honest[claimant_of[mode == HONEST_MODE]] = True
    attrs = benign_households(rng, attrs, region, honest)
    key, kind = group_keys(groups, claimant_of, size)
    weak = np.zeros(size, dtype=bool)
    weak[claimant_of] = groups.ring_weak
    attrs = share_in_groups(rng, attrs, key, kind, weak)
    attrs = identity_variants(rng, attrs, key, kind)
    collision = claimant_of[plan.trap == prm.TRAPS.index("name_collision")]
    attrs = apply_name_pool(rng, attrs, collision, name_pool)
    missing = claimant_of[plan.trap == prm.TRAPS.index("missing_data")]
    attrs = apply_missing_data(rng, attrs, missing)
    lines, districts = new_addresses(rng, region)
    vehicles = new_vehicles(rng, size)
    book = Book(
        attrs,
        region,
        birth_year,
        lines,
        districts,
        vehicles["make"],
        vehicles["model"],
        vehicles["year"],
        vehicles["reg"],
        vehicles["value"],
    )
    return book, claimant_of, identity_payee_names(attrs, key, kind)


def identity_payee_names(attrs: Attrs, key: IntArray, kind: IntArray) -> dict[int, str]:
    """Payee override per claimant: identity-cluster members are paid under the name of the
    cluster's first claimant, the account holder, whatever name they claimed under."""
    members, leaders = group_leaders(key, kind == KIND_IDENTITY)
    names = [
        f"{f} {s}"
        for f, s in zip(attrs["forename"].tolist(), attrs["surname"].tolist(), strict=True)
    ]
    return {int(m): names[int(lead)] for m, lead in zip(members, leaders, strict=True)}


def claim_names(attrs: Attrs, claimant_of: IntArray) -> list[str]:
    """The name each claim was made under."""
    forename, surname = attrs["forename"][claimant_of], attrs["surname"][claimant_of]
    return [f"{a} {b}" for a, b in zip(forename.tolist(), surname.tolist(), strict=True)]
