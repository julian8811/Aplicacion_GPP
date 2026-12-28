-- ============================================================================
-- GPP (Gestión Por Procesos) - Canonical base schema for Supabase
-- Empty Supabase project: run this file, then 006_seed_industry_benchmarks.sql
-- and (optionally, when pg_cron/pg_net and app settings are configured)
-- 008_schedule_reminders_cron.sql. See supabase/BOOTSTRAP_EMPTY.md.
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

-- SITES (multi-site / unit catalog)
CREATE TABLE IF NOT EXISTS sites (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    code TEXT,
    address TEXT,
    responsible TEXT,
    status TEXT DEFAULT 'activa' CHECK (status IN ('activa', 'inactiva')),
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS sites_owner_id_idx ON sites (owner_id);

-- PUBLIC_LINKS (public self-assessment links)
CREATE TABLE IF NOT EXISTS public_links (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    token TEXT NOT NULL UNIQUE,
    label TEXT NOT NULL,
    site_id UUID REFERENCES sites(id) ON DELETE SET NULL,
    status TEXT DEFAULT 'activa' CHECK (status IN ('activa', 'revocada')),
    expires_at DATE,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS public_links_owner_id_idx ON public_links (owner_id);

-- API_TOKENS (hashed personal API tokens)
CREATE TABLE IF NOT EXISTS api_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    token_prefix TEXT NOT NULL,
    last_used_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS api_tokens_owner_id_idx ON api_tokens (owner_id);

-- WEBHOOKS (event subscriptions with signed deliveries)
CREATE TABLE IF NOT EXISTS webhooks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    url TEXT NOT NULL,
    secret TEXT NOT NULL,
    events JSONB NOT NULL DEFAULT '[]'::jsonb,
    active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS webhooks_owner_id_idx ON webhooks (owner_id);

-- WEBHOOK_DELIVERIES (delivery audit log)
CREATE TABLE IF NOT EXISTS webhook_deliveries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    webhook_id UUID NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE,
    event TEXT NOT NULL,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    status_code INTEGER,
    success BOOLEAN NOT NULL DEFAULT false,
    error TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS webhook_deliveries_owner_id_idx ON webhook_deliveries (owner_id);
CREATE INDEX IF NOT EXISTS webhook_deliveries_webhook_id_idx ON webhook_deliveries (webhook_id);

-- INVITATIONS (role invitations with token, status and expiry)
CREATE TABLE IF NOT EXISTS invitations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    role TEXT DEFAULT 'editor' CHECK (role IN ('admin', 'editor', 'viewer')),
    token TEXT NOT NULL UNIQUE,
    status TEXT DEFAULT 'pendiente' CHECK (status IN ('pendiente', 'aceptada', 'revocada')),
    expires_at DATE,
    accepted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS invitations_owner_id_idx ON invitations (owner_id);
CREATE UNIQUE INDEX IF NOT EXISTS invitations_token_idx ON invitations (token);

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
    site_id UUID,
    public_link_id UUID,
    respondent_name TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now(),
    CONSTRAINT evaluations_site_id_fkey FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE SET NULL,
    CONSTRAINT evaluations_public_link_id_fkey FOREIGN KEY (public_link_id) REFERENCES public_links(id) ON DELETE SET NULL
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

CREATE INDEX IF NOT EXISTS idx_templates_created_by ON evaluation_templates(created_by);
CREATE INDEX IF NOT EXISTS idx_templates_is_public ON evaluation_templates(is_public);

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

CREATE INDEX IF NOT EXISTS idx_evaluation_schedules_next_due
    ON evaluation_schedules(next_due) WHERE active = true;
CREATE INDEX IF NOT EXISTS idx_evaluation_schedules_created_by
    ON evaluation_schedules(created_by);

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

-- AUDITS (internal audits)
CREATE TABLE IF NOT EXISTS audits (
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

CREATE INDEX IF NOT EXISTS audits_owner_id_idx ON audits (owner_id);

-- NONCONFORMITIES (nonconformities & CAPA)
CREATE TABLE IF NOT EXISTS nonconformities (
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

CREATE INDEX IF NOT EXISTS nonconformities_owner_id_idx ON nonconformities (owner_id);

-- AUDIT_FINDINGS (findings linked to audits/nonconformities)
CREATE TABLE IF NOT EXISTS audit_findings (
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

CREATE INDEX IF NOT EXISTS audit_findings_owner_id_idx ON audit_findings (owner_id);
CREATE INDEX IF NOT EXISTS audit_findings_audit_id_idx ON audit_findings (audit_id);

-- RISKS (risks & opportunities)
CREATE TABLE IF NOT EXISTS risks (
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

CREATE INDEX IF NOT EXISTS risks_owner_id_idx ON risks (owner_id);

-- DOCUMENTS (document control)
CREATE TABLE IF NOT EXISTS documents (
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

CREATE INDEX IF NOT EXISTS documents_owner_id_idx ON documents (owner_id);

-- SUPPLIERS (supplier evaluation)
CREATE TABLE IF NOT EXISTS suppliers (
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

CREATE INDEX IF NOT EXISTS suppliers_owner_id_idx ON suppliers (owner_id);

-- DOCUMENT_ACKNOWLEDGMENTS (reading acknowledgments)
CREATE TABLE IF NOT EXISTS document_acknowledgments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    reader_name TEXT NOT NULL,
    reader_email TEXT,
    notes TEXT,
    acknowledged_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS document_acknowledgments_owner_id_idx ON document_acknowledgments (owner_id);
CREATE INDEX IF NOT EXISTS document_acknowledgments_document_id_idx ON document_acknowledgments (document_id);

-- TRAINING_RECORDS (training & competence tracking)
CREATE TABLE IF NOT EXISTS training_records (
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

CREATE INDEX IF NOT EXISTS training_records_owner_id_idx ON training_records (owner_id);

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

-- Profiles are created by the auth trigger and updated by the backend with
-- service_role. Direct PostgREST clients (authenticated/anon) must never
-- change role, email or id, nor insert a profile row themselves.
CREATE OR REPLACE FUNCTION public.guard_profiles_security_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    IF current_user IN ('authenticated', 'anon') THEN
        IF TG_OP = 'INSERT' THEN
            RAISE EXCEPTION 'profiles_direct_insert_forbidden' USING ERRCODE = '42501';
        ELSIF TG_OP = 'UPDATE' THEN
            IF NEW.id IS DISTINCT FROM OLD.id
               OR NEW.role IS DISTINCT FROM OLD.role
               OR NEW.email IS DISTINCT FROM OLD.email THEN
                RAISE EXCEPTION 'profiles_privileged_fields_forbidden' USING ERRCODE = '42501';
            END IF;
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_profiles_security_fields ON profiles;
CREATE TRIGGER guard_profiles_security_fields
    BEFORE INSERT OR UPDATE ON profiles
    FOR EACH ROW EXECUTE FUNCTION public.guard_profiles_security_fields();

-- Manager-role check for direct PostgREST access to invitations.
CREATE OR REPLACE FUNCTION public.is_manager_role()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = (SELECT auth.uid())
          AND p.role IN ('owner', 'admin')
    );
$$;

GRANT EXECUTE ON FUNCTION public.is_manager_role() TO authenticated;

-- Explicit initial owner bootstrap. Callable only by the service_role/owner
-- (not PUBLIC/anon/authenticated). Requires an explicit auth user id + matching
-- email and a verified email (auth.users.email_confirmed_at IS NOT NULL).
-- Serializes concurrent calls with an advisory lock; retries for the same
-- owner are idempotent; duplicates/multiple existing owners fail closed.
-- It does not impose a global single-owner constraint: later legitimate owners
-- can still be promoted explicitly by service_role/owner SQL.
CREATE OR REPLACE FUNCTION public.bootstrap_owner(
    p_user_id uuid,
    p_email text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_auth_email text;
    v_confirmed timestamptz;
    v_owner_count integer;
    v_owner_id uuid;
BEGIN
    IF p_user_id IS NULL OR p_email IS NULL OR btrim(p_email) = '' THEN
        RAISE EXCEPTION 'bootstrap_owner_invalid_target' USING ERRCODE = '22023';
    END IF;

    PERFORM pg_advisory_xact_lock(hashtextextended('gpp_bootstrap_owner', 0));

    SELECT u.email, u.email_confirmed_at
      INTO v_auth_email, v_confirmed
      FROM auth.users u
     WHERE u.id = p_user_id
       FOR SHARE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'bootstrap_owner_user_not_found' USING ERRCODE = 'P0002';
    END IF;
    IF v_auth_email IS NULL OR btrim(v_auth_email) = ''
       OR p_email IS NULL OR btrim(p_email) = '' THEN
        RAISE EXCEPTION 'bootstrap_owner_email_mismatch' USING ERRCODE = '22023';
    END IF;
    IF lower(btrim(v_auth_email)) <> lower(btrim(p_email)) THEN
        RAISE EXCEPTION 'bootstrap_owner_email_mismatch' USING ERRCODE = '22023';
    END IF;
    IF v_confirmed IS NULL THEN
        RAISE EXCEPTION 'bootstrap_owner_email_not_verified' USING ERRCODE = '42501';
    END IF;

    SELECT count(*) INTO v_owner_count
      FROM public.profiles
     WHERE role = 'owner';
    IF v_owner_count > 1 THEN
        RAISE EXCEPTION 'bootstrap_owner_ambiguous_state' USING ERRCODE = '42501';
    END IF;
    IF v_owner_count = 1 THEN
        SELECT id INTO v_owner_id
          FROM public.profiles
         WHERE role = 'owner'
         LIMIT 1;
        IF v_owner_id = p_user_id THEN
            RETURN 'already_owner';
        END IF;
        RAISE EXCEPTION 'bootstrap_owner_already_initialized' USING ERRCODE = '42501';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user_id) THEN
        RAISE EXCEPTION 'bootstrap_owner_profile_missing' USING ERRCODE = 'P0002';
    END IF;

    UPDATE public.profiles SET role = 'owner' WHERE id = p_user_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'bootstrap_owner_update_failed' USING ERRCODE = 'P0001';
    END IF;
    RETURN 'bootstrapped';
END;
$$;

REVOKE ALL ON FUNCTION public.bootstrap_owner(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bootstrap_owner(uuid, text) TO service_role;

-- Atomic invitation acceptance for the backend service_role: locks the
-- invitation row, revalidates status/expiry/email/role/inviter, grants the
-- profile role and marks the invitation accepted in one transaction. Any
-- failure rolls back both changes; concurrent callers serialize on the row.
CREATE OR REPLACE FUNCTION public.accept_invitation(
    p_invitation_id uuid,
    p_user_id uuid,
    p_user_email text,
    p_role text
)
RETURNS TABLE(status text, role text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_inv public.invitations%ROWTYPE;
    v_inviter_role text;
    v_user_email text;
    v_user_confirmed timestamptz;
    v_current_role text;
BEGIN
    IF p_invitation_id IS NULL OR p_user_id IS NULL THEN
        RETURN QUERY SELECT 'invalid'::text, NULL::text;
        RETURN;
    END IF;
    IF p_role IS NULL OR p_role NOT IN ('admin', 'editor', 'viewer') THEN
        RETURN QUERY SELECT 'invalid'::text, NULL::text;
        RETURN;
    END IF;

    SELECT u.email, u.email_confirmed_at
      INTO v_user_email, v_user_confirmed
      FROM auth.users u
     WHERE u.id = p_user_id;
    IF NOT FOUND OR v_user_confirmed IS NULL THEN
        RETURN QUERY SELECT 'unverified'::text, NULL::text;
        RETURN;
    END IF;
    IF v_user_email IS NULL OR btrim(v_user_email) = ''
       OR p_user_email IS NULL OR btrim(p_user_email) = '' THEN
        RETURN QUERY SELECT 'email_mismatch'::text, NULL::text;
        RETURN;
    END IF;
    IF lower(btrim(v_user_email)) IS DISTINCT FROM lower(btrim(p_user_email)) THEN
        RETURN QUERY SELECT 'email_mismatch'::text, NULL::text;
        RETURN;
    END IF;

    SELECT * INTO v_inv
      FROM public.invitations AS i
     WHERE i.id = p_invitation_id
       FOR UPDATE;
    IF NOT FOUND THEN
        RETURN QUERY SELECT 'not_found'::text, NULL::text;
        RETURN;
    END IF;
    IF v_inv.status IS DISTINCT FROM 'pendiente' THEN
        RETURN QUERY SELECT 'invalid'::text, NULL::text;
        RETURN;
    END IF;
    IF v_inv.expires_at IS NOT NULL AND v_inv.expires_at < CURRENT_DATE THEN
        RETURN QUERY SELECT 'invalid'::text, NULL::text;
        RETURN;
    END IF;
    IF v_inv.role IS DISTINCT FROM p_role THEN
        RETURN QUERY SELECT 'invalid'::text, NULL::text;
        RETURN;
    END IF;
    IF lower(btrim(coalesce(v_inv.email, ''))) IS DISTINCT FROM lower(btrim(coalesce(p_user_email, ''))) THEN
        RETURN QUERY SELECT 'email_mismatch'::text, NULL::text;
        RETURN;
    END IF;

    SELECT p.role INTO v_inviter_role
      FROM public.profiles p
     WHERE p.id = v_inv.owner_id;
    IF v_inviter_role IS NULL OR v_inviter_role NOT IN ('owner', 'admin') THEN
        RETURN QUERY SELECT 'forbidden'::text, NULL::text;
        RETURN;
    END IF;

    -- Lock the current profile row before checking its role so a concurrent
    -- role change serializes with this transaction. Owners are never downgraded
    -- by accepting an invitation; return without consuming the invitation.
    SELECT p.role INTO v_current_role
      FROM public.profiles p
     WHERE p.id = p_user_id
       FOR UPDATE;
    IF FOUND THEN
        IF v_current_role = 'owner' THEN
            RETURN QUERY SELECT 'owner_protected'::text, NULL::text;
            RETURN;
        END IF;
        UPDATE public.profiles SET role = p_role WHERE id = p_user_id;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'gpp_accept_invitation_profile_update_failed' USING ERRCODE = 'P0001';
        END IF;
    ELSE
        INSERT INTO public.profiles (id, email, role)
        VALUES (p_user_id, p_user_email, p_role);
    END IF;

    UPDATE public.invitations AS i
       SET status = 'aceptada', accepted_at = now()
     WHERE i.id = p_invitation_id
       AND i.status = 'pendiente';
    IF NOT FOUND THEN
        RAISE EXCEPTION 'gpp_accept_invitation_claim_failed' USING ERRCODE = 'P0001';
    END IF;

    RETURN QUERY SELECT 'accepted'::text, p_role;
END;
$$;

REVOKE ALL ON FUNCTION public.accept_invitation(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.accept_invitation(uuid, uuid, text, text) TO service_role;

-- Keep updated_at current for template and schedule mutations (idempotent).
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS update_evaluation_templates_updated_at ON evaluation_templates;
CREATE TRIGGER update_evaluation_templates_updated_at
    BEFORE UPDATE ON evaluation_templates
    FOR EACH ROW
    EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS update_evaluation_schedules_updated_at ON evaluation_schedules;
CREATE TRIGGER update_evaluation_schedules_updated_at
    BEFORE UPDATE ON evaluation_schedules
    FOR EACH ROW
    EXECUTE FUNCTION public.update_updated_at_column();

-- ----------------------------------------------------------------------------
-- Row Level Security: authenticated users access only their own rows
-- ----------------------------------------------------------------------------
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE sites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE api_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhooks ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE evaluations ENABLE ROW LEVEL SECURITY;
ALTER TABLE processes ENABLE ROW LEVEL SECURITY;
ALTER TABLE action_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE evaluation_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE evaluation_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE industry_benchmarks ENABLE ROW LEVEL SECURITY;
ALTER TABLE audits ENABLE ROW LEVEL SECURITY;
ALTER TABLE nonconformities ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_findings ENABLE ROW LEVEL SECURITY;
ALTER TABLE risks ENABLE ROW LEVEL SECURITY;
ALTER TABLE documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_acknowledgments ENABLE ROW LEVEL SECURITY;
ALTER TABLE training_records ENABLE ROW LEVEL SECURITY;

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

DROP POLICY IF EXISTS "sites_select_own" ON sites;
CREATE POLICY "sites_select_own" ON sites
    FOR SELECT TO authenticated
    USING (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "sites_insert_own" ON sites;
CREATE POLICY "sites_insert_own" ON sites
    FOR INSERT TO authenticated
    WITH CHECK (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "sites_update_own" ON sites;
CREATE POLICY "sites_update_own" ON sites
    FOR UPDATE TO authenticated
    USING (owner_id = (SELECT auth.uid()))
    WITH CHECK (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "sites_delete_own" ON sites;
CREATE POLICY "sites_delete_own" ON sites
    FOR DELETE TO authenticated
    USING (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "public_links_select_own" ON public_links;
CREATE POLICY "public_links_select_own" ON public_links
    FOR SELECT TO authenticated
    USING (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "public_links_insert_own" ON public_links;
CREATE POLICY "public_links_insert_own" ON public_links
    FOR INSERT TO authenticated
    WITH CHECK (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "public_links_update_own" ON public_links;
CREATE POLICY "public_links_update_own" ON public_links
    FOR UPDATE TO authenticated
    USING (owner_id = (SELECT auth.uid()))
    WITH CHECK (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "public_links_delete_own" ON public_links;
CREATE POLICY "public_links_delete_own" ON public_links
    FOR DELETE TO authenticated
    USING (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "api_tokens_select_own" ON api_tokens;
CREATE POLICY "api_tokens_select_own" ON api_tokens
    FOR SELECT TO authenticated
    USING (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "api_tokens_insert_own" ON api_tokens;
CREATE POLICY "api_tokens_insert_own" ON api_tokens
    FOR INSERT TO authenticated
    WITH CHECK (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "api_tokens_update_own" ON api_tokens;
CREATE POLICY "api_tokens_update_own" ON api_tokens
    FOR UPDATE TO authenticated
    USING (owner_id = (SELECT auth.uid()))
    WITH CHECK (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "api_tokens_delete_own" ON api_tokens;
CREATE POLICY "api_tokens_delete_own" ON api_tokens
    FOR DELETE TO authenticated
    USING (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "webhooks_select_own" ON webhooks;
CREATE POLICY "webhooks_select_own" ON webhooks
    FOR SELECT TO authenticated
    USING (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "webhooks_insert_own" ON webhooks;
CREATE POLICY "webhooks_insert_own" ON webhooks
    FOR INSERT TO authenticated
    WITH CHECK (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "webhooks_update_own" ON webhooks;
CREATE POLICY "webhooks_update_own" ON webhooks
    FOR UPDATE TO authenticated
    USING (owner_id = (SELECT auth.uid()))
    WITH CHECK (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "webhooks_delete_own" ON webhooks;
CREATE POLICY "webhooks_delete_own" ON webhooks
    FOR DELETE TO authenticated
    USING (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "webhook_deliveries_select_own" ON webhook_deliveries;
CREATE POLICY "webhook_deliveries_select_own" ON webhook_deliveries
    FOR SELECT TO authenticated
    USING (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "webhook_deliveries_insert_own" ON webhook_deliveries;
CREATE POLICY "webhook_deliveries_insert_own" ON webhook_deliveries
    FOR INSERT TO authenticated
    WITH CHECK (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "webhook_deliveries_update_own" ON webhook_deliveries;
CREATE POLICY "webhook_deliveries_update_own" ON webhook_deliveries
    FOR UPDATE TO authenticated
    USING (owner_id = (SELECT auth.uid()))
    WITH CHECK (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "webhook_deliveries_delete_own" ON webhook_deliveries;
CREATE POLICY "webhook_deliveries_delete_own" ON webhook_deliveries
    FOR DELETE TO authenticated
    USING (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "invitations_select_own" ON invitations;
CREATE POLICY "invitations_select_own" ON invitations
    FOR SELECT TO authenticated
    USING (owner_id = (SELECT auth.uid()) AND public.is_manager_role());
DROP POLICY IF EXISTS "invitations_insert_own" ON invitations;
CREATE POLICY "invitations_insert_own" ON invitations
    FOR INSERT TO authenticated
    WITH CHECK (owner_id = (SELECT auth.uid()) AND public.is_manager_role());
DROP POLICY IF EXISTS "invitations_update_own" ON invitations;
CREATE POLICY "invitations_update_own" ON invitations
    FOR UPDATE TO authenticated
    USING (owner_id = (SELECT auth.uid()) AND public.is_manager_role())
    WITH CHECK (owner_id = (SELECT auth.uid()) AND public.is_manager_role());
DROP POLICY IF EXISTS "invitations_delete_own" ON invitations;
CREATE POLICY "invitations_delete_own" ON invitations
    FOR DELETE TO authenticated
    USING (owner_id = (SELECT auth.uid()) AND public.is_manager_role());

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

DROP POLICY IF EXISTS "audits_select_own" ON audits;
CREATE POLICY "audits_select_own" ON audits
    FOR SELECT TO authenticated
    USING (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "audits_insert_own" ON audits;
CREATE POLICY "audits_insert_own" ON audits
    FOR INSERT TO authenticated
    WITH CHECK (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "audits_update_own" ON audits;
CREATE POLICY "audits_update_own" ON audits
    FOR UPDATE TO authenticated
    USING (owner_id = (SELECT auth.uid()))
    WITH CHECK (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "audits_delete_own" ON audits;
CREATE POLICY "audits_delete_own" ON audits
    FOR DELETE TO authenticated
    USING (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "nonconformities_select_own" ON nonconformities;
CREATE POLICY "nonconformities_select_own" ON nonconformities
    FOR SELECT TO authenticated
    USING (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "nonconformities_insert_own" ON nonconformities;
CREATE POLICY "nonconformities_insert_own" ON nonconformities
    FOR INSERT TO authenticated
    WITH CHECK (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "nonconformities_update_own" ON nonconformities;
CREATE POLICY "nonconformities_update_own" ON nonconformities
    FOR UPDATE TO authenticated
    USING (owner_id = (SELECT auth.uid()))
    WITH CHECK (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "nonconformities_delete_own" ON nonconformities;
CREATE POLICY "nonconformities_delete_own" ON nonconformities
    FOR DELETE TO authenticated
    USING (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "audit_findings_select_own" ON audit_findings;
CREATE POLICY "audit_findings_select_own" ON audit_findings
    FOR SELECT TO authenticated
    USING (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "audit_findings_insert_own" ON audit_findings;
CREATE POLICY "audit_findings_insert_own" ON audit_findings
    FOR INSERT TO authenticated
    WITH CHECK (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "audit_findings_update_own" ON audit_findings;
CREATE POLICY "audit_findings_update_own" ON audit_findings
    FOR UPDATE TO authenticated
    USING (owner_id = (SELECT auth.uid()))
    WITH CHECK (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "audit_findings_delete_own" ON audit_findings;
CREATE POLICY "audit_findings_delete_own" ON audit_findings
    FOR DELETE TO authenticated
    USING (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "risks_select_own" ON risks;
CREATE POLICY "risks_select_own" ON risks
    FOR SELECT TO authenticated
    USING (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "risks_insert_own" ON risks;
CREATE POLICY "risks_insert_own" ON risks
    FOR INSERT TO authenticated
    WITH CHECK (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "risks_update_own" ON risks;
CREATE POLICY "risks_update_own" ON risks
    FOR UPDATE TO authenticated
    USING (owner_id = (SELECT auth.uid()))
    WITH CHECK (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "risks_delete_own" ON risks;
CREATE POLICY "risks_delete_own" ON risks
    FOR DELETE TO authenticated
    USING (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "documents_select_own" ON documents;
CREATE POLICY "documents_select_own" ON documents
    FOR SELECT TO authenticated
    USING (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "documents_insert_own" ON documents;
CREATE POLICY "documents_insert_own" ON documents
    FOR INSERT TO authenticated
    WITH CHECK (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "documents_update_own" ON documents;
CREATE POLICY "documents_update_own" ON documents
    FOR UPDATE TO authenticated
    USING (owner_id = (SELECT auth.uid()))
    WITH CHECK (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "documents_delete_own" ON documents;
CREATE POLICY "documents_delete_own" ON documents
    FOR DELETE TO authenticated
    USING (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "suppliers_select_own" ON suppliers;
CREATE POLICY "suppliers_select_own" ON suppliers
    FOR SELECT TO authenticated
    USING (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "suppliers_insert_own" ON suppliers;
CREATE POLICY "suppliers_insert_own" ON suppliers
    FOR INSERT TO authenticated
    WITH CHECK (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "suppliers_update_own" ON suppliers;
CREATE POLICY "suppliers_update_own" ON suppliers
    FOR UPDATE TO authenticated
    USING (owner_id = (SELECT auth.uid()))
    WITH CHECK (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "suppliers_delete_own" ON suppliers;
CREATE POLICY "suppliers_delete_own" ON suppliers
    FOR DELETE TO authenticated
    USING (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "document_acknowledgments_select_own" ON document_acknowledgments;
CREATE POLICY "document_acknowledgments_select_own" ON document_acknowledgments
    FOR SELECT TO authenticated
    USING (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "document_acknowledgments_insert_own" ON document_acknowledgments;
CREATE POLICY "document_acknowledgments_insert_own" ON document_acknowledgments
    FOR INSERT TO authenticated
    WITH CHECK (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "document_acknowledgments_update_own" ON document_acknowledgments;
CREATE POLICY "document_acknowledgments_update_own" ON document_acknowledgments
    FOR UPDATE TO authenticated
    USING (owner_id = (SELECT auth.uid()))
    WITH CHECK (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "document_acknowledgments_delete_own" ON document_acknowledgments;
CREATE POLICY "document_acknowledgments_delete_own" ON document_acknowledgments
    FOR DELETE TO authenticated
    USING (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "training_records_select_own" ON training_records;
CREATE POLICY "training_records_select_own" ON training_records
    FOR SELECT TO authenticated
    USING (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "training_records_insert_own" ON training_records;
CREATE POLICY "training_records_insert_own" ON training_records
    FOR INSERT TO authenticated
    WITH CHECK (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "training_records_update_own" ON training_records;
CREATE POLICY "training_records_update_own" ON training_records
    FOR UPDATE TO authenticated
    USING (owner_id = (SELECT auth.uid()))
    WITH CHECK (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "training_records_delete_own" ON training_records;
CREATE POLICY "training_records_delete_own" ON training_records
    FOR DELETE TO authenticated
    USING (owner_id = (SELECT auth.uid()));

-- ============================================================================
-- Grants (least privilege; RLS still restricts row visibility)
-- Supabase projects provide anon/authenticated/service_role roles and the
-- auth schema. The backend uses service_role when SUPABASE_SERVICE_KEY is set.
-- ============================================================================
-- Direct PostgREST access to GPP application tables is not used by the
-- frontend (Supabase Auth only) or backend/edge functions (service_role).
-- Object-scoped only: no default privilege changes, no schema-wide grants or
-- revokes, no schema-level revokes; foreign objects in schema public are untouched.
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

REVOKE ALL PRIVILEGES ON TABLE
    public.profiles,
    public.sites,
    public.public_links,
    public.api_tokens,
    public.webhooks,
    public.webhook_deliveries,
    public.invitations,
    public.evaluations,
    public.processes,
    public.action_plans,
    public.evaluation_templates,
    public.evaluation_schedules,
    public.industry_benchmarks,
    public.audits,
    public.nonconformities,
    public.audit_findings,
    public.risks,
    public.documents,
    public.suppliers,
    public.document_acknowledgments,
    public.training_records
FROM PUBLIC, anon, authenticated;

GRANT ALL PRIVILEGES ON TABLE
    public.profiles,
    public.sites,
    public.public_links,
    public.api_tokens,
    public.webhooks,
    public.webhook_deliveries,
    public.invitations,
    public.evaluations,
    public.processes,
    public.action_plans,
    public.evaluation_templates,
    public.evaluation_schedules,
    public.industry_benchmarks,
    public.audits,
    public.nonconformities,
    public.audit_findings,
    public.risks,
    public.documents,
    public.suppliers,
    public.document_acknowledgments,
    public.training_records
TO service_role;

-- ============================================================================
-- Verification:
-- SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'public';
-- SELECT count(*) FROM pg_policies WHERE schemaname = 'public';
-- SELECT count(*) FROM industry_benchmarks;
-- ============================================================================
