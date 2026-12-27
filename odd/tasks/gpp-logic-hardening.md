# Feature: GPP logic and functioning hardening

Branch: `feat/logic-functioning-fixes` · Delivery strategy: `ask-on-risk` · Test runners: backend `cd backend && python -m compileall -q app main.py && python -m pytest -q`; frontend `cd frontend && npm run build` + Playwright functional checks; docker seam smoke.

## Specs

### S1 — Evaluation flow works end to end
- `EvaluationWizardPage` must receive live PA/PO ratings from the step components (no stale/zero values, no lost answers when navigating steps). `PAEvaluationPage`/`POEvaluationPage` support controlled values or equivalent shared state while their standalone routes keep working.
- `NewEvaluationPage` type (`pa_only`/`po_only`/`both`) is honored by the wizard: steps and submitted `evaluaciones_pa`/`evaluaciones_po` only include selected halves; omitted half is not sent as all-zero ratings.
- Templates flow (`/evaluate/wizard?template_id=...`, `/templates`) works without a pre-existing evaluation id: wizard creates the evaluation before saving (or the originating page creates it) and never aborts with "No se encontró el ID".
- `/results` without an id resolves to the latest evaluation (or a clear empty state with link to evaluate), never "No se encontró la evaluación".
- Dead route `/evaluations/new` removed; `/evaluate/:id` routes to the working wizard; direct `/evaluate/pa` and `/evaluate/po` remain functional.
- Date-only values (`YYYY-MM-DD`) are parsed as local dates (no one-day shift in UTC-5) across dashboard, history and results.
- New evaluations store `establishment_name` (frontend sends or backend defaults from the user's profile) so history/dashboard display it.

### S2 — Session, guest mode and client state
- Logout clears React Query cache and persisted drafts; a second account never sees cached data from the previous session.
- `useAuth` handles `TOKEN_REFRESHED` and keeps the stored session updated; API responses with 401 for non-guest sessions reset auth state and send the user to `/login`.
- Guest mode (`?mode=guest`) is actually functional: frontend routes API reads/writes to a local in-memory demo dataset/store (evaluations, matrices, action plans, recommendations, templates, schedules, benchmarks, comparison, profile/preferences, calculate results) so pages work read/write in memory with the existing "cambios no se guardarán" notice, without calling auth-required backend endpoints. Guest state is cleared on logout/reset.
- Settings loads notification preferences from `/notifications/preferences` on mount (does not overwrite stored values with defaults) and invalidates `['profile']` after profile/branding save.

### S3 — Backend logic and reports
- PDF breakdown uses the real accented aspect keys from `MATRIZ_PA/PO` (never 0% due to `PLANEACION` vs `PLANEACIÓN`); PDF and Excel action-plan tables read `element`/`action`/`responsible`/`due_date` with fallbacks (`title`/`description`/`deadline`).
- Action plans: overdue and due-this-week filters exclude `completada`; update allows explicitly clearing nullable fields (e.g. `due_date: null`) using `model_fields_set`/`exclude_unset`; create/update reminder emails are sent only when a due date exists, status is not completed, and the user's `notification_preferences.action_plan_reminders` is true.
- Drafts endpoints are scoped per user (per-user directory/ownership on load and list, no absolute path leak); legacy shared drafts are not exposed to other users.
- `POST /api/notifications/test` only sends to the authenticated user's own email (or an admin's own/authorized email), never arbitrary recipient.
- Comparison returns `delta_pct: null` when the base value is 0 (instead of misleading 0.0); frontend renders `—` for null.
- Backend tests cover these behaviors deterministically.

### S4 — Schedules, edge functions and benchmarking logic
- Schedule form converts `next_due` without timezone shift (local datetime ↔ ISO round-trip preserves the chosen local time).
- Edge function `send-email`: supports `schedule_reminder` type/template; authorizes callers (authenticated caller may only send for their own `user_id`; cron/service-role invocation allowed) and keeps HTML escaping safe.
- Edge function `check-due-notifications`: requires a cron/service credential (rejects unauthenticated calls), selects real action-plan fields (`element`/`action` fallback), includes overdue and upcoming non-completed plans, sends valid `schedule_reminder` payloads for schedules, and marks sent/failed accurately.
- Cron scheduling is reproducible/conditional: new idempotent migration `008_schedule_reminders_cron.sql` schedules the daily job only when Supabase project URL/secret settings are configured (safe notices otherwise), using `pg_cron` + `pg_net`; existing 002 untouched semantics documented.
- Benchmarking: sector selector uses available sectors (`useBenchmarkSectors`) and remains visible when a sector has no data (clear empty state, user can switch back); selected sector data and aspect comparison lines use real aspect names/averages consistently; dead broken component usage cleaned up.
- ActionPlan sort handles null due dates without NaN; ComparisonPage conditional precedence fixed `(!evalAId || !evalBId)`.

### S5 — Verification and delivery
- Backend: compileall + pytest all green; frontend: `npm run build` green; Playwright functional smoke: guest mode flow, wizard PA+PO flow with live rating change, PA-only flow, results navigation, action plans, settings preferences, no console errors/no unexpected 4xx from guest mode; Docker compose smoke still healthy.
- TDD: backend logic has deterministic pytest coverage (RED observed where feasible → GREEN); frontend has no configured unit runner, so build + Playwright checks are the proportionate verification (existing exception).
- Risk lines on commits; independent verifier at feature end (high-risk items named: evaluation data logic, auth/session/client cache, reports, edge function auth/cron).
- Out of scope: production deploy to Vercel/Railway, remote Supabase migration execution, new product features.

## Tasks

- T1 · S3+S4(backend+edge) · delegated (gentle-ai-worker A) · pending — backend API logic, reports, drafts, notifications, schedules, edge functions, migration 008, pytest coverage. Surfaces: `backend/**`, `supabase/**`.
- T2 · S1+S2+S4(frontend) · delegated (gentle-ai-worker B) · pending — wizard/evaluation flow, guest demo store, auth/session cache/refresh, dates, results fallback, templates, action plan sort/clear, settings preferences, schedules timezone, benchmarking/compare UI fixes, build. Surfaces: `frontend/**`.
- T3 · S5 · inline · pending — parent seam review, commits, Playwright functional verification, independent verifier.

## Log

- L1 (2026-12-27, verbatim user request): "ahora trabaja sobre la lógica del programa y funcionamiento"
- L2 Evidence: explorer audit (session ses_d4843eac7ffemaPFvxJ9TRnchz) found 27 logic/functioning defects across evaluation flow, auth/guest/session, backend/reports, schedules/edge, benchmarking/compare. Baseline branch `feat/logic-functioning-fixes` from `e0d863b`.
- L3 Decision: split into disjoint parallel units A backend/supabase and B frontend; parent owns git, feature doc, verification. Guest mode implemented as local in-memory demo store in frontend. Backend remains auth-required. Comparison `delta_pct` nullable nullable contract consumed by frontend.
