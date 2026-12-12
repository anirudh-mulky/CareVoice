"""Web push: a phone that turned on reminders gets them, through the normal channels."""

import asyncio
import uuid
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.channels.base import DeliveryState, OutboundMessage, RecipientType
from app.channels.webpush import WebPushChannel
from app.core import models as m
from app.core import ratelimit
from app.main import create_app
from tests.support import CONSENT, make_settings

RAMESH = "Ramesh, 68, cataract right eye, standard template, language Kannada."
PHONE = {
    "endpoint": "https://push.example.org/send/phone-1",
    "keys": {"p256dh": "BPfake-public-key-of-the-phone", "auth": "fake-auth-secret"},
}


class FakeSender:
    """Stands in for pywebpush: records each push and answers with a chosen status."""

    def __init__(self, status: int = 201) -> None:
        self.status = status
        self.calls: list[tuple[dict[str, Any], str]] = []

    def __call__(self, info: dict[str, Any], data: str, key: str, claims: dict[str, str]) -> int:
        self.calls.append((info, data))
        return self.status


@pytest.fixture
def app_client(tmp_path: Path) -> Iterator[TestClient]:
    ratelimit.reset()
    settings = make_settings(
        tmp_path,
        enabled_channels="in_app,webpush",
        vapid_public_key="BPublicKeyForTests",
        vapid_private_key="private-key-for-tests",
    )
    with TestClient(create_app(settings)) as client:
        client.post("/api/v1/auth/demo")
        yield client


def fake(client: TestClient, status: int = 201) -> FakeSender:
    channel = client.app.state.channels.get("webpush")  # type: ignore[attr-defined]
    assert isinstance(channel, WebPushChannel)
    channel.sender = FakeSender(status)
    return channel.sender


def ramesh(client: TestClient) -> tuple[str, str]:
    card = client.post("/api/v1/discharges/extract", json={"transcript": RAMESH}).json()["card"]
    draft = client.post("/api/v1/discharges", json=card).json()
    client.post(f"/api/v1/discharges/{draft['id']}/approve", json=CONSENT)
    links = client.post(f"/api/v1/delivery/discharges/{draft['id']}/links").json()
    token = next(x for x in links if x["recipient_type"] == "patient")["url"].removeprefix("/p/")
    return draft["id"], token


def message_for(client: TestClient, discharge_id: str) -> OutboundMessage:
    with client.app.state.db.session() as session:  # type: ignore[attr-defined]
        d = session.get(m.Discharge, uuid.UUID(discharge_id))
        assert d is not None
        patient_id = d.patient_id
    return OutboundMessage(
        message_id=uuid.uuid4(),
        discharge_id=uuid.UUID(discharge_id),
        recipient_type=RecipientType.patient,
        recipient_id=patient_id,
        language="kn",
        text="ಔಷಧಿ ತೆಗೆದುಕೊಳ್ಳುವ ಸಮಯ\n/p/secret-link-token",
    )


def send(client: TestClient, message: OutboundMessage) -> Any:
    channel = client.app.state.channels.get("webpush")  # type: ignore[attr-defined]
    return asyncio.run(channel.send(message))


def test_the_key_endpoint_says_whether_web_push_is_on(
    app_client: TestClient, client: TestClient
) -> None:
    _, token = ramesh(app_client)
    assert app_client.get(f"/api/v1/patient/{token}/push").json() == {
        "public_key": "BPublicKeyForTests"
    }
    _, plain_token = ramesh(client)  # the default test app has no VAPID keys
    assert client.get(f"/api/v1/patient/{plain_token}/push").json() == {"public_key": None}


def test_a_subscribed_phone_gets_the_reminder_without_the_link(app_client: TestClient) -> None:
    sender = fake(app_client)
    discharge_id, token = ramesh(app_client)
    assert app_client.post(f"/api/v1/patient/{token}/push", json=PHONE).status_code == 204
    result = send(app_client, message_for(app_client, discharge_id))
    assert result.state is DeliveryState.sent
    info, data = sender.calls[0]
    assert info["endpoint"] == PHONE["endpoint"]
    assert "ಔಷಧಿ" in data and "secret-link-token" not in data


def test_a_revoked_links_phone_is_not_used(app_client: TestClient) -> None:
    sender = fake(app_client)
    discharge_id, token = ramesh(app_client)
    app_client.post(f"/api/v1/patient/{token}/push", json=PHONE)
    assert app_client.post(f"/api/v1/discharges/{discharge_id}/close").status_code == 200
    result = send(app_client, message_for(app_client, discharge_id))
    assert result.state is DeliveryState.skipped and sender.calls == []


def test_a_phone_the_push_service_says_is_gone_is_retired(app_client: TestClient) -> None:
    sender = fake(app_client, status=410)
    discharge_id, token = ramesh(app_client)
    app_client.post(f"/api/v1/patient/{token}/push", json=PHONE)
    assert send(app_client, message_for(app_client, discharge_id)).state is DeliveryState.failed
    with app_client.app.state.db.session() as session:  # type: ignore[attr-defined]
        row = session.scalar(select(m.PushSubscription))
        assert row is not None and row.revoked_at is not None
    assert send(app_client, message_for(app_client, discharge_id)).state is DeliveryState.skipped
    assert len(sender.calls) == 1


def test_a_due_reminder_goes_out_by_web_push(app_client: TestClient) -> None:
    sender = fake(app_client)
    _, token = ramesh(app_client)
    app_client.post(f"/api/v1/patient/{token}/push", json=PHONE)
    assert app_client.post("/api/v1/demo/advance-day").status_code == 200
    assert sender.calls, "the reminder that fell due reached the phone"


def test_turning_reminders_off_stops_them(app_client: TestClient) -> None:
    sender = fake(app_client)
    discharge_id, token = ramesh(app_client)
    app_client.post(f"/api/v1/patient/{token}/push", json=PHONE)
    off = app_client.request(
        "DELETE", f"/api/v1/patient/{token}/push", json={"endpoint": PHONE["endpoint"]}
    )
    assert off.status_code == 204
    assert send(app_client, message_for(app_client, discharge_id)).state is DeliveryState.skipped
    assert sender.calls == []


def test_without_keys_the_channel_is_off_not_a_crash(tmp_path: Path) -> None:
    settings = make_settings(tmp_path, enabled_channels="in_app,webpush")
    with TestClient(create_app(settings)) as client:
        statuses = {
            c["name"]: c["status"] for c in client.get("/api/v1/system/status").json()["channels"]
        }
        assert statuses["webpush"] == "key_not_set"


def test_generated_keys_are_in_the_format_pywebpush_reads() -> None:
    from py_vapid import Vapid  # type: ignore[import-untyped]

    from app.gen_vapid import generate

    public, private = generate()
    vapid = Vapid.from_string(private)  # what pywebpush does with VAPID_PRIVATE_KEY
    headers = vapid.sign({"sub": "mailto:admin@example.org", "aud": "https://push.example.org"})
    assert headers["Authorization"].startswith("vapid ")
    assert len(public) == 87  # 65-byte uncompressed P-256 point, as PushManager expects
