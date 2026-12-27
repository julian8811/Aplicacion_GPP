-- supabase/migrations/008_schedule_reminders_cron.sql
-- Idempotent daily cron for the check-due-notifications edge function using
-- pg_cron + pg_net. This migration is safe to re-run and does nothing when
-- the required project settings are missing.
--
-- Required database settings (set once, then reconnect or run the migration
-- from a new session so current_setting() sees them):
--
--   ALTER DATABASE postgres SET app.supabase_url = 'https://your-project-ref.supabase.co';
--   ALTER DATABASE postgres SET app.service_role_key = 'your-service-role-key';
--
-- Optional: the edge function also accepts CRON_SECRET, but this migration
-- uses the service-role key header so the scheduled request is authorized
-- with no extra secret. change the URL/key to match your deployment.
--
-- Relationship to 002_enable_pg_cron.sql: that migration only attempted to
-- enable pg_cron (along with commented manual examples). Its semantics are
-- intentionally left untouched; this new migration handles the guards,
-- idempotent unschedule/reschedule and pg_net call when the environment is
-- fully configured. Nothing here runs unless pg_cron and pg_net are available
-- and both app settings are present.

DO $$
DECLARE
    v_url TEXT := current_setting('app.supabase_url', true);
    v_service_key TEXT := current_setting('app.service_role_key', true);
    v_job_id BIGINT;
    v_job_sql TEXT;
BEGIN
    -- Guard extension availability before referencing cron.* / net.*.
    IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
        IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron') THEN
            CREATE EXTENSION IF NOT EXISTS pg_cron;
        ELSE
            RAISE NOTICE 'pg_cron is not available; skipping check-due-notifications schedule';
            RETURN;
        END IF;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
        IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_net') THEN
            CREATE EXTENSION IF NOT EXISTS pg_net;
        ELSE
            RAISE NOTICE 'pg_net is not available; skipping check-due-notifications schedule';
            RETURN;
        END IF;
    END IF;

    -- Only schedule when the project URL and service role key are configured.
    IF v_url IS NULL OR btrim(v_url) = ''
       OR v_service_key IS NULL OR btrim(v_service_key) = '' THEN
        RAISE NOTICE 'Skipping check-due-notifications schedule: set app.supabase_url and app.service_role_key first';
        RETURN;
    END IF;

    -- Remove any previous job with the same name so re-runs are idempotent.
    FOR v_job_id IN
        SELECT jobid FROM cron.job WHERE jobname = 'check-due-notifications'
    LOOP
        PERFORM cron.unschedule(v_job_id);
    END LOOP;

    v_url := rtrim(v_url, '/') || '/functions/v1/check-due-notifications';

    v_job_sql := format(
        $cmd$SELECT net.http_post(
            url := %L,
            headers := jsonb_build_object(
                'Content-Type', 'application/json',
                'Authorization', 'Bearer ' || %L
            ),
            body := '{}'::jsonb
        );$cmd$,
        v_url,
        v_service_key
    );

    -- Daily at 09:00 UTC.
    PERFORM cron.schedule('check-due-notifications', '0 9 * * *', v_job_sql);

    RAISE NOTICE 'Scheduled check-due-notifications daily at 09:00 UTC';
EXCEPTION
    WHEN undefined_table OR undefined_function THEN
        RAISE NOTICE 'pg_cron/pg_net schema not ready; skipping check-due-notifications schedule';
END
$$;

-- Inspect the scheduled job:
--   SELECT jobid, jobname, schedule, active FROM cron.job
--   WHERE jobname = 'check-due-notifications';
--
-- Unschedule manually:
--   SELECT cron.unschedule(jobid) FROM cron.job
--   WHERE jobname = 'check-due-notifications';
