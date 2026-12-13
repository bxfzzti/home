import copy
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / "scripts"
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))

import family_freedom_engine as engine
import plan_engine
import validate_family_state as validator


def make_base_state():
    state = json.loads((ROOT / "examples" / "sample_household.json").read_text(encoding="utf-8"))
    state["assets"]["cash"] = 800000
    state["assets"]["low_risk_investments"] = 600000
    state["assets"]["investments"] = 500000
    state["assets"]["real_estate"] = []
    state["expenses"]["annual_rent"] = 60000
    state["expenses"]["annual_total"] = 240000
    state["expenses"]["annual_mandatory"] = 180000
    state["expenses"]["annual_total_includes_debt_payments"] = True
    state["debts"]["items"] = [
        {
            "id": "car_loan",
            "balance": 150000,
            "balance_basis": "CURRENT_BALANCE",
            "annual_payment": 36000,
        },
        {
            "id": "biz_loan",
            "balance": 300000,
            "balance_basis": "CURRENT_BALANCE",
            "annual_payment": 18000,
        },
    ]
    tag = {"source_type": "USER_EXACT", "as_of": "2026-09", "confidence": "HIGH"}
    for path in (
        "assets.cash",
        "assets.low_risk_investments",
        "assets.investments",
        "expenses.annual_rent",
        "expenses.annual_total",
        "expenses.annual_mandatory",
        "debts.items.0.balance",
        "debts.items.0.annual_payment",
        "debts.items.1.balance",
        "debts.items.1.annual_payment",
    ):
        state["source_tags"][path] = tag
    return state


def make_scenarios(normal_extra=None, stress_extra=None, severe_extra=None):
    base = {
        "NORMAL": {
            "income_overrides": {},
            "spending_delta_annual": 0,
            "changes": [],
            "one_off_expenses": [],
            "refinance_overrides": {},
            "assumptions": ["normal"],
        },
        "STRESS": {
            "income_overrides": {"adult_a_salary": 200000},
            "spending_delta_annual": 0,
            "changes": [],
            "one_off_expenses": [],
            "refinance_overrides": {},
            "assumptions": ["stress"],
        },
        "SEVERE": {
            "income_overrides": {"adult_a_salary": 0, "adult_b_salary": 0},
            "spending_delta_annual": 0,
            "changes": [],
            "one_off_expenses": [],
            "refinance_overrides": {},
            "assumptions": ["severe"],
        },
    }
    if normal_extra:
        base["NORMAL"].update(normal_extra)
    if stress_extra:
        base["STRESS"].update(stress_extra)
    if severe_extra:
        base["SEVERE"].update(severe_extra)
    return base


