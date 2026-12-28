"""Independent verification regression probes for roadmap Phase 3D."""
import asyncio
import copy
import hashlib
import hmac
import json
import urllib.error
from datetime import datetime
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

from test_ownership import FakeDB, OWNER, PROFILE, api_client, fake_db, seed_db


def _tok_row(token, owner_id="user-a", revoked_at=None, row_id="tok-1"):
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


class Resp:
    def __init__(self, status=200, getcode=True):
        if status is None:
            self._status = None
        else:
            self._status = status
        self._getcode = getcode
        self.closed = False

    @property
    def status(self):
        return self._status

    def getcode(self):
        if self._getcode is True:
            return self._status
        return self._getcode

    def close(self):
        self.closed = True


def _wire_auth(monkeypatch, db):
    monkeypatch.setattr(deps_module, "get_db", lambda: db)
    monkeypatch.setattr(api_tokens_module, "get_db", lambda: db)
    monkeypatch.setattr(webhooks_api_module, "get_db", lambda: db)
    app.dependency_overrides.pop(get_current_user, None)


def test_probe_token_auth_spoofs_and_hash_only(monkeypatch, fake_db):
    token = "gpp_realprobetoken1234567890"
    raw_hash = hashlib.sha256(token.encode()).hexdigest()
    fake_db.tables["api_tokens"] = [_tok_row(token)]
    fake_db.tables["profiles"] = [dict(PROFILE)]
    _wire_auth(monkeypatch, fake_db)
    client = TestClient(app)

    # Wrong variants must all 401 and must not touch last_used_at.
    for bad_header in (
        f"Bearer gpp_{raw_hash}",  # raw hash re-prefixed
        f"Bearer {raw_hash}",  # raw hash bare (JWT path)
        "Bearer gpp_",
        "Bearer gpp_" + token,
        "Bearer not-a-token",
        "gpp_" + token,  # missing Bearer
        "Basic " + token,
    ):
        response = client.get("/api/evaluations", headers={"Authorization": bad_header})
        assert response.status_code == 401, bad_header
    assert fake_db.tables["api_tokens"][0]["last_used_at"] is None

    ok = client.get("/api/evaluations", headers={"Authorization": f"Bearer {token}"})
    assert ok.status_code == 200
    assert fake_db.tables["api_tokens"][0]["last_used_at"] is not None
    # Token stored hash value only; plaintext never stored.
    stored = fake_db.tables["api_tokens"][0]
    assert stored["token_hash"] == raw_hash
    assert token not in json.dumps(stored)


def test_probe_token_auth_bad_profile_role_and_optional_and_require_role(monkeypatch, fake_db):
    token = "gpp_profileprobe1234567890"
    fake_db.tables["api_tokens"] = [_tok_row(token)]
    fake_db.tables["profiles"] = [
        {"id": "user-a", "email": "x@y.test", "role": "superadmin", "establishment_name": "Sede"}
    ]
    _wire_auth(monkeypatch, fake_db)
    user = asyncio.run(deps_module.get_current_user(f"Bearer {token}"))
    assert user == {
        "id": "user-a",
        "email": "x@y.test",
        "role": "editor",
        "establishment_name": "Sede",
        "auth_method": "api_token",
    }
    # get_optional_user with API token returns user; invalid returns None
    opt = asyncio.run(deps_module.get_optional_user(f"Bearer {token}"))
    assert opt and opt["id"] == "user-a" and opt["auth_method"] == "api_token"
    assert asyncio.run(deps_module.get_optional_user("Bearer gpp_unknown")) is None

    # require_role respects token profile role
    class Req:
        headers = {"authorization": f"Bearer {token}"}

    with pytest.raises(HTTPException) as exc:
        asyncio.run(deps_module.require_role(["owner"])(Req()))
    assert exc.value.status_code == 403

    fake_db.tables["profiles"] = [
        {"id": "user-a", "email": "owner@x.test", "role": "owner", "establishment_name": None}
    ]
    owner = asyncio.run(deps_module.require_role(["owner"])(Req()))
    assert owner["role"] == "owner" and owner["auth_method"] == "api_token"

    # Profiles lookup raising -> safe fallback
    class BrokenProfileDB(FakeDB):
        def table(self, name):
            if name == "profiles":
                raise RuntimeError("db down")
            return super().table(name)

    bdb = BrokenProfileDB()
    bdb.tables = copy.deepcopy(fake_db.tables)
    monkeypatch.setattr(deps_module, "get_db", lambda: bdb)
    fallback = asyncio.run(deps_module.get_current_user(f"Bearer {token}"))
    assert fallback["role"] == "editor"
    assert fallback["email"] == ""
    assert fallback["establishment_name"] is None


