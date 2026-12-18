import asyncio
from collections.abc import AsyncIterator

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from app.core.config import Settings
from app.core.http_client import close_shared_http_client
from app.main import create_app


@pytest.fixture(autouse=True)
async def _close_shared_http_pool_after_test() -> AsyncIterator[None]:
    """Ensure pooled httpx.AsyncClient closes cleanly before pytest tears down the loop."""
    yield
    await close_shared_http_client()
    await asyncio.sleep(0.05)


class StubDatabaseManager:
    """Test double for verifying readiness probe behavior deterministically."""

    def __init__(self, healthy: bool) -> None:
        self._healthy = healthy

    async def check_health(self) -> bool:
        return self._healthy

    async def dispose(self) -> None:
        return None


@pytest.fixture
def test_settings() -> Settings:
    return Settings(
        app_env="test",
        app_name="CodeMentor AI API",
        app_version="0.1.0-test",
        cors_origins=["http://localhost:3000"],
    )


@pytest.fixture
def test_app(test_settings: Settings) -> FastAPI:
    return create_app(settings=test_settings)


@pytest.fixture
async def async_client(test_app: FastAPI) -> AsyncIterator[AsyncClient]:
    transport = ASGITransport(app=test_app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        yield client
