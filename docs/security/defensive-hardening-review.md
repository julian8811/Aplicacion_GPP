# Defensive hardening review (isolated worktree)

Branch: `feat/defensive-hardening` (base `a4bc01f`). No remote changes,
migrations, merges, credentials, installs, service changes, or deployments were
performed. Tests use local fakes/mocks only and no external network.

## Verified findings fixed

| Area | Finding | Fix |
| --- | --- | --- |
| File privacy | Uploads used `get_public_url` (public bucket URLs) | Uploads now return short-lived signed URLs from `create_signed_url`; new authenticated `GET /api/uploads/signed-url?path=...` re-issues temporary URLs after validating the object path belongs to `user.id` (strict `owner/folder/uuid.ext` format). No public URL fallback. |
| Upload DoS | Upload read the entire file before checking the 5 MiB limit | Bounded read `read(MAX_FILE_SIZE + 1)`; oversized requests fail 413 without buffering more than the limit. |
| Public routes | Public self-assessment and invitation-token endpoints had no rate limit or payload size cap; public fields had no max length | In-memory sliding-window limiter (60 req/60 s per IP/endpoint, 429 + `Retry-After`) on public link GET/submit and invitation token GET/accept; middleware rejects public JSON bodies with Content-Length > 64 KiB (413); max lengths for `respondent_name` (120), link label (200), invitation email (254), webhook name (200). |
| Webhook SSRF | Webhooks allowed HTTP, localhost/private/internal hosts, literal private IPs, URL credentials, and unbounded URLs | Shared `validate_webhook_url` requires HTTPS, rejects userinfo/whitespace/control chars, >2048 chars, invalid ports, localhost/internal hostnames, and non-global literal IPs; API returns 422; `deliver_webhook` re-validates and refuses without network (`Invalid URL`). |
| Service-role ownership | `schedules` and `templates` update/delete queries were keyed only by ID after an ownership pre-check (TOCTOU with service role) | Owner-scoped queries (`created_by = user.id`) for schedule get/update/delete/trigger and template update/delete, returning 404 for foreign/missing. Template get retains public-template access by design. Invitation acceptance update also filters `status='pendiente'`. |

## Authorization / RLS hardening (roles, invitations, guest helpers)

Local evidence (code paths + PostgreSQL 16 RLS/trigger tests with fictitious rows):

- **Profiles self-escalation via direct PostgREST (fixed):** existing
  `profiles_update_own` allowed an authenticated user to change its own `role`
  (and `email`) through the public anon key/REST; pre-015 local reproduction
  changed an editor to `admin`, which also unlocked the global admin backup
  route. `backend/supabase_schema.sql` and forward migration
  `015_harden_profile_and_invitation_roles.sql` add
  `public.guard_profiles_security_fields()` (BEFORE INSERT/UPDATE): direct
  `authenticated`/`anon` inserts are rejected and `role`/`email`/`id` updates
  raise `profiles_privileged_fields_forbidden` (42501). `service_role`/backend
  and the auth trigger keep working; normal own-field updates (full_name,
  branding) still succeed. `014_roadmap_phase3e.sql` was not modified; `015`
  was applied twice (exit 0) on a pre-015 local DB and closed the reproduction.
- **Invitation self-minting / untrusted inviter (fixed):**
  `POST /api/invitations` was manager-only in the API, but direct PostgREST
  RLS allowed any authenticated editor to insert an `owner_id=self`,
  `role=admin` invitation and then accept it via the API. Base schema and `015`
  now require `public.is_manager_role()` (profile role owner/admin) in all four
  invitation policies; `accept_invitation` also validates the invitation role
  (only admin/editor/viewer) and that the inviter's current profile role is
  owner/admin before changing any profile. Local pre-015 DB reproduced the
  editor admin self-mint; post-015 editor insertion was denied by RLS and
  backend tests reject missing/non-manager inviters and owner-role invitations.
- **Auth helpers ignored Request for viewer read-only guard (fixed):**
  `require_role` and `get_optional_user` called `get_current_user` without the
  Request, so a viewer using those helpers would bypass the read-only mutation
  guard. Both now forward Request; `get_optional_user` propagates non-401
  (e.g. 403 Read-only role) instead of swallowing it. Negative tests cover
  viewer POST/PATCH via both helpers.
