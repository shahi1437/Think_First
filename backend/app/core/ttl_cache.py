"""Lightweight bounded in-memory TTL cache for shared public catalog data.

Strict safety rules:
- NEVER store private, per-user, or role-restricted user data in this shared cache.
- Public catalog keys (languages, tracks, published lesson counts, published skills)
  are invalidated explicitly whenever an Admin modifies catalog content.
- Disabled automatically when `enabled=False` (e.g. unit tests verifying live DB state).
"""

from __future__ import annotations

import threading
import time
from typing import Any


class BoundedTTLCache[T]:
    """Thread-safe bounded in-memory TTL cache using monotonic timestamps."""

    def __init__(self, *, max_entries: int = 128, default_ttl_seconds: float = 300.0) -> None:
        self._max_entries = max(1, max_entries)
        self._default_ttl = max(1.0, default_ttl_seconds)
        self._lock = threading.Lock()
        self._store: dict[str, tuple[float, T]] = {}

    def get(self, key: str) -> T | None:
        now = time.monotonic()
        with self._lock:
            entry = self._store.get(key)
            if entry is None:
                return None
            expires_at, value = entry
            if now >= expires_at:
                self._store.pop(key, None)
                return None
            return value

    def set(self, key: str, value: T, *, ttl_seconds: float | None = None) -> None:
        ttl = self._default_ttl if ttl_seconds is None else max(0.5, ttl_seconds)
        expires_at = time.monotonic() + ttl
        with self._lock:
            if len(self._store) >= self._max_entries and key not in self._store:
                # Evict expired entries first, then oldest inserted entry
                now = time.monotonic()
                expired = [k for k, (exp, _) in self._store.items() if now >= exp]
                for k in expired:
                    self._store.pop(k, None)
                if len(self._store) >= self._max_entries:
                    oldest_key = next(iter(self._store))
                    self._store.pop(oldest_key, None)
            self._store[key] = (expires_at, value)

    def delete_prefix(self, prefix: str) -> int:
        with self._lock:
            keys = [k for k in self._store if k.startswith(prefix)]
            for k in keys:
                self._store.pop(k, None)
            return len(keys)

    def clear(self) -> None:
        with self._lock:
            self._store.clear()


# Shared public catalog cache (languages, tracks, published lesson counts).
# Never stores private or per-user records.
public_catalog_cache: BoundedTTLCache[Any] = BoundedTTLCache(
    max_entries=128, default_ttl_seconds=300.0
)

# Short-lived cache for admin operations health probes (non-test environments only).
ops_health_cache: BoundedTTLCache[Any] = BoundedTTLCache(max_entries=8, default_ttl_seconds=30.0)

# Per-user throttle timestamps for read-time notification sync (monotonic float only, no PII).
notification_sync_throttle: BoundedTTLCache[float] = BoundedTTLCache(
    max_entries=2048, default_ttl_seconds=60.0
)


def invalidate_public_catalog_cache() -> None:
    """Clear all cached public catalog entries after an Admin content mutation."""
    public_catalog_cache.clear()
