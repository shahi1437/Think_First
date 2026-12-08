"""Lifecycle-managed shared pooled ``httpx.AsyncClient`` for outbound service calls.

Reuses TCP/TLS connections across Judge0, Piston, Supabase Storage, JWKS, and LLM
requests while remaining transparent to unit tests that monkeypatch ``httpx.AsyncClient``.
"""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import httpx

_REAL_ASYNC_CLIENT = httpx.AsyncClient

_DEFAULT_LIMITS = httpx.Limits(
    max_connections=100,
    max_keepalive_connections=20,
    keepalive_expiry=30.0,
)

_shared_client: httpx.AsyncClient | None = None
_shared_loop: asyncio.AbstractEventLoop | None = None


def _is_monkeypatched() -> bool:
    return httpx.AsyncClient is not _REAL_ASYNC_CLIENT


async def init_shared_http_client() -> httpx.AsyncClient:
    """Initialize (or return existing) pooled ``httpx.AsyncClient`` bound to the current loop."""
    global _shared_client, _shared_loop
    loop = asyncio.get_running_loop()
    if _shared_client is not None and not _shared_client.is_closed and _shared_loop is loop:
        return _shared_client
    _shared_client = _REAL_ASYNC_CLIENT(limits=_DEFAULT_LIMITS, timeout=30.0)
    _shared_loop = loop
    return _shared_client


async def close_shared_http_client() -> None:
    """Gracefully close the pooled ``httpx.AsyncClient`` during application shutdown."""
    global _shared_client, _shared_loop
    client = _shared_client
    loop = _shared_loop
    _shared_client = None
    _shared_loop = None
    if client is None or client.is_closed:
        return
    try:
        running = asyncio.get_running_loop()
    except RuntimeError:
        return
    if loop is running:
        await client.aclose()
        # Allow Windows ProactorEventLoop socket close callbacks to flush before loop exit
        await asyncio.sleep(0)


@asynccontextmanager
async def shared_http_client(
    *, timeout: float | httpx.Timeout | None = None
) -> AsyncIterator[httpx.AsyncClient]:
    """Yield a shared pooled client in runtime or a per-call client when monkeypatched in tests.

    Callers should pass per-request ``timeout=...`` on individual requests when custom
    timeouts are required, because the shared client is reused across callers.
    """
    if _is_monkeypatched():
        async with httpx.AsyncClient(timeout=timeout) as patched_client:
            yield patched_client
        return

    client = await init_shared_http_client()
    yield client
