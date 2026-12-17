#!/usr/bin/env python3
"""Stage 5 Local-Only Encrypted Backup Restore Verification Script.

Decrypts an AES-256-CBC OpenSSL-encrypted PostgreSQL custom dump into a fresh
disposable local database (`127.0.0.1` / `localhost` ONLY) and verifies table-by-table
row-count parity against a source local DB or manifest.

NEVER points at a remote or production database.
"""

from __future__ import annotations

import argparse
import os
import subprocess
import tempfile
from pathlib import Path
from urllib.parse import urlparse

ALLOWED_HOSTS = {"127.0.0.1", "localhost", "::1"}


def _assert_localhost_db(dsn: str) -> None:
    parsed = urlparse(dsn)
    host = (parsed.hostname or "").lower()
    if host not in ALLOWED_HOSTS:
        raise SystemExit(
            f"REFUSED: verify_encrypted_backup_restore.py only allows localhost DBs, got {host!r}"
        )


def _fetch_table_counts(dsn: str) -> dict[str, int]:
    sql = """
    SELECT tablename, (xpath('/row/cnt/text()',
        query_to_xml(format('SELECT count(*) AS cnt FROM public.%I', tablename), false, true, '')
    ))[1]::text::int AS row_count
    FROM pg_tables
    WHERE schemaname = 'public'
    ORDER BY tablename;
    """
    proc = subprocess.run(
        ["psql", dsn, "-t", "-A", "-F", "=", "-c", sql],
        capture_output=True,
        text=True,
        check=True,
    )
    counts: dict[str, int] = {}
    for line in proc.stdout.splitlines():
        if "=" in line:
            k, v = line.split("=", 1)
            counts[k.strip()] = int(v.strip())
    return counts


def main() -> int:
    parser = argparse.ArgumentParser(description="Verify encrypted pg_dump restore into empty local DB")
    parser.add_argument("--encrypted-dump", type=Path, required=True)
    parser.add_argument("--target-dsn", required=True, help="Empty disposable local Postgres DSN")
    parser.add_argument("--source-dsn", default=None, help="Optional local source DB DSN for row parity")
    parser.add_argument("--passphrase-env", default="BACKUP_ENCRYPTION_PASSPHRASE")
    args = parser.parse_args()

    _assert_localhost_db(args.target_dsn)
    if args.source_dsn:
        _assert_localhost_db(args.source_dsn)

    passphrase = os.environ.get(args.passphrase_env, "")
    if not passphrase:
        raise SystemExit(f"Missing passphrase in environment variable {args.passphrase_env}")

    with tempfile.TemporaryDirectory(prefix="tf_restore_verify_") as tmpdir:
        decrypted = Path(tmpdir) / "restored.dump"
        subprocess.run(
            [
                "openssl",
                "enc",
                "-d",
                "-aes-256-cbc",
                "-pbkdf2",
                "-in",
                str(args.encrypted_dump),
                "-out",
                str(decrypted),
                "-pass",
                f"env:{args.passphrase_env}",
            ],
            check=True,
        )
        subprocess.run(
            ["pg_restore", "--no-owner", "--no-privileges", "-d", args.target_dsn, str(decrypted)],
            check=True,
        )

    restored_counts = _fetch_table_counts(args.target_dsn)
    print(f"Restored {len(restored_counts)} public tables successfully.")

    if args.source_dsn:
        source_counts = _fetch_table_counts(args.source_dsn)
        mismatches = {
            k: (source_counts.get(k), restored_counts.get(k))
            for k in sorted(set(source_counts) | set(restored_counts))
            if source_counts.get(k) != restored_counts.get(k)
        }
        if mismatches:
            print("ROW COUNT MISMATCHES:", mismatches)
            return 1
        print("PASS: Exact table-by-table row count parity verified!")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
