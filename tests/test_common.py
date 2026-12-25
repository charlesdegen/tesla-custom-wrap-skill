from __future__ import annotations

import io
from pathlib import Path

import numpy as np
import pytest
from PIL import Image
from tesla_wrap.common import (
    encode_png_under_limit,
    filename_problems,
    load_template,
    output_size_for,
    parse_color,
    sanitize_stem,
    save_png_under_limit,
)

from conftest import write_square_template


def test_parse_color_hex_forms():
    assert parse_color("#0a0") == (0, 170, 0)
    assert parse_color("112233") == (17, 34, 51)
    with pytest.raises(ValueError):
        parse_color("blue")


def test_sanitize_stem():
    assert sanitize_stem("My Wrap!") == "My Wrap"
    assert sanitize_stem("@@@") == "wrap"
    assert len(sanitize_stem("x" * 50)) == 26


def test_filename_26_27_boundary():
    ok = Path("A" * 26 + ".png")
    too_long = Path("A" * 27 + ".png")
    assert filename_problems(ok) == []
    problems = filename_problems(too_long)
    assert any("including '.png'" in p for p in problems)
    assert filename_problems(Path("bad$name.png"))
    assert filename_problems("linebreak\n.png")
    assert filename_problems("   .png")


def test_output_size_cybertruck_and_reject():
    assert output_size_for((1024, 768), None) == (1024, 768)
    assert output_size_for((1024, 768), 1024) == (1024, 768)
    with pytest.raises(ValueError):
        output_size_for((1024, 768), 512)
    with pytest.raises(ValueError):
        output_size_for((1024, 1024), 511)


def test_encode_png_preserves_alpha(tmp_path: Path):
    rng = np.random.default_rng(4)
    rgb = rng.integers(0, 255, size=(64, 64, 3), dtype=np.uint8)
    alpha = np.zeros((64, 64), dtype=np.uint8)
    alpha[8:56, 8:56] = 255
    alpha[8:12, 8:56] = 90
    im = Image.fromarray(np.dstack([rgb, alpha]), "RGBA")
    data, desc = encode_png_under_limit(im, limit=5000)
    assert len(data) <= 5000 and desc.startswith("quantized-")
    decoded = np.array(Image.open(io.BytesIO(data)).convert("RGBA"))
    assert np.array_equal(decoded[..., 3], alpha)
    assert not decoded[alpha == 0, :3].any()

    previous = tmp_path / "Existing.png"
    previous.write_bytes(data)
    with pytest.raises(RuntimeError, match="preserving alpha"):
        save_png_under_limit(im, previous, limit=40)
    assert previous.read_bytes() == data


def test_load_template(tmp_path: Path):
    path = write_square_template(tmp_path / "t.png")
    im, alpha = load_template(path)
    assert im.mode == "RGBA"
    assert alpha.shape == (512, 512)
    assert alpha.max() == 255
    with pytest.raises(SystemExit):
        load_template(tmp_path / "missing.png")


def test_template_requires_real_mask(tmp_path: Path, square_template: Path):
    candidate = tmp_path / "Template_export.png"
    Image.new("RGB", (512, 512), "navy").save(candidate)
    with pytest.raises(SystemExit, match="grayscale"):
        load_template(candidate)
    for fill in ("black", "white"):
        Image.new("L", (512, 512), fill).save(candidate)
        with pytest.raises(SystemExit, match="panels"):
            load_template(candidate)
    original = Image.open(square_template).getchannel("A")
    original.save(candidate)
    _, alpha = load_template(candidate)
    assert np.array_equal(np.asarray(original), alpha)
