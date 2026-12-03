"""Read-only view of Aave v3 on Avalanche, mainnet and Fuji. No key, no signature, no transaction."""
import time
from dataclasses import dataclass
from typing import Literal

import httpx
from eth_utils import keccak

from .simulator import Loan


@dataclass(frozen=True)
class Network:
    name: str
    rpcs: tuple[str, ...]  # public, tried in order
    pool: str
    provider: str  # pool.ADDRESSES_PROVIDER()
    feed: str  # Chainlink AVAX/USD


NetworkId = Literal["mainnet", "fuji"]
NETWORKS = {
    "mainnet": Network("Avalanche mainnet", (
        "https://api.avax.network/ext/bc/C/rpc", "https://avalanche-c-chain-rpc.publicnode.com"),
                       "0x794a61358D6845594F94dc1DB02A252b5b4814aD", "0xa97684ead0e402dC232d5A977953DF7ECBaB3CDb",
                       "0x0A77230d17318075983913bC2145DB16C7366156"),
    "fuji": Network("Avalanche Fuji", (
        "https://api.avax-test.network/ext/bc/C/rpc", "https://avalanche-fuji-c-chain-rpc.publicnode.com"),
                    "0x8B9b2AF4afB389b4a70A474dfD4AdCD4a302bb40", "0x07D04EfAAA0Ac69D19d107795aF247C42Eb50F1C",
                    "0x5498BB86BC934c8D34FDA08E81D444153d0D06aD"),
}
ASSETS = {"AVAX": "0xB31f66AA3C1e785363F0875A1B74E27b85FD66c7", "sAVAX": "0x2b2C81e08f1Af8835a78Bb2A90AE924ACE0eA4bE",
          "USDC": "0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E"}
AVAX_LIKE = {"WAVAX", "SAVAX"}
DOLLARS = {"USDC", "USDT", "USDC.E", "USDT.E", "DAI.E", "AUSD", "GHO"}
RAY, USD = 10 ** 27, 10 ** 8
TERMS_AGE = 60  # seconds the loan defaults are reused
DUST = 0.01  # USD


class AaveError(Exception):
    """Safe to show to the user."""


def words(result: str) -> list[int]:
    return [int(result[i:i + 64], 16) for i in range(2, len(result) - 63, 64)]


def address(word: int) -> str:
    return f"0x{word:040x}"


def text(result: str) -> str:
    """A Solidity string return value."""
    data = bytes.fromhex(result[2:])
    size = int.from_bytes(data[32:64], "big")
    return data[64:64 + size].decode("utf-8", "replace")


def bits(config: int, start: int, width: int = 16) -> int:
    return config >> start & (1 << width) - 1


class Reader:
    """Calls several contract functions at one block, so the numbers belong together."""

    def __init__(self, transport=None, network: NetworkId = "mainnet"):
        self.network = NETWORKS[network]
        self.client = httpx.AsyncClient(timeout=15, transport=transport)
        self.block = "latest"

    async def __aenter__(self):
        result = await self.post([{"method": "eth_blockNumber", "params": []}])
        self.block = result[0]
        return self

    async def __aexit__(self, *_):
        await self.client.aclose()

    async def post(self, requests: list[dict]) -> list[str]:
        body = [{"jsonrpc": "2.0", "id": i, **r} for i, r in enumerate(requests)]
        problem = ""
        for url in self.network.rpcs:
            try:
                response = await self.client.post(url, json=body)
                if response.status_code == 429:
                    problem = "The public RPCs are limiting requests right now."
                    continue
                found = {a["id"]: a["result"] for a in response.json()}
                return [found[i] for i in range(len(body))]
            except (httpx.HTTPError, ValueError, KeyError, TypeError) as error:
                problem = problem or f"{self.network.name} could not be read ({type(error).__name__})."
        raise AaveError(f"{problem} Try again in a minute.")

    async def read(self, *calls: tuple) -> list[str]:
        """Each call is (contract, signature, *addresses)."""
        if not calls:
            return []
        return await self.post([{"method": "eth_call", "params": [
            {"to": to, "data": "0x" + keccak(text=signature)[:4].hex() + "".join(a[2:].lower().zfill(64) for a in args)},
            self.block]} for to, signature, *args in calls])


