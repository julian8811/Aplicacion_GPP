# Bootstrap GPP on an empty Supabase project

Target: a brand-new/empty Supabase project (schema `public` empty, Supabase
`auth` schema and `anon`/`authenticated`/`service_role` roles present).
Do not commit connection strings or service keys.

## Exact order (minimal, no duplicated schema)

The canonical schema is `backend/supabase_schema.sql`. It already contains the
final definitions from legacy migrations `001`–`005`, `007`, `008`/`009`–`014` and the
forward hardening in `015`/`016`/`017` (tables, columns, constraints, indexes, RLS
policies, auth/profile guards, bootstrap/acceptance RPCs, updated_at triggers
and object-scoped GPP privileges). **Do not run `001`–`005`, `007`, `009`–`017`
after it on an empty project**: they would only repeat objects already present
(the base file is the consolidated schema). For an existing database: apply
`015_harden_profile_and_invitation_roles.sql` only if it has `014` but not
`015`, then apply `016_bootstrap_and_direct_access_hardening.sql`, then apply
`017_reject_owner_downgrade_on_invitation.sql`; `014`–`016` are kept unchanged.
Apply forward migrations; never edit or mark them as applied without
per-migration evidence.

1. **Backup/snapshot first** (new project has no backups). Record the Supabase
   project ref outside source control.
2. **Base schema** (idempotent; creates 21 tables, indexes, RLS, auth trigger,
   profile security guard trigger, explicit SQL bootstrap/acceptance functions,
   updated_at trigger function/triggers, and object-scoped GPP privileges):
   ```bash
   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f backend/supabase_schema.sql
   ```
   (or paste its contents in the Supabase SQL editor).
3. **Benchmark reference seed** (idempotent upsert of 7 restaurant aspects):
   ```bash
   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/006_seed_industry_benchmarks.sql
   ```
4. **Cron (optional, guarded; only when configured):**
   - Enable `pg_cron` and `pg_net` in Supabase (availability depends on plan;
     the SQL guards skip cleanly when unavailable).
   - Deploy edge function `check-due-notifications` (and `send-email` if used;
     they import Deno modules at deploy time).
   - Set database settings once (values are secrets; do not commit):
     ```sql
     ALTER DATABASE postgres SET app.supabase_url = 'https://<project-ref>.supabase.co';
     ALTER DATABASE postgres SET app.service_role_key = '<service-role-key>';
     ```
   - Reconnect and run:
     ```bash
     psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/008_schedule_reminders_cron.sql
     ```
   - Verify `SELECT jobid, jobname, schedule, active FROM cron.job WHERE jobname = 'check-due-notifications';`.
5. **Storage (manual/API; not created by SQL migrations):**
   - Create a **private** bucket named `gpp-files` (or match
     `SUPABASE_STORAGE_BUCKET`), file size limit `5 MiB`, allowed MIME types:
     `application/pdf`, `image/png`, `image/jpeg`, `image/webp`,
     `.xlsx`/`.xls`, `.docx`/`.doc`, `text/csv`, `text/plain`.
   - Keep it non-public. Uploads use the backend service-role client and the
     API returns short-lived signed URLs (`create_signed_url`); the frontend
     stores `gpp-storage://<path>` and renews URLs through
     `GET /api/uploads/signed-url`.
   - Backend requires `SUPABASE_SERVICE_KEY` for Storage and for server-side
     inserts (public self-assessment, RLS bypass with API ownership checks).
