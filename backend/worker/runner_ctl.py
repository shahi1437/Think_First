"""Cross-process lifecycle controller for ThinkFirst Local Code Execution Runner.

Invoked by:
- START_THINKFIRST_CODE_RUNNER.ps1
- STOP_THINKFIRST_CODE_RUNNER.ps1
- STATUS_THINKFIRST_CODE_RUNNER.ps1
- RESTART_THINKFIRST_CODE_RUNNER.ps1

Security invariants:
- Never prints or logs secret tokens or private credentials.
- Verifies localhost-only bindings (127.0.0.1) for Judge0 and Piston.
- Never removes Docker containers or volumes.
"""

from __future__ import annotations

import argparse
import asyncio
import contextlib
import json
import os
import subprocess
import sys
import time
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import httpx

_BACKEND_DIR = Path(__file__).resolve().parents[1]
_REPO_ROOT = _BACKEND_DIR.parent
if str(_BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(_BACKEND_DIR))

from app.core.config import is_loopback_host  # noqa: E402
from app.integrations.piston.client import _LANGUAGE_SPECS_BY_SLUG  # noqa: E402
from worker.execution_worker import (  # noqa: E402
    SUPPORTED_SLUGS,
    OutboundExecutionWorker,
    _default_env_path,
)

_JUDGE0_CONTAINERS = (
    "think_first-judge0-db-1",
    "think_first-judge0-redis-1",
    "think_first-judge0-server-1",
    "think_first-judge0-workers-1",
)
_PISTON_CONTAINER = "think_first-piston-api"
_DISPLAY_LANG_LABELS: dict[str, str] = {
    "python": "Python",
    "javascript": "JavaScript",
    "c": "C",
    "cpp": "C++",
    "java": "Java",
}


def _read_env(path: Path) -> dict[str, str]:
    if not path.exists():
        raise RuntimeError(f"Missing runner credentials file at {path}.")
    out: dict[str, str] = {}
    for raw in path.read_text(encoding="utf-8").splitlines():
        s = raw.strip()
        if not s or s.startswith("#") or "=" not in s:
            continue
        k, v = s.split("=", 1)
        out[k.strip()] = v.strip().strip('"').strip("'")
    return out


def _is_truthy(raw: str | None) -> bool:
    return (raw or "").strip().lower() in {"1", "true", "yes", "on"}


def _is_pid_running(pid: int) -> bool:
    if pid <= 0:
        return False
    if os.name == "nt":
        res = subprocess.run(
            ["tasklist", "/FI", f"PID eq {pid}", "/NH"],
            capture_output=True,
            text=True,
            check=False,
        )
        return str(pid) in (res.stdout or "")
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


def _stop_pid_force(pid: int) -> None:
    if os.name == "nt":
        subprocess.run(
            ["taskkill", "/PID", str(pid), "/F"],
            capture_output=True,
            text=True,
            check=False,
        )
    else:
        with contextlib.suppress(OSError):
            os.kill(pid, 9)


def _windows_detached_creation_flags() -> int:
    """Return detached Windows subprocess creation flags safely across platforms."""
    if os.name != "nt":
        return 0
    new_group = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
    detached = getattr(subprocess, "DETACHED_PROCESS", 0)
    flags = 0
    if isinstance(new_group, int):
        flags |= new_group
    if isinstance(detached, int):
        flags |= detached
    return flags


def _status_file_path(env_file: Path) -> Path:
    return env_file.parent / "worker_status.json"


def _read_status_state(env_file: Path) -> dict[str, Any]:
    path = _status_file_path(env_file)
    if not path.exists():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _write_status_state(env_file: Path, updates: dict[str, Any]) -> None:
    path = _status_file_path(env_file)
    state = _read_status_state(env_file)
    state.update(updates)
    state["updated_at"] = datetime.now(UTC).isoformat()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(state, indent=2), encoding="utf-8")


def _docker_available() -> bool:
    try:
        res = subprocess.run(
            ["docker", "info"],
            capture_output=True,
            text=True,
            check=False,
            timeout=10,
        )
        return res.returncode == 0
    except (FileNotFoundError, subprocess.TimeoutExpired, OSError):
        return False


