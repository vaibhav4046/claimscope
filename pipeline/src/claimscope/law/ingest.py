"""Download each Act's CLML and record it in the source manifest."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

from claimscope.fetch import download
from claimscope.law.acts import ATTRIBUTION, LICENCE, ActSpec
from claimscope.manifest import SourceRecord, record_source
from claimscope.paths import raw_dir


@dataclass(frozen=True)
class RawAct:
    spec: ActSpec
    path: Path
    sha256: str
    size: int
    retrieved_at: datetime


def fetch_act(spec: ActSpec, *, refresh: bool = False) -> RawAct:
    """Fetch ``spec`` to data/raw/law. A cached file is reused unless ``refresh`` is set.

    The retrieval time is the file's modification time, which the atomic download sets when the
    body completes, so a cached run reports when the text was really fetched.
    """
    destination = raw_dir("law") / f"{spec.act_id}.xml"
    result = download(spec.data_url, destination, force=refresh)
    retrieved_at = datetime.fromtimestamp(destination.stat().st_mtime, UTC).replace(microsecond=0)
    return RawAct(spec, result.path, result.sha256, result.bytes, retrieved_at)


def record_act(raw: RawAct, title: str, chunks: int) -> None:
    record_source(
        SourceRecord(
            id=f"law-{raw.spec.act_id}",
            name=f"{title} (CLML): {raw.spec.scope}",
            url=raw.spec.data_url,
            retrievedAt=raw.retrieved_at.strftime("%Y-%m-%dT%H:%M:%SZ"),
            sha256=raw.sha256,
            bytes=raw.size,
            rows=chunks,
            licence=LICENCE,
            attribution=ATTRIBUTION,
        )
    )
