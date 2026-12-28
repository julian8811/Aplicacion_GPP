"""Tests for roadmap phase 3E: invitations/roles, viewer guard and MCP server.

All storage and HTTP layers are faked; no network or real Supabase access.
"""
import asyncio
import hashlib
import json
import re
from datetime import date, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from starlette.requests import Request

from main import app
from app.core.dependencies import get_current_user
from app.recomendaciones import MATRIZ_RECOMENDACIONES

import app.core.dependencies as deps_module
import app.auth.router as auth_module

from test_ownership import (  # noqa: F401
    FakeDB,
    OWNER,
    PROFILE,
    api_client,
    fake_db,
    seed_db,
)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

INVITATION_FIELDS = {
    "id",
    "owner_id",
    "email",
    "role",
    "token",
    "status",
    "expires_at",
    "accepted_at",
    "created_at",
    "is_expired",
}

PUBLIC_FIELDS = {"email", "role", "status", "expires_at", "valid"}


def _invitation_row(
    inv_id="inv-1",
    owner_id="user-a",
    email="user@example.com",
    role="editor",
    token="tok-inv-1",
    status="pendiente",
    expires_at=None,
    accepted_at=None,
    created_at="2026-01-01T00:00:00+00:00",
):
    return {
        "id": inv_id,
        "owner_id": owner_id,
        "email": email,
        "role": role,
        "token": token,
        "status": status,
        "expires_at": expires_at,
        "accepted_at": accepted_at,
        "created_at": created_at,
    }


def _token_row(token, owner_id="user-a", row_id="tok-1", revoked_at=None):
    return {
        "id": row_id,
        "owner_id": owner_id,
        "name": "Token",
        "token_hash": hashlib.sha256(token.encode()).hexdigest(),
        "token_prefix": token[:12],
        "last_used_at": None,
        "revoked_at": revoked_at,
        "created_at": "2026-01-01T00:00:00+00:00",
    }


def _request(method, path):
    return Request(
        {
            "type": "http",
            "http_version": "1.1",
            "method": method,
            "scheme": "http",
            "path": path,
            "raw_path": path.encode(),
            "query_string": b"",
            "headers": [],
            "client": ("testclient", 123),
            "server": ("testserver", 80),
        }
    )


@pytest.fixture
def client_as(fake_db):
    """Create a TestClient with an overridden user of a chosen role."""
    created = []

    def _make(role, **overrides):
        user = {
            "id": "user-a",
            "email": "owner@example.com",
            "role": role,
            "establishment_name": None,
        }
        user.update(overrides)
        app.dependency_overrides[get_current_user] = lambda: dict(user)
        client = TestClient(app)
        created.append(client)
        return client

    yield _make
    app.dependency_overrides.pop(get_current_user, None)


def _jwt_auth(user_id="viewer-1", email="viewer@example.com"):
    user = SimpleNamespace(id=user_id, email=email, user_metadata={})
    return SimpleNamespace(
        auth=SimpleNamespace(
            set_session=lambda **kwargs: SimpleNamespace(user=user)
        )
    )


# ---------------------------------------------------------------------------
# S1/S3 - Migration 014 and base schema contract
# ---------------------------------------------------------------------------


def test_migration_014_and_base_schema_contract():
    repo = Path(__file__).resolve().parents[2]
    schema = (repo / "backend/supabase_schema.sql").read_text()
    migration = (repo / "supabase/migrations/014_roadmap_phase3e.sql").read_text()

    columns = [
        "id UUID PRIMARY KEY DEFAULT gen_random_uuid()",
        "owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE",
        "email TEXT NOT NULL",
        "role TEXT DEFAULT 'editor' CHECK (role IN ('admin', 'editor', 'viewer'))",
        "token TEXT NOT NULL UNIQUE",
        "status TEXT DEFAULT 'pendiente' CHECK (status IN ('pendiente', 'aceptada', 'revocada'))",
        "expires_at DATE",
        "accepted_at TIMESTAMPTZ",
        "created_at TIMESTAMPTZ DEFAULT now()",
    ]

    assert "CREATE TABLE IF NOT EXISTS public.invitations" in migration
    assert "CREATE TABLE IF NOT EXISTS invitations" in schema
    for column in columns:
        assert column in migration, f"migration missing: {column}"
        assert column in schema, f"schema missing: {column}"

    for text, prefix in ((migration, "public."), (schema, "")):
        assert (
            f"CREATE INDEX IF NOT EXISTS invitations_owner_id_idx ON {prefix}invitations (owner_id)"
            in text
        )
        assert (
            f"CREATE UNIQUE INDEX IF NOT EXISTS invitations_token_idx ON {prefix}invitations (token)"
            in text
        )
        assert f"ALTER TABLE {prefix}invitations ENABLE ROW LEVEL SECURITY" in text
        for action in ("select", "insert", "update", "delete"):
            policy = f"invitations_{action}_own"
            assert f'DROP POLICY IF EXISTS "{policy}"' in text
            assert f'CREATE POLICY "{policy}" ON {prefix}invitations' in text

    # 014 remains untouched (existing deployments may already have applied it).
    assert (
        'CREATE POLICY "invitations_select_own" ON public.invitations\n'
        "    FOR SELECT TO authenticated\n"
        "    USING (owner_id = (SELECT auth.uid()));"
    ) in migration
    assert (
        'CREATE POLICY "invitations_insert_own" ON public.invitations\n'
        "    FOR INSERT TO authenticated\n"
        "    WITH CHECK (owner_id = (SELECT auth.uid()));"
    ) in migration
    assert (
        'CREATE POLICY "invitations_update_own" ON public.invitations\n'
        "    FOR UPDATE TO authenticated\n"
        "    USING (owner_id = (SELECT auth.uid()))\n"
        "    WITH CHECK (owner_id = (SELECT auth.uid()));"
    ) in migration
    assert (
        'CREATE POLICY "invitations_delete_own" ON public.invitations\n'
        "    FOR DELETE TO authenticated\n"
        "    USING (owner_id = (SELECT auth.uid()));"
    ) in migration

    # Base schema and forward migration require a manager role for invitations.
    hardening = (repo / "supabase/migrations/015_harden_profile_and_invitation_roles.sql").read_text()
    for text, prefix in ((schema, ""), (hardening, "public.")):
        assert "CREATE OR REPLACE FUNCTION public.guard_profiles_security_fields()" in text
        assert "profiles_privileged_fields_forbidden" in text
        assert "CREATE TRIGGER guard_profiles_security_fields" in text
        assert "CREATE OR REPLACE FUNCTION public.is_manager_role()" in text
        assert (
            f'CREATE POLICY "invitations_select_own" ON {prefix}invitations\n'
            "    FOR SELECT TO authenticated\n"
            "    USING (owner_id = (SELECT auth.uid()) AND public.is_manager_role());"
        ) in text
        assert (
            f'CREATE POLICY "invitations_insert_own" ON {prefix}invitations\n'
            "    FOR INSERT TO authenticated\n"
            "    WITH CHECK (owner_id = (SELECT auth.uid()) AND public.is_manager_role());"
        ) in text
        assert (
            f'CREATE POLICY "invitations_update_own" ON {prefix}invitations\n'
            "    FOR UPDATE TO authenticated\n"
            "    USING (owner_id = (SELECT auth.uid()) AND public.is_manager_role())\n"
            "    WITH CHECK (owner_id = (SELECT auth.uid()) AND public.is_manager_role());"
        ) in text
        assert (
            f'CREATE POLICY "invitations_delete_own" ON {prefix}invitations\n'
            "    FOR DELETE TO authenticated\n"
            "    USING (owner_id = (SELECT auth.uid()) AND public.is_manager_role());"
        ) in text

    # Idempotent 014: 1 table, 2 indexes, 4 policies.
    assert migration.count("CREATE TABLE IF NOT EXISTS") == 1
    assert migration.count("CREATE INDEX IF NOT EXISTS") == 1
    assert migration.count("CREATE UNIQUE INDEX IF NOT EXISTS") == 1
    assert migration.count("DROP POLICY IF EXISTS") == 4
    assert migration.count("CREATE POLICY ") == 4
    assert "DROP TABLE" not in migration


