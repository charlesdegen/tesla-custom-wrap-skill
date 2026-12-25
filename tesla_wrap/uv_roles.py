"""Estimate broad regions for inspecting flat masks.

These legacy helpers do not drive the 3D viewer, which uses the mesh UVs.

Official templates share a stable layout language:
- square maps: front and hood at the top, sides on the left and right,
  trunk / rear bumper at the bottom, glass roof in the transparent center;
- Cybertruck: 1024x768 landscape map with the front on the left, tailgate
  on the right, and the two sides along the top and bottom edges.

Roles are resolved from paintable-pixel occupancy inside those windows, not
from island centroids, so merged islands and glass roofs do not collapse
onto a transparent middle rectangle.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np

from tesla_wrap.common import MODELS

PANEL_ROLES = ("hood", "roof", "left", "right", "front", "rear")

# Normalized (x0, y0, x1, y1) search windows.
SQUARE_WINDOWS: dict[str, tuple[float, float, float, float]] = {
    "front": (0.22, 0.00, 0.78, 0.15),
    "hood": (0.34, 0.14, 0.66, 0.40),
    "roof": (0.36, 0.38, 0.64, 0.72),
    "rear": (0.28, 0.84, 0.72, 1.00),
    "left": (0.02, 0.32, 0.30, 0.82),
    "right": (0.70, 0.32, 0.98, 0.82),
}

CYBERTRUCK_WINDOWS: dict[str, tuple[float, float, float, float]] = {
    "front": (0.00, 0.24, 0.12, 0.76),
    "hood": (0.10, 0.28, 0.30, 0.72),
    "roof": (0.32, 0.30, 0.78, 0.70),
    "rear": (0.88, 0.24, 1.00, 0.76),
    "left": (0.08, 0.62, 0.95, 1.00),
    "right": (0.08, 0.00, 0.95, 0.38),
}

# Occupancy below this means the window is glass / unpainted, not a wrap panel.
PAINTABLE_MIN = 0.28

SHELL_FOR_SLUG: dict[str, str] = {
    "cybertruck": "cybertruck",
    "model3": "sedan",
    "model3-2024-base": "sedan",
    "model3-2024-performance": "sedan",
    "modely": "suv",
    "modely-2025-base": "suv",
    "modely-2025-premium": "suv",
    "modely-2025-performance": "suv",
    "modely-l": "suv",
    "models-2021": "models",
    "models-2025-plaid": "models",
    "modelx-2021": "modelx",
}


def infer_model_slug(
    template_path: str | Path | None = None,
    size: tuple[int, int] | None = None,
    model: str | None = None,
) -> str | None:
    """Best-effort model slug from an explicit flag, path, or canvas size."""
    if model:
        slug = model.strip().lower().replace("_", "-").replace(" ", "-")
        if slug in MODELS:
            return slug
        matches = [m for m in MODELS if slug in m]
        if len(matches) == 1:
            return matches[0]
    if template_path is not None:
        path = Path(template_path)
        for part in (path.parent.name, path.stem):
            key = part.strip().lower().replace("_", "-")
            if key in MODELS:
                return key
    if size is not None:
        w, h = size
        if (w, h) == (1024, 768) or (h > 0 and abs((w / h) - (4 / 3)) < 0.02 and w != h):
            return "cybertruck"
    return None


def infer_shell(slug: str | None, size: tuple[int, int] | None = None) -> str:
    if slug and slug in SHELL_FOR_SLUG:
        return SHELL_FOR_SLUG[slug]
    if size is not None and size[0] != size[1]:
        return "cybertruck"
    return "sedan"


def windows_for(slug: str | None, size: tuple[int, int]) -> dict[str, tuple[float, float, float, float]]:
    if slug == "cybertruck" or (size[0] != size[1] and abs(size[0] / max(size[1], 1) - 4 / 3) < 0.05):
        return CYBERTRUCK_WINDOWS
    return SQUARE_WINDOWS


def _window_pixels(
    mask: np.ndarray, window: tuple[float, float, float, float]
) -> tuple[float, list[int] | None]:
    h, w = mask.shape
    x0, y0, x1, y1 = window
    xa, ya = int(x0 * w), int(y0 * h)
    xb, yb = max(xa + 1, int(x1 * w)), max(ya + 1, int(y1 * h))
    xa, ya = max(0, xa), max(0, ya)
    xb, yb = min(w, xb), min(h, yb)
    sub = mask[ya:yb, xa:xb]
    if sub.size == 0:
        return 0.0, None
    occ = float(sub.mean())
    if not sub.any():
        return occ, None
    # Trim sparse fragments of neighboring islands from the 3D projection.
    # Retain the full occupied extent for narrow or unusual panels.
    xs = np.flatnonzero(sub.mean(axis=0) >= 0.32)
    ys = np.flatnonzero(sub.mean(axis=1) >= 0.32)
    if not xs.size or not ys.size or not sub[ys[0] : ys[-1] + 1, xs[0] : xs[-1] + 1].any():
        ys, xs = np.nonzero(sub)
    bbox = [int(xs.min() + xa), int(ys.min() + ya), int(xs.max() + xa + 1), int(ys.max() + ya + 1)]
    return occ, bbox


def assign_panel_roles(
    alpha: np.ndarray,
    *,
    template_path: str | Path | None = None,
    model: str | None = None,
) -> dict:
    """Return role -> bbox mapping plus shell / glass-roof metadata.

    Each bbox is [x0, y0, x1, y1] in template pixels and is guaranteed to
    cover paintable pixels when the role is present. Glass roofs return
    role bbox None and roof_glass True.
    """
    mask = np.asarray(alpha) > 128
    h, w = mask.shape
    size = (w, h)
    slug = infer_model_slug(template_path, size, model)
    windows = windows_for(slug, size)
    roles: dict[str, list[int] | None] = {}
    occupancy: dict[str, float] = {}
    for role in PANEL_ROLES:
        occ, bbox = _window_pixels(mask, windows[role])
        occupancy[role] = occ
        if role == "roof" and occ < PAINTABLE_MIN:
            roles[role] = None
        elif bbox is None or occ < 0.08:
            roles[role] = None
        else:
            roles[role] = bbox
    roof_glass = roles.get("roof") is None
    return {
        "model": slug,
        "shell": infer_shell(slug, size),
        "roles": roles,
        "occupancy": occupancy,
        "roof_glass": roof_glass,
        "layout": "cybertruck" if windows is CYBERTRUCK_WINDOWS else "square",
    }


def island_records(labels: np.ndarray, islands_by_area: list[int], min_area: int = 80) -> list[dict]:
    """Compact island metadata for the preview page (id, area, bbox)."""
    rows = []
    for rank, lab in enumerate(islands_by_area):
        sel = labels == lab
        area = int(sel.sum())
        if area < min_area:
            continue
        ys, xs = np.nonzero(sel)
        rows.append(
            {
                "id": f"island_{rank}",
                "area": area,
                "bbox": [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1],
            }
        )
    return rows
