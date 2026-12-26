"""After tesla-wrap fetch, run pytest -s tests/mesh_alignment.py for all 12 GLBs."""

import json
import os
import struct
from pathlib import Path

import numpy as np
import pytest
from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_cdt
from scipy.spatial.transform import Rotation
from tesla_wrap.common import MODELS
from tesla_wrap.vehicles import download_mesh, verify_mesh

# Interior landmarks picked on the Tesla templates, in 1024-unit nose-up space.
# Front bumper row, rear body row, left door column, rear door row.
PROBES = {
    "cybertruck": (55, 970, 113, 555),
    "model3": (113, 942, 146, 690),
    "model3-2024-base": (80, 916, 158, 640),
    "model3-2024-performance": (70, 916, 158, 640),
    "models-2021": (94, 968, 180, 556),
    "models-2025-plaid": (62, 968, 180, 556),
    "modelx-2021": (60, 990, 241, 600),
    "modely": (80, 968, 120, 640),
    "modely-2025-base": (60, 980, 225, 630),
    "modely-2025-performance": (65, 980, 165, 660),
    "modely-2025-premium": (65, 980, 165, 660),
    "modely-l": (75, 955, 110, 604),
}


def _triangles(data):
    """Read the pinned GLBs independently of Three.js, including interleaved vertex data."""
    magic, version, size, length, kind = struct.unpack_from("<4sIII4s", data)
    assert (magic, version, size, kind) == (b"glTF", 2, len(data), b"JSON")
    doc = json.loads(data[20 : 20 + length])
    assert data[24 + length : 28 + length] == b"BIN\0"

    def read(index):
        accessor = doc["accessors"][index]
        view = doc["bufferViews"][accessor["bufferView"]]
        width = {"SCALAR": 1, "VEC2": 2, "VEC3": 3}[accessor["type"]]
        dtype = np.dtype({5121: "u1", 5123: "<u2", 5125: "<u4", 5126: "<f4"}[accessor["componentType"]])
        stride = view.get("byteStride", width * dtype.itemsize)
        offset = 28 + length + view.get("byteOffset", 0) + accessor.get("byteOffset", 0)
        return np.ndarray((accessor["count"], width), dtype, data, offset, (stride, dtype.itemsize))

    def visit(index, parent):
        node = doc["nodes"][index]
        local = np.eye(4)
        assert "matrix" not in node  # These GLBs all use translation, quaternion and scale.
        rotation = Rotation.from_quat(node.get("rotation", [0, 0, 0, 1]))
        local[:3, :3] = rotation.as_matrix() * node.get("scale", 1)
        local[:3, 3] = node.get("translation", 0)
        world = parent @ local
        for child in node.get("children", []):
            yield from visit(child, world)
        if "mesh" not in node:
            return
        for primitive in doc["meshes"][node["mesh"]]["primitives"]:
            if doc["materials"][primitive["material"]].get("name") != "Tesla_Wrap":
                continue
            assert primitive.get("mode", 4) == 4  # TRIANGLES
            attrs = primitive["attributes"]
            positions = read(attrs["POSITION"]) @ world[:3, :3].T + world[:3, 3]
            vertices = np.column_stack((read(attrs["TEXCOORD_0"]), positions))
            if "indices" in primitive:
                vertices = vertices[read(primitive["indices"]).ravel()]
            yield vertices.reshape(-1, 3, 5)

    roots = doc["scenes"][doc.get("scene", 0)]["nodes"]
    triangles = np.concatenate([part for root in roots for part in visit(root, np.eye(4))])
    return triangles[:, :, :2], triangles[:, :, 2:]


