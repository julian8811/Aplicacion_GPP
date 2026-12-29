# GPP preproduction readiness — local/read-only assessment

Date: 2026-12-28. Only read-only local/remote metadata checks; no secrets or
variable values shown; Supabase session/API was not used (occupied by another
project); no remote/bootstrap/deploy/config changes performed.

## 2. Repository and PR metadata (read-only `gh`, GitHub API)

- Repo: `julian8811/Aplicacion_GPP`, public, default branch `main`; merge
  commit/rebase/squash allowed, auto-merge disabled, delete branch on merge
  disabled. Permission of inspected session: admin (read-only use only).
- **Branch `main`: `protected: false`**, no rulesets, no branch protection;
  no `.github/workflows` (contents API 404) and PR checks are empty.
- GitHub environments: `Production` and `tender-communication / production`
  (0 protection rules, no branch policy). Historical deployments exist from
  `vercel[bot]` and `railway-app[bot]` dated 2026-05-03 on old refs
  (`c73c950…`, `87d7f07…`, etc.); no recent deployment listed for current PR
  heads/main `d1b1ec8`. Repo hooks list count 0 (organizations/apps may use
  GitHub Apps instead of webhooks). This means an old Vercel/Railway
  integration or deployment history may exist; auto-deploy behavior cannot be
  ruled out from local data and must be checked in Vercel/Railway settings
  before any merge.
- PR metadata:

| PR | Head (12) | Base | State | Mergeable | Checks | Reviews | Labels | Auto-merge |
|---|---|---|---|---|---|---|---|---|
| #2 | `b0fd079ea48d` (`feat/gpp-roadmap-phase2`) | `main` | OPEN | MERGEABLE/CLEAN | 0 | 0 | `type:feature`, `size:exception` | false |
| #4 | `d7d0b1270cb0` (`feat/gpp-roadmap-phase3b`) | `feat/gpp-roadmap-phase2` | OPEN | MERGEABLE/CLEAN | 0 | 0 | `type:feature`, `size:exception` | false |
| #6 | `a4bc01f45f36` (`feat/gpp-roadmap-phase3e`) | `feat/gpp-roadmap-phase3b` | OPEN | MERGEABLE/CLEAN | 0 | 0 | `type:feature`, `size:exception` | false |

