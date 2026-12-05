"""Golden vectors that pin the TypeScript matcher to this reference implementation.

web/tests/aml_parity.test.ts replays every vector through web/lib/aml and requires exact strings
and decisions and scores equal to 1e-9. The fixture records the index version it was made from,
so a stale fixture fails with a clear message instead of a confusing mismatch.
"""

# ruff: noqa: RUF001  (confusable characters are the point of these test inputs)

from __future__ import annotations

import json
import random
from pathlib import Path
from typing import Any

from claimscope.aml.bench import SEED
from claimscope.aml.cases import QueryCase, build_cases
from claimscope.aml.index_io import SanctionsData, read_index
from claimscope.aml.match import (
    Matcher,
    ScreenRequest,
    blend_name_score,
    request_to_json,
    result_to_json,
)
from claimscope.aml.normalise import normalise_name
from claimscope.aml.similarity import prepare, score_pair
from claimscope.paths import REPO_ROOT

GOLDEN_PATH = REPO_ROOT / "web" / "tests" / "fixtures" / "aml_golden.json"
NORMALISER_SAMPLES = 120
PAIR_SAMPLES = 80
SCREEN_SAMPLES = 48

HAND_NORMALISER = (
    "Dr. Владимир Путин", "ΑΛΕΞΑΝΔΡΟΣ Παπαδόπουλος", "Mr. John O'Brien-Smith",
    "  multiple   spaces  ",
    "MÜLLER, Hans-Jürgen", "Søren Ångström", "Łukasz Żółć", "Đorđe Đokić", "Ünal Çağlar",
    "ｆｕｌｌｗｉｄｔｈ Ｎａｍｅ", "ﬁancé", "Straße", "O’Neil", "Ma`ruf",
    "Sheikh Mohammed bin Rashid",
    "Prof. Dr. Ayatollah", "Mr", "...", "", "   ", "12345", "Юрий Ёлкин Йорк", "Київ Їжак Ґанок",
    "Мілан Ђорђевић", "Қайрат Нұрғалиев", "Ω Ψ Φ", "ά έ ή ί ό ύ ώ ΐ ΰ", "李小龍", "محمد الأحمد",
    "Smith & Sons Ltd.", "A.B.C. Trading Co.", "JOSÉ María", "Nguyễn Văn Thành", "Mc Donald",
    "d'Artagnan", "naïve café", "İstanbul", "Ǆ ǆ ǅ", "Ælfred Œdipus", "Þór Ðorn", "ıı Ħalil Ŋ",
    "Haji Mullah General", "col. maj. gen. smith", "Al-Qaida (AQ)", "x/y\\z|w", "tab\tname\nline",
    "ABC123 Corp-9", "ĳ ǈ ǌ", "Σίσυφος ὁ Κορίνθιος", "Ъ Ь ъ ь", "Ѣ Ѳ Ѵ", "N\N{COMBINING TILDE}ame",
)  # fmt: skip

HAND_SCREENS: tuple[dict[str, Any], ...] = (
    {"name": "Vladimir Putin"}, {"name": "Putin Vladimir Vladimirovich", "dobYear": 1952},
    {"name": "Vladmir Putni", "dobYear": 1952, "country": "RU"}, {"name": "V. Putin"},
    {"name": "Владимир Путин", "country": "ru"}, {"name": "John Smith"},
    {"name": "Mohammed Ali"}, {"name": "Mohammed Ali", "dobYear": 1990, "country": "GB"},
    {"name": "Abid Khan", "dobYear": 1982, "country": "PK"}, {"name": "Abid Khan", "dobYear": 1990},
    {"name": "Abid Khan", "country": "GB"}, {"name": "Dr. Ayman al-Zawahiri", "type": "person"},
    {"name": "Ayman al-Zawahiri", "type": "organisation"}, {"name": "..."}, {"name": "Mr"},
    {"name": "Al Aqsa Foundation", "type": "organisation"}, {"name": "Kim Chol Yong"},
)  # fmt: skip


def _normaliser_vectors(data: SanctionsData, rng: random.Random) -> list[dict[str, str]]:
    sampled = [
        name.value for e in rng.sample(data.entries, NORMALISER_SAMPLES) for name in e.names[:1]
    ]
    inputs = list(HAND_NORMALISER) + sampled
    return [{"input": text, "output": normalise_name(text)} for text in inputs]


def _pair_vectors(
    matcher: Matcher, cases: list[QueryCase], rng: random.Random
) -> list[dict[str, Any]]:
    positives = [c for c in cases if c.kind == "positive"]
    pairs: list[tuple[str, str]] = [
        ("Mohammed Ali", "Ali Mohammed"),
        ("V Putin", "Vladimir Putin"),
        ("", "x"),
    ]
    for case in rng.sample(positives, PAIR_SAMPLES // 2):
        entry = matcher.entries[case.source_entry or 0]
        pairs.append((case.request.name, entry.names[0].value))
    for case in rng.sample(cases, PAIR_SAMPLES // 2):
        other = matcher.entries[rng.randrange(len(matcher.entries))]
        pairs.append((case.request.name, other.names[0].value))
    vectors: list[dict[str, Any]] = []
    for first, second in pairs:
        pair = score_pair(prepare(normalise_name(first)), prepare(normalise_name(second)))
        blended = blend_name_score(pair.jaro_winkler, pair.coverage, pair.trigram, matcher.config)
        vectors.append(
            {
                "a": first,
                "b": second,
                "jaroWinkler": pair.jaro_winkler,
                "coverage": pair.coverage,
                "trigram": pair.trigram,
                "nameScore": blended,
            }
        )
    return vectors


def _screen_vectors(
    matcher: Matcher, cases: list[QueryCase], rng: random.Random
) -> list[dict[str, Any]]:
    requests: list[dict[str, Any]] = list(HAND_SCREENS)
    by_kind = {kind: [c for c in cases if c.kind == kind] for kind in ("positive", "hard_negative")}
    chosen = rng.sample(by_kind["positive"], SCREEN_SAMPLES // 2) + rng.sample(
        by_kind["hard_negative"], SCREEN_SAMPLES // 4
    )
    chosen += rng.sample([c for c in cases if c.kind == "random_negative"], SCREEN_SAMPLES // 4)
    requests += [request_to_json(c.request) for c in chosen]
    vectors: list[dict[str, Any]] = []
    for body in requests:
        request = ScreenRequest(
            name=str(body["name"]),
            dob_year=body.get("dobYear"),
            country=body.get("country"),
            type=body.get("type"),
        )
        vectors.append({"request": body, "result": result_to_json(matcher.screen(request))})
    return vectors


def build_golden(data: SanctionsData) -> dict[str, Any]:
    rng = random.Random(SEED + 1)
    matcher = Matcher(data.entries, data.config)
    cases = build_cases(data.entries, SEED)
    return {
        "indexVersion": data.version,
        "normaliser": _normaliser_vectors(data, rng),
        "pairs": _pair_vectors(matcher, cases, rng),
        "screens": _screen_vectors(matcher, cases, rng),
    }


def write_golden(path: Path = GOLDEN_PATH) -> dict[str, int]:
    """Regenerate the fixture from the current index and return the vector counts."""
    golden = build_golden(read_index())
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(golden, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return {key: len(value) for key, value in golden.items() if isinstance(value, list)}
