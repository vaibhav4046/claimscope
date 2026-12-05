"""Name normaliser behaviour; the TypeScript twin is pinned by web/tests/aml_parity.test.ts."""

from __future__ import annotations

import pytest

from claimscope.aml.normalise import normalise_name, shared, tokens_of


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("Vladimir  PUTIN", "vladimir putin"),
        ("MÜLLER, Hans-Jürgen", "muller hans jurgen"),
        ("Straße", "strasse"),
        ("\N{LATIN SMALL LIGATURE FI}ancé", "fiance"),
        ("O'Neil", "oneil"),
        ("Smith & Sons Ltd.", "smith sons ltd"),
        ("Dr. Владимир Путин", "vladimir putin"),
        ("Юрий Ёлкин Йорк", "yuriy yolkin york"),
        ("  Mrs.  Jane   Smith ", "jane smith"),
        ("N\N{COMBINING TILDE}ame", "name"),
        ("", ""),
        ("...", ""),
    ],
)
def test_normalise_name(raw: str, expected: str) -> None:
    assert normalise_name(raw) == expected


def test_honorific_only_name_is_kept_rather_than_erased() -> None:
    assert normalise_name("Mr") == "mr"


def test_every_honorific_is_dropped_next_to_a_real_name() -> None:
    for honorific in sorted(shared().honorifics):
        assert normalise_name(f"{honorific} Jane Smith") == "jane smith", honorific


@pytest.mark.parametrize(
    "raw", ["Владимир Путин", "ΑΛΕΞΑΝΔΡΟΣ Παπαδόπουλος", "Ǆ ǅ İstanbul", "x/y|z"]
)
def test_normalise_is_idempotent(raw: str) -> None:
    once = normalise_name(raw)
    assert normalise_name(once) == once


def test_tokens_of_splits_on_single_spaces_and_handles_empty() -> None:
    assert tokens_of("jane  smith") == ("jane", "smith")
    assert tokens_of("") == ()
