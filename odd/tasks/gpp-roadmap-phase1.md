# Feature: GPP roadmap Phase 1 (maturity, processes, 5W2H, analytics, ISO compliance, executive reports)

Branch: `feat/gpp-roadmap-phase1` · Delivery strategy: `ask-on-risk` · Test runners: backend `python -m compileall -q app main.py && python -m pytest -q`; frontend `npm run build` + Playwright functional/layout audit; Docker seam smoke.

## Specs

### S1 — Maturity model N1–N5
- Backend enriches `GET /api/evaluations/{id}` with a `maturity` object computed from the real aspect breakdown:
  - 5 levels: N1 Inicial (0–20%), N2 Básico (>20–40%), N3 Definido (>40–60%), N4 Gestionado (>60–80%), N5 Optimizado (>80–100%).
  - `overall`: pct, level (1–5), code/label/description, next_level/next_label/gap_to_next, next_action.
  - `by_aspect`: for every PA/PO aspect present: pct, level, label, next_level, next_label, gap_to_next, next_action (from recommendation catalog).
  - Deterministic helper module `backend/app/maturity.py` + tests (boundary values, empty data).
- Frontend Results page displays maturity: global level (N1–N5), progress scale, and per-aspect cards with level, gap and next action; guest mode API returns the same shape.

### S2 — Process map / process record
- New table `processes` (id, owner_id FK auth.users cascade, name, description, category PA/PO, aspect, responsible, inputs, outputs, interactions, criticality alta/media/baja, timestamps) in migration `009_roadmap_phase1.sql` + base schema + RLS owner policies (same pattern as other tables).
- Backend CRUD `GET/POST /api/processes`, `GET/PUT/DELETE /api/processes/{id}` with ownership checks, explicit-null update clearing, validation; tests.
- Frontend new page `/processes` ("Mapa de Procesos") in sidebar under Gestión: filter by PA/PO, cards/table summarized by aspect, create/edit/delete ficha (form with all fields), criticality badges, empty state; guest adapter supports CRUD with seeded sample processes; route lazy-loaded.

### S3 — Action plans 5W2H + Kanban/Gantt + progress/evidence
- Migration 009 adds to `action_plans`: `why`, `where`, `how`, `how_much` (TEXT), `progress` INTEGER default 0 (0–100), `evidence_url` TEXT, `start_date` DATE; base schema updated.
- Backend ActionPlanCreate/Update accept new fields (progress validated 0–100, explicit nulls clearing, due/start dates), CRUD returns them; reminders/filters/ownership preserved; tests.
- Frontend ActionPlanPage:
  - create/edit form includes optional 5W2H fields, start_date, progress (0–100), evidence_url.
  - view switcher: **Tabla** (existing inline editing + new fields/progress), **Kanban** (columns Pendiente / En progreso / Completada with cards showing title, responsible, due date, progress bar, priority/criticality, evidence link; status changes work), **Gantt** (simple timeline of plans by start_date/due_date with bars and labels; resilient to missing dates).
  - guest adapter/seed supports new fields and views.
- Progreso/evidencia reflected in UI and included in exports.

### S4 — Analytical dashboard
- Dashboard adds analytics using existing evaluations/detail APIs:
  - trend line chart (general %, PA %, PO %) across evaluations sorted by date;
  - radar chart of latest evaluation aspects (PA+PO breakdown);
  - process criticality summary when processes exist + link to `/processes`; keep existing bento and maturity/priority signals.
- Uses Recharts already installed; responsive and consistent with design E; guest data renders trend/radar.

### S5 — ISO 9001 referential compliance catalog
- `backend/app/standards.py`: chapters 4–10 (Contexto, Liderazgo, Planificación, Apoyo, Operación, Evaluación del desempeño, Mejora) with referential aspect-to-chapter mapping; module computes per-chapter compliance from evaluation aspect percentages (average of mapped aspects; status Cumple/Parcial/Breja).
- Endpoint `GET /api/standards/{evaluation_id}` with owner check returning framework label `ISO 9001 (referencial)`, overall pct, chapters with mapped aspects and compliance; tests.
- Frontend new page `/compliance` ("Cumplimiento ISO") in sidebar under Gestión: evaluation selector (default latest), overall progress, chapter cards/bars with status and mapped aspects, link to results; guest adapter supports endpoint with same mapping.

