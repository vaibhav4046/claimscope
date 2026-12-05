"""Reference sanctions matcher (TypeScript twin: web/lib/aml/screen.ts and name-index.ts).

Stage 1, candidate generation: every name variant is indexed by distinct character trigram and
by token. A query pulls the top names by trigram Dice overlap plus every name sharing a rare
token, so a typo cannot hide a match and a common token cannot flood the scorer.
Stage 2, name scoring: each candidate gets a weighted blend of token-aligned Jaro-Winkler,
token-set coverage and trigram cosine (weights live in the index "matcher" block). The best
name of each entry represents it; weak aliases are discounted.
Stage 3, secondary identifiers: a birth year or country that the entry lists and the request
agrees with raises the score, an explicit disagreement lowers it, an unlisted or missing value
changes nothing. This is what keeps a very common name with the wrong birth year at "review".
"""

from __future__ import annotations

import copy
from dataclasses import dataclass
from typing import NamedTuple

from claimscope.aml.config import MatcherConfig
from claimscope.aml.normalise import normalise_name
from claimscope.aml.similarity import PreparedName, prepare, score_pair
from claimscope.aml.types import Entry, NameKind

MAX_MATCHES = 10


def blend_name_score(
    jaro_winkler: float, coverage: float, trigram: float, config: MatcherConfig
) -> float:
    """Weighted blend of the three signals, capped at 1."""
    blended = (
        config.weight_jaro_winkler * jaro_winkler
        + config.weight_coverage * coverage
        + config.weight_trigram * trigram
    )
    return min(1.0, blended)


@dataclass(frozen=True, slots=True)
class ScreenRequest:
    name: str
    dob_year: int | None = None
    country: str | None = None
    type: str | None = None


@dataclass(frozen=True, slots=True)
class NameRecord:
    entry_index: int
    name_index: int
    kind: NameKind
    prepared: PreparedName


@dataclass(frozen=True, slots=True)
class Scored:
    """Raw similarity components of one candidate name against the query."""

    record_id: int
    jaro_winkler: float
    coverage: float
    trigram: float


@dataclass(frozen=True, slots=True)
class ScreenMatch:
    entry_id: str
    list: str
    primary_name: str
    matched_name: str
    matched_kind: NameKind
    score: float
    name_score: float
    dob_match: bool | None
    country_match: bool | None
    type: str
    programs: tuple[str, ...]
    designated_on: str | None
    source_url: str


@dataclass(frozen=True, slots=True)
class ScreenResult:
    decision: str
    top_score: float
    matches: tuple[ScreenMatch, ...]
    review: float
    hit: float


def adjustment(state: bool | None, agree: float, disagree: float) -> float:
    if state is None:
        return 0.0
    return agree if state else -disagree


def dob_state(entry: Entry, request: ScreenRequest) -> bool | None:
    """True or False when the request and the entry both carry a birth year, else None."""
    if request.dob_year is None or not entry.dob_years:
        return None
    return request.dob_year in entry.dob_years


def country_state(entry: Entry, request: ScreenRequest) -> bool | None:
    """Country comparison against the entry's two-letter codes only; None when not comparable."""
    known = [code for code in entry.countries if len(code) == 2]
    if request.country is None or not known:
        return None
    return request.country.upper() in known


class _Ranked(NamedTuple):
    entry_index: int
    name_index: int
    name_score: float
    score: float
    dob_match: bool | None
    country_match: bool | None


