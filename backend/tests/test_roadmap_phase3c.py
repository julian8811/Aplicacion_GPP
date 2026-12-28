"""Tests for roadmap phase 3C: uploads and optional LLM assistant provider.

All storage and HTTP layers are faked; no network or real Supabase storage.
"""
import json
import urllib.error
from datetime import date, timedelta
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.recomendaciones import MATRIZ_RECOMENDACIONES

import app.api.assistant as assistant_api_module
import app.api.uploads as uploads_module
import app.core.dependencies as deps_module
import app.llm as llm_module
from main import app
from test_ownership import api_client, fake_db, OWNER  # noqa: F401
from test_roadmap_phase3 import _main_evaluation, _summary_seed


# ---------------------------------------------------------------------------
# Config defaults
# ---------------------------------------------------------------------------


def test_config_phase3c_defaults(monkeypatch):
    for var in (
        "SUPABASE_STORAGE_BUCKET",
        "LLM_API_KEY",
        "LLM_BASE_URL",
        "LLM_MODEL",
        "LLM_TIMEOUT_SECONDS",
    ):
        monkeypatch.delenv(var, raising=False)

    settings = Settings(_env_file=None)
    assert settings.supabase_storage_bucket == "gpp-files"
    assert settings.llm_api_key == ""
    assert settings.llm_base_url == "https://api.openai.com/v1"
    assert settings.llm_model == "gpt-4o-mini"
    assert settings.llm_timeout_seconds == 20.0


# ---------------------------------------------------------------------------
# S1 - Uploads endpoint
# ---------------------------------------------------------------------------

_DEFAULT_PUBLIC = object()


class FakeBucket:
    def __init__(
        self,
        bucket_name="gpp-files",
        signed_result=_DEFAULT_PUBLIC,
        upload_error=None,
        url_error=None,
    ):
        self.bucket_name = bucket_name
        self.signed_result = signed_result
        self.upload_error = upload_error
        self.url_error = url_error
        self.upload_calls = []
        self.url_calls = []
        self.ttl_calls = []

    def upload(self, path, content, file_options=None):
        self.upload_calls.append((path, content, file_options))
        if self.upload_error is not None:
            raise self.upload_error
        return {"path": path}

    def create_signed_url(self, path, expires_in):
        self.url_calls.append(path)
        self.ttl_calls.append(expires_in)
        if self.url_error is not None:
            raise self.url_error
        if self.signed_result is _DEFAULT_PUBLIC:
            return {
                "signedURL": f"https://signed.example/{self.bucket_name}/{path}?expires={expires_in}"
            }
        return self.signed_result

    def get_public_url(self, path):  # pragma: no cover - must never be called
        raise AssertionError("public bucket URLs must not be used")


class FakeStorage:
    def __init__(self, bucket):
        self.bucket = bucket
        self.from_calls = []

    def from_(self, name):
        self.from_calls.append(name)
        return self.bucket


class FakeStorageClient:
    def __init__(self, bucket=None):
        self.bucket = bucket or FakeBucket()
        self.storage = FakeStorage(self.bucket)


def _patch_storage(
    monkeypatch,
    bucket=None,
    settings_bucket="gpp-files",
    client_error=None,
):
    if bucket is None:
        bucket = FakeBucket(bucket_name=settings_bucket)
    client = FakeStorageClient(bucket)

    if client_error is not None:

        def fail_db():
            raise client_error

        monkeypatch.setattr(uploads_module, "get_db", fail_db)
    else:
        monkeypatch.setattr(uploads_module, "get_db", lambda: client)

    monkeypatch.setattr(
        uploads_module,
        "get_settings",
        lambda: SimpleNamespace(
            supabase_storage_bucket=settings_bucket, upload_signed_url_ttl=300
        ),
    )
    return client, bucket


