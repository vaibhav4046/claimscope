"""Flattens the simulated world into the claims table with its fixed column order."""

from __future__ import annotations

from datetime import date, timedelta
from typing import Any

import numpy as np
import polars as pl

from claimscope.simulate import params as prm
from claimscope.simulate.geo import REGIONS
from claimscope.simulate.opaque import opaque_numbers
from claimscope.simulate.people import claim_names
from claimscope.simulate.plan import EPOCH, NOT_CLAIMED, IntArray
from claimscope.simulate.text_build import Texts, build_texts
from claimscope.simulate.text_common import Facts
from claimscope.simulate.world import World

NULL = -1
CLAIM_SCHEMA = pl.Schema(
    {
        "claim_id": pl.String,
        "split": pl.String,
        "claim_type": pl.String,
        "loss_date": pl.Date,
        "loss_hour": pl.Int32,
        "reported_date": pl.Date,
        "policy_inception_date": pl.Date,
        "amount_claimed": pl.Float64,
        "amount_benchmark": pl.Float64,
        "lat": pl.Float64,
        "lon": pl.Float64,
        "police_force": pl.String,
        "road_type": pl.String,
        "speed_limit": pl.Int32,
        "junction_detail": pl.String,
        "light_conditions": pl.String,
        "weather": pl.String,
        "postcode_district": pl.String,
        "region": pl.String,
        "police_attended_claimed": pl.Boolean,
        "collision_found": pl.Boolean,
        "collision_distance_m": pl.Float64,
        "collision_days_diff": pl.Int32,
        "collision_index": pl.String,
        "collision_severity": pl.String,
        "collision_vehicles": pl.Int32,
        "collision_casualties": pl.Int32,
        "claimant_id": pl.String,
        "claimant_name": pl.String,
        "claimant_dob_year": pl.Int32,
        "claimant_age_band": pl.String,
        "address_id": pl.String,
        "address_line": pl.String,
        "phone_id": pl.String,
        "email_id": pl.String,
        "bank_id": pl.String,
        "vehicle_id": pl.String,
        "vehicle_reg": pl.String,
        "vehicle_make": pl.String,
        "vehicle_model": pl.String,
        "vehicle_model_year": pl.Int32,
        "declared_occupants": pl.Int32,
        "injured_count": pl.Int32,
        "repairer_id": pl.String,
        "repairer_name": pl.String,
        "solicitor_id": pl.String,
        "solicitor_name": pl.String,
        "payee_name": pl.String,
        "narrative": pl.String,
        "documents_json": pl.String,
        "truth_is_fraud": pl.Boolean,
        "truth_typology": pl.String,
        "truth_trap": pl.String,
        "truth_ring_id": pl.String,
    }
)
LOOKUP_RENAMES = {
    "found": "collision_found",
    "distance_m": "collision_distance_m",
    "days_diff": "collision_days_diff",
    "severity": "collision_severity",
    "vehicles": "collision_vehicles",
    "casualties": "collision_casualties",
}
ID_WIDTH = 6
ID_PREFIXES = ("PER", "ADR", "TEL", "EML", "ACC", "VEH", "REP", "SOL")


def claim_entities(world: World) -> dict[str, IntArray]:
    """The entity index behind every id prefix, one entry per claim (negative where missing)."""
    attrs, who = world.book.attrs, world.claimant_of
    return {
        "PER": who,
        "ADR": attrs["address"][who],
        "TEL": attrs["phone"][who],
        "EML": attrs["email"][who],
        "ACC": attrs["bank"][who],
        "VEH": attrs["vehicle"][who],
        "REP": world.repairer,
        "SOL": world.solicitor,
    }


def entity_counts(world: World) -> dict[str, int]:
    """How many entities of each id prefix exist. Address, phone, email, bank and vehicle ids all
    index the claimant table, because every claimant starts with one of each."""
    claimants = len(world.book.birth_year)
    suppliers = world.suppliers
    counts = dict.fromkeys(ID_PREFIXES, claimants)
    counts["REP"], counts["SOL"] = len(suppliers.repairer_names), len(suppliers.solicitor_names)
    return counts


