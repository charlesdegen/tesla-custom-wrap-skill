#!/usr/bin/env python3
"""Place artwork on UV islands. Wrapper around tesla_wrap.panels."""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from tesla_wrap.panels import main  # noqa: E402

if __name__ == "__main__":
    raise SystemExit(main())