def test_upload_success_path_owner_uuid_type_and_response(
    api_client, fake_db, monkeypatch
):
    client, bucket = _patch_storage(monkeypatch)
    content = b"%PDF-1.4 sample content"

    response = api_client.post(
        "/api/uploads",
        files={"file": ("report.PDF", content, "application/octet-stream")},
        data={"folder": "evidencias"},
    )

    assert response.status_code == 200
    body = response.json()
    assert set(body.keys()) == {
        "path",
        "url",
        "bucket",
        "filename",
        "content_type",
        "size",
        "expires_in",
    }
    assert client.storage.from_calls == ["gpp-files"]
    assert body["bucket"] == "gpp-files"
    assert body["filename"] == "report.PDF"
    assert body["content_type"] == "application/pdf"
    assert body["size"] == len(content)
    assert body["path"].startswith(f"{OWNER['id']}/evidencias/")
    assert body["path"].endswith(".pdf")
    tail = body["path"].rsplit("/", 1)[-1]
    uuid_hex = tail[: -len(".pdf")]
    assert len(uuid_hex) == 32
    assert all(ch in "0123456789abcdef" for ch in uuid_hex)
    assert "report" not in body["path"]
    assert body["url"] == f"https://signed.example/gpp-files/{body['path']}?expires=300"
    assert body["expires_in"] == 300

    assert len(bucket.upload_calls) == 1
    path, uploaded_content, options = bucket.upload_calls[0]
    assert path == body["path"]
    assert uploaded_content == content
    assert options == {"content-type": "application/pdf"}
    assert bucket.url_calls == [body["path"]]
    assert bucket.ttl_calls == [300]


