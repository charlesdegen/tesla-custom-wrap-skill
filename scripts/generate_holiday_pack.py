#!/usr/bin/env python3
"""Generate a holiday wrap, decal, and plate pack. Wrapper around tesla_wrap.holiday."""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from tesla_wrap.holiday import main  # noqa: E402

if __name__ == "__main__":
    raise SystemExit(main())
