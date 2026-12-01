-- ============================================================================
-- LocalKhela Migration 008: Configurable Impact Player Limits (1–5), Rule Lock,
-- Substitution Audit Correction, Broadcast Session History & Match Highlights
-- ============================================================================
-- Additive, non-destructive migration built strictly on top of Migration 007.
-- Execution order: Run 007_teams_impact_and_scoring_audit.sql BEFORE 008.
-- Zero private stream keys or video relay tables are created or stored.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Configurable Impact Player Rule Limit (1..5), Match-Start Lock & Correction
-- ----------------------------------------------------------------------------
ALTER TABLE public.match_substitutions
  ADD COLUMN IF NOT EXISTS is_voided BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS voided_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS void_reason TEXT,
  ADD COLUMN IF NOT EXISTS replaces_substitution_id UUID REFERENCES public.match_substitutions(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_match_substitutions_active
  ON public.match_substitutions(match_id, team_id, is_voided, created_at ASC);

-- Lock core match format, overs, players_per_side, teams, and rules_config once play begins
CREATE OR REPLACE FUNCTION public.enforce_match_rules_lock()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_has_started BOOLEAN;
BEGIN
  v_has_started := (OLD.status <> 'scheduled')
    OR EXISTS (SELECT 1 FROM public.innings i WHERE i.match_id = OLD.id);

  IF v_has_started THEN
    IF NEW.rules_config IS DISTINCT FROM OLD.rules_config
       OR NEW.match_format IS DISTINCT FROM OLD.match_format
       OR NEW.overs_limit IS DISTINCT FROM OLD.overs_limit
       OR NEW.players_per_side IS DISTINCT FROM OLD.players_per_side
       OR NEW.team_a_id IS DISTINCT FROM OLD.team_a_id
       OR NEW.team_b_id IS DISTINCT FROM OLD.team_b_id THEN
      RAISE EXCEPTION 'MATCH_RULES_LOCKED: Match format, overs, teams, and Impact Player limits cannot be changed after the match has started.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_match_rules_lock ON public.matches;
CREATE TRIGGER trg_enforce_match_rules_lock
  BEFORE UPDATE ON public.matches
  FOR EACH ROW EXECUTE FUNCTION public.enforce_match_rules_lock();

-- Enforce match-specific Impact Player limit (1..5) for nominations & activePlayingXI
CREATE OR REPLACE FUNCTION public.enforce_match_squad_rules()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_match public.matches;
  v_player_team_id UUID;
  v_impact_enabled BOOLEAN;
  v_impact_limit INTEGER;
  v_impact_count INTEGER;
  v_active_playing_count INTEGER;
BEGIN
  SELECT * INTO v_match FROM public.matches WHERE id = NEW.match_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Match not found for squad assignment.';
  END IF;

  IF NEW.team_id <> v_match.team_a_id AND NEW.team_id <> v_match.team_b_id THEN
    RAISE EXCEPTION 'Squad team_id must match Team A or Team B of the match.';
  END IF;

  SELECT team_id INTO v_player_team_id FROM public.players WHERE id = NEW.player_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Player not found.';
  END IF;

  IF v_player_team_id IS NOT NULL AND v_player_team_id <> NEW.team_id THEN
    RAISE EXCEPTION 'Player belongs to a different team and cannot be nominated for this side.';
  END IF;

  v_impact_enabled := COALESCE((v_match.rules_config ->> 'impactPlayerEnabled')::boolean, false);
  v_impact_limit := GREATEST(1, LEAST(5, COALESCE((v_match.rules_config ->> 'maxImpactSubsPerTeam')::integer, 1)));

  IF NEW.squad_role IN ('impact_candidate', 'impact_in') THEN
    IF NOT v_impact_enabled THEN
      RAISE EXCEPTION 'IMPACT_DISABLED: Enable Impact Player rules on this match before nominating Impact candidates.';
    END IF;

    SELECT COUNT(*) INTO v_impact_count
    FROM public.match_squad_members msm
    WHERE msm.match_id = NEW.match_id
      AND msm.team_id = NEW.team_id
      AND msm.squad_role IN ('impact_candidate', 'impact_in')
      AND msm.id <> COALESCE(NEW.id, '00000000-0000-0000-0000-000000000000'::uuid);

    IF v_impact_count >= v_impact_limit THEN
      RAISE EXCEPTION 'IMPACT_LIMIT_EXCEEDED: Each team may nominate at most % Impact Player candidate(s) for this match.', v_impact_limit;
    END IF;
  END IF;

  IF NEW.squad_role IN ('playing_xi', 'impact_in') THEN
    SELECT COUNT(*) INTO v_active_playing_count
    FROM public.match_squad_members msm
    WHERE msm.match_id = NEW.match_id
      AND msm.team_id = NEW.team_id
      AND msm.squad_role IN ('playing_xi', 'impact_in')
      AND msm.id <> COALESCE(NEW.id, '00000000-0000-0000-0000-000000000000'::uuid);

    IF v_active_playing_count >= v_match.players_per_side THEN
      RAISE EXCEPTION 'PLAYING_XI_LIMIT_EXCEEDED: Active playing lineup cannot exceed % players per side.', v_match.players_per_side;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- Update perform_impact_substitution to ignore voided substitutions when enforcing limits/duplicates
CREATE OR REPLACE FUNCTION public.perform_impact_substitution(
  p_match_id UUID,
  p_innings_id UUID,
  p_team_id UUID,
  p_player_out_id UUID,
  p_player_in_id UUID,
  p_reason TEXT DEFAULT 'Impact Player substitution'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_match public.matches;
  v_innings public.innings;
  v_enabled BOOLEAN;
  v_max_subs INTEGER;
  v_used_subs INTEGER;
  v_out_member public.match_squad_members;
  v_in_member public.match_squad_members;
  v_legal_balls INTEGER := 0;
  v_sub_row public.match_substitutions;
BEGIN
  IF v_uid IS NULL OR NOT public.is_match_scorer(p_match_id) THEN
    RAISE EXCEPTION 'Only the Match Owner or an approved match scorer can perform substitutions.';
  END IF;

  IF p_player_out_id = p_player_in_id THEN
    RAISE EXCEPTION 'Replaced player and incoming Impact Player must be different.';
  END IF;

  SELECT * INTO v_match
  FROM public.matches
  WHERE id = p_match_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Match not found.';
  END IF;

  IF v_match.status IN ('completed', 'abandoned') THEN
    RAISE EXCEPTION 'Substitutions are not allowed after a match is %.', v_match.status;
  END IF;

  IF p_team_id <> v_match.team_a_id AND p_team_id <> v_match.team_b_id THEN
    RAISE EXCEPTION 'Team does not belong to this match.';
  END IF;

  v_enabled := COALESCE((v_match.rules_config ->> 'impactPlayerEnabled')::boolean, false);
  IF NOT v_enabled THEN
    RAISE EXCEPTION 'Impact Player rule is not enabled for this match.';
  END IF;

  v_max_subs := GREATEST(1, LEAST(5, COALESCE((v_match.rules_config ->> 'maxImpactSubsPerTeam')::integer, 1)));

  SELECT COUNT(*) INTO v_used_subs
  FROM public.match_substitutions
  WHERE match_id = p_match_id
    AND team_id = p_team_id
    AND substitution_type = 'impact_player'
    AND is_voided = false;

  IF v_used_subs >= v_max_subs THEN
    RAISE EXCEPTION 'SUBSTITUTION_LIMIT_REACHED: This team has already used % of % allowed Impact Player substitution(s).', v_used_subs, v_max_subs;
  END IF;

  IF p_innings_id IS NOT NULL THEN
    SELECT * INTO v_innings FROM public.innings WHERE id = p_innings_id AND match_id = p_match_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Innings not found for this match.';
    END IF;
    IF v_innings.is_super_over THEN
      RAISE EXCEPTION 'Impact Player substitutions cannot be introduced during a Super Over.';
    END IF;
    SELECT COUNT(*) INTO v_legal_balls
    FROM public.deliveries
    WHERE innings_id = p_innings_id AND is_voided = false AND is_legal_delivery = true;
  END IF;

  SELECT * INTO v_out_member
  FROM public.match_squad_members
  WHERE match_id = p_match_id
    AND team_id = p_team_id
    AND player_id = p_player_out_id
  FOR UPDATE;

  IF NOT FOUND OR v_out_member.squad_role <> 'playing_xi' THEN
    RAISE EXCEPTION 'Outgoing player must currently be an active Playing XI member.';
  END IF;

  SELECT * INTO v_in_member
  FROM public.match_squad_members
  WHERE match_id = p_match_id
    AND team_id = p_team_id
    AND player_id = p_player_in_id
  FOR UPDATE;

  IF NOT FOUND OR v_in_member.squad_role <> 'impact_candidate' THEN
    RAISE EXCEPTION 'Incoming player must be a nominated Impact Player candidate who has not already entered the match.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.match_substitutions
    WHERE match_id = p_match_id
      AND is_voided = false
      AND (
        player_out_id = p_player_out_id
        OR player_in_id = p_player_in_id
        OR player_out_id = p_player_in_id
        OR player_in_id = p_player_out_id
      )
  ) THEN
    RAISE EXCEPTION 'DUPLICATE_SUBSTITUTION: One of these players is already involved in an active match substitution.';
  END IF;

  UPDATE public.match_squad_members
  SET squad_role = 'impact_out', updated_at = now()
  WHERE id = v_out_member.id;

  UPDATE public.match_squad_members
  SET squad_role = 'impact_in',
      batting_order = COALESCE(v_in_member.batting_order, v_out_member.batting_order),
      updated_at = now()
  WHERE id = v_in_member.id;

  INSERT INTO public.match_substitutions (
    match_id, innings_id, team_id, player_out_id, player_in_id,
    substitution_type, over_index, legal_ball_count, reason, actor_id
  )
  VALUES (
    p_match_id,
    p_innings_id,
    p_team_id,
    p_player_out_id,
    p_player_in_id,
    'impact_player',
    v_legal_balls / 6,
    v_legal_balls % 6,
    COALESCE(NULLIF(trim(p_reason), ''), 'Impact Player substitution'),
    v_uid
  )
  RETURNING * INTO v_sub_row;

  IF p_innings_id IS NOT NULL THEN
    INSERT INTO public.score_events (
      match_id, innings_id, delivery_id, event_type, reason, payload, actor_id
    )
    VALUES (
      p_match_id,
      p_innings_id,
      NULL,
      'substitution',
      v_sub_row.reason,
      to_jsonb(v_sub_row),
      v_uid
    );
  END IF;

  RETURN jsonb_build_object(
    'status', 'substituted',
    'substitution', to_jsonb(v_sub_row),
    'used_subs', v_used_subs + 1,
    'max_subs', v_max_subs
  );
END;
$$;

-- Non-destructive Impact Player substitution reversal / correction RPC
CREATE OR REPLACE FUNCTION public.correct_or_void_impact_substitution(
  p_substitution_id UUID,
  p_reason TEXT DEFAULT 'Accidental substitution reversed',
  p_new_player_out_id UUID DEFAULT NULL,
  p_new_player_in_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_sub public.match_substitutions;
  v_match public.matches;
  v_clean_reason TEXT;
  v_replacement_result JSONB := NULL;
  v_replacement_id UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  SELECT * INTO v_sub
  FROM public.match_substitutions
  WHERE id = p_substitution_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Substitution record not found.';
  END IF;

  IF NOT public.is_match_scorer(v_sub.match_id) THEN
    RAISE EXCEPTION 'Only the Match Owner or an approved match scorer can correct substitutions.';
  END IF;

  IF v_sub.is_voided THEN
    RAISE EXCEPTION 'This substitution has already been voided.';
  END IF;

  SELECT * INTO v_match
  FROM public.matches
  WHERE id = v_sub.match_id
  FOR UPDATE;

  IF v_match.status IN ('completed', 'abandoned') THEN
    RAISE EXCEPTION 'Cannot reverse substitutions after a match is %.', v_match.status;
  END IF;

  -- Guard: reject reversal if incoming player already participated in active deliveries after substitution
  IF EXISTS (
    SELECT 1
    FROM public.deliveries d
    WHERE d.match_id = v_sub.match_id
      AND d.is_voided = false
      AND d.recorded_at >= v_sub.created_at
      AND (
        d.striker_id = v_sub.player_in_id
        OR d.non_striker_id = v_sub.player_in_id
        OR d.bowler_id = v_sub.player_in_id
      )
  ) THEN
    RAISE EXCEPTION 'SUBSTITUTION_ALREADY_ACTIVE: Incoming player already batted or bowled after this substitution. Void those deliveries first before reversing the substitution.';
  END IF;

  v_clean_reason := COALESCE(NULLIF(trim(p_reason), ''), 'Accidental substitution reversed');

  -- Void without deleting historical audit row
  UPDATE public.match_substitutions
  SET is_voided = true,
      voided_at = now(),
      voided_by = v_uid,
      void_reason = v_clean_reason
  WHERE id = p_substitution_id
  RETURNING * INTO v_sub;

  -- Restore squad roles safely (incoming -> impact_candidate FIRST to satisfy active XI limit)
  UPDATE public.match_squad_members
  SET squad_role = 'impact_candidate', updated_at = now()
  WHERE match_id = v_sub.match_id
    AND team_id = v_sub.team_id
    AND player_id = v_sub.player_in_id
    AND squad_role = 'impact_in';

  UPDATE public.match_squad_members
  SET squad_role = 'playing_xi', updated_at = now()
  WHERE match_id = v_sub.match_id
    AND team_id = v_sub.team_id
    AND player_id = v_sub.player_out_id
    AND squad_role = 'impact_out';

  IF v_sub.innings_id IS NOT NULL THEN
    INSERT INTO public.score_events (
      match_id, innings_id, delivery_id, event_type, reason, payload, actor_id
    )
    VALUES (
      v_sub.match_id,
      v_sub.innings_id,
      NULL,
      'substitution',
      'VOID SUB: ' || v_clean_reason,
      jsonb_build_object('action', 'void_substitution', 'substitution', to_jsonb(v_sub)),
      v_uid
    );
  END IF;

  -- Optional immediate replacement substitution linked in audit chain
  IF p_new_player_out_id IS NOT NULL AND p_new_player_in_id IS NOT NULL THEN
    v_replacement_result := public.perform_impact_substitution(
      v_sub.match_id,
      v_sub.innings_id,
      v_sub.team_id,
      p_new_player_out_id,
      p_new_player_in_id,
      v_clean_reason
    );
    v_replacement_id := (v_replacement_result -> 'substitution' ->> 'id')::uuid;
    UPDATE public.match_substitutions
    SET replaces_substitution_id = p_substitution_id
    WHERE id = v_replacement_id;
  END IF;

  RETURN jsonb_build_object(
    'status', CASE WHEN p_new_player_out_id IS NOT NULL THEN 'corrected' ELSE 'voided' END,
    'voided_substitution', to_jsonb(v_sub),
    'replacement', v_replacement_result
  );
END;
$$;

REVOKE ALL ON FUNCTION public.correct_or_void_impact_substitution(UUID, TEXT, UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.correct_or_void_impact_substitution(UUID, TEXT, UUID, UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. Advanced Broadcast Metadata & Stream Session History (Zero Stream Keys)
-- ----------------------------------------------------------------------------
ALTER TABLE public.stream_sessions
  ADD COLUMN IF NOT EXISTS codec_preference TEXT NOT NULL DEFAULT 'auto_h264',
  ADD COLUMN IF NOT EXISTS workflow_mode TEXT NOT NULL DEFAULT 'two_phone',
  ADD COLUMN IF NOT EXISTS broadcast_metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.stream_sessions
  DROP CONSTRAINT IF EXISTS stream_sessions_codec_preference_check;
ALTER TABLE public.stream_sessions
  ADD CONSTRAINT stream_sessions_codec_preference_check
  CHECK (codec_preference IN ('auto_h264', 'prefer_h265'));

ALTER TABLE public.stream_sessions
  DROP CONSTRAINT IF EXISTS stream_sessions_workflow_mode_check;
ALTER TABLE public.stream_sessions
  ADD CONSTRAINT stream_sessions_workflow_mode_check
  CHECK (workflow_mode IN ('single_phone', 'two_phone', 'multi_device'));

ALTER TABLE public.stream_sessions
  DROP CONSTRAINT IF EXISTS stream_sessions_no_secret_metadata;
ALTER TABLE public.stream_sessions
  ADD CONSTRAINT stream_sessions_no_secret_metadata
  CHECK (
    broadcast_metadata::text !~* '(rtmps?://|stream_key|live-api-s\.facebook\.com|a\.rtmp\.youtube\.com)'
  );

ALTER TABLE public.stream_destinations
  ADD COLUMN IF NOT EXISTS target_fps INTEGER NOT NULL DEFAULT 30,
  ADD COLUMN IF NOT EXISTS preferred_codec TEXT NOT NULL DEFAULT 'h264';

ALTER TABLE public.stream_destinations
  DROP CONSTRAINT IF EXISTS stream_destinations_target_fps_check;
ALTER TABLE public.stream_destinations
  ADD CONSTRAINT stream_destinations_target_fps_check
  CHECK (target_fps IN (24, 30, 60));

ALTER TABLE public.stream_destinations
  DROP CONSTRAINT IF EXISTS stream_destinations_preferred_codec_check;
ALTER TABLE public.stream_destinations
  ADD CONSTRAINT stream_destinations_preferred_codec_check
  CHECK (preferred_codec IN ('h264', 'h265'));

CREATE TABLE IF NOT EXISTS public.stream_session_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stream_session_id UUID NOT NULL REFERENCES public.stream_sessions(id) ON DELETE CASCADE,
  match_id UUID NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK (
    event_type IN ('configured', 'started', 'stopped', 'reconnected', 'profile_changed', 'ended')
  ),
  quality_profile TEXT NOT NULL CHECK (quality_profile IN ('480p', '720p', '1080p')),
  codec_used TEXT NOT NULL DEFAULT 'h264' CHECK (codec_used IN ('h264', 'h265')),
  target_bitrate_kbps INTEGER NOT NULL DEFAULT 3500 CHECK (target_bitrate_kbps BETWEEN 400 AND 20000),
  target_fps INTEGER NOT NULL DEFAULT 30 CHECK (target_fps IN (24, 30, 60)),
  workflow_mode TEXT NOT NULL DEFAULT 'two_phone' CHECK (workflow_mode IN ('single_phone', 'two_phone', 'multi_device')),
  notes TEXT,
  actor_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_stream_session_events_match
  ON public.stream_session_events(match_id, created_at DESC);

ALTER TABLE public.stream_session_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS stream_events_read_policy ON public.stream_session_events;
CREATE POLICY stream_events_read_policy ON public.stream_session_events
  FOR SELECT USING (public.can_read_match(match_id));

DROP POLICY IF EXISTS stream_events_owner_insert ON public.stream_session_events;
CREATE POLICY stream_events_owner_insert ON public.stream_session_events
  FOR INSERT WITH CHECK (
    public.is_match_owner(match_id) AND actor_id = auth.uid()
  );

-- ----------------------------------------------------------------------------
-- 3. Match Highlights & Capability-Aware Replay Moments
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.match_highlights (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id UUID NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  innings_id UUID REFERENCES public.innings(id) ON DELETE SET NULL,
  delivery_id UUID REFERENCES public.deliveries(id) ON DELETE SET NULL,
  category TEXT NOT NULL CHECK (
    category IN ('six', 'four', 'wicket', 'great_catch', 'run_out', 'custom')
  ),
  title TEXT NOT NULL,
  notes TEXT,
  over_index INTEGER NOT NULL DEFAULT 0 CHECK (over_index >= 0),
  legal_ball_count INTEGER NOT NULL DEFAULT 0 CHECK (legal_ball_count BETWEEN 0 AND 6),
  event_timestamp TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_voided BOOLEAN NOT NULL DEFAULT false,
  created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_match_highlights_match_time
  ON public.match_highlights(match_id, is_voided, event_timestamp ASC);

ALTER TABLE public.match_highlights ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS match_highlights_read_policy ON public.match_highlights;
CREATE POLICY match_highlights_read_policy ON public.match_highlights
  FOR SELECT USING (public.can_read_match(match_id));

DROP POLICY IF EXISTS match_highlights_scorer_insert ON public.match_highlights;
CREATE POLICY match_highlights_scorer_insert ON public.match_highlights
  FOR INSERT WITH CHECK (
    public.is_match_scorer(match_id) AND created_by = auth.uid()
  );

DROP POLICY IF EXISTS match_highlights_scorer_update ON public.match_highlights;
CREATE POLICY match_highlights_scorer_update ON public.match_highlights
  FOR UPDATE USING (public.is_match_scorer(match_id))
  WITH CHECK (public.is_match_scorer(match_id));

DROP POLICY IF EXISTS match_highlights_owner_delete ON public.match_highlights;
CREATE POLICY match_highlights_owner_delete ON public.match_highlights
  FOR DELETE USING (public.is_match_owner(match_id));

-- Publish new public-safe tables to Supabase Realtime
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.match_highlights;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.stream_session_events;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;
