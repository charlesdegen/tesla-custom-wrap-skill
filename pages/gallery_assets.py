"""Build the public gallery from a pinned bundle, without a renderer on the Pages runner.

To prepare a new release from verified browser exports, run
`python pages/gallery_assets.py ARCHIVE_ROOT gallery-v1.zip`.
Publish the ZIP, then pin its URL, byte count and SHA-256 below. Use WRAP_GALLERY_BUNDLE
to build from a local copy of that same ZIP. All ZIP timestamps and modes are fixed.
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import os
from pathlib import Path
from zipfile import ZipFile, ZipInfo

from PIL import Image
from tesla_wrap.common import MODELS, SAFE_BYTES

if __package__:
    from .cutout_build import fetch_verified
else:
    from cutout_build import fetch_verified

URL = "https://github.com/charlesdegen/tesla-custom-wrap-skill/releases/download/gallery-v1/gallery-v1.zip"
SIZE = 199_078_068
DIGEST = "7ebb9b484be89e835bc9a21e97b19430f9aba9cbcbd16b8ddc33a57d7163f008"
RECIPES = "ff21c98bd14676d6daf1e571cbec8c7bcf99a0f58757317733dd560f7ca0429d"
GALLERY = Path(__file__).resolve().parents[1] / "community/gallery.json"
VIEWS = ("iso", "side", "right", "front", "rear", "top")
# Short, unique Tesla filenames, independent of display title or model.
STEMS = {
    "alpine-glow": "AlpineGlow",
    "chicane": "Chicane",
    "deep-current": "DeepCurrent",
    "spacex-starship": "MarsOrbit",
    "spacex-mechazilla": "Mechazilla",
    "spacex-falcon": "FalconHeavy",
    "spacex-dragon": "DragonAurora",
    "spacex-starbase": "Starbase",
    "spacex-mars": "MarsOutpost",
    "night-market": "NightMarket",
    "copper-basin": "CopperBasin",
    "dahlia": "Dahlia",
    "polar-circuit": "PolarCircuit",
    "mojave": "Mojave",
    "prism-shift": "PrismShift",
}


def designs() -> list[dict]:
    rows = json.loads(GALLERY.read_text(encoding="utf-8"))
    if len(rows) != len(STEMS) or {row["id"] for row in rows} != STEMS.keys():
        raise ValueError("Gallery changed. Update the verified download bundle.")
    # Reordering or renaming a design is fine. New artwork needs fresh previews.
    projects = {r["id"]: r["project"] for r in rows}
    canonical = json.dumps(projects, sort_keys=True, separators=(",", ":")).encode()
    if hashlib.sha256(canonical).hexdigest() != RECIPES:
        raise ValueError(
            "Regenerate gallery exports for changed recipes. New recipe hash "
            + hashlib.sha256(canonical).hexdigest()
        )
    return [{"id": r["id"], "title": r["title"], "stem": STEMS[r["id"]], "bytes": {}} for r in rows]


def pack_name(key: str) -> str:
    group = "SpaceX" if key.startswith("spacex-") else "Studio"
    return f"{group}/Wraps/{STEMS[key]}.png"


def put(bundle: ZipFile, name: str, data: bytes) -> None:
    entry = ZipInfo(name)  # Stored, 1980-01-01
    entry.create_system = 3
    entry.external_attr = 0o100644 << 16
    bundle.writestr(entry, data)


def preview(data: bytes, name: str) -> None:
    with Image.open(io.BytesIO(data), formats=["JPEG"]) as image:
        if image.size != (1101, 740) or image.mode != "RGB" or image.getexif() or image.info.get("comment"):
            raise ValueError(f"Unexpected gallery preview or metadata in {name}")
        image.load()


def prepare(root: Path, output: Path) -> None:
    """Allowlist only gallery assets. The source archive also contains private test data."""
    designs()
    catalog = json.loads((root / "catalog.json").read_text(encoding="utf-8"))
    if catalog.keys() != set(MODELS):
        raise ValueError("Vehicle catalog mismatch")
    expected = {f"{slug}/{pack_name(key)}" for slug in MODELS for key in STEMS}
    lines = (root / "wrap-checksums.txt").read_text(encoding="ascii").splitlines()
    checksums = {name: digest for digest, name in (line.split("  ") for line in lines)}
    with ZipFile(root / "Tesla-Gallery.zip") as verified, ZipFile(output, "x") as bundle:
        if sorted(verified.namelist()) != sorted(expected) or checksums.keys() != expected:
            raise ValueError("Verified gallery does not match the expected files")
        for slug in sorted(MODELS):
            meta = catalog[slug]
            for key, stem in STEMS.items():
                filename = f"{slug}/{pack_name(key)}"
                png = (root / "main/wraps" / key / f"{slug}.png").read_bytes()
                if verified.read(filename) != png or hashlib.sha256(png).hexdigest() != checksums[filename]:
                    raise ValueError(f"Unverified wrap {filename}")
                with Image.open(io.BytesIO(png), formats=["PNG"]) as image:
                    if image.size != (meta["width"], meta["height"]) or image.mode != "RGBA" or image.info:
                        raise ValueError(f"Unexpected wrap format or metadata in {filename}")
                    image.load()
                put(bundle, f"{slug}/{stem}.png", png)
                for view in VIEWS:
                    path = root / "main/angles" / key / f"{slug}-{view}.jpg"
                    data = path.read_bytes()
                    preview(data, str(path))
                    put(bundle, f"{slug}/{key}-{view}.jpg", data)
    print(output.stat().st_size, hashlib.sha256(output.read_bytes()).hexdigest(), output)


def source() -> bytes:
    path = os.environ.get("WRAP_GALLERY_BUNDLE")
    if not path:
        return fetch_verified(URL, SIZE, DIGEST)
    with Path(path).open("rb") as stream:
        data = stream.read(SIZE + 1)
    if len(data) != SIZE or hashlib.sha256(data).hexdigest() != DIGEST:
        raise ValueError(f"Unexpected gallery bundle {path}")
    return data


def install(stage: Path, catalog: dict) -> None:
    """Validate the release against the build's native alpha masks and generate static downloads."""
    if catalog.keys() != MODELS.keys():
        raise ValueError("Vehicle catalog mismatch")
    cards = designs()
    output = stage / "gallery"
    output.mkdir(exist_ok=True)
    complete = output / "Tesla-Gallery.zip"
    vehicles = {}
    with ZipFile(io.BytesIO(source())) as bundle, ZipFile(complete, "x") as all_wraps:
        # Never extract paths supplied by the archive. Every file is explicitly named below.
        if len(bundle.namelist()) != len(MODELS) * len(cards) * (1 + len(VIEWS)):
            raise ValueError("Gallery bundle has an unexpected number of files")
        for slug, meta in catalog.items():
            with Image.open(stage / meta["sample"], formats=["PNG"]) as sample:
                alpha = sample.convert("RGBA").getchannel("A").tobytes()
            folder = output / slug
            folder.mkdir()
            pack = folder / f"Wraps-{slug}.zip"
            with ZipFile(pack, "x") as vehicle_wraps:
                for card in cards:
                    key = card["id"]
                    name = card["stem"] + ".png"
                    data = bundle.read(f"{slug}/{name}")
                    with Image.open(io.BytesIO(data), formats=["PNG"]) as png:
                        if (
                            len(data) > SAFE_BYTES
                            or png.size != (meta["width"], meta["height"])
                            or png.mode != "RGBA"
                            or png.getchannel("A").tobytes() != alpha
                        ):
                            raise ValueError(f"Invalid {slug} wrap {name}")
                    (folder / name).write_bytes(data)
                    put(vehicle_wraps, pack_name(key), data)
                    put(all_wraps, f"{slug}/{pack_name(key)}", data)
                    card["bytes"][slug] = len(data)
                    for view in VIEWS:
                        frame = f"{key}-{view}.jpg"
                        jpg = bundle.read(f"{slug}/{frame}")
                        preview(jpg, frame)
                        (folder / frame).write_bytes(jpg)
            vehicles[slug] = {field: meta[field] for field in ("vehicle", "width", "height")}
            vehicles[slug]["bytes"] = pack.stat().st_size
    manifest = {"vehicles": vehicles, "designs": cards, "bytes": complete.stat().st_size}
    (output / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    prepare(args.root, args.output)
