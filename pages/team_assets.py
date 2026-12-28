"""Build the team gallery from verified native exports and six-angle renders.

Run `python pages/team_assets.py packs ARCHIVE OUTPUT` with both edition ZIPs,
their SHA-256 sidecars, CSVs and collections-v2.json from the export run. This
writes OUTPUT/release vehicle ZIPs, OUTPUT/team-manifest.json and the native
PNGs under OUTPUT/png for scripts/render_team_gallery.cjs.
Run `python pages/team_assets.py views OUTPUT` after rendering OUTPUT/views and
OUTPUT/views.jsonl. Publish the edition, vehicle and preview ZIPs together, then
pin the preview ZIP size and hash below. Set WRAP_TEAM_BUNDLE to build from a
local copy of the same pinned release. Only the manifest and WebPs go on Pages.
For the independent NHL release, append --nhl to both commands, use a separate
OUTPUT directory and set WRAP_NHL_BUNDLE to NHL-Views.zip for local builds.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import os
import re
from collections import Counter
from dataclasses import dataclass
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from PIL import Image
from tesla_wrap.common import MODELS, SAFE_BYTES, filename_problems

if __package__:
    from .cutout_build import fetch_verified
    from .gallery_assets import VIEWS, put
else:
    from cutout_build import fetch_verified
    from gallery_assets import VIEWS, put

RELEASE = "https://github.com/charlesdegen/tesla-custom-wrap-skill/releases/download/team-gallery-v2/"
STUDIO = "https://charlesdegen.github.io/tesla-custom-wrap-skill/"
NHL_RELEASE = "https://github.com/charlesdegen/tesla-custom-wrap-skill/releases/download/nhl-gallery-v1/"
SIZE = 272_360_455
DIGEST = "e39806ac64c332160d392f96926a4ee780770da6214070df69a29da2b1fe37f2"
NHL_SIZE = 89_330_360
NHL_DIGEST = "f832bf0a6471195b911eaec71b56abe55ddada2a7c976f4507177839fb7381e1"
EDITIONS = {"signature": "Signature", "race": "Racing"}


@dataclass(frozen=True)
class Gallery:
    folder: str
    prefix: str
    groups: dict[str, int]
    release: str
    env: str
    size: int
    digest: str

    @property
    def bundle(self) -> str:
        return f"{self.prefix}-Views.zip"


TEAMS = Gallery(
    "teams",
    "Team-Tech",
    {"MLB": 30, "NBA": 30, "NFL": 32, "Tech": 10},
    RELEASE,
    "WRAP_TEAM_BUNDLE",
    SIZE,
    DIGEST,
)
NHL = Gallery("nhl", "NHL", {"NHL": 32}, NHL_RELEASE, "WRAP_NHL_BUNDLE", NHL_SIZE, NHL_DIGEST)


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def download(path: Path) -> dict:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1 << 20), b""):
            digest.update(block)
    return {"zip": path.name, "bytes": path.stat().st_size, "sha256": digest.hexdigest()}


def mask(stage: Path, meta: dict) -> bytes:
    with Image.open(stage / meta["sample"], formats=["PNG"]) as image:
        if image.size != (meta["width"], meta["height"]):
            raise ValueError("Template dimensions changed")
        return image.convert("RGBA").getchannel("A").tobytes()


def records(stage: Path, gallery: Gallery) -> list[dict]:
    rows = json.loads((stage / "collections-v2.json").read_bytes())
    if any(not re.fullmatch(r"[a-z0-9-]{1,24}", r["id"]) for r in rows):
        raise ValueError("Invalid design identifier")
    if len(rows) != len({row["id"] for row in rows}):
        raise ValueError("Duplicate design identifier")
    cards = [row for row in rows if row["group"] in gallery.groups]
    if Counter(row["group"] for row in cards) != gallery.groups:
        raise ValueError(f"Unexpected {gallery.prefix} catalog")
    return cards


def catalog_digest(cards: list[dict]) -> str:
    # Mirror marks_build.install_marks exactly. An independent release must
    # keep its original pin when another league joins the shared catalog.
    return sha(json.dumps(cards, separators=(",", ":")).encode())


def native(data: bytes, path: str, meta: dict, alpha: bytes) -> None:
    if len(data) > SAFE_BYTES or filename_problems(path):
        raise ValueError(f"Invalid Paint Shop file {path}")
    with Image.open(io.BytesIO(data), formats=["PNG"]) as png:
        if (
            png.mode != "RGBA"
            or png.size != (meta["width"], meta["height"])
            or png.getchannel("A").tobytes() != alpha
            or png.is_animated
            or png.info
        ):
            raise ValueError(f"Unexpected PNG format or mask in {path}")


def edition_index(archive: Path, label: str, info: dict) -> dict:
    path = archive / info["zip"]
    if path.with_suffix(".sha256").read_text(encoding="ascii").split() != [info["sha256"], path.name]:
        raise ValueError(f"Edition hash changed for {path}")
    data = (archive / f"{label}-catalog.csv").read_bytes()
    rows = list(csv.DictReader(io.StringIO(data.decode("utf-8"))))
    indexed = {row["PNG path"]: row for row in rows}
    with ZipFile(path) as z:
        if (
            len(indexed) != len(rows)
            or z.read("Catalog.csv") != data
            or sorted(z.namelist()) != sorted([*indexed, "README.txt", "Catalog.csv"])
        ):
            raise ValueError(f"Edition index mismatch for {path}")
    return indexed


def vehicle_pack(
    stage: Path,
    archive: Path,
    output: Path,
    slug: str,
    meta: dict,
    cards: list[dict],
    indexes: dict,
    gallery: Gallery,
) -> dict:
    target = output / "release" / f"{gallery.prefix}-{slug}.zip"
    png_dir = output / "png" / slug
    png_dir.mkdir(parents=True, exist_ok=True)
    alpha = mask(stage, meta)
    wraps = {}
    contents = {}
    text = io.StringIO()
    table = csv.writer(text)
    table.writerow(["Vehicle", "Edition", "Collection", "Name", "PNG path", "Bytes", "SHA256", "Edit link"])
    title = "NHL" if gallery.folder == "nhl" else "Team and tech"
    example = "nhl-bruins" if gallery.folder == "nhl" else "mlb-yankees"
    readme = f"""{title} wraps for {meta["vehicle"]}

