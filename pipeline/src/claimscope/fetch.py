"""HTTP downloads that skip files already on disk and record a SHA-256 for the manifest."""

from __future__ import annotations

import hashlib
import time
from dataclasses import dataclass
from pathlib import Path

import httpx

USER_AGENT = "claimscope-research/0.1 (open-data portfolio project)"
CHUNK_BYTES = 1 << 20


@dataclass(frozen=True)
class Download:
    path: Path
    sha256: str
    bytes: int
    cached: bool


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        while chunk := handle.read(CHUNK_BYTES):
            digest.update(chunk)
    return digest.hexdigest()


def download(
    url: str,
    dest: Path,
    *,
    force: bool = False,
    retries: int = 3,
    timeout: float = 120.0,
    client: httpx.Client | None = None,
) -> Download:
    """Fetch ``url`` to ``dest`` atomically.

    An existing non-empty file is reused unless ``force`` is set. The body is streamed to
    ``dest.part`` and renamed only after a complete read, so an interrupted run never leaves a
    truncated file that later looks valid. Transient failures retry with exponential backoff.
    """
    if not force and dest.exists() and dest.stat().st_size > 0:
        return Download(dest, sha256_file(dest), dest.stat().st_size, cached=True)

    dest.parent.mkdir(parents=True, exist_ok=True)
    owned = client is None
    http = client or httpx.Client(
        follow_redirects=True, timeout=timeout, headers={"User-Agent": USER_AGENT}
    )
    part = dest.with_name(dest.name + ".part")
    last_error: Exception | None = None
    try:
        for attempt in range(retries):
            try:
                with http.stream("GET", url) as response:
                    response.raise_for_status()
                    with part.open("wb") as handle:
                        for chunk in response.iter_bytes(CHUNK_BYTES):
                            handle.write(chunk)
                part.replace(dest)
                return Download(dest, sha256_file(dest), dest.stat().st_size, cached=False)
            except httpx.HTTPError as error:
                last_error = error
                part.unlink(missing_ok=True)
                if attempt + 1 < retries:
                    time.sleep(2.0**attempt)
    finally:
        if owned:
            http.close()
    raise RuntimeError(f"download failed after {retries} attempts: {url}") from last_error
