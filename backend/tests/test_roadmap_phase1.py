"""Tests for roadmap phase 1: maturity, standards, processes, action plans, reports."""
import io
import pytest
from openpyxl import load_workbook

from app.api.matrices import MATRIZ_PA, MATRIZ_PO
from app.pdf_generator import crear_pdf_auditoria
from app.recomendaciones import MATRIZ_RECOMENDACIONES
from test_ownership import (  # noqa: F401
    api_client,
    seed_db,
    fake_db,
    OWNER,
    _pdf_text,
)

import app.api.pdf as pdf_module


# ---------------------------------------------------------------------------
# S1 - Maturity model
# ---------------------------------------------------------------------------

def test_maturity_level_boundaries():
    from app.maturity import build_maturity

    cases = [
        (0, 1, "N1", "Inicial", 2, "Básico", 20.0),
        (20, 1, "N1", "Inicial", 2, "Básico", 0.0),
        (20.1, 2, "N2", "Básico", 3, "Definido", 19.9),
        (40, 2, "N2", "Básico", 3, "Definido", 0.0),
        (45, 3, "N3", "Definido", 4, "Gestionado", 15.0),
        (60, 3, "N3", "Definido", 4, "Gestionado", 0.0),
        (65, 4, "N4", "Gestionado", 5, "Optimizado", 15.0),
        (80, 4, "N4", "Gestionado", 5, "Optimizado", 0.0),
        (80.1, 5, "N5", "Optimizado", None, None, None),
        (100, 5, "N5", "Optimizado", None, None, None),
    ]
    for pct, level, code, label, next_level, next_label, gap in cases:
        result = build_maturity(pct, {}, {})
        overall = result["overall"]
        assert overall["pct"] == pytest.approx(pct)
        assert overall["level"] == level, pct
        assert overall["code"] == code, pct
        assert overall["label"] == label, pct
        assert overall["description"]
        assert overall["next_level"] == next_level, pct
        assert overall["next_label"] == next_label, pct
        if gap is None:
            assert overall["gap_to_next"] is None
        else:
            assert overall["gap_to_next"] == pytest.approx(gap), pct
        assert isinstance(overall["next_action"], str) and overall["next_action"]
        assert result["by_aspect"] == {}


def test_maturity_by_aspect_uses_recommendation_catalog():
    from app.maturity import build_maturity

    result = build_maturity(
        35.0,
        {"PLANEACIÓN": 30.0},
        {"GESTIÓN DE PRODUCCIÓN": 90.0, "SIN MAPEO": 50.0},
    )
    assert set(result["by_aspect"]) == {"PLANEACIÓN", "GESTIÓN DE PRODUCCIÓN", "SIN MAPEO"}
    plan = result["by_aspect"]["PLANEACIÓN"]
    assert plan["pct"] == pytest.approx(30.0)
    assert plan["level"] == 2
    assert plan["code"] == "N2"
    assert plan["label"] == "Básico"
    assert plan["description"]
    assert plan["next_level"] == 3
    assert plan["next_label"] == "Definido"
    assert plan["gap_to_next"] == pytest.approx(10.0)
    assert plan["next_action"] == next(iter(MATRIZ_RECOMENDACIONES["PLANEACIÓN"].values()))

    top = result["by_aspect"]["GESTIÓN DE PRODUCCIÓN"]
    assert top["level"] == 5
    assert top["next_level"] is None
    assert top["next_label"] is None
    assert top["gap_to_next"] is None
    assert top["next_action"] == next(iter(MATRIZ_RECOMENDACIONES["GESTIÓN DE PRODUCCIÓN"].values()))

    unknown = result["by_aspect"]["SIN MAPEO"]
    assert unknown["level"] == 3
    assert isinstance(unknown["next_action"], str) and unknown["next_action"]


