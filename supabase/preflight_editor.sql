-- Read-only preflight for the Supabase SQL Editor (single SELECT, no writes).
-- Paste in the SQL Editor, verify the project name/ref in the UI, and run.
-- Expected result on a fresh project: EMPTY. Any other result means stop.
SELECT CASE
  WHEN to_regnamespace('public') IS NULL THEN 'NO_PUBLIC'
  WHEN (
    (SELECT count(*) FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public')
    + (SELECT count(*) FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public')
    + (SELECT count(*) FROM pg_type t
        JOIN pg_namespace n ON n.oid = t.typnamespace
       WHERE n.nspname = 'public' AND t.typtype IN ('e','d','r','m'))
  ) > 0
  THEN 'NON_EMPTY'
  WHEN to_regclass('supabase_migrations.schema_migrations') IS NOT NULL
  THEN 'MIGRATION_HISTORY_PRESENT'
  ELSE 'EMPTY'
END AS bootstrap_preflight;
