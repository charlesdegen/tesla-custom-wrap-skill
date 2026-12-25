"""Shared synthetic fixtures. All assets are generated offline with fixed seeds."""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pytest
from PIL import Image, ImageDraw


def write_square_template(path: Path, size: int = 512, painted_roof: bool = False) -> Path:
    """Square UV-like mask with front, hood, sides, rear, and optional roof."""
    im = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    s = size / 512

    def box(x0, y0, x1, y1):
        d.rectangle([x0 * s, y0 * s, x1 * s, y1 * s], fill=(255, 255, 255, 255))

    box(120, 8, 391, 70)  # front
    box(180, 80, 331, 200)  # hood
    box(20, 170, 145, 410)  # left
    box(366, 170, 491, 410)  # right (mirror of the left island)
    box(150, 430, 361, 504)  # rear
    if painted_roof:
        box(190, 210, 321, 360)
    path.parent.mkdir(parents=True, exist_ok=True)
    im.save(path)
    return path


def write_cybertruck_template(path: Path) -> Path:
    im = Image.new("RGBA", (1024, 768), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rectangle([20, 200, 110, 560], fill=(255, 255, 255, 255))  # front
    d.rectangle([120, 230, 290, 540], fill=(255, 255, 255, 255))  # hood
    d.rectangle([910, 200, 1010, 560], fill=(255, 255, 255, 255))  # rear
    d.rectangle([90, 500, 960, 750], fill=(255, 255, 255, 255))  # left
    d.rectangle([90, 16, 960, 270], fill=(255, 255, 255, 255))  # right
    path.parent.mkdir(parents=True, exist_ok=True)
    im.save(path)
    return path


def write_masked_wrap(path: Path, template: Path, color=(40, 90, 160, 255)) -> Path:
    tpl = Image.open(template).convert("RGBA")
    arr = np.array(tpl)
    rgb = np.zeros_like(arr)
    rgb[..., 0] = color[0]
    rgb[..., 1] = color[1]
    rgb[..., 2] = color[2]
    rgb[..., 3] = arr[..., 3]
    rgb[arr[..., 3] == 0, :3] = 0
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(rgb, "RGBA").save(path)
    return path


@pytest.fixture
def square_template(tmp_path: Path) -> Path:
    return write_square_template(tmp_path / "template.png")


@pytest.fixture
def cyber_template(tmp_path: Path) -> Path:
    return write_cybertruck_template(tmp_path / "cybertruck" / "template.png")
