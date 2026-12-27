"""Deterministic ownership, branding, and auth-role tests (no network/Supabase)."""
import base64
import copy
import urllib.request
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


class FakeDB:
    def __init__(self):
        self.tables = {}
        self._id_counter = 0

    def new_id(self):
        self._id_counter += 1
        return f"generated-{self._id_counter}"

    def table(self, name):
        return FakeQuery(self, name)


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


class FakeAdminAuth:
    def __init__(self, created_users):
        self.created_users = created_users

    def create_user(self, payload):
        self.created_users.append(payload)
        user_id = "new-user-id"
        self.created_users[-1]["_user_id"] = user_id
        return SimpleNamespace(user=SimpleNamespace(id=user_id, email=payload["email"]))


class FakeAuthEndpoint:
    def __init__(self, user_id, user_metadata, admin_auth):
        self.user_id = user_id
        self.user_metadata = user_metadata
        self.admin = admin_auth

    def sign_in_with_password(self, credentials):
        session = SimpleNamespace(
            access_token="access-token", refresh_token="refresh-token"
        )
        user = SimpleNamespace(
            id=self.user_id,
            email=credentials["email"],
            user_metadata=self.user_metadata,
        )
        return SimpleNamespace(session=session, user=user)


class FakeAuthClient:
    def __init__(self, db, created_users, user_metadata=None):
        self.db = db
        self.created_users = created_users
        self.auth = FakeAuthEndpoint(
            "new-user-id", user_metadata or {}, FakeAdminAuth(created_users)
        )

    def table(self, name):
        return self.db.table(name)


def _patch_signup(monkeypatch, fake_db, bootstrap_email):
    created_users = []
    admin_client = FakeAuthClient(fake_db, created_users)
    anon_client = FakeAuthClient(fake_db, created_users)
    monkeypatch.setattr(
        auth_module,
        "get_settings",
        lambda: SimpleNamespace(bootstrap_owner_email=bootstrap_email),
    )
    monkeypatch.setattr(
        auth_module, "get_supabase_client", lambda: anon_client, raising=False
    )
    monkeypatch.setattr(
        auth_module, "get_supabase_admin_client", lambda: admin_client, raising=False
    )
    monkeypatch.setattr(
        auth_module, "get_db", lambda: fake_db, raising=False
    )
    return created_users


def test_signup_defaults_to_editor_without_bootstrap_email(monkeypatch, fake_db):
    created_users = _patch_signup(monkeypatch, fake_db, "")
    response = TestClient(app).post(
        "/api/auth/signup",
        json={
            "email": "new@example.com",
            "password": "secret123",
            "establishment_name": "Sede",
        },
    )
    assert response.status_code == 200
    assert response.json()["user"]["role"] == "editor"
    assert fake_db.tables["profiles"][0]["role"] == "editor"


def test_signup_grants_owner_only_for_configured_bootstrap_email(
    monkeypatch, fake_db
):
    fake_db.tables["profiles"] = [
        {"id": "existing-user", "email": "existing@example.com", "role": "editor"}
    ]
    created_users = _patch_signup(monkeypatch, fake_db, "Owner@Example.com")
    response = TestClient(app).post(
        "/api/auth/signup",
        json={
            "email": "owner@example.com",
            "password": "secret123",
            "establishment_name": "Sede",
        },
    )
    assert response.status_code == 200
    assert response.json()["user"]["role"] == "owner"
    created = [p for p in fake_db.tables["profiles"] if p["id"] == "new-user-id"]
    assert created and created[0]["role"] == "owner"
    assert created_users[0]["user_metadata"]["role"] == "owner"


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
    assert api_client.put("/api/templates/tpl-other", json={"name": "hacked"}).status_code == 403
    assert api_client.delete("/api/templates/tpl-other").status_code == 403
    assert api_client.get("/api/schedules/sched-foreign").status_code == 403
    assert api_client.put("/api/schedules/sched-foreign", json={"name": "hacked"}).status_code == 403
    assert api_client.delete("/api/schedules/sched-foreign").status_code == 403
    assert fake_db.tables["evaluation_templates"][0]["name"] == "other"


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
