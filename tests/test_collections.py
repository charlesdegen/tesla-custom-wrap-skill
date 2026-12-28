"""Validate the packaged fan template catalog without fetching team artwork."""

import json
import re
from collections import Counter
from pathlib import Path

COLLECTIONS = Path(__file__).resolve().parents[1] / "pages" / "collections.json"


def test_fan_collection_inventory():
    records = json.loads(COLLECTIONS.read_text(encoding="utf-8"))
    assert Counter(item["group"] for item in records) == {
        "MLB": 30,
        "NBA": 30,
        "NFL": 32,
        "NHL": 32,
        "Tech": 10,
    }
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


def test_nhl_marks_match_club_codes():
    clubs = [r for r in json.loads(COLLECTIONS.read_bytes()) if r["group"] == "NHL"]
    codes = (
        "ANA BOS BUF CAR CBJ CGY CHI COL DAL DET EDM FLA LAK MIN MTL NJD NSH NYI NYR OTT "
        "PHI PIT SEA SJS STL TBL TOR UTA VAN VGK WPG WSH"
    )
    assert {club["monogram"] for club in clubs} == set(codes.split())
    marks = json.loads((COLLECTIONS.parent / "marks" / "nhl.json").read_bytes())
    by_id = {m["id"]: m for m in marks}
    for club in clubs:
        mark = by_id[club["id"]]
        code = club["monogram"]
        assert mark["source"] == f"https://assets.nhle.com/logos/nhl/svg/{code}_light.svg"
        assert mark["colors"] == club["colors"]
        assert mark["plate"] == "#FFFFFF"


def test_signature_assets(tmp_path, monkeypatch):
    import hashlib

    monkeypatch.syspath_prepend(str(COLLECTIONS.parents[1]))
    from pages.marks_build import MARKS, install_marks

    install_marks(tmp_path)
    entries = json.loads((tmp_path / "collections-v2.json").read_text())
    legacy = json.loads(COLLECTIONS.read_text())
    assert [r["id"] for r in entries] == [r["id"] for r in legacy]
    assert len({r["revision"] for r in entries}) == len(entries) == 134
    assert {p.name for p in MARKS.iterdir() if p.suffix in (".png", ".svg", ".webp")} == {
        r["file"] for r in entries
    }
    for item in entries:
        file = tmp_path / "marks" / item["file"]
        assert file.stem == item["id"]
        assert file.read_bytes() == (MARKS / item["file"]).read_bytes()
        assert hashlib.sha256(file.read_bytes()).hexdigest().startswith(item["revision"])
        assert len(set(item["colors"])) >= 2
        assert item["file"].startswith(item["group"].lower() + "-")


def test_missing_and_mismatched_plates(tmp_path, monkeypatch):
    import pytest

    monkeypatch.syspath_prepend(str(COLLECTIONS.parents[1]))
    from pages import marks_build

    monkeypatch.setattr(marks_build, "MARKS", tmp_path)
    mlb = tmp_path / "mlb.json"
    item = dict(
        id="mlb-yankees",
        source="https://www.mlb.com",
        paletteSource="https://www.mlb.com",
        colors=["#010203", "#040506", "#070809"],
        file="mlb-yankees.svg",
    )
    for changed, msg in [
        ({"file": "mlb-cubs.svg"}, "filename"),
        ({"plate": "gray"}, "palette"),
        ({"source": ""}, "source"),
    ]:
        mlb.write_text(json.dumps([{**item, **changed}]))
        with pytest.raises(ValueError, match=msg):
            marks_build.signature_catalog()
    mlb.write_text(json.dumps([item]))
    with pytest.raises(FileNotFoundError):
        marks_build.signature_catalog()
