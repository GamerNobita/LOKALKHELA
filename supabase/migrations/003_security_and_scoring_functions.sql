-- ============================================================================
-- LocalKhela Phase 2 Migration 003: Transactional Scoring, Audit & Permission RPCs
-- ============================================================================

-- 1. Transactional Delivery Commit with Idempotency & Optimistic Locking
CREATE OR REPLACE FUNCTION public.commit_delivery(
  p_match_id UUID,
  p_innings_id UUID,
  p_expected_version INTEGER,
  p_over_index INTEGER,
  p_legal_ball_count INTEGER,
  p_striker_id UUID,
  p_non_striker_id UUID,
  p_bowler_id UUID,
  p_bat_runs INTEGER,
  p_extras INTEGER,
  p_extra_type public.extra_type,
  p_is_legal_delivery BOOLEAN,
  p_wicket_type public.wicket_type,
  p_dismissed_player_id UUID,
  p_is_free_hit BOOLEAN,
  p_idempotency_key TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_existing public.deliveries;
  v_innings public.innings;
  v_next_seq INTEGER;
  v_inserted public.deliveries;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT public.is_match_scorer(p_match_id) THEN
    RAISE EXCEPTION 'User is not an approved scorer for this match';
  END IF;

  -- Idempotency check before version conflict check
  SELECT * INTO v_existing
  FROM public.deliveries
  WHERE idempotency_key = p_idempotency_key;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'status', 'duplicate_ignored',
      'delivery', to_jsonb(v_existing)
    );
  END IF;

  -- Lock innings row for optimistic concurrency
  SELECT * INTO v_innings
  FROM public.innings
  WHERE id = p_innings_id AND match_id = p_match_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Innings not found for match';
  END IF;

  IF v_innings.is_completed THEN
    RAISE EXCEPTION 'Innings is already completed';
  END IF;

  IF v_innings.version <> p_expected_version THEN
    RAISE EXCEPTION 'VERSION_CONFLICT: expected %, actual %', p_expected_version, v_innings.version;
  END IF;

  SELECT COALESCE(MAX(sequence_number), 0) + 1 INTO v_next_seq
  FROM public.deliveries
  WHERE innings_id = p_innings_id;

  INSERT INTO public.deliveries (
    match_id, innings_id, sequence_number, over_index, legal_ball_count,
    striker_id, non_striker_id, bowler_id, bat_runs, extras, extra_type,
    total_runs, is_legal_delivery, wicket_type, dismissed_player_id,
    is_free_hit, scorer_id, idempotency_key
  )
  VALUES (
    p_match_id, p_innings_id, v_next_seq, p_over_index, p_legal_ball_count,
    p_striker_id, p_non_striker_id, p_bowler_id, p_bat_runs, p_extras, p_extra_type,
    p_bat_runs + p_extras, p_is_legal_delivery, p_wicket_type, p_dismissed_player_id,
    p_is_free_hit, v_uid, p_idempotency_key
  )
  RETURNING * INTO v_inserted;

  UPDATE public.innings
  SET version = version + 1
  WHERE id = p_innings_id;

  INSERT INTO public.score_events (
    match_id, innings_id, delivery_id, event_type, payload, actor_id
  )
  VALUES (
    p_match_id, p_innings_id, v_inserted.id, 'commit', to_jsonb(v_inserted), v_uid
  );

  RETURN jsonb_build_object(
    'status', 'committed',
    'new_version', v_innings.version + 1,
    'delivery', to_jsonb(v_inserted)
  );
END;
$$;

