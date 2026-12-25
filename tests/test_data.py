from __future__ import annotations

import wave
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest
from PIL import Image
from tesla_wrap.data import (
    BRIGHT_STARS,
    CONSTELLATIONS,
    gen_starmap,
    gen_topo,
    gen_waveform,
    gpx_terrain,
    main,
    radec_to_altaz,
    read_gpx,
    read_wav_mono,
)


def _args(**kw):
    base = dict(
        gpx=None,
        seed=7,
        levels=8,
        base_color="#101418",
        accent_color="#7fd1c8",
        wav=None,
        bands=3,
        amplitude=0.42,
        no_mirror=False,
        date="2026-12-24",
        time="22:00",
        lat=34.0,
        lon=-118.0,
        field_stars=40,
        mirror=False,
    )
    base.update(kw)
    return SimpleNamespace(**base)


def test_topo_determinism(square_template: Path, tmp_path: Path):
    a = gen_topo(_args(seed=7), 512, 512)
    b = gen_topo(_args(seed=7), 512, 512)
    c = gen_topo(_args(seed=8), 512, 512)
    assert np.allclose(a, b)
    assert not np.allclose(a, c)


def _write_gpx(path: Path, with_ele: bool) -> Path:
    pts = []
    for i in range(8):
        ele = f"<ele>{100 + i * 12}</ele>" if with_ele else ""
        pts.append(f'<trkpt lat="{34.0 + i * 0.01}" lon="{-118.0 + i * 0.01}">{ele}</trkpt>')
    path.write_text(
        '<?xml version="1.0"?><gpx><trk><trkseg>' + "".join(pts) + "</trkseg></trk></gpx>",
        encoding="utf-8",
    )
    return path


def test_gpx_with_and_without_elevation(tmp_path: Path):
    with_ele = gen_topo(_args(gpx=_write_gpx(tmp_path / "ele.gpx", True), seed=3), 256, 256)
    no_ele = gen_topo(_args(gpx=_write_gpx(tmp_path / "noe.gpx", False), seed=3), 256, 256)
    assert with_ele.shape == (256, 256, 3)
    assert no_ele.shape == (256, 256, 3)
    assert not np.allclose(with_ele, no_ele)


def test_starmap_cli(tmp_path: Path, square_template: Path):
    out = tmp_path / "Stars.png"
    rc = main(
        [
            "starmap",
            "--template",
            str(square_template),
            "--output",
            str(out),
            "--date",
            "2026-12-24",
            "--time",
            "22:00",
            "--lat",
            "34.0",
            "--lon",
            "-118.0",
            "--field-stars",
            "30",
        ]
    )
    assert rc == 0
    assert Image.open(out).size == (512, 512)


def test_waveform_no_mirror_fills_both_halves(tmp_path: Path, square_template: Path):
    out = tmp_path / "Wave.png"
    rc = main(
        [
            "waveform",
            "--template",
            str(square_template),
            "--output",
            str(out),
            "--seed",
            "3",
            "--no-mirror",
        ]
    )
    assert rc == 0
    arr = np.array(Image.open(out).convert("RGBA"))
    accent = np.array([242, 193, 78])
    # Count pixels close to the waveform accent on each half of the canvas.
    dist = np.linalg.norm(arr[..., :3].astype(np.int16) - accent, axis=-1)
    wave_px = (dist < 80) & (arr[..., 3] > 0)
    mid = arr.shape[1] // 2
    assert wave_px[:, :mid].any()
    assert wave_px[:, mid:].any()


def _write_wav(path: Path, sampwidth: int) -> Path:
    n = 800
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(sampwidth)
        wf.setframerate(8000)
        if sampwidth == 1:
            frames = bytes((128 + (i % 40) - 20) for i in range(n))
        elif sampwidth == 2:
            frames = b"".join(int((i % 40) * 400).to_bytes(2, "little", signed=True) for i in range(n))
        elif sampwidth == 3:
            frames = b"".join(int((i % 40) * 4000).to_bytes(3, "little", signed=True) for i in range(n))
        else:
            frames = b"".join(int((i % 40) * 400000).to_bytes(4, "little", signed=True) for i in range(n))
        wf.writeframes(frames)
    return path


def test_wav_bit_depths(tmp_path: Path):
    for width in (1, 2, 3, 4):
        samples = read_wav_mono(_write_wav(tmp_path / f"s{width}.wav", width))
        assert samples.size == 800
        rgb = gen_waveform(_args(wav=tmp_path / f"s{width}.wav", no_mirror=True), 128, 128)
        assert rgb.shape == (128, 128, 3)


