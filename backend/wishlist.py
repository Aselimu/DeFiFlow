"""People who want the full version, and what they want from it. No endpoint reads the list back."""
import json
from pathlib import Path
from typing import Literal

from pydantic import Field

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
