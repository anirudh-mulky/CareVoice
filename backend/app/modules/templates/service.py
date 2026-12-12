"""Templates: list the latest version of each, view any version, save a new version.

Versions are immutable: saving creates (id, version + 1), so a discharge that pinned an
older version keeps exactly the instructions the patient was given.
"""

import uuid
from collections import defaultdict
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.context import Staff
from app.core.errors import not_found
from app.core.events import TRANSLATION_CHECKED, DomainEvent, EventBus
from app.core.models import ActorType, Template, TemplateTranslation
from app.modules.templates.schemas import (
    TemplateBody,
    TemplateOut,
    TemplateSave,
    TemplateSummary,
    TranslationCheck,
)


def _translated(
    session: Session, hospital_id: uuid.UUID
) -> dict[tuple[uuid.UUID, int], list[tuple[str, bool]]]:
    """Per template version: (language, checked by a native speaker). English is the source."""
    rows = session.execute(
        select(
            TemplateTranslation.template_id,
            TemplateTranslation.version,
            TemplateTranslation.language,
            TemplateTranslation.verified_by,
        ).where(TemplateTranslation.hospital_id == hospital_id)
    ).all()
    out: dict[tuple[uuid.UUID, int], list[tuple[str, bool]]] = defaultdict(lambda: [("en", True)])
    for tid, version, lang, verified_by in rows:
        out[(tid, version)].append((lang, verified_by is not None))
    return out


def _latest(session: Session, hospital_id: uuid.UUID) -> list[Template]:
    latest = (
        select(Template.id, func.max(Template.version).label("version"))
        .where(Template.hospital_id == hospital_id)
        .group_by(Template.id)
        .subquery()
    )
    return list(
        session.scalars(
            select(Template)
            .join(latest, (Template.id == latest.c.id) & (Template.version == latest.c.version))
            .order_by(Template.name)
        )
    )


def list_templates(session: Session, staff: Staff) -> list[TemplateSummary]:
    translated = _translated(session, staff.hospital_id)
    return [
        TemplateSummary(
            id=t.id,
            version=t.version,
            name=t.name,
            condition=t.condition,
            medicines=len(t.medicines),
            red_flags=len(t.red_flags),
            minor_symptoms=len(t.minor_symptoms),
            languages=sorted(lang for lang, _ in translated[(t.id, t.version)]),
            unchecked_languages=sorted(
                lang for lang, checked in translated[(t.id, t.version)] if not checked
            ),
            created_at=t.created_at,
        )
        for t in _latest(session, staff.hospital_id)
    ]


def get_template(
    session: Session, staff: Staff, template_id: uuid.UUID, version: int | None = None
) -> TemplateOut:
    versions = list(
        session.scalars(
            select(Template.version)
            .where(Template.id == template_id, Template.hospital_id == staff.hospital_id)
            .order_by(Template.version)
        )
    )
    if not versions or (version is not None and version not in versions):
        raise not_found("Template")
    tpl = session.get(Template, (template_id, version or versions[-1]))
    assert tpl is not None
    rows = list(
        session.scalars(
            select(TemplateTranslation).where(
                TemplateTranslation.template_id == tpl.id,
                TemplateTranslation.version == tpl.version,
            )
        )
    )
    translations = {tr.language: tr.content for tr in rows}
    checks = [
        TranslationCheck(
            language=tr.language, verified_by=tr.verified_by, verified_at=tr.verified_at
        )
        for tr in sorted(rows, key=lambda r: r.language)
    ]
    return TemplateOut(
        id=tpl.id,
        version=tpl.version,
        versions=versions,
        name=tpl.name,
        condition=tpl.condition,
        medicines=tpl.medicines,
        dos=tpl.dos,
        donts=tpl.donts,
        red_flags=tpl.red_flags,
        minor_symptoms=tpl.minor_symptoms,
        reminders=tpl.reminders,
        follow_up_day=tpl.follow_up_day,
        languages=sorted(["en", *translations]),
        translations=translations,
        checks=checks,
        created_at=tpl.created_at,
    )


def mark_checked(
    session: Session,
    bus: EventBus,
    staff: Staff,
    template_id: uuid.UUID,
    language: str,
    version: int | None = None,
) -> TemplateOut:
    """A signed-in doctor confirms a native speaker checked this language of this version."""
    current = get_template(session, staff, template_id, version)
    tr = session.get(TemplateTranslation, (template_id, current.version, language))
    if tr is None or tr.hospital_id != staff.hospital_id:
        raise not_found("Translation")
    tr.verified_by = staff.name
    tr.verified_at = datetime.now(UTC)
    bus.publish(
        session,
        DomainEvent(
            type=TRANSLATION_CHECKED,
            hospital_id=staff.hospital_id,
            actor_type=ActorType.doctor,
            actor_id=staff.id,
            payload={
                "template_id": str(template_id),
                "version": current.version,
                "language": language,
                "template": current.name,
            },
        ),
    )
    session.flush()
    return get_template(session, staff, template_id, current.version)


