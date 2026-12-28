"""Independent verification regression tests for roadmap phase 3A."""
from app.api.matrices import MATRIZ_PA, MATRIZ_PO
from test_ownership import api_client, fake_db, OWNER  # noqa: F401


def _one(matrix, ratings):
    out = {}
    for aspect, rating in ratings.items():
        questions = [q for cats in matrix[aspect].values() for q in cats]
        out[aspect] = {questions[0]["id"]: rating}
    return out


def test_verifier_assistant_tie_and_n5_sustain(api_client, fake_db):
    fake_db.tables["evaluations"] = [
        {
            "id": "ev",
            "owner_id": "user-a",
            "fecha": "2026-05-01",
            "general_pct": 60,
            "evaluaciones_pa": _one(
                MATRIZ_PA, {"PLANEACIÓN": 3, "ORGANIZACIÓN": 1, "DIRECCIÓN": 3, "CONTROL": 1}
            ),
            "evaluaciones_po": _one(
                MATRIZ_PO,
                {
                    "LOGÍSTICA DE COMPRAS": 3,
                    "GESTIÓN DE PRODUCCIÓN": 5,
                    "LOGÍSTICA EXTERNA": 1,
                },
            ),
        }
    ]
    body = api_client.post("/api/assistant/action-plan-draft", json={}).json()
    assert body["aspect"] == "ORGANIZACIÓN"  # PA order wins tie
    assert "requiere 0 puntos" in body["draft"]["why"]
    n5 = api_client.post(
        "/api/assistant/action-plan-draft", json={"aspect": "GESTIÓN DE PRODUCCIÓN"}
    ).json()
    assert n5["maturity_code"] == "N5"
    assert "sostener las prácticas actuales" in n5["draft"]["why"]


def test_verifier_training_owner_injection_and_empty_put(api_client, fake_db):
    response = api_client.post(
        "/api/training",
        json={"course_name": "C", "participant_name": "P", "owner_id": "user-b"},
    )
    assert response.status_code == 200
    assert response.json()["owner_id"] == OWNER["id"]
    training_id = response.json()["id"]
    patched = api_client.put(
        f"/api/training/{training_id}", json={"owner_id": "user-b", "role": "R"}
    ).json()
    assert patched["owner_id"] == OWNER["id"]
    assert patched["role"] == "R"
    assert api_client.put(f"/api/training/{training_id}", json={}).json()["course_name"] == "C"


def test_verifier_ack_injection_and_empty_doc_update_count(api_client, fake_db):
    doc = api_client.post("/api/documents", json={"code": "V-1", "title": "V"}).json()
    ack = api_client.post(
        f"/api/documents/{doc['id']}/acknowledgments",
        json={
            "reader_name": "Ana",
            "owner_id": "user-b",
            "document_id": "other",
            "acknowledged_at": "2000-01-01T00:00:00+00:00",
        },
    ).json()
    assert ack["owner_id"] == OWNER["id"]
    assert ack["document_id"] == doc["id"]
    assert not ack["acknowledged_at"].startswith("2000-")
    updated = api_client.put(f"/api/documents/{doc['id']}", json={}).json()
    assert updated["acknowledgments_count"] == 1


def test_verifier_root_cause_nonstring_description(api_client, fake_db):
    response = api_client.post(
        "/api/assistant/root-cause", json={"title": "T", "description": 5}
    )
    assert response.status_code == 422
