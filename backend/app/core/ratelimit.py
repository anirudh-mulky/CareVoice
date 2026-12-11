"""A small in-memory rate limiter (one process, one container: enough for a pilot).

limit(request, "voice", 20, 60) allows 20 calls a minute per client and key, then 429.
Keyed by the client's address plus an optional extra key (a link token or a staff id).
"""

import time
from collections import defaultdict, deque

from fastapi import Request

from app.core.errors import AppError

_hits: dict[str, deque[float]] = defaultdict(deque)
_MAX_KEYS = 50_000


def client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def limit(request: Request, bucket: str, max_calls: int, per_seconds: int, extra: str = "") -> None:
    if max_calls <= 0:
        return
    now = time.monotonic()
    key = f"{bucket}:{client_ip(request)}:{extra}"
    if len(_hits) > _MAX_KEYS:
        _hits.clear()  # crude, but keeps memory bounded under abuse
    window = _hits[key]
    while window and now - window[0] > per_seconds:
        window.popleft()
    if len(window) >= max_calls:
        raise AppError(429, "too_many_requests", "Too many tries. Please wait a minute.")
    window.append(now)


def reset() -> None:
    """Tests only."""
    _hits.clear()
