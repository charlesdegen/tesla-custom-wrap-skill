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
# Separate sign bits so symmetric normals/positions share dictionary matches.
# Performance has long interleaved runs. Splitting those triples inflates its pack.
VERTICES = {
    "cybertruck": "split",
    "modely-2025-premium": "split",
    "modely-2025-performance": "interleaved",
    "modely-l": "split",
}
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


def vertex_filter(source: bytes, mode: str, *, reverse: bool = False) -> bytes:
    """Rearrange integer bit patterns only. Preserve negative zero and every mantissa."""
    if mode not in ("split", "interleaved"):
        raise ValueError("Unknown vertex packing")
    total, length = struct.unpack_from("<II", source, 8)
    if total > len(source) or (not reverse and total != len(source)):
        raise ValueError("Unexpected GLB size")
    document = json.loads(source[20 : 20 + length])
    out = bytearray(source[:total])
    tail = total
    for view in document["bufferViews"]:
        stride = view.get("byteStride", 0)
        if view.get("target") != 34962 or stride not in (24, 32, 36, 48):
            continue
        size = view["byteLength"]
        start = length + 28 + view.get("byteOffset", 0)
        if size % stride or start % 4 or start + size > total:
            raise ValueError("Unexpected vertex layout")
        words = np.frombuffer(out, "<u4", count=size // 4, offset=start)
        columns = stride // 4
        rows = size // stride
        if reverse:
            if mode == "split":
                original = words.copy()
                for j in range(0, columns, 3):
                    section = original[rows * j : rows * min(j + 3, columns)]
                    words.reshape(rows, columns)[:, j : j + 3] = section.reshape(rows, -1)
            count = (words.size + 7) // 8
            signs = np.frombuffer(source, "u1", count=count, offset=tail)
            words |= np.unpackbits(signs, bitorder="little", count=words.size).astype("<u4") << 31
            tail += count
        else:
            bits = np.packbits(words >> 31, bitorder="little").tobytes()
            words &= 0x7FFFFFFF
            if mode == "split":
                table = words.reshape(rows, columns)
                words[:] = np.concatenate([table[:, j : j + 3].ravel() for j in range(0, columns, 3)])
                del table
            del words
            out.extend(bits)
    if reverse and tail != len(source):
        raise ValueError("Unexpected vertex sign data")
    return bytes(out)


def pack_mesh(stage: Path, slug: str, original: bytes) -> dict:
    verify_mesh(slug, original)
    filtered = index_filter(original)
    mode = VERTICES.get(slug)
    detail = {}
    if mode:
        filtered = vertex_filter(filtered, mode)
        detail = {"vertices": mode, "decoded": len(filtered)}
    packed = zstandard.ZstdCompressor(level=19).compress(filtered)
    restored = zstandard.ZstdDecompressor().decompress(packed)
    if mode:
        restored = vertex_filter(restored, mode, reverse=True)
    verify_mesh(slug, index_filter(restored, reverse=True))
    # Include the layout as well as the content so a rolling deployment never
    # interleaves cached parts from two encoders or different split points.
    limit = 960 * 1024 if mode else PART_BYTES
    revision = hashlib.sha256(struct.pack("<I", limit) + packed).hexdigest()[:16]
    folder = stage / "models" / MESH_REV / "zstd" / revision
    folder.mkdir(parents=True, exist_ok=True)
    parts = []
    count = (len(packed) + limit - 1) // limit
    span = (len(packed) + count - 1) // count
    for start in range(0, len(packed), span):
        chunk = packed[start : start + span]
        target = folder / f"{slug}.{len(parts)}.bin"
        target.write_bytes(chunk)
        parts.append(
            {"url": "./" + target.relative_to(stage).as_posix(), "digest": hashlib.sha256(chunk).hexdigest()}
        )
    return {"revision": revision, "bytes": len(original), "size": len(packed), "parts": parts, **detail}