def test_probe_token_management_vs_other_endpoints_with_token_auth(monkeypatch, fake_db):
    token = "gpp_endpointscope1234567890"
    fake_db.tables["api_tokens"] = [_tok_row(token, row_id="tok-self")]
    fake_db.tables["profiles"] = [dict(PROFILE)]
    _wire_auth(monkeypatch, fake_db)
    client = TestClient(app)
    h = {"Authorization": f"Bearer {token}"}

    # Management endpoints forbidden
    assert client.get("/api/api-tokens", headers=h).status_code == 403
    assert client.post("/api/api-tokens", json={"name": "x"}, headers=h).status_code == 403
    assert client.delete("/api/api-tokens/tok-self", headers=h).status_code == 403
    # Token can still use webhooks endpoints (create/list) and normal endpoints
    created = client.post(
        "/api/webhooks",
        json={"name": "W", "url": "https://example.com/h", "events": ["evaluation.created"]},
        headers=h,
    )
    assert created.status_code == 200
    assert created.json()["owner_id"] == "user-a"
    assert client.get("/api/webhooks", headers=h).status_code == 200
    assert client.get("/api/evaluations", headers=h).status_code == 200
    # Token auth creates rows owned by owner_id
    ev = client.post(
        "/api/evaluations",
        json={"general_pct": 50, "pa_pct": 50, "po_pct": 50, "establishment_name": "S"},
        headers=h,
    )
    assert ev.status_code == 200 and ev.json()["owner_id"] == "user-a"


def test_probe_jwt_dict_exact_with_profile_roles(monkeypatch, fake_db):
    fake_user = SimpleNamespace(id="uid-1", email="jwt@x.test", user_metadata={"role": "owner"})
    fake_auth = SimpleNamespace(
        auth=SimpleNamespace(set_session=lambda **kw: SimpleNamespace(user=fake_user))
    )
    monkeypatch.setattr(deps_module, "get_supabase_client", lambda: fake_auth)
    monkeypatch.setattr(deps_module, "get_db", lambda: fake_db)
    fake_db.tables["profiles"] = [
        {"id": "uid-1", "email": "profile@x.test", "role": "admin", "establishment_name": "E"}
    ]
    user = asyncio.run(deps_module.get_current_user("Bearer header.payload.sig"))
    assert user == {
        "id": "uid-1",
        "email": "profile@x.test",
        "role": "admin",
        "establishment_name": "E",
    }
    assert set(user) == {"id", "email", "role", "establishment_name"}


def test_probe_token_create_delete_no_secret_leak_validation(api_client, fake_db):
    assert api_client.post("/api/api-tokens", json={"name": None}).status_code == 422
    assert api_client.post("/api/api-tokens", json={"name": "  "}).status_code == 422
    assert api_client.post("/api/api-tokens", json={}).status_code == 422
    r1 = api_client.post("/api/api-tokens", json={"name": "Uno"})
    r2 = api_client.post("/api/api-tokens", json={"name": "Dos"})
    assert r1.status_code == r2.status_code == 200
    b1, b2 = r1.json(), r2.json()
    assert b1["token"] != b2["token"]
    for b in (b1, b2):
        assert b["token"].startswith("gpp_")
        assert b["token_prefix"] == b["token"][:12]
        assert "token_hash" not in b
        assert "is_active" in b and b["is_active"] is True
    # stored hashes unique & never plaintext
    stored = fake_db.tables["api_tokens"]
    assert len({row["token_hash"] for row in stored}) == 2
    assert all("token" not in row for row in stored)
    # list hides token/hash; delete hides token/hash
    listed = api_client.get("/api/api-tokens").json()
    for row in listed:
        assert "token" not in row and "token_hash" not in row
    rev = api_client.delete(f"/api/api-tokens/{b1['id']}").json()
    assert "token" not in rev and "token_hash" not in rev
    assert rev["is_active"] is False and rev["revoked_at"]
    # second delete same revoked_at
    rev2 = api_client.delete(f"/api/api-tokens/{b1['id']}").json()
    assert rev2["revoked_at"] == rev["revoked_at"]
    # foreign delete 404, no mutation
    assert api_client.delete("/api/api-tokens/missing").status_code == 404


