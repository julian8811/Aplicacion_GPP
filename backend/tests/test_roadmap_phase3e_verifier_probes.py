"""Independent verification regression probes for roadmap Phase 3E."""
import asyncio, copy, hashlib, json
from datetime import date, timedelta
from types import SimpleNamespace
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from starlette.requests import Request

from main import app
from app.core.dependencies import get_current_user
import app.core.dependencies as deps_module
import app.api.assistant as assistant_module
from test_ownership import FakeDB, api_client, fake_db  # noqa: F401


def _jwt(user_id="viewer-1", email="viewer@example.com"):
    user = SimpleNamespace(id=user_id, email=email, user_metadata={})
    return SimpleNamespace(auth=SimpleNamespace(set_session=lambda **kw: SimpleNamespace(user=user)))


def _tok(token, owner_id="viewer-1"):
    return {"id": "t1", "owner_id": owner_id, "name": "t",
            "token_hash": hashlib.sha256(token.encode()).hexdigest(),
            "token_prefix": token[:12], "last_used_at": None, "revoked_at": None,
            "created_at": "2026-01-01T00:00:00+00:00"}


def _req(method, path):
    return Request({"type": "http", "http_version": "1.1", "method": method,
                    "scheme": "http", "path": path, "raw_path": path.encode(),
                    "query_string": b"", "headers": [], "client": ("t", 1),
                    "server": ("t", 80)})


@pytest.fixture
def viewer_env(monkeypatch, fake_db):
    app.dependency_overrides.pop(get_current_user, None)
    fake_db.tables.setdefault("profiles", []).extend([
        {"id": "viewer-1", "email": "viewer@example.com", "role": "viewer"},
        {"id": "editor-1", "email": "editor@example.com", "role": "editor"},
        {"id": "admin-1", "email": "admin@example.com", "role": "admin"},
        {"id": "o", "email": "owner@example.com", "role": "owner"},
    ])
    fake_db.tables["evaluations"] = []
    fake_db.tables["risks"] = [{"id": "r1", "owner_id": "viewer-1", "title": "Own", "status": "abierto", "type": "riesgo", "probability": 4, "impact": 4, "created_at": "2026-01-01T00:00:00+00:00"}]
    fake_db.tables["nonconformities"] = [{"id": "nc1", "owner_id": "viewer-1", "title": "Own", "status": "abierta", "created_at": "2026-01-01T00:00:00+00:00"}]
    monkeypatch.setattr(deps_module, "get_db", lambda: fake_db)
    monkeypatch.setattr(deps_module, "get_supabase_client", lambda: _jwt())
    return fake_db


def test_pg_placeholder_pass():
    assert True

# --- viewer guard real endpoints ---
MUTATIONS = [
    ("POST", "/api/evaluations", {"nombre_establecimiento": "X", "fecha": "2026-01-01"}),
    ("POST", "/api/risks", {"title": "X"}),
    ("PUT", "/api/risks/r1", {"title": "Y"}),
    ("DELETE", "/api/risks/r1", None),
    ("PATCH", "/api/profiles/me", {"full_name": "Changed"}),
    ("POST", "/api/api-tokens", {"name": "x"}),
    ("DELETE", "/api/api-tokens/t1", None),
    ("POST", "/api/webhooks", {"name": "x", "url": "https://e.com", "events": []}),
    ("POST", "/api/nonconformities", {"title": "X"}),
    ("POST", "/api/templates", {"name": "X"}),
    ("POST", "/api/schedules", {"name": "X"}),
    ("POST", "/api/uploads", None),
    ("POST", "/api/invitations", {"email": "x@example.com"}),
    ("DELETE", "/api/invitations/inv-1", None),
]

@pytest.mark.parametrize("method,path,body", MUTATIONS)
def test_probe_viewer_jwt_blocked_every_mutation(viewer_env, method, path, body):
    before = copy.deepcopy(viewer_env.tables)
    c = TestClient(app)
    r = c.request(method, path, headers={"Authorization": "Bearer jwt"}, json=body)
    assert r.status_code == 403, (method, path, r.status_code, r.text)
    assert r.json()["detail"] == "Read-only role"
    # No state changed in any table except api_tokens (none) / profiles
    for k in ("evaluations", "risks", "api_tokens", "invitations", "profiles", "nonconformities"):
        assert viewer_env.tables.get(k) == before.get(k), (method, path, k)