6. **Verification after apply:**
   ```sql
   SELECT count(*) AS tables FROM pg_tables WHERE schemaname = 'public';          -- 21
   SELECT count(*) AS policies FROM pg_policies WHERE schemaname = 'public';     -- 81
   SELECT count(*) AS indexes FROM pg_indexes WHERE schemaname = 'public';       -- 48
   SELECT count(*) AS benchmarks FROM industry_benchmarks;                       -- 7
   SELECT tablename, rowsecurity FROM pg_tables
     WHERE schemaname = 'public' AND rowsecurity = false;                        -- 0 rows
   ```
   Profile trigger: inserting into `auth.users` creates a `profiles` row with
   role `editor` (metadata roles are ignored). A BEFORE INSERT/UPDATE trigger
   blocks direct `authenticated`/`anon` profile inserts and changes to `role`,
   `email` or `id`; only `service_role` (backend) may change privileged fields.
   Invitation RLS requires `public.is_manager_role()` (owner/admin) in addition
   to `owner_id = auth.uid()`. The base schema omits `ALTER DEFAULT PRIVILEGES`
   and any `ON ALL TABLES/SEQUENCES` grants; it explicitly revokes privileges on
   the 21 identified GPP tables from `PUBLIC`, `anon` and `authenticated` and
   grants them to `service_role`. Foreign objects in `public` are untouched.
   `service_role` is required for backend/edge DB work (and the direct
   PostgREST table path is revoked for app tables); the frontend uses Supabase
   only for Auth. Existing pre-existing default privileges in a target project
   are not modified by `016` (verify `pg_default_acl` and inherited roles).
   Auth email confirmation must be enabled in the project; backend
   `POST /api/auth/signup` is disabled fail-closed. After a real user verifies
   their email, an operator explicitly runs:
   ```sql
   SELECT public.bootstrap_owner('<verified-auth-user-uuid>', '<verified-email>');
   ```
   as `service_role`/owner. The function fails closed for unverified/mismatched
   email, concurrent second initial owner, ambiguous multiple owners or missing
   profile; retries for the same owner return `already_owner`; later legitimate
   owners are not globally blocked (explicit service_role promotion still works).
   Invitation acceptance uses the atomic `public.accept_invitation` RPC; an
   existing `owner` is rejected (`owner_protected`/HTTP 409) without consuming
   the invitation or changing the profile; other roles keep replacement
   semantics.

## Preflight (fail-closed, read-only)

Both scripts require `DATABASE_URL` and non-secret `EXPECTED_PROJECT_REF` (the
Supabase project ref from the dashboard/URL). `preflight_bootstrap.sh` runs
before any write and fails closed with only generic reason codes; it never
prints the URL, credentials, host or ref.

What it enforces:
- Rejects any `PG*` environment variable and `SSL_CERT_FILE`/`SSL_CERT_DIR`
  (libpq/TLS overrides); rejects `hostaddr`, `service`, `servicefile`,
  `sslrootcert`, `sslcert`, `sslkey`, `sslcrl`, `options`, `requiressl`,
  `ssl`, `target_session_attrs`, `channel_binding`, `passfile` in URI/conninfo.
- Rejects duplicate/conflicting parameters, multiple hosts, unknown parameters,
  empty values, non-`postgres` dbname, invalid port/timeout, and any scheme
  other than `postgres`/`postgresql`.
- Requires explicit `sslmode=verify-full`; validates a single Supabase
  destination:
  - Direct: `db.<ref>.supabase.co` (user `postgres` or `postgres.<ref>`), or
  - Pooler: `*.pooler.supabase.com` with user `postgres.<ref>`.
  - If `supabase_migrations.schema_migrations` exists at all—even with zero
    rows—preflight returns `MIGRATION_HISTORY_PRESENT` and fails closed. The
    guard raises `gpp_bootstrap_migration_history_present`; diagnose history
    rather than assuming versions are applied or safe to mark.
  Derived ref must equal `EXPECTED_PROJECT_REF`; other hosts (localhost, IPs,
  custom domains) are rejected.
- Requires a non-empty password in `DATABASE_URL`; builds a canonical libpq
  conninfo from validated fields **without the password** and passes the
  password separately through the child-only `PGPASSWORD` environment of
  `psql` (never in argv, stdout, stderr or logs). The raw URL is not
  reinterpreted by libpq.
- Runs `preflight_query.sql` in `BEGIN READ ONLY` with
  `default_transaction_read_only=on`: fails if `public` has any relation,
  routine or user type, or if `supabase_migrations.schema_migrations` exists.

`bootstrap_empty.sh` calls the preflight, then applies guard + base schema +
`006` in a **single transaction** (`psql --single-transaction`); the
`preflight_guard.sql` DO block takes `pg_advisory_xact_lock` and re-checks the
empty schema before applying. Any failure rolls back the whole transaction.
`APPLY_CRON=1` optionally runs `008` after the base transaction.
The password is never passed as a psql argument.

