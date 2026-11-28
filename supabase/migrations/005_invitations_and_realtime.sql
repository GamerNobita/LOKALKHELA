-- ============================================================================
-- LocalKhela Phase 4 Migration 005: Invitations RPCs & Realtime Publication
-- ============================================================================

-- 1. Enable Supabase Realtime on public-safe match & scoring tables ONLY
--    (Never publish private tables like invitations, notifications, or profiles)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.deliveries;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.innings;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.matches;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.match_results;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.stream_sessions;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;

-- 2. Admin-only Invitation Generator (stores SHA-256 hash only; returns plaintext once)
CREATE OR REPLACE FUNCTION public.create_match_invitation(
  p_match_id UUID,
  p_invited_role public.app_role DEFAULT 'scorer',
  p_max_uses INTEGER DEFAULT 1,
  p_expires_in_hours INTEGER DEFAULT 24,
  p_requires_admin_approval BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_plain_token TEXT;
  v_hash TEXT;
  v_expires_at TIMESTAMPTZ;
  v_inv public.invitations;
BEGIN
  IF v_uid IS NULL OR NOT public.is_owner_or_admin() THEN
    RAISE EXCEPTION 'Only an approved Owner or Admin can create match invitations.';
  END IF;

  IF p_invited_role NOT IN ('scorer', 'assistant_scorer', 'admin') THEN
    RAISE EXCEPTION 'Invalid invitation role: %', p_invited_role;
  END IF;

  IF p_max_uses < 1 OR p_max_uses > 50 THEN
    RAISE EXCEPTION 'max_uses must be between 1 and 50.';
  END IF;

  IF p_expires_in_hours < 1 OR p_expires_in_hours > 168 THEN
    RAISE EXCEPTION 'expires_in_hours must be between 1 and 168.';
  END IF;

  v_plain_token := encode(gen_random_bytes(24), 'hex');
  v_hash := encode(digest(v_plain_token, 'sha256'), 'hex');
  v_expires_at := now() + make_interval(hours => p_expires_in_hours);

  INSERT INTO public.invitations (
    match_id, token_hash, invited_role, requires_admin_approval,
    max_uses, use_count, expires_at, created_by
  )
  VALUES (
    p_match_id, v_hash, p_invited_role, p_requires_admin_approval,
    p_max_uses, 0, v_expires_at, v_uid
  )
  RETURNING * INTO v_inv;

  RETURN jsonb_build_object(
    'invitation_id', v_inv.id,
    'plain_token', v_plain_token,
    'match_id', v_inv.match_id,
    'invited_role', v_inv.invited_role,
    'max_uses', v_inv.max_uses,
    'expires_at', v_inv.expires_at,
    'requires_admin_approval', v_inv.requires_admin_approval
  );
END;
$$;

-- 3. Immediate Invitation Revocation
CREATE OR REPLACE FUNCTION public.revoke_match_invitation(p_invitation_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_owner_or_admin() THEN
    RAISE EXCEPTION 'Owner or Admin permission required.';
  END IF;

  UPDATE public.invitations
  SET revoked_at = now()
  WHERE id = p_invitation_id AND revoked_at IS NULL;

  RETURN FOUND;
END;
$$;

-- 4. Approve or Unapprove Match Member
CREATE OR REPLACE FUNCTION public.approve_match_member(
  p_match_id UUID,
  p_user_id UUID,
  p_is_approved BOOLEAN DEFAULT true
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_owner_or_admin() THEN
    RAISE EXCEPTION 'Owner or Admin permission required.';
  END IF;

  UPDATE public.match_members
  SET
    is_approved = p_is_approved,
    revoked_at = CASE WHEN p_is_approved THEN NULL ELSE revoked_at END,
    updated_at = now()
  WHERE match_id = p_match_id AND user_id = p_user_id;

  RETURN FOUND;
END;
$$;
