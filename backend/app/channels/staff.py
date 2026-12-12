"""Tell staff, outside the app, that an alert is waiting.

Called after each ALERT_ESCALATED. Level 1 (other doctors) pushes a notification to every
doctor in the hospital who turned on alert notifications; level 2 (ward) sends one SMS to the
ward phone when an SMS provider is set, and otherwise only logs. Messages say only that an
alert is waiting and link to the dashboard: no patient name or symptoms leave the app this way.
Each send is written to the events table (STAFF_NOTIFIED).
"""

import json
import logging
import uuid
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

import httpx2
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.channels.webpush import GONE, Sender, pywebpush_sender
from app.core.config import Settings
from app.core.events import STAFF_NOTIFIED, DomainEvent, EventBus
from app.core.models import ActorType, StaffPushSubscription

logger = logging.getLogger("carevoice.staff_notify")

# (to, text) -> True when the provider accepted it
SmsSender = Callable[[str, str], bool]

PUSH_TITLE = "CareVoice: alert waiting"
PUSH_BODY = "A patient alert has not been opened yet. Tap to open the dashboard."


def sms_text(dashboard_url: str) -> str:
    return (
        f"CareVoice: a patient alert is waiting for a doctor. Open the dashboard: {dashboard_url}"
    )


def twilio_sender(sid: str, token: str, sender: str) -> SmsSender:
    url = f"https://api.twilio.com/2010-04-01/Accounts/{sid}/Messages.json"

    def send(to: str, text: str) -> bool:
        try:
            res = httpx2.post(
                url, data={"To": to, "From": sender, "Body": text}, auth=(sid, token), timeout=10
            )
        except httpx2.HTTPError:
            logger.exception("SMS provider unreachable")
            return False
        return res.status_code < 300

    return send


class StaffNotifier:
    def __init__(
        self,
        dashboard_url: str,
        push: Sender | None = None,
        vapid_key: str = "",
        vapid_subject: str = "",
        sms: SmsSender | None = None,
    ) -> None:
        self.dashboard_url = dashboard_url
        self.push = push
        self.vapid_key = vapid_key
        self.vapid_subject = vapid_subject
        self.sms = sms

    @classmethod
    def from_settings(cls, settings: Settings) -> "StaffNotifier":
        key = settings.vapid_private_key.get_secret_value()
        push = pywebpush_sender if key and settings.vapid_public_key else None
        sms: SmsSender | None = None
        token = settings.sms_auth_token.get_secret_value()
        if settings.sms_provider.lower() == "twilio" and settings.sms_account_sid and token:
            sms = twilio_sender(settings.sms_account_sid, token, settings.sms_from)
        elif settings.sms_provider:
            logger.warning(
                "SMS provider %r is not set up: ward SMS will only be logged", settings.sms_provider
            )
        return cls(
            f"{settings.frontend_origin.rstrip('/')}/doctor", push, key, settings.vapid_subject, sms
        )

    def notify(
        self,
        session: Session,
        bus: EventBus,
        hospital_id: uuid.UUID,
        discharge_id: uuid.UUID,
        level: int,
        target: str,
        ward_phone: str | None,
        user_ids: list[str] | None = None,
    ) -> None:
        """user_ids: the doctors level 1 goes to (their department first); None: every doctor
        in the hospital with alert notifications on."""
        if target == "other_doctors":
            channel, sent = "push", self._push_doctors(session, hospital_id, user_ids)
        else:
            channel, sent = self._sms_ward(ward_phone)
        bus.publish(
            session,
            DomainEvent(
                type=STAFF_NOTIFIED,
                hospital_id=hospital_id,
                discharge_id=discharge_id,
                actor_type=ActorType.system,
                payload={"level": level, "to": target, "channel": channel, "sent": sent},
            ),
        )

    def _push_doctors(
        self, session: Session, hospital_id: uuid.UUID, user_ids: list[str] | None = None
    ) -> int:
        query = select(StaffPushSubscription).where(
            StaffPushSubscription.hospital_id == hospital_id,
            StaffPushSubscription.revoked_at.is_(None),
        )
        if user_ids is not None:
            query = query.where(StaffPushSubscription.user_id.in_([uuid.UUID(i) for i in user_ids]))
        subs = list(session.scalars(query))
        if self.push is None or not subs:
            logger.warning("Alert escalated: no doctor has alert notifications on (%d)", len(subs))
            return 0
        data = json.dumps(
            {"title": PUSH_TITLE, "body": PUSH_BODY, "url": "/doctor", "tag": "alert"}
        )
        claims = {"sub": self.vapid_subject}
        sent = 0
        for sub in subs:
            info: dict[str, Any] = {
                "endpoint": sub.endpoint,
                "keys": {"p256dh": sub.p256dh, "auth": sub.auth},
            }
            status = self.push(info, data, self.vapid_key, claims)
            if status in GONE:
                sub.revoked_at = datetime.now(UTC)
            elif status < 300:
                sent += 1
        return sent

    def _sms_ward(self, ward_phone: str | None) -> tuple[str, int]:
        if self.sms is None or not ward_phone:
            logger.warning(
                "Alert escalated to the ward: no SMS provider or ward phone, logged only"
            )
            return "log", 0
        ok = self.sms(ward_phone, sms_text(self.dashboard_url))
        return "sms", 1 if ok else 0
