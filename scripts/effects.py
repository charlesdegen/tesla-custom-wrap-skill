#!/usr/bin/env python3
"""Baked material and depth illusions for Tesla Paint Shop wraps.

Paint Shop shows a wrap with a flat shader, so metallic, iridescent, carbon
and satin looks have to be painted into the PNG itself. Each function takes a
float RGB image (H, W, 3) with values in 0..255 and returns a new image of the
same shape. The template mask is applied later, when the wrap is saved.

    from effects import apply_finish
    rgb = apply_finish(rgb, "metallic", strength=0.6)

Finishes:
  metallic    soft directional specular bands plus subtle micro-flake noise
  iridescent  multi-stop directional color shift (alias: chameleon)
  carbon      crisp 2x2 twill carbon-fiber weave micro-shading
  satin       subtle soft directional sheen
"""
from __future__ import annotations

import numpy as np
from scipy import ndimage as ndi

FINISHES = ("none", "metallic", "iridescent", "chameleon", "carbon", "satin")


def _coords(shape: tuple[int, int]) -> tuple[np.ndarray, np.ndarray]:
    h, w = shape
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    return xx / max(w - 1, 1), yy / max(h - 1, 1)


def _direction(shape: tuple[int, int], angle_deg: float) -> np.ndarray:
    """0..1 coordinate along a direction, normalized over the image."""
    x, y = _coords(shape)
    a = np.deg2rad(angle_deg)
    t = x * np.cos(a) + y * np.sin(a)
    return (t - t.min()) / max(float(t.max() - t.min()), 1e-6)


def _luma(rgb: np.ndarray) -> np.ndarray:
    return rgb[..., 0] * 0.299 + rgb[..., 1] * 0.587 + rgb[..., 2] * 0.114


def _check_strength(strength: float) -> float:
    s = float(strength)
    if not (0.0 <= s <= 1.0):
        raise ValueError(f"finish strength must be between 0.0 and 1.0 (got {strength})")
    return s


def _blend(base: np.ndarray, fx: np.ndarray, strength: float) -> np.ndarray:
    return np.clip(base * (1 - strength) + fx * strength, 0, 255)


def metallic(rgb: np.ndarray, strength: float = 0.6, angle: float = 115.0,
             bands: int = 3, seed: int = 11) -> np.ndarray:
    """Clearcoat metallic look: broad specular bands and fine flake sparkle."""
    strength = _check_strength(strength)
    base = np.asarray(rgb, np.float32)[..., :3]
    t = _direction(base.shape[:2], angle)
    # Broad highlight bands with soft shoulders.
    wave = 0.5 + 0.5 * np.cos(2 * np.pi * bands * t + 0.6)
    highlight = wave ** 3
    shade = 0.5 + 0.5 * np.cos(2 * np.pi * bands * t + 0.6 + np.pi)
    # Micro flakes: fine noise, slightly stretched along the highlight direction.
    rng = np.random.default_rng(seed)
    flake = rng.standard_normal(base.shape[:2]).astype(np.float32)
    flake = ndi.gaussian_filter(flake, (0.6, 0.9))
    flake = flake / (flake.std() + 1e-6)
    sparkle = np.clip(flake - 1.2, 0, None)

    lum = _luma(base) / 255.0
    fx = base * (1.0 + 0.55 * highlight[..., None] - 0.28 * shade[..., None])
    # Flakes catch the light more inside the highlight bands.
    fx = fx + (sparkle * (18 + 40 * highlight))[..., None] * (0.35 + 0.65 * lum[..., None])
    fx = fx + (highlight * 22)[..., None]
    return _blend(base, np.clip(fx, 0, 255), strength)


IRIDESCENT_STOPS = (
    (0.00, (40, 210, 190)),
    (0.22, (60, 110, 235)),
    (0.45, (150, 70, 220)),
    (0.68, (235, 80, 160)),
    (0.85, (245, 170, 70)),
    (1.00, (40, 210, 190)),
)


def _gradient(t: np.ndarray, stops=IRIDESCENT_STOPS) -> np.ndarray:
    pos = np.array([p for p, _ in stops], np.float32)
    cols = np.array([c for _, c in stops], np.float32)
    out = np.empty(t.shape + (3,), np.float32)
    for c in range(3):
        out[..., c] = np.interp(t, pos, cols[:, c])
    return out


