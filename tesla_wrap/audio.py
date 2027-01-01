"""Create and validate Tesla lock sounds and Boombox files offline."""

from __future__ import annotations

import argparse
import json
import math
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import wave
from dataclasses import asdict, dataclass, field
from pathlib import Path

from tesla_wrap import _audio_pcm as pcm
from tesla_wrap._audio_usb import add_usb_parser, check_destination, export_usb

LOCK_NAME = "LockChime.wav"
LOCK_BYTES = 1_000_000  # exclusive, using decimal MB
LOCK_GUIDANCE = (
    "lock WAV must be under 1,000,000 bytes. Try mono, a lower --sample-rate, "
    "a shorter --duration or --auto-fit to shorten."
)
TARGETS = ("lock", "boombox")


@dataclass
class AudioReport:
    path: str
    target: str
    errors: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    bytes: int | None = None
    sample_rate: int | None = None
    channels: int | None = None
    bit_depth: int | None = None
    duration: float | None = None
    selectable: list[str] | None = None


def _name_errors(name: str, target: str) -> list[str]:
    if target == "lock":
        return [] if name == LOCK_NAME else [f"name must be exactly {LOCK_NAME} (case-sensitive)"]
    errors = []
    if Path(name).suffix.lower() not in (".wav", ".mp3"):
        errors.append("Boombox requires a .wav or .mp3 file")
    if not re.fullmatch(r"[A-Za-z0-9._-]+", name):
        errors.append("Boombox names may contain only ASCII letters, digits, periods, dashes and underscores")
    return errors


def _probe(path: Path, extension: str, report: AudioReport) -> None:
    """Inspect MP3 or other WAV encodings without allowing network protocols."""
    tool = shutil.which("ffprobe")
    if not tool:
        if extension == ".mp3":
            report.warnings.append("ffprobe unavailable. MP3 contents and duration unchecked.")
            return
        raise ValueError("cannot verify this WAV without ffprobe")
    fields = "format=format_name,duration:stream=codec_name,sample_rate,channels,bits_per_sample"
    query = subprocess.run(
        [
            tool,
            "-v",
            "error",
            "-protocol_whitelist",
            "file",
            "-select_streams",
            "a:0",
            "-show_entries",
            fields,
            "-of",
            "json",
            str(path.resolve()),
        ],
        capture_output=True,
    )
    info = json.loads(query.stdout) if not query.returncode else {}
    streams = info.get("streams")
    if not streams or info["format"]["format_name"] != extension[1:]:
        raise ValueError(f"expected readable {extension} audio")
    stream = streams[0]
    codec = stream.get("codec_name", "")
    if extension == ".mp3" and codec != "mp3":
        raise ValueError("expected MP3 audio")
    if report.target == "lock" and not re.match(r"pcm_[suf]\d+", codec):
        raise ValueError("lock WAV must contain PCM audio")
    report.sample_rate = int(stream.get("sample_rate", 0))
    report.channels = stream.get("channels")
    report.bit_depth = stream.get("bits_per_sample") or None
    if duration := info["format"].get("duration"):
        report.duration = float(duration)


def _inspect(path: Path, extension: str, report: AudioReport) -> None:
    if extension == ".mp3":
        _probe(path, extension, report)
        return
    try:
        with wave.open(str(path), "rb") as src:
            count = src.getnframes()
            if src.getcomptype() != "NONE":
                raise wave.Error("expected PCM audio")
            if not count or not src.getframerate():
                raise ValueError("WAV contains no playable frames")
            src.setpos(count - 1)
            if len(src.readframes(1)) != src.getnchannels() * src.getsampwidth():
                raise ValueError("truncated WAV data")
            report.sample_rate = src.getframerate()
            report.channels = src.getnchannels()
            report.bit_depth = src.getsampwidth() * 8
            report.duration = count / report.sample_rate
    except wave.Error as exc:
        # Python's wave module accepts integer PCM only. Other Boombox WAV
        # encodings and WAVE_FORMAT_EXTENSIBLE on Python <3.12 need a probe.
        if "unknown format" not in str(exc):
            raise ValueError(f"invalid WAV: {exc}") from exc
        _probe(path, extension, report)


