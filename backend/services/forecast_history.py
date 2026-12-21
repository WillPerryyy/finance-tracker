"""
Remembers what the forecast said, so it can be compared with what happened.

One forecast is kept per calendar month: opening the app replaces the current month's copy, and
once the month is over it stays as it was. That way a month of setting things up doesn't leave a
half-finished plan behind as the thing you're measured against.
"""
import datetime
from pathlib import Path
from typing import Callable

from ..storage import read_json, write_json

KEEP_MONTHS = 120
ACCOUNT_YEARS = 6   # per-account detail is kept this far ahead; totals are kept to retirement


def _load(path: Path) -> list[dict]:
    try:
        return (read_json(path) or {}).get("snapshots", [])
    except (ValueError, AttributeError):
        return []


def record(path: Path, forecast: dict, today: datetime.date | None = None) -> None:
    today = today or datetime.date.today()
    if not any(s["value_now"] for s in forecast["account_series"]):
        return
    now = {s["key"]: s["value_now"] for s in forecast["account_series"] if not s["key"].startswith(("event:", "debt:event:", "extra:"))}
    snap = {
        "id": today.strftime("%Y-%m"),
        "date": today.isoformat(),
        "currency": forecast["currency"],
        "total": forecast["current_total"],
        "names": {s["key"]: s["name"] for s in forecast["account_series"] if s["key"] in now},
        "accounts": now,
        "rows": [
            {"year": r["year"], "total": r["total"],
             **({"accounts": {k: r["by_account"].get(k, 0.0) for k in now}} if i < ACCOUNT_YEARS else {})}
            for i, r in enumerate(forecast["forecast"])
        ],
    }
    snaps = _load(path)
    if snaps and snaps[-1] == snap:
        return
    snaps = [s for s in snaps if s["id"] != snap["id"]] + [snap]
    snaps.sort(key=lambda s: s["id"])
    write_json(path, {"snapshots": snaps[-KEEP_MONTHS:]})


def _interpolate(points: list[tuple[datetime.date, float]], on: datetime.date) -> float:
    """Straight line between the balance on the day of the forecast and each year end after it."""
    for (d0, v0), (d1, v1) in zip(points, points[1:]):
        if on <= d1:
            span = (d1 - d0).days
            return v0 + (v1 - v0) * ((on - d0).days / span if span else 1.0)
    return points[-1][1]


def expected_on(snap: dict, on: datetime.date) -> tuple[float, dict[str, float] | None]:
    """What the saved forecast said for a date: the total, and each account while detail exists."""
    start = datetime.date.fromisoformat(snap["date"])
    ends = [(datetime.date(r["year"], 12, 31), r) for r in snap["rows"]]
    total = _interpolate([(start, snap["total"])] + [(d, r["total"]) for d, r in ends], on)
    detailed = [(d, r["accounts"]) for d, r in ends if "accounts" in r]
    if not detailed or on > detailed[-1][0]:
        return total, None
    return total, {
        k: _interpolate([(start, v)] + [(d, a.get(k, 0.0)) for d, a in detailed], on)
        for k, v in snap["accounts"].items()
    }


def compare(path: Path, now: dict, baseline: str | None, convert: Callable[[float, str], float],
            today: datetime.date | None = None) -> dict:
    today = today or datetime.date.today()
    snaps = _load(path)
    past = [s for s in snaps if s["id"] < today.strftime("%Y-%m")]
    out: dict = {
        "currency": now["currency"],
        "baselines": [{"id": s["id"], "date": s["date"]} for s in past],
        "first_saved": snaps[0]["date"] if snaps else None,
        "comparison": None,
    }
    if not past:
        return out
    snap = next((s for s in past if s["id"] == baseline), None)
    if snap is None:
        # About a year ago when there is one, otherwise the oldest.
        year_ago = f"{today.year - 1}-{today.month:02d}"
        snap = next((s for s in past if s["id"] >= year_ago), past[0])

    cur = snap["currency"]
    total, by_account = expected_on(snap, today)
    accounts = []
    if by_account is not None:
        actual = {s["key"]: s for s in now["account_series"] if not s["key"].startswith(("event:", "debt:event:", "extra:"))}
        for key in [*snap["accounts"], *(k for k in actual if k not in snap["accounts"])]:
            planned = convert(by_account[key], cur) if key in by_account else None
            have = actual[key]["value_now"] if key in actual else None
            accounts.append({
                "key": key, "name": actual[key]["name"] if key in actual else snap["names"].get(key, "Removed account"),
                "planned": None if planned is None else round(planned, 2), "actual": have,
                "difference": round((have or 0.0) - (planned or 0.0), 2),
            })
        accounts.sort(key=lambda a: -abs(a["difference"]))
    planned_total = convert(total, cur)
    start = datetime.date.fromisoformat(snap["date"])
    line_end = max(today, datetime.date(today.year, 12, 31))
    dates = sorted({start, today, *(datetime.date(y, 12, 31) for y in range(start.year, line_end.year + 1))})
    out["comparison"] = {
        "id": snap["id"], "date": snap["date"], "today": today.isoformat(),
        "planned": round(planned_total, 2), "actual": now["current_total"],
        "difference": round(now["current_total"] - planned_total, 2),
        "start_total": round(convert(snap["total"], cur), 2),
        "accounts": accounts,
        "line": [{"date": d.isoformat(), "planned": round(convert(expected_on(snap, d)[0], cur), 2)} for d in dates if d >= start],
    }
    return out