Choose an edition, collection and batch. For USB, copy one Wraps folder to the
root of your drive. Keep up to ten PNGs in the folder. For mobile, save the
original PNG. The names beginning with S and R indicate Signature and Racing.

Catalog.csv lists every design, file location, SHA-256 checksum and edit link.
Visit {STUDIO}gallery/?vehicle={slug}&design={example}
to preview a wrap from six angles. Check the fit in Paint Shop before saving.

Independent fan designs. All trademarks belong to their respective owners.
https://github.com/charlesdegen/tesla-custom-wrap-skill/tree/main/pages/marks
"""
    with ZipFile(target, "x") as pack:
        put(pack, "README.txt", readme.encode())
        for edition, label in EDITIONS.items():
            counts: Counter[str] = Counter()
            with ZipFile(archive / f"{gallery.prefix}-{label}.zip") as source:
                for card in cards:
                    key, group = card["id"], card["group"]
                    name = f"{label[0]}-{key}.png"
                    member = f"{group} {1 + counts[group] // 10:02}/Wraps/{name}"
                    counts[group] += 1
                    original = f"{slug}/{member}"
                    row = indexes[edition].pop(original)
                    data = source.read(original)
                    digest = sha(data)
                    link = f"{STUDIO}?vehicle={slug}&design={key}" + (
                        "&edition=race" if edition == "race" else ""
                    )
                    if row != {
                        "Vehicle": slug,
                        "Collection": group,
                        "Name": card["name"],
                        "PNG path": original,
                        "Bytes": str(len(data)),
                        "SHA256": digest,
                        "Edit link": link,
                    }:
                        raise ValueError(f"Unverified wrap {original}")
                    native(data, original, meta, alpha)
                    with (png_dir / f"{key}-{edition}.png").open("xb") as export:
                        export.write(data)
                    path = f"{label}/{member}"
                    put(pack, path, data)
                    contents[path] = digest
                    wraps[f"{key}-{edition}"] = {"filename": name, "bytes": len(data), "sha256": digest}
                    table.writerow([slug, label, group, card["name"], path, len(data), digest, link])
        put(pack, "Catalog.csv", text.getvalue().encode())
    with ZipFile(target) as check:
        if (
            sorted(check.namelist()) != sorted([*contents, "README.txt", "Catalog.csv"])
            or check.read("Catalog.csv") != text.getvalue().encode()
            or check.read("README.txt") != readme.encode()
            or any(sha(check.read(path)) != digest for path, digest in contents.items())
        ):
            raise ValueError(f"Failed ZIP readback for {slug}")
    return {**download(target), "maskSha256": sha(alpha), "meshSha256": meta["digest"], "wraps": wraps}


def packs(archive: Path, output: Path, stage: Path, gallery: Gallery = TEAMS) -> None:
    folder = output / "release"
    folder.mkdir(parents=True, exist_ok=True)
    catalog = json.loads((stage / "catalog.json").read_bytes())
    cards = records(stage, gallery)
    if catalog.keys() != MODELS.keys() or catalog_digest(records(archive, gallery)) != catalog_digest(cards):
        raise ValueError("Vehicle or design catalog changed since export")
    editions = {}
    indexes = {}
    for edition, label in EDITIONS.items():
        info = download(archive / f"{gallery.prefix}-{label}.zip")
        indexes[edition] = edition_index(archive, label, info)
        editions[edition] = info
    vehicles = {}
    for slug, meta in catalog.items():
        info = vehicle_pack(stage, archive, output, slug, meta, cards, indexes, gallery)
        vehicles[slug] = info
        print(info["sha256"], info["zip"], info["bytes"], len(info["wraps"]), flush=True)
    hashes = {w["sha256"] for v in vehicles.values() for w in v["wraps"].values()}
    if any(indexes.values()) or len(hashes) != len(catalog) * len(cards) * len(EDITIONS):
        raise ValueError("Duplicate or unexpected team wraps")
    manifest = {
        "release": gallery.release,
        "catalogSha256": catalog_digest(cards),
        "editions": editions,
        "vehicles": vehicles,
    }
    with (output / "team-manifest.json").open("x", encoding="utf-8") as stream:
        json.dump(manifest, stream, separators=(",", ":"))


def check_manifest(stage: Path, catalog: dict, manifest: dict, gallery: Gallery) -> None:
    cards = records(stage, gallery)
    if (
        manifest["release"] != gallery.release
        or manifest["catalogSha256"] != catalog_digest(cards)
        or manifest["editions"].keys() != EDITIONS.keys()
        or any(
            manifest["editions"][e]["zip"] != f"{gallery.prefix}-{label}.zip" for e, label in EDITIONS.items()
        )
        or manifest["vehicles"].keys() != catalog.keys()
        or catalog.keys() != MODELS.keys()
    ):
        raise ValueError("Team gallery changed. Regenerate downloads and previews.")
    expected = {f"{row['id']}-{edition}" for row in cards for edition in EDITIONS}
    for slug, vehicle in manifest["vehicles"].items():
        meta = catalog[slug]
        if (
            vehicle["wraps"].keys() != expected
            or vehicle["meshSha256"] != meta["digest"]
            or vehicle["maskSha256"] != sha(mask(stage, meta))
            or vehicle["zip"] != f"{gallery.prefix}-{slug}.zip"
        ):
            raise ValueError(f"Template or download mismatch for {slug}")


def check_view(data: bytes, path: str) -> None:
    with Image.open(io.BytesIO(data), formats=["WEBP"]) as frame:
        if (
            frame.size != (768, 512)
            or frame.mode != "RGB"
            or frame.is_animated
            or frame.getexif()
            or "xmp" in frame.info
        ):
            raise ValueError(f"Unexpected preview format for {path}")
        frame.load()


def views(output: Path, stage: Path, gallery: Gallery = TEAMS) -> None:
    """Bind all six rendered files, in camera order, to the verified source PNG."""
    raw = (output / "team-manifest.json").read_bytes()
    manifest = json.loads(raw)
    check_manifest(stage, json.loads((stage / "catalog.json").read_bytes()), manifest, gallery)
    expected = {
        f"{slug}/{stem}": wrap["sha256"]
        for slug, meta in manifest["vehicles"].items()
        for stem, wrap in meta["wraps"].items()
    }
    for vehicle in manifest["vehicles"].values():
        release = download(output / "release" / vehicle["zip"])
        if any(vehicle[k] != value for k, value in release.items()):
            raise ValueError(f"Vehicle pack has changed: {vehicle['zip']}")
    ledger = {}
    seen = set()
    for line in (output / "views.jsonl").read_text(encoding="utf-8").splitlines():
        row = json.loads(line)
        key = f"{row['slug']}/{row['id']}-{row['edition']}"
        if key in ledger or expected.get(key) != row["sha256"]:
            raise ValueError(f"Unverified preview source {key}")
        group = tuple(row["views"])
        if len(group) != len(VIEWS) or len(set(group)) != len(VIEWS) or group in seen:
            raise ValueError(f"Missing or duplicate previews for {key}")
        ledger[key] = group
        seen.add(group)
    if ledger.keys() != expected.keys():
        raise ValueError("Incomplete preview ledger")

    target = output / "release" / gallery.bundle
    # Do not leave partial release artifacts behind after a missing or corrupt render.
    with TemporaryDirectory(dir=target.parent) as temp:
        draft = Path(temp) / gallery.bundle
        with ZipFile(draft, "x") as bundle:
            put(bundle, "manifest.json", raw)
            for key in sorted(expected):
                for angle, digest in zip(VIEWS, ledger[key], strict=True):
                    path = f"{key}-{angle}.webp"
                    data = (output / "views" / path).read_bytes()
                    if sha(data) != digest:
                        raise ValueError(f"Preview has changed for {path}")
                    check_view(data, path)
                    put(bundle, path, data)
        os.link(draft, target)
    print(download(target))


def source(gallery: Gallery) -> Path | io.BytesIO:
    path = os.environ.get(gallery.env)
    if not path:
        return io.BytesIO(fetch_verified(gallery.release + gallery.bundle, gallery.size, gallery.digest))
    bundle = Path(path)
    if bundle.stat().st_size != gallery.size or download(bundle)["sha256"] != gallery.digest:
        raise ValueError(f"Unexpected team preview bundle {path}")
    return bundle


def install(stage: Path, catalog: dict) -> None:
    _install(stage, catalog, TEAMS)


def install_nhl(stage: Path, catalog: dict) -> None:
    _install(stage, catalog, NHL)


def _install(stage: Path, catalog: dict, gallery: Gallery) -> None:
    """Install only the preview images and manifest from the pinned archive."""
    output = stage / "gallery" / gallery.folder
    with ZipFile(source(gallery)) as bundle:
        raw = bundle.read("manifest.json")
        manifest = json.loads(raw)
        check_manifest(stage, catalog, manifest, gallery)
        expected = {
            f"{slug}/{stem}-{angle}.webp"
            for slug, vehicle in manifest["vehicles"].items()
            for stem in vehicle["wraps"]
            for angle in VIEWS
        }
        if sorted(bundle.namelist()) != sorted([*expected, "manifest.json"]):
            raise ValueError("Unexpected team preview files")
        for slug in catalog:
            (output / slug).mkdir(parents=True, exist_ok=True)
        # These are generated member names from validated vehicle, design and angle sets.
        # Do not extract arbitrary archive paths or carry over archive file modes.
        for path in sorted(expected):
            (output / path).write_bytes(bundle.read(path))
        (output / "manifest.json").write_bytes(raw)
        # Browsing only needs pack links. Keep the full per-PNG hash index off the critical path.
        packs = {
            "release": gallery.release,
            "editions": manifest["editions"],
            "vehicles": {
                slug: {"zip": v["zip"], "bytes": v["bytes"]} for slug, v in manifest["vehicles"].items()
            },
        }
        (output / "packs.json").write_text(json.dumps(packs, separators=(",", ":")), encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(required=True, dest="command")
    package = commands.add_parser("packs")
    package.add_argument("archive", type=Path)
    for command in package, commands.add_parser("views"):
        command.add_argument("output", type=Path)
        command.add_argument("--site", type=Path, default=Path("dist/pages"))
        command.add_argument("--nhl", action="store_true", help="Use the NHL release")
    args = parser.parse_args()
    selected = NHL if args.nhl else TEAMS
    if args.command == "packs":
        packs(args.archive, args.output, args.site, selected)
    else:
        views(args.output, args.site, selected)