def test_probe_webhook_validation_boundaries(api_client, fake_db):
    good = {"name": "W", "url": "https://example.com/h", "events": ["evaluation.created"]}
    # URL boundaries
    for url in ("http://", "https:///p", "//example.com/h", "ftp://example.com", "mailto:a@b.c", "", "notaurl"):
        r = api_client.post("/api/webhooks", json={**good, "url": url})
        assert r.status_code == 422, url
    # Plain HTTP and private/internal destinations are rejected (SSRF hardening).
    for url in (
        "HTTP://EXAMPLE.COM/h",
        "https://localhost/h",
        "https://127.0.0.1/h",
        "https://10.0.0.8/h",
        "https://169.254.169.254/latest",
        "https://metadata.google.internal/h",
        "https://user:pass@example.com/h",
    ):
        assert api_client.post("/api/webhooks", json={**good, "url": url}).status_code == 422, url
    # HTTPS uppercase scheme/host accepted and normalized by validator
    r = api_client.post("/api/webhooks", json={**good, "url": "HTTPS://EXAMPLE.COM/h", "active": False, "secret": "evil"})
    assert r.status_code == 200
    body = r.json()
    assert body["active"] is False
    assert body["secret"].startswith("whsec_") and body["secret"] != "evil"
    # events ordering/dedupe all six
    all6 = list(webhooks_module.SUPPORTED_EVENTS)
    r = api_client.post("/api/webhooks", json={**good, "name": "All", "events": all6 + all6[::-1]})
    assert r.status_code == 200
    assert r.json()["events"] == all6
    # invalid events shapes
    for ev in ([], None, "evaluation.created", ["evaluation.created", None], ["evaluation.created", 1], ["Evaluation.created"]):
        r = api_client.post("/api/webhooks", json={**good, "events": ev})
        assert r.status_code == 422, ev
    # missing fields
    for key in ("name", "url", "events"):
        payload = {k: v for k, v in good.items() if k != key}
        assert api_client.post("/api/webhooks", json=payload).status_code == 422, key
    assert api_client.post("/api/webhooks", json={**good, "name": "  "}).status_code == 422
    # update secret ignored, null rejected, blank rejected
    wh = fake_db.tables["webhooks"][0]
    secret_before = wh["secret"]
    upd = api_client.put(f"/api/webhooks/{wh['id']}", json={"secret": "hacked", "name": "Renamed"})
    assert upd.status_code == 200 and upd.json()["secret"] == secret_before
    for bad in ({"name": None}, {"url": None}, {"events": None}, {"active": None},
                {"name": "  "}, {"name": ""}, {"url": "ftp://x"}, {"events": []},
                {"active": "maybe"}, {"events": ["nope"]}):
        assert api_client.put(f"/api/webhooks/{wh['id']}", json=bad).status_code == 422, bad
    # unknown field/null on PUT ignored by backend (advisory parity note)
    assert api_client.put(f"/api/webhooks/{wh['id']}", json={"unknown_field": None}).status_code == 200
    # PUT empty body leaves row unchanged except no updated_at bump
    before = copy.deepcopy(next(x for x in fake_db.tables["webhooks"] if x["id"] == wh["id"]))
    assert api_client.put(f"/api/webhooks/{wh['id']}", json={}).status_code == 200
    after = next(x for x in fake_db.tables["webhooks"] if x["id"] == wh["id"])
    assert after["updated_at"] == before["updated_at"]


