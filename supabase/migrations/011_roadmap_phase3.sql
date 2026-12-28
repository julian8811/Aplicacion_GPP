-- supabase/migrations/011_roadmap_phase3.sql
-- Roadmap phase 3A: training records and document acknowledgments.
-- Idempotent: safe to run on existing and fresh databases.

-- ---------------------------------------------------------------------------
-- 1. training_records: training & competence tracking with owner-scoped RLS
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.training_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    course_name TEXT NOT NULL,
    participant_name TEXT NOT NULL,
    role TEXT,
    category TEXT,
    modality TEXT DEFAULT 'presencial' CHECK (modality IN ('presencial', 'virtual', 'mixta')),
    provider TEXT,
    planned_date DATE,
    completion_date DATE,
    hours INTEGER NOT NULL DEFAULT 0 CHECK (hours >= 0),
    status TEXT DEFAULT 'planificado' CHECK (status IN ('planificado', 'en_curso', 'completado', 'cancelado')),
    score INTEGER CHECK (score >= 0 AND score <= 100),
    certificate_url TEXT,
    observations TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS training_records_owner_id_idx ON public.training_records (owner_id);

ALTER TABLE public.training_records ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "training_records_select_own" ON public.training_records;
CREATE POLICY "training_records_select_own" ON public.training_records
    FOR SELECT TO authenticated
    USING (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "training_records_insert_own" ON public.training_records;
CREATE POLICY "training_records_insert_own" ON public.training_records
    FOR INSERT TO authenticated
    WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "training_records_update_own" ON public.training_records;
CREATE POLICY "training_records_update_own" ON public.training_records
    FOR UPDATE TO authenticated
    USING (owner_id = (SELECT auth.uid()))
    WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "training_records_delete_own" ON public.training_records;
CREATE POLICY "training_records_delete_own" ON public.training_records
    FOR DELETE TO authenticated
    USING (owner_id = (SELECT auth.uid()));

-- ---------------------------------------------------------------------------
-- 2. document_acknowledgments: reading acknowledgments with owner-scoped RLS
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.document_acknowledgments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    reader_name TEXT NOT NULL,
    reader_email TEXT,
    notes TEXT,
    acknowledged_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS document_acknowledgments_owner_id_idx ON public.document_acknowledgments (owner_id);
CREATE INDEX IF NOT EXISTS document_acknowledgments_document_id_idx ON public.document_acknowledgments (document_id);

ALTER TABLE public.document_acknowledgments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "document_acknowledgments_select_own" ON public.document_acknowledgments;
CREATE POLICY "document_acknowledgments_select_own" ON public.document_acknowledgments
    FOR SELECT TO authenticated
    USING (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "document_acknowledgments_insert_own" ON public.document_acknowledgments;
CREATE POLICY "document_acknowledgments_insert_own" ON public.document_acknowledgments
    FOR INSERT TO authenticated
    WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "document_acknowledgments_update_own" ON public.document_acknowledgments;
CREATE POLICY "document_acknowledgments_update_own" ON public.document_acknowledgments
    FOR UPDATE TO authenticated
    USING (owner_id = (SELECT auth.uid()))
    WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "document_acknowledgments_delete_own" ON public.document_acknowledgments;
CREATE POLICY "document_acknowledgments_delete_own" ON public.document_acknowledgments
    FOR DELETE TO authenticated
    USING (owner_id = (SELECT auth.uid()));
