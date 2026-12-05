"""Invented sanctions entries shared by the AML tests: none of these people exist."""

from __future__ import annotations

from claimscope.aml.common import build_names
from claimscope.aml.types import EntityType, Entry, NameKind


def make_entry(
    entry_id: str,
    primary: str,
    aliases: tuple[str, ...] = (),
    dob_years: tuple[int, ...] = (),
    countries: tuple[str, ...] = (),
    *,
    entry_type: EntityType = "person",
) -> Entry:
    variants: list[tuple[str, NameKind]] = [(primary, "primary")]
    variants += [(alias, "alias") for alias in aliases]
    names = build_names(variants)
    return Entry(
        id=entry_id,
        list="UK",
        type=entry_type,
        primary_name=names[0].value,
        names=names,
        dob_years=dob_years,
        countries=countries,
        programs=("Test",),
        designated_on="2020-01-01",
        source_url="https://example.test/list",
    )


ENTRIES = [
    make_entry("T:1", "Boris Ivanovich Karelin", ("Bob Karelin",), (1961,), ("RU",)),
    make_entry("T:2", "Anatoly Verhoeven", (), (1975,), ("NL",)),
    make_entry("T:3", "Northstar Shipping Company", (), (), ("PA",), entry_type="organisation"),
    make_entry("T:4", "Mohammed Hassan", (), (1960,), ("IQ",)),
    make_entry("T:5", "Hassan Mohammed", (), (1971,), ("SY",)),
    make_entry("T:6", "Mohammed Al Hassan", (), (1982,), ("YE",)),
]
