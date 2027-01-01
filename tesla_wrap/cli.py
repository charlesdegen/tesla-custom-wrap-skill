"""Unified tesla-wrap command line."""

from __future__ import annotations

import argparse
import sys
from importlib import import_module

from tesla_wrap import __version__

COMMANDS = {
    "fetch": "list vehicles or download official templates",
    "convert": "convert an image into a wrap",
    "validate": "check wrap, decal or plate PNGs",
    "preview": "render a labeled preview sheet",
    "preview3d": "build an interactive 3D preview HTML file",
    "panels": "inspect UV islands or place artwork on panels",
    "holiday": "generate a holiday wrap, decal and plate pack",
    "data": "generate topo, starmap or waveform wraps",
    "audio": "create and check lock chimes, Boombox sounds and local USB exports",
}


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(
        prog="tesla-wrap",
        description="Create Tesla Paint Shop wraps, lock chimes and Boombox sounds.",
        epilog="Use tesla-wrap COMMAND --help for options. Start with tesla-wrap fetch --list.",
    )
    ap.add_argument("--version", action="version", version=f"%(prog)s {__version__}")
    sub = ap.add_subparsers(dest="command", required=True)
    for command, help_text in COMMANDS.items():
        sub.add_parser(command, help=help_text, add_help=False)
    return ap


def main(argv: list[str] | None = None) -> int:
    args = list(sys.argv[1:] if argv is None else argv)
    parser = build_parser()
    if not args or args[0] in ("-h", "--help"):
        parser.print_help()
        return 0

    # Parse only the command here. Each module owns its options and help.
    command = parser.parse_args(args[:1]).command
    module = import_module(f"tesla_wrap.{command}")
    try:
        return module.main(args[1:])
    except BrokenPipeError:
        return 0
    except (OSError, RuntimeError, ValueError) as exc:
        raise SystemExit(f"tesla-wrap {command}: {exc}") from exc


if __name__ == "__main__":
    raise SystemExit(main())