def test_evaluation_endpoint_includes_maturity(api_client, seed_db):
    response = api_client.get("/api/evaluations/ev-own")
    assert response.status_code == 200
    body = response.json()
    maturity = body["maturity"]
    assert maturity["overall"]["pct"] == pytest.approx(75.5)
    assert maturity["overall"]["level"] == 4
    assert maturity["overall"]["code"] == "N4"
    assert maturity["overall"]["label"] == "Gestionado"
    assert maturity["overall"]["next_level"] == 5
    assert maturity["overall"]["gap_to_next"] == pytest.approx(4.5)
    by_aspect = maturity["by_aspect"]
    assert by_aspect["PLANEACIÓN"]["pct"] == pytest.approx(80.0)
    assert by_aspect["PLANEACIÓN"]["code"] == "N4"
    assert by_aspect["LOGÍSTICA DE COMPRAS"]["pct"] == pytest.approx(60.0)
    assert by_aspect["LOGÍSTICA DE COMPRAS"]["code"] == "N3"
    assert by_aspect["CONTROL"]["pct"] == pytest.approx(0.0)
    assert by_aspect["CONTROL"]["gap_to_next"] == pytest.approx(20.0)


def test_evaluation_endpoint_preserves_existing_fields(api_client, seed_db):
    body = api_client.get("/api/evaluations/ev-own").json()
    assert body["priority"] == "BALANCED"
    assert body["pa_breakdown"]["PLANEACIÓN"] == pytest.approx(80.0)
    assert body["po_breakdown"]["LOGÍSTICA DE COMPRAS"] == pytest.approx(60.0)
    assert len(body["questions"]) == 2


# ---------------------------------------------------------------------------
# S5 - ISO 9001 referential standards
# ---------------------------------------------------------------------------

def test_standards_catalog_and_empty_data():
    from app.standards import build_compliance

    result = build_compliance({}, {})
    assert result["framework"] == "ISO 9001 (referencial)"
    assert result["overall_pct"] == 0.0
    chapters = result["chapters"]
    assert [c["code"] for c in chapters] == ["4", "5", "6", "7", "8", "9", "10"]
    titles = {c["code"]: c["title"] for c in chapters}
    assert titles == {
        "4": "Contexto de la organización",
        "5": "Liderazgo",
        "6": "Planificación",
        "7": "Apoyo",
        "8": "Operación",
        "9": "Evaluación del desempeño",
        "10": "Mejora",
    }
    for chapter in chapters:
        assert chapter["description"]
        assert chapter["compliance_pct"] == 0.0
        assert chapter["status"] == "Brecha"
        assert chapter["aspects"] == []


def test_standards_compliance_computed_from_breakdowns():
    from app.standards import build_compliance

    pa = {"PLANEACIÓN": 80.0, "ORGANIZACIÓN": 60.0, "DIRECCIÓN": 70.0, "CONTROL": 90.0}
    po = {"LOGÍSTICA DE COMPRAS": 50.0, "GESTIÓN DE PRODUCCIÓN": 85.0, "LOGÍSTICA EXTERNA": 40.0}
    result = build_compliance(pa, po)
    chapters = {c["code"]: c for c in result["chapters"]}

    assert result["overall_pct"] == pytest.approx(67.9)
    assert chapters["4"]["compliance_pct"] == pytest.approx(80.0)
    assert chapters["4"]["status"] == "Cumple"
    assert chapters["5"]["compliance_pct"] == pytest.approx(70.0)
    assert chapters["5"]["status"] == "Parcial"
    assert chapters["6"]["compliance_pct"] == pytest.approx(80.0)
    assert chapters["7"]["compliance_pct"] == pytest.approx(71.7)
    assert chapters["8"]["compliance_pct"] == pytest.approx(58.3)
    assert chapters["8"]["status"] == "Parcial"
    assert chapters["9"]["compliance_pct"] == pytest.approx(65.0)
    assert chapters["10"]["compliance_pct"] == pytest.approx(90.0)
    assert chapters["8"]["aspects"] == [
        {"aspect": "LOGÍSTICA DE COMPRAS", "pct": 50.0, "category": "PO"},
        {"aspect": "GESTIÓN DE PRODUCCIÓN", "pct": 85.0, "category": "PO"},
        {"aspect": "LOGÍSTICA EXTERNA", "pct": 40.0, "category": "PO"},
    ]


