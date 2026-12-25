from __future__ import annotations

import wave
from pathlib import Path
from types import SimpleNamespace

import numpy as np
from PIL import Image
from tesla_wrap.data import gen_topo, gen_waveform, main, read_wav_mono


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
