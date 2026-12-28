"""Tests for roadmap phase 3D: personal API tokens and webhooks.

All storage and HTTP layers are faked; no network or real Supabase access.
"""
import asyncio
import hashlib
import hmac
import json
import re
import urllib.error
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from main import app
from app.core.dependencies import get_current_user

import app.core.dependencies as deps_module
import app.api.api_tokens as api_tokens_module
import app.api.webhooks as webhooks_api_module
import app.webhooks as webhooks_module
import app.api.evaluations as evaluations_module
import app.api.action_plans as action_plans_module
import app.api.nonconformities as nonconformities_module
import app.api.documents as documents_module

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


def _token_row(token, owner_id="user-a", revoked_at=None, row_id="tok-1"):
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


def _seed_webhooks(db):
    db.tables["webhooks"] = [
        {
            "id": "wh-own",
            "owner_id": "user-a",
            "name": "Uno",
            "url": "https://example.com/hook",
            "secret": "whsec_own",
            "events": ["evaluation.created"],
            "active": True,
            "created_at": "2026-01-01T00:00:00+00:00",
            "updated_at": "2026-01-01T00:00:00+00:00",
        },
        {
            "id": "wh-own-2",
            "owner_id": "user-a",
            "name": "Dos",
            "url": "https://example.com/hook2",
            "secret": "whsec_own2",
            "events": ["action_plan.created"],
            "active": False,
            "created_at": "2026-02-01T00:00:00+00:00",
            "updated_at": "2026-02-01T00:00:00+00:00",
        },
        {
            "id": "wh-foreign",
            "owner_id": "user-b",
            "name": "Ajeno",
            "url": "https://example.com/foreign",
            "secret": "whsec_foreign",
            "events": ["evaluation.created"],
            "active": True,
            "created_at": "2026-03-01T00:00:00+00:00",
            "updated_at": "2026-03-01T00:00:00+00:00",
        },
    ]
    db.tables["webhook_deliveries"] = [
        {
            "id": "del-1",
            "owner_id": "user-a",
            "webhook_id": "wh-own",
            "event": "evaluation.created",
            "payload": {"evaluation_id": "ev-1"},
            "status_code": 200,
            "success": True,
            "error": None,
            "created_at": "2026-01-02T00:00:00+00:00",
        },
        {
            "id": "del-2",
            "owner_id": "user-a",
            "webhook_id": "wh-own",
            "event": "evaluation.created",
            "payload": {"evaluation_id": "ev-2"},
            "status_code": 500,
            "success": False,
            "error": "HTTP 500",
            "created_at": "2026-01-03T00:00:00+00:00",
        },
        {
            "id": "del-3",
            "owner_id": "user-a",
            "webhook_id": "wh-own-2",
            "event": "action_plan.created",
            "payload": {"action_plan_id": "ap-1"},
            "status_code": 200,
            "success": True,
            "error": None,
            "created_at": "2026-01-04T00:00:00+00:00",
        },
        {
            "id": "del-foreign-owner",
            "owner_id": "user-b",
            "webhook_id": "wh-own",
            "event": "evaluation.created",
            "payload": {},
            "status_code": 200,
            "success": True,
            "error": None,
            "created_at": "2026-01-05T00:00:00+00:00",
        },
        {
            "id": "del-foreign-hook",
            "owner_id": "user-b",
            "webhook_id": "wh-foreign",
            "event": "evaluation.created",
            "payload": {},
            "status_code": 200,
            "success": True,
            "error": None,
            "created_at": "2026-01-06T00:00:00+00:00",
        },
    ]


class _FakeResponse:
    def __init__(self, status=200):
        self.status = status
        self.closed = False

    def getcode(self):
        return self.status

    def close(self):
        self.closed = True


# ---------------------------------------------------------------------------
# S1/S2 - Migration 013 and base schema contract
# ---------------------------------------------------------------------------


