#!/usr/bin/env python3
"""Build a self-contained interactive HTML preview of a wrap on a stylized 3D car.

The wrap image is embedded in the HTML, so the file can be opened directly.
Three.js is loaded from a CDN; if it cannot load, the page falls back to a
flat canvas view of the wrap on a side silhouette, next to the 2D UV map.

Example:
  python3 scripts/preview_3d.py --wrap output/My_Wrap.png \
      --template templates/modely-2025-premium/template.png \
      --output output/preview3d.html
"""
from __future__ import annotations

import argparse
import base64
import io
import json
import sys
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from wrap_utils import WrapTemplate  # noqa: E402

ASSET = Path(__file__).resolve().parent.parent / "assets" / "preview3d.html"


def role_for(cx: float, cy: float, w: int, h: int) -> str | None:
    fx, fy = cx / w, cy / h
    if fy < 0.14 and 0.2 < fx < 0.8:
        return "front"
    if fy > 0.84 and 0.3 < fx < 0.7:
        return "rear"
    if 0.10 <= fy < 0.36 and 0.34 < fx < 0.66:
        return "hood"
    # Only wide central panels count as the roof; narrow strips are pillars.
    if 0.34 <= fy < 0.82 and 0.36 < fx < 0.64:
        return "roof"
    if fx < 0.32 and 0.3 < fy < 0.85:
        return "left"
    if fx > 0.68 and 0.3 < fy < 0.85:
        return "right"
    return None


def island_meta(tpl: WrapTemplate) -> list[dict]:
    rows = []
    used = set()
    for rank, lab in enumerate(tpl.islands_by_area()):
        area = int((tpl.labels == lab).sum())
        if area < 80:
            continue
        x0, y0, x1, y1 = tpl.island_bbox(lab)
        ys, xs = (tpl.labels == lab).nonzero()
        cx, cy = float(xs.mean()), float(ys.mean())
        role = role_for(cx, cy, tpl.width, tpl.height)
        # Narrow central strips are pillars or glass edges, not the roof.
        if role == "roof" and (x1 - x0) < tpl.width * 0.15:
            role = None
        if role in used:
            role = None
        if role:
            used.add(role)
        rows.append({
            "id": f"island_{rank}",
            "area": area,
            "bbox": [x0, y0, x1 + 1, y1 + 1],
            "role": role,
        })
    return rows


def png_data_url(path: Path) -> tuple[str, tuple[int, int]]:
    im = Image.open(path).convert("RGBA")
    bg = Image.new("RGBA", im.size, (58, 62, 70, 255))
    bg.alpha_composite(im)
    buf = io.BytesIO()
    bg.convert("RGB").save(buf, format="PNG", optimize=True)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return "data:image/png;base64," + b64, im.size


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--wrap", required=True, type=Path)
    ap.add_argument("--template", required=True, type=Path)
    ap.add_argument("--output", required=True, type=Path)
    ap.add_argument("--title", default=None, help="page title (default: wrap file name)")
    args = ap.parse_args()

    if not args.wrap.is_file():
        raise SystemExit(f"wrap not found: {args.wrap}")
    if not ASSET.is_file():
        raise SystemExit(f"viewer template missing: {ASSET}")

    tpl = WrapTemplate(args.template)
    data_url, size = png_data_url(args.wrap)
    meta = {
        "width": tpl.width,
        "height": tpl.height,
        "wrap_width": size[0],
        "wrap_height": size[1],
        "islands": island_meta(tpl),
    }
    title = args.title or f"Wrap preview: {args.wrap.stem}"
    html = ASSET.read_text(encoding="utf-8")
    html = html.replace("__TITLE__", title.replace("<", "").replace(">", ""))
    html = html.replace("__WRAP_DATA__", data_url)
    html = html.replace("__META_JSON__", json.dumps(meta).replace("</", "<\\/"))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(html, encoding="utf-8")
    print(f"Wrote {args.output} ({args.output.stat().st_size} bytes, {len(meta['islands'])} islands)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
