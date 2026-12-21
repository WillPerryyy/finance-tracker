"""
How far markets could move the forecast.

The forecast grows every account at a steady rate. Here it's run many times with random yearly
ups and downs, and the spread of the results is reported. The rate you set stays the middle
outcome, so the range is centred on the forecast rather than replacing it.

Each year's movement has a market-wide part, shared by every account, and a part of its own per
account type. That's why a bad year hits a brokerage and a 401(k) together but barely touches cash.
"""
import math
import random
from typing import Callable

RUNS = 500
SEED = 20260101  # fixed, so the same plan always gives the same range

# Rough yearly volatility of a typical holding of each type, and how much of it is the market's.
VOLATILITY = {
    "brokerage": 0.16, "isa": 0.16, "401k": 0.13, "403b": 0.13, "457b": 0.13, "traditional_ira": 0.13,
    "roth_ira": 0.13, "hsa": 0.13, "529": 0.10, "pension": 0.12, "crypto": 0.60, "property": 0.10,
    "cash": 0.01, "checking": 0.0, "company_stock": 0.32, "alternative": 0.18, "other": 0.13,
}
MARKET_SHARE = {"crypto": 0.5, "property": 0.3, "cash": 0.0, "checking": 0.0, "company_stock": 0.7, "alternative": 0.7}
DEFAULT_MARKET_SHARE = 0.9

TYPICAL_RATE = {
    "brokerage": 0.08, "isa": 0.08, "529": 0.06, "pension": 0.065, "crypto": 0.15, "property": 0.035,
    "cash": 0.04, "company_stock": 0.09, "alternative": 0.075,
}
HIGH_GROWTH = 0.15        # above this a growth assumption is flagged as unusually optimistic
MAX_VOLATILITY = 0.60


def volatility(acc_type: str, rate: float) -> float:
    """
    Higher expected growth only comes with more risk, so an account set to grow faster than its
    type usually does is treated as more volatile (up to half as much again), and a cautious one
    as less.
    """
    if rate == 0:
        return 0.0
    base = VOLATILITY.get(acc_type, VOLATILITY["other"])
    scale = min(1.5, max(0.3, rate / TYPICAL_RATE.get(acc_type, 0.07)))
    return min(MAX_VOLATILITY, base * scale) if base < MAX_VOLATILITY else base


def _market(rng: random.Random) -> Callable[[str, float, int, float], float]:
    """One possible future: a growth multiplier for any account type and year."""
    shared: dict[int, float] = {}
    own: dict[tuple[str, int], float] = {}
    vols: dict[tuple[str, float], float] = {}

    def move(acc_type: str, rate: float, year: int, frac: float) -> float:
        vol = vols.get((acc_type, rate))
        if vol is None:
            vol = vols[(acc_type, rate)] = volatility(acc_type, rate)
        if vol == 0:
            return 1.0
        if year not in shared:
            shared[year] = rng.gauss(0, 1)
        z = own.get((acc_type, year))
        if z is None:
            share = MARKET_SHARE.get(acc_type, DEFAULT_MARKET_SHARE)
            z = own[(acc_type, year)] = share * shared[year] + math.sqrt(1 - share * share) * rng.gauss(0, 1)
        return math.exp(vol * z * math.sqrt(frac))

    return move


def percentile(ordered: list[float], q: float) -> float:
    pos = (len(ordered) - 1) * q
    lo = math.floor(pos)
    hi = min(lo + 1, len(ordered) - 1)
    return ordered[lo] + (ordered[hi] - ordered[lo]) * (pos - lo)


def simulate(run: Callable[[Callable], list[dict]], base: dict, runs: int = RUNS) -> dict:
    """`run(market)` returns yearly rows of total and shortfall. `base` is the steady forecast."""
    rng = random.Random(SEED)
    paths = [run(_market(rng)) for _ in range(runs)]
    rows = []
    for i, b in enumerate(base["forecast"]):
        totals = sorted(p[i]["total"] for p in paths)
        rows.append({"year": b["year"], "age": b["age"], "deflator": b["deflator"], "expected": b["total"],
                     "low": round(percentile(totals, 0.1), 2), "high": round(percentile(totals, 0.9), 2)})
    chance = None
    target = base["retirement_target"]
    if target > 0 and paths:
        deflator = base["forecast"][-1]["deflator"] if base["target_in_todays_money"] else 1.0
        chance = sum(p[-1]["total"] / deflator >= target for p in paths) / runs
    short = sum(any(r["shortfall"] > 1 for r in p) for p in paths) / runs
    return {"rows": rows, "runs": runs, "chance_of_target": chance, "chance_of_shortfall": short, "currency": base["currency"]}
