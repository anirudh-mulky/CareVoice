"""Web push channel: the reminder pops up on the patient's phone, browser closed or not.

Each patient or carer link can register a phone (PushSubscription). Sending looks up the
phones registered from this person's links that are still valid (not revoked, not expired)
and pushes a short notification to each; tapping it opens their link. A phone the push
service says is gone (404/410) is retired.
"""

import asyncio
import json
import logging
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select

from app.channels.base import DeliveryResult, DeliveryState, OutboundMessage
from app.core.config import Settings
from app.core.db import Database
from app.core.models import AccessToken, ActorType, PushSubscription

logger = logging.getLogger("carevoice.channels.webpush")

# (subscription_info, data, vapid_private_key, vapid_claims) -> HTTP status of the push service
Sender = Callable[[dict[str, Any], str, str, dict[str, str]], int]
GONE = {404, 410}
MAX_BODY = 140


def pywebpush_sender(info: dict[str, Any], data: str, key: str, claims: dict[str, str]) -> int:
    from pywebpush import WebPushException, webpush  # type: ignore[import-untyped]

    try:
        response = webpush(info, data, vapid_private_key=key, vapid_claims=dict(claims))
    except WebPushException as exc:
        return exc.response.status_code if exc.response is not None else 500
    return int(getattr(response, "status_code", 201))


class WebPushChannel:
    name = "webpush"

    def __init__(
        self,
        db: Database,
        private_key: str,
        subject: str,
        sender: Sender = pywebpush_sender,
    ) -> None:
        self.db, self.private_key, self.subject, self.sender = db, private_key, subject, sender

    @classmethod
    def from_settings(cls, settings: Settings) -> "WebPushChannel | None":
        """None when the VAPID keys are not set: the channel is then off ("key not set")."""
        key = settings.vapid_private_key.get_secret_value()
        if not key or not settings.vapid_public_key:
            return None
        return cls(Database(settings.database_url), key, settings.vapid_subject)

    def _phones(self, message: OutboundMessage) -> list[PushSubscription]:
        now = datetime.now(UTC)
        with self.db.session() as session:
            rows = session.scalars(
                select(PushSubscription)
                .join(AccessToken, AccessToken.id == PushSubscription.token_id)
                .where(
                    PushSubscription.discharge_id == message.discharge_id,
                    PushSubscription.recipient_type == ActorType(message.recipient_type.value),
                    PushSubscription.recipient_id == message.recipient_id,
                    PushSubscription.revoked_at.is_(None),
                    AccessToken.revoked_at.is_(None),
                    AccessToken.expires_at > now,
                )
            )
            return list(rows)

    def _retire(self, gone: list[PushSubscription]) -> None:
        with self.db.session() as session:
            for sub in gone:
                row = session.get(PushSubscription, sub.id)
                if row is not None:
                    row.revoked_at = datetime.now(UTC)

    async def send(self, message: OutboundMessage) -> DeliveryResult:
        phones = await asyncio.to_thread(self._phones, message)
        if not phones:
            return DeliveryResult(self.name, DeliveryState.skipped, "no phone turned on")
        text = message.text.split("\n/p/")[0].strip()  # never put the link in the notification
        body = text if len(text) <= MAX_BODY else text[: MAX_BODY - 1].rstrip() + "…"
        data = json.dumps(
            {"title": "CareVoice", "body": body, "tag": str(message.message_id)},
            ensure_ascii=False,
        )
        claims = {"sub": self.subject}
        sent, gone = 0, []
        for sub in phones:
            info = {"endpoint": sub.endpoint, "keys": {"p256dh": sub.p256dh, "auth": sub.auth}}
            status = await asyncio.to_thread(self.sender, info, data, self.private_key, claims)
            if status in GONE:
                gone.append(sub)
            elif 200 <= status < 300:
                sent += 1
            else:
                logger.warning("web push failed with %s", status)
        if gone:
            await asyncio.to_thread(self._retire, gone)
        if sent:
            return DeliveryResult(self.name, DeliveryState.sent, f"{sent} phone(s)")
        return DeliveryResult(self.name, DeliveryState.failed, "no phone accepted the push")
