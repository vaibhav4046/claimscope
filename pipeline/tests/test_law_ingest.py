"""fetch_act and record_act with the network and the manifest directory replaced."""

from __future__ import annotations

import os
from datetime import UTC, datetime
from pathlib import Path

import pytest

from claimscope.fetch import Download
from claimscope.law import ingest
from claimscope.law.acts import ATTRIBUTION, LICENCE, ActSpec
from claimscope.manifest import SourceRecord

SPEC = ActSpec("ukpga/2006/35", "section", "Sections 1 to 5")
DIGEST = "ab" * 32


def test_fetch_act_reports_the_file_modification_time_as_the_retrieval_time(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    calls: list[tuple[str, Path, bool]] = []

    def fake_download(url: str, dest: Path, *, force: bool = False) -> Download:
        calls.append((url, dest, force))
        dest.write_bytes(b"<xml/>")
        os.utime(dest, (1_780_000_000, 1_780_000_000))
        return Download(dest, DIGEST, 6, cached=False)

    monkeypatch.setattr(ingest, "download", fake_download)
    monkeypatch.setattr(ingest, "raw_dir", lambda _name: tmp_path)

    raw = ingest.fetch_act(SPEC, refresh=True)

    assert calls == [(SPEC.data_url, tmp_path / "ukpga-2006-35.xml", True)]
    assert raw.retrieved_at == datetime.fromtimestamp(1_780_000_000, UTC)
    assert (raw.sha256, raw.size, raw.path) == (DIGEST, 6, tmp_path / "ukpga-2006-35.xml")


def test_record_act_writes_one_manifest_row_per_act(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    recorded: list[SourceRecord] = []

    def fake_record(record: SourceRecord) -> Path:
        recorded.append(record)
        return tmp_path

    monkeypatch.setattr(ingest, "record_source", fake_record)
    raw = ingest.RawAct(
        SPEC, tmp_path / "x.xml", DIGEST, 6, datetime(2026, 6, 1, 12, 30, 5, tzinfo=UTC)
    )

    ingest.record_act(raw, "Fraud Act 2006", 15)

    (record,) = recorded
    assert record.id == "law-ukpga-2006-35"
    assert record.name == "Fraud Act 2006 (CLML): Sections 1 to 5"
    assert record.url == SPEC.data_url
    assert record.retrievedAt == "2026-06-01T12:30:05Z"
    assert (record.sha256, record.bytes, record.rows) == (DIGEST, 6, 15)
    assert (record.licence, record.attribution) == (LICENCE, ATTRIBUTION)
