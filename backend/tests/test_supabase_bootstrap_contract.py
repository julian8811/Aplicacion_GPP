"""Static contract checks for the empty-Supabase bootstrap sequence."""
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
SCHEMA = (REPO / "backend/supabase_schema.sql").read_text()
MIGRATIONS = REPO / "supabase/migrations"


def test_base_schema_contains_all_tables_and_rls():
    tables = [
        "profiles",
        "sites",
        "public_links",
        "api_tokens",
        "webhooks",
        "webhook_deliveries",
        "invitations",
        "evaluations",
        "processes",
        "action_plans",
        "evaluation_templates",
        "evaluation_schedules",
        "industry_benchmarks",
        "audits",
        "nonconformities",
        "audit_findings",
        "risks",
        "documents",
        "suppliers",
        "document_acknowledgments",
        "training_records",
    ]
    for table in tables:
        assert f"CREATE TABLE IF NOT EXISTS {table} (" in SCHEMA, table
        assert f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY;" in SCHEMA, table
    assert "DROP POLICY IF EXISTS" in SCHEMA
    assert SCHEMA.count("CREATE POLICY ") >= 80


def test_base_schema_has_triggers_indexes_and_grants():
    assert "CREATE OR REPLACE FUNCTION public.handle_new_user()" in SCHEMA
    assert "CREATE TRIGGER on_auth_user_created" in SCHEMA
    assert "CREATE OR REPLACE FUNCTION public.guard_profiles_security_fields()" in SCHEMA
    assert "CREATE TRIGGER guard_profiles_security_fields" in SCHEMA
    assert "CREATE OR REPLACE FUNCTION public.is_manager_role()" in SCHEMA
    assert "CREATE OR REPLACE FUNCTION public.update_updated_at_column()" in SCHEMA
    assert "DROP TRIGGER IF EXISTS update_evaluation_templates_updated_at" in SCHEMA
    assert "DROP TRIGGER IF EXISTS update_evaluation_schedules_updated_at" in SCHEMA
    assert "CREATE INDEX IF NOT EXISTS idx_templates_created_by" in SCHEMA
    assert "CREATE INDEX IF NOT EXISTS idx_templates_is_public" in SCHEMA
    assert "CREATE INDEX IF NOT EXISTS idx_evaluation_schedules_next_due" in SCHEMA
    assert "CREATE INDEX IF NOT EXISTS idx_evaluation_schedules_created_by" in SCHEMA
    assert "GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;" in SCHEMA
    assert "REVOKE ALL PRIVILEGES ON TABLE" in SCHEMA
    assert "FROM PUBLIC, anon, authenticated;" in SCHEMA
    assert "GRANT ALL PRIVILEGES ON TABLE" in SCHEMA
    assert "TO service_role;" in SCHEMA
    # Fresh base schema must not create global ON ALL grants/default privileges
    # affecting foreign or future objects.
    assert "ON ALL TABLES IN SCHEMA public" not in SCHEMA
    assert "ON ALL SEQUENCES IN SCHEMA public" not in SCHEMA
    assert "ALTER DEFAULT PRIVILEGES" not in SCHEMA
    assert "CREATE OR REPLACE FUNCTION public.bootstrap_owner(" in SCHEMA
    assert "CREATE OR REPLACE FUNCTION public.accept_invitation(" in SCHEMA
    assert "REVOKE ALL ON FUNCTION public.bootstrap_owner(uuid, text) FROM PUBLIC, anon, authenticated;" in SCHEMA
    assert "REVOKE ALL ON FUNCTION public.accept_invitation(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;" in SCHEMA
    assert "GRANT EXECUTE ON FUNCTION public.bootstrap_owner(uuid, text) TO service_role;" in SCHEMA
    assert "GRANT EXECUTE ON FUNCTION public.accept_invitation(uuid, uuid, text, text) TO service_role;" in SCHEMA


