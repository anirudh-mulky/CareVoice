"""Alerts nobody opens are escalated: other doctors after 30 min, the ward after 60."""

from datetime import UTC, datetime, timedelta
from typing import Any

from fastapi.testclient import TestClient

from app.channels.staff import StaffNotifier, sms_text
from app.core.events import ALERT_ESCALATED, STAFF_NOTIFIED
from app.core.models import Event
from app.modules.demo.service import seed_id
from app.modules.outcomes.escalation import escalate_due
from tests.support import sign_in_as


def run(client: TestClient, minutes_later: int) -> int:
    app = client.app
    with app.state.db.session() as session:  # type: ignore[attr-defined]
        now = datetime.now(UTC) + timedelta(minutes=minutes_later)
        return escalate_due(session, app.state.bus, app.state.settings, now)  # type: ignore[attr-defined]


def escalations(client: TestClient) -> list[Event]:
    from sqlalchemy import select

    with client.app.state.db.session() as session:  # type: ignore[attr-defined]
        return list(session.scalars(select(Event).where(Event.type == ALERT_ESCALATED)))


def murugan(client: TestClient) -> dict[str, object]:
    did = str(seed_id("discharge:murugan"))
    return next(d for d in client.get("/api/v1/discharges").json() if d["id"] == did)


def test_an_unopened_alert_goes_to_the_other_doctors_then_the_ward(client: TestClient) -> None:
    # The seeded alert came in 45 minutes ago: past 30 min, not yet 60.
    assert run(client, 0) == 1
    assert murugan(client)["alert_escalated_to"] == "other_doctors"
    assert run(client, 0) == 0  # each level fires once
    assert run(client, 20) == 1  # 65 minutes: the ward
    assert run(client, 90) == 0
    levels = sorted((e.payload["level"], e.payload["to"]) for e in escalations(client))
    assert levels == [(1, "other_doctors"), (2, "ward")]
    ward = next(e for e in escalations(client) if e.payload["to"] == "ward")
    assert ward.payload["ward_phone"] == "+91 80 4000 1132"  # Ward 3B's nurse station
    assert murugan(client)["alert_escalated_to"] == "ward"
    assert (
        murugan(client)["alert_escalated_text"]
        == "Called Ward 3B, Eye and ENT nurse station, +91 80 4000 1132"
    )
    timeline = client.get(f"/api/v1/timeline/discharges/{seed_id('discharge:murugan')}").json()
    assert any("Ward 3B" in (e["detail"] or "") for e in timeline["entries"])


def test_level_one_goes_to_the_patients_own_department_first(client: TestClient) -> None:
    run(client, 0)
    first = next(e for e in escalations(client) if e.payload["level"] == 1)
    # Murugan is Dr. Priya's patient in Ophthalmology at Jayanagar: her colleagues there, not
    # the obstetricians, and not Dr. Priya herself. Dr. Arjun waits for his registration check.
    assert first.payload["scope"] == "department"
    assert first.payload["doctors"] == ["Dr. Meera Iyer", "Dr. Sneha Bhat"]
    assert first.payload["text"].startswith("Escalated to Ophthalmology doctors at Jayanagar")


def test_an_opened_alert_is_not_escalated(client: TestClient) -> None:
    rid = murugan(client)["alert_report_id"]
    client.get(f"/api/v1/reports/{rid}")
    client.patch(f"/api/v1/reports/{rid}", json={"status": "seen"})
    assert murugan(client)["alert_opened"] is True
    assert run(client, 0) == 0


def test_a_handled_alert_is_not_escalated(client: TestClient) -> None:
    did = seed_id("discharge:murugan")
    client.post(f"/api/v1/discharges/{did}/alert/handled", json={"action": "called_patient"})
    assert run(client, 120) == 0


# ---- Staff hear about it outside the app: push to doctors at 30 min, SMS to the ward at 60 ----

DASHBOARD = "https://carevoice.example.org/doctor"
PHONE_A = {
    "endpoint": "https://push.example.org/send/doctor-a",
    "keys": {"p256dh": "BPfake-doctor-a-key", "auth": "fake-auth-a"},
}