### Supabase SQL Editor alternative (single self-contained SQL)

For environments where `psql` is not available, use the SQL Editor path:

1. **Verify project identity manually in the Supabase UI** (project name
   `GPP: Healthy` and project ref in the dashboard/URL; user reports the GPP
   Supabase ref as `wkyomxxpwgkqhikmrcif`, not verified from this offline
   session). SQL files cannot prove which project the SQL Editor is connected to.
   The Vercel `estudios-patentabilidad` project is a separate Vercel link, not a
   Supabase project and not confirmed connected to Aplicacion_GPP.
2. Run the read-only preflight single SELECT `supabase/preflight_editor.sql`.
   It must return `EMPTY`; stop on `NON_EMPTY` or `NO_PUBLIC`.
3. Run the generated single file `supabase/bootstrap_empty_editor.sql`:
   it contains `BEGIN;` + guard + canonical base schema + `006` seed + `COMMIT;`
   (no cron migration, no psql meta-commands). It is generated by
   `python3 supabase/build_editor_bootstrap.py`; a contract test checks drift.
   The guard fails closed with `gpp_bootstrap_schema_not_empty` if objects
   already exist at guard time; any mid-transaction error rolls back.
4. Cron (`008`) remains a separate guarded step and is not included in the
   editor file; Storage bucket creation remains manual/API.

Limits of the SQL Editor path: manual UI identity check only (no automated
project-ref verification), and the transaction guard/advisory lock cannot
prevent concurrent DDL from another privileged session between check and
execution; use a maintenance window and no concurrent migrations. It also
does not rollback if the SQL Editor itself splits/commits batches (verify the
client runs the whole file as one batch; local psql test verified transaction
rollback).

Executable wrappers:
```bash
EXPECTED_PROJECT_REF=<project-ref> DATABASE_URL="$DATABASE_URL" ./supabase/preflight_bootstrap.sh
EXPECTED_PROJECT_REF=<project-ref> DATABASE_URL="$DATABASE_URL" ./supabase/bootstrap_empty.sh
# optional after cron prerequisites: APPLY_CRON=1 ...
```

### Guarantees and limits (including races)

- **Guaranteed:** fail closed before writes on unverifiable/mismatched
  destination, libpq/TLS override, malformed/ambiguous parameters, or non-empty
  app schema/migration history; preflight is read-only; no URL/credentials are
  printed by the scripts; base schema + seed apply is atomic (rollback on
  failure) and guarded by an advisory transaction lock against other bootstrap
  runs.
- **Pooler identity limit:** public TLS `verify-full` proves the pooler hostname
  certificate, not which project the shared pooler routes to; project selection
  relies on Supabase's `postgres.<ref>` username convention. Prefer a direct
  `db.<ref>.supabase.co` connection when available. No SQL query can
  cryptographically prove the project ref in either mode.
- **TLS trust limit:** `verify-full` relies on the host's trusted CA store and
  resolver; a compromised host, CA store, libpq/OpenSSL loader, or DNS with a
  valid certificate for the Supabase hostname is outside this defense.
- **Race between check and apply:** preflight and apply are separate
  connections. Another privileged session could run DDL between them; the
  in-transaction guard narrows the window and aborts if the schema is already
  non-empty at that point, and the advisory lock serializes cooperating
  bootstrap runs, but PostgreSQL cannot lock nonexistent application tables and
  cannot prevent arbitrary concurrent DDL. Run during a maintenance window with
  no other migrations/sessions; re-run preflight immediately before applying if
  there was any delay. If another session creates objects concurrently after
  the guard, conflicts/rollback are possible; do not treat this as a
  multi-operator concurrency-safe migrator.
- The canonical conninfo with credentials is passed to `psql` as a local
  argument; the scripts suppress output, but same-machine process inspection is
  outside the covered threat model.
- No real/remote connection was made to validate success end-to-end; local
  success was verified at component level (validator mocks, local readonly
  query and local transactional guard+base apply) without adding any bypass to
  the production path.

