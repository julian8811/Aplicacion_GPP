-- Transaction-scoped bootstrap guard. Must run inside the same transaction as
-- the base schema/seed apply (bootstrap_empty.sh --single-transaction).
-- Fails closed if the public schema already has objects or migration history.
DO $$
DECLARE
    object_count BIGINT;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtext('gpp.bootstrap_empty'));

    IF to_regnamespace('public') IS NULL THEN
        RAISE EXCEPTION 'gpp_bootstrap_public_schema_missing';
    END IF;

    SELECT
        (SELECT count(*) FROM pg_class c
          JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public')
      + (SELECT count(*) FROM pg_proc p
          JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public')
      + (SELECT count(*) FROM pg_type t
          JOIN pg_namespace n ON n.oid = t.typnamespace
         WHERE n.nspname = 'public' AND t.typtype IN ('e','d','r','m'))
      INTO object_count;

    IF object_count > 0 THEN
        RAISE EXCEPTION 'gpp_bootstrap_schema_not_empty';
    END IF;
    -- Existing migration history (even an empty schema_migrations table) is
    -- undiagnosed state: keep the guard closed rather than guessing whether
    -- versions were applied or can be safely replayed/marked.
    IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
        RAISE EXCEPTION 'gpp_bootstrap_migration_history_present';
    END IF;
END
$$;
