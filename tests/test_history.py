import datetime

import pytest

from backend.api.projections import _simulate_forecast
from backend.services import forecast_history as fh

D = datetime.date


def forecast(value, today, id="a", **settings):
    s = {"birth_year": 1986, "retirement_age": 50, "inflation_pct": 0, **settings}
    return _simulate_forecast(s, [{"id": id, "name": id, "account_type": "brokerage", "value": value, "expected_return": 0.10}], {}, {}, [], today=today)


def same(v, _cur):
    return v


def test_one_copy_a_month_and_finished_months_are_kept(tmp_path):
    p = tmp_path / "s.json"
    fh.record(p, forecast(1000, D(2026, 1, 1)), D(2026, 1, 1))
    fh.record(p, forecast(2000, D(2026, 1, 20)), D(2026, 1, 20))
    fh.record(p, forecast(3000, D(2026, 2, 1)), D(2026, 2, 1))
    assert [(s["id"], s["total"]) for s in fh._load(p)] == [("2026-01", 2000), ("2026-02", 3000)]


def test_empty_profile_is_not_saved(tmp_path):
    p = tmp_path / "s.json"
    fh.record(p, forecast(0, D(2026, 1, 1)), D(2026, 1, 1))
    assert not p.exists()


def test_nothing_to_compare_in_the_first_month(tmp_path):
    p = tmp_path / "s.json"
    fh.record(p, forecast(1000, D(2026, 1, 1)), D(2026, 1, 1))
    assert fh.compare(p, forecast(1000, D(2026, 1, 9)), None, same, D(2026, 1, 9))["comparison"] is None


def test_ahead_of_plan(tmp_path):
    p = tmp_path / "s.json"
    fh.record(p, forecast(1000, D(2026, 1, 1)), D(2026, 1, 1))
    c = fh.compare(p, forecast(1300, D(2026, 12, 31)), None, same, D(2026, 12, 31))["comparison"]
    assert c["planned"] == pytest.approx(1100)       # 10% growth over the year
    assert c["difference"] == pytest.approx(200)
    assert c["accounts"][0] == {"key": "me:a", "name": "a", "planned": 1100, "actual": 1300, "difference": 200}


def test_accounts_added_since_have_no_plan(tmp_path):
    p = tmp_path / "s.json"
    fh.record(p, forecast(1000, D(2026, 1, 1)), D(2026, 1, 1))
    c = fh.compare(p, forecast(500, D(2026, 6, 1), id="b"), None, same, D(2026, 6, 1))["comparison"]
    by = {x["key"]: x for x in c["accounts"]}
    assert by["me:b"]["planned"] is None and by["me:a"]["actual"] is None


def test_defaults_to_about_a_year_ago(tmp_path):
    p = tmp_path / "s.json"
    for y, m in [(2025, 1), (2025, 7), (2026, 3)]:
        fh.record(p, forecast(1000, D(y, m, 1)), D(y, m, 1))
    now = forecast(1000, D(2026, 6, 1))
    assert fh.compare(p, now, None, same, D(2026, 6, 1))["comparison"]["id"] == "2025-07"
    assert fh.compare(p, now, "2025-01", same, D(2026, 6, 1))["comparison"]["id"] == "2025-01"


def test_old_forecast_still_gives_a_total(tmp_path):
    p = tmp_path / "s.json"
    fh.record(p, forecast(1000, D(2026, 1, 1)), D(2026, 1, 1))
    c = fh.compare(p, forecast(1000, D(2033, 12, 31)), None, same, D(2033, 12, 31))["comparison"]
    assert c["accounts"] == [] and c["planned"] == pytest.approx(1000 * 1.1 ** 8, abs=0.1)
