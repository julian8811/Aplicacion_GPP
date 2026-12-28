"""Defensive hardening tests (mocked storage/webhooks, no external network)."""
import asyncio
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

import app.api.uploads as uploads_module
import app.public_limits as limits_module
import app.webhooks as webhooks_module
from app.api.invitations import InvitationCreate
from app.api.links import LinkCreate, PublicSubmit
from app.api.matrices import MATRIZ_PA, MATRIZ_PO
from main import app
from test_ownership import api_client, fake_db, OWNER  # noqa: F401


class SignedBucket:
    def __init__(self, signed=None, upload_error=None, sign_error=None, has_sign=True):
        if has_sign:
            self.create_signed_url = self._sign
        self.signed = signed if signed is not None else {
            "signedURL": "https://signed.example/object?token=abc"
        }
        self.upload_error = upload_error
        self.sign_error = sign_error
        self.uploads = []
        self.signs = []

    def upload(self, path, content, file_options=None):
        self.uploads.append((path, content, file_options))
        if self.upload_error:
            raise self.upload_error
        return {"path": path}

    def _sign(self, path, expires_in, options=None):
        self.signs.append((path, expires_in))
        if self.sign_error:
            raise self.sign_error
        return self.signed

    def get_public_url(self, path):  # pragma: no cover - must never be called
        raise AssertionError("get_public_url must not be used")


class StorageStub:
    def __init__(self, bucket):
        self.bucket = bucket
        self.from_calls = []

    def from_(self, name):
        self.from_calls.append(name)
        return self.bucket


def _patch_storage(monkeypatch, bucket=None, bucket_name="gpp-files", ttl=300, db_error=None):
    bucket = bucket or SignedBucket()
    storage = StorageStub(bucket)
    if db_error:
        monkeypatch.setattr(
            uploads_module,
            "get_db",
            lambda: (_ for _ in ()).throw(db_error),
        )
    else:
        monkeypatch.setattr(
            uploads_module, "get_db", lambda: SimpleNamespace(storage=storage)
        )
    monkeypatch.setattr(
        uploads_module,
        "get_settings",
        lambda: SimpleNamespace(
            supabase_storage_bucket=bucket_name, upload_signed_url_ttl=ttl
        ),
    )
    return storage, bucket


