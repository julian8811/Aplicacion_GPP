"""Tests for roadmap phase 2: risks, nonconformities, audits, documents, suppliers."""
from pathlib import Path

import pytest

from test_ownership import (  # noqa: F401
    api_client,
    fake_db,
    OWNER,
)


def _seed_processes(fake_db):
    fake_db.tables["processes"] = [
        {"id": "proc-own", "owner_id": "user-a", "name": "Propio"},
        {"id": "proc-other", "owner_id": "user-b", "name": "Ajeno"},
    ]


def _seed_audits(fake_db):
    fake_db.tables["audits"] = [
        {"id": "audit-own", "owner_id": "user-a", "title": "Auditoría propia"},
        {"id": "audit-other", "owner_id": "user-b", "title": "Auditoría ajena"},
    ]


def _seed_nonconformities(fake_db):
    fake_db.tables["nonconformities"] = [
        {"id": "nc-own", "owner_id": "user-a", "title": "NC propia"},
        {"id": "nc-other", "owner_id": "user-b", "title": "NC ajena"},
    ]


# ---------------------------------------------------------------------------
# S1 - Risks
# ---------------------------------------------------------------------------

def test_risks_create_defaults_and_computed_fields(api_client, fake_db):
    response = api_client.post("/api/risks", json={"title": "Riesgo base"})
    assert response.status_code == 200
    body = response.json()
    assert body["title"] == "Riesgo base"
    assert body["type"] == "riesgo"
    assert body["probability"] == 3
    assert body["impact"] == 3
    assert body["status"] == "abierto"
    assert body["owner_id"] == OWNER["id"]
    assert body["inherent_score"] == 9
    assert body["risk_level"] == "alto"
    assert body["residual_score"] is None
    assert body["residual_level"] is None
    assert body.get("process_id") is None
    stored = [r for r in fake_db.tables["risks"] if r["id"] == body["id"]][0]
    assert stored["owner_id"] == OWNER["id"]
    assert stored["type"] == "riesgo"
    assert stored["probability"] == 3
    assert stored["impact"] == 3
    assert stored["status"] == "abierto"


