import asyncio
import os
import unittest
from unittest.mock import patch

from backend import store as stores
from backend.hosted import HostedGuardian
from backend.wishlist import Wish, add

try:
    import fakeredis
except ImportError:  # only a test dependency
    fakeredis = None


@unittest.skipUnless(fakeredis, "pip install fakeredis")
class RedisStoreTest(unittest.TestCase):
    def setUp(self):
        server = fakeredis.FakeServer()
        self.store = stores.RedisStore("redis://test", lambda: fakeredis.FakeAsyncRedis(server=server, decode_responses=True))

    def test_answers_take_the_upstash_shape(self):
        async def go():
            s = self.store
            self.assertEqual(await s.run(["SET", "a", "1"], ["HSET", "h", "k", "v"], ["HGETALL", "h"], ["HEXISTS", "h", "k"],
                                         ["HLEN", "h"], ["GET", "missing"]), ["OK", 1, ["k", "v"], 1, 1, None])
            token = await s.claim("lock", 60)
            self.assertTrue(token)
            self.assertIsNone(await s.claim("lock", 60))
            await add(Wish(email="a@b.co", wants=["mainnet"]), s)
            self.assertEqual(await s.run(["HGETALL", "defiflow:wishlist"]), [["a@b.co", '["mainnet"]']])
        asyncio.run(go())

    def test_hosted_guardian_remembers_watched_loans(self):
        async def go():
            await self.store.run(["HSET", "defiflow:watchlist", "0x" + "1" * 40, "null"])
            with patch.object(HostedGuardian, "one_check", lambda self: asyncio.sleep(0)):
                status = await HostedGuardian(None, self.store).visit()
            self.assertIsNone(status["problem"])
            self.assertEqual([w["owner"] for w in status["watched"]], ["0x" + "1" * 40])
        asyncio.run(go())

    def test_found_by_name(self):
        with patch.dict(os.environ, {"KV_REDIS_URL": "rediss://default:x@host:6379"}, clear=True):
            self.assertIsInstance(stores.configured_store(), stores.RedisStore)
        with patch.dict(os.environ, {"KV_REDIS_URL": "https://not-redis"}, clear=True):
            self.assertIsNone(stores.configured_store())
