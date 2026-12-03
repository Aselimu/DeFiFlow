"""The backtest engine on hand-checked price series, plus the real data file."""
from decimal import Decimal
from unittest import TestCase

from fastapi.testclient import TestClient

from backend import backtest, designer, main
from backend.designer import Budget
from backend.simulator import Loan


def window(*bars):
    """Bars are (low, close) at the scaled price. HF = price / 12 for the untouched position (876 USD debt)."""
    return {"id": "test", "group": "crisis", "label": "Test", "note": "", "start": "", "end": "", "opening": Decimal(15),
            "series": [(i * 3600, Decimal(str(low)), Decimal(str(close))) for i, (low, close) in enumerate(bars)]}


class BacktestTest(TestCase):
    client = TestClient(main.app)

    def replay(self, graph, budget, *bars):
        return backtest.replay(graph, budget, window(*bars), True)

    def test_plan_survives_a_fall_that_liquidates_the_bare_position(self):
        # 12.6 is HF 1.05. Repaying 120 gives 919.8/756 = 1.2167. A low of 11 is then 803/756 = 1.0622.
        result = self.replay(designer.single(1.1, "repay", 120), Budget(repay_usd=120), (15, 15), (12.6, 12.6), (11, 13.5))
        self.assertTrue(result["survived"])
        self.assertFalse(result["bare_survived"])
        self.assertEqual(result["worst_hf"], "1.0500")
        self.assertEqual(result["bare_worst_hf"], "0.9167")
        self.assertEqual(result["spent_usd"], 120)
        action = next(e for e in result["events"] if e["type"] == "repay")
        self.assertEqual((action["hf_before"], action["hf_after"]), ("1.0500", "1.2167"))

    def test_low_is_checked_before_the_plan_can_act(self):
        result = self.replay(designer.single(1.2, "repay", 120), Budget(), (15, 15), (11, 13.5))
        self.assertFalse(result["survived"])
        self.assertEqual(result["spent_usd"], 0)
        self.assertEqual(result["liquidated_i"], 1)

    def test_reserve_is_shared_by_the_whole_window_and_never_exceeded(self):
        result = self.replay(designer.single(1.5, "repay", 50), Budget(repay_usd=120), *[(13, 13)] * 6)
        self.assertEqual((result["spent_usd"], result["interventions"]), (100, 2))
        self.assertTrue(result["reserve_ran_out"])

    def test_the_loan_sets_threshold_size_and_scale(self):
        # The same relative fall with a tenth of the size and Fuji's 86% threshold: HF 1.29 at 6 USD, 0.903 at 4.2.
        loan = Loan(collateral_avax=2, debt_usd=8, avax_usd=6, threshold_pct=86)
        bars = window((15, 15), (10.5, 10.5))
        bare = backtest.replay(designer.single(0.5, "repay", 1), Budget(), bars, True, loan)
        self.assertEqual((bare["worst_hf"], bare["survived"]), ("0.9030", False))
        self.assertEqual(bare["points"][1]["price"], 10.5)  # the chart keeps the real price
        early = backtest.replay(designer.single(1.3, "repay", 1.25), Budget(repay_usd=1.25), bars, True, loan)
        self.assertEqual((early["worst_hf"], early["survived"], early["spent_usd"]), ("1.0702", True, 1.25))
        whole = backtest.replay(designer.single(1.3, "repay", 50), Budget(repay_usd=50), bars, True, loan)
        self.assertEqual((whole["spent_usd"], whole["interventions"], whole["final_hf"]), (8, 1, "99.0000"))

    def test_real_data_is_complete_and_the_bare_result_does_not_depend_on_the_plan(self):
        for w in backtest.dataset()["windows"]:
            times = [c[0] for c in w["candles"]]
            self.assertEqual(times, list(range(times[0], times[0] + 3600 * len(times), 3600)), w["id"])
            self.assertTrue(all(0 < float(low) <= float(close) for _, low, close in w["candles"]), w["id"])
        a = backtest.run(designer.single(1.1, "repay", 120), Budget())
        b = backtest.run(designer.single(1.2, "add", 10), Budget())
        self.assertEqual([w["bare_worst_hf"] for w in a["windows"]], [w["bare_worst_hf"] for w in b["windows"]])

    def test_penalty_and_end_value_follow_the_aave_rules(self):
        plan, budget = designer.single(1.1, "repay", 120), Budget(repay_usd=120, add_avax=1)
        saved = self.replay(plan, budget, (15, 15), (12.6, 12.6), (11, 15))
        # The bare loan closes at 12 USD: 876 x 1.09 / 12 = 79.57 AVAX sold, 20.43 left, 78.84 penalty.
        self.assertEqual((saved["penalty_usd"], saved["bare_penalty_usd"]), (0, 78.84))
        # 101 x 15 - 756 with the plan. 21.43 x 15 + 120 unspent without it. One AVAX is unspent on both sides.
        self.assertEqual((saved["worth_usd"], saved["bare_worth_usd"]), (759, 441.45))
        calm = self.replay(plan, budget, (15, 15), (12.6, 12.6), (14, 14))
        self.assertEqual((calm["interventions"], calm["worth_usd"]), (1, calm["bare_worth_usd"]))
        # A price that keeps falling can leave the survivor with less than the liquidated loan.
        falling = self.replay(plan, budget, (15, 15), (12.6, 12.6), (10.4, 10.4))
        self.assertTrue(falling["survived"])
        self.assertLess(falling["worth_usd"], falling["bare_worth_usd"])

    def test_recent_periods_end_together_and_have_their_own_score(self):
        report = backtest.run(designer.single(1.1, "repay", 120), Budget())
        windows = {w["id"]: w for w in backtest.dataset()["windows"]}
        self.assertEqual([w["id"] for w in report["windows"] if w["group"] == "period"], ["week", "month", "recent"])
        self.assertEqual([len(windows[i]["candles"]) for i in ("week", "month", "recent")], [168, 720, 2160])
        self.assertEqual(len({windows[i]["candles"][-1][0] for i in ("week", "month", "recent")}), 1)
        for group, key in (("crisis", "crises"), ("period", "periods")):
            self.assertEqual(report[key]["survived"], sum(w["survived"] for w in report["windows"] if w["group"] == group))
        self.assertTrue(all(w["series"][0][2] == w["opening"] for w in windows.values()))

    def test_endpoint_keeps_events_when_thinning_and_applies_the_budget_gate(self):
        graph = designer.single(1.2, "repay", 60).model_dump()
        body = {"graph": graph, "budget": {"repay_usd": 120, "add_avax": 20}, "window": "recent"}
        result = self.client.post("/playground/backtest", json=body)
        self.assertEqual(result.status_code, 200, result.text)
        replay = result.json()["replay"]
        self.assertLess(len(replay["points"]), 600)
        for event in replay["events"]:
            self.assertLess(event["i"], len(replay["points"]))
        self.assertEqual((result.json()["crises"]["total"], result.json()["periods"]["total"]), (5, 3))
        body["budget"]["repay_usd"] = 50
        self.assertEqual(self.client.post("/playground/backtest", json=body).status_code, 422)
