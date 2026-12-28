"""Tests for roadmap phase 3B: sites/units and public self-assessment links."""
import re
from datetime import date, timedelta
from pathlib import Path

import pytest

from app.api.matrices import MATRIZ_PA, MATRIZ_PO
from test_ownership import (  # noqa: F401
    api_client,
    fake_db,
    seed_db,
    OWNER,
    PROFILE,
)


PA_ASPECTS = list(MATRIZ_PA.keys())
PO_ASPECTS = list(MATRIZ_PO.keys())
ALL_ASPECTS = PA_ASPECTS + PO_ASPECTS


def _first_question(matriz, aspect):
    first_category = next(iter(matriz[aspect].values()))
    return first_category[0]


def _seed_sites(fake_db):
    fake_db.tables["sites"] = [
        {
            "id": "site-a1",
            "owner_id": "user-a",
            "name": "Sede Norte",
            "code": "N1",
            "address": "Calle 1",
            "responsible": "Ana",
            "status": "activa",
            "created_at": "2026-01-01T00:00:00+00:00",
            "updated_at": "2026-01-01T00:00:00+00:00",
        },
        {
            "id": "site-a2",
            "owner_id": "user-a",
            "name": "Sede Centro",
            "code": None,
            "address": None,
            "responsible": None,
            "status": "inactiva",
            "created_at": "2026-02-01T00:00:00+00:00",
            "updated_at": "2026-02-01T00:00:00+00:00",
        },
        {
            "id": "site-foreign",
            "owner_id": "user-b",
            "name": "Ajena",
            "code": None,
            "address": None,
            "responsible": None,
            "status": "activa",
            "created_at": "2026-03-01T00:00:00+00:00",
            "updated_at": "2026-03-01T00:00:00+00:00",
        },
    ]


# ---------------------------------------------------------------------------
# S1 - Sites / units
# ---------------------------------------------------------------------------


def test_sites_create_defaults_full_roundtrip_and_owner_injection(api_client, fake_db):
    base = api_client.post("/api/sites", json={"name": "Sede Norte"})
    assert base.status_code == 200
    body = base.json()
    assert body["owner_id"] == OWNER["id"]
    assert body["name"] == "Sede Norte"
    assert body["status"] == "activa"
    for field in ("code", "address", "responsible"):
        assert body.get(field) is None, field

    # Explicit null on optional-with-default fields falls back to defaults.
    nulls = api_client.post(
        "/api/sites",
        json={
            "name": "Sede Null",
            "status": None,
            "code": None,
            "address": None,
            "responsible": None,
        },
    )
    assert nulls.status_code == 200
    assert nulls.json()["status"] == "activa"
    assert nulls.json()["owner_id"] == OWNER["id"]

    payload = {
        "name": "Sede Completa",
        "code": "SC-01",
        "address": "Carrera 10",
        "responsible": "María",
        "status": "inactiva",
        "owner_id": "user-b",
    }
    full = api_client.post("/api/sites", json=payload)
    assert full.status_code == 200
    created = full.json()
    assert created["owner_id"] == OWNER["id"]
    for key in ("name", "code", "address", "responsible", "status"):
        assert created[key] == payload[key], key

    fetched = api_client.get(f"/api/sites/{created['id']}")
    assert fetched.status_code == 200
    for key in ("name", "code", "address", "responsible", "status"):
        assert fetched.json()[key] == payload[key], key


def test_sites_validation(api_client, fake_db):
    assert api_client.post("/api/sites", json={}).status_code == 422
    for bad in (None, "", "   "):
        assert api_client.post("/api/sites", json={"name": bad}).status_code == 422, bad
    for bad_status in ("activo", "inactivo", "retirada"):
        assert (
            api_client.post(
                "/api/sites", json={"name": "Sede", "status": bad_status}
            ).status_code
            == 422
        )
    assert fake_db.tables.get("sites", []) == []

    created = api_client.post("/api/sites", json={"name": "Sede Base"}).json()
    sid = created["id"]
    for field in ("name", "status"):
        assert api_client.put(f"/api/sites/{sid}", json={field: None}).status_code == 422, field
    for bad in ("", "   "):
        assert api_client.put(f"/api/sites/{sid}", json={"name": bad}).status_code == 422
    assert api_client.put(f"/api/sites/{sid}", json={"status": "otro"}).status_code == 422


