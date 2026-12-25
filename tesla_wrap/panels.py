#!/usr/bin/env python3
"""Panel-aware placement of logos, decals and artwork on Tesla wrap UV islands.

Island IDs are island_0, island_1, ... ordered by area, largest first, matching
WrapTemplate.islands_by_area(). Run --inspect first to see the labeled map.

Examples:
  python3 scripts/panel_composer.py --template T.png --inspect --output output/islands.png
  python3 scripts/panel_composer.py --template T.png --output output/Logo_Wrap.png \
      --base-color "#111318" --place island_0=logo.png:mode=contain:scale=0.7 \
      --place island_2=decal.png:rot=90
"""

from __future__ import annotations

import argparse
import colorsys
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageOps

from tesla_wrap.common import (
    apply_template_mask,
    parse_color,
    protect_inputs,
    require_file,
    resolve_output_path,
    save_png_under_limit,
)
from tesla_wrap.utils import WrapTemplate, find_font


def island_table(tpl: WrapTemplate, min_area: int = 40) -> list[dict]:
    rows = []
    for rank, lab in enumerate(tpl.islands_by_area()):
        sel = tpl.labels == lab
        area = int(sel.sum())
        if area < min_area:
            continue
        x0, y0, x1, y1 = tpl.island_bbox(lab)
        ys, xs = np.nonzero(sel)
        cx, cy = float(xs.mean()), float(ys.mean())
        rows.append(
            {
                "id": f"island_{rank}",
                "label": int(lab),
                "area": area,
                "bbox": (x0, y0, x1, y1),
                "centroid": (cx, cy),
                "hint": position_hint(cx, cy, tpl.width, tpl.height),
            }
        )
    return rows


def position_hint(cx: float, cy: float, w: int, h: int) -> str:
    """Rough location on the flat template. Panel identity still needs a visual check."""
    fx, fy = cx / w, cy / h
    vert = "upper" if fy < 0.36 else ("middle" if fy < 0.7 else "lower")
    if fx < 0.36:
        horiz = "left"
    elif fx > 0.64:
        horiz = "right"
    else:
        horiz = "center"
    return f"{vert} {horiz}"


def render_inspect(tpl: WrapTemplate, rows: list[dict], out: Path) -> None:
    bg = np.zeros((tpl.height, tpl.width, 4), np.uint8)
    bg[...] = (52, 56, 64, 255)
    for i, row in enumerate(rows):
        hue = (i * 0.618034) % 1.0
        r, g, b = colorsys.hsv_to_rgb(hue, 0.45, 0.95)
        sel = tpl.labels == row["label"]
        bg[sel, 0] = int(r * 255)
        bg[sel, 1] = int(g * 255)
        bg[sel, 2] = int(b * 255)
    im = Image.fromarray(bg, "RGBA")
    d = ImageDraw.Draw(im)
    font = find_font(22, bold=True)
    small = find_font(15)
    for row in rows:
        x0, y0, x1, y1 = row["bbox"]
        d.rectangle([x0, y0, x1, y1], outline=(20, 20, 20, 255), width=2)
        cx, cy = row["centroid"]
        text = row["id"]
        d.text(
            (cx, cy - 8),
            text,
            font=font,
            fill=(10, 10, 10, 255),
            anchor="mm",
            stroke_width=3,
            stroke_fill=(255, 255, 255, 255),
        )
        d.text(
            (cx, cy + 14),
            f"{row['area']} px",
            font=small,
            fill=(10, 10, 10, 255),
            anchor="mm",
            stroke_width=2,
            stroke_fill=(255, 255, 255, 255),
        )
    legend_w = 330
    sheet = Image.new("RGB", (tpl.width + legend_w, max(tpl.height, 40 + 26 * len(rows))), (36, 38, 44))
    sheet.paste(im.convert("RGB"), (0, 0))
    sd = ImageDraw.Draw(sheet)
    sd.text(
        (tpl.width + 16, 14),
        "UV islands (largest first)",
        font=find_font(20, bold=True),
        fill=(240, 240, 240),
    )
    for i, row in enumerate(rows):
        x0, y0, x1, y1 = row["bbox"]
        sd.text(
            (tpl.width + 16, 48 + i * 26),
            f"{row['id']}: {row['area']} px, {row['hint']}",
            font=find_font(15),
            fill=(220, 220, 220),
        )
    out.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out, optimize=True)


def parse_place(spec: str) -> dict:
    """Parse island_0=logo.png:rot=90:scale=0.7:mode=contain"""
    if "=" not in spec:
        raise SystemExit(
            f"--place must look like island_0=image.png[:rot=..][:scale=..][:mode=..], got {spec!r}"
        )
    island, rest = spec.split("=", 1)
    parts = rest.split(":")
    # Windows drive letters are not expected; paths may still contain no colons normally.
    path = parts[0]
    rot = 0.0
    scale = 1.0
    mode = "cover"
    for p in parts[1:]:
        if "=" not in p:
            raise SystemExit(f"bad option {p!r} in --place {spec!r}")
        k, v = p.split("=", 1)
        if k in ("rot", "scale"):
            try:
                value = float(v)
                if not math.isfinite(value):
                    raise ValueError
            except ValueError as exc:
                raise SystemExit(f"--place {k} must be a finite number") from exc
            if k == "rot":
                rot = value
            else:
                scale = value
        elif k == "mode":
            if v not in ("cover", "contain"):
                raise SystemExit("--place mode must be cover or contain")
            mode = v
        else:
            raise SystemExit(f"unknown --place option {k!r}")
    if scale <= 0:
        raise SystemExit("--place scale must be > 0")
    return {"island": island.strip(), "path": Path(path), "rot": rot, "scale": scale, "mode": mode}


