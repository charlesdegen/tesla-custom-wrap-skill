"""Exercise Pages staging without downloading or distributing third-party models."""

import hashlib
import json
import math
import struct
from pathlib import Path

import pytest
import zstandard
from tesla_wrap import vehicles
from tesla_wrap.common import MODELS


@pytest.fixture
def mesh_source(tmp_path, monkeypatch):
    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[1]))
    from pages import build

    source = tmp_path / "fixtures"
    source.mkdir()
    for slug in MODELS:
        payload = slug.encode()
        monkeypatch.setitem(vehicles.MESH_SHA256, slug, hashlib.sha256(payload).hexdigest())
        (source / f"{slug}.glb").write_bytes(payload)
    (source / "extra.glb").write_bytes(b"unlisted")
    monkeypatch.setenv("TESLA_MESH_DIR", str(source))
    monkeypatch.setattr(build, "download_mesh", lambda slug: pytest.fail(f"unexpected download of {slug}"))
    return build, source


def test_only_pinned_models_are_staged(mesh_source, tmp_path):
    build, source = mesh_source
    stage = tmp_path / "stage"
    paths = build.stage_meshes(stage)
    assert len(paths) == len(list(stage.rglob("*.glb"))) == len(MODELS) == 12
    for slug in MODELS:
        assert paths[slug] == f"./models/{vehicles.MESH_REV}/{slug}.glb"
        assert (stage / paths[slug]).read_bytes() == (source / f"{slug}.glb").read_bytes()
        assert all(url.startswith("https://") for url in vehicles.mesh_urls(slug))
    assert vehicles.MESH_REV in (stage / "models" / vehicles.MESH_REV / "NOTICE.txt").read_text()


@pytest.mark.parametrize("payload", [None, b"corrupt", b"modely-2025-base"])
def test_bad_fixture_cannot_replace_published_files(mesh_source, tmp_path, payload):
    build, source = mesh_source
    path = source / "modely-2025-premium.glb"
    if payload is None:
        path.unlink()
    else:
        path.write_bytes(payload)
    output = tmp_path / "published"
    output.mkdir()
    (output / "index.html").write_text("old")
    with pytest.raises(SystemExit, match=path.name):
        build.build(output)
    assert list(output.iterdir()) == [output / "index.html"]
    assert (output / "index.html").read_text() == "old"


def test_downloads_also_require_matching_hashes(mesh_source, tmp_path, monkeypatch):
    build, _ = mesh_source
    monkeypatch.delenv("TESLA_MESH_DIR")
    monkeypatch.setattr(build, "download_mesh", lambda slug: slug.encode())
    assert build.stage_meshes(tmp_path / "good").keys() == MODELS.keys()
    monkeypatch.setattr(build, "download_mesh", lambda slug: b"wrong")
    with pytest.raises(SystemExit, match="integrity check failed"):
        build.stage_meshes(tmp_path / "bad")


@pytest.fixture
def transport(monkeypatch):
    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[1]))
    from pages import mesh_pack

    # The first index stream starts four bytes into its view. The second omits byteOffset.
    binary = (
        b"KEEPPRE!"
        + struct.pack("<4H", 0xFFFF, 0, 0xFFFE, 1)
        + struct.pack("<4I", 0x80000001, 0, 0xFFFFFFFF, 1)
        + b"TAIL"
    )
    document = {
        "asset": {"version": "2.0"},
        "buffers": [{"byteLength": len(binary)}],
        "bufferViews": [
            {"buffer": 0, "byteLength": 4, "target": 34962},
            {"buffer": 0, "byteOffset": 4, "byteLength": 12, "target": 34963},
            {"buffer": 0, "byteOffset": 16, "byteLength": 16, "target": 34963},
        ],
        "accessors": [
            {"bufferView": 0, "componentType": 5121, "type": "VEC4", "count": 1},
            {"bufferView": 1, "byteOffset": 4, "componentType": 5123, "type": "SCALAR", "count": 4},
            {"bufferView": 2, "componentType": 5125, "type": "SCALAR", "count": 4},
        ],
    }
    header = json.dumps(document).encode()
    header += b" " * (-len(header) % 4)
    length = 28 + len(header) + len(binary)
    glb = struct.pack("<4sIII4s", b"glTF", 2, length, len(header), b"JSON") + header
    glb += struct.pack("<I4s", len(binary), b"BIN\0") + binary
    monkeypatch.setitem(vehicles.MESH_SHA256, "model3", hashlib.sha256(glb).hexdigest())
    return mesh_pack, glb