def test_upload_default_folder_and_custom_settings_bucket(
    api_client, fake_db, monkeypatch
):
    client, bucket = _patch_storage(monkeypatch, settings_bucket="custom-bucket")

    response = api_client.post(
        "/api/uploads",
        files={"file": ("notes.TXT", b"hello", "text/plain")},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["bucket"] == "custom-bucket"
    assert body["path"].startswith(f"{OWNER['id']}/general/")
    assert body["path"].endswith(".txt")
    assert body["content_type"] == "text/plain"
    assert client.storage.from_calls == ["custom-bucket"]


def test_upload_extension_type_map_case_insensitive(api_client, fake_db, monkeypatch):
    _patch_storage(monkeypatch)
    expected = {
        "pdf": "application/pdf",
        "png": "image/png",
        "jpg": "image/jpeg",
        "jpeg": "image/jpeg",
        "webp": "image/webp",
        "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "xls": "application/vnd.ms-excel",
        "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "doc": "application/msword",
        "csv": "text/csv",
        "txt": "text/plain",
    }
    for ext, content_type in expected.items():
        response = api_client.post(
            "/api/uploads",
            files={"file": (f"file.{ext.upper()}", b"data", "application/x-unknown")},
        )
        assert response.status_code == 200, ext
        body = response.json()
        assert body["content_type"] == content_type, ext
        assert body["path"].endswith(f".{ext}"), ext


def test_upload_signed_url_dict_and_string(api_client, fake_db, monkeypatch):
    bucket = FakeBucket(signed_result={"signedURL": "https://sign.example/a.pdf"})
    _patch_storage(monkeypatch, bucket=bucket)
    first = api_client.post(
        "/api/uploads", files={"file": ("a.pdf", b"x", "application/pdf")}
    )
    assert first.status_code == 200
    assert first.json()["url"] == "https://sign.example/a.pdf"

    bucket.signed_result = {"signedUrl": "https://sign.example/b.pdf"}
    second = api_client.post(
        "/api/uploads", files={"file": ("b.pdf", b"x", "application/pdf")}
    )
    assert second.status_code == 200
    assert second.json()["url"] == "https://sign.example/b.pdf"

    bucket.signed_result = "https://sign.example/c.pdf"
    third = api_client.post(
        "/api/uploads", files={"file": ("c.pdf", b"x", "application/pdf")}
    )
    assert third.status_code == 200
    assert third.json()["url"] == "https://sign.example/c.pdf"


def test_upload_owner_path_uses_authenticated_user(api_client, fake_db, monkeypatch):
    _patch_storage(monkeypatch)
    from app.core.dependencies import get_current_user

    app.dependency_overrides[get_current_user] = lambda: {
        "id": "user-b",
        "email": "b@example.com",
        "role": "editor",
    }
    try:
        response = api_client.post(
            "/api/uploads",
            files={"file": ("doc.pdf", b"x", "application/pdf")},
        )
    finally:
        app.dependency_overrides[get_current_user] = lambda: dict(OWNER)
    assert response.status_code == 200
    assert response.json()["path"].startswith("user-b/general/")


def test_upload_filename_sanitization_and_response_only(api_client, fake_db, monkeypatch):
    _patch_storage(monkeypatch)
    for original, expected_basename in (
        ("../../etc/passwd.pdf", "passwd.pdf"),
        ("..\\..\\windows\\secret.pdf", "secret.pdf"),
    ):
        response = api_client.post(
            "/api/uploads",
            files={"file": (original, b"x", "application/pdf")},
        )
        assert response.status_code == 200, original
        body = response.json()
        assert body["filename"] == expected_basename
        assert "passwd" not in body["path"]
        assert "secret" not in body["path"]
        assert ".." not in body["path"]


def test_upload_invalid_extension_returns_422_and_no_storage_call(
    api_client, fake_db, monkeypatch
):
    client, bucket = _patch_storage(monkeypatch)
    for filename in ("malware.exe", "noextension", "script.svg"):
        response = api_client.post(
            "/api/uploads", files={"file": (filename, b"data", "application/pdf")}
        )
        assert response.status_code == 422, filename
        assert response.json()["detail"] == "Unsupported file type"
    assert client.storage.from_calls == []
    assert bucket.upload_calls == []


def test_upload_empty_file_returns_422(api_client, fake_db, monkeypatch):
    client, bucket = _patch_storage(monkeypatch)
    response = api_client.post(
        "/api/uploads", files={"file": ("empty.pdf", b"", "application/pdf")}
    )
    assert response.status_code == 422
    assert response.json()["detail"] == "File is empty"
    assert client.storage.from_calls == []
    assert bucket.upload_calls == []


def test_upload_size_limit_returns_413_at_5_mib_plus_one(
    api_client, fake_db, monkeypatch
):
    client, bucket = _patch_storage(monkeypatch)
    limit = 5 * 1024 * 1024
    response = api_client.post(
        "/api/uploads", files={"file": ("big.pdf", b"x" * (limit + 1), "application/pdf")}
    )
    assert response.status_code == 413
    assert response.json()["detail"] == "File too large"
    assert client.storage.from_calls == []
    assert bucket.upload_calls == []


def test_upload_exact_5_mib_is_accepted(api_client, fake_db, monkeypatch):
    _patch_storage(monkeypatch)
    limit = 5 * 1024 * 1024
    response = api_client.post(
        "/api/uploads", files={"file": ("limit.pdf", b"x" * limit, "application/pdf")}
    )
    assert response.status_code == 200
    assert response.json()["size"] == limit


def test_upload_invalid_folder_returns_422(api_client, fake_db, monkeypatch):
    client, bucket = _patch_storage(monkeypatch)
    for folder in ("../etc", "ABC", "has space", "a" * 31, "folder/sub", "acentos-á"):
        response = api_client.post(
            "/api/uploads",
            files={"file": ("doc.pdf", b"x", "application/pdf")},
            data={"folder": folder},
        )
        assert response.status_code == 422, folder
    assert client.storage.from_calls == []
    assert bucket.upload_calls == []


def test_upload_storage_failures_return_503_without_leaking_details(
    api_client, fake_db, monkeypatch
):
    secret_message = "leaked-secret-service-key-123"

    # upload failure
    bucket = FakeBucket(upload_error=RuntimeError(secret_message))
    _patch_storage(monkeypatch, bucket=bucket)
    r1 = api_client.post("/api/uploads", files={"file": ("a.pdf", b"x", "application/pdf")})
    assert r1.status_code == 503
    assert r1.json()["detail"] == "Storage unavailable"
    assert secret_message not in r1.text

    # signed URL failure
    bucket = FakeBucket(url_error=RuntimeError(secret_message))
    _patch_storage(monkeypatch, bucket=bucket)
    r2 = api_client.post("/api/uploads", files={"file": ("a.pdf", b"x", "application/pdf")})
    assert r2.status_code == 503
    assert r2.json()["detail"] == "Storage unavailable"
    assert secret_message not in r2.text

    # get_db configuration failure
    _patch_storage(monkeypatch, client_error=ValueError(secret_message))
    r3 = api_client.post("/api/uploads", files={"file": ("a.pdf", b"x", "application/pdf")})
    assert r3.status_code == 503
    assert r3.json()["detail"] == "Storage unavailable"
    assert secret_message not in r3.text

    # invalid signed URL shapes
    for bad_signed in (
        None,
        "",
        {},
        {"signedURL": ""},
        {"signedURL": None},
        {"signedUrl": None},
        123,
    ):
        bucket = FakeBucket(signed_result=bad_signed)
        _patch_storage(monkeypatch, bucket=bucket)
        r = api_client.post(
            "/api/uploads", files={"file": ("a.pdf", b"x", "application/pdf")}
        )
        assert r.status_code == 503, bad_signed
        assert r.json()["detail"] == "Storage unavailable"

    # empty bucket configuration
    bucket = FakeBucket()
    _patch_storage(monkeypatch, bucket=bucket, settings_bucket="")
    r_empty = api_client.post(
        "/api/uploads", files={"file": ("a.pdf", b"x", "application/pdf")}
    )
    assert r_empty.status_code == 503
    assert r_empty.json()["detail"] == "Storage unavailable"


def test_upload_requires_authentication(monkeypatch):
    _patch_storage(monkeypatch)
    client = TestClient(app)

    missing = client.post(
        "/api/uploads", files={"file": ("a.pdf", b"x", "application/pdf")}
    )
    assert missing.status_code == 401

    wrong_scheme = client.post(
        "/api/uploads",
        files={"file": ("a.pdf", b"x", "application/pdf")},
        headers={"Authorization": "Token abc"},
    )
    assert wrong_scheme.status_code == 401

    def fail_client():
        raise RuntimeError("invalid token")

    monkeypatch.setattr(deps_module, "get_supabase_client", fail_client)
    invalid = client.post(
        "/api/uploads",
        files={"file": ("a.pdf", b"x", "application/pdf")},
        headers={"Authorization": "Bearer not-a-real-token"},
    )
    assert invalid.status_code == 401


# ---------------------------------------------------------------------------
# S2 - LLM provider
# ---------------------------------------------------------------------------


def _llm_settings(**overrides):
    values = {
        "llm_api_key": "test-key",
        "llm_base_url": "https://api.example/v1",
        "llm_model": "test-model",
        "llm_timeout_seconds": 7.5,
    }
    values.update(overrides)
    return SimpleNamespace(**values)


class FakeUrlopenResponse:
    def __init__(self, payload, read_error=None):
        self._payload = payload
        self._read_error = read_error

    def read(self):
        if self._read_error is not None:
            raise self._read_error
        if isinstance(self._payload, (bytes, bytearray)):
            return bytes(self._payload)
        return json.dumps(self._payload).encode("utf-8")

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


def _patch_urlopen(monkeypatch, response=None, error=None):
    calls = []

    def fake_urlopen(request, timeout=None):
        calls.append((request, timeout))
        if error is not None:
            raise error
        return response

    monkeypatch.setattr(llm_module.urllib.request, "urlopen", fake_urlopen)
    return calls


def test_llm_generate_json_without_key_returns_none_without_call(monkeypatch):
    monkeypatch.setattr(
        llm_module, "get_settings", lambda: _llm_settings(llm_api_key="")
    )
    calls = _patch_urlopen(monkeypatch, error=AssertionError("must not call"))

    assert llm_module.generate_json("sys", "user") is None
    assert calls == []

    monkeypatch.setattr(
        llm_module, "get_settings", lambda: _llm_settings(llm_api_key="   ")
    )
    assert llm_module.generate_json("sys", "user") is None
    assert calls == []


def test_llm_generate_json_sends_request_and_parses_dict(monkeypatch):
    monkeypatch.setattr(
        llm_module,
        "get_settings",
        lambda: _llm_settings(llm_base_url="https://api.example/v1/"),
    )
    response = FakeUrlopenResponse(
        {"choices": [{"message": {"content": '{"answer": 42}'}}]}
    )
    calls = _patch_urlopen(monkeypatch, response=response)

    result = llm_module.generate_json("system text", "user text")
    assert result == {"answer": 42}
    assert len(calls) == 1
    request, timeout = calls[0]
    assert timeout == 7.5
    assert request.full_url == "https://api.example/v1/chat/completions"
    assert request.get_method() == "POST"
    headers = {key.lower(): value for key, value in request.header_items()}
    assert headers["authorization"] == "Bearer test-key"
    assert headers["content-type"] == "application/json"
    body = json.loads(request.data.decode("utf-8"))
    assert body == {
        "model": "test-model",
        "messages": [
            {"role": "system", "content": "system text"},
            {"role": "user", "content": "user text"},
        ],
        "temperature": 0.2,
    }


@pytest.mark.parametrize(
    "content",
    [
        '```json\n{"ok": true}\n```',
        '```\n{"ok": true}\n```',
        '  ```json\n{"ok": true}\n```  ',
    ],
)
def test_llm_generate_json_strips_markdown_fences(monkeypatch, content):
    monkeypatch.setattr(llm_module, "get_settings", lambda: _llm_settings())
    response = FakeUrlopenResponse({"choices": [{"message": {"content": content}}]})
    _patch_urlopen(monkeypatch, response=response)
    assert llm_module.generate_json("s", "u") == {"ok": True}


def test_llm_generate_json_errors_and_invalid_shapes_return_none(monkeypatch):
    monkeypatch.setattr(llm_module, "get_settings", lambda: _llm_settings())

    error_cases = [
        urllib.error.HTTPError(
            "https://api.example/v1/chat/completions", 500, "boom", {}, None
        ),
        TimeoutError("timed out"),
        OSError("network down"),
        RuntimeError("provider failure"),
    ]
    for error in error_cases:
        _patch_urlopen(monkeypatch, error=error)
        assert llm_module.generate_json("s", "u") is None, error

    payload_cases = [
        b"not json at all",
        {"choices": []},
        {"choices": [{"message": {"content": '["not", "a", "dict"]'}}]},
        {"choices": [{"message": {"content": "not json"}}]},
        {"choices": [{"message": {"content": None}}]},
        {"choices": [{"message": {"content": {"already": "dict"}}}]},
        {},
    ]
    for payload in payload_cases:
        _patch_urlopen(monkeypatch, response=FakeUrlopenResponse(payload))
        assert llm_module.generate_json("s", "u") is None, payload

    _patch_urlopen(
        monkeypatch,
        response=FakeUrlopenResponse(None, read_error=OSError("read failed")),
    )
    assert llm_module.generate_json("s", "u") is None


# ---------------------------------------------------------------------------
# S2 - Assistant LLM integration
# ---------------------------------------------------------------------------


def _patch_generate_json(monkeypatch, value):
    calls = []

    def fake_generate(system_prompt, user_prompt):
        calls.append((system_prompt, user_prompt))
        if isinstance(value, BaseException):
            raise value
        return value

    monkeypatch.setattr(assistant_api_module, "generate_json", fake_generate)
    return calls


def _valid_action_plan_payload():
    return {
        "title": "Titulo LLM",
        "action": "Accion LLM",
        "why": "Porque LLM",
        "where": "Cocina LLM",
        "how": "Como LLM",
        "how_much": "1000",
        "responsible": "Ana LLM",
        "progress": 35,
        "due_date": "2026-09-15",
        "rationale": "Razon LLM",
    }


def test_assistant_action_plan_draft_uses_valid_llm_json(
    api_client, fake_db, monkeypatch
):
    fake_db.tables["evaluations"] = [_main_evaluation("ev-main", "2026-05-01")]
    payload = _valid_action_plan_payload()
    calls = _patch_generate_json(monkeypatch, dict(payload))

    response = api_client.post("/api/assistant/action-plan-draft", json={})
    assert response.status_code == 200
    body = response.json()
    assert body["source"] == "llm"
    assert body["rationale"] == payload["rationale"]
    assert body["draft"] == {
        key: payload[key]
        for key in (
            "title",
            "action",
            "why",
            "where",
            "how",
            "how_much",
            "responsible",
            "progress",
            "due_date",
        )
    }
    assert body["evaluation_id"] == "ev-main"
    assert body["aspect"] == "CONTROL"
    assert body["current_pct"] == 20.0
    assert body["maturity_code"] == "N1"

    assert len(calls) == 1
    system_prompt, user_prompt = calls[0]
    assert isinstance(system_prompt, str) and system_prompt.strip()
    assert isinstance(user_prompt, str) and user_prompt.strip()
    control_rec = next(iter(MATRIZ_RECOMENDACIONES["CONTROL"].values()))
    expected_due = (date.today() + timedelta(days=30)).isoformat()
    assert "CONTROL" in user_prompt
    assert "20" in user_prompt
    assert "N1" in user_prompt
    assert control_rec in user_prompt
    assert "Brecha" in user_prompt
    assert expected_due in user_prompt


def test_assistant_action_plan_draft_invalid_llm_falls_back(
    api_client, fake_db, monkeypatch
):
    fake_db.tables["evaluations"] = [_main_evaluation("ev-main", "2026-05-01")]
    _patch_generate_json(monkeypatch, None)
    baseline = api_client.post("/api/assistant/action-plan-draft", json={}).json()
    assert baseline["source"] == "reglas"

    valid = _valid_action_plan_payload()
    invalid_values = [
        None,
        "not-a-dict",
        [],
        {},
        {**valid, "title": ""},
        {**valid, "title": "   "},
        {**valid, "action": 3},
        {**valid, "why": ""},
        {**valid, "where": ""},
        {**valid, "how": ""},
        {**valid, "how_much": ""},
        {**valid, "responsible": ""},
        {**valid, "rationale": ""},
        {**valid, "progress": True},
        {**valid, "progress": -1},
        {**valid, "progress": 101},
        {**valid, "progress": 50.0},
        {**valid, "progress": "50"},
        {**valid, "due_date": "2026/09/15"},
        {**valid, "due_date": "20260915"},
        {**valid, "due_date": "2026-02-30"},
        {**valid, "due_date": None},
        RuntimeError("provider exploded"),
    ]
    for value in invalid_values:
        _patch_generate_json(monkeypatch, value)
        response = api_client.post("/api/assistant/action-plan-draft", json={})
        assert response.status_code == 200, value
        assert response.json() == baseline, value


def test_assistant_action_plan_draft_progress_boundaries_valid(
    api_client, fake_db, monkeypatch
):
    fake_db.tables["evaluations"] = [_main_evaluation("ev-main", "2026-05-01")]
    for progress in (0, 100):
        payload = {**_valid_action_plan_payload(), "progress": progress}
        _patch_generate_json(monkeypatch, payload)
        response = api_client.post("/api/assistant/action-plan-draft", json={})
        assert response.status_code == 200
        assert response.json()["source"] == "llm"
        assert response.json()["draft"]["progress"] == progress


def test_assistant_summary_uses_valid_llm_json(api_client, fake_db, monkeypatch):
    _summary_seed(fake_db)
    _patch_generate_json(monkeypatch, None)
    baseline = api_client.post("/api/assistant/summary", json={}).json()
    assert baseline["source"] == "reglas"

    payload = {
        "summary": "Resumen LLM",
        "highlights": ["Hallazgo A", "Hallazgo B"],
        "priorities": ["Prioridad A"],
    }
    calls = _patch_generate_json(monkeypatch, dict(payload))
    response = api_client.post("/api/assistant/summary", json={})
    assert response.status_code == 200
    body = response.json()
    assert body["source"] == "llm"
    assert body["summary"] == "Resumen LLM"
    assert body["highlights"] == ["Hallazgo A", "Hallazgo B"]
    assert body["priorities"] == ["Prioridad A"]
    assert body["metrics"] == baseline["metrics"]
    assert body["evaluation_id"] == "ev-main"

    assert len(calls) == 1
    system_prompt, user_prompt = calls[0]
    assert isinstance(system_prompt, str) and system_prompt.strip()
    assert baseline["summary"] in user_prompt
    assert baseline["highlights"][0] in user_prompt
    assert baseline["priorities"][0] in user_prompt
    assert "open_nonconformities" in user_prompt
    assert "54.3" in user_prompt

    # Empty priorities list is valid as long as every item (if any) is a
    # non-empty string and highlights stays non-empty.
    _patch_generate_json(
        monkeypatch,
        {"summary": "Solo resumen", "highlights": ["H"], "priorities": []},
    )
    empty_priorities = api_client.post("/api/assistant/summary", json={})
    assert empty_priorities.status_code == 200
    assert empty_priorities.json()["source"] == "llm"
    assert empty_priorities.json()["priorities"] == []


def test_assistant_summary_invalid_llm_falls_back(api_client, fake_db, monkeypatch):
    _summary_seed(fake_db)
    _patch_generate_json(monkeypatch, None)
    baseline = api_client.post("/api/assistant/summary", json={}).json()

    valid = {
        "summary": "Resumen LLM",
        "highlights": ["Hallazgo A"],
        "priorities": ["Prioridad A"],
    }
    invalid_values = [
        None,
        "text",
        [],
        {},
        {**valid, "summary": ""},
        {**valid, "summary": "   "},
        {**valid, "summary": 1},
        {**valid, "highlights": []},
        {**valid, "highlights": "text"},
        {**valid, "highlights": [""]},
        {**valid, "highlights": ["ok", 3]},
        {**valid, "priorities": None},
        {**valid, "priorities": "x"},
        {**valid, "priorities": ["ok", ""]},
        {**valid, "priorities": ["ok", 1]},
        RuntimeError("provider exploded"),
    ]
    for value in invalid_values:
        _patch_generate_json(monkeypatch, value)
        response = api_client.post("/api/assistant/summary", json={})
        assert response.status_code == 200, value
        assert response.json() == baseline, value


def _valid_root_cause_payload():
    return {
        "five_whys": ["1", "2", "3", "4", "5"],
        "root_cause_guess": "Causa LLM",
        "ishikawa_category": "maquina",
        "corrective_action": "Correccion LLM",
        "preventive_action": "Prevencion LLM",
    }


def test_assistant_root_cause_uses_valid_llm_json(api_client, fake_db, monkeypatch):
    _patch_generate_json(monkeypatch, None)
    baseline = api_client.post(
        "/api/assistant/root-cause",
        json={"title": "Falla", "description": "Desc"},
    ).json()
    assert baseline["source"] == "reglas"
    assert baseline["method"] == "5_porques"

    payload = _valid_root_cause_payload()
    calls = _patch_generate_json(monkeypatch, dict(payload))
    response = api_client.post(
        "/api/assistant/root-cause",
        json={"title": "  Falla  ", "description": "Desc"},
    )
    assert response.status_code == 200
    body = response.json()
    assert body == {
        "source": "llm",
        "method": "5_porques",
        **payload,
    }

    assert len(calls) == 1
    system_prompt, user_prompt = calls[0]
    assert isinstance(system_prompt, str) and system_prompt.strip()
    assert "Falla" in user_prompt
    assert "Desc" in user_prompt

    for category in (
        "mano_de_obra",
        "metodo",
        "maquina",
        "material",
        "medicion",
        "medio_ambiente",
    ):
        _patch_generate_json(
            monkeypatch, {**_valid_root_cause_payload(), "ishikawa_category": category}
        )
        ok = api_client.post(
            "/api/assistant/root-cause", json={"title": "Falla"}
        )
        assert ok.status_code == 200
        assert ok.json()["source"] == "llm"
        assert ok.json()["ishikawa_category"] == category


def test_assistant_root_cause_invalid_llm_falls_back(api_client, fake_db, monkeypatch):
    _patch_generate_json(monkeypatch, None)
    baseline = api_client.post(
        "/api/assistant/root-cause",
        json={"title": "Falla", "description": "Desc"},
    ).json()

    valid = _valid_root_cause_payload()
    invalid_values = [
        None,
        "text",
        [],
        {},
        {**valid, "five_whys": []},
        {**valid, "five_whys": ["1", "2", "3", "4"]},
        {**valid, "five_whys": ["1", "2", "3", "4", "5", "6"]},
        {**valid, "five_whys": "text"},
        {**valid, "five_whys": ["1", "2", "3", "4", ""]},
        {**valid, "five_whys": ["1", "2", "3", "4", 5]},
        {**valid, "root_cause_guess": ""},
        {**valid, "corrective_action": "  "},
        {**valid, "preventive_action": None},
        {**valid, "ishikawa_category": "otro"},
        {**valid, "ishikawa_category": None},
        RuntimeError("provider exploded"),
    ]
    for value in invalid_values:
        _patch_generate_json(monkeypatch, value)
        response = api_client.post(
            "/api/assistant/root-cause",
            json={"title": "Falla", "description": "Desc"},
        )
        assert response.status_code == 200, value
        assert response.json() == baseline, value
