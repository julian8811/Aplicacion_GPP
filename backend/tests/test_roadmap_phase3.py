"""Tests for roadmap phase 3A: training records, document acknowledgments, assistant."""
from datetime import date, timedelta
from pathlib import Path

import pytest

from app.api.matrices import MATRIZ_PA, MATRIZ_PO
from app.recomendaciones import MATRIZ_RECOMENDACIONES
from test_ownership import (  # noqa: F401
    api_client,
    fake_db,
    OWNER,
)


# ---------------------------------------------------------------------------
# S1 - Training & competence
# ---------------------------------------------------------------------------

def test_training_create_defaults_and_full_roundtrip(api_client, fake_db):
    base = api_client.post(
        "/api/training",
        json={"course_name": "BPM", "participant_name": "Ana"},
    )
    assert base.status_code == 200
    body = base.json()
    assert body["owner_id"] == OWNER["id"]
    assert body["course_name"] == "BPM"
    assert body["participant_name"] == "Ana"
    assert body["modality"] == "presencial"
    assert body["hours"] == 0
    assert body["status"] == "planificado"
    assert body["score"] is None
    for field in (
        "role",
        "category",
        "provider",
        "planned_date",
        "completion_date",
        "certificate_url",
        "observations",
    ):
        assert body.get(field) is None, field

    # Explicit null on optional-with-default fields falls back to defaults.
    nulls = api_client.post(
        "/api/training",
        json={
            "course_name": "Nulos",
            "participant_name": "Luis",
            "modality": None,
            "hours": None,
            "status": None,
            "score": None,
        },
    )
    assert nulls.status_code == 200
    nbody = nulls.json()
    assert nbody["modality"] == "presencial"
    assert nbody["hours"] == 0
    assert nbody["status"] == "planificado"
    assert nbody["score"] is None

    full_payload = {
        "course_name": "Higiene",
        "participant_name": "María",
        "role": "Cocinera",
        "category": "Manipulación de alimentos",
        "modality": "virtual",
        "provider": "SENA",
        "planned_date": "2026-07-01",
        "completion_date": "2026-07-15",
        "hours": 40,
        "status": "completado",
        "score": 95,
        "certificate_url": "https://example.com/cert.pdf",
        "observations": "Aprobado",
    }
    full = api_client.post("/api/training", json=full_payload)
    assert full.status_code == 200
    fb = full.json()
    for key, value in full_payload.items():
        assert fb[key] == value, key
    assert fb["owner_id"] == OWNER["id"]
    fetched = api_client.get(f"/api/training/{fb['id']}")
    assert fetched.status_code == 200
    for key, value in full_payload.items():
        assert fetched.json()[key] == value, key


def test_training_create_ignores_owner_injection(api_client, fake_db):
    response = api_client.post(
        "/api/training",
        json={
            "course_name": "Curso",
            "participant_name": "Ana",
            "owner_id": "user-b",
        },
    )
    assert response.status_code == 200
    assert response.json()["owner_id"] == OWNER["id"]


def test_training_validation_and_null_rules(api_client, fake_db):
    assert api_client.post("/api/training", json={}).status_code == 422
    assert api_client.post("/api/training", json={"course_name": "X"}).status_code == 422
    assert api_client.post("/api/training", json={"participant_name": "X"}).status_code == 422
    for field in ("course_name", "participant_name"):
        for bad in (None, "", "   "):
            payload = {"course_name": "C", "participant_name": "P", field: bad}
            assert api_client.post("/api/training", json=payload).status_code == 422, (field, bad)

    for extra in (
        {"modality": "online"},
        {"status": "terminado"},
        {"hours": -1},
        {"score": -1},
        {"score": 101},
    ):
        assert api_client.post(
            "/api/training",
            json={"course_name": "C", "participant_name": "P", **extra},
        ).status_code == 422, extra

    assert api_client.post(
        "/api/training",
        json={
            "course_name": "C",
            "participant_name": "P",
            "modality": "mixta",
            "status": "en_curso",
            "hours": 0,
            "score": 0,
        },
    ).status_code == 200
    assert api_client.post(
        "/api/training",
        json={"course_name": "C", "participant_name": "P", "hours": 1, "score": 100},
    ).status_code == 200

    created = api_client.post(
        "/api/training",
        json={
            "course_name": "Base",
            "participant_name": "Ana",
            "role": "Rol",
            "category": "Cat",
            "modality": "virtual",
            "provider": "Prov",
            "planned_date": "2026-01-01",
            "completion_date": "2026-01-02",
            "hours": 8,
            "status": "en_curso",
            "score": 80,
            "certificate_url": "u",
            "observations": "o",
        },
    ).json()
    tid = created["id"]
    for field in ("course_name", "participant_name", "modality", "hours", "status"):
        assert api_client.put(f"/api/training/{tid}", json={field: None}).status_code == 422, field
    for field in ("course_name", "participant_name"):
        assert api_client.put(f"/api/training/{tid}", json={field: ""}).status_code == 422, field
        assert api_client.put(f"/api/training/{tid}", json={field: "   "}).status_code == 422, field
    for extra in (
        {"modality": "malo"},
        {"status": "malo"},
        {"hours": -1},
        {"score": -1},
        {"score": 101},
    ):
        assert api_client.put(f"/api/training/{tid}", json=extra).status_code == 422, extra

    stored = api_client.get(f"/api/training/{tid}").json()
    assert stored["course_name"] == "Base"
    assert stored["participant_name"] == "Ana"
    assert stored["hours"] == 8
    assert stored["score"] == 80
    assert stored["status"] == "en_curso"
    assert stored["modality"] == "virtual"


