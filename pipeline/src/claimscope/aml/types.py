"""Plain data types for sanctions entries and the JSON shape of sanctions_index.json.

Python keeps snake_case names; the (de)serialisers map to the camelCase keys of the zod contract
in web/lib/contracts/aml.ts.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Literal, cast

NameKind = Literal["primary", "alias", "weak_alias", "original_script"]
EntityType = Literal["person", "organisation", "vessel", "aircraft", "unknown"]
ListId = Literal["UK", "OFAC"]


@dataclass(frozen=True, slots=True)
class NameVariant:
    value: str
    normalised: str
    kind: NameKind


@dataclass(frozen=True, slots=True)
class Entry:
    id: str
    list: ListId
    type: EntityType
    primary_name: str
    names: tuple[NameVariant, ...]
    dob_years: tuple[int, ...]
    countries: tuple[str, ...]
    programs: tuple[str, ...]
    designated_on: str | None
    source_url: str


def entry_to_json(entry: Entry) -> dict[str, Any]:
    return {
        "id": entry.id,
        "list": entry.list,
        "type": entry.type,
        "primaryName": entry.primary_name,
        "names": [
            {"value": n.value, "normalised": n.normalised, "kind": n.kind} for n in entry.names
        ],
        "dobYears": list(entry.dob_years),
        "countries": list(entry.countries),
        "programs": list(entry.programs),
        "designatedOn": entry.designated_on,
        "sourceUrl": entry.source_url,
    }


def entry_from_json(raw: dict[str, Any]) -> Entry:
    return Entry(
        id=str(raw["id"]),
        list=cast(ListId, raw["list"]),
        type=cast(EntityType, raw["type"]),
        primary_name=str(raw["primaryName"]),
        names=tuple(
            NameVariant(str(n["value"]), str(n["normalised"]), cast(NameKind, n["kind"]))
            for n in raw["names"]
        ),
        dob_years=tuple(int(y) for y in raw["dobYears"]),
        countries=tuple(str(c) for c in raw["countries"]),
        programs=tuple(str(p) for p in raw["programs"]),
        designated_on=None if raw["designatedOn"] is None else str(raw["designatedOn"]),
        source_url=str(raw["sourceUrl"]),
    )
