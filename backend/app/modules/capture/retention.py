"""Retention: case sheet photos are deleted a set time after the record is approved.

The structured record keeps the facts; the photos are only there to check the reading, so they
go DOCUMENT_RETENTION_DAYS (30 by default) after approval. Photos of a cancelled upload go at
once (on cancel), and this tick catches any a crash left behind. Each deletion is an event.
"""

import asyncio
import logging
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.db import Database
from app.core.events import EventBus
from app.core.models import CasePage, CaseRecordRow, CaseRecordStatus, CaseUpload, UploadStatus
from app.core.storage import DocumentStore
from app.modules.capture.service import delete_photos

logger = logging.getLogger("carevoice.retention")


def _utc(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=UTC)


def purge_old_photos(
    session: Session, bus: EventBus, store: DocumentStore, settings: Settings, now: datetime
) -> int:
    """Delete page photos past the retention period, and any left on cancelled uploads.
    Returns how many pages lost their photo."""
    cutoff = now - timedelta(days=settings.document_retention_days)
    deleted = 0
    due = session.scalars(
        select(CaseRecordRow).where(
            CaseRecordRow.status == CaseRecordStatus.approved,
            CaseRecordRow.approved_at.is_not(None),
            CaseRecordRow.photos_deleted_at.is_(None),
        )
    ).all()
    for record in due:
        if record.approved_at is None or _utc(record.approved_at) > cutoff:
            continue
        upload = session.get(CaseUpload, record.upload_id)
        if upload is not None:
            deleted += delete_photos(
                session, bus, store, upload, None, "retention", settings.document_retention_days
            )
    leftovers = session.scalars(
        select(CaseUpload)
        .join(CasePage, CasePage.upload_id == CaseUpload.id)
        .where(CaseUpload.status == UploadStatus.discarded, CasePage.storage_key.is_not(None))
        .distinct()
    ).all()
    for upload in leftovers:
        deleted += delete_photos(session, bus, store, upload, None, "discarded")
    if deleted:
        logger.info("Retention: deleted %s case sheet photos", deleted)
    return deleted


async def purge_forever(
    db: Database, bus: EventBus, store: DocumentStore, settings: Settings
) -> None:
    while True:
        try:
            with db.session() as session:
                purge_old_photos(session, bus, store, settings, datetime.now(UTC))
        except Exception:  # noqa: BLE001 - try again next time
            logger.exception("photo retention purge failed")
        await asyncio.sleep(settings.retention_tick_seconds)
