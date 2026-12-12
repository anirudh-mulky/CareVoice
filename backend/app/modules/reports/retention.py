"""Retention: patients' recordings are deleted a set time after their care episode closes.

The written report (transcript, English summary) stays for the hospital's records; only the
audio file goes. AUDIO_RETENTION_DAYS sets the time (90 by default). Each purge is written to
the events table, so the timeline shows when and how many recordings were deleted.
"""

import asyncio
import logging
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.db import Database
from app.core.events import AUDIO_PURGED, EPISODE_CLOSED, DomainEvent, EventBus
from app.core.models import ActorType, Discharge, DischargeStatus, Event, Message, Report

logger = logging.getLogger("carevoice.retention")


def _utc(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=UTC)


def purge_old_audio(session: Session, bus: EventBus, settings: Settings, now: datetime) -> int:
    """Delete recordings of episodes closed more than the retention period ago. Returns count."""
    cutoff = now - timedelta(days=settings.audio_retention_days)
    closed_at: dict[uuid.UUID, datetime] = {}
    for event in session.scalars(select(Event).where(Event.type == EPISODE_CLOSED)):
        if event.discharge_id is not None:
            closed_at[event.discharge_id] = _utc(event.created_at)
    folder = Path(settings.media_dir) / "reports"
    deleted = 0
    for discharge_id, when in closed_at.items():
        if when > cutoff:
            continue
        discharge = session.get(Discharge, discharge_id)
        if discharge is None or discharge.status is not DischargeStatus.closed:
            continue
        reports = session.scalars(
            select(Report).where(Report.discharge_id == discharge_id, Report.audio_url.is_not(None))
        ).all()
        if not reports:
            continue
        for report in reports:
            for path in folder.glob(f"{report.id}.*"):
                path.unlink(missing_ok=True)
            for message in session.scalars(
                select(Message).where(Message.audio_url == report.audio_url)
            ):
                message.audio_url = None
            report.audio_url = None
        bus.publish(
            session,
            DomainEvent(
                type=AUDIO_PURGED,
                hospital_id=discharge.hospital_id,
                discharge_id=discharge_id,
                actor_type=ActorType.system,
                payload={
                    "recordings": len(reports),
                    "retention_days": settings.audio_retention_days,
                },
            ),
        )
        deleted += len(reports)
    if deleted:
        logger.info("Retention: deleted %s recordings", deleted)
    return deleted


async def purge_forever(db: Database, bus: EventBus, settings: Settings) -> None:
    while True:
        try:
            with db.session() as session:
                purge_old_audio(session, bus, settings, datetime.now(UTC))
        except Exception:  # noqa: BLE001 - try again next time
            logger.exception("retention purge failed")
        await asyncio.sleep(settings.retention_tick_seconds)
