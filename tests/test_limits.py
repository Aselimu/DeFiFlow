import asyncio
import unittest
from unittest.mock import patch

from backend import limits
from redis_stub import Redis


class ChatLimitTest(unittest.TestCase):
    def check(self, store):
        with patch.dict("os.environ", {"CHAT_PER_HOUR": "2", "CHAT_PER_DAY": "3"}):
            limit = limits.ChatLimit(store)
        ask = lambda who: asyncio.run(limit.refuse(who))
        with patch.object(limits.time, "time", return_value=1000.0) as clock:
            self.assertEqual([ask("a"), ask("a")], [None, None])
            self.assertIn("hourly", ask("a"))
            self.assertIsNone(ask("b"))
            self.assertIn("today", ask("c"))
            clock.return_value += limits.DAY + 1
            self.assertIsNone(ask("a"))

    def test_in_memory(self):
        self.check(None)

    def test_shared_between_machines(self):
        self.check(Redis().store())

    def test_an_unreachable_counter_stops_the_agent(self):
        redis = Redis()
        redis.down = True
        self.assertIn("paused", asyncio.run(limits.ChatLimit(redis.store()).refuse("a")))
