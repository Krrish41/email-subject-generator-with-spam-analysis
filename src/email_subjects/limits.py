"""Limits how often the model is used: per visitor and in total, per day (UTC)."""

import hashlib
import hmac
import os
import secrets
import time
from typing import Protocol

import httpx

DAY = 24 * 60 * 60


class LimitReached(Exception):
    pass


class Counter(Protocol):
    async def add(self, key: str) -> int: ...


class MemoryCounter:
    """Counts inside one process. Enough for one container, not for several serverless instances."""

    def __init__(self) -> None:
        self._counts: dict[str, int] = {}
        self._day = 0

    async def add(self, key: str) -> int:
        today = int(time.time() // DAY)
        if today != self._day:
            self._counts.clear()
            self._day = today
        self._counts[key] = self._counts.get(key, 0) + 1
        return self._counts[key]


class RedisCounter:
    """Counts in Redis through the REST interface of Upstash, so all instances share the numbers."""

    def __init__(self, url: str, token: str):
        self._url = f"{url.rstrip('/')}/pipeline"
        self._headers = {"Authorization": f"Bearer {token}"}

    async def add(self, key: str) -> int:
        async with httpx.AsyncClient(timeout=5) as client:
            response = await client.post(
                self._url, headers=self._headers, json=[["INCR", key], ["EXPIRE", key, DAY]]
            )
        response.raise_for_status()
        return response.json()[0]["result"]


class DailyLimit:
    def __init__(self, counter: Counter, per_visitor: int, per_mcp_address: int, in_total: int, secret: str):
        self._counter = counter
        self._per_visitor = per_visitor
        self._per_mcp_address = per_mcp_address
        self._secret = secret.encode()
        self._in_total = in_total

    async def use(self, address: str, by_mcp: bool = False) -> None:
        today = time.strftime("%Y-%m-%d", time.gmtime())
        # Web clients such as claude.ai send the calls of many people from the same few addresses.
        allowed = self._per_mcp_address if by_mcp else self._per_visitor
        # Keyed, because a plain hash of an IP address can be undone by trying all addresses.
        who = hmac.new(self._secret, f"{today} {by_mcp} {address}".encode(), hashlib.sha256).hexdigest()[:24]
        if await self._counter.add(f"subjects:{today}:{who}") > allowed:
            raise LimitReached(
                f"The {allowed} model requests a day for your address are used up. "
                "The count starts again at 00:00 UTC. The spam check has no such limit."
            )
        if await self._counter.add(f"subjects:{today}:all") > self._in_total:
            raise LimitReached(
                "All model requests for today are used up. "
                "The count starts again at 00:00 UTC. The spam check has no such limit."
            )


def limit_from_environment() -> DailyLimit:
    env = os.environ
    url, token = env.get("KV_REST_API_URL"), env.get("KV_REST_API_TOKEN")
    counter = RedisCounter(url, token) if url and token else MemoryCounter()
    return DailyLimit(
        counter,
        per_visitor=int(env.get("LIMIT_PER_VISITOR") or 10),
        per_mcp_address=int(env.get("LIMIT_PER_MCP_ADDRESS") or 60),
        in_total=int(env.get("LIMIT_PER_DAY") or 300),
        secret=token or secrets.token_hex(),
    )