def test_seed_and_legacy_migrations_are_safe_for_replay():
    seed = (MIGRATIONS / "006_seed_industry_benchmarks.sql").read_text()
    assert "ON CONFLICT (sector, category, aspect) DO UPDATE" in seed
    assert "DROP POLICY IF EXISTS" in seed

    cron = (MIGRATIONS / "002_enable_pg_cron.sql").read_text()
    assert "pg_available_extensions" in cron
    assert "CREATE EXTENSION IF NOT EXISTS pg_cron" in cron  # guarded inside IF

    cron_job = (MIGRATIONS / "008_schedule_reminders_cron.sql").read_text()
    assert "pg_cron" in cron_job and "pg_net" in cron_job
    assert "app.supabase_url" in cron_job and "app.service_role_key" in cron_job
    assert "Skipping check-due-notifications" in cron_job

    templates = (MIGRATIONS / "004_add_templates_table.sql").read_text()
    assert "CREATE INDEX IF NOT EXISTS idx_templates_created_by" in templates
    assert "DROP POLICY IF EXISTS \"Users can view own templates\"" in templates
    assert "DROP TRIGGER IF EXISTS update_evaluation_templates_updated_at" in templates

    schedules = (MIGRATIONS / "005_add_schedules_table.sql").read_text()
    assert "CREATE INDEX IF NOT EXISTS idx_evaluation_schedules_next_due" in schedules
    assert "DROP POLICY IF EXISTS \"Users can view own schedules\"" in schedules
    assert "DROP TRIGGER IF EXISTS update_evaluation_schedules_updated_at" in schedules

    hardening = (
        MIGRATIONS / "015_harden_profile_and_invitation_roles.sql"
    ).read_text()
    assert "CREATE OR REPLACE FUNCTION public.guard_profiles_security_fields()" in hardening
    assert "CREATE OR REPLACE FUNCTION public.is_manager_role()" in hardening
    assert 'DROP POLICY IF EXISTS "invitations_insert_own" ON public.invitations;' in hardening
    assert "public.is_manager_role()" in hardening

    hardening_016 = (
        MIGRATIONS / "016_bootstrap_and_direct_access_hardening.sql"
    ).read_text()
    assert "CREATE OR REPLACE FUNCTION public.bootstrap_owner(" in hardening_016
    assert "bootstrap_owner_email_not_verified" in hardening_016
    assert "bootstrap_owner_ambiguous_state" in hardening_016
    assert "pg_advisory_xact_lock" in hardening_016
    assert "CREATE OR REPLACE FUNCTION public.accept_invitation(" in hardening_016
    assert "FROM PUBLIC, anon, authenticated;" in hardening_016
    assert "TO service_role;" in hardening_016
    assert "ON ALL TABLES IN SCHEMA public" not in hardening_016
    assert "ON ALL SEQUENCES IN SCHEMA public" not in hardening_016
    assert "ALTER DEFAULT PRIVILEGES" not in hardening_016
    assert "REVOKE USAGE ON SCHEMA" not in hardening_016
    assert "profiles_single_owner_idx" not in hardening_016

    hardening_017 = (
        MIGRATIONS / "017_reject_owner_downgrade_on_invitation.sql"
    ).read_text()
    assert "CREATE OR REPLACE FUNCTION public.accept_invitation(" in hardening_017
    assert "owner_protected" in hardening_017
    assert "FROM public.profiles p" in hardening_017
    assert "REVOKE ALL ON FUNCTION public.accept_invitation(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;" in hardening_017
    assert "GRANT EXECUTE ON FUNCTION public.accept_invitation(uuid, uuid, text, text) TO service_role;" in hardening_017
    assert "ON ALL TABLES IN SCHEMA public" not in hardening_017
    assert "ON ALL SEQUENCES IN SCHEMA public" not in hardening_017
    assert "ALTER DEFAULT PRIVILEGES" not in hardening_017
    assert "REVOKE USAGE ON SCHEMA" not in hardening_017
    assert "REVOKE ALL PRIVILEGES ON TABLE" not in hardening_017
    assert "owner_protected" in SCHEMA


