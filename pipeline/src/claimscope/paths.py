"""Filesystem layout shared by every pipeline stage."""

from __future__ import annotations

from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[3]
DATA_DIR = REPO_ROOT / "data"
RAW_DIR = DATA_DIR / "raw"
INTERIM_DIR = DATA_DIR / "interim"
SOURCES_DIR = RAW_DIR / "_sources"
WEB_DATA_DIR = REPO_ROOT / "web" / "data"


def ensure_dirs() -> None:
    """Create every directory a stage may write to. Safe to call repeatedly."""
    for directory in (RAW_DIR, INTERIM_DIR, SOURCES_DIR, WEB_DATA_DIR):
        directory.mkdir(parents=True, exist_ok=True)


def raw_dir(source_id: str) -> Path:
    """Directory holding the raw files of one source, created on demand."""
    path = RAW_DIR / source_id
    path.mkdir(parents=True, exist_ok=True)
    return path
