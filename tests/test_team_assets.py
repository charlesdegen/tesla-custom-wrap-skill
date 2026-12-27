"""Test the release pipeline without network, browser, model downloads or public artwork."""

import csv
import io
import json
from pathlib import Path
from zipfile import ZipFile

import pytest
from PIL import Image


def image(fmt, n, size=(16, 8), alpha=211):
    mode = "RGB" if fmt == "WEBP" else "RGBA"
    color = (n, 2, 3) if mode == "RGB" else (n, 2, 3, alpha)
    output = io.BytesIO()
    Image.new(mode, size, color).save(output, fmt, lossless=True)
    return output.getvalue()


@pytest.fixture
def teams(tmp_path, monkeypatch):
    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[1]))
    from pages import team_assets as a

    site = tmp_path / "site"
    archive = tmp_path / "archive"
    output = tmp_path / "art"
    cards = [{"id": "mlb-one", "name": "One", "group": "MLB"}]
    catalog = {
        "car": {"vehicle": "Car", "width": 16, "height": 8, "sample": "sample.png", "digest": "test-mesh"}
    }
    monkeypatch.setattr(a, "MODELS", {"car": "Car"})
    monkeypatch.setattr(a, "records", lambda _: cards)
    for folder in site, archive:
        folder.mkdir()
        (folder / "collections-v2.json").write_text(json.dumps(cards))
    (site / "catalog.json").write_text(json.dumps(catalog))
    (site / "sample.png").write_bytes(image("PNG", 0))
    frames = output / "views" / "car"
    frames.mkdir(parents=True)
    data = []
    for i, (edition, label) in enumerate(a.EDITIONS.items()):
        png = image("PNG", i + 10)
        member = f"car/MLB 01/Wraps/{label[0]}-mlb-one.png"
        link = a.STUDIO + "?vehicle=car&design=mlb-one" + ("&edition=race" if edition == "race" else "")
        csv_file = io.StringIO()
        table = csv.writer(csv_file)
        table.writerow(["Vehicle", "Collection", "Name", "PNG path", "Bytes", "SHA256", "Edit link"])
        table.writerow(["car", "MLB", "One", member, len(png), a.sha(png), link])
        index = csv_file.getvalue().encode()
        (archive / f"{label}-catalog.csv").write_bytes(index)
        path = archive / f"Team-Tech-{label}.zip"
        with ZipFile(path, "x") as source:
            a.put(source, member, png)
            a.put(source, "Catalog.csv", index)
            a.put(source, "README.txt", b"testing")
        path.with_suffix(".sha256").write_text(f"{a.sha(path.read_bytes())}  {path.name}\n")

        views = []
        for j, angle in enumerate(a.VIEWS):
            photo = image("WEBP", 20 * i + 2 * j, (768, 512))
            (frames / f"mlb-one-{edition}-{angle}.webp").write_bytes(photo)
            views.append(a.sha(photo))
        data.append(dict(slug="car", id="mlb-one", edition=edition, views=views, sha256=a.sha(png)))
    (output / "views.jsonl").write_text("".join(json.dumps(row) + "\n" for row in data))
    a.packs(archive, output, site)
    return a, site, catalog, output


def pin(a, path, monkeypatch):
    monkeypatch.setenv("WRAP_TEAM_BUNDLE", str(path))
    monkeypatch.setattr(a, "SIZE", path.stat().st_size)
    monkeypatch.setattr(a, "DIGEST", a.sha(path.read_bytes()))


def test_vehicle_pack_and_review(teams, monkeypatch):
    a, site, catalog, output = teams
    a.views(output, site)
    bundle = output / "release" / a.BUNDLE
    pin(a, bundle, monkeypatch)
    a.install(site, catalog)
    folder = site / "gallery/teams"
    index = json.loads((folder / "packs.json").read_bytes())
    assert "wraps" not in index["vehicles"]["car"]
    assert index["vehicles"]["car"]["zip"] == "Team-Tech-car.zip"
    assert len(list((folder / "car").iterdir())) == 12
    manifest = json.loads((folder / "manifest.json").read_text())
    vehicle = manifest["vehicles"]["car"]
    pack = output / "release" / vehicle["zip"]
    assert a.sha(pack.read_bytes()) == vehicle["sha256"]
    with ZipFile(pack) as z:
        for edition, label in a.EDITIONS.items():
            stem = "mlb-one-" + edition
            info = vehicle["wraps"][stem]
            file = z.read(f"{label}/MLB 01/Wraps/{info['filename']}")
            assert a.sha(file) == info["sha256"]
            assert file == (output / "png/car" / f"{stem}.png").read_bytes()
            for angle in a.VIEWS:
                name = f"car/{stem}-{angle}.webp"
                assert (folder / name).read_bytes() == (output / "views" / name).read_bytes()
    assert not list(folder.rglob("*.zip"))
    assert not list(folder.rglob("*.png"))


@pytest.mark.parametrize("field", ["catalog", "mesh", "mask", "unexpected", "corrupt"])
def test_reject_stale_or_corrupt_gallery(teams, monkeypatch, field):
    a, site, catalog, output = teams
    a.views(output, site)
    bundle = output / "release" / a.BUNDLE
    if field == "unexpected":
        with ZipFile(bundle, "a") as z:
            a.put(z, "../other", b"extra")
    pin(a, bundle, monkeypatch)
    if field == "corrupt":
        bundle.write_bytes(bytes(a.SIZE))
    if field == "mask":
        (site / "sample.png").write_bytes(image("PNG", 0, alpha=100))
    if field == "mesh":
        catalog["car"]["digest"] = "new"
    if field == "catalog":
        (site / "collections-v2.json").write_text("[]")
    with pytest.raises(ValueError):
        a.install(site, catalog)
    assert not (site / "gallery").exists()


@pytest.mark.parametrize("field", ["missing", "repeated", "substituted", "wrong-png"])
def test_reject_mismatched_six_angle_review(teams, field):
    a, site, _, output = teams
    path = output / "views.jsonl"
    rows = [json.loads(line) for line in path.read_text().splitlines()]
    if field == "missing":
        rows.pop()
    if field == "repeated":
        rows[1]["views"] = rows[0]["views"]
    if field == "substituted":
        rows[0]["views"].reverse()
    if field == "wrong-png":
        rows[0]["sha256"] = rows[1]["sha256"]
    path.write_text("\n".join(json.dumps(r) for r in rows))
    with pytest.raises(ValueError):
        a.views(output, site)
    assert not (output / "release" / a.BUNDLE).exists()


def test_deterministic_archive_and_input_verification(teams, tmp_path):
    a, site, _, first = teams
    original = tmp_path / "archive"
    other = tmp_path / "repeat"
    a.packs(original, other, site)
    assert (first / "team-manifest.json").read_bytes() == (other / "team-manifest.json").read_bytes()
    assert (first / "release/Team-Tech-car.zip").read_bytes() == (
        other / "release/Team-Tech-car.zip"
    ).read_bytes()
    (original / "Team-Tech-Signature.sha256").write_text("mismatch")
    with pytest.raises(ValueError, match="Edition hash changed"):
        a.packs(original, tmp_path / "failed", site)


def test_wrong_mask_and_invalid_webp(teams):
    a, _, catalog, _ = teams
    with pytest.raises(ValueError, match="mask"):
        a.native(image("PNG", 100), "test.png", catalog["car"], bytes(16 * 8))
    with pytest.raises(ValueError, match="preview"):
        a.check_view(image("WEBP", 100), "tiny.webp")
