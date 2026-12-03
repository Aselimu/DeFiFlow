"""The budget gate every plan passes, and the two plan shapes the agent compares."""
from pydantic import Field

from .models import Model
from .playground import Block, Graph, Wire


class Budget(Model):
    repay_usd: float = Field(default=120, ge=0, le=1_000_000)
    add_avax: float = Field(default=20, ge=0, le=100_000)


def budget_violations(graph: Graph, budget: Budget) -> list[str]:
    limits = {"repay": (budget.repay_usd, "USD"), "add": (budget.add_avax, "AVAX")}
    return [f"{n.id}: {n.value:g} {limits[n.kind][1]} > {limits[n.kind][0]:g} {limits[n.kind][1]} limit"
            for n in graph.nodes if n.kind in limits and n.value > limits[n.kind][0]]


def build(nodes: list[tuple[str, str, float]], edges: list[tuple[str, str, str]]) -> Graph:
    return Graph(nodes=[Block(id=i, kind=k, value=float(v)) for i, k, v in nodes],
                 edges=[Wire(source=s, port=p, target=t) for s, p, t in edges])


def single(threshold: float, kind: str, amount: float) -> Graph:
    action = "payment" if kind == "repay" else "collateral"
    return build([("start", "start", 0), ("position", "read", 0), ("risk", "condition", threshold),
                  ("alert", "alert", 0), (action, kind, amount), ("result", "end", 0)],
                 [("start", "next", "position"), ("position", "next", "risk"), ("risk", "yes", "alert"),
                  ("alert", "next", action), ("risk", "no", "result"), (action, "next", "result")])


def tiered(deep: float, collateral: float, mild: float, repay: float) -> Graph:
    return build([("start", "start", 0), ("position", "read", 0), ("deep", "condition", deep),
                  ("alert", "alert", 0), ("collateral", "add", collateral), ("risk", "condition", mild),
                  ("payment", "repay", repay), ("result", "end", 0)],
                 [("start", "next", "position"), ("position", "next", "deep"),
                  ("deep", "yes", "alert"), ("alert", "next", "collateral"), ("deep", "no", "risk"),
                  ("collateral", "next", "result"), ("risk", "yes", "payment"), ("risk", "no", "result"),
                  ("payment", "next", "result")])
