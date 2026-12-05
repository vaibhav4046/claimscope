"""HTTP downloads that skip files already on disk and record a SHA-256 for the manifest.

Every download is bounded. A byte cap and a wall-clock deadline are enforced while the body
streams, redirects are followed by hand so a hop from https to plain http is refused, and a
pinned SHA-256 can be demanded. The deadline is checked as data arrives, so a stalled server
overshoots it by at most one read timeout.
"""

from __future__ import annotations

import hashlib
import re
import time
from dataclasses import dataclass
from pathlib import Path

import httpx

from claimscope.manifest import SHA256_PATTERN

USER_AGENT = "claimscope-research/0.1 (open-data portfolio project)"
CHUNK_BYTES = 1 << 20
# The largest public file the pipeline reads is about 21 MB, so the default leaves ample headroom.
DEFAULT_MAX_BYTES = 512 * 1024 * 1024
DEFAULT_DEADLINE_SECONDS = 30 * 60.0
MAX_REDIRECTS = 10
_SHA256 = re.compile(SHA256_PATTERN)


class DownloadError(RuntimeError):
    """A download was refused, or failed in a way that retrying cannot fix."""


@dataclass(frozen=True)
class Download:
    path: Path
    sha256: str
    bytes: int
    cached: bool


@dataclass(frozen=True)
class _Limits:
    """What one download may not exceed, fixed before the first request."""

    max_bytes: int
    expires: float
    expected_sha256: str | None


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        while chunk := handle.read(CHUNK_BYTES):
            digest.update(chunk)
    return digest.hexdigest()


def _normalise_sha256(value: str | None) -> str | None:
    if value is None:
        return None
    lowered = value.strip().lower()
    if not _SHA256.fullmatch(lowered):
        raise ValueError("expected_sha256 must be 64 hexadecimal characters")
    return lowered


def _open(http: httpx.Client, url: str) -> httpx.Response:
    """Send the request and follow redirects by hand, refusing any hop from https to http."""
    for _ in range(MAX_REDIRECTS + 1):
        response = http.send(http.build_request("GET", url), stream=True, follow_redirects=False)
        location = response.headers.get("location")
        if not response.is_redirect or location is None:
            return response
        response.close()
        current = httpx.URL(url)
        try:
            target = current.join(location)
        except httpx.InvalidURL as error:
            raise DownloadError(f"{url} redirected to an invalid location") from error
        if current.scheme == "https" and target.scheme != "https":
            raise DownloadError(f"{url} redirected from https to {target.scheme}, which is refused")
        url = str(target)
    raise DownloadError(f"{url} exceeded {MAX_REDIRECTS} redirects")


def _stream_to_part(response: httpx.Response, part: Path, limits: _Limits) -> tuple[str, int]:
    """Write the body to ``part`` and return its SHA-256 and size.

    The cap counts decoded bytes, so a small gzip that expands enormously is stopped on disk
    size rather than wire size. The cap and deadline are checked before each write.
    """
    declared = response.headers.get("content-length", "")
    if declared.isdigit() and int(declared) > limits.max_bytes:
        raise DownloadError(
            f"server declares {declared} bytes, over the {limits.max_bytes} byte cap"
        )
    digest = hashlib.sha256()
    total = 0
    with part.open("wb") as handle:
        # No chunk size: iter_bytes would buffer a trickling body until the chunk filled, which
        # would starve the deadline check.
        for chunk in response.iter_bytes():
            total += len(chunk)
            if total > limits.max_bytes:
                raise DownloadError(f"body is over the {limits.max_bytes} byte cap")
            if time.monotonic() >= limits.expires:
                raise DownloadError("download passed its deadline")
            digest.update(chunk)
            handle.write(chunk)
    return digest.hexdigest(), total


def _fetch_once(http: httpx.Client, url: str, part: Path, limits: _Limits) -> tuple[str, int]:
    """One attempt: stream to ``part`` within the limits and check the pinned hash."""
    response = _open(http, url)
    try:
        response.raise_for_status()
        digest, size = _stream_to_part(response, part, limits)
    finally:
        response.close()
    if limits.expected_sha256 is not None and digest != limits.expected_sha256:
        raise DownloadError(
            f"sha256 mismatch for {url}: expected {limits.expected_sha256}, received {digest}"
        )
    return digest, size


def _reusable(dest: Path, expected_sha256: str | None) -> Download | None:
    """The file already on disk, unless it is empty or fails the pinned hash."""
    if not dest.exists() or dest.stat().st_size == 0:
        return None
    found = Download(dest, sha256_file(dest), dest.stat().st_size, cached=True)
    return found if expected_sha256 in (None, found.sha256) else None


def download(
    url: str,
    dest: Path,
    *,
    force: bool = False,
    retries: int = 3,
    timeout: float = 120.0,
    max_bytes: int = DEFAULT_MAX_BYTES,
    deadline: float = DEFAULT_DEADLINE_SECONDS,
    expected_sha256: str | None = None,
    client: httpx.Client | None = None,
) -> Download:
    """Fetch ``url`` to ``dest`` atomically.

    A non-empty file on disk is reused unless ``force`` is set or it fails ``expected_sha256``.
    The body goes to ``dest.part`` and is renamed only after a full read within ``max_bytes`` and
    ``deadline`` (seconds, spanning every retry) that matched the pinned hash, so no failed run
    leaves a file that looks valid. HTTP errors retry with backoff; a refusal does not.
    """
    expected = _normalise_sha256(expected_sha256)
    if not force and (found := _reusable(dest, expected)) is not None:
        return found

    dest.parent.mkdir(parents=True, exist_ok=True)
    limits = _Limits(max_bytes, time.monotonic() + deadline, expected)
    owned = client is None
    http = client or httpx.Client(timeout=timeout, headers={"User-Agent": USER_AGENT})
    part = dest.with_name(dest.name + ".part")
    last_error: Exception | None = None
    try:
        for attempt in range(retries):
            if time.monotonic() >= limits.expires:
                raise DownloadError(f"download of {url} passed its deadline")
            try:
                digest, size = _fetch_once(http, url, part, limits)
                part.replace(dest)
                return Download(dest, digest, size, cached=False)
            except httpx.HTTPError as error:
                last_error = error
                part.unlink(missing_ok=True)
                if attempt + 1 < retries:
                    time.sleep(2.0**attempt)
            except BaseException:
                part.unlink(missing_ok=True)
                raise
    finally:
        if owned:
            http.close()
    raise DownloadError(f"download failed after {retries} attempts: {url}") from last_error
