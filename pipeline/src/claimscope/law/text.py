"""Text clean-up applied to every string taken from legislation XML.

Typographic characters are mapped by code point, so this file never contains the dashes it
removes. The repository style gate rejects the long dash, and the BM25 tokeniser only sees ASCII.
"""

from __future__ import annotations

import re

_TRANSLATION: dict[int, str] = {
    0x2014: " - ",
    0x2013: " - ",
    0x2212: "-",
    0x2018: "'",
    0x2019: "'",
    0x201B: "'",
    0x201C: '"',
    0x201D: '"',
    0x2026: "...",
    0x00A0: " ",
    0x2002: " ",
    0x2003: " ",
    0x2007: " ",
    0x2009: " ",
    0x200A: " ",
    0x202F: " ",
    0x00AD: "",
    0x200B: "",
    0xFEFF: "",
}

# Statutes mark repealed words with a run of dots, sometimes spaced: "...", ". . .".
_DOT_RUN = re.compile(r"\s*(?:\.\s?){3,}")
# Quoted amendments end with their own full stop and the amending sentence adds another.
_DOUBLE_STOP = re.compile(r"(?<!\.)\.\.(?!\.)")
_SPACE_BEFORE_MARK = re.compile(r"\s+([.,;:)])")
_SPACE_AFTER_OPEN = re.compile(r"\(\s+")
_HAS_WORD = re.compile(r"[A-Za-z0-9]")


def _dot_run(match: re.Match[str]) -> str:
    # Three dots stand for dropped words. A fourth dot is a real full stop that followed them.
    return " " if match.group().count(".") == 3 else "."


def clean_text(raw: str) -> str:
    """Plain ASCII-punctuated text with single spaces and no repeal-marker dots."""
    text = raw.translate(_TRANSLATION)
    text = _DOT_RUN.sub(_dot_run, text)
    text = _DOUBLE_STOP.sub(".", text)
    text = _SPACE_BEFORE_MARK.sub(r"\1", text)
    text = _SPACE_AFTER_OPEN.sub("(", text)
    return " ".join(text.split())


def has_words(text: str) -> bool:
    """False for fragments that are only punctuation, such as a repealed paragraph's ``;``."""
    return _HAS_WORD.search(text) is not None
