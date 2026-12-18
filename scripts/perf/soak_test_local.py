#!/usr/bin/env python3
"""Two-hour, local-only API endurance test with authenticated reads and RSS evidence."""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import secrets
import statistics
import time
import uuid
from pathlib import Path

import httpx

from load_test_local import _assert_localhost, _run_tier


def _rss_mib(pid: int) -> float:
    """Measure the single-process local uvicorn server, not the CI runner."""
    status = Path(f"/proc/{pid}/status").read_text()
    rss = next(line for line in status.splitlines() if line.startswith("VmRSS:"))
    return round(int(rss.split()[1]) / 1024, 2)


async def _run(args: argparse.Namespace) -> int:
    _assert_localhost(args.base_url)
    _assert_localhost(args.auth_url)
    anon = os.environ["LOCAL_ANON_KEY"]
    email = f"soak-{uuid.uuid4().hex}@example.com"
    password = secrets.token_urlsafe(24)
    payload = {"email": email, "password": password}
    headers = {"apikey": anon, "Authorization": f"Bearer {anon}"}
    args.output.parent.mkdir(parents=True, exist_ok=True)

    # Disposable local auth only. Tokens and credentials never enter the report.
    async with httpx.AsyncClient(
        base_url=args.auth_url, headers=headers, timeout=20,
        follow_redirects=False, trust_env=False,
    ) as auth:
        signup = await auth.post(
            "/auth/v1/signup",
            json={**payload, "data": {"role": "student", "full_name": "Local QA Student"}},
        )
        signup.raise_for_status()

        async def login() -> str:
            response = await auth.post("/auth/v1/token?grant_type=password", json=payload)
            response.raise_for_status()
            return str(response.json()["access_token"])

        token = await login()
        start = time.monotonic()
        renew_at = start + 1800
        samples: list[float] = []
        total = errors = 0
        worst_p95 = 0.0
        with args.output.open("w", encoding="utf-8") as output:
            def record(item: dict[str, object]) -> None:
                line = json.dumps(item, sort_keys=True)
                print(line, flush=True)
                output.write(line + "\n")
                output.flush()

            while True:
                now = time.monotonic()
                if now >= start + args.duration:
                    break
                if now >= renew_at:
                    token = await login()
                    renew_at = now + 1800
                result = await _run_tier(
                    args.base_url, users=args.users, rounds_per_user=args.rounds,
                    token=token, include_ready=True,
                )
                rss = _rss_mib(args.backend_pid)
                samples.append(rss)
                total += int(result["total_requests"])
                errors += int(result["error_count"])
                worst_p95 = max(worst_p95, float(result["p95_ms"]))
                record({
                    "type": "sample", "elapsed_seconds": round(time.monotonic() - start, 1),
                    "rss_mib": rss, **result,
                })
                await asyncio.sleep(max(0, min(
                    args.interval - (time.monotonic() - now),
                    start + args.duration - time.monotonic(),
                )))

            # Ignore startup allocation: compare early warmed samples to the end.
            warmed = samples[5:10] or samples[:5]
            growth = statistics.median(samples[-5:]) - statistics.median(warmed)
            completed = time.monotonic() - start
            passed = (
                completed >= args.duration and total > 0 and errors == 0
                and max(samples) <= args.max_rss_mib and growth <= args.max_growth_mib
            )
            record({
                "type": "summary", "passed": passed, "duration_seconds": round(completed, 1),
                "requests": total, "errors": errors, "virtual_users_per_interval": args.users,
                "peak_rss_mib": max(samples), "median_rss_growth_mib": round(growth, 2),
                "worst_interval_p95_ms": worst_p95,
                "max_rss_mib_gate": args.max_rss_mib,
                "max_growth_mib_gate": args.max_growth_mib,
            })
    return 0 if passed else 1


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", required=True)
    parser.add_argument("--auth-url", required=True)
    parser.add_argument("--duration", type=int, default=7200)
    parser.add_argument("--users", type=int, default=10)
    parser.add_argument("--rounds", type=int, default=6)
    parser.add_argument("--interval", type=int, default=10)
    parser.add_argument("--backend-pid", type=int, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--max-rss-mib", type=float, default=512)
    parser.add_argument("--max-growth-mib", type=float, default=64)
    args = parser.parse_args()
    if min(args.duration, args.users, args.rounds, args.interval, args.backend_pid,
           args.max_rss_mib, args.max_growth_mib) <= 0:
        parser.error("duration, user count, rounds, interval, PID and RSS gates must be positive")
    raise SystemExit(asyncio.run(_run(args)))


if __name__ == "__main__":
    main()