def test_training_update_roundtrip_and_null_clearing(api_client, fake_db):
    created = api_client.post(
        "/api/training",
        json={
            "course_name": "Curso completo",
            "participant_name": "Ana",
            "role": "Rol",
            "category": "Cat",
            "modality": "virtual",
            "provider": "Prov",
            "planned_date": "2026-01-01",
            "completion_date": "2026-01-02",
            "hours": 8,
            "status": "completado",
            "score": 80,
            "certificate_url": "https://example.com/c.pdf",
            "observations": "Obs",
        },
    )
    assert created.status_code == 200
    tid = created.json()["id"]

    cleared = api_client.put(
        f"/api/training/{tid}",
        json={
            "role": None,
            "category": None,
            "provider": None,
            "planned_date": None,
            "completion_date": None,
            "score": None,
            "certificate_url": None,
            "observations": None,
        },
    )
    assert cleared.status_code == 200
    data = cleared.json()
    for field in (
        "role",
        "category",
        "provider",
        "planned_date",
        "completion_date",
        "score",
        "certificate_url",
        "observations",
    ):
        assert data[field] is None, field
    assert data["course_name"] == "Curso completo"
    assert data["participant_name"] == "Ana"
    assert data["hours"] == 8
    assert data["modality"] == "virtual"
    assert data["status"] == "completado"

    changed = api_client.put(
        f"/api/training/{tid}",
        json={
            "course_name": "Editado",
            "participant_name": "Otra",
            "modality": "mixta",
            "hours": 12,
            "status": "cancelado",
            "score": 55,
            "role": "Jefe",
        },
    )
    assert changed.status_code == 200
    changed_body = changed.json()
    assert changed_body["course_name"] == "Editado"
    assert changed_body["participant_name"] == "Otra"
    assert changed_body["modality"] == "mixta"
    assert changed_body["hours"] == 12
    assert changed_body["status"] == "cancelado"
    assert changed_body["score"] == 55
    assert changed_body["role"] == "Jefe"

    unchanged = api_client.put(f"/api/training/{tid}", json={})
    assert unchanged.status_code == 200
    assert unchanged.json()["course_name"] == "Editado"
    assert unchanged.json()["hours"] == 12


def test_training_ownership_and_list_ordering(api_client, fake_db):
    fake_db.tables["training_records"] = [
        {
            "id": "t-old",
            "owner_id": "user-a",
            "course_name": "Viejo",
            "participant_name": "A",
            "created_at": "2026-01-01T00:00:00+00:00",
        },
        {
            "id": "t-new",
            "owner_id": "user-a",
            "course_name": "Nuevo",
            "participant_name": "B",
            "created_at": "2026-03-01T00:00:00+00:00",
        },
        {
            "id": "t-mid",
            "owner_id": "user-a",
            "course_name": "Medio",
            "participant_name": "C",
            "created_at": "2026-02-01T00:00:00+00:00",
        },
        {
            "id": "t-other",
            "owner_id": "user-b",
            "course_name": "Ajeno",
            "participant_name": "D",
            "created_at": "2026-04-01T00:00:00+00:00",
        },
    ]
    listed = api_client.get("/api/training")
    assert listed.status_code == 200
    assert [r["id"] for r in listed.json()] == ["t-new", "t-mid", "t-old"]
    assert all(r["owner_id"] == "user-a" for r in listed.json())

    assert api_client.get("/api/training/t-other").status_code == 404
    assert api_client.put("/api/training/t-other", json={"course_name": "Hack"}).status_code == 404
    assert api_client.delete("/api/training/t-other").status_code == 404
    assert api_client.get("/api/training/missing").status_code == 404
    assert api_client.post("/api/training", json={"course_name": "X", "participant_name": "Y"}).status_code == 200
    assert [r for r in fake_db.tables["training_records"] if r["id"] == "t-other"][0]["course_name"] == "Ajeno"

    assert api_client.delete("/api/training/t-new").status_code == 200
    assert not [r for r in fake_db.tables["training_records"] if r["id"] == "t-new"]
    assert api_client.get("/api/training/t-new").status_code == 404


