"""Exercise Pages staging without downloading or distributing third-party models."""

import hashlib
from pathlib import Path

import pytest
from tesla_wrap import vehicles
from tesla_wrap.common import MODELS


@pytest.fixture
def mesh_source(tmp_path, monkeypatch):
    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[1]))
    from pages import build

    source = tmp_path / "fixtures"
    source.mkdir()
    for slug in MODELS:
        payload = slug.encode()
        monkeypatch.setitem(vehicles.MESH_SHA256, slug, hashlib.sha256(payload).hexdigest())
        (source / f"{slug}.glb").write_bytes(payload)
    (source / "extra.glb").write_bytes(b"unlisted")
    monkeypatch.setenv("TESLA_MESH_DIR", str(source))
    monkeypatch.setattr(build, "download_mesh", lambda slug: pytest.fail(f"unexpected download of {slug}"))
    return build, source


def test_only_pinned_models_are_staged(mesh_source, tmp_path):
    build, source = mesh_source
    stage = tmp_path / "stage"
    paths = build.stage_meshes(stage)
    assert len(paths) == len(list(stage.rglob("*.glb"))) == len(MODELS) == 12
    for slug in MODELS:
        assert paths[slug] == f"./models/{vehicles.MESH_REV}/{slug}.glb"
        assert (stage / paths[slug]).read_bytes() == (source / f"{slug}.glb").read_bytes()
        assert all(url.startswith("https://") for url in vehicles.mesh_urls(slug))
    assert vehicles.MESH_REV in (stage / "models" / vehicles.MESH_REV / "NOTICE.txt").read_text()


@pytest.mark.parametrize("payload", [None, b"corrupt", b"modely-2025-base"])
def test_bad_fixture_cannot_replace_published_files(mesh_source, tmp_path, payload):
    build, source = mesh_source
    path = source / "modely-2025-premium.glb"
    if payload is None:
        path.unlink()
    else:
        path.write_bytes(payload)
    output = tmp_path / "published"
    output.mkdir()
    (output / "index.html").write_text("old")
    with pytest.raises(SystemExit, match=path.name):
        build.build(output)
    assert list(output.iterdir()) == [output / "index.html"]
    assert (output / "index.html").read_text() == "old"


def test_downloads_also_require_matching_hashes(mesh_source, tmp_path, monkeypatch):
    build, _ = mesh_source
    monkeypatch.delenv("TESLA_MESH_DIR")
    monkeypatch.setattr(build, "download_mesh", lambda slug: slug.encode())
    assert build.stage_meshes(tmp_path / "good").keys() == MODELS.keys()
    monkeypatch.setattr(build, "download_mesh", lambda slug: b"wrong")
    with pytest.raises(SystemExit, match="integrity check failed"):
        build.stage_meshes(tmp_path / "bad")
