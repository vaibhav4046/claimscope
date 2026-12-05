"""Helpers shared by the UK and OFAC parsers."""

from __future__ import annotations

import re
from collections.abc import Iterable
from datetime import datetime

from claimscope.aml.normalise import normalise_name, tokens_of
from claimscope.aml.types import NameKind, NameVariant

_EM_AND_EN_DASH = {0x2014: "-", 0x2013: "-"}
_YEAR_PATTERN = re.compile(r"\b(1[89]\d{2}|20\d{2})\b")
_KIND_PRIORITY: dict[NameKind, int] = {
    "primary": 0,
    "alias": 1,
    "weak_alias": 2,
    "original_script": 3,
}


def clean_text(raw: str) -> str:
    """Collapse whitespace and replace dash punctuation so artifacts pass the repo style gate."""
    return " ".join(raw.translate(_EM_AND_EN_DASH).split())


def years_in(texts: Iterable[str]) -> tuple[int, ...]:
    """Distinct four-digit years (1800 to 2099) found in free-text birth dates, sorted."""
    return tuple(sorted({int(m) for text in texts for m in _YEAR_PATTERN.findall(text)}))


def parse_day_month_year(text: str) -> str | None:
    """ISO date from the UK style dd/mm/yyyy, or None when absent or malformed."""
    try:
        return datetime.strptime(text.strip(), "%d/%m/%Y").date().isoformat()
    except ValueError:
        return None


def build_names(variants: Iterable[tuple[str, NameKind]]) -> tuple[NameVariant, ...]:
    """Normalise, drop empties, dedupe on the normalised form, and demote one-word aliases.

    The strongest kind wins when two variants normalise identically. An alias that is a single
    token carries little identifying information, so it is marked weak and scored lower.
    """
    best: dict[str, NameVariant] = {}
    order: list[str] = []
    for value, kind in variants:
        cleaned = clean_text(value)
        normalised = normalise_name(cleaned)
        if not normalised:
            continue
        effective = kind
        if kind == "alias" and len(tokens_of(normalised)) == 1:
            effective = "weak_alias"
        existing = best.get(normalised)
        if existing is None:
            order.append(normalised)
            best[normalised] = NameVariant(cleaned, normalised, effective)
        elif _KIND_PRIORITY[effective] < _KIND_PRIORITY[existing.kind]:
            best[normalised] = NameVariant(existing.value, normalised, effective)
    return tuple(best[key] for key in order)