def test_upload_is_private_signed_and_never_uses_public_url(api_client, fake_db, monkeypatch):
    storage, bucket = _patch_storage(monkeypatch, ttl=120)
    response = api_client.post(
        "/api/uploads", files={"file": ("evidencia.pdf", b"%PDF-1.4", "application/pdf")}
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["url"] == "https://signed.example/object?token=abc"
    assert body["expires_in"] == 120
    assert bucket.signs and bucket.signs[0][0] == body["path"]
    assert bucket.signs[0][1] == 120
    assert storage.from_calls == ["gpp-files"]


def test_upload_signed_ttl_is_clamped(api_client, fake_db, monkeypatch):
    _, bucket = _patch_storage(monkeypatch, ttl=99999)
    response = api_client.post(
        "/api/uploads", files={"file": ("a.pdf", b"x", "application/pdf")}
    )
    assert response.status_code == 200
    assert response.json()["expires_in"] == 3600
    assert bucket.signs[0][1] == 3600


def test_signed_url_endpoint_owned_temporary_access(api_client, fake_db, monkeypatch):
    storage, bucket = _patch_storage(monkeypatch, ttl=90)
    path = f"{OWNER['id']}/evidencias/{'a' * 32}.pdf"
    response = api_client.get("/api/uploads/signed-url", params={"path": path})
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["path"] == path
    assert body["url"] == "https://signed.example/object?token=abc"
    assert body["bucket"] == "gpp-files"
    assert body["expires_in"] == 90
    assert bucket.signs == [(path, 90)]
    assert bucket.uploads == []


def test_signed_url_endpoint_rejects_foreign_malformed_and_traversal(api_client, fake_db, monkeypatch):
    storage, bucket = _patch_storage(monkeypatch)
    bad_paths = [
        f"user-b/evidencias/{'a' * 32}.pdf",
        f"{OWNER['id']}/../{'a' * 32}.pdf",
        f"/{OWNER['id']}/evidencias/{'a' * 32}.pdf",
        f"{OWNER['id']}/Evidencias/{'a' * 32}.pdf",
        f"{OWNER['id']}/evidencias/not-a-uuid.pdf",
        f"{OWNER['id']}/evidencias/{'a' * 32}.exe",
        f"{OWNER['id']}/evidencias/extra/{'a' * 32}.pdf",
        "",
    ]
    for path in bad_paths:
        response = api_client.get("/api/uploads/signed-url", params={"path": path})
        assert response.status_code == 404, (path, response.status_code)
        assert response.json()["detail"] == "File not found"
    assert storage.from_calls == []
    assert bucket.signs == []


def test_upload_path_can_be_renewed_via_signed_url_endpoint(api_client, fake_db, monkeypatch):
    _, bucket = _patch_storage(monkeypatch, ttl=120)
    uploaded = api_client.post(
        "/api/uploads", files={"file": ("evidencia.pdf", b"%PDF-1.4", "application/pdf")}
    )
    assert uploaded.status_code == 200
    path = uploaded.json()["path"]
    bucket.signed = {"signedURL": "https://signed.example/fresh?token=new"}
    renewed = api_client.get("/api/uploads/signed-url", params={"path": path})
    assert renewed.status_code == 200
    assert renewed.json()["url"] == "https://signed.example/fresh?token=new"
    assert renewed.json()["expires_in"] == 120


def test_signed_url_endpoint_requires_auth():
    client = TestClient(app)
    path = f"{OWNER['id']}/general/{'b' * 32}.txt"
    assert client.get("/api/uploads/signed-url", params={"path": path}).status_code == 401


def test_signed_url_endpoint_failure_is_sanitized(api_client, fake_db, monkeypatch):
    secret = "SUPABASE_SERVICE_KEY=leak-me"
    path = f"{OWNER['id']}/general/{'c' * 32}.txt"

    bucket = SignedBucket(sign_error=RuntimeError(secret))
    _patch_storage(monkeypatch, bucket=bucket)
    response = api_client.get("/api/uploads/signed-url", params={"path": path})
    assert response.status_code == 503
    assert response.json() == {"detail": "Storage unavailable"}
    assert secret not in response.text

    bucket = SignedBucket(has_sign=False)
    _patch_storage(monkeypatch, bucket=bucket)
    assert api_client.get("/api/uploads/signed-url", params={"path": path}).status_code == 503


def test_upload_reads_at_most_max_plus_one(monkeypatch):
    calls = []

    class FakeUpload:
        filename = "big.pdf"

        async def read(self, size=-1):
            calls.append(size)
            return b"x" * (uploads_module.MAX_FILE_SIZE + 1)

    class FakeRequest:
        async def form(self):
            return {"file": FakeUpload(), "folder": "general"}

    with pytest.raises(Exception) as exc_info:
        asyncio.run(uploads_module.upload_file(FakeRequest(), dict(OWNER)))
    assert getattr(exc_info.value, "status_code", None) == 413
    assert calls == [uploads_module.MAX_FILE_SIZE + 1]


def test_webhook_url_validation_blocks_ssrf_targets():
    valid = [
        "https://example.com/hook",
        "HTTPS://EXAMPLE.COM/hook",
        "https://hooks.example.com:8443/path?x=1",
    ]
    for url in valid:
        assert webhooks_module.validate_webhook_url(url) == url

    invalid = [
        "http://example.com/hook",
        "http://localhost:9000/hook",
        "https://localhost/hook",
        "https://localhost./hook",
        "https://service.local/hook",
        "https://api.internal/hook",
        "https://metadata.google.internal/computeMetadata",
        "https://127.0.0.1/hook",
        "https://[::1]/hook",
        "https://10.0.0.1/hook",
        "https://192.168.1.10/hook",
        "https://169.254.169.254/latest/meta-data",
        "https://0.0.0.0/hook",
        "https://user:pass@example.com/hook",
        "https://example.com/hook ",
        " https://example.com/hook",
        "https://example.com/ho ok",
        "https://example.com:99999/hook",
        "https://example.com/" + "a" * 2048,
        "",
        None,
    ]
    for url in invalid:
        with pytest.raises(ValueError):
            webhooks_module.validate_webhook_url(url)


def test_deliver_webhook_rejects_invalid_url_without_network(monkeypatch):
    def fail(*args, **kwargs):
        raise AssertionError("network must not be called")

    monkeypatch.setattr(webhooks_module.urllib.request, "urlopen", fail)
    assert webhooks_module.deliver_webhook(
        "https://127.0.0.1/hook", "s", "e", {}
    ) == (None, False, "Invalid URL")
    assert webhooks_module.deliver_webhook(
        "http://example.com/hook", "s", "e", {}
    ) == (None, False, "Invalid URL")


def test_public_models_enforce_length_limits():
    scores = {aspect: 3 for aspect in list(MATRIZ_PA.keys()) + list(MATRIZ_PO.keys())}
    assert PublicSubmit(scores=scores, respondent_name="x" * 120).respondent_name
    with pytest.raises(ValidationError):
        PublicSubmit(scores=scores, respondent_name="x" * 121)
    with pytest.raises(ValidationError):
        LinkCreate(label="x" * 201)
    with pytest.raises(ValidationError):
        InvitationCreate(email="a" * 250 + "@x.co")


def test_rate_limiter_sliding_window(monkeypatch):
    now = {"value": 100.0}
    limiter = limits_module.SlidingWindowRateLimiter(
        max_requests=2, window_seconds=10, clock=lambda: now["value"]
    )
    assert limiter.allow("k") is True
    assert limiter.allow("k") is True
    assert limiter.allow("k") is False
    now["value"] += 10.1
    assert limiter.allow("k") is True


def test_public_link_endpoint_rate_limited(api_client, fake_db, monkeypatch):
    fake_db.tables["public_links"] = [
        {
            "id": "pl-rate",
            "owner_id": OWNER["id"],
            "token": "tok-rate",
            "label": "Rate Test",
            "site_id": None,
            "status": "activa",
            "expires_at": None,
        }
    ]
    limiter = limits_module.SlidingWindowRateLimiter(max_requests=2, window_seconds=60)
    monkeypatch.setattr(limits_module, "public_links_limiter", limiter)
    try:
        assert api_client.get("/api/public/links/tok-rate").status_code == 200
        assert api_client.get("/api/public/links/tok-rate").status_code == 200
        blocked = api_client.get("/api/public/links/tok-rate")
        assert blocked.status_code == 429
        assert blocked.json()["detail"] == "Too many requests"
        assert "Retry-After" in blocked.headers
    finally:
        limiter.reset()


def test_public_invitation_endpoint_rate_limited(api_client, fake_db, monkeypatch):
    fake_db.tables["invitations"] = [
        {
            "id": "inv-rate",
            "owner_id": OWNER["id"],
            "email": "invite@example.com",
            "role": "editor",
            "token": "inv-rate-token",
            "status": "pendiente",
            "expires_at": None,
        }
    ]
    limiter = limits_module.SlidingWindowRateLimiter(max_requests=1, window_seconds=60)
    monkeypatch.setattr(limits_module, "public_invitations_limiter", limiter)
    try:
        assert api_client.get("/api/invitations/token/inv-rate-token").status_code == 200
        assert api_client.get("/api/invitations/token/inv-rate-token").status_code == 429
    finally:
        limiter.reset()


def test_public_body_limit_middleware_returns_413():
    client = TestClient(app)
    oversized = b'{"x":"' + b"a" * (limits_module.PUBLIC_MAX_BODY_BYTES + 100) + b'"}'
    response = client.post(
        "/api/public/links/any-token/submit",
        content=oversized,
        headers={"Content-Type": "application/json"},
    )
    assert response.status_code == 413
    assert response.json() == {"detail": "Request body too large"}
    small = client.post(
        "/api/public/links/any-token/submit",
        content=b"{}",
        headers={"Content-Type": "application/json"},
    )
    assert small.status_code != 413


def test_schedules_and_templates_owner_scoped_under_service_role(api_client, fake_db):
    fake_db.tables["evaluation_schedules"] = [
        {
            "id": "sched-foreign-def",
            "name": "Ajena",
            "frequency": "monthly",
            "next_due": "2026-06-01T00:00:00+00:00",
            "reminder_days_before": 7,
            "active": True,
            "created_by": "user-b",
        }
    ]
    fake_db.tables["evaluation_templates"] = [
        {
            "id": "tpl-foreign-def",
            "name": "Ajena",
            "created_by": "user-b",
            "is_public": False,
        }
    ]
    assert api_client.get("/api/schedules/sched-foreign-def").status_code == 404
    assert api_client.put(
        "/api/schedules/sched-foreign-def", json={"name": "hack"}
    ).status_code == 404
    assert api_client.delete("/api/schedules/sched-foreign-def").status_code == 404
    assert api_client.post("/api/schedules/sched-foreign-def/trigger").status_code == 404
    assert api_client.put(
        "/api/templates/tpl-foreign-def", json={"name": "hack"}
    ).status_code == 404
    assert api_client.delete("/api/templates/tpl-foreign-def").status_code == 404
    assert fake_db.tables["evaluation_schedules"][0]["name"] == "Ajena"
    assert fake_db.tables["evaluation_templates"][0]["name"] == "Ajena"
