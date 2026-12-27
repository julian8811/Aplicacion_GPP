"""Independent regression probes for gpp-logic-hardening S1/S3 rules."""
import io
import os

import pytest
from openpyxl import load_workbook

from app.api.matrices import MATRIZ_PA, MATRIZ_PO
from app.pdf_generator import crear_pdf_auditoria, _compute_pa_breakdown, _compute_po_breakdown
from app.email.resend_client import resend_client as resend_singleton
from test_ownership import api_client, seed_db, fake_db, OWNER, _pdf_text  # noqa: F401


def _ratings(matrix, rating):
    return {a: {q["id"]: rating for cats in c.values() for q in cats} for a, c in matrix.items()}


def test_probe_pdf_accented_breakdown_and_labels():
    pa = {aspect: {q["id"]: i + 1 for cats in MATRIZ_PA[aspect].values() for q in cats} for i, aspect in enumerate(MATRIZ_PA)}
    po = {aspect: {q["id"]: i + 2 for cats in MATRIZ_PO[aspect].values() for q in cats} for i, aspect in enumerate(MATRIZ_PO)}
    assert _compute_pa_breakdown(pa) == {
        "Planeación": pytest.approx(20),
        "Organización": pytest.approx(40),
        "Dirección": pytest.approx(60),
        "Control": pytest.approx(80),
    }
    assert _compute_po_breakdown(po)["Logística Externa"] == pytest.approx(80)
    assert all(v == 0 for v in _compute_po_breakdown({}).values())
    text = _pdf_text(crear_pdf_auditoria(
        nombre_est="E",
        fecha="2026-05-01",
        resultados={"general": {"porcentaje": 50}, "pa": {"porcentaje": 50}, "po": {"porcentaje": 60}},
        evals_pa=pa,
        evals_po=po,
        matriz_pa=MATRIZ_PA,
        matriz_po=MATRIZ_PO,
        action_plans=[{"element": "Elem", "action": "Accion", "responsible": "Resp", "due_date": "2026-06-01"}],
    ))
    for s in (
        "Planeación", "Organización", "Dirección", "Control",
        "Logística de Compras", "Gestión de Producción", "Logística Externa",
        "Elem", "Accion", "Resp", "2026-06-01",
    ):
        assert s in text


def test_probe_excel_action_plan_ui_and_fallback_fields(api_client, seed_db):
    seed_db.tables["action_plans"] = [
        {"id": "ui", "owner_id": "user-a", "evaluation_id": "ev-own", "element": "E-UI", "action": "A-UI", "responsible": "R-UI", "due_date": "2026-07-15", "status": "pendiente"},
        {"id": "leg", "owner_id": "user-a", "evaluation_id": "ev-own", "title": "T-LEG", "description": "D-LEG", "responsible": "R-LEG", "deadline": "2026-08-08", "status": "pendiente"},
    ]
    r = api_client.get("/api/export/excel/ev-own")
    assert r.status_code == 200
    rows = [tuple(row) for row in load_workbook(io.BytesIO(r.content))["Planes de Acción"].iter_rows(min_row=3, max_row=4, values_only=True)]
    ui = [row for row in rows if "A-UI" in row][0]
    leg = [row for row in rows if "D-LEG" in row][0]
    assert {"A-UI", "E-UI", "R-UI", "2026-07-15"} <= set(ui)
    assert {"T-LEG", "D-LEG", "R-LEG", "2026-08-08"} <= set(leg)


def test_probe_action_plan_filters_null_update_and_reminders(api_client, seed_db, fake_db, monkeypatch):
    sent = []

    def fake_send(email, plans):
        sent.append((email, plans))
        return {"success": True, "message_id": "m"}

    monkeypatch.setattr(resend_singleton, "send_action_plan_reminder", fake_send, raising=False)
    fake_db.tables["action_plans"] = [
        {"id": "past", "owner_id": "user-a", "status": "pendiente", "due_date": "2020-01-01"},
        {"id": "past-done", "owner_id": "user-a", "status": "Completada", "due_date": "2020-01-01"},
        {"id": "clear", "owner_id": "user-a", "element": "E", "action": "A", "responsible": "R", "due_date": "2027-08-01", "status": "pendiente"},
    ]
    assert [p["id"] for p in api_client.get("/api/action-plans", params={"overdue": "true"}).json()] == ["past"]
    r = api_client.put("/api/action-plans/clear", json={"due_date": None})
    assert r.status_code == 200 and r.json()["due_date"] is None and r.json()["responsible"] == "R"
    assert sent == []
    r = api_client.put("/api/action-plans/clear", json={"responsible": None, "due_date": "2027-09-01"})
    assert r.status_code == 200 and len(sent) == 1
    r = api_client.put("/api/action-plans/clear", json={"status": " COMPLETADA "})
    assert r.status_code == 200 and len(sent) == 1
    fake_db.tables["profiles"][0]["notification_preferences"] = {"action_plan_reminders": False}
    r = api_client.put("/api/action-plans/clear", json={"due_date": "2027-10-01"})
    assert r.status_code == 200 and len(sent) == 1
    r = api_client.post("/api/action-plans", json={"title": "No due", "action": "X"})
    assert r.status_code == 200 and len(sent) == 1


