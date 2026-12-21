"""The forecast maths, checked against figures worked out by hand."""
import datetime

import pytest

from backend.api.projections import (
    _amortized_payment, _apply_overrides, _simulate_forecast, employee_contribution, employer_match, tax_bucket,
)

JAN1 = datetime.date(2026, 1, 1)
RATES = {"rates": {"USD": 1.0, "GBP": 0.8}}


def acc(id="a", type="brokerage", value=0.0, rate=0.0, **extra):
    return {"id": id, "name": id, "account_type": type, "currency": "USD", "value": value, "expected_return": rate, **extra}


def run(accounts=(), events=(), debts=(), today=JAN1, extra_yearly_savings=0.0, **settings):
    base = {"birth_year": 1986, "retirement_age": 50, "inflation_pct": 0, "display_currency": "USD"}
    return _simulate_forecast({**base, **settings}, list(accounts), RATES, {"events": list(events)}, list(debts),
                              today=today, extra_yearly_savings=extra_yearly_savings)


def row(result, year):
    return next(r for r in result["forecast"] if r["year"] == year)


# ── Growth and contributions ──────────────────────────────────────────────────

def test_compound_growth():
    r = run([acc(value=1000, rate=0.10)])
    assert row(r, 2026)["total"] == pytest.approx(1100)
    assert row(r, 2028)["total"] == pytest.approx(1331)
    assert r["forecast"][-1]["year"] == 2036  # born 1986, retiring at 50


def test_contributions_go_in_after_growth():
    r = run([acc(value=1000, rate=0.10, contribution_amount=100, contribution_frequency="monthly")])
    assert row(r, 2026)["total"] == pytest.approx(1100 + 1200)
    assert row(r, 2027)["total"] == pytest.approx(2300 * 1.1 + 1200)


def test_part_year_only_counts_what_is_left():
    """The original bug: opening the app mid-year counted a full year of contributions again."""
    r = run([acc(value=1000, rate=0.10, contribution_amount=1200, contribution_frequency="annual")], today=datetime.date(2026, 7, 2))
    left = 183 / 365
    assert row(r, 2026)["total"] == pytest.approx(1000 * 1.1 ** left + 1200 * left, abs=0.01)


@pytest.mark.parametrize("freq,times", [("weekly", 52), ("biweekly", 26), ("semimonthly", 24), ("monthly", 12), ("annual", 1)])
def test_pay_frequencies(freq, times):
    assert employee_contribution({"contribution_amount": 10, "contribution_frequency": freq, "annual_lump_sum": 5}) == 10 * times + 5


def test_contributions_rise_each_year():
    flat = run([acc(contribution_amount=1000, contribution_frequency="annual")])
    rising = run([acc(contribution_amount=1000, contribution_frequency="annual")], contribution_growth_pct=10)
    assert row(rising, 2026)["total"] == row(flat, 2026)["total"] == 1000  # this year is what you save now
    assert row(rising, 2028)["total"] == pytest.approx(1000 + 1100 + 1210)
    assert row(flat, 2028)["total"] == pytest.approx(3000)


def test_match_rises_with_contributions():
    a = acc(type="401k", contribution_amount=1000, contribution_frequency="annual", employer_match_mode="fixed", employer_match_amount=500)
    assert row(run([a], contribution_growth_pct=10), 2027)["total"] == pytest.approx(1500 + 1650)


def test_saving_more_reaches_the_forecast():
    assert row(run([acc(value=0)], extra_yearly_savings=1200), 2027)["total"] == pytest.approx(2400)


def test_currencies_are_converted():
    assert run([{**acc(value=800), "currency": "GBP"}])["current_total"] == pytest.approx(1000)


# ── Employer match ────────────────────────────────────────────────────────────

def test_employer_match_modes():
    base = {"contribution_amount": 10_000, "contribution_frequency": "annual"}
    assert employer_match({"employer_match_mode": "fixed", "employer_match_amount": 100, "employer_match_frequency": "monthly"}, 0) == 1200
    assert employer_match({"employer_match_mode": "pct_salary", "employer_match_pct": 3}, 100_000) == pytest.approx(3000)
    # 50% of what you pay in, up to 6% of a 100k salary
    assert employer_match({**base, "employer_match_mode": "pct_contrib", "employer_match_pct": 50, "employer_match_cap_pct": 6}, 100_000) == pytest.approx(3000)
    assert employer_match(base, 100_000) == 0


# ── Inflation and target ──────────────────────────────────────────────────────

def test_todays_money():
    r = run([acc(value=1000)], inflation_pct=10)
    assert row(r, 2027)["total"] == 1000
    assert row(r, 2027)["real_total"] == pytest.approx(1000 / 1.21, abs=0.01)


def test_target_uses_todays_money_unless_told_otherwise():
    args = dict(retirement_target=1500, inflation_pct=5)
    assert run([acc(value=1000, rate=0.05)], **args)["target_hit_year"] is None  # growth only matches inflation
    assert run([acc(value=1000, rate=0.05)], target_in_todays_money=False, **args)["target_hit_year"] == 2034


# ── Nothing goes below zero ───────────────────────────────────────────────────

def test_unaffordable_cost_is_a_shortfall_not_a_negative_balance():
    """The bug found when testing as a new user: a big purchase sent accounts far below zero."""
    r = run([acc(type="cash", value=1000)], [{"id": "e", "type": "expense", "year": 2027, "amount": 5000}])
    assert row(r, 2027)["total"] == 0
    assert r["warnings"] == [{"year": 2027, "shortfall": 4000}]
    assert all(v >= 0 for x in r["forecast"] for v in x["by_account"].values())


