"""Authorization hardening tests: roles, invitations, RLS SQL contracts.

All tests use fake local data only; no network, Supabase, or real secrets.
"""
import asyncio
import re
from datetime import date, timedelta
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from starlette.requests import Request

from main import app
from app.core.dependencies import get_current_user
import app.core.dependencies as deps_module
import app.auth.router as auth_module
from app.email.resend_client import resend_client as resend_singleton
from test_ownership import (  # noqa: F401
    FakeDB,
    OWNER,
    PROFILE,
    api_client,
    fake_db,
    seed_db,
)


REPO = Path(__file__).resolve().parents[2]


def _req(method, path, authorization=None):
    headers = []
    if authorization:
        headers.append((b"authorization", authorization.encode()))
    return Request(
        {
            "type": "http",
            "http_version": "1.1",
            "method": method,
            "scheme": "http",
            "path": path,
            "raw_path": path.encode(),
            "query_string": b"",
            "headers": headers,
            "client": ("testclient", 123),
            "server": ("testserver", 80),
        }
    )


def _jwt_auth(user_id="viewer-1", email="viewer@example.com"):
    user = SimpleNamespace(id=user_id, email=email, user_metadata={})
    return SimpleNamespace(
        auth=SimpleNamespace(set_session=lambda **kw: SimpleNamespace(user=user))
    )


def _invitation(owner_id, role="admin", token="tok-authz"):
    return {
        "id": "inv-authz",
        "owner_id": owner_id,
        "email": "invitee@example.com",
        "role": role,
        "token": token,
        "status": "pendiente",
        "expires_at": (date.today() + timedelta(days=5)).isoformat(),
        "accepted_at": None,
        "created_at": "2026-01-01T00:00:00+00:00",
    }


def _as_user(user):
    app.dependency_overrides[get_current_user] = lambda: dict(user)
    return TestClient(app)


def test_invitation_accept_rejects_non_manager_or_missing_inviter(fake_db):
    invitee = {
        "id": "invitee-1",
        "email": "invitee@example.com",
        "role": "editor",
        "establishment_name": None,
    }
    for inviter_row in (
        None,
        {"id": "owner-1", "email": "m@example.com", "role": "editor"},
        {"id": "owner-1", "email": "m@example.com", "role": "viewer"},
    ):
        fake_db.tables["profiles"] = [
            {"id": "invitee-1", "email": "invitee@example.com", "role": "editor"}
        ]
        if inviter_row:
            fake_db.tables["profiles"].append(dict(inviter_row))
        fake_db.tables["invitations"] = [_invitation("owner-1", role="admin")]
        try:
            client = _as_user(invitee)
            response = client.post("/api/invitations/token/tok-authz/accept")
            assert response.status_code == 403
            assert response.json()["detail"] == "Invitation inviter is not authorized"
            assert fake_db.tables["profiles"][0]["role"] == "editor"
            assert fake_db.tables["invitations"][0]["status"] == "pendiente"
        finally:
            app.dependency_overrides.pop(get_current_user, None)


@pytest.mark.parametrize("manager_role", ["owner", "admin"])
def test_invitation_accept_allows_current_manager_inviter(fake_db, manager_role):
    fake_db.tables["profiles"] = [
        {"id": "invitee-1", "email": "invitee@example.com", "role": "editor"},
        {"id": "owner-1", "email": "m@example.com", "role": manager_role},
    ]
    fake_db.tables["invitations"] = [_invitation("owner-1", role="admin")]
    invitee = {
        "id": "invitee-1",
        "email": "invitee@example.com",
        "role": "editor",
        "establishment_name": None,
    }
    try:
        client = _as_user(invitee)
        response = client.post("/api/invitations/token/tok-authz/accept")
        assert response.status_code == 200
        assert response.json() == {"message": "Invitation accepted", "role": "admin"}
        assert fake_db.tables["profiles"][0]["role"] == "admin"
        assert fake_db.tables["invitations"][0]["status"] == "aceptada"
    finally:
        app.dependency_overrides.pop(get_current_user, None)


