"""Unified tesla-wrap command line."""

from __future__ import annotations

import argparse
import sys

from tesla_wrap import convert, data, fetch, holiday, panels, preview, preview3d, validate


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(
        prog="tesla-wrap",
        description="Create, convert, validate, and preview Tesla Paint Shop wraps.",
    )
    sub = ap.add_subparsers(dest="command", required=True)

    sub.add_parser("fetch", help="download official templates", add_help=False)
    sub.add_parser("convert", help="convert an image into a wrap", add_help=False)
    sub.add_parser("validate", help="validate wrap, decal, or plate PNGs", add_help=False)
    sub.add_parser("preview", help="render a labeled preview sheet", add_help=False)
    sub.add_parser("preview3d", help="build an interactive 3D preview HTML file", add_help=False)
    sub.add_parser("panels", help="inspect UV islands or place artwork on panels", add_help=False)
    sub.add_parser("holiday", help="generate a holiday wrap, decal, and plate pack", add_help=False)

    data_p = sub.add_parser("data", help="generate topo, starmap, or waveform wraps", add_help=False)
    data_p.add_argument("kind", nargs="?", choices=("topo", "starmap", "waveform"))
    return ap


def main(argv: list[str] | None = None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    if not argv or argv[0] in ("-h", "--help"):
        build_parser().print_help()
        print(
            "\nSubcommands forward their own flags. Examples:\n"
            "  tesla-wrap fetch --list\n"
            "  tesla-wrap convert --input art.jpg --template T.png -o output/My_Wrap.png\n"
            "  tesla-wrap validate output/My_Wrap.png --template T.png\n"
            "  tesla-wrap preview output/My_Wrap.png --template T.png -o output/preview.png\n"
            "  tesla-wrap data topo --template T.png -o output/Topo.png --seed 7\n"
        )
        return 0

    command, rest = argv[0], argv[1:]
    dispatch = {
        "fetch": fetch.main,
        "convert": convert.main,
        "validate": validate.main,
        "preview": preview.main,
        "preview3d": preview3d.main,
        "panels": panels.main,
        "holiday": holiday.main,
        "data": data.main,
    }
    if command not in dispatch:
        build_parser().print_help()
        raise SystemExit(f"unknown command {command!r}")
    if rest[:1] in (["-h"], ["--help"]) or not rest and command != "fetch":
        # Let the subcommand print its own help, including `data --help`.
        if command == "data" and (not rest or rest[0] in ("-h", "--help")):
            return data.main(["--help"])
        if rest[:1] in (["-h"], ["--help"]):
            return dispatch[command](["--help"])
    try:
        return dispatch[command](rest)
    except BrokenPipeError:
        return 0


if __name__ == "__main__":
    raise SystemExit(main())
