"""Reading in the background: one page per call, a failed page never stops the others, and
the record keeps which page each field came from."""

from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

from fastapi.testclient import TestClient

from app.modules.capture.tests.pdf import text_pdf
from app.modules.capture.tests.test_uploads import add, new_upload
from app.modules.discharges import service as discharges
from app.providers.base import ProviderError, ProviderKind

SAMPLE = discharges.SAMPLE_SUMMARY.read_text("utf-8")
HEAD, _, REST = SAMPLE.partition("Course in hospital:")
MIDDLE, _, TAIL = REST.partition("Medicines on discharge:")
PAGE_TEXT = {
    b"page-1": HEAD,
    b"page-2": "Course in hospital:" + MIDDLE,
    b"page-3": "Medicines on discharge:" + TAIL,
}


class FakeVision:
    """Reads a photo by looking up its fixed text; fails the JSON step, so rules read it."""

    name = "fake-vision"

    def __init__(self, fail: set[bytes] | None = None) -> None:
        self.calls: list[bytes] = []
        self.fail = fail or set()

    async def read_document(self, data: bytes, mime_type: str) -> str:
        key = data.split(b"|", 1)[0]
        self.calls.append(key)
        if key in self.fail:
            raise ProviderError("blurry")
        return PAGE_TEXT[key]

    async def json(self, task: str, prompt: str, schema: Any) -> Any:
        raise ProviderError("this fake only reads photos")


@contextmanager
def vision(client: TestClient, fake: FakeVision) -> Iterator[FakeVision]:
    providers = client.app.state.providers  # type: ignore[attr-defined]
    original = providers._active[ProviderKind.llm]
    providers._active[ProviderKind.llm] = fake
    try:
        yield fake
    finally:
        providers._active[ProviderKind.llm] = original


def photo(key: bytes) -> bytes:
    return key + b"|\xff\xd8 jpeg"


def read(client: TestClient, upload_id: str) -> dict[str, Any]:
    res = client.post(f"/api/v1/uploads/{upload_id}/read")
    assert res.status_code == 202, res.text
    # TestClient runs the background work before returning; poll as the laptop does.
    body: dict[str, Any] = client.get(f"/api/v1/uploads/{upload_id}").json()
    return body


def test_three_pages_are_read_one_by_one_into_one_record(client: TestClient) -> None:
    up = new_upload(client)
    for key in (b"page-1", b"page-2", b"page-3"):
        add(client, up["id"], photo(key))
    with vision(client, FakeVision()) as fake:
        done = read(client, up["id"])
    assert fake.calls == [b"page-1", b"page-2", b"page-3"]  # one call per page, in order
    assert done["status"] == "ready" and done["error"] is None
    assert [p["status"] for p in done["pages"]] == ["read", "read", "read"]
    rec = client.get(f"/api/v1/case-records/{done['record_id']}").json()
    data = rec["record"]
    assert data["patient_name"] == "Ramesh Kumar"  # page 1
    assert data["hospital_name"] == "Vriksha Hospitals"  # from the hospital, not the page
    names = [m["name"] for m in data["discharge_medicines"]]
    assert any("Metformin" in n for n in names)  # page 3
    i = next(i for i, n in enumerate(names) if "Metformin" in n)
    assert rec["provenance"]["patient_name"] == 1
    assert rec["provenance"]["final_diagnosis"] == 1
    assert rec["provenance"][f"discharge_medicines[{i}]"] == 3
    assert rec["provenance"]["follow_up"] == 3
    assert rec["provenance"]["course_in_hospital"] == 2
    assert rec["required_missing"] == [] and rec["unclear_fields"] == []


def test_a_failed_page_does_not_stop_the_others(client: TestClient) -> None:
    up = new_upload(client)
    for key in (b"page-1", b"page-2", b"page-3"):
        add(client, up["id"], photo(key))
    with vision(client, FakeVision(fail={b"page-2"})):
        done = read(client, up["id"])
    assert done["status"] == "ready"
    assert [p["status"] for p in done["pages"]] == ["read", "failed", "read"]
    assert done["pages"][1]["error"] and "Page 2" in done["error"]
    # Retake page 2 and read again: the same record is updated.
    client.delete(f"/api/v1/uploads/{up['id']}/pages/2")
    add(client, up["id"], photo(b"page-2"))
    with vision(client, FakeVision()):
        again = read(client, up["id"])
    assert again["status"] == "ready" and again["error"] is None
    assert again["record_id"] == done["record_id"]


def test_no_readable_page_fails_with_the_reason(client: TestClient) -> None:
    up = new_upload(client)
    add(client, up["id"], photo(b"page-1"))
    done = read(client, up["id"])  # demo mode: no vision model
    assert done["status"] == "failed" and done["record_id"] is None
    assert "AI key" in done["pages"][0]["error"]
    assert done["error"].startswith("No page could be read")


def test_a_text_pdf_needs_no_ai(client: TestClient) -> None:
    up = new_upload(client)
    add(client, up["id"], text_pdf(SAMPLE.splitlines()), "application/pdf")
    done = read(client, up["id"])
    assert done["status"] == "ready", done
    rec = client.get(f"/api/v1/case-records/{done['record_id']}").json()
    assert rec["record"]["patient_name"] == "Ramesh Kumar"
    assert rec["record"]["allergies"] == ["Sulfa drugs (rash)"]


def test_a_double_tap_starts_nothing(client: TestClient) -> None:
    up = new_upload(client)
    add(client, up["id"], photo(b"page-1"))
    db = client.app.state.db  # type: ignore[attr-defined]
    from app.core.models import CaseUpload, UploadStatus

    with db.session() as s:
        row = s.get(CaseUpload, __import__("uuid").UUID(up["id"]))
        assert row is not None
        row.status = UploadStatus.reading
    with vision(client, FakeVision()) as fake:
        res = client.post(f"/api/v1/uploads/{up['id']}/read")
    assert res.status_code == 202 and res.json()["status"] == "reading"
    assert fake.calls == []
    # While reading, pages cannot change.
    assert add(client, up["id"], photo(b"page-2")).json()["error"]["code"] == "upload_reading"


def test_reading_needs_a_page(client: TestClient) -> None:
    up = new_upload(client)
    res = client.post(f"/api/v1/uploads/{up['id']}/read")
    assert res.status_code == 422 and res.json()["error"]["code"] == "no_pages"


def test_an_interrupted_read_is_marked_failed_at_startup(client: TestClient) -> None:
    from app.core.models import CaseUpload, UploadStatus
    from app.modules.capture.service import fail_interrupted

    up = new_upload(client)
    db = client.app.state.db  # type: ignore[attr-defined]
    with db.session() as s:
        row = s.get(CaseUpload, __import__("uuid").UUID(up["id"]))
        assert row is not None
        row.status = UploadStatus.reading
    fail_interrupted(db, client.app.state.bus)  # type: ignore[attr-defined]
    got = client.get(f"/api/v1/uploads/{up['id']}").json()
    assert got["status"] == "failed" and "interrupted" in got["error"]
