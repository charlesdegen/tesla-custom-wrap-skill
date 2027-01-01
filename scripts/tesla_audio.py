#!/usr/bin/env python3
"""Create and check Tesla audio. Wrapper around tesla_wrap.audio."""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from tesla_wrap.audio import main  # noqa: E402

if __name__ == "__main__":
    raise SystemExit(main())
