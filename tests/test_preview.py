from __future__ import annotations

import base64
import hashlib
import html
import io
import json
import urllib.request
from pathlib import Path

import pytest
from PIL import Image
from tesla_wrap import preview3d
from tesla_wrap.preview import main as preview_main
from tesla_wrap.preview3d import main as preview3d_main
from tesla_wrap.utils import WrapTemplate
from tesla_wrap.uv_roles import assign_panel_roles

from conftest import write_cybertruck_template, write_masked_wrap, write_square_template


def test_preview_sheet_size(tmp_path: Path, square_template: Path):
    wrap = write_masked_wrap(tmp_path / "Sheet_Wrap.png", square_template)
    out = tmp_path / "preview.png"
    rc = preview_main([str(wrap), "--template", str(square_template), "--output", str(out), "--tile", "128"])
    assert rc == 0
    im = Image.open(out)
    assert im.size[0] > 128
    assert im.size[1] > 128


def test_preview3d_embed_escape_titles(tmp_path: Path, square_template: Path):
    wrap = write_masked_wrap(tmp_path / "Role_Wrap.png", square_template)
    out = tmp_path / "preview3d.html"
    title = "Wrap </title><script>alert(1)</script> __WRAP_DATA__ __META_JSON__ __IMPORT_MAP__"
    rc = preview3d_main(
        [
            "--wrap",
            str(wrap),
            "--template",
            str(square_template),
            "--output",
            str(out),
            "--title",
            title,
        ]
    )
    assert rc == 0
    text = out.read_text(encoding="utf-8")
    assert "data:image/png;base64," in text
    assert html.escape(title, quote=True) in text
    assert "<script>alert(1)</script>" not in text
    assert read_imports(text) == preview3d.MODULE_URLS
    data = text.split("data:image/png;base64,", 1)[1].split('"', 1)[0]
    with Image.open(io.BytesIO(base64.b64decode(data))) as embedded, Image.open(wrap) as original:
        assert embedded.mode == "RGBA"
        assert embedded.tobytes() == original.tobytes()


def read_imports(page: str) -> dict:
    return json.loads(page.split('<script type="importmap">', 1)[1].split("</script>", 1)[0])["imports"]


def test_preview3d_offline_file(tmp_path: Path, cyber_template: Path, monkeypatch):
    # Small local stand-ins exercise the real digest checks and data URL encoding.
    files = {
        "GLTFLoader.js": b"export class GLTFLoader {}",
        "BufferGeometryUtils.js": b"export const utils = {};",
        "LICENSE": b"Example license",
        "three.module.js": b"export const THREE = {};",
        "OrbitControls.js": b"export class OrbitControls {}",
        "RoomEnvironment.js": b"export class RoomEnvironment {}",
    }
    hashes = {name: hashlib.sha256(data).hexdigest() for name, data in files.items()}
    monkeypatch.setattr(preview3d, "SHA256", hashes)
    monkeypatch.setattr(urllib.request, "urlopen", lambda url, timeout: io.BytesIO(files[Path(url).name]))

    wrap = write_masked_wrap(tmp_path / "Truck.png", cyber_template)
    out = tmp_path / "offline" / "studio.html"
    args = ["--wrap", str(wrap), "--template", str(cyber_template), "-o", str(out), "--vendor-three"]
    assert preview3d_main(args) == 0
    assert list(out.parent.iterdir()) == [out]
    page = out.read_text(encoding="utf-8")
    imports = read_imports(page)
    assert imports.keys() == preview3d.MODULE_URLS.keys()
    for name, src in imports.items():
        assert src.startswith("data:text/javascript;base64,")
        module = base64.b64decode(src.split(",", 1)[1], validate=True)
        assert module.endswith(files[Path(preview3d.MODULE_URLS[name]).name])
        if name == "three":
            assert files["LICENSE"] in module
    meta = json.loads(page.split('id="wrap-data">', 1)[1].split("</script>", 1)[0])
    # Even a correctly named folder must not turn an unknown mask into a real car.
    assert meta["model"] is None and not meta["urls"] and not meta["digest"]

    files["OrbitControls.js"] = b"bad download"
    with pytest.raises(SystemExit, match="integrity check failed"):
        preview3d_main(args)
    assert out.read_text(encoding="utf-8") == page