## Local verification results (PostgreSQL 16.16 scratch, offline)

Emulated Supabase with an `auth.users` table, `auth.uid()` stub reading
`request.jwt.claim.sub`, and global roles `anon`, `authenticated`,
`service_role`.

- **Preflight validator (mocked, includes 56 tests with contract checks):**
  direct/pooler/conninfo valid paths, canonical conninfo construction without
  password, password required/returned separately, wrong ref, localhost/IP/
  custom host, `hostaddr` divergence (including `hostaddr=127.0.0.1` override),
  `service`/`servicefile`/unsafe params, duplicate/conflicting parameters,
  multiple hosts, env `PG*`/`SSL_CERT_*` overrides, missing/insecure `sslmode`,
  invalid port/timeout/dbname, pooler username/ref mismatch.
- **Adversarial script checks (no connection needed; fail-closed):**
  `wrong destination -> project_ref_mismatch`, `hostaddr divergence ->
  hostaddr_not_allowed`, `PGHOST override -> libpq_environment_override`,
  missing `EXPECTED_PROJECT_REF -> expected_project_ref_not_set`, localhost
  destination -> `destination_not_supported`; bootstrap aborted before writes
  and target schema stayed empty. Output contained no URL/credentials.
- **Password argv/env secrecy test with fake `psql` stub and fake secret:**
  preflight and bootstrap succeeded with `PREFLIGHT_OK`/completion output;
  fake secret absent from stdout/stderr and from recorded psql `argv`; present
  only in the child `PGPASSWORD` environment (asserted booleans, value never
  printed). Simulated psql failure printing the secret to stderr still yielded
  only `PREFLIGHT_FAIL database_unreachable` with no secret in script output;
  wrong-destination run never invoked psql and leaked nothing.
- **Separated local SQL component checks (direct local psql, no production
  bypass):** `preflight_query.sql` returned `EMPTY` on empty local DB and
  `NON_EMPTY` on a DB with a public table (read-only transaction);
  `preflight_guard.sql + base schema + 006` succeeded in one transaction on
  empty DB (21 tables, 81 policies, 48 indexes, 3 triggers, 7 benchmarks) and
  failed/rolled back (`gpp_bootstrap_schema_not_empty`) on non-empty DB with
  only the pre-existing table remaining.
- **SQL Editor files local PostgreSQL tests:** `preflight_editor.sql` returned
  `EMPTY` on empty and `NON_EMPTY` on non-empty (single SELECT, no writes);
  `bootstrap_empty_editor.sql` exit 0 on empty with the same 21/81/48/3/7
  counts; exit 3 with `gpp_bootstrap_schema_not_empty` on non-empty leaving
  only the existing table; an injected mid-file `SELECT 1/0` test copy exited 3
  and left 0 public tables/policies (transaction rollback verified).
- **Empty `supabase_migrations.schema_migrations` guard test:** with an empty
  `supabase_migrations.schema_migrations` table (0 rows) and empty public
  schema, `preflight_editor.sql` and `preflight_query.sql` returned
  `MIGRATION_HISTORY_PRESENT`; `preflight_guard.sql + base + 006` and
  `bootstrap_empty_editor.sql` both exited 3 with
  `gpp_bootstrap_migration_history_present`; history stayed 0 rows and public
  tables 0. The guard deliberately remains closed even for an empty history
  table until an operator diagnoses how it was created and whether history is
  authoritative.
- **Minimal schema path** `base -> 006 -> 008`, run twice: all exit 0
  (idempotent) at SQL-component level. **Full replay path** `base -> 001..017`,
  run twice: all exit 0 after making `002` guard `pg_cron`, `004`/`005`
  idempotent and adding missing indexes/triggers/grants to base schema.
  Metadata catalog dump (columns, constraints, indexes, policies, triggers,
  functions, table grants, default ACL) is identical between minimal and full
  replay (including forward migrations `015`/`016`/`017`).
