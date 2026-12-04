import json
import os
from unittest import TestCase
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from backend import alerts, main, vault
from backend.designer import Budget, single, tiered

E = 10 ** 18
TX = "0x" + "ab" * 32


class VaultTest(TestCase):
    client = TestClient(main.app)

    def setUp(self):
        alerts._last_send = 0.0
        main.notified.clear()

    def plan(self, graph, **budget):
        return self.client.post("/vault/plan", json={"graph": graph.model_dump(), "budget": budget})

    def test_tiered_flow_becomes_disjoint_rules_with_matching_hashes(self):
        graph = tiered(0.9, 0.25, 1.05, 1.5)
        body = self.plan(graph, repay_usd=3, add_avax=0.5).json()
        # USDC has 6 decimals, AVAX 18.
        self.assertEqual(body["rules"], [
            {"hfMin": "0", "hfMax": str(9 * E // 10), "action": 1, "amount": str(E // 4)},
            {"hfMin": str(9 * E // 10), "hfMax": str(105 * E // 100), "action": 0, "amount": "1500000"}])
        self.assertEqual((body["reserve_usdc"], body["reserve_avax"]), ("3000000", str(E // 2)))
        run = self.client.post("/playground/run", json={"graph": graph.model_dump()}).json()
        self.assertEqual((body["report_hash"], body["plan_hash"]), (run["report_hash"], run["plan_hash"]))

    def test_the_report_hash_covers_the_loan_and_the_plan_hash_does_not(self):
        graph = single(1.1, "repay", 120).model_dump()
        loan = {"collateral_avax": 2, "debt_usd": 8, "avax_usd": 6, "threshold_pct": 86}
        a, b = (self.client.post("/vault/plan", json={"graph": graph, "budget": {}, **extra}).json()
                for extra in ({}, {"loan": loan}))
        self.assertEqual(a["plan_hash"], b["plan_hash"])
        self.assertNotEqual(a["report_hash"], b["report_hash"])

    def test_unused_reserve_is_not_locked_and_budget_is_enforced(self):
        body = self.plan(single(1.1, "repay", 120), repay_usd=120).json()
        self.assertEqual(body["reserve_avax"], "0")
        self.assertEqual(self.plan(single(1.1, "repay", 121), repay_usd=120).status_code, 422)

    def test_unreachable_intervals_produce_no_rule(self):
        # Below 0.9 always takes the first branch, so a second check at 0.8 can never say yes.
        graph = tiered(0.9, 20, 0.8, 50)
        self.assertEqual([r["action"] for r in vault.rules(graph)], [1])
        self.assertEqual(vault.plan(graph, Budget())["reserve_usdc"], "0")

    def test_notify_reads_the_chain_once_and_rejects_foreign_contracts(self):
        build = json.loads(vault.BUILD.read_text(encoding="utf-8"))
        data = "0x" + "".join(f"{v:064x}" for v in (1, 2 * E // 100, 875 * E // 1000, 105 * E // 100))
        receipt = {"status": "0x1", "logs": [{"address": "0x1", "topics": [build["protectedTopic"]], "data": data}]}
        code = build["runtime"]

        async def rpc(client, method, params):
            return receipt if method == "eth_getTransactionReceipt" else code

        send = AsyncMock()
        with patch.dict(os.environ, {"TELEGRAM_BOT_TOKEN": "t"}), patch.object(vault, "_rpc", rpc), \
                patch.object(alerts, "send_telegram", send):
            code = "0x00"
            self.assertEqual(self.client.post("/vault/notify", json={"tx_hash": TX}).status_code, 422)
            send.assert_not_awaited()
            code = build["runtime"]
            self.assertEqual(self.client.post("/vault/notify", json={"tx_hash": TX}).json(),
                             {"telegram": {"state": "sent"}})
            text = send.await_args.args[0]
            self.assertIn("HF 0.8750 → 1.0500", text)
            self.assertIn("0.0200 AVAX added", text)
            self.assertIn(TX, text)
            self.assertEqual(self.client.post("/vault/notify", json={"tx_hash": TX}).status_code, 409)
            receipt["logs"] = []
            self.assertEqual(self.client.post("/vault/notify", json={"tx_hash": "0x" + "cd" * 32}).status_code, 422)


class CopiesTest(TestCase):
    def test_backend_copies_match_the_web_files(self):
        web = vault.BUILD.parent.parent.parent / "web/public"
        self.assertEqual(json.loads(vault.BUILD.read_text()), json.loads((web / "registry-build.json").read_text()),
                         "Run npm run contract, or copy web/public/registry-build.json to backend/data.")
        self.assertEqual(json.loads((vault.BUILD.parent / "fuji.json").read_text())["registryAddress"],
                         json.loads((web / "fuji.json").read_text())["registryAddress"],
                         "Set the same registryAddress in backend/data/fuji.json and web/public/fuji.json.")
