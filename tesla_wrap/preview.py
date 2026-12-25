"""Render a labeled side-by-side preview sheet of one or more wrap PNGs."""

from __future__ import annotations

import argparse
import math
from pathlib import Path

from PIL import Image, ImageDraw

from tesla_wrap.common import protect_inputs, require_file
from tesla_wrap.utils import find_font

BG = (58, 62, 70)
LABEL = (235, 235, 235)


def flatten(path: Path, bg=BG) -> Image.Image:
    im = Image.open(path).convert("RGBA")
    base = Image.new("RGBA", im.size, bg + (255,))
    base.alpha_composite(im)
    return base.convert("RGB")


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("files", nargs="+", type=Path, help="wrap PNG files")
    ap.add_argument("--output", "-o", type=Path, default=Path("preview.png"), help="preview PNG path")
    ap.add_argument("--template", type=Path, help="also show the official template as the first tile")
    ap.add_argument("--columns", type=int, default=0, help="tiles per row (default: up to 4)")
    ap.add_argument("--tile", type=int, default=512, help="tile width in pixels (default 512)")
    return ap


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)

    protect_inputs(args.output, args.template, *args.files)
    if args.tile <= 0 or args.columns < 0:
        raise SystemExit("--tile must be positive and --columns cannot be negative")

    items: list[tuple[str, Image.Image]] = []
    if args.template:
        require_file(args.template, "template")
        items.append(("Template", flatten(args.template)))
    for f in args.files:
        require_file(f, "file")
        items.append((f.stem, flatten(f)))

    n = len(items)
    cols = min(args.columns or 4, n)
    rows = math.ceil(n / cols)
    pad = max(12, args.tile // 32)
    label_h = max(28, args.tile // 12)
    font = find_font(max(14, int(label_h * 0.55)), bold=True)

    tiles = []
    for label, im in items:
        th = int(round(args.tile * im.height / im.width))
        tiles.append((label, im.resize((args.tile, th), Image.Resampling.LANCZOS)))
    tile_h = max(t.height for _, t in tiles)

    sheet_w = cols * args.tile + (cols + 1) * pad
    sheet_h = rows * (tile_h + label_h) + (rows + 1) * pad
    sheet = Image.new("RGB", (sheet_w, sheet_h), BG)
    draw = ImageDraw.Draw(sheet)
    for i, (label, t) in enumerate(tiles):
        r, c = divmod(i, cols)
        x = pad + c * (args.tile + pad)
        y = pad + r * (tile_h + label_h + pad)
        draw.text(
            (x + args.tile / 2, y + label_h / 2),
            label.replace("_", " "),
            font=font,
            fill=LABEL,
            anchor="mm",
        )
        sheet.paste(t, (x, y + label_h + (tile_h - t.height) // 2))

    args.output.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(args.output, optimize=True)
    print(f"Wrote {args.output} ({sheet.size[0]}x{sheet.size[1]}, {n} tile(s))")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
