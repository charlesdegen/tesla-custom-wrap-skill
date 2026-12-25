#!/usr/bin/env python3
"""Generate a coordinated holiday pack: wrap, Paint Shop decal, and license plate.

Writes three PNGs into --output-dir:
  <prefix>_Wrap.png    full vehicle wrap, masked to the template, under 1 MB
  <prefix>_Decal.png   512x512 transparent-background decal
  <prefix>_Plate.png   420x200 license plate background, under 500 KB

Example:
  python3 scripts/generate_holiday_pack.py \
      --template templates/modely-2025-premium/template.png \
      --output-dir output/holiday --plate-text "HOLIDAY" --prefix Holiday
"""

from __future__ import annotations

import argparse
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

from tesla_wrap.common import (
    DECAL_SIZE,
    MAX_STEM_CHARS,
    PLATE_MAX_BYTES,
    apply_template_mask,
    parse_color,
    protect_inputs,
    require_file,
    sanitize_stem,
    save_png_under_limit,
    warn_filename,
)
from tesla_wrap.utils import WrapTemplate, find_font, noise, smooth01
from tesla_wrap.validate import validate

PLATE_SIZE = (420, 200)


def snowflake(draw: ImageDraw.ImageDraw, cx, cy, r, col, width, alpha=255):
    fill = tuple(col) + (int(alpha),)
    for k in range(6):
        a = math.radians(k * 60)
        x2, y2 = cx + r * math.cos(a), cy + r * math.sin(a)
        draw.line([(cx, cy), (x2, y2)], fill=fill, width=width)
        for frac, blen in ((0.45, 0.28), (0.72, 0.22)):
            bx, by = cx + r * frac * math.cos(a), cy + r * frac * math.sin(a)
            for s in (-1, 1):
                aa = a + s * math.radians(55)
                draw.line(
                    [(bx, by), (bx + r * blen * math.cos(aa), by + r * blen * math.sin(aa))],
                    fill=fill,
                    width=max(1, width - 1),
                )


def draw_snow(size, base, accent, seed, count, scale=1.0, alpha=210) -> Image.Image:
    w, h = size
    rng = np.random.default_rng(seed)
    layer = Image.new("RGBA", (w * 2, h * 2), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    for _ in range(count):
        x = rng.uniform(0, w * 2)
        y = rng.uniform(0, h * 2)
        r = rng.uniform(10, 34) * scale * 2
        snowflake(d, x, y, r, accent, max(1, int(2 * scale * 2)), int(alpha * rng.uniform(0.55, 1)))
    # small dots
    for _ in range(count * 3):
        x = rng.uniform(0, w * 2)
        y = rng.uniform(0, h * 2)
        rr = rng.uniform(1.2, 3.2) * scale * 2
        d.ellipse([x - rr, y - rr, x + rr, y + rr], fill=tuple(accent) + (int(alpha * 0.7),))
    return layer.resize((w, h), Image.Resampling.LANCZOS)


def make_wrap(tpl: WrapTemplate, base, accent, seed) -> Image.Image:
    h, w = tpl.height, tpl.width
    img = np.zeros((h, w, 3), np.float32)
    img[...] = base
    n = noise(seed, max(h, w) / 10, (h, w))
    img += (
        smooth01(n, -0.3, 1.6)[..., None] * (np.array(accent, np.float32) - np.array(base, np.float32)) * 0.18
    )
    canvas = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8), "RGB").convert("RGBA")
    canvas.alpha_composite(draw_snow((w, h), base, accent, seed, count=46, scale=1.0))
    return apply_template_mask(np.array(canvas.convert("RGB")), tpl.alpha)


def make_decal(base, accent, text: str, seed) -> Image.Image:
    S = 2
    W = DECAL_SIZE[0] * S
    im = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    cx = cy = W / 2
    # ring
    d.ellipse([70 * S, 70 * S, W - 70 * S, W - 70 * S], outline=tuple(accent) + (255,), width=10 * S)
    d.ellipse([92 * S, 92 * S, W - 92 * S, W - 92 * S], outline=tuple(accent) + (170,), width=3 * S)
    snowflake(d, cx, cy - 30 * S, 120 * S, accent, 9 * S)
    if text:
        # The label sits below the snowflake, in the narrow arc of the inner ring.
        max_width = 184 * S
        size = 32 * S
        font = find_font(size, bold=True)
        while size > S:
            box = d.textbbox((0, 0), text, font=font)
            if box[2] - box[0] <= max_width:
                break
            size -= max(1, S)
            font = find_font(size, bold=True)
        d.text((cx, cy + 119 * S), text, font=font, fill=tuple(accent) + (255,), anchor="mm")
    return im.resize(DECAL_SIZE, Image.Resampling.LANCZOS)


