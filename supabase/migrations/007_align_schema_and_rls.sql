-- supabase/migrations/007_align_schema_and_rls.sql
-- Align persisted schema with backend usage, add auth trigger, and enforce
-- tenant isolation with idempotent RLS policies.
-- Safe to run on an existing database and on a fresh install.

-- ---------------------------------------------------------------------------
-- 1. evaluations: ownership + establishment name
-- ---------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.evaluations
    ADD COLUMN IF NOT EXISTS owner_id UUID,
    ADD COLUMN IF NOT EXISTS establishment_name TEXT;

DO $$
BEGIN
    IF to_regclass('public.evaluations') IS NOT NULL
       AND NOT EXISTS (
           SELECT 1
           FROM pg_constraint c
           JOIN pg_attribute a
             ON a.attrelid = c.conrelid
            AND a.attnum = ANY(c.conkey)
           WHERE c.conrelid = 'public.evaluations'::regclass
             AND c.contype = 'f'
             AND a.attname = 'owner_id'
       ) THEN
        ALTER TABLE public.evaluations
            ADD CONSTRAINT evaluations_owner_id_fkey
            FOREIGN KEY (owner_id) REFERENCES auth.users(id) ON DELETE CASCADE;
    END IF;
END
$$;

-- ---------------------------------------------------------------------------
-- 2. action_plans: ownership + title/description/reminder_sent
-- ---------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.action_plans
    ADD COLUMN IF NOT EXISTS owner_id UUID,
    ADD COLUMN IF NOT EXISTS title TEXT,
    ADD COLUMN IF NOT EXISTS description TEXT,
    ADD COLUMN IF NOT EXISTS reminder_sent BOOLEAN DEFAULT false;

DO $$
BEGIN
    IF to_regclass('public.action_plans') IS NOT NULL
       AND NOT EXISTS (
           SELECT 1
           FROM pg_constraint c
           JOIN pg_attribute a
             ON a.attrelid = c.conrelid
            AND a.attnum = ANY(c.conkey)
           WHERE c.conrelid = 'public.action_plans'::regclass
             AND c.contype = 'f'
             AND a.attname = 'owner_id'
       ) THEN
        ALTER TABLE public.action_plans
            ADD CONSTRAINT action_plans_owner_id_fkey
            FOREIGN KEY (owner_id) REFERENCES auth.users(id) ON DELETE CASCADE;
    END IF;
END
$$;

-- ---------------------------------------------------------------------------
-- 3. profiles: align fields with backend and link profiles.id to auth.users
-- ---------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.profiles
    ADD COLUMN IF NOT EXISTS email TEXT,
    ADD COLUMN IF NOT EXISTS establishment_name TEXT,
    ADD COLUMN IF NOT EXISTS last_login TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS logo_url TEXT,
    ADD COLUMN IF NOT EXISTS primary_color TEXT,
    ADD COLUMN IF NOT EXISTS footer_text TEXT,
    ADD COLUMN IF NOT EXISTS role TEXT DEFAULT 'editor',
    ADD COLUMN IF NOT EXISTS notification_preferences JSONB DEFAULT '{"action_plan_reminders": true, "weekly_summary": true, "marketing": false}'::jsonb;

ALTER TABLE IF EXISTS public.profiles
    ALTER COLUMN role SET DEFAULT 'editor';

ALTER TABLE IF EXISTS public.profiles
    ALTER COLUMN notification_preferences
    SET DEFAULT '{"action_plan_reminders": true, "weekly_summary": true, "marketing": false}'::jsonb;

-- Remove orphan profiles (for example the legacy guest seed) before linking
-- profiles.id to auth.users so the FK can be enforced and deleted auth users
-- cascade to their profile.
DELETE FROM public.profiles p
WHERE NOT EXISTS (
    SELECT 1 FROM auth.users u WHERE u.id = p.id
);

DO $$
BEGIN
    IF to_regclass('public.profiles') IS NOT NULL
       AND NOT EXISTS (
           SELECT 1
           FROM pg_constraint c
           JOIN pg_attribute a
             ON a.attrelid = c.conrelid
            AND a.attnum = ANY(c.conkey)
           WHERE c.conrelid = 'public.profiles'::regclass
             AND c.contype = 'f'
             AND a.attname = 'id'
       ) THEN
        ALTER TABLE public.profiles
            ADD CONSTRAINT profiles_id_fkey
            FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;
    END IF;
END
$$;

-- ---------------------------------------------------------------------------
-- 4. Auth trigger: create profile for each new auth user
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    -- Never trust user-controlled metadata for roles: self-registered users
    -- always start as 'editor'. Privileged roles are assigned server-side.
    INSERT INTO public.profiles (id, email, full_name, establishment_name, role)
    VALUES (
        NEW.id,
        NEW.email,
        COALESCE(
            NEW.raw_user_meta_data ->> 'full_name',
            NEW.raw_user_meta_data ->> 'name'
        ),
        NEW.raw_user_meta_data ->> 'establishment_name',
        'editor'
    )
    ON CONFLICT (id) DO NOTHING;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ---------------------------------------------------------------------------
-- 5. Enable RLS on all tenant-scoped tables
-- ---------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.evaluations ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.action_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.evaluation_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.evaluation_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.industry_benchmarks ENABLE ROW LEVEL SECURITY;

