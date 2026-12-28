-- supabase/migrations/014_roadmap_phase3e.sql
-- Roadmap phase 3E: invitations with role, token, status and expiry.
-- Idempotent: safe to run on existing and fresh databases.

-- ---------------------------------------------------------------------------
-- 1. invitations: role invitations with owner-scoped RLS
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.invitations (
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

CREATE INDEX IF NOT EXISTS invitations_owner_id_idx ON public.invitations (owner_id);
CREATE UNIQUE INDEX IF NOT EXISTS invitations_token_idx ON public.invitations (token);

ALTER TABLE public.invitations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "invitations_select_own" ON public.invitations;
CREATE POLICY "invitations_select_own" ON public.invitations
    FOR SELECT TO authenticated
    USING (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "invitations_insert_own" ON public.invitations;
CREATE POLICY "invitations_insert_own" ON public.invitations
    FOR INSERT TO authenticated
    WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "invitations_update_own" ON public.invitations;
CREATE POLICY "invitations_update_own" ON public.invitations
    FOR UPDATE TO authenticated
    USING (owner_id = (SELECT auth.uid()))
    WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "invitations_delete_own" ON public.invitations;
CREATE POLICY "invitations_delete_own" ON public.invitations
    FOR DELETE TO authenticated
    USING (owner_id = (SELECT auth.uid()));
