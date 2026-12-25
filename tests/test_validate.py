from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image
from tesla_wrap.validate import main, validate

from conftest import write_masked_wrap


def test_passing_wrap(tmp_path: Path, square_template: Path):
    wrap = write_masked_wrap(tmp_path / "Good_Wrap.png", square_template)
    assert validate(wrap, square_template, "wrap")


def test_renamed_jpeg_fails(tmp_path: Path, square_template: Path):
    wrap = write_masked_wrap(tmp_path / "src.png", square_template)
    jpeg = tmp_path / "Fake.png"
    Image.open(wrap).convert("RGB").save(jpeg, format="JPEG")
    assert not validate(jpeg, square_template, "wrap")


def test_oversize_file_fails(tmp_path: Path, square_template: Path):
    wrap = write_masked_wrap(tmp_path / "Huge.png", square_template)
    wrap.write_bytes(wrap.read_bytes() + b"\x00" * (1024 * 1024 + 10))
    assert not validate(wrap, None, "wrap")


def test_dimension_bounds(tmp_path: Path):
    small = tmp_path / "Small.png"
    Image.new("RGBA", (511, 511), (1, 2, 3, 255)).save(small)
    big = tmp_path / "Big.png"
    Image.new("RGBA", (1025, 1025), (1, 2, 3, 255)).save(big)
    nonsquare = tmp_path / "Wide.png"
    Image.new("RGBA", (800, 600), (1, 2, 3, 255)).save(nonsquare)
    assert not validate(small, None, "wrap")
    assert not validate(big, None, "wrap")
    assert not validate(nonsquare, None, "wrap")


def test_cybertruck_native_and_stretched(tmp_path: Path, cyber_template: Path):
    native = write_masked_wrap(tmp_path / "Cyber.png", cyber_template)
    assert validate(native, cyber_template, "wrap")
    stretched = tmp_path / "Cyber_Sq.png"
    Image.open(native).resize((1024, 1024), Image.Resampling.NEAREST).save(stretched)
    assert validate(stretched, cyber_template, "wrap")


def test_mask_leak(tmp_path: Path, square_template: Path):
    wrap = write_masked_wrap(tmp_path / "Leak.png", square_template)
    im = Image.open(wrap).convert("RGBA")
    arr = np.array(im)
    arr[..., 3] = 255
    Image.fromarray(arr, "RGBA").save(wrap)
    assert not validate(wrap, square_template, "wrap")


def test_missing_file_exit_code(tmp_path: Path):
    rc = main([str(tmp_path / "nope.png")])
    assert rc == 1


def test_decal_and_plate_modes(tmp_path: Path):
    decal = tmp_path / "Holiday_Decal.png"
    Image.new("RGBA", (512, 512), (0, 0, 0, 0)).save(decal)
    plate = tmp_path / "Holiday_Plate.png"
    Image.new("RGB", (420, 200), (10, 20, 30)).save(plate)
    assert validate(decal, None, "decal")
    assert validate(plate, None, "plate")
    bad_plate = tmp_path / "Bad_Plate.png"
    Image.new("RGB", (512, 512), (10, 20, 30)).save(bad_plate)
    assert not validate(bad_plate, None, "plate")
    huge = tmp_path / "Huge_Plate.png"
    Image.new("RGB", (420, 200), (10, 20, 30)).save(huge)
    huge.write_bytes(huge.read_bytes() + b"\x00" * (500 * 1024))
    assert not validate(huge, None, "plate")
    assert validate(decal, None, "auto")
    assert validate(plate, None, "auto")