# ---------------------------------------------------------------------------
# S2 - Document acknowledgments
# ---------------------------------------------------------------------------

def _seed_documents(fake_db):
    fake_db.tables["documents"] = [
        {
            "id": "doc-own",
            "owner_id": "user-a",
            "code": "PR-01",
            "title": "Propio",
            "doc_type": "procedimiento",
            "version": "1.0",
            "status": "vigente",
            "approved_at": "2026-01-01T00:00:00+00:00",
        },
        {
            "id": "doc-own-2",
            "owner_id": "user-a",
            "code": "PR-02",
            "title": "Otro",
            "doc_type": "procedimiento",
            "version": "1.0",
            "status": "borrador",
            "approved_at": None,
        },
        {
            "id": "doc-other",
            "owner_id": "user-b",
            "code": "PR-03",
            "title": "Ajeno",
            "doc_type": "procedimiento",
            "version": "1.0",
            "status": "vigente",
            "approved_at": None,
        },
    ]


def test_document_acknowledgments_crud_counts_and_validation(api_client, fake_db):
    created_doc = api_client.post(
        "/api/documents", json={"code": "PR-09", "title": "Nuevo"}
    )
    assert created_doc.status_code == 200
    doc = created_doc.json()
    assert doc["acknowledgments_count"] == 0
    did = doc["id"]

    assert api_client.get(f"/api/documents/{did}/acknowledgments").json() == []

    for payload in ({}, {"reader_name": ""}, {"reader_name": "   "}, {"reader_name": None}):
        assert api_client.post(
            f"/api/documents/{did}/acknowledgments", json=payload
        ).status_code == 422, payload
    assert api_client.get(f"/api/documents/{did}/acknowledgments").json() == []

    first = api_client.post(
        f"/api/documents/{did}/acknowledgments",
        json={"reader_name": "Ana", "reader_email": "ana@example.com", "notes": "Leído"},
    )
    assert first.status_code == 200
    a1 = first.json()
    assert a1["owner_id"] == OWNER["id"]
    assert a1["document_id"] == did
    assert a1["reader_name"] == "Ana"
    assert a1["reader_email"] == "ana@example.com"
    assert a1["notes"] == "Leído"
    assert isinstance(a1["acknowledged_at"], str) and a1["acknowledged_at"]

    assert api_client.get(f"/api/documents/{did}").json()["acknowledgments_count"] == 1
    assert (
        api_client.put(f"/api/documents/{did}", json={"title": "Editado"}).json()[
            "acknowledgments_count"
        ]
        == 1
    )
    listed_docs = api_client.get("/api/documents").json()
    counts = {d["id"]: d["acknowledgments_count"] for d in listed_docs}
    assert counts[did] == 1

    second = api_client.post(
        f"/api/documents/{did}/acknowledgments",
        json={"reader_name": "Luis", "reader_email": None, "notes": None},
    )
    assert second.status_code == 200
    a2 = second.json()
    assert a2["reader_email"] is None
    assert a2["notes"] is None

    fake_db.tables["document_acknowledgments"].append(
        {
            "id": "ack-foreign",
            "owner_id": "user-b",
            "document_id": did,
            "reader_name": "Ajeno",
            "acknowledged_at": "2026-01-01T00:00:00+00:00",
        }
    )
    assert api_client.delete("/api/document-acknowledgments/ack-foreign").status_code == 404
    assert api_client.delete("/api/document-acknowledgments/missing").status_code == 404
    assert api_client.get(f"/api/documents/{did}").json()["acknowledgments_count"] == 2

    deleted = api_client.delete(f"/api/document-acknowledgments/{a2['id']}")
    assert deleted.status_code == 200
    assert deleted.json() == {"message": "Deleted successfully"}
    assert api_client.get(f"/api/documents/{did}").json()["acknowledgments_count"] == 1
    rows = api_client.get(f"/api/documents/{did}/acknowledgments").json()
    assert [r["id"] for r in rows] == [a1["id"]]


