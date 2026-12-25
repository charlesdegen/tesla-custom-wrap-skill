#!/usr/bin/env python3
"""Convert any image into a Tesla Paint Shop wrap using an official template.

The source image is placed on a canvas the size of the template (cover,
contain or tile), optionally mirrored left-to-right, then masked with the
template's alpha channel. The result is saved as an optimized PNG under 1 MB.

Examples:
  python3 scripts/convert_image_to_wrap.py --input art.jpg \
      --template templates/modely-2025-premium/template.png \
      --output output/My_Wrap.png --mode cover
  python3 scripts/convert_image_to_wrap.py --input pattern.png \
      --template templates/model3/template.png --output output/Pattern.png \
      --mode tile --tile-scale 0.5 --mirror
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps

sys.path.insert(0, str(Path(__file__).resolve().parent))
from effects import FINISHES, apply_finish  # noqa: E402
from wrap_common import (  # noqa: E402
    apply_template_mask,
    filename_problems,
    load_template,
    output_size_for,
    parse_color,
    sanitize_stem,
    save_png_under_limit,
    template_alpha_for,
)

RESAMPLE = {
    "lanczos": Image.Resampling.LANCZOS,
    "bicubic": Image.Resampling.BICUBIC,
    "nearest": Image.Resampling.NEAREST,
}


def load_source(path: Path, bg: tuple[int, int, int]) -> Image.Image:
    """Open the source, fix EXIF orientation, and flatten transparency onto bg."""
    im = Image.open(path)
    im = ImageOps.exif_transpose(im)
    im = im.convert("RGBA")
    base = Image.new("RGBA", im.size, bg + (255,))
    base.alpha_composite(im)
    return base.convert("RGB")


def fit_cover(src: Image.Image, size: tuple[int, int], resample) -> Image.Image:
    return ImageOps.fit(src, size, method=resample, centering=(0.5, 0.5))


def fit_contain(src: Image.Image, size: tuple[int, int], bg, resample) -> Image.Image:
    canvas = Image.new("RGB", size, bg)
    fitted = ImageOps.contain(src, size, method=resample)
    canvas.paste(fitted, ((size[0] - fitted.width) // 2, (size[1] - fitted.height) // 2))
    return canvas


def fit_tile(src: Image.Image, size: tuple[int, int], tile_scale: float, resample) -> Image.Image:
    """Repeat the source across the canvas. tile_scale is relative to canvas width."""
    tw = max(1, int(round(size[0] * tile_scale)))
    th = max(1, int(round(tw * src.height / src.width)))
    tile = src.resize((tw, th), resample)
    canvas = Image.new("RGB", size)
    for y in range(0, size[1], th):
        for x in range(0, size[0], tw):
            canvas.paste(tile, (x, y))
    return canvas


def mirror_left_to_right(im: Image.Image) -> Image.Image:
    """Make the image symmetric by copying its left half onto the right."""
    w, h = im.size
    left = im.crop((0, 0, (w + 1) // 2, h))
    out = im.copy()
    flipped = ImageOps.mirror(left)
    # Right half starts at w // 2; take the matching part of the flipped left half.
    start = w // 2
    right = flipped.crop((flipped.width - (w - start), 0, flipped.width, h))
    out.paste(right, (start, 0))
    return out


def resolve_output(path: Path, sanitize: bool) -> Path:
    problems = filename_problems(path)
    if not problems:
        return path
    if not sanitize:
        print("WARNING: output filename breaks Tesla's rules:", file=sys.stderr)
        for p in problems:
            print(f"  - {p}", file=sys.stderr)
        print("  Re-run with --sanitize-filename or rename the file.", file=sys.stderr)
        return path
    # Keep the full filename (including .png) within 30 characters.
    stem = sanitize_stem(path.stem, max_len=26)
    new = path.with_name(stem + ".png")
    print(f"Sanitized filename: {path.name} -> {new.name}", file=sys.stderr)
    return new


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--input", required=True, type=Path, help="source image (any Pillow-readable format)")
    ap.add_argument("--template", required=True, type=Path, help="official template.png for the vehicle")
    ap.add_argument("--output", required=True, type=Path, help="output wrap PNG")
    ap.add_argument("--mode", choices=("cover", "contain", "tile"), default="cover",
                    help="how to place the source on the canvas (default: cover)")
    ap.add_argument("--size", type=int, default=None,
                    help="longer side of the output, 512..1024 (default: template's native size)")
    ap.add_argument("--mirror", action="store_true", help="mirror the left half onto the right half")
    ap.add_argument("--bg-color", default="#000000",
                    help="background for contain mode and transparent source pixels (default #000000)")
    ap.add_argument("--tile-scale", type=float, default=0.25,
                    help="tile width as a fraction of canvas width in tile mode (default 0.25)")
    ap.add_argument("--resample", choices=tuple(RESAMPLE), default="lanczos",
                    help="resampling filter (use nearest for pixel art)")
    ap.add_argument("--sanitize-filename", action="store_true",
                    help="rewrite the output filename if it breaks Tesla's naming rule")
    ap.add_argument("--finish", choices=FINISHES, default="none",
                    help="bake a material finish into the PNG (default: none)")
    ap.add_argument("--finish-strength", type=float, default=0.6,
                    help="finish strength from 0.0 to 1.0 (default: 0.6)")
    args = ap.parse_args()

    try:
        bg = parse_color(args.bg_color)
    except ValueError as e:
        raise SystemExit(str(e))
    if args.tile_scale <= 0:
        raise SystemExit("--tile-scale must be > 0")

    tpl_im, tpl_alpha = load_template(args.template)
    try:
        size = output_size_for(tpl_im.size, args.size)
    except ValueError as e:
        raise SystemExit(str(e))
    alpha = template_alpha_for(tpl_alpha, size)

    resample = RESAMPLE[args.resample]
    src = load_source(args.input, bg)
    if args.mode == "cover":
        canvas = fit_cover(src, size, resample)
    elif args.mode == "contain":
        canvas = fit_contain(src, size, bg, resample)
    else:
        canvas = fit_tile(src, size, args.tile_scale, resample)

    if args.mirror:
        canvas = mirror_left_to_right(canvas)

    if args.finish != "none":
        if not (0.0 <= args.finish_strength <= 1.0):
            raise SystemExit("--finish-strength must be between 0.0 and 1.0")
        canvas = Image.fromarray(
            np.clip(apply_finish(np.array(canvas), args.finish, args.finish_strength), 0, 255).astype(np.uint8),
            "RGB",
        )

    out_im = apply_template_mask(np.array(canvas), alpha)
    out_path = resolve_output(args.output, args.sanitize_filename)
    nbytes, desc = save_png_under_limit(out_im, out_path)
    print(f"Wrote {out_path} ({size[0]}x{size[1]}, {nbytes} bytes, {desc})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
