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


class NotifyTest(unittest.TestCase):
    def test_emails_the_owner_only_when_configured(self):
        sent = []

        class Client:
            def __init__(self, **_): pass
            async def __aenter__(self): return self
            async def __aexit__(self, *_): pass
            async def post(self, url, json, headers):
                sent.append((url, json, headers))
                return type("R", (), {"status_code": 200})()

        wish = Wish(email="a@b.co", wants=["trading", "mainnet"])
        with patch.object(wishlist.httpx, "AsyncClient", Client), patch.dict("os.environ", {}, clear=True):
            self.assertFalse(asyncio.run(wishlist.notify(wish)))
        with patch.object(wishlist.httpx, "AsyncClient", Client),                 patch.dict("os.environ", {"RESEND_API_KEY": " k ", "WISHLIST_EMAIL_TO": "owner@x.co"}, clear=True):
            self.assertTrue(asyncio.run(wishlist.notify(wish)))
        url, message, headers = sent[0]
        self.assertEqual(url, wishlist.RESEND_API)
        self.assertEqual(message["to"], ["owner@x.co"])
        self.assertEqual(message["reply_to"], "a@b.co")
        self.assertIn("Mainnet, Trading workflows", message["text"])
        self.assertEqual(headers["Authorization"], "Bearer k")
