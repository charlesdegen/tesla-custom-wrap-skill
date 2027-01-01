"""Offline CLI checks using synthetic samples and local media tools only."""

import json
import shutil
import subprocess
import wave
from pathlib import Path

import numpy as np
import pytest
from tesla_wrap.cli import main

from conftest import write_masked_wrap


def audio(*args: str | Path) -> int:
    return main(["audio", *map(str, args)])


def wav(path: Path, frames: int = 44100, rate: int = 44100, *, stereo: bool = False) -> Path:
    tone = 2000 * np.sin(2 * np.pi * 440 * np.arange(frames) / rate)
    if stereo:
        tone[: rate // 2] = 0
        tone = np.column_stack((tone, tone / 2))
    with wave.open(str(path), "wb") as out:
        out.setparams((2 if stereo else 1, 2, rate, 0, "NONE", "not compressed"))
        out.writeframes(tone.astype("<i2").tobytes())
    return path


def report(capsys, path: Path, target: str = "lock", *, valid: bool = True) -> dict:
    capsys.readouterr()
    assert audio("validate", path, "--target", target, "--json") == (0 if valid else 1)
    data = json.loads(capsys.readouterr().out)
    assert data["ok"] is valid
    assert bool(data["errors"]) is not valid
    return data


@pytest.mark.parametrize("preset", ["chime", "beep", "sweep", "horn"])
def test_synth_pcm_defaults(tmp_path, capsys, preset):
    path = tmp_path / "LockChime.wav"
    notes = ["--notes", "C5", "E5", "G5"] if preset == "chime" else []
    assert audio("synth", "--preset", preset, *notes, "--duration", "1.25", "-o", path) == 0
    with wave.open(str(path)) as sound:
        assert sound.getparams()[:5] == (1, 2, 44100, 55125, "NONE")
        samples = np.frombuffer(sound.readframes(sound.getnframes()), dtype="<i2")
        assert samples.size == 55125 and np.any(samples)
    assert path.stat().st_size < 1_000_000
    assert not report(capsys, path)["warnings"]


def test_synth_lock_auto_fit_is_opt_in(tmp_path, capsys):
    path = tmp_path / "LockChime.wav"
    args = ["synth", "--duration", "12", "-o", path]
    assert audio(*args) == 1
    assert "--auto-fit" in capsys.readouterr().err
    assert not path.exists()
    assert audio(*args, "--auto-fit") == 0
    assert path.stat().st_size < 1_000_000
    report(capsys, path)


def test_synth_rejects_invalid_controls_and_preserves_file(tmp_path):
    path = tmp_path / "LockChime.wav"
    for controls in (("--duration", "0.000001"), ("--notes", "200", "30000"), ("--fade-in", "-1")):
        assert audio("synth", "--preset", "sweep", *controls, "-o", path) == 1
        assert not path.exists()
    path.write_bytes(b"original")
    assert audio("synth", "-o", path) == 1
    assert path.read_bytes() == b"original"


@pytest.mark.parametrize("width", [1, 2, 3, 4])
def test_pcm_wav_without_ffmpeg(tmp_path, monkeypatch, width):
    monkeypatch.setattr(shutil, "which", lambda _: None)
    src = tmp_path / "source.wav"
    out = tmp_path / "LockChime.wav"
    values = [0, 64, 128, 192] if width == 1 else [-128, -64, 0, 64]
    with wave.open(str(src), "wb") as writer:
        writer.setparams((1, width, 44100, 0, "NONE", "not compressed"))
        writer.writeframes(
            b"".join((x << (8 * (width - 1))).to_bytes(width, "little", signed=width > 1) for x in values)
        )
    assert audio("convert", src, "-o", out) == 0
    with wave.open(str(out)) as sound:
        assert np.frombuffer(sound.readframes(4), dtype="<i2").tolist() == [-32768, -16384, 0, 16384]


@pytest.mark.parametrize("fallback", [True, False])
def test_conversion_cannot_round_away_oversize_when_upsampling(tmp_path, monkeypatch, fallback):
    if fallback:
        monkeypatch.setattr(shutil, "which", lambda _: None)
    elif not shutil.which("ffmpeg"):
        pytest.skip("ffmpeg unavailable")
    src = wav(tmp_path / "long.wav", frames=15 * 11025, rate=11025)
    path = tmp_path / "LockChime.wav"
    assert audio("convert", src, "-o", path) == 1
    assert not path.exists()
    assert audio("convert", src, "--auto-fit", "-o", path) == 0
    assert path.stat().st_size == 999_998


@pytest.mark.parametrize("fallback", [True, False])
def test_convert_trim_downmix_normalize_and_resample(tmp_path, monkeypatch, fallback):
    if fallback:
        monkeypatch.setattr(shutil, "which", lambda _: None)
    elif not shutil.which("ffmpeg"):
        pytest.skip("ffmpeg unavailable")
    src = wav(tmp_path / "clip.wav", stereo=True)
    out = tmp_path / "LockChime.wav"
    trim = ["--start", "0.5", "--duration", "0.25", "--sample-rate", "16000"]
    assert audio("convert", src, *trim, "--normalize", "-o", out) == 0
    with wave.open(str(out)) as sound:
        assert sound.getparams()[:5] == (1, 2, 16000, 4000, "NONE")
        samples = np.frombuffer(sound.readframes(4000), dtype="<i2")
        # The first half second is silent. Only the requested interval has a tone.
        assert np.max(np.abs(samples)) == pytest.approx(32767 * 10 ** (-1 / 20), abs=2)
    stereo = tmp_path / "Stereo.wav"
    assert audio("convert", src, *trim, "--stereo", "--target", "boombox", "-o", stereo) == 0
    with wave.open(str(stereo)) as sound:
        assert sound.getnchannels() == 2
        channels = np.frombuffer(sound.readframes(4000), dtype="<i2").reshape(-1, 2)
        assert np.max(np.abs(channels), axis=0) == pytest.approx([2000, 1000], rel=0.02)


@pytest.mark.skipif(not shutil.which("ffmpeg") or not shutil.which("ffprobe"), reason="needs FFmpeg")
def test_boombox_mp3_roundtrip(tmp_path, capsys):
    src = wav(tmp_path / "input.wav")
    mp3 = tmp_path / "A_z.01-9.mp3"
    assert audio("convert", src, "--target", "boombox", "-o", mp3) == 0
    report(capsys, mp3, "boombox")
    lock = tmp_path / "LockChime.wav"
    assert audio("convert", mp3, "--target", "lock", "-o", lock) == 0
    report(capsys, lock)
    report(capsys, wav(tmp_path / "renamed.mp3"), "boombox", valid=False)


@pytest.mark.skipif(not shutil.which("ffmpeg"), reason="needs FFmpeg for speech conversion")
def test_speak_uses_local_engine_and_converts_output(tmp_path, monkeypatch, capsys):
    say = str(tmp_path / "say")
    which, run = shutil.which, subprocess.run
    monkeypatch.setattr(shutil, "which", lambda name: say if name == "say" else which(name))

    def local_run(cmd, **kwargs):
        if str(cmd[0]) != say:
            return run(cmd, **kwargs)
        assert kwargs["input"].strip() == b"Locked"
        # Supply a known audio stream in place of the platform-specific speech file.
        wav(Path(cmd[cmd.index("-o") + 1]), frames=22050, rate=22050)
        return subprocess.CompletedProcess(cmd, 0, stdout=b"", stderr=b"")

    monkeypatch.setattr(subprocess, "run", local_run)
    out = tmp_path / "LockChime.wav"
    assert audio("speak", "Locked", "-o", out) == 0
    with wave.open(str(out)) as sound:
        assert sound.getframerate() == 44100
    report(capsys, out)


def test_unavailable_tools(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(shutil, "which", lambda _: None)
    out = tmp_path / "LockChime.wav"
    assert audio("speak", "Locked", "-o", out) == 1
    assert "say" in capsys.readouterr().err.lower()
    src = tmp_path / "input.mp3"
    src.write_bytes(b"not PCM")
    assert audio("convert", src, "-o", out) == 1
    assert "ffmpeg" in capsys.readouterr().err.lower()
    assert audio("convert", wav(tmp_path / "good.wav"), "--target", "boombox", "-o", tmp_path / "a.mp3") == 1
    assert "ffmpeg" in capsys.readouterr().err.lower()
    assert not out.exists()


def test_local_speech_fallback_without_say_or_ffmpeg(tmp_path, monkeypatch):
    monkeypatch.setattr(shutil, "which", lambda name: name if name == "espeak-ng" else None)

    def fake_speech(cmd, **kwargs):
        assert cmd[0] == "espeak-ng" and kwargs["input"] == b"Locked"
        wav(Path(cmd[cmd.index("-w") + 1]), frames=22050, rate=22050)
        return subprocess.CompletedProcess(cmd, 0, stdout=b"", stderr=b"")

    monkeypatch.setattr(subprocess, "run", fake_speech)
    out = tmp_path / "LockChime.wav"
    assert audio("speak", "Locked", "-o", out) == 0
    with wave.open(str(out)) as sound:
        assert (sound.getframerate(), sound.getnframes()) == (44100, 44100)


def test_lock_strict_decimal_size_boundary(tmp_path, capsys):
    path = tmp_path / "LockChime.wav"
    wav(path, (1_000_000 - 44) // 2 - 1)
    assert path.stat().st_size == 999_998
    assert report(capsys, path)["warnings"]  # Over five seconds still passes.
    wav(path, (1_000_000 - 44) // 2)
    assert path.stat().st_size == 1_000_000
    report(capsys, path, valid=False)


def test_lock_name_container_and_advisories(tmp_path, capsys):
    report(capsys, wav(tmp_path / "lockchime.wav"), valid=False)
    path = tmp_path / "LockChime.wav"
    path.write_bytes(b"not audio")
    report(capsys, path, valid=False)
    path.write_bytes(b"RIFF\x10\0\0\0WAVEJUNK\xff\xff\xff\xffxxxx")
    report(capsys, path, valid=False)
    path.write_bytes(wav(path).read_bytes()[:-4])
    report(capsys, path, valid=False)
    assert report(capsys, wav(path, frames=22050))["warnings"]
    assert report(capsys, wav(path, frames=12345, rate=12345))["warnings"]


@pytest.mark.skipif(not shutil.which("ffmpeg") or not shutil.which("ffprobe"), reason="needs FFmpeg")
def test_compressed_wav_is_not_lock_pcm(tmp_path, capsys):
    src = wav(tmp_path / "in.wav")
    path = tmp_path / "LockChime.wav"
    subprocess.run(["ffmpeg", "-v", "error", "-i", src, "-c:a", "adpcm_ima_wav", path], check=True)
    report(capsys, path, valid=False)
    report(capsys, path, "boombox")


def test_boombox_rules_and_selection_order(tmp_path, capsys):
    folder = tmp_path / "Boombox"
    folder.mkdir()
    for name in "FEDCBA":
        wav(folder / f"{name}.wav")
    data = report(capsys, folder, "boombox")
    assert data["warnings"]
    assert data["selectable"] == [f"{name}.wav" for name in "ABCDE"]
    long = wav(folder / "Long.wav", frames=44100 * 12)
    assert long.stat().st_size > 1_000_000
    assert report(capsys, long, "boombox")["warnings"]
    for name in ("bad name.wav", "café.wav", "bad.flac"):
        report(capsys, wav(folder / name), "boombox", valid=False)
    invalid = report(capsys, folder, "boombox", valid=False)
    assert "bad name.wav" not in invalid["selectable"]


@pytest.mark.parametrize("split", [False, True])
def test_usb_layout_order_and_no_overwrite(tmp_path, square_template, capsys, split):
    wrap = write_masked_wrap(tmp_path / "Contour.png", square_template)
    chime = wav(tmp_path / "LockChime.wav")
    horn = wav(tmp_path / "Z Horn.wav")
    beep = wav(tmp_path / "A.wav", frames=88200)
    dest = tmp_path / "export"
    args = ["usb", "-o", dest, "--wrap", wrap, "--lock", chime, "--boombox", horn, beep, "--prefix"]
    args.extend(["--template", square_template])
    if split:
        args.append("--split-boombox-usb")
    assert audio(*args) == 0
    warnings = capsys.readouterr().err
    assert ("one folder" in warnings) is (not split)
    main_usb = dest / "Main" if split else dest
    sound_usb = dest / "BoomboxUSB" if split else dest
    if split:
        assert [item.name for item in sound_usb.iterdir()] == ["Boombox"]
        assert not (main_usb / "Boombox").exists()
    assert (main_usb / "Wraps" / wrap.name).read_bytes() == wrap.read_bytes()
    lock = main_usb / "LockChime.wav"
    assert lock.read_bytes() == chime.read_bytes()
    assert (sound_usb / "Boombox" / "01-Z_Horn.wav").read_bytes() == horn.read_bytes()
    assert (sound_usb / "Boombox" / "02-A.wav").read_bytes() == beep.read_bytes()
    assert "Toybox > Boombox > Lock Sound > USB" in (dest / "README.txt").read_text()
    lock.write_bytes(b"keep")
    assert audio(*args) == 1
    assert lock.read_bytes() == b"keep"


def test_usb_rejects_invalid_wrap_and_sanitized_collision(tmp_path):
    dest = tmp_path / "export"
    bad = tmp_path / "Bad.png"
    bad.write_bytes(b"not PNG")
    assert audio("usb", "--wrap", bad, "-o", dest) == 1
    src = wav(tmp_path / "Horn A.wav")
    duplicate = wav(tmp_path / "Horn_A.wav")
    assert audio("usb", "--boombox", src, duplicate, "-o", dest) == 1
    assert not list(dest.rglob("*"))


def test_local_staging_rejects_mount_roots(tmp_path, monkeypatch):
    dest = tmp_path / "mounted"
    dest.mkdir()
    monkeypatch.setattr(Path, "is_mount", lambda path: path == dest.resolve())
    assert audio("usb", "--lock", wav(tmp_path / "source.wav"), "-o", dest) == 1
    assert not list(dest.iterdir())
