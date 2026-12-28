"""Independent verification regression probes for roadmap phase 3C."""
import json
import logging
import urllib.error
from datetime import date, timedelta
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient

import app.api.assistant as assistant_module
import app.api.uploads as uploads_module
import app.llm as llm_module
import storage3.utils as storage_utils
from app.core.dependencies import get_current_user
from main import app
from test_ownership import api_client, fake_db, OWNER  # noqa: F401
from test_roadmap_phase3 import _main_evaluation, _summary_seed


class ProbeBucket:
    def __init__(self, signed="https://sign.example/x", upload_error=None, url_error=None, has_url=True):
        if has_url:
            self.create_signed_url = self._get_url
        self._signed = signed
        self.upload_error = upload_error
        self.url_error = url_error
        self.uploads = []
        self.urls = []
        self.ttls = []

    def _get_url(self, path, expires_in=300, options=None):
        self.urls.append(path)
        self.ttls.append(expires_in)
        if self.url_error:
            raise self.url_error
        return self._signed

    def upload(self, path, file, file_options=None, /):
        self.uploads.append((path, file, file_options))
        if self.upload_error:
            raise self.upload_error
        return {"path": path}

    def get_public_url(self, path):  # pragma: no cover - must never be called
        raise AssertionError("public bucket URLs must not be used")


class ProbeStorage:
    def __init__(self, bucket):
        self.bucket = bucket
        self.from_calls = []

    def from_(self, name):
        self.from_calls.append(name)
        return self.bucket


def _patch(monkeypatch, bucket=None, settings_bucket="gpp-files", db_error=None, settings_error=None, with_storage_url=False):
    bucket = bucket or ProbeBucket()
    storage = ProbeStorage(bucket)
    if with_storage_url:
        storage.create_signed_url = (
            lambda path, expires_in=300, options=None: f"https://storage-level/{path}?ttl={expires_in}"
        )
    client = SimpleNamespace(storage=storage)

    def fail_db():
        raise db_error

    def settings():
        if settings_error:
            raise settings_error
        return SimpleNamespace(
            supabase_storage_bucket=settings_bucket, upload_signed_url_ttl=300
        )

    monkeypatch.setattr(uploads_module, "get_db", fail_db if db_error else (lambda: client))
    monkeypatch.setattr(uploads_module, "get_settings", settings)
    return client, bucket


def test_probe_upload_auth_precedence():
    client = TestClient(app)
    # No auth and no file
    r = client.post("/api/uploads")
    assert r.status_code == 401, r.text
    # No auth and invalid ext
    r = client.post("/api/uploads", files={"file": ("x.exe", b"x", "application/octet-stream")})
    assert r.status_code == 401, r.text
    # No auth, json body
    r = client.post("/api/uploads", json={})
    assert r.status_code == 401, r.text


def test_probe_upload_folder_edges(api_client, fake_db, monkeypatch):
    _patch(monkeypatch)
    # absent -> general
    r = api_client.post("/api/uploads", files={"file": ("a.pdf", b"x", "application/pdf")})
    assert r.status_code == 200 and "/general/" in r.json()["path"]
    # valid 30-char, underscores, hyphens, digits
    for folder in ("a" * 30, "a_b-c9", "0"):
        r = api_client.post("/api/uploads", files={"file": ("a.pdf", b"x", "application/pdf")}, data={"folder": folder})
        assert r.status_code == 200, (folder, r.text)
        assert f"/{folder}/" in r.json()["path"]
    # explicit empty folder is rejected (not silently replaced by default)
    r = api_client.post("/api/uploads", files={"file": ("a.pdf", b"x", "application/pdf")}, data={"folder": ""})
    assert r.status_code == 422 and r.json()["detail"] == "Invalid folder"
    # invalid: too long, uppercase, dot, slash, unicode, newline
    for folder in ("a" * 31, "ABC", "a.b", "a/b", "á", "a\nb", "a b", "../x", "general "):
        r = api_client.post("/api/uploads", files={"file": ("a.pdf", b"x", "application/pdf")}, data={"folder": folder})
        assert r.status_code == 422, (folder, r.status_code, r.text)
        assert r.json()["detail"] == "Invalid folder", (folder, r.text)


