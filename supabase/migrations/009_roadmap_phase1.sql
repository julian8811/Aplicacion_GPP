-- supabase/migrations/009_roadmap_phase1.sql
-- Roadmap phase 1: process map table + action_plans 5W2H/progress/evidence/start_date.
-- Idempotent: safe to run on existing and fresh databases.

-- ---------------------------------------------------------------------------
-- 1. processes: process map / process record with owner-scoped RLS
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.processes (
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

CREATE INDEX IF NOT EXISTS processes_owner_id_idx ON public.processes (owner_id);

ALTER TABLE public.processes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "processes_select_own" ON public.processes;
CREATE POLICY "processes_select_own" ON public.processes
    FOR SELECT TO authenticated
    USING (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "processes_insert_own" ON public.processes;
CREATE POLICY "processes_insert_own" ON public.processes
    FOR INSERT TO authenticated
    WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "processes_update_own" ON public.processes;
CREATE POLICY "processes_update_own" ON public.processes
    FOR UPDATE TO authenticated
    USING (owner_id = (SELECT auth.uid()))
    WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "processes_delete_own" ON public.processes;
CREATE POLICY "processes_delete_own" ON public.processes
    FOR DELETE TO authenticated
    USING (owner_id = (SELECT auth.uid()));

-- ---------------------------------------------------------------------------
-- 2. action_plans: 5W2H fields, progress (0-100), evidence url, start date
-- ---------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.action_plans
    ADD COLUMN IF NOT EXISTS why TEXT,
    ADD COLUMN IF NOT EXISTS "where" TEXT,
    ADD COLUMN IF NOT EXISTS how TEXT,
    ADD COLUMN IF NOT EXISTS how_much TEXT,
    ADD COLUMN IF NOT EXISTS progress INTEGER DEFAULT 0,
    ADD COLUMN IF NOT EXISTS evidence_url TEXT,
    ADD COLUMN IF NOT EXISTS start_date DATE;

DO $$
BEGIN
    IF to_regclass('public.action_plans') IS NOT NULL
       AND NOT EXISTS (
           SELECT 1
           FROM pg_constraint
           WHERE conrelid = 'public.action_plans'::regclass
             AND conname = 'action_plans_progress_check'
       ) THEN
        ALTER TABLE public.action_plans
            ADD CONSTRAINT action_plans_progress_check
            CHECK (progress IS NULL OR (progress >= 0 AND progress <= 100));
    END IF;
END
$$;
