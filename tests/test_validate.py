from __future__ import annotations

from pathlib import Path

import numpy as np
import pytest
from PIL import Image, PngImagePlugin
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
    wrap = tmp_path / "Huge.png"
    info = PngImagePlugin.PngInfo()
    info.add_text("Comment", "a" * (1024 * 1024))
    Image.open(square_template).save(wrap, pnginfo=info)
    assert not validate(wrap, square_template, "wrap")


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
    art = Image.new("RGBA", (512, 512))
    art.paste((20, 100, 200, 255), (160, 160, 352, 352))
    art.save(decal)
    plate = tmp_path / "Holiday_Plate.png"
    Image.new("RGB", (420, 200), (10, 20, 30)).save(plate)
    assert validate(decal, None, "decal")
    assert validate(plate, None, "plate")
    bad_plate = tmp_path / "Bad_Plate.png"
    Image.new("RGB", (512, 512), (10, 20, 30)).save(bad_plate)
    assert not validate(bad_plate, None, "plate")
    huge = tmp_path / "Huge_Plate.png"
    info = PngImagePlugin.PngInfo()
    info.add_text("Comment", "a" * (500 * 1024))
    Image.open(plate).save(huge, pnginfo=info)
    assert not validate(huge, None, "plate")
    assert validate(decal, None, "auto")
    assert validate(plate, None, "auto")


def test_auto_does_not_bypass_template(tmp_path: Path, square_template: Path, capsys):
    art = Image.new("RGBA", (512, 512))
    art.paste((200, 50, 70, 255), (0, 0, 220, 220))
    path = tmp_path / "Ambiguous.png"
    art.save(path)
    assert validate(path, None, "auto")
    assert not validate(path, square_template, "auto")
    assert "outside the template mask" in capsys.readouterr().out
    assert validate(path, square_template, "decal")


@pytest.mark.parametrize("kind,size", [("wrap", (512, 512)), ("decal", (512, 512)), ("plate", (420, 200))])
def test_no_invisible_assets(tmp_path: Path, kind: str, size: tuple[int, int]):
    path = tmp_path / "Empty.png"
    Image.new("RGBA", size, (30, 40, 50, 0)).save(path)
    assert not validate(path, None, kind)


def test_bad_png_chunks_in_batch(tmp_path: Path, square_template: Path, capsys):
    good = write_masked_wrap(tmp_path / "Good.png", square_template)
    data = good.read_bytes()
    # A valid pixel stream with a damaged IDAT checksum can still decode in Pillow.
    idat = data.index(b"IDAT")
    crc_start = idat + 4 + int.from_bytes(data[idat - 4 : idat], "big")
    broken = tmp_path / "BadCrc.png"
    broken.write_bytes(data[:crc_start] + bytes([data[crc_start] ^ 1]) + data[crc_start + 1 :])
    truncated = tmp_path / "Truncated.png"
    truncated.write_bytes(data[:-4])
    assert main([str(broken), str(truncated), str(good), "--template", str(square_template)]) == 1
    assert "1/3 passed" in capsys.readouterr().out


def test_reject_multiple_frames(tmp_path: Path):
    path = tmp_path / "Motion.png"
    first = Image.new("RGB", (420, 200), "red")
    second = Image.new("RGB", (420, 200), "blue")
    first.save(path, save_all=True, append_images=[second])
    assert not validate(path, None, "plate")


def test_sparse_art_outside_panels_fails(tmp_path: Path, square_template: Path):
    path = tmp_path / "Off_Panel.png"
    art = Image.new("RGBA", (512, 512))
    art.paste((220, 70, 80, 255), (0, 0, 16, 16))
    art.save(path)
    assert not validate(path, square_template)
