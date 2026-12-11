from typing import Any

from fastapi.testclient import TestClient

from app.modules.demo.service import seed_id

CATARACT = str(seed_id("template:cataract"))


def test_list_shows_latest_templates_with_counts_and_languages(client: TestClient) -> None:
    items = {t["name"]: t for t in client.get("/api/v1/templates").json()}
    assert set(items) == {"Cataract surgery", "C-section"}
    cataract = items["Cataract surgery"]
    assert (cataract["red_flags"], cataract["minor_symptoms"], cataract["medicines"]) == (6, 3, 3)
    assert cataract["languages"] == ["en", "kn", "ta"]
    assert items["C-section"]["languages"] == ["en", "hi"]


def test_view_returns_the_full_template_and_translations(client: TestClient) -> None:
    tpl = client.get(f"/api/v1/templates/{CATARACT}").json()
    assert tpl["version"] == 1 and tpl["versions"] == [1]
    assert tpl["red_flags"][0]["id"] == "rf_vision_loss"
    assert tpl["follow_up_day"] == 7
    assert tpl["translations"]["kn"]["name"] == "ಕಣ್ಣಿನ ಪೊರೆ ಶಸ್ತ್ರಚಿಕಿತ್ಸೆ"


def test_unknown_template_or_version_is_404(client: TestClient) -> None:
    assert client.get("/api/v1/templates/00000000-0000-0000-0000-000000000000").status_code == 404
    assert client.get(f"/api/v1/templates/{CATARACT}", params={"version": 9}).status_code == 404


def test_saving_creates_a_new_version_and_keeps_the_old_one(client: TestClient) -> None:
    current: dict[str, Any] = client.get(f"/api/v1/templates/{CATARACT}").json()
    body = {
        k: current[k]
        for k in (
            "name",
            "condition",
            "medicines",
            "dos",
            "donts",
            "red_flags",
            "minor_symptoms",
            "reminders",
            "follow_up_day",
        )
    }
    body["dos"] = [*body["dos"], "Sleep on your back for 3 days"]
    res = client.post("/api/v1/templates", json=body | {"id": CATARACT})
    assert res.status_code == 201
    saved = res.json()
    assert saved["version"] == 2 and saved["versions"] == [1, 2]
    # Verified translations carry over; the changed list (do's) waits for a translator.
    assert saved["languages"] == ["en", "kn", "ta"]
    assert "dos" not in saved["translations"]["kn"]
    assert saved["translations"]["kn"]["donts"] == current["translations"]["kn"]["donts"]
    old = client.get(f"/api/v1/templates/{CATARACT}", params={"version": 1}).json()
    assert "Sleep on your back for 3 days" not in old["dos"]
    listed = {t["name"]: t for t in client.get("/api/v1/templates").json()}
    assert listed["Cataract surgery"]["version"] == 2


def test_a_new_template_needs_red_flags(client: TestClient) -> None:
    res = client.post(
        "/api/v1/templates", json={"name": "Knee", "condition": "knee", "red_flags": []}
    )
    assert res.status_code == 422
    assert res.json()["error"]["code"] == "invalid_request"


def test_creating_a_template(client: TestClient) -> None:
    res = client.post(
        "/api/v1/templates",
        json={
            "name": "Knee replacement",
            "condition": "knee replacement",
            "red_flags": [{"id": "rf_fever", "label_en": "Fever"}],
        },
    )
    assert res.status_code == 201
    assert res.json()["version"] == 1


def test_extract_a_dictated_template_without_saving(client: TestClient) -> None:
    before = len(client.get("/api/v1/templates").json())
    res = client.post(
        "/api/v1/templates/extract",
        json={
            "transcript": "Template for knee replacement. Paracetamol 500 mg twice daily. "
            "Come back if fever or wound pus."
        },
    )
    assert res.status_code == 200
    draft = res.json()
    assert draft["template"]["name"] == "Knee replacement"
    assert [f["label_en"] for f in draft["template"]["red_flags"]] == ["Fever", "Wound pus"]
    assert draft["source"] == "rules"
    assert len(client.get("/api/v1/templates").json()) == before


