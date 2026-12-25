"""Run the installed package from a caller's workspace without network access."""

import subprocess
import sys
from pathlib import Path

import pytest
from PIL import Image, ImageChops
from tesla_wrap.cli import main

from conftest import write_square_template


def test_installed_quickstart(tmp_path: Path):
    def run(*args):
        result = subprocess.run(
            [sys.executable, "-I", "-m", "tesla_wrap", *args],
            cwd=tmp_path,
            check=True,
            text=True,
            capture_output=True,
        )
        return result.stdout.strip()

    model = "modely-2025-premium"
    template = write_square_template(tmp_path / "templates" / model / "template.png")
    tpl = run("fetch", "--model", model)
    assert Path(tpl) == template.resolve()
    wrap = "output/Contour.png"
    run("data", "topo", "--template", tpl, "--seed", "7", "-o", wrap)
    assert "1/1 passed" in run("validate", wrap, "--template", tpl)
    run("preview", wrap, "--template", tpl, "-o", "output/Sheet.png")
    run("preview3d", "--wrap", wrap, "--template", tpl, "-o", "output/Studio.html")
    with Image.open(tmp_path / wrap) as image, Image.open(template) as mask:
        assert ImageChops.difference(image.getchannel("A"), mask.getchannel("A")).getbbox() is None
    with Image.open(tmp_path / "output/Sheet.png") as sheet:
        sheet.verify()
    assert "data:image/png;base64," in (tmp_path / "output/Studio.html").read_text(encoding="utf-8")


def test_preview_never_overwrites_source(square_template):
    before = square_template.read_bytes()
    with pytest.raises(SystemExit, match="overwrite input"):
        main(["preview", str(square_template), "-o", str(square_template)])
    assert square_template.read_bytes() == before


def test_cli_reports_unreadable_image(tmp_path):
    bad = tmp_path / "bad.png"
    bad.write_bytes(b"corrupt")
    with pytest.raises(SystemExit, match="cannot identify image"):
        main(["preview", str(bad)])
