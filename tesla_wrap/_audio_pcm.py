"""Local sound sources and encoding. Samples are (frames, channels) floats."""

from __future__ import annotations

import math
import re
import shutil
import subprocess
import sys
import wave
from pathlib import Path

import numpy as np

PRESETS = {
    "chime": ("E5", "B5", "E6"),
    "beep": ("880",),
    "sweep": ("330", "990"),
    "horn": ("370", "466"),
}


def frequency(value: str) -> float:
    note = re.fullmatch(r"([A-Ga-g])([#b]?)(-?\d+)", value)
    if note:
        letter, accidental, octave = note.groups()
        pitch = "C D EF G A B".index(letter.upper()) + {"#": 1, "b": -1, "": 0}[accidental]
        semitones = 12 * (int(octave) - 4) + pitch - 9
        return 440 * 2 ** (semitones / 12)
    try:
        return float(value)
    except ValueError as exc:
        raise ValueError(f"expected a note such as C5 or a frequency in Hz, got {value!r}") from exc


def synthesize(preset: str, notes: list[str] | None, frames: int, rate: int) -> np.ndarray:
    if not frames:
        raise ValueError("duration is shorter than one sample")
    pitches = [frequency(s) for s in (notes or PRESETS[preset])]
    if not all(0 < hz < rate / 2 for hz in pitches):
        raise ValueError("frequencies must be positive and below half the sample rate")
    t = np.arange(frames) / rate
    if preset == "sweep":
        if len(pitches) != 2:
            raise ValueError("sweep needs two frequencies, start and end")
        start, end = pitches
        slope = (end - start) * rate / frames
        sound = np.sin(math.tau * (start * t + 0.5 * slope * t**2))
    elif preset == "chime":
        sound = np.zeros(frames)
        # Stagger attacks, letting earlier bells ring under later ones.
        for i, hz in enumerate(pitches):
            onset = round(frames * 0.6 * i / len(pitches))
            age = t[: frames - onset]
            phase = math.tau * hz * age
            bell = np.sin(phase)
            if 2.01 * hz < rate / 2:
                bell += 0.32 * np.sin(2.01 * phase) * np.exp(-5 * age)
            sound[onset:] += bell * (1 - np.exp(-300 * age)) * np.exp(-3.5 * age)
    else:
        harmonics = (1.0, 0.45, 0.23, 0.12) if preset == "horn" else (1.0,)
        sound = np.zeros(frames)
        for hz in pitches:
            for i, gain in enumerate(harmonics, 1):
                if hz * i < rate / 2:
                    sound += gain * np.sin(math.tau * hz * i * t)
    return sound[:, None]


def _run(command: list[str], data: bytes | None = None) -> bytes:
    result = subprocess.run(command, input=data, capture_output=True)
    if result.returncode:
        detail = result.stderr.decode(errors="replace").strip()
        raise ValueError(f"{Path(command[0]).name} failed: {detail or 'no audio produced'}")
    return result.stdout


def speak(text: str, voice: str | None, directory: Path, rate: int, limit: int | None) -> np.ndarray:
    if not text.strip():
        raise ValueError("provide text to speak")
    say = shutil.which("say")
    espeak = shutil.which("espeak-ng")
    wav = directory / "speech.wav"
    if say:
        try:
            source = directory / "speech.aiff"
            _run([say, "-o", str(source), *(["-v", voice] if voice else [])], text.encode())
            if not shutil.which("ffmpeg"):
                afconvert = shutil.which("afconvert")
                if not afconvert:
                    raise ValueError("converting AIFF needs ffmpeg or macOS afconvert")
                _run([afconvert, "-f", "WAVE", "-d", "LEI16", str(source), str(wav)])
                source = wav
            # say can exit successfully with a header and no frames.
            samples = decode(source, 0, None, rate, 1, limit)
            if not len(samples):
                raise ValueError("no speech frames produced")
            return samples
        except (ValueError, OSError) as exc:
            if voice or not espeak:
                raise ValueError(f"local say failed: {exc}") from exc
            print(f"WARNING: say failed ({exc}). Using local espeak-ng.", file=sys.stderr)
    if not espeak or voice:
        raise ValueError("local TTS requires macOS say or espeak-ng. --voice requires say.")
    _run([espeak, "--stdin", "-w", str(wav)], text.encode())
    return decode(wav, 0, None, rate, 1, limit)


