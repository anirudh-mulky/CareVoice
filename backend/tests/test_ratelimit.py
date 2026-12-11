"""The rate limiter keys on the caller's real address, not on a header the caller can forge."""

from types import SimpleNamespace

import pytest
from fastapi import Request

from app.core import ratelimit
from app.core.errors import AppError


def request(forwarded: str, hops: int = 1, peer: str = "10.0.0.2") -> Request:
    app = SimpleNamespace(state=SimpleNamespace(settings=SimpleNamespace(trusted_proxy_hops=hops)))
    scope = {
        "type": "http",
        "app": app,
        "headers": [(b"x-forwarded-for", forwarded.encode())] if forwarded else [],
        "client": (peer, 1234),
    }
    return Request(scope)


def test_a_changing_forged_address_does_not_dodge_the_limit() -> None:
    ratelimit.reset()
    # The caller forges a new first address every time; the proxy appends the real one.
    for i in range(20):
        ratelimit.limit(request(f"1.2.3.{i}, 203.0.113.7"), "voice", 20, 60)
    with pytest.raises(AppError) as error:
        ratelimit.limit(request("1.2.3.99, 203.0.113.7"), "voice", 20, 60)
    assert error.value.status == 429


def test_the_address_is_taken_from_the_right_end() -> None:
    assert ratelimit.client_ip(request("1.2.3.4, 203.0.113.7")) == "203.0.113.7"
    # Two proxies: the caller is two places from the right.
    assert ratelimit.client_ip(request("1.2.3.4, 203.0.113.7, 10.0.0.9", hops=2)) == "203.0.113.7"


def test_without_the_header_or_trusted_proxies_the_direct_peer_is_used() -> None:
    assert ratelimit.client_ip(request("")) == "10.0.0.2"
    assert ratelimit.client_ip(request("1.2.3.4", hops=0)) == "10.0.0.2"
    assert ratelimit.client_ip(request("1.2.3.4", hops=3)) == "10.0.0.2"  # too few entries
