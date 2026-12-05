"""Hardening tests for claimscope.fetch: byte cap, deadline, redirects and pinned hashes."""

from __future__ import annotations

import gzip
import hashlib
import threading
import time
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import httpx
import pytest

from claimscope import fetch

URL = "https://example.test/data.csv"
Handler = Callable[[httpx.Request], httpx.Response]


def _client(handler: Handler, *, follow_redirects: bool = False) -> httpx.Client:
    return httpx.Client(transport=httpx.MockTransport(handler), follow_redirects=follow_redirects)


def _chunks(count: int, pulled: list[int], pause: float = 0.0) -> Iterator[bytes]:
    """A body that records how many chunks the client actually pulled."""
    for _ in range(count):
        pulled.append(1)
        if pause:
            time.sleep(pause)
        yield b"x" * 65536


def _files_left(folder: Path) -> list[str]:
    return sorted(path.name for path in folder.iterdir())


@contextmanager
def _serve(body: bytes, headers: dict[str, str]) -> Iterator[str]:
    """A real in-process HTTP server that answers every GET with the given raw body."""

    class _Raw(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            self.send_response(200)
            for name, value in headers.items():
                self.send_header(name, value)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, format: str, *args: object) -> None:
            return

    server = ThreadingHTTPServer(("127.0.0.1", 0), _Raw)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{server.server_address[1]}/data.bin"
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=5)


def test_declared_length_over_cap_is_refused_before_any_byte_is_read(tmp_path: Path) -> None:
    pulled: list[int] = []
    calls: list[int] = []

    def handler(_request: httpx.Request) -> httpx.Response:
        calls.append(1)
        return httpx.Response(
            200, headers={"content-length": "10000000"}, content=_chunks(10, pulled)
        )

    with pytest.raises(fetch.DownloadError, match="byte cap"):
        fetch.download(URL, tmp_path / "big.csv", max_bytes=1000, client=_client(handler))
    assert (len(calls), len(pulled)) == (1, 0), "refused on the header, with no retry"
    assert _files_left(tmp_path) == []


def test_streamed_body_is_cut_at_the_cap_not_after_the_full_read(tmp_path: Path) -> None:
    pulled: list[int] = []

    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, content=_chunks(200, pulled))

    with pytest.raises(fetch.DownloadError, match="byte cap"):
        fetch.download(URL, tmp_path / "s.csv", max_bytes=256 * 1024, client=_client(handler))
    assert len(pulled) < 10, f"pulled {len(pulled)} of 200 chunks before stopping"
    assert _files_left(tmp_path) == []


def test_gzip_bomb_is_stopped_on_decoded_size(tmp_path: Path) -> None:
    bomb = gzip.compress(b"\0" * (16 << 20))
    assert len(bomb) < 100_000
    served = _serve(bomb, {"Content-Encoding": "gzip"})
    with served as url, pytest.raises(fetch.DownloadError, match="byte cap"):
        fetch.download(url, tmp_path / "bomb.bin", max_bytes=1 << 20, retries=1)
    assert _files_left(tmp_path) == []


def test_deadline_stops_a_slow_body(tmp_path: Path) -> None:
    pulled: list[int] = []

    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, content=_chunks(200, pulled, pause=0.05))

    with pytest.raises(fetch.DownloadError, match="deadline"):
        fetch.download(URL, tmp_path / "slow.csv", deadline=0.2, client=_client(handler))
    assert len(pulled) < 20, f"pulled {len(pulled)} chunks after the deadline"
    assert _files_left(tmp_path) == []


def test_spent_deadline_makes_no_request(tmp_path: Path) -> None:
    calls: list[int] = []

    def handler(_request: httpx.Request) -> httpx.Response:
        calls.append(1)
        return httpx.Response(200, content=b"never fetched")

    with pytest.raises(fetch.DownloadError, match="deadline"):
        fetch.download(URL, tmp_path / "d.csv", deadline=0.0, client=_client(handler))
    assert calls == []
    assert _files_left(tmp_path) == []


