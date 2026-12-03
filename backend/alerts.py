"""Telegram delivery for on-chain protections and guardian alerts.

The bot token stays on the server (.env). Errors returned to the browser never include it.
"""
import asyncio
import os
import time

import httpx

TELEGRAM_API = "https://api.telegram.org"
MIN_INTERVAL = 10  # seconds between sends, so a burst cannot spam the chat
_last_send = float("-inf")
_lock = asyncio.Lock()
_bot_names: dict[str, str | None] = {}


class AlertError(Exception):
    pass


def env(name: str, default: str = "") -> str:
    # Values pasted into .env often carry stray spaces.
    return (os.getenv(name) or default).strip()


async def bot_name() -> str | None:
    """The bot's @username, looked up once per token."""
    token = env("TELEGRAM_BOT_TOKEN")
    if not token:
        return None
    if token not in _bot_names:
        try:
            async with httpx.AsyncClient(timeout=6) as client:
                response = await client.get(f"{TELEGRAM_API}/bot{token}/getMe")
            _bot_names[token] = response.json().get("result", {}).get("username")
        except (httpx.HTTPError, ValueError):
            return None
    return _bot_names[token]


async def status() -> dict:
    ready = bool(env("TELEGRAM_BOT_TOKEN"))
    return {"telegram": ready, "bot": await bot_name() if ready else None}


async def _chat_id(client: httpx.AsyncClient, token: str) -> str:
    configured = env("TELEGRAM_CHAT_ID")
    if configured:
        return configured
    # Fall back to the most recent chat that messaged the bot (send /start once).
    response = await client.get(f"{TELEGRAM_API}/bot{token}/getUpdates")
    updates = response.json().get("result", []) if response.status_code == 200 else []
    for update in reversed(updates):
        chat = (update.get("message") or update.get("channel_post") or {}).get("chat")
        if chat:
            return str(chat["id"])
    raise AlertError("No chat found. Send /start to your bot in Telegram, then try again.")


async def send_telegram(text: str) -> None:
    token = env("TELEGRAM_BOT_TOKEN")
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            chat_id = await _chat_id(client, token)
            response = await client.post(f"{TELEGRAM_API}/bot{token}/sendMessage",
                                         json={"chat_id": chat_id, "text": text, "parse_mode": "HTML"})
    except httpx.HTTPError as error:
        # The request URL contains the token, so only the error type is reported.
        raise AlertError(f"Telegram unreachable ({type(error).__name__}).") from None
    if response.status_code != 200:
        description = response.json().get("description", "request rejected") if response.content else ""
        raise AlertError(f"Telegram: {description}.")


async def push(text: str) -> dict:
    global _last_send
    async with _lock:
        wait = MIN_INTERVAL - (time.monotonic() - _last_send)
        if wait > 0:
            raise AlertError(f"An alert was just sent. Try again in {int(wait) + 1} s.")
        _last_send = time.monotonic()
    try:
        await send_telegram(text)
    except AlertError as error:
        return {"state": "error", "detail": str(error)}
    return {"state": "sent"}
