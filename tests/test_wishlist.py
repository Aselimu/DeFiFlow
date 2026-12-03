import asyncio
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from pydantic import ValidationError

from backend import wishlist
from backend.wishlist import Wish, add
from redis_stub import Redis


class WishlistTest(unittest.TestCase):
    def join(self, *people, **where):
        async def go():
            for email, wants in people:
                await add(Wish(email=email, wants=wants), **where)
        asyncio.run(go())

    def test_one_entry_per_address_in_both_stores(self):
        people = ("A@b.co", ["mainnet", "mainnet"]), ("a@b.co", ["trading"]), ("c@d.co", [])
        redis = Redis()
        self.join(*people, store=redis.store())
        self.assertEqual(redis.data[wishlist.KEY], {"a@b.co": '["trading"]', "c@d.co": "[]"})
        with tempfile.TemporaryDirectory() as folder:
            file = Path(folder) / "w.json"
            self.join(*people, store=None, file=file)
            self.assertEqual(json.loads(file.read_text()), {"a@b.co": ["trading"], "c@d.co": []})

    def test_limits(self):
        for bad in ({"email": "no", "wants": []}, {"email": "a b@c.co", "wants": []}, {"email": "a@b.co", "wants": ["x"]}):
            with self.assertRaises(ValidationError):
                Wish(**bad)
        with patch.object(wishlist, "MAX_PEOPLE", 1):
            store = Redis().store()
            self.join(("a@b.co", []), ("a@b.co", ["mainnet"]), store=store)
            with self.assertRaises(wishlist.WishlistFull):
                self.join(("c@d.co", []), store=store)
