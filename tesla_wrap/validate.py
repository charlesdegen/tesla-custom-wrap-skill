"""Validate wrap, decal, and license-plate PNGs against Tesla Paint Shop rules."""

from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
from PIL import Image

from tesla_wrap.common import (
    DECAL_SIZE,
    KNOWN_NONSQUARE,
    MAX_BYTES,
    MAX_SIDE,
    MIN_SIDE,
    PLATE_MAX_BYTES,
    PLATE_SIZES,
    SAFE_BYTES,
    filename_problems,
    load_template,
)

ASSET_TYPES = ("wrap", "decal", "plate", "auto")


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
        stretched_cybertruck = (tw, th) == (1024, 768) and w == h
        if not same_aspect and not stretched_cybertruck:
            errors.append(
                f"aspect ratio {w}x{h} does not match template {tw}x{th}; use the template for this vehicle"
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


def detect_asset_type(path: Path, im: Image.Image | None) -> str:
    """Guess wrap / decal / plate from dimensions when --asset-type auto is used."""
    if im is None:
        return "wrap"
    size = im.size
    if size in PLATE_SIZES:
        return "plate"
    if size == DECAL_SIZE:
        bands = im.getbands()
        if "A" in bands or "transparency" in im.info:
            alpha = np.array(im.convert("RGBA"))[..., 3]
            if (alpha < 250).mean() > 0.15:
                return "decal"
    return "wrap"


def _open_image(path: Path) -> tuple[Image.Image | None, list[str]]:
    errors: list[str] = []
    try:
        im = Image.open(path)
        im.load()
        return im, errors
    except Exception as e:  # noqa: BLE001
        errors.append(f"cannot read image: {e}")
        return None, errors


def validate_wrap_file(
    path: Path, template: Path | None
) -> tuple[bool, list[str], list[str], Image.Image | None, int]:
    errors: list[str] = []
    warnings: list[str] = []
    nbytes = path.stat().st_size
    errors.extend(filename_problems(path))
    if nbytes > MAX_BYTES:
        errors.append(f"file is {nbytes} bytes; maximum is {MAX_BYTES} bytes (1 MB)")
    elif nbytes > SAFE_BYTES:
        warnings.append(f"file is {nbytes} bytes; under 1 MB but close to the limit")

    im, open_errors = _open_image(path)
    errors.extend(open_errors)
    if im is not None:
        if im.format != "PNG":
            errors.append(f"format is {im.format}; must be PNG")
        w, h = im.size
        if not (MIN_SIDE <= w <= MAX_SIDE and MIN_SIDE <= h <= MAX_SIDE):
            errors.append(f"size is {w}x{h}; each side must be {MIN_SIDE}..{MAX_SIDE} px")
        tpl = None
        tpl_alpha = None
        if template is not None:
            tpl_im, tpl_alpha = load_template(template)
            tpl = tpl_im.size
        if w != h and (w, h) not in KNOWN_NONSQUARE and (tpl is None or (w, h) != tpl):
            errors.append(f"size is {w}x{h}; wraps must be square (Cybertruck may be 1024x768)")
        if tpl is not None and im.format == "PNG" and tpl_alpha is not None:
            e2, w2 = check_alpha(im, tpl, tpl_alpha)
            errors.extend(e2)
            warnings.extend(w2)
        elif im.format == "PNG" and "A" not in im.getbands() and "transparency" not in im.info:
            warnings.append("no alpha channel; pass --template to check the UV mask")
    return (not errors), errors, warnings, im, nbytes


def validate_decal_file(path: Path) -> tuple[bool, list[str], list[str], Image.Image | None, int]:
    errors: list[str] = []
    warnings: list[str] = []
    nbytes = path.stat().st_size
    errors.extend(filename_problems(path))
    if nbytes > MAX_BYTES:
        errors.append(f"file is {nbytes} bytes; maximum is {MAX_BYTES} bytes (1 MB)")
    im, open_errors = _open_image(path)
    errors.extend(open_errors)
    if im is not None:
        if im.format != "PNG":
            errors.append(f"format is {im.format}; must be PNG")
        w, h = im.size
        if (w, h) != DECAL_SIZE:
            warnings.append(
                f"size is {w}x{h}; this project writes {DECAL_SIZE[0]}x{DECAL_SIZE[1]} decals "
                "because Tesla has not published decal dimensions"
            )
        if min(w, h) < 64 or max(w, h) > 2048:
            errors.append(f"size is {w}x{h}; decal dimensions look implausible")
        if "A" not in im.getbands() and "transparency" not in im.info:
            warnings.append("decal has no alpha channel; a transparent background is the usual default")
        else:
            alpha = np.array(im.convert("RGBA"))[..., 3]
            if (alpha == 0).mean() < 0.05:
                warnings.append("decal is almost fully opaque; Paint Shop decals usually keep transparency")
    return (not errors), errors, warnings, im, nbytes


def validate_plate_file(path: Path) -> tuple[bool, list[str], list[str], Image.Image | None, int]:
    errors: list[str] = []
    warnings: list[str] = []
    nbytes = path.stat().st_size
    errors.extend(filename_problems(path))
    if nbytes > PLATE_MAX_BYTES:
        errors.append(
            f"file is {nbytes} bytes; plate backgrounds must be <= {PLATE_MAX_BYTES} bytes (500 KB)"
        )
    im, open_errors = _open_image(path)
    errors.extend(open_errors)
    if im is not None:
        if im.format != "PNG":
            errors.append(f"format is {im.format}; must be PNG")
        if im.size not in PLATE_SIZES:
            allowed = ", ".join(f"{w}x{h}" for w, h in sorted(PLATE_SIZES))
            errors.append(f"size is {im.size[0]}x{im.size[1]}; plate backgrounds must be one of {allowed}")
    return (not errors), errors, warnings, im, nbytes


def validate(path: Path, template: Path | None, asset_type: str = "wrap") -> bool:
    if not path.is_file():
        print(f"FAIL {path}: file not found")
        return False

    kind = asset_type
    preview_im = None
    if kind == "auto":
        preview_im, _ = _open_image(path)
        kind = detect_asset_type(path, preview_im)

    if kind == "decal":
        ok, errors, warnings, im, nbytes = validate_decal_file(path)
    elif kind == "plate":
        ok, errors, warnings, im, nbytes = validate_plate_file(path)
    else:
        ok, errors, warnings, im, nbytes = validate_wrap_file(path, template)

    status = "PASS" if ok else "FAIL"
    dims = f"{im.size[0]}x{im.size[1]}" if im is not None else "?"
    print(f"{status} {path} ({dims}, {nbytes} bytes, {kind})")
    for e in errors:
        print(f"  ERROR: {e}")
    for wmsg in warnings:
        print(f"  WARNING: {wmsg}")
    return ok


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("files", nargs="+", type=Path, help="PNG files to check")
    ap.add_argument("--template", type=Path, help="official template.png to compare the alpha mask against")
    ap.add_argument(
        "--asset-type",
        choices=ASSET_TYPES,
        default="wrap",
        help="wrap (default), decal, plate, or auto-detect from dimensions",
    )
    return ap


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    if args.template and not args.template.is_file():
        raise SystemExit(f"template not found: {args.template}")
    results = [validate(p, args.template, args.asset_type) for p in args.files]
    passed = sum(results)
    print(f"{passed}/{len(results)} passed")
    return 0 if all(results) else 1


if __name__ == "__main__":
    raise SystemExit(main())