-- profiles: each authenticated user accesses only their own row
DROP POLICY IF EXISTS "profiles_select_own" ON public.profiles;
CREATE POLICY "profiles_select_own" ON public.profiles
    FOR SELECT TO authenticated
    USING (id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "profiles_insert_own" ON public.profiles;
CREATE POLICY "profiles_insert_own" ON public.profiles
    FOR INSERT TO authenticated
    WITH CHECK (id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own" ON public.profiles
    FOR UPDATE TO authenticated
    USING (id = (SELECT auth.uid()))
    WITH CHECK (id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "profiles_delete_own" ON public.profiles;
CREATE POLICY "profiles_delete_own" ON public.profiles
    FOR DELETE TO authenticated
    USING (id = (SELECT auth.uid()));

-- evaluations: owner-scoped rows (legacy NULL owner_id rows stay hidden)
DROP POLICY IF EXISTS "evaluations_select_own" ON public.evaluations;
CREATE POLICY "evaluations_select_own" ON public.evaluations
    FOR SELECT TO authenticated
    USING (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "evaluations_insert_own" ON public.evaluations;
CREATE POLICY "evaluations_insert_own" ON public.evaluations
    FOR INSERT TO authenticated
    WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "evaluations_update_own" ON public.evaluations;
CREATE POLICY "evaluations_update_own" ON public.evaluations
    FOR UPDATE TO authenticated
    USING (owner_id = (SELECT auth.uid()))
    WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "evaluations_delete_own" ON public.evaluations;
CREATE POLICY "evaluations_delete_own" ON public.evaluations
    FOR DELETE TO authenticated
    USING (owner_id = (SELECT auth.uid()));

-- action_plans: owner-scoped rows
DROP POLICY IF EXISTS "action_plans_select_own" ON public.action_plans;
CREATE POLICY "action_plans_select_own" ON public.action_plans
    FOR SELECT TO authenticated
    USING (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "action_plans_insert_own" ON public.action_plans;
CREATE POLICY "action_plans_insert_own" ON public.action_plans
    FOR INSERT TO authenticated
    WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "action_plans_update_own" ON public.action_plans;
CREATE POLICY "action_plans_update_own" ON public.action_plans
    FOR UPDATE TO authenticated
    USING (owner_id = (SELECT auth.uid()))
    WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "action_plans_delete_own" ON public.action_plans;
CREATE POLICY "action_plans_delete_own" ON public.action_plans
    FOR DELETE TO authenticated
    USING (owner_id = (SELECT auth.uid()));

-- evaluation_templates: own rows or explicitly public templates
DROP POLICY IF EXISTS "Users can view own templates" ON public.evaluation_templates;
DROP POLICY IF EXISTS "Users can insert own templates" ON public.evaluation_templates;
DROP POLICY IF EXISTS "Users can update own templates" ON public.evaluation_templates;
DROP POLICY IF EXISTS "Users can delete own templates" ON public.evaluation_templates;
DROP POLICY IF EXISTS "templates_select_own_or_public" ON public.evaluation_templates;
DROP POLICY IF EXISTS "templates_insert_own" ON public.evaluation_templates;
DROP POLICY IF EXISTS "templates_update_own" ON public.evaluation_templates;
DROP POLICY IF EXISTS "templates_delete_own" ON public.evaluation_templates;

CREATE POLICY "templates_select_own_or_public" ON public.evaluation_templates
    FOR SELECT TO authenticated
    USING (created_by = (SELECT auth.uid()) OR is_public = true);

CREATE POLICY "templates_insert_own" ON public.evaluation_templates
    FOR INSERT TO authenticated
    WITH CHECK (created_by = (SELECT auth.uid()));

CREATE POLICY "templates_update_own" ON public.evaluation_templates
    FOR UPDATE TO authenticated
    USING (created_by = (SELECT auth.uid()))
    WITH CHECK (created_by = (SELECT auth.uid()));

CREATE POLICY "templates_delete_own" ON public.evaluation_templates
    FOR DELETE TO authenticated
    USING (created_by = (SELECT auth.uid()));

-- evaluation_schedules: owner-scoped rows
DROP POLICY IF EXISTS "Users can view own schedules" ON public.evaluation_schedules;
DROP POLICY IF EXISTS "Users can insert own schedules" ON public.evaluation_schedules;
DROP POLICY IF EXISTS "Users can update own schedules" ON public.evaluation_schedules;
DROP POLICY IF EXISTS "Users can delete own schedules" ON public.evaluation_schedules;
DROP POLICY IF EXISTS "schedules_select_own" ON public.evaluation_schedules;
DROP POLICY IF EXISTS "schedules_insert_own" ON public.evaluation_schedules;
DROP POLICY IF EXISTS "schedules_update_own" ON public.evaluation_schedules;
DROP POLICY IF EXISTS "schedules_delete_own" ON public.evaluation_schedules;

CREATE POLICY "schedules_select_own" ON public.evaluation_schedules
    FOR SELECT TO authenticated
    USING (created_by = (SELECT auth.uid()));

CREATE POLICY "schedules_insert_own" ON public.evaluation_schedules
    FOR INSERT TO authenticated
    WITH CHECK (created_by = (SELECT auth.uid()));

CREATE POLICY "schedules_update_own" ON public.evaluation_schedules
    FOR UPDATE TO authenticated
    USING (created_by = (SELECT auth.uid()))
    WITH CHECK (created_by = (SELECT auth.uid()));

CREATE POLICY "schedules_delete_own" ON public.evaluation_schedules
    FOR DELETE TO authenticated
    USING (created_by = (SELECT auth.uid()));

-- industry_benchmarks: shared read-only reference data
DROP POLICY IF EXISTS "Anyone can view benchmarks" ON public.industry_benchmarks;
DROP POLICY IF EXISTS "benchmarks_select_public" ON public.industry_benchmarks;
CREATE POLICY "benchmarks_select_public" ON public.industry_benchmarks
    FOR SELECT TO anon, authenticated
    USING (true);
