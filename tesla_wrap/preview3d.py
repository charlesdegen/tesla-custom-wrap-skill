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

import numpy as np
from PIL import Image

from tesla_wrap.common import MAX_SIDE, MIN_SIDE, MODELS, protect_inputs, require_file, template_alpha_for
from tesla_wrap.utils import WrapTemplate
from tesla_wrap.vehicles import MESH_SHA256, download_mesh, identify_template, mesh_urls, verify_mesh

THREE_VERSION = "0.160.0"
THREE_CDN = f"https://cdn.jsdelivr.net/npm/three@{THREE_VERSION}"
MODULE_URLS = {
    "three/addons/loaders/GLTFLoader.js": f"{THREE_CDN}/examples/jsm/loaders/GLTFLoader.js",
    "three/addons/utils/BufferGeometryUtils.js": f"{THREE_CDN}/examples/jsm/utils/BufferGeometryUtils.js",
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
    "GLTFLoader.js": "d073b438e6a07e1359741dd5d6c76c953420cc0d4fd84eb1bdde94315540e6a3",
    "BufferGeometryUtils.js": "9be041e96308775d00e2695cc607645b9a9b64fd7c0e759dd8f7c00a8d92becb",
    "LICENSE": "852e0e8699169bf9f6fdc6bda3e682d078dcbc738b5d33e74df594721bff271d",
}


def png_data_url(im: Image.Image) -> str:
    im.info.clear()
    buf = io.BytesIO()
    im.save(buf, format="PNG", optimize=True)
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


def preview_meta(tpl: WrapTemplate, wrap_size: tuple[int, int], model: str | None) -> dict:
    slug = identify_template(tpl.alpha, tpl.path, model)
    w, h = wrap_size
    if slug and w != h and not (slug == "cybertruck" and abs(w * 3 - h * 4) <= 3):
        raise SystemExit(f"wrap dimensions {w}x{h} do not fit {slug}")
    return {
        "width": tpl.width,
        "height": tpl.height,
        "model": slug,
        "vehicle": MODELS[slug] if slug else "Unrecognized template",
        "urls": mesh_urls(slug) if slug else (),
        "digest": MESH_SHA256.get(slug) if slug else None,
    }


def check_wrap(im: Image.Image, tpl: WrapTemplate) -> None:
    # Allow partial paints, resized borders and small differences in Tesla examples.
    # At native resolution the nearest different full mask spills at least 1.47%.
    expected = template_alpha_for(tpl.alpha, im.size) > 128
    painted = np.asarray(im.getchannel("A")) > 128
    if not (painted & expected).any() or (painted & ~expected).sum() > expected.sum() * 0.0125:
        raise SystemExit("wrap does not fit the template mask. Check the model, trim and transparency.")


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
        # Relative imports have no base URL inside a data: module.
        if specifier.endswith("/GLTFLoader.js"):
            module = module.replace(
                b"../utils/BufferGeometryUtils.js", b"three/addons/utils/BufferGeometryUtils.js"
            )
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
        help="require the specified trim for a recognized template",
    )
    ap.add_argument("--mesh", type=Path, help="embed a local copy of the pinned GLB for this template")
    ap.add_argument(
        "--vendor-three",
        action="store_true",
        help="embed verified Three.js modules and the selected vehicle for offline viewing",
    )
    return ap


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)

    require_file(args.wrap, "wrap")
    require_file(args.template, "template")
    asset = Path(__file__).parent / "assets" / "preview3d.html"
    viewer = asset.with_name("viewer.js")
    protect_inputs(args.output, args.wrap, args.template, asset, viewer)
    if not viewer.is_file():
        raise SystemExit(f"viewer module missing: {viewer}")
    if not asset.is_file():
        raise SystemExit(f"viewer template missing: {asset}")

    tpl = WrapTemplate(args.template)
    try:
        with Image.open(args.wrap, formats=["PNG"]) as source:
            if max(source.size) > MAX_SIDE or min(source.size) < MIN_SIDE:
                raise SystemExit("wrap sides must be between 512 and 1024 pixels")
            wrap = source.convert("RGBA")
    except OSError as exc:
        raise SystemExit(f"cannot read wrap {args.wrap}: {exc}") from exc
    meta = preview_meta(tpl, wrap.size, args.model)
    slug = meta["model"]
    mesh = b""
    if slug:
        check_wrap(wrap, tpl)
    if args.mesh:
        require_file(args.mesh, "mesh")
        protect_inputs(args.output, args.mesh)
        if not slug:
            raise SystemExit("a verified Tesla template is required to use --mesh")
        with args.mesh.open("rb") as f:
            mesh = verify_mesh(slug, f.read(25_000_000))
    elif args.vendor_three and slug:
        mesh = download_mesh(slug)
    title = html.escape(args.title or f"Wrap preview: {args.wrap.stem}", quote=True)
    page = asset.read_text(encoding="utf-8").replace("__VIEWER_JS__", viewer.read_text(encoding="utf-8"))
    page = page.replace("__WRAP_DATA__", png_data_url(wrap))
    page = page.replace("__MASK_DATA__", png_data_url(tpl.image.getchannel("A")))
    page = page.replace("__MESH_DATA__", base64.b64encode(mesh).decode("ascii"))
    page = page.replace("__META_JSON__", json.dumps(meta).replace("<", "\\u003c"))
    page = page.replace("__IMPORT_MAP__", import_map(args.vendor_three))
    # Interpolate user input last so literal template tokens in titles stay literal.
    page = page.replace("__TITLE__", title)

    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(page, encoding="utf-8")
    mode = slug or "unknown mask, flat preview only"
    print(f"Wrote {args.output} ({args.output.stat().st_size} bytes, {mode})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