def ident(prefix: str, ids: IntArray, numbers: dict[str, IntArray]) -> list[str | None]:
    """Entity ids such as PER-000042 from entity indices, with None where the entity is missing."""
    table = numbers[prefix]
    return [
        f"{prefix}-{table[value]:0{ID_WIDTH}d}" if value >= 0 else None for value in ids.tolist()
    ]


def names_of(names: list[str], ids: IntArray) -> list[str | None]:
    return [names[value] if value >= 0 else None for value in ids.tolist()]


def dates_of(days: IntArray) -> list[date]:
    return [EPOCH + timedelta(days=value) for value in days.tolist()]


def label_of(labels: tuple[str, ...], codes: IntArray) -> list[str | None]:
    return [labels[value] if value >= 0 else None for value in codes.tolist()]


def age_bands(birth_year: IntArray, loss_year: IntArray) -> list[str]:
    age = loss_year - birth_year
    index = np.clip(np.searchsorted(prm.AGE_BAND_EDGES, age, side="right") - 1, 0, None)
    return [prm.AGE_BAND_LABELS[value] for value in index.tolist()]


def claimant_columns(world: World, numbers: dict[str, IntArray]) -> dict[str, list[Any]]:
    """Claimant, contact and vehicle columns, one entry per claim."""
    book, who = world.book, world.claimant_of
    attrs = book.attrs
    dob = attrs["dob"][who]
    shown = np.where(dob >= 0, dob, book.birth_year[who])
    address, vehicle = attrs["address"][who], attrs["vehicle"][who]
    loss_year = np.array([day.year for day in dates_of(world.plan.days)], dtype=np.int64)
    return {
        "claimant_id": ident("PER", who, numbers),
        "claimant_name": claim_names(attrs, who),
        "claimant_dob_year": [None if value < 0 else value for value in dob.tolist()],
        "claimant_age_band": age_bands(shown, loss_year),
        "address_id": ident("ADR", address, numbers),
        "address_line": book.address_line[address].tolist(),
        "phone_id": ident("TEL", attrs["phone"][who], numbers),
        "email_id": ident("EML", attrs["email"][who], numbers),
        "bank_id": ident("ACC", attrs["bank"][who], numbers),
        "vehicle_id": ident("VEH", vehicle, numbers),
        "vehicle_reg": book.vehicle_reg[vehicle].tolist(),
        "vehicle_make": book.vehicle_make[vehicle].tolist(),
        "vehicle_model": book.vehicle_model[vehicle].tolist(),
        "vehicle_model_year": book.vehicle_year[vehicle].tolist(),
        "postcode_district": book.address_district[address].tolist(),
    }


def context_columns(world: World) -> dict[str, list[Any]]:
    """Columns borrowed from the real collision that gives each claim its context."""
    ctx = world.pool.frame[world.rows]
    return {
        "loss_hour": ctx["hour"].to_list(),
        "police_force": ctx["police_force"].to_list(),
        "road_type": ctx["road_type"].to_list(),
        "speed_limit": ctx["speed_limit"].to_list(),
        "junction_detail": ctx["junction_detail"].to_list(),
        "light_conditions": ctx["light_conditions"].to_list(),
        "weather": ctx["weather"].to_list(),
    }


def fact_columns(world: World, base: dict[str, list[Any]]) -> dict[str, list[Any]]:
    """One list per field of ``Facts``, in claim order."""
    plan, money = world.plan, world.money
    days = plan.days
    return {
        "claim_id": base["claim_id"],
        "claim_type": plan.claim_type.tolist(),
        "typology": plan.typology.tolist(),
        "trap": plan.trap.tolist(),
        "odd_traits": plan.odd_traits.tolist(),
        "ring": world.groups.ring.tolist(),
        "loss_date": dates_of(days),
        "reported_date": dates_of(days + money.report_lag),
        "inception_date": dates_of(days - money.inception_gap),
        "hour": base["loss_hour"],
        "amount": money.amount.tolist(),
        "name": base["claimant_name"],
        "forename": world.book.attrs["forename"][world.claimant_of].tolist(),
        "car": [
            f"{a} {b}" for a, b in zip(base["vehicle_make"], base["vehicle_model"], strict=True)
        ],
        "reg": base["vehicle_reg"],
        "declared": money.declared.tolist(),
        "injured": money.injured.tolist(),
        "attended": base["police_attended_claimed"],
        "force": base["police_force"],
        "road": base["road_type"],
        "speed": base["speed_limit"],
        "junction": base["junction_detail"],
        "light": base["light_conditions"],
        "weather": base["weather"],
        "repairer": names_of(world.suppliers.repairer_names, world.repairer),
        "solicitor": names_of(world.suppliers.solicitor_names, world.solicitor),
        "band": money.band.tolist(),
        "psychological": money.psychological.tolist(),
    }


