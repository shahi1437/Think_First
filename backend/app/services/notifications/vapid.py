"""Web Push keys, worked out from the one secret that the owner sets."""

from __future__ import annotations

import base64
import binascii
import hashlib
from functools import lru_cache

from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

from app.core.config import Settings

_P256_ORDER = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551
_MIN_SECRET_LENGTH = 32


def _b64url(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _private_bytes(secret: str) -> bytes | None:
    """Accept a real VAPID key, or any long random text such as Render's generated values."""
    try:
        text = secret.replace("+", "-").replace("/", "_").rstrip("=")
        raw = base64.b64decode(text + "=" * (-len(text) % 4), altchars=b"-_", validate=True)
    except (binascii.Error, ValueError):
        raw = b""
    if len(raw) != 32:
        if len(secret) < _MIN_SECRET_LENGTH:
            return None
        raw = hashlib.sha256(b"thinkfirst-vapid:" + secret.encode()).digest()
    number = int.from_bytes(raw, "big")
    if not 1 <= number < _P256_ORDER:
        number = number % (_P256_ORDER - 1) + 1
    return number.to_bytes(32, "big")


@lru_cache(maxsize=4)
def _key_pair(secret: str) -> tuple[str, str] | None:
    raw = _private_bytes(secret)
    if raw is None:
        return None
    key = ec.derive_private_key(int.from_bytes(raw, "big"), ec.SECP256R1())
    public = key.public_key().public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
    return _b64url(public), _b64url(raw)


def vapid_key_pair(settings: Settings) -> tuple[str, str] | None:
    """Return (public key, private key), or None while Web Push is not set up.

    The public key always comes from the private one, so the two can never disagree.
    """
    secret = (
        settings.vapid_private_key.get_secret_value().strip() if settings.vapid_private_key else ""
    )
    return _key_pair(secret) if secret else None