def test_probe_webhook_ownership_counts_cascade_test(api_client, fake_db, monkeypatch):
    fake_db.tables["webhooks"] = [
        {"id": "h-own", "owner_id": "user-a", "name": "own", "url": "https://a.test", "secret": "s1",
         "events": ["evaluation.created"], "active": False, "created_at": "2026-01-01", "updated_at": "2026-01-01"},
        {"id": "h-foreign", "owner_id": "user-b", "name": "for", "url": "https://b.test", "secret": "s2",
         "events": ["evaluation.created"], "active": True, "created_at": "2026-01-01", "updated_at": "2026-01-01"},
    ]
    fake_db.tables["webhook_deliveries"] = [
        {"id": "d1", "owner_id": "user-a", "webhook_id": "h-own", "event": "e1", "payload": {},
         "status_code": 200, "success": True, "error": None, "created_at": "2026-01-02"},
        {"id": "d-for-owner", "owner_id": "user-b", "webhook_id": "h-own", "event": "e2", "payload": {},
         "status_code": 200, "success": True, "error": None, "created_at": "2026-01-03"},
        {"id": "d-other-hook", "owner_id": "user-a", "webhook_id": "h-foreign", "event": "e3", "payload": {},
         "status_code": 500, "success": False, "error": "HTTP 500", "created_at": "2026-01-04"},
    ]
    # Count excludes foreign-owner deliveries; scoped per hook
    assert api_client.get("/api/webhooks/h-own").json()["deliveries_count"] == 1
    assert api_client.get("/api/webhooks").json()[0]["deliveries_count"] == 1
    # Foreign operations 404 and no mutation
    for call in (
        lambda: api_client.get("/api/webhooks/h-foreign"),
        lambda: api_client.put("/api/webhooks/h-foreign", json={"name": "x"}),
        lambda: api_client.post("/api/webhooks/h-foreign/test"),
        lambda: api_client.get("/api/webhooks/h-foreign/deliveries"),
        lambda: api_client.delete("/api/webhooks/h-foreign"),
    ):
        assert call().status_code == 404
    assert any(w["id"] == "h-foreign" for w in fake_db.tables["webhooks"])
    # Test works on inactive, logs delivery, returns shape
    captured = {}

    def fake_deliver(url, secret, event, payload, timeout=3.0):
        captured.update(url=url, secret=secret, event=event, payload=payload, timeout=timeout)
        return (200, True, None)

    monkeypatch.setattr(webhooks_api_module, "deliver_webhook", fake_deliver)
    t = api_client.post("/api/webhooks/h-own/test")
    assert t.status_code == 200
    body = t.json()
    for k in ("id", "owner_id", "webhook_id", "event", "payload", "status_code", "success", "error", "created_at"):
        assert k in body
    assert captured["event"] == "webhook.test"
    assert captured["payload"] == {"message": "Prueba de webhook GPP", "webhook_id": "h-own"}
    assert captured["timeout"] == 3.0
    # deliveries list: own only, desc, excludes foreign-owner row on same hook
    listed = api_client.get("/api/webhooks/h-own/deliveries").json()
    assert [d["id"] for d in listed] != []
    assert all(d["owner_id"] == "user-a" and d["webhook_id"] == "h-own" for d in listed)
    times = [d["created_at"] for d in listed]
    assert times == sorted(times, reverse=True)
    # Delete own webhook removes own deliveries and leaves foreign rows
    assert api_client.delete("/api/webhooks/h-own").status_code == 200
    assert not any(w["id"] == "h-own" for w in fake_db.tables["webhooks"])
    remaining = {d["id"] for d in fake_db.tables["webhook_deliveries"]}
    assert "d1" not in remaining
    assert "d-for-owner" in remaining and "d-other-hook" in remaining


