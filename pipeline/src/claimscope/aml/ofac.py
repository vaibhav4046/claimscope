"""Parser for the OFAC Specially Designated Nationals list (SDN.CSV, ALT.CSV, ADD.CSV).

The legacy CSV exports have no header row. SDN.CSV columns: ent_num, SDN_Name, SDN_Type,
Program, Title, Call_Sign, Vess_type, Tonnage, GRT, Vess_flag, Vess_owner, Remarks. ALT.CSV holds
aliases (ent_num, alt_num, alt_type, alt_name, alt_remarks) and ADD.CSV addresses (ent_num,
add_num, address, city/state, country, add_remarks). Dates of birth and nationalities exist only
as free text inside Remarks. OFAC publishes no designation date in these files. Public domain
(US government work).
"""

from __future__ import annotations

import csv
import re
from collections import defaultdict
from pathlib import Path

from claimscope.aml.common import build_names, clean_text, years_in
from claimscope.aml.countries import country_code
from claimscope.aml.types import EntityType, Entry, NameKind

OFAC_BASE_URL = "https://sanctionslistservice.ofac.treas.gov/api/PublicationPreview/exports"
OFAC_DETAIL_URL = "https://sanctionssearch.ofac.treas.gov/Details.aspx?id="
MAX_SKIPPED_SHARE = 0.01

_TYPES: dict[str, EntityType] = {"individual": "person", "vessel": "vessel", "aircraft": "aircraft"}
_DOB = re.compile(r"(?:^|;\s*)(?:alt\.\s*)?DOB\s+([^;]+)", re.IGNORECASE)
_NATIONALITY = re.compile(
    r"(?:^|;\s*)(?:alt\.\s*)?(?:nationality|citizen)\s+([^;]+)", re.IGNORECASE
)
_BRACKET_SEPARATOR = re.compile(r"\]\s*\[")


def _blank(value: str) -> str:
    """OFAC prints the literal -0- where a field is empty."""
    stripped = value.strip()
    return "" if stripped == "-0-" else stripped


def _read_rows(path: Path, min_columns: int) -> list[list[str]]:
    """Rows with enough columns. The export ends with a lone control character that is skipped."""
    with path.open(encoding="latin-1", newline="") as handle:
        rows = list(csv.reader(handle))
    valid = [row for row in rows if len(row) >= min_columns]
    if rows and (len(rows) - len(valid)) / len(rows) > MAX_SKIPPED_SHARE:
        raise ValueError(f"{path.name}: more than 1 percent of rows are malformed")
    return valid


def _flip_surname_first(name: str) -> str:
    """OFAC prints people as 'SURNAME, Given'; reorder to 'Given SURNAME' for matching."""
    surname, comma, given = name.partition(",")
    return f"{given.strip()} {surname.strip()}" if comma and given.strip() else name


def _display_name(name: str, entity_type: EntityType) -> str:
    cleaned = clean_text(name)
    return _flip_surname_first(cleaned) if entity_type == "person" else cleaned


def _countries(remarks: str, address_countries: list[str]) -> tuple[str, ...]:
    raw = [m.strip() for m in _NATIONALITY.findall(remarks)] + address_countries
    return tuple(sorted({code for item in raw if (code := country_code(item)) is not None}))


def _index_rows(rows: list[list[str]], key_column: int = 0) -> dict[str, list[list[str]]]:
    grouped: dict[str, list[list[str]]] = defaultdict(list)
    for row in rows:
        grouped[row[key_column].strip()].append(row)
    return grouped


def parse_ofac(sdn_path: Path, alt_path: Path, add_path: Path) -> list[Entry]:
    """Every SDN entry with aliases, birth years, countries and programs attached."""
    aliases = _index_rows(_read_rows(alt_path, 4))
    addresses = _index_rows(_read_rows(add_path, 5))
    entries: list[Entry] = []
    for row in _read_rows(sdn_path, 12):
        ent_num = row[0].strip()
        entity_type = _TYPES.get(_blank(row[2]).lower(), "organisation")
        primary = _display_name(row[1], entity_type)
        variants: list[tuple[str, NameKind]] = [(primary, "primary")]
        variants += [
            (_display_name(alias[3], entity_type), "alias")
            for alias in aliases.get(ent_num, [])
            if _blank(alias[3])
        ]
        names = build_names(variants)
        if not ent_num or not names:
            continue
        remarks = row[11]
        address_countries = [_blank(add[4]) for add in addresses.get(ent_num, [])]
        programs = tuple(p for p in _BRACKET_SEPARATOR.split(_blank(row[3])) if p)
        entries.append(
            Entry(
                id=f"OFAC:{ent_num}",
                list="OFAC",
                type=entity_type,
                primary_name=names[0].value,
                names=names,
                dob_years=years_in(_DOB.findall(remarks)) if entity_type == "person" else (),
                countries=_countries(remarks, address_countries),
                programs=tuple(clean_text(p) for p in programs),
                designated_on=None,
                source_url=f"{OFAC_DETAIL_URL}{ent_num}",
            )
        )
    if not entries:
        raise ValueError(f"{sdn_path.name} produced no entries")
    return entries
