-- supabase/migrations/017_reject_owner_downgrade_on_invitation.sql
-- Forward-only hardening (does not edit 014/015/016):
--   Accepting an invitation must never downgrade an existing owner profile.
--   The acceptance RPC locks the profile row, returns 'owner_protected' without
--   consuming the invitation or changing the profile when current role is owner,
--   and preserves existing replacement semantics for all other roles.
--   No table grants, default privileges, schema or sequence changes.
-- Idempotent: safe on fresh and existing databases.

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