-- 2. Non-Destructive Undo / Void with Append-Only Audit Log
CREATE OR REPLACE FUNCTION public.void_delivery(
  p_delivery_id UUID,
  p_expected_version INTEGER,
  p_reason TEXT DEFAULT 'Undo last delivery'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_delivery public.deliveries;
  v_innings public.innings;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_delivery FROM public.deliveries WHERE id = p_delivery_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Delivery not found';
  END IF;

  IF NOT public.is_match_scorer(v_delivery.match_id) THEN
    RAISE EXCEPTION 'User is not authorized to correct this match';
  END IF;

  SELECT * INTO v_innings FROM public.innings WHERE id = v_delivery.innings_id FOR UPDATE;
  IF v_innings.version <> p_expected_version THEN
    RAISE EXCEPTION 'VERSION_CONFLICT: expected %, actual %', p_expected_version, v_innings.version;
  END IF;

  IF v_delivery.is_voided THEN
    RETURN jsonb_build_object('status', 'already_voided');
  END IF;

  UPDATE public.deliveries SET is_voided = true WHERE id = p_delivery_id;
  UPDATE public.innings SET version = version + 1 WHERE id = v_delivery.innings_id;

  INSERT INTO public.score_events (
    match_id, innings_id, delivery_id, event_type, reason, payload, actor_id
  )
  VALUES (
    v_delivery.match_id, v_delivery.innings_id, p_delivery_id, 'void', p_reason, to_jsonb(v_delivery), v_uid
  );

  RETURN jsonb_build_object(
    'status', 'voided',
    'new_version', v_innings.version + 1
  );
END;
$$;

-- 3. Replay-Protected Invitation Acceptance
CREATE OR REPLACE FUNCTION public.accept_match_invitation(p_plain_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_hash TEXT;
  v_inv public.invitations;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'You must sign in before accepting a scorer invitation.';
  END IF;

  v_hash := encode(digest(p_plain_token, 'sha256'), 'hex');

  SELECT * INTO v_inv
  FROM public.invitations
  WHERE token_hash = v_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitation token is invalid.';
  END IF;

  IF v_inv.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'This invitation has been revoked.';
  END IF;

  IF v_inv.expires_at < now() THEN
    RAISE EXCEPTION 'This invitation has expired.';
  END IF;

  IF v_inv.use_count >= v_inv.max_uses THEN
    RAISE EXCEPTION 'This invitation has reached its maximum usage limit.';
  END IF;

  UPDATE public.invitations
  SET use_count = use_count + 1
  WHERE id = v_inv.id;

  INSERT INTO public.match_members (
    match_id, user_id, member_role, is_approved, revoked_at, assigned_by
  )
  VALUES (
    v_inv.match_id,
    v_uid,
    v_inv.invited_role,
    NOT v_inv.requires_admin_approval,
    NULL,
    v_inv.created_by
  )
  ON CONFLICT (match_id, user_id) DO UPDATE
  SET
    member_role = EXCLUDED.member_role,
    is_approved = CASE WHEN v_inv.requires_admin_approval THEN public.match_members.is_approved ELSE true END,
    revoked_at = NULL,
    updated_at = now();

  -- Elevate viewer profile to scorer if currently viewer
  UPDATE public.profiles
  SET role = CASE WHEN role = 'viewer' THEN v_inv.invited_role ELSE role END
  WHERE id = v_uid;

  RETURN jsonb_build_object(
    'status', 'accepted',
    'match_id', v_inv.match_id,
    'role', v_inv.invited_role,
    'requires_approval', v_inv.requires_admin_approval
  );
END;
$$;

-- 4. Immediate Match Permission Revocation (Owner / Admin Only)
CREATE OR REPLACE FUNCTION public.revoke_match_member(p_match_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_owner_or_admin() THEN
    RAISE EXCEPTION 'Owner or Admin permission required';
  END IF;

  UPDATE public.match_members
  SET revoked_at = now(), is_approved = false
  WHERE match_id = p_match_id AND user_id = p_user_id;

  RETURN FOUND;
END;
$$;

-- 5. User Role Management (Owner / Admin Only)
CREATE OR REPLACE FUNCTION public.set_user_role(p_target_user_id UUID, p_new_role public.app_role, p_is_approved BOOLEAN DEFAULT true)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_role public.app_role;
BEGIN
  v_caller_role := public.current_app_role();
  IF v_caller_role NOT IN ('owner', 'admin') THEN
    RAISE EXCEPTION 'Owner or Admin permission required';
  END IF;

  IF p_new_role = 'owner' AND v_caller_role <> 'owner' THEN
    RAISE EXCEPTION 'Only an Owner can assign the Owner role';
  END IF;

  UPDATE public.profiles
  SET role = p_new_role, is_approved = p_is_approved
  WHERE id = p_target_user_id;

  RETURN FOUND;
END;
$$;
