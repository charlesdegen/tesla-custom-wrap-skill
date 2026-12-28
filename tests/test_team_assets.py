"""Test the release pipeline without network, browser, model downloads or public artwork."""

import csv
import io
import json
from dataclasses import replace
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


@pytest.fixture(params=["TEAMS", "NHL"])
def teams(tmp_path, monkeypatch, request):
    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[1]))
    from pages import team_assets as a

    site = tmp_path / "site"
    archive = tmp_path / "archive"
    output = tmp_path / "art"
    cards = [
        {"id": "mlb-one", "name": "One", "group": "MLB"},
        {"id": "nhl-canadiens", "name": "Montréal Canadiens", "group": "NHL"},
    ]
    card = cards[1] if request.param == "NHL" else cards[0]
    key, group = card["id"], card["group"]
    gallery = replace(getattr(a, request.param), groups={group: 1})
    monkeypatch.setattr(a, request.param, gallery)
    catalog = {
        "car": {"vehicle": "Car", "width": 16, "height": 8, "sample": "sample.png", "digest": "test-mesh"}
    }
    monkeypatch.setattr(a, "MODELS", {"car": "Car"})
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
        member = f"car/{group} 01/Wraps/{label[0]}-{key}.png"
        link = a.STUDIO + f"?vehicle=car&design={key}" + ("&edition=race" if edition == "race" else "")
        csv_file = io.StringIO()
        table = csv.writer(csv_file)
        table.writerow(["Vehicle", "Collection", "Name", "PNG path", "Bytes", "SHA256", "Edit link"])
        table.writerow(["car", group, card["name"], member, len(png), a.sha(png), link])
        index = csv_file.getvalue().encode()
        (archive / f"{label}-catalog.csv").write_bytes(index)
        path = archive / f"{gallery.prefix}-{label}.zip"
        with ZipFile(path, "x") as source:
            a.put(source, member, png)
            a.put(source, "Catalog.csv", index)
            a.put(source, "README.txt", b"testing")
        path.with_suffix(".sha256").write_text(f"{a.sha(path.read_bytes())}  {path.name}\n")

        views = []
        for j, angle in enumerate(a.VIEWS):
            photo = image("WEBP", 20 * i + 2 * j, (768, 512))
            (frames / f"{key}-{edition}-{angle}.webp").write_bytes(photo)
            views.append(a.sha(photo))
        data.append(dict(slug="car", id=key, edition=edition, views=views, sha256=a.sha(png)))
    (output / "views.jsonl").write_text("".join(json.dumps(row) + "\n" for row in data))
    a.packs(archive, output, site, gallery)
    return a, site, catalog, output, gallery


def pin(a, path, monkeypatch, gallery):
    monkeypatch.setenv(gallery.env, str(path))
    monkeypatch.setattr(
        a, gallery.folder.upper(), replace(gallery, size=path.stat().st_size, digest=a.sha(path.read_bytes()))
    )


def test_vehicle_pack_and_review(teams, monkeypatch):
    a, site, catalog, output, gallery = teams
    a.views(output, site, gallery)
    bundle = output / "release" / gallery.bundle
    pin(a, bundle, monkeypatch, gallery)
    install = a.install_nhl if gallery.folder == "nhl" else a.install
    install(site, catalog)
    folder = site / "gallery" / gallery.folder
    [card] = a.records(site, gallery)
    index = json.loads((folder / "packs.json").read_bytes())
    assert index["release"] == (a.NHL_RELEASE if gallery.folder == "nhl" else a.RELEASE)
    assert "wraps" not in index["vehicles"]["car"]
    assert index["vehicles"]["car"]["zip"] == f"{gallery.prefix}-car.zip"
    assert len(list((folder / "car").iterdir())) == 12
    manifest = json.loads((folder / "manifest.json").read_text())
    assert manifest["catalogSha256"] == a.sha(json.dumps([card], separators=(",", ":")).encode())
    vehicle = manifest["vehicles"]["car"]
    pack = output / "release" / vehicle["zip"]
    assert a.sha(pack.read_bytes()) == vehicle["sha256"]
    with ZipFile(pack) as z:
        for edition, label in a.EDITIONS.items():
            stem = f"{card['id']}-{edition}"
            info = vehicle["wraps"][stem]
            file = z.read(f"{label}/{card['group']} 01/Wraps/{info['filename']}")
            assert a.sha(file) == info["sha256"]
            assert file == (output / "png/car" / f"{stem}.png").read_bytes()
            for angle in a.VIEWS:
                name = f"car/{stem}-{angle}.webp"
                assert (folder / name).read_bytes() == (output / "views" / name).read_bytes()
    assert not list(folder.rglob("*.zip"))
    assert not list(folder.rglob("*.png"))