def _read_pcm(path: Path, start: float, frames_out: int | None, rate: int, channels: int) -> np.ndarray:
    """Read unsigned 8-bit or signed little-endian 16/24/32-bit PCM with wave."""
    try:
        with wave.open(str(path), "rb") as src:
            src_rate, width, count = src.getframerate(), src.getsampwidth(), src.getnchannels()
            if width not in (1, 2, 3, 4) or not src_rate or src.getcomptype() != "NONE":
                raise wave.Error("unsupported PCM format")
            offset = round(start * src_rate)
            frames = src.getnframes() - offset
            if frames_out is not None:
                # Round up so upsampling cannot discard the lock overflow frame.
                frames = min(frames, (frames_out * src_rate + rate - 1) // rate)
            if frames <= 0:
                raise ValueError("no audio in requested interval")
            src.setpos(offset)
            raw = src.readframes(frames)
    except (wave.Error, EOFError, RuntimeError) as exc:
        raise ValueError("without ffmpeg, convert requires an 8/16/24/32-bit PCM WAV input") from exc
    if len(raw) != frames * width * count:
        raise ValueError("truncated PCM WAV")
    if width == 1:
        samples = np.frombuffer(raw, "u1").astype(float) - 128
    elif width == 3:
        # Left-align each signed 24-bit value in an int32 before sign extension.
        padded = np.zeros((len(raw) // 3, 4), dtype=np.uint8)
        padded[:, 1:] = np.frombuffer(raw, "u1").reshape(-1, 3)
        samples = padded.view("<i4").ravel() >> 8
    else:
        samples = np.frombuffer(raw, f"<i{width}")
    samples = samples.reshape(-1, count) / (1 << (8 * width - 1))
    if channels == 1:
        samples = samples.mean(axis=1, keepdims=True)
    elif count == 1:
        samples = samples.repeat(2, axis=1)
    elif count != 2:
        raise ValueError("use ffmpeg for multichannel to stereo, or omit --stereo for mono")
    if rate != src_rate:
        from scipy.signal import resample_poly

        samples = resample_poly(samples, rate, src_rate, axis=0)
    return samples[:frames_out]


def decode(
    path: Path, start: float, duration: float | None, rate: int, channels: int, limit: int | None
) -> np.ndarray:
    if not path.is_file():
        raise ValueError(f"expected a local audio file: {path}")
    # One extra output frame distinguishes a full lock file from an oversized one.
    frames = round(duration * rate) if duration is not None else None
    if frames == 0:
        raise ValueError("duration is shorter than one sample")
    if limit is not None:
        frames = min(frames, limit + 1) if frames is not None else limit + 1
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        return _read_pcm(path, start, frames, rate, channels)
    command = [ffmpeg, "-nostdin", "-v", "error", "-xerror", "-protocol_whitelist", "file"]
    if start:
        command += ["-ss", str(start)]
    command += ["-i", str(path.resolve()), "-map", "0:a:0"]
    if frames is not None:
        command += ["-af", f"aresample={rate},atrim=end_sample={frames}"]
    command += ["-ar", str(rate), "-ac", str(channels), "-f", "f32le", "pipe:1"]
    return np.frombuffer(_run(command), "<f4").reshape(-1, channels).copy()


def encode(
    path: Path, samples: np.ndarray, rate: int, normalize: bool, fade_in: float, fade_out: float
) -> None:
    if not len(samples) or not np.isfinite(samples).all():
        raise ValueError("no usable audio in requested interval")
    for seconds, data in ((fade_in, samples), (fade_out, samples[::-1])):
        length = min(len(data), round(seconds * rate))
        if length:
            data[:length] *= np.linspace(0, 1, length)[:, None]
    if normalize and (peak := np.max(np.abs(samples))):
        samples *= 10 ** (-1 / 20) / peak
    pcm = np.clip(np.rint(samples * 32768), -32768, 32767).astype("<i2").tobytes()
    channels = samples.shape[1]
    if path.suffix.lower() == ".mp3":
        ffmpeg = shutil.which("ffmpeg")
        if not ffmpeg:
            raise ValueError("MP3 output requires ffmpeg. Choose .wav for local PCM output.")
        _run(
            [
                ffmpeg,
                "-nostdin",
                "-v",
                "error",
                "-f",
                "s16le",
                "-ar",
                str(rate),
                "-ac",
                str(channels),
                "-i",
                "pipe:0",
                "-codec:a",
                "libmp3lame",
                "-ar",
                str(rate),
                "-q:a",
                "2",
                str(path),
            ],
            pcm,
        )
    else:
        with wave.open(str(path), "wb") as dst:
            dst.setparams((channels, 2, rate, 0, "NONE", "not compressed"))
            dst.writeframes(pcm)
