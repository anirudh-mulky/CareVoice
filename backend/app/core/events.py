"""In-process event bus. Every published event is also written to the events table.

Modules publish domain events and subscribe to each other's, so no module imports
another module's service. Handlers run synchronously inside the publisher's session,
so the event row and every listener's writes commit (or roll back) together.
Production swaps in a Redis-backed bus with the same interface.
"""

import logging
import uuid
from collections import defaultdict
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Final

from sqlalchemy.orm import Session

from app.core.models import ActorType, Event, utcnow

logger = logging.getLogger("carevoice.events")

# Domain events (spec: "Modular design rules").
DISCHARGE_APPROVED: Final = "discharge.approved"
MESSAGE_SENT: Final = "message.sent"
TEACHBACK_SCORED: Final = "teachback.scored"
REPORT_CONFIRMED: Final = "report.confirmed"
REPORT_ALERT: Final = "report.alert"
REPORT_REJECTED: Final = "report.rejected"  # patient said "no" to the read-back
REPORT_SEEN: Final = "report.seen"
ALERT_HANDLED: Final = "alert.handled"
ALERT_ESCALATED: Final = "alert.escalated"  # nobody opened an alert in time
EPISODE_CLOSED: Final = "episode.closed"
# Care days over: the doctor removed the patient (kept in the database, hidden from them).
PATIENT_REMOVED: Final = "patient.removed"
# A draft the doctor no longer wants: hidden everywhere, kept in the database with its history.
DRAFT_DISCARDED: Final = "discharge.draft_discarded"
AUDIO_PURGED: Final = "audio.purged"  # retention: recordings deleted after the episode closed
REMINDERS_SCHEDULED: Final = "reminders.scheduled"
PATIENT_LANGUAGE_CHANGED: Final = "patient.language_changed"
DEMO_DAY_ADVANCED: Final = "demo.day_advanced"  # "Simulate next day"
REMEDY_APPROVED: Final = "remedy.approved"
TRANSLATION_CHECKED: Final = "translation.checked"  # a doctor marked a template language checked
# A card was needed in a language with no stored translation: translated live, saved unchecked.
TRANSLATION_DRAFTED: Final = "translation.drafted"
DOCTOR_REPLIED: Final = "doctor.replied"
REMINDER_DUE: Final = "reminder.due"
PUSH_SUBSCRIBED: Final = "push.subscribed"  # a phone turned on reminders (web push)
PUSH_UNSUBSCRIBED: Final = "push.unsubscribed"
STAFF_NOTIFIED: Final = "staff.notified"  # staff told outside the app that an alert waits
DOSE_TAKEN: Final = "dose.taken"  # the patient tapped "Taken" on a medicine reminder
MESSAGE_PLAYED: Final = "message.played"
STAFF_INVITED: Final = "staff.invited"  # an admin invited a doctor or nurse
STAFF_JOINED: Final = "staff.joined"  # the invitee set a password from the link
ADMIN_CREATED: Final = "staff.admin_created"  # the first admin, from ADMIN_EMAIL at start-up
DEMO_PASSWORDS_SET: Final = "staff.demo_passwords_set"  # made-up staff can now sign in
INVITE_REVOKED: Final = "staff.invite_revoked"
REGISTRATION_VERIFIED: Final = "staff.registration_verified"  # checked on the council register
STAFF_UPDATED: Final = "staff.updated"  # switched off or back on
PASSWORD_CHANGED: Final = "staff.password_changed"  # other devices are signed out
# Case sheet photos from the doctor's phone (capture module). Payloads never name the patient.
CASE_UPLOAD_CREATED: Final = "case.upload_created"
CASE_PAGE_ADDED: Final = "case.page_added"
CASE_PAGE_DELETED: Final = "case.page_deleted"
CASE_PAGES_REORDERED: Final = "case.pages_reordered"
CASE_READ_STARTED: Final = "case.read_started"
CASE_READ_FINISHED: Final = "case.read_finished"  # ready, or failed with a reason
CASE_UPLOAD_DISCARDED: Final = "case.upload_discarded"  # its files are deleted at once
CASE_RECORD_EDITED: Final = "case.record_edited"  # typed or by voice
CASE_RECORD_HANDED_OFF: Final = "case.record_handed_off"  # became a draft discharge card
CASE_RECORD_APPROVED: Final = "case.record_approved"
CASE_PHOTOS_DELETED: Final = "case.photos_deleted"  # by staff, or by the retention rule
# The patient's profile (records module). Payloads never carry the text or the file name.
RECORD_POSTED: Final = "record.posted"
RECORD_WITHDRAWN: Final = "record.withdrawn"
SUMMARY_PAGES_SAVED: Final = "record.summary_pages_saved"  # photos of the signed summary
PATIENT_SIGNED_IN: Final = "patient.signed_in"  # phone and one-time code
DEMO_SEEDED: Final = "demo.seeded"
DEMO_RESET: Final = "demo.reset"

ALL: Final = "*"  # subscribe to every event (the timeline does this)


@dataclass(frozen=True)
class DomainEvent:
    type: str
    payload: dict[str, Any] = field(default_factory=dict)
    hospital_id: uuid.UUID | None = None
    discharge_id: uuid.UUID | None = None
    actor_type: ActorType = ActorType.system
    actor_id: uuid.UUID | None = None
    id: uuid.UUID = field(default_factory=uuid.uuid4)
    created_at: datetime = field(default_factory=utcnow)


Handler = Callable[[DomainEvent, Session], None]


class EventBus:
    def __init__(self) -> None:
        self._handlers: dict[str, list[Handler]] = defaultdict(list)

    def subscribe(self, event_type: str, handler: Handler) -> None:
        self._handlers[event_type].append(handler)

    def handlers_for(self, event_type: str) -> list[Handler]:
        return [*self._handlers.get(event_type, []), *self._handlers.get(ALL, [])]

    def publish(self, session: Session, event: DomainEvent) -> DomainEvent:
        """Write the event to the audit log, then deliver it to every subscriber.

        A handler that raises aborts the publisher's transaction, so a state change
        never commits without its event, and vice versa.
        """
        session.add(
            Event(
                id=event.id,
                hospital_id=event.hospital_id,
                discharge_id=event.discharge_id,
                actor_type=event.actor_type,
                actor_id=event.actor_id,
                type=event.type,
                payload=event.payload,
                created_at=event.created_at,
            )
        )
        session.flush()
        for handler in self.handlers_for(event.type):
            logger.debug("event %s -> %s", event.type, getattr(handler, "__qualname__", handler))
            handler(event, session)
        return event
