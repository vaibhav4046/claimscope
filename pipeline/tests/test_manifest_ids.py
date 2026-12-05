"""Source ids become file names, so the manifest must reject ids that could escape the folder."""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from pydantic import ValidationError

from claimscope import manifest


def _record(source_id: str) -> manifest.SourceRecord:
    return manifest.SourceRecord(
        id=source_id,
        name="Demo source",
        url="https://example.test/demo.csv",
        retrievedAt="2026-12-05T10:00:00Z",
        sha256="a" * 64,
        bytes=10,
        licence="OGL v3.0",
        attribution="Example Department",
    )


@pytest.mark.parametrize(
    "source_id",
    ["stats19_collision_2024", "law-ukpga-1988-52", "uk_sanctions_list_xml", "a", "x" * 64],
)
def test_real_style_ids_are_accepted(source_id: str) -> None:
    assert _record(source_id).id == source_id


@pytest.mark.parametrize(
    "source_id",
    [
        "../evil",
        "..",
        "a/b",
        "a\\b",
        ".hidden",
        "name.json",
        "",
        "UPPER",
        "has space",
        "trailing\n",
        "x" * 65,
        "C:evil",
    ],
)
def test_unsafe_ids_are_rejected(source_id: str) -> None:
    with pytest.raises(ValidationError):
        _record(source_id)


def test_record_source_refuses_an_id_that_bypassed_validation(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    sources = tmp_path / "sources"
    sources.mkdir()
    monkeypatch.setattr(manifest, "SOURCES_DIR", sources)
    forged = _record("fine").model_copy(update={"id": "../escape"})
    with pytest.raises(ValueError, match="invalid source id"):
        manifest.record_source(forged)
    assert not (tmp_path / "escape.json").exists()
    assert list(sources.iterdir()) == []


def test_build_manifest_rejects_a_tampered_record_file(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    sources = tmp_path / "sources"
    sources.mkdir()
    monkeypatch.setattr(manifest, "SOURCES_DIR", sources)
    payload = _record("fine").model_dump()
    (sources / "fine.json").write_text(json.dumps({**payload, "id": "../x"}), encoding="utf-8")
    with pytest.raises(ValidationError):
        manifest.build_manifest(tmp_path / "out.json")
    assert not (tmp_path / "out.json").exists()