def test_probe_drafts_isolation_traversal_and_no_path(api_client, fake_db, tmp_path, monkeypatch):
    import app.api.drafts as drafts_module
    from app.core.dependencies import get_current_user
    from main import app

    root = tmp_path / "drafts"
    root.mkdir(parents=True)
    (root / "legacy.json").write_text('{"legacy": true}')
    monkeypatch.setattr(drafts_module, "DRAFTS_DIR", str(root), raising=False)
    r = api_client.post("/api/drafts", json={"pa_values": {"PLANEACIÓN": {"q": 4}}})
    assert r.status_code == 200 and set(r.json()) == {"filename"}
    fn = r.json()["filename"]
    assert (root / "user-a" / fn).exists() and not (root / fn).exists()
    assert api_client.get("/api/drafts/legacy.json").status_code == 404
    assert api_client.get(f"/api/drafts/{fn}").status_code == 200
    for bad in ("..%2Flegacy.json", "..%5Clegacy.json", "nested%2Flegacy.json"):
        assert api_client.get(f"/api/drafts/{bad}").status_code in (400, 404)
    link = root / "user-a" / "evil.json"
    try:
        os.symlink(root / "legacy.json", link)
    except OSError:
        pass
    else:
        assert api_client.get("/api/drafts/evil.json").status_code == 400
        link.unlink()
    app.dependency_overrides[get_current_user] = lambda: {"id": "user-b", "email": "b@example.com", "role": "owner"}
    try:
        assert api_client.get(f"/api/drafts/{fn}").status_code == 404
        assert api_client.get("/api/drafts").json() == []
    finally:
        app.dependency_overrides[get_current_user] = lambda: dict(OWNER)


def test_probe_notifications_recipient_rules(api_client, seed_db, fake_db, monkeypatch):
    sent = []

    def fake_welcome(email, name, establishment="GPP"):
        sent.append(email)
        return {"success": True, "message_id": "m"}

    monkeypatch.setattr(resend_singleton, "send_welcome_email", fake_welcome, raising=False)
    assert api_client.post("/api/notifications/test", json={"email": " OWNER@Example.com "}).status_code == 200
    assert sent == ["OWNER@Example.com"]
    assert api_client.post("/api/notifications/test", json={"email": "attacker@evil.test"}).status_code == 403
    assert api_client.post("/api/notifications/test", json={"email": "   "}).status_code == 403
    assert len(sent) == 1
    fake_db.tables["profiles"][0]["role"] = "admin"
    assert api_client.post("/api/notifications/test", json={"email": "other@example.com"}).status_code == 200
    assert sent[-1] == "other@example.com"


def test_probe_comparison_nullable_and_establishment_default(api_client, seed_db, fake_db):
    fake_db.tables["evaluations"].append({
        "id": "zero", "owner_id": "user-a", "fecha": "2026-02-01",
        "general_pct": 0, "pa_pct": 0, "po_pct": 0,
        "evaluaciones_pa": {}, "evaluaciones_po": {},
    })
    r = api_client.get("/api/comparison/zero/ev-own")
    assert r.status_code == 200
    assert all(row["delta_pct"] is None for row in r.json()["pa_comparison"] + r.json()["po_comparison"])
    r = api_client.post("/api/evaluations", json={"general_pct": 0, "pa_pct": 0, "po_pct": 0})
    assert r.status_code == 200 and r.json()["establishment_name"] == seed_db.tables["profiles"][0]["establishment_name"]
    r = api_client.post("/api/evaluations", json={"general_pct": 0, "pa_pct": 0, "po_pct": 0, "establishment_name": "Sede X"})
    assert r.json()["establishment_name"] == "Sede X"
