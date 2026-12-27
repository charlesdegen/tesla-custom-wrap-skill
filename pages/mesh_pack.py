"""Lossless Pages transport. The viewer still parses the original, pinned GLB."""

from __future__ import annotations

import hashlib
import json
import struct
from pathlib import Path

import numpy as np
import zstandard
from tesla_wrap.vehicles import MESH_REV, verify_mesh

if __package__:
    from .cutout_build import fetch_verified
else:
    from cutout_build import fetch_verified

PART_BYTES = 640 * 1024
DECODER = "https://cdn.jsdelivr.net/npm/zstddec@0.3.4"
ASSETS = (
    (
        "dist/zstddec.mjs",
        "zstddec.module.js",
        75676,
        "0757a0bb9bfbc5ae968f7eae0d6cdd6083da1e2e45d23e3af34d1a27e062fb80",
    ),
    (
        "LICENSE",
        "zstddec-LICENSE.txt",
        2617,
        "8d078b49fc02bd63c1beaf4ddc629a8b48e4ba6a435415408c8209e2a5c3aacf",
    ),
)


def vendor_decoder(directory: Path) -> None:
    for name, filename, size, digest in ASSETS:
        (directory / filename).write_bytes(fetch_verified(f"{DECODER}/{name}", size, digest))


def index_filter(source: bytes, *, reverse: bool = False) -> bytes:
    """Delta-code unsigned index streams modulo their width, then group like bytes."""
    length = struct.unpack_from("<I", source, 12)[0]
    document = json.loads(source[20 : 20 + length])
    output = bytearray(source)
    for item in document["accessors"]:
        view = document["bufferViews"][item["bufferView"]]
        if view.get("target") != 34963:  # ELEMENT_ARRAY_BUFFER
            continue
        width = {5123: 2, 5125: 4}[item["componentType"]]
        if item["type"] != "SCALAR" or view.get("byteStride", width) != width:
            raise ValueError("Unexpected index layout")
        dtype = np.dtype(f"<u{width}")
        offset = 28 + length + view.get("byteOffset", 0) + item.get("byteOffset", 0)
        count = item["count"]
        block = np.frombuffer(source, "u1", count=count * width, offset=offset)
        if reverse:
            delta = block.reshape(width, count).T.copy().view(dtype).ravel()
            encoded = delta.cumsum(dtype=dtype).tobytes()
        else:
            delta = block.view(dtype).copy()
            delta[1:] -= delta[:-1]
            encoded = delta.view("u1").reshape(count, width).T.tobytes()
        output[offset : offset + block.nbytes] = encoded
    return bytes(output)


def pack_mesh(stage: Path, slug: str, original: bytes) -> dict:
    verify_mesh(slug, original)
    filtered = index_filter(original)
    packed = zstandard.ZstdCompressor(level=19).compress(filtered)
    restored = zstandard.ZstdDecompressor().decompress(packed)
    verify_mesh(slug, index_filter(restored, reverse=True))
    # Include the layout as well as the content so a rolling deployment never
    # interleaves cached parts from two encoders or different split points.
    revision = hashlib.sha256(struct.pack("<I", PART_BYTES) + packed).hexdigest()[:16]
    folder = stage / "models" / MESH_REV / "zstd" / revision
    folder.mkdir(parents=True, exist_ok=True)
    parts = []
    count = (len(packed) + PART_BYTES - 1) // PART_BYTES
    span = (len(packed) + count - 1) // count
    for start in range(0, len(packed), span):
        chunk = packed[start : start + span]
        target = folder / f"{slug}.{len(parts)}.bin"
        target.write_bytes(chunk)
        parts.append(
            {"url": "./" + target.relative_to(stage).as_posix(), "digest": hashlib.sha256(chunk).hexdigest()}
        )
    return {"revision": revision, "bytes": len(original), "size": len(packed), "parts": parts}
