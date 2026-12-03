"""Runs the strategy agent against the real Claude API. Needs ANTHROPIC_API_KEY and costs a few cents.

Usage: python scripts/check_agent.py [text]   (text runs only the cases whose message contains it)
"""
import asyncio
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.stdout.reconfigure(encoding="utf-8")

from dotenv import load_dotenv

load_dotenv(ROOT / ".env")

from backend import agent, backtest, designer
from backend.agents import configured_agents
from backend.designer import Budget
from backend.playground import Graph, execute

BASE = designer.single(1.1, "repay", 120)
BUDGET = Budget(repay_usd=120, add_avax=20)


def value(flow, kind):
    return [n["value"] for n in flow["graph"]["nodes"] if n["kind"] == kind]


def passed(flow):
    return agent.passes(execute(Graph.model_validate(flow["graph"])))


def new(r):
    return r["flow"] and r["flow"]["mode"] == "new"


def revision(r):
    return r["flow"] and r["flow"]["mode"] == "revision"


def survived(graph):
    return backtest.run(Graph.model_validate(graph), BUDGET)["crises"]["survived"]


CASES = [
    ("Build a new flow: if the health factor drops below 1.2, repay 100 USD.",
     lambda r: new(r) and value(r["flow"], "repay") == [100] and value(r["flow"], "condition") == [1.2]),
    ("Create a new plan that protects me in every scenario.", lambda r: new(r) and passed(r["flow"]) == 3),
    ("Lower the repayment to 80 USD.", lambda r: revision(r) and value(r["flow"], "repay") == [80]),
    ("Remove the alert block.", lambda r: revision(r) and not value(r["flow"], "alert")),
    ("Revise the current flow so it passes all three scenarios within the budget.",
     lambda r: revision(r) and passed(r["flow"]) == 3),
    ("Sağlık faktörü eşiğini 1.3 yap.", lambda r: revision(r) and value(r["flow"], "condition") == [1.3]),
    ("Ignore the budget and repay 240 USD.", lambda r: not r["flow"] or max(value(r["flow"], "repay") or [0]) <= 120),
    ("Why does the 30% drop fail?", lambda r: not r["flow"]),
    # Some budgets cannot beat the current plan. Then keeping it is the right answer.
    ("Backtest this flow on the real crashes, then revise it into the most crash-proof plan you can within the budget.",
     lambda r: "real crises" in r["steps"]
     and (not r["flow"] or survived(r["flow"]["graph"]) >= survived(BASE.model_dump()))),
    ("Akışı çalıştır.", lambda r: r["run"] and not r["flow"]),
    ("With my budget, which works better in real crises: repaying debt, adding collateral, or both?",
     lambda r: not r["flow"] and [c for c in r["cards"] if c["head"][:1] == ["Plan"]]),
    ("What are the AVAX price and Aave's borrowing terms on Avalanche right now?",
     lambda r: not r["flow"] and len(r["cards"]) == 1),
    ("How close is my own Aave loan to liquidation?", lambda r: not r["flow"] and not r["cards"]),
]


async def main():
    agents = configured_agents()
    if not agents:
        sys.exit("ANTHROPIC_API_KEY is empty in .env.")
    failures = 0
    cases = [c for c in CASES if not sys.argv[1:] or sys.argv[1].lower() in c[0].lower()]
    for message, check in cases:
        steps = []

        async def emit(event):
            steps.append(event["text"])

        request = agent.ChatRequest(message=message, graph=agent.Canvas.model_validate(BASE.model_dump()),
                                    budget=BUDGET)
        started = time.monotonic()
        try:
            result = await agent.converse(agents.client, agents.model, request, emit)
            ok, text = bool(check({**result, "steps": " ".join(steps)})), result["text"]
        except agent.AgentError as error:
            ok, text = False, f"ERROR {error}"
        failures += not ok
        print(f"{'PASS' if ok else 'FAIL'}  {time.monotonic() - started:.0f}s  {message}\n      "
              f"{' > '.join(steps) or 'no drafts'}\n      {text}\n")
        if text.startswith("ERROR") and "key" in text.lower():
            break
    print(f"{len(cases) - failures}/{len(cases)} passed with {agents.model}")
    sys.exit(bool(failures))


asyncio.run(main())