def test_preview3d_rejects_unknown_model_and_protects_sources(tmp_path: Path, square_template: Path):
    wrap = write_masked_wrap(tmp_path / "Wrap.png", square_template)
    args = ["--wrap", str(wrap), "--template", str(square_template)]
    out = tmp_path / "preview.html"
    with pytest.raises(SystemExit) as exc:
        preview3d_main([*args, "-o", str(out), "--model", "modelz"])
    assert exc.value.code == 2
    assert not out.exists()
    original = wrap.read_bytes()
    out.symlink_to(wrap)
    for path in (out, square_template):
        with pytest.raises(SystemExit, match="overwrite input"):
            preview3d_main([*args, "-o", str(path)])
    assert original == wrap.read_bytes()


def test_square_and_cyber_role_mapping(tmp_path: Path):
    square = write_square_template(tmp_path / "square.png", painted_roof=True)
    mapping = assign_panel_roles(__import__("numpy").array(Image.open(square).convert("RGBA"))[..., 3])
    for role in ("hood", "roof", "left", "right", "front", "rear"):
        assert mapping["roles"][role] is not None, role
        x0, y0, x1, y1 = mapping["roles"][role]
        assert x1 > x0 and y1 > y0

    glass = write_square_template(tmp_path / "glass.png", painted_roof=False)
    glass_map = assign_panel_roles(__import__("numpy").array(Image.open(glass).convert("RGBA"))[..., 3])
    assert glass_map["roof_glass"] is True
    assert glass_map["roles"]["hood"] is not None
    assert glass_map["roles"]["front"] is not None
    assert glass_map["roles"]["rear"] is not None

    cyber = write_cybertruck_template(tmp_path / "cybertruck" / "template.png")
    cyber_map = assign_panel_roles(
        __import__("numpy").array(Image.open(cyber).convert("RGBA"))[..., 3],
        template_path=cyber,
    )
    assert cyber_map["shell"] == "cybertruck"
    for role in ("hood", "left", "right", "front", "rear"):
        assert cyber_map["roles"][role] is not None, role
    WrapTemplate(cyber)


def test_mesh_integrity_and_fallback(monkeypatch):
    from tesla_wrap import vehicles

    slug = "modely-l"
    model = b"glTF test"
    monkeypatch.setitem(vehicles.MESH_SHA256, slug, hashlib.sha256(model).hexdigest())
    calls = []

    def offline(request, timeout):
        calls.append(request.full_url)
        if request.host != "api.github.com":
            raise OSError("host down")
        assert request.get_header("Accept") == "application/vnd.github.raw+json"
        return io.BytesIO(model)

    monkeypatch.setattr(urllib.request, "urlopen", offline)
    assert vehicles.download_mesh(slug) == model
    assert tuple(calls) == vehicles.mesh_urls(slug)
    assert len(calls) == 3
    assert all(vehicles.MESH_REV in url and "/modely-l.glb" in url for url in calls)
    assert calls[-1].endswith(f"/contents/docs/models/modely-l.glb?ref={vehicles.MESH_REV}")
    large = vehicles.mesh_urls("modely-2025-performance")
    assert len(large) == 2 and large[-1].startswith("https://api.github.com/")
    with pytest.raises(SystemExit, match="integrity check failed"):
        vehicles.verify_mesh("modely", model)
    with pytest.raises(ValueError):
        vehicles.mesh_urls("../unknown")
    monkeypatch.setattr(urllib.request, "urlopen", lambda url, timeout: io.BytesIO(b"wrong"))
    with pytest.raises(SystemExit, match="integrity check failed"):
        vehicles.download_mesh(slug)
