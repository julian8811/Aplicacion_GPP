"""Independent verification regression tests for roadmap phase 2 (ownership, rules, rounding)."""
import itertools
from decimal import Decimal, ROUND_HALF_UP

import pytest
from test_ownership import api_client, fake_db, OWNER  # noqa: F401


def _seed_refs(db):
    db.tables["processes"] = [
        {"id": "p-own", "owner_id": "user-a", "name": "Own"},
        {"id": "p-other", "owner_id": "user-b", "name": "Other"},
    ]
    db.tables["audits"] = [
        {"id": "a-own", "owner_id": "user-a", "title": "Own", "planned_date": "2026-02-01", "created_at": "2026-02-01T00:00:00Z"},
        {"id": "a-other", "owner_id": "user-b", "title": "Other", "planned_date": "2026-02-02", "created_at": "2026-02-02T00:00:00Z"},
    ]
    db.tables["nonconformities"] = [
        {"id": "nc-own", "owner_id": "user-a", "title": "Own", "created_at": "2026-02-01T00:00:00Z"},
        {"id": "nc-other", "owner_id": "user-b", "title": "Other", "created_at": "2026-02-02T00:00:00Z"},
    ]


def test_ownership_matrix_all_resources(api_client, fake_db):
    _seed_refs(fake_db)
    fake_db.tables["risks"] = [{"id": "r-own", "owner_id": "user-a", "title": "Own", "probability": 2, "impact": 2, "created_at": "2026-01-01T00:00:00Z"},
                               {"id": "r-other", "owner_id": "user-b", "title": "Other", "probability": 2, "impact": 2, "created_at": "2026-01-02T00:00:00Z"}]
    fake_db.tables["suppliers"] = [{"id": "s-own", "owner_id": "user-a", "name": "Own", "quality_score": 3, "delivery_score": 3, "price_score": 3, "compliance_score": 3},
                                   {"id": "s-other", "owner_id": "user-b", "name": "Other", "quality_score": 3, "delivery_score": 3, "price_score": 3, "compliance_score": 3}]
    fake_db.tables["documents"] = [{"id": "d-own", "owner_id": "user-a", "code": "A", "title": "Own", "version": "1.0", "status": "borrador", "doc_type": "procedimiento"},
                                   {"id": "d-other", "owner_id": "user-b", "code": "B", "title": "Other", "version": "1.0", "status": "borrador", "doc_type": "procedimiento"}]
    fake_db.tables["audit_findings"] = [{"id": "f-own", "owner_id": "user-a", "audit_id": "a-own", "description": "Own"},
                                        {"id": "f-other", "owner_id": "user-b", "audit_id": "a-other", "description": "Other"}]

    cases = [
        ("risks", "r-own", "r-other", {"title": "X"}),
        ("nonconformities", "nc-own", "nc-other", {"title": "X"}),
        ("audits", "a-own", "a-other", {"title": "X"}),
        ("documents", "d-own", "d-other", {"title": "X"}),
        ("suppliers", "s-own", "s-other", {"name": "X"}),
    ]
    for path, own, other, upd in cases:
        for meth, kwargs in [("get", {}), ("put", {"json": upd}), ("delete", {})]:
            r = getattr(api_client, meth)(f"/api/{path}/{other}", **kwargs)
            assert r.status_code == 404, (path, meth, other, r.status_code)
        assert getattr(api_client, "get")(f"/api/{path}/missing-id").status_code == 404
        assert getattr(api_client, "put")(f"/api/{path}/missing-id", json=upd).status_code == 404
        assert getattr(api_client, "delete")(f"/api/{path}/missing-id").status_code == 404
        assert getattr(api_client, "put")(f"/api/{path}/{own}", json=upd).status_code == 200
        assert getattr(api_client, "delete")(f"/api/{path}/{own}").status_code == 200
    # finding ownership (re-seed own finding; audit deletion above cascades own findings)
    fake_db.tables["audit_findings"].append({"id": "f-own2", "owner_id": "user-a", "audit_id": "a-keep", "description": "Own"})
    assert api_client.put("/api/audit-findings/f-other", json={"description": "x"}).status_code == 404
    assert api_client.delete("/api/audit-findings/f-other").status_code == 404
    assert api_client.put("/api/audit-findings/f-own2", json={"description": "x"}).status_code == 200
    assert api_client.delete("/api/audit-findings/f-own2").status_code == 200
    # findings list/post under foreign audit
    assert api_client.get("/api/audits/a-other/findings").status_code == 404
    assert api_client.post("/api/audits/a-other/findings", json={"description": "x"}).status_code == 404
    assert api_client.get("/api/audits/missing/findings").status_code == 404
    assert api_client.post("/api/audits/missing/findings", json={"description": "x"}).status_code == 404


