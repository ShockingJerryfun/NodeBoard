"""Packaging must not collect site configuration, temporary files or unrelated assets."""

import json
from pathlib import Path
from zipfile import ZipFile

import pytest

from tools.package_release import MANIFEST, RUNTIME, package


@pytest.fixture
def project(tmp_path: Path) -> Path:
    for name in (
        *RUNTIME,
        "docs/deployment.md",
        "backend/services/accounts.py",
        "static/dist/assets/app.js",
        "static/dist/assets/style.css",
    ):
        path = tmp_path / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("fixture")
    (tmp_path / MANIFEST).write_text(
        json.dumps(
            {
                "frontend/main.ts": {"file": "assets/app.js"},
                "style.css": {"file": "assets/style.css"},
            }
        )
    )
    return tmp_path


def test_reproducible_runtime_only(project: Path) -> None:
    for name in (
        "nodes.json",
        "admin.password",
        ".env",
        "state/accounts.sqlite",
        "state/calendar.sqlite",
        "static/dist/assets/old.js",
        "backend/local.json",
    ):
        path = project / name
        path.parent.mkdir(exist_ok=True)
        path.write_text("local-only")
    archive = package(project)
    with ZipFile(archive) as bundle:
        assert "NodeBoard/backend/services/accounts.py" in bundle.namelist()
        assert "NodeBoard/static/dist/assets/app.js" in bundle.namelist()
        assert "NodeBoard/README.md" in bundle.namelist()
        for name in ("LICENSE", "THIRD_PARTY.txt"):
            assert bundle.read("NodeBoard/" + name) == (project / name).read_bytes()
        assert all(b"local-only" not in bundle.read(name) for name in bundle.namelist())
    initial = archive.read_bytes()
    assert package(project).read_bytes() == initial


def test_missing_asset_preserves_previous_package(project: Path) -> None:
    archive = package(project)
    before = archive.read_bytes()
    (project / "static/dist/assets/app.js").unlink()
    with pytest.raises(ValueError, match="app.js"):
        package(project)
    assert archive.read_bytes() == before