def test_retirement_accounts_are_never_raided():
    r = run([acc("k", "401k", 9000), acc("c", "cash", 1000)], [{"id": "e", "type": "expense", "year": 2027, "amount": 5000}])
    assert row(r, 2027)["by_account"]["me:k"] == 9000
    assert r["warnings"][0]["shortfall"] == 4000


# ── Life events ───────────────────────────────────────────────────────────────

def test_costs_rise_with_inflation():
    r = run([acc(type="cash", value=10_000)], [{"id": "e", "type": "expense", "year": 2028, "amount": 1000}], inflation_pct=10)
    assert row(r, 2028)["total"] == pytest.approx(10_000 - 1210)


def test_buying_a_home_keeps_net_worth_level_on_the_day():
    """Net worth only changes by what's paid: cash becomes equity, and the loan offsets the rest."""
    e = {"id": "h", "type": "property_purchase", "year": 2027, "property_value": 300_000, "down_payment": 60_000,
         "funded_from": "cash", "mortgage_rate": 6, "mortgage_years": 30}
    r = run([acc(type="cash", value=150_000)], [e], risk_profiles={"property": {"expected_return": 0}})
    x = row(r, 2027)
    payment = _amortized_payment(240_000, 6, 30)
    assert payment == pytest.approx(1438.92, abs=0.01)
    interest = sum_interest(240_000, 0.06, payment, 12)
    assert x["total"] == pytest.approx(150_000 - interest, abs=0.5)


def sum_interest(balance, rate, payment, months):
    total = 0.0
    for _ in range(months):
        i = balance * rate / 12
        total += i
        balance += i - payment
    return total


def test_career_break_pauses_saving_then_resumes():
    a = acc(type="cash", contribution_amount=1000, contribution_frequency="annual")
    r = run([a], [{"id": "b", "type": "career_break", "year": 2027, "duration_years": 1}])
    assert [row(r, y)["total"] for y in (2026, 2027, 2028)] == [1000, 1000, 2000]


# ── Savings goals ─────────────────────────────────────────────────────────────

def test_goal_target_is_what_you_typed():
    """A goal in today's money must not be quietly grown with inflation and compared in future money."""
    e = {"id": "g", "type": "down_payment_target", "year": 2028, "target_amount": 100_000}
    g = run([acc(value=100_000)], [e], inflation_pct=2.5)["savings_target_results"][0]
    assert g["target_today"] == 100_000
    assert g["projected_today"] == pytest.approx(100_000 / 1.025 ** 2, abs=0.01)
    assert not g["on_track"]


def test_goal_counts_only_chosen_accounts():
    e = {"id": "g", "type": "down_payment_target", "year": 2028, "target_amount": 500}
    accounts = [acc("x", value=1000), acc("y", "hsa", 200)]
    assert run(accounts, [e])["savings_target_results"][0]["projected_liquid"] == 1000
    assert run(accounts, [{**e, "account_ids": ["y"]}])["savings_target_results"][0]["projected_liquid"] == 200


# ── Debts ─────────────────────────────────────────────────────────────────────

def test_debt_is_paid_off_then_payment_is_saved():
    d = {"id": "d", "name": "Loan", "balance": 1200, "interest_rate": 0, "monthly_payment": 100}
    r = run([acc(value=0)], debts=[d])
    assert row(r, 2026)["debts"] == 0
    assert row(r, 2027)["total"] == pytest.approx(1200)
    assert r["account_series"][-1]["paid_year"] == 2026


def test_debts_lower_net_worth():
    assert run([acc(value=1000)], debts=[{"id": "d", "balance": 400, "monthly_payment": 0}])["current_total"] == 600


# ── Comparing plans ───────────────────────────────────────────────────────────

def inputs(**extra):
    return {"user_settings": {"birth_year": 1986, "retirement_age": 50}, "rates": RATES, "all_debts": [],
            "all_accounts": [acc("fast", value=1000, rate=0.25), acc("ok", value=1000, rate=0.07)],
            "life_events_data": {"events": [{"id": "e1", "type": "windfall", "year": 2028, "amount": 10}]}, **extra}


def test_overrides_change_a_copy_only():
    original = inputs()
    out = _apply_overrides(original, {"retirement_age": 60, "exclude_events": ["e1"], "extra_monthly": 100, "typical_growth": True})
    assert out["user_settings"]["retirement_age"] == 60
    assert out["life_events_data"]["events"] == []
    assert out["extra_yearly_savings"] == 1200
    assert [a["expected_return"] for a in out["all_accounts"]] == [0.08, 0.07]
    assert original == inputs()


def test_no_overrides_changes_nothing():
    assert _simulate_forecast(**_apply_overrides(inputs(), {}), today=JAN1) == _simulate_forecast(**inputs(), today=JAN1)


def test_partner_contributions_stop_and_rise_on_their_own_terms():
    partner = acc("p", contribution_amount=1000, contribution_frequency="annual", profile_label="Sam")
    r = _simulate_forecast({"birth_year": 1986, "retirement_age": 50, "contribution_growth_pct": 50}, [partner], RATES, {}, [],
                           profile_timelines={"Sam": 2027}, profile_growth={"Sam": 0.1}, today=JAN1)
    assert row(r, 2028)["total"] == pytest.approx(1000 + 1100)


# ── Tax ───────────────────────────────────────────────────────────────────────

def test_tax_buckets():
    assert tax_bucket("401k") == "pre_tax"
    assert tax_bucket("401k", "roth") == "roth"
    assert tax_bucket("roth_ira") == "roth"
    assert tax_bucket("hsa") == "tax_free"
    assert tax_bucket("brokerage") == "taxable"
