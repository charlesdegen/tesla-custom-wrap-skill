"""Offline checks for the static gallery. CI also validates the full, pinned release."""

import hashlib
import io
import json
from pathlib import Path
from zipfile import ZipFile

import pytest
from PIL import Image


@pytest.fixture
def gallery(tmp_path, monkeypatch):
    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[1]))
    from pages import gallery_assets as assets

    designs = assets.designs()
    assert len(designs) == len({d["stem"].lower() for d in designs}) == 15
    assert all(d["stem"].isalnum() and len(d["stem"]) <= 26 for d in designs)
    assert len(assets.MODELS) == 12

    # Two designs exercise both USB folders without downloading a release.
    cards = [d for d in designs if d["id"] in {"chicane", "spacex-falcon"}]
    monkeypatch.setattr(assets, "designs", lambda: cards)
    monkeypatch.setattr(assets, "MODELS", {"truck": "Truck"})
    template = tmp_path / "mask.png"
    Image.new("RGBA", (16, 8), (0, 0, 0, 105)).save(template)
    catalog = {"truck": {"width": 16, "height": 8, "vehicle": "Truck", "sample": template.name}}
    photo = io.BytesIO()
    Image.new("RGB", (1101, 740)).save(photo, "JPEG")
    source = tmp_path / "bundle.zip"
    with ZipFile(source, "x") as bundle:
        for card in cards:
            assets.put(bundle, f"truck/{card['stem']}.png", template.read_bytes())
            for angle in assets.VIEWS:
                assets.put(bundle, f"truck/{card['id']}-{angle}.jpg", photo.getvalue())
    monkeypatch.setenv("WRAP_GALLERY_BUNDLE", str(source))
    monkeypatch.setattr(assets, "SIZE", source.stat().st_size)
    monkeypatch.setattr(assets, "DIGEST", hashlib.sha256(source.read_bytes()).hexdigest())
    return assets, catalog


def test_native_downloads_and_packs(gallery, tmp_path):
    assets, catalog = gallery
    assets.install(tmp_path, catalog)
    folder = tmp_path / "gallery"
    manifest = json.loads((folder / "manifest.json").read_text())
    specific = folder / "truck/Wraps-truck.zip"
    complete = folder / "Tesla-Gallery.zip"
    assert manifest["bytes"] == complete.stat().st_size
    assert manifest["vehicles"]["truck"]["bytes"] == specific.stat().st_size
    assert len(list((folder / "truck").glob("*.jpg"))) == 12
    with ZipFile(specific) as trim, ZipFile(complete) as all_wraps:
        assert sorted(trim.namelist()) == ["SpaceX/Wraps/FalconHeavy.png", "Studio/Wraps/Chicane.png"]
        for row in manifest["designs"]:
            png = (folder / "truck" / (row["stem"] + ".png")).read_bytes()
            name = assets.pack_name(row["id"])
            assert png == trim.read(name) == all_wraps.read("truck/" + name)
            assert row["bytes"]["truck"] == len(png)


def test_same_size_corrupt_bundle_rejected(gallery, tmp_path):
    assets, catalog = gallery
    (tmp_path / "bundle.zip").write_bytes(bytes(assets.SIZE))
    with pytest.raises(ValueError, match="Unexpected gallery bundle"):
        assets.install(tmp_path, catalog)


def test_wrong_native_alpha_rejected(gallery, tmp_path):
    assets, catalog = gallery
    Image.new("RGBA", (16, 8), (0, 0, 0, 106)).save(tmp_path / "mask.png")
    with pytest.raises(ValueError, match="Invalid truck wrap"):
        assets.install(tmp_path, catalog)