- **Guest dependency hardcoded owner (fixed):** deprecated `get_guest_user()`
  returned a hardcoded `role: owner` identity (unused by routes; guest mode is
  frontend-only local adapter). It now fails closed with 401; no backend guest
  owner identity exists.
- **Owner bootstrap signup (hardened, residual):** `/api/auth/signup` now grants
  owner only if no profile with role `owner` exists yet (fails closed to editor
  if lookup fails). Residual/production blocker: it still calls Supabase admin
  `create_user` with `email_confirm: True` and matches the configured bootstrap
  email string; until Supabase Auth email verification is configured and the
  bootstrap owner is provisioned in a controlled window, an early caller knowing
  the email could claim owner. Documented rather than silently changing the
  Supabase Auth confirmation flow.
- **Frontend role trust:** UI admin gates (`AppShell`, `admin/ExportPage`) only
  display based on `/api/profiles/me` (`profile.role` returned by the backend);
  no frontend code reads `user_metadata.role` for authorization and guest mode
  uses the local `guestAdapter` only. Backend routes independently re-check
  profile role/ownership; UI checks are not trusted server-side.

## Behavior changes

- **Uploads (backend + frontend):** upload response includes `expires_in`
  (default 300 s, `UPLOAD_SIGNED_URL_TTL`, clamped 30–3600) and `url` is a
  temporary signed URL; public bucket URLs are no longer produced. The frontend
  now persists the stable private reference `gpp-storage://<path>` in
  `DocumentsPage` (`StorageFileLink.tsx` + `lib/storage.ts`) and requests a
  fresh signed URL from `GET /api/uploads/signed-url` each time the user opens
  the file. External `https://...` URLs remain direct links. Guest mode mirrors
  this with an in-memory `uploadedFiles` path→local URL map and a guest
  `GET /uploads/signed-url` endpoint (map resets on reload; demo limitation).
- **Webhooks:** only HTTPS public destinations are accepted; HTTP, localhost,
  private/link-local IPs, internal hostnames, credentials in URL, whitespace,
  and URLs >2048 chars return 422. Existing stored invalid URLs fail delivery
  with `Invalid URL` and log a failed delivery.
- **Schedules/templates:** foreign/missing schedule and template mutation requests
  now return 404 instead of 403 (existence not disclosed); private template GET
  remains 403.
- **Public limits:** bursts above 60 requests/minute from the same IP on public
  link/invitation endpoints return 429; oversized public JSON bodies (>64 KiB
  Content-Length) return 413.

## Residual risks / pending decisions

- Public rate limiting is per-process in-memory (not shared across workers or
  serverless instances, and proxy client IP behavior depends on deployment);
  use an edge/gateway limiter or shared store for production. Chunked bodies
  without `Content-Length` are not covered by the body-size middleware.
- Webhook validation rejects literal private IPs and obvious internal hostnames
  but does not perform DNS resolution at validation/delivery time (offline-safe
  choice), so DNS rebinding/public names resolving to private IPs, and HTTP
  redirects, remain residual SSRF vectors. Add egress allowlist/proxy and
  disable redirects at the HTTP client in the deployment layer.
- `GET /api/export/backup` is an intentional admin-only full backup across users
  (admin role is global, and owner/admin invitations can grant admin); if
  multi-tenant isolation is required, scope backups to an organization or
  restrict admin role assignment. After 015, ordinary users can no longer
  self-assign admin, but any genuine admin still exports all tenants' rows.
- Direct PostgREST RLS is row-owner-scoped, but `015` does not add policy-level
  foreign-key ownership checks: an authenticated client can insert its own row
  referencing another owner's parent id (for example `evaluation_id`, `site_id`,
  `audit_id`), which cannot read the foreign row but may later be affected by
  cascade deletes. Backend API routes validate FK ownership with `ensure_owned`;
  for production, either keep direct PostgREST table access disabled/revoked for
  app tables (frontend uses only backend APIs + Supabase Auth) or add owner-check
  constraints/policies per FK.
- Invitation acceptance can still be performed with a personal API token (it is
  a bearer credential equivalent to the user); reset/rotate tokens if exposed.
  `GET /api/invitations/token/{token}` exposes invited email to token holders
  by design; tokens are secrets.
