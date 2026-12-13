import base64
from typing import Any

from fastapi.testclient import TestClient

from tests.support import CONSENT, sign_in_as

PDF = b"%PDF-1.4 synthetic lab report"
RAMESH = (
    "Ramesh, 68, cataract right eye, standard template, "
    "diabetic so check sugar daily, language Kannada."
)


def discharge(client: TestClient, approve: bool = True) -> str:
    card = client.post("/api/v1/discharges/extract", json={"transcript": RAMESH}).json()["card"]
    discharge_id: str = client.post("/api/v1/discharges", json=card).json()["id"]
    if approve:
        client.post(f"/api/v1/discharges/{discharge_id}/approve", json=CONSENT).raise_for_status()
    return discharge_id


def token_for(client: TestClient, discharge_id: str) -> str:
    links = client.post(f"/api/v1/delivery/discharges/{discharge_id}/links").json()
    url: str = next(x for x in links if x["recipient_type"] == "patient")["url"]
    return url.removeprefix("/p/")


def post(client: TestClient, discharge_id: str, **body: Any) -> Any:
    return client.post(f"/api/v1/records/discharges/{discharge_id}/posts", json=body)


def a_file(data: bytes = PDF, name: str = "blood.pdf") -> dict[str, str]:
    return {"name": name, "content_base64": base64.b64encode(data).decode()}


def records(client: TestClient, token: str) -> Any:
    res = client.get(f"/api/v1/patient/{token}/records")
    assert res.status_code == 200, res.text
    return res.json()


def test_the_patient_sees_their_doctor_and_stay(client: TestClient) -> None:
    token = token_for(client, discharge(client))
    body = records(client, token)
    assert body["patient_name"] == "Ramesh Gowda"
    assert [d for d in body["doctors"] if d["current"]][0]["name"].startswith("Dr.")
    assert body["stays"][0]["care_card"]


def test_a_note_and_file_are_saved_to_the_profile(client: TestClient) -> None:
    discharge_id = discharge(client)
    res = post(client, discharge_id, text="Your blood report.", file=a_file(name="../x/blood.pdf"))
    assert res.status_code == 201, res.text
    token = token_for(client, discharge_id)

    update = records(client, token)["updates"][0]
    assert update["text_en"] == "Your blood report."
    assert update["file"]["name"] == "blood.pdf"
    download = client.get(f"/api/v1/patient/{token}/records/files/{update['id']}")
    assert download.content == PDF
    assert download.headers["content-type"] == "application/pdf"
    titles = [
        e["title"]
        for e in client.get(f"/api/v1/timeline/discharges/{discharge_id}").json()["entries"]
    ]
    assert "Doctor added a file to the patient's profile" in titles


def test_posts_follow_the_patient_to_their_next_stay(client: TestClient) -> None:
    first = discharge(client)
    post(client, first, text="Keep this for your next visit.").raise_for_status()
    token = token_for(client, discharge(client))
    body = records(client, token)
    assert "Keep this for your next visit." in [u["text_en"] for u in body["updates"]]
    assert first in [s["discharge_id"] for s in body["stays"]]


def test_another_patient_cannot_read_the_file(client: TestClient) -> None:
    discharge_id = discharge(client)
    post_id = post(client, discharge_id, file=a_file()).json()["id"]
    others = client.get("/api/v1/delivery/demo-links").json()
    other = next(p for p in others if p["patient_name"] != "Ramesh Gowda")
    token = other["links"][0]["url"].removeprefix("/p/")
    assert client.get(f"/api/v1/patient/{token}/records/files/{post_id}").status_code == 404
    assert post_id not in [u["id"] for u in records(client, token)["updates"]]


def test_a_removed_post_disappears_with_its_file(client: TestClient) -> None:
    discharge_id = discharge(client)
    post_id = post(client, discharge_id, file=a_file()).json()["id"]
    url = f"/api/v1/records/discharges/{discharge_id}/posts/{post_id}"
    assert client.get(f"{url}/file").content == PDF
    assert client.delete(url).status_code == 204
    assert client.get(f"{url}/file").status_code == 404
    assert records(client, token_for(client, discharge_id))["updates"] == []


def test_bad_posts_are_refused(client: TestClient) -> None:
    discharge_id = discharge(client)
    assert post(client, discharge_id).status_code == 422
    assert post(client, discharge_id, file=a_file(b"<html>", "a.pdf")).status_code == 415
    big = a_file(b"%PDF-" + b"0" * 10_000_001)
    assert post(client, discharge_id, file=big).status_code == 413
    assert post(client, discharge(client, approve=False), text="Hi").status_code == 409


def test_only_a_doctor_can_post(client: TestClient) -> None:
    discharge_id = discharge(client)
    sign_in_as(client, "nurse-anita")
    assert post(client, discharge_id, text="Hi").status_code in (403, 404)