def test_standards_only_averages_present_aspects():
    from app.standards import build_compliance

    result = build_compliance({"PLANEACIÓN": 40.0}, {})
    chapters = {c["code"]: c for c in result["chapters"]}
    assert result["overall_pct"] == pytest.approx(40.0)
    assert chapters["4"]["compliance_pct"] == pytest.approx(40.0)
    assert chapters["5"]["compliance_pct"] == pytest.approx(40.0)
    assert chapters["5"]["status"] == "Brecha"
    assert chapters["5"]["aspects"] == [
        {"aspect": "PLANEACIÓN", "pct": 40.0, "category": "PA"}
    ]
    assert chapters["7"]["compliance_pct"] == 0.0
    assert chapters["7"]["aspects"] == []


def test_standards_endpoint_ownership_and_values(api_client, seed_db):
    assert api_client.get("/api/standards/ev-other").status_code == 404
    assert api_client.get("/api/standards/does-not-exist").status_code == 404

    response = api_client.get("/api/standards/ev-own")
    assert response.status_code == 200
    body = response.json()
    assert body["framework"] == "ISO 9001 (referencial)"
    assert body["overall_pct"] == pytest.approx(20.0)
    chapters = {c["code"]: c for c in body["chapters"]}
    assert chapters["4"]["compliance_pct"] == pytest.approx(80.0)
    assert chapters["4"]["status"] == "Cumple"
    assert chapters["5"]["compliance_pct"] == pytest.approx(26.7)
    assert chapters["5"]["status"] == "Brecha"
    assert chapters["8"]["compliance_pct"] == pytest.approx(20.0)
    assert any(
        a["aspect"] == "LOGÍSTICA DE COMPRAS" and a["pct"] == pytest.approx(60.0)
        for a in chapters["8"]["aspects"]
    )


# ---------------------------------------------------------------------------
# S2 - Processes API
# ---------------------------------------------------------------------------

def _seed_processes(fake_db):
    fake_db.tables["processes"] = [
        {
            "id": "proc-po",
            "owner_id": "user-a",
            "name": "Zeta",
            "category": "PO",
            "aspect": "LOGÍSTICA EXTERNA",
            "description": "Desc",
            "responsible": "Luis",
            "inputs": "In",
            "outputs": "Out",
            "interactions": "Int",
            "criticality": "alta",
        },
        {
            "id": "proc-pa-b",
            "owner_id": "user-a",
            "name": "Beta",
            "category": "PA",
            "aspect": "DIRECCIÓN",
            "criticality": "media",
        },
        {
            "id": "proc-pa-a",
            "owner_id": "user-a",
            "name": "Alfa",
            "category": "PA",
            "aspect": None,
            "criticality": "baja",
        },
        {
            "id": "proc-other",
            "owner_id": "user-b",
            "name": "Ajeno",
            "category": "PA",
            "aspect": "CONTROL",
            "criticality": "media",
        },
    ]


def test_processes_list_own_ordered(api_client, fake_db):
    _seed_processes(fake_db)
    response = api_client.get("/api/processes")
    assert response.status_code == 200
    ids = [p["id"] for p in response.json()]
    assert ids == ["proc-pa-b", "proc-pa-a", "proc-po"]


def test_processes_create_defaults_and_validation(api_client, fake_db):
    response = api_client.post("/api/processes", json={"name": "Compras"})
    assert response.status_code == 200
    body = response.json()
    assert body["name"] == "Compras"
    assert body["category"] == "PA"
    assert body["criticality"] == "media"
    assert body["owner_id"] == OWNER["id"]
    stored = [p for p in fake_db.tables["processes"] if p["id"] == body["id"]]
    assert stored and stored[0]["owner_id"] == OWNER["id"]

    assert api_client.post("/api/processes", json={}).status_code == 422
    assert api_client.post("/api/processes", json={"name": ""}).status_code == 422
    assert api_client.post("/api/processes", json={"name": "X", "category": "XX"}).status_code == 422
    assert api_client.post("/api/processes", json={"name": "X", "criticality": "extrema"}).status_code == 422

    full = api_client.post(
        "/api/processes",
        json={
            "name": "Producción",
            "description": "Cocina",
            "category": "PO",
            "aspect": "GESTIÓN DE PRODUCCIÓN",
            "responsible": "Ana",
            "inputs": "Materias primas",
            "outputs": "Platos",
            "interactions": "Compras",
            "criticality": "alta",
        },
    )
    assert full.status_code == 200
    data = full.json()
    assert data["category"] == "PO"
    assert data["aspect"] == "GESTIÓN DE PRODUCCIÓN"
    assert data["responsible"] == "Ana"
    assert data["inputs"] == "Materias primas"
    assert data["outputs"] == "Platos"
    assert data["interactions"] == "Compras"
    assert data["criticality"] == "alta"
    assert data["description"] == "Cocina"


