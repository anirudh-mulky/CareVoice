"""Delivery: on discharge.approved, build the care card in the patient's language, post it
to the chat, issue patient and carer links, and send through every enabled channel.

The card's medical content always comes from the doctor's template and its verified
translation; only the doctor's short extra instructions are translated live, and those
are marked so the patient (and doctor) can see which lines were not verified.
"""

import asyncio
import logging
import uuid
from functools import lru_cache
from pathlib import Path
from typing import Any

import yaml
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.channels.base import OutboundMessage, RecipientType
from app.channels.registry import ChannelRegistry
from app.core.errors import AppError, not_found
from app.core.events import (
    MESSAGE_PLAYED,
    MESSAGE_SENT,
    PATIENT_LANGUAGE_CHANGED,
    TRANSLATION_DRAFTED,
    DomainEvent,
    EventBus,
)
from app.core.hospital import care_contact
from app.core.models import (
    ActorType,
    Carer,
    Discharge,
    DischargeStatus,
    Message,
    MessageDirection,
    MessageKind,
    Patient,
    Template,
    TemplateTranslation,
    utcnow,
)
from app.core.names import first_name
from app.core.patient_access import (
    PatientAccess,
    issue_token,
    link_path,
    revoke_recipient_tokens,
)
from app.core.sync import run_sync
from app.modules.delivery.schemas import (
    CardLabels,
    CardPreview,
    CareCard,
    CareExtra,
    CareMedicine,
    ChatMessage,
    DemoPatientLink,
    HospitalInfo,
    PatientHome,
    PatientLink,
    Viewer,
)
from app.providers.registry import ProviderRegistry
from app.rules.lexicon import get_lexicon
from app.rules.text import normalise

logger = logging.getLogger("carevoice.delivery")
PHRASES_FILE = Path(__file__).with_name("card_phrases.yaml")


@lru_cache
def phrases() -> dict[str, dict[str, str]]:
    data: dict[str, dict[str, str]] = yaml.safe_load(PHRASES_FILE.read_text("utf-8"))
    return data


def phrase(lang: str, key: str, **values: Any) -> str:
    table = phrases().get(lang) or phrases()["en"]
    return str(table.get(key) or phrases()["en"][key]).format(**values)


def recovery_day(discharge: Discharge) -> int:
    return max(1, (utcnow().date() - discharge.discharged_on).days + 1)


# Full stops and question marks in every script we write: Latin, Indic danda, Urdu and
# Sindhi, Ol Chiki.
SENTENCE_ENDS = ".!?:।॥۔؟᱾"


def _sentence(text: str, lang: str) -> str:
    text = text.strip()
    if not text or text[-1] in SENTENCE_ENDS:
        return text
    return text + phrase(lang, "full_stop")


def _english_medicine(m: dict[str, Any]) -> str:
    parts = [m.get("dose"), m.get("frequency")]
    if m.get("duration_days"):
        parts.append(f"{m['duration_days']} days")
    return ", ".join(str(p) for p in parts if p)