def test_document_acknowledgments_list_ordering_ownership_and_new_version(
    api_client, fake_db
):
    _seed_documents(fake_db)
    fake_db.tables["document_acknowledgments"] = [
        {
            "id": "ack-old",
            "owner_id": "user-a",
            "document_id": "doc-own",
            "reader_name": "Viejo",
            "acknowledged_at": "2026-01-01T00:00:00+00:00",
        },
        {
            "id": "ack-new",
            "owner_id": "user-a",
            "document_id": "doc-own",
            "reader_name": "Nuevo",
            "acknowledged_at": "2026-03-01T00:00:00+00:00",
        },
        {
            "id": "ack-mid",
            "owner_id": "user-a",
            "document_id": "doc-own",
            "reader_name": "Medio",
            "acknowledged_at": "2026-02-01T00:00:00+00:00",
        },
        {
            "id": "ack-foreign-doc",
            "owner_id": "user-a",
            "document_id": "doc-other",
            "reader_name": "Otro",
            "acknowledged_at": "2026-04-01T00:00:00+00:00",
        },
        {
            "id": "ack-foreign-owner",
            "owner_id": "user-b",
            "document_id": "doc-own",
            "reader_name": "Ajeno",
            "acknowledged_at": "2026-05-01T00:00:00+00:00",
        },
    ]
    listed = api_client.get("/api/documents/doc-own/acknowledgments")
    assert listed.status_code == 200
    assert [r["id"] for r in listed.json()] == ["ack-new", "ack-mid", "ack-old"]

    docs = {d["id"]: d for d in api_client.get("/api/documents").json()}
    assert docs["doc-own"]["acknowledgments_count"] == 3
    assert docs["doc-own-2"]["acknowledgments_count"] == 0
    assert "doc-other" not in docs
    assert api_client.get("/api/documents/doc-own").json()["acknowledgments_count"] == 3
    assert (
        api_client.put("/api/documents/doc-own", json={"title": "Propio editado"}).json()[
            "acknowledgments_count"
        ]
        == 3
    )

    before = len(fake_db.tables["document_acknowledgments"])
    assert api_client.get("/api/documents/doc-other/acknowledgments").status_code == 404
    assert api_client.get("/api/documents/missing/acknowledgments").status_code == 404
    assert api_client.post(
        "/api/documents/doc-other/acknowledgments", json={"reader_name": "X"}
    ).status_code == 404
    assert api_client.post(
        "/api/documents/missing/acknowledgments", json={"reader_name": "X"}
    ).status_code == 404
    assert len(fake_db.tables["document_acknowledgments"]) == before

    nv = api_client.post("/api/documents/doc-own/new-version")
    assert nv.status_code == 200
    assert nv.json()["acknowledgments_count"] == 0
    assert (
        api_client.get(f"/api/documents/{nv.json()['id']}").json()[
            "acknowledgments_count"
        ]
        == 0
    )


def test_document_delete_cascades_owned_acknowledgments(api_client, fake_db):
    _seed_documents(fake_db)
    fake_db.tables["document_acknowledgments"] = [
        {
            "id": "ack-1",
            "owner_id": "user-a",
            "document_id": "doc-own",
            "reader_name": "A",
            "acknowledged_at": "2026-01-01T00:00:00+00:00",
        },
        {
            "id": "ack-2",
            "owner_id": "user-a",
            "document_id": "doc-own",
            "reader_name": "B",
            "acknowledged_at": "2026-01-02T00:00:00+00:00",
        },
        {
            "id": "ack-keep",
            "owner_id": "user-a",
            "document_id": "doc-own-2",
            "reader_name": "C",
            "acknowledged_at": "2026-01-03T00:00:00+00:00",
        },
        {
            "id": "ack-foreign",
            "owner_id": "user-b",
            "document_id": "doc-own",
            "reader_name": "D",
            "acknowledged_at": "2026-01-04T00:00:00+00:00",
        },
    ]
    assert api_client.delete("/api/documents/doc-own").status_code == 200
    remaining = {a["id"] for a in fake_db.tables["document_acknowledgments"]}
    assert remaining == {"ack-keep", "ack-foreign"}
    assert api_client.delete("/api/documents/doc-other").status_code == 404
    assert {a["id"] for a in fake_db.tables["document_acknowledgments"]} == remaining


