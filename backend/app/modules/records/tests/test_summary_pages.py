"""Photos of the signed discharge summary, kept with the stay on both profiles."""

import base64
from typing import Any

from fastapi.testclient import TestClient
from sqlalchemy import select

from app.core.models import PatientPost
from app.modules.capture.tests.test_handoff import record_from, to_discharge
from app.modules.records.tests.test_records_api import discharge, records, token_for
from tests.support import CONSENT

PAGE_1 = b"\xff\xd8\xff\xe0 synthetic page one"
PAGE_2 = b"\x89PNG\r\n\x1a\n synthetic page two"


def page(data: bytes, content_type: str = "image/jpeg") -> dict[str, str]:
    return {"content_type": content_type, "data": base64.b64encode(data).decode()}


def save(client: TestClient, discharge_id: str, *pages: dict[str, str]) -> Any:
    return client.put(
        f"/api/v1/records/discharges/{discharge_id}/summary-pages", json={"pages": list(pages)}
    )


def approve(client: TestClient, discharge_id: str) -> None:
    client.post(f"/api/v1/discharges/{discharge_id}/approve", json=CONSENT).raise_for_status()


def staff_stay(client: TestClient, discharge_id: str) -> Any:
    body = client.get(f"/api/v1/records/discharges/{discharge_id}").json()
    return next(s for s in body["stays"] if s["discharge_id"] == discharge_id)


def test_snapped_pages_reach_both_profiles_after_approval(client: TestClient) -> None:
    draft = discharge(client, approve=False)
    res = save(client, draft, page(PAGE_1), page(PAGE_2, "image/png"))
    assert res.status_code == 204, res.text
    approve(client, draft)
    token = token_for(client, draft)

    stay = next(s for s in records(client, token)["stays"] if s["discharge_id"] == draft)
    assert [(p["n"], p["content_type"]) for p in stay["summary_pages"]] == [
        (1, "image/jpeg"),
        (2, "image/png"),
    ]
    first, second = stay["summary_pages"]
    assert client.get(f"/api/v1/patient/{token}/records/files/{first['id']}").content == PAGE_1
    assert client.get(f"/api/v1/patient/{token}/records/files/{second['id']}").content == PAGE_2
    # They are photos of the stay, not messages from the doctor.
    assert records(client, token)["updates"] == []

    seen = staff_stay(client, draft)["summary_pages"]
    assert [p["id"] for p in seen] == [first["id"], second["id"]]
    url = f"/api/v1/records/discharges/{draft}/posts/{first['id']}/file"
    assert client.get(url).content == PAGE_1
    titles = [
        e["title"] for e in client.get(f"/api/v1/timeline/discharges/{draft}").json()["entries"]
    ]
    assert any("summary" in t.lower() for t in titles), titles


def test_taking_the_pages_again_replaces_them(client: TestClient) -> None:
    discharge_id = discharge(client)
    save(client, discharge_id, page(PAGE_1), page(PAGE_1)).raise_for_status()
    old = staff_stay(client, discharge_id)["summary_pages"]
    save(client, discharge_id, page(PAGE_2, "image/png")).raise_for_status()
    new = staff_stay(client, discharge_id)["summary_pages"]
    assert [p["n"] for p in new] == [1]
    assert (
        client.get(f"/api/v1/records/discharges/{discharge_id}/posts/{new[0]['id']}/file").content
        == PAGE_2
    )
    gone = f"/api/v1/records/discharges/{discharge_id}/posts/{old[0]['id']}/file"
    assert client.get(gone).status_code == 404


def test_a_patient_never_sees_the_pages_of_a_draft(client: TestClient) -> None:
    token = token_for(client, discharge(client))
    draft = discharge(client, approve=False)  # the same patient, a stay not yet approved
    save(client, draft, page(PAGE_1)).raise_for_status()
    with client.app.state.db.session() as session:  # type: ignore[attr-defined]
        post_id = session.scalars(select(PatientPost.id).where(PatientPost.kind == "summary")).one()
    assert client.get(f"/api/v1/patient/{token}/records/files/{post_id}").status_code == 404
    assert all(s["summary_pages"] == [] for s in records(client, token)["stays"])


def test_bad_pages_are_refused(client: TestClient) -> None:
    discharge_id = discharge(client, approve=False)
    assert save(client, discharge_id, page(b"<html>")).status_code == 415
    assert save(client, discharge_id).status_code == 422
    assert save(client, discharge_id, *[page(PAGE_1)] * 16).status_code == 422
    big = page(b"\xff\xd8\xff" + b"0" * 10_000_001)
    assert save(client, discharge_id, big).status_code == 413


def test_pages_from_the_phone_are_kept_with_the_discharge(client: TestClient) -> None:
    rec = record_from(client)
    client.patch(f"/api/v1/case-records/{rec['id']}", json={"preferred_language": "kn"})
    res = to_discharge(client, rec["id"])
    assert res.status_code == 200, res.text
    discharge_id = res.json()["discharge"]["id"]
    with client.app.state.db.session() as session:  # type: ignore[attr-defined]
        posts = session.scalars(select(PatientPost).where(PatientPost.kind == "summary")).all()
        assert [(str(p.discharge_id), p.page_no, p.content_type) for p in posts] == [
            (discharge_id, 1, "application/pdf")
        ]
        key = posts[0].storage_key
    assert key and client.app.state.records_store.get(key).startswith(b"%PDF")  # type: ignore[attr-defined]
