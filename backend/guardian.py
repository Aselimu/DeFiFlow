"""Guardian: watches enrolled Aave loans on Fuji and triggers the rule their owner approved.

No model decides here. The code finds the matching rule, the contract enforces it and its reserve.
The key can only be used for AaveGuard.protect(owner) on Fuji. Without a key the guardian only watches.
Claude, when configured, writes a short review after something happened. It is never asked first.
"""
import asyncio
import json
import logging
import time
from collections import deque
from datetime import datetime, timezone
from decimal import Decimal
from html import escape
from pathlib import Path

import anthropic
import httpx
from eth_account import Account
from eth_utils import keccak, to_checksum_address
from pydantic import Field

from . import alerts, vault
from .backtest import Router
from .models import Model, digest
from .playground import Graph

logger = logging.getLogger(__name__)
CHAIN_ID = 43113
INTERVAL = 6  # seconds between checks
COOLDOWN = 12  # seconds after a transaction, so a lagging RPC node cannot make us act twice
MAX_WATCHED = 25
MAX_TX_PER_DAY = 100
MAX_REVIEWS_PER_DAY = 20
MAX_GAS = 700_000
MAX_FEE = 100 * 10 ** 9  # wei per gas
TIP = 10 ** 8
# Aave v3 Pool on Fuji, the address fixed in AaveGuard. Aave prices AVAX there with this Chainlink feed.
POOL = "0x8B9b2AF4afB389b4a70A474dfD4AdCD4a302bb40"
FEED = "0x5498BB86BC934c8D34FDA08E81D444153d0D06aD"
FEED_MAX_AGE = 3600  # only for the display, Aave decides which price it uses
TARGET = 105 * 10 ** 16
CONFIG = vault.BUILD.parent / "fuji.json"
WATCHLIST = Path(__file__).resolve().parent / "data/guardian_watch.json"


class GuardianError(Exception):
    pass


class WatchRequest(Model):
    owner: str = Field(pattern=r"^0x[a-fA-F0-9]{40}$")
    graph: Graph | None = None  # the approved flow, needed only for its alert blocks


def call_data(signature: str, owner: str = "") -> str:
    return "0x" + keccak(text=signature)[:4].hex() + (owner[2:].lower().rjust(64, "0") if owner else "")


def words(data: str) -> list[int]:
    return [int(data[i:i + 64], 16) for i in range(2, len(data), 64)]


def read_guard(data: str) -> dict:
    return dict(zip(("reserve_usdc", "reserve_avax", "plan_hash"), words(data)))


def read_rules(data: str) -> list[dict]:
    flat = words(data)[2:]  # offset and length come first
    return [dict(zip(("hf_min", "hf_max", "amount", "action"), flat[i:i + 4])) for i in range(0, len(flat), 4)]


def decide(guard: dict, rules: list[dict], hf: int, debt: int) -> dict:
    """What the contract would do now. Mirrors AaveGuard.protect."""
    if not guard["plan_hash"]:
        return {"state": "closed", "hf": None}
    if not debt:
        return {"state": "no_loan", "hf": None}
    rule = next((r for r in rules if r["hf_min"] <= hf < r["hf_max"]), None)
    if rule is None:
        return {"state": "safe" if hf >= TARGET else "uncovered", "hf": hf}
    reserve = guard["reserve_usdc" if rule["action"] == 0 else "reserve_avax"]
    return {"state": "blocked" if rule["amount"] > reserve else "act", "hf": hf, "action": rule["action"],
            "amount": rule["amount"]}


def show(wei: int | None) -> str:
    return "n/a" if wei is None else f"{Decimal(wei) / vault.WAD:.4f}"


def usdc(amount: int) -> str:
    return f"{Decimal(amount) / vault.UNITS['repay']:.2f}"


def action(rule: dict) -> str:
    return f"repay {usdc(rule['amount'])} USDC" if rule["action"] == 0 else f"add {show(rule['amount'])} AVAX"


def describe(decision: dict) -> str:
    hf, state = f"Health factor {show(decision['hf'])}", decision["state"]
    if state == "act":
        return f"{hf}. The approved rule says {action(decision)}."
    if state == "blocked":
        return f"{hf}. The rule says {action(decision)}, but the reserve cannot cover it. The owner has to act."
    return {
        "safe": f"{hf}. No rule applies, nothing to do.",
        "uncovered": f"{hf} is below 1.05 and no approved rule covers it. The owner has to act.",
        "no_loan": "There is no Aave debt to protect right now. Still watching.",
        "closed": "The plan was ended and its reserve returned. The guardian stopped watching.",
    }[state]


