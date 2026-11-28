-- ============================================================================
-- LocalKhela Phase 3 Migration 004: Overthrows Constraint & Correction RPC
-- ============================================================================

-- Allow bat_runs up to 12 to handle boundary/running + overthrows safely
ALTER TABLE public.deliveries DROP CONSTRAINT IF EXISTS deliveries_bat_runs_check;
ALTER TABLE public.deliveries ADD CONSTRAINT deliveries_bat_runs_check CHECK (bat_runs BETWEEN 0 AND 12);

-- Non-destructive delivery correction RPC (voids old delivery and records audit replacement)
CREATE OR REPLACE FUNCTION public.correct_delivery(
  p_old_delivery_id UUID,
  p_expected_version INTEGER,
  p_bat_runs INTEGER,
  p_extras INTEGER,
  p_extra_type public.extra_type,
  p_is_legal_delivery BOOLEAN,
  p_wicket_type public.wicket_type,
  p_dismissed_player_id UUID,
  p_reason TEXT,
  p_idempotency_key TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_old public.deliveries;
  v_innings public.innings;
  v_next_seq INTEGER;
  v_replacement public.deliveries;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_old FROM public.deliveries WHERE id = p_old_delivery_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Original delivery not found';
  END IF;

  IF NOT public.is_match_scorer(v_old.match_id) THEN
    RAISE EXCEPTION 'User is not authorized to correct this match';
  END IF;

  SELECT * INTO v_innings FROM public.innings WHERE id = v_old.innings_id FOR UPDATE;
  IF v_innings.version <> p_expected_version THEN
    RAISE EXCEPTION 'VERSION_CONFLICT: expected %, actual %', p_expected_version, v_innings.version;
  END IF;

  UPDATE public.deliveries SET is_voided = true WHERE id = p_old_delivery_id;

  SELECT COALESCE(MAX(sequence_number), 0) + 1 INTO v_next_seq
  FROM public.deliveries
  WHERE innings_id = v_old.innings_id;

  INSERT INTO public.deliveries (
    match_id, innings_id, sequence_number, over_index, legal_ball_count,
    striker_id, non_striker_id, bowler_id, bat_runs, extras, extra_type,
    total_runs, is_legal_delivery, wicket_type, dismissed_player_id,
    is_free_hit, scorer_id, idempotency_key
  )
  VALUES (
    v_old.match_id, v_old.innings_id, v_next_seq, v_old.over_index, v_old.legal_ball_count,
    v_old.striker_id, v_old.non_striker_id, v_old.bowler_id, p_bat_runs, p_extras, p_extra_type,
    p_bat_runs + p_extras, p_is_legal_delivery, p_wicket_type, p_dismissed_player_id,
    v_old.is_free_hit, v_uid, p_idempotency_key
  )
  RETURNING * INTO v_replacement;

  UPDATE public.innings SET version = version + 1 WHERE id = v_old.innings_id;

  INSERT INTO public.score_events (
    match_id, innings_id, delivery_id, event_type, reason, payload, actor_id
  )
  VALUES (
    v_old.match_id,
    v_old.innings_id,
    v_replacement.id,
    'correct',
    COALESCE(NULLIF(trim(p_reason), ''), 'Delivery correction'),
    jsonb_build_object('voided_id', p_old_delivery_id, 'replacement', to_jsonb(v_replacement)),
    v_uid
  );

  RETURN jsonb_build_object(
    'status', 'corrected',
    'new_version', v_innings.version + 1,
    'delivery', to_jsonb(v_replacement)
  );
END;
$$;
