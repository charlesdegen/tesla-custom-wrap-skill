#!/usr/bin/env python3
"""Generate deterministic synthetic showcase images for the README."""

from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from tesla_wrap.common import apply_template_mask  # noqa: E402
from tesla_wrap.data import main as data_main  # noqa: E402
from tesla_wrap.effects import apply_finish  # noqa: E402
from tesla_wrap.holiday import main as holiday_main  # noqa: E402
from tesla_wrap.panels import main as panels_main  # noqa: E402
from tesla_wrap.preview import main as preview_main  # noqa: E402
from tesla_wrap.utils import find_font  # noqa: E402

OUT = ROOT / "docs" / "images"
TMP = ROOT / "output" / "showcase_tmp"


def write_showcase_template(path: Path, size: int = 1024) -> Path:
    im = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    s = size / 1024

    def box(x0, y0, x1, y1):
        d.rounded_rectangle([x0 * s, y0 * s, x1 * s, y1 * s], radius=18 * s, fill=(255, 255, 255, 255))

    box(240, 16, 783, 140)
    box(360, 160, 663, 400)
    box(40, 340, 290, 820)
    box(733, 340, 983, 820)
    box(300, 860, 723, 1008)
    path.parent.mkdir(parents=True, exist_ok=True)
    im.save(path)
    return path


def paint_base(template: Path, color=(28, 36, 48)) -> Image.Image:
    tpl = Image.open(template).convert("RGBA")
    rgb = np.zeros((tpl.height, tpl.width, 3), np.uint8)
    rgb[...] = color
    return apply_template_mask(rgb, np.array(tpl)[..., 3])


def finishes_sheet(template: Path, dest: Path) -> None:
    base = np.array(paint_base(template).convert("RGB"), np.float32)
    tiles = []
    labels = []
    for name in ("none", "metallic", "iridescent", "carbon", "satin"):
        rgb = apply_finish(base, name, 0.65)
        tiles.append(apply_template_mask(rgb, np.array(Image.open(template).convert("RGBA"))[..., 3]))
        labels.append(name)
    tile = 220
    pad = 16
    sheet = Image.new("RGB", (pad + len(tiles) * (tile + pad), tile + 56), (36, 38, 44))
    draw = ImageDraw.Draw(sheet)
    font = find_font(18, bold=True)
    for i, (lab, im) in enumerate(zip(labels, tiles, strict=True)):
        flat = Image.new("RGBA", im.size, (58, 62, 70, 255))
        flat.alpha_composite(im)
        thumb = flat.convert("RGB").resize((tile, tile), Image.Resampling.LANCZOS)
        x = pad + i * (tile + pad)
        sheet.paste(thumb, (x, 36))
        draw.text((x + tile / 2, 18), lab, font=font, fill=(230, 230, 230), anchor="mm")
    dest.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(dest, optimize=True)


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    TMP.mkdir(parents=True, exist_ok=True)
    template = write_showcase_template(TMP / "template.png")

    finishes_sheet(template, OUT / "finishes.png")

    data_main(
        ["topo", "--template", str(template), "-o", str(TMP / "Topo.png"), "--seed", "7", "--levels", "12"]
    )
    data_main(
        [
            "starmap",
            "--template",
            str(template),
            "-o",
            str(TMP / "Stars.png"),
            "--date",
            "2026-12-24",
            "--time",
            "22:00",
            "--lat",
            "34.0",
            "--lon",
            "-118.0",
            "--field-stars",
            "220",
        ]
    )
    data_main(["waveform", "--template", str(template), "-o", str(TMP / "Wave.png"), "--seed", "3"])
    preview_main(
        [
            str(TMP / "Topo.png"),
            str(TMP / "Stars.png"),
            str(TMP / "Wave.png"),
            "--output",
            str(OUT / "data_wraps.png"),
            "--tile",
            "280",
        ]
    )

    holiday_main(
        [
            "--template",
            str(template),
            "--output-dir",
            str(TMP / "holiday"),
            "--plate-text",
            "HOLIDAY",
            "--decal-text",
            "SEASON",
            "--prefix",
            "Holiday",
        ]
    )
    preview_main(
        [
            str(TMP / "holiday" / "Holiday_Wrap.png"),
            str(TMP / "holiday" / "Holiday_Decal.png"),
            str(TMP / "holiday" / "Holiday_Plate.png"),
            "--output",
            str(OUT / "holiday_pack.png"),
            "--tile",
            "280",
        ]
    )

    panels_main(["--template", str(template), "--inspect", "-o", str(OUT / "panel_inspect.png")])
    print(f"Wrote showcase images in {OUT}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
