import copy, sys
from datetime import date, timedelta
from pathlib import Path
import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_ownership import FakeDB, OWNER, PROFILE, api_client  # noqa: F401

from main import app
from app.core.dependencies import get_current_user
import app.api.evaluations as evaluations_module
import app.api.sites as sites_module
import app.api.links as links_module
from app.api.matrices import MATRIZ_PA, MATRIZ_PO
from app.maturity import build_maturity

PA = list(MATRIZ_PA.keys())
PO = list(MATRIZ_PO.keys())
ALL = PA + PO


@pytest.fixture
def db(monkeypatch):
    d = FakeDB()
    for mod in (evaluations_module, sites_module, links_module):
        monkeypatch.setattr(mod, "get_db", lambda: d)
    return d


@pytest.fixture
def auth_client(db):
    app.dependency_overrides[get_current_user] = lambda: dict(OWNER)
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.pop(get_current_user, None)


def _world(db, **link_overrides):
    db.tables["profiles"] = [copy.deepcopy(PROFILE)]
    db.tables["sites"] = [
        {"id": "site-a", "owner_id": "user-a", "name": "Sede A", "status": "activa"},
        {"id": "site-b", "owner_id": "user-b", "name": "Sede Ajena", "status": "activa"},
    ]
    link = {
        "id": "link-a", "owner_id": "user-a", "token": "tok-a", "label": "Enlace A",
        "site_id": "site-a", "status": "activa", "expires_at": None,
        "created_at": "2026-01-01T00:00:00+00:00", "updated_at": "2026-01-01T00:00:00+00:00",
    }
    link.update(link_overrides)
    db.tables["public_links"] = [link]
    db.tables["evaluations"] = []


def test_private_endpoints_require_auth(db):
    client = TestClient(app)
    assert client.get("/api/sites").status_code == 401
    assert client.post("/api/sites", json={"name": "X"}).status_code == 401
    assert client.get("/api/links").status_code == 401
    assert client.post("/api/links", json={"label": "X"}).status_code == 401
    assert client.get("/api/public/links/missing").status_code == 404


def test_public_submit_type_validation(db):
    _world(db)
    client = TestClient(app)
    valid = {a: 3 for a in ALL}
    for respondent in (123, True, {"x": 1}, ["Ana"]):
        r = client.post("/api/public/links/tok-a/submit", json={"scores": valid, "respondent_name": respondent})
        assert r.status_code == 422, respondent
    for scores in ([3] * 7, "scores", {**valid, "CONTROL": None}, {**valid, "CONTROL": 2.0}):
        r = client.post("/api/public/links/tok-a/submit", json={"scores": scores})
        assert r.status_code == 422, scores
    # malformed body on invalid token: FastAPI validation happens before handler
    r = client.post("/api/public/links/nope/submit", json={"scores": {}})
    assert r.status_code == 422
    assert db.tables["evaluations"] == []


def test_public_submit_scoring_rounding_maturity_and_storage(db):
    _world(db)
    client = TestClient(app)
    def submit(scores, name=None):
        payload = {"scores": scores}
        if name is not None:
            payload["respondent_name"] = name
        r = client.post("/api/public/links/tok-a/submit", json=payload)
        assert r.status_code == 200, r.text
        return r.json()

    # all zero
    b0 = submit({a: 0 for a in ALL})
    assert (b0["general_pct"], b0["pa_pct"], b0["po_pct"]) == (0.0, 0.0, 0.0)
    assert (b0["maturity_code"], b0["maturity_label"]) == ("N1", "Inicial")
    # N1/N2 boundary 20.0 vs 22.9; total sum 7 -> 20.0, sum 8 -> 22.9
    s7 = {a: 0 for a in ALL}; s7[PA[0]] = 5; s7[PA[1]] = 2  # sum 7
    b7 = submit(s7)
    assert b7["general_pct"] == 20.0 and b7["maturity_code"] == "N1"
    s8 = dict(s7); s8[PA[1]] = 3  # sum 8
    b8 = submit(s8)
    assert b8["general_pct"] == 22.9 and b8["maturity_code"] == "N2"
    # PA 5s / PO 0s, PO rounding: sumPO 1 => 6.7
    sp = {**{a: 5 for a in PA}, **{a: 0 for a in PO}}
    sp[PO[0]] = 1
    b = submit(sp, "  Ana  ")
    assert b["pa_pct"] == 100.0
    assert b["po_pct"] == round(20 / 3, 1) == 6.7
    assert b["general_pct"] == round((400 + 20) / 7, 1) == 60.0
    assert (b["maturity_code"], b["maturity_label"]) == ("N3", "Definido")
    # maturity boundary 40 / 60 / 80 via sums 14/21/28
    for total, code in [(14, "N2"), (21, "N3"), (28, "N4"), (29, "N5")]:
        sc = {a: 0 for a in ALL}
        left = total
        for a in ALL:
            v = min(5, left); sc[a] = v; left -= v
        assert submit(sc)["maturity_code"] == code, (total, code)
    # verify inserted rows storage fields
    stored = db.tables["evaluations"]
    assert len(stored) == 1 + 1 + 1 + 1 + 4  # b0, s7, s8, sp, 4 boundary
    whole = stored[0]
    assert whole["owner_id"] == "user-a" and whole["public_link_id"] == "link-a"
    assert whole["site_id"] == "site-a" and whole["establishment_name"] == "Sede A"
    assert whole["respondent_name"] is None
    ana = [r for r in stored if r.get("respondent_name") == "Ana"][0]
    assert ana["establishment_name"] == "Sede A"
    assert set(ana["evaluaciones_pa"]) == set(PA) and set(ana["evaluaciones_po"]) == set(PO)
    for a in PA:
        qid = next(iter(MATRIZ_PA[a].values()))[0]["id"]
        assert ana["evaluaciones_pa"][a] == {qid: sp[a]}
    for a in PO:
        qid = next(iter(MATRIZ_PO[a].values()))[0]["id"]
        assert ana["evaluaciones_po"][a] == {qid: sp[a]}