def test_owner_injection_ignored(api_client, fake_db):
    _seed_refs(fake_db)
    r = api_client.post("/api/risks", json={"title": "Inj", "owner_id": "user-b"})
    assert r.status_code == 200 and r.json()["owner_id"] == OWNER["id"]
    rid = r.json()["id"]
    r2 = api_client.put(f"/api/risks/{rid}", json={"title": "Inj2", "owner_id": "user-b"})
    assert r2.json()["owner_id"] == OWNER["id"]
    for path, payload in [
        ("nonconformities", {"title": "Inj", "owner_id": "user-b"}),
        ("audits", {"title": "Inj", "owner_id": "user-b"}),
        ("documents", {"code": "I", "title": "Inj", "owner_id": "user-b"}),
        ("suppliers", {"name": "Inj", "owner_id": "user-b"}),
    ]:
        resp = api_client.post(f"/api/{path}", json=payload)
        assert resp.status_code == 200, (path, resp.text)
        assert resp.json()["owner_id"] == OWNER["id"], path
        rid = resp.json()["id"]
        upd = {"title": "Inj2"} if path != "suppliers" else {"name": "Inj2"}
        if path == "documents":
            upd = {"title": "Inj2"}
        resp2 = api_client.put(f"/api/{path}/{rid}", json={**upd, "owner_id": "user-b"})
        assert resp2.json()["owner_id"] == OWNER["id"], path


def test_risk_cross_refs_and_explicit_nulls(api_client, fake_db):
    _seed_refs(fake_db)
    for pid in ("p-other", "missing"):
        assert api_client.post("/api/risks", json={"title": "R", "process_id": pid}).status_code == 404
    r = api_client.post("/api/risks", json={"title": "R", "process_id": "p-own", "description": "d", "residual_probability": 2, "residual_impact": 2})
    assert r.status_code == 200
    rid = r.json()["id"]
    for pid in ("p-other", "missing"):
        assert api_client.put(f"/api/risks/{rid}", json={"process_id": pid}).status_code == 404
    assert api_client.put(f"/api/risks/{rid}", json={"process_id": None, "description": None, "residual_probability": None, "residual_impact": None}).status_code == 200
    body = api_client.get(f"/api/risks/{rid}").json()
    assert body["process_id"] is None and body["description"] is None
    assert body["residual_score"] is None and body["residual_level"] is None
    for field in ("title", "type", "probability", "impact", "status"):
        assert api_client.put(f"/api/risks/{rid}", json={field: None}).status_code == 422, field
    # enum/range boundaries
    for payload in ({"title": "R", "probability": 1}, {"title": "R", "probability": 5}, {"title": "R", "impact": 1}, {"title": "R", "impact": 5}):
        assert api_client.post("/api/risks", json=payload).status_code == 200
    for payload in ({"title": "R", "probability": 0}, {"title": "R", "probability": 6}, {"title": "R", "type": ""}, {"title": "R", "status": ""}):
        assert api_client.post("/api/risks", json=payload).status_code == 422