- `notifications/test` lets an admin send a test email to an arbitrary address;
  it is gated by the profile role (admin) and now relies on 015 to prevent
  self-escalation, but remains a privileged capability to monitor.
- `auth/signup` owner bootstrap relies on Supabase Auth email confirmation
  settings (see above); verify email verification is enabled in the hosted
  project or provision the owner manually and clear `BOOTSTRAP_OWNER_EMAIL`.
- `GET /api/invitations/token/{token}` exposes the invited email to token
  holders by design; tokens are bearer secrets and must be shared carefully.
- Guest upload map is in-memory only; after a full reload, previously uploaded
  guest `gpp-storage://` references cannot be resolved (seeded documents still
  use external URLs). Acceptable for demo mode; persist guest metadata if needed.
- Guest webhook URL validation was aligned to the backend HTTPS/public rule
  (localhost/private literals/hostnames rejected).
- No migrations or Supabase projects were changed; Supabase account has only two
  projects (Bureau, Estudios de Patentabilidad) at the free-project limit and
  neither was used or paused.

## Empty-database bootstrap and schema verification

See `supabase/BOOTSTRAP_EMPTY.md`, `supabase/preflight_bootstrap.sh`,
`supabase/preflight_validate.py`, `supabase/preflight_query.sql`,
`supabase/preflight_guard.sql` and `supabase/bootstrap_empty.sh`. Summary:

- The consolidated canonical schema is `backend/supabase_schema.sql`; it already
  includes the final effects of legacy `001`–`005`, `007`, `009`–`014` and the
  forward authorization hardening `015` (014 untouched). For an
  empty project the exact minimal order is:
  `base schema -> 006_seed_industry_benchmarks.sql -> optional 008_schedule_reminders_cron.sql`.
- **Preflight is fail-closed and read-only:** requires non-secret
  `EXPECTED_PROJECT_REF` and a password in `DATABASE_URL`; rejects `hostaddr`,
  `service`/`servicefile`, unsafe params, duplicate/conflicting/multiple hosts,
  `PG*`/`SSL_CERT_*` environment overrides, non-`verify-full` TLS, localhost/IP/
  custom hosts and ref mismatch; derives the project ref only for
  `db.<ref>.supabase.co` or `*pooler.supabase.com` + `postgres.<ref>`; builds a
  canonical conninfo **without password** and passes the password only via
  child `PGPASSWORD` env (never argv/logs); checks public schema/migration
  history in `BEGIN READ ONLY`. Scripts print only generic reason codes.
- **SQL Editor alternative:** `preflight_editor.sql` (single read-only SELECT)
  and generated `bootstrap_empty_editor.sql` (BEGIN + guard + canonical base +
  006 + COMMIT; no cron/psql meta, generator `build_editor_bootstrap.py` with
  drift test). Identity must be verified manually in Supabase UI; fails closed
  on existing public objects at guard time; no protection against concurrent
  DDL. Locally verified empty success, non-empty fail-closed, and rollback on
  injected mid-file error.
- `bootstrap_empty.sh` runs preflight, then applies
  `preflight_guard.sql` + base schema + `006` in a single transaction with
  advisory lock; any failure rolls back.
- Added missing `004`/`005` indexes, `update_updated_at_column()` function,
  triggers and least-privilege grants to base schema; made `002` guard
  `pg_cron` and `004`/`005` idempotent.
- Immediate local checks: validator/contract 56 mocked adversarial tests pass;
  script rejects wrong destination (`project_ref_mismatch`),
  `hostaddr=127.0.0.1` divergence (`hostaddr_not_allowed`), `PGHOST` override
  (`libpq_environment_override`), missing ref and localhost without printing
  URL/credentials. Fake-psql stub tests with a fake secret confirmed the secret
  is absent from psql argv/stdout/stderr/logs and only in child `PGPASSWORD`
  environment, including a simulated psql failure that prints it to stderr.
  In separated local PostgreSQL component tests (no production bypass),
  `preflight_query.sql` returned `EMPTY`/`NON_EMPTY`; guard+base+006
  transaction succeeded on empty (21 tables/81 policies/48 indexes/3 triggers/7
  benchmarks) and rolled back on non-empty (existing table untouched).
  `preflight_editor.sql` returned `EMPTY`/`NON_EMPTY`; generated
  `bootstrap_empty_editor.sql` succeeded empty, failed closed on non-empty and
  rolled back on injected mid-file failure (0 public tables/policies remaining).
  Earlier SQL-level checks also verified minimal/full migration replay
  idempotency, metadata equality, auth trigger, RLS/grants profiles.
