import datetime

import pytest

from backend.api.projections import _simulate_forecast
from backend.services import market_range as mr

JAN1 = datetime.date(2026, 1, 1)


def ranged(accounts, runs=400, **settings):
    s = {"birth_year": 1986, "retirement_age": 60, "inflation_pct": 0, **settings}
    args = (s, accounts, {}, {}, [])
    base = _simulate_forecast(*args, today=JAN1)
    return base, mr.simulate(lambda m: _simulate_forecast(*args, today=JAN1, market=m, totals_only=True)["forecast"], base, runs)


def a(type="brokerage", rate=0.08, value=1000):
    return {"id": type, "account_type": type, "value": value, "expected_return": rate}


def test_range_surrounds_the_forecast_and_widens():
    base, r = ranged([a()])
    assert all(x["low"] < x["expected"] < x["high"] for x in r["rows"])
    spread = [x["high"] / x["low"] for x in r["rows"]]
    assert spread[0] < spread[5] < spread[-1]


def test_spread_matches_theory():
    """One account with no contributions is lognormal, so the 90th percentile is known exactly."""
    import math
    base, r = ranged([a()], runs=3000)
    last = r["rows"][-1]
    n = len(r["rows"])
    assert math.log(last["high"] / last["expected"]) == pytest.approx(1.2816 * 0.16 * math.sqrt(n), rel=0.08)
    assert math.log(last["expected"] / last["low"]) == pytest.approx(1.2816 * 0.16 * math.sqrt(n), rel=0.08)


def test_same_plan_gives_the_same_range():
    assert ranged([a()], 50)[1] == ranged([a()], 50)[1]


def test_checking_does_not_move():
    _, r = ranged([a("checking", 0.0)], 50)
    assert all(x["low"] == x["high"] == 1000 for x in r["rows"])


def test_totals_match_the_full_forecast():
    args = ({"birth_year": 1986, "retirement_age": 60}, [a()], {}, {}, [{"id": "d", "balance": 500, "monthly_payment": 10}])
    full = _simulate_forecast(*args, today=JAN1)["forecast"]
    quick = _simulate_forecast(*args, today=JAN1, totals_only=True)["forecast"]
    assert [round(x["total"], 2) for x in quick] == [x["total"] for x in full]


def test_chance_of_target():
    assert ranged([a()], 50, retirement_target=1)[1]["chance_of_target"] == 1
    assert ranged([a()], 50, retirement_target=10**9)[1]["chance_of_target"] == 0
    assert ranged([a()], 50)[1]["chance_of_target"] is None


def test_riskier_growth_means_wider_swings():
    assert mr.volatility("brokerage", 0.25) == pytest.approx(0.24)
    assert mr.volatility("brokerage", 0.04) == pytest.approx(0.08)
    assert mr.volatility("crypto", 0.15) == mr.volatility("crypto", 0.50) == 0.60