def test_probe_deliver_webhook_signature_headers_statuses_errors(monkeypatch):
    captured = {}

    def fake_urlopen(request, timeout=None):
        captured["req"] = request
        captured["timeout"] = timeout
        return Resp(200)

    monkeypatch.setattr(webhooks_module.urllib.request, "urlopen", fake_urlopen)
    res = webhooks_module.deliver_webhook(
        "https://example.com/hook", "whsec_abc", "document.approved", {"x": "ñ", "n": 1}
    )
    assert res == (200, True, None)
    assert captured["timeout"] == 3.0
    req = captured["req"]
    assert req.get_method() == "POST"
    raw = req.data
    assert raw == json.dumps(
        {"id": json.loads(raw)["id"], "event": "document.approved", "created_at": json.loads(raw)["created_at"], "data": {"x": "ñ", "n": 1}},
        separators=(",", ":"), ensure_ascii=False,
    ).encode("utf-8")
    body = json.loads(raw)
    assert body["id"] and len(body["id"]) == 32
    datetime.fromisoformat(body["created_at"])
    sig = hmac.new(b"whsec_abc", raw, hashlib.sha256).hexdigest()
    assert req.get_header("Content-type") == "application/json"
    assert req.get_header("X-gpp-event") == "document.approved"
    assert req.get_header("X-gpp-signature") == f"sha256={sig}"

    # Status boundaries
    for status, expect in ((200, True), (201, True), (299, True), (199, False), (300, False), (500, False), (302, False)):
        monkeypatch.setattr(webhooks_module.urllib.request, "urlopen", lambda request, timeout=None, s=status: Resp(s))
        code, ok, err = webhooks_module.deliver_webhook("https://example.com", "s", "e", {})
        assert (code, ok) == (status, expect), status
        assert (err is None) == expect
    # Response with status None, getcode fallback
    seen = {}
    def resp_factory(r):
        seen["r"] = r
        return r
    monkeypatch.setattr(webhooks_module.urllib.request, "urlopen", lambda request, timeout=None: resp_factory(Resp(None, getcode=201)))
    assert webhooks_module.deliver_webhook("https://example.com", "s", "e", {}) == (201, True, None)
    assert seen["r"].closed is True
    monkeypatch.setattr(webhooks_module.urllib.request, "urlopen", lambda request, timeout=None: Resp(None, getcode=None))
    assert webhooks_module.deliver_webhook("https://example.com", "s", "e", {}) == (None, False, "HTTP None")
    # HTTPError
    def http_err(request, timeout=None):
        raise urllib.error.HTTPError("https://example.com", 401, "Unauthorized", {}, None)
    monkeypatch.setattr(webhooks_module.urllib.request, "urlopen", http_err)
    assert webhooks_module.deliver_webhook("https://example.com", "s", "e", {}) == (401, False, "HTTP 401")
    # URLError / TimeoutError / secret-bearing exception sanitized
    for exc_type in (urllib.error.URLError, TimeoutError):
        def raise_exc(request, timeout=None, et=exc_type):
            raise et("whsec_SECRET should not leak")
        monkeypatch.setattr(webhooks_module.urllib.request, "urlopen", raise_exc)
        code, ok, err = webhooks_module.deliver_webhook("https://example.com", "whsec_SECRET", "e", {})
        assert code is None and ok is False
        assert err == exc_type.__name__
        assert "SECRET" not in err
    # Unserializable payload must not raise
    def no_call(request, timeout=None):
        raise AssertionError("should not be called")
    monkeypatch.setattr(webhooks_module.urllib.request, "urlopen", no_call)
    code, ok, err = webhooks_module.deliver_webhook("https://example.com", "s", "e", {"bad": object()})
    assert code is None and ok is False and err == "TypeError"


