"""Reference tokeniser and stemmer. web/lib/law/tokens.ts and stem.ts must behave identically.

Tokens are ASCII runs of letters and digits, lowercased. Single characters and stopwords are
dropped. Words made only of letters go through the Porter stemmer (snowballstemmer's ``porter``),
which conflates insure, insurer, insured and insurance. Tokens with a digit, such as 339zb or 2015,
are kept as they are. Restricting to ASCII keeps both languages independent of Unicode tables.
"""

from __future__ import annotations

import re
from functools import cache

import snowballstemmer  # type: ignore[import-untyped]

_STOPWORD_TEXT = """
    about above after again against all am an and any are as at be because been before being
    below between both but by can did do does doing down during each few for from further had has
    have having he her here hers him his how if in into is it its me more most my no nor not of
    off on once only or other our out over own same she should so some such than that the their
    them then there these they this those through to too under until up very was we were what
    when where which while who whom why will with you your
"""
STOPWORDS: frozenset[str] = frozenset(_STOPWORD_TEXT.split())

_WORD = re.compile(r"[A-Za-z0-9]+")
_PORTER = snowballstemmer.stemmer("porter")


@cache
def stem(word: str) -> str:
    """Stem a lowercase ASCII word. Words containing a digit are returned unchanged."""
    if any(char.isdigit() for char in word):
        return word
    return str(_PORTER.stemWord(word))


def token_for(word: str) -> str | None:
    """The index term for one raw word, or None when it is dropped as a stopword or too short."""
    lowered = word.lower()
    if len(lowered) < 2 or lowered in STOPWORDS:
        return None
    return stem(lowered)


def words(text: str) -> list[str]:
    """Raw ASCII words of ``text`` in order, original case."""
    return _WORD.findall(text)


def tokenize(text: str) -> list[str]:
    """Index terms of ``text`` in order, repeats kept."""
    terms = (token_for(word) for word in words(text))
    return [term for term in terms if term is not None]
