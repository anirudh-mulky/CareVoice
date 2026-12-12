"""Pages go straight from the phone to the server; staff of another hospital never see them."""

import uuid
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from app.core.context import hash_password
from app.core.models import CaseUpload, Hospital, Role, User
from tests.support import sign_in_as

JPEG_1 = b"\xff\xd8\xff\xe0 page one " + b"1" * 200
JPEG_2 = b"\xff\xd8\xff\xe0 page two " + b"2" * 200


def new_upload(client: TestClient) -> dict[str, Any]:
    res = client.post("/api/v1/uploads")
    assert res.status_code == 201, res.text
    body: dict[str, Any] = res.json()
    return body


def add(client: TestClient, upload_id: str, data: bytes, kind: str = "image/jpeg") -> Any:
    return client.post(
        f"/api/v1/uploads/{upload_id}/pages", content=data, headers={"content-type": kind}
    )


def media_files(client: TestClient) -> list[Path]:
    root = Path(client.app.state.settings.media_dir) / "uploads"  # type: ignore[attr-defined]
    return [p for p in root.rglob("*") if p.is_file()] if root.exists() else []


def test_add_pages_fetch_them_delete_one_and_discard(client: TestClient) -> None:
    up = new_upload(client)
    assert up["status"] == "collecting" and up["pages"] == []
    assert up["capture_url"] == f"/doctor/capture/{up['id']}"
    assert add(client, up["id"], JPEG_1).json() == {"n": 1}
    assert add(client, up["id"], JPEG_2).json() == {"n": 2}

    got = client.get(f"/api/v1/uploads/{up['id']}").json()
    assert got["status"] == "collecting"
    assert [(p["n"], p["kind"], p["size"]) for p in got["pages"]] == [
        (1, "image", len(JPEG_1)),
        (2, "image", len(JPEG_2)),
    ]
    page = client.get(f"/api/v1/uploads/{up['id']}/pages/1")
    assert page.status_code == 200 and page.content == JPEG_1
    assert page.headers["cache-control"] == "private, no-store"
    assert page.headers["content-type"] == "image/jpeg"
    # Paths hold no names: hospital / upload / page id.
    files = media_files(client)
    assert len(files) == 2 and all(up["id"].replace("-", "") in str(f) for f in files)

    after = client.delete(f"/api/v1/uploads/{up['id']}/pages/2").json()
    assert [p["n"] for p in after["pages"]] == [1]
    assert len(media_files(client)) == 1

    assert client.delete(f"/api/v1/uploads/{up['id']}").status_code == 204
    assert media_files(client) == []
    gone = client.get(f"/api/v1/uploads/{up['id']}").json()
    assert gone["status"] == "discarded" and gone["pages"] == []
    assert add(client, up["id"], JPEG_1).json()["error"]["code"] == "upload_closed"


def test_reorder_and_retake(client: TestClient) -> None:
    up = new_upload(client)
    for data in (JPEG_1, JPEG_2):
        add(client, up["id"], data)
    out = client.put(f"/api/v1/uploads/{up['id']}/pages/order", json={"order": [2, 1]}).json()
    assert [p["size"] for p in out["pages"]] == [len(JPEG_2), len(JPEG_1)]
    assert client.get(f"/api/v1/uploads/{up['id']}/pages/1").content == JPEG_2
    bad = client.put(f"/api/v1/uploads/{up['id']}/pages/order", json={"order": [1, 1]})
    assert bad.status_code == 422
    # Retake page 1: delete, then add; the new page goes last with a new id.
    old_id = out["pages"][0]["id"]
    client.delete(f"/api/v1/uploads/{up['id']}/pages/1")
    add(client, up["id"], JPEG_1 + b"retaken")
    pages = client.get(f"/api/v1/uploads/{up['id']}").json()["pages"]
    assert [p["n"] for p in pages] == [1, 2] and old_id not in {p["id"] for p in pages}


def test_bad_pages_are_refused(client: TestClient) -> None:
    up = new_upload(client)
    assert add(client, up["id"], b"PK\x03\x04", "application/zip").status_code == 415
    assert add(client, up["id"], b"", "image/jpeg").status_code == 422
    settings = client.app.state.settings  # type: ignore[attr-defined]
    settings.upload_max_page_bytes = 100
    try:
        assert add(client, up["id"], JPEG_1).json()["error"]["code"] == "page_too_large"
    finally:
        settings.upload_max_page_bytes = 10_000_000
    settings.upload_max_pages = 2
    try:
        add(client, up["id"], JPEG_1)
        add(client, up["id"], JPEG_2)
        assert add(client, up["id"], JPEG_1).json()["error"]["code"] == "too_many_pages"
    finally:
        settings.upload_max_pages = 15


def test_another_hospital_gets_404_not_403(client: TestClient) -> None:
    up = new_upload(client)
    add(client, up["id"], JPEG_1)
    db = client.app.state.db  # type: ignore[attr-defined]
    with db.session() as s:
        other = Hospital(name="Another Hospital", city="Mysuru", default_languages=["en"])
        s.add(other)
        s.flush()
        s.add(
            User(
                hospital_id=other.id,
                name="Dr. Other",
                role=Role.doctor,
                email="other@hospital.example",
                password_hash=hash_password("another-password-1"),
            )
        )
    client.post("/api/v1/auth/logout")
    res = client.post(
        "/api/v1/auth/login",
        json={"login": "other@hospital.example", "password": "another-password-1"},
    )
    assert res.status_code == 200, res.text
    for path in ("", "/pages/1"):
        assert client.get(f"/api/v1/uploads/{up['id']}{path}").status_code == 404
    assert add(client, up["id"], JPEG_2).status_code == 404
    assert client.delete(f"/api/v1/uploads/{up['id']}").status_code == 404
    with db.session() as s:
        assert s.get(CaseUpload, uuid.UUID(up["id"])) is not None


def test_signed_out_and_read_only_staff_cannot_upload(client: TestClient) -> None:
    client.post("/api/v1/auth/logout")
    assert client.post("/api/v1/uploads").status_code == 401
    sign_in_as(client, "res-arjun")  # registration not checked yet: read only
    assert client.post("/api/v1/uploads").status_code == 403


def test_every_change_is_an_event(client: TestClient) -> None:
    up = new_upload(client)
    add(client, up["id"], JPEG_1)
    client.delete(f"/api/v1/uploads/{up['id']}")
    from sqlalchemy import select

    from app.core.models import Event

    db = client.app.state.db  # type: ignore[attr-defined]
    with db.session() as s:
        kinds = [
            e.type
            for e in s.scalars(select(Event).where(Event.type.like("case.%"))).all()
            if e.payload.get("upload_id") == up["id"]
        ]
    assert kinds == ["case.upload_created", "case.page_added", "case.upload_discarded"]