# ---------------------------------------------------------------------------
# S1 - Roles / profile resolution
# ---------------------------------------------------------------------------


def test_role_resolution_accepts_viewer_and_falls_back_to_editor(monkeypatch, fake_db):
    assert "viewer" in auth_module.VALID_ROLES
    assert "viewer" in deps_module.VALID_ROLES

    user = SimpleNamespace(email="v@example.com", user_metadata={})
    assert auth_module._resolve_profile_data(user, {"role": "viewer"})[0] == "viewer"
    assert auth_module._resolve_profile_data(user, {"role": "owner"})[0] == "owner"
    assert auth_module._resolve_profile_data(user, {"role": "admin"})[0] == "admin"
    assert auth_module._resolve_profile_data(user, {"role": "editor"})[0] == "editor"
    assert auth_module._resolve_profile_data(user, {"role": "bogus"})[0] == "editor"
    assert auth_module._resolve_profile_data(user, None)[0] == "editor"

    monkeypatch.setattr(deps_module, "get_db", lambda: fake_db)
    fake_db.tables["profiles"] = [
        {"id": "viewer-1", "email": "v@example.com", "role": "viewer"}
    ]
    assert deps_module._resolve_profile_fields("viewer-1")[0] == "viewer"

    fake_db.tables["profiles"] = [
        {"id": "viewer-1", "email": "v@example.com", "role": "unknown"}
    ]
    assert deps_module._resolve_profile_fields("viewer-1")[0] == "editor"

    fake_db.tables["profiles"] = []
    assert deps_module._resolve_profile_fields("missing")[0] == "editor"


# ---------------------------------------------------------------------------
# S1 - Invitations management endpoints
# ---------------------------------------------------------------------------


