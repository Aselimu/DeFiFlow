"""Replays a flow hour by hour over real AVAX prices.

The loan is the user's own, or the labelled example. Prices are scaled so every window opens at the loan's AVAX
price, which keeps the budget comparable between years.
Each hour the candle's low is checked for liquidation first, then the flow acts on the close. The
budget is one reserve for the whole window, spent under the same limits as AaveGuard.protect.
"""
import json
from datetime import datetime, timezone
from decimal import Decimal
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field

from .designer import Budget
from .models import Model
from .playground import Graph
from .simulator import EXAMPLE, NO_DEBT, Loan, exact, health

DATA = Path(__file__).resolve().parent / "data/avax_hourly.json"
# Aave v3 Avalanche, Pool.getConfiguration(WAVAX) on 0x794a61358D6845594F94dc1DB02A252b5b4814aD, read 2 Dec 2026:
# liquidation bonus 10900.
PENALTY = Decimal("0.09")
MAX_POINTS = 400
WindowId = Literal["may21", "luna22", "ftx22", "aug24", "oct25", "week", "month", "recent"]
# Cut from the end of the downloaded 90 days, so they are never counted together with the crises.
PERIODS = [("week", "Last 7 days", 7), ("month", "Last 30 days", 30)]


def limits(loan: Loan) -> list[str]:
    return [
        f"Prices are scaled so each window starts at {loan.avax_usd:,.2f} USD.",
        f"The loan is {loan.debt_usd:,.2f} USD against {loan.collateral_avax:,.10g} AVAX, with a liquidation threshold of "
        f"{loan.threshold_pct:g}% and Aave v3's 9% penalty for AVAX on Avalanche. Today's rules are also used for years "
        "when they were different.",
        "A loan is liquidated when an hourly low takes its health factor below 1. It is closed in full at the price where "
        "the health factor is 1, because Aave lets liquidators close loans under 2,000 USD completely. Larger loans can "
        "be closed in part, so their loss can be smaller than shown.",
        "Worth at the end is collateral minus debt plus the unspent budget, at the closing price. The case without a plan "
        "holds the same budget. Interest, gas and slippage are not modelled.",
        "The flow acts at each hourly close, so a fall within one hour can be faster than the plan.",
    ]


class BacktestRequest(Model):
    graph: Graph
    budget: Budget
    loan: Loan = Field(default=EXAMPLE)
    window: WindowId | None = None


@lru_cache
def dataset() -> dict:
    data = json.loads(DATA.read_text(encoding="utf-8"))
    recent = next(w for w in data["windows"] if w["id"] == "recent")
    crises = [w for w in data["windows"] if w is not recent]
    periods = [{**recent, "id": i, "label": label, "candles": recent["candles"][-24 * days:]} for i, label, days in PERIODS]
    for window in periods:
        window["start"] = datetime.fromtimestamp(window["candles"][0][0], timezone.utc).strftime("%Y-%m-%d")
    data["windows"] = [{**w, "group": "crisis"} for w in crises] + [{**w, "group": "period"} for w in (*periods, recent)]
    for window in data["windows"]:
        opening = Decimal(window["candles"][0][2])
        window["opening"] = opening
        # The first close is the moment the position opens, so its own low is in the past.
        window["series"] = [(t, Decimal(close) if i == 0 else Decimal(low), Decimal(close))
                            for i, (t, low, close) in enumerate(window["candles"])]
    return data