def test_nc_cross_refs_nulls_and_closed_at(api_client, fake_db):
    _seed_refs(fake_db)
    for payload in ({"title": "N", "process_id": "p-other"}, {"title": "N", "process_id": "missing"},
                    {"title": "N", "audit_id": "a-other"}, {"title": "N", "audit_id": "missing"}):
        assert api_client.post("/api/nonconformities", json=payload).status_code == 404
    r = api_client.post("/api/nonconformities", json={"title": "N"})
    assert r.status_code == 200
    b = r.json()
    assert b["source"] == "otro" and b["severity"] == "media" and b["status"] == "abierta" and b["five_whys"] == [] and b["closed_at"] is None
    nid = b["id"]
    # cross refs on update
    for payload in ({"process_id": "p-other"}, {"process_id": "missing"}, {"audit_id": "a-other"}, {"audit_id": "missing"}):
        assert api_client.put(f"/api/nonconformities/{nid}", json=payload).status_code == 404
    # explicit null rejection
    for field in ("title", "source", "severity", "status"):
        assert api_client.put(f"/api/nonconformities/{nid}", json={field: None}).status_code == 422, field
    # nullable clear, five_whys null -> []
    r = api_client.put(f"/api/nonconformities/{nid}", json={"description": "d", "five_whys": ["a", "b"], "root_cause_method": "5_porques", "ishikawa_category": "metodo", "audit_id": "a-own", "process_id": "p-own"})
    assert r.status_code == 200
    r = api_client.put(f"/api/nonconformities/{nid}", json={"description": None, "five_whys": None, "root_cause_method": None, "ishikawa_category": None, "audit_id": None, "process_id": None})
    assert r.status_code == 200 and r.json()["five_whys"] == [] and r.json()["description"] is None and r.json()["audit_id"] is None
    # closed_at transitions
    r = api_client.post("/api/nonconformities", json={"title": "Closed", "status": "cerrada"})
    assert r.status_code == 200 and r.json()["closed_at"] is not None
    cid = r.json()["id"]
    first = r.json()["closed_at"]
    r = api_client.put(f"/api/nonconformities/{cid}", json={"description": "keep status"})
    assert r.json()["closed_at"] == first
    r = api_client.put(f"/api/nonconformities/{cid}", json={"status": "cerrada"})
    assert r.json()["closed_at"] == first  # keeps existing
    r = api_client.put(f"/api/nonconformities/{cid}", json={"status": "en_accion"})
    assert r.json()["closed_at"] is None
    r = api_client.put(f"/api/nonconformities/{cid}", json={"description": "still null"})
    assert r.json()["closed_at"] is None
    r = api_client.put(f"/api/nonconformities/{cid}", json={"status": "cerrada"})
    assert r.json()["closed_at"] is not None
    # invalid enums/ranges
    for payload in ({"title": "N", "source": "web"}, {"title": "N", "severity": "critica"}, {"title": "N", "status": "x"}, {"title": "N", "root_cause_method": "x"}, {"title": "N", "ishikawa_category": "x"}, {"title": "N", "five_whys": "not-list"}):
        assert api_client.post("/api/nonconformities", json=payload).status_code == 422, payload


