-- ============================================================================
-- GPP (Gestión Por Procesos) - Canonical base schema for Supabase
-- Fresh installs: run this file, then apply supabase/migrations/*.sql.
-- Existing databases: apply the migrations (007 aligns schema + RLS).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Tables
-- ----------------------------------------------------------------------------

-- PROFILES (user profiles and branding)
CREATE TABLE IF NOT EXISTS profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT,
    full_name TEXT,
    role TEXT DEFAULT 'editor',
    establishment_name TEXT,
    last_login TIMESTAMPTZ,
    logo_url TEXT,
    primary_color TEXT,
    footer_text TEXT,
    notification_preferences JSONB DEFAULT '{"action_plan_reminders": true, "weekly_summary": true, "marketing": false}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- EVALUATIONS (PA/PO evaluations)
CREATE TABLE IF NOT EXISTS evaluations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    establishment_name TEXT,
    fecha DATE DEFAULT CURRENT_DATE,
    general_pct FLOAT,
    pa_pct FLOAT,
    po_pct FLOAT,
    evaluaciones_pa JSONB DEFAULT '{}',
    evaluaciones_po JSONB DEFAULT '{}',
    pa_breakdown JSONB DEFAULT '{}',
    po_breakdown JSONB DEFAULT '{}',
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- PROCESSES (process map / process record)
CREATE TABLE IF NOT EXISTS processes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT,
    category TEXT DEFAULT 'PA' CHECK (category IN ('PA', 'PO')),
    aspect TEXT,
    responsible TEXT,
    inputs TEXT,
    outputs TEXT,
    interactions TEXT,
    criticality TEXT DEFAULT 'media' CHECK (criticality IN ('alta', 'media', 'baja')),
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS processes_owner_id_idx ON processes (owner_id);

-- ACTION_PLANS (action plans)
CREATE TABLE IF NOT EXISTS action_plans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    evaluation_id UUID REFERENCES evaluations(id) ON DELETE CASCADE,
    element TEXT NOT NULL,
    action TEXT NOT NULL,
    title TEXT,
    description TEXT,
    responsible TEXT,
    due_date DATE,
    reminder_sent BOOLEAN DEFAULT false,
    status TEXT DEFAULT 'pendiente' CHECK (status IN ('pendiente', 'en_progreso', 'completada')),
    priority TEXT DEFAULT 'media' CHECK (priority IN ('alta', 'media', 'baja')),
    why TEXT,
    "where" TEXT,
    how TEXT,
    how_much TEXT,
    progress INTEGER DEFAULT 0 CHECK (progress IS NULL OR (progress >= 0 AND progress <= 100)),
    evidence_url TEXT,
    start_date DATE,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- EVALUATION_TEMPLATES (reusable evaluation configurations)
CREATE TABLE IF NOT EXISTS evaluation_templates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    description TEXT,
    pa_config JSONB DEFAULT '{"selected_aspects": [], "questions": []}'::jsonb,
    po_config JSONB DEFAULT '{"selected_aspects": [], "questions": []}'::jsonb,
    is_public BOOLEAN DEFAULT false,
    created_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- EVALUATION_SCHEDULES (recurring evaluation reminders)
CREATE TABLE IF NOT EXISTS evaluation_schedules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    frequency TEXT NOT NULL CHECK (frequency IN ('monthly', 'quarterly', 'biannual', 'annual')),
    next_due TIMESTAMPTZ NOT NULL,
    reminder_days_before INTEGER DEFAULT 7,
    active BOOLEAN DEFAULT true,
    created_by UUID REFERENCES profiles(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- INDUSTRY_BENCHMARKS (shared reference data)
CREATE TABLE IF NOT EXISTS industry_benchmarks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sector TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('PA', 'PO')),
    aspect TEXT NOT NULL,
    avg_score FLOAT NOT NULL CHECK (avg_score >= 0 AND avg_score <= 100),
    p25 FLOAT NOT NULL CHECK (p25 >= 0 AND p25 <= 100),
    p75 FLOAT NOT NULL CHECK (p75 >= 0 AND p75 <= 100),
    sample_size INTEGER NOT NULL DEFAULT 0,
    source TEXT DEFAULT 'GPP Internal Research 2024',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(sector, category, aspect)
);

-- ----------------------------------------------------------------------------
-- Auth trigger: create a profile for each new auth user
-- ----------------------------------------------------------------------------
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

-- ----------------------------------------------------------------------------
-- Row Level Security: authenticated users access only their own rows
-- ----------------------------------------------------------------------------
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE evaluations ENABLE ROW LEVEL SECURITY;
ALTER TABLE processes ENABLE ROW LEVEL SECURITY;
ALTER TABLE action_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE evaluation_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE evaluation_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE industry_benchmarks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "profiles_select_own" ON profiles;
CREATE POLICY "profiles_select_own" ON profiles
    FOR SELECT TO authenticated
    USING (id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "profiles_insert_own" ON profiles;
CREATE POLICY "profiles_insert_own" ON profiles
    FOR INSERT TO authenticated
    WITH CHECK (id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "profiles_update_own" ON profiles;
CREATE POLICY "profiles_update_own" ON profiles
    FOR UPDATE TO authenticated
    USING (id = (SELECT auth.uid()))
    WITH CHECK (id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "profiles_delete_own" ON profiles;
CREATE POLICY "profiles_delete_own" ON profiles
    FOR DELETE TO authenticated
    USING (id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "evaluations_select_own" ON evaluations;
CREATE POLICY "evaluations_select_own" ON evaluations
    FOR SELECT TO authenticated
    USING (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "evaluations_insert_own" ON evaluations;
CREATE POLICY "evaluations_insert_own" ON evaluations
    FOR INSERT TO authenticated
    WITH CHECK (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "evaluations_update_own" ON evaluations;
CREATE POLICY "evaluations_update_own" ON evaluations
    FOR UPDATE TO authenticated
    USING (owner_id = (SELECT auth.uid()))
    WITH CHECK (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "evaluations_delete_own" ON evaluations;
CREATE POLICY "evaluations_delete_own" ON evaluations
    FOR DELETE TO authenticated
    USING (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "processes_select_own" ON processes;
CREATE POLICY "processes_select_own" ON processes
    FOR SELECT TO authenticated
    USING (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "processes_insert_own" ON processes;
CREATE POLICY "processes_insert_own" ON processes
    FOR INSERT TO authenticated
    WITH CHECK (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "processes_update_own" ON processes;
CREATE POLICY "processes_update_own" ON processes
    FOR UPDATE TO authenticated
    USING (owner_id = (SELECT auth.uid()))
    WITH CHECK (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "processes_delete_own" ON processes;
CREATE POLICY "processes_delete_own" ON processes
    FOR DELETE TO authenticated
    USING (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "action_plans_select_own" ON action_plans;
CREATE POLICY "action_plans_select_own" ON action_plans
    FOR SELECT TO authenticated
    USING (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "action_plans_insert_own" ON action_plans;
CREATE POLICY "action_plans_insert_own" ON action_plans
    FOR INSERT TO authenticated
    WITH CHECK (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "action_plans_update_own" ON action_plans;
CREATE POLICY "action_plans_update_own" ON action_plans
    FOR UPDATE TO authenticated
    USING (owner_id = (SELECT auth.uid()))
    WITH CHECK (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "action_plans_delete_own" ON action_plans;
CREATE POLICY "action_plans_delete_own" ON action_plans
    FOR DELETE TO authenticated
    USING (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "templates_select_own_or_public" ON evaluation_templates;
CREATE POLICY "templates_select_own_or_public" ON evaluation_templates
    FOR SELECT TO authenticated
    USING (created_by = (SELECT auth.uid()) OR is_public = true);
DROP POLICY IF EXISTS "templates_insert_own" ON evaluation_templates;
CREATE POLICY "templates_insert_own" ON evaluation_templates
    FOR INSERT TO authenticated
    WITH CHECK (created_by = (SELECT auth.uid()));
DROP POLICY IF EXISTS "templates_update_own" ON evaluation_templates;
CREATE POLICY "templates_update_own" ON evaluation_templates
    FOR UPDATE TO authenticated
    USING (created_by = (SELECT auth.uid()))
    WITH CHECK (created_by = (SELECT auth.uid()));
DROP POLICY IF EXISTS "templates_delete_own" ON evaluation_templates;
CREATE POLICY "templates_delete_own" ON evaluation_templates
    FOR DELETE TO authenticated
    USING (created_by = (SELECT auth.uid()));

DROP POLICY IF EXISTS "schedules_select_own" ON evaluation_schedules;
CREATE POLICY "schedules_select_own" ON evaluation_schedules
    FOR SELECT TO authenticated
    USING (created_by = (SELECT auth.uid()));
DROP POLICY IF EXISTS "schedules_insert_own" ON evaluation_schedules;
CREATE POLICY "schedules_insert_own" ON evaluation_schedules
    FOR INSERT TO authenticated
    WITH CHECK (created_by = (SELECT auth.uid()));
DROP POLICY IF EXISTS "schedules_update_own" ON evaluation_schedules;
CREATE POLICY "schedules_update_own" ON evaluation_schedules
    FOR UPDATE TO authenticated
    USING (created_by = (SELECT auth.uid()))
    WITH CHECK (created_by = (SELECT auth.uid()));
DROP POLICY IF EXISTS "schedules_delete_own" ON evaluation_schedules;
CREATE POLICY "schedules_delete_own" ON evaluation_schedules
    FOR DELETE TO authenticated
    USING (created_by = (SELECT auth.uid()));

DROP POLICY IF EXISTS "benchmarks_select_public" ON industry_benchmarks;
CREATE POLICY "benchmarks_select_public" ON industry_benchmarks
    FOR SELECT TO anon, authenticated
    USING (true);

-- ============================================================================
-- Verification:
-- SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'public';
-- ============================================================================
