-- supabase/migrations/010_roadmap_phase2.sql
-- Roadmap phase 2: risks, nonconformities/CAPA, audits + findings,
-- document control and supplier evaluation.
-- Idempotent: safe to run on existing and fresh databases.

-- ---------------------------------------------------------------------------
-- 1. audits: internal audits with owner-scoped RLS
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.audits (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    scope TEXT,
    criteria TEXT,
    auditor TEXT,
    auditee TEXT,
    planned_date DATE,
    status TEXT DEFAULT 'planificada' CHECK (status IN ('planificada', 'en_curso', 'completada')),
    conclusion TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS audits_owner_id_idx ON public.audits (owner_id);

ALTER TABLE public.audits ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "audits_select_own" ON public.audits;
CREATE POLICY "audits_select_own" ON public.audits
    FOR SELECT TO authenticated
    USING (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "audits_insert_own" ON public.audits;
CREATE POLICY "audits_insert_own" ON public.audits
    FOR INSERT TO authenticated
    WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "audits_update_own" ON public.audits;
CREATE POLICY "audits_update_own" ON public.audits
    FOR UPDATE TO authenticated
    USING (owner_id = (SELECT auth.uid()))
    WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "audits_delete_own" ON public.audits;
CREATE POLICY "audits_delete_own" ON public.audits
    FOR DELETE TO authenticated
    USING (owner_id = (SELECT auth.uid()));

-- ---------------------------------------------------------------------------
-- 2. nonconformities: nonconformities & CAPA with owner-scoped RLS
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.nonconformities (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT,
    source TEXT DEFAULT 'otro' CHECK (source IN ('auditoria', 'queja', 'autoevaluacion', 'indicador', 'proveedor', 'otro')),
    severity TEXT DEFAULT 'media' CHECK (severity IN ('alta', 'media', 'baja')),
    status TEXT DEFAULT 'abierta' CHECK (status IN ('abierta', 'en_analisis', 'en_accion', 'cerrada')),
    process_id UUID REFERENCES processes(id) ON DELETE SET NULL,
    audit_id UUID REFERENCES audits(id) ON DELETE SET NULL,
    root_cause_method TEXT CHECK (root_cause_method IN ('5_porques', 'ishikawa', 'otro')),
    root_cause TEXT,
    five_whys JSONB DEFAULT '[]'::jsonb,
    ishikawa_category TEXT CHECK (ishikawa_category IN ('mano_de_obra', 'metodo', 'maquina', 'material', 'medicion', 'medio_ambiente')),
    corrective_action TEXT,
    preventive_action TEXT,
    responsible TEXT,
    due_date DATE,
    verification_date DATE,
    effectiveness_check TEXT,
    closed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS nonconformities_owner_id_idx ON public.nonconformities (owner_id);

ALTER TABLE public.nonconformities ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "nonconformities_select_own" ON public.nonconformities;
CREATE POLICY "nonconformities_select_own" ON public.nonconformities
    FOR SELECT TO authenticated
    USING (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "nonconformities_insert_own" ON public.nonconformities;
CREATE POLICY "nonconformities_insert_own" ON public.nonconformities
    FOR INSERT TO authenticated
    WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "nonconformities_update_own" ON public.nonconformities;
CREATE POLICY "nonconformities_update_own" ON public.nonconformities
    FOR UPDATE TO authenticated
    USING (owner_id = (SELECT auth.uid()))
    WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "nonconformities_delete_own" ON public.nonconformities;
CREATE POLICY "nonconformities_delete_own" ON public.nonconformities
    FOR DELETE TO authenticated
    USING (owner_id = (SELECT auth.uid()));

-- ---------------------------------------------------------------------------
-- 3. audit_findings: findings linked to audits/nonconformities
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.audit_findings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    audit_id UUID NOT NULL REFERENCES audits(id) ON DELETE CASCADE,
    aspect TEXT,
    finding_type TEXT DEFAULT 'observacion' CHECK (finding_type IN ('conformidad', 'no_conformidad', 'observacion', 'oportunidad')),
    severity TEXT DEFAULT 'media' CHECK (severity IN ('alta', 'media', 'baja')),
    description TEXT NOT NULL,
    evidence TEXT,
    status TEXT DEFAULT 'abierto' CHECK (status IN ('abierto', 'en_tratamiento', 'cerrado')),
    nonconformity_id UUID REFERENCES nonconformities(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS audit_findings_owner_id_idx ON public.audit_findings (owner_id);
CREATE INDEX IF NOT EXISTS audit_findings_audit_id_idx ON public.audit_findings (audit_id);

ALTER TABLE public.audit_findings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "audit_findings_select_own" ON public.audit_findings;
CREATE POLICY "audit_findings_select_own" ON public.audit_findings
    FOR SELECT TO authenticated
    USING (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "audit_findings_insert_own" ON public.audit_findings;
CREATE POLICY "audit_findings_insert_own" ON public.audit_findings
    FOR INSERT TO authenticated
    WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "audit_findings_update_own" ON public.audit_findings;
CREATE POLICY "audit_findings_update_own" ON public.audit_findings
    FOR UPDATE TO authenticated
    USING (owner_id = (SELECT auth.uid()))
    WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "audit_findings_delete_own" ON public.audit_findings;
CREATE POLICY "audit_findings_delete_own" ON public.audit_findings
    FOR DELETE TO authenticated
    USING (owner_id = (SELECT auth.uid()));

-- ---------------------------------------------------------------------------
-- 4. risks: risks & opportunities with owner-scoped RLS
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.risks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT,
    type TEXT DEFAULT 'riesgo' CHECK (type IN ('riesgo', 'oportunidad')),
    category TEXT,
    process_id UUID REFERENCES processes(id) ON DELETE SET NULL,
    probability INTEGER NOT NULL DEFAULT 3 CHECK (probability >= 1 AND probability <= 5),
    impact INTEGER NOT NULL DEFAULT 3 CHECK (impact >= 1 AND impact <= 5),
    mitigation TEXT,
    residual_probability INTEGER CHECK (residual_probability >= 1 AND residual_probability <= 5),
    residual_impact INTEGER CHECK (residual_impact >= 1 AND residual_impact <= 5),
    responsible TEXT,
    due_date DATE,
    status TEXT DEFAULT 'abierto' CHECK (status IN ('abierto', 'en_tratamiento', 'mitigado', 'cerrado')),
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS risks_owner_id_idx ON public.risks (owner_id);

ALTER TABLE public.risks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "risks_select_own" ON public.risks;
CREATE POLICY "risks_select_own" ON public.risks
    FOR SELECT TO authenticated
    USING (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "risks_insert_own" ON public.risks;
CREATE POLICY "risks_insert_own" ON public.risks
    FOR INSERT TO authenticated
    WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "risks_update_own" ON public.risks;
CREATE POLICY "risks_update_own" ON public.risks
    FOR UPDATE TO authenticated
    USING (owner_id = (SELECT auth.uid()))
    WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "risks_delete_own" ON public.risks;
CREATE POLICY "risks_delete_own" ON public.risks
    FOR DELETE TO authenticated
    USING (owner_id = (SELECT auth.uid()));

-- ---------------------------------------------------------------------------
-- 5. documents: document control with owner-scoped RLS
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    code TEXT NOT NULL,
    title TEXT NOT NULL,
    doc_type TEXT DEFAULT 'procedimiento' CHECK (doc_type IN ('procedimiento', 'politica', 'formato', 'registro', 'instructivo')),
    aspect TEXT,
    process_id UUID REFERENCES processes(id) ON DELETE SET NULL,
    version TEXT NOT NULL DEFAULT '1.0',
    status TEXT DEFAULT 'borrador' CHECK (status IN ('borrador', 'en_revision', 'vigente', 'obsoleto')),
    description TEXT,
    content TEXT,
    file_url TEXT,
    approved_by TEXT,
    approved_at TIMESTAMPTZ,
    review_date DATE,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS documents_owner_id_idx ON public.documents (owner_id);

ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "documents_select_own" ON public.documents;
CREATE POLICY "documents_select_own" ON public.documents
    FOR SELECT TO authenticated
    USING (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "documents_insert_own" ON public.documents;
CREATE POLICY "documents_insert_own" ON public.documents
    FOR INSERT TO authenticated
    WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "documents_update_own" ON public.documents;
CREATE POLICY "documents_update_own" ON public.documents
    FOR UPDATE TO authenticated
    USING (owner_id = (SELECT auth.uid()))
    WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "documents_delete_own" ON public.documents;
CREATE POLICY "documents_delete_own" ON public.documents
    FOR DELETE TO authenticated
    USING (owner_id = (SELECT auth.uid()));

-- ---------------------------------------------------------------------------
-- 6. suppliers: supplier evaluation with owner-scoped RLS
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.suppliers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    category TEXT,
    contact TEXT,
    quality_score INTEGER NOT NULL DEFAULT 3 CHECK (quality_score >= 1 AND quality_score <= 5),
    delivery_score INTEGER NOT NULL DEFAULT 3 CHECK (delivery_score >= 1 AND delivery_score <= 5),
    price_score INTEGER NOT NULL DEFAULT 3 CHECK (price_score >= 1 AND price_score <= 5),
    compliance_score INTEGER NOT NULL DEFAULT 3 CHECK (compliance_score >= 1 AND compliance_score <= 5),
    status TEXT DEFAULT 'en_evaluacion' CHECK (status IN ('homologado', 'en_evaluacion', 'rechazado', 'suspendido')),
    evaluation_date DATE,
    next_evaluation_date DATE,
    observations TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS suppliers_owner_id_idx ON public.suppliers (owner_id);

ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "suppliers_select_own" ON public.suppliers;
CREATE POLICY "suppliers_select_own" ON public.suppliers
    FOR SELECT TO authenticated
    USING (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "suppliers_insert_own" ON public.suppliers;
CREATE POLICY "suppliers_insert_own" ON public.suppliers
    FOR INSERT TO authenticated
    WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "suppliers_update_own" ON public.suppliers;
CREATE POLICY "suppliers_update_own" ON public.suppliers
    FOR UPDATE TO authenticated
    USING (owner_id = (SELECT auth.uid()))
    WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "suppliers_delete_own" ON public.suppliers;
CREATE POLICY "suppliers_delete_own" ON public.suppliers
    FOR DELETE TO authenticated
    USING (owner_id = (SELECT auth.uid()));
