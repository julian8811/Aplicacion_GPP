"""Deterministic ownership, branding, and auth-role tests (no network/Supabase)."""
import base64
import copy
import urllib.request
from datetime import datetime, timezone
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from main import app
from app.core.dependencies import get_current_user
from app.pdf_generator import _fetch_image_data

import app.api.evaluations as evaluations_module
import app.api.pdf as pdf_module
import app.api.exports as exports_module
import app.api.action_plans as action_plans_module
import app.api.templates as templates_module
import app.api.comparison as comparison_module
import app.api.recommendations as recommendations_module
import app.api.schedules as schedules_module
import app.api.notifications as notifications_module
import app.api.profiles as profiles_module
import app.api.benchmarks as benchmarks_module
import app.api.export as export_module
import app.api.processes as processes_module
import app.api.standards as standards_module
import app.api.risks as risks_module
import app.api.nonconformities as nonconformities_module
import app.api.audits as audits_module
import app.api.documents as documents_module
import app.api.suppliers as suppliers_module
import app.api.training as training_module
import app.api.assistant as assistant_module
import app.api.sites as sites_module
import app.api.links as links_module
import app.api.uploads as uploads_module
import app.api.api_tokens as api_tokens_module
import app.api.webhooks as webhooks_module
import app.api.invitations as invitations_module
import app.api.mcp as mcp_module
import app.auth.router as auth_module
from app.email.resend_client import resend_client as resend_singleton


OWNER = {
    "id": "user-a",
    "email": "owner@example.com",
    "role": "owner",
    "establishment_name": "Mi Restaurante",
}

PROFILE = {
    "id": "user-a",
    "email": "owner@example.com",
    "full_name": "Owner",
    "role": "owner",
    "establishment_name": "Mi Restaurante",
    "logo_url": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "primary_color": "#172139",
    "footer_text": "Footer Colmayor",
    "notification_preferences": {
        "action_plan_reminders": True,
        "weekly_summary": True,
        "marketing": False,
    },
}


class FakeResult:
    def __init__(self, data):
        self.data = data


class FakeQuery:
    def __init__(self, db, table_name):
        self.db = db
        self.table_name = table_name
        self.action = "select"
        self.payload = None
        self.filters = []
        self.or_expression = None
        self.order_by = []
        self.limit_value = None

    def select(self, *columns, **kwargs):
        if self.action == "select":
            self.action = "select"
        return self

    def insert(self, payload):
        self.action = "insert"
        self.payload = payload
        return self

    def upsert(self, payload, on_conflict=None):
        self.action = "upsert"
        self.payload = payload
        self.on_conflict = on_conflict
        return self

    def update(self, payload):
        self.action = "update"
        self.payload = payload
        return self

    def delete(self):
        self.action = "delete"
        return self

    def eq(self, column, value):
        self.filters.append((column, value))
        return self

    def or_(self, expression):
        self.or_expression = expression
        return self

    def order(self, column, desc=False):
        self.order_by.append((column, desc))
        return self

    def limit(self, value):
        self.limit_value = value
        return self

    def _matches_filters(self, row):
        for column, value in self.filters:
            if row.get(column) != value:
                return False
        if self.or_expression:
            clauses = [c.strip() for c in self.or_expression.split(",") if c.strip()]
            matched = False
            for clause in clauses:
                if ".eq." not in clause:
                    continue
                column, value = clause.split(".eq.", 1)
                if row.get(column) == value:
                    matched = True
                    break
            if not matched:
                return False
        return True

    def execute(self):
        table = self.db.tables.setdefault(self.table_name, [])

        if self.action == "select":
            rows = [copy.deepcopy(row) for row in table if self._matches_filters(row)]
            for column, desc in reversed(self.order_by):
                rows.sort(key=lambda r: (r.get(column) is None, r.get(column)), reverse=desc)
            if self.limit_value is not None:
                rows = rows[: self.limit_value]
            return FakeResult(rows)

        if self.action == "insert":
            items = self.payload if isinstance(self.payload, list) else [self.payload]
            inserted = []
            for item in items:
                row = copy.deepcopy(item)
                row.setdefault("id", self.db.new_id())
                table.append(row)
                inserted.append(copy.deepcopy(row))
            return FakeResult(inserted)

        if self.action == "upsert":
            items = self.payload if isinstance(self.payload, list) else [self.payload]
            conflict_columns = [c.strip() for c in (getattr(self, "on_conflict", None) or "id").split(",")]
            upserted = []
            for item in items:
                row = copy.deepcopy(item)
                existing = None
                for candidate in table:
                    if all(candidate.get(col) == row.get(col) for col in conflict_columns):
                        existing = candidate
                        break
                if existing is not None:
                    existing.update(row)
                    upserted.append(copy.deepcopy(existing))
                else:
                    row.setdefault("id", self.db.new_id())
                    table.append(row)
                    upserted.append(copy.deepcopy(row))
            return FakeResult(upserted)

        if self.action == "update":
            updated = []
            for row in table:
                if self._matches_filters(row):
                    row.update(copy.deepcopy(self.payload))
                    updated.append(copy.deepcopy(row))
            return FakeResult(updated)

        if self.action == "delete":
            deleted = [copy.deepcopy(row) for row in table if self._matches_filters(row)]
            self.db.tables[self.table_name] = [
                row for row in table if not self._matches_filters(row)
            ]
            return FakeResult(deleted)

        raise AssertionError(f"Unsupported fake action: {self.action}")