def test_probe_dispatch_event_edges(monkeypatch):
    db = FakeDB()
    db.tables["webhooks"] = [
        {"id": "ok1", "owner_id": "u", "url": "https://a", "secret": "s", "events": ["e1"], "active": True},
        {"id": "ok2", "owner_id": "u", "url": "https://b", "secret": "s", "events": ["e1", "e2"], "active": True},
        {"id": "str-events", "owner_id": "u", "url": "https://c", "secret": "s", "events": "e1", "active": True},
        {"id": "null-events", "owner_id": "u", "url": "https://d", "secret": "s", "events": None, "active": True},
        {"id": "inactive", "owner_id": "u", "url": "https://e", "secret": "s", "events": ["e1"], "active": False},
        {"id": "other-owner", "owner_id": "v", "url": "https://f", "secret": "s", "events": ["e1"], "active": True},
    ]
    calls = []

    def fake_deliver(url, secret, event, payload, timeout=3.0):
        calls.append(url)
        return (200, True, None)

    monkeypatch.setattr(webhooks_module, "deliver_webhook", fake_deliver)
    rows = webhooks_module.dispatch_event(db, "u", "e1", {"k": 1})
    assert calls == ["https://a", "https://b"]
    assert [r["webhook_id"] for r in rows] == ["ok1", "ok2"]
    assert all(r["owner_id"] == "u" and r["event"] == "e1" and r["payload"] == {"k": 1} for r in rows)

    # Insert failure for first webhook still processes second and never raises
    db2 = FakeDB()
    db2.tables["webhooks"] = copy.deepcopy(db.tables["webhooks"][:2])

    insert_state = {"n": 0}

    class FailFirstInsert(FakeDB):
        def table(self, name):
            q = super().table(name)
            if name == "webhook_deliveries":
                orig_exec = q.execute
                def execute():
                    if q.action == "insert":
                        insert_state["n"] += 1
                        if insert_state["n"] == 1:
                            raise RuntimeError("insert fail")
                    return orig_exec()
                q.execute = execute
            return q

    calls.clear()
    fdb = FailFirstInsert()
    fdb.tables = copy.deepcopy(db2.tables)
    rows = webhooks_module.dispatch_event(fdb, "u", "e1", {"k": 2})
    assert calls == ["https://a", "https://b"]
    assert len(fdb.tables.get("webhook_deliveries", [])) == 1
    assert len(rows) == 1

    # deliver raises -> isolated, next continues
    db3 = FakeDB(); db3.tables["webhooks"] = copy.deepcopy(db.tables[:2]) if False else copy.deepcopy(db.tables["webhooks"][:2])
    def boom(url, secret, event, payload, timeout=3.0):
        if url == "https://a":
            raise RuntimeError("boom")
        return (200, True, None)
    monkeypatch.setattr(webhooks_module, "deliver_webhook", boom)
    rows = webhooks_module.dispatch_event(db3, "u", "e1", {})
    assert len(rows) == 1 and rows[0]["webhook_id"] == "ok2"

    # Missing webhook_deliveries table: deliver still called, insert fails silently
    class NoDeliveriesTable(FakeDB):
        def table(self, name):
            if name == "webhook_deliveries":
                raise RuntimeError("no table")
            return super().table(name)
    ndb = NoDeliveriesTable(); ndb.tables["webhooks"] = copy.deepcopy(db.tables["webhooks"][:1])
    calls.clear()
    monkeypatch.setattr(webhooks_module, "deliver_webhook", fake_deliver)
    assert webhooks_module.dispatch_event(ndb, "u", "e1", {}) == []
    assert calls == ["https://a"]
    # select failing returns []
    class BrokenWebhookTable(FakeDB):
        def table(self, name):
            raise RuntimeError("no table")
    assert webhooks_module.dispatch_event(BrokenWebhookTable(), "u", "e1", {}) == []