- **Local reconciliation (`recon_min`, `recon_full`, `recon_replay`):**
  `base+006` catalog equals `base+001..017` and equals `base+006` followed by
  replay `001..017` (diff exit 0, 21 tables / 81 policies / 3 public triggers /
  7 benchmarks, functions/grants/default ACL compared; history schema absent in
  all three because direct psql files do not write migration versions). Section
  boundaries: app-schema equivalence only—cron extension/schedule (002/008),
  edge functions, Storage bucket, and `supabase_migrations` version rows are NOT
  equivalent.
- **Forward migration 015 (RLS/role hardening) local tests:** on a local DB
  built from the pre-015 base schema + `001..014`, an authenticated editor was
  able to update its own `profiles.role` to `admin` and insert a self-minted
  admin invitation (pre-fix reproduction). Applying `015` twice exited 0
  (idempotent); afterwards the same role/email updates exited 3 with
  `profiles_privileged_fields_forbidden`, direct profile insert exited 3 with
  `profiles_direct_insert_forbidden`, editor invitation insert exited 3
  (RLS denied, 0 rows), while manager invitation insert succeeded and
  `service_role` could still change roles. `014` diff against `215a5d6` is
  empty.
- **Grants/RLS/auth trigger checks (pre-016):** inserting two `auth.users` rows
  created profiles with role `editor`; `authenticated` saw only its own
  evaluation, plan, profile and 7 benchmarks; own insert succeeded; inserting
  another owner's evaluation was rejected by RLS; `anon` could read benchmarks
  but got `permission denied` on `evaluations`; `service_role` saw all rows.
- **016 bootstrap/direct-access local tests:** on a fresh base + pre-existing
  `pg_default_acl` and foreign existing/future table+sequence: base apply exit 0;
  `pg_default_acl` diff exit 0; foreign table/sequence privilege diff exit 0;
  `authenticated` could still read/nextval foreign existing and future objects
  (exit 0) but got `permission denied` on GPP `profiles` (exit 3) and `anon` on
  `industry_benchmarks` (exit 3); `supabase_auth_admin` inserting into
  `auth.users` created a `profiles` row with role `editor` (exit 0, no public
  table grants); `service_role` reads/updates GPP tables (exit 0). On a legacy
  pre-016 DB (`9b5f0c3` base + `001..015` with old default privileges/foreign
  objects), `016` applied twice exit 0 with `pg_default_acl` and foreign
  existing privilege diffs exit 0; future foreign table/sequence kept inherited
  privileges (effective exit 0); GPP direct access denied (exit 3); Auth trigger
  and service_role worked. Inherited custom role `gpp_inherited_reader` granted
  to `authenticated` kept effective `profiles` read (documented residual: cannot
  revoke without affecting that role; production must verify role memberships).
  `bootstrap_owner`: authenticated execute denied (exit 3); unverified
  (`email_confirmed_at NULL`) and wrong email rejected (exit 3 markers);
  verified explicit user bootstrapped (exit 0, one owner); retry `already_owner`
  (exit 0); second different concurrent target failed
  `bootstrap_owner_already_initialized` (exit 3); same-target concurrent retry
  returned `already_owner` (exit 0) with one owner; later second owner via
  `service_role` update succeeded; duplicates made the function fail closed
  `bootstrap_owner_ambiguous_state` (exit 3). `accept_invitation` RPC:
  authenticated execute denied (exit 3); unverified invitee returned
  `unverified` without consuming (exit 0, status pendiente); success granted
  role+accepted (exit 0); retry returned `invalid` (exit 0); injected
  profile-update failure exited 3 and left invitation pendiente/role unchanged;
  retry after removing failure succeeded; concurrent same-token second returned
  `invalid` and only one acceptance resulted. Editor bootstrap applied fresh
  (exit 0) with 21 tables / 81 policies / 3 triggers / 7 benchmarks and 2
  bootstrap/accept functions; direct authenticated GPP read denied (exit 3).
