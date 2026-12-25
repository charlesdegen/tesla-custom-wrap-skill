#!/usr/bin/env python3
"""Validate wrap PNGs against Tesla Paint Shop requirements.

Checks for each file:
  * PNG format
  * width and height between 512 and 1024; square, unless the size is the
    Cybertruck template's native 1024x768 or matches --template
  * file size <= 1,048,576 bytes (warns above 980,000)
  * filename uses only letters, digits, spaces, underscores and dashes,
    and is at most 30 characters
  * with --template: image has an alpha channel, matches the template size
    (or its aspect ratio), is transparent wherever the template is fully
    transparent, and its alpha follows the template mask

Exit status is 0 only if every file passes.

Examples:
  python3 scripts/validate_wrap.py output/My_Wrap.png
  python3 scripts/validate_wrap.py output/*.png --template templates/modely-2025-premium/template.png
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from wrap_common import (  # noqa: E402
    KNOWN_NONSQUARE,
    MAX_BYTES,
    MAX_SIDE,
    MIN_SIDE,
    SAFE_BYTES,
    filename_problems,
    load_template,
)


def check_alpha(im: Image.Image, tpl_size, tpl_alpha: np.ndarray) -> tuple[list[str], list[str]]:
    errors: list[str] = []
    warnings: list[str] = []
    if "A" not in im.getbands() and "transparency" not in im.info:
        errors.append("image has no alpha channel; the template mask is missing")
        return errors, warnings
    w, h = im.size
    tw, th = tpl_size
    if (w, h) != (tw, th):
        same_aspect = abs((w / h) - (tw / th)) <= 0.01
        # Tesla's Cybertruck examples include 1024x1024 files that are the
        # 1024x768 layout stretched vertically, so accept that combination.
        stretched_cybertruck = (tw, th) == (1024, 768) and w == h
        if not same_aspect and not stretched_cybertruck:
            errors.append(
                f"aspect ratio {w}x{h} does not match template {tw}x{th}; "
                "use the template for this vehicle"
            )
            return errors, warnings
        if stretched_cybertruck and not same_aspect:
            warnings.append(
                f"{w}x{h} is the Cybertruck layout stretched from {tw}x{th}; comparing scaled masks"
            )
        else:
            warnings.append(f"size {w}x{h} differs from template {tw}x{th}; comparing scaled masks")
        tpl_alpha = np.array(Image.fromarray(tpl_alpha).resize((w, h), Image.Resampling.LANCZOS))
    a = np.array(im.convert("RGBA"))[..., 3].astype(int)
    t = tpl_alpha.astype(int)

    outside = t == 0
    if outside.any():
        leak = (a[outside] > 32).mean()
        if leak > 0.02:
            errors.append(
                f"{leak:.1%} of pixels outside the template mask are not transparent; "
                "re-apply the template alpha"
            )
    inside = t >= 250
    if inside.any():
        coverage = (a[inside] >= 128).mean()
        if coverage < 0.90:
            warnings.append(
                f"only {coverage:.1%} of the paintable area is opaque; parts of the car "
                "may show the design underneath or look unpainted"
            )
    diff = np.abs(a - t).mean()
    if diff > 24:
        warnings.append(
            f"alpha differs from the template mask (mean difference {diff:.1f}/255); "
            "acceptable if intentional, otherwise copy the template alpha"
        )
    rgb = np.array(im.convert("RGBA"))[..., :3]
    if outside.any() and (rgb[outside].max(axis=-1) > 0).any():
        warnings.append("hidden color data exists under fully transparent pixels (harmless, but larger)")
    return errors, warnings


def validate(path: Path, template: Path | None) -> bool:
    errors: list[str] = []
    warnings: list[str] = []

    if not path.is_file():
        print(f"FAIL {path}: file not found")
        return False

    errors.extend(filename_problems(path))

    nbytes = path.stat().st_size
    if nbytes > MAX_BYTES:
        errors.append(f"file is {nbytes} bytes; maximum is {MAX_BYTES} bytes (1 MB)")
    elif nbytes > SAFE_BYTES:
        warnings.append(f"file is {nbytes} bytes; under 1 MB but close to the limit")

    im = None
    try:
        im = Image.open(path)
        im.load()
    except Exception as e:  # noqa: BLE001
        errors.append(f"cannot read image: {e}")
    if im is not None:
        if im.format != "PNG":
            errors.append(f"format is {im.format}; must be PNG")
        w, h = im.size
        if not (MIN_SIDE <= w <= MAX_SIDE and MIN_SIDE <= h <= MAX_SIDE):
            errors.append(f"size is {w}x{h}; each side must be {MIN_SIDE}..{MAX_SIDE} px")
        tpl = None
        if template is not None:
            tpl_im, tpl_alpha = load_template(template)
            tpl = tpl_im.size
        if w != h and (w, h) not in KNOWN_NONSQUARE and (tpl is None or (w, h) != tpl):
            errors.append(f"size is {w}x{h}; wraps must be square (Cybertruck may be 1024x768)")
        if tpl is not None and im.format == "PNG":
            e2, w2 = check_alpha(im, tpl, tpl_alpha)
            errors.extend(e2)
            warnings.extend(w2)
        elif im.format == "PNG" and "A" not in im.getbands() and "transparency" not in im.info:
            warnings.append("no alpha channel; pass --template to check the UV mask")

    status = "PASS" if not errors else "FAIL"
    dims = f"{im.size[0]}x{im.size[1]}" if im is not None else "?"
    print(f"{status} {path} ({dims}, {nbytes} bytes)")
    for e in errors:
        print(f"  ERROR: {e}")
    for wmsg in warnings:
        print(f"  WARNING: {wmsg}")
    return not errors


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("files", nargs="+", type=Path, help="wrap PNG files to check")
    ap.add_argument("--template", type=Path, help="official template.png to compare the alpha mask against")
    args = ap.parse_args()
    if args.template and not args.template.is_file():
        raise SystemExit(f"template not found: {args.template}")
    results = [validate(p, args.template) for p in args.files]
    passed = sum(results)
    print(f"{passed}/{len(results)} passed")
    return 0 if all(results) else 1


if __name__ == "__main__":
    sys.exit(main())