def build_card(
    session: Session,
    discharge: Discharge,
    name: str,
    wanted: str,
    translator_lookup: dict[str, str],
) -> CareCard:
    """The care card in `wanted` language (English if no verified translation)."""
    template = session.get(Template, (discharge.template_id, discharge.template_version))
    if template is None:
        raise not_found("Template")
    translation = session.get(TemplateTranslation, (template.id, template.version, wanted))
    lang = wanted if (translation or wanted == "en") else "en"
    content: dict[str, Any] = translation.content if translation else {}

    flag_labels = {f["id"]: f["label"] for f in content.get("red_flags", [])}
    red_flags = [flag_labels.get(f["id"], f["label_en"]) for f in template.red_flags]
    meds_native = {m["name"]: m["instructions"] for m in content.get("medicines", [])}
    medicines = [
        CareMedicine(
            name=m["name"], instructions=meds_native.get(m["name"]) or _english_medicine(m)
        )
        for m in template.medicines
    ]
    # Medicines the doctor dictated join the medicine list (their line, translated, as the
    # instructions) instead of sitting among "your doctor also said".
    dictated = list(discharge.extra_medicines or [])
    as_medicines = {str(m.get("source", "")) for m in dictated}
    medicines += [
        CareMedicine(
            name=str(m["name"]),
            instructions=translator_lookup.get(str(m.get("source")), str(m.get("source") or "")),
        )
        for m in dictated
    ]
    extras = [
        CareExtra(
            text=translator_lookup.get(e, e), translated=lang == "en" or e in translator_lookup
        )
        for e in discharge.extra_instructions
        if e not in as_medicines
    ]
    follow_up = content.get("follow_up") or (
        phrase(lang, "follow_up", day=template.follow_up_day) if template.follow_up_day else None
    )
    title = content.get("name") or template.name
    # A newer template version keeps only the lines whose English did not change.
    partly = translation is not None and (
        any(f["id"] not in flag_labels for f in template.red_flags)
        or any(m["name"] not in meds_native for m in template.medicines)
        or bool(template.dos and not content.get("dos"))
        or bool(template.donts and not content.get("donts"))
    )
    machine_note = (
        str(content.get("machine_note") or "") or None
        if translation is not None and translation.verified_by is None and content.get("machine")
        else None
    )
    return CareCard(
        language=lang,
        translated=translation is not None or wanted == "en",
        partly_translated=partly,
        machine_note=machine_note,
        title=title,
        greeting=phrase(lang, "greeting", name=name, template=title),
        red_flags_title=content.get("red_flags_title") or phrase(lang, "red_flags_title"),
        red_flags=red_flags,
        medicines=medicines,
        dos=list(content.get("dos") or template.dos),
        donts=list(content.get("donts") or template.donts),
        extras=extras,
        follow_up=follow_up,
        labels=CardLabels(
            medicines=phrase(lang, "medicines"),
            do=phrase(lang, "do"),
            dont=phrase(lang, "dont"),
            extras=phrase(lang, "extras"),
        ),
    )


def spoken_text(card: CareCard) -> str:
    """The voice note: greeting, then red flags first, then everything else."""
    lang = card.language
    lines = [card.greeting, _sentence(card.red_flags_title, lang)]
    lines += [_sentence(f, lang) for f in card.red_flags]
    if card.medicines:
        lines.append(_sentence(card.labels.medicines, lang))
        lines += [_sentence(f"{m.name}: {m.instructions}", lang) for m in card.medicines]
    if card.dos:
        lines.append(_sentence(card.labels.do, lang))
        lines += [_sentence(d, lang) for d in card.dos]
    if card.donts:
        lines.append(_sentence(card.labels.dont, lang))
        lines += [_sentence(d, lang) for d in card.donts]
    if card.extras:
        lines.append(_sentence(card.labels.extras, lang))
        lines += [_sentence(e.text, lang) for e in card.extras]
    if card.follow_up:
        lines.append(_sentence(card.follow_up, lang))
    return " ".join(line for line in lines if line)


MACHINE_NOTE_EN = (
    "This card was translated automatically and has not been checked yet. "
    "If anything is unclear, call the hospital."
)
TRANSLATE_AT_ONCE = 6  # lines sent to the translator at the same time


