"""The few Redis commands the app uses, behind Upstash's HTTP format. Expiry is recorded, not applied."""
import json

import httpx

from backend.store import Store


class Redis:
    def __init__(self):
        self.data, self.down = {}, False

    def store(self) -> Store:
        return Store("https://redis.test", "token", httpx.MockTransport(self))

    def __call__(self, request):
        if self.down:
            return httpx.Response(500, text="down")
        assert request.headers["authorization"] == "Bearer token"
        return httpx.Response(200, json=[{"result": self.one(*c)} for c in json.loads(request.content)])

    def one(self, name, *args):
        d = self.data
        if name == "GET":
            return d.get(args[0])
        if name == "SET":
            if "NX" in args and args[0] in d:
                return None
            d[args[0]] = args[1]
            return "OK"
        if name == "INCR":
            d[args[0]] = d.get(args[0], 0) + 1
            return d[args[0]]
        if name == "EXPIRE":
            return 1
        if name == "EVAL":
            return d.pop(args[2], None) and 1 if d.get(args[2]) == args[3] else 0
        table = d.setdefault(args[0], {})
        if name == "HSET":
            table[args[1]] = args[2]
            return 1
        if name == "HGETALL":
            return [x for pair in table.items() for x in pair]
        if name == "HEXISTS":
            return int(args[1] in table)
        if name == "HLEN":
            return len(table)
        if name == "HDEL":
            return sum(table.pop(k, None) is not None for k in args[1:])
        raise AssertionError(name)