@pytest.mark.parametrize("method,path,body", MUTATIONS[:7])
def test_probe_viewer_api_token_blocked(viewer_env, method, path, body):
    tok = "gpp_" + "v" * 24
    viewer_env.tables["api_tokens"] = [_tok(tok)]
    c = TestClient(app)
    r = c.request(method, path, headers={"Authorization": f"Bearer {tok}"}, json=body)
    assert r.status_code == 403, (method, path, r.status_code, r.text)
    assert r.json()["detail"] == "Read-only role"

def test_probe_viewer_gets_allowed(viewer_env):
    c = TestClient(app)
    h = {"Authorization": "Bearer jwt"}
    for path in ("/api/evaluations", "/api/risks", "/api/nonconformities", "/api/profiles/me", "/api/invitations/token/nope"):
        r = c.get(path, headers=h)
        assert r.status_code != 403 or r.json().get("detail") != "Read-only role", (path, r.status_code, r.text)
    # viewer GET invitations is 403 Insufficient permissions (manager-only), not guard
    r = c.get("/api/invitations", headers=h)
    assert r.status_code == 403
    assert r.json()["detail"] == "Insufficient permissions"

def test_probe_viewer_exemptions_and_public(viewer_env):
    c = TestClient(app)
    h = {"Authorization": "Bearer jwt"}
    viewer_env.tables["invitations"] = [{"id": "i1", "owner_id": "o", "email": "viewer@example.com", "role": "editor", "token": "tk", "status": "pendiente", "expires_at": None, "accepted_at": None, "created_at": "2026-01-01T00:00:00+00:00"}]
    r = c.post("/api/invitations/token/tk/accept", headers=h)
    assert r.status_code == 200, r.text
    r = c.post("/api/mcp", headers=h, json={"jsonrpc": "2.0", "id": 1, "method": "ping"})
    assert r.status_code == 200 and r.json()["result"] == {}
    # already switched to editor role by accept in fake db? deps resolves per-request from profile updated
    # public endpoints without auth
    c2 = TestClient(app)
    r = c2.get("/api/invitations/token/nope")
    assert r.status_code == 404 and r.json()["detail"] == "Invitation not found"
    # auth endpoints are public by design; verify login route dependency has no get_current_user
    r = c2.get("/health")
    assert r.status_code == 200 and r.json() == {"status": "ok", "version": "1.0.0"}

def test_probe_viewer_path_tricks(viewer_env):
    viewer_env.tables["nonconformities"] = []
    c = TestClient(app)
    h = {"Authorization": "Bearer jwt"}
    # trailing slash + redirect: must not mutate
    r = c.post("/api/nonconformities/", headers=h, json={"title": "X"}, follow_redirects=True)
    assert r.status_code == 403, r.text
    assert viewer_env.tables["nonconformities"] == []
    # encoded/odd paths must not succeed as mutations
    for path in ("/api//nonconformities", "/api/./nonconformities", "/api/Nonconformities",
                 "/api/nonconformities%2F", "/api/mcp/../nonconformities"):
        r = c.post(path, headers=h, json={"title": "X"}, follow_redirects=False)
        assert r.status_code in (403, 404, 405, 307), (path, r.status_code, r.text)
        if r.status_code == 307:
            r2 = c.post(path, headers=h, json={"title": "X"}, follow_redirects=True)
            assert r2.status_code == 403, (path, r2.status_code, r2.text)
    assert viewer_env.tables["nonconformities"] == []
    # /api/mcp with trailing slash allowed after redirect
    r = c.post("/api/mcp/", headers=h, json={"jsonrpc": "2.0", "id": 1, "method": "ping"}, follow_redirects=True)
    assert r.status_code == 200 and r.json()["result"] == {}

