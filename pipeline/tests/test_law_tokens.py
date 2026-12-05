"""Reference tokeniser and stemmer. web/tests/law.test.ts replays them on the TypeScript twin."""

from __future__ import annotations

import pytest

from claimscope.law.tokens import STOPWORDS, stem, token_for, tokenize, words

# Input and output pairs from Porter's 1980 paper, independent of the library under test.
PORTER_PAPER = [
    ("caresses", "caress"),
    ("ponies", "poni"),
    ("ties", "ti"),
    ("caress", "caress"),
    ("cats", "cat"),
    ("feed", "feed"),
    ("agreed", "agre"),
    ("plastered", "plaster"),
    ("bled", "bled"),
    ("motoring", "motor"),
    ("sing", "sing"),
    ("conflated", "conflat"),
    ("troubled", "troubl"),
    ("sized", "size"),
    ("hopping", "hop"),
    ("tanned", "tan"),
    ("falling", "fall"),
    ("hissing", "hiss"),
    ("fizzed", "fizz"),
    ("failing", "fail"),
    ("filing", "file"),
    ("happy", "happi"),
    ("sky", "sky"),
    ("relational", "relat"),
    ("conditional", "condit"),
    ("rational", "ration"),
    ("valenci", "valenc"),
    ("digitizer", "digit"),
    ("operator", "oper"),
    ("feudalism", "feudal"),
    ("decisiveness", "decis"),
    ("hopefulness", "hope"),
    ("callousness", "callous"),
    ("formaliti", "formal"),
    ("sensitiviti", "sensit"),
    ("sensibiliti", "sensibl"),
    ("triplicate", "triplic"),
    ("formative", "form"),
    ("formalize", "formal"),
    ("electriciti", "electr"),
    ("electrical", "electr"),
    ("hopeful", "hope"),
    ("goodness", "good"),
    ("revival", "reviv"),
    ("allowance", "allow"),
    ("inference", "infer"),
    ("airliner", "airlin"),
    ("gyroscopic", "gyroscop"),
    ("adjustable", "adjust"),
    ("defensible", "defens"),
    ("irritant", "irrit"),
    ("replacement", "replac"),
    ("adjustment", "adjust"),
    ("dependent", "depend"),
    ("adoption", "adopt"),
    ("communism", "commun"),
    ("activate", "activ"),
    ("angulariti", "angular"),
    ("homologous", "homolog"),
    ("effective", "effect"),
    ("bowdlerize", "bowdler"),
    ("probate", "probat"),
    ("rate", "rate"),
    ("cease", "ceas"),
    ("controll", "control"),
    ("roll", "roll"),
]


@pytest.mark.parametrize(("word", "expected"), PORTER_PAPER)
def test_stem_matches_the_published_porter_examples(word: str, expected: str) -> None:
    assert stem(word) == expected


def test_stem_leaves_words_with_digits_alone() -> None:
    assert stem("339zb") == "339zb"
    assert stem("2015") == "2015"
    assert stem("s2") == "s2"


def test_insurance_vocabulary_conflates() -> None:
    assert {stem(w) for w in ("insure", "insured", "insurer", "insurance", "insures")} == {"insur"}


def test_words_are_ascii_runs_in_original_case() -> None:
    assert words("Section 2(1)(a): insurer's duty") == [
        "Section",
        "2",
        "1",
        "a",
        "insurer",
        "s",
        "duty",
    ]
    assert words("na" + chr(0xEF) + "ve") == ["na", "ve"]
    assert words("") == []


@pytest.mark.parametrize(
    ("query", "expected"),
    [
        ("", []),
        ("the of and", []),
        ("a", []),
        ("FRAUD", ["fraud"]),
        ("339ZB limit", ["339zb", "limit"]),
        ("Insurers insured", ["insur", "insur"]),
        ("insurer's duty to pay", ["insur", "duti", "pai"]),
    ],
)
def test_tokenize_lowercases_drops_stopwords_and_keeps_repeats(
    query: str, expected: list[str]
) -> None:
    assert tokenize(query) == expected


def test_token_for_drops_stopwords_and_single_characters() -> None:
    assert token_for("The") is None
    assert token_for("a") is None
    assert token_for("X") is None
    assert token_for("Fraudulent") == stem("fraudulent")


def test_stopwords_are_lowercase_ascii_without_blanks() -> None:
    assert all(word == word.lower() and word.isascii() and word.isalpha() for word in STOPWORDS)
    assert {"the", "of", "and", "not"} <= STOPWORDS
    assert "insurer" not in STOPWORDS
