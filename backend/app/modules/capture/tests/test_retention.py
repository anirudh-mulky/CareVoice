"""Photos go DOCUMENT_RETENTION_DAYS after approval (and on request); the record stays."""

from datetime import UTC, datetime, timedelta
from typing import Any

from fastapi.testclient import TestClient

from app.core.models import CasePage, CaseUpload, UploadStatus
from app.core.seed_ids import seed_id
from app.modules.capture.retention import purge_old_photos
from app.modules.capture.tests.test_reading import FakeVision, photo, read, vision
from app.modules.capture.tests.test_uploads import add, media_files, new_upload
from tests.support import CONSENT


def approved_record(client: TestClient) -> dict[str, Any]:
    """Three photographed pages, read, made into a card and approved."""
    up = new_upload(client)
    for key in (b"page-1", b"page-2", b"page-3"):
        add(client, up["id"], photo(key))
    with vision(client, FakeVision()):
        done = read(client, up["id"])
    rid = done["record_id"]
    client.patch(f"/api/v1/case-records/{rid}", json={"preferred_language": "kn"})
    draft = client.post(f"/api/v1/case-records/{rid}/to-discharge").json()["discharge"]
    res = client.post(f"/api/v1/discharges/{draft['id']}/approve", json=CONSENT)
    assert res.status_code == 200, res.text
    body: dict[str, Any] = client.get(f"/api/v1/case-records/{rid}").json()
    return body


def tick(client: TestClient, days: int, now: datetime | None = None) -> int:
    app = client.app
    settings = app.state.settings  # type: ignore[attr-defined]
    settings.document_retention_days = days
    with app.state.db.session() as session:  # type: ignore[attr-defined]
        return purge_old_photos(
            session,
            app.state.bus,  # type: ignore[attr-defined]
            app.state.document_store,  # type: ignore[attr-defined]
            settings,
            now or datetime.now(UTC),
        )


def test_photos_of_an_approved_record_go_after_the_retention_days(client: TestClient) -> None:
    rec = approved_record(client)
    assert len(media_files(client)) == 3
    assert tick(client, 30) == 0  # too early: nothing goes
    assert len(media_files(client)) == 3
    later = datetime.now(UTC) + timedelta(days=31)
    assert tick(client, 30, later) == 3
    assert media_files(client) == []

    after = client.get(f"/api/v1/case-records/{rec['id']}").json()
    assert after["photos_deleted_at"] is not None
    assert after["record"]["patient_name"] == "Ramesh Kumar"  # the record stays readable
    assert all(not p["has_file"] for p in after["pages"])
    assert client.get(f"/api/v1/uploads/{rec['upload_id']}/pages/1").status_code == 404
    assert tick(client, 0) == 0  # a second tick has nothing left to do

    timeline = client.get(f"/api/v1/timeline/discharges/{rec['discharge_id']}").json()
    titles = [e["title"] for e in timeline["entries"]]
    assert "Care card drafted from the case record" in titles
    assert "3 case sheet photos deleted (30 days after approval)" in titles


def test_with_zero_days_one_tick_removes_the_photos(client: TestClient) -> None:
    rec = approved_record(client)
    assert tick(client, 0) == 3
    assert media_files(client) == []
    assert client.get(f"/api/v1/case-records/{rec['id']}").status_code == 200


def test_a_draft_record_keeps_its_photos(client: TestClient) -> None:
    up = new_upload(client)
    add(client, up["id"], photo(b"page-1"))
    assert tick(client, 0) == 0
    assert len(media_files(client)) == 1


def test_delete_photos_now_keeps_the_record(client: TestClient) -> None:
    up = new_upload(client)
    for key in (b"page-1", b"page-2", b"page-3"):
        add(client, up["id"], photo(key))
    with vision(client, FakeVision()):
        done = read(client, up["id"])
    res = client.delete(f"/api/v1/uploads/{up['id']}/pages")
    assert res.status_code == 200
    assert media_files(client) == []
    rec = client.get(f"/api/v1/case-records/{done['record_id']}").json()
    assert rec["photos_deleted_at"] and rec["record"]["patient_name"] == "Ramesh Kumar"
    # Pages that were read keep their text, so reading again still works without the photos.
    with vision(client, FakeVision()) as fake:
        again = read(client, up["id"])
    assert again["status"] == "ready" and fake.calls == []


def test_files_left_on_a_cancelled_upload_are_cleaned_up(client: TestClient) -> None:
    up = new_upload(client)
    add(client, up["id"], photo(b"page-1"))
    db = client.app.state.db  # type: ignore[attr-defined]
    with db.session() as s:  # as if a crash happened between cancel and the file delete
        upload = s.get(CaseUpload, __import__("uuid").UUID(up["id"]))
        assert upload is not None
        upload.status = UploadStatus.discarded
    assert tick(client, 30) == 1
    assert media_files(client) == []
    with db.session() as s:
        assert all(p.storage_key is None for p in s.query(CasePage).all())


def test_the_demo_has_a_ready_record_that_needs_no_key(client: TestClient) -> None:
    rid = str(seed_id("upload:savitha:record"))
    rec = client.get(f"/api/v1/case-records/{rid}").json()
    assert rec["status"] == "draft" and len(rec["pages"]) == 3
    assert rec["record"]["patient_name"] == "Savitha Rao"
    assert rec["required_missing"] == []
    assert rec["provenance"]["follow_up"] == 3
    client.patch(f"/api/v1/case-records/{rid}", json={"preferred_language": "hi"})
    out = client.post(f"/api/v1/case-records/{rid}/to-discharge")
    assert out.status_code == 200, out.text
    card = out.json()["discharge"]["card"]
    assert card["patient_name"] == "Savitha Rao" and card["allergies"] == ["Penicillin (swelling)"]
    assert card["side"] == "left" and card["bed"] == "14"