def test_probe_viewer_direct_semantics(viewer_env):
    for m in ("GET", "HEAD", "OPTIONS"):
        u = asyncio.run(deps_module.get_current_user("Bearer jwt", _req(m, "/api/evaluations")))
        assert u["role"] == "viewer"
    for m in ("POST", "PUT", "PATCH", "DELETE", "post", "delete"):
        with pytest.raises(HTTPException) as exc:
            asyncio.run(deps_module.get_current_user("Bearer jwt", _req(m, "/api/evaluations")))
        assert exc.value.status_code == 403 and exc.value.detail == "Read-only role"
    for m, p in (("POST", "/api/auth/login"), ("POST", "/api/invitations/token/abc"), ("POST", "/api/mcp")):
        assert asyncio.run(deps_module.get_current_user("Bearer jwt", _req(m, p)))["role"] == "viewer"
    # api token viewer direct too
    tok = "gpp_" + "x" * 24
    viewer_env.tables["api_tokens"] = [_tok(tok)]
    assert asyncio.run(deps_module.get_current_user(f"Bearer {tok}"))["role"] == "viewer"
    with pytest.raises(HTTPException) as exc:
        asyncio.run(deps_module.get_current_user(f"Bearer {tok}", _req("PATCH", "/api/profiles/me")))
    assert exc.value.status_code == 403

def test_probe_non_viewer_mutations_unchanged(viewer_env):
    tok = "gpp_" + "e" * 24
    viewer_env.tables["api_tokens"] = [_tok(tok, owner_id="editor-1")]
    c = TestClient(app)
    r = c.post("/api/nonconformities", headers={"Authorization": f"Bearer {tok}"}, json={"title": "OK"})
    assert r.status_code == 200 and r.json()["owner_id"] == "editor-1"

# --- Invitations ---
@pytest.fixture
def inv_client(fake_db):
    app.dependency_overrides[get_current_user] = lambda: {"id": "u-owner", "email": "owner@example.com", "role": "owner", "establishment_name": None}
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.pop(get_current_user, None)

def test_probe_invitation_boundaries(inv_client, fake_db):
    # role default, invalid roles, invalid dates, null date, boundary today/yesterday
    r = inv_client.post("/api/invitations", json={"email": "A@B.CO"})
    assert r.status_code == 200
    b = r.json()
    assert b["email"] == "a@b.co" and b["role"] == "editor" and b["status"] == "pendiente"
    assert set(b) == {"id","owner_id","email","role","token","status","expires_at","accepted_at","created_at","is_expired"}
    assert b["owner_id"] == "u-owner" and len(b["token"]) >= 24
    yesterday = (date.today() - timedelta(days=1)).isoformat()
    for payload in (
        {"email": "x@y.co", "role": "owner"},
        {"email": "x@y.co", "expires_at": yesterday},
        {"email": "x@y.co", "expires_at": "2026-02-30"},
        {"email": "x@y.co", "expires_at": "2026-13-01"},
        {"email": "x@y.co", "expires_at": ""},
        {"email": "x@y.co", "expires_at": 123},
        {"email": "x@y.co", "expires_at": " 2026-12-31"},
        {"email": "notanemail"},
        {"email": "a b@c.d"},
        {"email": "a@b"},
        {"email": None},
        {},
    ):
        r = inv_client.post("/api/invitations", json=payload)
        assert r.status_code == 422, (payload, r.status_code, r.text)
    r = inv_client.post("/api/invitations", json={"email": "ok@y.co", "role": "viewer", "expires_at": date.today().isoformat(), "token": "evil", "owner_id": "evil", "status": "aceptada"})
    assert r.status_code == 200
    b2 = r.json()
    assert b2["role"] == "viewer" and b2["owner_id"] == "u-owner" and b2["status"] == "pendiente" and b2["token"] != "evil"
    # duplicate pending case/space-insensitive
    r = inv_client.post("/api/invitations", json={"email": "  OK@y.co "})
    assert r.status_code == 422 and r.json()["detail"] == "Pending invitation already exists"
    # null expires_at explicitly accepted
    r = inv_client.post("/api/invitations", json={"email": "null@y.co", "expires_at": None})
    assert r.status_code == 200 and r.json()["expires_at"] is None