def _check_landmarks(slug, uv, xyz):
    """Map each image probe to the surface by barycentric interpolation in UV space."""
    a, b, c = (uv * 1024).transpose(1, 0, 2)

    def cross(u, v):
        return u[:, 0] * v[:, 1] - u[:, 1] * v[:, 0]

    area = cross(b - a, c - a)
    area[np.abs(area) < 1e-8] = np.nan  # Ignore degenerate triangles.

    def sample(x, y):
        point = (y, 1024 - x) if slug == "cybertruck" else (x, y)
        s = cross(point - a, c - a) / area
        t = cross(b - a, point - a) / area
        weights = np.column_stack((1 - s - t, s, t))
        hits = (weights >= -1e-8).all(axis=1)
        assert hits.any(), f"No paint surface at {point}"
        positions = (weights[hits, :, None] * xyz[hits]).sum(axis=1)
        assert np.ptp(positions, axis=0).max() < 0.001, f"Overlapping surfaces at {point}"
        return positions[0]

    front, rear, door, back_row = PROBES[slug]
    # The Y L hatch island is rotated 180 degrees, visible in Tesla's Divide and Reindeer examples.
    hatch = -1 if slug == "modely-l" else 1
    assert hatch * (sample(512, rear - 4)[1] - sample(512, rear + 4)[1]) > 0.02
    for side in (-1, 1):
        x = 512 + side * 48
        bumper, hood, tail = sample(x, front), sample(x, 205), sample(x, rear)
        assert bumper[2] < -2.2 and bumper[2] + 0.1 < hood[2] < -1.6 and tail[2] > 2.2
        assert hood[1] > bumper[1] + 0.15
        assert min(side * bumper[0], side * hood[0], side * hatch * tail[0]) > 0.15
        x = door if side < 0 else 1024 - door
        forward, aft = sample(x, 410), sample(x, back_row)
        assert min(side * forward[0], side * aft[0]) > 0.8
        assert forward[2] < -0.15 and aft[2] > 0.2
        assert sample(x - side * 24, 410)[1] > forward[1] + 0.08


@pytest.mark.parametrize("slug", MODELS)
def test_mesh_alignment(slug):
    if directory := os.environ.get("TESLA_MESH_DIR"):
        data = (Path(directory) / f"{slug}.glb").read_bytes()
    else:
        data = download_mesh(slug)
    uv, xyz = _triangles(verify_mesh(slug, data))
    assert np.isfinite(xyz).all() and 0 <= uv.min() <= uv.max() <= 1
    with Image.open(Path("templates") / slug / "template.png") as source:
        mask = np.asarray(source.convert("RGBA").getchannel("A")) > 128
        raster = Image.new("1", source.size)
    # Some trim lies entirely outside the mask. Check all vertices as
    # well as the centroid before screening for collapsed UVs inside it.
    distance = distance_transform_cdt(~mask, metric="taxicab")
    limits = np.array(raster.size)
    x, y = np.clip((uv.mean(axis=1) * limits).astype(int), 0, limits - 1).T
    trim = distance[y, x] > 4
    count = {"cybertruck": 505, "modely-2025-premium": 728, "modely-2025-performance": 728}
    assert trim.sum() == count.get(slug, 0)
    cols, rows = np.clip((uv * limits).astype(int), 0, limits - 1).transpose(2, 0, 1)
    assert ((distance[rows, cols] > 4) == trim[:, None]).all()
    # Check triangle area independently in native pixel units. A collapsed
    # face has no invertible mapping even if its centroid is painted.
    a, b, c = (uv * limits).transpose(1, 0, 2)
    first, second = b - a, c - a
    area = first[:, 0] * second[:, 1] - first[:, 1] * second[:, 0]
    trim |= np.abs(area) < 1e-9
    assert trim.any()
    uv, xyz = uv[~trim], xyz[~trim]
    draw = ImageDraw.Draw(raster)
    for triangle in (uv * raster.size).reshape(-1, 6).tolist():
        draw.polygon(triangle, fill=1)
    mapped = np.asarray(raster)
    inside = (mapped & mask).sum()
    purity = inside / mapped.sum()
    coverage = inside / mask.sum()
    print(f"{slug}: {len(uv)} triangles, {purity:.5%} inside template, {coverage:.5%} template used")
    # Allow rasterization at mask edges and padding around islands. The closest wrong trim
    # reaches 99.76% inside, while each matching mesh exceeds 99.98%.
    assert distance[mapped].max() <= 1
    assert purity >= 0.999
    assert coverage >= 0.80
    _check_landmarks(slug, uv, xyz)
