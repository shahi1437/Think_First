"""Consent-gated, privacy-preserving real student debugging dataset exporter.

Security & Privacy Invariants:
- STRICT OPT-IN ONLY: exports records ONLY for students whose MOST RECENT
  `learning_events` row with `event_type = 'ml_data_consent_updated'` has
  `metadata->>'consent_granted' = 'true'`. If a student later revokes consent,
  all of their rows are immediately excluded.
- NEVER exports hidden test cases (`execution_results.is_hidden = false` only).
- NEVER exports emails, full names, or raw `student_id` UUIDs (replaces user IDs
  with an irreversible salted SHA-256 pseudonym and redacts emails/URLs in code).
- STRICT SEPARATION: writes ONLY to `ml/datasets/real_student_consented.csv` with
  `data_origin = 'real_student_consented'` and `review_status = 'pending_human_label'`
  so unverified real student predictions are never silently mixed into synthetic data
  or treated as ground-truth labels before human review.
"""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
import os
import re
import sys
from pathlib import Path
from typing import Any

import pandas as pd
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from ml.preprocessing.features import ERROR_TAXONOMY, extract_exception_name

_PEM_PRIVATE_KEY_RE = re.compile(
    r"-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----",
    re.IGNORECASE,
)
_EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
# Recognizes IPv4, domain, and bracketed IPv6 URLs including semicolon-delimited
# path/query parameters while stopping at surrounding quotes/brackets/whitespace.
_URL_RE = re.compile(
    r"https?://(?:\[[0-9A-Fa-f:.]+\]|[^\s'\"`<>()\[\]{},;]+)(?::\d+)?(?:[/?#;][^\s'\"`<>()\[\]{},]*)?"
)
_BEARER_RE = re.compile(r"\bBearer\s+[A-Za-z0-9._\-~+/]+=*", re.IGNORECASE)
_TOKEN_PREFIX_RE = re.compile(
    r"\b(?:sk-[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|"
    r"github_pat_[A-Za-z0-9_]{20,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})\b"
)
# Matches triple-quoted literals BEFORE single/double-quoted literals (CR-12), accepts
# optional Python string prefixes (r/b/u/f), consumes escaped delimiters as content (CR3-02),
# and keeps escape/ordinary branches disjoint to avoid catastrophic backtracking (ReDoS).
_SECRET_ASSIGN_RE = re.compile(
    r"(?i)(([\"']?)\b(?:api[_-]?key|access[_-]?token|auth[_-]?token|secret[_-]?key|password|passwd|client[_-]?secret|private[_-]?key)\b\2\s*[:=]\s*)"
    r"(?:(?:[rRbBuUfF]{1,2})?\"\"\"((?:[^\"\\]|\\[\s\S]|\"(?!\"\"))*)(?:\"\"\"|\\?$)|"
    r"(?:[rRbBuUfF]{1,2})?'''((?:[^'\\]|\\[\s\S]|'(?!''))*)(?:'''|\\?$)|"
    r"(?:[rRbBuUfF]{1,2})?\"((?:[^\"\\]|\\.)*)\"|"
    r"(?:[rRbBuUfF]{1,2})?'((?:[^'\\]|\\.)*)'|"
    r"([^\s'\"`<>()\[\]{},;]{4,}))"
)


def _redact_secret_assign(match: re.Match[str]) -> str:
    prefix = match.group(1)
    if match.group(3) is not None:
        return f'{prefix}"""<redacted-secret>"""'
    if match.group(4) is not None:
        return f"{prefix}'''<redacted-secret>'''"
    if match.group(5) is not None:
        return f'{prefix}"<redacted-secret>"'
    if match.group(6) is not None:
        return f"{prefix}'<redacted-secret>'"
    return f"{prefix}<redacted-secret>"


CONSENT_EVENT_TYPE = "ml_data_consent_updated"
DEFAULT_OUTPUT_PATH = (
    Path(__file__).resolve().parents[1] / "datasets" / "real_student_consented.csv"
)

_EXPORT_COLUMNS = [
    "sample_id",
    "program_family",
    "topic",
    "mutation",
    "label",
    "source_code",
    "verdict",
    "exception_name",
    "stderr",
    "compile_output",
    "stdout_actual",
    "stdout_expected",
    "passed_tests",
    "total_tests",
    "data_origin",
    "license",
    "review_status",
    "student_pseudonym",
    "language_slug",
    "ml_confidence",
]


def _redact_url_match(match: re.Match[str]) -> str:
    raw = match.group(0)
    trailing = ""
    while raw and raw[-1] in ";.:,":
        trailing = raw[-1] + trailing
        raw = raw[:-1]
    return f"<redacted-url>{trailing}"


def sanitize_source_code(source_code: str) -> str:
    """Redact potential PII (emails, URLs incl. IPv6/semicolon params) and credentials."""
    cleaned = _PEM_PRIVATE_KEY_RE.sub("<redacted-private-key>", source_code)
    cleaned = _URL_RE.sub(_redact_url_match, cleaned)
    cleaned = _EMAIL_RE.sub("<redacted-email>", cleaned)
    cleaned = _BEARER_RE.sub("Bearer <redacted-secret>", cleaned)
    cleaned = _SECRET_ASSIGN_RE.sub(_redact_secret_assign, cleaned)
    cleaned = _TOKEN_PREFIX_RE.sub("<redacted-secret>", cleaned)
    return cleaned