def reaches_alert(graph: Graph, hf: int) -> bool:
    """An alert block before the action, or on a path without one. After an action the protection message is sent."""
    router = Router(graph)
    path, _ = router.route(Decimal(hf) / vault.WAD)
    return any(router.blocks[p].kind == "alert" for p in path)


class Guardian:
    def __init__(self, agents=None, announced=None, watchlist: Path = WATCHLIST, transport=None):
        self.agents, self.announced, self.watchlist = agents, announced, watchlist
        self.http = httpx.AsyncClient(timeout=10, transport=transport)
        self.account, self.key_problem, self.problem = None, None, None
        key = alerts.env("GUARDIAN_PRIVATE_KEY")
        if key:
            try:
                self.account = Account.from_key(key)
            except Exception:  # the error text could contain the key
                self.key_problem = "GUARDIAN_PRIVATE_KEY is not a valid private key."
        self.watched: dict[str, dict] = {}
        self.graphs: dict[str, Graph] = {}
        if watchlist.exists():
            for owner, graph in json.loads(watchlist.read_text(encoding="utf-8")).items():
                self.watched[owner] = {}
                if graph:
                    self.graphs[owner] = Graph.model_validate(graph)
        self.log: deque = deque(maxlen=60)
        self.sent: deque = deque()
        self.reviews: deque = deque()
        self.hold: dict[str, float] = {}
        self.checked, self.balance, self.feed, self.verified = None, None, None, None
        self.tasks: set[asyncio.Task] = set()

    @property
    def vault(self) -> str | None:
        """Read each time, so a newly deployed contract needs no restart."""
        address = json.loads(CONFIG.read_text(encoding="utf-8"))["registryAddress"]
        return to_checksum_address(address) if address else None

    # reading Fuji
    async def rpc(self, method: str, params: list):
        try:
            response = await self.http.post(vault.RPC, json={"jsonrpc": "2.0", "id": 1, "method": method,
                                                             "params": params})
            body = response.json()
        except (httpx.HTTPError, ValueError) as error:
            raise GuardianError(f"Fuji could not be read ({type(error).__name__}).") from None
        if "error" in body:
            raise GuardianError(f"Fuji rejected {method}: {str(body['error'].get('message'))[:120]}")
        return body.get("result")

    async def call(self, to: str, data: str) -> str:
        return await self.rpc("eth_call", [{"to": to, "data": data}, "latest"])

    async def look(self, owner: str) -> tuple[dict, list[dict], dict]:
        if not self.vault:
            raise GuardianError("No contract address is set in backend/data/fuji.json yet.")
        guard = read_guard(await self.call(self.vault, call_data("getGuard(address)", owner)))
        if not guard["plan_hash"]:
            return guard, [], decide(guard, [], 0, 0)
        rules = read_rules(await self.call(self.vault, call_data("getRules(address)", owner)))
        account = words(await self.call(POOL, call_data("getUserAccountData(address)", owner)))
        return guard, rules, decide(guard, rules, account[5], account[1])

    async def verify(self):
        """The key must never sign for a contract other than the one we compiled."""
        if self.verified != self.vault:
            runtime = json.loads(vault.BUILD.read_text(encoding="utf-8"))["runtime"]
            if await self.rpc("eth_getCode", [self.vault, "latest"]) != runtime:
                raise GuardianError("The contract address does not run the DeFiFlow code.")
            self.verified = self.vault

    async def read_feed(self):
        data = words(await self.call(FEED, call_data("latestRoundData()")))
        self.feed = {"price": data[1] / 1e8, "updated": data[3], "address": FEED,
                     "stale": time.time() - data[3] > FEED_MAX_AGE}

    # acting
    def note(self, owner: str, kind: str, text: str, **extra) -> dict:
        entry = {"time": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC"), "owner": owner,
                 "kind": kind, "text": text, **extra}
        self.log.appendleft(entry)
        return entry

    async def protect(self, owner: str) -> str:
        day_ago = time.time() - 86400
        while self.sent and self.sent[0] < day_ago:
            self.sent.popleft()
        if len(self.sent) >= MAX_TX_PER_DAY:
            raise GuardianError("The daily transaction limit of the guardian is reached.")
        await self.verify()
        me = self.account.address
        call = {"from": me, "to": self.vault, "data": call_data("protect(address)", owner)}
        # The estimate runs the call first, so a rule the contract would reject is never sent.
        gas = int(await self.rpc("eth_estimateGas", [call]), 16) * 5 // 4
        fee = max(int(await self.rpc("eth_gasPrice", []), 16) * 2, TIP)
        if gas > MAX_GAS or fee > MAX_FEE:
            raise GuardianError("The network fee is above the guardian's limit.")
        nonce = int(await self.rpc("eth_getTransactionCount", [me, "pending"]), 16)
        signed = self.account.sign_transaction({
            "chainId": CHAIN_ID, "type": 2, "nonce": nonce, "to": self.vault, "value": 0, "gas": gas,
            "maxFeePerGas": fee, "maxPriorityFeePerGas": TIP, "data": call["data"]})
        self.hold[owner] = time.time() + COOLDOWN
        self.sent.append(time.time())
        return await self.rpc("eth_sendRawTransaction", ["0x" + bytes(signed.raw_transaction).hex()])

    async def check(self, owner: str):
        if self.hold.get(owner, 0) > time.time():
            return
        guard, _, decision = await self.look(owner)
        seen = self.watched.get(owner)
        if seen is None:
            return
        before = seen.get("state")
        state = decision["state"]
        if state == "closed":
            self.watched.pop(owner, None)
            self.graphs.pop(owner, None)
            self.save()
            self.note(owner, state, describe(decision))
            return
        seen.update(state=state, hf=show(decision["hf"]), text=describe(decision),
                    reserve_usdc=usdc(guard["reserve_usdc"]), reserve_avax=show(guard["reserve_avax"]))
        self.alert(owner, decision["hf"])
        if state == "act" and self.account:
            try:
                tx = await self.protect(owner)
            except GuardianError as error:
                self.hold[owner] = time.time() + 60
                text = f"{describe(decision)} Not confirmed, trying again in a minute. {error}"
                if not any(e["owner"] == owner and e["text"] == text for e in list(self.log)[:5]):
                    entry = self.note(owner, "error", text)
                    self.later(self.follow_up(entry, "<b>DeFiFlow guardian could not protect</b> · Avalanche Fuji\n"
                                              f"<code>{owner}</code>\n{escape(text)}"))
                return
            entry = self.note(owner, "sent", f"{describe(decision)} Transaction sent.", tx=tx)
            await self.settle(entry, tx)
        elif state != before:
            entry = self.note(owner, state, describe(decision) +
                              (" Watch-only: no guardian wallet is configured." if state == "act" else ""))
            if state in ("blocked", "uncovered"):
                self.later(self.follow_up(entry, "<b>DeFiFlow guardian needs you</b> · Avalanche Fuji\n"
                                          f"<code>{owner}</code>\n{entry['text']}"))

    def alert(self, owner: str, hf: int | None):
        """Sends the flow's own alert block once, each time the live health factor newly reaches it."""
        graph, seen = self.graphs.get(owner), self.watched[owner]
        seen["alerts"] = bool(graph and any(n.kind == "alert" for n in graph.nodes))
        reached = bool(graph and hf is not None and reaches_alert(graph, hf))
        if reached and not seen.get("alerting"):
            entry = self.note(owner, "alert", f"Health factor {show(hf)} reached the alert block of the plan.")
            self.later(self.tell(entry, "<b>DeFiFlow alert</b> · Aave v3 on Avalanche Fuji\n"
                                 f"<code>{owner}</code>\n{entry['text']}"))
        seen["alerting"] = reached

    async def settle(self, entry: dict, tx: str):
        for _ in range(30):
            try:
                if await self.rpc("eth_getTransactionReceipt", [tx]):
                    break
            except GuardianError:
                pass
            await asyncio.sleep(1)
        else:
            self.hold[entry["owner"]] = time.time() + 60
            entry.update(kind="error", text=entry["text"] + " Not confirmed yet, checking again in a minute.")
            return
        self.hold[entry["owner"]] = time.time() + COOLDOWN
        try:
            event = await vault.protection(tx)
        except vault.VaultError as error:
            entry.update(kind="error", text=f"The protection transaction did not succeed. {error}")
            return
        entry.update(kind="protected", text=f"Protected. Health factor {show(event['hf_before'])} to "
                     f"{show(event['hf_after'])}, {vault.spent(event)}, from the reserve.")
        if self.announced is not None:
            self.announced[tx] = None
        self.later(self.follow_up(entry, vault.message(event, tx) + "\n<i>Triggered by the guardian.</i>"))

    def later(self, work):
        task = asyncio.create_task(work)
        self.tasks.add(task)
        task.add_done_callback(self.tasks.discard)

    async def follow_up(self, entry: dict, message: str):
        """Telegram and the review run beside the watch loop and can never hold it up."""
        await self.tell(entry, message)
        await self.review(entry)

    async def tell(self, entry: dict, message: str):
        if alerts.env("TELEGRAM_BOT_TOKEN"):
            for attempt in range(3):
                try:
                    entry["telegram"] = (await alerts.push(message))["state"]
                    break
                except alerts.AlertError:  # another alert was just sent
                    await asyncio.sleep(alerts.MIN_INTERVAL + 1)
            else:
                entry["telegram"] = "error"

    async def review(self, entry: dict):
        if not self.agents:
            return
        while self.reviews and self.reviews[0] < time.time() - 86400:
            self.reviews.popleft()
        if len(self.reviews) >= MAX_REVIEWS_PER_DAY:
            return
        self.reviews.append(time.time())
        try:
            guard, rules, decision = await self.look(entry["owner"])
            facts = {"what_happened": entry["text"], "state_now": describe(decision),
                     "reserve_left": {"USDC": usdc(guard["reserve_usdc"]), "AVAX": show(guard["reserve_avax"])},
                     "rules": [{"if_hf_from": show(r["hf_min"]), "to_below": show(r["hf_max"]), "do": action(r)}
                               for r in rules]}
            response = await self.agents.client.messages.create(
                model=self.agents.model, max_tokens=3000, output_config={"effort": "low"},
                system="You review events of a contract that protects a real Aave v3 loan on the Avalanche Fuji testnet. "
                       "In at most three short plain sentences, say what is left to protect the loan and the one thing "
                       "its owner should do or watch next. Use only the given facts. Below health factor 1 Aave can "
                       "liquidate the loan. The owner can repay or add collateral on Aave at any time, or withdraw the "
                       "unused reserve and approve a new plan. No markdown.",
                messages=[{"role": "user", "content": json.dumps(facts)}])
            text = " ".join(b.text.strip() for b in response.content if b.type == "text").strip()
            if text and response.stop_reason == "end_turn":
                entry["review"] = text
        except (anthropic.AnthropicError, GuardianError) as error:
            logger.warning("Guardian review failed (%s)", type(error).__name__)

    # the watch list
    def save(self):
        self.watchlist.write_text(json.dumps({
            owner: self.graphs[owner].model_dump() if owner in self.graphs else None for owner in sorted(self.watched)}), encoding="utf-8")

    async def watch(self, owner: str, graph: Graph | None = None):
        owner = owner.lower()
        if owner not in self.watched and len(self.watched) >= MAX_WATCHED:
            raise GuardianError("The guardian already watches as many loans as it can.")
        guard, _, decision = await self.look(owner)
        if decision["state"] == "closed":
            raise GuardianError("This wallet has no approved plan in the contract.")
        if graph:
            # Only the flow whose hash the owner approved on-chain may send alerts for this loan.
            if digest(graph.model_dump()) != f"0x{guard['plan_hash']:064x}":
                raise GuardianError("This flow is not the one approved on-chain.")
            self.graphs[owner] = graph
        if owner not in self.watched:
            self.watched[owner] = {}
            self.note(owner, "watching", "Started watching this loan.")
        self.save()

    def status(self) -> dict:
        return {"mode": "active" if self.account else "watch-only", "problem": self.key_problem or self.problem,
                "address": self.account.address if self.account else None,
                "balance": show(self.balance) if self.balance is not None else None,
                "vault": self.vault, "interval": INTERVAL, "always_on": True, "checked": self.checked, "feed": self.feed,
                "reviews": bool(self.agents),
                "watched": [{"owner": owner, **seen} for owner, seen in self.watched.items()],
                "log": list(self.log)}

    async def tick(self, count: int = 0):
        if count % 10 == 0:
            await self.read_feed()
            if self.account:
                self.balance = int(await self.rpc("eth_getBalance", [self.account.address, "latest"]), 16)
        problems = []
        for owner in list(self.watched) if self.vault else []:
            try:
                await self.check(owner)
            except GuardianError as error:  # one loan must not stop the others
                problems.append(str(error))
        if problems:
            raise GuardianError(problems[0])
        self.checked = int(time.time())

    async def run(self):
        count = 0
        while True:
            try:
                await self.tick(count)
                self.problem = None
                count += 1
            except GuardianError as error:
                self.problem = str(error)
            except Exception:
                logger.exception("The guardian check failed")
                self.problem = "The last check failed unexpectedly. Trying again."
            await asyncio.sleep(INTERVAL)