def test_probe_dispatch_integrations_end_to_end_with_logging(api_client, seed_db, monkeypatch):
    db = seed_db
    db.tables["webhooks"] = [
        {"id": "hook-all", "owner_id": "user-a", "name": "all", "url": "https://hook.test/all",
         "secret": "whsec_secret", "events": list(webhooks_module.SUPPORTED_EVENTS), "active": True,
         "created_at": "2026-01-01", "updated_at": "2026-01-01"},
        {"id": "hook-inactive", "owner_id": "user-a", "name": "off", "url": "https://hook.test/off",
         "secret": "whsec_secret2", "events": list(webhooks_module.SUPPORTED_EVENTS), "active": False,
         "created_at": "2026-01-01", "updated_at": "2026-01-01"},
    ]
    sent = []
    monkeypatch.setattr(
        webhooks_module.urllib.request, "urlopen",
        lambda request, timeout=None: (sent.append(request), Resp(200))[1],
    )
    # evaluation create
    ev = api_client.post("/api/evaluations", json={"general_pct": 80, "pa_pct": 78, "po_pct": 76, "establishment_name": "Sede"})
    assert ev.status_code == 200
    # action plan create (action fallback) + update
    ap = api_client.post("/api/action-plans", json={"evaluation_id": "ev-own", "action": "Hacer"})
    assert ap.status_code == 200
    assert api_client.put("/api/action-plans/ap-own", json={"status": "en_progreso", "progress": 50}).status_code == 200
    # nonconformity create + update
    nc = api_client.post("/api/nonconformities", json={"title": "NC", "severity": "alta", "source": "auditoria"})
    assert nc.status_code == 200
    assert api_client.put(f"/api/nonconformities/{nc.json()['id']}", json={"status": "cerrada"}).status_code == 200
    # document create vigente + draft update to vigente
    doc_v = api_client.post("/api/documents", json={"code": "D1", "title": "Doc", "version": "1.0", "status": "vigente"})
    assert doc_v.status_code == 200
    doc_d = api_client.post("/api/documents", json={"code": "D2", "title": "Doc2", "version": "1.0", "status": "borrador"})
    assert doc_d.status_code == 200
    assert api_client.put(f"/api/documents/{doc_d.json()['id']}", json={"status": "vigente"}).status_code == 200

    deliveries = [d for d in db.tables["webhook_deliveries"] if d["webhook_id"] == "hook-all"]
    assert [d["event"] for d in deliveries] == [
        "evaluation.created",
        "action_plan.created",
        "action_plan.updated",
        "nonconformity.created",
        "nonconformity.updated",
        "document.approved",
        "document.approved",
    ]
    assert all(d["owner_id"] == "user-a" and d["success"] is True and d["status_code"] == 200 for d in deliveries)
    assert all(d["webhook_id"] != "hook-inactive" for d in db.tables["webhook_deliveries"])
    assert len(sent) == 7
    # payload keys over the wire
    payloads = [json.loads(req.data)["data"] for req in sent]
    assert payloads[0] == {
        "evaluation_id": ev.json()["id"], "general_pct": 80, "pa_pct": 78, "po_pct": 76,
        "site_id": None, "public_link_id": None,
    }
    assert payloads[1] == {
        "action_plan_id": ap.json()["id"], "evaluation_id": "ev-own", "status": "pendiente",
        "progress": None, "title": "Hacer",
    }
    assert "closed_at" in payloads[4] and payloads[4]["closed_at"] is not None
    assert payloads[5]["document_id"] == doc_v.json()["id"] and payloads[6]["document_id"] == doc_d.json()["id"]


def test_probe_mutation_resilience_when_delivery_network_fails(api_client, seed_db, monkeypatch):
    db = seed_db
    db.tables["webhooks"] = [
        {"id": "hook", "owner_id": "user-a", "name": "h", "url": "https://hook.test/x",
         "secret": "s", "events": list(webhooks_module.SUPPORTED_EVENTS), "active": True}
    ]
    def fail(request, timeout=None):
        raise urllib.error.URLError("network down")
    monkeypatch.setattr(webhooks_module.urllib.request, "urlopen", fail)
    r = api_client.post("/api/evaluations", json={"general_pct": 10, "pa_pct": 10, "po_pct": 10, "establishment_name": "X"})
    assert r.status_code == 200
    rows = db.tables.get("webhook_deliveries", [])
    assert len(rows) == 1
    assert rows[0]["success"] is False and rows[0]["status_code"] is None and rows[0]["error"] == "URLError"
    assert "network down" not in rows[0]["error"]
