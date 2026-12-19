"""Installation-specific administrator credentials, including unattended startup."""

from pathlib import Path

import pytest

import app
from backend.db.database import connection
from backend.services.accounts import Accounts
from backend.services.bookings import RequestError


def test_first_launch_with_file_and_existing_database(tmp_path: Path) -> None:
    file = tmp_path / "admin.password"
    file.write_text("first-installation\n")
    path = tmp_path / "accounts.sqlite"

    def load() -> str:
        return app.initial_admin_password(file)

    store = Accounts(path, load)
    store.verify("first-installation")
    file.unlink()
    reopened = Accounts(path, load)
    reopened.verify("first-installation")
    with pytest.raises(RequestError):
        reopened.verify("wrong-password")


def test_seed_is_unique_and_invalid_input_can_be_retried(tmp_path: Path) -> None:
    salts = set()
    for name in ["first", "second"]:
        path = tmp_path / name
        with pytest.raises(ValueError, match="8 至 128"):
            Accounts(path, lambda: "short")
        Accounts(path, lambda: "same-fixture-input")
        with connection(path) as db:
            salt, digest = db.execute("SELECT salt, digest FROM administrator").fetchone()
            assert digest != b"same-fixture-input"
            salts.add(salt)
    assert len(salts) == 2


def test_prompt_requires_matching_input(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(app.sys.stdin, "isatty", lambda: True)
    entries = iter(["first-pass", "mismatch", "correct-pass", "correct-pass"])
    monkeypatch.setattr(app, "getpass", lambda prompt: next(entries))
    with pytest.raises(ValueError, match="不一致"):
        app.initial_admin_password()
    assert app.initial_admin_password() == "correct-pass"


def test_noninteractive_startup_needs_file(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(app.sys.stdin, "isatty", lambda: False)
    with pytest.raises(ValueError, match="admin-password-file"):
        app.initial_admin_password()
    with pytest.raises(ValueError, match="无法读取"):
        app.initial_admin_password(tmp_path / "missing")
