from __future__ import annotations

import html
from pathlib import Path

from PIL import Image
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


def test_preview3d_embed_escape_roles(tmp_path: Path, square_template: Path):
    wrap = write_masked_wrap(tmp_path / "Role_Wrap.png", square_template)
    out = tmp_path / "preview3d.html"
    title = "Wrap <script>alert(1)</script>"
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
    assert "<script>alert(1)</script>" not in text.split("<title>")[1].split("</title>")[0]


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