def _container_state(name: str) -> str:
    """Return RUNNING, STOPPED, or NOT CREATED for a Docker container."""
    res = subprocess.run(
        ["docker", "inspect", "-f", "{{.State.Status}}", name],
        capture_output=True,
        text=True,
        check=False,
    )
    if res.returncode != 0:
        return "NOT CREATED"
    raw = (res.stdout or "").strip().lower()
    if raw == "running":
        return "RUNNING"
    return "STOPPED"


def _inspect_piston_runtimes(piston_base: str) -> tuple[bool, list[str], list[str]]:
    """Return (healthy, installed_display_langs, missing_slugs) for Piston."""
    try:
        with httpx.Client(timeout=6.0) as client:
            resp = client.get(f"{piston_base.rstrip('/')}/api/v2/runtimes")
            if resp.status_code != 200:
                return False, [], list(SUPPORTED_SLUGS)
            runtimes = resp.json()
    except Exception:
        return False, [], list(SUPPORTED_SLUGS)

    if not isinstance(runtimes, list):
        return False, [], list(SUPPORTED_SLUGS)

    by_alias: dict[str, str] = {}
    for rt in runtimes:
        if not isinstance(rt, dict):
            continue
        lang = str(rt.get("language", "")).strip().lower()
        ver = str(rt.get("version", "")).strip()
        if lang and ver:
            by_alias[lang] = ver
        for alias in rt.get("aliases") or []:
            a = str(alias).strip().lower()
            if a and ver:
                by_alias[a] = ver

    installed: list[str] = []
    missing: list[str] = []
    for slug in SUPPORTED_SLUGS:
        spec = _LANGUAGE_SPECS_BY_SLUG.get(slug)
        candidates = (
            [spec.piston_language.lower(), *(a.lower() for a in spec.aliases)]
            if spec is not None
            else [slug]
        )
        matched_ver = next((by_alias[c] for c in candidates if c in by_alias), None)
        if matched_ver:
            installed.append(f"{_DISPLAY_LANG_LABELS.get(slug, slug)} ({matched_ver})")
        else:
            missing.append(slug)
    return True, installed, missing


def _check_judge0_api(j0_base: str, j0_token: str) -> tuple[bool, str | None]:
    headers = {"X-Auth-Token": j0_token} if j0_token else {}
    try:
        with httpx.Client(timeout=6.0) as client:
            r = client.get(f"{j0_base.rstrip('/')}/config_info", headers=headers)
            if r.status_code != 200:
                return False, None
            about = client.get(f"{j0_base.rstrip('/')}/about", headers=headers)
            ver = (
                str(about.json().get("version", "1.13.1")) if about.status_code == 200 else "1.13.1"
            )
            return True, ver
    except Exception:
        return False, None


def _print_banner(ok: bool, lines: list[str]) -> None:
    bar = "=" * 64
    print("")
    print(bar)
    print(f"  THINKFIRST CODE RUNNER STATUS: {'READY' if ok else 'ERROR'}")
    for line in lines:
        print(f"  {line}")
    print(bar)


def _run_self_check_with_cold_start_retry(worker: OutboundExecutionWorker) -> dict[str, Any]:
    """Verify local providers and production heartbeat with bounded Render cold-start retry."""
    last_exc: Exception | None = None
    for attempt in range(1, 3):
        try:

            async def _probe() -> dict[str, Any]:
                ver = await worker.check_local_providers()
                async with httpx.AsyncClient(timeout=60.0) as client:
                    ready_resp = await client.get(f"{worker._api_base}/health/ready")
                    ready_resp.raise_for_status()
                    ready_json = ready_resp.json()
                    if ready_json.get("database") != "ok":
                        raise RuntimeError(f"Production backend database not ready: {ready_json}")
                    hb = await worker.send_heartbeat(client)
                    return {
                        "provider_version": ver,
                        "heartbeat": hb,
                    }

            return asyncio.run(_probe())
        except Exception as exc:
            last_exc = exc
            if attempt < 2:
                print(
                    "      Production backend may be waking from cold start; "
                    f"retrying handshake ({type(exc).__name__})..."
                )
                time.sleep(3.0)
    assert last_exc is not None
    raise last_exc