- **017 owner-protection local tests:** fresh base+006 and legacy pre-017 DB
  (`8c4f1ba` base + `001..016`): pre-017 owner→viewer downgrade succeeded
  (reproduced); `017` applied twice exit 0; post-017 owner→admin/editor/viewer
  returned `owner_protected` with invitation pendiente/accepted_at NULL and role
  owner; retry returned `owner_protected` with no change; non-owner
  admin→viewer and editor→editor replaced/accepted (exit 0); injected profile
  update failure exited 1 with rollback (pendiente/NULL, role editor) and retry
  accepted; concurrent promoter-to-owner transaction made accept return
  `owner_protected`/pendiente/owner; concurrent owner→editor commit allowed
  accept→viewer/aceptada; replay `base+006` vs `base+001..017` catalog/functions/
  grants/default ACL diff 0; Editor fresh 21/81/3/7/2 functions and
  `owner_protected` present; `014`–`016` diff vs `8c4f1ba` empty.
- **Limits:** no live Supabase/TLS connection was attempted (production
  preflight accepts only verified Supabase destinations; no test-only bypass
  exists), so success end-to-end on a real project is unverified. Local
  PostgreSQL has no `pg_cron`/`pg_net`; `002`/`008` exited 0 with notices and
  skipped scheduling. Storage bucket, edge functions, hosted auth, network
  latency, and backups/PITR remain unverified/manual. No remote project or
  secret was touched.

## Reconciliation with migration history and future replays

- The SQL Editor path (`base + 006`) does **not** write rows in
  `supabase_migrations.schema_migrations`; a future Supabase CLI `db push`
  against that project would see `001`–`017` as unapplied and replay them.
- Current public-schema replay is safe and catalog-identical locally (above),
  because `002` guards `pg_cron`, `004`/`005` are idempotent, and `007`/`009`–`017`
  converge. This is **not** full equivalence: `002`/`008` can create
  `pg_cron`/`pg_net` and schedule a job when extensions/settings exist in
  Supabase; edge functions/Storage are manual; history rows differ; future
  migrations may not be idempotent. Do not rely on replay as a migration
  strategy.
- **Do not manually insert/mark `001`–`017` as applied** (or run migration
  repair) without per-migration evidence of equivalence including extensions,
  cron, settings, functions and history—do not edit remote history.
- Choose one authoritative mechanism before future schema changes: use the
  Supabase CLI migration runner on managed environments (which records versions
  itself), or keep the SQL Editor baseline explicitly unmanaged and block
  `db push` until a reviewed baseline decision is made. A preexisting
  `supabase_migrations.schema_migrations` table—even empty—keeps this bootstrap
  guard **closed** until diagnosed.
- Note the reconciliation above was at SQL component level with direct psql;
  real Supabase CLI history behavior was not exercised and no remote history
  was modified.

## Notes on legacy migrations (for existing databases only)

- `002_enable_pg_cron.sql` now checks `pg_available_extensions` and skips with a
  notice if `pg_cron` is unavailable.
- `004_add_templates_table.sql` and `005_add_schedules_table.sql` use
  `IF NOT EXISTS`/`DROP ... IF EXISTS` for indexes, policies and triggers so a
  full replay is safe.
- `004`/`005` old template/schedule policy names are still dropped by `007`;
  that is why the minimal empty path does not run them.
- `009`–`014` remain additive migrations for databases created before the
  consolidated base schema; they are already represented in
  `backend/supabase_schema.sql` and are idempotent on an empty project only as
  replay compatibility, not required after the base file.
- `015_harden_profile_and_invitation_roles.sql` is forward-only and idempotent;
  it does not edit `014`. Existing databases that already ran `014` must apply
  `015`, then `016`, then `017`. `016_bootstrap_and_direct_access_hardening.sql` is also
  forward-only/idempotent: it adds explicit `bootstrap_owner` and atomic
  `accept_invitation` functions and revokes direct PostgREST privileges on the
  identified GPP tables only from PUBLIC/anon/authenticated (service_role
  granted). It does not change existing default privileges, schema usage,
  sequences or foreign objects. `GRANT`/`REVOKE` apply only to listed GPP
  tables; any custom role inherited by `authenticated`/`anon` or pre-existing
  GPP grants from other roles require manual review (documented block).
- `017_reject_owner_downgrade_on_invitation.sql` only replaces the acceptance
  function/ACL; it rejects current owner without consuming, keeps replacement
  for other roles and preserves `014`–`016`. See
  `docs/security/defensive-hardening-review.md` for residual limitations.
