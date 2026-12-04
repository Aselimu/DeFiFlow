"""Turns a tested graph into AaveGuard rules, and reads protection receipts from Fuji."""
import asyncio
import json
from decimal import Decimal
from pathlib import Path

import httpx
from pydantic import Field

from .designer import Budget
from .models import Model
from .playground import Graph
from .simulator import EXAMPLE, Loan, exact

RPC = "https://api.avax-test.network/ext/bc/C/rpc"
EXPLORER = "https://testnet.snowtrace.io/tx/"
# Copies of web/public/registry-build.json and fuji.json: a host like Vercel ships only the backend folder.
# tests/test_vault.py keeps them equal.
BUILD = Path(__file__).resolve().parent / "data/registry-build.json"
WAD = 10 ** 18
NO_LIMIT = 2 ** 128 - 1
MAX_RULES = 8
ACTIONS = {"repay": 0, "add": 1}
UNITS = {"repay": 10 ** 6, "add": WAD}  # USDC has 6 decimals, AVAX 18


class VaultError(Exception):
    pass


class VaultRequest(Model):
    graph: Graph
    budget: Budget
    loan: Loan = Field(default=EXAMPLE)


class ProtectionTx(Model):
    tx_hash: str = Field(pattern=r"^0x[a-f0-9]{64}$")


def units(kind: str, amount: float) -> int:
    return int(exact(amount) * UNITS[kind])


def rules(graph: Graph) -> list[dict]:
    """Each route to an intervention is one health factor interval. Intervals never overlap."""
    blocks = {n.id: n for n in graph.nodes}
    links = {(e.source, e.port): e.target for e in graph.edges}
    found = []

    def walk(node_id, low, high):
        node = blocks[node_id]
        if node.kind in ACTIONS:
            found.append({"hfMin": low, "hfMax": high, "action": ACTIONS[node.kind],
                          "amount": units(node.kind, node.value)})
        elif node.kind == "condition":
            cut = int(exact(node.value) * WAD)
            if low < min(high, cut):
                walk(links[node_id, "yes"], low, min(high, cut))
            if max(low, cut) < high:
                walk(links[node_id, "no"], max(low, cut), high)
        elif node.kind != "end":
            walk(links[node_id, "next"], low, high)

    walk(next(n.id for n in graph.nodes if n.kind == "start"), 0, NO_LIMIT)
    return sorted(found, key=lambda r: r["hfMin"])


def plan(graph: Graph, budget: Budget) -> dict:
    found = rules(graph)
    if not found:
        raise VaultError("This flow never repays or adds collateral, so there is nothing to protect with.")
    if len(found) > MAX_RULES:
        raise VaultError(f"The contract accepts at most {MAX_RULES} rules. Simplify the flow.")
    used = {r["action"] for r in found}
    # Integers travel as strings because JavaScript numbers cannot hold 18 decimals.
    return {
        "rules": [{k: v if k == "action" else str(v) for k, v in r.items()} for r in found],
        "reserve_usdc": str(units("repay", budget.repay_usd) if 0 in used else 0),
        "reserve_avax": str(units("add", budget.add_avax) if 1 in used else 0),
    }


async def _rpc(client: httpx.AsyncClient, method: str, params: list):
    response = await client.post(RPC, json={"jsonrpc": "2.0", "id": 1, "method": method, "params": params})
    return response.json().get("result")


async def protection(tx_hash: str) -> dict:
    """Reads the Protected event, but only from a contract running exactly our compiled code."""
    build = json.loads(BUILD.read_text(encoding="utf-8"))
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            # The RPC node answering us can lag a second or two behind the one the wallet used.
            for attempt in range(4):
                receipt = await _rpc(client, "eth_getTransactionReceipt", [tx_hash])
                if receipt or attempt == 3:
                    break
                await asyncio.sleep(1)
            if not receipt or receipt.get("status") != "0x1":
                raise VaultError("No successful Fuji transaction was found for this hash.")
            log = next((x for x in receipt["logs"] if x["topics"][:1] == [build["protectedTopic"]]), None)
            if log is None:
                raise VaultError("This transaction did not run a protection rule.")
            code = await _rpc(client, "eth_getCode", [log["address"], "latest"])
    except (httpx.HTTPError, ValueError) as error:
        raise VaultError(f"Fuji could not be read ({type(error).__name__}).") from None
    if code != build["runtime"]:
        raise VaultError("The event does not come from a DeFiFlow guard contract.")
    data = log["data"][2:]
    action, amount, before, after = (int(data[i:i + 64], 16) for i in range(0, 256, 64))
    return {"action": action, "amount": amount, "hf_before": before, "hf_after": after}


def spent(event: dict) -> str:
    if event["action"] == 0:
        return f"{Decimal(event['amount']) / UNITS['repay']:.2f} USDC repaid"
    return f"{Decimal(event['amount']) / WAD:.4f} AVAX added as collateral"


def message(event: dict, tx_hash: str) -> str:
    return "\n".join([
        "<b>DeFiFlow protection executed</b> · Aave v3 on Avalanche Fuji",
        f"HF {Decimal(event['hf_before']) / WAD:.4f} → {Decimal(event['hf_after']) / WAD:.4f}",
        f"{spent(event)}, from the reserve you locked.", "",
        f'<a href="{EXPLORER}{tx_hash}">View the transaction</a>', "<i>Testnet loan. No real funds.</i>"])