def test_sites_list_ordering_ownership_and_null_clearing(api_client, fake_db):
    _seed_sites(fake_db)
    listed = api_client.get("/api/sites")
    assert listed.status_code == 200
    assert [row["id"] for row in listed.json()] == ["site-a2", "site-a1"]
    assert all(row["owner_id"] == "user-a" for row in listed.json())

    assert api_client.get("/api/sites/site-foreign").status_code == 404
    assert api_client.put("/api/sites/site-foreign", json={"name": "Hack"}).status_code == 404
    assert api_client.delete("/api/sites/site-foreign").status_code == 404
    assert api_client.get("/api/sites/missing").status_code == 404
    assert api_client.delete("/api/sites/missing").status_code == 404

    updated = api_client.put(
        "/api/sites/site-a1",
        json={
            "code": None,
            "address": None,
            "responsible": None,
            "name": "Sede Norte Editada",
            "status": "inactiva",
        },
    )
    assert updated.status_code == 200
    body = updated.json()
    assert body["name"] == "Sede Norte Editada"
    assert body["status"] == "inactiva"
    for field in ("code", "address", "responsible"):
        assert body[field] is None, field

    unchanged = api_client.put("/api/sites/site-a1", json={})
    assert unchanged.status_code == 200
    assert unchanged.json()["name"] == "Sede Norte Editada"

    foreign = [r for r in fake_db.tables["sites"] if r["id"] == "site-foreign"][0]
    assert foreign["name"] == "Ajena"


def test_sites_delete_clears_own_evaluation_and_link_references(api_client, fake_db):
    _seed_sites(fake_db)
    fake_db.tables["evaluations"] = [
        {"id": "ev-own", "owner_id": "user-a", "site_id": "site-a1"},
        {"id": "ev-other-site", "owner_id": "user-a", "site_id": "site-a2"},
        {"id": "ev-foreign", "owner_id": "user-b", "site_id": "site-a1"},
    ]
    fake_db.tables["public_links"] = [
        {"id": "link-own", "owner_id": "user-a", "site_id": "site-a1", "token": "t1"},
        {"id": "link-other-site", "owner_id": "user-a", "site_id": "site-a2", "token": "t2"},
        {"id": "link-foreign", "owner_id": "user-b", "site_id": "site-a1", "token": "t3"},
    ]

    deleted = api_client.delete("/api/sites/site-a1")
    assert deleted.status_code == 200
    assert not [r for r in fake_db.tables["sites"] if r["id"] == "site-a1"]

    ev_own = [r for r in fake_db.tables["evaluations"] if r["id"] == "ev-own"][0]
    ev_other_site = [r for r in fake_db.tables["evaluations"] if r["id"] == "ev-other-site"][0]
    ev_foreign = [r for r in fake_db.tables["evaluations"] if r["id"] == "ev-foreign"][0]
    assert ev_own["site_id"] is None
    assert ev_other_site["site_id"] == "site-a2"
    # Only own rows are cleared in the fake-DB cascade parity.
    assert ev_foreign["site_id"] == "site-a1"

    link_own = [r for r in fake_db.tables["public_links"] if r["id"] == "link-own"][0]
    link_other = [r for r in fake_db.tables["public_links"] if r["id"] == "link-other-site"][0]
    link_foreign = [r for r in fake_db.tables["public_links"] if r["id"] == "link-foreign"][0]
    assert link_own["site_id"] is None
    assert link_other["site_id"] == "site-a2"
    assert link_foreign["site_id"] == "site-a1"


# ---------------------------------------------------------------------------
# S2 - Evaluations with optional site linkage
# ---------------------------------------------------------------------------


