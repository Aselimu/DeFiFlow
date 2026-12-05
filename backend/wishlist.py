"""People who want the full version, and what they want from it. No endpoint reads the list back."""
import json
import logging
from pathlib import Path
from typing import Literal

import httpx
from pydantic import Field

from .alerts import env
from .models import Model
from .store import Store

KEY = "defiflow:wishlist"
FILE = Path(__file__).resolve().parent / "data/wishlist.json"  # only without the shared store, never committed
MAX_PEOPLE = 2000


class WishlistFull(Exception):
    pass


class Wish(Model):
    email: str = Field(max_length=120, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    wants: list[Literal["mainnet", "collateral", "alerts", "trading", "protocols"]] = Field(max_length=5)


async def add(wish: Wish, store: Store | None, file: Path = FILE):
    """One entry per address. Joining again replaces the choices."""
    email, wants = wish.email.lower(), sorted(set(wish.wants))
    if store:
        known, size = await store.run(["HEXISTS", KEY, email], ["HLEN", KEY])
        if not known and size >= MAX_PEOPLE:
            raise WishlistFull("The wishlist is full for now.")
        await store.run(["HSET", KEY, email, json.dumps(wants)])
        return
    people = json.loads(file.read_text(encoding="utf-8")) if file.exists() else {}
    if email not in people and len(people) >= MAX_PEOPLE:
        raise WishlistFull("The wishlist is full for now.")
    file.write_text(json.dumps({**people, email: wants}, indent=1), encoding="utf-8")


RESEND_API = "https://api.resend.com/emails"
WANTS = {"mainnet": "Mainnet", "collateral": "More collateral types", "alerts": "Alerts",
         "trading": "Trading workflows", "protocols": "More lending protocols"}


async def notify(wish: Wish) -> bool:
    """Emails the owner about a signup when RESEND_API_KEY and WISHLIST_EMAIL_TO are set.
    A failed email never fails the signup; the key never reaches a log or the browser."""
    key, to = env("RESEND_API_KEY"), env("WISHLIST_EMAIL_TO")
    if not key or not to:
        return False
    wants = ", ".join(WANTS[w] for w in sorted(set(wish.wants))) or "nothing picked"
    message = {
        "from": env("WISHLIST_EMAIL_FROM", "DeFiFlow <onboarding@resend.dev>"),
        "to": [to],
        "reply_to": wish.email,
        "subject": f"DeFiFlow wishlist: {wish.email}",
        "text": f"New wishlist signup on DeFiFlow.\n\nEmail: {wish.email}\nWants: {wants}\n",
    }
    try:
        async with httpx.AsyncClient(timeout=8) as client:
            response = await client.post(RESEND_API, json=message, headers={"Authorization": f"Bearer {key}"})
        if response.status_code >= 300:
            logging.warning("Wishlist email not sent: HTTP %s", response.status_code)
            return False
        return True
    except httpx.HTTPError as error:
        logging.warning("Wishlist email not sent (%s).", type(error).__name__)
        return False