class FakeRpcQuery:
    def __init__(self, db, name, params):
        self.db = db
        self.name = name
        self.params = params or {}

    def execute(self):
        if self.name != "accept_invitation":
            raise AssertionError(f"Unsupported fake rpc: {self.name}")
        params = self.params
        invitations = self.db.tables.setdefault("invitations", [])
        invitation = next(
            (row for row in invitations if row.get("id") == params.get("p_invitation_id")),
            None,
        )
        if invitation is None:
            return FakeResult([{"status": "not_found", "role": None}])
        if invitation.get("status") != "pendiente":
            return FakeResult([{"status": "invalid", "role": None}])
        auth_users = self.db.tables.get("auth.users")
        if auth_users is not None:
            auth_user = next(
                (row for row in auth_users if row.get("id") == params.get("p_user_id")),
                None,
            )
            if not auth_user or not auth_user.get("email_confirmed_at"):
                return FakeResult([{"status": "unverified", "role": None}])
        role = params.get("p_role")
        if role not in {"admin", "editor", "viewer"} or invitation.get("role") != role:
            return FakeResult([{"status": "invalid", "role": None}])
        invited_email = str(invitation.get("email") or "").strip().lower()
        target_email = str(params.get("p_user_email") or "").strip().lower()
        if invited_email != target_email:
            return FakeResult([{"status": "email_mismatch", "role": None}])
        profiles = self.db.tables.setdefault("profiles", [])
        inviter = next(
            (row for row in profiles if row.get("id") == invitation.get("owner_id")),
            None,
        )
        if not inviter or inviter.get("role") not in {"owner", "admin"}:
            return FakeResult([{"status": "forbidden", "role": None}])
        user_id = params.get("p_user_id")
        profile = next((row for row in profiles if row.get("id") == user_id), None)
        if profile is not None and profile.get("role") == "owner":
            return FakeResult([{"status": "owner_protected", "role": None}])
        if profile is None:
            profiles.append(
                {
                    "id": user_id,
                    "email": params.get("p_user_email"),
                    "role": role,
                }
            )
        else:
            profile["role"] = role
        invitation["status"] = "aceptada"
        invitation["accepted_at"] = datetime.now(timezone.utc).isoformat()
        return FakeResult([{"status": "accepted", "role": role}])


class FakeDB:
    def __init__(self):
        self.tables = {}
        self._id_counter = 0

    def new_id(self):
        self._id_counter += 1
        return f"generated-{self._id_counter}"

    def table(self, name):
        return FakeQuery(self, name)

    def rpc(self, name, params=None):
        return FakeRpcQuery(self, name, params)


@pytest.fixture
def fake_db(monkeypatch):
    db = FakeDB()
    modules = [
        evaluations_module,
        pdf_module,
        exports_module,
        action_plans_module,
        templates_module,
        comparison_module,
        recommendations_module,
        schedules_module,
        notifications_module,
        profiles_module,
        benchmarks_module,
        export_module,
        processes_module,
        standards_module,
        risks_module,
        nonconformities_module,
        audits_module,
        documents_module,
        suppliers_module,
        training_module,
        assistant_module,
        sites_module,
        links_module,
        uploads_module,
        api_tokens_module,
        webhooks_module,
        invitations_module,
        mcp_module,
    ]
    for module in modules:
        monkeypatch.setattr(module, "get_db", lambda: db, raising=False)
        # Keep the previous client helper pointed at the fake too so the
        # security regression is observable before the refactor.
        monkeypatch.setattr(module, "get_supabase_client", lambda: db, raising=False)
    return db


