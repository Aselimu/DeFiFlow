import asyncio
import json
import logging
import os
from collections import OrderedDict
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Path, Request
from fastapi.responses import StreamingResponse

from . import aave, agent, alerts, backtest, designer, vault, wishlist
from .agents import configured_agents
from .guardian import Guardian, GuardianError, WatchRequest
from .hosted import HostedGuardian
from .limits import ChatLimit, visitor
from .models import canonical, digest
from .playground import RunRequest, execute
from .simulator import MODEL_VERSION
from .store import StoreError, configured_store


agents = configured_agents()
notified: OrderedDict[str, None] = OrderedDict()  # protection transactions already sent to Telegram
guardian = Guardian(agents, notified)
HOSTED = bool(os.getenv("VERCEL"))  # code runs only during requests there
store = configured_store()


@asynccontextmanager
async def lifespan(_: FastAPI):
    watching = None if HOSTED else asyncio.create_task(guardian.run())
    yield
    if watching:
        watching.cancel()


app = FastAPI(title="DeFiFlow", version="0.1.0", lifespan=lifespan)
capacity = asyncio.Semaphore(4)
chat_limit = ChatLimit(store)
logger = logging.getLogger(__name__)


@app.get("/health")
def health():
    return {"status": "ok", "agent_mode": "llm" if agents else "off", "model_version": MODEL_VERSION}


@app.post("/playground/run")
def run_graph(request: RunRequest):
    report = execute(request.graph, request.loan)
    return {"report": report, "json": canonical(report).decode(), "report_hash": digest(report),
            "plan_hash": digest(request.graph.model_dump())}


@app.get("/loan/market")
async def loan_market():
    try:
        return await aave.terms()
    except aave.AaveError as error:
        raise HTTPException(503, str(error)) from None


@app.get("/loan/{network}/{owner}")
async def loan(network: aave.NetworkId, owner: str = Path(pattern=r"^0x[a-fA-F0-9]{40}$")):
    try:
        return await aave.loan(owner, network)
    except aave.AaveError as error:
        raise HTTPException(422, str(error)) from None


@app.post("/playground/backtest")
def run_backtest(request: backtest.BacktestRequest):
    problems = designer.budget_violations(request.graph, request.budget)
    if problems:
        raise HTTPException(422, "Budget gate rejected the plan: " + "; ".join(problems) + ".")
    return backtest.run(request.graph, request.budget, request.window, request.loan)


@app.get("/alerts/status")
async def alert_status():
    return await alerts.status()


@app.post("/vault/plan")
def vault_plan(request: vault.VaultRequest):
    # Rules, reserves and hashes all come from the same graph the server simulates here.
    problems = designer.budget_violations(request.graph, request.budget)
    if problems:
        raise HTTPException(422, "Budget gate rejected the plan: " + "; ".join(problems) + ".")
    try:
        result = vault.plan(request.graph, request.budget)
    except vault.VaultError as error:
        raise HTTPException(422, str(error)) from None
    report = execute(request.graph, request.loan)
    return {**result, "report_hash": digest(report), "plan_hash": digest(request.graph.model_dump()),
            "passed": sum(c["status"] == "PASS" for c in report["scenarios"])}


@app.get("/guardian")
async def guardian_status():
    return await HostedGuardian(agents, store).visit() if HOSTED else guardian.status()


@app.post("/guardian/watch")
async def guardian_watch(request: WatchRequest):
    watcher = HostedGuardian(agents, store) if HOSTED else guardian
    try:
        await watcher.watch(request.owner, request.graph)
    except GuardianError as error:
        raise HTTPException(422, str(error)) from None
    return watcher.status()


@app.post("/wishlist")
async def join_wishlist(wish: wishlist.Wish):
    if HOSTED and not store:
        raise HTTPException(503, "The wishlist is not connected yet.")
    try:
        await wishlist.add(wish, store)
    except (StoreError, wishlist.WishlistFull) as error:
        raise HTTPException(503, str(error)) from None
    return {"joined": True}


@app.post("/vault/notify")
async def vault_notify(request: vault.ProtectionTx):
    if not alerts.env("TELEGRAM_BOT_TOKEN"):
        raise HTTPException(503, "Telegram is not configured. Add TELEGRAM_BOT_TOKEN to .env.")
    if request.tx_hash in notified:
        raise HTTPException(409, "This transaction was already announced.")
    try:
        event = await vault.protection(request.tx_hash)
    except vault.VaultError as error:
        raise HTTPException(422, str(error)) from None
    try:
        if HOSTED and store and not await store.claim(f"defiflow:tx:{request.tx_hash}", 7 * 86400):
            raise HTTPException(409, "This transaction was already announced.")
        telegram = await alerts.push(vault.message(event, request.tx_hash))
    except StoreError as error:
        raise HTTPException(503, str(error)) from None
    except alerts.AlertError as error:
        raise HTTPException(429, str(error)) from None
    if telegram["state"] == "sent":
        notified[request.tx_hash] = None
        if len(notified) > 256:
            notified.popitem(last=False)
    return {"telegram": telegram}


@app.post("/playground/chat")
async def chat(request: agent.ChatRequest, http: Request):
    """Streams one JSON object per line: steps while the agent works, then a result or an error."""
    events: asyncio.Queue = asyncio.Queue()

    async def work():
        try:
            refused = await chat_limit.refuse(visitor(http)) if agents else None
            if refused:
                raise agent.AgentError(refused)
            async with capacity:
                if not agents:
                    raise agent.AgentError("The AI agent is off: ANTHROPIC_API_KEY is not set on the server. "
                                           "You can still build, test and approve a flow by hand.")
                result = await agent.converse(agents.client, agents.model, request, events.put)
            await events.put(result)
        except agent.AgentError as error:
            await events.put({"type": "error", "detail": str(error)})
        except Exception:
            logger.exception("The agent failed")
            await events.put({"type": "error", "detail": "The agent failed unexpectedly. Nothing was changed."})

    async def stream():
        task = asyncio.create_task(work())
        try:
            while True:
                try:
                    event = await asyncio.wait_for(events.get(), 10)
                except TimeoutError:
                    # Keeps the Next.js proxy from closing a quiet connection.
                    event = {"type": "ping"}
                yield json.dumps(event, ensure_ascii=False) + "\n"
                if event["type"] in ("result", "error"):
                    return
        finally:
            task.cancel()

    return StreamingResponse(stream(), media_type="application/x-ndjson",
                             headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"})
