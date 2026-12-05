"""Source records for every raw input, merged into web/data/manifest.json."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field

from claimscope.paths import SOURCES_DIR, WEB_DATA_DIR, ensure_dirs

SHA256_PATTERN = r"^[0-9a-f]{64}$"


def utc_now_iso() -> str:
    """Timestamp in the exact shape the TypeScript contract accepts (UTC, trailing Z)."""
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


class SourceRecord(BaseModel):
    """One raw input. Field names are camelCase to match web/lib/contracts/manifest.ts."""

    model_config = ConfigDict(frozen=True)

    id: str = Field(min_length=1)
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
    path = SOURCES_DIR / f"{record.id}.json"
    path.write_text(record.model_dump_json(indent=2) + "\n", encoding="utf-8")
    return path


def build_manifest(destination: Path | None = None) -> Path:
    """Merge all recorded sources into the manifest the web app serves."""
    ensure_dirs()
    records = sorted(
        (json.loads(p.read_text(encoding="utf-8")) for p in SOURCES_DIR.glob("*.json")),
        key=lambda item: item["id"],
    )
    if not records:
        raise RuntimeError(f"no source records found in {SOURCES_DIR}")
    target = destination or WEB_DATA_DIR / "manifest.json"
    payload = {"generatedAt": utc_now_iso(), "sources": records}
    target.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    return target