def test_migration_013_and_base_schema_contract():
    repo = Path(__file__).resolve().parents[2]
    schema = (repo / "backend/supabase_schema.sql").read_text()
    migration = (repo / "supabase/migrations/013_roadmap_phase3d.sql").read_text()

    table_columns = {
        "api_tokens": [
            "id UUID PRIMARY KEY DEFAULT gen_random_uuid()",
            "owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE",
            "name TEXT NOT NULL",
            "token_hash TEXT NOT NULL UNIQUE",
            "token_prefix TEXT NOT NULL",
            "last_used_at TIMESTAMPTZ",
            "revoked_at TIMESTAMPTZ",
            "created_at TIMESTAMPTZ DEFAULT now()",
        ],
        "webhooks": [
            "id UUID PRIMARY KEY DEFAULT gen_random_uuid()",
            "owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE",
            "name TEXT NOT NULL",
            "url TEXT NOT NULL",
            "secret TEXT NOT NULL",
            "events JSONB NOT NULL DEFAULT '[]'::jsonb",
            "active BOOLEAN NOT NULL DEFAULT true",
            "created_at TIMESTAMPTZ DEFAULT now()",
            "updated_at TIMESTAMPTZ DEFAULT now()",
        ],
        "webhook_deliveries": [
            "id UUID PRIMARY KEY DEFAULT gen_random_uuid()",
            "owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE",
            "webhook_id UUID NOT NULL REFERENCES WEBHOOKS_TABLE(id) ON DELETE CASCADE",
            "event TEXT NOT NULL",
            "payload JSONB NOT NULL DEFAULT '{}'::jsonb",
            "status_code INTEGER",
            "success BOOLEAN NOT NULL DEFAULT false",
            "error TEXT",
            "created_at TIMESTAMPTZ DEFAULT now()",
        ],
    }

    for table, columns in table_columns.items():
        assert f"CREATE TABLE IF NOT EXISTS public.{table}" in migration, table
        assert f"CREATE TABLE IF NOT EXISTS {table}" in schema, table
        for column in columns:
            mig_column = column.replace("WEBHOOKS_TABLE", "public.webhooks")
            schema_column = column.replace("WEBHOOKS_TABLE", "webhooks")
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
        assert (
            f'CREATE POLICY "{table}_select_own" ON public.{table}\n'
            "    FOR SELECT TO authenticated\n"
            "    USING (owner_id = (SELECT auth.uid()));"
        ) in migration

    assert "CREATE INDEX IF NOT EXISTS webhook_deliveries_webhook_id_idx" in migration
    assert "CREATE INDEX IF NOT EXISTS webhook_deliveries_webhook_id_idx" in schema

    # Base schema defines webhooks before webhook_deliveries for FK validity.
    assert schema.index("CREATE TABLE IF NOT EXISTS webhooks") < schema.index(
        "CREATE TABLE IF NOT EXISTS webhook_deliveries"
    )

    # Idempotency + policy/index counts (3 tables, 4 indexes, 12 policies).
    assert migration.count("CREATE TABLE IF NOT EXISTS") == 3
    assert migration.count("CREATE INDEX IF NOT EXISTS") == 4
    assert migration.count("DROP POLICY IF EXISTS") == 12
    assert migration.count("CREATE POLICY ") == 12
    assert "DROP TABLE" not in migration


# ---------------------------------------------------------------------------
# S1 - API tokens endpoints
# ---------------------------------------------------------------------------


def test_token_create_hashes_stores_prefix_and_shows_plaintext_once(api_client, fake_db):
    response = api_client.post("/api/api-tokens", json={"name": "CI token"})
    assert response.status_code == 200
    body = response.json()
    token = body["token"]
    assert token.startswith("gpp_")
    assert len(token) > len("gpp_") + 20
    assert body["token_prefix"] == token[:12]
    assert body["owner_id"] == OWNER["id"]
    assert body["name"] == "CI token"
    assert body["is_active"] is True
    assert body["last_used_at"] is None
    assert body["revoked_at"] is None
    assert body["created_at"]
    assert "token_hash" not in body

    stored = fake_db.tables["api_tokens"][0]
    assert stored["token_hash"] == hashlib.sha256(token.encode()).hexdigest()
    assert stored["token_prefix"] == token[:12]
    assert token not in stored.values()
    assert "token" not in stored

    listed = api_client.get("/api/api-tokens")
    assert listed.status_code == 200
    rows = listed.json()
    assert len(rows) == 1
    row = rows[0]
    assert set(row) == {
        "id",
        "owner_id",
        "name",
        "token_prefix",
        "last_used_at",
        "revoked_at",
        "created_at",
        "is_active",
    }
    assert "token" not in row
    assert "token_hash" not in row
    assert row["is_active"] is True


def test_token_create_name_validation(api_client, fake_db):
    for payload in ({}, {"name": None}, {"name": ""}, {"name": "   "}):
        response = api_client.post("/api/api-tokens", json=payload)
        assert response.status_code == 422, payload
    assert fake_db.tables.get("api_tokens", []) == []


def test_token_list_orders_created_at_desc_and_only_own(api_client, fake_db):
    fake_db.tables["api_tokens"] = [
        {
            **_token_row("gpp_oldtoken", row_id="tok-old"),
            "created_at": "2026-01-01T00:00:00+00:00",
        },
        {
            **_token_row("gpp_newtoken", row_id="tok-new"),
            "created_at": "2026-03-01T00:00:00+00:00",
        },
        {
            **_token_row("gpp_foreign", owner_id="user-b", row_id="tok-foreign"),
            "created_at": "2026-02-01T00:00:00+00:00",
        },
    ]
    response = api_client.get("/api/api-tokens")
    assert response.status_code == 200
    ids = [row["id"] for row in response.json()]
    assert ids == ["tok-new", "tok-old"]


