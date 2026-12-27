# Feature: GPP hardening, Docker performance, Colmayor brand UI/UX

Branch: `feat/colmayor-brand-docker-hardening` · Delivery strategy: `ask-on-risk` · Test runners: backend `cd backend && pytest -q`; frontend `cd frontend && npm run build` (tsc + vite); docker `docker compose config` + image build smoke.

## Specs

### S1 — Aligned, reproducible data model (P0)
The repository SQL must describe the schema the backend actually uses, on a fresh install and on the existing database:
- `evaluations.owner_id UUID` FK to `auth.users(id)` (ON DELETE CASCADE), `evaluations.establishment_name TEXT`.
- `action_plans.owner_id UUID` FK to `auth.users(id)` (ON DELETE CASCADE), `action_plans.title TEXT`, `action_plans.description TEXT`, `action_plans.reminder_sent BOOLEAN DEFAULT false`.
- `profiles.notification_preferences JSONB DEFAULT '{"action_plan_reminders": true, "weekly_summary": true, "marketing": false}'::jsonb`.
- `profiles.id` linked to `auth.users(id)` and a `handle_new_user()` trigger on `auth.users` that creates the profile (id, email, full_name, establishment_name, role from metadata default `editor`) — safe/idempotent.
- RLS enabled on `profiles`, `evaluations`, `action_plans`, `evaluation_templates`, `evaluation_schedules`, `industry_benchmarks`; policies allow authenticated user to access only own rows (owner_id / id = auth.uid()); benchmarks public read; templates public read for `is_public`.
- A new idempotent migration `supabase/migrations/007_align_schema_and_rls.sql`; `supabase/migrations/006_seed_industry_benchmarks.sql` fixed so it can run (no duplicate UNIQUE key, aspect names aligned with `backend/app/api/matrices.py`); `backend/supabase_schema.sql` updated for fresh installs.
- Existing rows backfill: `owner_id` nullable for legacy rows; API must treat unowned rows as not visible except explicitly allowed.

