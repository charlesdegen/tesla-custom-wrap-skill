"""Check wrap PNGs and apply local decal and license-plate compatibility checks."""

from __future__ import annotations

import argparse
import io
from pathlib import Path

import numpy as np
from PIL import Image, UnidentifiedImageError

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
    template_alpha_for,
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
        same_aspect = h == round(w * th / tw) if tw >= th else w == round(h * tw / th)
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
        tpl_alpha = template_alpha_for(tpl_alpha, (w, h))
    rgba = np.asarray(im.convert("RGBA"))
    a = rgba[..., 3]
    t = tpl_alpha
    if not np.any((a > 0) & (t > 0)):
        errors.append("no visible pixels on the template panels")
        return errors, warnings

    outside = t == 0
    if outside.any():
        leak = (a[outside] > 32).mean()
        if leak > 0.02:
            errors.append(
                f"{leak:.1%} of pixels outside the template mask are not transparent; "
                "re-apply the template alpha"
            )
        elif np.any(a[outside]):
            warnings.append("some pixels extend outside the template mask; check panel edges")
    inside = t >= 250
    if inside.any():
        coverage = (a[inside] >= 128).mean()
        if coverage < 0.90:
            warnings.append(
                f"only {coverage:.1%} of the paintable area is opaque; parts of the car "
                "may show the design underneath or look unpainted"
            )
    diff = np.abs(a.astype(np.int16) - t).mean()
    if diff > 24:
        warnings.append(
            f"alpha differs from the template mask (mean difference {diff:.1f}/255); "
            "acceptable if intentional, otherwise copy the template alpha"
        )
    if np.any(rgba[a == 0, :3]):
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


def _read_png(path: Path) -> Image.Image:
    # Check chunk CRCs and decode the same bounded snapshot. Pillow verify()
    # stops at the IEND header, so also require the complete PNG end marker.
    with path.open("rb") as f:
        data = f.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise ValueError(f"file exceeds {MAX_BYTES} bytes")
    with Image.open(io.BytesIO(data), formats=["PNG"]) as header:
        if max(header.size) > 2048:
            raise ValueError(f"size is {header.width}x{header.height}; maximum supported side is 2048 px")
        if getattr(header, "n_frames", 1) != 1:
            raise ValueError("expected a static PNG, found multiple frames")
        header.verify()
    if not data.endswith(b"\x00\x00\x00\x00IEND\xae\x42\x60\x82"):
        raise ValueError("missing or invalid PNG end marker")
    im = Image.open(io.BytesIO(data), formats=["PNG"])
    im.load()
    return im


Validation = tuple[bool, list[str], list[str], Image.Image | None, int]


def _validate_file(path: Path, template: Path | None, kind: str) -> tuple[str, Validation]:
    errors = filename_problems(path)
    warnings: list[str] = []
    nbytes = path.stat().st_size
    if nbytes > MAX_BYTES:
        errors.append(f"file is {nbytes} bytes; maximum is {MAX_BYTES} bytes (1 MB)")
        return kind, (False, errors, warnings, None, nbytes)
    try:
        im = _read_png(path)
    except UnidentifiedImageError:
        errors.append("unrecognized PNG data. Export the image as PNG before validating")
        return kind, (False, errors, warnings, None, nbytes)
    except Exception as exc:
        errors.append(f"cannot read a complete PNG: {exc}")
        return kind, (False, errors, warnings, None, nbytes)

    w, h = im.size
    if kind == "auto":
        # A 512px masked wrap is indistinguishable from a decal by size and alpha.
        kind = "wrap" if template is not None and im.size == DECAL_SIZE else detect_asset_type(path, im)
        if im.size == DECAL_SIZE:
            warnings.append(f"512x512 could be a wrap or decal. Checking as {kind}. Set --asset-type.")

    has_alpha = "A" in im.getbands() or "transparency" in im.info
    if has_alpha and im.convert("RGBA").getbbox() is None:
        errors.append("image is fully transparent")

    if kind == "wrap":
        if nbytes > SAFE_BYTES:
            warnings.append(f"file is {nbytes} bytes; close to the size limit")
        if not (MIN_SIDE <= w <= MAX_SIDE and MIN_SIDE <= h <= MAX_SIDE):
            errors.append(f"size is {w}x{h}; each side must be {MIN_SIDE}..{MAX_SIDE} px")
        elif template is not None:
            tpl_im, tpl_alpha = load_template(template)
            mask_errors, mask_warnings = check_alpha(im, tpl_im.size, tpl_alpha)
            errors.extend(mask_errors)
            warnings.extend(mask_warnings)
        else:
            if w != h and im.size not in KNOWN_NONSQUARE:
                errors.append(f"size is {w}x{h}; pass --template to verify a scaled non-square layout")
            if not has_alpha:
                warnings.append("image has no alpha channel")
            warnings.append("UV mask unchecked; pass --template to check panel coverage")
    elif kind == "decal":
        if im.size != DECAL_SIZE:
            warnings.append(f"size is {w}x{h}; this project writes {DECAL_SIZE[0]}x{DECAL_SIZE[1]} decals")
        if min(w, h) < 64:
            errors.append(f"size is {w}x{h}; this project checks decals with sides of 64..2048 px")
        if not has_alpha:
            warnings.append("decal has no alpha channel; a transparent background is the usual default")
        elif (np.asarray(im.convert("RGBA"))[..., 3] == 0).mean() < 0.05:
            warnings.append("decal is almost fully opaque; Paint Shop decals usually keep transparency")
    elif kind == "plate":
        if nbytes > PLATE_MAX_BYTES:
            errors.append(
                f"file is {nbytes} bytes; plate backgrounds must be <= {PLATE_MAX_BYTES} bytes (500 KB)"
            )
        if im.size not in PLATE_SIZES:
            allowed = ", ".join(f"{sw}x{sh}" for sw, sh in sorted(PLATE_SIZES))
            errors.append(f"size is {w}x{h}; plate backgrounds must be one of {allowed}")
    else:
        raise ValueError(f"unknown asset type: {kind}")
    return kind, (not errors, errors, warnings, im, nbytes)


def validate_wrap_file(path: Path, template: Path | None) -> Validation:
    return _validate_file(path, template, "wrap")[1]


def validate_decal_file(path: Path) -> Validation:
    return _validate_file(path, None, "decal")[1]


def validate_plate_file(path: Path) -> Validation:
    return _validate_file(path, None, "plate")[1]


def validate(path: Path, template: Path | None, asset_type: str = "wrap") -> bool:
    if not path.is_file():
        print(f"FAIL {path}: file not found")
        return False
    kind, (ok, errors, warnings, im, nbytes) = _validate_file(path, template, asset_type)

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
        help="wrap (default), decal, plate, or auto by size and transparency; "
        "auto treats 512x512 as a wrap with --template",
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
