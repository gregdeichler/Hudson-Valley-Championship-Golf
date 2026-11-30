#!/usr/bin/env python3
"""Thin wrapper for Vassar Golf Course using scripts/import_osm_course.py."""

from __future__ import annotations

import pathlib
from import_osm_course import import_course


def main() -> None:
    root = pathlib.Path(__file__).resolve().parent.parent
    cfg = root / "scripts" / "courses" / "vassar.json"
    dem = root / "scripts" / "data" / "vassar_dem.json"
    import_course(cfg, root, offline=dem.exists())


if __name__ == "__main__":
    main()
