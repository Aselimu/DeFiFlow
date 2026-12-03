"""Keeps a public demo from using up the Claude credit."""
import os
import time
from collections import deque

from fastapi import Request

from .store import Store, StoreError

HOUR, DAY = 3600, 86400
DAILY = "The agent reached today's message limit for this demo. Everything else still works."
HOURLY = "You reached the hourly message limit for the agent. Everything else still works."


def number(name: str, default: int) -> int:
    value = (os.getenv(name) or "").strip()
    return int(value) if value.isdigit() else default


class ChatLimit:
    """A visitor can pretend to be someone else, so the daily total is the real ceiling."""

    def __init__(self, store: Store | None = None):
        self.store = store
        self.per_visitor, self.per_day = number("CHAT_PER_HOUR", 20), number("CHAT_PER_DAY", 200)
        self.calls: deque[tuple[float, str]] = deque()

    async def refuse(self, visitor: str) -> str | None:
        if self.store:
            return await self.refuse_shared(visitor)
        now = time.time()
        while self.calls and self.calls[0][0] < now - DAY:
            self.calls.popleft()
        if len(self.calls) >= self.per_day:
            return DAILY
        if sum(who == visitor and at > now - HOUR for at, who in self.calls) >= self.per_visitor:
            return HOURLY
        self.calls.append((now, visitor))
        return None

    async def refuse_shared(self, visitor: str) -> str | None:
        """Counts per calendar hour and day. Without the counter the agent stays off, it never runs uncounted."""
        now = int(time.time())
        hour, day = f"defiflow:chat:{now // HOUR}:{visitor}", f"defiflow:chat:{now // DAY}"
        try:
            mine, _ = await self.store.run(["INCR", hour], ["EXPIRE", hour, HOUR])
            if mine > self.per_visitor:
                return HOURLY
            total, _ = await self.store.run(["INCR", day], ["EXPIRE", day, DAY])
        except StoreError as error:
            return f"The agent is paused. {error}"
        return DAILY if total > self.per_day else None


def visitor(request: Request) -> str:
    """The browser's random id. The address is not enough: behind the web app's proxy all visitors can share one."""
    sent = request.headers.get("x-visitor", "")
    if sent.replace("-", "").isalnum() and len(sent) <= 40:
        return sent
    return request.client.host if request.client else "unknown"
