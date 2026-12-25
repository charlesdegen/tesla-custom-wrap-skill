"""Build a 3D wrap preview. Use --vendor-three for a self-contained offline HTML file."""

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

from tesla_wrap.common import MODELS, protect_inputs, require_file
from tesla_wrap.utils import WrapTemplate
from tesla_wrap.uv_roles import assign_panel_roles, island_records

THREE_VERSION = "0.160.0"
THREE_CDN = f"https://cdn.jsdelivr.net/npm/three@{THREE_VERSION}"
MODULE_URLS = {
    "three": f"{THREE_CDN}/build/three.module.js",
    "three/addons/controls/OrbitControls.js": f"{THREE_CDN}/examples/jsm/controls/OrbitControls.js",
    "three/addons/environments/RoomEnvironment.js": (
        f"{THREE_CDN}/examples/jsm/environments/RoomEnvironment.js"
    ),
}
# SHA-256 digests of the original files in the three@0.160.0 npm tarball.
SHA256 = {
    "three.module.js": "76dea8151bc9352aef3528b4262e249b2604f62543828328db978d060d61a495",
    "OrbitControls.js": "5a44a9e86a2a0fb11933eed69bc2cd33c76a496854c1aed6ed776efa87d7b064",
    "RoomEnvironment.js": "e21f41b7ef2016f2984a5d27850b42dffa797a6a194a138e288b06576d765a7b",
    "LICENSE": "852e0e8699169bf9f6fdc6bda3e682d078dcbc738b5d33e74df594721bff271d",
}


def png_data_url(path: Path) -> tuple[str, tuple[int, int]]:
    try:
        with Image.open(path) as source:
            im = source.convert("RGBA")
    except OSError as exc:
        raise SystemExit(f"cannot read wrap {path}: {exc}") from exc
    # Keep the actual UV pixels and transparency, stripping image metadata.
    im.info.clear()
    buf = io.BytesIO()
    im.save(buf, format="PNG", optimize=True)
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
    name = url.rsplit("/", 1)[-1]
    try:
        with urllib.request.urlopen(url, timeout=30) as resp:
            data = resp.read(2_000_000)
    except OSError as exc:
        raise SystemExit(f"could not download {url}: {exc}") from exc
    if hashlib.sha256(data).hexdigest() != SHA256[name]:
        raise SystemExit(f"integrity check failed for {url}, refusing to embed")
    return data


def import_map(offline: bool) -> str:
    """Avoid file:// module restrictions by embedding verified modules as data URLs."""
    if not offline:
        return json.dumps({"imports": MODULE_URLS})
    license_text = _download(f"{THREE_CDN}/LICENSE")
    imports = {}
    for specifier, url in MODULE_URLS.items():
        module = _download(url)
        if specifier == "three":
            module = b"/*\n" + license_text + b"*/\n" + module
        imports[specifier] = "data:text/javascript;base64," + base64.b64encode(module).decode("ascii")
    return json.dumps({"imports": imports})


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--wrap", required=True, type=Path)
    ap.add_argument("--template", required=True, type=Path)
    ap.add_argument("--output", "-o", required=True, type=Path)
    ap.add_argument("--title", default=None, help="page title (default: wrap file name)")
    ap.add_argument(
        "--model",
        choices=sorted(MODELS),
        type=lambda slug: slug.strip().lower().replace("_", "-").replace(" ", "-"),
        help="override model inferred from template path or dimensions",
    )
    ap.add_argument(
        "--vendor-three",
        action="store_true",
        help="download and verify Three.js now, then embed it for offline viewing",
    )
    return ap


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)

    require_file(args.wrap, "wrap")
    require_file(args.template, "template")
    asset = Path(__file__).parent / "assets" / "preview3d.html"
    protect_inputs(args.output, args.wrap, args.template, asset)
    if not asset.is_file():
        raise SystemExit(f"viewer template missing: {asset}")

    tpl = WrapTemplate(args.template)
    data_url, size = png_data_url(args.wrap)
    meta = preview_meta(tpl, size, args.model)
    title = html.escape(args.title or f"Wrap preview: {args.wrap.stem}", quote=True)
    page = asset.read_text(encoding="utf-8")
    page = page.replace("__WRAP_DATA__", data_url)
    page = page.replace("__META_JSON__", json.dumps(meta).replace("<", "\\u003c"))
    page = page.replace("__IMPORT_MAP__", import_map(args.vendor_three))
    # Interpolate user input last so literal template tokens in titles stay literal.
    page = page.replace("__TITLE__", title)

    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(page, encoding="utf-8")
    assigned = sum(1 for v in meta["roles"].values() if v)
    print(
        f"Wrote {args.output} ({args.output.stat().st_size} bytes, "
        f"{len(meta['islands'])} islands, {assigned} panel roles, shell={meta['shell']})"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