class FakePush:
    def __init__(self) -> None:
        self.calls: list[tuple[str, str]] = []

    def __call__(self, info: dict[str, Any], data: str, key: str, claims: dict[str, str]) -> int:
        self.calls.append((info["endpoint"], data))
        return 201


class FakeSms:
    def __init__(self) -> None:
        self.calls: list[tuple[str, str]] = []

    def __call__(self, to: str, text: str) -> bool:
        self.calls.append((to, text))
        return True


def run_notified(client: TestClient, minutes_later: int, notifier: StaffNotifier) -> int:
    app = client.app
    with app.state.db.session() as session:  # type: ignore[attr-defined]
        now = datetime.now(UTC) + timedelta(minutes=minutes_later)
        return escalate_due(session, app.state.bus, app.state.settings, now, notifier)  # type: ignore[attr-defined]


def staff_events(client: TestClient) -> list[Event]:
    from sqlalchemy import select

    with client.app.state.db.session() as session:  # type: ignore[attr-defined]
        return list(session.scalars(select(Event).where(Event.type == STAFF_NOTIFIED)))


def test_each_level_reaches_staff_once(client: TestClient) -> None:
    sign_in_as(client, "hod-meera")  # the head of Ophthalmology turns on alert pushes
    assert client.post("/api/v1/auth/push", json=PHONE_A).status_code == 204
    push, sms = FakePush(), FakeSms()
    notifier = StaffNotifier(DASHBOARD, push, "k", "mailto:x@example.org", sms)

    run_notified(client, 0, notifier)  # 45 min: doctors
    run_notified(client, 0, notifier)  # again: nothing new
    assert [c[0] for c in push.calls] == [PHONE_A["endpoint"]] and sms.calls == []

    run_notified(client, 20, notifier)  # 65 min: the ward
    run_notified(client, 90, notifier)
    assert len(push.calls) == 1 and len(sms.calls) == 1
    to, text = sms.calls[0]
    assert to and text == sms_text(DASHBOARD)

    events = sorted(
        (e.payload["level"], e.payload["channel"], e.payload["sent"]) for e in staff_events(client)
    )
    assert events == [(1, "push", 1), (2, "sms", 1)]


def test_a_doctor_in_another_department_gets_no_push(client: TestClient) -> None:
    sign_in_as(client, "dr-fathima")  # Obstetrics: not her department's patient
    client.post("/api/v1/auth/push", json=PHONE_A)
    push = FakePush()
    run_notified(client, 0, StaffNotifier(DASHBOARD, push, "k", "s", FakeSms()))
    assert push.calls == []


def test_no_patient_details_leave_the_app(client: TestClient) -> None:
    sign_in_as(client, "hod-meera")
    client.post("/api/v1/auth/push", json=PHONE_A)
    push, sms = FakePush(), FakeSms()
    run_notified(client, 70, StaffNotifier(DASHBOARD, push, "k", "s", sms))
    sent = " ".join([d for _, d in push.calls] + [t for _, t in sms.calls]).lower()
    assert push.calls and sms.calls
    assert "murugan" not in sent and "eye" not in sent and "cataract" not in sent


def test_without_a_provider_the_ward_level_is_only_logged(client: TestClient) -> None:
    run_notified(client, 70, StaffNotifier(DASHBOARD))
    channels = sorted((e.payload["level"], e.payload["channel"]) for e in staff_events(client))
    assert channels == [(1, "push"), (2, "log")]


def test_a_signed_out_doctor_gets_no_alert_pushes(client: TestClient) -> None:
    client.post("/api/v1/auth/push", json=PHONE_A)
    client.post("/api/v1/auth/logout")
    push = FakePush()
    run_notified(client, 0, StaffNotifier(DASHBOARD, push, "k", "s"))
    assert push.calls == []


def test_staff_push_needs_sign_in(client: TestClient) -> None:
    client.post("/api/v1/auth/logout")
    assert client.post("/api/v1/auth/push", json=PHONE_A).status_code == 401
    assert client.get("/api/v1/auth/push").json() == {"public_key": None}
