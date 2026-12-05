"""Text clean-up for statute strings. Dashes are written by code point so this file stays clean."""

from __future__ import annotations

import pytest

from claimscope.law.text import clean_text, has_words

EM = chr(0x2014)
EN = chr(0x2013)


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        (f"a{EM}b", "a - b"),
        (f"1{EN}9", "1 - 9"),
        (
            f"{chr(0x2018)}quoted{chr(0x2019)} and {chr(0x201C)}more{chr(0x201D)}",
            "'quoted' and \"more\"",
        ),
        (f"non{chr(0xA0)}breaking{chr(0x2009)}spaces", "non breaking spaces"),
        (f"soft{chr(0xAD)}hyphen{chr(0x200B)}zero{chr(0xFEFF)}width", "softhyphenzerowidth"),
        (f"wait{chr(0x2026)}", "wait"),
        ("  many   spaces \n and\tlines ", "many spaces and lines"),
        ("odd ( spacing ) before , marks .", "odd (spacing) before, marks."),
    ],
)
def test_clean_text_normalises_characters_and_whitespace(raw: str, expected: str) -> None:
    assert clean_text(raw) == expected


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("words ... more", "words more"),
        ("words . . . more", "words more"),
        ("end of the sentence....", "end of the sentence."),
        ("conditions..", "conditions."),
        ("an ellipsis in prose is ... not kept", "an ellipsis in prose is not kept"),
        ("(a) ...; (b) kept", "(a); (b) kept"),
    ],
)
def test_clean_text_removes_repeal_marker_dots(raw: str, expected: str) -> None:
    assert clean_text(raw) == expected


def test_clean_text_output_is_ascii_punctuation_only() -> None:
    raw = f"{chr(0x201C)}x{chr(0x201D)} {EM} {EN} {chr(0x2019)}s {chr(0x2212)}5"
    assert clean_text(raw).isascii()


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("(a) text", True),
        ("2015", True),
        (";", False),
        ("(...)", False),
        ("", False),
        (" . ; ", False),
    ],
)
def test_has_words_is_false_for_punctuation_only_fragments(text: str, expected: bool) -> None:
    assert has_words(text) is expected
