import os
import unittest
from unittest.mock import patch

from backend.store import configured_store


class StoreConfigTest(unittest.TestCase):
    def test_variables_are_found_under_any_prefix(self):
        cases = [({"KV_REST_API_URL": "https://kv", "KV_REST_API_TOKEN": "t"}, "https://kv"),
                 ({"STORAGE_REST_API_URL": "https://storage", "STORAGE_REST_API_TOKEN": "t"}, "https://storage"),
                 ({"UPSTASH_REDIS_REST_URL": "https://upstash", "UPSTASH_REDIS_REST_TOKEN": "t"}, "https://upstash"),
                 ({"STORAGE_REST_API_URL": "https://no-token"}, None)]
        for env, url in cases:
            with patch.dict(os.environ, env, clear=True):
                store = configured_store()
                self.assertEqual(store and store.url, url)
