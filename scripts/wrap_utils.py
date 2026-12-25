#!/usr/bin/env python3
"""Utilities for drawing procedural Tesla Paint Shop wraps.

Typical use from a design script placed next to this file (or with this
directory on sys.path)::

    from wrap_utils import WrapTemplate, Layer, over, smooth01, noise, save_wrap
    import numpy as np

    tpl = WrapTemplate("templates/modely-2025-premium/template.png")
    base = np.zeros((tpl.height, tpl.width, 3), np.float32)
    base[...] = (18, 18, 20)                       # dark base coat

    lines = Layer(tpl)
    lines.line([(100, 200), (400, 200)], (80, 200, 255), w=2, a=180)
    base = over(base, lines.arr())

    base = tpl.mirror_left(base)                   # optional symmetry
    save_wrap(base, tpl, "output/My_Wrap.png")

Coordinates are pixels of the template at its native size (usually 1024x1024).
Colors are (r, g, b) tuples with 0-255 components. Base images are float32
arrays of shape (height, width, 3).
"""
from __future__ import annotations

import os
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy import ndimage as ndi

from effects import (  # noqa: E402  (re-exported for design scripts)
    FINISHES,
    apply_finish,
    carbon,
    iridescent,
    metallic,
    satin,
)
from wrap_common import (
    apply_template_mask,
    filename_problems,
    load_template,
    sanitize_stem,
    save_png_under_limit,
)

__all__ = [
    "WrapTemplate",
    "Layer",
    "over",
    "smooth01",
    "noise",
    "mirror_left",
    "save_wrap",
    "find_font",
    "FINISHES",
    "apply_finish",
    "carbon",
    "iridescent",
    "metallic",
    "satin",
]


class WrapTemplate:
    """A vehicle template: its alpha mask, paintable area and UV islands."""

    def __init__(self, template_path: str | os.PathLike, supersample: int = 2):
        self.path = Path(template_path)
        self.image, self.alpha = load_template(self.path)
        self.height, self.width = self.alpha.shape
        self.supersample = max(1, int(supersample))
        # Pixels that are mostly inside the paintable UV area.
        self.mask = self.alpha > 128
        # Label connected UV islands (8-connectivity) so designs can target panels.
        self.labels, self.island_count = ndi.label(
            self.mask, structure=np.ones((3, 3), dtype=int)
        )
        self.yy, self.xx = np.mgrid[0:self.height, 0:self.width].astype(np.float32)

    @property
    def size(self) -> tuple[int, int]:
        return self.width, self.height

    def island_bbox(self, label: int) -> tuple[int, int, int, int]:
        """Bounding box (x0, y0, x1, y1) of one labeled island."""
        ys, xs = np.where(self.labels == label)
        if len(xs) == 0:
            raise ValueError(f"no island with label {label}")
        return int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())

    def islands_by_area(self) -> list[int]:
        """Island labels sorted from largest to smallest."""
        counts = np.bincount(self.labels.ravel())
        counts[0] = 0
        return [int(i) for i in np.argsort(counts)[::-1] if counts[i] > 0]

    def mirror_left(self, base: np.ndarray) -> np.ndarray:
        """Copy the left half onto the right half, mirrored about the vertical center."""
        return mirror_left(base)

    def blank(self, color=(0, 0, 0)) -> np.ndarray:
        """A float32 RGB canvas filled with color."""
        base = np.zeros((self.height, self.width, 3), np.float32)
        base[...] = color
        return base


def smooth01(x: np.ndarray, a: float, b: float) -> np.ndarray:
    """Smoothstep ramp: 0 where x <= a, 1 where x >= b, smooth in between."""
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def noise(seed: int, sigma: float, shape: tuple[int, int] = (1024, 1024)) -> np.ndarray:
    """Smooth, tileable random noise normalized to zero mean and unit std.

    Larger sigma gives broader, softer blobs. Useful for camouflage,
    clouds, weathering and organic masks.
    """
    rng = np.random.default_rng(seed)
    n = ndi.gaussian_filter(rng.standard_normal(shape), sigma, mode="wrap")
    std = n.std()
    return (n - n.mean()) / (std if std > 0 else 1.0)


def over(base: np.ndarray, layer_arr: np.ndarray, fade: np.ndarray | None = None) -> np.ndarray:
    """Alpha-composite an RGBA float layer (from Layer.arr) over a float RGB base.

    fade is an optional HxW multiplier in 0..1 applied to the layer alpha.
    """
    a = layer_arr[..., 3:4] / 255.0
    if fade is not None:
        a = a * fade[..., None]
    return base * (1 - a) + layer_arr[..., :3] * a


def mirror_left(base: np.ndarray) -> np.ndarray:
    """Return a copy of base with the left half mirrored onto the right half."""
    w = base.shape[1]
    out = base.copy()
    start = w // 2
    # Column x on the right maps to column (w - 1 - x) on the left.
    src = (w - 1) - np.arange(start, w)
    out[:, start:] = base[:, src]
    return out


