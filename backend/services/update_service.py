"""Looks up the newest release on GitHub. Sends nothing about the user or their data."""
import re
import time

import httpx

from ..version import VERSION

REPO = "WillPerryyy/finance-tracker"
RELEASES_URL = f"https://github.com/{REPO}/releases/latest"
CACHE_SECONDS = 6 * 3600

_cache: dict = {"at": 0.0, "latest": None}


def parse_version(text: str | None) -> tuple[int, ...] | None:
    m = re.fullmatch(r"v?(\d+)\.(\d+)\.(\d+)", (text or "").strip())
    return tuple(int(x) for x in m.groups()) if m else None


def is_newer(latest: str | None, current: str = VERSION) -> bool:
    a, b = parse_version(latest), parse_version(current)
    return a is not None and b is not None and a > b


async def fetch_latest() -> str | None:
    async with httpx.AsyncClient(timeout=8) as client:
        resp = await client.get(
            f"https://api.github.com/repos/{REPO}/releases/latest",
            headers={"Accept": "application/vnd.github+json", "User-Agent": "finance-tracker"},
        )
        resp.raise_for_status()
        tag = resp.json().get("tag_name")
    return tag.lstrip("v") if parse_version(tag) else None


async def check(force: bool = False) -> dict:
    error = False
    if force or _cache["latest"] is None or time.time() - _cache["at"] > CACHE_SECONDS:
        try:
            _cache["latest"] = await fetch_latest()
            _cache["at"] = time.time()
        except Exception:
            error = True  # offline or GitHub unavailable: say nothing rather than guess
    latest = _cache["latest"]
    return {"current": VERSION, "latest": latest, "available": is_newer(latest), "url": RELEASES_URL, "error": error}