def test_token_revoke_is_idempotent_owned_and_hides_secrets(api_client, fake_db):
    fake_db.tables["api_tokens"] = [
        _token_row("gpp_own", row_id="tok-own"),
        _token_row("gpp_other", owner_id="user-b", row_id="tok-foreign"),
    ]

    first = api_client.delete("/api/api-tokens/tok-own")
    assert first.status_code == 200
    revoked = first.json()
    assert revoked["id"] == "tok-own"
    assert revoked["is_active"] is False
    assert revoked["revoked_at"]
    assert "token" not in revoked
    assert "token_hash" not in revoked
    revoked_at = revoked["revoked_at"]

    second = api_client.delete("/api/api-tokens/tok-own")
    assert second.status_code == 200
    again = second.json()
    assert again["is_active"] is False
    assert again["revoked_at"] == revoked_at

    assert api_client.delete("/api/api-tokens/tok-foreign").status_code == 404
    assert api_client.delete("/api/api-tokens/missing").status_code == 404
    foreign = [
        row for row in fake_db.tables["api_tokens"] if row["id"] == "tok-foreign"
    ][0]
    assert foreign["revoked_at"] is None

    active_flags = {
        row["id"]: row["is_active"] for row in api_client.get("/api/api-tokens").json()
    }
    assert active_flags == {"tok-own": False}


def test_token_auth_dependency_updates_last_used_and_resolves_profile(
    monkeypatch, fake_db
):
    token = "gpp_validtoken1234567890"
    fake_db.tables["api_tokens"] = [_token_row(token)]
    fake_db.tables["profiles"] = [dict(PROFILE)]
    monkeypatch.setattr(deps_module, "get_db", lambda: fake_db)

    user = asyncio.run(deps_module.get_current_user(f"Bearer {token}"))
    assert user == {
        "id": "user-a",
        "email": "owner@example.com",
        "role": "owner",
        "establishment_name": "Mi Restaurante",
        "auth_method": "api_token",
    }
    row = fake_db.tables["api_tokens"][0]
    assert row["last_used_at"]
    datetime.fromisoformat(row["last_used_at"])


def test_token_auth_dependency_safe_profile_fallback(monkeypatch, fake_db):
    token = "gpp_fallbacktoken1234567890"
    fake_db.tables["api_tokens"] = [_token_row(token)]
    fake_db.tables["profiles"] = []
    monkeypatch.setattr(deps_module, "get_db", lambda: fake_db)

    user = asyncio.run(deps_module.get_current_user(f"Bearer {token}"))
    assert user["id"] == "user-a"
    assert user["role"] == "editor"
    assert user["email"] == ""
    assert user["establishment_name"] is None
    assert user["auth_method"] == "api_token"


def test_token_auth_rejects_revoked_unknown_and_allows_endpoint_access(
    monkeypatch, fake_db
):
    valid = "gpp_validendpointtoken123"
    revoked = "gpp_revokedtoken1234567"
    fake_db.tables["api_tokens"] = [
        _token_row(valid, row_id="tok-valid"),
        _token_row(revoked, revoked_at="2026-01-05T00:00:00+00:00", row_id="tok-rev"),
    ]
    fake_db.tables["profiles"] = [dict(PROFILE)]
    fake_db.tables["evaluations"] = []
    monkeypatch.setattr(deps_module, "get_db", lambda: fake_db)

    for bad in (revoked, "gpp_unknown_token"):
        with pytest.raises(HTTPException) as exc:
            asyncio.run(deps_module.get_current_user(f"Bearer {bad}"))
        assert exc.value.status_code == 401
        assert exc.value.detail == "Invalid or expired token"

    app.dependency_overrides.pop(get_current_user, None)
    client = TestClient(app)
    ok = client.get(
        "/api/evaluations", headers={"Authorization": f"Bearer {valid}"}
    )
    assert ok.status_code == 200
    assert ok.json() == []
    assert fake_db.tables["api_tokens"][0]["last_used_at"] is not None

    for bad in (revoked, "gpp_unknown_token"):
        response = client.get(
            "/api/evaluations", headers={"Authorization": f"Bearer {bad}"}
        )
        assert response.status_code == 401
        assert response.json()["detail"] == "Invalid or expired token"


def test_jwt_auth_behavior_unchanged(monkeypatch, fake_db):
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

    user = asyncio.run(deps_module.get_current_user("Bearer jwt-token"))
    assert user == {
        "id": "ghost",
        "email": "ghost@example.com",
        "role": "editor",
        "establishment_name": None,
    }
    assert "auth_method" not in user