def pseudonymize_student_id(student_id: str, salt: str) -> str:
    """Create a deterministic, non-reversible pseudonym for grouping without PII."""
    digest = hashlib.sha256(f"{salt}:{student_id}".encode()).hexdigest()
    return f"stu_{digest[:16]}"


def normalize_async_db_url_and_connect_args(raw_url: str) -> tuple[str, dict[str, Any]]:
    """Normalize PostgreSQL URLs for asyncpg + Supabase PgBouncer/SSL parameters (CR-13)."""
    from sqlalchemy.engine import make_url

    url = make_url(raw_url.strip())
    if url.drivername in {"postgres", "postgresql"}:
        url = url.set(drivername="postgresql+asyncpg")
    query = dict(url.query)
    connect_args: dict[str, Any] = {}
    raw_sslmode = str(query.pop("sslmode", "")).strip().lower()
    raw_pgbouncer = str(query.pop("pgbouncer", "")).strip().lower()
    host = (url.host or "").lower()
    is_supabase_pooler = host.endswith(".pooler.supabase.com")
    is_supabase_cloud = host.endswith(".supabase.co") or is_supabase_pooler
    if raw_sslmode in {"require", "verify-ca", "verify-full"}:
        connect_args["ssl"] = raw_sslmode
    elif is_supabase_cloud and raw_sslmode != "disable":
        connect_args["ssl"] = "require"
    if url.port == 6543 or raw_pgbouncer == "true" or is_supabase_pooler:
        connect_args["statement_cache_size"] = 0
    return url.set(query=query).render_as_string(hide_password=False), connect_args


def normalize_async_db_url(raw_url: str) -> str:
    normalized, _ = normalize_async_db_url_and_connect_args(raw_url)
    return normalized


def allowed_consent_scopes_for_language(language_slug: str) -> tuple[str, ...]:
    """Return consent scopes authorizing export for `language_slug` (CR-13)."""
    lang = language_slug.strip().lower()
    if lang == "python":
        return (
            "anonymized_python_debugging_events",
            "anonymized_multilang_debugging_events",
            "anonymized_all_debugging_events",
        )
    return (
        f"anonymized_{lang}_debugging_events",
        "anonymized_multilang_debugging_events",
        "anonymized_all_debugging_events",
    )


