"""Validate the packaged fan template catalog without fetching team artwork."""

import json
import re
from collections import Counter
from pathlib import Path

COLLECTIONS = Path(__file__).resolve().parents[1] / "pages" / "collections.json"


def test_fan_collection_inventory():
    records = json.loads(COLLECTIONS.read_text(encoding="utf-8"))
    assert Counter(item["group"] for item in records) == {"MLB": 30, "NBA": 30, "NFL": 32, "Tech": 10}
    assert {item["id"] for item in records if item["group"] == "Tech"} == {
        "tech-" + name
        for name in "nvidia palantir tesla skunk-works grok anthropic openai codex gemini block".split()
    }
    for key in ("name", "id"):
        assert len({item[key] for item in records}) == len(records)
    for item in records:
        assert item["id"].startswith(item["group"].lower() + "-")
        assert re.fullmatch(r"[a-z0-9-]{1,30}", item["id"])
        for key in ("title", "name", "city", "monogram"):
            assert item[key].strip() and len(item[key]) <= 40
        assert len(item["colors"]) == 3
        assert all(re.fullmatch(r"#[0-9a-fA-F]{6}", color) for color in item["colors"])
