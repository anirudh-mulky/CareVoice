"""The patient's profile.

The doctor-patient mapping is the hospital's own record: every stay (discharge) names its
treating doctor, so a patient's doctors are read from their stays and cannot drift from them.

Nothing here reaches a patient without a doctor: a post appears because a doctor pressed Send.
"""

import base64
import binascii
import uuid

from sqlalchemy import ColumnElement, select
from sqlalchemy.orm import Session

from app.core.context import Staff, display_name, require_doctor
from app.core.errors import AppError, not_found
from app.core.events import (
    RECORD_POSTED,
    RECORD_WITHDRAWN,
    SUMMARY_PAGES_SAVED,
    DomainEvent,
    EventBus,
)
from app.core.models import (
    ActorType,
    Branch,
    CasePage,
    Discharge,
    DischargeStatus,
    Message,
    MessageKind,
    Patient,
    PatientPost,
    Role,
    Template,
    TemplateTranslation,
    User,
    utcnow,
)
from app.core.patient_access import PatientAccess
from app.core.permissions import require, visible
from app.core.storage import DocumentStore
from app.modules.records.schemas import (
    CareDoctor,
    FileInfo,
    NewFile,
    NewPost,
    PagePhoto,
    PatientRecords,
    StaffProfile,
    StaffStay,
    Stay,
    Update,
)
from app.providers.registry import ProviderRegistry

SUMMARY = "summary"

EXTENSIONS = {
    "application/pdf": "pdf",
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
}


def sniff(data: bytes) -> str | None:
    """The file's type from its first bytes: the name and the browser's word are not trusted."""
    if data.startswith(b"%PDF-"):
        return "application/pdf"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


