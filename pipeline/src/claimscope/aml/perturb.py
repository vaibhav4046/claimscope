"""Name perturbations for the benchmark's positives.

Each function takes the display tokens of a real list name and returns a query string, or None
when the name cannot be perturbed that way (too few tokens, no alias, no applicable rule). The
case_punctuation perturbation is designed to be erased by normalisation, so it tests the
normaliser as much as the matcher.
"""

from __future__ import annotations

import random
import string
from collections.abc import Callable

from claimscope.aml.types import Entry

PERTURBATIONS: tuple[str, ...] = (
    "typo",
    "token_swap",
    "dropped_token",
    "dropped_middle",
    "initials",
    "transliteration",
    "alias",
    "case_punctuation",
)
MIN_TYPO_TOKEN_LENGTH = 4
_TRANSLITERATION_RULES: tuple[tuple[str, str], ...] = (
    ("mohammed", "muhammad"), ("mohamed", "muhammad"), ("muhammad", "mohammed"),
    ("ahmed", "ahmad"), ("ahmad", "ahmed"), ("abdul", "abd al"), ("yu", "iu"), ("ya", "ia"),
    ("kh", "h"), ("ph", "f"), ("ou", "u"), ("ee", "i"), ("ck", "k"), ("sh", "s"), ("zh", "j"),
    ("ts", "c"), ("w", "v"), ("v", "w"), ("y", "i"), ("i", "y"), ("aa", "a"), ("oo", "u"),
    ("ov", "off"), ("ev", "eff"), ("sky", "ski"), ("ii", "y"),
)  # fmt: skip
_ACCENTED = {
    "e": "\N{LATIN SMALL LETTER E WITH ACUTE}",
    "a": "\N{LATIN SMALL LETTER A WITH GRAVE}",
    "o": "\N{LATIN SMALL LETTER O WITH DIAERESIS}",
    "u": "\N{LATIN SMALL LETTER U WITH DIAERESIS}",
}


def _edit_token(token: str, rng: random.Random) -> str:
    """One random character edit that is guaranteed to change the token."""
    for _attempt in range(8):
        pos = rng.randrange(len(token))
        operation = rng.choice(("substitute", "delete", "insert", "transpose"))
        if operation == "substitute":
            letters = string.ascii_lowercase.replace(token[pos].lower(), "")
            edited = token[:pos] + rng.choice(letters) + token[pos + 1 :]
        elif operation == "delete":
            edited = token[:pos] + token[pos + 1 :]
        elif operation == "insert":
            edited = token[:pos] + rng.choice(string.ascii_lowercase) + token[pos:]
        else:
            edited = (
                token[:pos] + token[pos + 1 : pos + 2] + token[pos : pos + 1] + token[pos + 2 :]
            )
        if edited != token:
            return edited
    return token[:-1]


def typo(tokens: list[str], rng: random.Random) -> str | None:
    eligible = [i for i, t in enumerate(tokens) if len(t) >= MIN_TYPO_TOKEN_LENGTH and t.isalpha()]
    if not eligible:
        return None
    edited = list(tokens)
    for _edit in range(1 if rng.random() < 0.7 else 2):
        position = rng.choice(eligible)
        edited[position] = _edit_token(edited[position], rng)
    return " ".join(edited)


def token_swap(tokens: list[str], rng: random.Random) -> str | None:
    if len(tokens) < 2:
        return None
    first, second = rng.sample(range(len(tokens)), 2)
    swapped = list(tokens)
    swapped[first], swapped[second] = swapped[second], swapped[first]
    return " ".join(swapped)


def dropped_token(tokens: list[str], rng: random.Random) -> str | None:
    if len(tokens) < 3:
        return None
    return " ".join(tokens[1:] if rng.random() < 0.5 else tokens[:-1])


def dropped_middle(tokens: list[str], rng: random.Random) -> str | None:
    if len(tokens) < 3:
        return None
    position = rng.randrange(1, len(tokens) - 1)
    return " ".join(tokens[:position] + tokens[position + 1 :])


def initials(tokens: list[str], rng: random.Random) -> str | None:
    given = [i for i, t in enumerate(tokens[:-1]) if len(t) > 1 and t[0].isalpha()]
    if not given:
        return None
    replace = given if rng.random() < 0.3 else [rng.choice(given)]
    dot = "." if rng.random() < 0.5 else ""
    return " ".join(f"{t[0]}{dot}" if i in replace else t for i, t in enumerate(tokens))


def transliteration(tokens: list[str], rng: random.Random) -> str | None:
    text = " ".join(tokens).lower()
    rules = list(_TRANSLITERATION_RULES)
    rng.shuffle(rules)
    applied = 0
    for old, new in rules:
        if old in text:
            text = text.replace(old, new, 1)
            applied += 1
            if applied == 2:
                break
    return text if applied and text != " ".join(tokens).lower() else None


def case_punctuation(tokens: list[str], rng: random.Random) -> str | None:
    text = " ".join(tokens)
    choice = rng.randrange(5)
    if choice == 0:
        return text.upper()
    if choice == 1:
        return text.lower()
    if choice == 2 and len(tokens) >= 2:
        return f"{tokens[-1].upper()}, {' '.join(tokens[:-1])}"
    if choice == 3:
        return "  ".join(f"{t}." if len(t) <= 2 else t for t in tokens)
    lowered = text.lower()
    for plain, accented in _ACCENTED.items():
        if plain in lowered:
            return lowered.replace(plain, accented, 1)
    return text.title()


Perturbation = Callable[[list[str], random.Random], str | None]
TOKEN_PERTURBATIONS: dict[str, Perturbation] = {
    "typo": typo,
    "token_swap": token_swap,
    "dropped_token": dropped_token,
    "dropped_middle": dropped_middle,
    "initials": initials,
    "transliteration": transliteration,
    "case_punctuation": case_punctuation,
}


def alias_query(entry: Entry, rng: random.Random) -> str | None:
    """A different name that the list itself holds for this entry, unmodified."""
    aliases = [
        n.value for n in entry.names if n.kind in ("alias", "weak_alias") and n.value.isascii()
    ]
    return rng.choice(aliases) if aliases else None


def perturb(entry: Entry, label: str, rng: random.Random) -> str | None:
    """Query text for one positive, or None when this entry cannot take this perturbation."""
    if label == "alias":
        return alias_query(entry, rng)
    primary = next((n for n in entry.names if n.kind == "primary"), None)
    if primary is None or not primary.value.isascii():
        return None
    query = TOKEN_PERTURBATIONS[label](primary.value.split(), rng)
    return None if query is None or not query.strip() else query