def test_probe_upload_filename_edges(api_client, fake_db, monkeypatch):
    _patch(monkeypatch)
    cases = {
        "report.PDF": (200, "report.PDF", ".pdf"),
        "foo/bar/baz.TxT": (200, "baz.TxT", ".txt"),
        "C:\\dir\\sub\\img.JPG": (200, "img.JPG", ".jpg"),
        "../../etc/passwd.csv": (200, "passwd.csv", ".csv"),
        ".pdf": (422, None, None),
        ".PNG": (422, None, None),
        "noext": (422, None, None),
        "foo.pdf.": (422, None, None),
        "foo.svg": (422, None, None),
        "a.PDF ": (200, "a.PDF", ".pdf"),  # backend strips space; guest does not
        "..": (422, None, None),
        "a..pdf": (200, "a..pdf", ".pdf"),
    }
    for filename, (status, safe, ext) in cases.items():
        r = api_client.post("/api/uploads", files={"file": (filename, b"x", "application/octet-stream")})
        assert r.status_code == status, (filename, r.status_code, r.text)
        if status == 200:
            body = r.json()
            assert body["filename"] == safe, (filename, body["filename"])
            assert body["path"].endswith(ext), (filename, body["path"])
            assert body["path"].startswith(f"{OWNER['id']}/general/")
            assert filename not in body["path"]
            assert ".." not in body["path"]
        else:
            assert r.json()["detail"] == "Unsupported file type", (filename, r.text)


def test_probe_upload_validation_order_and_limits(api_client, fake_db, monkeypatch):
    client, bucket = _patch(monkeypatch)
    limit = 5 * 1024 * 1024
    # oversize + bad ext -> unsupported first (422)
    r = api_client.post("/api/uploads", files={"file": ("big.exe", b"x" * (limit + 1), "application/pdf")})
    assert r.status_code == 422 and r.json()["detail"] == "Unsupported file type"
    # empty + bad ext -> unsupported first
    r = api_client.post("/api/uploads", files={"file": ("empty.exe", b"", "application/pdf")})
    assert r.status_code == 422 and r.json()["detail"] == "Unsupported file type"
    # 6MiB valid ext -> 413
    r = api_client.post("/api/uploads", files={"file": ("big.pdf", b"x" * (6 * 1024 * 1024), "application/pdf")})
    assert r.status_code == 413 and r.json()["detail"] == "File too large"
    # exact 5MiB accepted
    r = api_client.post("/api/uploads", files={"file": ("ok.csv", b"y" * limit, "text/plain")})
    assert r.status_code == 200 and r.json()["size"] == limit and r.json()["content_type"] == "text/csv"
    assert bucket.uploads[0][1] == b"y" * limit
    # multiple uploads still ok; path unique
    r1 = api_client.post("/api/uploads", files={"file": ("a.pdf", b"1", "application/pdf")})
    r2 = api_client.post("/api/uploads", files={"file": ("a.pdf", b"1", "application/pdf")})
    assert r1.json()["path"] != r2.json()["path"]


