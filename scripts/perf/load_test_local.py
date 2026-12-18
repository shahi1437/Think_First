#!/usr/bin/env python3
"""Stage 5 Local-Only Load Test (50 and 100 simultaneous simulated users).

STRICT SAFETY GUARD: Refuses to run against any non-localhost URL so it can
never be accidentally pointed at the live production deployment.
"""

from __future__ import annotations

import argparse
import asyncio
import math
import statistics
import time
from urllib.parse import urlparse

import httpx

ALLOWED_HOSTS = {"127.0.0.1", "localhost", "::1"}


def _assert_localhost(url: str) -> None:
    parsed = urlparse(url)
    if parsed.scheme not in {"http", "https"} or parsed.username or parsed.password:
        raise SystemExit("REFUSED: expected a plain local HTTP(S) URL")
    host = (parsed.hostname or "").lower()
    if host not in ALLOWED_HOSTS:
        raise SystemExit(
            f"REFUSED: load_test_local.py only allows localhost targets, got {host!r}"
        )


def _percentile(sorted_vals: list[float], pct: float) -> float:
    if not sorted_vals:
        return 0.0
    k = (len(sorted_vals) - 1) * (pct / 100.0)
    f = math.floor(k)
    c = math.ceil(k)
    if f == c:
        return sorted_vals[int(k)]
    return sorted_vals[f] * (c - k) + sorted_vals[c] * (k - f)


async def _run_tier(
    base_url: str,
    *,
    users: int,
    rounds_per_user: int,
    token: str | None = None,
    include_ready: bool = False,
) -> dict[str, object]:
    _assert_localhost(base_url)
    paths = ["/health/live", "/api/v1/meta"]
    if include_ready:
        paths.append("/health/ready")
    if token:
        paths.extend(
            [
                "/api/v1/users/me",
                "/api/v1/learning/lessons",
                "/api/v1/problems?limit=10",
            ]
        )
    headers = {"Authorization": f"Bearer {token}"} if token else {}

    latencies_ms: list[float] = []
    errors = 0
    status_counts: dict[int, int] = {}

    limits = httpx.Limits(max_connections=users + 20, max_keepalive_connections=users)
    async with httpx.AsyncClient(
        base_url=base_url, timeout=15.0, limits=limits, headers=headers,
        trust_env=False, follow_redirects=False,
    ) as client:

        async def _virtual_user(uid: int) -> None:
            nonlocal errors
            for r in range(rounds_per_user):
                path = paths[(uid + r) % len(paths)]
                t0 = time.perf_counter()
                try:
                    resp = await client.get(path)
                    elapsed = (time.perf_counter() - t0) * 1000.0
                    latencies_ms.append(elapsed)
                    status_counts[resp.status_code] = status_counts.get(resp.status_code, 0) + 1
                    if not 200 <= resp.status_code < 300:
                        errors += 1
                except httpx.RequestError:
                    elapsed = (time.perf_counter() - t0) * 1000.0
                    latencies_ms.append(elapsed)
                    errors += 1

        wall_t0 = time.perf_counter()
        await asyncio.gather(*(_virtual_user(i) for i in range(users)))
        wall_sec = max(0.001, time.perf_counter() - wall_t0)

    latencies_ms.sort()
    total_reqs = len(latencies_ms)
    return {
        "concurrent_users": users,
        "total_requests": total_reqs,
        "wall_seconds": round(wall_sec, 2),
        "rps": round(total_reqs / wall_sec, 1),
        "error_count": errors,
        "error_rate_pct": round((errors / max(1, total_reqs)) * 100.0, 2),
        "p50_ms": round(_percentile(latencies_ms, 50), 1),
        "p95_ms": round(_percentile(latencies_ms, 95), 1),
        "p99_ms": round(_percentile(latencies_ms, 99), 1),
        "mean_ms": round(statistics.mean(latencies_ms), 1) if latencies_ms else 0.0,
        "status_counts": status_counts,
    }


async def main() -> None:
    parser = argparse.ArgumentParser(description="Local-only load test (10/50/100/200 users)")
    parser.add_argument("--base-url", default="http://127.0.0.1:8199")
    parser.add_argument("--rounds", type=int, default=4)
    parser.add_argument("--tiers", default="50,100")
    parser.add_argument("--token", default=None)
    args = parser.parse_args()

    _assert_localhost(args.base_url)
    tiers = [int(t.strip()) for t in args.tiers.split(",") if t.strip()]

    if args.rounds <= 0 or not tiers or any(t <= 0 for t in tiers):
        parser.error("rounds and tiers must be positive")
    failed = False
    for tier in tiers:
        res = await _run_tier(
            args.base_url,
            users=tier,
            rounds_per_user=args.rounds,
            token=args.token,
        )
        failed = failed or res["error_count"] != 0
        print(
            f"[tier={tier:3d} users] reqs={res['total_requests']} wall={res['wall_seconds']}s "
            f"rps={res['rps']} avg={res['mean_ms']}ms p50={res['p50_ms']}ms p95={res['p95_ms']}ms "
            f"p99={res['p99_ms']}ms err={res['error_rate_pct']}% statuses={res['status_counts']}"
        )

    if failed:
        raise SystemExit(1)


if __name__ == "__main__":
    asyncio.run(main())