def test_audits_findings_and_cascade(api_client, fake_db):
    _seed_refs(fake_db)
    r = api_client.post("/api/audits", json={"title": "A"})
    assert r.status_code == 200 and r.json()["status"] == "planificada"
    aid = r.json()["id"]
    for field in ("title", "status"):
        assert api_client.put(f"/api/audits/{aid}", json={field: None}).status_code == 422
    r = api_client.put(f"/api/audits/{aid}", json={"scope": "s", "status": "en_curso"})
    assert r.status_code == 200 and r.json()["scope"] == "s" and r.json()["status"] == "en_curso"
    r = api_client.put(f"/api/audits/{aid}", json={"scope": None, "status": "completada"})
    assert r.json()["scope"] is None
    # list order planned_date desc (fake: nulls first like PG DESC)
    fake_db.tables["audits"].extend([
        {"id": "a1", "owner_id": "user-a", "title": "no date", "planned_date": None, "created_at": "2026-01-03T00:00:00Z"},
        {"id": "a2", "owner_id": "user-a", "title": "early", "planned_date": "2026-01-01", "created_at": "2026-01-04T00:00:00Z"},
    ])
    lst = api_client.get("/api/audits").json()
    assert [x.get("planned_date") for x in lst] == [None, None, "2026-02-01", "2026-01-01"], lst
    # findings defaults, validation, cross refs
    r = api_client.post(f"/api/audits/{aid}/findings", json={"description": "F"})
    assert r.status_code == 200
    f = r.json()
    assert f["finding_type"] == "observacion" and f["severity"] == "media" and f["status"] == "abierto" and f["audit_id"] == aid
    fid = f["id"]
    for payload in ({"description": "F", "nonconformity_id": "nc-other"}, {"description": "F", "nonconformity_id": "missing"}):
        assert api_client.post(f"/api/audits/{aid}/findings", json=payload).status_code == 404
    for payload in ({"nonconformity_id": "nc-other"}, {"nonconformity_id": "missing"}):
        assert api_client.put(f"/api/audit-findings/{fid}", json=payload).status_code == 404
    for field in ("description", "finding_type", "severity", "status"):
        assert api_client.put(f"/api/audit-findings/{fid}", json={field: None}).status_code == 422, field
    r = api_client.put(f"/api/audit-findings/{fid}", json={"aspect": "a", "evidence": "e", "nonconformity_id": "nc-own"})
    assert r.status_code == 200 and r.json()["nonconformity_id"] == "nc-own"
    r = api_client.put(f"/api/audit-findings/{fid}", json={"aspect": None, "evidence": None, "nonconformity_id": None})
    assert r.status_code == 200 and r.json()["aspect"] is None and r.json()["evidence"] is None and r.json()["nonconformity_id"] is None
    # invalid enums
    for payload in ({"description": "F", "finding_type": "x"}, {"description": "F", "severity": "x"}, {"description": "F", "status": "x"}):
        assert api_client.post(f"/api/audits/{aid}/findings", json=payload).status_code == 422
    # delete cascade: own findings removed, foreign audit findings untouched
    api_client.post(f"/api/audits/{aid}/findings", json={"description": "F2"})
    fake_db.tables["audit_findings"].append({"id": "f-foreign", "owner_id": "user-b", "audit_id": aid, "description": "weird"})
    assert api_client.delete(f"/api/audits/{aid}").status_code == 200
    remaining_ids = [x["id"] for x in fake_db.tables["audit_findings"] if x["audit_id"] == aid]
    assert remaining_ids == ["f-foreign"], remaining_ids
    assert all(x["id"] != aid for x in fake_db.tables["audits"])


