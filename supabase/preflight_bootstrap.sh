#!/usr/bin/env bash
# Read-only preflight for GPP empty-project bootstrap.
# Requires DATABASE_URL and EXPECTED_PROJECT_REF. Fails closed on ambiguous
# libpq overrides/parameters, unverifiable destination, or non-empty app schema.
# Never prints URLs, credentials, hostnames or project refs; the password is
# passed to psql only through the child process environment, never argv.
set -uo pipefail

fail() {
  echo "PREFLIGHT_FAIL $1"
  exit 1
}

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SAFE_DSN=""
DB_PASSWORD=""
cleanup() {
  unset SAFE_DSN DB_PASSWORD VALIDATION OUTPUT 2>/dev/null || true
}
trap cleanup EXIT

VALIDATION="$(
  DATABASE_URL="${DATABASE_URL:-}" EXPECTED_PROJECT_REF="${EXPECTED_PROJECT_REF:-}" \
    python3 "$ROOT/supabase/preflight_validate.py" --emit-apply 2>/dev/null
)" || true

case "$VALIDATION" in
  FAIL:*) fail "${VALIDATION#FAIL:}" ;;
  OK$'\n'*)
    PAYLOAD="${VALIDATION#OK$'\n'}"
    SAFE_DSN="${PAYLOAD%%$'\n'*}"
    DB_PASSWORD="${PAYLOAD#*$'\n'}"
    if [[ "$PAYLOAD" != *$'\n'* || -z "$SAFE_DSN" || -z "$DB_PASSWORD" ]]; then
      fail validation_output_invalid
    fi
    ;;
  *) fail validation_failed ;;
esac
unset VALIDATION PAYLOAD

OUTPUT="$(
  PGPASSWORD="$DB_PASSWORD" psql "$SAFE_DSN" --no-psqlrc -Atq \
    -v ON_ERROR_STOP=1 -f "$ROOT/supabase/preflight_query.sql" 2>/dev/null
)" || fail database_unreachable
unset DB_PASSWORD SAFE_DSN

case "$OUTPUT" in
  EMPTY) ;;
  NO_PUBLIC) fail public_schema_missing ;;
  NON_EMPTY) fail schema_not_empty ;;
  MIGRATION_HISTORY_PRESENT) fail migration_history_present ;;
  *) fail schema_check_ambiguous ;;
esac

echo "PREFLIGHT_OK"
exit 0