def _medicine_key(m: dict[str, Any]) -> tuple[Any, ...]:
    return (m.get("dose"), m.get("frequency"), m.get("duration_days"))


def carry_translations(old: Template, new: Template, content: dict[str, Any]) -> dict[str, Any]:
    """The verified translation of `old`, kept only where the English did not change in `new`.

    Changed or new lines are left out, so the patient sees them in English (and the card says
    some lines are not translated yet) until a person translates them. Nothing is machine
    translated here: template text reaching patients is always verified.
    """
    out: dict[str, Any] = {}
    if new.name == old.name and "name" in content:
        out["name"] = content["name"]
    if "red_flags_title" in content:
        out["red_flags_title"] = content["red_flags_title"]

    old_flags = {f["id"]: f["label_en"] for f in old.red_flags}
    new_flags = {f["id"]: f["label_en"] for f in new.red_flags}
    out["red_flags"] = [
        f
        for f in content.get("red_flags", [])
        if f.get("id") in new_flags and new_flags[f["id"]] == old_flags.get(f["id"])
    ]

    old_meds = {m["name"]: _medicine_key(m) for m in old.medicines}
    new_meds = {m["name"]: _medicine_key(m) for m in new.medicines}
    out["medicines"] = [
        m
        for m in content.get("medicines", [])
        if m.get("name") in new_meds and new_meds[m["name"]] == old_meds.get(m["name"])
    ]

    # Do's and don'ts are translated as whole lists.
    for key in ("dos", "donts"):
        if key in content and list(getattr(new, key)) == list(getattr(old, key)):
            out[key] = content[key]

    old_minor = {m["id"]: (m["symptom_en"], m["remedy_en"]) for m in old.minor_symptoms}
    new_minor = {m["id"]: (m["symptom_en"], m["remedy_en"]) for m in new.minor_symptoms}
    out["minor_symptoms"] = [
        m
        for m in content.get("minor_symptoms", [])
        if m.get("id") in new_minor and new_minor[m["id"]] == old_minor.get(m["id"])
    ]

    # Reminders are read by position: keep one entry per new reminder, empty when it changed,
    # so a changed reminder falls back to English instead of borrowing another's translation.
    native = content.get("reminders", [])
    if native and len(native) == len(old.reminders):
        by_text = {
            (r["day"], r["message_en"]): native[i].get("message")
            for i, r in enumerate(old.reminders)
        }
        out["reminders"] = [
            {"day": r["day"], "message": by_text.get((r["day"], r["message_en"]))}
            for r in new.reminders
        ]

    if new.follow_up_day == old.follow_up_day and "follow_up" in content:
        out["follow_up"] = content["follow_up"]
    return out


def save_template(session: Session, staff: Staff, body: TemplateSave) -> TemplateOut:
    template_id = body.id or uuid.uuid4()
    version = 1
    if body.id is not None:
        current = session.scalar(
            select(func.max(Template.version)).where(
                Template.id == body.id, Template.hospital_id == staff.hospital_id
            )
        )
        if current is None:
            raise not_found("Template")
        version = current + 1
    data = TemplateBody.model_validate(body.model_dump()).model_dump()
    new = Template(
        id=template_id,
        version=version,
        hospital_id=staff.hospital_id,
        doctor_id=staff.id,
        **data,
    )
    session.add(new)
    session.flush()
    if version > 1:
        old = session.get(Template, (template_id, version - 1))
        assert old is not None
        for tr in session.scalars(
            select(TemplateTranslation).where(
                TemplateTranslation.template_id == old.id,
                TemplateTranslation.version == old.version,
            )
        ):
            session.add(
                TemplateTranslation(
                    template_id=new.id,
                    version=new.version,
                    language=tr.language,
                    hospital_id=tr.hospital_id,
                    content=(carried := carry_translations(old, new, tr.content or {})),
                    verified_by=tr.verified_by if carried == (tr.content or {}) else None,
                    verified_at=tr.verified_at if carried == (tr.content or {}) else None,
                )
            )
        session.flush()
    return get_template(session, staff, template_id, version)