def start_runner(env_file: Path, *, self_check_only: bool = False) -> int:
    runner_dir = env_file.parent
    pid_file = runner_dir / "worker.pid"
    stop_signal = runner_dir / "stop.signal"
    log_file = runner_dir / "worker.log"
    err_file = runner_dir / "worker.err.log"

    print("Starting ThinkFirst Local Execution Stack & Outbound Worker...")
    cfg = _read_env(env_file)
    j0_token = cfg.get("JUDGE0_AUTH_TOKEN", "").strip()
    worker_token = cfg.get("EXECUTION_WORKER_TOKEN", "").strip()
    worker_id = cfg.get("EXECUTION_WORKER_ID", "win-runner").strip()
    api_base = cfg.get(
        "THINKFIRST_API_BASE_URL", "https://codementor-ai-backend-6sbr.onrender.com"
    ).strip()
    j0_base = cfg.get("JUDGE0_BASE_URL", "http://127.0.0.1:2359").strip()
    piston_base = cfg.get("PISTON_BASE_URL", "http://127.0.0.1:2000").strip()
    piston_enabled = _is_truthy(cfg.get("PISTON_ENABLED", "false"))

    if not j0_token or not worker_token:
        raise RuntimeError(f"Missing JUDGE0_AUTH_TOKEN or EXECUTION_WORKER_TOKEN in {env_file}.")

    # 1. Check Docker Desktop
    print("[1/7] Checking Docker Desktop...")
    if not _docker_available():
        raise RuntimeError(
            "Docker Desktop is not running. Please open Docker Desktop and wait until ready."
        )

    # 2. Verify Judge0 PostgreSQL, Redis, Server, and Workers (never delete volumes)
    print("[2/7] Verifying Judge0 PostgreSQL, Redis, Server, and Workers...")
    ps_out = subprocess.run(
        ["docker", "ps", "--format", "{{.Names}}"],
        capture_output=True,
        text=True,
        check=True,
    ).stdout.splitlines()
    missing = [c for c in _JUDGE0_CONTAINERS if c not in ps_out]
    if missing:
        print(f"      Starting Judge0 containers: {', '.join(missing)}...")
        comp_env = os.environ.copy()
        comp_env["JUDGE0_AUTH_TOKEN"] = j0_token
        up = subprocess.run(
            [
                "docker",
                "compose",
                "--profile",
                "execution",
                "up",
                "-d",
                "judge0-db",
                "judge0-redis",
                "judge0-server",
                "judge0-workers",
            ],
            cwd=str(_REPO_ROOT),
            env=comp_env,
            capture_output=True,
            text=True,
            check=False,
        )
        if up.returncode != 0:
            raise RuntimeError(f"Failed to start Judge0 containers: {up.stderr.strip()}")

    pg_chk = subprocess.run(
        ["docker", "exec", "think_first-judge0-db-1", "pg_isready", "-U", "judge0", "-d", "judge0"],
        capture_output=True,
        text=True,
        check=False,
    )
    if pg_chk.returncode != 0:
        raise RuntimeError(f"Judge0 PostgreSQL is not ready: {pg_chk.stdout} {pg_chk.stderr}")

    redis_chk = subprocess.run(
        [
            "docker",
            "exec",
            "think_first-judge0-redis-1",
            "sh",
            "-c",
            'REDISCLI_AUTH="${JUDGE0_REDIS_PASSWORD:-judge0_dev_redis}" redis-cli ping',
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    if redis_chk.returncode != 0 or "PONG" not in (redis_chk.stdout or ""):
        raise RuntimeError(f"Judge0 Redis is not healthy: {redis_chk.stdout} {redis_chk.stderr}")

    port_bind = subprocess.run(
        [
            "docker",
            "inspect",
            "think_first-judge0-server-1",
            "--format",
            "{{json .HostConfig.PortBindings}}",
        ],
        capture_output=True,
        text=True,
        check=True,
    ).stdout
    if '"HostIp":"127.0.0.1"' not in port_bind:
        raise RuntimeError("Security check failed: judge0-server is not bound to 127.0.0.1.")

    # 3. Verify local Judge0 auth & readiness
    print(f"[3/7] Verifying local Judge0 authentication and readiness ({j0_base})...")
    ready = False
    with httpx.Client(timeout=5.0) as client:
        for _ in range(20):
            try:
                r = client.get(f"{j0_base}/config_info", headers={"X-Auth-Token": j0_token})
                if r.status_code == 200:
                    ready = True
                    break
            except Exception:
                pass
            time.sleep(1.0)
        if not ready:
            raise RuntimeError(
                "Local Judge0 did not respond HTTP 200 with configured X-Auth-Token."
            )

        unauth = client.get(f"{j0_base}/config_info")
        if unauth.status_code != 401:
            raise RuntimeError(
                "Security check failed: local Judge0 allowed unauthenticated request "
                f"({unauth.status_code})."
            )

    # 4. Verify Piston fallback when enabled (loopback-only + 5 runtimes)
    piston_status_line = "Piston Fallback: DISABLED"
    if piston_enabled:
        print(f"[4/7] Verifying local Piston fallback container & runtimes ({piston_base})...")
        p_state = _container_state(_PISTON_CONTAINER)
        if p_state != "RUNNING":
            piston_compose = _REPO_ROOT / "infrastructure" / "piston" / "docker-compose.piston.yml"
            if piston_compose.exists():
                up_p = subprocess.run(
                    ["docker", "compose", "-f", str(piston_compose), "up", "-d"],
                    cwd=str(_REPO_ROOT),
                    capture_output=True,
                    text=True,
                    check=False,
                )
                if up_p.returncode != 0:
                    raise RuntimeError(f"Failed to start Piston container: {up_p.stderr.strip()}")
                time.sleep(2.0)
        p_port = subprocess.run(
            [
                "docker",
                "inspect",
                _PISTON_CONTAINER,
                "--format",
                "{{json .HostConfig.PortBindings}}",
            ],
            capture_output=True,
            text=True,
            check=False,
        ).stdout
        if p_port and '"HostIp":"127.0.0.1"' not in p_port:
            raise RuntimeError("Security check failed: piston-api is not bound to 127.0.0.1.")
        p_ok, p_langs, p_missing = _inspect_piston_runtimes(piston_base)
        if not p_ok or p_missing:
            raise RuntimeError(
                f"Piston fallback enabled but unavailable/missing runtimes: {p_missing}"
            )
        piston_status_line = f"Piston Fallback: ENABLED ({', '.join(p_langs)})"
    else:
        print("[4/7] Piston fallback disabled in runner.env (skipping Piston start).")

    # 5. Verify worker authentication & production execution queue access
    print(f"[5/7] Verifying outbound worker authentication against {api_base}...")
    worker = OutboundExecutionWorker(
        api_base_url=api_base,
        worker_id=worker_id,
        worker_token=worker_token,
        judge0_base_url=j0_base,
        judge0_auth_token=j0_token,
        piston_base_url=piston_base if piston_enabled else None,
        piston_fallback_enabled=piston_enabled,
    )
    probe = _run_self_check_with_cold_start_retry(worker)
    hb = probe["heartbeat"]
    hb_ts = datetime.now(UTC).isoformat()
    _write_status_state(
        env_file,
        {
            "worker_id": worker_id,
            "api_base": api_base,
            "last_heartbeat_at": hb_ts,
            "queue_depth": hb.get("queue_depth", 0),
            "primary_provider": f"Judge0 CE ({probe['provider_version']})",
            "piston_fallback_enabled": piston_enabled,
        },
    )
    print(
        f"      READY: Local providers & production queue verified "
        f"(worker_id={worker_id}, queue_depth={hb.get('queue_depth', 0)})."
    )

    if self_check_only:
        _print_banner(
            True,
            [
                "Self-check completed cleanly.",
                f"Local Judge0   : {j0_base} (127.0.0.1 authenticated)",
                piston_status_line,
                f"Production API : {api_base} (heartbeat verified at {hb_ts})",
            ],
        )
        return 0

    # 6. Start outbound worker safely (or confirm already running)
    print("[6/7] Starting outbound local execution worker...")
    stop_signal.unlink(missing_ok=True)
    if pid_file.exists():
        raw_pid = pid_file.read_text(encoding="utf-8").strip()
        if raw_pid.isdigit() and _is_pid_running(int(raw_pid)):
            _print_banner(
                True,
                [
                    f"Worker PID     : {raw_pid} (already running)",
                    f"Local Judge0   : {j0_base} (127.0.0.1 authenticated)",
                    piston_status_line,
                    f"Production API : {api_base} (outbound HTTPS only)",
                ],
            )
            return 0
        pid_file.unlink(missing_ok=True)

    worker_script = _BACKEND_DIR / "worker" / "execution_worker.py"
    with log_file.open("ab") as out_fh, err_file.open("ab") as err_fh:
        creation_flags = _windows_detached_creation_flags()
        proc = subprocess.Popen(
            [sys.executable, str(worker_script), "--env-file", str(env_file)],
            cwd=str(_BACKEND_DIR),
            stdin=subprocess.DEVNULL,
            stdout=out_fh,
            stderr=err_fh,
            creationflags=creation_flags,
            close_fds=True,
        )

    pid_file.write_text(str(proc.pid), encoding="ascii")

    # 7. Verify process stability
    print("[7/7] Confirming worker process stability...")
    time.sleep(2.5)
    if not _is_pid_running(proc.pid):
        pid_file.unlink(missing_ok=True)
        err_tail = err_file.read_text(encoding="utf-8", errors="replace")[-400:]
        raise RuntimeError(f"Worker exited immediately after startup. {err_tail}")

    _write_status_state(
        env_file, {"worker_pid": proc.pid, "worker_started_at": datetime.now(UTC).isoformat()}
    )

    _print_banner(
        True,
        [
            f"Worker PID     : {proc.pid}",
            f"Local Judge0   : {j0_base} (127.0.0.1 authenticated)",
            piston_status_line,
            f"Production API : {api_base} (outbound HTTPS only)",
            f"Logs           : {log_file}",
            "Status command : .\\STATUS_THINKFIRST_CODE_RUNNER.ps1",
            "Stop command   : .\\STOP_THINKFIRST_CODE_RUNNER.ps1",
        ],
    )
    return 0


def stop_runner(env_file: Path) -> int:
    runner_dir = env_file.parent
    pid_file = runner_dir / "worker.pid"
    stop_signal = runner_dir / "stop.signal"

    print("Stopping ThinkFirst Local Execution Worker...")
    if not pid_file.exists():
        stop_signal.unlink(missing_ok=True)
        print("No active worker PID file found. Docker volumes and containers preserved untouched.")
        return 0

    raw_pid = pid_file.read_text(encoding="utf-8").strip()
    if not raw_pid.isdigit():
        pid_file.unlink(missing_ok=True)
        stop_signal.unlink(missing_ok=True)
        return 0

    pid = int(raw_pid)
    if not _is_pid_running(pid):
        pid_file.unlink(missing_ok=True)
        stop_signal.unlink(missing_ok=True)
        print(f"Worker PID {pid} is already stopped.")
        return 0

    stop_signal.write_text("stop\n", encoding="ascii")
    print(
        f"Sent graceful stop signal to worker PID {pid} (waiting up to 20s for in-flight jobs)..."
    )
    for _ in range(20):
        time.sleep(1.0)
        if not _is_pid_running(pid):
            break
    else:
        print(f"Worker did not exit within 20s; terminating worker PID {pid} only...")
        _stop_pid_force(pid)
        time.sleep(1.0)

    pid_file.unlink(missing_ok=True)
    stop_signal.unlink(missing_ok=True)
    _write_status_state(
        env_file, {"worker_pid": None, "worker_stopped_at": datetime.now(UTC).isoformat()}
    )
    print("")
    print("=" * 64)
    print("  THINKFIRST CODE RUNNER STATUS: STOPPED SAFELY")
    print("  All Docker containers and volumes were preserved untouched.")
    print("=" * 64)
    return 0


def restart_runner(env_file: Path) -> int:
    print("Restarting ThinkFirst Local Execution Worker...")
    stop_runner(env_file)
    return start_runner(env_file, self_check_only=False)


def _allows_worker_credentials(api_base: str) -> bool:
    try:
        endpoint = urlsplit(api_base)
        host = endpoint.hostname
        _ = endpoint.port
    except ValueError:
        return False
    if not host or endpoint.username is not None or endpoint.password is not None:
        return False
    return endpoint.scheme == "https" or (endpoint.scheme == "http" and is_loopback_host(host))


def status_runner(env_file: Path, *, probe_production: bool = True) -> int:
    """Display accurate, non-secret status across Docker, Judge0, Piston, Worker & Production."""
    docker_on = _docker_available()
    cfg: dict[str, str] = {}
    if env_file.exists():
        with contextlib.suppress(Exception):
            cfg = _read_env(env_file)

    j0_base = cfg.get("JUDGE0_BASE_URL", "http://127.0.0.1:2359").strip()
    j0_token = cfg.get("JUDGE0_AUTH_TOKEN", "").strip()
    piston_base = cfg.get("PISTON_BASE_URL", "http://127.0.0.1:2000").strip()
    piston_enabled = _is_truthy(cfg.get("PISTON_ENABLED", "false"))
    api_base = cfg.get(
        "THINKFIRST_API_BASE_URL", "https://codementor-ai-backend-6sbr.onrender.com"
    ).strip()
    worker_id = cfg.get("EXECUTION_WORKER_ID", "win-runner").strip()
    worker_token = cfg.get("EXECUTION_WORKER_TOKEN", "").strip()

    j0_container = _container_state("think_first-judge0-server-1") if docker_on else "UNKNOWN"
    j0_healthy, j0_ver = _check_judge0_api(j0_base, j0_token) if docker_on else (False, None)

    piston_container = _container_state(_PISTON_CONTAINER) if docker_on else "UNKNOWN"
    piston_healthy, piston_langs, _ = (
        _inspect_piston_runtimes(piston_base) if docker_on else (False, [], list(SUPPORTED_SLUGS))
    )

    if piston_langs:
        langs_display = " / ".join(piston_langs)
    elif j0_healthy:
        langs_display = "Python / JavaScript / C / C++ / Java (Judge0 CE)"
    else:
        langs_display = "UNAVAILABLE"

    pid_file = env_file.parent / "worker.pid"
    worker_running = False
    active_pid: int | None = None
    if pid_file.exists():
        raw_pid = pid_file.read_text(encoding="utf-8").strip()
        if raw_pid.isdigit() and _is_pid_running(int(raw_pid)):
            worker_running = True
            active_pid = int(raw_pid)

    state = _read_status_state(env_file)
    last_hb = str(state.get("last_heartbeat_at") or "NEVER")
    prod_connected = False
    queue_available = False
    cloud_readiness_state = "UNKNOWN (probe skipped)" if not probe_production else "UNAVAILABLE"
    cloud_quota_display = "UNKNOWN"
    pc_independent = False
    prod_api_reachable = False

    if probe_production and _allows_worker_credentials(api_base):
        try:
            with httpx.Client(timeout=20.0, follow_redirects=False) as client:
                ready = client.get(f"{api_base.rstrip('/')}/health/ready")
                if ready.status_code == 200 and ready.json().get("database") == "ok":
                    prod_api_reachable = True
                    if worker_running and worker_token:
                        hb = client.post(
                            f"{api_base.rstrip('/')}/api/v1/internal/execution-worker/heartbeat",
                            headers={
                                "Accept": "application/json",
                                "Content-Type": "application/json",
                                "X-Worker-Id": worker_id,
                                "X-Worker-Token": worker_token,
                            },
                            json={
                                "display_name": f"Windows Judge0 Runner ({worker_id})",
                                "judge0_version": j0_ver or "1.13.1",
                                "supported_languages": SUPPORTED_SLUGS,
                                "active_job_count": 0,
                            },
                        )
                        if hb.status_code == 200:
                            prod_connected = True
                            queue_available = True
                            last_hb = datetime.now(UTC).isoformat()
                            hb_data = hb.json()
                            norm_api = api_base.rstrip("/")
                            if isinstance(hb_data.get("cloud_readiness_state"), str):
                                cloud_readiness_state = hb_data["cloud_readiness_state"].upper()
                            pc_independent = bool(hb_data.get("pc_independent", False))
                            rem_q = hb_data.get("cloud_quota_remaining")
                            lim_q = hb_data.get("cloud_monthly_limit")
                            if isinstance(rem_q, int):
                                cloud_quota_display = (
                                    f"{rem_q:,} / {lim_q:,} remaining"
                                    if isinstance(lim_q, int)
                                    else f"{rem_q:,} remaining"
                                )
                            updates: dict[str, Any] = {
                                "worker_id": worker_id,
                                "api_base": norm_api,
                                "last_heartbeat_at": last_hb,
                                "queue_depth": hb_data.get("queue_depth", 0),
                                "cloud_readiness_state": cloud_readiness_state,
                                "pc_independent": pc_independent,
                            }
                            remote_last_run = hb_data.get("last_completed_job_at")
                            if isinstance(remote_last_run, str) and remote_last_run.strip():
                                verified_ts = remote_last_run.strip()
                                updates["last_verified_execution_at"] = verified_ts
                                updates["last_verified_worker_id"] = worker_id
                                updates["last_verified_api_base"] = norm_api
                                state["last_verified_execution_at"] = verified_ts
                                state["last_verified_worker_id"] = worker_id
                                state["last_verified_api_base"] = norm_api
                            elif (
                                state.get("last_verified_worker_id") != worker_id
                                or state.get("last_verified_api_base") != norm_api
                            ):
                                updates["last_verified_execution_at"] = None
                                updates["last_verified_worker_id"] = None
                                updates["last_verified_api_base"] = None
                                state["last_verified_execution_at"] = None
                                state["last_verified_worker_id"] = None
                                state["last_verified_api_base"] = None
                            _write_status_state(env_file, updates)
                    elif worker_token:
                        # Worker is stopped; read-only live cloud availability probe
                        # without marking local worker online.
                        st_resp = client.get(
                            f"{api_base.rstrip('/')}/api/v1/internal/execution-worker/status",
                            headers={
                                "Accept": "application/json",
                                "X-Worker-Id": worker_id,
                                "X-Worker-Token": worker_token,
                            },
                        )
                        if st_resp.status_code == 200:
                            st_data = st_resp.json()
                            if isinstance(st_data.get("cloud_readiness_state"), str):
                                cloud_readiness_state = st_data["cloud_readiness_state"].upper()
                            pc_independent = bool(st_data.get("pc_independent", False))
                            rem_q = st_data.get("cloud_quota_remaining")
                            lim_q = st_data.get("cloud_monthly_limit")
                            if isinstance(rem_q, int):
                                cloud_quota_display = (
                                    f"{rem_q:,} / {lim_q:,} remaining"
                                    if isinstance(lim_q, int)
                                    else f"{rem_q:,} remaining"
                                )
                        else:
                            # Keep cached values strictly historical; never report live
                            # pc_independent=True unless the current status probe succeeded.
                            cached_cloud = state.get("cloud_readiness_state")
                            if isinstance(cached_cloud, str) and cached_cloud:
                                cloud_readiness_state = f"{cached_cloud} (cached, unverified)"
                            pc_independent = False
                        queue_available = False
        except Exception:
            prod_connected = False

    norm_api = api_base.rstrip("/")
    identity_matches = (
        state.get("last_verified_worker_id") == worker_id
        and state.get("last_verified_api_base") == norm_api
    )
    prod_exec_verified_at = state.get("last_verified_execution_at") if identity_matches else None
    if prod_connected and (j0_healthy or (piston_enabled and piston_healthy)):
        prod_exec_label = (
            f"VERIFIED (last live run: {prod_exec_verified_at})"
            if prod_exec_verified_at
            else "NOT VERIFIED (connected; run a live code check to verify end-to-end execution)"
        )
    elif pc_independent and prod_api_reachable:
        prod_exec_label = "CLOUD READY (OnlineCompiler.io primary; local backup offline)"
    else:
        prod_exec_label = "UNAVAILABLE"

    primary_provider_label = (
        "OnlineCompiler.io Cloud (PC-independent)"
        if pc_independent
        else (f"Judge0 CE ({j0_base})" if j0_healthy else "UNAVAILABLE")
    )
    fallback_provider_label = (
        f"Local Judge0 CE ({j0_base})"
        if (pc_independent and j0_healthy and worker_running)
        else (
            f"Piston ({piston_base})"
            if piston_enabled and piston_healthy and worker_running
            else "NONE ONLINE"
        )
    )

    bar = "=" * 70
    print("")
    print(bar)
    print("  THINKFIRST CODE EXECUTION CONTROL STATUS")
    print(bar)
    print(f"  OnlineCompiler Cloud       : {cloud_readiness_state}")
    print(f"  Cloud Free Quota Remaining : {cloud_quota_display}")
    pc_indep_label = "YES" if pc_independent else "NO (local worker required)"
    print(f"  PC-Independent Cloud Ready : {pc_indep_label}")
    print(f"  Docker Desktop             : {'ON' if docker_on else 'OFF'}")
    print(f"  Judge0 Container           : {j0_container}")
    print(
        f"  Judge0 API                 : "
        f"{f'HEALTHY (v{j0_ver}, {j0_base})' if j0_healthy else 'UNAVAILABLE'}"
    )
    print(f"  Piston Container           : {piston_container}")
    print(
        f"  Piston API                 : "
        f"{f'HEALTHY ({piston_base})' if piston_healthy else 'UNAVAILABLE'}"
    )
    print(f"  Installed Languages        : {langs_display}")
    print(
        f"  External Worker            : "
        f"{f'RUNNING (PID {active_pid}, id={worker_id})' if worker_running else 'STOPPED'}"
    )
    print(f"  Production Connection      : {'CONNECTED' if prod_connected else 'DISCONNECTED'}")
    print(f"  Last Successful Heartbeat  : {last_hb}")
    print(f"  Execution Queue            : {'AVAILABLE' if queue_available else 'UNAVAILABLE'}")
    print(f"  Primary Execution Provider : {primary_provider_label}")
    print(f"  Eligible Fallback Provider : {fallback_provider_label}")
    print(f"  Piston Fallback            : {'ENABLED' if piston_enabled else 'DISABLED'}")
    print(f"  Production Execution       : {prod_exec_label}")
    print(bar)
    local_ok = docker_on and j0_healthy and worker_running and prod_connected
    return 0 if (local_ok or (pc_independent and prod_api_reachable)) else 1


def main() -> int:
    parser = argparse.ArgumentParser(description="ThinkFirst Local Code Runner Controller")
    parser.add_argument("action", choices=["start", "stop", "restart", "status", "self-check"])
    parser.add_argument("--env-file", type=Path, default=_default_env_path())
    parser.add_argument(
        "--no-prod-probe",
        action="store_true",
        help="Skip live HTTPS check during status command",
    )
    args = parser.parse_args()
    try:
        if args.action == "start":
            return start_runner(args.env_file, self_check_only=False)
        if args.action == "self-check":
            return start_runner(args.env_file, self_check_only=True)
        if args.action == "restart":
            return restart_runner(args.env_file)
        if args.action == "status":
            return status_runner(args.env_file, probe_production=not args.no_prod_probe)
        return stop_runner(args.env_file)
    except Exception as exc:
        _print_banner(False, [str(exc)])
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
