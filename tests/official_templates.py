"""Run explicitly with pytest tests/official_templates.py after tesla-wrap fetch."""

from pathlib import Path

import pytest
from PIL import Image, ImageChops
from tesla_wrap.common import MODELS, SAFE_BYTES
from tesla_wrap.convert import main as convert
from tesla_wrap.fetch import resolve_model
from tesla_wrap.preview3d import preview_meta
from tesla_wrap.utils import WrapTemplate
from tesla_wrap.validate import validate_wrap_file


@pytest.mark.parametrize("slug", MODELS)
def test_native_round_trip(slug, tmp_path):
    template = resolve_model(Path("templates"), slug)
    tpl = WrapTemplate(template)
    assert tpl.size == ((1024, 768) if slug == "cybertruck" else (1024, 1024))

    art, out = tmp_path / "art.png", tmp_path / "Stripes.png"
    stripes = Image.new("RGB", (64, 64), "#181a20")
    stripes.paste("#7fd1c8", (24, 0, 40, 64))
    stripes.save(art)
    assert convert(["--input", str(art), "--template", str(template), "--mode", "tile", "-o", str(out)]) == 0
    passed, errors, warnings, image, size = validate_wrap_file(out, template)
    assert passed and not warnings, (errors, warnings)
    assert size <= SAFE_BYTES and image.size == tpl.size
    alpha = image.convert("RGBA").getchannel("A")
    assert ImageChops.difference(alpha, tpl.image.getchannel("A")).getbbox() is None
    meta = preview_meta(tpl, image.size, None)
    assert meta["model"] == slug
    assert meta["shell"] == {"model3": "sedan", "modely": "suv"}.get(slug.split("-")[0], slug.split("-")[0])
    assert meta["roof_glass"]
    for role in ("hood", "front", "rear", "left", "right"):
        assert meta["roles"][role] and meta["occupancy"][role] > 0.08
