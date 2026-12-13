#!/usr/bin/env python3
"""Family Freedom Planner deterministic reference engine v1.5.

Standard-library only. Amounts are in yuan. Rates are decimals (3% = 0.03).
This module performs arithmetic; it does not predict markets or policy.
"""
from __future__ import annotations

import argparse
import json
import math
import importlib.util
from pathlib import Path
from typing import Any


def validate_calculation_state(state):
    path = Path(__file__).with_name("validate_family_state.py")
    spec = importlib.util.spec_from_file_location("ffp_state_validator", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    result = module.validate_state(state, calculation_ready=True)
    if result["status"] != "PASS":
        raise ValueError("family state is not calculation-ready: " + "; ".join(result["errors"]))


def n(value: Any, default: float | None = None, *, allow_negative=False) -> float:
    if value is None and default is not None:
        value = default
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError("expected a known numeric amount; unknown is not zero")
    value = float(value)
    if not math.isfinite(value) or (value < 0 and not allow_negative):
        raise ValueError("amount must be finite and non-negative")
    return value


def mapping(value, label):
    if not isinstance(value, dict):
        raise ValueError(f"{label} must be an explicit object")
    return value


def records(value, label):
    if not isinstance(value, list) or not all(isinstance(x, dict) for x in value):
        raise ValueError(f"{label} must be an explicit list of objects; use [] if none")
    return value


def mortgage_payment(principal: float, annual_rate: float, years: float) -> float:
    principal, annual_rate, years = n(principal), n(annual_rate), n(years)
    if principal < 0 or annual_rate < 0 or years <= 0:
        raise ValueError("principal/rate must be non-negative; years must be positive")
    months = int(round(n(years * 12)))
    if months < 1 or not math.isclose(years * 12, months, rel_tol=0, abs_tol=1e-7):
        raise ValueError("term must contain a positive whole number of months")
    if annual_rate == 0:
        return principal / months
    r = annual_rate / 12
    if r == 0:
        return principal / months
    denominator = -math.expm1(-months * math.log1p(r))
    return n(principal * (r / denominator))


def remaining_mortgage_balance(principal: float, annual_rate: float, years: float, months_paid: int) -> float:
    """Exact remaining principal after `months_paid` equal-payment (annuity) installments."""
    principal, annual_rate, years = n(principal), n(annual_rate), n(years)
    if type(months_paid) is not int or months_paid < 0:
        raise ValueError("months_paid must be a non-negative integer")
    months = int(round(n(years * 12)))
    if months < 1 or not math.isclose(years * 12, months, rel_tol=0, abs_tol=1e-7):
        raise ValueError("term must contain a positive whole number of months")
    if months_paid == 0 or principal == 0:
        return principal
    if months_paid >= months:
        return 0.0
    if annual_rate == 0:
        return max(0.0, principal * (1.0 - months_paid / months))
    r = annual_rate / 12
    if r == 0:
        return max(0.0, principal * (1.0 - months_paid / months))
    log1p_r = math.log1p(r)
    paid_fraction = math.expm1(months_paid * log1p_r) / math.expm1(months * log1p_r)
    return max(0.0, principal * (1.0 - paid_fraction))


def liquidate_investments(investments_balance: float, gross_amount: float, haircut_pct: float) -> dict:
    """Model stressed liquidation of volatile equity/fund investments with an explicit haircut."""
    balance = n(investments_balance)
    gross = n(gross_amount)
    haircut = n(haircut_pct)
    if haircut > 1.0:
        raise ValueError("haircut_pct must be between 0 and 1")
    if gross > balance + 1e-6:
        raise ValueError("liquidation gross_amount cannot exceed available investments balance")
    net_proceeds = round(gross * (1.0 - haircut), 2)
    haircut_loss = round(gross - net_proceeds, 2)
    return {
        "gross_amount": round(gross, 2),
        "haircut_pct": haircut,
        "haircut_loss": haircut_loss,
        "net_proceeds": net_proceeds,
        "remaining_investments": round(max(0.0, balance - gross), 2),
    }


def evaluate_risk_protection(
    risk_protection: dict,
    *,
    total_debt: float,
    stable_income: float,
    low_risk_assets: float,
    monthly_mandatory: float,
    net_worth: float,
) -> dict:
    """Evaluate insurance coverage gaps and contingent liabilities (eldercare, guarantees)."""
    rp = mapping(risk_protection, "risk_protection")
    term_life = None if rp.get("term_life_coverage") is None else n(rp["term_life_coverage"])
    ci = None if rp.get("critical_illness_coverage") is None else n(rp["critical_illness_coverage"])
    med_ok = rp.get("medical_insurance_adequate")
    if med_ok is not None and type(med_ok) is not bool:
        raise ValueError("risk_protection.medical_insurance_adequate must be boolean or null")
    elder_annual = None if rp.get("eldercare_annual_obligation") is None else n(rp["eldercare_annual_obligation"])
    elder_reserve = (
        None if rp.get("eldercare_emergency_reserve_needed") is None else n(rp["eldercare_emergency_reserve_needed"])
    )
    guarantees = None if rp.get("external_guarantees") is None else n(rp["external_guarantees"])
    other_cont = None if rp.get("other_contingent_liabilities") is None else n(rp["other_contingent_liabilities"])

    rec_term_life = max(total_debt, 5.0 * stable_income)
    rec_ci = max(300000.0, 2.0 * stable_income) if stable_income > 0 else 0.0
    term_life_gap = None if term_life is None else max(0.0, rec_term_life - term_life)
    ci_gap = None if ci is None else max(0.0, rec_ci - ci)

    total_contingent = (guarantees or 0.0) + (other_cont or 0.0)
    adjusted_net_worth = net_worth - total_contingent
    elder_res_amt = elder_reserve or 0.0
    adjusted_runway = (
        None if monthly_mandatory <= 0 else max(0.0, low_risk_assets - elder_res_amt) / monthly_mandatory
    )

    flags = []
    if term_life is None:
        flags.append("UNKNOWN_TERM_LIFE_COVERAGE")
    elif term_life_gap > 0:
        flags.append("TERM_LIFE_GAP")
    if ci is None:
        flags.append("UNKNOWN_CRITICAL_ILLNESS_COVERAGE")
    elif ci_gap > 0:
        flags.append("CRITICAL_ILLNESS_GAP")
    if med_ok is None:
        flags.append("UNKNOWN_MEDICAL_INSURANCE")
    elif med_ok is False:
        flags.append("MEDICAL_INSURANCE_INADEQUATE")
    if total_contingent > 0:
        flags.append("CONTINGENT_LIABILITY_EXPOSURE")
    if elder_res_amt > 0:
        flags.append("ELDERCARE_RESERVE_PRESSURE")

    return {
        "term_life_coverage": term_life,
        "recommended_term_life_floor": round(rec_term_life, 2),
        "term_life_gap": None if term_life_gap is None else round(term_life_gap, 2),
        "critical_illness_coverage": ci,
        "recommended_critical_illness_floor": round(rec_ci, 2),
        "critical_illness_gap": None if ci_gap is None else round(ci_gap, 2),
        "medical_insurance_adequate": med_ok,
        "eldercare_annual_obligation": elder_annual,
        "eldercare_emergency_reserve_needed": elder_reserve,
        "external_guarantees": guarantees,
        "other_contingent_liabilities": other_cont,
        "total_contingent_liabilities": round(total_contingent, 2),
        "adjusted_net_worth_after_guarantees": round(adjusted_net_worth, 2),
        "adjusted_runway_months_after_eldercare_reserve": (
            None if adjusted_runway is None else round(adjusted_runway, 4)
        ),
        "protection_gaps_flagged": flags,
    }


def baseline(state: dict) -> dict:
    validate_calculation_state(state)
    mapping(state, "state")
    income = mapping(state.get("income"), "income")
    expenses = mapping(state.get("expenses"), "expenses")
    assets = mapping(state.get("assets"), "assets")
    debts = mapping(state.get("debts"), "debts")
    stable = mapping(income.get("stable_annual"), "income.stable_annual")
    homes = records(assets.get("real_estate"), "assets.real_estate")
    debt_items = records(debts.get("items"), "debts.items")

    stable_income = sum(n(v) for v in stable.values())
    high_risk_income = (None if income.get("high_risk_annual") is None
                        else n(income["high_risk_annual"]))
    if high_risk_income is not None and high_risk_income > stable_income:
        raise ValueError("high_risk_annual is a subset of stable_annual, not additional income")
    annual_spend = n(expenses.get("annual_total"))
    mandatory = n(expenses.get("annual_mandatory"), annual_spend)
    if mandatory > annual_spend:
        raise ValueError("mandatory spending cannot exceed total spending")
    if expenses["annual_total_includes_debt_payments"] is False:
        debt_payments = sum(n(item["annual_payment"]) for item in debt_items)
        annual_spend += debt_payments
        mandatory += debt_payments

    cash = n(assets.get("cash"))
    low_risk = n(assets.get("low_risk_investments"))
    investments = n(assets.get("investments"))
    other_liquid = n(assets.get("other_liquid"))
    financial_assets = cash + low_risk + investments + other_liquid

    real_estate_value = sum(n(x.get("market_value")) for x in homes)
    total_assets = financial_assets + real_estate_value + n(assets.get("other_non_liquid", 0))
    total_debt = sum(n(x.get("balance")) for x in debt_items)
    net_worth = total_assets - total_debt

    annual_surplus = stable_income - annual_spend
    monthly_mandatory = mandatory / 12 if mandatory > 0 else 0
    runway = None if monthly_mandatory <= 0 else (cash + low_risk) / monthly_mandatory
    dependency = (None if stable_income <= 0 or high_risk_income is None
                  else high_risk_income / stable_income)

    locked_equity = 0.0
    lock_known = all(type(home.get("sellable_for_plan")) is bool for home in homes)
    for home in homes:
        if home.get("sellable_for_plan") is False:
            locked_equity += max(
                0.0,
                n(home.get("market_value")) - n(home.get("linked_debt_balance"))
            )
    lock_ratio = (None if net_worth <= 0 or not lock_known
                  else min(max(locked_equity / net_worth, 0), 1))

    result = {
        "stable_income_annual": stable_income,
        "annual_spend": annual_spend,
        "mandatory_cashflow_annual": mandatory,
        "annual_surplus": annual_surplus,
        "savings_rate": None if stable_income <= 0 else annual_surplus / stable_income,
        "financial_assets": financial_assets,
        "low_risk_assets": cash + low_risk,
        "total_assets": total_assets,
        "total_debt": total_debt,
        "net_worth": net_worth,
        "runway_months": runway,
        "runway_basis": "zero_income_mandatory_spending_coverage",
        "mandatory_spending_basis": ("user_provided" if expenses.get("annual_mandatory") is not None
                                     else "annual_total_conservative_fallback"),
        "high_income_dependency": dependency,
        "property_lock_ratio": lock_ratio,
    }
    if state.get("risk_protection") is not None:
        result["risk_protection_summary"] = evaluate_risk_protection(
            state["risk_protection"],
            total_debt=total_debt,
            stable_income=stable_income,
            low_risk_assets=cash + low_risk,
            monthly_mandatory=monthly_mandatory,
            net_worth=net_worth,
        )
    return result


def sell_and_rent(case: dict) -> dict:
    sale_price = n(case["current_home_sale_price"])
    home_debt = n(case["current_home_debt"])
    tx = n(case.get("transaction_costs"))
    monthly_rent = n(case["monthly_rent"])
    wait_years = n(case["wait_years"])
    low_risk_return = n(case.get("low_risk_return"), allow_negative=True)
    if low_risk_return <= -1:
        raise ValueError("low_risk_return must be greater than -1")
    loan_rate = n(case.get("current_home_loan_rate"))
    friction = n(case.get("moving_and_other_friction"))

    net_sale = sale_price - home_debt - tx
    is_underwater = net_sale < 0
    underwater_deficit = max(0.0, -net_sale)

    if net_sale > 0:
        future_value = net_sale * ((1 + low_risk_return) ** wait_years)
        investment_gain = future_value - net_sale
    else:
        investment_gain = 0.0
    rent_cost = monthly_rent * 12 * wait_years
    avoided_interest = home_debt * loan_rate * wait_years
    wait_net_cost = rent_cost - investment_gain - avoided_interest + friction + underwater_deficit
    breakeven = None if sale_price <= 0 else wait_net_cost / sale_price

    return {
        "net_sale_proceeds": net_sale,
        "is_underwater": is_underwater,
        "underwater_deficit": underwater_deficit,
        "investment_gain": investment_gain,
        "rent_cost": rent_cost,
        "avoided_interest": avoided_interest,
        "wait_net_cost": wait_net_cost,
        "breakeven_old_home_decline_pct": breakeven,
    }


def refinance(case: dict) -> dict:
    balance = n(case.get("principal_due_or_current_balance"))
    confirmed = n(case.get("confirmed_refinance_amount"))
    low_risk_assets = n(case.get("low_risk_assets_available"))
    emergency_floor = n(case.get("emergency_fund_floor"))
    committed_24m = n(case.get("committed_24m_capex"))

    safe_for_debt = max(0.0, low_risk_assets - emergency_floor - committed_24m)
    gap = max(0.0, balance - confirmed - safe_for_debt)

    if gap == 0 and confirmed >= 0.8 * balance:
        level = "HIGH"
    elif gap == 0:
        level = "MEDIUM"
    elif gap <= max(100000.0, 0.2 * balance):
        level = "LOW"
    else:
        level = "CRITICAL"

    return {
        "safely_available_for_debt": safe_for_debt,
        "refinance_gap": gap,
        "heuristic_level": level,
    }


def read_json(path: str) -> dict:
    return json.loads(Path(path).read_text(encoding="utf-8"))


def dump(data: dict) -> None:
    print(json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False))


def main() -> None:
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="command", required=True)

    p = sub.add_parser("mortgage")
    p.add_argument("--principal", type=float, required=True)
    p.add_argument("--annual-rate", type=float, required=True)
    p.add_argument("--years", type=float, required=True)

    for cmd in ("baseline", "sell-rent", "refinance"):
        sp = sub.add_parser(cmd)
        sp.add_argument("json_file")

    args = parser.parse_args()
    if args.command == "mortgage":
        monthly = mortgage_payment(args.principal, args.annual_rate, args.years)
        dump({
            "monthly_payment": monthly,
            "annual_payment": monthly * 12,
            "principal": args.principal,
            "annual_rate": args.annual_rate,
            "years": args.years,
        })
    elif args.command == "baseline":
        dump(baseline(read_json(args.json_file)))
    elif args.command == "sell-rent":
        dump(sell_and_rent(read_json(args.json_file)))
    elif args.command == "refinance":
        dump(refinance(read_json(args.json_file)))


if __name__ == "__main__":
    try:
        main()
    except (ValueError, KeyError, TypeError, OSError, OverflowError) as exc:
        print(json.dumps({"status": "ERROR", "error": str(exc)}, ensure_ascii=False))
        raise SystemExit(2)
