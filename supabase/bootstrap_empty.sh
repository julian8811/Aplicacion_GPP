#!/usr/bin/env bash
# Bootstrap an empty Supabase project for GPP (minimal canonical order).
# Requires psql, DATABASE_URL and EXPECTED_PROJECT_REF (non-secret).
# Preflight is read-only and fails closed; never prints URL/credentials and
# never passes the password in psql argv (uses child-only PGPASSWORD env).
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SAFE_DSN=""
DB_PASSWORD=""
cleanup() {
  unset SAFE_DSN DB_PASSWORD VALIDATION PAYLOAD 2>/dev/null || true
}
trap cleanup EXIT

if ! "$ROOT/supabase/preflight_bootstrap.sh"; then
  echo "Bootstrap aborted: preflight failed; no changes were made."
  exit 1
fi

# Recompute the same validated canonical DSN/password (captured only in-shell).
VALIDATION="$(
  DATABASE_URL="${DATABASE_URL:-}" EXPECTED_PROJECT_REF="${EXPECTED_PROJECT_REF:-}" \
    python3 "$ROOT/supabase/preflight_validate.py" --emit-apply 2>/dev/null
)" || true
case "$VALIDATION" in
  OK$'\n'*)
    PAYLOAD="${VALIDATION#OK$'\n'}"
    SAFE_DSN="${PAYLOAD%%$'\n'*}"
    DB_PASSWORD="${PAYLOAD#*$'\n'}"
    if [[ "$PAYLOAD" != *$'\n'* || -z "$SAFE_DSN" || -z "$DB_PASSWORD" ]]; then
      echo "Bootstrap aborted: connection validation failed."
      exit 1
    fi
    ;;
  *) echo "Bootstrap aborted: connection validation failed."; exit 1 ;;
esac
unset VALIDATION PAYLOAD

echo "[1/2] Applying canonical base schema + benchmark seed in one transaction..."
if ! PGPASSWORD="$DB_PASSWORD" psql "$SAFE_DSN" --no-psqlrc -v ON_ERROR_STOP=1 -q \
    --single-transaction \
    -f "$ROOT/supabase/preflight_guard.sql" \
    -f "$ROOT/backend/supabase_schema.sql" \
    -f "$ROOT/supabase/migrations/006_seed_industry_benchmarks.sql" >/dev/null 2>&1; then
  echo "Bootstrap failed: transaction rolled back; no partial schema applied."
  exit 1
fi

if [[ "${APPLY_CRON:-0}" == "1" ]]; then
  echo "[2/2] Applying guarded pg_cron schedule migration (008)..."
  if ! PGPASSWORD="$DB_PASSWORD" psql "$SAFE_DSN" --no-psqlrc -v ON_ERROR_STOP=1 -q \
      -f "$ROOT/supabase/migrations/008_schedule_reminders_cron.sql" >/dev/null 2>&1; then
    echo "Bootstrap failed: 008 cron migration did not complete (base schema/seed remain applied)."
    exit 1
  fi
else
  echo "[2/2] Skipping 008_schedule_reminders_cron.sql (set APPLY_CRON=1 after enabling pg_cron/pg_net, deploying the edge function and setting app.supabase_url/app.service_role_key)."
fi

echo "Bootstrap complete. Create the private Storage bucket (default gpp-files) manually/API and configure backend env vars."
