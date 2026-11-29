"""Who the care team can call about a patient: the patient and their carers (shared by modules)."""

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.models import Carer, Patient


class Contact(BaseModel):
    name: str
    relation: str  # "patient", or the carer's relation ("daughter", "family")
    phone: str


def contacts_for(session: Session, patient: Patient) -> list[Contact]:
    """Phone numbers on file, the patient first. People without a number are left out."""
    out = (
        [Contact(name=patient.name, relation="patient", phone=patient.phone)]
        if patient.phone
        else []
    )
    carers = session.scalars(
        select(Carer).where(Carer.patient_id == patient.id).order_by(Carer.name)
    )
    out += [Contact(name=c.name, relation=c.relation, phone=c.phone) for c in carers if c.phone]
    return out