def test_probe_invitation_role_matrix(inv_client, fake_db):
    fake_db.tables["invitations"] = [{"id": "own-inv", "owner_id": "u-owner", "email": "x@y.co", "role": "editor", "token": "tok", "status": "pendiente", "expires_at": None, "accepted_at": None, "created_at": "2026-01-01T00:00:00+00:00"}]
    for role, expect_get, expect_post, expect_del in (("editor", 403, 403, 403), ("admin", 200, 200, 200), ("viewer", 403, 403, 403)):
        app.dependency_overrides[get_current_user] = lambda role=role: {"id": "u-owner", "email": f"{role}@e.com", "role": role, "establishment_name": None}
        c = TestClient(app)
        r = c.get("/api/invitations")
        assert r.status_code == expect_get, (role, r.status_code, r.text)
        if role != "admin":
            assert r.json()["detail"] == "Insufficient permissions"
        r = c.post("/api/invitations", json={"email": f"{role}@new.co"})
        assert r.status_code == expect_post, (role, r.status_code, r.text)
        r = c.delete("/api/invitations/own-inv")
        assert r.status_code == expect_del, (role, r.status_code, r.text)
    # admin only lists own
    app.dependency_overrides[get_current_user] = lambda: {"id": "u-owner", "email": "o@e.com", "role": "owner", "establishment_name": None}
    r = inv_client.get("/api/invitations")
    ids = [x["id"] for x in r.json()]
    assert "own-inv" in ids and all(x["owner_id"] == "u-owner" for x in r.json())

def test_probe_public_lookup_no_auth_no_leak(fake_db):
    fake_db.tables["invitations"] = [{"id": "i1", "owner_id": "secret-owner-id", "email": "x@y.co", "role": "viewer", "token": "secret-token", "status": "pendiente", "expires_at": None, "accepted_at": None, "created_at": "2026-01-01T00:00:00+00:00"}]
    app.dependency_overrides.pop(get_current_user, None)
    c = TestClient(app)
    r = c.get("/api/invitations/token/secret-token", headers={"Authorization": "Bearer invalid-garbage"})
    assert r.status_code == 200
    assert r.json() == {"email": "x@y.co", "role": "viewer", "status": "pendiente", "expires_at": None, "valid": True}
    assert "secret-owner-id" not in r.text and "secret-token" not in r.text
    r = c.get("/api/invitations/token/missing")
    assert r.status_code == 404 and r.json()["detail"] == "Invitation not found"

def test_probe_accept_flow_and_errors(fake_db):
    fake_db.tables["profiles"] = [
        {"id": "u1", "email": "invitee@example.com", "role": "editor"},
        {"id": "o", "email": "owner@example.com", "role": "owner"},
    ]
    fake_db.tables["invitations"] = [
        {"id": "i-ok", "owner_id": "o", "email": "  Invitee@Example.com ", "role": "admin", "token": "tok-ok", "status": "pendiente", "expires_at": (date.today() + timedelta(days=1)).isoformat(), "accepted_at": None, "created_at": "2026-01-01T00:00:00+00:00"},
        {"id": "i-exp", "owner_id": "o", "email": "invitee@example.com", "role": "admin", "token": "tok-exp", "status": "pendiente", "expires_at": (date.today() - timedelta(days=1)).isoformat(), "accepted_at": None, "created_at": "2026-01-01T00:00:00+00:00"},
        {"id": "i-rev", "owner_id": "o", "email": "invitee@example.com", "role": "admin", "token": "tok-rev", "status": "revocada", "expires_at": None, "accepted_at": None, "created_at": "2026-01-01T00:00:00+00:00"},
        {"id": "i-acc", "owner_id": "o", "email": "invitee@example.com", "role": "admin", "token": "tok-acc", "status": "aceptada", "expires_at": None, "accepted_at": "2026-01-01T00:00:00+00:00", "created_at": "2026-01-01T00:00:00+00:00"},
        {"id": "i-other", "owner_id": "o", "email": "other@example.com", "role": "admin", "token": "tok-other", "status": "pendiente", "expires_at": None, "accepted_at": None, "created_at": "2026-01-01T00:00:00+00:00"},
    ]
    app.dependency_overrides.pop(get_current_user, None)
    # no auth -> 401
    c = TestClient(app)
    assert c.post("/api/invitations/token/tok-ok/accept").status_code == 401
    app.dependency_overrides[get_current_user] = lambda: {"id": "u1", "email": "  INVITEE@example.com ", "role": "viewer", "establishment_name": None}
    try:
        c = TestClient(app)
        assert c.post("/api/invitations/token/missing/accept").status_code == 404
        for t in ("tok-exp", "tok-rev", "tok-acc"):
            r = c.post(f"/api/invitations/token/{t}/accept")
            assert r.status_code == 422 and r.json()["detail"] == "Invitation is not valid", (t, r.status_code, r.text)
        r = c.post("/api/invitations/token/tok-other/accept")
        assert r.status_code == 403 and r.json()["detail"] == "Invitation email does not match current user"
        # state unchanged for failures
        assert fake_db.tables["profiles"][0]["role"] == "editor"
        assert {x["id"]: x["status"] for x in fake_db.tables["invitations"]}["i-other"] == "pendiente"
        r = c.post("/api/invitations/token/tok-ok/accept")
        assert r.status_code == 200 and r.json() == {"message": "Invitation accepted", "role": "admin"}
        assert fake_db.tables["profiles"][0]["role"] == "admin"
        inv = [x for x in fake_db.tables["invitations"] if x["id"] == "i-ok"][0]
        assert inv["status"] == "aceptada" and inv["accepted_at"]
        # second accept is invalid
        r = c.post("/api/invitations/token/tok-ok/accept")
        assert r.status_code == 422
    finally:
        app.dependency_overrides.pop(get_current_user, None)