def test_invitation_accept_rejects_invalid_or_owner_role(fake_db):
    fake_db.tables["profiles"] = [
        {"id": "invitee-1", "email": "invitee@example.com", "role": "editor"},
        {"id": "owner-1", "email": "m@example.com", "role": "owner"},
    ]
    fake_db.tables["invitations"] = [_invitation("owner-1", role="owner")]
    invitee = {
        "id": "invitee-1",
        "email": "invitee@example.com",
        "role": "editor",
        "establishment_name": None,
    }
    try:
        client = _as_user(invitee)
        response = client.post("/api/invitations/token/tok-authz/accept")
        assert response.status_code == 422
        assert response.json()["detail"] == "Invitation role is not valid"
        assert fake_db.tables["profiles"][0]["role"] == "editor"
    finally:
        app.dependency_overrides.pop(get_current_user, None)


def test_profile_patch_cannot_set_role_or_email(fake_db):
    fake_db.tables["profiles"] = [
        {"id": "user-a", "email": "user@example.com", "role": "editor"}
    ]
    user = {
        "id": "user-a",
        "email": "user@example.com",
        "role": "editor",
        "establishment_name": None,
    }
    try:
        client = _as_user(user)
        response = client.patch(
            "/api/profiles/me",
            json={
                "role": "admin",
                "email": "evil@example.com",
                "full_name": "Allowed Name",
            },
        )
        assert response.status_code == 200
        stored = fake_db.tables["profiles"][0]
        assert stored["role"] == "editor"
        assert stored["email"] == "user@example.com"
        assert stored["full_name"] == "Allowed Name"
    finally:
        app.dependency_overrides.pop(get_current_user, None)


def test_signup_endpoint_blocked_even_for_bootstrap_like_email(monkeypatch, fake_db):
    fake_db.tables["profiles"] = [
        {"id": "existing-owner", "email": "owner@example.com", "role": "owner"}
    ]
    calls = []
    monkeypatch.setattr(
        auth_module,
        "get_db",
        lambda: calls.append("db") or fake_db,
    )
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
    assert len(fake_db.tables["profiles"]) == 1


@pytest.mark.parametrize("invited_role", ["admin", "editor", "viewer"])
def test_owner_invitation_accept_rejected_without_consuming(fake_db, invited_role):
    fake_db.tables["profiles"] = [
        {"id": "invitee-1", "email": "invitee@example.com", "role": "owner"},
        {"id": "owner-1", "email": "m@example.com", "role": "owner"},
    ]
    fake_db.tables["invitations"] = [_invitation("owner-1", role=invited_role)]
    invitee = {
        "id": "invitee-1",
        "email": "invitee@example.com",
        "role": "owner",
        "establishment_name": None,
    }
    try:
        client = _as_user(invitee)
        response = client.post("/api/invitations/token/tok-authz/accept")
        assert response.status_code == 409
        assert response.json()["detail"] == (
            "Owner role cannot be replaced by accepting an invitation"
        )
        invitation = fake_db.tables["invitations"][0]
        assert invitation["status"] == "pendiente"
        assert invitation["accepted_at"] is None
        assert fake_db.tables["profiles"][0]["role"] == "owner"
        retry = client.post("/api/invitations/token/tok-authz/accept")
        assert retry.status_code == 409
        assert fake_db.tables["invitations"][0]["status"] == "pendiente"
        assert fake_db.tables["profiles"][0]["role"] == "owner"
    finally:
        app.dependency_overrides.pop(get_current_user, None)


@pytest.mark.parametrize(
    "current_role,invited_role",
    [
        ("admin", "viewer"),
        ("admin", "editor"),
        ("editor", "viewer"),
        ("viewer", "editor"),
        ("viewer", "admin"),
    ],
)
def test_non_owner_invitation_accept_still_replaces_role(
    fake_db, current_role, invited_role
):
    fake_db.tables["profiles"] = [
        {"id": "invitee-1", "email": "invitee@example.com", "role": current_role},
        {"id": "owner-1", "email": "m@example.com", "role": "owner"},
    ]
    fake_db.tables["invitations"] = [_invitation("owner-1", role=invited_role)]
    invitee = {
        "id": "invitee-1",
        "email": "invitee@example.com",
        "role": current_role,
        "establishment_name": None,
    }
    try:
        client = _as_user(invitee)
        response = client.post("/api/invitations/token/tok-authz/accept")
        assert response.status_code == 200
        assert response.json() == {
            "message": "Invitation accepted",
            "role": invited_role,
        }
        assert fake_db.tables["profiles"][0]["role"] == invited_role
        assert fake_db.tables["invitations"][0]["status"] == "aceptada"
    finally:
        app.dependency_overrides.pop(get_current_user, None)


