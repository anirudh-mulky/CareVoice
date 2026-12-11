"""Web push subscriptions: a patient or carer turns on reminders on their phone."""

from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.core.events import PUSH_SUBSCRIBED, PUSH_UNSUBSCRIBED, DomainEvent, EventBus
from app.core.models import PushSubscription
from app.core.patient_access import PatientAccess
from app.modules.delivery.schemas import PushSubscriptionIn


def subscribe(
    session: Session, bus: EventBus, access: PatientAccess, body: PushSubscriptionIn
) -> None:
    """Save (or move to this link) the phone's subscription. One row per phone."""
    if access.token_id is None:
        raise AppError(404, "link_invalid", "This link is not valid any more.")
    row = session.scalar(select(PushSubscription).where(PushSubscription.endpoint == body.endpoint))
    if row is None:
        row = PushSubscription(endpoint=body.endpoint)
        session.add(row)
    row.hospital_id = access.hospital_id
    row.discharge_id = access.discharge_id
    row.token_id = access.token_id
    row.recipient_type = access.recipient_type
    row.recipient_id = access.recipient_id
    row.p256dh = body.keys.p256dh
    row.auth = body.keys.auth
    row.revoked_at = None
    session.flush()
    bus.publish(
        session,
        DomainEvent(
            type=PUSH_SUBSCRIBED,
            hospital_id=access.hospital_id,
            discharge_id=access.discharge_id,
            actor_type=access.recipient_type,
            actor_id=access.recipient_id,
            payload={"recipient": access.recipient_type.value},
        ),
    )


def unsubscribe(session: Session, bus: EventBus, access: PatientAccess, endpoint: str) -> None:
    row = session.scalar(
        select(PushSubscription).where(
            PushSubscription.endpoint == endpoint,
            PushSubscription.discharge_id == access.discharge_id,
            PushSubscription.recipient_id == access.recipient_id,
        )
    )
    if row is None or row.revoked_at is not None:
        return
    row.revoked_at = datetime.now(UTC)
    bus.publish(
        session,
        DomainEvent(
            type=PUSH_UNSUBSCRIBED,
            hospital_id=access.hospital_id,
            discharge_id=access.discharge_id,
            actor_type=access.recipient_type,
            actor_id=access.recipient_id,
            payload={"recipient": access.recipient_type.value},
        ),
    )