async def position(owner: str, transport=None, network: NetworkId = "mainnet") -> dict:
    """The account's totals as Aave computes them, plus what they are made of."""
    net = NETWORKS[network]
    async with Reader(transport, network) as chain:
        account, listed, used, oracle, data, feed = await chain.read(
            (net.pool, "getUserAccountData(address)", owner), (net.pool, "getReservesList()"),
            (net.pool, "getUserConfiguration(address)", owner), (net.provider, "getPriceOracle()"),
            (net.provider, "getPoolDataProvider()"), (net.feed, "latestRoundData()"))
        collateral, debt, _, threshold, _, hf = words(account)
        base = {"network": network, "address": owner, "block": int(chain.block, 16), "avax_usd": words(feed)[1] / USD,
                "collateral_usd": round(collateral / USD, 4), "debt_usd": round(debt / USD, 4)}
        if collateral / USD < DUST and debt / USD < DUST:
            return {**base, "found": False, "health_factor": None, "assets": []}
        reserves = [address(w) for w in words(listed)[2:]]
        # Two bits per reserve: borrowing, then used as collateral.
        mine = [a for i, a in enumerate(reserves) if words(used)[0] >> 2 * i & 3]
        oracle, data = address(words(oracle)[0]), address(words(data)[0])
        answers = await chain.read(*(call for a in mine for call in (
            (data, "getUserReserveData(address,address)", a, owner), (oracle, "getAssetPrice(address)", a),
            (net.pool, "getConfiguration(address)", a), (a, "symbol()"))))
        assets = []
        for i in range(0, len(answers), 4):
            user, price, config = words(answers[i]), words(answers[i + 1])[0], words(answers[i + 2])[0]
            unit = 10 ** bits(config, 48, 8)
            supplied, owed = user[0] / unit * price / USD, (user[1] + user[2]) / unit * price / USD
            assets.append({"symbol": text(answers[i + 3])[:20], "supplied_usd": round(supplied, 4), "debt_usd": round(owed, 4),
                           "counts_as_collateral": bool(user[-1])})
    avax_fall = None
    if debt / USD >= DUST:
        health = hf / 10 ** 18
        # Only exact when every collateral falls together and the debt does not move, so it is given only then.
        backing = [a for a in assets if a["counts_as_collateral"] and a["supplied_usd"] >= DUST]
        owing = [a for a in assets if a["debt_usd"] >= DUST]
        if backing and health > 1 and all(a["symbol"].upper() in AVAX_LIKE for a in backing) and not any(
                a["symbol"].upper() in AVAX_LIKE for a in owing):
            avax_fall = round((1 - 1 / health) * 100, 1)
    return {**base, "found": True, "health_factor": round(hf / 10 ** 18, 4) if debt / USD >= DUST else None,
            "liquidation_threshold_pct": threshold / 100, "avax_fall_to_liquidation_pct": avax_fall, "assets": assets}


async def loan(owner: str, network: NetworkId, transport=None) -> Loan:
    """The account as a loan the tests can replay. Refused when AVAX is not the only price that decides it."""
    found = await position(owner, transport, network)
    if found["debt_usd"] < DUST:
        raise AaveError(f"This address has no Aave v3 debt on {NETWORKS[network].name}.")
    other = [a["symbol"] for a in found["assets"] if a["counts_as_collateral"] and a["supplied_usd"] >= DUST
             and a["symbol"].upper() not in AVAX_LIKE]
    if other:
        raise AaveError(f"This loan also has {', '.join(other)} as collateral. The tests need AVAX or sAVAX only.")
    other = [a["symbol"] for a in found["assets"] if a["debt_usd"] >= DUST and a["symbol"].upper() not in DOLLARS]
    if other:
        raise AaveError(f"This loan owes {', '.join(other)}. The tests need a dollar stablecoin debt only.")
    return Loan(collateral_avax=round(found["collateral_usd"] / found["avax_usd"], 6), debt_usd=found["debt_usd"],
                avax_usd=found["avax_usd"], threshold_pct=found["liquidation_threshold_pct"])


_terms: tuple[float, dict] = (0.0, {})


async def terms(transport=None) -> dict:
    """Live AVAX price and mainnet liquidation threshold, the starting point of the example loan."""
    global _terms
    if not _terms[1] or time.monotonic() - _terms[0] > TERMS_AGE:
        net = NETWORKS["mainnet"]
        async with Reader(transport) as chain:
            feed, config = await chain.read((net.feed, "latestRoundData()"),
                                            (net.pool, "getConfiguration(address)", ASSETS["AVAX"]))
        _terms = time.monotonic(), {"avax_usd": words(feed)[1] / USD, "threshold_pct": bits(words(config)[0], 16) / 100}
    return _terms[1]


async def market(transport=None) -> dict:
    """Chainlink's AVAX price and Aave's current terms for AVAX, sAVAX and USDC."""
    net = NETWORKS["mainnet"]
    async with Reader(transport) as chain:
        feed, oracle, data = await chain.read(
            (net.feed, "latestRoundData()"), (net.provider, "getPriceOracle()"), (net.provider, "getPoolDataProvider()"))
        oracle, data = address(words(oracle)[0]), address(words(data)[0])
        answers = await chain.read(*(call for a in ASSETS.values() for call in (
            (data, "getReserveData(address)", a), (oracle, "getAssetPrice(address)", a),
            (net.pool, "getConfiguration(address)", a))))
        block = int(chain.block, 16)
    round_data = words(feed)
    assets = []
    for i, symbol in enumerate(ASSETS):
        reserve, price, config = words(answers[3 * i]), words(answers[3 * i + 1])[0], words(answers[3 * i + 2])[0]
        supplied, borrowed = reserve[2], reserve[3] + reserve[4]
        assets.append({
            "symbol": symbol, "aave_price_usd": round(price / USD, 4), "supply_apr_pct": round(reserve[5] / RAY * 100, 2),
            # Aave reports a rate for assets nobody may borrow too.
            "borrow_apr_pct": round(reserve[6] / RAY * 100, 2) if bits(config, 58, 1) else None,
            "utilisation_pct": round(borrowed / supplied * 100, 1) if supplied else 0,
            "liquidation_threshold_pct": bits(config, 16) / 100, "liquidation_penalty_pct": bits(config, 32) / 100 - 100})
    return {"block": block, "avax_usd": round(round_data[1] / USD, 4),
            "price_age_minutes": max(0, round((time.time() - round_data[3]) / 60)), "assets": assets}