def test_api_token_cannot_accept_invitation(fake_db):
    fake_db.tables["profiles"] = [
        {"id": "invitee-1", "email": "invitee@example.com", "role": "editor"},
        {"id": "owner-1", "email": "m@example.com", "role": "owner"},
    ]
    fake_db.tables["invitations"] = [_invitation("owner-1", role="admin")]
    user = {
        "id": "invitee-1",
        "email": "invitee@example.com",
        "role": "editor",
        "establishment_name": None,
        "auth_method": "api_token",
    }
    try:
        client = _as_user(user)
        response = client.post("/api/invitations/token/tok-authz/accept")
        assert response.status_code == 403
        assert response.json()["detail"] == "API tokens cannot accept invitations"
        assert fake_db.tables["invitations"][0]["status"] == "pendiente"
        assert fake_db.tables["profiles"][0]["role"] == "editor"
    finally:
        app.dependency_overrides.pop(get_current_user, None)


def test_invitation_accept_rejects_unverified_user_without_consuming(fake_db):
    fake_db.tables["auth.users"] = [
        {
            "id": "invitee-1",
            "email": "invitee@example.com",
            "email_confirmed_at": None,
        }
    ]
    fake_db.tables["profiles"] = [
        {"id": "invitee-1", "email": "invitee@example.com", "role": "editor"},
        {"id": "owner-1", "email": "m@example.com", "role": "owner"},
    ]
    fake_db.tables["invitations"] = [_invitation("owner-1", role="admin")]
    invitee = {
        "id": "invitee-1",
        "email": "invitee@example.com",
        "role": "editor",
        "establishment_name": None,
    }
    try:
        client = _as_user(invitee)
        response = client.post("/api/invitations/token/tok-authz/accept")
        assert response.status_code == 403
        assert response.json()["detail"] == "Email verification required"
        assert fake_db.tables["invitations"][0]["status"] == "pendiente"
        assert fake_db.tables["profiles"][0]["role"] == "editor"
    finally:
        app.dependency_overrides.pop(get_current_user, None)


def test_invitation_accept_rpc_failure_keeps_invitation_pending(fake_db, monkeypatch):
    fake_db.tables["profiles"] = [
        {"id": "invitee-1", "email": "invitee@example.com", "role": "editor"},
        {"id": "owner-1", "email": "m@example.com", "role": "owner"},
    ]
    fake_db.tables["invitations"] = [_invitation("owner-1", role="admin")]

    class FailingRpc:
        def execute(self):
            raise RuntimeError("simulated database failure")

    monkeypatch.setattr(fake_db, "rpc", lambda name, params=None: FailingRpc())
    invitee = {
        "id": "invitee-1",
        "email": "invitee@example.com",
        "role": "editor",
        "establishment_name": None,
    }
    try:
        client = _as_user(invitee)
        response = client.post("/api/invitations/token/tok-authz/accept")
        assert response.status_code == 503
        assert response.json()["detail"] == "Invitation could not be completed"
        assert fake_db.tables["invitations"][0]["status"] == "pendiente"
        assert fake_db.tables["invitations"][0]["accepted_at"] is None
        assert fake_db.tables["profiles"][0]["role"] == "editor"
    finally:
        app.dependency_overrides.pop(get_current_user, None)


def test_invitation_accept_concurrent_claim_is_rejected(fake_db, monkeypatch):
    fake_db.tables["profiles"] = [
        {"id": "invitee-1", "email": "invitee@example.com", "role": "editor"},
        {"id": "owner-1", "email": "m@example.com", "role": "owner"},
    ]
    fake_db.tables["invitations"] = [_invitation("owner-1", role="admin")]
    original_rpc = fake_db.rpc

    def racing_rpc(name, params=None):
        # Simulate another concurrent request consuming the invitation right
        # after this request passed its pre-validation query.
        fake_db.tables["invitations"][0]["status"] = "aceptada"
        return original_rpc(name, params)

    monkeypatch.setattr(fake_db, "rpc", racing_rpc)
    invitee = {
        "id": "invitee-1",
        "email": "invitee@example.com",
        "role": "editor",
        "establishment_name": None,
    }
    try:
        client = _as_user(invitee)
        response = client.post("/api/invitations/token/tok-authz/accept")
        assert response.status_code == 422
        assert response.json()["detail"] == "Invitation is not valid"
        # The losing request must not grant a role on top of the consumed token.
        assert fake_db.tables["profiles"][0]["role"] == "editor"
    finally:
        app.dependency_overrides.pop(get_current_user, None)


