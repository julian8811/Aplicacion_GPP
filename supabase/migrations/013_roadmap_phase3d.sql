-- supabase/migrations/013_roadmap_phase3d.sql
-- Roadmap phase 3D: personal API tokens and webhooks with delivery log.
-- Idempotent: safe to run on existing and fresh databases.

-- ---------------------------------------------------------------------------
-- 1. api_tokens: hashed personal API tokens with owner-scoped RLS
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.api_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    token_prefix TEXT NOT NULL,
    last_used_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS api_tokens_owner_id_idx ON public.api_tokens (owner_id);

ALTER TABLE public.api_tokens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "api_tokens_select_own" ON public.api_tokens;
CREATE POLICY "api_tokens_select_own" ON public.api_tokens
    FOR SELECT TO authenticated
    USING (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "api_tokens_insert_own" ON public.api_tokens;
CREATE POLICY "api_tokens_insert_own" ON public.api_tokens
    FOR INSERT TO authenticated
    WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "api_tokens_update_own" ON public.api_tokens;
CREATE POLICY "api_tokens_update_own" ON public.api_tokens
    FOR UPDATE TO authenticated
    USING (owner_id = (SELECT auth.uid()))
    WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "api_tokens_delete_own" ON public.api_tokens;
CREATE POLICY "api_tokens_delete_own" ON public.api_tokens
    FOR DELETE TO authenticated
    USING (owner_id = (SELECT auth.uid()));

-- ---------------------------------------------------------------------------
-- 2. webhooks: subscribed endpoints with owner-scoped RLS
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.webhooks (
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

CREATE INDEX IF NOT EXISTS webhooks_owner_id_idx ON public.webhooks (owner_id);

ALTER TABLE public.webhooks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "webhooks_select_own" ON public.webhooks;
CREATE POLICY "webhooks_select_own" ON public.webhooks
    FOR SELECT TO authenticated
    USING (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "webhooks_insert_own" ON public.webhooks;
CREATE POLICY "webhooks_insert_own" ON public.webhooks
    FOR INSERT TO authenticated
    WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "webhooks_update_own" ON public.webhooks;
CREATE POLICY "webhooks_update_own" ON public.webhooks
    FOR UPDATE TO authenticated
    USING (owner_id = (SELECT auth.uid()))
    WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "webhooks_delete_own" ON public.webhooks;
CREATE POLICY "webhooks_delete_own" ON public.webhooks
    FOR DELETE TO authenticated
    USING (owner_id = (SELECT auth.uid()));

-- ---------------------------------------------------------------------------
-- 3. webhook_deliveries: delivery audit log with owner-scoped RLS
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.webhook_deliveries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    webhook_id UUID NOT NULL REFERENCES public.webhooks(id) ON DELETE CASCADE,
    event TEXT NOT NULL,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    status_code INTEGER,
    success BOOLEAN NOT NULL DEFAULT false,
    error TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS webhook_deliveries_owner_id_idx ON public.webhook_deliveries (owner_id);
CREATE INDEX IF NOT EXISTS webhook_deliveries_webhook_id_idx ON public.webhook_deliveries (webhook_id);

ALTER TABLE public.webhook_deliveries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "webhook_deliveries_select_own" ON public.webhook_deliveries;
CREATE POLICY "webhook_deliveries_select_own" ON public.webhook_deliveries
    FOR SELECT TO authenticated
    USING (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "webhook_deliveries_insert_own" ON public.webhook_deliveries;
CREATE POLICY "webhook_deliveries_insert_own" ON public.webhook_deliveries
    FOR INSERT TO authenticated
    WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "webhook_deliveries_update_own" ON public.webhook_deliveries;
CREATE POLICY "webhook_deliveries_update_own" ON public.webhook_deliveries
    FOR UPDATE TO authenticated
    USING (owner_id = (SELECT auth.uid()))
    WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "webhook_deliveries_delete_own" ON public.webhook_deliveries;
CREATE POLICY "webhook_deliveries_delete_own" ON public.webhook_deliveries
    FOR DELETE TO authenticated
    USING (owner_id = (SELECT auth.uid()));