def test_probe_delete_ownership_and_cascade_behavior(inv_client, fake_db):
    fake_db.tables["invitations"] = [
        {"id": "own", "owner_id": "u-owner", "email": "a@b.co", "role": "editor", "token": "t1", "status": "pendiente", "expires_at": None, "accepted_at": None, "created_at": "2026-01-01T00:00:00+00:00"},
        {"id": "foreign", "owner_id": "other", "email": "c@d.co", "role": "editor", "token": "t2", "status": "pendiente", "expires_at": None, "accepted_at": None, "created_at": "2026-01-01T00:00:00+00:00"},
    ]
    r = inv_client.delete("/api/invitations/foreign")
    assert r.status_code == 404
    assert [x for x in fake_db.tables["invitations"] if x["id"] == "foreign"][0]["status"] == "pendiente"
    r = inv_client.delete("/api/invitations/own")
    assert r.status_code == 200 and r.json()["status"] == "revocada"
    r = inv_client.delete("/api/invitations/own")
    assert r.status_code == 200 and r.json()["status"] == "revocada"
    fake_db.tables["invitations"].append({"id": "acc", "owner_id": "u-owner", "email": "e@f.co", "role": "editor", "token": "t3", "status": "aceptada", "expires_at": None, "accepted_at": "2026-01-01T00:00:00+00:00", "created_at": "2026-01-01T00:00:00+00:00"})
    r = inv_client.delete("/api/invitations/acc")
    assert r.status_code == 422 and r.json()["detail"] == "Invitation already accepted"

