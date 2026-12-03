"""The read-only Aave view against a scripted mainnet RPC, and the agent tools that use it. No network."""
import asyncio
import json
import time
from unittest import TestCase
from unittest.mock import AsyncMock, patch

import httpx
from eth_utils import keccak

from backend import aave, agent, designer
from backend.designer import Budget

OWNER = "0x" + "ab" * 20
WAVAX, USDC, OTHER = ("0x" + c * 40 for c in "123")
ORACLE, DATA = "0x" + "4" * 40, "0x" + "5" * 40
USD, RAY = 10 ** 8, 10 ** 27
WAVAX_CONFIG = 7300 << 16 | 10900 << 32 | 18 << 48 | 1 << 58
USDC_CONFIG = 7950 << 16 | 10400 << 32 | 6 << 48


def encode(*values):
    return "0x" + "".join(f"{int(v, 16) if isinstance(v, str) else v:064x}" for v in values)


def symbol(name):
    return encode(32, len(name)) + name.encode().hex().ljust(64, "0")


class Chain:
    """100 AVAX at 10 USD backs 500 USDC. Health factor 1000 x 0.73 / 500 = 1.46."""

    def __init__(self):
        self.methods, self.blocks = [], set()
        self.answers = {
            "getUserAccountData(address)": encode(1000 * USD, 500 * USD, 0, 7300, 6800, 146 * 10 ** 16),
            "getReservesList()": encode(32, 3, WAVAX, OTHER, USDC),
            # Reserve 0 is collateral (bit 1), reserve 2 is borrowed (bit 4).
            "getUserConfiguration(address)": encode(0b010010),
            "getPriceOracle()": encode(ORACLE), "getPoolDataProvider()": encode(DATA),
            "latestRoundData()": encode(1, 10 * USD, 1, int(time.time()) - 120, 1),
            ("getUserReserveData(address,address)", WAVAX): encode(100 * 10 ** 18, 0, 0, 0, 0, 0, 0, 0, 1),
            ("getUserReserveData(address,address)", USDC): encode(0, 0, 500 * 10 ** 6, 0, 0, 0, 0, 0, 0),
            ("getAssetPrice(address)", WAVAX): encode(10 * USD), ("getAssetPrice(address)", USDC): encode(USD),
            ("getConfiguration(address)", WAVAX): encode(WAVAX_CONFIG), ("getConfiguration(address)", USDC): encode(USDC_CONFIG),
            ("symbol()", WAVAX): symbol("WAVAX"), ("symbol()", USDC): symbol("USDC")}

    def __call__(self, request):
        return httpx.Response(200, json=[{"id": c["id"], "result": self.answer(c)} for c in json.loads(request.content)])

    def answer(self, call):
        self.methods.append(call["method"])
        if call["method"] == "eth_blockNumber":
            return "0x64"
        tx, block = call["params"]
        self.blocks.add(block)
        for key, result in self.answers.items():
            name, asset = key if isinstance(key, tuple) else (key, "")
            if tx["data"].startswith("0x" + keccak(text=name)[:4].hex()) and (
                    not asset or asset == tx["to"] or asset[2:] in tx["data"]):
                return result
        raise AssertionError(tx)


