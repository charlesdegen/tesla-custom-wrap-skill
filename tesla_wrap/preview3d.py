"""Build a self-contained interactive HTML preview of a wrap on a stylized 3D car."""

from __future__ import annotations

import argparse
import base64
import hashlib
import html
import io
import json
import urllib.request
from pathlib import Path

from PIL import Image

from tesla_wrap.common import asset_root, require_file
from tesla_wrap.utils import WrapTemplate
from tesla_wrap.uv_roles import assign_panel_roles, island_records

THREE_VERSION = "0.160.0"
THREE_CDN = f"https://cdn.jsdelivr.net/npm/three@{THREE_VERSION}"
VENDOR_FILES = {
    "three.module.js": f"{THREE_CDN}/build/three.module.js",
    "OrbitControls.js": f"{THREE_CDN}/examples/jsm/controls/OrbitControls.js",
    "RoomEnvironment.js": f"{THREE_CDN}/examples/jsm/environments/RoomEnvironment.js",
}


def png_data_url(path: Path) -> tuple[str, tuple[int, int]]:
    im = Image.open(path).convert("RGBA")
    bg = Image.new("RGBA", im.size, (58, 62, 70, 255))
    bg.alpha_composite(im)
    buf = io.BytesIO()
    bg.convert("RGB").save(buf, format="PNG", optimize=True)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return "data:image/png;base64," + b64, im.size


def preview_meta(tpl: WrapTemplate, wrap_size: tuple[int, int], model: str | None) -> dict:
    mapping = assign_panel_roles(tpl.alpha, template_path=tpl.path, model=model)
    islands = island_records(tpl.labels, tpl.islands_by_area())
    # Attach roles onto islands when an island bbox overlaps a role bbox.
    for row in islands:
        row["role"] = None
        ix0, iy0, ix1, iy1 = row["bbox"]
        for role, bbox in mapping["roles"].items():
            if not bbox:
                continue
            rx0, ry0, rx1, ry1 = bbox
            if ix0 < rx1 and ix1 > rx0 and iy0 < ry1 and iy1 > ry0:
                # Prefer the role whose window contains the island centroid.
                cx = (ix0 + ix1) / 2
                cy = (iy0 + iy1) / 2
                if rx0 <= cx <= rx1 and ry0 <= cy <= ry1:
                    row["role"] = role
                    break
    return {
        "width": tpl.width,
        "height": tpl.height,
        "wrap_width": wrap_size[0],
        "wrap_height": wrap_size[1],
        "islands": islands,
        "roles": mapping["roles"],
        "occupancy": mapping["occupancy"],
        "roof_glass": mapping["roof_glass"],
        "shell": mapping["shell"],
        "model": mapping["model"],
        "layout": mapping["layout"],
    }


def _download(url: str) -> bytes:
    try:
        with urllib.request.urlopen(url, timeout=30) as resp:  # noqa: S310
            return resp.read()
    except Exception as exc:  # noqa: BLE001
        raise SystemExit(f"could not download {url}: {exc}") from exc


def vendor_three(dest_dir: Path) -> dict[str, str]:
    """Write pinned Three.js files next to the HTML and return relative import URLs."""
    vendor = dest_dir / "vendor"
    vendor.mkdir(parents=True, exist_ok=True)
    assets_vendor = asset_root() / "vendor"
    urls = {}
    for name, url in VENDOR_FILES.items():
        target = vendor / name
        local = assets_vendor / name
        if local.is_file():
            target.write_bytes(local.read_bytes())
        elif not target.is_file():
            target.write_bytes(_download(url))
        urls[name] = f"vendor/{name}"
        digest = hashlib.sha384(target.read_bytes()).digest()
        urls[name + ".sri"] = "sha384-" + base64.b64encode(digest).decode("ascii")
    return urls


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--wrap", required=True, type=Path)
    ap.add_argument("--template", required=True, type=Path)
    ap.add_argument("--output", "-o", required=True, type=Path)
    ap.add_argument("--title", default=None, help="page title (default: wrap file name)")
    ap.add_argument(
        "--model", default=None, help="optional model slug, e.g. cybertruck or modely-2025-premium"
    )
    ap.add_argument(
        "--vendor-three",
        action="store_true",
        help="bundle pinned Three.js next to the HTML for offline viewing",
    )
    return ap


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)

    require_file(args.wrap, "wrap")
    require_file(args.template, "template")
    asset = asset_root() / "preview3d.html"
    if not asset.is_file():
        raise SystemExit(f"viewer template missing: {asset}")

    tpl = WrapTemplate(args.template)
    data_url, size = png_data_url(args.wrap)
    meta = preview_meta(tpl, size, args.model)
    title = html.escape(args.title or f"Wrap preview: {args.wrap.stem}", quote=True)
    page = asset.read_text(encoding="utf-8")
    page = page.replace("__TITLE__", title)
    page = page.replace("__WRAP_DATA__", data_url)
    page = page.replace("__META_JSON__", json.dumps(meta).replace("</", "<\\/"))

    args.output.parent.mkdir(parents=True, exist_ok=True)
    if args.vendor_three:
        urls = vendor_three(args.output.parent)
        page = page.replace("__THREE_URL__", urls["three.module.js"])
        page = page.replace("__ORBIT_URL__", urls["OrbitControls.js"])
        page = page.replace("__ROOM_URL__", urls["RoomEnvironment.js"])
        page = page.replace("__THREE_SRI__", urls["three.module.js.sri"])
    else:
        page = page.replace("__THREE_URL__", f"{THREE_CDN}/build/three.module.js")
        page = page.replace("__ORBIT_URL__", f"{THREE_CDN}/examples/jsm/controls/OrbitControls.js")
        page = page.replace("__ROOM_URL__", f"{THREE_CDN}/examples/jsm/environments/RoomEnvironment.js")
        page = page.replace("__THREE_SRI__", "")

    args.output.write_text(page, encoding="utf-8")
    assigned = sum(1 for v in meta["roles"].values() if v)
    print(
        f"Wrote {args.output} ({args.output.stat().st_size} bytes, "
        f"{len(meta['islands'])} islands, {assigned} panel roles, shell={meta['shell']})"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