async def export_consented_student_events(
    *,
    database_url: str,
    output_csv: Path,
    pseudonym_salt: str,
    language_slug: str = "python",
    limit: int = 5000,
) -> dict[str, Any]:
    """Query PostgreSQL for opt-in consented failing submissions and write anonymized CSV."""
    normalized_url, connect_args = normalize_async_db_url_and_connect_args(database_url)
    engine = create_async_engine(normalized_url, connect_args=connect_args, future=True)
    allowed_scopes = list(allowed_consent_scopes_for_language(language_slug))

    sql = text(
        """
        WITH latest_consent AS (
            SELECT DISTINCT ON (student_id)
                student_id,
                COALESCE((metadata->>'consent_granted')::boolean, false) AS consent_granted,
                COALESCE(metadata->>'scope', 'anonymized_python_debugging_events') AS consent_scope,
                created_at AS consent_updated_at
            FROM public.learning_events
            WHERE event_type = :consent_event_type
            ORDER BY student_id, created_at DESC, id DESC
        ),
        first_public_fail AS (
            SELECT DISTINCT ON (er.submission_id)
                er.submission_id,
                er.stderr,
                er.compile_output,
                er.stdout AS stdout_actual,
                tc.expected_output AS stdout_expected
            FROM public.execution_results er
            LEFT JOIN public.test_cases tc ON tc.id = er.test_case_id
            WHERE er.is_hidden = false
              AND er.verdict <> 'accepted'
            ORDER BY er.submission_id, er.created_at ASC
        ),
        latest_diag AS (
            SELECT DISTINCT ON (ed.submission_id)
                ed.submission_id,
                ed.predicted_error_code,
                ed.confidence
            FROM public.error_diagnoses ed
            ORDER BY ed.submission_id, ed.created_at DESC
        )
        SELECT
            s.id::text AS submission_id,
            s.student_id::text AS student_id,
            COALESCE(p.slug, 'unknown_problem') AS problem_slug,
            COALESCE(pv.topics[1], 'general') AS topic,
            s.language_slug,
            s.source_code,
            s.verdict,
            s.passed_tests,
            s.total_tests,
            COALESCE(f.stderr, '') AS stderr,
            COALESCE(f.compile_output, '') AS compile_output,
            COALESCE(f.stdout_actual, '') AS stdout_actual,
            COALESCE(f.stdout_expected, '') AS stdout_expected,
            COALESCE(d.predicted_error_code, 'logic_error') AS proposed_label,
            COALESCE(d.confidence, 0.0) AS ml_confidence
        FROM public.submissions s
        INNER JOIN latest_consent lc
            ON lc.student_id = s.student_id
           AND lc.consent_granted = true
           AND lc.consent_scope = ANY(:allowed_scopes)
        LEFT JOIN public.problems p ON p.id = s.problem_id
        LEFT JOIN public.problem_versions pv ON pv.id = s.problem_version_id
        LEFT JOIN first_public_fail f ON f.submission_id = s.id
        LEFT JOIN latest_diag d ON d.submission_id = s.id
        WHERE s.status = 'completed'
          AND s.verdict IN ('compilation_error', 'runtime_error', 'wrong_answer')
          AND s.language_slug = :language_slug
        ORDER BY s.created_at DESC
        LIMIT :row_limit
        """
    )

    try:
        async with engine.connect() as conn:
            result = await conn.execute(
                sql,
                {
                    "consent_event_type": CONSENT_EVENT_TYPE,
                    "allowed_scopes": allowed_scopes,
                    "language_slug": language_slug,
                    "row_limit": limit,
                },
            )
            fetched = result.mappings().all()
    finally:
        await engine.dispose()

    rows: list[dict[str, Any]] = []
    for item in fetched:
        proposed = str(item["proposed_label"])
        if proposed not in ERROR_TAXONOMY:
            proposed = "logic_error"
        stderr_str = sanitize_source_code(str(item["stderr"] or ""))
        compile_str = sanitize_source_code(str(item["compile_output"] or ""))
        stdout_act = sanitize_source_code(str(item["stdout_actual"] or ""))
        stdout_exp = sanitize_source_code(str(item["stdout_expected"] or ""))
        rows.append(
            {
                "sample_id": f"stu_sub_{str(item['submission_id'])[:12]}",
                "program_family": f"problem_{item['problem_slug']}",
                "topic": str(item["topic"]),
                "mutation": "real_student_submission",
                "label": proposed,
                "source_code": sanitize_source_code(str(item["source_code"] or "")),
                "verdict": str(item["verdict"]),
                "exception_name": extract_exception_name(stderr_str, compile_str),
                "stderr": stderr_str[:800],
                "compile_output": compile_str[:800],
                "stdout_actual": stdout_act[:400],
                "stdout_expected": stdout_exp[:400],
                "passed_tests": int(item["passed_tests"] or 0),
                "total_tests": int(item["total_tests"] or 1),
                "data_origin": "real_student_consented",
                "license": "ThinkFirst-Consented-Student-Data-v1",
                "review_status": "pending_human_label",
                "student_pseudonym": pseudonymize_student_id(
                    str(item["student_id"]), pseudonym_salt
                ),
                "language_slug": str(item["language_slug"]),
                "ml_confidence": round(float(item["ml_confidence"] or 0.0), 4),
            }
        )

    output_csv.parent.mkdir(parents=True, exist_ok=True)
    df = pd.DataFrame(rows, columns=_EXPORT_COLUMNS)
    df.to_csv(output_csv, index=False)

    summary = {
        "exported_rows": len(df),
        "language_slug": language_slug,
        "output_csv": str(output_csv),
        "data_origin": "real_student_consented",
        "review_status": "pending_human_label",
        "note": (
            "Exported rows require human verification via ml.tools.validate_and_label "
            "before inclusion in supervised training."
        ),
    }
    meta_path = output_csv.with_name(f"{output_csv.stem}_metadata.json")
    meta_path.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    return summary


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Export anonymized, opt-in consented student debugging events for ML review."
    )
    parser.add_argument(
        "--database-url",
        default=os.environ.get("DATABASE_URL", ""),
        help="PostgreSQL connection URL (defaults to DATABASE_URL env var).",
    )
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT_PATH)
    parser.add_argument("--language", default="python")
    parser.add_argument("--limit", type=int, default=5000)
    parser.add_argument(
        "--salt",
        default=os.environ.get("ML_EXPORT_PSEUDONYM_SALT", ""),
        help="High-entropy salt (>=16 chars) for SHA-256 student pseudonymization.",
    )
    parser.add_argument(
        "--allow-dev-salt",
        action="store_true",
        help="Explicitly allow a local development salt when ML_EXPORT_PSEUDONYM_SALT is unset.",
    )
    args = parser.parse_args(argv)
    if not args.database_url:
        print(
            "Error: --database-url or DATABASE_URL environment variable is required.",
            file=sys.stderr,
        )
        return 1
    salt = (args.salt or "").strip()
    if not salt:
        if args.allow_dev_salt:
            salt = "thinkfirst-local-dev-salt"
        else:
            print(
                "Error: --salt or ML_EXPORT_PSEUDONYM_SALT (>=16 chars) is required "
                "(or pass --allow-dev-salt for local dev only).",
                file=sys.stderr,
            )
            return 1
    if len(salt) < 16 and not args.allow_dev_salt:
        print(
            "Error: pseudonym salt must be at least 16 characters.",
            file=sys.stderr,
        )
        return 1

    summary = asyncio.run(
        export_consented_student_events(
            database_url=args.database_url,
            output_csv=args.output,
            pseudonym_salt=salt,
            language_slug=args.language,
            limit=args.limit,
        )
    )
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
