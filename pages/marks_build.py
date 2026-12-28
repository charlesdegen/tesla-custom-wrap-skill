"""Package local, inert team and product marks. Keep v1 records for existing projects."""

import hashlib
import json
import re
import shutil
import xml.etree.ElementTree as ET
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent
MARKS = ROOT / "marks"
HEX = re.compile(r"#[0-9a-fA-F]{6}")


def check_image(path: Path) -> None:
    if not 0 < path.stat().st_size <= 1_500_000:
        raise ValueError(f"Unexpected mark size: {path.name}")
    if path.suffix != ".svg":
        with Image.open(path, formats=["PNG", "WEBP"]) as image:
            if image.is_animated or max(image.size) > 4096 or max(image.size) < 128:
                raise ValueError(f"Unexpected raster dimensions: {path.name}")
            image.verify()
        return
    xml = path.read_text(encoding="utf-8")
    if re.search(
        r"<!DOCTYPE|<!ENTITY|<\?xml-stylesheet|@import|javascript:|url\(\s*['\"]?(?!#|['\"]#)", xml, re.I
    ):
        raise ValueError(f"Unsupported SVG reference: {path.name}")
    root = ET.fromstring(xml)
    if root.tag != "{http://www.w3.org/2000/svg}svg":
        raise ValueError(f"Expected SVG: {path.name}")
    # The site serves these as documents as well as <img> sources. Reject
    # executable elements, handler attributes and out-of-file dependencies.
    for item in root.iter():
        name = item.tag.removeprefix("{http://www.w3.org/2000/svg}")
        if name not in {"svg", "g", "clipPath", "defs", "use", "path", "polygon", "rect", "title", "style"}:
            raise ValueError(f"Unsupported SVG element in {path.name}: {name}")
        for key, value in item.attrib.items():
            attr = key.rsplit("}", 1)[-1].lower()
            if attr.startswith("on") or (attr in ("href", "src") and not value.startswith("#")):
                raise ValueError(f"Unsupported SVG attribute in {path.name}: {attr}")


def signature_catalog() -> list[dict]:
    entries = json.loads((ROOT / "collections.json").read_text(encoding="utf-8"))
    by_id = {row["id"]: row for row in entries}
    seen: set[str] = set()
    for group in ("MLB", "NBA", "NFL", "NHL", "Tech"):
        for item in json.loads((MARKS / f"{group.lower()}.json").read_text(encoding="utf-8")):
            key = item["id"]
            if not re.fullmatch(r"[a-z0-9-]{1,30}", key) or key not in by_id:
                raise ValueError(f"Unknown mark: {key}")
            entry = by_id[key]
            if key in seen or entry["group"] != group:
                raise ValueError(f"Duplicate or mismatched mark: {key}")
            seen.add(key)
            filename = item["file"]
            if not re.fullmatch(re.escape(key) + r"\.(svg|png|webp)", filename):
                raise ValueError(f"Unexpected mark filename: {filename}")
            for source in ("source", "paletteSource"):
                if not item[source].startswith("https://"):
                    raise ValueError(f"Missing {source} for {key}")
            colors = item["colors"]
            plate = item.get("plate", "#FFFFFF")
            if len(colors) != 3 or not all(HEX.fullmatch(c) for c in [*colors, plate]):
                raise ValueError(f"Invalid palette: {key}")
            path = MARKS / filename
            check_image(path)
            digest = hashlib.sha256(path.read_bytes()).hexdigest()
            entry.update(colors=colors, plate=plate, file=filename, revision=digest[:16])
    if seen != set(by_id):
        raise ValueError(f"Missing marks: {set(by_id) - seen}")
    return entries


def install_marks(stage: Path) -> None:
    entries = signature_catalog()
    folder = stage / "marks"
    folder.mkdir(exist_ok=True)
    for entry in entries:
        name = entry["file"]
        shutil.copyfile(MARKS / name, folder / name)
    (stage / "collections-v2.json").write_text(json.dumps(entries, separators=(",", ":")), encoding="utf-8")