# ---------------------------------------------------------------------------
# S3 - Improvement assistant
# ---------------------------------------------------------------------------

def _one_qid_ratings(matriz, ratings):
    result = {}
    for aspect, rating in ratings.items():
        questions = [q for cats in matriz[aspect].values() for q in cats]
        result[aspect] = {questions[0]["id"]: rating}
    return result


def _main_evaluation(eval_id="ev-main", fecha="2026-05-01", general_pct=54.3, owner_id="user-a"):
    pa_ratings = {"PLANEACIÓN": 3, "ORGANIZACIÓN": 2, "DIRECCIÓN": 4, "CONTROL": 1}
    po_ratings = {"LOGÍSTICA DE COMPRAS": 3, "GESTIÓN DE PRODUCCIÓN": 5, "LOGÍSTICA EXTERNA": 1}
    return {
        "id": eval_id,
        "owner_id": owner_id,
        "establishment_name": "Establecimiento",
        "fecha": fecha,
        "general_pct": general_pct,
        "pa_pct": 50.0,
        "po_pct": 60.0,
        "evaluaciones_pa": _one_qid_ratings(MATRIZ_PA, pa_ratings),
        "evaluaciones_po": _one_qid_ratings(MATRIZ_PO, po_ratings),
    }


def test_assistant_action_plan_draft_exact_contract(api_client, fake_db):
    fake_db.tables["evaluations"] = [
        _main_evaluation("ev-old", "2025-01-01"),
        _main_evaluation("ev-main", "2026-05-01"),
        _main_evaluation("ev-other", "2026-06-01", owner_id="user-b"),
    ]
    expected_due = (date.today() + timedelta(days=30)).isoformat()
    control_rec = next(iter(MATRIZ_RECOMENDACIONES["CONTROL"].values()))

    response = api_client.post("/api/assistant/action-plan-draft", json={})
    assert response.status_code == 200
    assert response.json() == {
        "source": "reglas",
        "evaluation_id": "ev-main",
        "aspect": "CONTROL",
        "current_pct": 20.0,
        "maturity_code": "N1",
        "rationale": "Sugerencia generada a partir de la brecha del aspecto y el catálogo de recomendaciones.",
        "draft": {
            "title": "Fortalecer CONTROL",
            "action": control_rec,
            "why": "El aspecto CONTROL está en 20% (nivel N1) y requiere 0 puntos para avanzar al siguiente nivel.",
            "where": "Proceso relacionado con CONTROL",
            "how": control_rec,
            "how_much": "Por definir",
            "responsible": "Líder del proceso",
            "progress": 0,
            "due_date": expected_due,
        },
    }

    explicit = api_client.post(
        "/api/assistant/action-plan-draft",
        json={"evaluation_id": "ev-main", "aspect": "  GESTIÓN DE PRODUCCIÓN  "},
    )
    assert explicit.status_code == 200
    eb = explicit.json()
    assert eb["evaluation_id"] == "ev-main"
    assert eb["aspect"] == "GESTIÓN DE PRODUCCIÓN"
    assert eb["current_pct"] == 100.0
    assert eb["maturity_code"] == "N5"
    gen_rec = next(iter(MATRIZ_RECOMENDACIONES["GESTIÓN DE PRODUCCIÓN"].values()))
    assert eb["draft"]["title"] == "Fortalecer GESTIÓN DE PRODUCCIÓN"
    assert eb["draft"]["action"] == gen_rec
    assert eb["draft"]["how"] == gen_rec
    assert eb["draft"]["where"] == "Proceso relacionado con GESTIÓN DE PRODUCCIÓN"
    assert (
        eb["draft"]["why"]
        == "El aspecto GESTIÓN DE PRODUCCIÓN está en 100% (nivel N5) y conviene sostener las prácticas actuales."
    )