def test_public_submit_label_fallback_and_foreign_site_no_leak(db):
    _world(db, site_id="site-b", label="Etiqueta B")  # link owned by A references B's site
    client = TestClient(app)
    g = client.get("/api/public/links/tok-a")
    assert g.status_code == 200
    body = g.json()
    assert body["site_name"] is None  # foreign site name not leaked
    assert body["establishment_name"] == PROFILE["establishment_name"]
    assert "user-a" not in g.text and "user-b" not in g.text and "owner@example.com" not in g.text
    r = client.post("/api/public/links/tok-a/submit", json={"scores": {a: 4 for a in ALL}})
    assert r.status_code == 200
    row = db.tables["evaluations"][0]
    assert row["establishment_name"] == "Etiqueta B"
    assert row["site_id"] == "site-b"


def test_expiry_boundaries_guest_like(db):
    _world(db)
    client = TestClient(app)
    today = date.today().isoformat()
    yesterday = (date.today() - timedelta(days=1)).isoformat()
    db.tables["public_links"][0]["expires_at"] = today
    assert client.get("/api/public/links/tok-a").status_code == 200
    db.tables["public_links"][0]["expires_at"] = yesterday
    r = client.get("/api/public/links/tok-a")
    assert r.status_code == 404 and r.json()["detail"] == "Link not found"
    r2 = client.post("/api/public/links/tok-a/submit", json={"scores": {a: 3 for a in ALL}})
    assert r2.status_code == 404 and r2.json()["detail"] == "Link not found"
    db.tables["public_links"][0]["expires_at"] = None
    db.tables["public_links"][0]["status"] = "revocada"
    assert client.get("/api/public/links/tok-a").status_code == 404
    assert client.post("/api/public/links/tok-a/submit", json={"scores": {a: 3 for a in ALL}}).status_code == 404


def test_public_submission_flows_through_owner_views_and_cascade(db, auth_client):
    _world(db)
    client = TestClient(app)
    scores = {a: 4 for a in ALL}
    sub = client.post("/api/public/links/tok-a/submit", json={"scores": scores, "respondent_name": "Ana"}).json()
    eid = sub["evaluation_id"]
    # owner list + get see new fields and enriched payload
    assert auth_client.get("/api/evaluations").json()[0]["id"] == eid
    got = auth_client.get(f"/api/evaluations/{eid}").json()
    assert got["site_id"] == "site-a" and got["public_link_id"] == "link-a" and got["respondent_name"] == "Ana"
    assert got["maturity"]["overall"]["code"] == "N4"
    assert len(got["questions"]) == 7
    assert auth_client.get("/api/links/link-a").json()["submissions_count"] == 1
    # foreign owner cannot see evaluation
    app.dependency_overrides[get_current_user] = lambda: {"id": "user-b", "email": "b@example.com", "role": "editor"}
    try:
        assert auth_client.get(f"/api/evaluations/{eid}").status_code == 404
        assert auth_client.get("/api/links/link-a").status_code == 404
    finally:
        app.dependency_overrides[get_current_user] = lambda: dict(OWNER)
    # delete link clears public_link_id, preserves evaluation
    assert auth_client.delete("/api/links/link-a").status_code == 200
    row = db.tables["evaluations"][0]
    assert row.get("public_link_id") is None and row["respondent_name"] == "Ana"
    # delete site clears site_id
    assert auth_client.delete("/api/sites/site-a").status_code == 200
    assert db.tables["evaluations"][0].get("site_id") is None


def test_observed_untrimmed_backend_vs_trimmed_guest(db, auth_client):
    # Record actual behavior for parity report
    s = auth_client.post("/api/sites", json={"name": "  Zeta  "}).json()
    l = auth_client.post("/api/links", json={"label": "  Etiqueta  "}).json()
    print("BACKEND_SITE_NAME_JSON", repr(s["name"]))
    print("BACKEND_LINK_LABEL_JSON", repr(l["label"]))
    assert s["name"] == "  Zeta  "
    assert l["label"] == "  Etiqueta  "
    # expires_at not validated as ISO date at API layer
    r = auth_client.post("/api/links", json={"label": "Fecha rara", "expires_at": "not-a-date"})
    print("BACKEND_INVALID_EXPIRES_STATUS", r.status_code)
    assert r.status_code == 200
