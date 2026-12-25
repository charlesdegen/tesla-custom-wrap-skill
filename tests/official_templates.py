"""Run explicitly with pytest tests/official_templates.py after tesla-wrap fetch."""

from pathlib import Path

import pytest
from PIL import Image, ImageChops
from tesla_wrap.common import MODELS, SAFE_BYTES
from tesla_wrap.convert import main as convert
from tesla_wrap.fetch import resolve_model
from tesla_wrap.preview3d import check_wrap, main, preview_meta
from tesla_wrap.utils import WrapTemplate
from tesla_wrap.validate import validate_wrap_file
from tesla_wrap.vehicles import MASK_SHA256, MESH_SHA256, identify_template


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
    assert meta["digest"] == MESH_SHA256[slug]
    assert meta["vehicle"] == MODELS[slug]
    assert identify_template(tpl.alpha, tmp_path / "renamed.png", None) == slug
    other = next(key for key in MODELS if key != slug)
    with pytest.raises(SystemExit, match="template mask matches"):
        preview_meta(tpl, image.size, other)
    with pytest.raises(SystemExit, match="template mask matches"):
        identify_template(tpl.alpha, tmp_path / other / "template.png", None)
    check_wrap(image.convert("RGBA"), tpl)
    small = (512, 512) if slug != "cybertruck" else (688, 516)
    check_wrap(image.convert("RGBA").resize(small), tpl)
    if slug == "cybertruck":
        check_wrap(image.convert("RGBA").resize((1024, 1024)), tpl)


def test_all_trim_pairs():
    assert set(MODELS) == set(MASK_SHA256) == set(MESH_SHA256)
    assert len(set(MESH_SHA256.values())) == len(MODELS)
    templates = {k: WrapTemplate(resolve_model(Path("templates"), k)) for k in MODELS}
    for slug, tpl in templates.items():
        for key, other in templates.items():
            if key != slug:
                with pytest.raises(SystemExit, match="wrap does not fit"):
                    check_wrap(other.image, tpl)


def test_wrong_inputs_leave_preview_intact(tmp_path):
    tpl = resolve_model(Path("templates"), "modely-2025-premium")
    wrong = resolve_model(Path("templates"), "modely-2025-performance")
    out = tmp_path / "Studio.html"
    out.write_text("original")
    args = ["--template", str(tpl), "-o", str(out)]
    with pytest.raises(SystemExit, match="wrap does not fit"):
        main([*args, "--wrap", str(wrong)])
    with pytest.raises(SystemExit, match="integrity check failed"):
        main([*args, "--wrap", str(tpl), "--mesh", str(wrong)])
    assert out.read_text() == "original"