def test_index_filter_preserves_non_indices_and_wraps_unsigned_deltas(transport):
    codec, glb = transport
    # Independent byte-plane vectors catch an encoder and decoder sharing the same mistake.
    short = bytes.fromhex("ff01fe03 ff00ff00")
    wide = bytes.fromhex("01ffff02 00ffff00 00ffff00 807fff00")
    filtered = codec.index_filter(glb)
    assert filtered == glb[:-28] + short + wide + b"TAIL"
    assert codec.index_filter(filtered, reverse=True) == glb


def test_pack_mesh_publishes_ordered_verifiable_parts(transport, tmp_path, monkeypatch):
    codec, glb = transport
    monkeypatch.setattr(codec, "PART_BYTES", 37)
    meta = codec.pack_mesh(tmp_path, "model3", glb)
    assert meta["bytes"] == len(glb)
    assert len(meta["parts"]) == math.ceil(meta["size"] / codec.PART_BYTES) > 1
    chunks = []
    for part in meta["parts"]:
        path = tmp_path / part["url"]
        assert path.resolve().is_relative_to(tmp_path.resolve())
        data = path.read_bytes()
        assert 0 < len(data) <= codec.PART_BYTES
        assert hashlib.sha256(data).hexdigest() == part["digest"]
        chunks.append(data)
    packed = b"".join(chunks)
    assert len(packed) == meta["size"]
    filtered = zstandard.ZstdDecompressor().decompress(packed)
    assert codec.index_filter(filtered, reverse=True) == glb


def test_pack_urls_are_stable_until_layout_changes(transport, tmp_path, monkeypatch):
    codec, glb = transport
    first = codec.pack_mesh(tmp_path, "model3", glb)
    assert codec.pack_mesh(tmp_path, "model3", glb) == first
    monkeypatch.setattr(codec, "PART_BYTES", 37)
    split = codec.pack_mesh(tmp_path, "model3", glb)
    assert first["size"] == split["size"]
    assert len(first["parts"]) == 1 < len(split["parts"])
    old = {part["url"] for part in first["parts"]}
    assert old.isdisjoint(part["url"] for part in split["parts"])


@pytest.mark.parametrize("fault", ["source", "trim", "roundtrip"])
def test_pack_mesh_rejects_mismatch_before_writing_parts(transport, tmp_path, monkeypatch, fault):
    codec, glb = transport
    slug = "modely" if fault == "trim" else "model3"
    if fault == "source":
        glb = glb[:-1] + b"!"
    if fault == "roundtrip":
        original = codec.index_filter

        def faulty_filter(data, *, reverse=False):
            result = original(data, reverse=reverse)
            return result[:-1] + b"!" if reverse else result

        monkeypatch.setattr(codec, "index_filter", faulty_filter)
    with pytest.raises(SystemExit, match=f"integrity check failed for {slug}"):
        codec.pack_mesh(tmp_path, slug, glb)
    assert not list(tmp_path.rglob("*.bin"))


@pytest.mark.parametrize("mode", ["split", "interleaved"])
def test_vertex_pack_restores_signed_bits_and_strides(transport, mode):
    codec, _ = transport
    # Include negative zero, denormals, signed infinities, arbitrary attribute
    # bits and non-byte-aligned sign streams. No floating-point math is allowed.
    binary = bytearray(b"HEAD")
    views = []
    for width in (24, 32, 36, 48):
        views.append(
            {"target": 34962, "byteStride": width, "byteOffset": len(binary), "byteLength": 3 * width}
        )
        for row in range(3):
            values = [0x80000000, 0x7F800000, 0xFF800000, 0xFFFFFFFF, 0x80000001, 0x01234567]
            values.extend(0x80102030 + j for j in range(width // 4 - 6))
            binary.extend(b"".join(struct.pack("<I", v ^ row) for v in values))
    binary.extend(b"TAIL")
    header = json.dumps({"bufferViews": views}).encode()
    header += b" " * (-len(header) % 4)
    length = 28 + len(header) + len(binary)
    glb = struct.pack("<4sIII4s", b"glTF", 2, length, len(header), b"JSON") + header
    glb += struct.pack("<I4s", len(binary), b"BIN\0") + binary
    packed = codec.vertex_filter(glb, mode)
    assert packed[length] == 0b01011101
    assert packed[length - 4 : length] == b"TAIL"
    assert codec.vertex_filter(packed, mode, reverse=True) == glb
    for invalid in (packed[:-1], packed + b"!"):
        with pytest.raises(ValueError):
            codec.vertex_filter(invalid, mode, reverse=True)


def test_vertex_filter_rejects_unknown_layout(transport):
    codec, source = transport
    with pytest.raises(ValueError, match="Unknown vertex"):
        codec.vertex_filter(source, "unknown")
