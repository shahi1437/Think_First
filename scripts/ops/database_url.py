"""Print DATABASE_URL in the form that pg_dump and the Supabase CLI accept.

The backend uses `postgresql+asyncpg://` and may use the transaction pooler (port 6543),
which pg_dump cannot use. The value is read from BACKUP_DATABASE_URL and never logged here.
"""

import os
import sys
from urllib.parse import urlsplit, urlunsplit


def normalize(raw: str) -> str:
    parts = urlsplit(raw.strip().strip("\"'"))
    if parts.scheme.split("+")[0] not in ("postgresql", "postgres") or not parts.hostname:
        raise ValueError("BACKUP_DATABASE_URL is not a PostgreSQL address.")
    netloc = parts.netloc
    if parts.hostname.endswith(".pooler.supabase.com") and netloc.endswith(":6543"):
        netloc = netloc.removesuffix("6543") + "5432"
    return urlunsplit(("postgresql", netloc, parts.path or "/postgres", "sslmode=require", ""))


if __name__ == "__main__":
    try:
        print(normalize(os.environ.get("BACKUP_DATABASE_URL", "")))
    except ValueError as error:
        sys.exit(str(error))