def validate_file(path: Path, target: str, *, name: str | None = None) -> AudioReport:
    """Check the bytes at path using the eventual USB filename when staging."""
    name = name or path.name
    report = AudioReport(str(path), target, _name_errors(name, target))
    try:
        if not path.is_file():
            raise ValueError("local file not found")
        report.bytes = path.stat().st_size
        if target == "lock" and report.bytes >= LOCK_BYTES:
            report.errors.append(LOCK_GUIDANCE)
        if report.bytes == 0:
            report.errors.append("file is empty")
        if not report.errors:
            _inspect(path, Path(name).suffix.lower(), report)
    except (EOFError, OSError, ValueError, RuntimeError, struct.error, wave.Error) as exc:
        report.errors.append(str(exc) or "incomplete audio file")
    if report.sample_rate is not None and report.sample_rate not in (44100, 48000):
        report.warnings.append(f"unusual sample rate {report.sample_rate} Hz. The default is 44100 Hz.")
    if target == "lock" and report.bit_depth not in (None, 16):
        report.warnings.append("16-bit PCM is recommended for lock sounds")
    if report.duration is not None:
        if target == "lock" and not 1 <= report.duration <= 5:
            report.warnings.append("recommended lock duration is 1–5 seconds")
        if target == "boombox" and report.duration > 5:
            report.warnings.append("in Park the horn plays only the first five seconds")
    return report


def validate_folder(folder: Path) -> AudioReport:
    report = AudioReport(str(folder), "boombox")
    valid_names = []
    audio_count = 0
    for path in sorted(folder.iterdir(), key=lambda p: (p.name.casefold(), p.name)):
        if path.is_dir():
            report.warnings.append(f"skipped nested folder {path.name}. Place sounds directly in Boombox/.")
            continue
        item = validate_file(path, "boombox")
        report.errors.extend(f"{path.name}: {msg}" for msg in item.errors)
        report.warnings.extend(f"{path.name}: {msg}" for msg in item.warnings)
        if path.suffix.lower() in (".wav", ".mp3"):
            audio_count += 1
        if not item.errors:
            valid_names.append(path.name)
    report.selectable = valid_names[:5]
    if audio_count > 5:
        report.warnings.append("only the first five files alphabetically are selectable")
    if not audio_count:
        report.warnings.append("no Boombox sounds found")
    return report


def _display(report: AudioReport, as_json: bool = False) -> int:
    ok = not report.errors
    if as_json:
        print(json.dumps({"ok": ok, **asdict(report)}, indent=2))
    else:
        details = f" ({report.bytes} bytes)" if report.bytes is not None else ""
        if report.duration is not None:
            details += f" {report.duration:.3f} s at {report.sample_rate} Hz"
        print(f"{'PASS' if ok else 'FAIL'} {report.path}{details}")
        for error in report.errors:
            print(f"  ERROR: {error}")
        for warning in report.warnings:
            print(f"  WARNING: {warning}")
        if report.selectable:
            print("  Selectable: " + ", ".join(report.selectable))
    return int(not ok)