- Hardening commit `e749b22` is local-only on `feat/defensive-hardening` based
  on `a4bc01f` (head of `feat/gpp-roadmap-phase3e`, PR #6); not pushed/PR.

### Vercel session/projects (read-only CLI)

- Authenticated account: `montoya8811-1146` (personal scope/team
  `montoya8811-1146s-projects`).
- 58 projects inspected via paginated `vercel project ls --json`; **no project
  named GPP/Healthy**. Existing Colmayor-related projects are unrelated:
  `observatorio-geotour-colmayor`, `kit-rally-colmayor`,
  `observatorio-datos-colmayor`, `plandoc-colmayor`.
- No Vercel environment variables were read (no values); no project created or
  linked. Vercel integration could belong to another account/team or have been
  removed; cannot verify from this session.

### Supabase and identity clarification

- Not queried/modified; user session is occupied by another project. No keys,
  Auth/Storage/DB state or migration history was accessed or validated remotely.
- The user clarified that the link identified as GPP was the **Vercel project
  `estudios-patentabilidad`**, not a Supabase project; its visible content and
  source are patent-related and no connection to `Aplicacion_GPP` was tested.
  Do not assume Git is linked to that Vercel project or substitute production.
- The user reports the verified GPP Supabase project ref as
  `wkyomxxpwgkqhikmrcif`. This offline session did not connect to or
  independently validate that ref; confirm it in the dashboard before any SQL.

## 3. Local proven vs unknown

**Proven locally (offline/mocked/local PostgreSQL 16):**
- Backend: `compileall` exit 0; `pytest -q` exit 0 — **403 passed**; frontend `tsc=0`, `vite build=0`.
- Frontend: `tsc --noEmit` exit 0; `vite build` exit 0; guest functional check
  exit 0 (4/4: private `gpp-storage://` persistence, saved doc, renewed signed
  URL on open, external anchor).
- Safety tests: 56 validator/contract tests; fake-secret psql stub confirms
  password never in argv/stdout/stderr/logs, only child `PGPASSWORD` env;
  adversarial destination/ref/override/hostaddr/localhost failures; read-only
  query + transaction guard; empty-schema bootstrap with editor/psql SQL
  (21 tables, 81 policies, 48 indexes, 3 triggers, 7 benchmarks); non-empty
  fail-closed and injected mid-file rollback (0 public tables); empty
  `supabase_migrations.schema_migrations` remains fail-closed; local catalog
  reconciliation base+006 = base+001–014 = replay-after-base+006; RLS/grants/
  auth-trigger behavior with local stub auth.
- Legacy migrations `002`/`004`/`005` idempotency changes and base schema
  indexes/triggers/grants verified at SQL-component level.
- Authz/Roles: backend `/api/auth/signup` is disabled fail-closed (403, no
  Admin API call, no `email_confirm: True` bypass); initial owner only via
  explicit `public.bootstrap_owner(verified_user_id, matching_verified_email)`
  SQL function (execute revoked from PUBLIC/anon/authenticated; advisory lock;
  retries idempotent; unverified/mismatch/ambiguous/concurrent-second-owner
  fail closed; no global single-owner constraint so later explicit owner
  promotion works). Frontend `useAuth.signup` uses Supabase Auth only; no direct
  `supabase.from/rpc/storage` table calls. Invitations use atomic
  `public.accept_invitation` RPC (role grant + token consumption in one
  transaction; API tokens cannot accept; unverified invitee rejected);
  `require_role`/`get_optional_user` enforce viewer read-only with Request;
  `get_guest_user` fails closed; `/profiles/me` ignores role/email fields.
  Frontend admin visibility reads `/profiles/me` from the backend (UI gate only;
  backend enforces).

**Unknown / unverified (must not be assumed):**
- Real Supabase target identity/ref/TLS, hosted Auth email-confirmation/trigger/
  RLS/keys, real DB migration history/state, backups/PITR; the user-reported ref
  `wkyomxxpwgkqhikmrcif` was not remotely verified here. Inherited custom role
  memberships on `authenticated`/`anon` were not inspectable here.
- Real `pg_cron`/`pg_net` availability, schedule creation/execution, edge
  function deployment/DNS, `app.supabase_url`/`app.service_role_key` settings.
- Real Storage bucket creation/policies, signed URL generation/expiry,
  upload/download behavior; malware/MIME scanning/quotas.
- Vercel project creation/linking/build with real env, Node version, domain,
  Git auto-deploy; no GPP project visible.
- Backend public URL/hosting (Railway session status not rechecked; old
  railway-app[bot] deployment history exists); CORS/health on public host.
- Real LLM/Resend/Google integrations; browser Playwright CLI with expected
  browser (not downloaded); Supabase CLI/PostgREST history behavior; concurrent
  DDL/race beyond described limits.

## Dependencies and variable ownership (names only, no values)

| Dependency | Requirement / owner | Status |
|---|---|---|
| Backend hosting | Railway (root `Dockerfile` + `railway.json`) or equivalent container, HTTPS URL + `/health`; owner: backend/DevOps | Not verified; Railway login/URL unknown; old deployment records only |
| Frontend hosting | Vercel Root Directory `frontend`, `npm run build`, `dist`, Node 22.x; project create/link; owner: frontend/deployer | Account identified; no GPP project found; no deploy |
| Supabase Auth | Hosted project `GPP: Healthy` (user-reported ref `wkyomxxpwgkqhikmrcif`; verify in UI), Auth keys; profile trigger from base schema; Auth email-confirmation enabled; backend `POST /auth/signup` disabled fail-closed; initial owner via explicit `bootstrap_owner(verified_user_id, matching_email)` SQL; owner: Supabase admin | Session not used; live Auth/RLS/email-confirmation unverified; no remote validation |
| Supabase Storage | Private bucket `gpp-files` (or `SUPABASE_STORAGE_BUCKET`), 5 MiB, allowed MIME list; backend service role; owner: Supabase admin | Not created/verified |
| Edge functions | Deploy `check-due-notifications` and `send-email` (Deno imports); owner: Supabase/backend | Not deployed/verified |
| Cron | Enable `pg_cron`/`pg_net`, set `app.supabase_url`/`app.service_role_key`, run guarded `008` after edge function; owner: Supabase admin | Not verified; local skips without extensions |
| DB backup/migration mechanism | Snapshot/PITR + decide SQL Editor baseline vs CLI migration runner; apply forward `015`, `016`, then `017` on existing DBs without editing `014`–`016`; owner: DB admin/maintainer | New project has no backups; history reconciliation decision pending |

**Environment variables by service and responsible owner (values never shown):**
- **Vercel (build-time):** `VITE_API_URL` (backend URL; deployer/backend owner),
  `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (Supabase admin). Never put
  server secrets in `VITE_*`.
- **Backend runtime:** `SUPABASE_URL`, `SUPABASE_ANON_KEY`,
  `SUPABASE_SERVICE_KEY` (Supabase admin; service key secret), `CORS_ORIGINS`,
  `PORT`, `WEB_CONCURRENCY`, `VERCEL_URL`, `RAILWAY_PUBLIC_DOMAIN` (deployer),
  `SUPABASE_STORAGE_BUCKET`, `UPLOAD_SIGNED_URL_TTL` (backend owner),
  optional `LLM_API_KEY`,
  `LLM_BASE_URL`, `LLM_MODEL`, `LLM_TIMEOUT_SECONDS` (product/backend),
  `RESEND_API_KEY`, `RESEND_FROM_EMAIL` (email owner), `GOOGLE_CLIENT_ID`,
  `GOOGLE_CLIENT_SECRET` (auth owner).
- **Migration administration only:** `SUPABASE_DB_PASSWORD` (DB admin; not in
  frontend; avoid shell history/argv), or `EXPECTED_PROJECT_REF` (maintainer,
  non-secret). Apply `015_harden_profile_and_invitation_roles.sql` after `014`,
  `016_bootstrap_and_direct_access_hardening.sql` after `015`, and
  `017_reject_owner_downgrade_on_invitation.sql` after `016` on existing
  databases; never edit/history-mark 014–016 or earlier migrations. Initial owner
  is promoted only by explicit `SELECT public.bootstrap_owner('<verified-auth-user-uuid>', '<verified-email>');`
  after Supabase Auth email verification; backend `/auth/signup` is disabled.
- **Edge/cron secrets/settings:** `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, DB
  settings `app.supabase_url`, `app.service_role_key` (Supabase/email owner).

## Next minimal safe step

1. **Human verification in UI/console (no SQL):** confirm the exact project
   (GPP: Healthy/ref) and whether its `public` schema is empty; confirm whether
   a Vercel/Railway integration is currently active for this repo and
   freeze/pause production auto-deploy; decide authoritative migration mechanism
   (SQL Editor single file vs Supabase CLI history) without marking versions.
2. **Backup/snapshot plan** approved; maintenance window and no concurrent DDL.
3. Only then, in an explicitly authorized preproduction window: apply the
   chosen bootstrap/migrations, create private Storage bucket, deploy edge
   functions/configure cron, set env vars per owner matrix, deploy backend
   first, obtain HTTPS API URL, configure CORS, deploy frontend, run smoke
   tests (auth, guest, upload/signed URL, public link, MCP/token, reports) and
   verify before any `main` merge/production promotion.
4. Keep `#2/#4/#6`, `e749b22`, `215a5d6`, `9b5f0c3` untouched; decide later whether
   consolidated PR to main is preferred to avoid intermediate auto-deploys.
5. Production auth blockers: verify Supabase Auth email confirmation is enabled
   (backend `/auth/signup` is already disabled fail-closed); provision initial
   owner only via `public.bootstrap_owner` with verified auth user id/email;
   verify no custom role inherited by `authenticated`/`anon` retains GPP table
   privileges (object-scoped revokes in base/`016` cannot remove inherited
   roles); confirm `SUPABASE_SERVICE_KEY` is configured server-side (backend
   DB/Storage path); decide global admin backup scope or tenant isolation
   (documented, not changed); evaluate/rate-limit `/api/notifications/send`
   self-only mail and monitor admin `/api/notifications/test`; apply `015`/`016`/`017`
   (or fresh base) before exposing any direct anon-key access. Do not link or
   assume the Vercel `estudios-patentabilidad` project is connected to
   `Aplicacion_GPP`; verify the Supabase ref and Vercel project identity in UI.

## Isolated GPP preview plan (pending approval)

- Pin branch `feat/defensive-hardening` at `4425514` for this rehearsal.
  Build the root Dockerfile and the Vite frontend (`frontend/dist`) from the
  same revision. Use a separate Vercel project rooted at `frontend` with a
  dedicated preview origin. Leave Patentabilidad, its aliases and production
  integrations untouched. Stop if the destination or auto-deploy scope is unclear.
- Confirm a dedicated Supabase ref and backend environment. Follow
  [the empty database procedure](../../supabase/BOOTSTRAP_EMPTY.md) only if
  preflight confirms an empty target. Stop on migration history or existing
  data until the upgrade path and snapshot are confirmed. Use the service
  matrix above with preview-only values. Keep outbound mail and cron off
  until test recipients and schedules are approved.
- Configure verified test users, Auth redirect allowlist and private Storage.
  Start the backend first with the exact preview origin allowed by CORS.
  Confirm HTTPS health and build the UI against that API. Check sign-in,
  refresh, deep links and signed file access with synthetic data.
- Verify owner acceptance returns HTTP 409 with an unchanged profile and
  pending invitation. Verify editor to viewer succeeds once and replay fails.
  Stop on any cross-environment request or unexpected access.
- On failure restrict preview access, stop preview jobs and restore the last
  matching UI/API pair if compatible. For a first preview leave services
  offline. Preserve logs without secrets and the database for diagnosis.
  Require separate approval for any restore. Never reverse migrations in place.