def build_facts(world: World, base: dict[str, list[Any]]) -> list[Facts]:
    columns = fact_columns(world, base)
    names = list(columns)
    return [
        Facts(**dict(zip(names, row, strict=True))) for row in zip(*columns.values(), strict=True)
    ]


def base_columns(world: World, numbers: dict[str, IntArray]) -> dict[str, list[Any]]:
    """Columns every later stage reads: ids, dates, claimant, contact and context."""
    plan, money = world.plan, world.money
    attended = (plan.attendance != NOT_CLAIMED).tolist()
    return {
        "claim_id": world.claim_id,
        "split": [prm.SPLITS[code] for code in plan.split.tolist()],
        "claim_type": [prm.CLAIM_TYPES[code] for code in plan.claim_type.tolist()],
        "loss_date": dates_of(plan.days),
        "reported_date": dates_of(plan.days + money.report_lag),
        "policy_inception_date": dates_of(plan.days - money.inception_gap),
        "lat": world.lat.tolist(),
        "lon": world.lon.tolist(),
        "region": [REGIONS[code] for code in world.region.tolist()],
        "police_attended_claimed": attended,
        **context_columns(world),
        **claimant_columns(world, numbers),
    }


def supplier_columns(world: World, numbers: dict[str, IntArray]) -> dict[str, list[Any]]:
    suppliers = world.suppliers
    return {
        "repairer_id": ident("REP", world.repairer, numbers),
        "repairer_name": names_of(suppliers.repairer_names, world.repairer),
        "solicitor_id": ident("SOL", world.solicitor, numbers),
        "solicitor_name": names_of(suppliers.solicitor_names, world.solicitor),
        "payee_name": world.payee,
    }


def truth_columns(world: World) -> dict[str, list[Any]]:
    plan = world.plan
    ring = world.groups.ring
    return {
        "truth_is_fraud": (plan.typology >= 0).tolist(),
        "truth_typology": label_of(prm.TYPOLOGIES, plan.typology.astype(np.int64)),
        "truth_trap": label_of(prm.TRAPS, plan.trap.astype(np.int64)),
        "truth_ring_id": [f"RING-{value:04d}" if value >= 0 else None for value in ring.tolist()],
    }


def claims_frame(world: World, seed: int) -> tuple[pl.DataFrame, Texts]:
    """The claims table in its fixed column order, and the texts it carries."""
    plan = world.plan
    numbers = opaque_numbers(
        seed,
        claim_entities(world),
        entity_counts(world),
        plan.typology >= 0,
        plan.split == prm.SPLITS.index("train"),
    )
    base = base_columns(world, numbers)
    texts = build_texts(seed, build_facts(world, base), world.groups)
    money = world.money
    data = {
        **base,
        "amount_claimed": money.amount.tolist(),
        "amount_benchmark": money.benchmark.tolist(),
        "declared_occupants": money.declared.tolist(),
        "injured_count": money.injured.tolist(),
        **supplier_columns(world, numbers),
        "narrative": texts.narratives,
        "documents_json": texts.documents_json,
        **truth_columns(world),
    }
    lookup = world.lookup.rename(LOOKUP_RENAMES)
    frame = pl.DataFrame(data, strict=False).hstack(lookup)
    ordered = frame.select(CLAIM_SCHEMA.names()).cast(CLAIM_SCHEMA).sort(["loss_date", "claim_id"])
    return ordered, texts
