-- supabase/migrations/015_harden_profile_and_invitation_roles.sql
-- Forward-only authorization hardening (does not edit 014):
--   1. Direct PostgREST clients (authenticated/anon) cannot change profile
--      role/email/id or insert profiles; backend service_role retains access.
--   2. Invitation RLS requires a manager (owner/admin) profile in addition to
--      owner_id = auth.uid(), preventing self-minted admin invitations.
-- Idempotent: safe on fresh and existing databases; existing rows untouched.

-- ---------------------------------------------------------------------------
-- 1. Guard privileged profile fields against direct client mutation
-- ---------------------------------------------------------------------------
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

DROP TRIGGER IF EXISTS guard_profiles_security_fields ON public.profiles;
CREATE TRIGGER guard_profiles_security_fields
    BEFORE INSERT OR UPDATE ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.guard_profiles_security_fields();

-- ---------------------------------------------------------------------------
-- 2. Manager check helper for invitation policies
-- ---------------------------------------------------------------------------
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

-- ---------------------------------------------------------------------------
-- 3. Replace invitation policies (014 remains untouched)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "invitations_select_own" ON public.invitations;
CREATE POLICY "invitations_select_own" ON public.invitations
    FOR SELECT TO authenticated
    USING (owner_id = (SELECT auth.uid()) AND public.is_manager_role());

DROP POLICY IF EXISTS "invitations_insert_own" ON public.invitations;
CREATE POLICY "invitations_insert_own" ON public.invitations
    FOR INSERT TO authenticated
    WITH CHECK (owner_id = (SELECT auth.uid()) AND public.is_manager_role());

DROP POLICY IF EXISTS "invitations_update_own" ON public.invitations;
CREATE POLICY "invitations_update_own" ON public.invitations
    FOR UPDATE TO authenticated
    USING (owner_id = (SELECT auth.uid()) AND public.is_manager_role())
    WITH CHECK (owner_id = (SELECT auth.uid()) AND public.is_manager_role());

DROP POLICY IF EXISTS "invitations_delete_own" ON public.invitations;
CREATE POLICY "invitations_delete_own" ON public.invitations
    FOR DELETE TO authenticated
    USING (owner_id = (SELECT auth.uid()) AND public.is_manager_role());