def _body(tpl: dict[str, Any]) -> dict[str, Any]:
    keys = ("name", "condition", "medicines", "dos", "donts", "red_flags", "minor_symptoms")
    return {k: tpl[k] for k in (*keys, "reminders", "follow_up_day")}


def test_an_edit_keeps_only_the_translations_whose_english_did_not_change(
    client: TestClient,
) -> None:
    current: dict[str, Any] = client.get(f"/api/v1/templates/{CATARACT}").json()
    kn = current["translations"]["kn"]
    body = _body(current)
    body["red_flags"][0] = {**body["red_flags"][0], "label_en": "Any loss of vision at all"}
    body["red_flags"].append({"id": "rf_new", "label_en": "Fever above 38 C"})
    body["medicines"][0] = {**body["medicines"][0], "dose": "2 drops"}
    body["minor_symptoms"][0] = {**body["minor_symptoms"][0], "remedy_en": "Use cold water"}
    body["reminders"][0] = {**body["reminders"][0], "message_en": "Check your drops."}
    saved = client.post("/api/v1/templates", json=body | {"id": CATARACT}).json()
    new = saved["translations"]["kn"]

    changed_flag, kept_flag = body["red_flags"][0]["id"], body["red_flags"][1]["id"]
    assert [f["id"] for f in new["red_flags"]] == [f["id"] for f in kn["red_flags"][1:]]
    assert changed_flag not in {f["id"] for f in new["red_flags"]}
    assert kept_flag in {f["id"] for f in new["red_flags"]}
    assert body["medicines"][0]["name"] not in {m["name"] for m in new["medicines"]}
    assert len(new["medicines"]) == len(kn["medicines"]) - 1
    assert body["minor_symptoms"][0]["id"] not in {m["id"] for m in new["minor_symptoms"]}
    # One reminder entry per reminder, the changed one empty (so it falls back to English).
    assert len(new["reminders"]) == len(body["reminders"])
    assert new["reminders"][0]["message"] is None
    assert new["reminders"][1]["message"] == kn["reminders"][1]["message"]
    assert new["dos"] == kn["dos"] and new["name"] == kn["name"]


def test_an_unchanged_save_keeps_every_translation(client: TestClient) -> None:
    current: dict[str, Any] = client.get(f"/api/v1/templates/{CATARACT}").json()
    saved = client.post("/api/v1/templates", json=_body(current) | {"id": CATARACT}).json()
    assert saved["translations"] == current["translations"]


# ---- Which translations a native speaker has checked ----

CATARACT_ID = str(seed_id("template:cataract"))


def test_every_seeded_language_starts_unchecked(client: TestClient) -> None:
    cataract = next(t for t in client.get("/api/v1/templates").json() if t["id"] == CATARACT_ID)
    assert cataract["unchecked_languages"] == [x for x in cataract["languages"] if x != "en"]
    assert cataract["unchecked_languages"]
    checks = client.get(f"/api/v1/templates/{CATARACT_ID}").json()["checks"]
    assert checks and all(c["verified_by"] is None for c in checks)


def test_a_doctor_marks_a_language_checked(client: TestClient) -> None:
    language = client.get("/api/v1/templates").json()[0]
    tid, lang = language["id"], language["unchecked_languages"][0]
    res = client.post(f"/api/v1/templates/{tid}/translations/{lang}/check")
    assert res.status_code == 200
    check = next(c for c in res.json()["checks"] if c["language"] == lang)
    assert check["verified_by"] and check["verified_at"]
    listed = next(t for t in client.get("/api/v1/templates").json() if t["id"] == tid)
    assert lang not in listed["unchecked_languages"]


def test_marking_needs_a_real_translation_and_a_sign_in(client: TestClient) -> None:
    assert client.post(f"/api/v1/templates/{CATARACT_ID}/translations/en/check").status_code == 422
    client.post("/api/v1/auth/logout")
    assert client.post(f"/api/v1/templates/{CATARACT_ID}/translations/kn/check").status_code == 401
