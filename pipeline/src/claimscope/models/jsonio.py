"""Reading and writing the stage's JSON artifacts."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any


def write_json(
    path: Path, data: Any, indent: int | None = None, max_bytes: int | None = None
) -> int:
    """Compact, strict JSON (no NaN, no infinity), UTF-8 with LF line ends. Python's shortest
    round-trip float repr is used, so reading the file back gives identical doubles. Returns
    the size in bytes. A file over `max_bytes` is refused before anything is written."""
    path.parent.mkdir(parents=True, exist_ok=True)
    separators = (",", ":") if indent is None else None
    text = json.dumps(
        data, ensure_ascii=False, indent=indent, separators=separators, allow_nan=False
    )
    encoded = (text + "\n").encode("utf-8")
    if max_bytes is not None and len(encoded) > max_bytes:
        raise ValueError(f"{path.name} would be {len(encoded)} bytes, over the {max_bytes} limit")
    path.write_bytes(encoded)
    return len(encoded)


def read_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))
