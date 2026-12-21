"""
Automatic backups: one copy of each profile a day, kept in <data>/backups/<profile>/.

A copy is only made when something changed since the last one, so the ones kept cover at least
KEEP different days of edits. The files are the same format as "Download a backup".
"""
import datetime
import hashlib
import json
import logging
import re
from pathlib import Path

from ..storage import read_json, write_json

logger = logging.getLogger(__name__)

KEEP = 10
# Files that make up one profile. Exchange rates are refetched, so they're left out.
PROFILE_FILES = ["accounts.json", "debts.json", "life_events.json", "settings.json",
                 "projections.json", "alternatives.json", "forecast_snapshots.json"]
# Rewritten just by opening the app, so on their own they don't count as a change.
IGNORED_CHANGES = {"forecast_snapshots.json"}

_NAME = re.compile(r"\d{4}-\d{2}-\d{2}_\d{6}\.json")


def build(data_dir: Path) -> dict:
    return {
        "app": "finance-tracker",
        "version": 1,
        "exported_at": datetime.datetime.now().isoformat(timespec="seconds"),
        "files": {name: read_json(data_dir / name) for name in PROFILE_FILES if (data_dir / name).exists()},
    }


def _fingerprint(backup: dict) -> str:
    files = {k: v for k, v in backup.get("files", {}).items() if k not in IGNORED_CHANGES}
    return hashlib.sha256(json.dumps(files, sort_keys=True, default=str).encode()).hexdigest()


def _has_data(backup: dict) -> bool:
    files = backup["files"]
    return bool(files.get("accounts.json", {}).get("accounts") or files.get("debts.json", {}).get("debts")
                or files.get("life_events.json", {}).get("events"))


def listing(folder: Path) -> list[Path]:
    """Newest first."""
    if not folder.exists():
        return []
    return sorted((p for p in folder.iterdir() if _NAME.fullmatch(p.name)), key=lambda p: p.name, reverse=True)


def backup_now(data_dir: Path, folder: Path, once_a_day: bool = True) -> Path | None:
    """Save a copy if anything changed. Returns the new file, or None when there was nothing to do."""
    existing = listing(folder)
    now = datetime.datetime.now()
    if once_a_day and existing and existing[0].name.startswith(now.strftime("%Y-%m-%d")):
        return None
    backup = build(data_dir)
    if not _has_data(backup):
        return None
    if existing:
        try:
            if _fingerprint(read_json(existing[0])) == _fingerprint(backup):
                return None
        except (ValueError, AttributeError):
            pass  # the last copy is unreadable, so make a fresh one
    path = folder / f"{now:%Y-%m-%d_%H%M%S}.json"
    write_json(path, backup)
    for old in listing(folder)[KEEP:]:
        old.unlink(missing_ok=True)
    return path


def restore(backup: dict, data_dir: Path) -> list[str]:
    restored = []
    for name, content in backup["files"].items():
        if name in PROFILE_FILES:
            write_json(data_dir / name, content)
            restored.append(name)
    return restored
