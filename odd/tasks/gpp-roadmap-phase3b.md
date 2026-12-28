# Feature: GPP roadmap Phase 3B (sites/units and public self-assessment links)

Branch: `feat/gpp-roadmap-phase3b` (from Phase 3A HEAD `288f12c`) · Delivery strategy: `ask-on-risk` · Test runners: backend `python -m compileall -q app main.py && python -m pytest -q`; frontend `npm run build` + Playwright functional/layout audit; Docker seam smoke.

## Specs

### S1 — Sites / units (multi-site catalog)
- Migration `supabase/migrations/012_roadmap_phase3b.sql` (idempotent) + `backend/supabase_schema.sql` create `sites`:
  `id UUID PK default gen_random_uuid()`, `owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE`, `name TEXT NOT NULL`, `code TEXT`, `address TEXT`, `responsible TEXT`, `status TEXT DEFAULT 'activa' CHECK IN ('activa','inactiva')`, `created_at`, `updated_at` timestamptz default now(). Index owner_id; RLS own select/insert/update/delete policies.
- Backend `/api/sites` CRUD ownership 404, list `name` asc. Defaults status `activa`; nullable fields clear on update; explicit null for `name`, `status` rejected 422; `name` min length 1; create explicit null on optional-with-default falls back to default. Delete site clears `site_id` on own evaluations and own public_links first (fake-DB cascade parity), then deletes site.
- Frontend `/sites` ("Sedes y Unidades") in sidebar Sistema (item "Sedes", Building2 icon): summary counts active/inactive, status filter, cards/table with name, code, address, responsible, status badge; create/edit modal, delete confirm (warns associations will be cleared), empty state. Guest parity.

### S2 — Evaluations with optional site linkage
- Migration 012 adds to `evaluations`: `site_id UUID REFERENCES sites(id) ON DELETE SET NULL`, `public_link_id UUID REFERENCES public_links(id) ON DELETE SET NULL`, `respondent_name TEXT`. Update base schema evaluations definition accordingly (define `public_links` before `evaluations` for FK or equivalent valid ordering; migration uses ALTER TABLE ADD COLUMN IF NOT EXISTS + DO blocks for named constraints).
- Backend `EvaluationCreate`/`EvaluationUpdate` accept optional `site_id`; non-null `site_id` must belong to owner (404); create/update store it; list/get return the new columns. Preserve existing evaluation tests/behavior.
- Frontend NewEvaluationPage: optional "Sede / unidad" selector from `/sites` (default "Sin sede"), sends `site_id`; graceful if none/loading. HistoryPage: fetch sites, show site name for evaluations with `site_id` (fallback `-`), optional badge "Pública" when `public_link_id` present; preserve existing filters/content. Guest adapter evaluations include new fields and accept validated `site_id`.

### S3 — Public self-assessment links
- Table `public_links` in migration 012 + base schema: `id UUID PK default gen_random_uuid()`, `owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE`, `token TEXT NOT NULL UNIQUE`, `label TEXT NOT NULL`, `site_id UUID REFERENCES sites(id) ON DELETE SET NULL`, `status TEXT DEFAULT 'activa' CHECK IN ('activa','revocada')`, `expires_at DATE`, `created_at`, `updated_at` timestamptz default now(). Indexes owner_id, unique token; RLS own policies.
- Owner endpoints (auth):
  - `/api/links` CRUD (`GET`, `POST`, `GET/PUT/DELETE /api/links/{id}`), ownership 404, list `created_at` desc. Create: `label` required min 1, optional `site_id` (same owner else 404), optional `expires_at`; backend generates `token` (uuid4 hex, client token ignored), status `activa`; non-null `site_id` verified. Update: label/status non-null → null rejected 422; site_id/expires_at clearable; status enum; site owner check. Every returned link includes `submissions_count` integer = count of own evaluations with `public_link_id == link.id` (0 for new rows).
  - `POST /api/links/{id}/regenerate` (auth, ownership 404): generates a new token for the link and returns the updated link (with submissions_count); old token stops resolving.
  - `DELETE /api/links/{id}` (auth, ownership 404): clears `public_link_id` on own evaluations first (fake-DB parity), then deletes link.
- Public endpoints (no auth, no owner data leaked):
  - `GET /api/public/links/{token}`: find link by token; if missing, status not `activa`, or `expires_at` is set and `< today ISO date` → 404 `Link not found`. Resolve optional site name and owner's profile `establishment_name` (best-effort; no owner id/email in response). Return:
    ```
    { "label", "establishment_name", "site_name",
      "aspects": [ { "aspect", "category": "PA"|"PO", "question" }, ... ] }
    ```
    `aspects` lists one statement per aspect in PA then PO matrix order: first question (`pregunta`) of the first category in `MATRIZ_PA`/`MATRIZ_PO`.
  - `POST /api/public/links/{token}/submit`: body `{ "respondent_name"?: str, "scores": { "<aspect>": int 0..5 } }`. Same active/not-expired check → 404. Require `scores` to contain exactly all 7 aspect keys (PA+PO) with integer values 0..5 (missing/unknown/out-of-range → 422). Build `evaluaciones_pa` / `evaluaciones_po` mapping each aspect to `{ first_question_id: score }` using the first question of each aspect in the matrices. Compute aspect pcts `(score/5)*100`; `pa_pct` = average of the 4 PA aspect pcts rounded 1; `po_pct` = average of the 3 PO aspect pcts rounded 1; `general_pct` = average of all 7 aspect pcts rounded 1 (Python `round(x,1)`). Insert evaluation with `owner_id = link.owner_id`, `establishment_name = site_name or link.label`, `site_id = link.site_id`, `public_link_id = link.id`, `respondent_name = trimmed or null`, pcts and evals maps. Return:
    ```
    { "evaluation_id", "general_pct", "pa_pct", "po_pct", "maturity_code", "maturity_label" }
    ```
    (maturity via `build_maturity(general_pct, pa_breakdown, po_breakdown)` overall code/label). Public endpoint uses `get_db()` (server-side client; production requires `SUPABASE_SERVICE_KEY`).
