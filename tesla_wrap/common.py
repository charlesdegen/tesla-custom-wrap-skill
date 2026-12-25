"""Shared helpers for Tesla custom wrap tools.

Templates are always passed in by path, so the same code works for every
vehicle in https://github.com/teslamotors/custom-wraps.
"""

from __future__ import annotations

import io
import os
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image

REPO_URL = "https://github.com/teslamotors/custom-wraps.git"

# Folder slugs in teslamotors/custom-wraps -> human readable vehicle names.
MODELS: dict[str, str] = {
    "cybertruck": "Cybertruck",
    "model3": "Model 3 (2017-2023)",
    "model3-2024-base": "Model 3 (2024+) Standard & Premium",
    "model3-2024-performance": "Model 3 (2024+) Performance",
    "modely": "Model Y (2020-2024)",
    "modely-2025-base": "Model Y (2025+) Standard",
    "modely-2025-premium": "Model Y (2025+) Premium",
    "modely-2025-performance": "Model Y (2025+) Performance",
    "modely-l": "Model Y L",
    "models-2021": "Model S (2021+)",
    "models-2025-plaid": "Model S (2025+) Plaid",
    "modelx-2021": "Model X (2021+)",
}

# Tesla Paint Shop limits (from the official repository README).
MIN_SIDE = 512
MAX_SIDE = 1024
MAX_BYTES = 1024 * 1024  # 1 MB hard limit
SAFE_BYTES = 980_000  # stay safely under the limit
MAX_NAME_CHARS = 30
# Stem length that keeps "<stem>.png" within MAX_NAME_CHARS.
MAX_STEM_CHARS = MAX_NAME_CHARS - 4
NAME_RE = re.compile(r"^[A-Za-z0-9 _-]+$")

# Cybertruck examples ship both at the template's native 1024x768 and as
# 1024x1024 (the same layout stretched vertically), so both are accepted.
KNOWN_NONSQUARE = {(1024, 768)}

# Holiday / Paint Shop accessory defaults.
DECAL_SIZE = (512, 512)
PLATE_SIZES = {(420, 200), (400, 200), (420, 100)}
PLATE_MAX_BYTES = 500 * 1024


def die(message: str, code: int = 1) -> None:
    """Exit with a clean error message and no traceback."""
    raise SystemExit(message if code == 1 else code)


def parse_color(value: str) -> tuple[int, int, int]:
    """Parse '#rgb', '#rrggbb', 'rgb' or 'rrggbb' into an (r, g, b) tuple."""
    s = value.strip().lstrip("#")
    if len(s) == 3:
        s = "".join(c * 2 for c in s)
    if not re.fullmatch(r"[0-9a-fA-F]{6}", s):
        raise ValueError(f"invalid color {value!r}; use a hex color like '#000000'")
    return tuple(int(s[i : i + 2], 16) for i in (0, 2, 4))  # type: ignore[return-value]


def sanitize_stem(stem: str, max_len: int = MAX_NAME_CHARS) -> str:
    """Return a filename stem that satisfies Tesla's naming rule."""
    s = re.sub(r"[^A-Za-z0-9 _-]+", "_", stem)
    s = re.sub(r"_{2,}", "_", s).strip(" _-")
    s = s[:max_len].strip(" _-")
    return s or "wrap"


def filename_problems(path: str | os.PathLike) -> list[str]:
    """List Tesla filename-rule violations for a path (empty list == OK)."""
    name = Path(path).name
    stem, ext = os.path.splitext(name)
    problems = []
    if ext.lower() != ".png":
        problems.append(f"extension must be .png (got {ext or 'none'})")
    if not stem:
        problems.append("filename has no name before the extension")
    elif not NAME_RE.match(stem):
        bad = sorted({c for c in stem if not re.match(r"[A-Za-z0-9 _-]", c)})
        problems.append(
            "name may only use letters, digits, spaces, underscores and dashes; "
            "invalid character(s): " + " ".join(repr(c) for c in bad)
        )
    if len(stem) > MAX_NAME_CHARS:
        problems.append(f"name is {len(stem)} characters; maximum is {MAX_NAME_CHARS}")
    elif len(name) > MAX_NAME_CHARS:
        problems.append(f"filename including '.png' is {len(name)} characters; maximum is {MAX_NAME_CHARS}")
    return problems


def warn_filename(path: str | os.PathLike) -> list[str]:
    """Print a unified filename warning. Returns the problem list."""
    problems = filename_problems(path)
    if problems:
        print(
            "WARNING: output filename breaks Tesla's rules: " + "; ".join(problems),
            file=sys.stderr,
        )
    return problems


def resolve_output_path(path: str | os.PathLike, sanitize: bool = False) -> Path:
    """Optionally rewrite a wrap filename so it satisfies Tesla's naming rule.

    The 30-character limit applies to the full filename, including '.png', so a
    sanitized stem is at most 26 characters.
    """
    path = Path(path)
    problems = filename_problems(path)
    if not problems:
        return path
    if not sanitize:
        warn_filename(path)
        print("  Re-run with --sanitize-filename or rename the file.", file=sys.stderr)
        return path
    stem = sanitize_stem(path.stem, max_len=MAX_STEM_CHARS)
    new = path.with_name(stem + ".png")
    print(f"Sanitized filename: {path.name} -> {new.name}", file=sys.stderr)
    return new


