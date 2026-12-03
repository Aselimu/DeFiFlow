"""The guardian against a scripted Fuji RPC. No network, no funded key."""
import asyncio
import json
import os
import tempfile
from pathlib import Path
from unittest import TestCase
from unittest.mock import AsyncMock, patch

import httpx
from eth_account import Account

from backend import guardian, vault
from backend.designer import tiered
from backend.guardian import Guardian, call_data, decide
from backend.hosted import LOCK, STATE, WATCHLIST, HostedGuardian
from backend.models import digest
from redis_stub import Redis

E = 10 ** 18
OWNER = "0x" + "ab" * 20
TX = "0x" + "cd" * 32
RULES = [{"hf_min": 0, "hf_max": 9 * E // 10, "amount": 2 * E // 100, "action": 1},
         {"hf_min": 9 * E // 10, "hf_max": 105 * E // 100, "amount": 1_500_000, "action": 0}]
FLOW = tiered(0.9, 0.02, 1.05, 1.5)
PLAN_HASH = int(digest(FLOW.model_dump()), 16)
LOW, SAFE = 875 * E // 1000, 125 * E // 100


def guard(**changes):
    return {"reserve_usdc": 3_000_000, "reserve_avax": 2 * E // 100, "plan_hash": PLAN_HASH, **changes}


def encode(*values):
    return "0x" + "".join(f"{v:064x}" for v in values)


class Chain:
    """Answers the RPC calls of one loan and records signed transactions."""

    def __init__(self, hf=SAFE, debt=8 * 10 ** 8):
        self.guard, self.hf, self.debt = guard(), hf, debt
        self.sent, self.methods, self.fail = [], [], {}
        self.code = json.loads(vault.BUILD.read_text(encoding="utf-8"))["runtime"]

    def __call__(self, request):
        body = json.loads(request.content)
        method, params = body["method"], body["params"]
        self.methods.append(method)
        if method in self.fail:
            return httpx.Response(200, json={"error": {"message": self.fail[method]}})
        if method == "eth_call":
            data = params[0]["data"]
            if data.startswith(call_data("getGuard(address)")):
                result = encode(*self.guard.values())
            elif data.startswith(call_data("getRules(address)")):
                result = encode(32, len(RULES), *(v for r in RULES for v in r.values()))
            elif data.startswith(call_data("getUserAccountData(address)")):
                assert params[0]["to"] == guardian.POOL
                result = encode(12 * 10 ** 8, self.debt, 0, 8600, 8250, self.hf)
            else:
                result = encode(1, 648725000, 1, 1, 1)
        elif method == "eth_sendRawTransaction":
            self.sent.append(params[0])
            self.guard["reserve_avax"] = 0
            self.hf = SAFE
            result = TX
        else:
            result = {"eth_getCode": self.code, "eth_estimateGas": hex(400_000), "eth_gasPrice": "0xa0",
                      "eth_getTransactionCount": "0x3", "eth_getBalance": hex(E // 20),
                      "eth_getTransactionReceipt": {"status": "0x1"}}[method]
        return httpx.Response(200, json={"result": result})


class GuardianTest(TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.key = Account.create()
        config = Path(self.dir.name) / "deployed.json"
        config.write_text(json.dumps({"registryAddress": "0x" + "ee" * 20}), encoding="utf-8")
        deployed = patch.object(guardian, "CONFIG", config)
        deployed.start()
        self.addCleanup(deployed.stop)

    def make(self, chain, key=True):
        env = {"GUARDIAN_PRIVATE_KEY": bytes(self.key.key).hex() if key else "", "TELEGRAM_BOT_TOKEN": ""}
        with patch.dict(os.environ, env):
            return Guardian(watchlist=Path(self.dir.name) / "watch.json", transport=httpx.MockTransport(chain))

    def ticks(self, bot, count=1, graph=None):
        async def go():
            if OWNER not in bot.watched:
                await bot.watch(OWNER, graph)
            for n in range(count):
                await bot.tick(n)
            await asyncio.gather(*bot.tasks)

        event = AsyncMock(return_value={"action": 1, "amount": 2 * E // 100, "hf_before": 875 * E // 1000,
                                        "hf_after": 105 * E // 100})
        with patch.object(vault, "protection", event), patch.dict(os.environ, {"TELEGRAM_BOT_TOKEN": ""}):
            asyncio.run(go())

    def test_decision_mirrors_the_contract(self):
        self.assertEqual(decide(guard(), RULES, SAFE, 1)["state"], "safe")
        self.assertEqual(decide(guard(), RULES, LOW, 1), {"state": "act", "hf": LOW, "action": 1, "amount": 2 * E // 100})
        self.assertEqual(decide(guard(reserve_avax=0), RULES, LOW, 1)["state"], "blocked")
        self.assertEqual(decide(guard(), RULES[1:], LOW, 1)["state"], "uncovered")
        # The contract wants the whole rule in the reserve, even when the debt is smaller.
        self.assertEqual(decide(guard(reserve_usdc=1_499_999), RULES, E, 1)["state"], "blocked")
        self.assertEqual(decide(guard(), RULES, 2 ** 256 - 1, 0)["state"], "no_loan")
        self.assertEqual(decide(guard(plan_hash=0), [], 0, 1)["state"], "closed")

    def test_safe_position_is_left_alone(self):
        chain = Chain()
        bot = self.make(chain)
        self.ticks(bot, 3)
        self.assertEqual(chain.sent, [])
        self.assertEqual(bot.status()["watched"][0]["state"], "safe")

    def test_protects_once_with_a_transaction_that_can_only_call_protect(self):
        chain = Chain(LOW)
        bot = self.make(chain)
        self.ticks(bot, 3)
        self.assertEqual(len(chain.sent), 1)
        self.assertEqual(Account.recover_transaction(chain.sent[0]), self.key.address)
        from eth_account.typed_transactions import TypedTransaction
        tx = TypedTransaction.from_bytes(__import__("hexbytes").HexBytes(chain.sent[0])).as_dict()
        self.assertEqual((tx["chainId"], tx["value"], tx["nonce"]), (43113, 0, 3))
        self.assertEqual("0x" + bytes(tx["to"]).hex(), bot.vault.lower())
        self.assertEqual("0x" + bytes(tx["data"]).hex(), call_data("protect(address)", OWNER))
        self.assertEqual((bot.log[0]["kind"], bot.log[0]["tx"]), ("protected", TX))

    def test_without_a_key_it_only_watches(self):
        chain = Chain(LOW)
        bot = self.make(chain, key=False)
        self.ticks(bot, 2)
        self.assertEqual((chain.sent, bot.status()["mode"], bot.log[0]["kind"]), ([], "watch-only", "act"))

    def test_never_signs_for_foreign_code_rejected_calls_or_high_fees(self):
        for setup in ("code", "estimate", "fee"):
            with self.subTest(setup):
                chain = Chain(LOW)
                if setup == "code":
                    chain.code = "0x00"
                if setup == "estimate":
                    chain.fail["eth_estimateGas"] = "execution reverted"
                bot = self.make(chain)
                with patch.object(guardian, "MAX_FEE", 1 if setup == "fee" else 10 ** 12):
                    self.ticks(bot)
                self.assertEqual((chain.sent, bot.log[0]["kind"]), ([], "error"))
                bot.watched.clear()
                bot.save()

    def test_daily_limit_and_empty_reserve_stop_it(self):
        chain = Chain(LOW)
        with patch.object(guardian, "MAX_TX_PER_DAY", 0):
            bot = self.make(chain)
            self.ticks(bot)
        self.assertIn("daily transaction limit", bot.log[0]["text"])
        chain.guard["reserve_avax"] = 0
        bot.hold.clear()
        self.ticks(bot, 3)
        self.assertEqual(chain.sent, [])
        self.assertEqual([e["kind"] for e in bot.log].count("blocked"), 1)

    def test_unreadable_chain_and_missing_contract_never_lead_to_a_transaction(self):
        chain = Chain(LOW)
        bot = self.make(chain)
        asyncio.run(bot.watch(OWNER))
        chain.fail["eth_call"] = "down"
        with self.assertRaisesRegex(guardian.GuardianError, "Fuji rejected"):
            self.ticks(bot)
        config = Path(self.dir.name) / "fuji.json"
        config.write_text('{"registryAddress": null}', encoding="utf-8")
        chain.fail.clear()
        with patch.object(guardian, "CONFIG", config):
            self.ticks(bot, 2)
        self.assertEqual((chain.sent, list(bot.watched)), ([], [OWNER]))

    def test_alert_blocks_fire_once_per_crossing_and_only_for_the_approved_flow(self):
        chain = Chain(LOW)
        bot = self.make(chain, key=False)
        with self.assertRaisesRegex(guardian.GuardianError, "not the one approved"):
            asyncio.run(bot.watch(OWNER, tiered(0.9, 0.02, 1.05, 1)))
        self.assertEqual(bot.watched, {})
        for hf in (LOW, LOW, SAFE, LOW):
            chain.hf = hf
            self.ticks(bot, 1, FLOW)
        self.assertEqual([e["kind"] for e in bot.log].count("alert"), 2)
        self.assertTrue(bot.status()["watched"][0]["alerts"])
        # The flow survives a restart.
        self.assertEqual(self.make(chain).graphs, {OWNER: FLOW})

    def test_watch_list_survives_a_restart_and_closed_positions_leave_it(self):
        chain = Chain()
        self.ticks(self.make(chain))
        bot = self.make(chain)
        self.assertEqual(list(bot.watched), [OWNER])
        chain.debt = 0
        self.ticks(bot)
        self.assertEqual(bot.log[0]["kind"], "no_loan")
        chain.guard["plan_hash"] = 0
        self.ticks(bot)
        self.assertEqual((bot.watched, bot.log[0]["kind"]), ({}, "closed"))
        with self.assertRaises(guardian.GuardianError):
            asyncio.run(self.make(chain).watch(OWNER))

    def test_status_and_errors_never_contain_the_key(self):
        bot = self.make(Chain(LOW))
        self.ticks(bot)
        self.assertNotIn(bytes(self.key.key).hex(), json.dumps(bot.status()))
        with patch.dict(os.environ, {"GUARDIAN_PRIVATE_KEY": "secret-typo"}):
            broken = Guardian(watchlist=Path(self.dir.name) / "none.json")
        self.assertEqual(broken.status()["mode"], "watch-only")
        self.assertNotIn("secret-typo", json.dumps(broken.status()))


class HostedGuardianTest(TestCase):
    """Each call makes a new guardian, as on Vercel. Only the store is shared."""

    setUp_chain = GuardianTest.setUp

    def setUp(self):
        self.setUp_chain()
        self.redis = Redis()

    def call(self, chain, work):
        async def go():
            bot = HostedGuardian(None, self.redis.store(), httpx.MockTransport(chain))
            return await work(bot)

        event = AsyncMock(return_value={"action": 1, "amount": 2 * E // 100, "hf_before": 875 * E // 1000,
                                        "hf_after": 105 * E // 100})
        env = {"GUARDIAN_PRIVATE_KEY": bytes(self.key.key).hex(), "TELEGRAM_BOT_TOKEN": ""}
        with patch.object(vault, "protection", event), patch.dict(os.environ, env):
            return asyncio.run(go())

    def later(self):
        state = json.loads(self.redis.data[STATE])
        self.redis.data[STATE] = json.dumps({**state, "tried": 0})

    def test_hosted_requests_share_one_watch_list_and_protect_once(self):
        chain = Chain(hf=LOW)
        self.call(chain, lambda bot: bot.watch(OWNER, FLOW))
        self.assertEqual(chain.sent, [])
        status = self.call(chain, lambda bot: bot.visit())
        self.assertEqual(len(chain.sent), 1)
        self.assertIn("protected", [e["kind"] for e in status["log"]])
        self.assertFalse(status["always_on"])
        calls = len(chain.methods)
        self.assertEqual(self.call(chain, lambda bot: bot.visit())["log"], status["log"])
        self.assertEqual(len(chain.methods), calls)  # too early for another check
        self.later()
        chain.hf, chain.guard["reserve_avax"] = LOW, 2 * E // 100
        self.call(chain, lambda bot: bot.visit())
        self.assertEqual(len(chain.sent), 1)  # the pause after a transaction is shared too
        self.assertNotIn(LOCK, self.redis.data)

    def test_hosted_lock_stops_a_second_check(self):
        chain = Chain(hf=LOW)
        self.call(chain, lambda bot: bot.watch(OWNER))
        self.redis.data[LOCK] = "someone else"
        self.call(chain, lambda bot: bot.visit())
        self.assertEqual((chain.sent, self.redis.data[LOCK]), ([], "someone else"))

    def test_hosted_closed_plan_leaves_the_list(self):
        chain = Chain()
        self.call(chain, lambda bot: bot.watch(OWNER))
        chain.guard = guard(plan_hash=0)
        self.assertEqual(self.call(chain, lambda bot: bot.visit())["watched"], [])
        self.assertEqual(self.redis.data[WATCHLIST], {})

    def test_hosted_without_memory_does_nothing(self):
        chain = Chain(hf=LOW)
        self.redis.down = True
        self.assertIn("shared memory", self.call(chain, lambda bot: bot.visit())["problem"])
        with self.assertRaises(guardian.GuardianError):
            self.call(chain, lambda bot: bot.watch(OWNER))
        self.assertEqual(chain.sent, [])
        with patch.dict(os.environ, {"GUARDIAN_PRIVATE_KEY": ""}):
            status = asyncio.run(HostedGuardian(None, None, httpx.MockTransport(chain)).visit())
        self.assertIn("Upstash", status["problem"])
