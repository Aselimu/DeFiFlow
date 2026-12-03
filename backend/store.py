"""Small shared memory for hosts without a disk: Upstash Redis over HTTPS. Vercel sets the two variables."""
import os
import secrets

import httpx


class StoreError(Exception):
    pass


class Store:
    def __init__(self, url: str, token: str, transport=None):
        self.url, self.headers, self.transport = url.rstrip("/"), {"Authorization": f"Bearer {token}"}, transport

    async def run(self, *commands: list) -> list:
        try:
            async with httpx.AsyncClient(timeout=8, transport=self.transport) as client:
                response = await client.post(f"{self.url}/pipeline", headers=self.headers, json=commands)
            return [answer["result"] for answer in response.json()]
        except (httpx.HTTPError, ValueError, KeyError, TypeError) as error:
            raise StoreError(f"The shared memory could not be read ({type(error).__name__}).") from None

    async def claim(self, key: str, seconds: int) -> str | None:
        """Only one caller gets a token until it is released or the time is over."""
        token = secrets.token_hex(8)
        return token if (await self.run(["SET", key, token, "NX", "EX", seconds]))[0] else None

    async def release(self, key: str, token: str):
        await self.run(["EVAL", "if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end return 0",
                        1, key, token])


def configured_store() -> Store | None:
    url = (os.getenv("KV_REST_API_URL") or os.getenv("UPSTASH_REDIS_REST_URL") or "").strip()
    token = (os.getenv("KV_REST_API_TOKEN") or os.getenv("UPSTASH_REDIS_REST_TOKEN") or "").strip()
    return Store(url, token) if url and token else None
