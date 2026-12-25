#!/usr/bin/env python3
"""Fetch Tesla's official custom wrap templates and resolve a model's template.

Examples:
  python3 scripts/fetch_templates.py --list
  python3 scripts/fetch_templates.py --model modely-2025-premium
  python3 scripts/fetch_templates.py --dest ./templates --model cybertruck
  python3 scripts/fetch_templates.py --source /path/to/custom-wraps --list
"""
from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from wrap_common import MODELS, REPO_URL  # noqa: E402

DEFAULT_DEST = Path(__file__).resolve().parent.parent / "templates"


def run_git(args: list[str], cwd: Path | None = None) -> None:
    subprocess.run(["git", *args], cwd=cwd, check=True)


def is_template_repo(path: Path) -> bool:
    return path.is_dir() and any((path / slug / "template.png").is_file() for slug in MODELS)


def ensure_repo(dest: Path, update: bool) -> Path:
    if is_template_repo(dest):
        if update and (dest / ".git").is_dir():
            print(f"Updating existing clone at {dest}", file=sys.stderr)
            run_git(["pull", "--ff-only"], cwd=dest)
        return dest
    if dest.exists() and any(dest.iterdir()):
        raise SystemExit(
            f"{dest} exists, is not empty, and does not look like a custom-wraps clone"
        )
    dest.parent.mkdir(parents=True, exist_ok=True)
    print(f"Cloning {REPO_URL} into {dest}", file=sys.stderr)
    run_git(["clone", "--depth", "1", REPO_URL, str(dest)])
    return dest


def resolve_model(repo: Path, model: str) -> Path:
    slug = model.strip().lower().replace("_", "-").replace(" ", "-")
    if slug not in MODELS:
        # Allow a unique partial match such as "premium" only if unambiguous.
        matches = [m for m in MODELS if slug in m]
        if len(matches) == 1:
            slug = matches[0]
        else:
            hint = ", ".join(matches) if matches else ", ".join(MODELS)
            raise SystemExit(f"unknown model {model!r}. Choose one of: {hint}")
    tpl = repo / slug / "template.png"
    if not tpl.is_file():
        raise SystemExit(f"template not found: {tpl}")
    return tpl


def list_models(repo: Path) -> None:
    print(f"{'slug':<26} {'vehicle':<36} template")
    for slug, name in MODELS.items():
        tpl = repo / slug / "template.png"
        status = str(tpl) if tpl.is_file() else "(missing)"
        if tpl.is_file():
            try:
                from PIL import Image
                with Image.open(tpl) as im:
                    status += f"  [{im.size[0]}x{im.size[1]}]"
            except Exception:
                pass
        print(f"{slug:<26} {name:<36} {status}")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dest", type=Path, default=DEFAULT_DEST,
                    help="directory for the clone (default: <skill>/templates)")
    ap.add_argument("--source", type=Path,
                    help="use an existing custom-wraps clone instead of downloading")
    ap.add_argument("--model", help="model folder slug, e.g. modely-2025-premium")
    ap.add_argument("--list", action="store_true", help="list all models and template paths")
    ap.add_argument("--update", action="store_true", help="git pull an existing clone")
    args = ap.parse_args()

    if args.source:
        repo = args.source.expanduser().resolve()
        if not is_template_repo(repo):
            raise SystemExit(f"{repo} does not look like a teslamotors/custom-wraps clone")
    else:
        repo = ensure_repo(args.dest.expanduser().resolve(), args.update)

    if args.model:
        print(resolve_model(repo, args.model))
    if args.list or not args.model:
        list_models(repo)
    return 0


if __name__ == "__main__":
    sys.exit(main())
