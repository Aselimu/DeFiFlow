from decimal import Decimal
from typing import Literal

from pydantic import Field, model_validator

from .models import Model
from .simulator import EXAMPLE, MODEL_VERSION, SHOCKS, TARGET_HF, Loan, exact, health, label

# Largest value and number of decimals of an amount block.
AMOUNTS = {"repay": (1_000_000, 2), "add": (100_000, 4)}


class Block(Model):
    id: str = Field(pattern=r"^[a-zA-Z][a-zA-Z0-9_-]{0,39}$")
    kind: Literal["start", "read", "condition", "alert", "repay", "add", "end"]
    value: float = Field(ge=0, le=1_000_000)

    @model_validator(mode="after")
    def valid_value(self):
        if self.kind in AMOUNTS:
            limit, places = AMOUNTS[self.kind]
            if not 0 < self.value <= limit or round(self.value, places) != self.value:
                raise ValueError(f"The amount must be above 0, at most {limit:,} and have up to {places} decimals.")
        elif self.kind == "condition":
            if not 0 < self.value <= 4:
                raise ValueError("Health factor threshold must be between 0 and 4.")
        elif self.value:
            raise ValueError("This block takes no numeric setting.")
        return self


class Wire(Model):
    source: str
    port: Literal["next", "yes", "no"]
    target: str


class Graph(Model):
    nodes: list[Block] = Field(min_length=2, max_length=32)
    edges: list[Wire] = Field(min_length=1, max_length=64)

    @model_validator(mode="after")
    def validate_routes(self):
        blocks = {n.id: n for n in self.nodes}
        starts = [n for n in self.nodes if n.kind == "start"]
        if len(blocks) != len(self.nodes) or len(starts) != 1:
            raise ValueError("The flow needs exactly one start and unique block ids.")
        routes = {}
        for edge in self.edges:
            key = (edge.source, edge.port)
            if key in routes or edge.source not in blocks or edge.target not in blocks:
                raise ValueError("Each output must connect to exactly one valid block.")
            routes[key] = edge.target
        reached, completed = set(), set()

        def visit(node_id, ancestors, has_read, acted):
            if node_id in ancestors:
                raise ValueError("The flow contains a loop.")
            state = (node_id, has_read, acted)
            if state in completed:
                return
            kind = blocks[node_id].kind
            if kind not in ("start", "read") and not has_read:
                raise ValueError("Connect a Read position block first.")
            if kind in ("repay", "add") and acted:
                raise ValueError("Only one intervention is supported per scenario path.")
            ports = {"yes", "no"} if kind == "condition" else set() if kind == "end" else {"next"}
            if {p for s, p in routes if s == node_id} != ports:
                raise ValueError(f"Complete the output connections of {node_id}.")
            reached.add(node_id)
            for port in ports:
                visit(routes[node_id, port], ancestors | {node_id}, has_read or kind == "read",
                      acted or kind in ("repay", "add"))
            completed.add(state)

        visit(starts[0].id, set(), False, False)
        if reached != set(blocks):
            raise ValueError("Every block must be reachable from the start.")
        return self


class RunRequest(Model):
    graph: Graph
    loan: Loan = Field(default=EXAMPLE)


def execute(graph: Graph, loan: Loan = EXAMPLE) -> dict:
    """Runs the flow once after each price fall, on the given loan."""
    blocks = {n.id: n for n in graph.nodes}
    links = {(e.source, e.port): e.target for e in graph.edges}
    start = next(n.id for n in graph.nodes if n.kind == "start")
    cases = []
    for shock in SHOCKS:
        price = exact(loan.avax_usd) * (100 + shock) / 100
        collateral, debt = exact(loan.collateral_avax), exact(loan.debt_usd)
        hf = before = health(collateral, debt, price, loan.threshold)
        used = Decimal(0)

        def metrics():
            return {k: format(v, ".4f") for k, v in (
                ("price_usd", price), ("hf_before", before), ("hf_after", hf), ("debt_usd", debt),
                ("collateral_avax", collateral), ("effective_amount", used))}

        steps, current = [], start
        while current:
            node, seen, port = blocks[current], metrics(), "next"
            if node.kind == "condition":
                port = "yes" if hf < exact(node.value) else "no"
            elif node.kind == "repay":
                used = min(exact(node.value), debt)
                debt -= used
            elif node.kind == "add":
                used = exact(node.value)
                collateral += used
            hf = health(collateral, debt, price, loan.threshold)
            target = links.get((current, port))
            steps.append({"id": current, "port": port if target else None, "target": target, "input": seen,
                          "output": metrics(), "alert": node.kind == "alert"})
            current = target
        passed = hf >= TARGET_HF
        cases.append({"label": label(shock), "shock_pct": shock, "steps": steps, "metrics": metrics(),
                      "status": "PASS" if passed else "FAIL",
                      "reason": None if passed else f"Health factor stayed below the {TARGET_HF} target."})
    return {"label": "SIMULATED", "model_version": MODEL_VERSION, "loan": loan.model_dump(),
            "target_hf": str(TARGET_HF), "graph": graph.model_dump(), "scenarios": cases}