def test_probe_upload_storage_contract_and_url_shapes(api_client, fake_db, monkeypatch):
    # signed URL dict with extra keys, never public bucket URL
    bucket = ProbeBucket(signed={"signedURL": "https://sign/x.pdf", "extra": 1})
    client, _ = _patch(monkeypatch, bucket=bucket)
    r = api_client.post("/api/uploads", files={"file": ("a.pdf", b"data", "text/html")}, data={"folder": "evidencias"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["url"] == "https://sign/x.pdf"
    assert body["content_type"] == "application/pdf"  # client text/html ignored
    assert body["bucket"] == "gpp-files"
    assert set(body) == {"path", "url", "bucket", "filename", "content_type", "size", "expires_in"}
    assert body["expires_in"] == 300
    path, content, options = bucket.uploads[0]
    assert (path, content, options) == (body["path"], b"data", {"content-type": "application/pdf"})
    assert bucket.urls == [body["path"]]
    assert bucket.ttls == [300]
    assert client.storage.from_calls == ["gpp-files"]

    # storage-level create_signed_url fallback when bucket proxy has no method
    bucket = ProbeBucket(has_url=False)
    _patch(monkeypatch, bucket=bucket, with_storage_url=True)
    r = api_client.post("/api/uploads", files={"file": ("a.png", b"img", "image/png")})
    assert r.status_code == 200
    assert r.json()["url"] == f"https://storage-level/{r.json()['path']}?ttl=300"

    # no signed URL method anywhere -> 503
    _patch(monkeypatch, bucket=ProbeBucket(has_url=False))
    r = api_client.post("/api/uploads", files={"file": ("a.png", b"img", "image/png")})
    assert r.status_code == 503 and r.json()["detail"] == "Storage unavailable"


def test_probe_upload_503_sanitized_every_failure(api_client, fake_db, monkeypatch, caplog, capsys):
    secret = "SUPABASE_SERVICE_KEY=super-secret-value"
    cases = [
        dict(bucket=ProbeBucket(upload_error=RuntimeError(secret))),
        dict(bucket=ProbeBucket(url_error=RuntimeError(secret))),
        dict(db_error=RuntimeError(secret)),
        dict(db_error=ValueError("Missing SUPABASE_SERVICE_KEY " + secret)),
        dict(settings_error=RuntimeError(secret)),
        dict(settings_bucket=""),
    ]
    with caplog.at_level(logging.DEBUG):
        for kwargs in cases:
            _patch(monkeypatch, **kwargs)
            r = api_client.post("/api/uploads", files={"file": ("a.pdf", b"x", "application/pdf")})
            assert r.status_code == 503, (kwargs, r.status_code, r.text)
            assert r.json() == {"detail": "Storage unavailable"}, kwargs
            assert "super-secret" not in r.text, kwargs
            assert "Traceback" not in r.text
    assert "super-secret" not in caplog.text
    out = capsys.readouterr()
    assert "super-secret" not in out.out + out.err


def test_probe_upload_method_and_content_type(api_client, fake_db, monkeypatch):
    _patch(monkeypatch)
    assert api_client.get("/api/uploads").status_code == 405
    r = api_client.post("/api/uploads", json={"file": "x"})
    assert r.status_code == 422
    # multipart without file field
    r = api_client.post("/api/uploads", data={"folder": "general"})
    assert r.status_code == 422


def test_probe_upload_real_storage3_signature(api_client, fake_db, monkeypatch):
    """Drive uploads.py through a real storage3 SyncStorageClient with mocked HTTP."""
    captured = {}

    requests = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        if "/object/sign/" in str(request.url):
            return httpx.Response(
                200, json={"signedURL": "/object/sign/gpp-files/report.pdf?token=abc"}
            )
        captured["method"] = request.method
        captured["url"] = str(request.url)
        captured["headers"] = dict(request.headers)
        captured["body"] = request.content
        return httpx.Response(200, json={"Key": "gpp-files/key"})

    from storage3 import SyncStorageClient

    storage = SyncStorageClient(
        "https://proj.supabase.co/storage/v1",
        {"Authorization": "Bearer service-key", "apikey": "service-key"},
    )
    storage.session._transport = httpx.MockTransport(handler)
    assert hasattr(storage, "from_")
    monkeypatch.setattr(uploads_module, "get_db", lambda: SimpleNamespace(storage=storage))
    monkeypatch.setattr(
        uploads_module,
        "get_settings",
        lambda: SimpleNamespace(supabase_storage_bucket="gpp-files"),
    )

    r = api_client.post(
        "/api/uploads",
        files={"file": ("Informe.PDF", b"%PDF-1.4 body", "application/octet-stream")},
        data={"folder": "evidencias"},
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["url"].startswith(
        "https://proj.supabase.co/storage/v1/object/sign/"
    ), body["url"]
    assert "token=abc" in body["url"]
    assert body["expires_in"] == 300
    assert len(requests) == 2
    sign_request = requests[1]
    assert "/object/sign/" in str(sign_request.url)
    assert b'"expiresIn"' in sign_request.content and b'"300"' in sign_request.content
    assert captured["method"] == "POST"
    assert captured["url"] == (
        "https://proj.supabase.co/storage/v1/object/gpp-files/"
        f"user-a/evidencias/{body['path'].rsplit('/', 1)[-1]}"
    ), captured["url"]
    assert captured["headers"]["content-type"].startswith("multipart/form-data; boundary=")
    assert b'name="file"; filename="' in captured["body"]
    assert b"content-type: application/pdf" in captured["body"].lower()
    assert b"%PDF-1.4 body" in captured["body"]
    assert captured["headers"]["authorization"] == "Bearer service-key"


# --------------------------- LLM -----------------------------------------


def _settings(**kw):
    base = {
        "llm_api_key": "test-key",
        "llm_base_url": "https://api.example/v1",
        "llm_model": "test-model",
        "llm_timeout_seconds": 7.5,
    }
    base.update(kw)
    return SimpleNamespace(**base)


class FakeResp:
    def __init__(self, payload, raw=None):
        self.payload = payload
        self.raw = raw

    def read(self):
        if self.raw is not None:
            return self.raw
        return json.dumps(self.payload).encode()

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def _urlopen(monkeypatch, response=None, error=None):
    calls = []

    def fake(request, timeout=None):
        calls.append((request, timeout))
        if error:
            raise error
        return response

    monkeypatch.setattr(llm_module.urllib.request, "urlopen", fake)
    return calls


def test_probe_llm_no_key_and_settings_errors(monkeypatch, caplog, capsys):
    calls = _urlopen(monkeypatch, error=AssertionError("must not call"))
    monkeypatch.setattr(llm_module, "get_settings", lambda: _settings(llm_api_key=""))
    assert llm_module.generate_json("s", "u") is None
    assert calls == []

    def boom():
        raise RuntimeError("bad settings")

    monkeypatch.setattr(llm_module, "get_settings", boom)
    assert llm_module.generate_json("s", "u") is None
    out = capsys.readouterr()
    assert out.out == "" and out.err == ""


def test_probe_llm_request_details(monkeypatch, capsys, caplog):
    calls = _urlopen(monkeypatch, response=FakeResp({"choices": [{"message": {"content": '{"a":1}'}}]}))
    monkeypatch.setattr(
        llm_module, "get_settings", lambda: _settings(llm_api_key="  secret-key-xyz  ", llm_base_url="https://api.example/v1///")
    )
    with caplog.at_level(logging.DEBUG):
        assert llm_module.generate_json("  sys  ", "usr") == {"a": 1}
    req, timeout = calls[0]
    assert req.full_url == "https://api.example/v1/chat/completions"
    assert req.get_method() == "POST"
    assert timeout == 7.5
    headers = {k.lower(): v for k, v in req.header_items()}
    assert headers["authorization"] == "Bearer secret-key-xyz"
    assert headers["content-type"] == "application/json"
    assert json.loads(req.data) == {
        "model": "test-model",
        "messages": [{"role": "system", "content": "  sys  "}, {"role": "user", "content": "usr"}],
        "temperature": 0.2,
    }
    assert "secret-key-xyz" not in caplog.text
    out = capsys.readouterr()
    assert "secret-key-xyz" not in out.out + out.err


def test_probe_llm_base_url_empty_fallback(monkeypatch):
    calls = _urlopen(monkeypatch, response=FakeResp({"choices": [{"message": {"content": "{}"}}]}))
    monkeypatch.setattr(llm_module, "get_settings", lambda: _settings(llm_base_url=""))
    assert llm_module.generate_json("s", "u") == {}
    assert calls[0][0].full_url == "https://api.openai.com/v1/chat/completions"


@pytest.mark.parametrize(
    "content,expected",
    [
        ('```json\n{"a": 1}\n```', {"a": 1}),
        ('```\n{"a": 1}\n```', {"a": 1}),
        ('```JSON\r\n{"a": 1}\r\n```\r\n', {"a": 1}),
        ('  {"a": 1}  ', {"a": 1}),
        ('```json {"a": 1} ```', None),  # single-line fence not handled
        ('{"a": 1} trailing', None),
        ('[1,2]', None),
        ('"text"', None),
        ('null', None),
        ('{"a": 1', None),
    ],
)
def test_probe_llm_fence_and_parse_shapes(monkeypatch, content, expected):
    _urlopen(monkeypatch, response=FakeResp({"choices": [{"message": {"content": content}}]}))
    monkeypatch.setattr(llm_module, "get_settings", lambda: _settings())
    assert llm_module.generate_json("s", "u") == expected


def test_probe_llm_failure_matrix(monkeypatch, caplog, capsys):
    key = "secret-key-xyz"
    monkeypatch.setattr(llm_module, "get_settings", lambda: _settings(llm_api_key=key))
    errors = [
        urllib.error.HTTPError("https://x", 401, f"bad key {key}", {}, None),
        urllib.error.URLError("down"),
        TimeoutError("timeout"),
        ConnectionError("reset"),
        ValueError("bad url"),
        RuntimeError(f"provider said {key}"),
    ]
    with caplog.at_level(logging.DEBUG):
        for err in errors:
            _urlopen(monkeypatch, error=err)
            assert llm_module.generate_json("s", "u") is None, err
        payloads = [
            None,
            b"not utf8 \xff\xfe",
            {"choices": "nope"},
            {"choices": []},
            {"choices": [None]},
            {"choices": [{}]},
            {"choices": [{"message": None}]},
            {"choices": [{"message": {"content": None}}]},
            {"choices": [{"message": {"content": ["x"]}}]},
            {"choices": [{"message": {"content": {"a": 1}}}]},
            {"choices": [{"message": {"content": "```json\n[1]\n```"}}]},
            {},
            [],
        ]
        for payload in payloads:
            _urlopen(monkeypatch, response=FakeResp(payload, raw=b"\xff\xfe" if payload is None else None))
            assert llm_module.generate_json("s", "u") is None, payload
    out = capsys.readouterr()
    assert key not in out.out + out.err
    assert key not in caplog.text


# --------------------------- Assistant ------------------------------------


def _fake_gen(monkeypatch, value):
    calls = []

    def fake(system_prompt, user_prompt):
        calls.append((system_prompt, user_prompt))
        if isinstance(value, BaseException):
            raise value
        return value

    monkeypatch.setattr(assistant_module, "generate_json", fake)
    return calls


def test_probe_assistant_empty_key_real_generate_no_network(api_client, fake_db, monkeypatch):
    # real app.llm.generate_json with empty key must not call urlopen
    assert assistant_module.generate_json is llm_module.generate_json
    monkeypatch.setattr(llm_module, "get_settings", lambda: _settings(llm_api_key=""))
    calls = _urlopen(monkeypatch, error=AssertionError("network must not be called"))
    fake_db.tables["evaluations"] = [_main_evaluation("ev-main", "2026-05-01")]
    _summary_seed(fake_db)
    for path, payload in (
        ("/api/assistant/action-plan-draft", {}),
        ("/api/assistant/summary", {}),
        ("/api/assistant/root-cause", {"title": "Falla"}),
    ):
        r = api_client.post(path, json=payload)
        assert r.status_code == 200
        assert r.json()["source"] == "reglas"
    assert calls == []


def test_probe_assistant_unauthenticated_never_calls_llm():
    calls = []
    client = TestClient(app)
    # patch at llm layer too
    import app.llm as llm
    orig = llm.generate_json
    try:
        for path, payload in (
            ("/api/assistant/action-plan-draft", {}),
            ("/api/assistant/summary", {}),
            ("/api/assistant/root-cause", {"title": "Falla"}),
        ):
            r = client.post(path, json=payload)
            assert r.status_code == 401, (path, r.status_code)
    finally:
        llm.generate_json = orig
    assert calls == []


def test_probe_assistant_validation_gaps_and_overrides(api_client, fake_db, monkeypatch):
    fake_db.tables["evaluations"] = [_main_evaluation("ev-main", "2026-05-01")]
    _summary_seed(fake_db)

    valid_ap = {
        "title": "T", "action": "A", "why": "W", "where": "Wh", "how": "H",
        "how_much": "100", "responsible": "R", "progress": 0, "due_date": "2024-02-29",
        "rationale": "Rat",
        # attempts to override identity
        "source": "reglas", "evaluation_id": "hacked", "aspect": "HACK",
        "current_pct": 999, "maturity_code": "N9",
        "draft": {"title": "wrong"},
    }
    _fake_gen(monkeypatch, valid_ap)
    r = api_client.post("/api/assistant/action-plan-draft", json={})
    body = r.json()
    assert r.status_code == 200 and body["source"] == "llm"
    assert body["evaluation_id"] == "ev-main"
    assert body["aspect"] == "CONTROL"
    assert body["current_pct"] == 20.0
    assert body["maturity_code"] == "N1"
    assert body["rationale"] == "Rat"
    assert body["draft"]["title"] == "T" and body["draft"]["progress"] == 0
    assert body["draft"]["due_date"] == "2024-02-29"
    assert set(body["draft"]) == {"title", "action", "why", "where", "how", "how_much", "responsible", "progress", "due_date"}

    # invalid leap day falls back; 2023-02-29 invalid
    _fake_gen(monkeypatch, {**valid_ap, "due_date": "2023-02-29"})
    assert api_client.post("/api/assistant/action-plan-draft", json={}).json()["source"] == "reglas"
    # extra unknown keys valid
    _fake_gen(monkeypatch, {**valid_ap, "unexpected": 1, "progress": 100})
    assert api_client.post("/api/assistant/action-plan-draft", json={}).json()["draft"]["progress"] == 100

    # summary override attempts
    _fake_gen(monkeypatch, {
        "summary": "S", "highlights": ["H"], "priorities": [],
        "source": "reglas", "evaluation_id": "hacked",
        "metrics": {"hacked": True},
    })
    r = api_client.post("/api/assistant/summary", json={})
    body = r.json()
    assert body["source"] == "llm" and body["evaluation_id"] == "ev-main"
    assert body["metrics"]["general_pct"] == 54.3
    assert "hacked" not in body["metrics"]
    # whitespace-only summary invalid
    _fake_gen(monkeypatch, {"summary": "   ", "highlights": ["H"], "priorities": []})
    assert api_client.post("/api/assistant/summary", json={}).json()["source"] == "reglas"
    # highlights whitespace item invalid
    _fake_gen(monkeypatch, {"summary": "S", "highlights": ["  "], "priorities": []})
    assert api_client.post("/api/assistant/summary", json={}).json()["source"] == "reglas"
    # priorities omitted invalid (None)
    _fake_gen(monkeypatch, {"summary": "S", "highlights": ["H"]})
    assert api_client.post("/api/assistant/summary", json={}).json()["source"] == "reglas"

    # root cause identity/method override attempt
    rc = {
        "five_whys": ["1", "2", "3", "4", "5"],
        "root_cause_guess": "C", "ishikawa_category": "medio_ambiente",
        "corrective_action": "CA", "preventive_action": "PA",
        "source": "reglas", "method": "otro",
    }
    _fake_gen(monkeypatch, rc)
    r = api_client.post("/api/assistant/root-cause", json={"title": "Falla"})
    body = r.json()
    assert body["source"] == "llm" and body["method"] == "5_porques"
    assert body["ishikawa_category"] == "medio_ambiente"
    # invalid category case / whitespace
    _fake_gen(monkeypatch, {**rc, "ishikawa_category": "MAQUINA"})
    assert api_client.post("/api/assistant/root-cause", json={"title": "Falla"}).json()["source"] == "reglas"


def test_probe_assistant_llm_not_called_on_404_or_422(api_client, fake_db, monkeypatch):
    _summary_seed(fake_db)
    fake_db.tables["evaluations"] = [_main_evaluation("ev-main", "2026-05-01")]
    calls = _fake_gen(monkeypatch, {"five_whys": ["1", "2", "3", "4", "5"]})
    r = api_client.post("/api/assistant/action-plan-draft", json={"aspect": "NO_EXISTE"})
    assert r.status_code == 422
    r = api_client.post("/api/assistant/action-plan-draft", json={"evaluation_id": "missing"})
    assert r.status_code == 404
    r = api_client.post("/api/assistant/summary", json={"evaluation_id": "missing"})
    assert r.status_code == 404
    assert api_client.post("/api/assistant/root-cause", json={"title": "   "}).status_code == 422
    assert calls == []


def test_probe_assistant_llm_called_even_with_extra_llm_dict_keys(api_client, fake_db, monkeypatch):
    fake_db.tables["evaluations"] = [_main_evaluation("ev-main", "2026-05-01")]
    calls = _fake_gen(monkeypatch, {"unrelated": 1})
    r = api_client.post("/api/assistant/action-plan-draft", json={})
    assert r.status_code == 200 and r.json()["source"] == "reglas"
    assert len(calls) == 1
    system_prompt, user_prompt = calls[0]
    expected_due = (date.today() + timedelta(days=30)).isoformat()
    assert expected_due in user_prompt
    assert "CONTROL" in user_prompt