async def ensure_translation(
    session: Session,
    providers: ProviderRegistry,
    discharge: Discharge,
    lang: str,
    bus: EventBus | None = None,
) -> bool:
    """The first time a card is needed in a language its template has no translation for,
    translate the template live and save it, unchecked, so every later card reuses it.

    The medical content still comes only from the doctor's template: this translates its
    English wording, nothing more. The saved translation shows as "not yet checked by a
    native speaker" to doctors until one marks it checked, and the card carries a short note
    for the patient. If any line cannot be translated, nothing is saved and the card stays in
    English, as before. True when a new translation was saved.
    """
    if lang == "en" or lang not in get_lexicon().languages:
        return False
    template = session.get(Template, (discharge.template_id, discharge.template_version))
    if template is None:
        return False
    if session.get(TemplateTranslation, (template.id, template.version, lang)) is not None:
        return False

    english: dict[str, str] = {"name": template.name, "machine_note": MACHINE_NOTE_EN}
    for f in template.red_flags:
        english[f"rf:{f['id']}"] = f["label_en"]
    for m in template.medicines:
        english[f"med:{m['name']}"] = _english_medicine(m)
    for i, d in enumerate(template.dos):
        english[f"do:{i}"] = d
    for i, d in enumerate(template.donts):
        english[f"dont:{i}"] = d

    gate = asyncio.Semaphore(TRANSLATE_AT_ONCE)

    async def one(text: str) -> str:
        if not text.strip():
            return text
        async with gate:
            return await providers.translator.translate(text, "en", lang)

    try:
        done = await asyncio.gather(*(one(t) for t in english.values()))
    except Exception:  # a provider failure leaves the card in English, never broken
        logger.warning("live card translation into %s failed", lang, exc_info=True)
        return False
    out = dict(zip(english, done, strict=True))
    # The demo translator knows only a few phrases: if nothing changed, there is no translation.
    if not any(out[k] != english[k] for k in english if k != "machine_note"):
        return False

    content: dict[str, Any] = {
        "machine": True,
        "name": out["name"],
        "machine_note": out["machine_note"],
        "red_flags": [{"id": f["id"], "label": out[f"rf:{f['id']}"]} for f in template.red_flags],
        "medicines": [
            {"name": m["name"], "instructions": out[f"med:{m['name']}"]} for m in template.medicines
        ],
        "dos": [out[f"do:{i}"] for i in range(len(template.dos))],
        "donts": [out[f"dont:{i}"] for i in range(len(template.donts))],
    }
    try:
        with session.begin_nested():  # another request may have saved it a moment ago
            session.add(
                TemplateTranslation(
                    template_id=template.id,
                    version=template.version,
                    language=lang,
                    hospital_id=template.hospital_id,
                    content=content,
                    verified_by=None,
                )
            )
    except IntegrityError:
        return False
    if bus is not None:
        bus.publish(
            session,
            DomainEvent(
                type=TRANSLATION_DRAFTED,
                hospital_id=template.hospital_id,
                discharge_id=discharge.id,
                payload={
                    "template_id": str(template.id),
                    "version": template.version,
                    "language": lang,
                    "lines": len(english),
                },
            ),
        )
    return True


async def translate_extras(
    providers: ProviderRegistry, extras: list[str], lang: str
) -> dict[str, str]:
    """Live translation of the doctor's extras; only real translations are returned."""
    if lang == "en" or not extras:
        return {}
    gate = asyncio.Semaphore(TRANSLATE_AT_ONCE)

    async def one(text: str) -> str:
        async with gate:
            return await providers.translator.translate(text, "en", lang)

    done = await asyncio.gather(*(one(t) for t in extras))
    return {text: tr for text, tr in zip(extras, done, strict=True) if tr and tr != text}


async def preview(
    session: Session,
    providers: ProviderRegistry,
    hospital_id: uuid.UUID,
    discharge_id: uuid.UUID,
    bus: EventBus | None = None,
) -> CardPreview:
    """The care card exactly as delivery would build it, without sending anything."""
    discharge, patient, _ = _load_episode(session, discharge_id)
    if discharge.hospital_id != hospital_id:
        raise not_found("Discharge")
    lang = patient.preferred_language
    await ensure_translation(session, providers, discharge, lang, bus)
    lookup = await translate_extras(providers, list(discharge.extra_instructions), lang)
    card = build_card(session, discharge, first_name(patient.name), lang, lookup)
    return CardPreview(card=card, spoken=spoken_text(card))


