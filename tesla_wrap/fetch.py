"""Fetch Tesla's official custom wrap templates and resolve a model's template."""

from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path

from tesla_wrap.common import MODELS, REPO_URL

DEFAULT_DEST = Path(__file__).resolve().parent.parent / "templates"


def run_git(args: list[str], cwd: Path | None = None) -> None:
    try:
        subprocess.run(["git", *args], cwd=cwd, check=True)
    except FileNotFoundError as exc:
        raise SystemExit("git is required to download templates but was not found on PATH") from exc
    except subprocess.CalledProcessError as exc:
        raise SystemExit(f"git {' '.join(args)} failed with exit code {exc.returncode}") from exc


def is_template_repo(path: Path) -> bool:
    return path.is_dir() and any((path / slug / "template.png").is_file() for slug in MODELS)


def ensure_repo(dest: Path, update: bool) -> Path:
    if is_template_repo(dest):
        if update and (dest / ".git").is_dir():
            print(f"Updating existing clone at {dest}", file=sys.stderr)
            run_git(["pull", "--ff-only"], cwd=dest)
        return dest
    if dest.exists() and any(dest.iterdir()):
        raise SystemExit(f"{dest} exists, is not empty, and does not look like a custom-wraps clone")
    dest.parent.mkdir(parents=True, exist_ok=True)
    print(f"Cloning {REPO_URL} into {dest}", file=sys.stderr)
    run_git(["clone", "--depth", "1", REPO_URL, str(dest)])
    return dest


def resolve_model(repo: Path, model: str) -> Path:
    slug = model.strip().lower().replace("_", "-").replace(" ", "-")
    if slug not in MODELS:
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


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument(
        "--dest",
        type=Path,
        default=DEFAULT_DEST,
        help="directory for the clone (default: <skill>/templates)",
    )
    ap.add_argument("--source", type=Path, help="use an existing custom-wraps clone instead of downloading")
    ap.add_argument("--model", help="model folder slug, e.g. modely-2025-premium")
    ap.add_argument("--list", action="store_true", help="list all models and template paths")
    ap.add_argument("--update", action="store_true", help="git pull an existing clone")
    return ap


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)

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
    raise SystemExit(main())
