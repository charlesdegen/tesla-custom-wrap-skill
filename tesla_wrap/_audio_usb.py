"""Stage local files for manual USB transfer."""

from __future__ import annotations

import argparse
import re
import shutil
import sys
from pathlib import Path

from tesla_wrap.validate import validate_wrap_file


def add_usb_parser(sub: argparse._SubParsersAction) -> None:
    parser = sub.add_parser("usb", help="stage a local USB export for manual transfer")
    parser.add_argument("-o", "--output", type=Path, required=True, help="new or empty local directory")
    parser.add_argument("--wrap", type=Path, help="wrap PNG to validate and stage under Wraps/")
    parser.add_argument("--template", type=Path, help="optional template for checking --wrap panel coverage")
    parser.add_argument("--lock", type=Path, help="PCM WAV to stage as LockChime.wav")
    parser.add_argument(
        "--boombox", type=Path, nargs="+", action="extend", default=[], help="WAV or MP3 files in order"
    )
    parser.add_argument("--prefix", action="store_true", help="number Boombox files in input order")
    parser.add_argument(
        "--split-boombox-usb", action="store_true", help="stage Main/ and BoomboxUSB/ for separate drives"
    )


def _boombox_names(paths: list[Path], prefix: bool) -> list[str]:
    names = []
    seen: set[str] = set()
    width = max(2, len(str(len(paths))))
    for i, path in enumerate(paths, 1):
        stem = re.sub(r"[^A-Za-z0-9._-]+", "_", path.stem).lstrip(".") or "sound"
        number = f"{i:0{width}d}-" if prefix else ""
        name = number + stem + path.suffix.lower()
        if name.casefold() in seen:
            raise ValueError(f"duplicate Boombox name {name!r} after sanitizing, use --prefix")
        seen.add(name.casefold())
        names.append(name)
    return names


def _check_files(files: list[tuple[Path, Path]], template: Path | None) -> None:
    """Check every source and its eventual name before creating any output."""
    from tesla_wrap.audio import validate_file

    for src, dest in files:
        if not src.is_file():
            raise ValueError(f"expected a regular file: {src}")
        if dest.parent.name == "Wraps":
            _, errors, warnings, _, _ = validate_wrap_file(src, template)
        else:
            target = "boombox" if dest.parent.name == "Boombox" else "lock"
            result = validate_file(src, target, name=dest.name)
            errors, warnings = result.errors, result.warnings
        for msg in warnings:
            print(f"WARNING: {src}: {msg}", file=sys.stderr)
        if errors:
            raise ValueError(f"{src}: " + "; ".join(errors))


def check_destination(destination: Path) -> None:
    """Reject mount roots and common removable-media paths, including symlinks."""
    path = destination.resolve()
    if path.is_mount() or any(path.is_relative_to(p) for p in ("/Volumes", "/media", "/run/media", "/dev")):
        raise ValueError("choose a local workspace for staging. Transfer to USB manually.")


def export_usb(args: argparse.Namespace) -> int:
    check_destination(args.output)
    root = args.output.resolve()
    if root.exists() and (not root.is_dir() or any(root.iterdir())):
        raise ValueError(f"refusing to overwrite {root}, choose a new or empty directory")
    if not (args.wrap or args.lock or args.boombox):
        raise ValueError("provide --wrap, --lock or --boombox")
    if args.template and not args.wrap:
        raise ValueError("--template requires --wrap")
    if args.split_boombox_usb and not args.boombox:
        raise ValueError("--split-boombox-usb requires --boombox")

    split = args.split_boombox_usb
    main = Path("Main" if split else ".")
    box = Path("BoomboxUSB" if split else ".") / "Boombox"
    files: list[tuple[Path, Path]] = []
    readme = ["Keep this README on your computer. Copy only the listed payloads to USB."]
    if split:
        readme.append("Copy the contents of each top-level directory to the root of a separate drive.")
    if args.wrap:
        files.append((args.wrap, main / "Wraps" / args.wrap.with_suffix(".png").name))
        readme.append("Copy Wraps/ to the root. In Park, open Toybox > Paint Shop > Wraps.")
    if args.lock or args.boombox:
        readme.append("Custom audio requires the Pedestrian Warning System (PWS).")
    if args.lock:
        files.append((args.lock, main / "LockChime.wav"))
        readme.append("Copy LockChime.wav to the root. Select Toybox > Boombox > Lock Sound > USB.")
    if args.boombox:
        names = _boombox_names(args.boombox, args.prefix)
        files.extend((src, box / name) for src, name in zip(args.boombox, names, strict=True))
        readme.extend(
            [
                "Copy Boombox/ as the only folder on its drive. Do not share with Dashcam.",
                "In Park, use the Toybox > Boombox dropdown. The horn plays the first five seconds.",
                "Only the first five files alphabetically are selectable.",
            ]
        )
        if not split and (args.wrap or args.lock):
            warning = (
                "Tesla specifies only one folder on a Boombox USB. This mixed layout may not work. "
                "Use --split-boombox-usb for separate drives."
            )
            print(f"WARNING: {warning}", file=sys.stderr)
            readme.append(warning)
        if len(names) > 5:
            print(
                "WARNING: Only the first five Boombox files alphabetically are selectable.", file=sys.stderr
            )

    _check_files(files, args.template)
    readme.append("")
    for src, dest in files:
        out = root / dest
        out.parent.mkdir(parents=True, exist_ok=True)
        with src.open("rb") as reader, out.open("xb") as writer:
            shutil.copyfileobj(reader, writer)
        readme.append(dest.as_posix())
    with (root / "README.txt").open("x", encoding="utf-8") as manifest:
        manifest.write("\n".join(readme) + "\n")
    print(f"Staged {len(files)} files in {root}. See README.txt for manual transfer.")
    return 0