def _load_episode(
    session: Session, discharge_id: uuid.UUID
) -> tuple[Discharge, Patient, list[Carer]]:
    discharge = session.get(Discharge, discharge_id)
    if discharge is None:
        raise not_found("Discharge")
    patient = session.get(Patient, discharge.patient_id)
    assert patient is not None
    carers = list(
        session.scalars(
            select(Carer).where(Carer.patient_id == patient.id).order_by(Carer.created_at)
        )
    )
    return discharge, patient, carers


def _card_message(
    session: Session,
    providers: ProviderRegistry,
    discharge: Discharge,
    patient: Patient,
    bus: EventBus | None = None,
) -> tuple[Message, CareCard]:
    """The care card as a chat voice note, in the patient's current language."""
    lang = patient.preferred_language
    run_sync(ensure_translation(session, providers, discharge, lang, bus))
    lookup = run_sync(translate_extras(providers, list(discharge.extra_instructions), lang))
    card = build_card(session, discharge, first_name(patient.name), lang, lookup)
    english = (
        card
        if card.language == "en"
        else build_card(session, discharge, first_name(patient.name), "en", {})
    )
    message = Message(
        hospital_id=discharge.hospital_id,
        discharge_id=discharge.id,
        direction=MessageDirection.to_patient,
        kind=MessageKind.instructions,
        text_native=spoken_text(card),
        text_en=spoken_text(english),
        language=card.language,
    )
    session.add(message)
    session.flush()
    return message, card


def deliver(
    session: Session,
    bus: EventBus,
    providers: ProviderRegistry,
    channels: ChannelRegistry,
    discharge_id: uuid.UUID,
) -> Message:
    """Post the care card to the chat and send it to the patient and every carer."""
    discharge, patient, carers = _load_episode(session, discharge_id)
    message, card = _card_message(session, providers, discharge, patient, bus)

    recipients: list[tuple[RecipientType, uuid.UUID, str | None, ActorType]] = [
        (RecipientType.patient, patient.id, patient.phone, ActorType.patient)
    ] + [(RecipientType.carer, c.id, c.phone, ActorType.carer) for c in carers]

    results = []
    for recipient_type, recipient_id, phone, actor in recipients:
        token = issue_token(session, discharge, actor, recipient_id)
        outbound = OutboundMessage(
            message_id=message.id,
            discharge_id=discharge.id,
            recipient_type=recipient_type,
            recipient_id=recipient_id,
            language=card.language,
            text=f"{message.text_native}\n{link_path(token)}",
            phone=phone,
        )
        for result in run_sync(channels.send_all(outbound)):
            results.append(
                {
                    "recipient": recipient_type.value,
                    "channel": result.channel,
                    "state": result.state.value,
                }
            )
            if result.state.value == "failed":
                logger.warning(
                    "delivery to %s via %s failed: %s",
                    recipient_type,
                    result.channel,
                    result.detail,
                )

    bus.publish(
        session,
        DomainEvent(
            type=MESSAGE_SENT,
            hospital_id=discharge.hospital_id,
            discharge_id=discharge.id,
            payload={
                "message_id": str(message.id),
                "kind": message.kind.value,
                "language": card.language,
                "translated": card.translated,
                "deliveries": results,
            },
        ),
    )
    return message


# --- Patient-facing reads -------------------------------------------------------------


def _viewer(session: Session, access: PatientAccess, patient: Patient) -> Viewer:
    if access.recipient_type is ActorType.carer:
        carer = session.get(Carer, access.recipient_id)
        return Viewer(type=ActorType.carer, name=first_name(carer.name) if carer else "Carer")
    return Viewer(type=ActorType.patient, name=first_name(patient.name))


