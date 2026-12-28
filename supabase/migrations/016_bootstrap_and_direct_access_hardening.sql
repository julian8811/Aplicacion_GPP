-- supabase/migrations/016_bootstrap_and_direct_access_hardening.sql
-- Forward-only hardening (does not edit 014/015):
--   1. Explicit, fail-closed initial owner bootstrap SQL function requiring an
--      explicit auth user id, matching email and verified email
--      (auth.users.email_confirmed_at NOT NULL), with advisory-lock concurrency
--      and idempotent retries for the same owner. It does not impose a global
--      single-owner constraint: later legitimate owners can still be promoted
--      explicitly by service_role/owner SQL. Multiple pre-existing owners make
--      the function fail closed.
--   2. Atomic invitation acceptance RPC for backend service_role: locks the
--      invitation row, revalidates and grants role + marks accepted in one
--      transaction; any failure rolls back both changes.
--   3. Revoke direct PostgREST privileges on the identified GPP tables only
--      from PUBLIC/anon/authenticated; grant them to service_role. No global
--      ON ALL TABLES/SEQUENCES statements, no schema revokes and no changes to
--      existing default privileges or foreign/other objects.
-- Idempotent: safe on fresh and existing databases.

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

    UPDATE public.profiles SET role = p_role WHERE id = p_user_id;
    IF NOT FOUND THEN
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
