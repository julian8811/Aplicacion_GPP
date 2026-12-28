-- supabase/migrations/012_roadmap_phase3b.sql
-- Roadmap phase 3B: sites/units catalog, evaluation site/public-link linkage,
-- and public self-assessment links.
-- Idempotent: safe to run on existing and fresh databases.

-- ---------------------------------------------------------------------------
-- 1. sites: multi-site / unit catalog with owner-scoped RLS
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.sites (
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

CREATE INDEX IF NOT EXISTS sites_owner_id_idx ON public.sites (owner_id);

ALTER TABLE public.sites ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "sites_select_own" ON public.sites;
CREATE POLICY "sites_select_own" ON public.sites
    FOR SELECT TO authenticated
    USING (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "sites_insert_own" ON public.sites;
CREATE POLICY "sites_insert_own" ON public.sites
    FOR INSERT TO authenticated
    WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "sites_update_own" ON public.sites;
CREATE POLICY "sites_update_own" ON public.sites
    FOR UPDATE TO authenticated
    USING (owner_id = (SELECT auth.uid()))
    WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "sites_delete_own" ON public.sites;
CREATE POLICY "sites_delete_own" ON public.sites
    FOR DELETE TO authenticated
    USING (owner_id = (SELECT auth.uid()));

-- ---------------------------------------------------------------------------
-- 2. public_links: public self-assessment links with unique token + RLS
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.public_links (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    token TEXT NOT NULL UNIQUE,
    label TEXT NOT NULL,
    site_id UUID REFERENCES public.sites(id) ON DELETE SET NULL,
    status TEXT DEFAULT 'activa' CHECK (status IN ('activa', 'revocada')),
    expires_at DATE,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS public_links_owner_id_idx ON public.public_links (owner_id);

ALTER TABLE public.public_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "public_links_select_own" ON public.public_links;
CREATE POLICY "public_links_select_own" ON public.public_links
    FOR SELECT TO authenticated
    USING (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "public_links_insert_own" ON public.public_links;
CREATE POLICY "public_links_insert_own" ON public.public_links
    FOR INSERT TO authenticated
    WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "public_links_update_own" ON public.public_links;
CREATE POLICY "public_links_update_own" ON public.public_links
    FOR UPDATE TO authenticated
    USING (owner_id = (SELECT auth.uid()))
    WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "public_links_delete_own" ON public.public_links;
CREATE POLICY "public_links_delete_own" ON public.public_links
    FOR DELETE TO authenticated
    USING (owner_id = (SELECT auth.uid()));

-- ---------------------------------------------------------------------------
-- 3. evaluations: optional site/public-link linkage + respondent name
-- ---------------------------------------------------------------------------
ALTER TABLE public.evaluations ADD COLUMN IF NOT EXISTS site_id UUID;
ALTER TABLE public.evaluations ADD COLUMN IF NOT EXISTS public_link_id UUID;
ALTER TABLE public.evaluations ADD COLUMN IF NOT EXISTS respondent_name TEXT;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'evaluations_site_id_fkey'
          AND conrelid = 'public.evaluations'::regclass
    ) THEN
        ALTER TABLE public.evaluations
            ADD CONSTRAINT evaluations_site_id_fkey
            FOREIGN KEY (site_id) REFERENCES public.sites(id) ON DELETE SET NULL;
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'evaluations_public_link_id_fkey'
          AND conrelid = 'public.evaluations'::regclass
    ) THEN
        ALTER TABLE public.evaluations
            ADD CONSTRAINT evaluations_public_link_id_fkey
            FOREIGN KEY (public_link_id) REFERENCES public.public_links(id) ON DELETE SET NULL;
    END IF;
END $$;