def test_processes_get_update_delete_ownership(api_client, fake_db):
    _seed_processes(fake_db)

    assert api_client.get("/api/processes/proc-other").status_code == 404
    assert api_client.put("/api/processes/proc-other", json={"name": "Hack"}).status_code == 404
    assert api_client.delete("/api/processes/proc-other").status_code == 404
    assert [p for p in fake_db.tables["processes"] if p["id"] == "proc-other"][0]["name"] == "Ajeno"

    own = api_client.get("/api/processes/proc-po")
    assert own.status_code == 200
    assert own.json()["name"] == "Zeta"

    updated = api_client.put(
        "/api/processes/proc-po",
        json={"description": None, "responsible": "Marta", "criticality": "baja"},
    )
    assert updated.status_code == 200
    body = updated.json()
    assert body["description"] is None
    assert body["responsible"] == "Marta"
    assert body["criticality"] == "baja"
    assert body["name"] == "Zeta"
    stored = [p for p in fake_db.tables["processes"] if p["id"] == "proc-po"][0]
    assert stored["description"] is None
    assert stored["responsible"] == "Marta"

    assert api_client.put("/api/processes/proc-po", json={"criticality": "extrema"}).status_code == 422

    # Explicit nulls are rejected for non-nullable fields (no silent no-op).
    assert api_client.put("/api/processes/proc-po", json={"name": None}).status_code == 422
    assert api_client.put("/api/processes/proc-po", json={"category": None}).status_code == 422
    assert api_client.put("/api/processes/proc-po", json={"criticality": None}).status_code == 422
    unchanged = [p for p in fake_db.tables["processes"] if p["id"] == "proc-po"][0]
    assert unchanged["name"] == "Zeta"
    assert unchanged["category"] == "PO"
    assert unchanged["criticality"] == "baja"

    # Nullable fields still clear correctly, including aspect.
    cleared = api_client.put("/api/processes/proc-po", json={"aspect": None})
    assert cleared.status_code == 200
    assert cleared.json()["aspect"] is None

    deleted = api_client.delete("/api/processes/proc-po")
    assert deleted.status_code == 200
    assert not [p for p in fake_db.tables["processes"] if p["id"] == "proc-po"]
    assert api_client.get("/api/processes/proc-po").status_code == 404


# ---------------------------------------------------------------------------
# S3 - Action plans 5W2H + progress/evidence
# ---------------------------------------------------------------------------

def test_action_plan_create_with_5w2h_fields(api_client, seed_db, fake_db):
    payload = {
        "title": "Plan 5W2H",
        "action": "Hacer inventario",
        "why": "Evitar quiebres",
        "where": "Bodega",
        "how": "Checklist semanal",
        "how_much": "100 USD",
        "progress": 40,
        "evidence_url": "https://example.com/evidencia.pdf",
        "start_date": "2026-06-01",
    }
    response = api_client.post("/api/action-plans", json={"evaluation_id": "ev-own", **payload})
    assert response.status_code == 200
    body = response.json()
    for key, value in payload.items():
        assert body[key] == value
    stored = [r for r in fake_db.tables["action_plans"] if r["id"] == body["id"]][0]
    for key, value in payload.items():
        assert stored[key] == value


def test_action_plan_progress_validation(api_client, seed_db, fake_db):
    assert api_client.post(
        "/api/action-plans", json={"title": "X", "action": "Y", "progress": 101}
    ).status_code == 422
    assert api_client.post(
        "/api/action-plans", json={"title": "X", "action": "Y", "progress": -1}
    ).status_code == 422
    assert api_client.put(
        "/api/action-plans/ap-own", json={"progress": 101}
    ).status_code == 422
    stored = [r for r in fake_db.tables["action_plans"] if r["id"] == "ap-own"][0]
    assert "progress" not in stored or stored["progress"] is None

    ok = api_client.put("/api/action-plans/ap-own", json={"progress": 100})
    assert ok.status_code == 200
    assert ok.json()["progress"] == 100


