from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image
from tesla_wrap.convert import main
from tesla_wrap.utils import mirror_left


def _source(path: Path, size=(80, 40), color=(200, 30, 30)) -> Path:
    im = Image.new("RGB", size, color)
    # Make the source left/right asymmetric so mirroring is observable.
    im.putpixel((0, 0), (10, 220, 40))
    im.save(path)
    return path


def test_cover_contain_tile_mirror(tmp_path: Path, square_template: Path):
    src = _source(tmp_path / "art.png")
    for mode in ("cover", "contain", "tile"):
        out = tmp_path / f"{mode}_Wrap.png"
        rc = main(
            [
                "--input",
                str(src),
                "--template",
                str(square_template),
                "--output",
                str(out),
                "--mode",
                mode,
            ]
        )
        assert rc == 0
        im = Image.open(out)
        assert im.size == (512, 512)
        assert im.mode == "RGBA"

    mirrored = tmp_path / "Mirror_Wrap.png"
    main(
        [
            "--input",
            str(src),
            "--template",
            str(square_template),
            "--output",
            str(mirrored),
            "--mirror",
        ]
    )
    arr = np.array(Image.open(mirrored).convert("RGB"))
    assert np.array_equal(arr, mirror_left(arr))


def test_exif_orientation_and_size_finish_sanitize(tmp_path: Path, square_template: Path):
    src = tmp_path / "rot.jpg"
    im = Image.new("RGB", (40, 80), (20, 180, 40))
    exif = im.getexif()
    exif[274] = 6  # rotate 90 CW
    im.save(src, exif=exif)
    out = tmp_path / "this_filename_is_way_too_long_for_tesla.png"
    rc = main(
        [
            "--input",
            str(src),
            "--template",
            str(square_template),
            "--output",
            str(out),
            "--size",
            "512",
            "--finish",
            "satin",
            "--finish-strength",
            "0.4",
            "--sanitize-filename",
        ]
    )
    assert rc == 0
    written = list(tmp_path.glob("*.png"))
    wraps = [p for p in written if p.name != "template.png"]
    assert wraps
    assert all(len(p.name) <= 30 for p in wraps)


def test_bad_finish_strength(tmp_path: Path, square_template: Path):
    src = _source(tmp_path / "art.png")
    try:
        main(
            [
                "--input",
                str(src),
                "--template",
                str(square_template),
                "--output",
                str(tmp_path / "Out.png"),
                "--finish",
                "metallic",
                "--finish-strength",
                "1.5",
            ]
        )
        raise AssertionError("expected SystemExit")
    except SystemExit as exc:
        assert "finish-strength" in str(exc)