def test_token_management_rejects_api_token_auth(monkeypatch, fake_db):
    token = "gpp_manageforbiddentoken123"
    fake_db.tables["api_tokens"] = [_token_row(token, row_id="tok-self")]
    fake_db.tables["profiles"] = [dict(PROFILE)]
    monkeypatch.setattr(deps_module, "get_db", lambda: fake_db)

    app.dependency_overrides.pop(get_current_user, None)
    client = TestClient(app)
    headers = {"Authorization": f"Bearer {token}"}
    responses = [
        client.get("/api/api-tokens", headers=headers),
        client.post("/api/api-tokens", json={"name": "x"}, headers=headers),
        client.delete("/api/api-tokens/tok-self", headers=headers),
    ]
    for response in responses:
        assert response.status_code == 403
        assert response.json()["detail"] == "API tokens cannot manage API tokens"
    assert len(fake_db.tables["api_tokens"]) == 1


# ---------------------------------------------------------------------------
# S2 - Webhooks CRUD and validation
# ---------------------------------------------------------------------------


def test_webhook_create_generates_secret_and_normalizes_events(api_client, fake_db):
    response = api_client.post(
        "/api/webhooks",
        json={
            "name": "Mi webhook",
            "url": "https://example.com/hook",
            "events": [
                "action_plan.created",
                "evaluation.created",
                "action_plan.created",
            ],
            "secret": "client-supplied",
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert body["owner_id"] == OWNER["id"]
    assert body["name"] == "Mi webhook"
    assert body["url"] == "https://example.com/hook"
    assert body["events"] == ["action_plan.created", "evaluation.created"]
    assert body["active"] is True
    assert body["deliveries_count"] == 0
    assert body["secret"].startswith("whsec_")
    assert len(body["secret"]) == len("whsec_") + 32
    assert body["secret"] != "client-supplied"
    assert re.fullmatch(r"whsec_[0-9a-f]{32}", body["secret"])
    assert body["created_at"] and body["updated_at"]

    stored = fake_db.tables["webhooks"][0]
    assert stored["secret"] == body["secret"]
    assert stored["events"] == ["action_plan.created", "evaluation.created"]

    listed = api_client.get("/api/webhooks")
    assert listed.status_code == 200
    assert len(listed.json()) == 1
    row = listed.json()[0]
    assert row["id"] == body["id"]
    assert row["deliveries_count"] == 0
    assert set(row) == {
        "id",
        "owner_id",
        "name",
        "url",
        "secret",
        "events",
        "active",
        "created_at",
        "updated_at",
        "deliveries_count",
    }


def test_webhook_url_and_events_validation(api_client, fake_db):
    for bad_url in (
        "",
        "not-a-url",
        "ftp://example.com/hook",
        "http://",
        "https:///path",
        "javascript:alert(1)",
    ):
        response = api_client.post(
            "/api/webhooks",
            json={
                "name": "W",
                "url": bad_url,
                "events": ["evaluation.created"],
            },
        )
        assert response.status_code == 422, bad_url

    for bad_events in ([], ["unknown.event"], ["evaluation.created", "bogus"]):
        response = api_client.post(
            "/api/webhooks",
            json={
                "name": "W",
                "url": "https://example.com/hook",
                "events": bad_events,
            },
        )
        assert response.status_code == 422, bad_events

    for payload in (
        {"name": "", "url": "https://example.com/hook", "events": ["evaluation.created"]},
        {"name": "   ", "url": "https://example.com/hook", "events": ["evaluation.created"]},
        {"url": "https://example.com/hook", "events": ["evaluation.created"]},
        {"name": "W", "events": ["evaluation.created"]},
        {"name": "W", "url": "https://example.com/hook"},
    ):
        assert api_client.post("/api/webhooks", json=payload).status_code == 422

    assert fake_db.tables.get("webhooks", []) == []


def test_webhook_list_get_update_counts_and_ownership(api_client, fake_db):
    _seed_webhooks(fake_db)

    listed = api_client.get("/api/webhooks")
    assert listed.status_code == 200
    rows = listed.json()
    assert [row["id"] for row in rows] == ["wh-own-2", "wh-own"]
    assert {row["id"]: row["deliveries_count"] for row in rows} == {
        "wh-own": 2,
        "wh-own-2": 1,
    }

    fetched = api_client.get("/api/webhooks/wh-own")
    assert fetched.status_code == 200
    assert fetched.json()["deliveries_count"] == 2

    # Non-public / plain HTTP destinations are rejected (SSRF hardening).
    for bad_url in (
        "http://localhost:9000/new",
        "https://localhost:9000/new",
        "https://127.0.0.1/new",
        "https://169.254.169.254/latest",
        "https://internal.local/hook",
        "https://user:pass@example.com/hook",
        "http://example.com/new",
    ):
        assert api_client.put(
            "/api/webhooks/wh-own", json={"url": bad_url}
        ).status_code == 422, bad_url

    updated = api_client.put(
        "/api/webhooks/wh-own",
        json={
            "name": "Renombrado",
            "url": "https://example.com/new",
            "events": ["document.approved", "document.approved", "evaluation.created"],
            "active": False,
        },
    )
    assert updated.status_code == 200
    body = updated.json()
    assert body["name"] == "Renombrado"
    assert body["url"] == "https://example.com/new"
    assert body["events"] == ["document.approved", "evaluation.created"]
    assert body["active"] is False
    assert body["secret"] == "whsec_own"
    assert body["deliveries_count"] == 2

    for bad in (
        {"name": None},
        {"url": None},
        {"events": None},
        {"active": None},
    ):
        response = api_client.put("/api/webhooks/wh-own", json=bad)
        assert response.status_code == 422, bad

    for bad in (
        {"url": "ftp://example.com"},
        {"events": []},
        {"events": ["bogus"]},
    ):
        assert api_client.put("/api/webhooks/wh-own", json=bad).status_code == 422, bad

    stored = [row for row in fake_db.tables["webhooks"] if row["id"] == "wh-own"][0]
    assert stored["name"] == "Renombrado"
    assert stored["secret"] == "whsec_own"

    assert api_client.get("/api/webhooks/wh-foreign").status_code == 404
    assert api_client.get("/api/webhooks/missing").status_code == 404
    assert (
        api_client.put("/api/webhooks/wh-foreign", json={"name": "x"}).status_code
        == 404
    )
    foreign = [row for row in fake_db.tables["webhooks"] if row["id"] == "wh-foreign"][0]
    assert foreign["name"] == "Ajeno"


def test_webhook_delete_removes_own_deliveries_and_is_owned(api_client, fake_db):
    _seed_webhooks(fake_db)

    assert api_client.delete("/api/webhooks/wh-foreign").status_code == 404
    assert api_client.delete("/api/webhooks/missing").status_code == 404
    assert any(row["id"] == "wh-foreign" for row in fake_db.tables["webhooks"])
    assert any(row["id"] == "del-foreign-hook" for row in fake_db.tables["webhook_deliveries"])

    deleted = api_client.delete("/api/webhooks/wh-own")
    assert deleted.status_code == 200
    assert not any(row["id"] == "wh-own" for row in fake_db.tables["webhooks"])
    remaining = {row["id"] for row in fake_db.tables["webhook_deliveries"]}
    assert "del-1" not in remaining
    assert "del-2" not in remaining
    assert {
        "del-3",
        "del-foreign-owner",
        "del-foreign-hook",
    } <= remaining


def test_webhook_deliveries_listing_owned_and_ordered(api_client, fake_db):
    _seed_webhooks(fake_db)

    response = api_client.get("/api/webhooks/wh-own/deliveries")
    assert response.status_code == 200
    ids = [row["id"] for row in response.json()]
    assert ids == ["del-2", "del-1"]

    assert api_client.get("/api/webhooks/wh-foreign/deliveries").status_code == 404
    assert api_client.get("/api/webhooks/missing/deliveries").status_code == 404


def test_webhook_test_endpoint_delivers_and_logs_even_if_inactive(
    api_client, fake_db, monkeypatch
):
    _seed_webhooks(fake_db)
    calls = []

    def fake_deliver(url, secret, event, payload, timeout=3.0):
        calls.append((url, secret, event, payload))
        return (200, True, None)

    monkeypatch.setattr(webhooks_api_module, "deliver_webhook", fake_deliver)

    response = api_client.post("/api/webhooks/wh-own-2/test")
    assert response.status_code == 200
    delivery = response.json()
    expected_payload = {
        "message": "Prueba de webhook GPP",
        "webhook_id": "wh-own-2",
    }
    assert calls == [
        ("https://example.com/hook2", "whsec_own2", "webhook.test", expected_payload)
    ]
    assert delivery["owner_id"] == OWNER["id"]
    assert delivery["webhook_id"] == "wh-own-2"
    assert delivery["event"] == "webhook.test"
    assert delivery["payload"] == expected_payload
    assert delivery["status_code"] == 200
    assert delivery["success"] is True
    assert delivery["error"] is None
    assert delivery["created_at"]
    stored = [
        row
        for row in fake_db.tables["webhook_deliveries"]
        if row["id"] == delivery["id"]
    ]
    assert stored and stored[0]["success"] is True

    assert api_client.post("/api/webhooks/wh-foreign/test").status_code == 404
    assert api_client.post("/api/webhooks/missing/test").status_code == 404
    assert len(calls) == 1


def test_webhook_test_endpoint_records_failure(api_client, fake_db, monkeypatch):
    _seed_webhooks(fake_db)
    monkeypatch.setattr(
        webhooks_api_module,
        "deliver_webhook",
        lambda url, secret, event, payload, timeout=3.0: (500, False, "HTTP 500"),
    )
    response = api_client.post("/api/webhooks/wh-own/test")
    assert response.status_code == 200
    body = response.json()
    assert body["status_code"] == 500
    assert body["success"] is False
    assert body["error"] == "HTTP 500"


# ---------------------------------------------------------------------------
# S2 - deliver_webhook unit tests
# ---------------------------------------------------------------------------


def test_deliver_webhook_signs_exact_body_and_headers(monkeypatch):
    captured = {}

    def fake_urlopen(request, timeout=None):
        captured["request"] = request
        captured["timeout"] = timeout
        return _FakeResponse(200)

    monkeypatch.setattr(webhooks_module.urllib.request, "urlopen", fake_urlopen)

    payload = {"b": "ñ", "a": 1}
    result = webhooks_module.deliver_webhook(
        "https://example.com/hook",
        "whsec_secret",
        "evaluation.created",
        payload,
        timeout=2.5,
    )
    assert result == (200, True, None)
    request = captured["request"]
    assert request.get_method() == "POST"
    assert request.full_url == "https://example.com/hook"
    assert captured["timeout"] == 2.5
    assert request.get_header("Content-type") == "application/json"
    assert request.get_header("X-gpp-event") == "evaluation.created"
    raw = request.data
    body = json.loads(raw.decode("utf-8"))
    assert set(body) == {"id", "event", "created_at", "data"}
    assert re.fullmatch(r"[0-9a-f]{32}", body["id"])
    assert body["event"] == "evaluation.created"
    datetime.fromisoformat(body["created_at"])
    assert body["data"] == payload
    assert raw == json.dumps(body, separators=(",", ":"), ensure_ascii=False).encode(
        "utf-8"
    )
    expected_sig = hmac.new(
        b"whsec_secret", raw, hashlib.sha256
    ).hexdigest()
    assert request.get_header("X-gpp-signature") == f"sha256={expected_sig}"


def test_deliver_webhook_success_only_2xx_and_http_errors(monkeypatch):
    monkeypatch.setattr(
        webhooks_module.urllib.request,
        "urlopen",
        lambda request, timeout=None: _FakeResponse(204),
    )
    assert webhooks_module.deliver_webhook(
        "https://example.com/hook", "s", "e", {}
    ) == (204, True, None)

    monkeypatch.setattr(
        webhooks_module.urllib.request,
        "urlopen",
        lambda request, timeout=None: _FakeResponse(302),
    )
    assert webhooks_module.deliver_webhook(
        "https://example.com/hook", "s", "e", {}
    ) == (302, False, "HTTP 302")

    def raise_http_error(request, timeout=None):
        raise urllib.error.HTTPError(
            "https://example.com/hook", 503, "Service Unavailable", {}, None
        )

    monkeypatch.setattr(
        webhooks_module.urllib.request, "urlopen", raise_http_error
    )
    assert webhooks_module.deliver_webhook(
        "https://example.com/hook", "s", "e", {}
    ) == (503, False, "HTTP 503")


def test_deliver_webhook_sanitizes_other_exceptions(monkeypatch):
    def boom(request, timeout=None):
        raise ValueError("secret-token-should-not-leak")

    monkeypatch.setattr(webhooks_module.urllib.request, "urlopen", boom)
    status, success, error = webhooks_module.deliver_webhook(
        "https://example.com/hook", "whsec_secret", "e", {"x": 1}
    )
    assert status is None
    assert success is False
    assert error == "ValueError"
    assert "secret-token" not in error


# ---------------------------------------------------------------------------
# S2 - dispatch_event unit tests
# ---------------------------------------------------------------------------


def test_dispatch_event_filters_active_subscribed_and_logs(monkeypatch):
    db = FakeDB()
    db.tables["webhooks"] = [
        {
            "id": "h-match",
            "owner_id": "user-a",
            "url": "https://example.com/match",
            "secret": "whsec_match",
            "events": ["evaluation.created", "action_plan.created"],
            "active": True,
        },
        {
            "id": "h-inactive",
            "owner_id": "user-a",
            "url": "https://example.com/inactive",
            "secret": "whsec_inactive",
            "events": ["evaluation.created"],
            "active": False,
        },
        {
            "id": "h-unsubscribed",
            "owner_id": "user-a",
            "url": "https://example.com/unsub",
            "secret": "whsec_unsub",
            "events": ["document.approved"],
            "active": True,
        },
        {
            "id": "h-foreign",
            "owner_id": "user-b",
            "url": "https://example.com/foreign",
            "secret": "whsec_foreign",
            "events": ["evaluation.created"],
            "active": True,
        },
    ]
    calls = []

    def fake_deliver(url, secret, event, payload, timeout=3.0):
        calls.append((url, secret, event, payload))
        return (200, True, None)

    monkeypatch.setattr(webhooks_module, "deliver_webhook", fake_deliver)

    rows = webhooks_module.dispatch_event(
        db, "user-a", "evaluation.created", {"evaluation_id": "ev-1"}
    )
    assert calls == [
        (
            "https://example.com/match",
            "whsec_match",
            "evaluation.created",
            {"evaluation_id": "ev-1"},
        )
    ]
    assert len(rows) == 1
    delivery = rows[0]
    assert delivery["owner_id"] == "user-a"
    assert delivery["webhook_id"] == "h-match"
    assert delivery["event"] == "evaluation.created"
    assert delivery["payload"] == {"evaluation_id": "ev-1"}
    assert delivery["status_code"] == 200
    assert delivery["success"] is True
    assert delivery["error"] is None
    assert delivery["created_at"]
    assert len(db.tables["webhook_deliveries"]) == 1
    assert db.tables["webhook_deliveries"][0]["id"] == delivery["id"]


def test_dispatch_event_isolates_delivery_failures(monkeypatch):
    db = FakeDB()
    db.tables["webhooks"] = [
        {
            "id": "h-boom",
            "owner_id": "user-a",
            "url": "https://example.com/boom",
            "secret": "whsec_boom",
            "events": ["evaluation.created"],
            "active": True,
        },
        {
            "id": "h-fail",
            "owner_id": "user-a",
            "url": "https://example.com/fail",
            "secret": "whsec_fail",
            "events": ["evaluation.created"],
            "active": True,
        },
    ]

    def fake_deliver(url, secret, event, payload, timeout=3.0):
        if "boom" in url:
            raise RuntimeError("boom")
        return (500, False, "HTTP 500")

    monkeypatch.setattr(webhooks_module, "deliver_webhook", fake_deliver)

    rows = webhooks_module.dispatch_event(
        db, "user-a", "evaluation.created", {"x": 1}
    )
    assert len(rows) == 1
    assert rows[0]["webhook_id"] == "h-fail"
    assert rows[0]["status_code"] == 500
    assert rows[0]["success"] is False
    assert rows[0]["error"] == "HTTP 500"
    assert len(db.tables["webhook_deliveries"]) == 1


def test_dispatch_event_tolerates_missing_tables(monkeypatch):
    class BrokenSupabase:
        def table(self, name):
            raise RuntimeError("missing table")

    assert (
        webhooks_module.dispatch_event(
            BrokenSupabase(), "user-a", "evaluation.created", {}
        )
        == []
    )


# ---------------------------------------------------------------------------
# S2 - Domain event dispatch integrations
# ---------------------------------------------------------------------------


def _capture_dispatch(monkeypatch, module):
    calls = []

    def fake_dispatch(supabase, owner_id, event, payload):
        calls.append((owner_id, event, payload))
        return []

    monkeypatch.setattr(module, "dispatch_event", fake_dispatch)
    return calls


def test_evaluation_create_dispatches_evaluation_created(
    api_client, seed_db, monkeypatch
):
    calls = _capture_dispatch(monkeypatch, evaluations_module)
    response = api_client.post(
        "/api/evaluations",
        json={
            "general_pct": 80,
            "pa_pct": 78,
            "po_pct": 76,
            "establishment_name": "Sede Norte",
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert len(calls) == 1
    owner_id, event, payload = calls[0]
    assert owner_id == OWNER["id"]
    assert event == "evaluation.created"
    assert payload == {
        "evaluation_id": body["id"],
        "general_pct": 80,
        "pa_pct": 78,
        "po_pct": 76,
        "site_id": None,
        "public_link_id": None,
    }


def test_action_plan_create_and_update_dispatch(api_client, seed_db, monkeypatch):
    calls = _capture_dispatch(monkeypatch, action_plans_module)

    created = api_client.post(
        "/api/action-plans",
        json={"evaluation_id": "ev-own", "title": "Plan X"},
    )
    assert created.status_code == 200
    created_body = created.json()
    assert calls[-1] == (
        OWNER["id"],
        "action_plan.created",
        {
            "action_plan_id": created_body["id"],
            "evaluation_id": "ev-own",
            "status": "pendiente",
            "progress": None,
            "title": "Plan X",
        },
    )

    fallback = api_client.post(
        "/api/action-plans",
        json={"evaluation_id": "ev-own", "action": "Hacer algo"},
    )
    assert fallback.status_code == 200
    assert calls[-1][2]["title"] == "Hacer algo"

    untitled = api_client.post(
        "/api/action-plans", json={"evaluation_id": "ev-own"}
    )
    assert untitled.status_code == 200
    assert calls[-1][2]["title"] == ""

    updated = api_client.put(
        "/api/action-plans/ap-own",
        json={"status": "en_progreso", "progress": 50},
    )
    assert updated.status_code == 200
    assert calls[-1] == (
        OWNER["id"],
        "action_plan.updated",
        {
            "action_plan_id": "ap-own",
            "evaluation_id": "ev-own",
            "status": "en_progreso",
            "progress": 50,
            "title": "Plan propio",
        },
    )


def test_nonconformity_create_and_update_dispatch(api_client, fake_db, monkeypatch):
    calls = _capture_dispatch(monkeypatch, nonconformities_module)

    created = api_client.post(
        "/api/nonconformities",
        json={"title": "NC 1", "severity": "alta", "source": "auditoria"},
    )
    assert created.status_code == 200
    created_body = created.json()
    assert calls[-1] == (
        OWNER["id"],
        "nonconformity.created",
        {
            "nonconformity_id": created_body["id"],
            "title": "NC 1",
            "status": "abierta",
            "severity": "alta",
            "source": "auditoria",
            "closed_at": None,
        },
    )

    updated = api_client.put(
        f"/api/nonconformities/{created_body['id']}",
        json={"status": "cerrada"},
    )
    assert updated.status_code == 200
    updated_body = updated.json()
    assert updated_body["closed_at"]
    assert calls[-1] == (
        OWNER["id"],
        "nonconformity.updated",
        {
            "nonconformity_id": created_body["id"],
            "title": "NC 1",
            "status": "cerrada",
            "severity": "alta",
            "source": "auditoria",
            "closed_at": updated_body["closed_at"],
        },
    )


def test_document_approved_dispatch_on_create_and_update(
    api_client, fake_db, monkeypatch
):
    calls = _capture_dispatch(monkeypatch, documents_module)

    draft = api_client.post(
        "/api/documents",
        json={
            "code": "DOC-1",
            "title": "Documento",
            "version": "1.0",
            "status": "borrador",
        },
    )
    assert draft.status_code == 200
    assert calls == []

    approved_create = api_client.post(
        "/api/documents",
        json={
            "code": "DOC-2",
            "title": "Aprobado",
            "version": "2.0",
            "status": "vigente",
        },
    )
    assert approved_create.status_code == 200
    approved_body = approved_create.json()
    assert calls[-1] == (
        OWNER["id"],
        "document.approved",
        {
            "document_id": approved_body["id"],
            "code": "DOC-2",
            "title": "Aprobado",
            "version": "2.0",
            "status": "vigente",
        },
    )

    count_before = len(calls)
    approved_update = api_client.put(
        f"/api/documents/{draft.json()['id']}", json={"status": "vigente"}
    )
    assert approved_update.status_code == 200
    update_body = approved_update.json()
    assert len(calls) == count_before + 1
    assert calls[-1] == (
        OWNER["id"],
        "document.approved",
        {
            "document_id": draft.json()["id"],
            "code": "DOC-1",
            "title": "Documento",
            "version": "1.0",
            "status": "vigente",
        },
    )

    count_before = len(calls)
    revised = api_client.put(
        f"/api/documents/{draft.json()['id']}", json={"status": "en_revision"}
    )
    assert revised.status_code == 200
    renamed = api_client.put(
        f"/api/documents/{draft.json()['id']}", json={"title": "Renombrado"}
    )
    assert renamed.status_code == 200
    assert len(calls) == count_before


def test_dispatch_failures_do_not_break_domain_requests(
    api_client, seed_db, monkeypatch
):
    def boom(*args, **kwargs):
        raise RuntimeError("webhook dispatch failure")

    for module in (
        evaluations_module,
        action_plans_module,
        nonconformities_module,
        documents_module,
    ):
        monkeypatch.setattr(module, "dispatch_event", boom)

    assert (
        api_client.post(
            "/api/evaluations",
            json={
                "general_pct": 70,
                "pa_pct": 70,
                "po_pct": 70,
                "establishment_name": "Sede",
            },
        ).status_code
        == 200
    )
    assert (
        api_client.put(
            "/api/action-plans/ap-own", json={"status": "en_progreso"}
        ).status_code
        == 200
    )
    nc = api_client.post("/api/nonconformities", json={"title": "NC"})
    assert nc.status_code == 200
    assert (
        api_client.put(
            f"/api/nonconformities/{nc.json()['id']}", json={"status": "cerrada"}
        ).status_code
        == 200
    )
    assert (
        api_client.post(
            "/api/documents",
            json={"code": "D", "title": "T", "status": "vigente"},
        ).status_code
        == 200
    )