def test_action_plan_update_roundtrip_and_explicit_null_clearing(api_client, seed_db, fake_db):
    fake_db.tables["action_plans"].append(
        {
            "id": "ap-5w2h",
            "owner_id": "user-a",
            "title": "Inicial",
            "action": "Accion",
            "status": "pendiente",
            "why": "old why",
            "where": "old where",
            "how": "old how",
            "how_much": "old how much",
            "progress": 10,
            "evidence_url": "old url",
            "start_date": "2026-01-01",
        }
    )
    updated = api_client.put(
        "/api/action-plans/ap-5w2h",
        json={
            "why": "new why",
            "where": "new where",
            "how": "new how",
            "how_much": "new how much",
            "progress": 75,
            "evidence_url": "new url",
            "start_date": "2026-07-01",
        },
    )
    assert updated.status_code == 200
    body = updated.json()
    assert body["why"] == "new why"
    assert body["progress"] == 75
    assert body["start_date"] == "2026-07-01"

    cleared = api_client.put(
        "/api/action-plans/ap-5w2h",
        json={
            "why": None,
            "where": None,
            "how": None,
            "how_much": None,
            "evidence_url": None,
            "start_date": None,
            "progress": None,
        },
    )
    assert cleared.status_code == 200
    body = cleared.json()
    for key in ("why", "where", "how", "how_much", "evidence_url", "start_date", "progress"):
        assert body[key] is None
    stored = [r for r in fake_db.tables["action_plans"] if r["id"] == "ap-5w2h"][0]
    for key in ("why", "where", "how", "how_much", "evidence_url", "start_date", "progress"):
        assert stored[key] is None
    assert stored["title"] == "Inicial"


# ---------------------------------------------------------------------------
# S6 - Executive reports (PDF + Excel)
# ---------------------------------------------------------------------------

def _full_eval(matriz, rating):
    result = {}
    for aspect, categories in matriz.items():
        result[aspect] = {}
        for questions in categories.values():
            for q in questions:
                result[aspect][q["id"]] = rating
    return result


def test_pdf_includes_maturity_iso_trend_and_5w2h():
    from app.maturity import build_maturity
    from app.standards import build_compliance

    maturity = build_maturity(55.0, {"PLANEACIÓN": 55.0}, {"LOGÍSTICA EXTERNA": 40.0})
    standards = build_compliance({"PLANEACIÓN": 80.0}, {})
    pdf_bytes = crear_pdf_auditoria(
        nombre_est="Establecimiento Demo",
        fecha="2026-05-01",
        resultados={
            "general": {"porcentaje": 55},
            "pa": {"porcentaje": 55},
            "po": {"porcentaje": 40},
        },
        evals_pa={},
        evals_po={},
        matriz_pa=MATRIZ_PA,
        matriz_po=MATRIZ_PO,
        action_plans=[
            {
                "element": "Elemento 5W2H",
                "action": "Revisar proceso",
                "title": "Titulo plan",
                "description": "Descripcion plan",
                "responsible": "Maria",
                "due_date": "2026-06-30",
                "start_date": "2026-05-10",
                "why": "Porque si",
                "where": "Cocina",
                "how": "Checklist",
                "how_much": "200 USD",
                "progress": 40,
                "evidence_url": "https://example.com/ev.pdf",
                "status": "en_progreso",
            }
        ],
        maturity=maturity,
        standards=standards,
        trend={"previous_general_pct": 45.0, "delta": 10.0},
    )
    text = _pdf_text(pdf_bytes)
    assert "RESUMEN EJECUTIVO" in text
    assert "N3 - Definido" in text
    assert "Variacion vs evaluacion anterior" in text
    assert "45.0%" in text
    assert "MADUREZ POR ASPECTO" in text
    assert "PLANEACIÓN" in text
    assert "LOGÍSTICA EXTERNA" in text
    assert "PESTEL" in text
    assert "ISO 9001" in text
    assert "Contexto de la organización" in text
    assert "Cumple" in text
    assert "Elemento 5W2H" in text
    assert "Revisar proceso" in text
    assert "Por que: Porque si" in text
    assert "Donde: Cocina" in text
    assert "Como: Checklist" in text
    assert "Cuanto: 200 USD" in text
    assert "Avance: 40%" in text
    assert "Evidencia: https://example.com/ev.pdf" in text
    assert "Fecha Inicio: 2026-05-10" in text
    assert "Maria" in text
    assert "2026-06-30" in text


