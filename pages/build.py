"""Build the static GitHub Pages viewer from pinned templates and verified Three.js modules."""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

from PIL import Image
from tesla_wrap import data, preview3d
from tesla_wrap.common import MODELS
from tesla_wrap.utils import WrapTemplate
from tesla_wrap.vehicles import MESH_REV, download_mesh, verify_mesh

if __package__:
    from .cutout_build import vendor_cutout
    from .designer_build import vendor_designer
    from .freeform_build import vendor_freeform
    from .gallery_assets import install as install_gallery
    from .marks_build import install_marks
    from .mesh_pack import pack_mesh, vendor_decoder
    from .team_assets import install as install_teams
    from .team_assets import install_nhl
else:
    from cutout_build import vendor_cutout
    from designer_build import vendor_designer
    from freeform_build import vendor_freeform
    from gallery_assets import install as install_gallery
    from marks_build import install_marks
    from mesh_pack import pack_mesh, vendor_decoder
    from team_assets import install as install_teams
    from team_assets import install_nhl

PAGES = Path(__file__).resolve().parent
ROOT = PAGES.parent
PALETTES = {
    "cybertruck": ("#232832", "#ffd258"),
    "model3": ("#1e3249", "#afd9ff"),
    "model3-2024-base": ("#2d5074", "#b5f2fd"),
    "model3-2024-performance": ("#7c1d0d", "#ffaf52"),
    "modely": ("#142632", "#79dac8"),
    "modely-2025-base": ("#1b4139", "#c3f7a5"),
    "modely-2025-premium": ("#082654", "#36e4ff"),
    "modely-2025-performance": ("#620f2d", "#ff8a97"),
    "modely-l": ("#493120", "#ffd694"),
    "models-2021": ("#272846", "#cbc9ff"),
    "models-2025-plaid": ("#282163", "#b1acff"),
    "modelx-2021": ("#254157", "#d2eeff"),
}


def sample(slug: str, stage: Path) -> dict:
    template = WrapTemplate(ROOT / "templates" / slug / "template.png")
    meta = preview3d.preview_meta(template, template.size, slug)
    if meta["model"] != slug:
        raise SystemExit(f"Unrecognized template for {slug}. Check the pinned Tesla revision.")

    relative = f"./samples/{slug}.png"
    target = stage / relative
    base, accent = PALETTES[slug]
    data.main(
        [
            "topo",
            "--template",
            str(template.path),
            "--output",
            str(target),
            "--seed",
            "7",
            "--base-color",
            base,
            "--accent-color",
            accent,
        ]
    )
    # The browser uses this exact alpha channel to validate user-selected artwork.
    with Image.open(target, formats=["PNG"]) as image:
        alpha = image.convert("RGBA").getchannel("A")
        if alpha.size != template.size or alpha.tobytes() != template.alpha.tobytes():
            raise SystemExit(f"Sample mask mismatch for {slug}")
        # Lossless preview only. Keep the native PNG for imports, export checks
        # and browsers without WebP. Reject any change, including hidden RGB.
        preview = f"./samples/{slug}.webp"
        rgba = image.convert("RGBA")
        rgba.save(stage / preview, format="WEBP", lossless=True, method=6, exact=True)
        with Image.open(stage / preview, formats=["WEBP"]) as restored:
            if restored.size != rgba.size or restored.convert("RGBA").tobytes() != rgba.tobytes():
                raise SystemExit(f"Lossless preview mismatch for {slug}")
    return {**meta, "sample": relative, "preview": preview}


def stage_meshes(stage: Path) -> dict[str, str]:
    """Publish only known, digest-checked GLBs in the temporary Pages tree."""
    source = os.environ.get("TESLA_MESH_DIR")
    directory = stage / "models" / MESH_REV
    directory.mkdir(parents=True)
    paths = {}
    for slug in MODELS:
        filename = f"{slug}.glb"
        if source:
            path = Path(source) / filename
            try:
                mesh = path.read_bytes()
            except OSError as exc:
                raise SystemExit(f"Could not read {path}: {exc}") from exc
        else:
            mesh = download_mesh(slug)
        (directory / filename).write_bytes(verify_mesh(slug, mesh))
        paths[slug] = f"./models/{MESH_REV}/{filename}"
    (directory / "NOTICE.txt").write_text(
        "Vehicle preview meshes by Wrap Factory (bowiehole), unchanged from\n"
        f"https://github.com/bowiehole/wrap-factory/tree/{MESH_REV}/docs/models\n"
        "For site previews only. These are third-party assets, outside the Wrap Studio MIT license.\n"
        "They are neither official Tesla models nor Paint Shop wrap files.\n",
        encoding="utf-8",
    )
    return paths