def test_documents_rules(api_client, fake_db):
    _seed_refs(fake_db)
    # create defaults
    r = api_client.post("/api/documents", json={"code": "C1", "title": "Doc"})
    assert r.status_code == 200
    d = r.json()
    assert d["doc_type"] == "procedimiento" and d["version"] == "1.0" and d["status"] == "borrador" and d["approved_at"] is None
    did = d["id"]
    # explicit nulls on create
    for field in ("code", "title", "doc_type", "version", "status"):
        payload = {"code": "C", "title": "D", field: None}
        assert api_client.post("/api/documents", json=payload).status_code == 422, field
        payload2 = {field: None}
        if field != "code":
            payload2["code"] = "C"
        if field != "title":
            payload2["title"] = "D"
        assert api_client.put(f"/api/documents/{did}", json=payload2).status_code == 422, field
    # cross ref
    for pid in ("p-other", "missing"):
        assert api_client.post("/api/documents", json={"code": "X", "title": "X", "process_id": pid}).status_code == 404
        assert api_client.put(f"/api/documents/{did}", json={"process_id": pid}).status_code == 404
    assert api_client.put(f"/api/documents/{did}", json={"process_id": "p-own", "aspect": "a", "description": "d", "content": "c", "file_url": "u", "approved_by": "me", "review_date": "2026-10-10"}).status_code == 200
    r = api_client.put(f"/api/documents/{did}", json={"process_id": None, "aspect": None, "description": None, "content": None, "file_url": None, "approved_by": None, "review_date": None})
    assert r.status_code == 200 and all(r.json()[k] is None for k in ("process_id", "aspect", "description", "content", "file_url", "approved_by", "review_date"))
    # siblings same code, other code, other owner
    sib = api_client.post("/api/documents", json={"code": "C1", "title": "Sib", "status": "vigente", "approved_by": "b"}).json()
    assert sib["status"] == "vigente" and sib["approved_by"] == "b" and sib["approved_at"] is not None
    fake_db.tables["documents"].extend([
        {"id": "other-code", "owner_id": "user-a", "code": "C2", "title": "O", "status": "vigente", "version": "1.0", "doc_type": "procedimiento", "approved_at": "2026-01-01T00:00:00+00:00"},
        {"id": "other-owner", "owner_id": "user-b", "code": "C1", "title": "OO", "status": "vigente", "version": "1.0", "doc_type": "procedimiento", "approved_at": "2026-01-01T00:00:00+00:00"},
    ])
    # create vigente obsoletes same owner+code siblings preserving approved_at
    created = api_client.post("/api/documents", json={"code": "C1", "title": "New", "status": "vigente"}).json()
    rows = {x["id"]: x for x in fake_db.tables["documents"]}
    assert rows[did]["status"] == "obsoleto", rows[did]
    assert rows[sib["id"]]["status"] == "obsoleto"
    assert rows[sib["id"]]["approved_at"] == sib["approved_at"]
    assert rows["other-code"]["status"] == "vigente"
    assert rows["other-owner"]["status"] == "vigente"
    assert created["approved_at"] is not None
    # transition vigente -> borrador clears approved_at
    r = api_client.put(f"/api/documents/{created['id']}", json={"status": "borrador"})
    assert r.json()["status"] == "borrador" and r.json()["approved_at"] is None
    # -> en_revision keeps null; -> vigente sets now and obsoletes siblings
    r = api_client.put(f"/api/documents/{created['id']}", json={"status": "en_revision"})
    assert r.json()["approved_at"] is None
    r = api_client.put(f"/api/documents/{created['id']}", json={"status": "vigente", "approved_by": "boss"})
    assert r.json()["approved_at"] is not None
    rows = {x["id"]: x for x in fake_db.tables["documents"]}
    assert rows["other-owner"]["status"] == "vigente"
    # -> obsoleto preserves approved_at
    approved = r.json()["approved_at"]
    r = api_client.put(f"/api/documents/{created['id']}", json={"status": "obsoleto"})
    assert r.json()["status"] == "obsoleto" and r.json()["approved_at"] == approved
    # status not supplied keeps approved_at
    r = api_client.put(f"/api/documents/{created['id']}", json={"title": "T2"})
    assert r.json()["approved_at"] == approved
    # update code+vigente obsoletes new-code siblings
    fake_db.tables["documents"].append({"id": "sib-newcode", "owner_id": "user-a", "code": "C9", "title": "Old9", "status": "vigente", "version": "1.0", "doc_type": "procedimiento", "approved_at": "2026-01-02T00:00:00+00:00"})
    r = api_client.put(f"/api/documents/{created['id']}", json={"code": "C9", "status": "vigente"})
    assert r.status_code == 200 and r.json()["code"] == "C9"
    rows = {x["id"]: x for x in fake_db.tables["documents"]}
    assert rows["sib-newcode"]["status"] == "obsoleto" and rows["sib-newcode"]["approved_at"] == "2026-01-02T00:00:00+00:00"


def test_documents_list_and_new_version(api_client, fake_db):
    _seed_refs(fake_db)
    fake_db.tables["documents"] = [
        {"id": "d1", "owner_id": "user-a", "code": "B", "title": "B1", "version": "1.9", "status": "vigente", "doc_type": "procedimiento", "approved_by": "x", "approved_at": "2026-01-01T00:00:00+00:00", "review_date": "2026-12-01", "aspect": "asp", "process_id": "p-own", "description": "desc", "content": "cont", "file_url": "url", "created_at": "2026-01-01T00:00:00Z"},
        {"id": "d2", "owner_id": "user-a", "code": "A", "title": "A1", "version": "v2", "status": "borrador", "doc_type": "politica", "created_at": "2026-01-02T00:00:00Z"},
        {"id": "d3", "owner_id": "user-a", "code": "B", "title": "B0", "version": "1.2.3", "status": "obsoleto", "doc_type": "procedimiento", "created_at": "2026-01-03T00:00:00Z"},
        {"id": "d4", "owner_id": "user-b", "code": "A", "title": "Other", "version": "1.0", "status": "borrador", "doc_type": "procedimiento", "created_at": "2026-01-04T00:00:00Z"},
    ]
    lst = api_client.get("/api/documents").json()
    assert [x["id"] for x in lst] == ["d2", "d3", "d1"], [x["id"] for x in lst]
    # new version 1.9 -> 1.10, clone fields, null approval fields, source obsoleto keeps approved_at
    r = api_client.post("/api/documents/d1/new-version")
    assert r.status_code == 200
    nv = r.json()
    assert nv["version"] == "1.10" and nv["status"] == "borrador" and nv["code"] == "B" and nv["title"] == "B1"
    assert nv["doc_type"] == "procedimiento" and nv["aspect"] == "asp" and nv["process_id"] == "p-own" and nv["description"] == "desc" and nv["content"] == "cont" and nv["file_url"] == "url"
    assert nv["approved_by"] is None and nv["approved_at"] is None and nv["review_date"] is None
    src = [x for x in fake_db.tables["documents"] if x["id"] == "d1"][0]
    assert src["status"] == "obsoleto" and src["approved_at"] == "2026-01-01T00:00:00+00:00"
    # v2 -> v2.1 ; 1.2.3 -> 1.2.3.1
    assert api_client.post("/api/documents/d2/new-version").json()["version"] == "v2.1"
    assert api_client.post("/api/documents/d3/new-version").json()["version"] == "1.2.3.1"
    # foreign/missing 404
    assert api_client.post("/api/documents/d4/new-version").status_code == 404
    assert api_client.post("/api/documents/missing/new-version").status_code == 404


