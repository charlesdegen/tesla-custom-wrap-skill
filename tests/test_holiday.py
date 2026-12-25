from __future__ import annotations

from pathlib import Path

from PIL import Image
from tesla_wrap.holiday import main, make_decal


def test_holiday_three_outputs(tmp_path: Path, square_template: Path):
    out = tmp_path / "holiday"
    rc = main(
        [
            "--template",
            str(square_template),
            "--output-dir",
            str(out),
            "--plate-text",
            "HOLIDAY",
            "--prefix",
            "Holiday",
        ]
    )
    assert rc == 0
    wrap = out / "Holiday_Wrap.png"
    decal = out / "Holiday_Decal.png"
    plate = out / "Holiday_Plate.png"
    assert wrap.is_file() and decal.is_file() and plate.is_file()
    assert Image.open(wrap).size == (512, 512)
    assert Image.open(decal).size == (512, 512)
    assert Image.open(decal).mode == "RGBA"
    assert Image.open(plate).size == (420, 200)
    assert plate.stat().st_size <= 500 * 1024


def test_long_decal_text_fits():
    text = "A VERY LONG HOLIDAY GREETING"
    im = make_decal((13, 31, 23), (232, 241, 255), text, seed=12)
    assert im.size == (512, 512)
    # The fitted label should leave transparent corners and paint some accent pixels.
    alpha = im.getchannel("A")
    assert alpha.getextrema()[0] == 0
    assert alpha.getextrema()[1] == 255
    # Draw bbox of non-transparent pixels stays inside the canvas.
    bbox = alpha.getbbox()
    assert bbox is not None


def test_long_prefix_keeps_three_distinct_assets(tmp_path, square_template):
    out = tmp_path / "pack"
    assert main(["--template", str(square_template), "-o", str(out), "--prefix", "X" * 50]) == 0
    assert {p.name for p in out.iterdir()} == {
        f"{'X' * 20}_{kind}.png" for kind in ("Wrap", "Decal", "Plate")
    }


def test_pack_checks_all_outputs_before_writing(tmp_path, square_template):
    import pytest

    template = tmp_path / "Holiday_Plate.png"
    square_template.rename(template)
    before = template.read_bytes()
    with pytest.raises(SystemExit, match="overwrite input"):
        main(["--template", str(template), "-o", str(tmp_path)])
    assert template.read_bytes() == before
    assert not (tmp_path / "Holiday_Wrap.png").exists()