def vendor(directory: Path) -> None:
    directory.mkdir()
    (directory / "LICENSE").write_bytes(preview3d._download(f"{preview3d.THREE_CDN}/LICENSE"))
    for specifier, url in preview3d.MODULE_URLS.items():
        # Keep relative imports (GLTFLoader -> ../utils) intact.
        name = "three.module.js" if specifier == "three" else specifier.removeprefix("three/addons/")
        target = directory / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(preview3d._download(url))


def write_index(stage: Path, catalog: dict) -> None:
    """Start just the requested trim without waiting for the editor module graph."""
    inline = (PAGES / "boot.js").read_text(encoding="utf-8")
    loader = (PAGES / "mesh.js").read_text(encoding="utf-8").removeprefix("export ")
    inline = inline.replace("/* PACKED_LOADER */", loader)
    manifest = json.dumps(catalog, separators=(",", ":")).replace("<", "\\u003c")
    html = (PAGES / "index.html").read_text(encoding="utf-8")
    styles = "\n".join((PAGES / name).read_text(encoding="utf-8") for name in ("site.css", "studio.css"))
    html = html.replace("/* BOOT */", inline.replace("__VEHICLE_CATALOG__", manifest))
    html = html.replace("/* STYLES */", styles)
    (stage / "index.html").write_text(html, encoding="utf-8")


def build(output: Path) -> None:
    output.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=output.parent, prefix="pages-build-") as temp:
        stage = Path(temp)
        for name in (
            "mesh.js",
            "collections.js",
            "collections.json",
            "livery.js",
            "signature.js",
            "site.css",
            "studio.css",
            "tools.js",
            "projects.js",
            "spaceflight.js",
            "flight-logo.js",
            "flight-scenes.js",
            "panorama.js",
            "cutout.js",
            "clip.js",
            "diffusion.js",
            "freeform.js",
            "mural.js",
            "review.js",
            "framing.js",
            "inspection.js",
            "remap.js",
            "site.js",
            "editor.js",
            "artwork.js",
            "surface.js",
            "export.js",
        ):
            shutil.copyfile(PAGES / name, stage / name)
        shutil.copyfile(ROOT / "tesla_wrap/assets/viewer.js", stage / "viewer.js")
        shutil.copyfile(ROOT / "community/gallery.json", stage / "gallery.json")
        install_marks(stage)
        (stage / "flights").mkdir()
        for scene in ("starship", "mechazilla", "falcon", "dragon", "starbase", "mars"):
            image = PAGES / "flights" / f"{scene}.webp"
            with Image.open(image, formats=["WEBP"]) as artwork:
                if artwork.width > 2048 or artwork.width < 1536 or artwork.height > 1024:
                    raise SystemExit(f"Unexpected flight panorama size for {scene}")
                artwork.load()
            shutil.copyfile(image, stage / "flights" / image.name)
        meshes = stage_meshes(stage)
        vendor(stage / "vendor")
        vendor_decoder(stage / "vendor")
        vendor_cutout(stage)
        vendor_designer(stage)
        vendor_freeform(stage)
        catalog = {slug: sample(slug, stage) for slug in MODELS}
        for slug, meta in catalog.items():
            meta["urls"] = [meshes[slug], *meta["urls"]]
            meta["pack"] = pack_mesh(stage, slug, (stage / meshes[slug]).read_bytes())
        subprocess.run(["node", str(PAGES / "bundle.cjs")], cwd=stage, check=True)
        write_index(stage, catalog)
        (stage / "catalog.json").write_text(json.dumps(catalog, indent=2) + "\n", encoding="utf-8")

        install_gallery(stage, catalog)
        install_teams(stage, catalog)
        install_nhl(stage, catalog)
        for name in ("index.html", "gallery.css", "gallery.js", "render.js"):
            shutil.copyfile(PAGES / "gallery" / name, stage / "gallery" / name)

        # Count the expanded files that Pages serves, independent of archive compression.
        if sum(p.stat().st_size for p in stage.rglob("*") if p.is_file()) >= 1_000_000_000:
            raise SystemExit("Published site exceeds the 1 GB Pages limit")

        # Avoid publishing stray files or replacing unrelated data on a repeat build.
        if output.is_symlink() or (output.exists() and not output.is_dir()):
            raise SystemExit(f"Choose a dedicated output directory instead of {output}")
        for existing in output.rglob("*"):
            expected = stage / existing.relative_to(output)
            if existing.is_symlink() or not expected.exists() or existing.is_dir() != expected.is_dir():
                raise SystemExit(f"Unexpected file in publish directory: {existing}")
        for item in stage.rglob("*"):
            if item.is_file():
                target = output / item.relative_to(stage)
                target.parent.mkdir(parents=True, exist_ok=True)
                item.replace(target)
    print(f"Built {len(catalog)} vehicle previews in {output}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "dist/pages")
    build(parser.parse_args().output)