- Frontend:
  - `/links` ("Autoevaluación Pública") in sidebar Calidad (item "Autoevaluación", Share2 icon): summary counts active/revoked + total submissions; list links with label, site name, status badge, expiry, submissions count; actions copy public URL, open public URL, regenerate token, edit, delete; create/edit modal (label, optional site select, expires_at, status); copy URL = `${window.location.origin}/self-assessment/${token}` plus `?mode=guest` when current mode is guest; empty state. Guest parity.
  - Public route `/self-assessment/:token` outside ProtectedRoute (no sidebar/auth): loads public link; shows label/establishment/site + 7 statements (one per aspect) with 0–5 rating selector (all required) + optional respondent name; submit calls public submit; success screen shows thanks, general %, PA %, PO %, maturity code/label; invalid/revoked/expired shows clear error state; responsive/accessible. In guest mode (`?mode=guest`) uses guest adapter and a seeded active link token `demo-public-link`.
- Guest parity: state/seeds for sites (≥2), publicLinks (seeded active demo link with token `demo-public-link` + site link, maybe one revoked), evaluations new fields; guestApi supports `/sites`, `/links` (incl regenerate/counts/deletes/cascade), `/public/links/{token}` GET/submit with identical validation/template/calculation/error behavior and evaluation creation; public page works with seeded token after reload using `?mode=guest`.

### S4 — Verification & delivery
- Migration 012 idempotent with RLS on sites/public_links + evaluations columns/constraints/FKs + base schema parity; backend tests for sites/links/regenerate/public endpoints/ownership/cross-ref/validation/scoring/cascade/evaluation site fields; existing 122 tests stay green.
- Frontend build green; Playwright guest checks sites CRUD/filter, links create/copy/regenerate/delete/counts, public page submit with seeded token (`?mode=guest`) success metrics, NewEvaluation/History site display, overflow 0 at 1440/1920/390 and no console errors.
- Independent verifier: migration 012/schema/RLS on scratch PostgreSQL, ownership/cross-refs, public token security (revoked/expired/regenerated invalid, no owner leakage, exact scoring/validation), evaluation site linkage, guest/backend parity.
- Out of scope: advanced roles/invitations/approval flows, external API/webhooks/MCP, uploads/Storage, real LLM provider, full matrix public survey (public uses one statement per aspect).

## Tasks

- T1 · S1–S3(backend), migration 012/base schema, tests · delegated (gentle-ai-worker A) · done — commit `434a0a7`; migration 012 + base schema, sites/links/public endpoints, evaluation site linkage, 20 new tests (142 total green). Route trigger: parallel units in one turn; surfaces `backend/**`, `supabase/**`.
- T2 · S1–S3(frontend) pages/hooks/routes/public page/sidebar/guest parity · delegated (gentle-ai-worker B) · done — commit `4f81915`; SitesPage, LinksPage, PublicSelfAssessmentPage, NewEvaluation/History site linkage, sidebar/routes, guest parity, build green. Route trigger: parallel units in one turn; surfaces `frontend/**`.
- T3 · S4 · inline · done — parent seam review, Docker rebuild, Playwright 32/32 green (1440/1920/390 overflow=0, no console errors), independent verifier PASS with 7 regression probes added (`74ff402`; backend 149 tests green).

## Log

- L1 (2026-12-28, verbatim user request): "sigue"
- L2 Decision: next roadmap block = sites/units catalog + optional evaluation site linkage + public self-assessment links with anonymous 7-aspect form. Branch `feat/gpp-roadmap-phase3b` from `288f12c`. Remaining Phase 3 items later: advanced permissions/invitations, API/webhooks/MCP, uploads/Storage, real LLM.
- L3 Contract: exact schemas/endpoints/count/cascade/public scoring/templates in S1–S3; public endpoints never return owner_id/email and enforce active/expiry/regenerate; guest adapter mirrors all.
- L4 Verification (parent): backend compileall + 142 tests green; frontend build green; Docker local rebuilt; Playwright 32/32 checks passed (sites create/edit/delete, links create/copy URL/regenerate token/delete, public form 42 radios/7 aspects/submit 80% N4 Gestionado, invalid token error, NewEvaluation site selector, History site column, overflow 0 at 1440/1920/390, no console errors).
- L5 Independent verifier: PASS — migration 012/base schema applied twice on scratch PostgreSQL 16 (sites/public_links + 8 RLS policies + evaluations columns/named FKs, own/foreign RLS, delete cascades/set-null, auth user cascade), ownership/cross-ref/validation/coding/counts/cascade PASS, public endpoints (template aspects, active/expiry/revoked/regenerated 404, strict score validation, exact pcts/rounding/maturity, inserted evaluation fields/no owner leak/no spoofing) PASS, guest/backend parity PASS (aspects byte-equal, 69 rounding cases, scoring/validation/cascades), backend 142 tests + frontend build green. No blockers. Advisories: whitespace trimming guest vs backend direct API; guest accepts some non-string fields backend rejects 422; backend expires_at format relies on DB date; malformed body vs invalid token validation order differs; anonymous endpoint has no rate limiting/length cap on respondent_name. Added 7 verifier probes as `backend/tests/test_roadmap_phase3b_verifier.py` (backend now 149 passed). README updated with Phase 3B modules and migration 012.