@pytest.fixture
def seed_db(fake_db):
    fake_db.tables["profiles"] = [copy.deepcopy(PROFILE)]
    fake_db.tables["evaluations"] = [
        {
            "id": "ev-own",
            "owner_id": "user-a",
            "establishment_name": "Mi Restaurante",
            "fecha": "2026-05-01",
            "general_pct": 75.5,
            "pa_pct": 78.0,
            "po_pct": 73.0,
            "evaluaciones_pa": {
                "PLANEACIÓN": {"PA_PLANEACIÓN_Análisis del contexto_0": 4}
            },
            "evaluaciones_po": {
                "LOGÍSTICA DE COMPRAS": {
                    "PO_LOGÍSTICA DE COMPRAS_Logística de entrada_0": 3
                }
            },
        },
        {
            "id": "ev-other",
            "owner_id": "user-b",
            "establishment_name": "Otro",
            "fecha": "2026-04-01",
            "general_pct": 50.0,
            "pa_pct": 50.0,
            "po_pct": 50.0,
            "evaluaciones_pa": {},
            "evaluaciones_po": {},
        },
        {
            "id": "ev-legacy",
            "owner_id": None,
            "fecha": "2026-01-01",
            "general_pct": 40.0,
            "pa_pct": 40.0,
            "po_pct": 40.0,
            "evaluaciones_pa": {},
            "evaluaciones_po": {},
        },
    ]
    fake_db.tables["action_plans"] = [
        {
            "id": "ap-own",
            "owner_id": "user-a",
            "evaluation_id": "ev-own",
            "title": "Plan propio",
            "action": "Hacer propio",
            "status": "pendiente",
        },
        {
            "id": "ap-foreign",
            "owner_id": "user-b",
            "evaluation_id": "ev-own",
            "title": "Plan ajeno",
            "action": "Hacer ajeno",
            "status": "pendiente",
        },
    ]
    fake_db.tables["evaluation_schedules"] = [
        {
            "id": "sched-own",
            "name": "Cierre mensual",
            "frequency": "monthly",
            "next_due": "2026-06-01T00:00:00+00:00",
            "reminder_days_before": 7,
            "active": True,
            "created_by": "user-a",
        },
        {
            "id": "sched-foreign",
            "name": "Ajena",
            "frequency": "monthly",
            "next_due": "2026-06-01T00:00:00+00:00",
            "reminder_days_before": 7,
            "active": True,
            "created_by": "user-b",
        },
    ]
    return fake_db


@pytest.fixture
def api_client(fake_db):
    app.dependency_overrides[get_current_user] = lambda: dict(OWNER)
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.pop(get_current_user, None)


def test_list_evaluations_returns_only_current_users_rows(api_client, seed_db):
    response = api_client.get("/api/evaluations")
    assert response.status_code == 200
    assert {item["id"] for item in response.json()} == {"ev-own"}