class Matcher:
    """Entries plus the inverted indexes and the config that scores them."""

    def __init__(self, entries: list[Entry], config: MatcherConfig) -> None:
        self.entries = entries
        self.config = config
        self.records: list[NameRecord] = []
        self.trigram_postings: dict[str, list[int]] = {}
        self.token_postings: dict[str, list[int]] = {}
        for entry_index, entry in enumerate(entries):
            for name_index, name in enumerate(entry.names):
                record_id = len(self.records)
                prepared = prepare(name.normalised)
                self.records.append(NameRecord(entry_index, name_index, name.kind, prepared))
                for gram in prepared.trigrams:
                    self.trigram_postings.setdefault(gram, []).append(record_id)
                for token in set(prepared.tokens):
                    self.token_postings.setdefault(token, []).append(record_id)

    def with_config(self, config: MatcherConfig) -> Matcher:
        """Same indexes, different scoring settings. Candidate settings must not differ."""
        clone = copy.copy(self)
        clone.config = config
        return clone

    def candidate_ids(self, query: PreparedName, request_type: str | None) -> list[int]:
        config = self.config
        overlap: dict[int, int] = {}
        for gram in query.trigrams:
            for record_id in self.trigram_postings.get(gram, ()):
                overlap[record_id] = overlap.get(record_id, 0) + 1
        query_grams = len(query.trigrams)
        ranked: list[tuple[float, int]] = []
        for record_id, shared_grams in overlap.items():
            denominator = query_grams + len(self.records[record_id].prepared.trigrams)
            dice = 2 * shared_grams / denominator
            if dice >= config.min_dice:
                ranked.append((dice, record_id))
        ranked.sort(key=lambda item: (-item[0], item[1]))
        chosen = {record_id for _dice, record_id in ranked[: config.candidate_limit]}
        for token in set(query.tokens):
            posting = self.token_postings.get(token, ())
            if len(posting) <= config.rare_token_df:
                chosen.update(posting)
        return sorted(rid for rid in chosen if self._type_allowed(rid, request_type))

    def _type_allowed(self, record_id: int, request_type: str | None) -> bool:
        if request_type is None:
            return True
        entry_type = self.entries[self.records[record_id].entry_index].type
        return entry_type in (request_type, "unknown")

    def components(self, request: ScreenRequest) -> list[Scored]:
        """Stage 1 and the raw part of stage 2; independent of weights and thresholds."""
        query = prepare(normalise_name(request.name))
        if not query.tokens:
            return []
        scored: list[Scored] = []
        for record_id in self.candidate_ids(query, request.type):
            pair = score_pair(query, self.records[record_id].prepared)
            scored.append(Scored(record_id, pair.jaro_winkler, pair.coverage, pair.trigram))
        return scored

    def name_score(self, scored: Scored) -> float:
        """Blend of the three signals, with weak aliases discounted."""
        value = blend_name_score(scored.jaro_winkler, scored.coverage, scored.trigram, self.config)
        if self.records[scored.record_id].kind == "weak_alias":
            value = value * self.config.weak_alias_factor
        return value

    def finish(self, scored: list[Scored], request: ScreenRequest) -> ScreenResult:
        """Stages 2 and 3: pick each entry's best name, adjust by identifiers, decide."""
        best: dict[int, tuple[float, int]] = {}
        for item in scored:
            record = self.records[item.record_id]
            value = self.name_score(item)
            current = best.get(record.entry_index)
            if (
                current is None
                or value > current[0]
                or (value == current[0] and record.name_index < current[1])
            ):
                best[record.entry_index] = (value, record.name_index)
        ranked = [
            self._rank(index, value, name_index, request)
            for index, (value, name_index) in best.items()
        ]
        ranked.sort(key=lambda r: (-r.score, self.entries[r.entry_index].id))
        top = ranked[0].score if ranked else 0.0
        config = self.config
        decision = "hit" if top >= config.hit else "review" if top >= config.review else "clear"
        kept = [r for r in ranked if r.score >= config.review][:MAX_MATCHES]
        return ScreenResult(
            decision, top, tuple(self._to_match(r) for r in kept), config.review, config.hit
        )

    def _rank(
        self, entry_index: int, name_score: float, name_index: int, request: ScreenRequest
    ) -> _Ranked:
        entry = self.entries[entry_index]
        dob = dob_state(entry, request)
        country = country_state(entry, request)
        score = name_score
        score = score + adjustment(dob, self.config.dob_agree, self.config.dob_disagree)
        score = score + adjustment(country, self.config.country_agree, self.config.country_disagree)
        return _Ranked(entry_index, name_index, name_score, min(1.0, max(0.0, score)), dob, country)

    def _to_match(self, ranked: _Ranked) -> ScreenMatch:
        entry = self.entries[ranked.entry_index]
        name = entry.names[ranked.name_index]
        return ScreenMatch(
            entry_id=entry.id,
            list=entry.list,
            primary_name=entry.primary_name,
            matched_name=name.value,
            matched_kind=name.kind,
            score=ranked.score,
            name_score=ranked.name_score,
            dob_match=ranked.dob_match,
            country_match=ranked.country_match,
            type=entry.type,
            programs=entry.programs,
            designated_on=entry.designated_on,
            source_url=entry.source_url,
        )

    def screen(self, request: ScreenRequest) -> ScreenResult:
        return self.finish(self.components(request), request)


def result_to_json(result: ScreenResult) -> dict[str, object]:
    """ScreenResult in the camelCase shape of web/lib/contracts/aml.ts."""
    return {
        "decision": result.decision,
        "topScore": result.top_score,
        "matches": [
            {
                "entryId": m.entry_id,
                "list": m.list,
                "primaryName": m.primary_name,
                "matchedName": m.matched_name,
                "matchedKind": m.matched_kind,
                "score": m.score,
                "reasons": {
                    "nameScore": m.name_score,
                    "dobMatch": m.dob_match,
                    "countryMatch": m.country_match,
                },
                "type": m.type,
                "programs": list(m.programs),
                "designatedOn": m.designated_on,
                "sourceUrl": m.source_url,
            }
            for m in result.matches
        ],
        "thresholds": {"review": result.review, "hit": result.hit},
    }


def request_to_json(request: ScreenRequest) -> dict[str, object]:
    """ScreenRequest as a contract body: optional fields are omitted, not null."""
    body: dict[str, object] = {"name": request.name}
    if request.dob_year is not None:
        body["dobYear"] = request.dob_year
    if request.country is not None:
        body["country"] = request.country
    if request.type is not None:
        body["type"] = request.type
    return body
