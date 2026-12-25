from __future__ import annotations

from pathlib import Path

import numpy as np
import pytest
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


@pytest.mark.parametrize(
    "spec",
    [
        "missing",
        "island_0=logo.png:mode=stretch",
        "island_0=logo.png:rot=bad",
        "island_0=logo.png:scale=nan",
        "island_0=logo.png:rot=inf",
    ],
)
def test_bad_place(spec):
    with pytest.raises(SystemExit):
        parse_place(spec)


def test_translucent_logo_composites_once_on_selected_island(tmp_path: Path, square_template: Path):
    logo = tmp_path / "logo.png"
    Image.new("RGBA", (20, 20), (255, 0, 0, 128)).save(logo)
    out = tmp_path / "Wrapped.png"
    assert (
        main(
            [
                "--template",
                str(square_template),
                "-o",
                str(out),
                "--base-color",
                "#0000ff",
                "--place",
                f"island_0={logo}:scale=5",
            ]
        )
        == 0
    )

    tpl = WrapTemplate(square_template)
    selected = tpl.labels == tpl.islands_by_area()[0]
    wrap = np.array(Image.open(out).convert("RGBA"))
    assert np.all(wrap[selected] == [128, 0, 127, 255])
    assert np.all(wrap[tpl.mask & ~selected] == [0, 0, 255, 255])


def test_panel_inputs_cannot_be_overwritten(tmp_path: Path, square_template: Path):
    logo = tmp_path / "logo.png"
    Image.new("RGB", (20, 20)).save(logo)
    with pytest.raises(SystemExit, match="overwrite input"):
        main(["--template", str(square_template), "--inspect", "-o", str(square_template)])
    with pytest.raises(SystemExit, match="overwrite input"):
        main(["--template", str(square_template), "--place", f"island_0={logo}", "-o", str(logo)])