- **Limits:** direct/pooler TLS `verify-full` proves the endpoint certificate
  and host pattern + username convention identify the project, but no SQL
  query cryptographically proves the project ref; pooler host is shared and
  project routing relies on Supabase `postgres.<ref>` username; TLS trust
  depends on host CA store/resolver (compromised host/CA/libpq out of scope).
  Preflight and apply are separate connections: guard/advisory lock narrows but
  cannot prevent concurrent DDL from other privileged sessions; run in a
  maintenance window, no other migrations, re-run preflight before apply. SQL
  Editor path relies on manual UI project-identity verification and has the
  same concurrent-DDL limit; it also assumes the editor executes the whole file
  in one batch (verified locally with psql only). Password handling residual:
  same-user/root process-environment/shell-memory inspection is outside the
  threat model; psql may still use `~/.pgpass` if configured; scripts never
  print credentials. No real Supabase connection was attempted and no
  test-only bypass exists; pg_cron/pg_net, Storage bucket, edge functions,
  hosted auth and backups remain unverified/manual.

## Local PR integration order and auto-deployment risk

Local metadata: `#2` (`feat/gpp-roadmap-phase2` -> `main`, issue #1), `#4`
(`feat/gpp-roadmap-phase3b` -> `feat/gpp-roadmap-phase2`, issue #3), `#6`
(`feat/gpp-roadmap-phase3e` -> `feat/gpp-roadmap-phase3b`, issue #5), all OPEN,
MERGEABLE/CLEAN, 0 reviews/0 CI checks. The hardening commit is on local
`feat/defensive-hardening` based on `a4bc01f` = head of `feat/gpp-roadmap-phase3e`
(PR #6).

- **Recommended:** push `feat/defensive-hardening` and open PR #7 stacked on
  `feat/gpp-roadmap-phase3e` (chain `#2 -> #4 -> #6 -> #7`); PR #6 stays
  reviewable and the hardening commit is top-of-stack. Alternative: fast-forward
  `feat/gpp-roadmap-phase3e` with the hardening commit to include it in PR #6
  before merge. If #2/#4/#6 merge first, cherry-pick the hardening commit to
  `main` and open a follow-up PR; do not inject it into lower PRs because it
  touches the consolidated base schema/migrations.
- **Auto-deploy risk:** `main` is marked PRODUCTION. If GitHub/Vercel/Railway
  auto-deploy `main` (not verifiable locally without remote access), merging #2
  would deploy half of the stack immediately: frontend needs real `VITE_*`
  values, backend needs `SUPABASE_*`/service key/CORS, and the production DB must
  match whatever schema the merged code expects. If GPP: Healthy is truly empty,
  code querying tables before bootstrap/preflight apply will fail; if it has a
  legacy schema (no backups/migration history visible locally), the empty
  bootstrap preflight will deliberately refuse and the 009–014 migration path
  with backup is required instead. The PRs also have zero CI checks, so a merge
  is not protected by automated verification.
- **Safe local recommendation (not executed):** freeze/disable production
  auto-deploy or use preview deployments; review and stage PR chain; snapshot
  DB and decide empty-bootstrap vs legacy-migration path; configure bucket/envs;
  merge in order `#2 -> #4 -> #6 -> (#7 or folded f5f9a4d)` only after DB/env
  validation, then smoke-test production. No merge/push/deploy was performed.
- **Consolidated PR option (analyzed locally, no PR altered):** one PR to
  `main` carrying the whole stack + hardening (`main..feat/defensive-hardening`)
  has a much larger diff than any slice (all 39+ files of hardening plus the
  three roadmap slices) and would require closing/superseding #2/#4/#6, but it
  produces **one merge to `main` and therefore at most one production
  auto-deploy** instead of three intermediate production states/retargets. It
  does not eliminate the need for DB backup/bootstrap or legacy migrations, env
  vars, bucket setup or smoke tests before merge; it increases review
  all-or-nothing risk and rollback granularity. If `main` auto-deploy cannot be
  disabled, a consolidated PR merged **only after** production prerequisites is
  lower deployment-interruption risk; otherwise keep the stack (optionally with
  the hardening commit folded into #6 or stacked #7) and disable auto-deploy
  until ready. Existing PRs were not modified.

## Residual webhook and public-limit mitigations (proposed)

- **Webhooks (DNS rebinding/redirects):** static validation rejects non-HTTPS,
  credentials, localhost/internal names and non-global literal IPs, but does not
  resolve hostnames at validation/delivery time and `urllib` follows redirects.
  Proposed safe mitigation: resolve DNS at delivery with a timeout, reject any
  non-global answer and pin/connect only to approved public addresses; disable
  redirects with a no-redirect opener and revalidate any Location; optionally
  route deliveries through an egress allowlist/proxy and add per-owner domain
  allowlists, retry/backoff queue, delivery idempotency IDs and secret rotation.
- **Public limits:** current limiter is in-memory per process and keyed by
  `request.client.host` (behind a proxy all users may share the proxy IP), and
  the body cap only checks `Content-Length` (chunked bodies bypass it).
  Proposed mitigation: enforce rate limits at the edge/WAF or a shared Redis/
  Postgres counter per IP + link/invitation token; trust a configured proxy
  client-IP header only from trusted proxies; enforce streaming body byte cap at
  ASGI receive and server/proxy layer (e.g., 32–64 KiB for public JSON); add
  quotas/CAPTCHA or per-link submission limits for abuse; monitor 429/413.
- **Ownership/service-role residuals:** `GET /api/export/backup` intentionally
  exports all users' rows for admin role; decide whether to scope by tenant.
  Backend must keep `SUPABASE_SERVICE_KEY` server-only and every router must keep
  explicit owner filters because RLS is bypassed by service role. The viewer
  guard now receives Request in `require_role`/`get_optional_user` as well.
- **Storage residuals:** add MIME/type sniffing and malware scanning/quarantine,
  per-owner upload quotas, signed-URL audit logging with short TTL, and consider
  direct-to-Storage signed uploads if moving behind Vercel Functions (5 MiB
  multipart exceeds likely serverless request limits).

## Local verification

- `cd backend && python -m compileall -q app main.py`
- `cd backend && python -m pytest -q`
- New mocked coverage: `backend/tests/test_defensive_hardening.py` (Storage
  private/signed access, path ownership/traversal, bounded read, webhook SSRF
  validation/no-network rejection, public rate limiting/body/field limits,
  schedules/templates owner scoping). Existing roadmap tests were updated only
  where behavior intentionally changed (signed uploads, HTTPS-only webhooks,
  404 ownership responses).
- Reconciliation/history: local PostgreSQL 16 confirmed `base+006`,
  `base+001..015`, and `base+006` then replay `001..015` produce identical
  public-schema catalogs (diff 0; 21 tables/81 policies/3 public triggers/7
  benchmarks). SQL Editor writes no `supabase_migrations` version rows and
  cron/extensions/edge/Storage/history semantics differ; do not mark versions
  applied without per-migration evidence. An existing
  `supabase_migrations.schema_migrations` table (even 0 rows) keeps preflight/
  guard closed (`MIGRATION_HISTORY_PRESENT`/`gpp_bootstrap_migration_history_present`).
- Authorization/RLS local PostgreSQL tests (fictitious IDs): pre-015 DB
  reproduced editor→admin profile update and editor self-minted admin
  invitation; new base schema and `015` (applied twice) rejected role/email
  updates (`profiles_privileged_fields_forbidden`) and direct profile insert
  (`profiles_direct_insert_forbidden`), denied editor invitation insert (0 rows),
  allowed manager invitation insert and `service_role` role updates; own
  full_name update succeeded. New mocked tests: 390 passed (compileall 0).
- Preproduction metadata, proven-vs-unknown, dependencies/variable owners and
  next safe step: `docs/deployment/preproduction-readiness.md`.