class AaveTest(TestCase):
    def read(self, chain):
        return asyncio.run(aave.position(OWNER, httpx.MockTransport(chain)))

    def test_position_is_read_at_one_block_and_only_with_calls(self):
        chain = Chain()
        found = self.read(chain)
        self.assertEqual((found["collateral_usd"], found["debt_usd"], found["health_factor"]), (1000, 500, 1.46))
        self.assertEqual([(a["symbol"], a["supplied_usd"], a["debt_usd"], a["counts_as_collateral"]) for a in found["assets"]],
                         [("WAVAX", 1000, 0, True), ("USDC", 0, 500, False)])
        # 1 - 1 / 1.46
        self.assertEqual(found["avax_fall_to_liquidation_pct"], 31.5)
        self.assertEqual((chain.blocks, set(chain.methods)), ({"0x64"}, {"eth_blockNumber", "eth_call"}))

    def test_no_avax_liquidation_price_for_other_collateral_and_no_position_for_an_empty_wallet(self):
        bitcoin = Chain()
        bitcoin.answers["symbol()", WAVAX] = symbol("BTC.b")
        self.assertIsNone(self.read(bitcoin)["avax_fall_to_liquidation_pct"])
        with self.assertRaisesRegex(aave.AaveError, "BTC.b"):
            self.loan(bitcoin)
        empty = Chain()
        empty.answers["getUserAccountData(address)"] = encode(0, 0, 0, 0, 0, 2 ** 256 - 1)
        found = self.read(empty)
        self.assertEqual((found["found"], found["health_factor"], found["assets"]), (False, None, []))
        with self.assertRaisesRegex(aave.AaveError, "no Aave v3 debt"):
            self.loan(empty)

    def loan(self, chain, network="mainnet"):
        return asyncio.run(aave.loan(OWNER, network, httpx.MockTransport(chain)))

    def test_a_loan_for_the_tests_keeps_the_health_factor_aave_reports(self):
        for network in aave.NETWORKS:
            found = self.loan(Chain(), network)
            self.assertEqual(found.model_dump(), {"collateral_avax": 100, "debt_usd": 500, "avax_usd": 10, "threshold_pct": 73})
            self.assertEqual(float(found.hf), 1.46)
        owing = Chain()
        owing.answers["symbol()", USDC] = symbol("BTC.b")
        with self.assertRaisesRegex(aave.AaveError, "stablecoin"):
            self.loan(owing)

    def test_market_terms_and_rates(self):
        with patch.object(aave, "ASSETS", {"AVAX": WAVAX, "USDC": USDC}):
            chain = Chain()
            chain.answers["getReserveData(address)"] = encode(
                0, 0, 1000, 0, 340, RAY // 100, 3 * RAY // 100, 0, 0, 0, 0, 0)
            found = asyncio.run(aave.market(httpx.MockTransport(chain)))
        self.assertEqual((found["avax_usd"], found["price_age_minutes"]), (10, 2))
        avax, usdc = found["assets"]
        self.assertEqual((avax["supply_apr_pct"], avax["borrow_apr_pct"], avax["utilisation_pct"]), (1, 3, 34))
        self.assertEqual((avax["liquidation_threshold_pct"], avax["liquidation_penalty_pct"]), (73, 9))
        self.assertIsNone(usdc["borrow_apr_pct"])  # borrowing is switched off in its configuration

    def test_a_busy_rpc_is_replaced_by_the_next_one(self):
        chain, seen = Chain(), []

        def answer(request):
            seen.append(request.url.host)
            return httpx.Response(429) if len(seen) % 2 else chain(request)

        self.assertEqual(self.read(answer)["health_factor"], 1.46)
        self.assertEqual(len(set(seen)), 2)

    def test_rpc_failures_become_plain_messages(self):
        for response in (httpx.Response(429, text="slow down"), httpx.Response(200, text="<html>"),
                         httpx.Response(200, json=[{"id": 0, "error": {"message": "x"}}])):
            with self.assertRaises(aave.AaveError):
                self.read(lambda _, r=response: r)


class ToolTest(TestCase):
    def session(self, message, history=()):
        request = agent.ChatRequest(message=message, history=list(history), budget=Budget(repay_usd=120, add_avax=20),
                                    graph=agent.Canvas.model_validate(designer.single(1.1, "repay", 120).model_dump()))
        self.emit = AsyncMock()
        return agent.Session(request, self.emit)

    def test_only_an_address_the_user_wrote_is_looked_up(self):
        found = {"address": OWNER, "block": 1, "found": False, "collateral_usd": 0, "debt_usd": 0, "health_factor": None,
                 "assets": []}
        with patch.object(aave, "position", AsyncMock(return_value=found)) as read:
            said = {"role": "user", "text": f"mine is {OWNER.upper().replace('0X', '0x')}"}
            by_agent = {"role": "assistant", "text": f"is it {OWNER}?"}
            for session, address, allowed in (
                    (self.session(f"check {OWNER}"), OWNER, True), (self.session("check it", [said]), OWNER, True),
                    (self.session("check it", [by_agent]), OWNER, False), (self.session("check my loan"), OWNER, False),
                    (self.session(f"tx {OWNER}{'ab' * 12}"), OWNER, False), (self.session("check 0xabab"), "0xabab", False)):
                _, failed = asyncio.run(session.call("read_aave_position", {"address": address}))
                self.assertEqual(failed, not allowed)
        self.assertEqual(read.await_count, 2)

    def test_live_reads_are_limited_and_failures_go_back_to_the_model(self):
        session = self.session("market?")
        with patch.object(aave, "market", AsyncMock(side_effect=aave.AaveError("RPC is down"))) as read:
            answers = [asyncio.run(session.call("read_market", {})) for _ in range(agent.MAX_READS + 1)]
        self.assertTrue(all(failed for _, failed in answers))
        self.assertEqual(read.await_count, agent.MAX_READS)
        self.assertEqual(session.cards, [])

    def test_compare_uses_the_budget_and_its_plans_can_be_presented(self):
        session = self.session("which is better?")
        text, failed = asyncio.run(session.call("compare_plans", {"threshold": 1.15}))
        self.assertFalse(failed)
        plans = json.loads(text)
        self.assertEqual([p["draft"] for p in plans], [1, 2, 3])
        for _, graph in session.drafts:
            self.assertEqual(designer.budget_violations(graph, session.request.budget), [])
        self.assertEqual([r[0] for r in session.cards[0]["rows"]], ["Repay only", "Add only", "Both", "No plan"])
        self.assertFalse(asyncio.run(session.call("present_flow", {"draft": 3, "mode": "new"}))[1])
        self.assertTrue(asyncio.run(session.call("compare_plans", {"threshold": 1.25}))[1])
        self.assertFalse(asyncio.run(session.call("compare_plans", {"threshold": 1.1}))[1])
        self.assertTrue(asyncio.run(session.call("compare_plans", {"threshold": 1.2}))[1])  # draft limit
