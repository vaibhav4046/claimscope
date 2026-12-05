"""Simulates the claims book: real collisions in, the claims table and injection sidecar out."""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import polars as pl
from numpy.typing import NDArray

from claimscope.paths import INTERIM_DIR
from claimscope.simulate import params as prm
from claimscope.simulate.context import load_pool
from claimscope.simulate.frame import claims_frame
from claimscope.simulate.money import build_money
from claimscope.simulate.names import FALLBACK_COLLISION_POOL
from claimscope.simulate.opaque import balanced_shuffle, view_counts
from claimscope.simulate.params import SimParams
from claimscope.simulate.people import NamePoolEntry, build_book, claim_names
from claimscope.simulate.placement import Placed, place, verify_lookup
from claimscope.simulate.plan import CLAIMED_REAL, Plan, stream
from claimscope.simulate.suppliers import (
    assign_repairers,
    assign_solicitors,
    build_pools,
    choose_payees,
)
from claimscope.simulate.text_injection import Record
from claimscope.simulate.validate import unrecorded_attendance, validate_claims
from claimscope.simulate.world import Inputs, World
from claimscope.stats19.lookup import COLLISIONS_PARQUET, CollisionLookup

SHARES_PATH = INTERIM_DIR / "stats19_casualties_per_car.json"
NAME_POOL_PATH = INTERIM_DIR / "name_collision_pool.json"
CLAIMS_PATH = INTERIM_DIR / "claims.parquet"
INJECTIONS_PATH = INTERIM_DIR / "claims_injections.json"
UNRECORDED_PATH = INTERIM_DIR / "claims_unrecorded_attendance.json"
UNRECORDED_REASON = (
    "Honest claim: the claimant says police attended, but STATS19 has no collision within 500 m "
    "and one day. The attendance was misremembered or never recorded, so the missing record is "
    "not evidence of fraud."
)
LOG = logging.getLogger(__name__)


@dataclass(frozen=True)
class Simulated:
    """The claims table, the prompt-injection sidecar and the unrecorded-attendance notes.

    The injection sidecar stays a bare list of injection records because the harness parses it
    strictly, so the reasons for the honest claims without a STATS19 record sit in their own
    file."""

    claims: pl.DataFrame
    injections: list[Record]
    unrecorded: list[Record]


def load_shares(path: Path) -> NDArray[np.float64]:
    """Share of cars by injured occupants (index 0 is no injured), from the real casualties."""
    if not path.exists():
        raise FileNotFoundError(f"{path} is missing, run python -m claimscope.stats19 first")
    rows = sorted(json.loads(path.read_text(encoding="utf-8")), key=lambda row: row["casualties"])
    if [row["casualties"] for row in rows] != list(range(len(rows))):
        raise ValueError(f"{path} must list consecutive casualty counts from 0")
    return np.array([row["share"] for row in rows], dtype=np.float64)


def load_name_pool(path: Path) -> list[NamePoolEntry]:
    """Sanctions-screening names shared with the AML stage, or the built-in fallback."""
    if not path.exists():
        LOG.warning("%s is missing, using the built-in name pool", path)
        return [NamePoolEntry(name, year) for name, year, _ in FALLBACK_COLLISION_POOL]
    entries = json.loads(path.read_text(encoding="utf-8"))
    return [NamePoolEntry(item["name"], item.get("dobYear")) for item in entries]


def load_inputs(
    collisions: Path = COLLISIONS_PARQUET,
    shares: Path = SHARES_PATH,
    name_pool: Path = NAME_POOL_PATH,
) -> Inputs:
    return Inputs(load_pool(collisions), load_shares(shares), load_name_pool(name_pool))


def severity_factors(severity: list[str | None]) -> NDArray[np.float64]:
    return np.array([prm.SEVERITY_AMOUNT_FACTOR.get(str(label), 1.0) for label in severity])


def claim_ids(seed: int, plan: Plan) -> list[str]:
    """CLM-000001 to CLM-<size> in a balanced seeded shuffle. Generation order follows the
    simulator's own labels and the date, so the number of a claim must not reveal either."""
    size = len(plan.days)
    each = np.arange(size, dtype=np.int64)
    views = [np.ones(size, dtype=np.bool_), plan.split == prm.SPLITS.index("train")]
    counts = view_counts(each, size, plan.typology >= 0, views)
    numbers = balanced_shuffle(stream(seed, "claim-ids"), size, counts)
    return [f"CLM-{value:06d}" for value in numbers.tolist()]