def place_on_island(canvas: Image.Image, tpl: WrapTemplate, row: dict, spec: dict) -> None:
    with Image.open(spec["path"]) as image:
        src = ImageOps.exif_transpose(image).convert("RGBA")
    if spec["rot"]:
        src = src.rotate(spec["rot"], expand=True, resample=Image.Resampling.BICUBIC)
    x0, y0, x1, y1 = row["bbox"]
    bw, bh = x1 - x0 + 1, y1 - y0 + 1
    if spec["mode"] == "cover":
        s = max(bw / src.width, bh / src.height)
    else:
        s = min(bw / src.width, bh / src.height)
    s *= spec["scale"]
    if s == 0:
        raise SystemExit("--place scale is too small to sample this image")
    # Crop before scaling so a wide panorama or a large zoom never builds
    # an intermediate canvas larger than the target island.
    dx = max(0.0, (src.width - bw / s) / 2)
    dy = max(0.0, (src.height - bh / s) / 2)
    if dx >= src.width / 2 or dy >= src.height / 2:
        raise SystemExit("--place scale is too large to sample this image")
    nw = bw if dx else max(1, round(src.width * s))
    nh = bh if dy else max(1, round(src.height * s))
    art = src.resize((nw, nh), Image.Resampling.LANCZOS, box=(dx, dy, src.width - dx, src.height - dy))
    px = x0 + (bw - nw) // 2
    py = y0 + (bh - nh) // 2

    # Apply logo opacity exactly once. The final wrap supplies the UV edge alpha.
    selected = tpl.labels[py : py + nh, px : px + nw] == row["label"]
    art.putalpha(Image.fromarray(np.where(selected, np.asarray(art.getchannel("A")), 0)))
    canvas.alpha_composite(art, (px, py))


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--template", required=True, type=Path)
    ap.add_argument("--output", "-o", required=True, type=Path)
    ap.add_argument(
        "--sanitize-filename",
        action="store_true",
        help="rewrite the output filename if it breaks Tesla's naming rule",
    )
    ap.add_argument("--inspect", action="store_true", help="write a labeled UV island map instead of a wrap")
    ap.add_argument(
        "--place",
        action="append",
        default=[],
        help="island_N=image[:rot=deg][:scale=f][:mode=cover|contain]; repeatable",
    )
    ap.add_argument("--base-color", default="#111318", help="background color when --base-wrap is not given")
    ap.add_argument("--base-wrap", type=Path, help="existing wrap PNG to place artwork on")
    ap.add_argument("--min-area", type=int, default=40, help="ignore islands smaller than this (inspect)")
    return ap


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    require_file(args.template, "template")

    tpl = WrapTemplate(args.template)
    rows = island_table(tpl, min_area=1)
    by_id = {r["id"]: r for r in rows}

    if args.inspect:
        protect_inputs(args.output, args.template)
        shown = [r for r in rows if r["area"] >= args.min_area]
        render_inspect(tpl, shown, args.output)
        print(f"Wrote {args.output} ({len(shown)} islands)")
        for r in shown:
            x0, y0, x1, y1 = r["bbox"]
            print(
                f"{r['id']}: area={r['area']} bbox=({x0},{y0},{x1},{y1}) "
                f"centroid=({r['centroid'][0]:.0f},{r['centroid'][1]:.0f}) {r['hint']}"
            )
        return 0

    if not args.place:
        raise SystemExit("nothing to do: pass --inspect or at least one --place")

    out_path = resolve_output_path(args.output, args.sanitize_filename)
    placements = [parse_place(s) for s in args.place]
    protect_inputs(out_path, args.template, args.base_wrap, *(spec["path"] for spec in placements))

    if args.base_wrap:
        require_file(args.base_wrap, "base wrap")
        with Image.open(args.base_wrap) as image:
            base = image.convert("RGBA")
        if base.size != tpl.size:
            base = base.resize(tpl.size, Image.Resampling.LANCZOS)
        canvas = Image.new("RGBA", tpl.size, (0, 0, 0, 0))
        canvas.paste(base.convert("RGB"), (0, 0))
    else:
        try:
            col = parse_color(args.base_color)
        except ValueError as e:
            raise SystemExit(str(e)) from e
        canvas = Image.new("RGBA", tpl.size, col + (255,))

    for spec in placements:
        if spec["island"] not in by_id:
            raise SystemExit(f"unknown island {spec['island']!r}; run --inspect to list IDs")
        require_file(spec["path"], "image")
        place_on_island(canvas, tpl, by_id[spec["island"]], spec)
        print(f"Placed {spec['path'].name} on {spec['island']} ({by_id[spec['island']]['hint']})")

    out = apply_template_mask(np.array(canvas.convert("RGB")), tpl.alpha)
    nbytes, desc = save_png_under_limit(out, out_path)
    print(f"Wrote {out_path} ({tpl.width}x{tpl.height}, {nbytes} bytes, {desc})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
