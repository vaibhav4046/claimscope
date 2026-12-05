"""Source records for every raw input, merged into web/data/manifest.json."""

from __future__ import annotations

import json
import re
from datetime import UTC, datetime
from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field

from claimscope.paths import SOURCES_DIR, WEB_DATA_DIR, ensure_dirs

SHA256_PATTERN = r"^[0-9a-f]{64}$"
# Ids become file names under SOURCES_DIR, so path separators and dots are not allowed.
SOURCE_ID_PATTERN = r"^[a-z0-9][a-z0-9_-]{0,63}$"


def utc_now_iso() -> str:
    """Timestamp in the exact shape the TypeScript contract accepts (UTC, trailing Z)."""
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


class SourceRecord(BaseModel):
    """One raw input. Field names are camelCase to match web/lib/contracts/manifest.ts."""

    model_config = ConfigDict(frozen=True)

    id: str = Field(pattern=SOURCE_ID_PATTERN)
    name: str
    url: str
    retrievedAt: str
    sha256: str = Field(pattern=SHA256_PATTERN)
    bytes: int = Field(ge=0)
    rows: int | None = Field(default=None, ge=0)
    licence: str
    attribution: str


def record_source(record: SourceRecord) -> Path:
    """Persist one source record. Re-recording the same id replaces it."""
    ensure_dirs()
    # model_copy(update=...) skips validation, so the id is checked again before it names a file.
    if not re.fullmatch(SOURCE_ID_PATTERN, record.id):
        raise ValueError(f"invalid source id {record.id!r}")
    path = SOURCES_DIR / f"{record.id}.json"
    path.write_text(record.model_dump_json(indent=2) + "\n", encoding="utf-8")
    return path


def build_manifest(destination: Path | None = None) -> Path:
    """Merge all recorded sources into the manifest the web app serves."""
    ensure_dirs()
    records = sorted(
        (
            SourceRecord.model_validate_json(p.read_text(encoding="utf-8")).model_dump()
            for p in SOURCES_DIR.glob("*.json")
        ),
        key=lambda item: item["id"],
    )
    if not records:
        raise RuntimeError(f"no source records found in {SOURCES_DIR}")
    target = destination or WEB_DATA_DIR / "manifest.json"
    payload = {"generatedAt": utc_now_iso(), "sources": records}
    target.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    return target