def test_bad_time_and_gpx(tmp_path: Path, square_template: Path):
    try:
        main(
            [
                "starmap",
                "--template",
                str(square_template),
                "--output",
                str(tmp_path / "x.png"),
                "--date",
                "2026-12-24",
                "--time",
                "25:99",
                "--lat",
                "1",
                "--lon",
                "2",
            ]
        )
        raise AssertionError("expected SystemExit")
    except SystemExit as exc:
        assert "time" in str(exc)
    bad = tmp_path / "bad.gpx"
    bad.write_text("<not-gpx", encoding="utf-8")
    try:
        main(
            [
                "topo",
                "--template",
                str(square_template),
                "--output",
                str(tmp_path / "y.png"),
                "--gpx",
                str(bad),
            ]
        )
        raise AssertionError("expected SystemExit")
    except SystemExit as exc:
        assert "GPX" in str(exc) or "gpx" in str(exc).lower() or "malformed" in str(exc)


def test_gpx_preserves_route_shape_across_dateline_on_rectangular_template(tmp_path: Path):
    path = tmp_path / "track.gpx"
    path.write_text('<gpx><trkpt lat="-0.1" lon="179.9"/><trkpt lat="0.1" lon="-179.9"/></gpx>')
    _, ((x0, y0), (x1, y1)) = gpx_terrain(path, h=96, w=128, seed=12)
    assert x1 > x0
    assert x1 - x0 == pytest.approx(y0 - y1)


@pytest.mark.parametrize("point", ['lat="1"', 'lat="nan" lon="1"', 'lat="1" lon="-181"'])
def test_reject_bad_gpx_point(tmp_path: Path, point: str):
    path = tmp_path / "bad.gpx"
    path.write_text(f'<gpx><trkpt lat="0" lon="0"/><trkpt {point}/></gpx>')
    with pytest.raises(SystemExit, match="GPX point 2"):
        read_gpx(path)


def test_wav_truncation_is_reported(tmp_path: Path):
    path = _write_wav(tmp_path / "short.wav", 2)
    data = path.read_bytes()
    for truncated in (b"", data[:-2]):
        path.write_bytes(truncated)
        with pytest.raises(SystemExit, match="WAV"):
            read_wav_mono(path)


def test_all_constellation_endpoints_present():
    stars = {row[0] for row in BRIGHT_STARS}
    assert {name for line in CONSTELLATIONS for name in line} <= stars


def test_starmap_rejects_invalid_latitude():
    with pytest.raises(SystemExit, match="--lat"):
        gen_starmap(_args(lat=91), 128, 128)


def test_polar_chart_retains_azimuth():
    # At the north pole, stars on opposite meridians remain 180 degrees apart.
    assert radec_to_altaz(0, 35, 0, 90) == pytest.approx((35, 180))
    assert radec_to_altaz(12, 35, 0, 90) == pytest.approx((35, 0))


def test_data_output_cannot_overwrite_wav(tmp_path: Path, square_template: Path):
    wav = _write_wav(tmp_path / "audio.wav", 2)
    out = tmp_path / "Wave.png"
    out.hardlink_to(wav)
    with pytest.raises(SystemExit, match="overwrite input"):
        main(["waveform", "--template", str(square_template), "--wav", str(wav), "-o", str(out)])
    assert read_wav_mono(wav).size == 800


def test_smaller_seeded_wrap_keeps_the_same_artwork(tmp_path, cyber_template):
    path = tmp_path / "Scaled.png"
    assert (
        main(
            [
                "topo",
                "--template",
                str(cyber_template),
                "--size",
                "800",
                "--seed",
                "7",
                "--levels",
                "8",
                "-o",
                str(path),
            ]
        )
        == 0
    )
    # Compare to the native unmasked artwork. Resizing an already masked wrap
    # would blend transparent black into the contour lines at panel edges.
    native = gen_topo(_args(seed=7, levels=8), 1024, 768)
    resized = Image.fromarray(np.clip(native, 0, 255).astype(np.uint8)).resize(
        (800, 600), Image.Resampling.LANCZOS
    )
    mask = Image.open(cyber_template).getchannel("A").resize((800, 600), Image.Resampling.LANCZOS)
    actual = np.asarray(Image.open(path).convert("RGBA"))
    assert np.array_equal(actual[..., 3], np.asarray(mask))
    visible = np.asarray(mask) > 0
    assert np.array_equal(actual[visible, :3], np.asarray(resized)[visible])