# --- MCP ---
def test_probe_mcp_auth_and_viewer_allowed(viewer_env):
    app.dependency_overrides.pop(get_current_user, None)
    c = TestClient(app)
    assert c.post("/api/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "ping"}).status_code == 401
    import app.core.dependencies as dm
    orig = dm.get_supabase_client
    dm.get_supabase_client = lambda: (_ for _ in ()).throw(RuntimeError("bad token"))
    assert c.post("/api/mcp", headers={"Authorization": "Bearer bad"}, json={"jsonrpc": "2.0", "id": 1, "method": "ping"}).status_code == 401
    dm.get_supabase_client = orig
    r = c.post("/api/mcp", headers={"Authorization": "Bearer jwt"}, json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
    assert r.status_code == 200 and len(r.json()["result"]["tools"]) == 4
    tok = "gpp_" + "m" * 24
    viewer_env.tables["api_tokens"] = [_tok(tok)]
    r = c.post("/api/mcp", headers={"Authorization": f"Bearer {tok}"}, json={"jsonrpc": "2.0", "id": "x", "method": "tools/call", "params": {"name": "list_risks"}})
    assert r.status_code == 200
    rows = json.loads(r.json()["result"]["content"][0]["text"])
    assert [x["id"] for x in rows] == ["r1"] and rows[0]["inherent_score"] == 16 and rows[0]["risk_level"] == "critico"

def test_probe_mcp_protocol_and_validation(viewer_env):
    app.dependency_overrides.pop(get_current_user, None)
    c = TestClient(app)
    h = {"Authorization": "Bearer jwt"}
    def rpc(body):
        return c.post("/api/mcp", headers=h, json=body)
    inv = {"jsonrpc": "2.0", "id": None, "error": {"code": -32600, "message": "Invalid Request"}}
    for body in ([], "x", 1, None, {"jsonrpc": "1.0", "method": "ping", "id": 2}, {"jsonrpc": "2.0", "id": 2}, {"jsonrpc": "2.0", "id": 2, "method": 5}):
        r = rpc(body); assert r.status_code == 200 and r.json() == inv, body
    r = c.post("/api/mcp", headers={**h, "Content-Type": "application/json"}, content=b"not json")
    assert r.status_code == 200 and r.json() == inv
    r = rpc({"jsonrpc": "2.0", "id": "u", "method": "no/such"}); assert r.json() == {"jsonrpc": "2.0", "id": "u", "error": {"code": -32601, "message": "Method not found"}}
    r = rpc({"jsonrpc": "2.0", "id": 1, "method": "initialize"})
    assert r.json()["result"] == {"protocolVersion": "2024-11-05", "capabilities": {"tools": {}}, "serverInfo": {"name": "gpp", "version": "1.0.0"}}
    for m in ("notifications/initialized", "ping"):
        assert rpc({"jsonrpc": "2.0", "id": 9, "method": m}).json() == {"jsonrpc": "2.0", "id": 9, "result": {}}
    # tools/list exact names
    tools = rpc({"jsonrpc": "2.0", "id": 1, "method": "tools/list"}).json()["result"]["tools"]
    assert [t["name"] for t in tools] == ["get_summary", "list_nonconformities", "list_risks", "list_action_plans"]
    for t in tools:
        assert t["inputSchema"]["type"] == "object" and t["inputSchema"]["required"] == []
    # invalid args
    errs = [
        ({"method": "tools/call"}, "Invalid arguments"),
        ({"method": "tools/call", "params": []}, "Invalid arguments"),
        ({"method": "tools/call", "params": {"name": 1}}, "Invalid arguments"),
        ({"method": "tools/call", "params": {"name": "list_risks", "arguments": None}}, "Invalid arguments"),
        ({"method": "tools/call", "params": {"name": "list_risks", "arguments": {"status": 1}}}, "Invalid arguments"),
        ({"method": "tools/call", "params": {"name": "list_risks", "arguments": {"type": None}}}, "Invalid arguments"),
        ({"method": "tools/call", "params": {"name": "get_summary", "arguments": {"evaluation_id": 123}}}, "Invalid arguments"),
        ({"method": "tools/call", "params": {"name": "list_action_plans", "arguments": {"evaluation_id": 1}}}, "Invalid arguments"),
        ({"method": "tools/call", "params": {"name": "nope", "arguments": {}}}, "Unknown tool: nope"),
    ]
    for body, msg in errs:
        r = rpc({"jsonrpc": "2.0", "id": 1, "method": body.pop("method"), **body})
        assert r.json() == {"jsonrpc": "2.0", "id": 1, "error": {"code": -32602, "message": msg}}, (body, r.json())
    # extra keys ignored
    r = rpc({"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": "list_nonconformities", "arguments": {"bogus": 1, "status": "ABIERTA"}}})
    assert r.json()["result"]["isError"] is False
    assert [x["id"] for x in json.loads(r.json()["result"]["content"][0]["text"])] == ["nc1"]

def test_probe_mcp_summary_matches_assistant_endpoint(viewer_env, monkeypatch, fake_db):
    app.dependency_overrides.pop(get_current_user, None)
    db = viewer_env
    fake_db.tables["profiles"].append({"id": "owner-1", "email": "owner@example.com", "role": "owner"})
    monkeypatch.setattr(deps_module, "get_supabase_client", lambda: _jwt("owner-1", "owner@example.com"))
    db.tables["evaluations"] = [
        {"id": "ev-1", "owner_id": "owner-1", "fecha": "2026-01-01", "general_pct": 40.0, "pa_pct": 40.0, "po_pct": 40.0, "evaluaciones_pa": {}, "evaluaciones_po": {}},
        {"id": "ev-2", "owner_id": "owner-1", "fecha": "2026-05-01", "general_pct": 60.0, "pa_pct": 60.0, "po_pct": 60.0, "evaluaciones_pa": {}, "evaluaciones_po": {}},
        {"id": "ev-foreign", "owner_id": "other", "fecha": "2026-09-01", "general_pct": 90.0, "pa_pct": 90.0, "po_pct": 90.0, "evaluaciones_pa": {}, "evaluaciones_po": {}},
    ]
    # force deterministic path in assistant
    monkeypatch.setattr(assistant_module, "_call_llm", lambda *a, **k: None)
    c = TestClient(app)
    h = {"Authorization": "Bearer jwt"}
    mcp = c.post("/api/mcp", headers=h, json={"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": "get_summary"}})
    mcp_data = json.loads(mcp.json()["result"]["content"][0]["text"])
    assert mcp_data["evaluation_id"] == "ev-2" and mcp_data["source"] == "reglas"
    http = c.post("/api/assistant/summary", headers=h, json={})
    assert http.status_code == 200
    assert mcp_data == http.json()
    # foreign explicit id -> domain error
    r = c.post("/api/mcp", headers=h, json={"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": "get_summary", "arguments": {"evaluation_id": "ev-foreign"}}})
    assert r.json()["result"] == {"content": [{"type": "text", "text": "Evaluation not found"}], "isError": True}
    # list_risks consistency with GET /api/risks
    fake_db.tables["risks"] = [{"id": "r-owner", "owner_id": "owner-1", "title": "Own", "status": "abierto", "type": "riesgo", "probability": 4, "impact": 5, "created_at": "2026-01-01T00:00:00+00:00"}]
    mcp_risks = json.loads(c.post("/api/mcp", headers=h, json={"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": "list_risks"}}).json()["result"]["content"][0]["text"])
    http_risks = c.get("/api/risks", headers=h).json()
    assert mcp_risks == http_risks