class Step2UpgradesTests(unittest.TestCase):
    def test_concurrent_home_purchase_with_multi_debt_refinances(self):
        state = make_base_state()
        state["decision_plan"] = {
            "horizon_months": 36,
            "protected_reserve": 200000,
            "options": [
                {
                    "id": "BUY_WITH_MULTI_REFI",
                    "kind": "HOME_PURCHASE",
                    "target_home_price": 3000000,
                    "down_payment": 900000,
                    "transaction_costs": 60000,
                    "renovation_costs": 100000,
                    "moving_costs": 10000,
                    "spending_delta_annual": 0,
                    "loans": [
                        {
                            "loan_id": "new_comm",
                            "principal": 1300000,
                            "annual_rate": 0.031,
                            "years": 30,
                            "rate_type": "COMMERCIAL",
                        },
                        {
                            "loan_id": "new_fund",
                            "principal": 800000,
                            "annual_rate": 0.026,
                            "years": 30,
                            "rate_type": "PROVIDENT_FUND",
                        },
                    ],
                    "refinances": [
                        {
                            "debt_id": "car_loan",
                            "confirmed_refinance_amount": 100000,
                            "annual_payment_after_refinance": 24000,
                            "due_month": 12,
                        },
                        {
                            "debt_id": "biz_loan",
                            "confirmed_refinance_amount": 250000,
                            "annual_payment_after_refinance": 15000,
                            "due_month": 24,
                        },
                    ],
                }
            ],
            "scenarios": make_scenarios(
                stress_extra={"refinance_overrides": {"car_loan": 50000, "biz_loan": 150000}},
                severe_extra={"refinance_overrides": {"car_loan": 0, "biz_loan": 0}},
            ),
        }
        derived = plan_engine.derive(state)
        opt = derived["options"][0]
        self.assertEqual(opt["refinance_count"], 2)
        # 2 new mortgage tranches + 2 debts * 3 scenarios = 8 loan records
        self.assertEqual(len(opt["loans"]), 8)

        # In NORMAL: month 12 outflow = 50k (150k - 100k), month 24 outflow = 50k (300k - 250k)
        norm_one_offs = opt["cashflow_input"]["scenarios"]["NORMAL"]["one_off_expenses"]
        self.assertEqual(norm_one_offs, [{"month": 12, "amount": 50000}, {"month": 24, "amount": 50000}])
        # In SEVERE: both rollovers fail -> full 150k + 300k due
        sev_one_offs = opt["cashflow_input"]["scenarios"]["SEVERE"]["one_off_expenses"]
        self.assertEqual(sev_one_offs, [{"month": 12, "amount": 150000}, {"month": 24, "amount": 300000}])

        # step_outputs marks refinancing active
        outputs = plan_engine.step_outputs(state)
        self.assertTrue(outputs["FINANCING_ANALYSIS"]["refinance_required"])
        self.assertTrue(outputs["FINANCING_ANALYSIS"]["refinance_failure_tested"])

        # Duplicate debt_id in refinances must fail
        dup_state = copy.deepcopy(state)
        dup_state["decision_plan"]["options"][0]["refinances"].append(
            {
                "debt_id": "car_loan",
                "confirmed_refinance_amount": 0,
                "annual_payment_after_refinance": 0,
                "due_month": 18,
            }
        )
        with self.assertRaises(ValueError):
            plan_engine.derive(dup_state)

        # Non-zero SEVERE refinance must fail
        bad_sev = copy.deepcopy(state)
        bad_sev["decision_plan"]["scenarios"]["SEVERE"]["refinance_overrides"] = {"car_loan": 10000, "biz_loan": 0}
        with self.assertRaises(ValueError):
            plan_engine.derive(bad_sev)

    def test_risk_protection_schema_and_baseline_summary(self):
        state = make_base_state()
        # Omitted risk_protection keeps backwards-compatible baseline keys
        base_without = engine.baseline(state)
        self.assertNotIn("risk_protection_summary", base_without)

        # Present risk_protection validates and computes gaps & contingent liabilities
        state["risk_protection"] = {
            "term_life_coverage": 1000000,
            "critical_illness_coverage": 300000,
            "medical_insurance_adequate": False,
            "eldercare_annual_obligation": 36000,
            "eldercare_emergency_reserve_needed": 200000,
            "external_guarantees": 500000,
            "other_contingent_liabilities": 100000,
        }
        val = validator.validate_state(state, calculation_ready=True)
        self.assertEqual(val["status"], "PASS", val["errors"])

        base_with = engine.baseline(state)
        rp = base_with["risk_protection_summary"]
        self.assertEqual(rp["total_contingent_liabilities"], 600000.0)
        self.assertAlmostEqual(rp["adjusted_net_worth_after_guarantees"], base_with["net_worth"] - 600000.0)
        self.assertGreater(rp["term_life_gap"], 0)
        self.assertGreater(rp["critical_illness_gap"], 0)
        self.assertIn("TERM_LIFE_GAP", rp["protection_gaps_flagged"])
        self.assertIn("CRITICAL_ILLNESS_GAP", rp["protection_gaps_flagged"])
        self.assertIn("MEDICAL_INSURANCE_INADEQUATE", rp["protection_gaps_flagged"])
        self.assertIn("CONTINGENT_LIABILITY_EXPOSURE", rp["protection_gaps_flagged"])
        self.assertIn("ELDERCARE_RESERVE_PRESSURE", rp["protection_gaps_flagged"])
        self.assertLess(rp["adjusted_runway_months_after_eldercare_reserve"], base_with["runway_months"])

        # Unknown extra field in risk_protection is rejected by schema
        bad = copy.deepcopy(state)
        bad["risk_protection"]["unknown_field"] = 123
        self.assertEqual(validator.validate_state(bad, calculation_ready=True)["status"], "FAIL")

    def test_investment_haircut_liquidation_and_underwater_sale(self):
        # Direct helper check
        liq = engine.liquidate_investments(500000, 400000, 0.3)
        self.assertEqual(liq["net_proceeds"], 280000.0)
        self.assertEqual(liq["haircut_loss"], 120000.0)
        self.assertEqual(liq["remaining_investments"], 100000.0)
        with self.assertRaises(ValueError):
            engine.liquidate_investments(300000, 400000, 0.3)

        # Underwater sell_and_rent no longer raises ValueError
        uw_sr = engine.sell_and_rent(
            {
                "current_home_sale_price": 1800000,
                "current_home_debt": 2000000,
                "transaction_costs": 50000,
                "monthly_rent": 5000,
                "wait_years": 2,
                "low_risk_return": 0.02,
                "current_home_loan_rate": 0.035,
                "moving_and_other_friction": 10000,
            }
        )
        self.assertTrue(uw_sr["is_underwater"])
        self.assertEqual(uw_sr["net_sale_proceeds"], -250000.0)
        self.assertEqual(uw_sr["underwater_deficit"], 250000.0)
        self.assertEqual(uw_sr["investment_gain"], 0.0)

        # Plan engine: underwater old home sale funded by cash + 30% haircut investment liquidation,
        # with STRESS scenario pushing haircut to 50%
        state = make_base_state()
        tag = {"source_type": "USER_EXACT", "as_of": "2026-09", "confidence": "HIGH"}
        state["debts"]["items"].append(
            {
                "id": "old_mortgage",
                "balance": 2000000,
                "balance_basis": "CURRENT_BALANCE",
                "annual_payment": 100000,
            }
        )
        state["assets"]["real_estate"] = [
            {
                "id": "old_home",
                "market_value": 1850000,
                "linked_debt_id": "old_mortgage",
                "linked_debt_balance": 2000000,
                "sellable_for_plan": True,
            }
        ]
        state["source_tags"]["debts.items.2.balance"] = tag
        state["source_tags"]["debts.items.2.annual_payment"] = tag
        state["source_tags"]["assets.real_estate.0.market_value"] = tag
        state["source_tags"]["assets.real_estate.0.linked_debt_balance"] = tag

        state["decision_plan"] = {
            "horizon_months": 36,
            "protected_reserve": 200000,
            "options": [
                {
                    "id": "UNDERWATER_SWAP",
                    "kind": "HOME_PURCHASE",
                    "target_home_price": 3000000,
                    "down_payment": 1000000,
                    "transaction_costs": 60000,
                    "renovation_costs": 100000,
                    "moving_costs": 10000,
                    "spending_delta_annual": 0,
                    "loans": [
                        {
                            "loan_id": "swap_loan",
                            "principal": 2000000,
                            "annual_rate": 0.031,
                            "years": 30,
                            "rate_type": "COMMERCIAL",
                        }
                    ],
                    "sale": {
                        "home_id": "old_home",
                        "sale_price": 1850000,
                        "transaction_costs": 50000,
                    },
                    "investment_liquidation": {
                        "gross_amount": 400000,
                        "haircut_pct": 0.30,
                    },
                }
            ],
            "scenarios": make_scenarios(
                normal_extra={"investment_haircut_pct": 0.30},
                stress_extra={"income_overrides": {}, "investment_haircut_pct": 0.50},
                severe_extra={"investment_haircut_pct": 0.50},
            ),
        }
        derived = plan_engine.derive(state)
        opt = derived["options"][0]
        housing = opt["housing"]
        # raw_sale_net = 1850k - 2000k - 50k = -200k -> underwater_sale_deficit = 200k
        self.assertEqual(housing["sale_net_inflow"], -200000.0)
        self.assertEqual(housing["underwater_sale_deficit"], 200000.0)
        self.assertEqual(housing["investment_liquidation"]["net_proceeds"], 280000.0)
        # post_purchase = 1400k (low_risk) + 280k (liq) - (1170k + 200k) = 310k
        self.assertAlmostEqual(housing["post_purchase_liquid_assets"], 310000.0)

        # STRESS has same income as NORMAL here, only extra 20% haircut on 400k = 80k extra loss
        norm_end = opt["cashflow_result"]["scenarios"]["NORMAL"]["ending_low_risk_assets"]
        stress_end = opt["cashflow_result"]["scenarios"]["STRESS"]["ending_low_risk_assets"]
        self.assertAlmostEqual(norm_end - stress_end, 80000.0, places=2)

        # Refinancing a debt already paid off by home sale must raise ValueError
        conflict_state = copy.deepcopy(state)
        conflict_state["decision_plan"]["options"][0]["refinances"] = [
            {
                "debt_id": "old_mortgage",
                "confirmed_refinance_amount": 0,
                "annual_payment_after_refinance": 0,
                "due_month": 12,
            }
        ]
        with self.assertRaises(ValueError):
            plan_engine.derive(conflict_state)

        # Unfunded underwater purchase (insufficient cash/liquidation) must still raise ValueError
        broke_state = copy.deepcopy(state)
        broke_state["assets"]["cash"] = 0
        broke_state["assets"]["low_risk_investments"] = 100000
        with self.assertRaises(ValueError):
            plan_engine.derive(broke_state)

    def test_lpr_rate_repricing_and_income_proportional_fund_offset_decay(self):
        state = make_base_state()
        state["decision_plan"] = {
            "horizon_months": 36,
            "protected_reserve": 200000,
            "options": [
                {
                    "id": "REPRICE_AND_OFFSET",
                    "kind": "HOME_PURCHASE",
                    "target_home_price": 3000000,
                    "down_payment": 1000000,
                    "transaction_costs": 60000,
                    "renovation_costs": 100000,
                    "moving_costs": 10000,
                    "spending_delta_annual": 0,
                    "provident_fund_offset_annual": 48000,
                    "loans": [
                        {
                            "loan_id": "comm_tranche",
                            "principal": 1200000,
                            "annual_rate": 0.031,
                            "years": 30,
                            "rate_type": "COMMERCIAL",
                        },
                        {
                            "loan_id": "fund_tranche",
                            "principal": 800000,
                            "annual_rate": 0.026,
                            "years": 30,
                            "rate_type": "PROVIDENT_FUND",
                        },
                    ],
                }
            ],
            "scenarios": make_scenarios(
                normal_extra={},
                stress_extra={
                    "income_overrides": {},
                    "rate_repricing": {"month": 12, "commercial_rate_delta": 0.005, "fund_rate_delta": 0.0},
                },
                severe_extra={"income_overrides": {k: 0 for k in state["income"]["stable_annual"]}},
            ),
        }
        derived = plan_engine.derive(state)
        opt = derived["options"][0]
        norm_sc = opt["cashflow_input"]["scenarios"]["NORMAL"]
        stress_sc = opt["cashflow_input"]["scenarios"]["STRESS"]
        sev_sc = opt["cashflow_input"]["scenarios"]["SEVERE"]

        # Provident fund offset: NORMAL gets full 48k deduction; SEVERE (0 income) gets 0 deduction
        self.assertAlmostEqual(sev_sc["spending_annual"] - norm_sc["spending_annual"], 48000.0, places=2)

        # LPR repricing at month 12 (+0.5% on commercial tranche only):
        # Verify exact monthly delta over 25 months (months 12..36 inclusive)
        old_comm_pmt = engine.mortgage_payment(1200000, 0.031, 30)
        rem_bal_11 = engine.remaining_mortgage_balance(1200000, 0.031, 30, 11)
        new_comm_pmt = engine.mortgage_payment(rem_bal_11, 0.036, (360 - 11) / 12.0)
        expected_25m_drag = (new_comm_pmt - old_comm_pmt) * 25.0

        norm_end = opt["cashflow_result"]["scenarios"]["NORMAL"]["ending_low_risk_assets"]
        stress_end = opt["cashflow_result"]["scenarios"]["STRESS"]["ending_low_risk_assets"]
        self.assertGreater(expected_25m_drag, 5000.0)
        self.assertAlmostEqual(norm_end - stress_end, expected_25m_drag, places=1)
        self.assertEqual(stress_sc["changes"][0]["month"], 12)

        # Mid-horizon income drop at month 6 also decays provident_fund_offset_annual proportionally
        mid_state = copy.deepcopy(state)
        base_inc = sum(mid_state["income"]["stable_annual"].values())
        half_overrides = {k: v * 0.5 for k, v in mid_state["income"]["stable_annual"].items()}
        mid_state["decision_plan"]["scenarios"]["STRESS"] = {
            "income_overrides": {},
            "spending_delta_annual": 0,
            "changes": [{"month": 6, "income_overrides": half_overrides}],
            "one_off_expenses": [],
            "refinance_overrides": {},
            "assumptions": ["mid-horizon 50% income drop"],
        }
        mid_opt = plan_engine.derive(mid_state)["options"][0]
        m6 = mid_opt["cashflow_input"]["scenarios"]["STRESS"]["changes"][0]
        self.assertAlmostEqual(m6["income_annual"], base_inc * 0.5, places=2)
        # Spending at month 6 increases by 24,000/yr (half of 48,000 offset lost)
        self.assertAlmostEqual(
            m6["spending_annual"] - mid_opt["cashflow_input"]["scenarios"]["NORMAL"]["spending_annual"],
            24000.0,
            places=2,
        )

    def test_cumulative_refi_safe_pool_and_haircut_extra_loss(self):
        state = make_base_state()
        # low_risk_assets = 1,400k; down+costs = 1,070k; liq net (30% of 400k) = 280k -> post = 610k
        # protected_reserve = 200k -> base safe pool = 410k
        # In SEVERE: extra_loss = 20% * 400k = 80k -> safe before car_loan = 330k
        # car_loan due m12 (150k shortfall) -> gap = 0, remaining safe for biz_loan = 180k
        # biz_loan due m24 (300k shortfall) -> gap = 300k - 180k = 120k
        state["decision_plan"] = {
            "horizon_months": 36,
            "protected_reserve": 200000,
            "options": [
                {
                    "id": "CUMULATIVE_REFI",
                    "kind": "HOME_PURCHASE",
                    "target_home_price": 3000000,
                    "down_payment": 900000,
                    "transaction_costs": 60000,
                    "renovation_costs": 100000,
                    "moving_costs": 10000,
                    "spending_delta_annual": 0,
                    "loans": [
                        {
                            "loan_id": "new_comm",
                            "principal": 2100000,
                            "annual_rate": 0.031,
                            "years": 30,
                            "rate_type": "COMMERCIAL",
                        }
                    ],
                    "investment_liquidation": {"gross_amount": 400000, "haircut_pct": 0.30},
                    "refinances": [
                        {
                            "debt_id": "car_loan",
                            "confirmed_refinance_amount": 0,
                            "annual_payment_after_refinance": 0,
                            "due_month": 12,
                        },
                        {
                            "debt_id": "biz_loan",
                            "confirmed_refinance_amount": 0,
                            "annual_payment_after_refinance": 0,
                            "due_month": 24,
                        },
                    ],
                }
            ],
            "scenarios": make_scenarios(
                normal_extra={"investment_haircut_pct": 0.30},
                stress_extra={"investment_haircut_pct": 0.50},
                severe_extra={"investment_haircut_pct": 0.50},
            ),
        }
        opt = plan_engine.derive(state)["options"][0]
        sev_loans = {ln["loan_id"]: ln for ln in opt["loans"] if ln["loan_id"].endswith(":SEVERE")}
        self.assertAlmostEqual(sev_loans["car_loan:SEVERE"]["safely_available_for_debt"], 330000.0, places=2)
        self.assertAlmostEqual(sev_loans["car_loan:SEVERE"]["refinance_gap"], 0.0, places=2)
        self.assertAlmostEqual(sev_loans["biz_loan:SEVERE"]["safely_available_for_debt"], 180000.0, places=2)
        self.assertAlmostEqual(sev_loans["biz_loan:SEVERE"]["refinance_gap"], 120000.0, places=2)

        # Reject REFINANCE option specifying both legacy debt_id and refinances array
        ambig = make_base_state()
        ambig["decision_plan"] = {
            "horizon_months": 36,
            "protected_reserve": 200000,
            "options": [
                {
                    "id": "AMBIG_REFI",
                    "kind": "REFINANCE",
                    "debt_id": "car_loan",
                    "confirmed_refinance_amount": 0,
                    "annual_payment_after_refinance": 0,
                    "due_month": 12,
                    "spending_delta_annual": 0,
                    "loans": [],
                    "refinances": [
                        {
                            "debt_id": "biz_loan",
                            "confirmed_refinance_amount": 0,
                            "annual_payment_after_refinance": 0,
                            "due_month": 24,
                        }
                    ],
                }
            ],
            "scenarios": make_scenarios(),
        }
        with self.assertRaises(ValueError):
            plan_engine.derive(ambig)

    def test_dynamic_pf_offset_cap_and_same_month_event_composition(self):
        state = make_base_state()
        # Single 1M commercial loan @ 4.0% / 30y -> annual payment ~ 57,289.84
        # Set provident_fund_offset_annual = 65,000 (> initial payment!)
        # 1) On rate hike (+0.5% at month 12), annual payment rises to ~60,700 (still <= 65,000),
        #    so provident fund covers the entire hike -> net out-of-pocket spending change = 0!
        # 2) On rate cut (-1.5% at month 12), annual payment drops to ~47,600 (< 65,000),
        #    so provident fund caps at new payment -> net out-of-pocket spending change = 0 (no phantom cashback)!
        # 3) Also test same-month composition: rate_repricing + refinance + spending_delta change all at month 12.
        state["decision_plan"] = {
            "horizon_months": 36,
            "protected_reserve": 200000,
            "options": [
                {
                    "id": "DYNAMIC_CAP",
                    "kind": "HOME_PURCHASE",
                    "target_home_price": 2000000,
                    "down_payment": 1000000,
                    "transaction_costs": 40000,
                    "renovation_costs": 60000,
                    "moving_costs": 10000,
                    "spending_delta_annual": 0,
                    "provident_fund_offset_annual": 65000,
                    "loans": [
                        {
                            "loan_id": "comm_only",
                            "principal": 1000000,
                            "annual_rate": 0.04,
                            "years": 30,
                            "rate_type": "COMMERCIAL",
                        }
                    ],
                    "refinances": [
                        {
                            "debt_id": "car_loan",
                            "confirmed_refinance_amount": 100000,
                            "annual_payment_after_refinance": 12000,
                            "due_month": 12,
                        }
                    ],
                }
            ],
            "scenarios": make_scenarios(
                normal_extra={
                    "rate_repricing": {"month": 12, "commercial_rate_delta": -0.015},
                    "changes": [{"month": 12, "spending_delta_annual": 10000}],
                },
                stress_extra={
                    "income_overrides": {},
                    "rate_repricing": {"month": 12, "commercial_rate_delta": 0.005},
                    "changes": [{"month": 12, "spending_delta_annual": 10000}],
                },
                severe_extra={"refinance_overrides": {"car_loan": 0}},
            ),
        }
        opt = plan_engine.derive(state)["options"][0]
        norm_sc = opt["cashflow_input"]["scenarios"]["NORMAL"]
        stress_sc = opt["cashflow_input"]["scenarios"]["STRESS"]
        # Both NORMAL (rate cut) and STRESS (rate hike) stay under 65k pf_offset cap,
        # so month-12 net mortgage cash outlay is 0 in both!
        # Month 12 delta vs initial = +10,000 (scenario change) + (12,000 - 36,000) (car_loan refi) = -14,000
        self.assertEqual(len(norm_sc["changes"]), 1)
        self.assertEqual(norm_sc["changes"][0]["month"], 12)
        self.assertAlmostEqual(
            norm_sc["changes"][0]["spending_annual"] - norm_sc["spending_annual"], -14000.0, places=2
        )
        self.assertAlmostEqual(
            stress_sc["changes"][0]["spending_annual"] - stress_sc["spending_annual"], -14000.0, places=2
        )


if __name__ == "__main__":
    unittest.main()