def test_pdf_is_robust_without_maturity_args():
    pdf_bytes = crear_pdf_auditoria(
        nombre_est="Establecimiento Demo",
        fecha="2026-05-01",
        resultados={
            "general": {"porcentaje": 50},
            "pa": {"porcentaje": 50},
            "po": {"porcentaje": 50},
        },
        evals_pa={},
        evals_po={},
        matriz_pa={},
        matriz_po={},
        maturity=None,
        standards=None,
        trend=None,
    )
    assert pdf_bytes[:4] == b"%PDF"
    assert len(pdf_bytes) > 500


def test_pdf_endpoint_passes_maturity_standards_and_trend(api_client, seed_db, fake_db, monkeypatch):
    captured = {}
    monkeypatch.setattr(
        pdf_module,
        "crear_pdf_auditoria",
        lambda **kwargs: captured.update(kwargs) or b"%PDF-1.4",
    )

    # No previous evaluation for user-a: ev-other belongs to user-b, ev-legacy has no owner.
    response = api_client.get("/api/pdf/ev-own")
    assert response.status_code == 200
    assert captured["maturity"]["overall"]["code"] == "N4"
    assert captured["standards"]["framework"] == "ISO 9001 (referencial)"
    assert captured["trend"] is None

    fake_db.tables["evaluations"].append(
        {
            "id": "ev-old",
            "owner_id": "user-a",
            "fecha": "2026-04-01",
            "general_pct": 60.0,
            "pa_pct": 60.0,
            "po_pct": 60.0,
            "evaluaciones_pa": {},
            "evaluaciones_po": {},
        }
    )
    captured.clear()
    response = api_client.get("/api/pdf/ev-own")
    assert response.status_code == 200
    assert captured["trend"] == {"previous_general_pct": 60.0, "delta": 15.5}


def test_pdf_previous_evaluation_excludes_same_date_tie_and_future(
    api_client, seed_db, fake_db, monkeypatch
):
    captured = {}
    monkeypatch.setattr(
        pdf_module,
        "crear_pdf_auditoria",
        lambda **kwargs: captured.update(kwargs) or b"%PDF-1.4",
    )
    fake_db.tables["evaluations"].extend(
        [
            {
                "id": "ev-tie",
                "owner_id": "user-a",
                "fecha": "2026-05-01",
                "general_pct": 70.0,
                "evaluaciones_pa": {},
                "evaluaciones_po": {},
            },
            {
                "id": "ev-old",
                "owner_id": "user-a",
                "fecha": "2026-04-01",
                "general_pct": 60.0,
                "evaluaciones_pa": {},
                "evaluaciones_po": {},
            },
            {
                "id": "ev-new",
                "owner_id": "user-a",
                "fecha": "2026-06-01",
                "general_pct": 90.0,
                "evaluaciones_pa": {},
                "evaluaciones_po": {},
            },
        ]
    )
    assert api_client.get("/api/pdf/ev-own").status_code == 200
    assert captured["trend"] == {"previous_general_pct": 60.0, "delta": 15.5}


def test_pdf_previous_evaluation_tie_only_and_missing_current_date(
    api_client, seed_db, fake_db, monkeypatch
):
    captured = {}
    monkeypatch.setattr(
        pdf_module,
        "crear_pdf_auditoria",
        lambda **kwargs: captured.update(kwargs) or b"%PDF-1.4",
    )
    # Only a same-date tie exists: there is no previous evaluation.
    fake_db.tables["evaluations"].append(
        {
            "id": "ev-tie",
            "owner_id": "user-a",
            "fecha": "2026-05-01",
            "general_pct": 70.0,
            "evaluaciones_pa": {},
            "evaluaciones_po": {},
        }
    )
    assert api_client.get("/api/pdf/ev-own").status_code == 200
    assert captured["trend"] is None

    # A current evaluation without a date cannot select a previous one.
    fake_db.tables["evaluations"].append(
        {
            "id": "ev-nodate",
            "owner_id": "user-a",
            "fecha": "",
            "general_pct": 50.0,
            "evaluaciones_pa": {},
            "evaluaciones_po": {},
        }
    )
    captured.clear()
    assert api_client.get("/api/pdf/ev-nodate").status_code == 200
    assert captured["trend"] is None