### S6 — Executive reports enhancement
- PDF report includes: executive summary with maturity level and trend vs previous evaluation, maturity by aspect section, ISO compliance by chapter section, action plans with 5W2H/progress/evidence fallback fields; robust when fields/data are missing.
- Excel export adds "Madurez" and "Cumplimiento ISO" sheets, includes new action-plan columns (5W2H, progress, evidence); existing sheets remain.
- Backend tests cover new PDF/Excel sections/values; existing tests stay green.

### S7 — Verification & delivery
- Backend compileall + pytest green; frontend build green; Playwright functional checks (processes CRUD guest, action-plan Kanban/Gantt/progress/evidence, dashboard trend/radar, compliance page, results maturity) + layout audit 1920/1440/390 overflow=0; Docker backend health + frontend smoke; independent verifier for high-risk items (migration/schema, ownership/auth, report contracts).
- Out of scope this iteration: Phase 2 (risk, nonconformities/CAPA, audits, document control, suppliers/training) and Phase 3 (AI assistant, multi-site, public self-assessment links, API/webhooks/MCP). Roadmap roadmap continues after verification.

## Tasks

- T1 · S1–S3(backend), S5(backend), S6 · delegated (gentle-ai-worker A) · done — commit `ec0129f`; migration 009 + base schema, maturity/standards modules, processes API, action-plan fields, PDF/Excel additions, 19 new tests (68 total green). Route trigger: parallel units in one turn; surfaces `backend/**`, `supabase/**`.
- T2 · S1–S5(frontend) · delegated (gentle-ai-worker B) · done — commit `3683b48`; maturity section, ProcessesPage, CompliancePage, ActionPlan Kanban/Gantt/5W2H, dashboard trend/radar, sidebar/routes, guest adapter/data, build green (`npm run build`). Route trigger: parallel units in one turn; surfaces `frontend/**`.
- T3 · S7 · inline · done — parent seam review, Docker rebuild, Playwright 30/30 green (1440/1920/390 overflow=0, no console errors), independent verifier recheck PASS after fixes `f41a03e` and `3d97d78`. Verification evidence recorded in Log.

## Log

- L1 (2026-12-27, verbatim user request): "realiza la ruta de recomendación"
- L2 Decision: implement Phase 1 of the recommended roadmap (maturity N1–N5, process map/ficha, 5W2H + Kanban/Gantt/evidence, analytics dashboard, ISO referential compliance, executive reports). Phases 2 and 3 remain documented as follow-ups. Branch created from main at `d1b1ec8`.
- L3 Contract: processes ownership/RLS mirrors evaluations; `GET /api/standards/{evaluation_id}`; `GET /api/evaluations/{id}` returns `maturity`; action plan update clears explicit nulls; guest adapter mirrors all new endpoints/fields.
- L4 Verification (parent): backend 68 tests green, frontend build green, Docker local rebuilt with placeholder `VITE_SUPABASE_*` for guest mode; Playwright 30/30 checks passed (dashboard trend/radar, results maturity, processes CRUD, compliance chapters, action plan Tabla/Kanban/Gantt, overflow 0 at 1440/1920/390, no console errors). Independent verifier applied migration 008/009 twice on scratch PostgreSQL 16 with RLS/CHECK probes (PASS) and reported 4 issues.
- L5 Fix (commit `f41a03e`): process PUT rejects explicit null for name/category/criticality (422) and allows null aspect; PDF previous-evaluation trend only accepts strictly older dated rows; guest maturity/standards now mirror backend mapping, thresholds (>=75/>=50), overall averaging, recommendation strings and Python-compatible round-half-even `round1`; guest process validation returns 422 with matching defaults/nullable semantics.
- L6 Re-verification (parent): backend 70 tests green (+2 regression tests for null rejection and PDF tie/future/date-less cases); frontend build green; direct guest/backend parity probe reports 0 differences across seeded evaluations and boundary values; Docker rebuild + Playwright 30/30 green.
- L7 Independent verifier recheck: PASS — process null handling + guest adapter parity, PDF strictly-older previous-evaluation selection (tie-only/later/empty fecha → None), maturity 36/36 exact deep-equal, standards 5/5 exact deep-equal, backend compileall + 70 tests green. Remaining advisory: guest action-plan progress clamped instead of validating. Fixed in `3d97d78` (guest POST/PUT rejects non-integer/out-of-range progress with 422; PUT null clears to null) and verified with guest adapter probes; Docker rebuild + Playwright 30/30 green. Minor documented divergences left as advisory: backend accepts whitespace-only process name/empty aspect string while guest trims; invalid body on a foreign process id returns 422 in FastAPI before handler vs 404 in guest (ownership not leaked); guest POST returns 201 vs backend 200. Phases 2–3 remain follow-ups.