def iridescent(rgb: np.ndarray, strength: float = 0.6, angle: float = 35.0,
               cycles: float = 1.0, seed: int = 5) -> np.ndarray:
    """Chameleon color shift blended smoothly across the panels.

    The shift follows the base luminance, so details in the artwork stay
    visible, and a gentle warp keeps the bands from looking like flat stripes.
    """
    strength = _check_strength(strength)
    base = np.asarray(rgb, np.float32)[..., :3]
    t = _direction(base.shape[:2], angle)
    rng = np.random.default_rng(seed)
    warp = ndi.gaussian_filter(rng.standard_normal(base.shape[:2]), 90, mode="reflect")
    warp = warp / (warp.std() + 1e-6)
    t = np.mod(t * cycles + 0.06 * warp, 1.0)
    shift = _gradient(t)

    lum = _luma(base)[..., None] / 255.0
    # Modulate the shift by luminance: dark areas keep deep color, light areas glow.
    tinted = shift * (0.35 + 0.75 * lum)
    # Soft-light style blend keeps texture while moving the hue.
    soft = np.where(
        shift < 128,
        base - (255 - 2 * shift) * base * (255 - base) / (255 * 255) * 255 / 255,
        base + (2 * shift - 255) * (np.sqrt(np.clip(base, 0, 255) / 255) * 255 - base) / 255,
    )
    fx = 0.45 * tinted + 0.55 * soft
    return _blend(base, np.clip(fx, 0, 255), strength)


def carbon(rgb: np.ndarray, strength: float = 0.6, cell: int = 6) -> np.ndarray:
    """2x2 twill carbon-fiber weave as a micro-shading overlay.

    cell is the width in pixels of one tow (fiber bundle).
    """
    strength = _check_strength(strength)
    base = np.asarray(rgb, np.float32)[..., :3]
    h, w = base.shape[:2]
    cell = max(2, int(cell))
    yy, xx = np.mgrid[0:h, 0:w]
    cx, cy = xx // cell, yy // cell
    fx_in = (xx % cell) / cell  # position within tow, 0..1
    fy_in = (yy % cell) / cell

    # 2x2 twill: horizontal tow on top when (cx - cy) mod 4 is 0 or 1.
    horiz_on_top = ((cx - cy) % 4) < 2
    # Rounded fiber shading across each tow, plus fine strand lines.
    shade_h = np.sin(np.pi * fy_in) ** 0.6
    shade_v = np.sin(np.pi * fx_in) ** 0.6
    strands_h = 0.5 + 0.5 * np.cos(2 * np.pi * fx_in * 3)
    strands_v = 0.5 + 0.5 * np.cos(2 * np.pi * fy_in * 3)
    top = np.where(horiz_on_top, shade_h, shade_v)
    strands = np.where(horiz_on_top, strands_h, strands_v)
    weave = 0.55 + 0.45 * top
    weave = weave * (0.92 + 0.08 * strands)
    # Thin dark gaps between tows.
    gap_h = (fy_in < 0.08) | (fy_in > 0.92)
    gap_v = (fx_in < 0.08) | (fx_in > 0.92)
    weave = np.where(gap_h | gap_v, weave * 0.72, weave)
    # Slight diagonal sheen across the weave.
    sheen = 0.5 + 0.5 * np.cos(2 * np.pi * _direction((h, w), 120.0) * 2)
    weave = weave * (0.9 + 0.2 * sheen)

    weave = weave / weave.mean()
    fx = base * weave[..., None]
    # Carbon is dark: pull the result toward a charcoal tone while keeping hue.
    gray = _luma(fx)[..., None]
    fx = 0.75 * fx + 0.25 * gray
    fx = fx * 0.85 + 6
    return _blend(base, np.clip(fx, 0, 255), strength)


def satin(rgb: np.ndarray, strength: float = 0.6, angle: float = 100.0) -> np.ndarray:
    """Subtle soft directional sheen, like satin or matte-metallic paint."""
    strength = _check_strength(strength)
    base = np.asarray(rgb, np.float32)[..., :3]
    t = _direction(base.shape[:2], angle)
    sheen = np.exp(-((t - 0.38) ** 2) / (2 * 0.16 ** 2))
    falloff = 0.5 + 0.5 * np.cos(np.pi * (t - 0.38))
    fx = base * (0.92 + 0.10 * falloff)[..., None] + (sheen * 26)[..., None]
    # Slightly reduce contrast for the soft satin feel.
    gray = _luma(fx)[..., None]
    fx = 0.9 * fx + 0.1 * gray
    return _blend(base, np.clip(fx, 0, 255), strength)


def apply_finish(rgb: np.ndarray, finish: str = "none", strength: float = 0.6, **kw) -> np.ndarray:
    """Apply a named finish. finish is one of FINISHES; 'none' returns a copy."""
    name = (finish or "none").lower()
    if name == "none":
        return np.asarray(rgb, np.float32)[..., :3].copy()
    if name in ("iridescent", "chameleon"):
        return iridescent(rgb, strength, **kw)
    if name == "metallic":
        return metallic(rgb, strength, **kw)
    if name == "carbon":
        return carbon(rgb, strength, **kw)
    if name == "satin":
        return satin(rgb, strength, **kw)
    raise ValueError(f"unknown finish {finish!r}; choose one of {', '.join(FINISHES)}")