def viewer_language(session: Session, access: PatientAccess, patient: Patient) -> str:
    """A carer can read in their own language; everyone else sees the patient's."""
    if access.recipient_type is ActorType.carer:
        carer = session.get(Carer, access.recipient_id)
        if carer is not None and carer.preferred_language:
            return carer.preferred_language
    return patient.preferred_language


async def patient_home(
    session: Session,
    providers: ProviderRegistry,
    access: PatientAccess,
    demo: bool = False,
    bus: EventBus | None = None,
) -> PatientHome:
    discharge, patient, _ = _load_episode(session, access.discharge_id)
    wanted = viewer_language(session, access, patient)
    await ensure_translation(session, providers, discharge, wanted, bus)
    lookup = await translate_extras(providers, list(discharge.extra_instructions), wanted)
    card = build_card(session, discharge, first_name(patient.name), wanted, lookup)
    place, phone = care_contact(session, discharge)
    return PatientHome(
        patient_name=patient.name,
        viewer=_viewer(session, access, patient),
        language=card.language,
        ui_language=wanted,
        hospital=HospitalInfo(name=place, phone=phone, demo_number=demo and phone is not None),
        status=discharge.status,
        recovery_day=recovery_day(discharge),
        card=card,
    )


def _viewer_language(session: Session, access: PatientAccess) -> str:
    person = (
        session.get(Carer, access.recipient_id)
        if access.recipient_type is ActorType.carer
        else session.get(Patient, access.recipient_id)
    )
    return person.preferred_language if person else "en"


def chat(session: Session, providers: ProviderRegistry, access: PatientAccess) -> list[ChatMessage]:
    """The chat. A fixed app message sent in another language (the patient switched since) is
    shown in the viewer's language from its verified wording; anything else stays as sent."""
    viewer = _viewer_language(session, access)
    rows = list(
        session.scalars(
            select(Message)
            .where(Message.discharge_id == access.discharge_id)
            .order_by(Message.created_at, Message.id)
        )
    )
    # The care card appears once: a re-send (new language, new link) replaces the earlier copy.
    cards = [m for m in rows if m.kind is MessageKind.instructions]
    latest_card = cards[-1].id if cards else None
    out = []
    for m in rows:
        if m.kind is MessageKind.instructions and m.id != latest_card:
            continue
        text, language = m.text_native or m.text_en or "", m.language
        if m.direction is MessageDirection.to_patient and m.text_en and language != viewer:
            written = providers.demo_translator.lookup(m.text_en, "en", viewer)
            if written:
                text, language = written, viewer
        out.append(
            ChatMessage(
                id=m.id,
                direction=m.direction,
                kind=m.kind,
                text=text,
                text_en=m.text_en,
                language=language,
                audio_url=m.audio_url if language == m.language else None,
                played_at=m.played_at,
                created_at=m.created_at,
            )
        )
    return out


def mark_played(
    session: Session, bus: EventBus, access: PatientAccess, message_id: uuid.UUID
) -> None:
    message = session.get(Message, message_id)
    if message is None or message.discharge_id != access.discharge_id:
        raise not_found("Message")
    first = message.played_at is None
    if first:
        message.played_at = utcnow()
    bus.publish(
        session,
        DomainEvent(
            type=MESSAGE_PLAYED,
            hospital_id=access.hospital_id,
            discharge_id=access.discharge_id,
            actor_type=access.recipient_type,
            actor_id=access.recipient_id,
            payload={"message_id": str(message_id), "first_play": first},
        ),
    )


# --- Links for the doctor ---------------------------------------------------------------


