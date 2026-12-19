"""Build a portable runtime archive using only the application and Vite's manifest."""

import hashlib
import json
import re
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = "static/dist/.vite/manifest.json"
RUNTIME = (
    "app.py",
    "backend/openapi.json",
    "nodes.example.json",
    "requirements.txt",
    "static/boards.json",
    "static/mark.svg",
    "templates/index.html",
    "LICENSE",
    "THIRD_PARTY.txt",
    "skills/nodeboard/SKILL.md",
    "skills/nodeboard/agents/openai.yaml",
    "skills/nodeboard/references/api.md",
    "skills/nodeboard/scripts/nodeboard.py",
    MANIFEST,
)


def runtime_files(root: Path) -> dict[str, Path]:
    """Select runtime code and referenced assets, excluding local state and stale bundles."""
    paths = {name: root / name for name in RUNTIME}
    paths["README.md"] = root / "docs/deployment.md"
    for folder in ("backend", "backend/api_routes", "backend/db", "backend/services"):
        for source in (root / folder).glob("*.py"):
            paths[source.relative_to(root).as_posix()] = source
    manifest = json.loads(paths[MANIFEST].read_bytes())
    if "frontend/main.ts" not in manifest or "style.css" not in manifest:
        raise ValueError("Build the frontend with npm run build first")
    for entry in manifest.values():
        asset = entry["file"]
        if not re.fullmatch(r"assets/[a-zA-Z0-9_.-]+\.(js|css)", asset):
            raise ValueError("Unexpected Vite output path")
        paths["static/dist/" + asset] = root / "static/dist" / asset
    for path in paths.values():
        if not path.is_file() or path.resolve() != path:
            raise ValueError(f"Missing or linked runtime file: {path.relative_to(root)}")
    return paths


def package(root: Path) -> Path:
    files = runtime_files(root.resolve())
    target = root / "dist" / "NodeBoard.zip"
    target.parent.mkdir(exist_ok=True)
    with TemporaryDirectory(dir=target.parent) as temp:
        pending = Path(temp) / target.name
        with ZipFile(pending, "w", compression=ZIP_DEFLATED) as output:
            for name, path in sorted(files.items()):
                item = ZipInfo("NodeBoard/" + name)
                item.external_attr = 0o100644 << 16
                output.writestr(item, path.read_bytes(), compress_type=ZIP_DEFLATED)
        with ZipFile(pending) as archive:
            if archive.testzip() is not None:
                raise ValueError("Runtime archive verification failed")
        pending.replace(target)
    return target


if __name__ == "__main__":
    bundle = package(ROOT)
    print(hashlib.sha256(bundle.read_bytes()).hexdigest(), bundle.relative_to(ROOT))
