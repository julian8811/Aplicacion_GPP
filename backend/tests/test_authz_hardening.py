"""Authorization hardening tests: roles, invitations, RLS SQL contracts.

All tests use fake local data only; no network, Supabase, or real secrets.
"""
import asyncio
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
from test_ownership import (  # noqa: F401
    FakeDB,
    OWNER,
    PROFILE,
    api_client,
    fake_db,
    seed_db,
    _patch_signup,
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


def test_signup_bootstrap_owner_only_while_no_owner_exists(monkeypatch, fake_db):
    fake_db.tables["profiles"] = [
        {"id": "existing-owner", "email": "owner@example.com", "role": "owner"}
    ]
    created = _patch_signup(monkeypatch, fake_db, "owner@example.com")
    response = TestClient(app).post(
        "/api/auth/signup",
        json={
            "email": "owner@example.com",
            "password": "secret123",
            "establishment_name": "Sede",
        },
    )
    assert response.status_code == 200
    assert response.json()["user"]["role"] == "editor"
    created_profile = next(
        p for p in fake_db.tables["profiles"] if p["id"] == "new-user-id"
    )
    assert created_profile["role"] == "editor"
    assert created[0]["user_metadata"]["role"] == "editor"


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