def test_deadline_covers_every_retry_not_each_attempt(tmp_path: Path) -> None:
    calls: list[int] = []

    def handler(_request: httpx.Request) -> httpx.Response:
        calls.append(1)
        end = time.monotonic() + 0.06
        while time.monotonic() < end:  # a failing server that is slow to answer
            pass
        return httpx.Response(503)

    with pytest.raises(fetch.DownloadError, match="deadline"):
        fetch.download(URL, tmp_path / "d.csv", retries=5, deadline=0.05, client=_client(handler))
    assert len(calls) == 1, "the second attempt must be refused once the budget is spent"


def test_redirect_from_https_to_http_is_refused(tmp_path: Path) -> None:
    seen: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(str(request.url))
        if request.url.scheme == "https":
            return httpx.Response(302, headers={"location": "http://example.test/plain.csv"})
        return httpx.Response(200, content=b"plaintext")

    with pytest.raises(fetch.DownloadError, match="https to http"):
        fetch.download(URL, tmp_path / "d.csv", client=_client(handler))
    assert seen == [URL], "the plain http hop must never be requested"
    assert _files_left(tmp_path) == []


def test_caller_client_that_follows_redirects_cannot_bypass_the_check(tmp_path: Path) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.scheme == "https":
            return httpx.Response(301, headers={"location": "http://example.test/plain.csv"})
        return httpx.Response(200, content=b"plaintext")

    client = _client(handler, follow_redirects=True)
    with pytest.raises(fetch.DownloadError, match="https to http"):
        fetch.download(URL, tmp_path / "d.csv", client=client)


def test_https_redirects_are_followed_with_relative_and_absolute_locations(
    tmp_path: Path,
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/data.csv":
            return httpx.Response(302, headers={"location": "/moved.csv"})
        if path == "/moved.csv":
            return httpx.Response(307, headers={"location": "https://cdn.example.test/final.csv"})
        return httpx.Response(200, content=b"final body")

    result = fetch.download(URL, tmp_path / "d.csv", client=_client(handler))
    assert (tmp_path / "d.csv").read_bytes() == b"final body"
    assert result.bytes == len(b"final body")


def test_redirect_loop_is_cut(tmp_path: Path) -> None:
    calls: list[int] = []

    def handler(_request: httpx.Request) -> httpx.Response:
        calls.append(1)
        return httpx.Response(302, headers={"location": URL})

    with pytest.raises(fetch.DownloadError, match="redirects"):
        fetch.download(URL, tmp_path / "d.csv", client=_client(handler))
    assert len(calls) == fetch.MAX_REDIRECTS + 1


def test_pinned_hash_mismatch_fails_and_deletes_the_partial_file(tmp_path: Path) -> None:
    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, content=b"tampered")

    wrong = hashlib.sha256(b"original").hexdigest()
    with pytest.raises(fetch.DownloadError, match="sha256 mismatch"):
        fetch.download(URL, tmp_path / "d.csv", expected_sha256=wrong, client=_client(handler))
    assert _files_left(tmp_path) == []


def test_pinned_hash_match_is_accepted_in_any_case(tmp_path: Path) -> None:
    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, content=b"original")

    pinned = hashlib.sha256(b"original").hexdigest().upper()
    result = fetch.download(
        URL, tmp_path / "d.csv", expected_sha256=pinned, client=_client(handler)
    )
    assert result.sha256 == pinned.lower()
    assert (tmp_path / "d.csv").read_bytes() == b"original"


def test_malformed_pinned_hash_is_a_programming_error(tmp_path: Path) -> None:
    with pytest.raises(ValueError, match="64 hexadecimal"):
        fetch.download(URL, tmp_path / "d.csv", expected_sha256="abc")


def test_cached_file_that_fails_the_pinned_hash_is_fetched_again(tmp_path: Path) -> None:
    calls: list[int] = []

    def handler(_request: httpx.Request) -> httpx.Response:
        calls.append(1)
        return httpx.Response(200, content=b"good")

    dest = tmp_path / "d.csv"
    dest.write_bytes(b"corrupted on disk")
    pinned = hashlib.sha256(b"good").hexdigest()
    result = fetch.download(URL, dest, expected_sha256=pinned, client=_client(handler))
    assert (result.cached, dest.read_bytes(), len(calls)) == (False, b"good", 1)

    again = fetch.download(URL, dest, expected_sha256=pinned, client=_client(handler))
    assert (again.cached, len(calls)) == (True, 1)
