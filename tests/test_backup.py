import json

import pytest

from backend.services import backup_service as bs


def save(folder, value):
    (folder / "accounts.json").write_text(json.dumps({"accounts": [{"id": "a", "name": "A", "value": value}]}))


@pytest.fixture
def data(tmp_path):
    d = tmp_path / "data"
    d.mkdir()
    return d


def test_one_a_day_and_only_when_changed(data, tmp_path):
    out = tmp_path / "b"
    save(data, 1)
    assert bs.backup_now(data, out)
    save(data, 2)
    assert bs.backup_now(data, out) is None                      # already have today's
    assert len(bs.listing(out)) == 1
    bs.listing(out)[0].rename(out / "2020-01-01_120000.json")
    assert bs.backup_now(data, out)                              # changed since the last one
    bs.listing(out)[0].rename(out / "2020-01-02_120000.json")
    assert bs.backup_now(data, out) is None                      # unchanged


def test_empty_profile_is_skipped(data, tmp_path):
    (data / "accounts.json").write_text('{"accounts": []}')
    assert bs.backup_now(data, tmp_path / "b") is None


def test_keeps_the_newest_ten_and_leaves_other_files(data, tmp_path):
    out = tmp_path / "b"
    out.mkdir()
    for d in range(1, 13):
        (out / f"2020-01-{d:02d}_120000.json").write_text("{}")
    (out / "notes.txt").write_text("mine")
    save(data, 1)
    bs.backup_now(data, out)
    kept = [p.name for p in bs.listing(out)]
    assert len(kept) == 10 and kept[-1] == "2020-01-04_120000.json"
    assert (out / "notes.txt").exists()


def test_restore_round_trip(client):
    client.post("/api/accounts", json={"name": "First", "value": 100})
    backup = client.get("/api/backup").json()
    client.post("/api/accounts", json={"name": "Second", "value": 200})
    client.post("/api/backup/restore", json=backup)
    assert [a["name"] for a in client.get("/api/accounts").json()] == ["First"]
    # What was replaced was kept, and can be brought back
    auto = client.get("/api/backup/automatic").json()["backups"]
    assert auto[0]["accounts"] == 2
    assert client.post(f"/api/backup/automatic/{auto[0]['id']}/restore").status_code == 200
    assert len(client.get("/api/accounts").json()) == 2


def test_backup_ids_cannot_leave_the_folder(client):
    client.post("/api/accounts", json={"name": "A", "value": 1})
    for bad in ["%2e%2e", "..%2f..%2faccounts", "nope"]:
        assert 400 <= client.post(f"/api/backup/automatic/{bad}/restore").status_code < 500
    assert len(client.get("/api/accounts").json()) == 1


def test_bad_file_is_refused(client):
    assert client.post("/api/backup/restore", json={"app": "other"}).status_code == 400


def test_deleting_a_profile_removes_its_copies(client):
    pid = client.post("/api/profiles", json={"name": "Sam"}).json()["id"]
    client.post(f"/api/profiles/{pid}/activate")
    client.post("/api/accounts", json={"name": "A", "value": 1})
    from backend.api.profiles import backup_all_profiles
    backup_all_profiles()
    folder = client.data_dir / "backups" / pid
    assert len(list(folder.iterdir())) == 1
    client.delete(f"/api/profiles/{pid}")
    assert not folder.exists()
