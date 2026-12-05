"""Tests for the shared download and manifest helpers."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

import httpx
import pytest
from pydantic import ValidationError

from claimscope import fetch, manifest, paths


def _client(handler: httpx.MockTransport) -> httpx.Client:
    return httpx.Client(transport=handler)


def test_sha256_file_matches_hashlib(tmp_path: Path) -> None:
    target = tmp_path / "blob.bin"
    target.write_bytes(b"claimscope")
    assert fetch.sha256_file(target) == hashlib.sha256(b"claimscope").hexdigest()


def test_download_writes_file_and_reuses_cache(tmp_path: Path) -> None:
    calls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(str(request.url))
        return httpx.Response(200, content=b"abc")

    client = _client(httpx.MockTransport(handler))
    dest = tmp_path / "nested" / "file.csv"
    first = fetch.download("https://example.test/file.csv", dest, client=client)
    second = fetch.download("https://example.test/file.csv", dest, client=client)

    assert first.cached is False
    assert second.cached is True
    assert first.sha256 == second.sha256 == hashlib.sha256(b"abc").hexdigest()
    assert dest.read_bytes() == b"abc"
    assert len(calls) == 1


def test_download_retries_transient_errors(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("claimscope.fetch.time.sleep", lambda _seconds: None)
    statuses = iter([500, 502, 200])

    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(next(statuses), content=b"ok")

    dest = tmp_path / "retry.txt"
    client = _client(httpx.MockTransport(handler))
    result = fetch.download("https://example.test/x", dest, client=client)
    assert result.bytes == 2
    assert dest.read_bytes() == b"ok"


def test_download_failure_leaves_no_partial_file(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("claimscope.fetch.time.sleep", lambda _seconds: None)

    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(503)

    dest = tmp_path / "never.txt"
    client = _client(httpx.MockTransport(handler))
    with pytest.raises(RuntimeError, match="download failed"):
        fetch.download("https://example.test/x", dest, retries=2, client=client)
    assert not dest.exists()
    assert not dest.with_name("never.txt.part").exists()


def _record(source_id: str = "demo") -> manifest.SourceRecord:
    return manifest.SourceRecord(
        id=source_id,
        name="Demo source",
        url="https://example.test/demo.csv",
        retrievedAt="2026-12-05T10:00:00Z",
        sha256="a" * 64,
        bytes=10,
        rows=3,
        licence="OGL v3.0",
        attribution="Example Department",
    )


def test_manifest_round_trip(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    sources = tmp_path / "sources"
    monkeypatch.setattr(manifest, "SOURCES_DIR", sources)
    sources.mkdir()
    manifest.record_source(_record("zeta"))
    manifest.record_source(_record("alpha"))
    out = manifest.build_manifest(tmp_path / "manifest.json")

    payload = json.loads(out.read_text(encoding="utf-8"))
    assert [s["id"] for s in payload["sources"]] == ["alpha", "zeta"]
    assert payload["generatedAt"].endswith("Z")


def test_manifest_rejects_bad_hash() -> None:
    with pytest.raises(ValidationError):
        manifest.SourceRecord(**{**_record().model_dump(), "sha256": "not-a-hash"})


def test_build_manifest_requires_sources(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    empty = tmp_path / "empty"
    empty.mkdir()
    monkeypatch.setattr(manifest, "SOURCES_DIR", empty)
    with pytest.raises(RuntimeError, match="no source records"):
        manifest.build_manifest(tmp_path / "out.json")


def test_raw_dir_creates_a_plain_folder_and_refuses_escapes(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(paths, "RAW_DIR", tmp_path)
    assert paths.raw_dir("law") == tmp_path / "law"
    assert (tmp_path / "law").is_dir()
    for bad in ("", ".", "..", "../x", "a/b", "a\\b"):
        with pytest.raises(ValueError, match="plain folder name"):
            paths.raw_dir(bad)