def issue_links(
    session: Session, hospital_id: uuid.UUID, discharge_id: uuid.UUID
) -> list[PatientLink]:
    discharge, patient, carers = _load_episode(session, discharge_id)
    if discharge.hospital_id != hospital_id:
        raise not_found("Discharge")
    if discharge.status is DischargeStatus.draft:
        raise AppError(409, "not_sent", "Approve the discharge before sharing links.")
    if discharge.status is DischargeStatus.closed:
        raise AppError(409, "episode_closed", "This care episode is closed. Links are turned off.")
    # A new link replaces the old one for the same person: forwarded old links stop working.
    revoke_recipient_tokens(session, discharge.id, patient.id)
    for c in carers:
        revoke_recipient_tokens(session, discharge.id, c.id)
    links = [
        PatientLink(
            recipient_type=ActorType.patient,
            name=patient.name,
            language=patient.preferred_language,
            url=link_path(issue_token(session, discharge, ActorType.patient, patient.id)),
            phone=patient.phone,
        )
    ]
    links += [
        PatientLink(
            recipient_type=ActorType.carer,
            name=c.name,
            relation=c.relation,
            language=c.preferred_language,
            url=link_path(issue_token(session, discharge, ActorType.carer, c.id)),
            phone=c.phone,
        )
        for c in carers
    ]
    return links


def demo_links(session: Session, hospital_id: uuid.UUID) -> list[DemoPatientLink]:
    """Demo only: a link for every sent discharge (latest per patient)."""
    rows = session.execute(
        select(Discharge, Patient, Template)
        .join(Patient, Patient.id == Discharge.patient_id)
        .join(
            Template,
            (Template.id == Discharge.template_id)
            & (Template.version == Discharge.template_version),
        )
        .where(
            Discharge.hospital_id == hospital_id,
            Discharge.status.not_in([DischargeStatus.draft, DischargeStatus.closed]),
        )
        .order_by(Discharge.created_at.desc())
    ).all()
    seen: set[uuid.UUID] = set()
    out = []
    for discharge, patient, template in rows:
        if patient.id in seen:
            continue
        seen.add(patient.id)
        out.append(
            DemoPatientLink(
                patient_name=patient.name,
                template_name=template.name,
                language=patient.preferred_language,
                status=discharge.status,
                links=issue_links(session, hospital_id, discharge.id),
            )
        )
    return sorted(out, key=lambda d: d.patient_name)


def change_language(
    session: Session,
    bus: EventBus,
    access: PatientAccess,
    language: str | None,
    spoken: str | None,
    providers: ProviderRegistry | None = None,
) -> str:
    """The patient (or carer) picks or says their language; their own preference changes."""
    lex = get_lexicon()
    code = language
    if code is None and spoken:
        names = lex.language_names()
        said = normalise(spoken).strip(" .!?")
        code = names.get(said) or next((c for n, c in names.items() if n in said.split()), None)
    if code not in lex.languages:
        raise AppError(422, "unknown_language", "Choose Kannada, Hindi, Tamil or English.")
    discharge, patient, _ = _load_episode(session, access.discharge_id)
    person: Patient | Carer | None = (
        session.get(Carer, access.recipient_id)
        if access.recipient_type is ActorType.carer
        else patient
    )
    assert person is not None
    before = person.preferred_language
    person.preferred_language = code
    session.flush()
    resent: Message | None = None
    if access.recipient_type is ActorType.patient and code != before and providers is not None:
        # The patient's own voice note, in their new language (no new teach-back question).
        resent, card = _card_message(session, providers, discharge, patient, bus)
        bus.publish(
            session,
            DomainEvent(
                type=MESSAGE_SENT,
                hospital_id=discharge.hospital_id,
                discharge_id=discharge.id,
                payload={
                    "message_id": str(resent.id),
                    "kind": resent.kind.value,
                    "language": card.language,
                    "translated": card.translated,
                    "resent": True,
                    "reason": "language_changed",
                },
            ),
        )
    bus.publish(
        session,
        DomainEvent(
            type=PATIENT_LANGUAGE_CHANGED,
            hospital_id=access.hospital_id,
            discharge_id=access.discharge_id,
            actor_type=access.recipient_type,
            actor_id=access.recipient_id,
            payload={"from": before, "to": code, "by_voice": language is None},
        ),
    )
    return code