@pytest.mark.parametrize("field", ["catalog", "mesh", "mask", "unexpected", "corrupt"])
def test_reject_stale_or_corrupt_gallery(teams, monkeypatch, field):
    a, site, catalog, output, gallery = teams
    a.views(output, site, gallery)
    bundle = output / "release" / gallery.bundle
    if field == "unexpected":
        with ZipFile(bundle, "a") as z:
            a.put(z, "../other", b"extra")
    pin(a, bundle, monkeypatch, gallery)
    install = a.install_nhl if gallery.folder == "nhl" else a.install
    if field == "corrupt":
        bundle.write_bytes(bytes(bundle.stat().st_size))
    if field == "mask":
        (site / "sample.png").write_bytes(image("PNG", 0, alpha=100))
    if field == "mesh":
        catalog["car"]["digest"] = "new"
    if field == "catalog":
        (site / "collections-v2.json").write_text("[]")
    with pytest.raises(ValueError):
        install(site, catalog)
    assert not (site / "gallery").exists()


@pytest.mark.parametrize("field", ["missing", "repeated", "substituted", "wrong-png"])
def test_reject_mismatched_six_angle_review(teams, field):
    a, site, _, output, gallery = teams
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
        a.views(output, site, gallery)
    assert not (output / "release" / gallery.bundle).exists()


def test_deterministic_archive_and_input_verification(teams, tmp_path):
    a, site, _, first, gallery = teams
    original = tmp_path / "archive"
    other = tmp_path / "repeat"
    [card] = a.records(original, gallery)
    # The same archive also works if it predates the other collection.
    (original / "collections-v2.json").write_text(json.dumps([card]))
    a.packs(original, other, site, gallery)
    assert (first / "team-manifest.json").read_bytes() == (other / "team-manifest.json").read_bytes()
    assert (first / f"release/{gallery.prefix}-car.zip").read_bytes() == (
        other / f"release/{gallery.prefix}-car.zip"
    ).read_bytes()
    (original / f"{gallery.prefix}-Signature.sha256").write_text("mismatch")
    with pytest.raises(ValueError, match="Edition hash changed"):
        a.packs(original, tmp_path / "failed", site, gallery)


def test_cross_release_detection(teams):
    a, site, catalog, output, gallery = teams
    other = a.NHL if gallery.folder == "teams" else a.TEAMS
    manifest = json.loads((output / "team-manifest.json").read_bytes())
    manifest["release"] = other.release
    with pytest.raises(ValueError, match="gallery changed"):
        a.check_manifest(site, catalog, manifest, gallery)

    [card] = a.records(site, gallery)
    card["name"] = "New name"
    (site / "collections-v2.json").write_text(json.dumps([card]))
    with pytest.raises(ValueError, match="gallery changed"):
        a.views(output, site, gallery)


def test_wrong_mask_and_invalid_webp(teams):
    a, _, catalog, _, _ = teams
    with pytest.raises(ValueError, match="mask"):
        a.native(image("PNG", 100), "test.png", catalog["car"], bytes(16 * 8))
    with pytest.raises(ValueError, match="preview"):
        a.check_view(image("WEBP", 100), "tiny.webp")
