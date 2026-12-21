import datetime

from fastapi import APIRouter, HTTPException

from ..config import get_data_dir
from ..services import backup_service
from ..storage import read_json
from .profiles import active_backup_dir

router = APIRouter(prefix="/api/backup", tags=["backup"])


def _check(body: dict) -> None:
    if body.get("app") != "finance-tracker" or not isinstance(body.get("files"), dict):
        raise HTTPException(400, "That file isn't a Finance Tracker backup.")


def _restore(body: dict) -> dict:
    _check(body)
    # Keep a copy of what's about to be replaced, even if today's automatic copy already exists.
    backup_service.backup_now(get_data_dir(), active_backup_dir(), once_a_day=False)
    return {"restored": backup_service.restore(body, get_data_dir())}


@router.get("")
def export_backup() -> dict:
    return backup_service.build(get_data_dir())


@router.post("/restore")
def restore_backup(body: dict) -> dict:
    return _restore(body)


@router.get("/automatic")
def list_automatic() -> dict:
    out = []
    for p in backup_service.listing(active_backup_dir()):
        try:
            accounts = len(read_json(p)["files"].get("accounts.json", {}).get("accounts", []))
        except (ValueError, KeyError, AttributeError):
            continue
        made = datetime.datetime.strptime(p.stem, "%Y-%m-%d_%H%M%S")
        out.append({"id": p.stem, "made_at": made.isoformat(), "accounts": accounts})
    return {"backups": out, "keep": backup_service.KEEP, "folder": str(active_backup_dir())}


@router.post("/automatic/{backup_id}/restore")
def restore_automatic(backup_id: str) -> dict:
    # Matched against the listing, so the id can never point outside the backup folder.
    path = next((p for p in backup_service.listing(active_backup_dir()) if p.stem == backup_id), None)
    if path is None:
        raise HTTPException(404, "That backup no longer exists.")
    return _restore(read_json(path))