def test_suppliers_rules_and_rounding(api_client, fake_db):
    _seed_refs(fake_db)
    r = api_client.post("/api/suppliers", json={"name": "S"})
    assert r.status_code == 200
    s = r.json()
    assert s["status"] == "en_evaluacion" and s["quality_score"] == 3 and s["delivery_score"] == 3 and s["price_score"] == 3 and s["compliance_score"] == 3
    assert s["overall_score"] == 3.0 and s["performance_pct"] == 60.0
    sid = s["id"]
    for field in ("name", "quality_score", "delivery_score", "price_score", "compliance_score", "status"):
        assert api_client.put(f"/api/suppliers/{sid}", json={field: None}).status_code == 422, field
    for field in ("quality_score", "delivery_score", "price_score", "compliance_score"):
        for bad in (0, 6):
            assert api_client.post("/api/suppliers", json={"name": "S", field: bad}).status_code == 422, (field, bad)
            assert api_client.put(f"/api/suppliers/{sid}", json={field: bad}).status_code == 422, (field, bad)
    # exhaustive rounding parity against Decimal ROUND_HALF_UP
    for q, d, p, c in itertools.product(range(1, 6), repeat=4):
        body = api_client.post("/api/suppliers", json={"name": "X", "quality_score": q, "delivery_score": d, "price_score": p, "compliance_score": c}).json()
        expected_overall = float(Decimal(str((q + d + p + c) / 4)).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))
        expected_perf = float(Decimal(str(expected_overall * 20)).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))
        assert body["overall_score"] == expected_overall, (q, d, p, c, body)
        assert body["performance_pct"] == expected_perf, (q, d, p, c, body)
    # null clearing nullable fields
    r = api_client.put(f"/api/suppliers/{sid}", json={"category": "cat", "contact": "c", "evaluation_date": "2026-01-01", "next_evaluation_date": "2026-06-01", "observations": "o"})
    assert r.status_code == 200
    r = api_client.put(f"/api/suppliers/{sid}", json={"category": None, "contact": None, "evaluation_date": None, "next_evaluation_date": None, "observations": None, "name": "Renamed", "status": "homologado", "quality_score": 5})
    assert r.status_code == 200 and r.json()["category"] is None and r.json()["name"] == "Renamed" and r.json()["status"] == "homologado" and r.json()["overall_score"] == 3.5
    # list sorted name asc own only
    fake_db.tables["suppliers"].extend([
        {"id": "s2", "owner_id": "user-a", "name": "Alpha", "quality_score": 3, "delivery_score": 3, "price_score": 3, "compliance_score": 3},
        {"id": "s3", "owner_id": "user-b", "name": "Aaa", "quality_score": 3, "delivery_score": 3, "price_score": 3, "compliance_score": 3},
    ])
    names = [x["name"] for x in api_client.get("/api/suppliers").json() if x["name"] in ("Alpha", "Renamed")]
    assert names == ["Alpha", "Renamed"], names
    all_names = [x["name"] for x in api_client.get("/api/suppliers").json()]
    assert all_names == sorted(all_names), "list not name asc"
    assert "Aaa" not in all_names
