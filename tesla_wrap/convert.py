"""Convert any image into a Tesla Paint Shop wrap using an official template."""

from __future__ import annotations

import argparse
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps

from tesla_wrap.common import (
    apply_template_mask,
    load_template,
    output_size_for,
    parse_color,
    protect_inputs,
    require_file,
    resolve_output_path,
    save_png_under_limit,
    template_alpha_for,
)
from tesla_wrap.effects import FINISHES, apply_finish
from tesla_wrap.utils import mirror_left

RESAMPLE = {
    "lanczos": Image.Resampling.LANCZOS,
    "bicubic": Image.Resampling.BICUBIC,
    "nearest": Image.Resampling.NEAREST,
}


def load_source(path: Path, bg: tuple[int, int, int]) -> Image.Image:
    """Open the source, fix EXIF orientation, and flatten transparency onto bg."""
    require_file(path, "input image")
    try:
        with Image.open(path) as opened:
            im = (ImageOps.exif_transpose(opened) or opened).convert("RGBA")
    except Exception as exc:  # noqa: BLE001
        raise SystemExit(f"cannot read input image {path}: {exc}") from exc
    base = Image.new("RGBA", im.size, bg + (255,))
    base.alpha_composite(im)
    return base.convert("RGB")


def fit_cover(src: Image.Image, size: tuple[int, int], resample) -> Image.Image:
    return ImageOps.fit(src, size, method=resample, centering=(0.5, 0.5))


def fit_contain(src: Image.Image, size: tuple[int, int], bg, resample) -> Image.Image:
    canvas = Image.new("RGB", size, bg)
    # Very narrow artwork can round down to zero pixels in ImageOps.contain.
    scale = min(size[0] / src.width, size[1] / src.height)
    fitted = src.resize((max(1, round(src.width * scale)), max(1, round(src.height * scale))), resample)
    canvas.paste(fitted, ((size[0] - fitted.width) // 2, (size[1] - fitted.height) // 2))
    return canvas


def fit_tile(src: Image.Image, size: tuple[int, int], tile_scale: float, resample) -> Image.Image:
    """Repeat the source across the canvas. tile_scale is relative to canvas width."""
    w, h = size
    if not math.isfinite(w * tile_scale * src.height) or tile_scale <= 0:
        raise ValueError("--tile-scale must be positive and finite")
    tw = max(1, round(w * tile_scale))
    th = max(1, round(tw * src.height / src.width))
    # Limit the intermediate image to the visible portion of one tile.
    vw, vh = min(w, tw), min(h, th)
    box = (0.0, 0.0, src.width * vw / tw, src.height * vh / th)
    tile = np.asarray(src.resize((vw, vh), resample, box=box))
    return Image.fromarray(tile[np.arange(h)[:, None] % vh, np.arange(w) % vw])


def mirror_left_to_right(im: Image.Image) -> Image.Image:
    """Make the image symmetric by copying its left half onto the right."""
    arr = np.array(im)
    mirrored = mirror_left(arr)
    return Image.fromarray(mirrored.astype(np.uint8))


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--input", required=True, type=Path, help="source image (any Pillow-readable format)")
    ap.add_argument("--template", required=True, type=Path, help="official template.png for the vehicle")
    ap.add_argument("--output", "-o", required=True, type=Path, help="output wrap PNG")
    ap.add_argument(
        "--mode",
        choices=("cover", "contain", "tile"),
        default="cover",
        help="how to place the source on the canvas (default: cover)",
    )
    ap.add_argument(
        "--size",
        type=int,
        default=None,
        help="longer side, 512..1024 (Cybertruck 682..1024); default: native template size",
    )
    ap.add_argument("--mirror", action="store_true", help="mirror the left half onto the right half")
    ap.add_argument(
        "--bg-color",
        default="#000000",
        help="background for contain mode and transparent source pixels (default #000000)",
    )
    ap.add_argument(
        "--tile-scale",
        type=float,
        default=0.25,
        help="tile width as a fraction of canvas width in tile mode (default 0.25)",
    )
    ap.add_argument(
        "--resample",
        choices=tuple(RESAMPLE),
        default="lanczos",
        help="resampling filter (use nearest for pixel art)",
    )
    ap.add_argument(
        "--sanitize-filename",
        action="store_true",
        help="rewrite the output filename if it breaks Tesla's naming rule",
    )
    ap.add_argument(
        "--finish",
        choices=FINISHES,
        default="none",
        help="bake a material finish into the PNG (default: none)",
    )
    ap.add_argument(
        "--finish-strength",
        type=float,
        default=0.6,
        help="finish strength from 0.0 to 1.0 (default: 0.6)",
    )
    return ap


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)

    try:
        bg = parse_color(args.bg_color)
    except ValueError as e:
        raise SystemExit(str(e)) from e
    if args.finish != "none" and not (0.0 <= args.finish_strength <= 1.0):
        raise SystemExit("--finish-strength must be between 0.0 and 1.0")

    out_path = resolve_output_path(args.output, args.sanitize_filename)
    protect_inputs(out_path, args.template, args.input)
    tpl_im, tpl_alpha = load_template(args.template)
    try:
        size = output_size_for(tpl_im.size, args.size)
    except ValueError as e:
        raise SystemExit(str(e)) from e
    alpha = template_alpha_for(tpl_alpha, size)

    resample = RESAMPLE[args.resample]
    src = load_source(args.input, bg)
    if args.mode == "cover":
        canvas = fit_cover(src, size, resample)
    elif args.mode == "contain":
        canvas = fit_contain(src, size, bg, resample)
    else:
        try:
            canvas = fit_tile(src, size, args.tile_scale, resample)
        except ValueError as e:
            raise SystemExit(str(e)) from e

    if args.mirror:
        canvas = mirror_left_to_right(canvas)

    rgb = np.array(canvas)
    if args.finish != "none":
        try:
            rgb = np.clip(apply_finish(rgb, args.finish, args.finish_strength), 0, 255).astype(np.uint8)
        except ValueError as e:
            raise SystemExit(str(e)) from e

    out_im = apply_template_mask(rgb, alpha)
    nbytes, desc = save_png_under_limit(out_im, out_path)
    print(f"Wrote {out_path} ({size[0]}x{size[1]}, {nbytes} bytes, {desc})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