def test_invitation_create_normalizes_and_ignores_client_fields(api_client, fake_db):
    response = api_client.post(
        "/api/invitations",
        json={
            "email": "  New.User@Example.COM  ",
            "token": "client-chosen",
            "owner_id": "evil-owner",
            "status": "aceptada",
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert set(body) == INVITATION_FIELDS
    assert body["email"] == "new.user@example.com"
    assert body["role"] == "editor"
    assert body["owner_id"] == OWNER["id"]
    assert body["status"] == "pendiente"
    assert body["token"] != "client-chosen"
    assert re.fullmatch(r"[A-Za-z0-9_-]+", body["token"])
    assert len(body["token"]) >= 24
    assert body["expires_at"] is None
    assert body["accepted_at"] is None
    assert body["is_expired"] is False
    assert body["created_at"]
    assert fake_db.tables["invitations"][0]["token"] == body["token"]

    second = api_client.post(
        "/api/invitations",
        json={"email": "other@example.com", "role": "viewer"},
    )
    assert second.status_code == 200
    assert second.json()["role"] == "viewer"
    assert second.json()["token"] != body["token"]


def test_invitation_create_validation(api_client, fake_db):
    for bad_email in ("", "   ", "not-an-email", "user@domain", "a b@c.com", "user@do main.com"):
        response = api_client.post("/api/invitations", json={"email": bad_email})
        assert response.status_code == 422, bad_email

    assert (
        api_client.post(
            "/api/invitations", json={"email": "x@example.com", "role": "owner"}
        ).status_code
        == 422
    )
    assert (
        api_client.post(
            "/api/invitations", json={"email": "x@example.com", "role": "superadmin"}
        ).status_code
        == 422
    )

    yesterday = (date.today() - timedelta(days=1)).isoformat()
    for bad_date in (
        "2026/01/01",
        "not-a-date",
        "2026-02-30",
        "2026-1-1",
        yesterday,
    ):
        response = api_client.post(
            "/api/invitations",
            json={"email": "date@example.com", "expires_at": bad_date},
        )
        assert response.status_code == 422, bad_date

    assert fake_db.tables.get("invitations", []) == []

    today = date.today().isoformat()
    ok = api_client.post(
        "/api/invitations",
        json={"email": "today@example.com", "expires_at": today},
    )
    assert ok.status_code == 200
    assert ok.json()["expires_at"] == today
    assert ok.json()["is_expired"] is False


def test_invitation_duplicate_pending_same_email_rejected(api_client, fake_db):
    first = api_client.post(
        "/api/invitations", json={"email": "User@Example.com"}
    )
    assert first.status_code == 200
    count = len(fake_db.tables["invitations"])

    duplicate = api_client.post(
        "/api/invitations", json={"email": "  user@example.com  "}
    )
    assert duplicate.status_code == 422
    assert duplicate.json()["detail"] == "Pending invitation already exists"
    assert len(fake_db.tables["invitations"]) == count

    # A pending invitation from another owner does not block this user.
    fake_db.tables["invitations"].append(
        _invitation_row(
            inv_id="foreign-pending",
            owner_id="user-b",
            email="other@example.com",
            token="tok-foreign",
        )
    )
    allowed = api_client.post("/api/invitations", json={"email": "other@example.com"})
    assert allowed.status_code == 200

    # Non-pending invitations do not block a new invitation.
    fake_db.tables["invitations"].append(
        _invitation_row(
            inv_id="revoked",
            email="revoked@example.com",
            token="tok-revoked",
            status="revocada",
        )
    )
    again = api_client.post("/api/invitations", json={"email": "revoked@example.com"})
    assert again.status_code == 200


def test_invitation_list_own_ordered_and_is_expired(api_client, fake_db):
    fake_db.tables["invitations"] = [
        _invitation_row(
            inv_id="old",
            email="old@example.com",
            token="tok-old",
            created_at="2026-01-01T00:00:00+00:00",
            expires_at="2000-01-01",
        ),
        _invitation_row(
            inv_id="new",
            email="new@example.com",
            token="tok-new",
            created_at="2026-03-01T00:00:00+00:00",
            expires_at="2999-12-31",
        ),
        _invitation_row(
            inv_id="mid",
            email="mid@example.com",
            token="tok-mid",
            created_at="2026-02-01T00:00:00+00:00",
        ),
        _invitation_row(
            inv_id="foreign",
            owner_id="user-b",
            email="foreign@example.com",
            token="tok-foreign",
            created_at="2026-04-01T00:00:00+00:00",
        ),
    ]
    response = api_client.get("/api/invitations")
    assert response.status_code == 200
    rows = response.json()
    assert [row["id"] for row in rows] == ["new", "mid", "old"]
    by_id = {row["id"]: row for row in rows}
    assert by_id["old"]["is_expired"] is True
    assert by_id["new"]["is_expired"] is False
    assert by_id["mid"]["is_expired"] is False
    for row in rows:
        assert set(row) == INVITATION_FIELDS


def test_invitation_management_permissions(api_client, client_as, fake_db):
    assert api_client.get("/api/invitations").status_code == 200

    admin = client_as("admin", id="admin-1", email="admin@example.com")
    created = admin.post("/api/invitations", json={"email": "x@example.com"})
    assert created.status_code == 200
    assert created.json()["owner_id"] == "admin-1"
    assert admin.get("/api/invitations").status_code == 200

    editor = client_as("editor", id="editor-1", email="editor@example.com")
    for method, path, body in (
        ("get", "/api/invitations", None),
        ("post", "/api/invitations", {"email": "e@example.com"}),
        ("delete", "/api/invitations/inv-1", None),
    ):
        response = getattr(editor, method)(path, **({"json": body} if body else {}))
        assert response.status_code == 403, (method, path)
        assert response.json()["detail"] == "Insufficient permissions"

    viewer = client_as("viewer", id="viewer-1", email="viewer@example.com")
    response = viewer.get("/api/invitations")
    assert response.status_code == 403
    assert response.json()["detail"] == "Insufficient permissions"


def test_invitation_delete_revoke_ownership_and_accepted(api_client, fake_db):
    fake_db.tables["invitations"] = [
        _invitation_row(inv_id="pending", token="tok-pending"),
        _invitation_row(
            inv_id="accepted",
            token="tok-accepted",
            status="aceptada",
            accepted_at="2026-01-02T00:00:00+00:00",
        ),
        _invitation_row(inv_id="foreign", owner_id="user-b", token="tok-foreign"),
    ]

    revoked = api_client.delete("/api/invitations/pending")
    assert revoked.status_code == 200
    body = revoked.json()
    assert set(body) == INVITATION_FIELDS
    assert body["status"] == "revocada"
    assert body["is_expired"] is False

    again = api_client.delete("/api/invitations/pending")
    assert again.status_code == 200
    assert again.json()["status"] == "revocada"

    accepted = api_client.delete("/api/invitations/accepted")
    assert accepted.status_code == 422
    assert accepted.json()["detail"] == "Invitation already accepted"
    accepted_row = [
        row for row in fake_db.tables["invitations"] if row["id"] == "accepted"
    ][0]
    assert accepted_row["status"] == "aceptada"

    for missing in ("foreign", "does-not-exist"):
        response = api_client.delete(f"/api/invitations/{missing}")
        assert response.status_code == 404
        assert response.json()["detail"] == "Invitation not found"
    foreign_row = [
        row for row in fake_db.tables["invitations"] if row["id"] == "foreign"
    ][0]
    assert foreign_row["status"] == "pendiente"


# ---------------------------------------------------------------------------
# S1 - Public invitation lookup and accept
# ---------------------------------------------------------------------------


def test_public_invitation_lookup_valid_and_no_leak(fake_db):
    fake_db.tables["invitations"] = [
        _invitation_row(
            inv_id="inv-valid",
            owner_id="secret-owner",
            email="invitee@example.com",
            role="viewer",
            token="tok-public",
            expires_at="2999-12-31",
        ),
        _invitation_row(
            inv_id="inv-expired",
            owner_id="secret-owner",
            email="expired@example.com",
            token="tok-expired",
            expires_at="2000-01-01",
        ),
        _invitation_row(
            inv_id="inv-revoked",
            owner_id="secret-owner",
            email="revoked@example.com",
            token="tok-revoked",
            status="revocada",
        ),
        _invitation_row(
            inv_id="inv-accepted",
            owner_id="secret-owner",
            email="accepted@example.com",
            token="tok-accepted",
            status="aceptada",
            accepted_at="2026-01-02T00:00:00+00:00",
        ),
    ]
    client = TestClient(app)
    app.dependency_overrides.pop(get_current_user, None)

    valid = client.get("/api/invitations/token/tok-public")
    assert valid.status_code == 200
    body = valid.json()
    assert set(body) == PUBLIC_FIELDS
    assert body == {
        "email": "invitee@example.com",
        "role": "viewer",
        "status": "pendiente",
        "expires_at": "2999-12-31",
        "valid": True,
    }
    assert "secret-owner" not in valid.text
    assert "tok-public" not in valid.text

    for token in ("tok-expired", "tok-revoked", "tok-accepted"):
        response = client.get(f"/api/invitations/token/{token}")
        assert response.status_code == 200
        assert response.json()["valid"] is False
        assert set(response.json()) == PUBLIC_FIELDS

    missing = client.get("/api/invitations/token/missing")
    assert missing.status_code == 404
    assert missing.json()["detail"] == "Invitation not found"


def test_invitation_accept_success_updates_profile_and_invitation(client_as, fake_db):
    fake_db.tables["profiles"] = [
        {"id": "user-a", "email": "user@example.com", "role": "editor"},
        {"id": "owner-1", "email": "manager@example.com", "role": "owner"},
    ]
    fake_db.tables["invitations"] = [
        _invitation_row(
            inv_id="inv-accept",
            owner_id="owner-1",
            email="user@example.com",
            role="viewer",
            token="tok-accept",
            expires_at=(date.today() + timedelta(days=5)).isoformat(),
        )
    ]
    client = client_as("editor", email="  USER@Example.COM  ")

    response = client.post("/api/invitations/token/tok-accept/accept")
    assert response.status_code == 200
    assert response.json() == {"message": "Invitation accepted", "role": "viewer"}

    profile = next(p for p in fake_db.tables["profiles"] if p["id"] == "user-a")
    assert profile["role"] == "viewer"
    invitation = fake_db.tables["invitations"][0]
    assert invitation["status"] == "aceptada"
    assert invitation["accepted_at"]
    datetime.fromisoformat(invitation["accepted_at"])


def test_invitation_accept_upserts_missing_profile(client_as, fake_db):
    fake_db.tables["profiles"] = [
        {"id": "owner-1", "email": "manager@example.com", "role": "owner"}
    ]
    fake_db.tables["invitations"] = [
        _invitation_row(
            inv_id="inv-upsert",
            owner_id="owner-1",
            email="newuser@example.com",
            role="admin",
            token="tok-upsert",
        )
    ]
    client = client_as("editor", id="new-user", email="newuser@example.com")

    response = client.post("/api/invitations/token/tok-upsert/accept")
    assert response.status_code == 200
    assert response.json() == {"message": "Invitation accepted", "role": "admin"}
    created = next(p for p in fake_db.tables["profiles"] if p["id"] == "new-user")
    assert created == {"id": "new-user", "email": "newuser@example.com", "role": "admin"}


def test_invitation_accept_errors(client_as, fake_db):
    fake_db.tables["profiles"] = [
        {"id": "user-a", "email": "user@example.com", "role": "editor"}
    ]
    fake_db.tables["invitations"] = [
        _invitation_row(
            inv_id="inv-pending", email="user@example.com", token="tok-pending"
        ),
        _invitation_row(
            inv_id="inv-mismatch",
            email="someone@example.com",
            token="tok-mismatch",
        ),
        _invitation_row(
            inv_id="inv-expired",
            email="user@example.com",
            token="tok-expired",
            expires_at="2000-01-01",
        ),
        _invitation_row(
            inv_id="inv-revoked",
            email="user@example.com",
            token="tok-revoked",
            status="revocada",
        ),
        _invitation_row(
            inv_id="inv-accepted",
            email="user@example.com",
            token="tok-accepted",
            status="aceptada",
            accepted_at="2026-01-02T00:00:00+00:00",
        ),
    ]
    client = client_as("editor", id="user-a", email="user@example.com")

    missing = client.post("/api/invitations/token/nope/accept")
    assert missing.status_code == 404
    assert missing.json()["detail"] == "Invitation not found"

    for token in ("tok-expired", "tok-revoked", "tok-accepted"):
        response = client.post(f"/api/invitations/token/{token}/accept")
        assert response.status_code == 422
        assert response.json()["detail"] == "Invitation is not valid"

    mismatch = client.post("/api/invitations/token/tok-mismatch/accept")
    assert mismatch.status_code == 403
    assert mismatch.json()["detail"] == "Invitation email does not match current user"
    assert fake_db.tables["profiles"][0]["role"] == "editor"

    statuses = {row["id"]: row["status"] for row in fake_db.tables["invitations"]}
    assert statuses["inv-pending"] == "pendiente"
    assert statuses["inv-mismatch"] == "pendiente"
    assert statuses["inv-expired"] == "pendiente"


def test_invitation_accept_requires_authentication(fake_db):
    app.dependency_overrides.pop(get_current_user, None)
    client = TestClient(app)
    response = client.post("/api/invitations/token/tok-accept/accept")
    assert response.status_code == 401
    assert response.json()["detail"] == "Not authenticated"


# ---------------------------------------------------------------------------
# S1 - Viewer read-only guard
# ---------------------------------------------------------------------------


def test_viewer_guard_direct_get_current_user(monkeypatch, fake_db):
    token = "gpp_viewer_direct_token_123"
    fake_db.tables["api_tokens"] = [_token_row(token, owner_id="viewer-1")]
    fake_db.tables["profiles"] = [
        {"id": "viewer-1", "email": "viewer@example.com", "role": "viewer"}
    ]
    monkeypatch.setattr(deps_module, "get_db", lambda: fake_db)

    # No request object (direct/back-compat call) remains allowed.
    user = asyncio.run(deps_module.get_current_user(f"Bearer {token}"))
    assert user["role"] == "viewer"

    for method in ("GET", "HEAD", "OPTIONS"):
        result = asyncio.run(
            deps_module.get_current_user(
                f"Bearer {token}", _request(method, "/api/evaluations")
            )
        )
        assert result["role"] == "viewer"

    for method in ("POST", "PUT", "PATCH", "DELETE"):
        with pytest.raises(HTTPException) as exc:
            asyncio.run(
                deps_module.get_current_user(
                    f"Bearer {token}", _request(method, "/api/evaluations")
                )
            )
        assert exc.value.status_code == 403
        assert exc.value.detail == "Read-only role"

    for method, path in (
        ("POST", "/api/auth/login"),
        ("POST", "/api/auth/signup"),
        ("POST", "/api/invitations/token/tok-1/accept"),
        ("POST", "/api/invitations/token/tok-1"),
        ("POST", "/api/mcp"),
    ):
        result = asyncio.run(
            deps_module.get_current_user(f"Bearer {token}", _request(method, path))
        )
        assert result["role"] == "viewer"


def test_viewer_guard_allows_non_viewer_mutations_direct(monkeypatch, fake_db):
    token = "gpp_editor_direct_token_123"
    fake_db.tables["api_tokens"] = [_token_row(token, owner_id="editor-1")]
    fake_db.tables["profiles"] = [
        {"id": "editor-1", "email": "editor@example.com", "role": "editor"}
    ]
    monkeypatch.setattr(deps_module, "get_db", lambda: fake_db)
    result = asyncio.run(
        deps_module.get_current_user(
            f"Bearer {token}", _request("POST", "/api/evaluations")
        )
    )
    assert result["role"] == "editor"


def test_viewer_guard_jwt_blocks_mutations_allows_get(monkeypatch, fake_db):
    app.dependency_overrides.pop(get_current_user, None)
    fake_db.tables["profiles"] = [
        {"id": "viewer-1", "email": "viewer@example.com", "role": "viewer"}
    ]
    fake_db.tables["evaluations"] = []
    fake_db.tables["nonconformities"] = [
        {"id": "nc-own", "owner_id": "viewer-1", "title": "Old", "status": "abierta"}
    ]
    monkeypatch.setattr(deps_module, "get_db", lambda: fake_db)
    monkeypatch.setattr(deps_module, "get_supabase_client", lambda: _jwt_auth())
    client = TestClient(app)
    headers = {"Authorization": "Bearer jwt-viewer-token"}

    ok = client.get("/api/evaluations", headers=headers)
    assert ok.status_code == 200
    assert ok.json() == []

    mutations = (
        ("POST", "/api/nonconformities", {"title": "New"}),
        ("PUT", "/api/nonconformities/nc-own", {"title": "Changed"}),
        ("DELETE", "/api/nonconformities/nc-own", None),
        ("PATCH", "/api/profiles/me", {"full_name": "Changed"}),
    )
    for method, path, body in mutations:
        response = client.request(method, path, headers=headers, json=body)
        assert response.status_code == 403, (method, path)
        assert response.json()["detail"] == "Read-only role"

    assert fake_db.tables["nonconformities"][0]["title"] == "Old"
    assert len(fake_db.tables["nonconformities"]) == 1


def test_viewer_guard_api_token_blocks_mutations_allows_get(monkeypatch, fake_db):
    token = "gpp_viewer_endpoint_token_123"
    app.dependency_overrides.pop(get_current_user, None)
    fake_db.tables["api_tokens"] = [_token_row(token, owner_id="viewer-1")]
    fake_db.tables["profiles"] = [
        {"id": "viewer-1", "email": "viewer@example.com", "role": "viewer"}
    ]
    fake_db.tables["evaluations"] = []
    monkeypatch.setattr(deps_module, "get_db", lambda: fake_db)
    client = TestClient(app)
    headers = {"Authorization": f"Bearer {token}"}

    ok = client.get("/api/evaluations", headers=headers)
    assert ok.status_code == 200

    for method, path, body in (
        ("POST", "/api/nonconformities", {"title": "New"}),
        ("PUT", "/api/nonconformities/nc-own", {"title": "Changed"}),
        ("DELETE", "/api/nonconformities/nc-own", None),
        ("PATCH", "/api/profiles/me", {"full_name": "Changed"}),
    ):
        response = client.request(method, path, headers=headers, json=body)
        assert response.status_code == 403, (method, path)
        assert response.json()["detail"] == "Read-only role"


def test_viewer_guard_exemptions_jwt_accept_and_mcp(monkeypatch, fake_db):
    app.dependency_overrides.pop(get_current_user, None)
    fake_db.tables["profiles"] = [
        {"id": "viewer-1", "email": "viewer@example.com", "role": "viewer"},
        {"id": "owner-1", "email": "manager@example.com", "role": "owner"},
    ]
    fake_db.tables["invitations"] = [
        _invitation_row(
            inv_id="inv-exempt",
            owner_id="owner-1",
            email="viewer@example.com",
            role="editor",
            token="tok-exempt",
        )
    ]
    monkeypatch.setattr(deps_module, "get_db", lambda: fake_db)
    monkeypatch.setattr(deps_module, "get_supabase_client", lambda: _jwt_auth())
    client = TestClient(app)
    headers = {"Authorization": "Bearer jwt-viewer-token"}

    accepted = client.post(
        "/api/invitations/token/tok-exempt/accept", headers=headers
    )
    assert accepted.status_code == 200
    assert accepted.json() == {"message": "Invitation accepted", "role": "editor"}
    viewer_row = next(p for p in fake_db.tables["profiles"] if p["id"] == "viewer-1")
    assert viewer_row["role"] == "editor"

    mcp = client.post(
        "/api/mcp",
        headers=headers,
        json={"jsonrpc": "2.0", "id": 1, "method": "ping"},
    )
    assert mcp.status_code == 200
    assert mcp.json() == {"jsonrpc": "2.0", "id": 1, "result": {}}


def test_viewer_guard_exemptions_api_token_mcp(monkeypatch, fake_db):
    token = "gpp_viewer_mcp_token_123456"
    app.dependency_overrides.pop(get_current_user, None)
    fake_db.tables["api_tokens"] = [_token_row(token, owner_id="viewer-1")]
    fake_db.tables["profiles"] = [
        {"id": "viewer-1", "email": "viewer@example.com", "role": "viewer"}
    ]
    monkeypatch.setattr(deps_module, "get_db", lambda: fake_db)
    client = TestClient(app)
    response = client.post(
        "/api/mcp",
        headers={"Authorization": f"Bearer {token}"},
        json={"jsonrpc": "2.0", "id": 2, "method": "ping"},
    )
    assert response.status_code == 200
    assert response.json() == {"jsonrpc": "2.0", "id": 2, "result": {}}


def test_viewer_guard_non_viewer_api_token_mutations_allowed(monkeypatch, fake_db):
    token = "gpp_owner_mutation_token_123"
    app.dependency_overrides.pop(get_current_user, None)
    fake_db.tables["api_tokens"] = [_token_row(token, owner_id="user-a")]
    fake_db.tables["profiles"] = [dict(PROFILE)]
    fake_db.tables["nonconformities"] = []
    monkeypatch.setattr(deps_module, "get_db", lambda: fake_db)
    client = TestClient(app)
    response = client.post(
        "/api/nonconformities",
        headers={"Authorization": f"Bearer {token}"},
        json={"title": "Allowed"},
    )
    assert response.status_code == 200
    assert response.json()["owner_id"] == "user-a"


def test_get_optional_user_direct_call_still_works(monkeypatch, fake_db):
    token = "gpp_optional_token_123456"
    fake_db.tables["api_tokens"] = [_token_row(token, owner_id="viewer-1")]
    fake_db.tables["profiles"] = [
        {"id": "viewer-1", "email": "viewer@example.com", "role": "viewer"}
    ]
    monkeypatch.setattr(deps_module, "get_db", lambda: fake_db)
    assert asyncio.run(deps_module.get_optional_user(None)) is None
    user = asyncio.run(deps_module.get_optional_user(f"Bearer {token}"))
    assert user["id"] == "viewer-1"
    assert user["role"] == "viewer"


# ---------------------------------------------------------------------------
# S2 - MCP JSON-RPC server
# ---------------------------------------------------------------------------


def _mcp(client, body, headers=None):
    return client.post("/api/mcp", json=body, headers=headers or {})


def _rpc(body, req_id=1):
    payload = {"jsonrpc": "2.0", "id": req_id}
    payload.update(body)
    return payload


def _tool_text(response):
    assert response.status_code == 200
    body = response.json()
    assert "result" in body, body
    result = body["result"]
    assert result["isError"] is False, result
    assert result["content"][0]["type"] == "text"
    return result["content"][0]["text"]


def test_mcp_requires_authentication(fake_db):
    app.dependency_overrides.pop(get_current_user, None)
    client = TestClient(app)
    response = client.post(
        "/api/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "ping"}
    )
    assert response.status_code == 401


def test_mcp_initialize_notifications_ping(api_client):
    init = _mcp(api_client, _rpc({"method": "initialize"}))
    assert init.status_code == 200
    assert init.json() == {
        "jsonrpc": "2.0",
        "id": 1,
        "result": {
            "protocolVersion": "2024-11-05",
            "capabilities": {"tools": {}},
            "serverInfo": {"name": "gpp", "version": "1.0.0"},
        },
    }

    notified = _mcp(api_client, _rpc({"method": "notifications/initialized"}))
    assert notified.json() == {"jsonrpc": "2.0", "id": 1, "result": {}}

    ping = _mcp(api_client, _rpc({"method": "ping"}, req_id="abc"))
    assert ping.json() == {"jsonrpc": "2.0", "id": "abc", "result": {}}


def test_mcp_invalid_requests_and_unknown_method(api_client):
    expected_invalid = {
        "jsonrpc": "2.0",
        "id": None,
        "error": {"code": -32600, "message": "Invalid Request"},
    }
    for body in (
        [],
        "hello",
        123,
        {"jsonrpc": "1.0", "id": 7, "method": "ping"},
        {"jsonrpc": "2.0", "id": 7},
        {"jsonrpc": "2.0", "id": 7, "method": 123},
        {"jsonrpc": "2.0", "id": 7, "method": None},
    ):
        response = _mcp(api_client, body)
        assert response.status_code == 200
        assert response.json() == expected_invalid, body

    malformed = api_client.post(
        "/api/mcp",
        content="{not-json",
        headers={"Content-Type": "application/json"},
    )
    assert malformed.status_code == 200
    assert malformed.json() == expected_invalid

    unknown = _mcp(
        api_client,
        {"jsonrpc": "2.0", "id": "req-9", "method": "does/not/exist"},
    )
    assert unknown.status_code == 200
    assert unknown.json() == {
        "jsonrpc": "2.0",
        "id": "req-9",
        "error": {"code": -32601, "message": "Method not found"},
    }


def test_mcp_tools_list_schema(api_client):
    response = _mcp(api_client, _rpc({"method": "tools/list"}))
    assert response.status_code == 200
    body = response.json()
    assert body["jsonrpc"] == "2.0"
    assert body["id"] == 1
    tools = body["result"]["tools"]
    assert [tool["name"] for tool in tools] == [
        "get_summary",
        "list_nonconformities",
        "list_risks",
        "list_action_plans",
    ]
    expected_properties = {
        "get_summary": {"evaluation_id": "string"},
        "list_nonconformities": {"status": "string"},
        "list_risks": {"status": "string", "type": "string"},
        "list_action_plans": {"status": "string", "evaluation_id": "string"},
    }
    by_name = {tool["name"]: tool for tool in tools}
    for name, properties in expected_properties.items():
        tool = by_name[name]
        assert isinstance(tool["description"], str) and tool["description"]
        schema = tool["inputSchema"]
        assert schema["type"] == "object"
        assert schema["required"] == []
        assert set(schema["properties"]) == set(properties)
        for prop, prop_type in properties.items():
            assert schema["properties"][prop]["type"] == prop_type


def test_mcp_tools_call_validation_errors(api_client):
    cases = [
        ({"method": "tools/call"}, "Invalid arguments"),
        ({"method": "tools/call", "params": []}, "Invalid arguments"),
        ({"method": "tools/call", "params": {}}, "Invalid arguments"),
        ({"method": "tools/call", "params": {"name": 5}}, "Invalid arguments"),
        (
            {
                "method": "tools/call",
                "params": {"name": "list_nonconformities", "arguments": []},
            },
            "Invalid arguments",
        ),
        (
            {
                "method": "tools/call",
                "params": {"name": "list_nonconformities", "arguments": "x"},
            },
            "Invalid arguments",
        ),
        (
            {
                "method": "tools/call",
                "params": {"name": "list_nonconformities", "arguments": {"status": 1}},
            },
            "Invalid arguments",
        ),
        (
            {
                "method": "tools/call",
                "params": {"name": "get_summary", "arguments": {"evaluation_id": None}},
            },
            "Invalid arguments",
        ),
        (
            {
                "method": "tools/call",
                "params": {"name": "list_risks", "arguments": {"type": ["x"]}},
            },
            "Invalid arguments",
        ),
        (
            {
                "method": "tools/call",
                "params": {"name": "unknown_tool", "arguments": {}},
            },
            "Unknown tool: unknown_tool",
        ),
    ]
    for request_body, message in cases:
        response = _mcp(api_client, _rpc(request_body))
        assert response.status_code == 200, request_body
        assert response.json() == {
            "jsonrpc": "2.0",
            "id": 1,
            "error": {"code": -32602, "message": message},
        }, request_body


def test_mcp_get_summary_latest_given_and_errors(api_client, fake_db):
    from test_roadmap_phase3 import _summary_seed

    _summary_seed(fake_db)
    latest = _mcp(
        api_client,
        _rpc({"method": "tools/call", "params": {"name": "get_summary"}}),
    )
    latest_body = _tool_text(latest)
    assert json.loads(latest_body) == {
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

    given = _mcp(
        api_client,
        _rpc(
            {
                "method": "tools/call",
                "params": {
                    "name": "get_summary",
                    "arguments": {"evaluation_id": "ev-old"},
                },
            }
        ),
    )
    given_body = json.loads(_tool_text(given))
    assert given_body["evaluation_id"] == "ev-old"
    assert given_body["source"] == "reglas"

    for foreign_or_missing in ("ev-other", "missing"):
        response = _mcp(
            api_client,
            _rpc(
                {
                    "method": "tools/call",
                    "params": {
                        "name": "get_summary",
                        "arguments": {"evaluation_id": foreign_or_missing},
                    },
                }
            ),
        )
        assert response.status_code == 200
        result = response.json()["result"]
        assert result == {
            "content": [{"type": "text", "text": "Evaluation not found"}],
            "isError": True,
        }

    fake_db.tables["evaluations"] = []
    none = _mcp(
        api_client,
        _rpc({"method": "tools/call", "params": {"name": "get_summary"}}),
    )
    assert none.json()["result"] == {
        "content": [{"type": "text", "text": "Evaluation not found"}],
        "isError": True,
    }


def test_mcp_list_nonconformities_owner_scope_order_and_filter(api_client, fake_db):
    fake_db.tables["nonconformities"] = [
        {
            "id": "nc-1",
            "owner_id": "user-a",
            "title": "Revisión",
            "status": "abierta",
            "created_at": "2026-01-03T00:00:00+00:00",
        },
        {
            "id": "nc-2",
            "owner_id": "user-a",
            "title": "Cerrada",
            "status": "cerrada",
            "created_at": "2026-01-01T00:00:00+00:00",
        },
        {
            "id": "nc-foreign",
            "owner_id": "user-b",
            "title": "Ajena",
            "status": "abierta",
            "created_at": "2026-01-04T00:00:00+00:00",
        },
    ]
    before = len(fake_db.tables["nonconformities"])
    text = _tool_text(
        _mcp(
            api_client,
            _rpc({"method": "tools/call", "params": {"name": "list_nonconformities"}}),
        )
    )
    assert "Revisión" in text
    rows = json.loads(text)
    assert [row["id"] for row in rows] == ["nc-1", "nc-2"]
    assert all(row["owner_id"] == "user-a" for row in rows)

    filtered_text = _tool_text(
        _mcp(
            api_client,
            _rpc(
                {
                    "method": "tools/call",
                    "params": {
                        "name": "list_nonconformities",
                        "arguments": {"status": "ABIERTA", "ignored": True},
                    },
                }
            ),
        )
    )
    filtered = json.loads(filtered_text)
    assert [row["id"] for row in filtered] == ["nc-1"]
    assert len(fake_db.tables["nonconformities"]) == before


def test_mcp_list_risks_enriched_owner_scope_and_filters(api_client, fake_db):
    fake_db.tables["risks"] = [
        {
            "id": "r1",
            "owner_id": "user-a",
            "type": "riesgo",
            "status": "abierto",
            "probability": 4,
            "impact": 4,
            "residual_probability": 2,
            "residual_impact": 2,
            "created_at": "2026-01-03T00:00:00+00:00",
        },
        {
            "id": "r2",
            "owner_id": "user-a",
            "type": "Oportunidad",
            "status": "En_Tratamiento",
            "probability": 3,
            "impact": 3,
            "residual_probability": 1,
            "residual_impact": 2,
            "created_at": "2026-01-01T00:00:00+00:00",
        },
        {
            "id": "r3",
            "owner_id": "user-a",
            "type": "riesgo",
            "status": "abierto",
            "probability": 3,
            "impact": 2,
            "created_at": "2026-01-02T00:00:00+00:00",
        },
        {
            "id": "r4",
            "owner_id": "user-a",
            "type": "oportunidad",
            "status": "cerrado",
            "probability": 2,
            "impact": 2,
            "created_at": "2026-01-04T00:00:00+00:00",
        },
        {
            "id": "r-foreign",
            "owner_id": "user-b",
            "type": "riesgo",
            "status": "abierto",
            "probability": 5,
            "impact": 5,
            "created_at": "2026-01-05T00:00:00+00:00",
        },
    ]
    text = _tool_text(
        _mcp(
            api_client,
            _rpc({"method": "tools/call", "params": {"name": "list_risks"}}),
        )
    )
    rows = json.loads(text)
    assert [row["id"] for row in rows] == ["r4", "r1", "r3", "r2"]
    by_id = {row["id"]: row for row in rows}
    assert by_id["r1"]["inherent_score"] == 16
    assert by_id["r1"]["risk_level"] == "critico"
    assert by_id["r1"]["residual_score"] == 4
    assert by_id["r1"]["residual_level"] == "bajo"
    assert by_id["r2"]["inherent_score"] == 9
    assert by_id["r2"]["risk_level"] == "alto"
    assert by_id["r3"]["inherent_score"] == 6
    assert by_id["r3"]["risk_level"] == "medio"
    assert by_id["r3"]["residual_score"] is None
    assert by_id["r3"]["residual_level"] is None
    assert by_id["r4"]["risk_level"] == "bajo"
    assert "r-foreign" not in by_id

    filtered_text = _tool_text(
        _mcp(
            api_client,
            _rpc(
                {
                    "method": "tools/call",
                    "params": {
                        "name": "list_risks",
                        "arguments": {"status": "ABIERTO", "type": "RIESGO"},
                    },
                }
            ),
        )
    )
    filtered = json.loads(filtered_text)
    assert [row["id"] for row in filtered] == ["r1", "r3"]

    opportunities = _tool_text(
        _mcp(
            api_client,
            _rpc(
                {
                    "method": "tools/call",
                    "params": {
                        "name": "list_risks",
                        "arguments": {"type": "OPORTUNIDAD"},
                    },
                }
            ),
        )
    )
    assert [row["id"] for row in json.loads(opportunities)] == ["r4", "r2"]


def test_mcp_list_action_plans_owner_scope_and_filters(api_client, fake_db):
    fake_db.tables["action_plans"] = [
        {
            "id": "ap1",
            "owner_id": "user-a",
            "status": "pendiente",
            "evaluation_id": "ev-1",
            "created_at": "2026-01-01T00:00:00+00:00",
        },
        {
            "id": "ap2",
            "owner_id": "user-a",
            "status": "Completada",
            "evaluation_id": "ev-2",
            "created_at": "2026-01-02T00:00:00+00:00",
        },
        {
            "id": "ap3",
            "owner_id": "user-a",
            "status": "pendiente",
            "evaluation_id": "ev-2",
            "created_at": "2026-01-03T00:00:00+00:00",
        },
        {
            "id": "ap-foreign",
            "owner_id": "user-b",
            "status": "pendiente",
            "evaluation_id": "ev-1",
            "created_at": "2026-01-04T00:00:00+00:00",
        },
    ]
    all_rows = json.loads(
        _tool_text(
            _mcp(
                api_client,
                _rpc(
                    {
                        "method": "tools/call",
                        "params": {"name": "list_action_plans", "arguments": {}},
                    }
                ),
            )
        )
    )
    assert {row["id"] for row in all_rows} == {"ap1", "ap2", "ap3"}
    assert all(row["owner_id"] == "user-a" for row in all_rows)

    by_status = json.loads(
        _tool_text(
            _mcp(
                api_client,
                _rpc(
                    {
                        "method": "tools/call",
                        "params": {
                            "name": "list_action_plans",
                            "arguments": {"status": "PENDIENTE"},
                        },
                    }
                ),
            )
        )
    )
    assert {row["id"] for row in by_status} == {"ap1", "ap3"}

    by_eval = json.loads(
        _tool_text(
            _mcp(
                api_client,
                _rpc(
                    {
                        "method": "tools/call",
                        "params": {
                            "name": "list_action_plans",
                            "arguments": {"evaluation_id": "ev-2"},
                        },
                    }
                ),
            )
        )
    )
    assert {row["id"] for row in by_eval} == {"ap2", "ap3"}

    combined = json.loads(
        _tool_text(
            _mcp(
                api_client,
                _rpc(
                    {
                        "method": "tools/call",
                        "params": {
                            "name": "list_action_plans",
                            "arguments": {
                                "status": "pendiente",
                                "evaluation_id": "ev-2",
                            },
                        },
                    }
                ),
            )
        )
    )
    assert combined == [
        {
            "id": "ap3",
            "owner_id": "user-a",
            "status": "pendiente",
            "evaluation_id": "ev-2",
            "created_at": "2026-01-03T00:00:00+00:00",
        }
    ]