def test_frontend_uses_supabase_only_for_auth_not_direct_tables():
    frontend_src = REPO / "frontend/src"
    assert any(
        re.search(r"supabase\.auth\s*\.", path.read_text())
        for path in frontend_src.rglob("*.ts*")
        if path.is_file()
    )
    for path in frontend_src.rglob("*.ts*"):
        if not path.is_file():
            continue
        text = path.read_text()
        assert not re.search(r"supabase\s*\.\s*from\s*\(", text), path
        assert not re.search(r"supabase\s*\.\s*rpc\s*\(", text), path
        assert not re.search(r"supabase\s*\.\s*storage\b", text), path


def test_optional_user_and_require_role_enforce_viewer_read_only(monkeypatch, fake_db):
    fake_db.tables["profiles"] = [
        {"id": "viewer-1", "email": "viewer@example.com", "role": "viewer"}
    ]
    monkeypatch.setattr(deps_module, "get_db", lambda: fake_db)
    monkeypatch.setattr(deps_module, "get_supabase_client", lambda: _jwt_auth())

    assert asyncio.run(deps_module.get_optional_user(None, None)) is None
    assert asyncio.run(
        deps_module.get_optional_user("Bearer jwt", _req("GET", "/api/evaluations"))
    )["role"] == "viewer"
    with pytest.raises(HTTPException) as exc:
        asyncio.run(
            deps_module.get_optional_user("Bearer jwt", _req("POST", "/api/evaluations"))
        )
    assert exc.value.status_code == 403
    assert exc.value.detail == "Read-only role"

    checker = deps_module.require_role(["viewer"])
    assert asyncio.run(
        checker(_req("GET", "/api/evaluations", "Bearer jwt"))
    )["role"] == "viewer"
    with pytest.raises(HTTPException) as exc:
        asyncio.run(checker(_req("PATCH", "/api/evaluations", "Bearer jwt")))
    assert exc.value.status_code == 403
    assert exc.value.detail == "Read-only role"


def test_guest_dependency_fails_closed():
    with pytest.raises(HTTPException) as exc:
        asyncio.run(deps_module.get_guest_user())
    assert exc.value.status_code == 401
    assert exc.value.detail == "Not authenticated"


def test_notifications_send_targets_only_authenticated_user_email(
    api_client, seed_db, fake_db, monkeypatch
):
    sent = []

    def fake_welcome(email, name, establishment="GPP"):
        sent.append((email, name, establishment))
        return {"success": True, "message_id": "msg"}

    monkeypatch.setattr(
        resend_singleton, "send_welcome_email", fake_welcome, raising=False
    )
    response = api_client.post(
        "/api/notifications/send",
        json={
            "type": "welcome",
            "user_id": "some-other-user",
            "data": {"name": "X", "establishment_name": "E"},
        },
    )
    assert response.status_code == 200
    assert sent == [(OWNER["email"], "X", "E")]
    assert all("some-other-user" not in str(item) for item in sent)