def test_bootstrap_docs_and_script_exist():
    assert (REPO / "supabase/BOOTSTRAP_EMPTY.md").is_file()
    script = REPO / "supabase/bootstrap_empty.sh"
    assert script.is_file()
    text = script.read_text()
    assert "backend/supabase_schema.sql" in text
    assert "006_seed_industry_benchmarks.sql" in text
    assert "008_schedule_reminders_cron.sql" in text
    assert "APPLY_CRON" in text
    assert "preflight_bootstrap.sh" in text
    assert "preflight_guard.sql" in text
    assert "--single-transaction" in text

    preflight = REPO / "supabase/preflight_bootstrap.sh"
    assert preflight.is_file()
    preflight_text = preflight.read_text()
    assert "preflight_validate.py" in preflight_text
    assert "preflight_query.sql" in preflight_text
    assert "PREFLIGHT_FAIL" in preflight_text
    assert "MIGRATION_HISTORY_PRESENT) fail migration_history_present" in preflight_text
    assert 'PGPASSWORD="$DB_PASSWORD" psql "$SAFE_DSN"' in preflight_text
    assert 'psql "$SAFE_DSN" --no-psqlrc' not in preflight_text.replace(
        'PGPASSWORD="$DB_PASSWORD" psql "$SAFE_DSN" --no-psqlrc', ""
    )

    bootstrap_text = script.read_text()
    assert 'PGPASSWORD="$DB_PASSWORD" psql "$SAFE_DSN"' in bootstrap_text
    assert "--emit-apply" in bootstrap_text

    validator = REPO / "supabase/preflight_validate.py"
    assert validator.is_file()
    validator_text = validator.read_text()
    assert "hostaddr" in validator_text
    assert "verify-full" in validator_text
    assert "libpq_environment_override" in validator_text
    assert "project_ref_mismatch" in validator_text
    assert "build_canonical_conninfo(params)" in validator_text
    assert "password is supplied via env" in validator_text

    guard = REPO / "supabase/preflight_guard.sql"
    assert guard.is_file()
    guard_text = guard.read_text()
    assert "pg_advisory_xact_lock" in guard_text
    assert "gpp_bootstrap_schema_not_empty" in guard_text
    assert "gpp_bootstrap_migration_history_present" in guard_text

    query = REPO / "supabase/preflight_query.sql"
    assert query.is_file()
    query_text = query.read_text()
    assert "BEGIN READ ONLY" in query_text
    assert "NON_EMPTY" in query_text and "EMPTY" in query_text
    assert "MIGRATION_HISTORY_PRESENT" in query_text

    editor_preflight = REPO / "supabase/preflight_editor.sql"
    assert editor_preflight.is_file()
    editor_preflight_text = editor_preflight.read_text()
    assert "bootstrap_preflight" in editor_preflight_text
    assert "NON_EMPTY" in editor_preflight_text and "EMPTY" in editor_preflight_text
    assert "MIGRATION_HISTORY_PRESENT" in editor_preflight_text
    assert "INSERT" not in editor_preflight_text.upper()
    assert "UPDATE" not in editor_preflight_text.upper()
    assert "DELETE" not in editor_preflight_text.upper()


def test_generated_editor_bootstrap_is_self_contained_and_in_sync():
    import importlib.util

    spec = importlib.util.spec_from_file_location(
        "build_editor_bootstrap", REPO / "supabase/build_editor_bootstrap.py"
    )
    generator = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(generator)
    generated = generator.build_content()
    committed = (REPO / "supabase/bootstrap_empty_editor.sql").read_text()
    assert committed == generated
    assert committed.lstrip().startswith("-- GPP empty Supabase bootstrap")
    assert "BEGIN;" in committed and committed.rstrip().endswith("COMMIT;")
    assert "gpp_bootstrap_schema_not_empty" in committed
    assert "gpp_bootstrap_migration_history_present" in committed
    assert "CREATE TABLE IF NOT EXISTS profiles" in committed
    assert "INSERT INTO industry_benchmarks" in committed
    assert "check-due-notifications" not in committed
    for line in committed.splitlines():
        assert not line.lstrip().startswith("\\"), "psql meta-command in editor SQL"