class Router:
    """Walks the flow for one health factor and returns the path and the action on it."""

    def __init__(self, graph: Graph):
        self.blocks = {n.id: n for n in graph.nodes}
        self.links = {(e.source, e.port): e.target for e in graph.edges}
        self.start = next(n.id for n in graph.nodes if n.kind == "start")
        self.cuts = {n.id: Decimal(str(n.value)) for n in graph.nodes if n.kind == "condition"}

    def route(self, hf: Decimal):
        # A path has at most one action, but conditions after it see the new health factor.
        path, current = [], self.start
        while True:
            node = self.blocks[current]
            path.append(current)
            if node.kind in ("repay", "add"):
                return path, node
            if node.kind == "end":
                return path, None
            port = ("yes" if hf < self.cuts[current] else "no") if node.kind == "condition" else "next"
            current = self.links[current, port]

    def finish(self, path: list[str], hf: Decimal):
        """Completes the path after the action, for display and alerts."""
        current = self.links[path[-1], "next"]
        while True:
            node = self.blocks[current]
            path.append(current)
            if node.kind == "end":
                return path
            port = ("yes" if hf < self.cuts[current] else "no") if node.kind == "condition" else "next"
            current = self.links[current, port]


def liquidate(collateral: Decimal, debt: Decimal, threshold: Decimal) -> tuple[Decimal, Decimal]:
    """Collateral left and the penalty in USD when the whole loan is closed at health factor 1."""
    price = debt / (collateral * threshold)
    return max(Decimal(0), collateral - debt * (1 + PENALTY) / price), debt * PENALTY


def when(seconds: int) -> str:
    return datetime.fromtimestamp(seconds, timezone.utc).strftime("%d %b %Y %H:%M UTC")