def forced_payees(
    trap: NDArray[np.int8],
    claimant_of: NDArray[np.int64],
    overrides: dict[int, str],
    names: list[str],
) -> dict[int, str]:
    """Payees that must not be redirected: identity clusters are paid under their leader's
    name, and name-collision claimants are always paid under their own (common) name."""
    collision = np.flatnonzero(trap == prm.TRAPS.index("name_collision")).tolist()
    forced = {i: overrides[who] for i, who in enumerate(claimant_of.tolist()) if who in overrides}
    return {**forced, **{i: names[i] for i in collision}}


def build_world(params: SimParams, inputs: Inputs, placed: Placed, lookup: pl.DataFrame) -> World:
    """Entities, suppliers and amounts for the placed claims."""
    plan, groups, seed = placed.plan, placed.groups, params.seed
    book, claimant_of, overrides = build_book(
        stream(seed, "people"), plan, groups, placed.region, inputs.name_pool
    )
    suppliers = build_pools(stream(seed, "supplier-pools"))
    pick = stream(seed, "supplier-choice")
    repairer = assign_repairers(pick, suppliers, plan, groups.ring, placed.region)
    solicitor = assign_solicitors(pick, suppliers, plan, groups.ring, placed.region)
    context = inputs.pool.frame[placed.rows]
    money = build_money(
        stream(seed, "money"),
        plan,
        inputs.shares,
        value=book.vehicle_value[book.attrs["vehicle"][claimant_of]],
        severity_factor=severity_factors(context["severity"].to_list()),
        context_casualties=context["number_of_casualties"].to_numpy().astype(np.int64),
        backed=plan.attendance == CLAIMED_REAL,
    )
    names = claim_names(book.attrs, claimant_of)
    forced = forced_payees(plan.trap, claimant_of, overrides, names)
    payee = choose_payees(
        stream(seed, "payees"),
        names,
        [None if i < 0 else suppliers.repairer_names[i] for i in repairer.tolist()],
        [None if i < 0 else suppliers.solicitor_names[i] for i in solicitor.tolist()],
        forced,
    )
    return World(
        plan=plan,
        pool=inputs.pool,
        rows=placed.rows,
        lon=placed.lon,
        lat=placed.lat,
        region=placed.region,
        groups=groups,
        book=book,
        claimant_of=claimant_of,
        repairer=repairer,
        solicitor=solicitor,
        suppliers=suppliers,
        payee=payee,
        money=money,
        lookup=lookup,
        claim_id=claim_ids(seed, plan),
    )


def simulate(
    params: SimParams | None = None,
    inputs: Inputs | None = None,
    collisions: Path = COLLISIONS_PARQUET,
) -> Simulated:
    """Run every stage and return the validated claims table and the injection records."""
    settings = params or SimParams()
    data = inputs or load_inputs(collisions)
    placed = place(settings, data.pool)
    lookup = CollisionLookup(collisions)
    try:
        placed, found = verify_lookup(settings, data.pool, placed, lookup)
    finally:
        lookup.close()
    frame, texts = claims_frame(build_world(settings, data, placed, found), settings.seed)
    problems = validate_claims(frame, settings)
    if problems:
        raise RuntimeError("simulated claims failed validation: " + "; ".join(problems))
    injections = sorted(texts.injections, key=lambda record: str(record["claimId"]))
    return Simulated(frame, injections, unrecorded_records(frame))


def unrecorded_records(claims: pl.DataFrame) -> list[Record]:
    """One note per honest attended injury claim that has no STATS19 record, by claim id."""
    ids = unrecorded_attendance(claims).sort("claim_id")["claim_id"].to_list()
    return [{"claimId": claim_id, "reason": UNRECORDED_REASON} for claim_id in ids]


def write_outputs(
    simulated: Simulated, claims_path: Path, injections_path: Path, unrecorded_path: Path
) -> None:
    claims_path.parent.mkdir(parents=True, exist_ok=True)
    simulated.claims.write_parquet(claims_path, compression="zstd")
    for path, records in (
        (injections_path, simulated.injections),
        (unrecorded_path, simulated.unrecorded),
    ):
        path.write_text(json.dumps(records, ensure_ascii=False, indent=1), encoding="utf-8")