def make_plate(base, accent, text: str) -> Image.Image:
    S = 3
    w, h = PLATE_SIZE[0] * S, PLATE_SIZE[1] * S
    im = Image.new("RGB", (w, h), base)
    d = ImageDraw.Draw(im)
    # border
    m = 10 * S
    d.rounded_rectangle([m, m, w - m, h - m], radius=14 * S, outline=accent, width=5 * S)
    # corner snowflakes
    snowflake(d, 58 * S, h / 2, 30 * S, accent, 3 * S, 230)
    snowflake(d, w - 58 * S, h / 2, 30 * S, accent, 3 * S, 230)
    label = (text or "").strip()[:32]
    if label:
        size = 78 * S
        font = find_font(size, bold=True)
        while size > S:
            box = d.textbbox((0, 0), label, font=font)
            if box[2] - box[0] <= w - 200 * S:
                break
            size -= 3 * S
            font = find_font(size, bold=True)
        # high contrast text
        d.text((w / 2, h / 2), label, font=font, fill=accent, anchor="mm")
    return im.resize(PLATE_SIZE, Image.Resampling.LANCZOS)


def safe_name(prefix: str, suffix: str) -> str:
    # Keep the same prefix and a distinct suffix even at the filename limit.
    stem = sanitize_stem(prefix, max_len=MAX_STEM_CHARS - len("_Decal"))
    return f"{stem}_{suffix}.png"


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--template", required=True, type=Path)
    ap.add_argument("--output-dir", "-o", required=True, type=Path)
    ap.add_argument(
        "--plate-text", default="HOLIDAY", help="text on the license plate background (max 32 chars)"
    )
    ap.add_argument(
        "--decal-text", default=None, help="decal text, up to 32 characters (default: same as --plate-text)"
    )
    ap.add_argument("--prefix", default="Holiday", help="filename prefix (default Holiday)")
    ap.add_argument("--base-color", default="#0d1f17", help="deep background color")
    ap.add_argument("--accent-color", default="#e8f1ff", help="snow / text color")
    ap.add_argument("--seed", type=int, default=12)
    return ap


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    for option, text in (("--plate-text", args.plate_text), ("--decal-text", args.decal_text)):
        if text and (len(text) > 32 or not text.isprintable()):
            raise SystemExit(f"{option} must fit on one line of up to 32 printable characters")
    require_file(args.template, "template")

    try:
        base = parse_color(args.base_color)
        accent = parse_color(args.accent_color)
    except ValueError as e:
        raise SystemExit(str(e)) from e

    out = args.output_dir
    wrap_path, decal_path, plate_path = (
        out / safe_name(args.prefix, kind) for kind in ("Wrap", "Decal", "Plate")
    )
    protect_inputs(wrap_path, args.template, decal_path, plate_path)
    protect_inputs(decal_path, args.template, plate_path)
    protect_inputs(plate_path, args.template)
    out.mkdir(parents=True, exist_ok=True)
    tpl = WrapTemplate(args.template)

    wrap = make_wrap(tpl, base, accent, args.seed)
    n, desc = save_png_under_limit(wrap, wrap_path)
    print(f"Wrote {wrap_path} ({wrap.size[0]}x{wrap.size[1]}, {n} bytes, {desc})")

    decal_text = args.plate_text if args.decal_text is None else args.decal_text
    decal = make_decal(base, accent, decal_text, args.seed)
    decal.save(decal_path, optimize=True)
    print(f"Wrote {decal_path} ({decal.size[0]}x{decal.size[1]}, {decal_path.stat().st_size} bytes, RGBA)")

    plate = make_plate(base, accent, args.plate_text)
    plate.save(plate_path, optimize=True)
    psz = plate_path.stat().st_size
    if psz > PLATE_MAX_BYTES:
        q = plate.quantize(colors=128, method=Image.Quantize.MEDIANCUT)
        q.save(plate_path, optimize=True)
        psz = plate_path.stat().st_size
        if psz > PLATE_MAX_BYTES:
            q = plate.quantize(colors=64, method=Image.Quantize.MEDIANCUT)
            q.save(plate_path, optimize=True)
            psz = plate_path.stat().st_size
    if psz > PLATE_MAX_BYTES:
        raise SystemExit(
            f"license plate background is {psz} bytes after quantization; maximum is {PLATE_MAX_BYTES} bytes"
        )
    print(f"Wrote {plate_path} ({plate.size[0]}x{plate.size[1]}, {psz} bytes)")

    for p in (wrap_path, decal_path, plate_path):
        warn_filename(p)

    ok = True
    ok = validate(wrap_path, args.template, "wrap") and ok
    ok = validate(decal_path, None, "decal") and ok
    ok = validate(plate_path, None, "plate") and ok
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