def _decode(file: NewFile, max_bytes: int) -> tuple[bytes, str]:
    too_large = AppError(
        413, "file_too_large", f"That file is too large ({max_bytes // 1_000_000} MB at most)."
    )
    if len(file.content_base64) > max_bytes * 4 // 3 + 4:
        raise too_large
    try:
        data = base64.b64decode(file.content_base64, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise AppError(422, "bad_file", "That file could not be read. Try again.") from exc
    if len(data) > max_bytes:
        raise too_large
    kind = sniff(data)
    if kind is None:
        raise AppError(415, "unsupported_file", "Send a PDF or a photo (JPEG, PNG or WebP).")
    return data, kind


def _doctor_names(session: Session, ids: set[uuid.UUID]) -> dict[uuid.UUID, User]:
    return {u.id: u for u in session.scalars(select(User).where(User.id.in_(ids)))}


def _stay_name(session: Session, discharge: Discharge, language: str) -> str:
    translation = session.get(
        TemplateTranslation, (discharge.template_id, discharge.template_version, language)
    )
    if translation and translation.content.get("name"):
        return str(translation.content["name"])
    template = session.get(Template, (discharge.template_id, discharge.template_version))
    return template.name if template else ""


def _medicines(session: Session, discharge: Discharge) -> list[str]:
    template = session.get(Template, (discharge.template_id, discharge.template_version))
    rows = [*(template.medicines if template else []), *(discharge.extra_medicines or [])]
    return [str(m["name"]) for m in rows]


def _stays(session: Session, patient: Patient, *where: ColumnElement[bool]) -> list[Discharge]:
    """The patient's stays that were actually sent to them, newest first."""
    return list(
        session.scalars(
            select(Discharge)
            .where(
                Discharge.hospital_id == patient.hospital_id,
                Discharge.patient_id == patient.id,
                Discharge.status != DischargeStatus.draft,
                *where,
            )
            .order_by(Discharge.discharged_on.desc(), Discharge.created_at.desc())
        )
    )


def _post_update(post: PatientPost, authors: dict[uuid.UUID, User]) -> Update:
    author = authors.get(post.author_id)
    return Update(
        id=post.id,
        source="post",
        at=post.created_at,
        doctor=display_name(author) if author else "",
        text=post.text_native or post.text_en,
        text_en=post.text_en,
        language=post.language if post.text_native else "en",
        file=(
            FileInfo(
                name=post.file_name or "file",
                content_type=post.content_type or "",
                size_bytes=post.size_bytes or 0,
            )
            if post.storage_key
            else None
        ),
    )


def _posts(session: Session, patient_id: uuid.UUID, stay_ids: list[uuid.UUID]) -> list[PatientPost]:
    return list(
        session.scalars(
            select(PatientPost)
            .where(
                PatientPost.patient_id == patient_id,
                PatientPost.discharge_id.in_(stay_ids),
                PatientPost.withdrawn_at.is_(None),
                PatientPost.kind.is_(None),
            )
            .order_by(PatientPost.created_at.desc())
        )
    )


def _summary_pages(session: Session, stay_ids: list[uuid.UUID]) -> dict[uuid.UUID, list[PagePhoto]]:
    """The photographed summary pages of each stay, in page order."""
    rows = session.scalars(
        select(PatientPost)
        .where(
            PatientPost.discharge_id.in_(stay_ids),
            PatientPost.kind == SUMMARY,
            PatientPost.withdrawn_at.is_(None),
            PatientPost.storage_key.is_not(None),
        )
        .order_by(PatientPost.page_no)
    )
    pages: dict[uuid.UUID, list[PagePhoto]] = {}
    for post in rows:
        pages.setdefault(post.discharge_id, []).append(
            PagePhoto(id=post.id, n=post.page_no or 0, content_type=post.content_type or "")
        )
    return pages


def _patient_of(session: Session, discharge_id: uuid.UUID) -> tuple[Discharge, Patient]:
    discharge = session.get(Discharge, discharge_id)
    if discharge is None:
        raise not_found("Discharge")
    patient = session.get(Patient, discharge.patient_id)
    assert patient is not None
    return discharge, patient


# --- The patient's side ---------------------------------------------------------------


def patient_records(session: Session, access: PatientAccess) -> PatientRecords:
    """Everything on file for the person this link belongs to, across all their stays."""
    current, patient = _patient_of(session, access.discharge_id)
    stays = _stays(session, patient, Discharge.removed_at.is_(None))  # removed: not theirs now
    stay_ids = [d.id for d in stays]
    by_stay = {d.id: d for d in stays}
    posts = _posts(session, patient.id, stay_ids)
    pages = _summary_pages(session, stay_ids)
    messages = list(
        session.scalars(
            select(Message)
            .where(
                Message.discharge_id.in_(stay_ids),
                Message.kind.in_(
                    [MessageKind.instructions, MessageKind.remedy, MessageKind.doctor_reply]
                ),
            )
            .order_by(Message.created_at, Message.id)
        )
    )
    users = _doctor_names(session, {d.doctor_id for d in stays} | {p.author_id for p in posts})

    def doctor_of(discharge_id: uuid.UUID) -> str:
        user = users.get(by_stay[discharge_id].doctor_id)
        return display_name(user) if user else ""

    # One entry per doctor, the current one first, then most recent stay first.
    doctors: dict[uuid.UUID, CareDoctor] = {}
    for d in sorted(stays, key=lambda d: d.id != current.id):
        user = users.get(d.doctor_id)
        if user is None or d.doctor_id in doctors:
            continue
        branch = session.get(Branch, d.branch_id) if d.branch_id else None
        doctors[d.doctor_id] = CareDoctor(
            name=display_name(user),
            specialty=user.specialty,
            qualifications=user.qualifications,
            branch=branch.name if branch else None,
            current=d.id == current.id,
        )

    cards = {m.discharge_id: m for m in messages if m.kind is MessageKind.instructions}
    updates = [_post_update(p, users) for p in posts] + [
        Update(
            id=m.id,
            source="message",
            at=m.created_at,
            doctor=doctor_of(m.discharge_id),
            text=m.text_native or m.text_en,
            text_en=m.text_en,
            language=m.language,
        )
        for m in messages
        if m.kind is not MessageKind.instructions
    ]
    return PatientRecords(
        patient_name=patient.name,
        uhid=patient.uhid,
        doctors=list(doctors.values()),
        updates=sorted(updates, key=lambda u: u.at.replace(tzinfo=None), reverse=True),
        stays=[
            Stay(
                discharge_id=d.id,
                discharged_on=d.discharged_on,
                name=_stay_name(session, d, patient.preferred_language),
                doctor=doctor_of(d.id),
                medicines=_medicines(session, d),
                care_card=(cards[d.id].text_native or cards[d.id].text_en)
                if d.id in cards
                else None,
                care_card_language=cards[d.id].language if d.id in cards else None,
                summary_pages=pages.get(d.id, []),
            )
            for d in stays
        ],
    )


def _file_of(store: DocumentStore, post: PatientPost) -> tuple[bytes, str, str]:
    if post.storage_key is None or post.withdrawn_at is not None:
        raise not_found("File")
    try:
        data = store.get(post.storage_key)
    except FileNotFoundError as exc:
        raise not_found("File") from exc
    return data, post.content_type or "application/octet-stream", post.file_name or "file"


def patient_file(
    session: Session, store: DocumentStore, access: PatientAccess, post_id: uuid.UUID
) -> tuple[bytes, str, str]:
    _, patient = _patient_of(session, access.discharge_id)
    post = session.get(PatientPost, post_id)
    # Never a draft's pages, nor a stay the doctor removed after the care days.
    sent = {d.id for d in _stays(session, patient, Discharge.removed_at.is_(None))}
    if post is None or post.patient_id != patient.id or post.discharge_id not in sent:
        raise not_found("File")
    return _file_of(store, post)


# --- The doctor's side ----------------------------------------------------------------


def staff_profile(session: Session, staff: Staff, discharge_id: uuid.UUID) -> StaffProfile:
    """The patient's profile as this person may see it: only stays in their own scope."""
    discharge, patient = _patient_of(session, discharge_id)
    stays = _stays(session, patient, visible(staff))
    posts = _posts(session, patient.id, [d.id for d in stays])
    pages = _summary_pages(session, [d.id for d in stays])
    users = _doctor_names(session, {d.doctor_id for d in stays} | {p.author_id for p in posts})
    try:
        require_doctor(staff)
        can_post = discharge.status is not DischargeStatus.draft
    except AppError:
        can_post = False
    return StaffProfile(
        patient_name=patient.name,
        uhid=patient.uhid,
        can_post=can_post,
        posts=[_post_update(p, users) for p in posts],
        stays=[
            StaffStay(
                discharge_id=d.id,
                discharged_on=d.discharged_on,
                name=_stay_name(session, d, "en"),
                doctor=display_name(users[d.doctor_id]) if d.doctor_id in users else "",
                summary_pages=pages.get(d.id, []),
            )
            for d in stays
        ],
    )


async def add_post(
    session: Session,
    bus: EventBus,
    store: DocumentStore,
    providers: ProviderRegistry,
    staff: Staff,
    discharge_id: uuid.UUID,
    body: NewPost,
    max_bytes: int,
) -> Update:
    require_doctor(staff)
    discharge, patient = _patient_of(session, discharge_id)
    if discharge.status is DischargeStatus.draft:
        raise AppError(409, "not_sent", "Approve the discharge before posting to the patient.")
    text = body.text.strip()
    if not text and body.file is None:
        raise AppError(422, "empty_post", "Write a note or attach a file.")

    post = PatientPost(
        id=uuid.uuid4(),
        hospital_id=discharge.hospital_id,
        patient_id=patient.id,
        discharge_id=discharge.id,
        author_id=staff.id,
        text_en=text or None,
        language=patient.preferred_language,
    )
    if text and patient.preferred_language != "en":
        try:
            translated = await providers.translator.translate(
                text, "en", patient.preferred_language
            )
        except Exception:  # a provider failure sends the English note, never nothing
            translated = text
        post.text_native = translated if translated != text else None
    if body.file is not None:
        data, kind = _decode(body.file, max_bytes)
        post.file_name = body.file.name.replace("\\", "/").rsplit("/", 1)[-1][:200]
        post.content_type = kind
        post.size_bytes = len(data)
        post.storage_key = f"{post.hospital_id}/records-{patient.id}/{post.id}.{EXTENSIONS[kind]}"
        store.put(post.storage_key, data, kind)
    session.add(post)
    session.flush()
    _publish(bus, session, staff, RECORD_POSTED, post)
    return _post_update(post, _doctor_names(session, {staff.id}))


def _visible_post(
    session: Session, staff: Staff, discharge_id: uuid.UUID, post_id: uuid.UUID
) -> PatientPost:
    _, patient = _patient_of(session, discharge_id)
    stay_ids = [d.id for d in _stays(session, patient, visible(staff))]
    post = session.get(PatientPost, post_id)
    if post is None or post.patient_id != patient.id or post.discharge_id not in stay_ids:
        raise not_found("Post")
    return post


def staff_file(
    session: Session,
    store: DocumentStore,
    staff: Staff,
    discharge_id: uuid.UUID,
    post_id: uuid.UUID,
) -> tuple[bytes, str, str]:
    return _file_of(store, _visible_post(session, staff, discharge_id, post_id))


def withdraw(
    session: Session,
    bus: EventBus,
    store: DocumentStore,
    staff: Staff,
    discharge_id: uuid.UUID,
    post_id: uuid.UUID,
) -> None:
    """Sent by mistake (wrong patient, wrong file): hide it and delete the file."""
    require_doctor(staff)
    post = _visible_post(session, staff, discharge_id, post_id)
    if post.withdrawn_at is not None:
        return
    post.withdrawn_at = utcnow()
    if post.storage_key:
        store.delete(post.storage_key)
        post.storage_key = None
    _publish(bus, session, staff, RECORD_WITHDRAWN, post)


# --- Photos of the signed discharge summary -------------------------------------------


def _replace_summary(
    session: Session,
    store: DocumentStore,
    discharge: Discharge,
    author_id: uuid.UUID,
    pages: list[tuple[bytes, str]],
) -> int:
    """Keep these pages as the stay's summary photos, in order, in place of any saved before.

    They sit with the discharge and reach the patient's profile only once it is approved:
    the patient side never shows a draft's posts."""
    patient = session.get(Patient, discharge.patient_id)
    assert patient is not None
    for old in session.scalars(
        select(PatientPost).where(
            PatientPost.discharge_id == discharge.id,
            PatientPost.kind == SUMMARY,
            PatientPost.withdrawn_at.is_(None),
        )
    ):
        old.withdrawn_at = utcnow()
        if old.storage_key:
            store.delete(old.storage_key)
            old.storage_key = None
    total = len(pages)
    for n, (data, kind) in enumerate(pages, start=1):
        post = PatientPost(
            id=uuid.uuid4(),
            hospital_id=discharge.hospital_id,
            patient_id=patient.id,
            discharge_id=discharge.id,
            author_id=author_id,
            language=patient.preferred_language,
            kind=SUMMARY,
            page_no=n,
            file_name=f"Discharge summary, page {n} of {total}.{EXTENSIONS[kind]}",
            content_type=kind,
            size_bytes=len(data),
        )
        post.storage_key = f"{post.hospital_id}/records-{patient.id}/{post.id}.{EXTENSIONS[kind]}"
        store.put(post.storage_key, data, kind)
        session.add(post)
    session.flush()
    return total


def save_summary_pages(
    session: Session,
    bus: EventBus,
    store: DocumentStore,
    staff: Staff,
    discharge_id: uuid.UUID,
    pages: list[tuple[bytes, str]],
    max_bytes: int,
) -> int:
    """The photos the doctor took of the summary on the New discharge screen."""
    require(staff, "prepare_discharge")
    discharge, _ = _patient_of(session, discharge_id)
    checked: list[tuple[bytes, str]] = []
    for n, (data, _said) in enumerate(pages, start=1):
        if len(data) > max_bytes:
            most = max_bytes // 1_000_000
            raise AppError(413, "file_too_large", f"Page {n} is too large ({most} MB at most).")
        kind = sniff(data)
        if kind is None:
            raise AppError(415, "unsupported_file", f"Page {n} is not a photo or a PDF.")
        checked.append((data, kind))
    total = _replace_summary(session, store, discharge, staff.id, checked)
    bus.publish(
        session,
        DomainEvent(
            type=SUMMARY_PAGES_SAVED,
            hospital_id=discharge.hospital_id,
            discharge_id=discharge.id,
            actor_type=ActorType.nurse if staff.role is Role.nurse else ActorType.doctor,
            actor_id=staff.id,
            payload={"pages": total, "from": "snap"},
        ),
    )
    return total


def keep_case_pages(
    bus: EventBus, store: DocumentStore, event: DomainEvent, session: Session
) -> None:
    """A case record from the phone became a discharge: keep its page photos with the stay.

    The upload's own photos are deleted later by the capture module's retention rule; these
    copies belong to the patient's profile."""
    if event.discharge_id is None or event.actor_id is None:
        return
    discharge = session.get(Discharge, event.discharge_id)
    if discharge is None:
        return
    rows = session.scalars(
        select(CasePage)
        .where(
            CasePage.upload_id == uuid.UUID(str(event.payload["upload_id"])),
            CasePage.storage_key.is_not(None),
        )
        .order_by(CasePage.n)
    )
    pages: list[tuple[bytes, str]] = []
    for page in rows:
        try:
            data = store.get(page.storage_key or "")
        except (FileNotFoundError, ValueError):
            continue
        kind = sniff(data)
        if kind is not None:
            pages.append((data, kind))
    if not pages:
        return
    total = _replace_summary(session, store, discharge, event.actor_id, pages)
    bus.publish(
        session,
        DomainEvent(
            type=SUMMARY_PAGES_SAVED,
            hospital_id=discharge.hospital_id,
            discharge_id=discharge.id,
            actor_type=event.actor_type,
            actor_id=event.actor_id,
            payload={"pages": total, "from": "phone"},
        ),
    )


def _publish(
    bus: EventBus, session: Session, staff: Staff, event_type: str, post: PatientPost
) -> None:
    bus.publish(
        session,
        DomainEvent(
            type=event_type,
            hospital_id=post.hospital_id,
            discharge_id=post.discharge_id,
            actor_type=ActorType.doctor,
            actor_id=staff.id,
            payload={"post_id": str(post.id), "has_file": post.content_type is not None},
        ),
    )
