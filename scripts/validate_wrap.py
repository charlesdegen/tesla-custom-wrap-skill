#!/usr/bin/env python3
"""Validate wrap, decal, and plate PNGs. Wrapper around tesla_wrap.validate."""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from tesla_wrap.validate import main  # noqa: E402

if __name__ == "__main__":
    raise SystemExit(main())