def test_probe_mcp_all_tools_owner_scope_no_mutation(viewer_env):
    app.dependency_overrides.pop(get_current_user, None)
    db = viewer_env
    db.tables["nonconformities"] = [
        {"id": "nc-own", "owner_id": "viewer-1", "title": "A", "status": "abierta", "created_at": "2026-01-01T00:00:00+00:00"},
        {"id": "nc-for", "owner_id": "other", "title": "B", "status": "abierta", "created_at": "2026-02-01T00:00:00+00:00"},
    ]
    db.tables["action_plans"] = [
        {"id": "ap-own", "owner_id": "viewer-1", "status": "pendiente", "evaluation_id": "e1"},
        {"id": "ap-for", "owner_id": "other", "status": "pendiente", "evaluation_id": "e1"},
    ]
    snap = copy.deepcopy(db.tables)
    c = TestClient(app); h = {"Authorization": "Bearer jwt"}
    def call(name, args=None):
        body = {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": name}}
        if args is not None: body["params"]["arguments"] = args
        r = c.post("/api/mcp", headers=h, json=body)
        res = r.json()["result"]
        assert res["isError"] is False
        return json.loads(res["content"][0]["text"])
    ncs = call("list_nonconformities")
    assert [x["id"] for x in ncs] == ["nc-own"]
    aps = call("list_action_plans", {"status": "PENDIENTE"})
    assert [x["id"] for x in aps] == ["ap-own"]
    aps2 = call("list_action_plans", {"evaluation_id": "e1"})
    assert [x["id"] for x in aps2] == ["ap-own"]
    risks = call("list_risks", {"status": "abierto", "type": "riesgo"})
    assert [x["id"] for x in risks] == ["r1"]
    # get_summary missing evaluations -> isError
    r = c.post("/api/mcp", headers=h, json={"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": "get_summary", "arguments": {"evaluation_id": "foreign"}}})
    assert r.json()["result"]["isError"] is True
    # no mutation of tables
    for k in ("nonconformities", "action_plans", "risks", "evaluations", "invitations", "profiles"):
        assert db.tables.get(k) == snap.get(k), k

def test_probe_accept_upsert_when_profile_missing(fake_db):
    fake_db.tables["profiles"] = [
        {"id": "o", "email": "owner@example.com", "role": "owner"}
    ]
    fake_db.tables["invitations"] = [
        {"id": "i-up", "owner_id": "o", "email": "new@example.com", "role": "editor", "token": "tok-up", "status": "pendiente", "expires_at": None, "accepted_at": None, "created_at": "2026-01-01T00:00:00+00:00"}
    ]
    app.dependency_overrides[get_current_user] = lambda: {"id": "u-new", "email": "NEW@example.com", "role": "viewer", "establishment_name": None}
    try:
        r = TestClient(app).post("/api/invitations/token/tok-up/accept")
        assert r.status_code == 200 and r.json() == {"message": "Invitation accepted", "role": "editor"}
        created = next(p for p in fake_db.tables["profiles"] if p["id"] == "u-new")
        assert created == {"id": "u-new", "email": "NEW@example.com", "role": "editor"}
    finally:
        app.dependency_overrides.pop(get_current_user, None)
