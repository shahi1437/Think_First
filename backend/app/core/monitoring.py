"""Optional error reporting to Sentry. It stays off until SENTRY_DSN is set."""

import re
from typing import Any

import sentry_sdk

from app.core.config import Settings

_EMAIL = re.compile(r"[^\s@()'\"]+@[^\s@()'\"]+")


def strip_private_data(event: Any, _hint: Any) -> Any:
    """Keep the stack trace and drop everything that could identify or expose a learner."""
    event.pop("user", None)
    event.pop("breadcrumbs", None)
    request = event.get("request")
    if request:
        event["request"] = {
            key: request[key] for key in ("method", "url") if request.get(key) is not None
        }
    # Database errors repeat the row that failed after the first line.
    for item in (event.get("exception") or {}).get("values") or []:
        first_line = str(item.get("value") or "").split("\n", 1)[0]
        item["value"] = _EMAIL.sub("[email]", first_line)[:300]
    return event


def init_error_reporting(settings: Settings, **overrides: Any) -> bool:
    """Start Sentry when a DSN is configured. Returns whether it was started."""
    dsn = settings.sentry_dsn.get_secret_value().strip() if settings.sentry_dsn else ""
    if not dsn or (settings.app_env == "test" and not overrides):
        return False
    sentry_sdk.init(
        dsn=dsn,
        environment=settings.app_env,
        # Local variables can hold learner code, passwords and hidden tests.
        include_local_variables=False,
        max_request_body_size="never",
        max_breadcrumbs=0,
        traces_sample_rate=0.0,
        before_send=strip_private_data,
        **overrides,
    )
    return True
