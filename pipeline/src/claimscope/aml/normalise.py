"""Name normaliser shared with web/lib/aml/normalise.ts.

Both implementations read web/lib/aml/shared.json (transliteration table, honorifics and the
similarity constants), so the Python reference and the TypeScript runtime cannot drift apart on
data. Behaviour is pinned by golden vectors in web/tests/fixtures/aml_golden.json.

Pipeline: lowercase, transliterate through the table, NFKD, drop combining marks, turn every
character that is not a letter or digit into a space, split, drop honorific tokens.
The table runs before NFKD on purpose: NFKD would otherwise split a Cyrillic short i or a Greek
accented vowel into base letter plus mark and lose the intended romanisation.
"""

from __future__ import annotations

import json
import unicodedata
from dataclasses import dataclass
from functools import lru_cache

from claimscope.paths import REPO_ROOT

SHARED_PATH = REPO_ROOT / "web" / "lib" / "aml" / "shared.json"


@dataclass(frozen=True)
class Shared:
    translit: dict[str, str]
    honorifics: frozenset[str]
    initial_similarity: float
    jw_prefix_scale: float
    jw_boost_threshold: float


@lru_cache(maxsize=1)
def shared() -> Shared:
    raw = json.loads(SHARED_PATH.read_text(encoding="utf-8"))
    return Shared(
        translit=dict(raw["translit"]),
        honorifics=frozenset(raw["honorifics"]),
        initial_similarity=float(raw["initialSimilarity"]),
        jw_prefix_scale=float(raw["jaroWinklerPrefixScale"]),
        jw_boost_threshold=float(raw["jaroWinklerBoostThreshold"]),
    )


def normalise_name(raw: str) -> str:
    """Canonical comparison form of a personal or organisation name."""
    config = shared()
    table = config.translit
    mapped = "".join(table.get(ch, ch) for ch in raw.lower())
    kept: list[str] = []
    for ch in unicodedata.normalize("NFKD", mapped):
        category = unicodedata.category(ch)[0]
        if category == "M":
            continue
        kept.append(ch if category in "LN" else " ")
    words = "".join(kept).split()
    stripped = [word for word in words if word not in config.honorifics]
    return " ".join(stripped or words)


def tokens_of(normalised: str) -> tuple[str, ...]:
    """Tokens of an already normalised name."""
    return tuple(normalised.split()) if normalised else ()
