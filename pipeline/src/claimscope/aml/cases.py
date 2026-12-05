"""Benchmark query sets: perturbed real names, random synthetic names and hard negatives.

Entries are split in two halves by a seeded shuffle. The "tune" half picks matcher weights and
thresholds, the "test" half reports the metrics, so the numbers in metrics_aml.json are not
fitted to the queries they are measured on. Both halves screen against the full lists.

Hard negatives are very common names (borne by three or more list entries) paired with a birth
year or country that disagrees with every holder of the name. Only names whose holders all list
the identifier in question are used, because an identifier the list does not hold cannot
disagree with anything.
"""

from __future__ import annotations

import random
from dataclasses import dataclass

from claimscope.aml.bench_names import random_person_name
from claimscope.aml.match import ScreenRequest
from claimscope.aml.normalise import normalise_name
from claimscope.aml.perturb import PERTURBATIONS, perturb
from claimscope.aml.pool import common_name_groups, two_letter_countries
from claimscope.aml.types import Entry

POSITIVES_PER_TYPE = 150
RANDOM_NEGATIVES = 1500
HARD_NEGATIVES = 300
PERSON_SHARE = 0.75
CLAIMANT_COUNTRIES = ("GB", "IE", "PL", "RO", "IN", "PK", "DE", "FR", "ES", "IT", "NG", "LT")
YEAR_MARGIN = 3
MAX_ATTEMPTS = 60


@dataclass(frozen=True, slots=True)
class QueryCase:
    kind: str
    label: str
    request: ScreenRequest
    source_entry: int | None
    half: str
    covered: bool = False


def _token_key(normalised: str) -> tuple[str, ...]:
    return tuple(sorted(normalised.split()))


def is_normalisation_covered(query: str, entry: Entry) -> bool:
    """True when normalising the query already gives a name the list holds for this entry.

    Case, punctuation, accents, honorifics, script and word order are what the normaliser and
    the matcher's order-insensitive token alignment undo, so a covered positive tests those and
    not fuzzy matching. A query that is a listed alias, verbatim, is covered by construction.
    """
    key = _token_key(normalise_name(query))
    return any(_token_key(name.normalised) == key for name in entry.names)


def _optional_identifiers(
    entry: Entry, rng: random.Random
) -> tuple[int | None, str | None, str | None]:
    """Birth year, country and entity type the payee supplies, each present half the time."""
    year = rng.choice(entry.dob_years) if entry.dob_years and rng.random() < 0.5 else None
    countries = two_letter_countries(entry)
    country = rng.choice(countries) if countries and rng.random() < 0.5 else None
    kind = entry.type if entry.type in ("person", "organisation") and rng.random() < 0.5 else None
    return year, country, kind


def _eligible(entries: list[Entry], indices: list[int]) -> tuple[list[int], list[int]]:
    """Entry indices that can seed positives, split into persons and organisations."""
    persons: list[int] = []
    organisations: list[int] = []
    for index in indices:
        entry = entries[index]
        if entry.type in ("person", "organisation") and any(n.value.isascii() for n in entry.names):
            (persons if entry.type == "person" else organisations).append(index)
    return persons, organisations


def _positive(
    entries: list[Entry],
    persons: list[int],
    organisations: list[int],
    label: str,
    *,
    rng: random.Random,
    half: str,
) -> QueryCase | None:
    for _attempt in range(MAX_ATTEMPTS):
        pool = persons if rng.random() < PERSON_SHARE or not organisations else organisations
        index = rng.choice(pool)
        entry = entries[index]
        query = perturb(entry, label, rng)
        if query is None:
            continue
        year, country, kind = _optional_identifiers(entry, rng)
        request = ScreenRequest(query, year, country, kind)
        covered = is_normalisation_covered(query, entry)
        return QueryCase("positive", label, request, index, half, covered)
    return None


def _positives(
    entries: list[Entry], indices: list[int], half: str, rng: random.Random
) -> list[QueryCase]:
    persons, organisations = _eligible(entries, indices)
    cases: list[QueryCase] = []
    for label in PERTURBATIONS:
        for _ in range(POSITIVES_PER_TYPE):
            case = _positive(entries, persons, organisations, label, rng=rng, half=half)
            if case is not None:
                cases.append(case)
    return cases


def _random_negatives(listed: set[str], half: str, rng: random.Random) -> list[QueryCase]:
    cases: list[QueryCase] = []
    while len(cases) < RANDOM_NEGATIVES:
        name = random_person_name(rng)
        if normalise_name(name) in listed:
            continue
        year = rng.randint(1950, 2005) if rng.random() < 0.5 else None
        country = rng.choice(CLAIMANT_COUNTRIES) if rng.random() < 0.5 else None
        kind = "person" if rng.random() < 0.5 else None
        cases.append(
            QueryCase(
                "random_negative", "random", ScreenRequest(name, year, country, kind), None, half
            )
        )
    return cases


def _mismatching_year(years: set[int], rng: random.Random) -> int:
    while True:
        year = rng.randint(1940, 2005)
        if all(abs(year - other) >= YEAR_MARGIN for other in years):
            return year


def _hard_negatives(
    groups: list[tuple[str, list[Entry]]], half: str, rng: random.Random
) -> list[QueryCase]:
    usable: list[tuple[str, list[Entry], list[str]]] = []
    for key, holders in groups:
        has_year = all(h.dob_years for h in holders)
        has_country = all(two_letter_countries(h) for h in holders)
        kinds = (["dob"] if has_year else []) + (["country"] if has_country else [])
        kinds += ["both"] if has_year and has_country else []
        if kinds:
            usable.append((key, holders, kinds))
    cases: list[QueryCase] = []
    for _ in range(HARD_NEGATIVES if usable else 0):
        key, holders, kinds = rng.choice(usable)
        kind = rng.choice(kinds)
        spelled = sorted(
            {
                n.normalised
                for h in holders
                for n in h.names
                if n.kind != "original_script" and " ".join(sorted(n.normalised.split())) == key
            }
        )
        name = " ".join(w.capitalize() for w in rng.choice(spelled).split())
        years = {y for h in holders for y in h.dob_years}
        listed = {c for h in holders for c in two_letter_countries(h)}
        year = _mismatching_year(years, rng) if kind in ("dob", "both") else None
        pick = [c for c in CLAIMANT_COUNTRIES if c not in listed]
        country = rng.choice(pick) if kind in ("country", "both") and pick else None
        request = ScreenRequest(name, year, country, "person")
        cases.append(QueryCase("hard_negative", kind, request, None, half))
    return cases


def build_cases(entries: list[Entry], seed: int) -> list[QueryCase]:
    """Every benchmark query, tagged with its half. Deterministic for a given seed."""
    rng = random.Random(seed)
    order = list(range(len(entries)))
    rng.shuffle(order)
    cut = len(order) // 2
    halves = {"tune": order[:cut], "test": order[cut:]}
    listed = {n.normalised for e in entries for n in e.names}
    groups = list(common_name_groups(entries).items())
    rng.shuffle(groups)
    group_halves = {"tune": groups[::2], "test": groups[1::2]}
    cases: list[QueryCase] = []
    for half in ("tune", "test"):
        cases += _positives(entries, sorted(halves[half]), half, rng)
        cases += _random_negatives(listed, half, rng)
        cases += _hard_negatives(group_halves[half], half, rng)
    return cases
