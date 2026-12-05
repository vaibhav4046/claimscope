"""Very common names on the sanctions lists, for the simulator and the hard-negative benchmark.

A "common name" is a Latin-script person name (two or more tokens) that is borne by at least
three distinct list entries. Token order is ignored when grouping, because the lists print the
same name as "Kim Chol Yong" and "Chol Kim Yong". Strict same-order grouping yields only 28
names (69 items) on the current lists, which is too few for the simulator's name-collision
cohort, so the order-insensitive grouping is used and the pool is expanded to up to five birth
years and five countries per entry. Items sharing a name are the entries that bear it.
"""

from __future__ import annotations

import json
import re
from collections import defaultdict
from pathlib import Path
from typing import Any

from claimscope.aml.types import Entry
from claimscope.paths import INTERIM_DIR

POOL_PATH = INTERIM_DIR / "name_collision_pool.json"
MIN_HOLDERS = 3
MAX_PER_ENTRY = 5
_LATIN_NAME = re.compile(r"^[a-z0-9]+( [a-z0-9]+)+$")


def two_letter_countries(entry: Entry) -> list[str]:
    return [code for code in entry.countries if len(code) == 2]


def common_name_groups(entries: list[Entry]) -> dict[str, list[Entry]]:
    """Entries grouped by order-insensitive normalised person name, keeping groups of 3 or more."""
    holders: dict[str, dict[str, Entry]] = defaultdict(dict)
    for entry in entries:
        if entry.type != "person":
            continue
        for name in entry.names:
            if name.kind != "original_script" and _LATIN_NAME.match(name.normalised):
                key = " ".join(sorted(name.normalised.split()))
                holders[key][entry.id] = entry
    return {
        key: sorted(found.values(), key=lambda e: e.id)
        for key, found in sorted(holders.items())
        if len(found) >= MIN_HOLDERS
    }


def _is_identifiable(entry: Entry) -> bool:
    return bool(entry.dob_years) or bool(two_letter_countries(entry))


def build_pool(entries: list[Entry]) -> list[dict[str, Any]]:
    """Pool items {name, dobYear, country}; both identifiers belong to one entry with the name."""
    items: set[tuple[str, int | None, str | None]] = set()
    for key, group in common_name_groups(entries).items():
        if not all(_is_identifiable(entry) for entry in group):
            continue
        for entry in group:
            years: list[int | None] = [*entry.dob_years[:MAX_PER_ENTRY]] or [None]
            countries: list[str | None] = [*two_letter_countries(entry)[:MAX_PER_ENTRY]] or [None]
            for name in entry.names:
                if name.kind == "original_script" or not _LATIN_NAME.match(name.normalised):
                    continue
                if " ".join(sorted(name.normalised.split())) != key:
                    continue
                display = " ".join(word.capitalize() for word in name.normalised.split())
                items.update((display, year, country) for year in years for country in countries)
    ordered = sorted(items, key=lambda i: (i[0], -1 if i[1] is None else i[1], i[2] or ""))
    return [{"name": n, "dobYear": y, "country": c} for n, y, c in ordered]


def write_pool(pool: list[dict[str, Any]], path: Path = POOL_PATH) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(pool, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    return path
