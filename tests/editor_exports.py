"""Verify real browser downloads using the independent CLI and original Tesla masks."""

import argparse
from pathlib import Path

from PIL import Image
from tesla_wrap.common import MODELS, SAFE_BYTES
from tesla_wrap.validate import validate_wrap_file


def verify(directory: Path, all_models: bool, studio: bool = False) -> None:
    targets = sorted(MODELS) if all_models else ["modely-2025-premium", "cybertruck"]
    if not studio:
        targets.append("noise")
    for name in targets:
        slug = "modely-2025-premium" if name == "noise" else name
        png = directory / f"{name}.png"
        template = Path("templates") / slug / "template.png"
        ok, errors, warnings, decoded, size = validate_wrap_file(png, template)
        if not ok or errors or warnings or decoded is None or size > SAFE_BYTES:
            raise ValueError(f"{slug}: {size} bytes, {errors}, {warnings}")
        with Image.open(template) as original:
            expected = original.convert("RGBA").getchannel("A")
        if (
            decoded.size != expected.size
            or decoded.convert("RGBA").getchannel("A").tobytes() != expected.tobytes()
        ):
            raise ValueError(f"{slug}: native dimensions or alpha changed")
        print(f"PASS {name} {size} bytes, exact alpha, no validation warnings")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--all", action="store_true")
    parser.add_argument("--studio", action="store_true", help="Validate a studio or transfer batch")
    args = parser.parse_args()
    verify(args.directory, args.all, args.studio)