def find_font(size: int, mono: bool = False, bold: bool = False):
    """Load a common sans/mono font, falling back to Pillow's default font."""
    names = []
    if mono:
        names += [
            f"DejaVuSansMono{'-Bold' if bold else ''}.ttf",
            f"LiberationMono-{'Bold' if bold else 'Regular'}.ttf",
        ]
    names += [
        f"DejaVuSans{'-Bold' if bold else ''}.ttf",
        f"LiberationSans-{'Bold' if bold else 'Regular'}.ttf",
        "Arial.ttf",
    ]
    dirs = [
        "/usr/share/fonts/truetype/dejavu",
        "/usr/share/fonts/truetype/liberation",
        "/usr/share/fonts/truetype",
        "/Library/Fonts",
        "/System/Library/Fonts",
        "/System/Library/Fonts/Supplemental",
        "C:/Windows/Fonts",
    ]
    for d in dirs:
        for n in names:
            p = Path(d) / n
            if p.is_file():
                return ImageFont.truetype(str(p), size)
    try:
        return ImageFont.load_default(size=size)
    except TypeError:
        return ImageFont.load_default()


class Layer:
    """Vector overlay drawn at supersampled resolution, composited at 1x.

    All coordinates and widths are in template pixels. arr() returns a
    float32 RGBA array ready for over().
    """

    def __init__(self, template, supersample: int | None = None):
        if isinstance(template, WrapTemplate):
            self.width, self.height = template.width, template.height
            self.s = supersample or template.supersample
        else:
            self.width, self.height = template
            self.s = supersample or 2
        self.im = Image.new("RGBA", (self.width * self.s, self.height * self.s), (0, 0, 0, 0))
        self.d = ImageDraw.Draw(self.im)

    def _w(self, w: float) -> int:
        return max(1, int(round(w * self.s)))

    def line(self, pts, col, w: float = 1.5, a: int = 255) -> None:
        p = [(x * self.s, y * self.s) for x, y in pts]
        self.d.line(p, fill=tuple(col) + (int(a),), width=self._w(w), joint="curve")

    def polygon(self, pts, col, a: int = 255, outline=None, w: float = 1.5) -> None:
        p = [(x * self.s, y * self.s) for x, y in pts]
        self.d.polygon(p, fill=tuple(col) + (int(a),),
                       outline=(tuple(outline) + (int(a),)) if outline else None,
                       width=self._w(w))

    def circle(self, c, r: float, col, w: float = 1.5, a: int = 255, fill: bool = False) -> None:
        x, y = c
        bb = [(x - r) * self.s, (y - r) * self.s, (x + r) * self.s, (y + r) * self.s]
        if fill:
            self.d.ellipse(bb, fill=tuple(col) + (int(a),))
        else:
            self.d.ellipse(bb, outline=tuple(col) + (int(a),), width=self._w(w))

    def arc(self, c, r: float, a0: float, a1: float, col, w: float = 1.5, a: int = 255) -> None:
        x, y = c
        bb = [(x - r) * self.s, (y - r) * self.s, (x + r) * self.s, (y + r) * self.s]
        self.d.arc(bb, a0, a1, fill=tuple(col) + (int(a),), width=self._w(w))

    def rect(self, box, col, a: int = 255, outline=None, w: float = 1.5) -> None:
        x0, y0, x1, y1 = box
        bb = [x0 * self.s, y0 * self.s, x1 * self.s, y1 * self.s]
        self.d.rectangle(bb, fill=tuple(col) + (int(a),) if col else None,
                         outline=(tuple(outline) + (int(a),)) if outline else None,
                         width=self._w(w))

    def text(self, xy, t: str, font, col, a: int = 255, rot: float = 0, anchor: str = "mm") -> None:
        """Draw text centered on xy (font sizes should already include supersampling)."""
        sw, sh = self.width * self.s, self.height * self.s
        scratch = Image.new("RGBA", (sw, sh), (0, 0, 0, 0))
        dd = ImageDraw.Draw(scratch)
        dd.text((sw / 2, sh / 2), t, font=font, fill=tuple(col) + (int(a),), anchor="mm")
        if rot:
            scratch = scratch.rotate(rot, resample=Image.Resampling.BICUBIC)
        self.im.alpha_composite(
            scratch,
            (int(round(xy[0] * self.s - scratch.width / 2)),
             int(round(xy[1] * self.s - scratch.height / 2))),
        )

    def arr(self) -> np.ndarray:
        im = self.im.resize((self.width, self.height), Image.Resampling.LANCZOS)
        return np.array(im).astype(np.float32)


def save_wrap(
    rgb: np.ndarray,
    template,
    output_path: str | os.PathLike,
    sanitize_filename: bool = False,
) -> Path:
    """Apply the template alpha mask, save an optimized PNG under 1 MB.

    rgb may be float or uint8, shape (H, W, 3). template is a WrapTemplate or a
    path to template.png. If the image size differs from the template, the
    template mask is resized to match.
    """
    tpl = template if isinstance(template, WrapTemplate) else WrapTemplate(template)
    rgb = np.asarray(rgb)
    if rgb.ndim != 3 or rgb.shape[2] < 3:
        raise ValueError("rgb must have shape (height, width, 3)")
    rgb = rgb[..., :3]
    h, w = rgb.shape[:2]
    alpha = tpl.alpha
    if (w, h) != (tpl.width, tpl.height):
        alpha = np.array(Image.fromarray(alpha).resize((w, h), Image.Resampling.LANCZOS))
    out = apply_template_mask(rgb, alpha)

    path = Path(output_path)
    problems = filename_problems(path)
    if problems:
        if sanitize_filename:
            path = path.with_name(sanitize_stem(path.stem, max_len=26) + ".png")
        else:
            print("WARNING: output filename breaks Tesla's rules: " + "; ".join(problems))
    nbytes, desc = save_png_under_limit(out, path)
    print(f"Wrote {path} ({w}x{h}, {nbytes} bytes, {desc})")
    return path