def test_sql_authz_hardening_contract_and_014_preserved():
    schema = (REPO / "backend/supabase_schema.sql").read_text()
    migration_014 = (
        REPO / "supabase/migrations/014_roadmap_phase3e.sql"
    ).read_text()
    migration_015 = (
        REPO
        / "supabase/migrations/015_harden_profile_and_invitation_roles.sql"
    ).read_text()

    # 014 stays untouched for databases that may already have applied it.
    assert "public.is_manager_role" not in migration_014
    assert "guard_profiles_security_fields" not in migration_014
    assert (
        'CREATE POLICY "invitations_insert_own" ON public.invitations\n'
        "    FOR INSERT TO authenticated\n"
        "    WITH CHECK (owner_id = (SELECT auth.uid()));"
    ) in migration_014

    for text, prefix in ((schema, ""), (migration_015, "public.")):
        assert "CREATE OR REPLACE FUNCTION public.guard_profiles_security_fields()" in text
        assert "profiles_direct_insert_forbidden" in text
        assert "profiles_privileged_fields_forbidden" in text
        assert "CREATE TRIGGER guard_profiles_security_fields" in text
        assert "BEFORE INSERT OR UPDATE ON " in text
        assert "CREATE OR REPLACE FUNCTION public.is_manager_role()" in text
        assert "GRANT EXECUTE ON FUNCTION public.is_manager_role() TO authenticated;" in text
        assert (
            f'CREATE POLICY "invitations_insert_own" ON {prefix}invitations'
            in text
        )
        assert f"ON {prefix}invitations" in text and "public.is_manager_role()" in text
        for policy in (
            "invitations_select_own",
            "invitations_insert_own",
            "invitations_update_own",
            "invitations_delete_own",
        ):
            assert f'DROP POLICY IF EXISTS "{policy}" ON {prefix}invitations;' in text
            assert f'CREATE POLICY "{policy}" ON {prefix}invitations' in text

    assert migration_015.count("DROP POLICY IF EXISTS") == 4
    assert migration_015.count("CREATE POLICY ") == 4
    assert "DROP TABLE" not in migration_015
    assert "ALTER TABLE public.profiles DROP" not in migration_015
    assert "DELETE FROM" not in migration_015
    assert "DROP TRIGGER IF EXISTS guard_profiles_security_fields ON public.profiles;" in migration_015

    migration_016 = (
        REPO / "supabase/migrations/016_bootstrap_and_direct_access_hardening.sql"
    ).read_text()
    for text in (schema, migration_016):
        assert "CREATE OR REPLACE FUNCTION public.bootstrap_owner(" in text
        assert "bootstrap_owner_email_not_verified" in text
        assert "bootstrap_owner_already_initialized" in text
        assert "bootstrap_owner_ambiguous_state" in text
        assert "pg_advisory_xact_lock" in text
        assert "CREATE OR REPLACE FUNCTION public.accept_invitation(" in text
        assert "'unverified'::text" in text
        assert "FROM PUBLIC, anon, authenticated;" in text
        assert "TO service_role;" in text
        assert "profiles_single_owner_idx" not in text
        # No global/default privilege changes that touch foreign/future objects.
        assert "ON ALL TABLES IN SCHEMA public" not in text
        assert "ON ALL SEQUENCES IN SCHEMA public" not in text
        assert "ALTER DEFAULT PRIVILEGES" not in text
        assert "REVOKE USAGE ON SCHEMA" not in text
    assert "REVOKE ALL ON FUNCTION public.bootstrap_owner(uuid, text) FROM PUBLIC, anon, authenticated;" in migration_016
    assert "REVOKE ALL ON FUNCTION public.accept_invitation(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;" in migration_016
    for table in (
        "public.profiles",
        "public.invitations",
        "public.evaluations",
        "public.action_plans",
        "public.industry_benchmarks",
        "public.training_records",
    ):
        assert table in migration_016

    migration_017 = (
        REPO / "supabase/migrations/017_reject_owner_downgrade_on_invitation.sql"
    ).read_text()
    for text in (schema, migration_017):
        assert "CREATE OR REPLACE FUNCTION public.accept_invitation(" in text
        assert "owner_protected" in text
        assert "FROM public.profiles p" in text and "FOR UPDATE;" in text
        assert "ON ALL TABLES IN SCHEMA public" not in text
        assert "ON ALL SEQUENCES IN SCHEMA public" not in text
        assert "ALTER DEFAULT PRIVILEGES" not in text
        assert "REVOKE USAGE ON SCHEMA" not in text
        assert "profiles_single_owner_idx" not in text
    assert "REVOKE ALL ON FUNCTION public.accept_invitation(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;" in migration_017
    assert "GRANT EXECUTE ON FUNCTION public.accept_invitation(uuid, uuid, text, text) TO service_role;" in migration_017
    assert "REVOKE ALL PRIVILEGES ON TABLE" not in migration_017