def test_risks_explicit_null_on_create_falls_back_to_defaults(api_client, fake_db):
    response = api_client.post(
        "/api/risks",
        json={
            "title": "Riesgo nulos",
            "type": None,
            "probability": None,
            "impact": None,
            "status": None,
            "description": None,
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert body["type"] == "riesgo"
    assert body["probability"] == 3
    assert body["impact"] == 3
    assert body["status"] == "abierto"
    assert body.get("description") is None


def test_risks_computed_levels_and_residual(api_client, fake_db):
    cases = [
        (4, 4, "critico", 16),
        (3, 4, "alto", 12),
        (3, 3, "alto", 9),
        (2, 3, "medio", 6),
        (1, 5, "medio", 5),
        (2, 2, "bajo", 4),
        (1, 1, "bajo", 1),
    ]
    created = []
    for probability, impact, level, score in cases:
        response = api_client.post(
            "/api/risks",
            json={"title": f"R{probability}x{impact}", "probability": probability, "impact": impact},
        )
        assert response.status_code == 200
        body = response.json()
        assert body["inherent_score"] == score
        assert body["risk_level"] == level
        assert body["residual_score"] is None
        assert body["residual_level"] is None
        created.append(body["id"])

    residual_cases = [
        (1, 4, "bajo", 4),
        (2, 4, "medio", 8),
        (3, 3, "alto", 9),
        (4, 4, "critico", 16),
    ]
    for rp, ri, level, score in residual_cases:
        response = api_client.post(
            "/api/risks",
            json={
                "title": f"Residual {rp}x{ri}",
                "probability": 1,
                "impact": 1,
                "residual_probability": rp,
                "residual_impact": ri,
            },
        )
        assert response.status_code == 200
        body = response.json()
        assert body["residual_score"] == score
        assert body["residual_level"] == level

    fetched = api_client.get(f"/api/risks/{created[0]}")
    assert fetched.status_code == 200
    assert fetched.json()["inherent_score"] == 16
    assert fetched.json()["risk_level"] == "critico"

    listed = api_client.get("/api/risks")
    assert listed.status_code == 200
    for item in listed.json():
        assert "inherent_score" in item
        assert "risk_level" in item
        assert "residual_score" in item
        assert "residual_level" in item


def test_risks_validation(api_client, fake_db):
    assert api_client.post("/api/risks", json={}).status_code == 422
    assert api_client.post("/api/risks", json={"title": ""}).status_code == 422
    assert api_client.post("/api/risks", json={"title": None}).status_code == 422
    assert api_client.post("/api/risks", json={"title": "X", "type": "otro"}).status_code == 422
    assert api_client.post("/api/risks", json={"title": "X", "status": "pendiente"}).status_code == 422
    assert api_client.post("/api/risks", json={"title": "X", "probability": 0}).status_code == 422
    assert api_client.post("/api/risks", json={"title": "X", "probability": 6}).status_code == 422
    assert api_client.post("/api/risks", json={"title": "X", "impact": 0}).status_code == 422
    assert api_client.post("/api/risks", json={"title": "X", "impact": 6}).status_code == 422
    assert api_client.post("/api/risks", json={"title": "X", "residual_probability": 6}).status_code == 422
    assert api_client.post("/api/risks", json={"title": "X", "residual_impact": 0}).status_code == 422
    assert fake_db.tables.get("risks", []) == []

    created = api_client.post("/api/risks", json={"title": "Valido", "probability": 2, "impact": 2}).json()
    rid = created["id"]
    assert api_client.put(f"/api/risks/{rid}", json={"probability": 0}).status_code == 422
    assert api_client.put(f"/api/risks/{rid}", json={"impact": 6}).status_code == 422
    assert api_client.put(f"/api/risks/{rid}", json={"type": "malo"}).status_code == 422
    assert api_client.put(f"/api/risks/{rid}", json={"status": "malo"}).status_code == 422
    assert api_client.put(f"/api/risks/{rid}", json={"residual_probability": 9}).status_code == 422
    assert api_client.put(f"/api/risks/{rid}", json={"title": ""}).status_code == 422

    for field in ("title", "type", "probability", "impact", "status"):
        response = api_client.put(f"/api/risks/{rid}", json={field: None})
        assert response.status_code == 422, field
    stored = [r for r in fake_db.tables["risks"] if r["id"] == rid][0]
    assert stored["title"] == "Valido"
    assert stored["type"] == "riesgo"
    assert stored["probability"] == 2
    assert stored["impact"] == 2
    assert stored["status"] == "abierto"


def test_risks_update_roundtrip_and_null_clearing(api_client, fake_db):
    _seed_processes(fake_db)
    created = api_client.post(
        "/api/risks",
        json={
            "title": "Riesgo completo",
            "description": "Desc",
            "type": "oportunidad",
            "category": "Calidad",
            "process_id": "proc-own",
            "probability": 4,
            "impact": 2,
            "mitigation": "Mitigar",
            "residual_probability": 2,
            "residual_impact": 2,
            "responsible": "Ana",
            "due_date": "2026-08-01",
            "status": "en_tratamiento",
        },
    )
    assert created.status_code == 200
    body = created.json()
    assert body["type"] == "oportunidad"
    assert body["process_id"] == "proc-own"
    assert body["inherent_score"] == 8
    assert body["risk_level"] == "medio"
    assert body["residual_score"] == 4
    assert body["residual_level"] == "bajo"

    rid = body["id"]
    updated = api_client.put(
        f"/api/risks/{rid}",
        json={
            "description": None,
            "category": None,
            "process_id": None,
            "mitigation": None,
            "residual_probability": None,
            "residual_impact": None,
            "responsible": None,
            "due_date": None,
            "probability": 5,
            "impact": 5,
            "status": "mitigado",
        },
    )
    assert updated.status_code == 200
    data = updated.json()
    for field in (
        "description",
        "category",
        "process_id",
        "mitigation",
        "residual_probability",
        "residual_impact",
        "responsible",
        "due_date",
    ):
        assert data[field] is None, field
    assert data["probability"] == 5
    assert data["impact"] == 5
    assert data["status"] == "mitigado"
    assert data["inherent_score"] == 25
    assert data["risk_level"] == "critico"
    assert data["residual_score"] is None
    assert data["residual_level"] is None
    assert data["title"] == "Riesgo completo"
    stored = [r for r in fake_db.tables["risks"] if r["id"] == rid][0]
    assert stored["description"] is None
    assert stored["process_id"] is None
    assert stored["responsible"] is None
    assert stored["residual_probability"] is None


def test_risks_ownership_and_list_ordering(api_client, fake_db):
    fake_db.tables["risks"] = [
        {"id": "r-old", "owner_id": "user-a", "title": "Viejo", "probability": 1, "impact": 1, "created_at": "2026-01-01T00:00:00+00:00"},
        {"id": "r-new", "owner_id": "user-a", "title": "Nuevo", "probability": 1, "impact": 1, "created_at": "2026-02-01T00:00:00+00:00"},
        {"id": "r-other", "owner_id": "user-b", "title": "Ajeno", "probability": 1, "impact": 1, "created_at": "2026-03-01T00:00:00+00:00"},
    ]
    listed = api_client.get("/api/risks")
    assert listed.status_code == 200
    assert [r["id"] for r in listed.json()] == ["r-new", "r-old"]
    assert all(r["owner_id"] == "user-a" for r in listed.json())

    assert api_client.get("/api/risks/r-other").status_code == 404
    assert api_client.put("/api/risks/r-other", json={"title": "Hack"}).status_code == 404
    assert api_client.delete("/api/risks/r-other").status_code == 404
    assert api_client.get("/api/risks/missing").status_code == 404
    assert [r for r in fake_db.tables["risks"] if r["id"] == "r-other"][0]["title"] == "Ajeno"

    assert api_client.delete("/api/risks/r-new").status_code == 200
    assert not [r for r in fake_db.tables["risks"] if r["id"] == "r-new"]
    assert api_client.get("/api/risks/r-new").status_code == 404


def test_risks_process_cross_owner_checks(api_client, fake_db):
    _seed_processes(fake_db)
    before = len(fake_db.tables.get("risks", []))
    response = api_client.post(
        "/api/risks", json={"title": "Ajeno", "process_id": "proc-other"}
    )
    assert response.status_code == 404
    assert len(fake_db.tables.get("risks", [])) == before

    created = api_client.post(
        "/api/risks", json={"title": "Propio", "process_id": "proc-own"}
    )
    assert created.status_code == 200
    rid = created.json()["id"]

    assert api_client.put(
        f"/api/risks/{rid}", json={"process_id": "proc-other"}
    ).status_code == 404
    stored = [r for r in fake_db.tables["risks"] if r["id"] == rid][0]
    assert stored["process_id"] == "proc-own"

    cleared = api_client.put(f"/api/risks/{rid}", json={"process_id": None})
    assert cleared.status_code == 200
    assert cleared.json()["process_id"] is None


# ---------------------------------------------------------------------------
# S2 - Nonconformities
# ---------------------------------------------------------------------------

def test_nonconformities_create_defaults_and_roundtrip(api_client, fake_db):
    _seed_processes(fake_db)
    _seed_audits(fake_db)

    base = api_client.post("/api/nonconformities", json={"title": "NC base"})
    assert base.status_code == 200
    body = base.json()
    assert body["source"] == "otro"
    assert body["severity"] == "media"
    assert body["status"] == "abierta"
    assert body["five_whys"] == []
    assert body["closed_at"] is None
    assert body["owner_id"] == OWNER["id"]
    assert body.get("audit_id") is None

    nulls = api_client.post(
        "/api/nonconformities",
        json={
            "title": "NC nulos",
            "source": None,
            "severity": None,
            "status": None,
            "five_whys": None,
        },
    )
    assert nulls.status_code == 200
    nbody = nulls.json()
    assert nbody["source"] == "otro"
    assert nbody["severity"] == "media"
    assert nbody["status"] == "abierta"
    assert nbody["five_whys"] == []

    full_payload = {
        "title": "NC completa",
        "description": "Descripción",
        "source": "auditoria",
        "severity": "alta",
        "status": "en_accion",
        "process_id": "proc-own",
        "audit_id": "audit-own",
        "root_cause_method": "5_porques",
        "root_cause": "Falta de control",
        "five_whys": ["a", "b", "c", "d", "e"],
        "ishikawa_category": "metodo",
        "corrective_action": "Corregir",
        "preventive_action": "Prevenir",
        "responsible": "Ana",
        "due_date": "2026-08-01",
        "verification_date": "2026-09-01",
        "effectiveness_check": "Verificado",
    }
    full = api_client.post("/api/nonconformities", json=full_payload)
    assert full.status_code == 200
    data = full.json()
    for key, value in full_payload.items():
        assert data[key] == value, key
    assert data["closed_at"] is None
    stored = [r for r in fake_db.tables["nonconformities"] if r["id"] == data["id"]][0]
    for key, value in full_payload.items():
        assert stored[key] == value, key


def test_nonconformities_validation(api_client, fake_db):
    assert api_client.post("/api/nonconformities", json={}).status_code == 422
    assert api_client.post("/api/nonconformities", json={"title": ""}).status_code == 422
    assert api_client.post("/api/nonconformities", json={"title": None}).status_code == 422
    bad_cases = [
        {"source": "desconocido"},
        {"severity": "critica"},
        {"status": "cerrado"},
        {"root_cause_method": "arbol"},
        {"ishikawa_category": "personas"},
        {"five_whys": "no-lista"},
    ]
    for extra in bad_cases:
        assert api_client.post(
            "/api/nonconformities", json={"title": "X", **extra}
        ).status_code == 422, extra

    created = api_client.post("/api/nonconformities", json={"title": "Valida"}).json()
    nid = created["id"]
    for field in ("title", "source", "severity", "status"):
        response = api_client.put(f"/api/nonconformities/{nid}", json={field: None})
        assert response.status_code == 422, field
    assert api_client.put(
        f"/api/nonconformities/{nid}", json={"severity": "extrema"}
    ).status_code == 422
    assert api_client.put(
        f"/api/nonconformities/{nid}", json={"status": "cerrada"}
    ).status_code == 200
    stored = [r for r in fake_db.tables["nonconformities"] if r["id"] == nid][0]
    assert stored["title"] == "Valida"
    assert stored["source"] == "otro"
    assert stored["severity"] == "media"


def test_nonconformities_update_roundtrip_and_null_clearing(api_client, fake_db):
    _seed_processes(fake_db)
    _seed_audits(fake_db)
    created = api_client.post(
        "/api/nonconformities",
        json={
            "title": "NC",
            "description": "D",
            "process_id": "proc-own",
            "audit_id": "audit-own",
            "root_cause_method": "ishikawa",
            "root_cause": "RC",
            "five_whys": ["1", "2"],
            "ishikawa_category": "mano_de_obra",
            "corrective_action": "CA",
            "preventive_action": "PA",
            "responsible": "Luis",
            "due_date": "2026-08-01",
            "verification_date": "2026-09-01",
            "effectiveness_check": "OK",
        },
    ).json()
    nid = created["id"]

    cleared = api_client.put(
        f"/api/nonconformities/{nid}",
        json={
            "description": None,
            "process_id": None,
            "audit_id": None,
            "root_cause_method": None,
            "root_cause": None,
            "five_whys": None,
            "ishikawa_category": None,
            "corrective_action": None,
            "preventive_action": None,
            "responsible": None,
            "due_date": None,
            "verification_date": None,
            "effectiveness_check": None,
        },
    )
    assert cleared.status_code == 200
    data = cleared.json()
    for field in (
        "description",
        "process_id",
        "audit_id",
        "root_cause_method",
        "root_cause",
        "ishikawa_category",
        "corrective_action",
        "preventive_action",
        "responsible",
        "due_date",
        "verification_date",
        "effectiveness_check",
    ):
        assert data[field] is None, field
    assert data["five_whys"] == []

    updated = api_client.put(
        f"/api/nonconformities/{nid}",
        json={"title": "NC editada", "five_whys": ["x", "y"], "severity": "baja"},
    )
    assert updated.status_code == 200
    assert updated.json()["title"] == "NC editada"
    assert updated.json()["five_whys"] == ["x", "y"]
    assert updated.json()["severity"] == "baja"
    assert updated.json()["source"] == "otro"


def test_nonconformities_ownership_and_list_ordering(api_client, fake_db):
    fake_db.tables["nonconformities"] = [
        {"id": "nc-old", "owner_id": "user-a", "title": "Vieja", "created_at": "2026-01-01T00:00:00+00:00"},
        {"id": "nc-new", "owner_id": "user-a", "title": "Nueva", "created_at": "2026-02-01T00:00:00+00:00"},
        {"id": "nc-other", "owner_id": "user-b", "title": "Ajena", "created_at": "2026-03-01T00:00:00+00:00"},
    ]
    listed = api_client.get("/api/nonconformities")
    assert listed.status_code == 200
    assert [r["id"] for r in listed.json()] == ["nc-new", "nc-old"]

    assert api_client.get("/api/nonconformities/nc-other").status_code == 404
    assert api_client.put("/api/nonconformities/nc-other", json={"title": "Hack"}).status_code == 404
    assert api_client.delete("/api/nonconformities/nc-other").status_code == 404
    assert api_client.get("/api/nonconformities/missing").status_code == 404
    assert [r for r in fake_db.tables["nonconformities"] if r["id"] == "nc-other"][0]["title"] == "Ajena"

    assert api_client.delete("/api/nonconformities/nc-new").status_code == 200
    assert not [r for r in fake_db.tables["nonconformities"] if r["id"] == "nc-new"]


def test_nonconformities_cross_owner_references(api_client, fake_db):
    _seed_processes(fake_db)
    _seed_audits(fake_db)
    before = len(fake_db.tables.get("nonconformities", []))
    assert api_client.post(
        "/api/nonconformities", json={"title": "X", "process_id": "proc-other"}
    ).status_code == 404
    assert api_client.post(
        "/api/nonconformities", json={"title": "X", "audit_id": "audit-other"}
    ).status_code == 404
    assert len(fake_db.tables.get("nonconformities", [])) == before

    created = api_client.post(
        "/api/nonconformities",
        json={"title": "X", "process_id": "proc-own", "audit_id": "audit-own"},
    )
    assert created.status_code == 200
    nid = created.json()["id"]
    assert api_client.put(
        f"/api/nonconformities/{nid}", json={"process_id": "proc-other"}
    ).status_code == 404
    assert api_client.put(
        f"/api/nonconformities/{nid}", json={"audit_id": "audit-other"}
    ).status_code == 404
    stored = [r for r in fake_db.tables["nonconformities"] if r["id"] == nid][0]
    assert stored["process_id"] == "proc-own"
    assert stored["audit_id"] == "audit-own"


def test_nonconformities_closed_at_rules(api_client, fake_db):
    open_nc = api_client.post("/api/nonconformities", json={"title": "Abierta"}).json()
    assert open_nc["closed_at"] is None

    closed_nc = api_client.post(
        "/api/nonconformities", json={"title": "Cerrada", "status": "cerrada"}
    ).json()
    assert isinstance(closed_nc["closed_at"], str) and closed_nc["closed_at"]
    nid = closed_nc["id"]

    # Updating without status keeps closed_at unchanged.
    kept = api_client.put(f"/api/nonconformities/{nid}", json={"responsible": "Ana"})
    assert kept.status_code == 200
    assert kept.json()["closed_at"] == closed_nc["closed_at"]

    # Any non-closed status clears closed_at.
    reopened = api_client.put(f"/api/nonconformities/{nid}", json={"status": "en_accion"})
    assert reopened.status_code == 200
    assert reopened.json()["closed_at"] is None

    # Closing again sets a fresh timestamp.
    reclosed = api_client.put(f"/api/nonconformities/{nid}", json={"status": "cerrada"})
    assert reclosed.status_code == 200
    assert isinstance(reclosed.json()["closed_at"], str) and reclosed.json()["closed_at"]

    # Existing closed_at is preserved when closing an already-stamped row.
    fake_db.tables["nonconformities"].append(
        {
            "id": "nc-preserve",
            "owner_id": "user-a",
            "title": "Preserva",
            "status": "en_accion",
            "closed_at": "2026-01-15T10:00:00+00:00",
        }
    )
    preserved = api_client.put(
        "/api/nonconformities/nc-preserve", json={"status": "cerrada"}
    )
    assert preserved.status_code == 200
    assert preserved.json()["closed_at"] == "2026-01-15T10:00:00+00:00"

    fake_db.tables["nonconformities"].append(
        {
            "id": "nc-stamp",
            "owner_id": "user-a",
            "title": "Sella",
            "status": "en_accion",
            "closed_at": None,
        }
    )
    stamped = api_client.put(
        "/api/nonconformities/nc-stamp", json={"status": "en_accion"}
    )
    assert stamped.status_code == 200
    assert stamped.json()["closed_at"] is None
    stamped = api_client.put(
        "/api/nonconformities/nc-stamp", json={"status": "cerrada"}
    )
    assert stamped.status_code == 200
    assert isinstance(stamped.json()["closed_at"], str) and stamped.json()["closed_at"]


# ---------------------------------------------------------------------------
# S3 - Audits and findings
# ---------------------------------------------------------------------------

def test_audits_crud_defaults_and_validation(api_client, fake_db):
    base = api_client.post("/api/audits", json={"title": "Auditoría"})
    assert base.status_code == 200
    body = base.json()
    assert body["status"] == "planificada"
    assert body["owner_id"] == OWNER["id"]
    assert body.get("planned_date") is None
    aid = body["id"]

    full_payload = {
        "title": "Auditoría completa",
        "scope": "Cocina",
        "criteria": "ISO 9001",
        "auditor": "Ana",
        "auditee": "Luis",
        "planned_date": "2026-07-01",
        "status": "en_curso",
        "conclusion": "Sin hallazgos críticos",
    }
    full = api_client.post("/api/audits", json=full_payload)
    assert full.status_code == 200
    for key, value in full_payload.items():
        assert full.json()[key] == value, key

    assert api_client.post("/api/audits", json={}).status_code == 422
    assert api_client.post("/api/audits", json={"title": ""}).status_code == 422
    assert api_client.post("/api/audits", json={"title": None}).status_code == 422
    assert api_client.post(
        "/api/audits", json={"title": "X", "status": "cancelada"}
    ).status_code == 422

    assert api_client.put(f"/api/audits/{aid}", json={"title": None}).status_code == 422
    assert api_client.put(f"/api/audits/{aid}", json={"status": None}).status_code == 422
    assert api_client.put(f"/api/audits/{aid}", json={"status": "otro"}).status_code == 422

    updated = api_client.put(
        f"/api/audits/{aid}",
        json={
            "scope": "Almacén",
            "criteria": "Norma",
            "auditor": "A",
            "auditee": "B",
            "planned_date": "2026-08-01",
            "conclusion": "OK",
            "status": "completada",
        },
    )
    assert updated.status_code == 200
    assert updated.json()["scope"] == "Almacén"
    assert updated.json()["status"] == "completada"
    assert updated.json()["planned_date"] == "2026-08-01"

    cleared = api_client.put(
        f"/api/audits/{aid}",
        json={
            "scope": None,
            "criteria": None,
            "auditor": None,
            "auditee": None,
            "planned_date": None,
            "conclusion": None,
        },
    )
    assert cleared.status_code == 200
    for field in ("scope", "criteria", "auditor", "auditee", "planned_date", "conclusion"):
        assert cleared.json()[field] is None, field
    assert cleared.json()["title"] == "Auditoría"


def test_audits_list_ordering_and_ownership(api_client, fake_db):
    fake_db.tables["audits"] = [
        {"id": "a-may", "owner_id": "user-a", "title": "Mayo", "planned_date": "2026-05-01", "created_at": "2026-05-01T00:00:00+00:00"},
        {"id": "a-jun-old", "owner_id": "user-a", "title": "Junio vieja", "planned_date": "2026-06-01", "created_at": "2026-06-01T00:00:00+00:00"},
        {"id": "a-jun-new", "owner_id": "user-a", "title": "Junio nueva", "planned_date": "2026-06-01", "created_at": "2026-06-02T00:00:00+00:00"},
        {"id": "a-other", "owner_id": "user-b", "title": "Ajena", "planned_date": "2026-07-01", "created_at": "2026-07-01T00:00:00+00:00"},
    ]
    listed = api_client.get("/api/audits")
    assert listed.status_code == 200
    assert [a["id"] for a in listed.json()] == ["a-jun-new", "a-jun-old", "a-may"]

    assert api_client.get("/api/audits/a-other").status_code == 404
    assert api_client.put("/api/audits/a-other", json={"title": "Hack"}).status_code == 404
    assert api_client.delete("/api/audits/a-other").status_code == 404
    assert [a for a in fake_db.tables["audits"] if a["id"] == "a-other"][0]["title"] == "Ajena"

    assert api_client.delete("/api/audits/a-may").status_code == 200
    assert not [a for a in fake_db.tables["audits"] if a["id"] == "a-may"]


def test_audit_findings_endpoints_defaults_validation_and_ownership(api_client, fake_db):
    _seed_audits(fake_db)
    _seed_nonconformities(fake_db)

    assert api_client.get("/api/audits/audit-other/findings").status_code == 404
    assert api_client.get("/api/audits/missing/findings").status_code == 404
    assert api_client.post(
        "/api/audits/audit-other/findings", json={"description": "Ajena"}
    ).status_code == 404
    assert api_client.post(
        "/api/audits/missing/findings", json={"description": "X"}
    ).status_code == 404

    created = api_client.post(
        "/api/audits/audit-own/findings", json={"description": "Hallazgo"}
    )
    assert created.status_code == 200
    fbody = created.json()
    assert fbody["audit_id"] == "audit-own"
    assert fbody["owner_id"] == OWNER["id"]
    assert fbody["finding_type"] == "observacion"
    assert fbody["severity"] == "media"
    assert fbody["status"] == "abierto"
    assert fbody.get("aspect") is None
    assert fbody.get("nonconformity_id") is None
    fid = fbody["id"]

    assert api_client.post(
        "/api/audits/audit-own/findings", json={}
    ).status_code == 422
    assert api_client.post(
        "/api/audits/audit-own/findings", json={"description": ""}
    ).status_code == 422
    for extra in (
        {"finding_type": "malo"},
        {"severity": "extrema"},
        {"status": "otro"},
    ):
        assert api_client.post(
            "/api/audits/audit-own/findings",
            json={"description": "X", **extra},
        ).status_code == 422, extra

    assert api_client.post(
        "/api/audits/audit-own/findings",
        json={"description": "X", "nonconformity_id": "nc-other"},
    ).status_code == 404

    linked = api_client.post(
        "/api/audits/audit-own/findings",
        json={
            "description": "Con NC",
            "aspect": "CONTROL",
            "finding_type": "no_conformidad",
            "severity": "alta",
            "evidence": "Foto",
            "status": "en_tratamiento",
            "nonconformity_id": "nc-own",
        },
    )
    assert linked.status_code == 200
    lbody = linked.json()
    assert lbody["aspect"] == "CONTROL"
    assert lbody["finding_type"] == "no_conformidad"
    assert lbody["severity"] == "alta"
    assert lbody["status"] == "en_tratamiento"
    assert lbody["nonconformity_id"] == "nc-own"
    lid = lbody["id"]

    # Update ownership and validation
    fake_db.tables["audit_findings"].append(
        {
            "id": "finding-foreign",
            "owner_id": "user-b",
            "audit_id": "audit-other",
            "description": "Ajena",
        }
    )
    assert api_client.put(
        "/api/audit-findings/finding-foreign", json={"description": "Hack"}
    ).status_code == 404
    assert api_client.delete("/api/audit-findings/finding-foreign").status_code == 404
    assert api_client.put(
        "/api/audit-findings/missing", json={"description": "X"}
    ).status_code == 404
    assert api_client.delete("/api/audit-findings/missing").status_code == 404

    for field in ("description", "finding_type", "severity", "status"):
        assert api_client.put(
            f"/api/audit-findings/{fid}", json={field: None}
        ).status_code == 422, field
    assert api_client.put(
        f"/api/audit-findings/{fid}", json={"finding_type": "malo"}
    ).status_code == 422
    assert api_client.put(
        f"/api/audit-findings/{fid}", json={"severity": "extrema"}
    ).status_code == 422
    assert api_client.put(
        f"/api/audit-findings/{fid}", json={"status": "otro"}
    ).status_code == 422
    assert api_client.put(
        f"/api/audit-findings/{fid}", json={"nonconformity_id": "nc-other"}
    ).status_code == 404

    updated = api_client.put(
        f"/api/audit-findings/{lid}",
        json={
            "aspect": None,
            "evidence": None,
            "nonconformity_id": None,
            "description": "Editado",
            "status": "cerrado",
        },
    )
    assert updated.status_code == 200
    ub = updated.json()
    assert ub["aspect"] is None
    assert ub["evidence"] is None
    assert ub["nonconformity_id"] is None
    assert ub["description"] == "Editado"
    assert ub["status"] == "cerrado"

    # GET findings lists owned audit findings created_at desc only.
    fake_db.tables["audit_findings"] = [
        {"id": "f-old", "owner_id": "user-a", "audit_id": "audit-own", "description": "Viejo", "created_at": "2026-01-01T00:00:00+00:00"},
        {"id": "f-new", "owner_id": "user-a", "audit_id": "audit-own", "description": "Nuevo", "created_at": "2026-02-01T00:00:00+00:00"},
        {"id": "f-foreign", "owner_id": "user-b", "audit_id": "audit-other", "description": "Ajeno", "created_at": "2026-03-01T00:00:00+00:00"},
        {"id": "f-other-audit", "owner_id": "user-a", "audit_id": "audit-second", "description": "Otro", "created_at": "2026-04-01T00:00:00+00:00"},
    ]
    listed = api_client.get("/api/audits/audit-own/findings")
    assert listed.status_code == 200
    assert [f["id"] for f in listed.json()] == ["f-new", "f-old"]

    assert api_client.delete("/api/audit-findings/f-foreign").status_code == 404
    assert api_client.delete("/api/audit-findings/f-new").status_code == 200
    assert not [f for f in fake_db.tables["audit_findings"] if f["id"] == "f-new"]


def test_audit_delete_cascades_own_findings(api_client, fake_db):
    fake_db.tables["audits"] = [
        {"id": "audit-own", "owner_id": "user-a", "title": "Propia"},
        {"id": "audit-keep", "owner_id": "user-a", "title": "Otra"},
        {"id": "audit-other", "owner_id": "user-b", "title": "Ajena"},
    ]
    fake_db.tables["audit_findings"] = [
        {"id": "f1", "owner_id": "user-a", "audit_id": "audit-own", "description": "1"},
        {"id": "f2", "owner_id": "user-a", "audit_id": "audit-own", "description": "2"},
        {"id": "f-keep", "owner_id": "user-a", "audit_id": "audit-keep", "description": "3"},
        {"id": "f-foreign", "owner_id": "user-b", "audit_id": "audit-other", "description": "4"},
    ]
    response = api_client.delete("/api/audits/audit-own")
    assert response.status_code == 200
    assert not [a for a in fake_db.tables["audits"] if a["id"] == "audit-own"]
    remaining_findings = {f["id"] for f in fake_db.tables["audit_findings"]}
    assert remaining_findings == {"f-keep", "f-foreign"}
    assert [a for a in fake_db.tables["audits"] if a["id"] == "audit-other"]


# ---------------------------------------------------------------------------
# S4 - Documents
# ---------------------------------------------------------------------------

def test_documents_create_defaults_validation_and_ownership(api_client, fake_db):
    _seed_processes(fake_db)

    base = api_client.post(
        "/api/documents", json={"code": "PR-01", "title": "Procedimiento"}
    )
    assert base.status_code == 200
    body = base.json()
    assert body["doc_type"] == "procedimiento"
    assert body["version"] == "1.0"
    assert body["status"] == "borrador"
    assert body["approved_at"] is None
    assert body["owner_id"] == OWNER["id"]
    did = body["id"]

    # Explicit null for non-nullable document fields rejected on create.
    for field in ("doc_type", "version", "status"):
        assert api_client.post(
            "/api/documents",
            json={"code": "PR-02", "title": "X", field: None},
        ).status_code == 422, field
    assert api_client.post("/api/documents", json={"code": None, "title": "X"}).status_code == 422
    assert api_client.post("/api/documents", json={"code": "X", "title": None}).status_code == 422
    assert api_client.post("/api/documents", json={"code": "", "title": "X"}).status_code == 422
    assert api_client.post("/api/documents", json={"code": "X", "title": ""}).status_code == 422
    assert api_client.post("/api/documents", json={"title": "X"}).status_code == 422
    assert api_client.post("/api/documents", json={"code": "X"}).status_code == 422
    assert api_client.post(
        "/api/documents", json={"code": "X", "title": "X", "doc_type": "malo"}
    ).status_code == 422
    assert api_client.post(
        "/api/documents", json={"code": "X", "title": "X", "status": "malo"}
    ).status_code == 422

    full_payload = {
        "code": "PO-01",
        "title": "Política",
        "doc_type": "politica",
        "aspect": "DIRECCIÓN",
        "process_id": "proc-own",
        "version": "2.0",
        "status": "en_revision",
        "description": "Desc",
        "content": "Contenido",
        "file_url": "https://example.com/doc.pdf",
        "approved_by": "Ana",
        "review_date": "2026-12-01",
    }
    full = api_client.post("/api/documents", json=full_payload)
    assert full.status_code == 200
    for key, value in full_payload.items():
        assert full.json()[key] == value, key
    assert full.json()["approved_at"] is None

    for field in ("code", "title", "doc_type", "version", "status"):
        assert api_client.put(
            f"/api/documents/{did}", json={field: None}
        ).status_code == 422, field
    assert api_client.put(
        f"/api/documents/{did}", json={"doc_type": "malo"}
    ).status_code == 422
    assert api_client.put(
        f"/api/documents/{did}", json={"status": "malo"}
    ).status_code == 422

    # Foreign process rejected on create and update.
    before = len(fake_db.tables.get("documents", []))
    assert api_client.post(
        "/api/documents",
        json={"code": "PR-99", "title": "Ajeno", "process_id": "proc-other"},
    ).status_code == 404
    assert len(fake_db.tables.get("documents", [])) == before
    assert api_client.put(
        f"/api/documents/{did}", json={"process_id": "proc-other"}
    ).status_code == 404

    # Nullable fields clear; process_id clears too.
    cleared = api_client.put(
        f"/api/documents/{did}",
        json={
            "aspect": None,
            "process_id": None,
            "description": None,
            "content": None,
            "file_url": None,
            "approved_by": None,
            "review_date": None,
        },
    )
    assert cleared.status_code == 200
    for field in (
        "aspect",
        "process_id",
        "description",
        "content",
        "file_url",
        "approved_by",
        "review_date",
    ):
        assert cleared.json()[field] is None, field

    fake_db.tables["documents"].append(
        {"id": "doc-foreign", "owner_id": "user-b", "code": "Z", "title": "Ajena", "status": "borrador"}
    )
    assert api_client.get("/api/documents/doc-foreign").status_code == 404
    assert api_client.put(
        "/api/documents/doc-foreign", json={"title": "Hack"}
    ).status_code == 404
    assert api_client.delete("/api/documents/doc-foreign").status_code == 404
    assert api_client.get("/api/documents/missing").status_code == 404
    assert [d for d in fake_db.tables["documents"] if d["id"] == "doc-foreign"][0]["title"] == "Ajena"

    assert api_client.delete(f"/api/documents/{did}").status_code == 200
    assert not [d for d in fake_db.tables["documents"] if d["id"] == did]


def test_documents_list_ordering(api_client, fake_db):
    fake_db.tables["documents"] = [
        {"id": "d-b", "owner_id": "user-a", "code": "B-01", "title": "B", "created_at": "2026-01-01T00:00:00+00:00"},
        {"id": "d-a-old", "owner_id": "user-a", "code": "A-01", "title": "A viejo", "created_at": "2026-01-01T00:00:00+00:00"},
        {"id": "d-a-new", "owner_id": "user-a", "code": "A-01", "title": "A nuevo", "created_at": "2026-02-01T00:00:00+00:00"},
        {"id": "d-other", "owner_id": "user-b", "code": "0-01", "title": "Ajeno", "created_at": "2026-03-01T00:00:00+00:00"},
    ]
    listed = api_client.get("/api/documents")
    assert listed.status_code == 200
    assert [d["id"] for d in listed.json()] == ["d-a-new", "d-a-old", "d-b"]


def test_documents_approval_rule_and_obsoletion(api_client, fake_db):
    # Create vigente sets approved_at and obsoletes other same-code own rows.
    fake_db.tables["documents"] = [
        {"id": "old-own", "owner_id": "user-a", "code": "PR-01", "title": "Old", "status": "vigente", "approved_at": "2026-01-01T00:00:00+00:00"},
        {"id": "other-code", "owner_id": "user-a", "code": "PR-02", "title": "Other", "status": "vigente", "approved_at": "2026-01-02T00:00:00+00:00"},
        {"id": "foreign-code", "owner_id": "user-b", "code": "PR-01", "title": "Foreign", "status": "vigente", "approved_at": "2026-01-03T00:00:00+00:00"},
    ]
    created = api_client.post(
        "/api/documents",
        json={"code": "PR-01", "title": "Nuevo", "status": "vigente"},
    )
    assert created.status_code == 200
    cbody = created.json()
    assert cbody["status"] == "vigente"
    assert isinstance(cbody["approved_at"], str) and cbody["approved_at"]
    rows = {d["id"]: d for d in fake_db.tables["documents"]}
    assert rows["old-own"]["status"] == "obsoleto"
    assert rows["old-own"]["approved_at"] == "2026-01-01T00:00:00+00:00"
    assert rows["other-code"]["status"] == "vigente"
    assert rows["foreign-code"]["status"] == "vigente"

    # borrador/en_revision clear approved_at; obsoleto preserves it; no status preserves it.
    fake_db.tables["documents"] = [
        {"id": "doc-x", "owner_id": "user-a", "code": "PR-10", "title": "X", "status": "vigente", "approved_at": "2026-01-05T00:00:00+00:00"},
    ]
    assert api_client.put(
        "/api/documents/doc-x", json={"status": "borrador"}
    ).json()["approved_at"] is None

    api_client.put("/api/documents/doc-x", json={"status": "vigente"})
    to_obsoleto = api_client.put("/api/documents/doc-x", json={"status": "obsoleto"})
    assert to_obsoleto.status_code == 200
    assert to_obsoleto.json()["status"] == "obsoleto"
    assert isinstance(to_obsoleto.json()["approved_at"], str) and to_obsoleto.json()["approved_at"]

    no_status = api_client.put("/api/documents/doc-x", json={"title": "X editado"})
    assert no_status.status_code == 200
    assert no_status.json()["approved_at"] == to_obsoleto.json()["approved_at"]

    cleared = api_client.put("/api/documents/doc-x", json={"status": "en_revision"})
    assert cleared.status_code == 200
    assert cleared.json()["approved_at"] is None

    # Update to vigente preserves existing approved_at and obsoletes siblings.
    fake_db.tables["documents"] = [
        {"id": "doc-main", "owner_id": "user-a", "code": "PR-20", "title": "Main", "status": "obsoleto", "approved_at": "2026-02-02T00:00:00+00:00"},
        {"id": "doc-sib", "owner_id": "user-a", "code": "PR-20", "title": "Sib", "status": "vigente", "approved_at": "2026-02-03T00:00:00+00:00"},
        {"id": "doc-other-code", "owner_id": "user-a", "code": "PR-21", "title": "Other", "status": "vigente", "approved_at": "2026-02-04T00:00:00+00:00"},
    ]
    promoted = api_client.put("/api/documents/doc-main", json={"status": "vigente"})
    assert promoted.status_code == 200
    assert promoted.json()["approved_at"] == "2026-02-02T00:00:00+00:00"
    rows = {d["id"]: d for d in fake_db.tables["documents"]}
    assert rows["doc-sib"]["status"] == "obsoleto"
    assert rows["doc-sib"]["approved_at"] == "2026-02-03T00:00:00+00:00"
    assert rows["doc-other-code"]["status"] == "vigente"

    # Newly promoted without prior approval gets now.
    fake_db.tables["documents"] = [
        {"id": "doc-fresh", "owner_id": "user-a", "code": "PR-30", "title": "Fresh", "status": "borrador", "approved_at": None},
    ]
    fresh = api_client.put("/api/documents/doc-fresh", json={"status": "vigente"})
    assert fresh.status_code == 200
    assert isinstance(fresh.json()["approved_at"], str) and fresh.json()["approved_at"]


def test_documents_new_version(api_client, fake_db):
    fake_db.tables["documents"] = [
        {
            "id": "doc-src",
            "owner_id": "user-a",
            "code": "PR-01",
            "title": "Procedimiento",
            "doc_type": "procedimiento",
            "aspect": "CONTROL",
            "process_id": "proc-own",
            "version": "1.0",
            "status": "vigente",
            "description": "Desc",
            "content": "Contenido",
            "file_url": "https://example.com/a.pdf",
            "approved_by": "Ana",
            "approved_at": "2026-01-01T00:00:00+00:00",
            "review_date": "2026-06-01",
        },
        {
            "id": "doc-nonstd",
            "owner_id": "user-a",
            "code": "PR-02",
            "title": "No estándar",
            "version": "v2",
            "status": "vigente",
            "approved_at": "2026-01-01T00:00:00+00:00",
        },
        {
            "id": "doc-foreign",
            "owner_id": "user-b",
            "code": "PR-03",
            "title": "Ajena",
            "version": "1.0",
            "status": "vigente",
        },
    ]

    response = api_client.post("/api/documents/doc-src/new-version")
    assert response.status_code == 200
    new = response.json()
    assert new["id"] != "doc-src"
    assert new["version"] == "1.1"
    assert new["status"] == "borrador"
    assert new["approved_by"] is None
    assert new["approved_at"] is None
    assert new["review_date"] is None
    assert new["owner_id"] == "user-a"
    for field in (
        "code",
        "title",
        "doc_type",
        "aspect",
        "process_id",
        "description",
        "content",
        "file_url",
    ):
        assert new[field] == [d for d in fake_db.tables["documents"] if d["id"] == "doc-src"][0][field], field

    rows = {d["id"]: d for d in fake_db.tables["documents"]}
    assert rows["doc-src"]["status"] == "obsoleto"
    assert rows["doc-src"]["approved_at"] == "2026-01-01T00:00:00+00:00"
    stored_new = rows[new["id"]]
    assert stored_new["version"] == "1.1"
    assert stored_new["status"] == "borrador"
    assert stored_new["approved_at"] is None

    nonstd = api_client.post("/api/documents/doc-nonstd/new-version")
    assert nonstd.status_code == 200
    assert nonstd.json()["version"] == "v2.1"

    # Numeric increment: 1.0 -> 1.1, 2.9 -> 2.10.
    fake_db.tables["documents"].append(
        {"id": "doc-twentynine", "owner_id": "user-a", "code": "PR-09", "title": "N", "version": "2.9", "status": "vigente"}
    )
    numeric = api_client.post("/api/documents/doc-twentynine/new-version")
    assert numeric.status_code == 200
    assert numeric.json()["version"] == "2.10"

    fake_db.tables["documents"].append(
        {"id": "doc-phase", "owner_id": "user-a", "code": "PR-10", "title": "P", "version": "2.0.1", "status": "vigente"}
    )
    phase = api_client.post("/api/documents/doc-phase/new-version")
    assert phase.status_code == 200
    assert phase.json()["version"] == "2.0.1.1"

    snapshot = [dict(row) for row in fake_db.tables["documents"]]
    assert api_client.post("/api/documents/doc-foreign/new-version").status_code == 404
    assert api_client.post("/api/documents/missing/new-version").status_code == 404
    assert fake_db.tables["documents"] == snapshot


# ---------------------------------------------------------------------------
# S5 - Suppliers
# ---------------------------------------------------------------------------

def test_suppliers_defaults_validation_and_computed(api_client, fake_db):
    base = api_client.post("/api/suppliers", json={"name": "Proveedor A"})
    assert base.status_code == 200
    body = base.json()
    assert body["quality_score"] == 3
    assert body["delivery_score"] == 3
    assert body["price_score"] == 3
    assert body["compliance_score"] == 3
    assert body["status"] == "en_evaluacion"
    assert body["overall_score"] == 3.0
    assert body["performance_pct"] == 60.0
    assert body["owner_id"] == OWNER["id"]
    sid = body["id"]

    nulls = api_client.post(
        "/api/suppliers",
        json={
            "name": "Proveedor nulos",
            "quality_score": None,
            "delivery_score": None,
            "price_score": None,
            "compliance_score": None,
            "status": None,
        },
    )
    assert nulls.status_code == 200
    nb = nulls.json()
    assert nb["quality_score"] == 3
    assert nb["status"] == "en_evaluacion"
    assert nb["overall_score"] == 3.0

    full_payload = {
        "name": "Proveedor B",
        "category": "Insumos",
        "contact": "c@example.com",
        "quality_score": 5,
        "delivery_score": 4,
        "price_score": 4,
        "compliance_score": 3,
        "status": "homologado",
        "evaluation_date": "2026-06-01",
        "next_evaluation_date": "2026-12-01",
        "observations": "Bueno",
    }
    full = api_client.post("/api/suppliers", json=full_payload)
    assert full.status_code == 200
    fb = full.json()
    for key, value in full_payload.items():
        assert fb[key] == value, key
    assert fb["overall_score"] == 4.0
    assert fb["performance_pct"] == 80.0

    three_quarter = api_client.post(
        "/api/suppliers",
        json={
            "name": "Proveedor C",
            "quality_score": 1,
            "delivery_score": 1,
            "price_score": 1,
            "compliance_score": 2,
        },
    )
    assert three_quarter.status_code == 200
    assert three_quarter.json()["overall_score"] == 1.3
    assert three_quarter.json()["performance_pct"] == 26.0

    five_four = api_client.post(
        "/api/suppliers",
        json={
            "name": "Proveedor D",
            "quality_score": 5,
            "delivery_score": 5,
            "price_score": 5,
            "compliance_score": 4,
        },
    )
    assert five_four.status_code == 200
    assert five_four.json()["overall_score"] == 4.8
    assert five_four.json()["performance_pct"] == 96.0

    assert api_client.post("/api/suppliers", json={}).status_code == 422
    assert api_client.post("/api/suppliers", json={"name": ""}).status_code == 422
    assert api_client.post("/api/suppliers", json={"name": None}).status_code == 422
    assert api_client.post(
        "/api/suppliers", json={"name": "X", "status": "desconocido"}
    ).status_code == 422
    for field in (
        "quality_score",
        "delivery_score",
        "price_score",
        "compliance_score",
    ):
        assert api_client.post(
            "/api/suppliers", json={"name": "X", field: 0}
        ).status_code == 422, field
        assert api_client.post(
            "/api/suppliers", json={"name": "X", field: 6}
        ).status_code == 422, field
        assert api_client.put(
            f"/api/suppliers/{sid}", json={field: 0}
        ).status_code == 422, field
        assert api_client.put(
            f"/api/suppliers/{sid}", json={field: 6}
        ).status_code == 422, field

    for field in (
        "name",
        "quality_score",
        "delivery_score",
        "price_score",
        "compliance_score",
        "status",
    ):
        assert api_client.put(
            f"/api/suppliers/{sid}", json={field: None}
        ).status_code == 422, field
    assert api_client.put(
        f"/api/suppliers/{sid}", json={"status": "otro"}
    ).status_code == 422
    stored = [r for r in fake_db.tables["suppliers"] if r["id"] == sid][0]
    assert stored["name"] == "Proveedor A"
    assert stored["status"] == "en_evaluacion"

    updated = api_client.put(
        f"/api/suppliers/{sid}",
        json={
            "category": "Servicios",
            "contact": "x@example.com",
            "quality_score": 5,
            "delivery_score": 5,
            "price_score": 5,
            "compliance_score": 5,
            "status": "suspendido",
            "evaluation_date": "2026-01-01",
            "next_evaluation_date": "2026-07-01",
            "observations": "Obs",
        },
    )
    assert updated.status_code == 200
    ub = updated.json()
    assert ub["overall_score"] == 5.0
    assert ub["performance_pct"] == 100.0
    assert ub["status"] == "suspendido"
    assert ub["observations"] == "Obs"

    cleared = api_client.put(
        f"/api/suppliers/{sid}",
        json={
            "category": None,
            "contact": None,
            "evaluation_date": None,
            "next_evaluation_date": None,
            "observations": None,
        },
    )
    assert cleared.status_code == 200
    for field in (
        "category",
        "contact",
        "evaluation_date",
        "next_evaluation_date",
        "observations",
    ):
        assert cleared.json()[field] is None, field

    fetched = api_client.get(f"/api/suppliers/{sid}")
    assert fetched.status_code == 200
    assert fetched.json()["overall_score"] == 5.0
    assert fetched.json()["performance_pct"] == 100.0


def test_suppliers_list_ordering_and_ownership(api_client, fake_db):
    fake_db.tables["suppliers"] = [
        {"id": "s-z", "owner_id": "user-a", "name": "Zeta", "quality_score": 3, "delivery_score": 3, "price_score": 3, "compliance_score": 3},
        {"id": "s-a", "owner_id": "user-a", "name": "Alfa", "quality_score": 3, "delivery_score": 3, "price_score": 3, "compliance_score": 3},
        {"id": "s-b", "owner_id": "user-a", "name": "Beta", "quality_score": 3, "delivery_score": 3, "price_score": 3, "compliance_score": 3},
        {"id": "s-other", "owner_id": "user-b", "name": "Ajeno", "quality_score": 3, "delivery_score": 3, "price_score": 3, "compliance_score": 3},
    ]
    listed = api_client.get("/api/suppliers")
    assert listed.status_code == 200
    assert [s["id"] for s in listed.json()] == ["s-a", "s-b", "s-z"]
    assert all("overall_score" in s and "performance_pct" in s for s in listed.json())

    assert api_client.get("/api/suppliers/s-other").status_code == 404
    assert api_client.put("/api/suppliers/s-other", json={"name": "Hack"}).status_code == 404
    assert api_client.delete("/api/suppliers/s-other").status_code == 404
    assert api_client.get("/api/suppliers/missing").status_code == 404
    assert [s for s in fake_db.tables["suppliers"] if s["id"] == "s-other"][0]["name"] == "Ajeno"

    assert api_client.delete("/api/suppliers/s-z").status_code == 200
    assert not [s for s in fake_db.tables["suppliers"] if s["id"] == "s-z"]


# ---------------------------------------------------------------------------
# S7 - Schema and migration 010 contract
# ---------------------------------------------------------------------------

_TABLE_COLUMNS = {
    "audits": [
        "id UUID PRIMARY KEY DEFAULT gen_random_uuid()",
        "owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE",
        "title TEXT NOT NULL",
        "scope TEXT",
        "criteria TEXT",
        "auditor TEXT",
        "auditee TEXT",
        "planned_date DATE",
        "status TEXT DEFAULT 'planificada' CHECK (status IN ('planificada', 'en_curso', 'completada'))",
        "conclusion TEXT",
        "created_at TIMESTAMPTZ DEFAULT now()",
        "updated_at TIMESTAMPTZ DEFAULT now()",
    ],
    "nonconformities": [
        "id UUID PRIMARY KEY DEFAULT gen_random_uuid()",
        "owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE",
        "title TEXT NOT NULL",
        "description TEXT",
        "source TEXT DEFAULT 'otro' CHECK (source IN ('auditoria', 'queja', 'autoevaluacion', 'indicador', 'proveedor', 'otro'))",
        "severity TEXT DEFAULT 'media' CHECK (severity IN ('alta', 'media', 'baja'))",
        "status TEXT DEFAULT 'abierta' CHECK (status IN ('abierta', 'en_analisis', 'en_accion', 'cerrada'))",
        "process_id UUID REFERENCES processes(id) ON DELETE SET NULL",
        "audit_id UUID REFERENCES audits(id) ON DELETE SET NULL",
        "root_cause_method TEXT CHECK (root_cause_method IN ('5_porques', 'ishikawa', 'otro'))",
        "root_cause TEXT",
        "five_whys JSONB DEFAULT '[]'::jsonb",
        "ishikawa_category TEXT CHECK (ishikawa_category IN ('mano_de_obra', 'metodo', 'maquina', 'material', 'medicion', 'medio_ambiente'))",
        "corrective_action TEXT",
        "preventive_action TEXT",
        "responsible TEXT",
        "due_date DATE",
        "verification_date DATE",
        "effectiveness_check TEXT",
        "closed_at TIMESTAMPTZ",
    ],
    "audit_findings": [
        "id UUID PRIMARY KEY DEFAULT gen_random_uuid()",
        "owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE",
        "audit_id UUID NOT NULL REFERENCES audits(id) ON DELETE CASCADE",
        "aspect TEXT",
        "finding_type TEXT DEFAULT 'observacion' CHECK (finding_type IN ('conformidad', 'no_conformidad', 'observacion', 'oportunidad'))",
        "severity TEXT DEFAULT 'media' CHECK (severity IN ('alta', 'media', 'baja'))",
        "description TEXT NOT NULL",
        "evidence TEXT",
        "status TEXT DEFAULT 'abierto' CHECK (status IN ('abierto', 'en_tratamiento', 'cerrado'))",
        "nonconformity_id UUID REFERENCES nonconformities(id) ON DELETE SET NULL",
    ],
    "risks": [
        "id UUID PRIMARY KEY DEFAULT gen_random_uuid()",
        "owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE",
        "title TEXT NOT NULL",
        "description TEXT",
        "type TEXT DEFAULT 'riesgo' CHECK (type IN ('riesgo', 'oportunidad'))",
        "category TEXT",
        "process_id UUID REFERENCES processes(id) ON DELETE SET NULL",
        "probability INTEGER NOT NULL DEFAULT 3 CHECK (probability >= 1 AND probability <= 5)",
        "impact INTEGER NOT NULL DEFAULT 3 CHECK (impact >= 1 AND impact <= 5)",
        "mitigation TEXT",
        "residual_probability INTEGER CHECK (residual_probability >= 1 AND residual_probability <= 5)",
        "residual_impact INTEGER CHECK (residual_impact >= 1 AND residual_impact <= 5)",
        "responsible TEXT",
        "due_date DATE",
        "status TEXT DEFAULT 'abierto' CHECK (status IN ('abierto', 'en_tratamiento', 'mitigado', 'cerrado'))",
    ],
    "documents": [
        "id UUID PRIMARY KEY DEFAULT gen_random_uuid()",
        "owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE",
        "code TEXT NOT NULL",
        "title TEXT NOT NULL",
        "doc_type TEXT DEFAULT 'procedimiento' CHECK (doc_type IN ('procedimiento', 'politica', 'formato', 'registro', 'instructivo'))",
        "aspect TEXT",
        "process_id UUID REFERENCES processes(id) ON DELETE SET NULL",
        "version TEXT NOT NULL DEFAULT '1.0'",
        "status TEXT DEFAULT 'borrador' CHECK (status IN ('borrador', 'en_revision', 'vigente', 'obsoleto'))",
        "description TEXT",
        "content TEXT",
        "file_url TEXT",
        "approved_by TEXT",
        "approved_at TIMESTAMPTZ",
        "review_date DATE",
    ],
    "suppliers": [
        "id UUID PRIMARY KEY DEFAULT gen_random_uuid()",
        "owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE",
        "name TEXT NOT NULL",
        "category TEXT",
        "contact TEXT",
        "quality_score INTEGER NOT NULL DEFAULT 3 CHECK (quality_score >= 1 AND quality_score <= 5)",
        "delivery_score INTEGER NOT NULL DEFAULT 3 CHECK (delivery_score >= 1 AND delivery_score <= 5)",
        "price_score INTEGER NOT NULL DEFAULT 3 CHECK (price_score >= 1 AND price_score <= 5)",
        "compliance_score INTEGER NOT NULL DEFAULT 3 CHECK (compliance_score >= 1 AND compliance_score <= 5)",
        "status TEXT DEFAULT 'en_evaluacion' CHECK (status IN ('homologado', 'en_evaluacion', 'rechazado', 'suspendido'))",
        "evaluation_date DATE",
        "next_evaluation_date DATE",
        "observations TEXT",
        "created_at TIMESTAMPTZ DEFAULT now()",
        "updated_at TIMESTAMPTZ DEFAULT now()",
    ],
}


def test_migration_010_and_base_schema_contract():
    repo = Path(__file__).resolve().parents[2]
    schema = (repo / "backend/supabase_schema.sql").read_text()
    migration = (repo / "supabase/migrations/010_roadmap_phase2.sql").read_text()

    for table, columns in _TABLE_COLUMNS.items():
        assert (
            f"CREATE TABLE IF NOT EXISTS public.{table}" in migration
        ), f"migration missing table {table}"
        assert (
            f"CREATE TABLE IF NOT EXISTS {table}" in schema
            or f"CREATE TABLE IF NOT EXISTS public.{table}" in schema
        ), f"schema missing table {table}"
        for column in columns:
            assert column in migration, f"migration {table}: {column}"
            assert column in schema, f"schema {table}: {column}"

        assert f"{table}_owner_id_idx" in migration
        assert f"{table}_owner_id_idx" in schema
        assert f"CREATE INDEX IF NOT EXISTS {table}_owner_id_idx" in migration

        assert f"ALTER TABLE public.{table} ENABLE ROW LEVEL SECURITY" in migration
        assert "ENABLE ROW LEVEL SECURITY" in schema
        for action in ("select", "insert", "update", "delete"):
            policy = f"{table}_{action}_own"
            assert f'DROP POLICY IF EXISTS "{policy}"' in migration
            assert f"CREATE POLICY \"{policy}\"" in migration
            assert f'DROP POLICY IF EXISTS "{policy}"' in schema
            assert f"CREATE POLICY \"{policy}\"" in schema

    assert "CREATE INDEX IF NOT EXISTS audit_findings_audit_id_idx" in migration
    assert "CREATE INDEX IF NOT EXISTS audit_findings_audit_id_idx" in schema

    # Dependency order in migration: audits -> nonconformities -> audit_findings.
    i_audits = migration.index("CREATE TABLE IF NOT EXISTS public.audits")
    i_nc = migration.index("CREATE TABLE IF NOT EXISTS public.nonconformities")
    i_findings = migration.index("CREATE TABLE IF NOT EXISTS public.audit_findings")
    i_risks = migration.index("CREATE TABLE IF NOT EXISTS public.risks")
    i_docs = migration.index("CREATE TABLE IF NOT EXISTS public.documents")
    i_suppliers = migration.index("CREATE TABLE IF NOT EXISTS public.suppliers")
    assert i_audits < i_nc < i_findings
    assert i_findings < i_risks < i_docs < i_suppliers

    # Idempotency markers.
    assert migration.count("DROP POLICY IF EXISTS") == 6 * 4
    assert migration.count("CREATE TABLE IF NOT EXISTS") == 6
    assert "ALTER TABLE IF EXISTS" not in migration
