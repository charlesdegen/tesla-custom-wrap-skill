"""List supported vehicles or fetch Tesla's official wrap templates."""

from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path

from tesla_wrap.common import MODELS, REPO_URL

DEFAULT_DEST = Path("templates")


def run_git(args: list[str], cwd: Path | None = None) -> None:
    try:
        # Keep stdout machine-readable for template=$(tesla-wrap fetch --model ...).
        subprocess.run(["git", *args], cwd=cwd, check=True, stdout=sys.stderr)
    except FileNotFoundError as exc:
        raise SystemExit("git is required to download templates but was not found on PATH") from exc
    except subprocess.CalledProcessError as exc:
        raise SystemExit(f"git {' '.join(args)} failed with exit code {exc.returncode}") from exc


def is_template_repo(path: Path) -> bool:
    return path.is_dir() and any((path / slug / "template.png").is_file() for slug in MODELS)


def ensure_repo(dest: Path, update: bool) -> Path:
    if is_template_repo(dest):
        if update:
            if not (dest / ".git").exists():
                raise SystemExit(f"{dest} is not a Git checkout. Omit --update to use the local templates.")
            print(f"Updating existing clone at {dest}", file=sys.stderr)
            run_git(["pull", "--ff-only"], cwd=dest)
        return dest
    if dest.exists() and (not dest.is_dir() or any(dest.iterdir())):
        raise SystemExit(f"{dest} exists, is not empty, and does not look like a custom-wraps clone")
    dest.parent.mkdir(parents=True, exist_ok=True)
    print(f"Cloning {REPO_URL} into {dest}", file=sys.stderr)
    # Avoid downloading every example wrap and vehicle render.
    run_git(["clone", "--depth", "1", "--filter=blob:none", "--sparse", REPO_URL, str(dest)])
    run_git(
        ["sparse-checkout", "set", "--no-cone", "/README.md", "/*/README.md", "/*/template.png"], cwd=dest
    )
    return dest


def resolve_slug(model: str) -> str:
    slug = model.strip().lower().replace("_", "-").replace(" ", "-")
    if slug in MODELS:
        return slug
    matches = [m for m in MODELS if slug in m]
    if len(matches) == 1:
        return matches[0]
    hint = ", ".join(matches or MODELS)
    raise SystemExit(f"unknown model {model!r}. Choose one of: {hint}")


def resolve_model(repo: Path, model: str) -> Path:
    tpl = repo / resolve_slug(model) / "template.png"
    if not tpl.is_file():
        raise SystemExit(f"template not found: {tpl}")
    return tpl


def list_models(repo: Path) -> None:
    print(f"{'slug':<26} {'vehicle':<36} template")
    for slug, name in MODELS.items():
        tpl = repo / slug / "template.png"
        status = str(tpl) if tpl.is_file() else "(missing)"
        if tpl.is_file():
            from PIL import Image

            try:
                with Image.open(tpl) as im:
                    status += f"  [{im.size[0]}x{im.size[1]}]"
            except OSError:
                status += "  [unreadable]"
        print(f"{slug:<26} {name:<36} {status}")


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(description=__doc__)
    paths = ap.add_mutually_exclusive_group()
    paths.add_argument(
        "--dest", type=Path, default=DEFAULT_DEST, help="clone directory (default: ./templates)"
    )
    paths.add_argument("--source", type=Path, help="read existing templates without downloading")
    ap.add_argument("--model", help="print the template path for a slug, e.g. modely-2025-premium")
    ap.add_argument("--list", action="store_true", help="list vehicles and local files (alone works offline)")
    ap.add_argument("--update", action="store_true", help="fast-forward an existing clone")
    return ap


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    slug = resolve_slug(args.model) if args.model is not None else None
    repo = (args.source or args.dest).expanduser().resolve()
    if args.source:
        if args.update:
            parser.error("--source is read-only. Use --dest with --update for a Git checkout.")
        if not is_template_repo(repo):
            raise SystemExit(f"{repo} does not look like a teslamotors/custom-wraps clone")
    elif slug or args.update or not args.list:
        repo = ensure_repo(repo, args.update)

    if slug:
        print(resolve_model(repo, slug))
    if args.list or not slug:
        list_models(repo)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
