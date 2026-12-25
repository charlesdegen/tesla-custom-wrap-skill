from __future__ import annotations

from pathlib import Path
from unittest.mock import patch

import pytest
from tesla_wrap.fetch import ensure_repo, main, resolve_model

from conftest import write_square_template


def _fake_repo(root: Path) -> Path:
    write_square_template(root / "modely-2025-premium" / "template.png")
    write_square_template(root / "modely-2025-performance" / "template.png")
    write_square_template(root / "model3" / "template.png")
    return root


def test_source_and_partial_ambiguous(tmp_path: Path, capsys):
    repo = _fake_repo(tmp_path / "custom-wraps")
    rc = main(["--source", str(repo), "--model", "model3"])
    assert rc == 0
    out = capsys.readouterr().out
    assert "model3" in out
    with pytest.raises(SystemExit) as exc:
        resolve_model(repo, "modely-2025")
    assert "unknown model" in str(exc.value)
    path = resolve_model(repo, "model3")
    assert path.name == "template.png"


def test_nonempty_non_clone(tmp_path: Path):
    dest = tmp_path / "templates"
    dest.mkdir()
    (dest / "readme.txt").write_text("not a clone", encoding="utf-8")
    with pytest.raises(SystemExit) as exc:
        ensure_repo(dest, update=False)
    assert "does not look like" in str(exc.value)


def test_mocked_clone(tmp_path: Path):
    dest = tmp_path / "templates"

    def fake_run(cmd, cwd=None, check=True, stdout=None):
        dest.mkdir(parents=True, exist_ok=True)
        write_square_template(dest / "model3" / "template.png")

        class R:
            returncode = 0

        return R()

    with patch("tesla_wrap.fetch.subprocess.run", side_effect=fake_run):
        repo = ensure_repo(dest, update=False)
    assert (repo / "model3" / "template.png").is_file()


def test_local_list_and_bad_slug_never_clone(tmp_path, monkeypatch, capsys):
    monkeypatch.chdir(tmp_path)
    with patch("tesla_wrap.fetch.run_git") as git:
        assert main(["--list"]) == 0
        assert "cybertruck" in capsys.readouterr().out
        with pytest.raises(SystemExit, match="unknown model"):
            main(["--model", "modely-2025"])
        git.assert_not_called()
    assert not (tmp_path / "templates").exists()


def test_default_destination_is_callers_workspace(tmp_path, monkeypatch, capsys):
    monkeypatch.chdir(tmp_path)
    repo = _fake_repo(tmp_path / "templates")
    with patch("tesla_wrap.fetch.run_git") as git:
        assert main(["--model", "model3"]) == 0
        assert Path(capsys.readouterr().out.strip()) == (repo / "model3/template.png").resolve()
        git.assert_not_called()


def test_source_is_read_only(tmp_path):
    repo = _fake_repo(tmp_path / "custom-wraps")
    with patch("tesla_wrap.fetch.run_git") as git:
        with pytest.raises(SystemExit):
            main(["--source", str(repo), "--update"])
        with pytest.raises(SystemExit, match="not a Git checkout"):
            main(["--dest", str(repo), "--update"])
        git.assert_not_called()
