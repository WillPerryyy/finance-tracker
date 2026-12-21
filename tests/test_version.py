import json
from pathlib import Path

from backend.services import update_service
from backend.version import VERSION


def test_versions_match():
    package = json.loads((Path(__file__).parent.parent / "package.json").read_text(encoding="utf-8"))
    assert package["version"] == VERSION


def test_newer():
    assert update_service.is_newer("1.10.0", "1.9.9")
    assert not update_service.is_newer("1.1.0", "1.1.0")
    assert not update_service.is_newer("1.0.0", "1.1.0")
    assert not update_service.is_newer("nightly", "1.1.0")
    assert not update_service.is_newer(None, "1.1.0")


def test_setting_turns_checks_off(client, monkeypatch):
    async def latest():
        return "99.0.0"
    monkeypatch.setattr(update_service, "fetch_latest", latest)
    monkeypatch.setattr(update_service, "_cache", {"at": 0.0, "latest": None})
    assert client.get("/api/updates").json()["available"] is True
    client.put("/api/settings", json={"check_updates": False})
    assert client.get("/api/updates").json()["available"] is False
    assert client.get("/api/updates?force=true").json()["available"] is True


def test_offline_is_quiet(client, monkeypatch):
    async def fail():
        raise OSError
    monkeypatch.setattr(update_service, "fetch_latest", fail)
    monkeypatch.setattr(update_service, "_cache", {"at": 0.0, "latest": None})
    r = client.get("/api/updates").json()
    assert r["available"] is False and r["error"] is True