def test_create_evaluation_stores_owner_and_establishment_name(api_client, fake_db):
    response = api_client.post(
        "/api/evaluations",
        json={
            "general_pct": 80,
            "pa_pct": 80,
            "po_pct": 80,
            "establishment_name": "Sede Norte",
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert body["owner_id"] == OWNER["id"]
    assert body["establishment_name"] == "Sede Norte"
    stored = [row for row in fake_db.tables["evaluations"] if row["id"] == body["id"]]
    assert stored and stored[0]["owner_id"] == OWNER["id"]


def test_foreign_evaluation_get_update_delete_return_404(api_client, seed_db):
    assert api_client.get("/api/evaluations/ev-other").status_code == 404
    assert (
        api_client.put("/api/evaluations/ev-other", json={"general_pct": 99}).status_code
        == 404
    )
    assert api_client.delete("/api/evaluations/ev-other").status_code == 404
    other = [
        row for row in seed_db.tables["evaluations"] if row["id"] == "ev-other"
    ][0]
    assert other["general_pct"] == 50.0


def test_pdf_foreign_evaluation_returns_404(api_client, seed_db, monkeypatch):
    calls = []
    monkeypatch.setattr(
        pdf_module,
        "crear_pdf_auditoria",
        lambda **kwargs: calls.append(kwargs) or b"%PDF-1.4",
    )
    response = api_client.get("/api/pdf/ev-other")
    assert response.status_code == 404
    assert calls == []


def test_pdf_uses_profile_branding_and_scoped_action_plans(
    api_client, seed_db, monkeypatch
):
    captured = {}

    def fake_pdf(**kwargs):
        captured.update(kwargs)
        return b"%PDF-1.4"

    monkeypatch.setattr(pdf_module, "crear_pdf_auditoria", fake_pdf)
    response = api_client.get("/api/pdf/ev-own")
    assert response.status_code == 200
    assert captured["nombre_est"] == "Mi Restaurante"
    assert captured["logo_url"] == PROFILE["logo_url"]
    assert captured["primary_color"] == "#172139"
    assert captured["footer_text"] == "Footer Colmayor"
    assert [plan["title"] for plan in captured["action_plans"]] == ["Plan propio"]


def test_excel_export_foreign_evaluation_returns_404(api_client, seed_db):
    response = api_client.get("/api/export/excel/ev-other")
    assert response.status_code == 404


def test_excel_export_own_evaluation_succeeds(api_client, seed_db):
    response = api_client.get("/api/export/excel/ev-own")
    assert response.status_code == 200


def test_create_action_plan_with_foreign_evaluation_returns_404(
    api_client, seed_db, fake_db
):
    before = len(fake_db.tables["action_plans"])
    response = api_client.post(
        "/api/action-plans",
        json={
            "evaluation_id": "ev-other",
            "title": "Plan ajeno",
            "action": "Hacer algo",
        },
    )
    assert response.status_code == 404
    assert len(fake_db.tables["action_plans"]) == before


def test_create_action_plan_with_own_evaluation_sets_owner(api_client, seed_db):
    response = api_client.post(
        "/api/action-plans",
        json={
            "evaluation_id": "ev-own",
            "title": "Nuevo plan",
            "action": "Hacer algo",
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert body["owner_id"] == OWNER["id"]
    assert body["evaluation_id"] == "ev-own"


def test_list_action_plans_returns_only_current_users_rows(api_client, seed_db):
    response = api_client.get("/api/action-plans")
    assert response.status_code == 200
    assert {item["id"] for item in response.json()} == {"ap-own"}


def test_schedule_trigger_without_email_returns_503_and_keeps_next_due(
    api_client, seed_db, monkeypatch
):
    monkeypatch.setattr(resend_singleton, "enabled", False)
    response = api_client.post("/api/schedules/sched-own/trigger")
    assert response.status_code == 503
    schedule = [
        row
        for row in seed_db.tables["evaluation_schedules"]
        if row["id"] == "sched-own"
    ][0]
    assert schedule["next_due"] == "2026-06-01T00:00:00+00:00"


def test_schedule_trigger_sends_reminder_and_updates_next_due(
    api_client, seed_db, monkeypatch
):
    monkeypatch.setattr(resend_singleton, "enabled", True)
    sent = {}

    def fake_send(user_email, schedule_name, due_date):
        sent.update(email=user_email, schedule=schedule_name, due=due_date)
        return {"success": True, "message_id": "msg-1"}

    monkeypatch.setattr(
        resend_singleton,
        "send_schedule_reminder",
        fake_send,
        raising=False,
    )
    response = api_client.post("/api/schedules/sched-own/trigger")
    assert response.status_code == 200
    assert sent == {
        "email": OWNER["email"],
        "schedule": "Cierre mensual",
        "due": "2026-06-01T00:00:00+00:00",
    }
    schedule = [
        row
        for row in seed_db.tables["evaluation_schedules"]
        if row["id"] == "sched-own"
    ][0]
    assert schedule["next_due"].startswith("2026-07-01")


def test_schedule_trigger_send_failure_keeps_next_due(
    api_client, seed_db, monkeypatch
):
    monkeypatch.setattr(resend_singleton, "enabled", True)
    monkeypatch.setattr(
        resend_singleton,
        "send_schedule_reminder",
        lambda *args: {"success": False, "error": "delivery failed"},
        raising=False,
    )
    response = api_client.post("/api/schedules/sched-own/trigger")
    assert response.status_code in (502, 503)
    schedule = [
        row
        for row in seed_db.tables["evaluation_schedules"]
        if row["id"] == "sched-own"
    ][0]
    assert schedule["next_due"] == "2026-06-01T00:00:00+00:00"


def test_fetch_image_data_accepts_base64_data_uri():
    encoded = base64.b64encode(b"png-bytes").decode()
    result = _fetch_image_data(f"data:image/png;base64,{encoded}")
    assert result is not None
    assert result.read() == b"png-bytes"


def test_fetch_image_data_rejects_non_http_schemes(monkeypatch):
    called = []

    def fake_urlopen(*args, **kwargs):
        called.append(args)
        raise AssertionError("urlopen must not be called for non-http schemes")

    monkeypatch.setattr(urllib.request, "urlopen", fake_urlopen)
    assert _fetch_image_data("file:///tmp/not-allowed") is None
    assert _fetch_image_data("ftp://example.com/logo.png") is None
    assert called == []


def test_backend_signup_is_disabled_fail_closed(monkeypatch, fake_db):
    fake_db.tables["profiles"] = []
    calls = []
    monkeypatch.setattr(
        auth_module, "get_supabase_client", lambda: calls.append("anon")
    )
    monkeypatch.setattr(auth_module, "get_db", lambda: calls.append("db"))
    response = TestClient(app).post(
        "/api/auth/signup",
        json={
            "email": "owner@example.com",
            "password": "secret123",
            "establishment_name": "Sede",
        },
    )
    assert response.status_code == 403
    assert response.json()["detail"] == "Self-service signup is disabled"
    assert calls == []
    assert fake_db.tables.get("profiles", []) == []


def test_sql_profiles_link_and_safe_trigger():
    from pathlib import Path

    repo = Path(__file__).resolve().parents[2]
    schema = (repo / "backend/supabase_schema.sql").read_text()
    migration = (repo / "supabase/migrations/007_align_schema_and_rls.sql").read_text()

    assert "raw_user_meta_data ->> 'role'" not in schema + migration
    assert "REFERENCES auth.users(id) ON DELETE CASCADE" in schema
    assert "ADD CONSTRAINT profiles_id_fkey" in migration
    assert "FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE" in migration


def test_excel_export_includes_profile_branding(api_client, seed_db):
    import io

    from openpyxl import load_workbook

    response = api_client.get("/api/export/excel/ev-own")
    assert response.status_code == 200
    wb = load_workbook(io.BytesIO(response.content))
    text = " ".join(
        str(cell.value)
        for ws in wb.worksheets
        for row in ws.iter_rows()
        for cell in row
        if cell.value is not None
    )
    assert PROFILE["establishment_name"] in text
    assert PROFILE["footer_text"] in text
    fills = {
        str(cell.fill.fgColor.rgb).upper()
        for ws in wb.worksheets
        for row in ws.iter_rows()
        for cell in row
        if cell.fill is not None and cell.fill.fgColor is not None and cell.fill.fgColor.rgb
    }
    assert any("172139" in fill for fill in fills)
    assert any(getattr(ws, "_images", []) for ws in wb.worksheets)


def test_current_user_ignores_forged_metadata_role(monkeypatch, fake_db):
    import asyncio

    import app.core.dependencies as deps_module

    fake_user = SimpleNamespace(
        id="ghost", email="ghost@example.com", user_metadata={"role": "owner"}
    )
    fake_auth = SimpleNamespace(
        auth=SimpleNamespace(
            set_session=lambda **kwargs: SimpleNamespace(user=fake_user)
        )
    )
    monkeypatch.setattr(deps_module, "get_supabase_client", lambda: fake_auth)
    monkeypatch.setattr(deps_module, "get_db", lambda: fake_db)
    fake_db.tables["profiles"] = []

    user = asyncio.run(deps_module.get_current_user("Bearer token"))
    assert user["role"] == "editor"


def test_auth_profile_resolution_ignores_metadata_role():
    user = SimpleNamespace(email="ghost@example.com", user_metadata={"role": "admin"})
    role, _, _ = auth_module._resolve_profile_data(user, None)
    assert role == "editor"


def test_foreign_template_schedule_mutations_denied(api_client, seed_db, fake_db):
    fake_db.tables["evaluation_templates"] = [
        {"id": "tpl-other", "name": "other", "created_by": "user-b", "is_public": False}
    ]
    assert api_client.get("/api/templates/tpl-other").status_code == 403
    assert api_client.put("/api/templates/tpl-other", json={"name": "hacked"}).status_code == 404
    assert api_client.delete("/api/templates/tpl-other").status_code == 404
    assert api_client.get("/api/schedules/sched-foreign").status_code == 404
    assert api_client.put("/api/schedules/sched-foreign", json={"name": "hacked"}).status_code == 404
    assert api_client.delete("/api/schedules/sched-foreign").status_code == 404
    assert fake_db.tables["evaluation_templates"][0]["name"] == "other"
    assert [
        row for row in fake_db.tables["evaluation_schedules"] if row["id"] == "sched-foreign"
    ]


def test_comparison_recommendations_reject_foreign_eval(api_client, seed_db):
    assert api_client.get("/api/comparison/ev-own/ev-other").status_code == 404
    assert api_client.get("/api/comparison/ev-other/ev-own").status_code == 404
    assert (
        api_client.get("/api/recommendations", params={"evaluation_id": "ev-other"}).status_code
        == 404
    )


def test_backup_requires_admin_profile_role(api_client, seed_db, fake_db):
    assert api_client.get("/api/export/backup").status_code == 403
    fake_db.tables["profiles"][0]["role"] = "admin"
    response = api_client.get("/api/export/backup")
    assert response.status_code == 200
    assert response.headers["content-type"] == "application/zip"


# ---------------------------------------------------------------------------
# Logic hardening coverage (S3 + S4 backend)
# ---------------------------------------------------------------------------

import asyncio
from datetime import datetime, timedelta

from app.api.matrices import MATRIZ_PA, MATRIZ_PO
from app.pdf_generator import crear_pdf_auditoria, _compute_pa_breakdown
import app.api.drafts as drafts_module


def _pdf_text(pdf_bytes):
    import re
    import zlib

    chunks = []
    for match in re.finditer(rb"stream\r?\n(.*?)\r?\nendstream", pdf_bytes, re.S):
        try:
            chunks.append(zlib.decompress(match.group(1)).decode("latin-1"))
        except Exception:
            chunks.append(match.group(1).decode("latin-1", errors="ignore"))
    return "\n".join(chunks)


def _full_eval(matriz, rating):
    result = {}
    for aspect, categories in matriz.items():
        result[aspect] = {}
        for questions in categories.values():
            for q in questions:
                result[aspect][q["id"]] = rating
    return result


def test_pdf_breakdown_uses_accented_aspect_keys():
    pa_evals = _full_eval(MATRIZ_PA, 4)
    po_evals = _full_eval(MATRIZ_PO, 5)

    pa_breakdown = _compute_pa_breakdown(pa_evals)
    assert pa_breakdown
    assert all(value > 0 for value in pa_breakdown.values())
    assert pa_breakdown.get("Planeación") == pytest.approx(80.0)
    assert pa_breakdown.get("Organización") == pytest.approx(80.0)
    assert pa_breakdown.get("Dirección") == pytest.approx(80.0)
    assert pa_breakdown.get("Control") == pytest.approx(80.0)

    pdf_bytes = crear_pdf_auditoria(
        nombre_est="Establecimiento Demo",
        fecha="2026-05-01",
        resultados={"general": {"porcentaje": 85}, "pa": {"porcentaje": 80}, "po": {"porcentaje": 100}},
        evals_pa=pa_evals,
        evals_po=po_evals,
        matriz_pa=MATRIZ_PA,
        matriz_po=MATRIZ_PO,
    )
    text = _pdf_text(pdf_bytes)
    for label in ("Planeación", "Organización", "Dirección", "Control", "Logística de Compras", "Gestión de Producción", "Logística Externa"):
        assert label in text
    assert "80.0%" in text
    assert "100.0%" in text


def test_pdf_endpoint_passes_real_matrices(api_client, seed_db, monkeypatch):
    captured = {}
    monkeypatch.setattr(
        pdf_module,
        "crear_pdf_auditoria",
        lambda **kwargs: captured.update(kwargs) or b"%PDF-1.4",
    )
    response = api_client.get("/api/pdf/ev-own")
    assert response.status_code == 200
    assert captured["matriz_pa"]
    assert captured["matriz_po"]
    assert "PLANEACIÓN" in captured["matriz_pa"]


def test_pdf_action_plan_uses_ui_field_names():
    pdf_bytes = crear_pdf_auditoria(
        nombre_est="Establecimiento Demo",
        fecha="2026-05-01",
        resultados={"general": {"porcentaje": 50}, "pa": {"porcentaje": 50}, "po": {"porcentaje": 50}},
        evals_pa={},
        evals_po={},
        action_plans=[
            {
                "element": "Elemento Alfa",
                "action": "Revisar inventarios",
                "responsible": "Maria",
                "due_date": "2026-06-01",
                "status": "pendiente",
            }
        ],
    )
    text = _pdf_text(pdf_bytes)
    assert "Elemento Alfa" in text
    assert "Revisar inventarios" in text
    assert "Maria" in text
    assert "2026-06-01" in text


def test_excel_action_plan_uses_ui_field_names(api_client, seed_db):
    import io

    from openpyxl import load_workbook

    seed_db.tables["action_plans"].append(
        {
            "id": "ap-ui",
            "owner_id": "user-a",
            "evaluation_id": "ev-own",
            "element": "Elemento UI",
            "action": "Accion UI",
            "responsible": "Carlos",
            "due_date": "2026-07-15",
            "status": "pendiente",
        }
    )
    response = api_client.get("/api/export/excel/ev-own")
    assert response.status_code == 200
    wb = load_workbook(io.BytesIO(response.content))
    ws = wb["Planes de Acción"]
    values = [cell.value for row in ws.iter_rows() for cell in row if cell.value is not None]
    assert "Accion UI" in values
    assert "Elemento UI" in values
    assert "Carlos" in values
    assert "2026-07-15" in values


def test_action_plan_overdue_and_due_this_week_exclude_completada(api_client, seed_db):
    now = datetime.now()
    in_two_days = (now + timedelta(days=2)).isoformat()
    seed_db.tables["action_plans"] = [
        {"id": "ap-past-open", "owner_id": "user-a", "status": "pendiente", "due_date": "2020-01-01"},
        {"id": "ap-past-done", "owner_id": "user-a", "status": "completada", "due_date": "2020-01-01"},
        {"id": "ap-week-open", "owner_id": "user-a", "status": "en_progreso", "due_date": in_two_days},
        {"id": "ap-week-done", "owner_id": "user-a", "status": "completada", "due_date": in_two_days},
    ]
    overdue = api_client.get("/api/action-plans", params={"overdue": "true"})
    assert overdue.status_code == 200
    assert {p["id"] for p in overdue.json()} == {"ap-past-open"}
    due_week = api_client.get("/api/action-plans", params={"due_this_week": "true"})
    assert due_week.status_code == 200
    assert {p["id"] for p in due_week.json()} == {"ap-week-open"}


def test_action_plan_update_allows_clearing_nullable_fields(api_client, seed_db, fake_db):
    fake_db.tables["action_plans"].append(
        {
            "id": "ap-clear",
            "owner_id": "user-a",
            "status": "pendiente",
            "due_date": "2026-08-01",
            "responsible": "Ana",
        }
    )
    response = api_client.put(
        "/api/action-plans/ap-clear",
        json={"due_date": None, "responsible": None},
    )
    assert response.status_code == 200
    body = response.json()
    assert body.get("due_date") is None
    assert body.get("responsible") is None
    stored = [r for r in fake_db.tables["action_plans"] if r["id"] == "ap-clear"][0]
    assert stored["due_date"] is None
    assert stored["responsible"] is None


def test_action_plan_create_reminder_respects_preferences_and_status(
    api_client, seed_db, fake_db, monkeypatch
):
    sent = []

    def fake_send(email, plans):
        sent.append((email, plans))
        return {"success": True, "message_id": "msg"}

    monkeypatch.setattr(resend_singleton, "send_action_plan_reminder", fake_send, raising=False)

    # Allowed: due date exists, status not completed, preference true.
    resp = api_client.post(
        "/api/action-plans",
        json={"title": "Plan con fecha", "action": "Hacer", "due_date": "2026-09-01"},
    )
    assert resp.status_code == 200
    assert len(sent) == 1

    # Preference false suppresses reminder.
    fake_db.tables["profiles"][0]["notification_preferences"] = {"action_plan_reminders": False}
    resp = api_client.post(
        "/api/action-plans",
        json={"title": "Plan preferencia off", "action": "Hacer", "due_date": "2026-09-01"},
    )
    assert resp.status_code == 200
    assert len(sent) == 1

    # Completed status suppresses reminder even when due date exists.
    fake_db.tables["profiles"][0]["notification_preferences"] = {"action_plan_reminders": True}
    resp = api_client.post(
        "/api/action-plans",
        json={"title": "Plan completado", "action": "Hacer", "due_date": "2026-09-01", "status": "completada"},
    )
    assert resp.status_code == 200
    assert len(sent) == 1

    # No due date -> no reminder.
    resp = api_client.post("/api/action-plans", json={"title": "Plan sin fecha", "action": "Hacer"})
    assert resp.status_code == 200
    assert len(sent) == 1


def test_action_plan_update_reminder_respects_preferences_and_status(
    api_client, seed_db, fake_db, monkeypatch
):
    sent = []

    def fake_send(email, plans):
        sent.append((email, plans))
        return {"success": True, "message_id": "msg"}

    monkeypatch.setattr(resend_singleton, "send_action_plan_reminder", fake_send, raising=False)
    fake_db.tables["action_plans"].append(
        {
            "id": "ap-upd",
            "owner_id": "user-a",
            "title": "Plan",
            "status": "pendiente",
            "due_date": "2026-09-05",
        }
    )
    resp = api_client.put("/api/action-plans/ap-upd", json={"title": "Plan actualizado"})
    assert resp.status_code == 200
    assert len(sent) == 1

    fake_db.tables["profiles"][0]["notification_preferences"] = {"action_plan_reminders": False}
    resp = api_client.put("/api/action-plans/ap-upd", json={"responsible": "Luis"})
    assert resp.status_code == 200
    assert len(sent) == 1

    fake_db.tables["profiles"][0]["notification_preferences"] = {"action_plan_reminders": True}
    resp = api_client.put("/api/action-plans/ap-upd", json={"status": "completada"})
    assert resp.status_code == 200
    assert len(sent) == 1

    # Updating a completed plan must not send reminders either.
    resp = api_client.put("/api/action-plans/ap-upd", json={"due_date": "2026-10-01"})
    assert resp.status_code == 200
    assert len(sent) == 1


def test_create_evaluation_defaults_establishment_name_from_profile(api_client, seed_db):
    response = api_client.post(
        "/api/evaluations",
        json={"general_pct": 70, "pa_pct": 70, "po_pct": 70},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["establishment_name"] == PROFILE["establishment_name"]
    assert body["owner_id"] == OWNER["id"]
    stored = [r for r in seed_db.tables["evaluations"] if r["id"] == body["id"]][0]
    assert stored["establishment_name"] == PROFILE["establishment_name"]


def test_drafts_are_isolated_per_user_and_sanitized(api_client, fake_db, tmp_path, monkeypatch):
    from fastapi import HTTPException

    drafts_root = tmp_path / "drafts"
    monkeypatch.setattr(drafts_module, "DRAFTS_DIR", str(drafts_root), raising=False)

    # Legacy shared root file must never be listed for a user.
    drafts_root.mkdir(parents=True, exist_ok=True)
    (drafts_root / "legacy.json").write_text('{"legacy": true}', encoding="utf-8")

    save_a = api_client.post("/api/drafts", json={"pa_values": {"A": {}, "Q": {"x": 1}}})
    assert save_a.status_code == 200
    body_a = save_a.json()
    assert body_a["filename"]
    assert "path" not in body_a

    # Second user gets their own directory and cannot see/load user-a's draft.
    app.dependency_overrides[get_current_user] = lambda: {
        "id": "user-b",
        "email": "b@example.com",
        "role": "owner",
    }
    try:
        save_b = api_client.post("/api/drafts", json={"pa_values": {"B": {}}})
        assert save_b.status_code == 200
        filename_b = save_b.json()["filename"]

        list_b = api_client.get("/api/drafts")
        assert list_b.status_code == 200
        assert {f["filename"] for f in list_b.json()} == {filename_b}

        assert api_client.get(f"/api/drafts/{body_a['filename']}").status_code == 404
    finally:
        app.dependency_overrides[get_current_user] = lambda: dict(OWNER)

    list_a = api_client.get("/api/drafts")
    assert list_a.status_code == 200
    assert {f["filename"] for f in list_a.json()} == {body_a["filename"]}
    assert api_client.get(f"/api/drafts/{body_a['filename']}").status_code == 200
    assert api_client.get(f"/api/drafts/{filename_b}").status_code == 404

    with pytest.raises(HTTPException) as exc:
        asyncio.run(drafts_module.load_draft("../legacy.json", user=dict(OWNER)))
    assert exc.value.status_code == 400

    with pytest.raises(HTTPException) as exc:
        asyncio.run(drafts_module.load_draft("nested/legacy.json", user=dict(OWNER)))
    assert exc.value.status_code == 400


def test_notifications_test_email_recipient_rules(api_client, seed_db, fake_db, monkeypatch):
    sent = []

    def fake_welcome(email, name, establishment_name="GPP"):
        sent.append(email)
        return {"success": True, "message_id": "msg"}

    monkeypatch.setattr(resend_singleton, "send_welcome_email", fake_welcome, raising=False)

    own = api_client.post("/api/notifications/test", json={"email": OWNER["email"]})
    assert own.status_code == 200
    assert sent == [OWNER["email"]]

    foreign = api_client.post("/api/notifications/test", json={"email": "other@example.com"})
    assert foreign.status_code == 403
    assert sent == [OWNER["email"]]

    fake_db.tables["profiles"][0]["role"] = "admin"
    admin_foreign = api_client.post("/api/notifications/test", json={"email": "other@example.com"})
    assert admin_foreign.status_code == 200
    assert sent == [OWNER["email"], "other@example.com"]


def test_comparison_delta_pct_is_null_when_base_is_zero(api_client, seed_db, fake_db):
    fake_db.tables["evaluations"].append(
        {
            "id": "ev-high",
            "owner_id": "user-a",
            "establishment_name": "Mi Restaurante",
            "fecha": "2026-06-01",
            "general_pct": 100.0,
            "pa_pct": 100.0,
            "po_pct": 100.0,
            "evaluaciones_pa": _full_eval(MATRIZ_PA, 5),
            "evaluaciones_po": _full_eval(MATRIZ_PO, 5),
        }
    )

    fake_db.tables["evaluations"].append(
        {
            "id": "ev-zero",
            "owner_id": "user-a",
            "establishment_name": "Mi Restaurante",
            "fecha": "2026-03-01",
            "general_pct": 0.0,
            "pa_pct": 0.0,
            "po_pct": 0.0,
            "evaluaciones_pa": {},
            "evaluaciones_po": {},
        }
    )

    zero_base = api_client.get("/api/comparison/ev-zero/ev-own")
    assert zero_base.status_code == 200
    entry = [p for p in zero_base.json()["pa_comparison"] if p["aspect"] == "PLANEACIÓN"][0]
    assert entry["eval_a_value"] == 0.0
    assert entry["delta_pct"] is None

    computed = api_client.get("/api/comparison/ev-own/ev-high")
    assert computed.status_code == 200
    entry2 = [p for p in computed.json()["pa_comparison"] if p["aspect"] == "PLANEACIÓN"][0]
    assert entry2["eval_a_value"] == pytest.approx(80.0)
    assert entry2["delta_pct"] == pytest.approx(25.0)