def test_evaluation_create_and_get_include_site_id(api_client, fake_db):
    _seed_sites(fake_db)
    response = api_client.post(
        "/api/evaluations",
        json={
            "general_pct": 80,
            "pa_pct": 80,
            "po_pct": 80,
            "establishment_name": "Sede Norte",
            "site_id": "site-a1",
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert body["site_id"] == "site-a1"
    assert body["owner_id"] == OWNER["id"]

    fetched = api_client.get(f"/api/evaluations/{body['id']}")
    assert fetched.status_code == 200
    assert fetched.json()["site_id"] == "site-a1"
    assert fetched.json()["establishment_name"] == "Sede Norte"
    assert "maturity" in fetched.json()

    listed = api_client.get("/api/evaluations")
    assert listed.status_code == 200
    assert listed.json()[0]["site_id"] == "site-a1"

    plain = api_client.post(
        "/api/evaluations",
        json={"general_pct": 10, "pa_pct": 10, "po_pct": 10},
    )
    assert plain.status_code == 200
    assert plain.json().get("site_id") is None


def test_evaluation_site_ownership_validation_create_and_update(api_client, fake_db):
    _seed_sites(fake_db)
    count_before = len(fake_db.tables.get("evaluations", []))

    foreign = api_client.post(
        "/api/evaluations",
        json={"general_pct": 50, "pa_pct": 50, "po_pct": 50, "site_id": "site-foreign"},
    )
    assert foreign.status_code == 404
    assert foreign.json()["detail"] == "Site not found"
    assert len(fake_db.tables.get("evaluations", [])) == count_before

    missing = api_client.post(
        "/api/evaluations",
        json={"general_pct": 50, "pa_pct": 50, "po_pct": 50, "site_id": "missing-site"},
    )
    assert missing.status_code == 404
    assert missing.json()["detail"] == "Site not found"

    created = api_client.post(
        "/api/evaluations",
        json={"general_pct": 50, "pa_pct": 50, "po_pct": 50},
    ).json()
    eid = created["id"]

    updated = api_client.put(f"/api/evaluations/{eid}", json={"site_id": "site-a2"})
    assert updated.status_code == 200
    assert updated.json()["site_id"] == "site-a2"
    assert updated.json()["general_pct"] == 50

    foreign_update = api_client.put(
        f"/api/evaluations/{eid}", json={"site_id": "site-foreign"}
    )
    assert foreign_update.status_code == 404
    assert foreign_update.json()["detail"] == "Site not found"
    stored = [r for r in fake_db.tables["evaluations"] if r["id"] == eid][0]
    assert stored["site_id"] == "site-a2"

    # Existing update behavior for other fields is preserved.
    other = api_client.put(f"/api/evaluations/{eid}", json={"general_pct": 88})
    assert other.status_code == 200
    assert other.json()["general_pct"] == 88
    assert other.json()["site_id"] == "site-a2"


# ---------------------------------------------------------------------------
# S3 - Owner /links endpoints
# ---------------------------------------------------------------------------


def _seed_link(db, **overrides):
    row = {
        "id": "link-1",
        "owner_id": "user-a",
        "token": "token-one",
        "label": "Encuesta Norte",
        "site_id": None,
        "status": "activa",
        "expires_at": None,
        "created_at": "2026-01-01T00:00:00+00:00",
        "updated_at": "2026-01-01T00:00:00+00:00",
    }
    row.update(overrides)
    db.tables.setdefault("public_links", []).append(row)
    return row


def test_links_create_defaults_token_generation_and_ignored_client_fields(api_client, fake_db):
    _seed_sites(fake_db)
    created = api_client.post(
        "/api/links",
        json={
            "label": "Autoevaluación",
            "token": "client-token",
            "owner_id": "user-b",
        },
    )
    assert created.status_code == 200
    body = created.json()
    assert body["owner_id"] == OWNER["id"]
    assert body["label"] == "Autoevaluación"
    assert body["status"] == "activa"
    assert body["site_id"] is None
    assert body["expires_at"] is None
    assert body["submissions_count"] == 0
    assert re.fullmatch(r"[0-9a-f]{32}", body["token"])
    assert body["token"] != "client-token"

    with_site = api_client.post(
        "/api/links",
        json={
            "label": "Sede Norte",
            "site_id": "site-a1",
            "expires_at": "2030-01-01",
        },
    )
    assert with_site.status_code == 200
    wb = with_site.json()
    assert wb["site_id"] == "site-a1"
    assert wb["expires_at"] == "2030-01-01"
    assert re.fullmatch(r"[0-9a-f]{32}", wb["token"])
    assert wb["token"] != body["token"]


def test_links_validation_and_site_ownership(api_client, fake_db):
    _seed_sites(fake_db)
    assert api_client.post("/api/links", json={}).status_code == 422
    for bad in (None, "", "   "):
        assert api_client.post("/api/links", json={"label": bad}).status_code == 422, bad
    assert (
        api_client.post("/api/links", json={"label": "X", "status": "inactiva"}).status_code
        == 422
    )

    for site_id in ("site-foreign", "missing-site"):
        response = api_client.post(
            "/api/links", json={"label": "X", "site_id": site_id}
        )
        assert response.status_code == 404
        assert response.json()["detail"] == "Site not found"
    assert fake_db.tables.get("public_links", []) == []

    created = api_client.post("/api/links", json={"label": "Base"}).json()
    lid = created["id"]
    for field in ("label", "status"):
        assert api_client.put(f"/api/links/{lid}", json={field: None}).status_code == 422, field
    assert api_client.put(f"/api/links/{lid}", json={"label": "   "}).status_code == 422
    assert api_client.put(f"/api/links/{lid}", json={"status": "pausada"}).status_code == 422
    for site_id in ("site-foreign", "missing-site"):
        response = api_client.put(f"/api/links/{lid}", json={"site_id": site_id})
        assert response.status_code == 404
        assert response.json()["detail"] == "Site not found"


def test_links_list_ordering_submissions_count_and_ownership(api_client, fake_db):
    _seed_link(fake_db, id="link-old", token="tok-old", created_at="2026-01-01T00:00:00+00:00")
    _seed_link(fake_db, id="link-new", token="tok-new", created_at="2026-03-01T00:00:00+00:00")
    _seed_link(
        fake_db,
        id="link-foreign",
        owner_id="user-b",
        token="tok-foreign",
        created_at="2026-04-01T00:00:00+00:00",
    )
    fake_db.tables["evaluations"] = [
        {"id": "ev1", "owner_id": "user-a", "public_link_id": "link-old"},
        {"id": "ev2", "owner_id": "user-a", "public_link_id": "link-old"},
        {"id": "ev3", "owner_id": "user-a", "public_link_id": "link-new"},
        {"id": "ev4", "owner_id": "user-b", "public_link_id": "link-old"},
    ]

    listed = api_client.get("/api/links")
    assert listed.status_code == 200
    rows = listed.json()
    assert [r["id"] for r in rows] == ["link-new", "link-old"]
    counts = {r["id"]: r["submissions_count"] for r in rows}
    assert counts == {"link-new": 1, "link-old": 2}

    fetched = api_client.get("/api/links/link-old")
    assert fetched.status_code == 200
    assert fetched.json()["submissions_count"] == 2

    assert api_client.get("/api/links/link-foreign").status_code == 404
    assert api_client.put("/api/links/link-foreign", json={"label": "Hack"}).status_code == 404
    assert api_client.delete("/api/links/link-foreign").status_code == 404
    assert api_client.get("/api/links/missing").status_code == 404


def test_links_update_roundtrip_and_nullable_clearing(api_client, fake_db):
    _seed_sites(fake_db)
    created = api_client.post(
        "/api/links",
        json={"label": "Original", "site_id": "site-a1", "expires_at": "2030-01-01"},
    ).json()
    lid = created["id"]
    fake_db.tables.setdefault("evaluations", []).append(
        {"id": "ev1", "owner_id": "user-a", "public_link_id": lid}
    )

    updated = api_client.put(
        f"/api/links/{lid}",
        json={
            "label": "Editada",
            "status": "revocada",
            "site_id": "site-a2",
            "expires_at": "2031-05-05",
        },
    )
    assert updated.status_code == 200
    body = updated.json()
    assert body["label"] == "Editada"
    assert body["status"] == "revocada"
    assert body["site_id"] == "site-a2"
    assert body["expires_at"] == "2031-05-05"
    assert body["submissions_count"] == 1
    assert body["token"] == created["token"]

    cleared = api_client.put(
        f"/api/links/{lid}", json={"site_id": None, "expires_at": None}
    )
    assert cleared.status_code == 200
    assert cleared.json()["site_id"] is None
    assert cleared.json()["expires_at"] is None
    assert cleared.json()["label"] == "Editada"
    assert cleared.json()["status"] == "revocada"

    unchanged = api_client.put(f"/api/links/{lid}", json={})
    assert unchanged.status_code == 200
    assert unchanged.json()["label"] == "Editada"
    assert unchanged.json()["submissions_count"] == 1


def test_links_regenerate_and_delete_cascade(api_client, fake_db):
    _seed_link(fake_db, id="link-1", token="tok-old", owner_id="user-a")
    _seed_link(fake_db, id="link-2", token="tok-two", owner_id="user-a")
    fake_db.tables["evaluations"] = [
        {"id": "ev1", "owner_id": "user-a", "public_link_id": "link-1"},
        {"id": "ev2", "owner_id": "user-a", "public_link_id": "link-2"},
        {"id": "ev-other", "owner_id": "user-b", "public_link_id": "link-1"},
    ]

    regenerated = api_client.post("/api/links/link-1/regenerate")
    assert regenerated.status_code == 200
    rb = regenerated.json()
    assert rb["id"] == "link-1"
    assert rb["token"] != "tok-old"
    assert re.fullmatch(r"[0-9a-f]{32}", rb["token"])
    assert rb["submissions_count"] == 1

    assert api_client.post("/api/links/link-foreign/regenerate").status_code == 404
    assert api_client.post("/api/links/missing/regenerate").status_code == 404

    deleted = api_client.delete("/api/links/link-1")
    assert deleted.status_code == 200
    assert not [r for r in fake_db.tables["public_links"] if r["id"] == "link-1"]
    ev1 = [r for r in fake_db.tables["evaluations"] if r["id"] == "ev1"][0]
    ev2 = [r for r in fake_db.tables["evaluations"] if r["id"] == "ev2"][0]
    ev_other = [r for r in fake_db.tables["evaluations"] if r["id"] == "ev-other"][0]
    assert ev1.get("public_link_id") is None
    assert ev2.get("public_link_id") == "link-2"
    # Only own rows are cleared in the fake-DB cascade parity.
    assert ev_other.get("public_link_id") == "link-1"


# ---------------------------------------------------------------------------
# S3 - Public endpoints (no auth)
# ---------------------------------------------------------------------------


def _seed_public_world(fake_db):
    _seed_sites(fake_db)
    fake_db.tables["profiles"] = [dict(PROFILE)]
    _seed_link(
        fake_db,
        id="link-public",
        owner_id="user-a",
        token="public-token",
        label="Autoevaluación Norte",
        site_id="site-a1",
    )


def test_public_get_link_shape_aspects_and_no_owner_leak(client, fake_db):
    _seed_public_world(fake_db)
    response = client.get("/api/public/links/public-token")
    assert response.status_code == 200
    body = response.json()
    assert set(body.keys()) == {"label", "establishment_name", "site_name", "aspects"}
    assert body["label"] == "Autoevaluación Norte"
    assert body["establishment_name"] == PROFILE["establishment_name"]
    assert body["site_name"] == "Sede Norte"
    assert "user-a" not in response.text
    assert "owner@example.com" not in response.text
    assert "public-token" not in response.text

    aspects = body["aspects"]
    assert [item["aspect"] for item in aspects] == ALL_ASPECTS
    assert [item["category"] for item in aspects] == ["PA"] * len(PA_ASPECTS) + [
        "PO"
    ] * len(PO_ASPECTS)
    for item in aspects:
        assert set(item.keys()) == {"aspect", "category", "question"}
        matriz = MATRIZ_PA if item["category"] == "PA" else MATRIZ_PO
        assert item["question"] == _first_question(matriz, item["aspect"])["pregunta"]
    assert aspects[0]["question"] == _first_question(MATRIZ_PA, PA_ASPECTS[0])["pregunta"]
    assert aspects[-1]["question"] == _first_question(MATRIZ_PO, PO_ASPECTS[-1])["pregunta"]


def test_public_get_link_best_effort_resolution_and_fallback(client, fake_db):
    _seed_link(
        fake_db,
        id="link-nosite",
        owner_id="user-a",
        token="tok-nosite",
        label="Solo etiqueta",
        site_id="site-missing",
    )
    # No profiles/sites seeded: lookups fail gracefully.
    response = client.get("/api/public/links/tok-nosite")
    assert response.status_code == 200
    body = response.json()
    assert body["label"] == "Solo etiqueta"
    assert body["establishment_name"] is None
    assert body["site_name"] is None


def test_public_get_link_missing_revoked_expired(client, fake_db):
    _seed_public_world(fake_db)
    _seed_link(
        fake_db,
        id="link-revoked",
        token="tok-revoked",
        status="revocada",
        label="Revocada",
    )
    yesterday = (date.today() - timedelta(days=1)).isoformat()
    today = date.today().isoformat()
    _seed_link(
        fake_db,
        id="link-expired",
        token="tok-expired",
        expires_at=yesterday,
        label="Expirada",
    )
    _seed_link(
        fake_db,
        id="link-today",
        token="tok-today",
        expires_at=today,
        label="Vigente hoy",
    )

    for token in ("missing-token", "tok-revoked", "tok-expired"):
        response = client.get(f"/api/public/links/{token}")
        assert response.status_code == 404, token
        assert response.json()["detail"] == "Link not found"
    assert client.get("/api/public/links/tok-today").status_code == 200


def test_public_submit_scoring_insert_and_no_owner_leak(client, fake_db):
    _seed_public_world(fake_db)
    scores = {
        "PLANEACIÓN": 5,
        "ORGANIZACIÓN": 4,
        "DIRECCIÓN": 3,
        "CONTROL": 2,
        "LOGÍSTICA DE COMPRAS": 1,
        "GESTIÓN DE PRODUCCIÓN": 0,
        "LOGÍSTICA EXTERNA": 5,
    }
    response = client.post(
        "/api/public/links/public-token/submit",
        json={"respondent_name": "  Ana Pérez  ", "scores": scores},
    )
    assert response.status_code == 200
    body = response.json()
    assert set(body.keys()) == {
        "evaluation_id",
        "general_pct",
        "pa_pct",
        "po_pct",
        "maturity_code",
        "maturity_label",
    }
    # PA aspect pcts: 100, 80, 60, 40 -> 70.0
    # PO aspect pcts: 20, 0, 100 -> 40.0
    # General: (100+80+60+40+20+0+100)/7 = 57.142857 -> 57.1
    assert body["pa_pct"] == 70.0
    assert body["po_pct"] == 40.0
    assert body["general_pct"] == 57.1
    assert body["maturity_code"] == "N3"
    assert body["maturity_label"] == "Definido"
    assert "user-a" not in response.text
    assert "owner@example.com" not in response.text
    assert "public-token" not in response.text

    evals = fake_db.tables["evaluations"]
    assert len(evals) == 1
    stored = evals[0]
    assert stored["id"] == body["evaluation_id"]
    assert stored["owner_id"] == "user-a"
    assert stored["establishment_name"] == "Sede Norte"
    assert stored["site_id"] == "site-a1"
    assert stored["public_link_id"] == "link-public"
    assert stored["respondent_name"] == "Ana Pérez"
    assert stored["general_pct"] == 57.1
    assert stored["pa_pct"] == 70.0
    assert stored["po_pct"] == 40.0
    for aspect in PA_ASPECTS:
        qid = _first_question(MATRIZ_PA, aspect)["id"]
        assert stored["evaluaciones_pa"][aspect] == {qid: scores[aspect]}
    assert set(stored["evaluaciones_pa"].keys()) == set(PA_ASPECTS)
    for aspect in PO_ASPECTS:
        qid = _first_question(MATRIZ_PO, aspect)["id"]
        assert stored["evaluaciones_po"][aspect] == {qid: scores[aspect]}
    assert set(stored["evaluaciones_po"].keys()) == set(PO_ASPECTS)


def test_public_submit_label_fallback_and_blank_respondent(client, fake_db):
    _seed_link(
        fake_db,
        id="link-label",
        owner_id="user-a",
        token="tok-label",
        label="Etiqueta Sola",
        site_id=None,
    )
    scores = {aspect: 5 for aspect in ALL_ASPECTS}
    response = client.post(
        "/api/public/links/tok-label/submit",
        json={"respondent_name": "   ", "scores": scores},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["general_pct"] == 100.0
    assert body["pa_pct"] == 100.0
    assert body["po_pct"] == 100.0
    assert body["maturity_code"] == "N5"
    stored = fake_db.tables["evaluations"][0]
    assert stored["establishment_name"] == "Etiqueta Sola"
    assert stored["site_id"] is None
    assert stored["respondent_name"] is None

    omitted = client.post(
        "/api/public/links/tok-label/submit", json={"scores": scores}
    )
    assert omitted.status_code == 200
    assert fake_db.tables["evaluations"][1]["respondent_name"] is None


def test_public_submit_validation_and_invalid_tokens(client, fake_db):
    _seed_public_world(fake_db)
    _seed_link(fake_db, id="link-revoked", token="tok-revoked", status="revocada")
    yesterday = (date.today() - timedelta(days=1)).isoformat()
    _seed_link(fake_db, id="link-expired", token="tok-expired", expires_at=yesterday)

    valid_scores = {aspect: 3 for aspect in ALL_ASPECTS}

    # Invalid tokens return 404 and insert nothing.
    for token in ("missing-token", "tok-revoked", "tok-expired"):
        response = client.post(
            f"/api/public/links/{token}/submit", json={"scores": valid_scores}
        )
        assert response.status_code == 404, token
        assert response.json()["detail"] == "Link not found"
    assert fake_db.tables.get("evaluations", []) == []

    # Missing/extra keys.
    missing_key = dict(valid_scores)
    missing_key.pop("CONTROL")
    extra_key = dict(valid_scores)
    extra_key["OTRO"] = 3
    bad_bodies = [
        {},
        {"scores": None},
        {"scores": missing_key},
        {"scores": extra_key},
        {"scores": {**valid_scores, "CONTROL": 6}},
        {"scores": {**valid_scores, "CONTROL": -1}},
        {"scores": {**valid_scores, "CONTROL": 3.5}},
        {"scores": {**valid_scores, "CONTROL": "3"}},
        {"scores": {**valid_scores, "CONTROL": True}},
        {"scores": valid_scores, "respondent_name": ["Ana"]},
    ]
    for payload in bad_bodies:
        response = client.post("/api/public/links/public-token/submit", json=payload)
        assert response.status_code == 422, payload
    assert fake_db.tables.get("evaluations", []) == []

    # Boundary scores 0 and 5 are accepted.
    boundary = {aspect: 0 for aspect in ALL_ASPECTS}
    boundary["PLANEACIÓN"] = 5
    ok = client.post("/api/public/links/public-token/submit", json={"scores": boundary})
    assert ok.status_code == 200
    assert ok.json()["maturity_code"] == "N1"


def test_regenerated_token_invalidates_old_public_token(api_client, client, fake_db):
    _seed_public_world(fake_db)
    assert client.get("/api/public/links/public-token").status_code == 200
    old_token = "public-token"

    regenerated = api_client.post("/api/links/link-public/regenerate")
    assert regenerated.status_code == 200
    new_token = regenerated.json()["token"]
    assert new_token != old_token

    assert client.get(f"/api/public/links/{old_token}").status_code == 404
    old_submit = client.post(
        f"/api/public/links/{old_token}/submit",
        json={"scores": {aspect: 4 for aspect in ALL_ASPECTS}},
    )
    assert old_submit.status_code == 404
    assert fake_db.tables.get("evaluations", []) == []
    assert client.get(f"/api/public/links/{new_token}").status_code == 200
    new_submit = client.post(
        f"/api/public/links/{new_token}/submit",
        json={"scores": {aspect: 4 for aspect in ALL_ASPECTS}},
    )
    assert new_submit.status_code == 200
    assert len(fake_db.tables["evaluations"]) == 1


def test_public_endpoints_do_not_require_auth(client, fake_db):
    _seed_public_world(fake_db)
    response = client.get("/api/public/links/public-token")
    assert response.status_code == 200
    submit = client.post(
        "/api/public/links/public-token/submit",
        json={"scores": {aspect: 4 for aspect in ALL_ASPECTS}},
    )
    assert submit.status_code == 200


# ---------------------------------------------------------------------------
# S4 - Schema and migration 012 contract
# ---------------------------------------------------------------------------


def test_migration_012_and_base_schema_contract():
    repo = Path(__file__).resolve().parents[2]
    schema = (repo / "backend/supabase_schema.sql").read_text()
    migration = (repo / "supabase/migrations/012_roadmap_phase3b.sql").read_text()

    table_columns = {
        "sites": [
            "id UUID PRIMARY KEY DEFAULT gen_random_uuid()",
            "owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE",
            "name TEXT NOT NULL",
            "code TEXT",
            "address TEXT",
            "responsible TEXT",
            "status TEXT DEFAULT 'activa' CHECK (status IN ('activa', 'inactiva'))",
            "created_at TIMESTAMPTZ DEFAULT now()",
            "updated_at TIMESTAMPTZ DEFAULT now()",
        ],
        "public_links": [
            "id UUID PRIMARY KEY DEFAULT gen_random_uuid()",
            "owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE",
            "token TEXT NOT NULL UNIQUE",
            "label TEXT NOT NULL",
            "site_id UUID REFERENCES PUBLIC_PREFIX_SITES(id) ON DELETE SET NULL",
            "status TEXT DEFAULT 'activa' CHECK (status IN ('activa', 'revocada'))",
            "expires_at DATE",
            "created_at TIMESTAMPTZ DEFAULT now()",
            "updated_at TIMESTAMPTZ DEFAULT now()",
        ],
    }

    for table, columns in table_columns.items():
        assert f"CREATE TABLE IF NOT EXISTS public.{table}" in migration, table
        assert f"CREATE TABLE IF NOT EXISTS {table}" in schema, table
        for column in columns:
            mig_column = column.replace("PUBLIC_PREFIX_SITES", "public.sites")
            schema_column = column.replace("PUBLIC_PREFIX_SITES", "sites")
            assert mig_column in migration, f"migration {table}: {mig_column}"
            assert schema_column in schema, f"schema {table}: {schema_column}"

        assert f"CREATE INDEX IF NOT EXISTS {table}_owner_id_idx" in migration
        assert f"CREATE INDEX IF NOT EXISTS {table}_owner_id_idx" in schema
        assert f"ALTER TABLE public.{table} ENABLE ROW LEVEL SECURITY" in migration
        assert f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY" in schema
        for action in ("select", "insert", "update", "delete"):
            policy = f"{table}_{action}_own"
            assert f'DROP POLICY IF EXISTS "{policy}"' in migration
            assert f'CREATE POLICY "{policy}"' in migration
            assert f'DROP POLICY IF EXISTS "{policy}"' in schema
            assert f'CREATE POLICY "{policy}"' in schema
        assert f'CREATE POLICY "{table}_select_own" ON {table}' in schema
        assert f'CREATE POLICY "{table}_select_own" ON public.{table}' in migration

    # Base schema defines sites/public_links before evaluations for FK validity.
    assert schema.index("CREATE TABLE IF NOT EXISTS sites") < schema.index(
        "CREATE TABLE IF NOT EXISTS public_links"
    )
    assert schema.index("CREATE TABLE IF NOT EXISTS public_links") < schema.index(
        "CREATE TABLE IF NOT EXISTS evaluations"
    )

    for column in (
        "site_id UUID",
        "public_link_id UUID",
        "respondent_name TEXT",
    ):
        assert f"ALTER TABLE public.evaluations ADD COLUMN IF NOT EXISTS {column}" in migration
        assert column in schema

    assert "evaluations_site_id_fkey" in migration
    assert "evaluations_public_link_id_fkey" in migration
    assert "FOREIGN KEY (site_id) REFERENCES public.sites(id) ON DELETE SET NULL" in migration
    assert (
        "FOREIGN KEY (public_link_id) REFERENCES public.public_links(id) ON DELETE SET NULL"
        in migration
    )
    assert "pg_constraint" in migration
    assert "ADD CONSTRAINT evaluations_site_id_fkey" in migration
    assert "ADD CONSTRAINT evaluations_public_link_id_fkey" in migration
    assert "CONSTRAINT evaluations_site_id_fkey" in schema
    assert "CONSTRAINT evaluations_public_link_id_fkey" in schema
    assert "REFERENCES sites(id) ON DELETE SET NULL" in schema
    assert "REFERENCES public_links(id) ON DELETE SET NULL" in schema

    # Idempotency + policy counts (2 tables, 8 policies).
    assert migration.count("CREATE TABLE IF NOT EXISTS") == 2
    assert migration.count("DROP POLICY IF EXISTS") == 8
    assert migration.count("CREATE POLICY ") == 8
    assert "DROP TABLE" not in migration