def test_excel_export_adds_maturity_iso_and_plan_columns(api_client, seed_db, fake_db):
    fake_db.tables["action_plans"].append(
        {
            "id": "ap-xls-5w2h",
            "owner_id": "user-a",
            "evaluation_id": "ev-own",
            "title": "Plan Excel",
            "element": "Elemento Excel",
            "action": "Accion Excel",
            "responsible": "Carlos",
            "due_date": "2026-07-15",
            "start_date": "2026-05-20",
            "why": "Porque excel",
            "where": "Planta",
            "how": "Formato",
            "how_much": "500 USD",
            "progress": 65,
            "evidence_url": "https://example.com/xls.pdf",
            "status": "pendiente",
        }
    )
    response = api_client.get("/api/export/excel/ev-own")
    assert response.status_code == 200
    wb = load_workbook(io.BytesIO(response.content))

    for sheet in (
        "Resumen General",
        "Desglose PA",
        "Desglose PO",
        "Detalle de Preguntas",
        "Recomendaciones",
        "Planes de Acción",
        "Madurez",
        "Cumplimiento ISO",
    ):
        assert sheet in wb.sheetnames

    maturity_values = [
        str(cell.value)
        for row in wb["Madurez"].iter_rows()
        for cell in row
        if cell.value is not None
    ]
    maturity_text = " ".join(maturity_values)
    assert "N4" in maturity_values
    assert "Gestionado" in maturity_values
    assert "Planeación" in maturity_text or "PLANEACIÓN" in maturity_values
    assert "PESTEL" in maturity_text
    assert any("75.5%" in v for v in maturity_values)

    iso_values = [
        str(cell.value)
        for row in wb["Cumplimiento ISO"].iter_rows()
        for cell in row
        if cell.value is not None
    ]
    iso_text = " ".join(iso_values)
    assert "ISO 9001 (referencial)" in iso_text
    assert "Contexto de la organización" in iso_values
    assert "Cumple" in iso_values
    assert any("PLANEACIÓN" in v for v in iso_values)

    plan_values = [cell.value for row in wb["Planes de Acción"].iter_rows() for cell in row]  # noqa: E501
    for expected in (
        "Elemento Excel",
        "Accion Excel",
        "pendiente",
        "Carlos",
        "2026-07-15",
        "Porque excel",
        "Planta",
        "Formato",
        "500 USD",
        65,
        "https://example.com/xls.pdf",
        "2026-05-20",
    ):
        assert expected in plan_values


# ---------------------------------------------------------------------------
# S2/S3 - Schema and migration contract
# ---------------------------------------------------------------------------

def test_migration_and_base_schema_define_processes_and_action_plan_fields():
    from pathlib import Path

    repo = Path(__file__).resolve().parents[2]
    schema = (repo / "backend/supabase_schema.sql").read_text()
    migration = (repo / "supabase/migrations/009_roadmap_phase1.sql").read_text()

    for sql in (schema, migration):
        assert "CREATE TABLE IF NOT EXISTS public.processes" in sql or "CREATE TABLE IF NOT EXISTS processes" in sql
        assert "owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE" in sql
        assert "CHECK (category IN ('PA', 'PO'))" in sql
        assert "CHECK (criticality IN ('alta', 'media', 'baja'))" in sql
        assert "ENABLE ROW LEVEL SECURITY" in sql
        assert "processes_select_own" in sql
        assert "processes_insert_own" in sql
        assert "processes_update_own" in sql
        assert "processes_delete_own" in sql
        for column in ("why", '"where"', "how", "how_much", "progress", "evidence_url", "start_date"):
            assert column in sql

    assert "processes_owner_id_idx" in migration
    assert "ADD CONSTRAINT action_plans_progress_check" in migration
    assert "progress >= 0 AND progress <= 100" in migration
    assert "ADD COLUMN IF NOT EXISTS" in migration
