"""Generate a fresh P-256 ECDSA VAPID keypair for free Web Push notifications.

Usage:
    python scripts/generate_vapid_keys.py

Never commit generated private keys into the repository. Paste the output into
your production backend environment variables (Render / Fly / VPS) and
NEXT_PUBLIC_VAPID_PUBLIC_KEY in Vercel.
"""

from __future__ import annotations

import base64

from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat


def generate_vapid_keypair() -> tuple[str, str]:
    """Return (public_key_b64url, private_key_b64url) in RFC 8292 format."""
    private_key = ec.generate_private_key(ec.SECP256R1())
    private_num = private_key.private_numbers().private_value
    private_bytes = private_num.to_bytes(32, byteorder="big")
    public_bytes = private_key.public_key().public_bytes(
        encoding=Encoding.X962,
        format=PublicFormat.UncompressedPoint,
    )
    pub_b64 = base64.urlsafe_b64encode(public_bytes).rstrip(b"=").decode("ascii")
    priv_b64 = base64.urlsafe_b64encode(private_bytes).rstrip(b"=").decode("ascii")
    return pub_b64, priv_b64


def main() -> None:
    pub, priv = generate_vapid_keypair()
    print("# Add these to your deployment secrets (NEVER commit them):")
    print(f"VAPID_PUBLIC_KEY={pub}")
    print(f"VAPID_PRIVATE_KEY={priv}")
    print("VAPID_SUBJECT=https://think-first-pi.vercel.app")
    print(f"NEXT_PUBLIC_VAPID_PUBLIC_KEY={pub}")


if __name__ == "__main__":
    main()