def replay(graph: Graph, budget: Budget, window: dict, detail: bool, loan: Loan = EXAMPLE) -> dict:
    router = Router(graph)
    start_collateral, start_debt, threshold = exact(loan.collateral_avax), exact(loan.debt_usd), loan.threshold
    scale = exact(loan.avax_usd) / window["opening"]
    series = [(t, low * scale, close * scale) for t, low, close in window["series"]]

    def hf_at(avax, owed, price):
        return health(avax, owed, price, threshold)

    collateral, debt = start_collateral, start_debt
    reserve = {"repay": exact(budget.repay_usd), "add": exact(budget.add_avax)}
    spent = {"repay": Decimal(0), "add": Decimal(0)}
    dead_at = bare_dead_at = None
    worst = bare_worst = NO_DEBT
    events, points, paths, alerting, starved = [], [], [], False, False
    for i, (t, low, close) in enumerate(series):
        bare_low = hf_at(start_collateral, start_debt, low)
        if bare_dead_at is None:
            bare_worst = min(bare_worst, bare_low)
            if bare_low < 1:
                bare_dead_at = i
        path = []
        if dead_at is None:
            at_low = hf_at(collateral, debt, low)
            worst = min(worst, at_low)
            if at_low < 1:
                dead_at = i
                events.append({"i": i, "type": "liquidated", "node": None, "hf_before": f"{at_low:.4f}",
                               "hf_after": f"{at_low:.4f}",
                               "text": f"Liquidated, {debt * PENALTY:.0f} USD penalty"})
        if dead_at is None:
            hf = hf_at(collateral, debt, close)
            path, action = router.route(hf)
            if action and debt > 0:
                amount = exact(action.value)
                # Like the contract, the full rule has to be in the reserve, and a smaller debt takes only what it needs.
                if amount <= reserve[action.kind]:
                    if action.kind == "repay":
                        amount = min(amount, debt)
                    reserve[action.kind] -= amount
                    spent[action.kind] += amount
                    if action.kind == "repay":
                        debt -= amount
                    else:
                        collateral += amount
                    after = hf_at(collateral, debt, close)
                    unit = "USD of debt repaid" if action.kind == "repay" else "AVAX added"
                    events.append({"i": i, "type": action.kind, "node": action.id, "hf_before": f"{hf:.4f}",
                                   "hf_after": f"{after:.4f}", "text": f"{amount.normalize():f} {unit}"})
                    hf = after
                elif not starved:
                    starved = True
                    events.append({"i": i, "type": "empty", "node": action.id, "hf_before": f"{hf:.4f}",
                                   "hf_after": f"{hf:.4f}", "text": "Reserve too low for this step"})
            if action:
                path = router.finish(path, hf)
            alerts = any(router.blocks[p].kind == "alert" for p in path)
            if alerts and not alerting:
                events.append({"i": i, "type": "alert", "node": None, "hf_before": f"{hf:.4f}",
                               "hf_after": f"{hf:.4f}", "text": "Alert would be sent"})
            alerting = alerts
        if detail:
            if path not in paths:
                paths.append(path)
            points.append({"t": t, "price": float(window["series"][i][2]),
                           "hf": float(hf_at(collateral, debt, close)) if dead_at is None else None,
                           "bare": float(hf_at(start_collateral, start_debt, close)) if bare_dead_at is None else None,
                           "path": paths.index(path)})
    final = series[-1][2]
    final_hf = f"{hf_at(collateral, debt, final):.4f}" if dead_at is None else None

    def outcome(dead, avax, owed, usd, spare):
        """The penalty, and what the owner holds at the last close, unspent budget included."""
        penalty = Decimal(0)
        if dead is not None:
            (avax, penalty), owed = liquidate(avax, owed, threshold), Decimal(0)
        return float(round(penalty, 2)), float(round((avax + spare) * final - owed + usd, 2))

    penalty, worth = outcome(dead_at, collateral, debt, reserve["repay"], reserve["add"])
    bare_penalty, bare_worth = outcome(bare_dead_at, start_collateral, start_debt, exact(budget.repay_usd),
                                       exact(budget.add_avax))
    result = {
        "id": window["id"], "group": window["group"], "label": window["label"], "note": window["note"], "start": window["start"],
        "end": window["end"], "opening_price": float(window["opening"]),
        "drop_pct": round(float(min(low for _, low, _ in series) / series[0][2] - 1) * 100, 1),
        "survived": dead_at is None, "liquidated_at": when(series[dead_at][0]) if dead_at is not None else None,
        "bare_survived": bare_dead_at is None,
        "bare_liquidated_at": when(series[bare_dead_at][0]) if bare_dead_at is not None else None,
        "worst_hf": f"{worst:.4f}", "bare_worst_hf": f"{bare_worst:.4f}",
        "final_hf": final_hf, "penalty_usd": penalty, "bare_penalty_usd": bare_penalty, "worth_usd": worth,
        "bare_worth_usd": bare_worth,
        "spent_usd": float(spent["repay"]), "spent_avax": float(spent["add"]),
        "interventions": sum(e["type"] in ("repay", "add") for e in events), "reserve_ran_out": starved,
    }
    if detail:
        # Long windows are thinned, but every hour with an event or a liquidation stays.
        step = -(-len(points) // MAX_POINTS)
        keep = {0, len(points) - 1, *range(0, len(points), step), *(e["i"] for e in events)}
        keep |= {i for i in (dead_at, bare_dead_at) if i is not None}
        order = sorted(keep)
        place = {i: n for n, i in enumerate(order)}
        result |= {"points": [points[i] for i in order], "paths": paths,
                   "events": [{**e, "i": place[e["i"]], "time": when(series[e["i"]][0])} for e in events],
                   "liquidated_i": place.get(dead_at), "bare_liquidated_i": place.get(bare_dead_at)}
    return result


def score(results: list[dict], group: str) -> dict:
    chosen = [r for r in results if r["group"] == group]
    return {"survived": sum(r["survived"] for r in chosen), "bare_survived": sum(r["bare_survived"] for r in chosen),
            "total": len(chosen)}


def run(graph: Graph, budget: Budget, window: str | None = None, loan: Loan = EXAMPLE) -> dict:
    data = dataset()
    results = [replay(graph, budget, w, w["id"] == window, loan) for w in data["windows"]]
    return {"label": "BACKTEST", "source": data["source"], "fetched": data["fetched"], "limits": limits(loan), "loan": loan.model_dump(),
            "start_hf": f"{loan.hf:.4f}",
            # The periods overlap, so they get their own score and never raise the crisis score.
            "crises": score(results, "crisis"), "periods": score(results, "period"),
            "windows": [{k: v for k, v in r.items() if k not in ("points", "paths", "events")} for r in results],
            "replay": next((r for r in results if r["id"] == window), None)}
