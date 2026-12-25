from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image
from tesla_wrap.panels import island_table, main, parse_place
from tesla_wrap.utils import WrapTemplate


def test_area_ordered_islands(square_template: Path):
    tpl = WrapTemplate(square_template)
    rows = island_table(tpl, min_area=1)
    areas = [r["area"] for r in rows]
    assert areas == sorted(areas, reverse=True)
    assert rows[0]["id"] == "island_0"


def test_inspect_and_place_bounds(tmp_path: Path, square_template: Path):
    inspect = tmp_path / "islands.png"
    assert main(["--template", str(square_template), "--inspect", "--output", str(inspect)]) == 0
    assert inspect.is_file()
    logo = tmp_path / "logo.png"
    Image.new("RGB", (40, 40), (240, 200, 20)).save(logo)
    out = tmp_path / "Logo_Wrap.png"
    rc = main(
        [
            "--template",
            str(square_template),
            "--output",
            str(out),
            "--place",
            "island_0=logo.png:mode=contain:scale=0.7".replace("logo.png", str(logo)),
        ]
    )
    assert rc == 0
    wrap = np.array(Image.open(out).convert("RGBA"))
    tpl = np.array(Image.open(square_template).convert("RGBA"))
    assert np.array_equal(wrap[..., 3], tpl[..., 3])
    # Artwork stays inside the template mask.
    assert wrap[tpl[..., 3] == 0][..., 3].max() == 0


def test_bad_place():
    try:
        parse_place("nocolon")
        raise AssertionError("expected SystemExit")
    except SystemExit:
        pass
    try:
        parse_place("island_0=logo.png:mode=stretch")
        raise AssertionError("expected SystemExit")
    except SystemExit:
        pass
