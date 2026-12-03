import os
from hashlib import sha256
from unittest import TestCase
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

from backend import alerts, main

TX = "0x" + "ab" * 32


def fixture():
    nodes = [("start", "start", 0), ("read", "read", 0), ("gate", "condition", 1.1),
             ("pay", "repay", 120), ("end", "end", 0)]
    edges = [("start", "next", "read"), ("read", "next", "gate"), ("gate", "yes", "pay"),
             ("gate", "no", "end"), ("pay", "next", "end")]
    return {"nodes": [dict(id=i, kind=k, value=v) for i, k, v in nodes],
            "edges": [dict(source=s, port=p, target=t) for s, p, t in edges]}


class PlaygroundTest(TestCase):
    client = TestClient(main.app)

    def run_graph(self, g, **extra):
        result = self.client.post("/playground/run", json={"graph": g, **extra})
        self.assertEqual(result.status_code, 200, result.text)
        return result.json()

    def test_threshold_and_wiring_change_execution(self):
        g = fixture()
        original = self.run_graph(g)
        self.assertEqual(original["report_hash"], "0x" + sha256(original["json"].encode()).hexdigest())
        mild = original["report"]["scenarios"][0]
        self.assertEqual(mild["metrics"]["hf_after"], "1.1250")
        self.assertNotIn("pay", [s["id"] for s in mild["steps"]])
        g["nodes"][2]["value"] = 1.2
        changed = self.run_graph(g)
        mild = changed["report"]["scenarios"][0]
        self.assertEqual(mild["metrics"]["debt_usd"], "756.0000")
        self.assertIn("pay", [s["id"] for s in mild["steps"]])
        self.assertNotEqual(original["plan_hash"], changed["plan_hash"])
        g["edges"][2]["target"], g["edges"][3]["target"] = "end", "pay"
        self.assertEqual(self.run_graph(g)["report"]["scenarios"][0]["metrics"]["hf_after"], "1.1250")

    def test_the_given_loan_decides_the_result(self):
        # 2 AVAX at 6 USD with Fuji's 86% threshold against 8 USD is 1.29, and 0.903 after a 30% fall.
        loan = {"collateral_avax": 2, "debt_usd": 8, "avax_usd": 6, "threshold_pct": 86}
        g = fixture()
        g["nodes"][3]["value"] = 1.25
        report = self.run_graph(g, loan=loan)["report"]
        self.assertEqual(report["loan"], loan)
        deep = report["scenarios"][2]
        self.assertEqual((deep["label"], deep["metrics"]["hf_before"], deep["metrics"]["hf_after"], deep["status"]),
                         ("AVAX −30%", "0.9030", "1.0702", "PASS"))
        g["nodes"][3]["value"] = 50  # more than the debt: only the debt is repaid
        deep = self.run_graph(g, loan=loan)["report"]["scenarios"][2]
        self.assertEqual((deep["metrics"]["effective_amount"], deep["metrics"]["hf_after"]), ("8.0000", "99.0000"))
        for bad in ({"debt_usd": 0}, {"avax_usd": -1}, {"threshold_pct": 120}):
            result = self.client.post("/playground/run", json={"graph": g, "loan": {**loan, **bad}})
            self.assertEqual(result.status_code, 422)

    def test_invalid_graphs_are_rejected(self):
        for edit in (lambda g: g["edges"].pop(), lambda g: g["edges"][2].update(target="gate"),
                     lambda g: g["nodes"][3].update(value=0), lambda g: g["nodes"][3].update(value=1.005),
                     lambda g: g["nodes"][3].update(value=1_000_001),
                     lambda g: g["nodes"].append(dict(id="orphan", kind="end", value=0))):
            graph = fixture()
            edit(graph)
            self.assertEqual(self.client.post("/playground/run", json={"graph": graph}).status_code, 422)


class AlertTest(TestCase):
    client = TestClient(main.app)

    def setUp(self):
        alerts._last_send = 0.0
        main.notified.clear()

    def test_alert_steps_are_marked_and_telegram_defaults_off(self):
        g = fixture()
        g["nodes"].insert(3, dict(id="ping", kind="alert", value=0))
        g["edges"][2] = dict(source="gate", port="yes", target="ping")
        g["edges"].append(dict(source="ping", port="next", target="pay"))
        report = self.client.post("/playground/run", json={"graph": g}).json()["report"]
        self.assertEqual([any(s["alert"] for s in c["steps"]) for c in report["scenarios"]], [False, True, True])
        with patch.dict(os.environ, {}, clear=True):
            self.assertEqual(self.client.get("/alerts/status").json(), {"telegram": False, "bot": None})
            self.assertEqual(self.client.post("/vault/notify", json={"tx_hash": TX}).status_code, 503)

    def test_telegram_errors_hide_the_token(self):
        async def broken(*args, **kwargs):
            raise httpx.ConnectError("https://api.telegram.org/botsecret-token/sendMessage")

        event = {"action": 0, "amount": 10 ** 6, "hf_before": 10 ** 18, "hf_after": 11 * 10 ** 17}

        async def protection(_):
            return event

        with patch.dict(os.environ, {"TELEGRAM_BOT_TOKEN": "secret-token", "TELEGRAM_CHAT_ID": "1"}), \
                patch.object(main.vault, "protection", protection), patch.object(httpx.AsyncClient, "post", broken):
            result = self.client.post("/vault/notify", json={"tx_hash": TX})
        self.assertEqual(result.json()["telegram"]["state"], "error")
        self.assertNotIn("secret-token", result.text)