def require_file(path: str | os.PathLike, label: str = "file") -> Path:
    """Return Path if it exists; otherwise raise a clean SystemExit."""
    p = Path(path)
    if not p.is_file():
        raise SystemExit(f"{label} not found: {p}")
    return p


def load_template(template_path: str | os.PathLike) -> tuple[Image.Image, np.ndarray]:
    """Open a template and return (RGBA image, alpha array uint8 HxW)."""
    path = Path(template_path)
    if not path.is_file():
        raise SystemExit(f"template not found: {path}")
    try:
        im = Image.open(path)
        im.load()
    except Exception as exc:  # noqa: BLE001
        raise SystemExit(f"cannot read template {path}: {exc}") from exc
    rgba = im.convert("RGBA")
    alpha = np.array(rgba)[..., 3]
    if im.mode not in ("RGBA", "LA", "PA") and "transparency" not in im.info:
        # Some exports store the mask as grayscale luminance instead of alpha.
        alpha = np.array(im.convert("L"))
        rgba.putalpha(Image.fromarray(alpha))
    return rgba, alpha


def output_size_for(template_size: tuple[int, int], size: int | None) -> tuple[int, int]:
    """Pick the output canvas size.

    `size` is the length of the longer side (512..1024). `None` keeps the
    template's native size. The template aspect ratio is preserved, so the
    Cybertruck 1024x768 template stays 4:3.
    """
    tw, th = template_size
    if size is None:
        return tw, th
    if not (MIN_SIDE <= size <= MAX_SIDE):
        raise ValueError(f"--size must be between {MIN_SIDE} and {MAX_SIDE} (got {size})")
    if tw >= th:
        w, h = size, int(round(size * th / tw))
    else:
        h, w = size, int(round(size * tw / th))
    if min(w, h) < MIN_SIDE:
        raise ValueError(
            f"--size {size} would make the shorter side {min(w, h)} px, below Tesla's "
            f"{MIN_SIDE} px minimum for this template's aspect ratio"
        )
    return w, h


def template_alpha_for(alpha: np.ndarray, size: tuple[int, int]) -> np.ndarray:
    """Resize a template alpha mask to (width, height) if needed."""
    h, w = alpha.shape
    if (w, h) == tuple(size):
        return alpha
    return np.array(Image.fromarray(alpha).resize((int(size[0]), int(size[1])), Image.Resampling.LANCZOS))


def apply_template_mask(rgb: np.ndarray, alpha: np.ndarray) -> Image.Image:
    """Combine an RGB array with the template alpha; zero RGB where alpha == 0."""
    rgb = np.clip(rgb, 0, 255).astype(np.uint8).copy()
    rgb[alpha == 0] = 0
    return Image.fromarray(np.dstack([rgb, alpha.astype(np.uint8)]), "RGBA")


def _png_bytes(im: Image.Image) -> bytes:
    buf = io.BytesIO()
    im.save(buf, format="PNG", optimize=True)
    return buf.getvalue()


def encode_png_under_limit(im: Image.Image, limit: int = SAFE_BYTES) -> tuple[bytes, str]:
    """Encode an RGBA image as PNG, quantizing if needed to stay <= limit.

    Returns (png_bytes, description). Alpha is preserved exactly: colors are
    quantized on the RGB channels only and the original alpha is re-attached.
    """
    im = im.convert("RGBA")
    data = _png_bytes(im)
    if len(data) <= limit:
        return data, "rgba"

    alpha = np.array(im.getchannel("A"))
    rgb = im.convert("RGB")
    best: bytes | None = None
    best_desc = ""
    for colors in (256, 192, 128, 96, 64, 48, 32, 16):
        q = rgb.quantize(colors=colors, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG)
        palette = q.getpalette() or []
        pal = np.array(palette[: colors * 3], dtype=np.uint8).reshape(-1, 3)
        rgba = np.dstack([pal[np.array(q)], alpha]).astype(np.uint8)
        cand = Image.fromarray(rgba, "RGBA")
        options = [cand]
        # Palette encoding with tRNS is usually smaller; keep it only if alpha survives.
        options.append(cand.quantize(colors=256, method=Image.Quantize.FASTOCTREE))
        for opt in options:
            c = _png_bytes(opt)
            chk = np.array(Image.open(io.BytesIO(c)).convert("RGBA"))[..., 3]
            if not np.array_equal(chk, alpha):
                continue
            if best is None or len(c) < len(best):
                best, best_desc = c, f"quantized-{colors}"
            if len(c) <= limit:
                return c, f"quantized-{colors}"
    if best is None:
        raise RuntimeError("could not encode PNG while preserving alpha")
    if len(best) > MAX_BYTES:
        raise RuntimeError(
            f"could not compress below 1 MB (smallest was {len(best)} bytes); "
            "try a smaller --size or a simpler image"
        )
    return best, best_desc


def save_png_under_limit(
    im: Image.Image, path: str | os.PathLike, limit: int = SAFE_BYTES
) -> tuple[int, str]:
    """Write `im` to `path` as a PNG no larger than `limit` when possible."""
    data, desc = encode_png_under_limit(im, limit)
    path = Path(path)
    if str(path.parent) not in ("", "."):
        path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return len(data), desc


def asset_root() -> Path:
    """Locate the repository assets directory from source or an installed layout."""
    here = Path(__file__).resolve().parent
    candidates = [
        here / "assets",
        here.parent / "assets",
    ]
    for c in candidates:
        if (c / "preview3d.html").is_file():
            return c
    return here.parent / "assets"
