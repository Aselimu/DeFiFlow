"""The guardian on a host that runs code only during requests, such as Vercel.

Every status request may start one check. A page that shows the guardian asks every few seconds, and an outside timer
asks when nobody is there. The state lives in the shared store, and a lock keeps two checks from running at once.
A new object is made for each request, so requests never share half-finished state.
"""
import asyncio
import json
import time
from collections import OrderedDict, deque
from pathlib import Path

from .guardian import INTERVAL, MAX_WATCHED, Guardian, GuardianError
from .playground import Graph
from .store import Store, StoreError

STATE, WATCHLIST, LOCK = "defiflow:guardian", "defiflow:watchlist", "defiflow:guardian:lock"
LOCK_SECONDS = 150
FOLLOW_UP_SECONDS = 60  # for Telegram and the review, inside the lock


class HostedGuardian(Guardian):
    def __init__(self, agents, store: Store | None, transport=None):
        super().__init__(agents, OrderedDict(), Path("/none/guardian_watch.json"), transport)
        self.store, self.tried, self.count = store, 0.0, 0

    def save(self):
        """The watch list is written to the store, not to a file."""

    async def load(self):
        if not self.store:
            raise GuardianError("No shared memory is connected, so the guardian cannot remember loans. "
                                "Connect Upstash Redis to the project.")
        raw, pairs = await self.store.run(["GET", STATE], ["HGETALL", WATCHLIST])
        state = json.loads(raw) if raw else {}
        listed = dict(zip(pairs[::2], pairs[1::2]))
        seen = state.get("watched", {})
        self.watched = {owner: seen.get(owner, {}) for owner in sorted(listed)}
        self.graphs = {o: Graph.model_validate_json(g) for o, g in listed.items() if g != "null"}
        self.log = deque(state.get("log", []), maxlen=60)
        self.sent, self.reviews = deque(state.get("sent", [])), deque(state.get("reviews", []))
        self.hold = state.get("hold", {})
        self.checked, self.feed = state.get("checked"), state.get("feed")
        self.balance = int(state["balance"]) if state.get("balance") else None
        self.tried, self.count, self.problem = state.get("tried", 0.0), state.get("count", 0), state.get("problem")

    async def dump(self):
        await self.store.run(["SET", STATE, json.dumps({
            "watched": self.watched, "log": list(self.log), "sent": list(self.sent), "reviews": list(self.reviews),
            "hold": self.hold, "checked": self.checked, "feed": self.feed, "tried": self.tried, "count": self.count,
            "problem": self.problem, "balance": None if self.balance is None else str(self.balance)})])

    def due(self) -> bool:
        return time.time() - self.tried >= INTERVAL

    async def visit(self) -> dict:
        try:
            await self.load()
            if self.due() and (token := await self.store.claim(LOCK, LOCK_SECONDS)):
                try:
                    await self.load()  # another request may have finished a check just before
                    if self.due():
                        await self.one_check()
                finally:
                    await self.store.release(LOCK, token)
        except (GuardianError, StoreError) as error:
            self.problem = str(error)
        return self.status()

    async def one_check(self):
        self.tried = time.time()
        before = set(self.watched)
        for owner, seen in self.watched.items():
            if not seen:
                self.note(owner, "watching", "Started watching this loan.")
        try:
            await self.tick(self.count)
            self.problem, self.count = None, self.count + 1
        except GuardianError as error:
            self.problem = str(error)
        ended = before - set(self.watched)
        if ended:
            await self.store.run(["HDEL", WATCHLIST, *ended])
        for tx in self.announced:
            await self.store.claim(f"defiflow:tx:{tx}", 7 * 86400)
        await self.dump()
        if self.tasks:
            _, late = await asyncio.wait(set(self.tasks), timeout=FOLLOW_UP_SECONDS)
            for task in late:
                task.cancel()
            await self.dump()

    async def watch(self, owner: str, graph: Graph | None = None):
        try:
            await self.load()
            await super().watch(owner, graph)
            owner = owner.lower()
            flow = self.graphs[owner].model_dump_json() if owner in self.graphs else "null"
            _, size = await self.store.run(["HSET", WATCHLIST, owner, flow], ["HLEN", WATCHLIST])
            if size > MAX_WATCHED:  # two visitors took the last place together
                await self.store.run(["HDEL", WATCHLIST, owner])
                raise GuardianError("The guardian already watches as many loans as it can.")
        except StoreError as error:
            raise GuardianError(str(error)) from None

    def status(self) -> dict:
        return {**super().status(), "always_on": False}