def _create(args: argparse.Namespace) -> int:
    lock = args.target == "lock"
    output = args.output
    if not output:
        if not lock:
            raise ValueError("provide -o NAME.wav or -o NAME.mp3 for Boombox")
        output = Path(LOCK_NAME)
    if errors := _name_errors(output.name, args.target):
        raise ValueError(". ".join(errors))
    check_destination(output)
    if output.exists() or output.is_symlink():
        raise ValueError(f"refusing to overwrite {output}. Choose a fresh output path.")
    if args.auto_fit and not lock:
        raise ValueError("--auto-fit is only for the lock sound byte limit")
    if args.sample_rate <= 0:
        raise ValueError("--sample-rate must be positive")
    for seconds in (args.start, args.fade_in, args.fade_out):
        if not math.isfinite(seconds) or seconds < 0:
            raise ValueError("start and fade times must be finite, nonnegative seconds")
    if args.duration is not None and (not math.isfinite(args.duration) or args.duration <= 0):
        raise ValueError("--duration must be finite and positive")

    rate = args.sample_rate
    channels = 2 if args.stereo else 1
    # wave writes a 44-byte RIFF header and two bytes per channel per frame.
    limit = (LOCK_BYTES - 1 - 44) // (channels * 2) if lock else None
    with tempfile.TemporaryDirectory() as scratch:
        work = Path(scratch)
        if args.command == "speak":
            samples = pcm.speak(args.text, args.voice, work, rate, limit)
        elif args.command == "convert":
            samples = pcm.decode(args.input, args.start, args.duration, rate, channels, limit)
        else:
            frames = round(args.duration * rate)
            if limit is not None:
                frames = min(frames, limit + 1)
            samples = pcm.synthesize(args.preset, args.notes, frames, rate)
        if limit is not None and len(samples) > limit:
            if not args.auto_fit:
                raise ValueError(LOCK_GUIDANCE)
            samples = samples[:limit]
            args.fade_out = max(args.fade_out, 0.01)
            print(f"WARNING: shortened lock sound to {limit / rate:.6f} s", file=sys.stderr)
        staged = work / output.name
        pcm.encode(staged, samples, rate, args.normalize, args.fade_in, args.fade_out)
        report = validate_file(staged, args.target)
        if report.errors:
            raise ValueError(". ".join(report.errors))
        output.parent.mkdir(parents=True, exist_ok=True)
        with staged.open("rb") as src, output.open("xb") as dst:
            shutil.copyfileobj(src, dst)
    report.path = str(output)
    return _display(report)


def _target(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("--target", choices=TARGETS, default="lock", help="default: lock")


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="tesla-wrap audio", description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    synth = sub.add_parser("synth", help="synthesize a chime, beep, sweep or horn-like tone")
    synth.add_argument("--preset", choices=pcm.PRESETS, default="chime")
    synth.add_argument(
        "--notes", "--frequencies", nargs="+", help="pitches in Hz or note names, e.g. C5 E5 G5 or 440 660"
    )
    synth.add_argument("--duration", type=float, default=2.0, help="total seconds (default: 2)")
    synth.add_argument("--fade-in", type=float, default=0.01, help="seconds (default: 0.01)")
    synth.add_argument("--fade-out", type=float, default=0.08, help="seconds (default: 0.08)")
    synth.set_defaults(stereo=False, normalize=True, start=0)
    convert = sub.add_parser("convert", help="trim and convert a local audio clip")
    convert.add_argument("input", type=Path)
    convert.add_argument("--start", type=float, default=0, help="start time in seconds")
    convert.add_argument("--duration", type=float, help="seconds to keep from the start time")
    convert.add_argument("--stereo", action="store_true", help="output stereo (default: mono)")
    speak = sub.add_parser("speak", help="render text with macOS say or local espeak-ng")
    speak.add_argument("text")
    speak.add_argument("--voice", help="locally available say voice")
    speak.set_defaults(stereo=False, duration=None, start=0)
    for command in (convert, speak):
        command.add_argument("--normalize", action="store_true", help="normalize PCM peak to -1 dBFS")
        command.set_defaults(fade_in=0, fade_out=0)
    for command in (synth, convert, speak):
        _target(command)
        command.add_argument("-o", "--output", type=Path, help="new LockChime.wav or Boombox .wav/.mp3")
        command.add_argument("--sample-rate", type=int, default=44100, help="Hz (default: 44100)")
        command.add_argument("--auto-fit", action="store_true", help="allow shortening to fit lock byte cap")
    validate = sub.add_parser("validate", help="check a sound or a Boombox folder")
    _target(validate)
    validate.add_argument("path", type=Path)
    validate.add_argument("--json", action="store_true", help="print a machine-readable report")
    add_usb_parser(sub)
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        if args.command == "usb":
            return export_usb(args)
        if args.command == "validate":
            if args.target == "boombox" and args.path.is_dir():
                report = validate_folder(args.path)
            else:
                report = validate_file(args.path, args.target)
            return _display(report, args.json)
        return _create(args)
    except (OSError, ValueError, OverflowError, struct.error, wave.Error) as exc:
        print(f"tesla-wrap audio {args.command}: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