def test_assistant_action_plan_draft_decimal_formatting(api_client, fake_db):
    questions = MATRIZ_PA["PLANEACIÓN"]["Análisis del contexto"]
    pa = {
        "PLANEACIÓN": {
            questions[0]["id"]: 3,
            questions[1]["id"]: 3,
            questions[2]["id"]: 4,
        }
    }
    fake_db.tables["evaluations"] = [
        {
            "id": "ev-decimal",
            "owner_id": "user-a",
            "fecha": "2026-05-01",
            "general_pct": 50.0,
            "evaluaciones_pa": pa,
            "evaluaciones_po": {},
        }
    ]
    response = api_client.post(
        "/api/assistant/action-plan-draft",
        json={"evaluation_id": "ev-decimal", "aspect": "PLANEACIÓN"},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["current_pct"] == 66.7
    assert body["maturity_code"] == "N4"
    assert (
        body["draft"]["why"]
        == "El aspecto PLANEACIÓN está en 66.7% (nivel N4) y requiere 13.3 puntos para avanzar al siguiente nivel."
    )
    assert body["draft"]["action"] == next(
        iter(MATRIZ_RECOMENDACIONES["PLANEACIÓN"].values())
    )


def test_assistant_action_plan_draft_resolution_and_validation(api_client, fake_db):
    none = api_client.post("/api/assistant/action-plan-draft", json={})
    assert none.status_code == 404
    assert none.json()["detail"] == "Evaluation not found"

    fake_db.tables["evaluations"] = [
        _main_evaluation("ev-old", "2025-01-01"),
        _main_evaluation("ev-main", "2026-05-01"),
        _main_evaluation("ev-other", "2026-06-01", owner_id="user-b"),
    ]
    for payload in ({"evaluation_id": "ev-other"}, {"evaluation_id": "missing"}):
        r = api_client.post("/api/assistant/action-plan-draft", json=payload)
        assert r.status_code == 404
        assert r.json()["detail"] == "Evaluation not found"
    old = api_client.post("/api/assistant/action-plan-draft", json={"evaluation_id": "ev-old"})
    assert old.status_code == 200
    assert old.json()["evaluation_id"] == "ev-old"

    for aspect in ("INEXISTENTE", "", "   "):
        assert (
            api_client.post(
                "/api/assistant/action-plan-draft", json={"aspect": aspect}
            ).status_code
            == 422
        ), aspect


def _summary_seed(fake_db):
    fake_db.tables["evaluations"] = [
        _main_evaluation("ev-old", "2025-01-01"),
        _main_evaluation("ev-main", "2026-05-01"),
        _main_evaluation("ev-other", "2026-06-01", owner_id="user-b"),
    ]
    fake_db.tables["nonconformities"] = [
        {"id": "nc-1", "owner_id": "user-a", "status": "abierta"},
        {"id": "nc-2", "owner_id": "user-a", "status": "en_accion"},
        {"id": "nc-3", "owner_id": "user-a", "status": "cerrada"},
        {"id": "nc-4", "owner_id": "user-b", "status": "abierta"},
    ]
    fake_db.tables["risks"] = [
        {"id": "r-1", "owner_id": "user-a", "type": "riesgo", "probability": 4, "impact": 4, "status": "abierto"},
        {"id": "r-2", "owner_id": "user-a", "type": "riesgo", "probability": 3, "impact": 3, "status": "en_tratamiento"},
        {"id": "r-3", "owner_id": "user-a", "type": "riesgo", "probability": 3, "impact": 3, "status": "mitigado"},
        {"id": "r-4", "owner_id": "user-a", "type": "oportunidad", "probability": 5, "impact": 5, "status": "abierto"},
        {"id": "r-5", "owner_id": "user-a", "type": "riesgo", "probability": 2, "impact": 2, "status": "abierto"},
        {"id": "r-6", "owner_id": "user-a", "type": "riesgo", "probability": 2, "impact": 3, "status": "abierto"},
        {"id": "r-7", "owner_id": "user-b", "type": "riesgo", "probability": 5, "impact": 5, "status": "abierto"},
    ]
    fake_db.tables["action_plans"] = [
        {"id": "ap-1", "owner_id": "user-a", "status": "pendiente"},
        {"id": "ap-2", "owner_id": "user-a", "status": "en_progreso"},
        {"id": "ap-3", "owner_id": "user-a", "status": "completada"},
        {"id": "ap-4", "owner_id": "user-a", "status": "Done"},
        {"id": "ap-5", "owner_id": "user-a", "status": "COMPLETADO"},
        {"id": "ap-6", "owner_id": "user-a"},
        {"id": "ap-7", "owner_id": "user-a", "status": "planificado"},
        {"id": "ap-8", "owner_id": "user-b", "status": "pendiente"},
    ]
    fake_db.tables["documents"] = [
        {"id": "d-1", "owner_id": "user-a", "status": "vigente"},
        {"id": "d-2", "owner_id": "user-a", "status": "vigente"},
        {"id": "d-3", "owner_id": "user-a", "status": "borrador"},
        {"id": "d-4", "owner_id": "user-a", "status": "obsoleto"},
        {"id": "d-5", "owner_id": "user-b", "status": "vigente"},
    ]


def test_assistant_summary_exact_contract(api_client, fake_db):
    _summary_seed(fake_db)
    response = api_client.post("/api/assistant/summary", json={})
    assert response.status_code == 200
    assert response.json() == {
        "source": "reglas",
        "evaluation_id": "ev-main",
        "summary": (
            "La evaluación alcanza 54.3% (nivel N3 Definido) y el cumplimiento ISO "
            "referencial es 54.3%. Hay 2 no conformidades abiertas, 2 riesgos altos "
            "o críticos abiertos y 4 planes de acción pendientes."
        ),
        "highlights": [
            "Fortaleza principal: GESTIÓN DE PRODUCCIÓN (100%).",
            "Mayor brecha: CONTROL (20%).",
        ],
        "priorities": [
            next(iter(MATRIZ_RECOMENDACIONES["CONTROL"].values())),
            next(iter(MATRIZ_RECOMENDACIONES["LOGÍSTICA EXTERNA"].values())),
            next(iter(MATRIZ_RECOMENDACIONES["ORGANIZACIÓN"].values())),
        ],
        "metrics": {
            "general_pct": 54.3,
            "maturity_code": "N3",
            "maturity_label": "Definido",
            "overall_compliance": 54.3,
            "open_nonconformities": 2,
            "high_open_risks": 2,
            "pending_actions": 4,
            "current_documents": 2,
        },
    }


def test_assistant_summary_resolution_and_defaults(api_client, fake_db):
    r = api_client.post("/api/assistant/summary", json={})
    assert r.status_code == 404
    assert r.json()["detail"] == "Evaluation not found"

    fake_db.tables["evaluations"] = [
        _main_evaluation("ev-old", "2025-01-01", general_pct=50.0),
        _main_evaluation("ev-main", "2026-05-01"),
        _main_evaluation("ev-other", "2026-06-01", owner_id="user-b"),
    ]
    for payload in ({"evaluation_id": "ev-other"}, {"evaluation_id": "missing"}):
        r = api_client.post("/api/assistant/summary", json=payload)
        assert r.status_code == 404
        assert r.json()["detail"] == "Evaluation not found"

    r = api_client.post("/api/assistant/summary", json={"evaluation_id": "ev-old"})
    assert r.status_code == 200
    body = r.json()
    assert body["evaluation_id"] == "ev-old"
    assert body["summary"] == (
        "La evaluación alcanza 50% (nivel N3 Definido) y el cumplimiento ISO "
        "referencial es 54.3%. Hay 0 no conformidades abiertas, 0 riesgos altos "
        "o críticos abiertos y 0 planes de acción pendientes."
    )
    assert body["highlights"] == [
        "Fortaleza principal: GESTIÓN DE PRODUCCIÓN (100%).",
        "Mayor brecha: CONTROL (20%).",
    ]
    assert body["metrics"] == {
        "general_pct": 50.0,
        "maturity_code": "N3",
        "maturity_label": "Definido",
        "overall_compliance": 54.3,
        "open_nonconformities": 0,
        "high_open_risks": 0,
        "pending_actions": 0,
        "current_documents": 0,
    }


def test_assistant_root_cause_exact_contract_and_validation(api_client, fake_db):
    response = api_client.post(
        "/api/assistant/root-cause",
        json={"title": "  Falla de temperatura  ", "description": "Detectada en recepción"},
    )
    assert response.status_code == 200
    assert response.json() == {
        "source": "reglas",
        "method": "5_porques",
        "five_whys": [
            "¿Qué ocurrió y dónde se detectó?",
            "¿Por qué se produjo esa situación?",
            "¿Por qué no se detectó a tiempo?",
            "¿Por qué el control existente no lo evitó?",
            "¿Qué práctica o estándar falta y debe definirse?",
        ],
        "root_cause_guess": "Falta de estandarización del proceso y control insuficiente de registros.",
        "ishikawa_category": "metodo",
        "corrective_action": "Estandarizar y documentar el control relacionado con: Falla de temperatura.",
        "preventive_action": "Definir un control preventivo y verificar su eficacia en la próxima revisión.",
    }
    for payload in (
        {},
        {"title": ""},
        {"title": "   "},
        {"title": None},
        {"description": "solo desc"},
    ):
        assert api_client.post("/api/assistant/root-cause", json=payload).status_code == 422, payload


def test_assistant_fmt_helper():
    from app.assistant import fmt

    assert fmt(75.0) == "75"
    assert fmt(75) == "75"
    assert fmt(75.5) == "75.5"
    assert fmt(54.2857) == "54.3"


# ---------------------------------------------------------------------------
# S4 - Schema and migration 011 contract
# ---------------------------------------------------------------------------

_PHASE3_TABLE_COLUMNS = {
    "training_records": [
        "id UUID PRIMARY KEY DEFAULT gen_random_uuid()",
        "owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE",
        "course_name TEXT NOT NULL",
        "participant_name TEXT NOT NULL",
        "role TEXT",
        "category TEXT",
        "modality TEXT DEFAULT 'presencial' CHECK (modality IN ('presencial', 'virtual', 'mixta'))",
        "provider TEXT",
        "planned_date DATE",
        "completion_date DATE",
        "hours INTEGER NOT NULL DEFAULT 0 CHECK (hours >= 0)",
        "status TEXT DEFAULT 'planificado' CHECK (status IN ('planificado', 'en_curso', 'completado', 'cancelado'))",
        "score INTEGER CHECK (score >= 0 AND score <= 100)",
        "certificate_url TEXT",
        "observations TEXT",
        "created_at TIMESTAMPTZ DEFAULT now()",
        "updated_at TIMESTAMPTZ DEFAULT now()",
    ],
    "document_acknowledgments": [
        "id UUID PRIMARY KEY DEFAULT gen_random_uuid()",
        "owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE",
        "document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE",
        "reader_name TEXT NOT NULL",
        "reader_email TEXT",
        "notes TEXT",
        "acknowledged_at TIMESTAMPTZ NOT NULL DEFAULT now()",
    ],
}


def test_migration_011_and_base_schema_contract():
    repo = Path(__file__).resolve().parents[2]
    schema = (repo / "backend/supabase_schema.sql").read_text()
    migration = (repo / "supabase/migrations/011_roadmap_phase3.sql").read_text()

    for table, columns in _PHASE3_TABLE_COLUMNS.items():
        assert f"CREATE TABLE IF NOT EXISTS public.{table}" in migration, (
            f"migration missing table {table}"
        )
        assert (
            f"CREATE TABLE IF NOT EXISTS {table}" in schema
            or f"CREATE TABLE IF NOT EXISTS public.{table}" in schema
        ), f"schema missing table {table}"
        for column in columns:
            assert column in migration, f"migration {table}: {column}"
            assert column in schema, f"schema {table}: {column}"

        assert f"CREATE INDEX IF NOT EXISTS {table}_owner_id_idx" in migration
        assert f"CREATE INDEX IF NOT EXISTS {table}_owner_id_idx" in schema
        assert f"ALTER TABLE public.{table} ENABLE ROW LEVEL SECURITY" in migration
        for action in ("select", "insert", "update", "delete"):
            policy = f"{table}_{action}_own"
            assert f'DROP POLICY IF EXISTS "{policy}"' in migration
            assert f'CREATE POLICY "{policy}"' in migration
            assert f'DROP POLICY IF EXISTS "{policy}"' in schema
            assert f'CREATE POLICY "{policy}"' in schema

    assert (
        "CREATE INDEX IF NOT EXISTS document_acknowledgments_document_id_idx"
        in migration
    )
    assert (
        "CREATE INDEX IF NOT EXISTS document_acknowledgments_document_id_idx"
        in schema
    )

    i_training = migration.index("CREATE TABLE IF NOT EXISTS public.training_records")
    i_acks = migration.index(
        "CREATE TABLE IF NOT EXISTS public.document_acknowledgments"
    )
    assert i_training < i_acks

    # Idempotency markers: 2 tables and 8 policies.
    assert migration.count("CREATE TABLE IF NOT EXISTS") == 2
    assert migration.count("DROP POLICY IF EXISTS") == 8
    assert migration.count("CREATE POLICY ") == 8
    assert "ALTER TABLE IF EXISTS" not in migration