### S2 — Tenant isolation and export security (P0)
- Every backend table operation goes through a single server-side Supabase client helper in `backend/app/core/supabase.py` using the service-role key when available (server trust boundary) with explicit ownership checks; no module-local `create_client`.
- `GET /api/evaluations` returns only the current user's evaluations (`.eq("owner_id", user["id"])`); `POST` stores `owner_id`.
- All evaluation/action-plan/template/schedule/notification reads and writes enforce ownership in code: `GET/PUT/DELETE /api/evaluations/{id}`, `GET /api/pdf/{id}`, `GET /api/export/excel/{id}`, `POST /api/templates/from-evaluation/{id}`, `GET /api/comparison/{a}/{b}`, `GET /api/recommendations?evaluation_id=`, action plan list/create/update/delete (and verify `evaluation_id` belongs to user before linking), notifications preferences.
- `GET /api/export/backup` keeps admin-only check; role is read from `profiles.role` consistently (auth dependencies/endpoints no longer rely on missing `user_metadata.role`); backend `/api/auth/signup` does not grant `owner` based on an empty profiles table race — first-user bootstrap must not be a privilege escalation (use explicit `role` default `editor` or env-configurable first owner; document).
- PDF/Excel include user branding (`logo_url`, `primary_color`, `footer_text`, profile `establishment_name`) passed through to the generator.
- `schedules/{id}/trigger` does not report success without sending; it either sends via `resend_client` (new `send_schedule_reminder`) or returns an honest error when email is disabled/not configured.
- `backend/tests/conftest.py` provides dummy required env vars so `pytest` runs; deterministic tests cover ownership guards (e.g. 404 for another user's evaluation in evaluations/pdf/export) using FastAPI TestClient with dependency overrides and mocked DB, plus existing PDF tests.

### S3 — Dockerized runtime for performance
- Root `Dockerfile` builds the FastAPI backend for production (python:3.12-slim, cached dependency layer, non-root user, `--no-cache-dir`, uvicorn with configurable workers, HEALTHCHECK on `/health`, respects `$PORT`).
- `frontend/Dockerfile` is a multi-stage build (node build → nginx-unprivileged or nginx) serving `dist/` with gzip, long immutable caching for hashed assets, no-cache for `index.html`, SPA fallback to `/index.html`, basic security headers.
- `docker-compose.yml` defines `backend` (port 8000) and `frontend` (port 8080 → container 8080) with env wiring (`VITE_API_URL` build arg, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_KEY`, `CORS_ORIGINS`) and healthchecks; `.dockerignore` files avoid copying `node_modules`, `.venv`, caches, `.git`.
- Frontend build performance: route-level code splitting (`React.lazy` + `Suspense`) so charts/pages load on demand; self-hosted fonts avoid render-blocking external Google Fonts requests.
- README.md documents local Docker and production usage; replace stale Streamlit quickstart with the actual FastAPI + React + Supabase + Docker stack.

### S4 — Colmayor brand foundation
Source of truth: `/mnt/d/Colmayor/Manual de comunicaciones y mercadeo V7.pdf` (pages 23, 25, 29, 33, 34) and provided PNG assets:
- Institutional palette (exact): navy `#172139`, teal `#108181`, lime `#B4C42C`, deep teal `#195855`, cyan `#00AEAC`, yellow `#FBBB28`, orange `#E9901E`.
- Typography: `Montserrat` for titles and body text, self-hosted WOFF2 files in `frontend/public/fonts/` (converted from the available Montserrat TTF files), loaded with `font-display: swap`.
- Brand assets: copy and optimize the provided `logo_colmayor_horizontal.png` (positive, light backgrounds), `logo_colmayor_blanco.png` (negative, dark backgrounds), `escudo_colmayor.png` into `frontend/public/brand/`; use the escudo as favicon/app icon. Never distort, recolor, add shadows, or place the logo on low-contrast backgrounds (manual p. 32).
- Tailwind/theme tokens expose the palette semantically (`colmayor.navy`, `teal`, `lime`, `deep`, `cyan`, `yellow`, `orange`; primary = navy, secondary surfaces warm neutral, accent = teal/cyan) and replace generic hardcoded slate/blue/green/red colors in components with brand tokens.
- `index.html` uses title `GPP · Colegio Mayor de Antioquia`, Spanish `lang="es"`, favicon escudo, preloaded fonts; no external font CDN.

### S5 — UI/UX redesign with institutional identity
- Visual language: institutional, editorial, high contrast; navy as primary brand surface (sidebar/header/auth panel) with negative logo, light content canvas, teal/cyan/lime accents, orange/yellow reserved for warnings/highlights; generous whitespace, clear hierarchy, scannable cards, accessible contrast (WCAG AA) and visible focus states.
- `AppShell`/`Sidebar`/`BottomNav`: brand sidebar/header with Colmayor logo (positive on light, negative on dark), product name `GPP · Gestión Por Procesos`, nav icons/labels in Spanish, institutional footer line (`Vigilada por el Ministerio de Educación Nacional` + `I.U. Colegio Mayor de Antioquia`) where layout permits.
- Auth pages (`/login`, `/signup`): split-screen brand panel (navy with negative logo and institutional tagline) + clean form card; Spanish copy consistent with existing app; guest link kept.
- Core pages (`Dashboard`, evaluaciones, resultados, planes de acción, historial, benchmarking, plantillas, programación, comparación, configuración): replace generic colors with semantic brand tokens, unify typography, cards, badges, buttons, inputs, sliders, skeletons; keep all existing routes/functionality and data-test semantics intact; fix obvious visual bugs found while restyling (e.g. hardcoded gray/green/red classes).
- Responsive mobile: bottom nav + header brand visible, touch targets ≥ 44px, tables scrollable; desktop sidebar collapsible.
- UI copy remains Spanish (existing project language); code/comments/identifiers in English.

### S6 — Verification and delivery
- `cd frontend && npm run build` passes; `cd backend && python -m compileall` passes; `cd backend && pytest -q` passes.
- `docker compose config` valid; both images build; smoke check: frontend container serves the SPA (`HTTP 200` on `/` and a deep link like `/login`), backend container answers `/health` (`{"status":"ok"}`) using dummy env.
- Risk lines recorded per change; independent verifier run at feature end because the feature names high-risk items (schema/migrations, security/guards, contracts).
- Out of scope: production deploy to Vercel/Railway (needs credentials/consent), applying migrations to remote Supabase (no DB credentials in this repo), edge-function rewrite, new product features.

### S7 — Selected design direction E (Teal bento)
The user selected proposal E of `docs/design-propuestas/index.html` ("Propuesta E · Teal bento") to apply across the whole live React app:
- Theme: content canvas `#F2F6F5`, deep teal sidebar surface (gradient `#195855 → #108181 → #172139`), white surfaces with 20px radius bento cards, lime/cyan accents, border `#DCE6E4`, Montserrat and institutional palette unchanged.
- Auth (`AuthLayout`, `/login`, `/signup`): split teal brand panel (negative logo, "Decide con datos, mejora con proceso.", numbered features, escudo watermark, institutional footer) + white form side with teal primary button (`Button` brand variant); mobile compact teal header; existing auth behavior/fields/guest link preserved.
- Shell/sidebar/bottom nav: teal gradient sidebar with white negative logo (escudo when collapsed), product lockup, white/14 active pill with lime left bar, light footer; top bar with "Panel de gestión" crumb; bottom nav active teal.
- Dashboard: bento grid — teal gradient hero card with conic gauge, 2×2 KPI cards (lime/cyan tints), recent evaluations panel, action-plan list panel, aspect bars panel; real data from evaluations/action-plans/profile APIs; existing routes/behavior preserved.
- All existing routes, hooks, API calls and Spanish UI copy remain functional; `npm run build` passes; visual check via screenshots and local app preview.

## Tasks

- T1 · S1 · delegated (gentle-ai-worker A) · done — 0fac38f + 286e4ad — schema/migrations alignment, RLS, auth trigger, seed fix, profiles FK/orphan cleanup.
- T2 · S2 · delegated (gentle-ai-worker A) · done — 0fac38f + 286e4ad — backend client centralization, ownership/IDOR fixes, auth role consistency (profiles only), PDF + Excel branding, schedule trigger honesty, pytest conftest + 31 tests.
- T3 · S3 · delegated (gentle-ai-worker B) · done — e2798c4 — backend/frontend Dockerfiles, nginx, compose, dockerignore, README stack docs (frontend lazy routes/fonts delivered with T4).
- T4 · S4+S5 · delegated (gentle-ai-worker C) · done — 398c918 + 5d761eb + f2c8954 + c00f402 — brand assets/fonts/theme tokens, UI/UX redesign, lazy routes, auth pages, institutional shell, design proposal gallery.
- T5 · S6 · inline · done — verification runs below + independent verifier recheck; feature-doc commit follows.
- T6 · S7 · inline · done — apply design direction E (Teal bento) to theme/auth/shell/dashboard and all pages via tokens; verify build + screenshots.

## Log

- L1 (2026-12-27, verbatim user request): "quiero que arranques, que dockerices la aplicación para mejorar el rendimeinto y realices un design y experiencia UI UX con la linea grafica del colegio mayor de antioquia /mnt/d/Colmayor/Manual\ de\ comunicaciones\ y\ mercadeo\ V7.pdf "D:\Colmayor\Formatos Colmayor\logo_colmayor_blanco.png"\n"D:\Colmayor\Formatos Colmayor\logo_colmayor_horizontal.png"\n"D:\Colmayor\Formatos Colmayor\escudo_colmayor.png""
- L2 Evidence: Manual V7 p.23 palette = #172139/#108181/#B4C42C/#195855/#00AEAC/#FBBB28/#E9901E; p.33 typography Montserrat (titles + body); p.29 logo variants positive color / negative color / container; p.32 forbidden uses (recolor, shadows, distortion, low-contrast backgrounds); p.34 mandatory elements include institutional logo with ®, "Vigilada por el Ministerio de Educación Nacional". Local repo: branch created from `main` at `c73c950`; prior untracked `audit-ecomapeo/`, `docs/`, modified `.atl/skill-registry.md` preserved untouched.
- L3 Decision: audit P0 scope contracted to data-model/RLS/ownership/export/auth-role/PDF-branding/schedule honesty; edge-function rewrite and remote migration application intentionally out of scope for this slice (documented in S6). Three parallel workers with disjoint edit surfaces: A="backend/**, supabase/**", B="Dockerfile, docker-compose.yml, .dockerignore, frontend/Dockerfile, frontend/nginx.conf, frontend/.dockerignore, README.md", C="frontend/**" UI/assets only (no Dockerfile/nginx). Parent owns git and verification.
- L4 Decision: TDD — backend relevant pure/HTTP logic has runnable pytest after conftest fix; frontend has no configured unit runner, so build/typecheck + Docker/HTTP smoke are the proportionate checks (exception noted). Existing test file `backend/tests/test_pdf.py` must keep passing.
- L5 (2026-12-27, verbatim user feedback): "pero no me has mostrado las propuestas de design". Response: rendered the real frontend build via Docker with mocked API data and published the design proposal gallery in `docs/design-colmayor/` (`index.html`, `propuesta-design.md`, `screens/*.png`); fixed the Dashboard gauge overlap detected in the screenshots.
- L6 Independent verifier (gentle-ai-verify, session ses_d487b3e5effedtw9ZkAvGpft9Z) initial verdicts: S1 unmet (profiles.id not linked to auth.users), S2 unmet (Excel export lacked profile branding; role fallback trusted user metadata), S3 met, S4 met, S5 unmet (sidebar group label contrast 3.72:1; ActionPlan icon buttons <44px), S6 unmet (Risk lines and task evidence missing; Docker image builds unverified offline). All blockers fixed in 286e4ad and f2c8954; verifier's durable probes added to `backend/tests/test_ownership.py` (valid PNG logo fixture, safe roles, template/schedule/backup guards).
- L7 Post-fix verification evidence: `backend`: `python -m compileall -q app main.py && pytest -q` → 31 passed; `frontend`: `npm run build` → ok (built 5.20s, lazy route chunks); PostgreSQL 16 smoke: base schema + migrations 004–007 twice idempotent, RLS enabled on 6 tables, trigger assigns `editor` despite forged metadata, unknown profile id rejected by FK, auth-user delete cascades profile, legacy guest row cleaned while valid profile kept, seed 4 PA/3 PO; `docker compose config -q` ok; images `gpp-backend:local` + `gpp-frontend:local` built; compose smoke with dummy env → `/health` 200 `{"status":"ok","version":"1.0.0"}`, `/api/matrices` 200, `/login` 200 SPA, hashed asset 200 with `Cache-Control: public, max-age=31536000, immutable`. Remote Supabase migration application and Vercel/Railway deployment remain out of scope (no credentials/consent).
- L8 Independent recheck (gentle-ai-verify, same session, HEAD bb58450): all previously reported blockers resolved — S1 MET (profiles FK + orphan cleanup + cascade verified live in PostgreSQL 16, legacy migration keeps valid data), S2 MET (Excel branding verified incl. custom color + logo; roles ignore forged metadata; 31 tests pass), S3/S4 confirmed MET/unaffected, S5 MET (8.42:1 contrast, 44px touch targets, build OK), S6 MET (Risk lines on every commit, tasks/evidence recorded, cached image compose smoke OK). No remaining blockers. Scratch paths `/tmp/gpp-recheck-JY9hMt` and `/tmp/gpp-verify-rK2Rxd` removed by parent.
- L9 Native review (gentle-ai review, RDD on): assess reported `risk: high` (`high_risk`); preflight required the intended-untracked selection (excluded pre-existing untracked work); `review.start --consent=relay` for the full 97-file branch candidate returned `lens_context_budget_exceeded` (no authority created, nothing to abandon). Per contract, this candidate must be reviewed as smaller chained commits if native review is desired. Independent verification (L7) and recheck (L8) are complete; no deploy performed.
- L10 (2026-12-27, verbatim user selection after viewing `docs/design-propuestas/index.html`): "2" — selects Propuesta 2 · Académico claro (direction B) to be implemented in the frontend.

- L11 (2026-12-27, verbatim user request): "aplica la propuesta E, aplicala a toda la aplicación y muestrame la aplicación primero en local" — supersedes L10 selection; implement direction E across the whole app and run local app preview.
- L12 Evidence (direction E): `cd frontend && npm run build` ok (4.26s); Docker image `gpp-frontend:local` rebuilt with direction E; local preview running at `http://localhost:8080` (frontend container `gpp-app-local`) against a local demo API on `:8000` with sample data; Playwright check on `/dashboard?mode=guest` rendered heading, recent evaluations and data with zero page errors; screenshots reviewed for login/dashboard/results/action-plans/settings (bento layout, teal sidebar, lime/cyan accents, institutional footer).
