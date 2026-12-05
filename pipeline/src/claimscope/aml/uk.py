"""Parser for the UK Sanctions List (FCDO), XML edition.

Why XML and not the CSV: the CSV repeats a designation once per name, address and date of birth
combination (58,995 rows for 6,475 designations, 50 MB). The XML holds one element per
designation with all aliases (with a quality flag), dates of birth, nationalities, addresses,
regime and designation date, so it is smaller and unambiguous. Licence: Open Government
Licence v3.0.
"""

from __future__ import annotations

import re
import xml.etree.ElementTree as ET
from pathlib import Path

from claimscope.aml.common import build_names, clean_text, parse_day_month_year, years_in
from claimscope.aml.countries import country_code
from claimscope.aml.types import EntityType, Entry, NameKind

UK_XML_URL = "https://sanctionslist.fcdo.gov.uk/docs/UK-Sanctions-List.xml"

_ENTITY_TYPES: dict[str, EntityType] = {
    "individual": "person",
    "entity": "organisation",
    "ship": "vessel",
}
_NAME_PARTS = ("Name1", "Name2", "Name3", "Name4", "Name5", "Name6")


def short_regime(name: str) -> str:
    """Readable regime label: 'The Russia (Sanctions) (EU Exit) Regulations 2019' -> 'Russia'."""
    text = re.sub(r"^The\s+", "", clean_text(name))
    text = re.sub(r"\s*Regulations \d{4}$", "", text).replace("(EU Exit)", "")
    text = re.sub(r"\s*\(Sanctions\)", "", text)
    text = re.sub(r"\s*Sanctions$", "", text)
    text = text.replace("United Nations Sanctions", "United Nations")
    text = text.replace("International Sanctions", "International")
    return " ".join(text.split())


def _text(element: ET.Element, path: str) -> str:
    return (element.findtext(path) or "").strip()


def _name_kind(name_type: str, strength: str, is_first_primary: bool) -> NameKind:
    lowered = name_type.lower()
    if lowered == "primary name" and is_first_primary:
        return "primary"
    if lowered == "alias" and strength.lower().startswith("low"):
        return "weak_alias"
    return "alias"


def _collect_names(designation: ET.Element) -> list[tuple[str, NameKind]]:
    variants: list[tuple[str, NameKind]] = []
    seen_primary = False
    for name in designation.iterfind("Names/Name"):
        full = " ".join(part for part in (_text(name, p) for p in _NAME_PARTS) if part)
        kind = _name_kind(_text(name, "NameType"), _text(name, "AliasStrength"), not seen_primary)
        seen_primary = seen_primary or kind == "primary"
        variants.append((full, kind))
    for script in designation.iterfind("NonLatinNames/NonLatinName/NameNonLatinScript"):
        if script.text and script.text.strip():
            variants.append((script.text, "original_script"))
    return variants


def _collect_countries(designation: ET.Element) -> tuple[str, ...]:
    paths = (
        "IndividualDetails/Individual/Nationalities/Nationality",
        "IndividualDetails/Individual/BirthDetails/Location/CountryOfBirth",
        "Addresses/Address/AddressCountry",
    )
    codes = {
        code
        for path in paths
        for node in designation.iterfind(path)
        if (code := country_code(node.text or "")) is not None
    }
    return tuple(sorted(codes))


def parse_designation(designation: ET.Element) -> Entry | None:
    """One Designation element to an Entry, or None when it has no usable identifier or name."""
    unique_id = _text(designation, "UniqueID")
    names = build_names(_collect_names(designation))
    if not unique_id or not names:
        return None
    dob_texts = [
        node.text or "" for node in designation.iterfind("IndividualDetails/Individual/DOBs/DOB")
    ]
    kind = _text(designation, "IndividualEntityShip").lower()
    regime = _text(designation, "RegimeName")
    primary = next((n for n in names if n.kind == "primary"), names[0])
    return Entry(
        id=f"UK:{unique_id}",
        list="UK",
        type=_ENTITY_TYPES.get(kind, "unknown"),
        primary_name=primary.value,
        names=names,
        dob_years=years_in(dob_texts),
        countries=_collect_countries(designation),
        programs=(short_regime(regime),) if regime else (),
        designated_on=parse_day_month_year(_text(designation, "DateDesignated")),
        source_url=UK_XML_URL,
    )


def parse_uk(path: Path) -> tuple[list[Entry], str]:
    """All designations in the XML file and the list's own generation date (ISO)."""
    entries: list[Entry] = []
    as_of: str | None = None
    for _event, element in ET.iterparse(path, events=("end",)):
        if element.tag == "DateGenerated":
            as_of = parse_day_month_year(element.text or "")
        elif element.tag == "Designation":
            entry = parse_designation(element)
            if entry is not None:
                entries.append(entry)
            element.clear()
    if as_of is None:
        raise ValueError(f"{path.name} has no parsable DateGenerated element")
    if not entries:
        raise ValueError(f"{path.name} produced no designations")
    return entries, as_of
