"""Print a fresh web push key pair, ready to paste into the host's variables:

    python -m app.gen_vapid

VAPID_PUBLIC_KEY is what the browser subscribes with; VAPID_PRIVATE_KEY signs each push and
stays only in the host's variables. Generate once per deploy; a new pair makes every phone
turn reminders on again.
"""

import base64

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec


def _b64url(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def generate() -> tuple[str, str]:
    """(public, private), both URL-safe base64 as pywebpush and PushManager expect."""
    key = ec.generate_private_key(ec.SECP256R1())
    private = key.private_numbers().private_value.to_bytes(32, "big")
    public = key.public_key().public_bytes(
        serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
    )
    return _b64url(public), _b64url(private)


def main() -> int:
    public, private = generate()
    print(f"VAPID_PUBLIC_KEY={public}")
    print(f"VAPID_PRIVATE_KEY={private}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
