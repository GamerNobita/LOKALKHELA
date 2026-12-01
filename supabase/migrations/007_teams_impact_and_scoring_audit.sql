-- ============================================================================
-- LocalKhela Migration 007: Teams, Standalone Players, Match Formats,
-- Impact Player System & Server-Side Cricket Scoring Audit Hardening
-- ============================================================================
-- Non-destructive, additive migration:
-- - Preserves all existing matches, teams, players, innings, and deliveries.
-- - Keeps registered profiles/auth users and roster-only players strictly separate.
-- - Enforces server-side cricket rules, Impact Player limits (max 5 candidates,
--   configurable substitutions defaulting to 1), and multi-tenant RLS.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Teams & Standalone Players Upgrades (No Auth Account Required)
-- ----------------------------------------------------------------------------
ALTER TABLE public.teams
  ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '';

ALTER TABLE public.players
  ADD COLUMN IF NOT EXISTS playing_role TEXT NOT NULL DEFAULT 'all_rounder',
  ADD COLUMN IF NOT EXISTS photo_url TEXT,
  ADD COLUMN IF NOT EXISTS linked_profile_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE public.players
  DROP CONSTRAINT IF EXISTS players_playing_role_check;
ALTER TABLE public.players
  ADD CONSTRAINT players_playing_role_check
  CHECK (playing_role IN ('batter', 'bowler', 'all_rounder', 'wicket_keeper'));

CREATE INDEX IF NOT EXISTS idx_players_linked_profile
  ON public.players(linked_profile_id)
  WHERE linked_profile_id IS NOT NULL;

-- Prevent inserting/updating duplicate active player names within the same team
CREATE OR REPLACE FUNCTION public.prevent_duplicate_team_player()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.full_name := trim(NEW.full_name);

  IF NEW.full_name = '' THEN
    RAISE EXCEPTION 'Player name cannot be empty.';
  END IF;

  IF NEW.team_id IS NOT NULL AND NEW.is_active = true THEN
    IF EXISTS (
      SELECT 1
      FROM public.players p
      WHERE p.team_id = NEW.team_id
        AND p.is_active = true
        AND p.id <> COALESCE(NEW.id, '00000000-0000-0000-0000-000000000000'::uuid)
        AND lower(trim(p.full_name)) = lower(NEW.full_name)
    ) THEN
      RAISE EXCEPTION 'DUPLICATE_PLAYER: A player named "%" is already active in this team.', NEW.full_name;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_duplicate_team_player ON public.players;
CREATE TRIGGER trg_prevent_duplicate_team_player
  BEFORE INSERT OR UPDATE ON public.players
  FOR EACH ROW EXECUTE FUNCTION public.prevent_duplicate_team_player();

-- Authorized player transfer between two teams created by the same verified user
CREATE OR REPLACE FUNCTION public.transfer_player_between_teams(
  p_player_id UUID,
  p_target_team_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_player public.players;
  v_source_team_owner UUID;
  v_target_team_owner UUID;
BEGIN
  IF v_uid IS NULL OR NOT public.is_verified_authenticated_user() THEN
    RAISE EXCEPTION 'Verified authenticated account required.';
  END IF;

  SELECT * INTO v_player
  FROM public.players
  WHERE id = p_player_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Player not found.';
  END IF;

  SELECT created_by INTO v_target_team_owner
  FROM public.teams
  WHERE id = p_target_team_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Destination team not found.';
  END IF;

  IF v_player.team_id IS NOT NULL THEN
    SELECT created_by INTO v_source_team_owner FROM public.teams WHERE id = v_player.team_id;
  END IF;

  IF NOT public.is_platform_admin() THEN
    IF COALESCE(v_player.created_by, v_source_team_owner) <> v_uid
       AND COALESCE(v_source_team_owner, v_uid) <> v_uid THEN
      RAISE EXCEPTION 'You do not have permission to transfer this player.';
    END IF;
    IF v_target_team_owner <> v_uid THEN
      RAISE EXCEPTION 'You can only transfer players to a team you created.';
    END IF;
  END IF;

  UPDATE public.players
  SET team_id = p_target_team_id,
      is_active = true,
      updated_at = now()
  WHERE id = p_player_id
  RETURNING * INTO v_player;

  RETURN jsonb_build_object(
    'status', 'transferred',
    'player', to_jsonb(v_player)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.transfer_player_between_teams(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.transfer_player_between_teams(UUID, UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. Match Formats, Configurable Rules, Multi-Innings & Super Overs
-- ----------------------------------------------------------------------------
ALTER TABLE public.matches
  ADD COLUMN IF NOT EXISTS match_format TEXT NOT NULL DEFAULT 'T10',
  ADD COLUMN IF NOT EXISTS rules_config JSONB NOT NULL DEFAULT '{"impactPlayerEnabled":false,"maxImpactSubsPerTeam":1,"powerplayOvers":0,"superOverEnabled":true,"allowNonConsecutiveBowler":false}'::jsonb;

ALTER TABLE public.matches
  DROP CONSTRAINT IF EXISTS matches_match_format_check;
ALTER TABLE public.matches
  ADD CONSTRAINT matches_match_format_check
  CHECK (match_format IN ('T10', 'T20', 'ODI', 'Test', 'Custom'));

ALTER TABLE public.matches
  DROP CONSTRAINT IF EXISTS matches_overs_limit_check;
ALTER TABLE public.matches
  ADD CONSTRAINT matches_overs_limit_check
  CHECK (overs_limit BETWEEN 1 AND 450);

ALTER TABLE public.innings
  ADD COLUMN IF NOT EXISTS is_super_over BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS super_over_round INTEGER,
  ADD COLUMN IF NOT EXISTS overs_limit_override INTEGER;

ALTER TABLE public.innings
  DROP CONSTRAINT IF EXISTS innings_innings_number_check;
ALTER TABLE public.innings
  ADD CONSTRAINT innings_innings_number_check
  CHECK (innings_number BETWEEN 1 AND 10);

ALTER TABLE public.innings
  DROP CONSTRAINT IF EXISTS innings_super_over_round_check;
ALTER TABLE public.innings
  ADD CONSTRAINT innings_super_over_round_check
  CHECK (super_over_round IS NULL OR super_over_round >= 1);

ALTER TABLE public.innings
  DROP CONSTRAINT IF EXISTS innings_overs_limit_override_check;
ALTER TABLE public.innings
  ADD CONSTRAINT innings_overs_limit_override_check
  CHECK (overs_limit_override IS NULL OR overs_limit_override BETWEEN 1 AND 450);

-- ----------------------------------------------------------------------------
-- 3. Match Squads & Impact Player Nominations (Max 5 Candidates per Team)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.match_squad_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id UUID NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  team_id UUID NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  player_id UUID NOT NULL REFERENCES public.players(id) ON DELETE RESTRICT,
  squad_role TEXT NOT NULL CHECK (
    squad_role IN ('playing_xi', 'substitute', 'impact_candidate', 'impact_in', 'impact_out')
  ),
  batting_order INTEGER CHECK (batting_order IS NULL OR batting_order >= 1),
  is_captain BOOLEAN NOT NULL DEFAULT false,
  is_wicket_keeper BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (match_id, player_id)
);

CREATE INDEX IF NOT EXISTS idx_match_squad_match_team
  ON public.match_squad_members(match_id, team_id, squad_role);

DROP TRIGGER IF EXISTS trg_match_squad_members_touch ON public.match_squad_members;
CREATE TRIGGER trg_match_squad_members_touch
  BEFORE UPDATE ON public.match_squad_members
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE OR REPLACE FUNCTION public.enforce_match_squad_rules()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_match public.matches;
  v_player_team_id UUID;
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

  IF NEW.squad_role IN ('impact_candidate', 'impact_in') THEN
    SELECT COUNT(*) INTO v_impact_count
    FROM public.match_squad_members msm
    WHERE msm.match_id = NEW.match_id
      AND msm.team_id = NEW.team_id
      AND msm.squad_role IN ('impact_candidate', 'impact_in')
      AND msm.id <> COALESCE(NEW.id, '00000000-0000-0000-0000-000000000000'::uuid);

    IF v_impact_count >= 5 THEN
      RAISE EXCEPTION 'IMPACT_LIMIT_EXCEEDED: Each team may nominate at most 5 Impact Player candidates.';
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

DROP TRIGGER IF EXISTS trg_enforce_match_squad_rules ON public.match_squad_members;
CREATE TRIGGER trg_enforce_match_squad_rules
  BEFORE INSERT OR UPDATE ON public.match_squad_members
  FOR EACH ROW EXECUTE FUNCTION public.enforce_match_squad_rules();

-- ----------------------------------------------------------------------------
-- 4. Impact Player Substitutions Audit Table & RPC
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.match_substitutions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id UUID NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  innings_id UUID REFERENCES public.innings(id) ON DELETE SET NULL,
  team_id UUID NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  player_out_id UUID NOT NULL REFERENCES public.players(id) ON DELETE RESTRICT,
  player_in_id UUID NOT NULL REFERENCES public.players(id) ON DELETE RESTRICT,
  substitution_type TEXT NOT NULL DEFAULT 'impact_player' CHECK (
    substitution_type IN ('impact_player', 'concussion', 'tactical')
  ),
  over_index INTEGER NOT NULL DEFAULT 0 CHECK (over_index >= 0),
  legal_ball_count INTEGER NOT NULL DEFAULT 0 CHECK (legal_ball_count BETWEEN 0 AND 6),
  reason TEXT,
  actor_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (player_out_id <> player_in_id)
);

CREATE INDEX IF NOT EXISTS idx_match_substitutions_match
  ON public.match_substitutions(match_id, team_id, created_at ASC);

-- Allow substitution & super_over audit events in score_events
ALTER TABLE public.score_events
  DROP CONSTRAINT IF EXISTS score_events_event_type_check;
ALTER TABLE public.score_events
  ADD CONSTRAINT score_events_event_type_check
  CHECK (event_type IN ('commit', 'void', 'correct', 'innings_complete', 'match_complete', 'substitution', 'super_over'));

-- Enable RLS on new tables
ALTER TABLE public.match_squad_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.match_substitutions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS match_squad_read_policy ON public.match_squad_members;
CREATE POLICY match_squad_read_policy ON public.match_squad_members
  FOR SELECT USING (public.can_read_match(match_id));

DROP POLICY IF EXISTS match_squad_owner_write ON public.match_squad_members;
CREATE POLICY match_squad_owner_write ON public.match_squad_members
  FOR ALL USING (public.is_match_owner(match_id))
  WITH CHECK (public.is_match_owner(match_id));

DROP POLICY IF EXISTS match_substitutions_read_policy ON public.match_substitutions;
CREATE POLICY match_substitutions_read_policy ON public.match_substitutions
  FOR SELECT USING (public.can_read_match(match_id));

-- Substitutions must go through perform_impact_substitution RPC for strict validation
DROP POLICY IF EXISTS match_substitutions_owner_delete ON public.match_substitutions;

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
    AND substitution_type = 'impact_player';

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

  -- Verify outgoing player is currently in Playing XI (not already substituted out/in)
  SELECT * INTO v_out_member
  FROM public.match_squad_members
  WHERE match_id = p_match_id
    AND team_id = p_team_id
    AND player_id = p_player_out_id
  FOR UPDATE;

  IF NOT FOUND OR v_out_member.squad_role <> 'playing_xi' THEN
    RAISE EXCEPTION 'Outgoing player must currently be an active Playing XI member.';
  END IF;

  -- Verify incoming player is an eligible nominated Impact Player candidate
  SELECT * INTO v_in_member
  FROM public.match_squad_members
  WHERE match_id = p_match_id
    AND team_id = p_team_id
    AND player_id = p_player_in_id
  FOR UPDATE;

  IF NOT FOUND OR v_in_member.squad_role <> 'impact_candidate' THEN
    RAISE EXCEPTION 'Incoming player must be a nominated Impact Player candidate who has not already entered the match.';
  END IF;

  -- Prevent duplicate substitution records
  IF EXISTS (
    SELECT 1 FROM public.match_substitutions
    WHERE match_id = p_match_id
      AND (player_out_id = p_player_out_id OR player_in_id = p_player_in_id OR player_out_id = p_player_in_id)
  ) THEN
    RAISE EXCEPTION 'DUPLICATE_SUBSTITUTION: One of these players was already involved in a match substitution.';
  END IF;

  -- Transition outgoing first so active count stays within players_per_side limit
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

REVOKE ALL ON FUNCTION public.perform_impact_substitution(UUID, UUID, UUID, UUID, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.perform_impact_substitution(UUID, UUID, UUID, UUID, UUID, TEXT) TO authenticated;

-- Publish squad & substitutions to Realtime safely
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.match_squad_members;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.match_substitutions;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 5. Delivery Schema Additions & Authoritative Server-Side Cricket Validation
-- ----------------------------------------------------------------------------
ALTER TABLE public.deliveries
  ADD COLUMN IF NOT EXISTS dismissed_end TEXT,
  ADD COLUMN IF NOT EXISTS sub_extra_type public.extra_type NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS sub_extras INTEGER NOT NULL DEFAULT 0;

ALTER TABLE public.deliveries
  DROP CONSTRAINT IF EXISTS deliveries_dismissed_end_check;
ALTER TABLE public.deliveries
  ADD CONSTRAINT deliveries_dismissed_end_check
  CHECK (dismissed_end IS NULL OR dismissed_end IN ('striker_end', 'non_striker_end'));

ALTER TABLE public.deliveries
  DROP CONSTRAINT IF EXISTS deliveries_sub_extra_type_check;
ALTER TABLE public.deliveries
  ADD CONSTRAINT deliveries_sub_extra_type_check
  CHECK (sub_extra_type IN ('none', 'bye', 'leg_bye'));

ALTER TABLE public.deliveries
  DROP CONSTRAINT IF EXISTS deliveries_sub_extras_check;
ALTER TABLE public.deliveries
  ADD CONSTRAINT deliveries_sub_extras_check
  CHECK (sub_extras >= 0);

-- Recompute total_runs check to account for sub_extras on No-Ball + Byes/Leg-Byes
ALTER TABLE public.deliveries
  DROP CONSTRAINT IF EXISTS deliveries_total_runs_check;
ALTER TABLE public.deliveries
  ADD CONSTRAINT deliveries_total_runs_check
  CHECK (total_runs = bat_runs + extras + sub_extras);

-- Internal server-side cricket law validator shared by commit_delivery & correct_delivery
CREATE OR REPLACE FUNCTION public.validate_delivery_payload(
  p_striker_id UUID,
  p_non_striker_id UUID,
  p_bowler_id UUID,
  p_bat_runs INTEGER,
  p_extras INTEGER,
  p_extra_type public.extra_type,
  p_sub_extra_type public.extra_type,
  p_sub_extras INTEGER,
  p_is_legal_delivery BOOLEAN,
  p_wicket_type public.wicket_type,
  p_dismissed_player_id UUID,
  p_dismissed_end TEXT,
  p_is_free_hit BOOLEAN
)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v_expected_legal BOOLEAN;
  v_bowler_wicket BOOLEAN;
BEGIN
  IF p_striker_id IS NULL OR p_non_striker_id IS NULL OR p_bowler_id IS NULL THEN
    RAISE EXCEPTION 'Striker, non-striker, and bowler are required.';
  END IF;

  IF p_striker_id = p_non_striker_id THEN
    RAISE EXCEPTION 'Striker and non-striker must be distinct players.';
  END IF;

  IF p_bat_runs < 0 OR p_bat_runs > 12 THEN
    RAISE EXCEPTION 'bat_runs must be between 0 and 12.';
  END IF;

  IF p_extras < 0 OR p_extras > 20 OR p_sub_extras < 0 OR p_sub_extras > 20 THEN
    RAISE EXCEPTION 'extras and sub_extras must be between 0 and 20.';
  END IF;

  v_expected_legal := p_extra_type NOT IN ('wide', 'no_ball', 'penalty');
  IF p_is_legal_delivery IS DISTINCT FROM v_expected_legal THEN
    RAISE EXCEPTION 'is_legal_delivery (%) does not match extra_type (%).', p_is_legal_delivery, p_extra_type;
  END IF;

  IF p_sub_extra_type NOT IN ('none', 'bye', 'leg_bye') THEN
    RAISE EXCEPTION 'sub_extra_type must be none, bye, or leg_bye.';
  END IF;

  IF p_extra_type <> 'no_ball' AND (p_sub_extra_type <> 'none' OR p_sub_extras <> 0) THEN
    RAISE EXCEPTION 'sub_extra_type and sub_extras are only permitted on a no_ball.';
  END IF;

  IF p_extra_type = 'none' AND p_extras <> 0 THEN
    RAISE EXCEPTION 'extras must be 0 when extra_type is none.';
  END IF;

  IF p_extra_type = 'wide' THEN
    IF p_bat_runs <> 0 OR p_extras < 1 THEN
      RAISE EXCEPTION 'Wide deliveries require bat_runs = 0 and extras >= 1.';
    END IF;
    IF p_wicket_type NOT IN ('none', 'stumped', 'run_out', 'obstructing_field', 'retired_hurt', 'retired_out') THEN
      RAISE EXCEPTION 'Wicket type % cannot occur on a wide.', p_wicket_type;
    END IF;
  END IF;

  v_bowler_wicket := p_wicket_type IN ('bowled', 'caught', 'lbw', 'stumped', 'hit_wicket');

  IF p_extra_type = 'no_ball' THEN
    IF p_extras < 1 THEN
      RAISE EXCEPTION 'No-ball deliveries require at least 1 extra run.';
    END IF;
    IF p_sub_extra_type <> 'none' AND (p_bat_runs <> 0 OR p_sub_extras < 1) THEN
      RAISE EXCEPTION 'No-ball with bye/leg_bye requires bat_runs = 0 and sub_extras >= 1.';
    END IF;
    IF p_sub_extra_type = 'none' AND p_sub_extras <> 0 THEN
      RAISE EXCEPTION 'sub_extras must be 0 when sub_extra_type is none.';
    END IF;
    IF v_bowler_wicket THEN
      RAISE EXCEPTION 'Bowler-credited wicket (%) cannot occur on a no-ball.', p_wicket_type;
    END IF;
  END IF;

  IF p_extra_type IN ('bye', 'leg_bye', 'penalty') THEN
    IF p_bat_runs <> 0 OR p_extras < 1 THEN
      RAISE EXCEPTION '% deliveries require bat_runs = 0 and extras >= 1.', p_extra_type;
    END IF;
  END IF;

  IF p_wicket_type = 'none' THEN
    IF p_dismissed_player_id IS NOT NULL OR p_dismissed_end IS NOT NULL THEN
      RAISE EXCEPTION 'dismissed_player_id and dismissed_end must be NULL when wicket_type is none.';
    END IF;
  ELSE
    IF p_dismissed_player_id IS NULL THEN
      RAISE EXCEPTION 'dismissed_player_id is required when a wicket occurs.';
    END IF;
    IF p_dismissed_player_id <> p_striker_id AND p_dismissed_player_id <> p_non_striker_id THEN
      RAISE EXCEPTION 'dismissed_player_id must be either the striker or non-striker.';
    END IF;
    IF p_dismissed_player_id = p_non_striker_id
       AND p_wicket_type NOT IN ('run_out', 'retired_hurt', 'retired_out', 'obstructing_field') THEN
      RAISE EXCEPTION 'Non-striker cannot be dismissed via %.', p_wicket_type;
    END IF;
    IF p_dismissed_end IS NOT NULL AND p_dismissed_end NOT IN ('striker_end', 'non_striker_end') THEN
      RAISE EXCEPTION 'dismissed_end must be striker_end or non_striker_end.';
    END IF;
  END IF;

  IF p_is_free_hit AND v_bowler_wicket THEN
    RAISE EXCEPTION 'Bowler-credited wicket (%) is not allowed on a Free Hit.', p_wicket_type;
  END IF;

  RETURN true;
END;
$$;

-- Helper: derive authoritative free-hit boolean from prior active deliveries in an innings
CREATE OR REPLACE FUNCTION public.derive_innings_free_hit(p_innings_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
DECLARE
  v_free BOOLEAN := false;
  v_rec RECORD;
BEGIN
  FOR v_rec IN
    SELECT extra_type, is_legal_delivery
    FROM public.deliveries
    WHERE innings_id = p_innings_id AND is_voided = false
    ORDER BY sequence_number ASC
  LOOP
    IF v_rec.extra_type = 'no_ball' THEN
      v_free := true;
    ELSIF v_free AND v_rec.extra_type = 'wide' THEN
      v_free := true;
    ELSIF v_rec.is_legal_delivery THEN
      v_free := false;
    END IF;
  END LOOP;
  RETURN v_free;
END;
$$;

-- Helper: verify active squad & team eligibility for striker, non-striker, bowler
CREATE OR REPLACE FUNCTION public.verify_delivery_participants(
  p_match_id UUID,
  p_batting_team_id UUID,
  p_bowling_team_id UUID,
  p_striker_id UUID,
  p_non_striker_id UUID,
  p_bowler_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
DECLARE
  v_has_bat_squad BOOLEAN;
  v_has_bowl_squad BOOLEAN;
  v_bat_team UUID;
  v_ns_team UUID;
  v_bowl_team UUID;
  v_role TEXT;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM public.match_squad_members
    WHERE match_id = p_match_id AND team_id = p_batting_team_id
  ) INTO v_has_bat_squad;

  SELECT EXISTS (
    SELECT 1 FROM public.match_squad_members
    WHERE match_id = p_match_id AND team_id = p_bowling_team_id
  ) INTO v_has_bowl_squad;

  IF v_has_bat_squad THEN
    SELECT squad_role INTO v_role FROM public.match_squad_members
    WHERE match_id = p_match_id AND team_id = p_batting_team_id AND player_id = p_striker_id;
    IF NOT FOUND OR v_role NOT IN ('playing_xi', 'impact_in') THEN
      RAISE EXCEPTION 'Striker is not an active Playing XI or Impact-In player for the batting team.';
    END IF;

    SELECT squad_role INTO v_role FROM public.match_squad_members
    WHERE match_id = p_match_id AND team_id = p_batting_team_id AND player_id = p_non_striker_id;
    IF NOT FOUND OR v_role NOT IN ('playing_xi', 'impact_in') THEN
      RAISE EXCEPTION 'Non-striker is not an active Playing XI or Impact-In player for the batting team.';
    END IF;
  ELSE
    SELECT team_id INTO v_bat_team FROM public.players WHERE id = p_striker_id;
    SELECT team_id INTO v_ns_team FROM public.players WHERE id = p_non_striker_id;
    IF v_bat_team IS DISTINCT FROM p_batting_team_id OR v_ns_team IS DISTINCT FROM p_batting_team_id THEN
      RAISE EXCEPTION 'Batters must belong to the batting team.';
    END IF;
  END IF;

  IF v_has_bowl_squad THEN
    SELECT squad_role INTO v_role FROM public.match_squad_members
    WHERE match_id = p_match_id AND team_id = p_bowling_team_id AND player_id = p_bowler_id;
    IF NOT FOUND OR v_role NOT IN ('playing_xi', 'impact_in') THEN
      RAISE EXCEPTION 'Bowler is not an active Playing XI or Impact-In player for the bowling team.';
    END IF;
  ELSE
    SELECT team_id INTO v_bowl_team FROM public.players WHERE id = p_bowler_id;
    IF v_bowl_team IS DISTINCT FROM p_bowling_team_id THEN
      RAISE EXCEPTION 'Bowler must belong to the bowling team.';
    END IF;
  END IF;

  RETURN true;
END;
$$;

-- Helper: sync innings completion state server-side from authoritative deliveries
CREATE OR REPLACE FUNCTION public.reconcile_innings_completion_state(p_innings_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_innings public.innings;
  v_match public.matches;
  v_total_runs INTEGER;
  v_legal_balls INTEGER;
  v_wickets INTEGER;
  v_max_wickets INTEGER;
  v_effective_overs INTEGER;
  v_reason TEXT := NULL;
  v_completed BOOLEAN := false;
BEGIN
  SELECT * INTO v_innings FROM public.innings WHERE id = p_innings_id FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;

  SELECT * INTO v_match FROM public.matches WHERE id = v_innings.match_id;
  IF NOT FOUND THEN RETURN; END IF;

  SELECT
    COALESCE(SUM(total_runs), 0),
    COALESCE(COUNT(*) FILTER (WHERE is_legal_delivery = true), 0),
    COALESCE(COUNT(*) FILTER (WHERE wicket_type NOT IN ('none', 'retired_hurt')), 0)
  INTO v_total_runs, v_legal_balls, v_wickets
  FROM public.deliveries
  WHERE innings_id = p_innings_id AND is_voided = false;

  v_effective_overs := COALESCE(
    v_innings.overs_limit_override,
    CASE WHEN v_innings.is_super_over THEN 1 ELSE v_match.overs_limit END
  );

  v_max_wickets := CASE
    WHEN v_innings.is_super_over THEN LEAST(2, GREATEST(1, v_match.players_per_side - 1))
    ELSE GREATEST(1, v_match.players_per_side - 1)
  END;

  IF v_innings.target_runs IS NOT NULL AND v_total_runs >= v_innings.target_runs THEN
    v_completed := true;
    v_reason := 'target_achieved';
  ELSIF v_wickets >= v_max_wickets THEN
    v_completed := true;
    v_reason := 'all_out';
  ELSIF v_legal_balls >= (v_effective_overs * 6) THEN
    v_completed := true;
    v_reason := 'overs_completed';
  END IF;

  UPDATE public.innings
  SET is_completed = v_completed,
      completion_reason = v_reason,
      updated_at = now()
  WHERE id = p_innings_id;
END;
$$;

-- Replace commit_delivery with authoritative server-side derivation & cricket law validation
DROP FUNCTION IF EXISTS public.commit_delivery(UUID, UUID, INTEGER, INTEGER, INTEGER, UUID, UUID, UUID, INTEGER, INTEGER, public.extra_type, BOOLEAN, public.wicket_type, UUID, BOOLEAN, TEXT);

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
  p_idempotency_key TEXT,
  p_dismissed_end TEXT DEFAULT NULL,
  p_sub_extra_type public.extra_type DEFAULT 'none',
  p_sub_extras INTEGER DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_existing public.deliveries;
  v_innings public.innings;
  v_match public.matches;
  v_next_seq INTEGER;
  v_legal_balls_before INTEGER;
  v_is_legal BOOLEAN;
  v_auth_over_index INTEGER;
  v_auth_legal_ball INTEGER;
  v_auth_free_hit BOOLEAN;
  v_inserted public.deliveries;
  v_updated_innings public.innings;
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

  SELECT * INTO v_match FROM public.matches WHERE id = p_match_id;

  IF v_innings.is_completed THEN
    RAISE EXCEPTION 'Innings is already completed (%).', COALESCE(v_innings.completion_reason, 'completed');
  END IF;

  IF v_innings.version <> p_expected_version THEN
    RAISE EXCEPTION 'VERSION_CONFLICT: expected %, actual %', p_expected_version, v_innings.version;
  END IF;

  -- Server-derived free hit & sequence state (never trust client blindly)
  v_auth_free_hit := public.derive_innings_free_hit(p_innings_id);
  v_is_legal := p_extra_type NOT IN ('wide', 'no_ball', 'penalty');

  PERFORM public.validate_delivery_payload(
    p_striker_id,
    p_non_striker_id,
    p_bowler_id,
    p_bat_runs,
    p_extras,
    p_extra_type,
    COALESCE(p_sub_extra_type, 'none'),
    COALESCE(p_sub_extras, 0),
    p_is_legal_delivery,
    p_wicket_type,
    p_dismissed_player_id,
    p_dismissed_end,
    v_auth_free_hit
  );

  PERFORM public.verify_delivery_participants(
    p_match_id,
    v_innings.batting_team_id,
    v_innings.bowling_team_id,
    p_striker_id,
    p_non_striker_id,
    p_bowler_id
  );

  -- Reject already-dismissed batters (excluding retired_hurt who may resume)
  IF EXISTS (
    SELECT 1 FROM public.deliveries d
    WHERE d.innings_id = p_innings_id
      AND d.is_voided = false
      AND d.wicket_type NOT IN ('none', 'retired_hurt')
      AND d.dismissed_player_id IN (p_striker_id, p_non_striker_id)
  ) THEN
    RAISE EXCEPTION 'An already dismissed batter cannot bat again in the same innings.';
  END IF;

  SELECT
    COALESCE(MAX(sequence_number), 0) + 1,
    COALESCE(COUNT(*) FILTER (WHERE is_legal_delivery = true AND is_voided = false), 0)
  INTO v_next_seq, v_legal_balls_before
  FROM public.deliveries
  WHERE innings_id = p_innings_id;

  v_auth_over_index := v_legal_balls_before / 6;
  v_auth_legal_ball := (v_legal_balls_before % 6) + CASE WHEN v_is_legal THEN 1 ELSE 0 END;

  INSERT INTO public.deliveries (
    match_id, innings_id, sequence_number, over_index, legal_ball_count,
    striker_id, non_striker_id, bowler_id, bat_runs, extras, extra_type,
    sub_extra_type, sub_extras, total_runs, is_legal_delivery,
    wicket_type, dismissed_player_id, dismissed_end,
    is_free_hit, scorer_id, idempotency_key
  )
  VALUES (
    p_match_id, p_innings_id, v_next_seq, v_auth_over_index, v_auth_legal_ball,
    p_striker_id, p_non_striker_id, p_bowler_id, p_bat_runs, p_extras, p_extra_type,
    COALESCE(p_sub_extra_type, 'none'), COALESCE(p_sub_extras, 0),
    p_bat_runs + p_extras + COALESCE(p_sub_extras, 0), v_is_legal,
    p_wicket_type, p_dismissed_player_id, p_dismissed_end,
    v_auth_free_hit, v_uid, p_idempotency_key
  )
  RETURNING * INTO v_inserted;

  UPDATE public.innings
  SET version = version + 1
  WHERE id = p_innings_id
  RETURNING * INTO v_updated_innings;

  PERFORM public.reconcile_innings_completion_state(p_innings_id);

  INSERT INTO public.score_events (
    match_id, innings_id, delivery_id, event_type, payload, actor_id
  )
  VALUES (
    p_match_id, p_innings_id, v_inserted.id, 'commit', to_jsonb(v_inserted), v_uid
  );

  RETURN jsonb_build_object(
    'status', 'committed',
    'new_version', v_updated_innings.version,
    'delivery', to_jsonb(v_inserted)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.commit_delivery(UUID, UUID, INTEGER, INTEGER, INTEGER, UUID, UUID, UUID, INTEGER, INTEGER, public.extra_type, BOOLEAN, public.wicket_type, UUID, BOOLEAN, TEXT, TEXT, public.extra_type, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.commit_delivery(UUID, UUID, INTEGER, INTEGER, INTEGER, UUID, UUID, UUID, INTEGER, INTEGER, public.extra_type, BOOLEAN, public.wicket_type, UUID, BOOLEAN, TEXT, TEXT, public.extra_type, INTEGER) TO authenticated;

-- Harden void_delivery to re-evaluate innings completion state after voiding
CREATE OR REPLACE FUNCTION public.void_delivery(
  p_delivery_id UUID,
  p_expected_version INTEGER,
  p_reason TEXT DEFAULT 'Undo last delivery'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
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
    RETURN jsonb_build_object('status', 'already_voided', 'new_version', v_innings.version);
  END IF;

  UPDATE public.deliveries SET is_voided = true WHERE id = p_delivery_id;
  UPDATE public.innings SET version = version + 1 WHERE id = v_delivery.innings_id;

  PERFORM public.reconcile_innings_completion_state(v_delivery.innings_id);

  INSERT INTO public.score_events (
    match_id, innings_id, delivery_id, event_type, reason, payload, actor_id
  )
  VALUES (
    v_delivery.match_id, v_delivery.innings_id, p_delivery_id, 'void',
    COALESCE(NULLIF(trim(p_reason), ''), 'Undo last delivery'),
    to_jsonb(v_delivery), v_uid
  );

  RETURN jsonb_build_object(
    'status', 'voided',
    'new_version', v_innings.version + 1
  );
END;
$$;

REVOKE ALL ON FUNCTION public.void_delivery(UUID, INTEGER, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.void_delivery(UUID, INTEGER, TEXT) TO authenticated;

-- Replace correct_delivery with full cricket law validation & completion reconciliation
DROP FUNCTION IF EXISTS public.correct_delivery(UUID, INTEGER, INTEGER, INTEGER, public.extra_type, BOOLEAN, public.wicket_type, UUID, TEXT, TEXT);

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
  p_idempotency_key TEXT,
  p_dismissed_end TEXT DEFAULT NULL,
  p_sub_extra_type public.extra_type DEFAULT 'none',
  p_sub_extras INTEGER DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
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

  PERFORM public.validate_delivery_payload(
    v_old.striker_id,
    v_old.non_striker_id,
    v_old.bowler_id,
    p_bat_runs,
    p_extras,
    p_extra_type,
    COALESCE(p_sub_extra_type, 'none'),
    COALESCE(p_sub_extras, 0),
    p_is_legal_delivery,
    p_wicket_type,
    p_dismissed_player_id,
    p_dismissed_end,
    v_old.is_free_hit
  );

  UPDATE public.deliveries SET is_voided = true WHERE id = p_old_delivery_id;

  SELECT COALESCE(MAX(sequence_number), 0) + 1 INTO v_next_seq
  FROM public.deliveries
  WHERE innings_id = v_old.innings_id;

  INSERT INTO public.deliveries (
    match_id, innings_id, sequence_number, over_index, legal_ball_count,
    striker_id, non_striker_id, bowler_id, bat_runs, extras, extra_type,
    sub_extra_type, sub_extras, total_runs, is_legal_delivery,
    wicket_type, dismissed_player_id, dismissed_end,
    is_free_hit, scorer_id, idempotency_key
  )
  VALUES (
    v_old.match_id, v_old.innings_id, v_next_seq, v_old.over_index, v_old.legal_ball_count,
    v_old.striker_id, v_old.non_striker_id, v_old.bowler_id, p_bat_runs, p_extras, p_extra_type,
    COALESCE(p_sub_extra_type, 'none'), COALESCE(p_sub_extras, 0),
    p_bat_runs + p_extras + COALESCE(p_sub_extras, 0),
    p_extra_type NOT IN ('wide', 'no_ball', 'penalty'),
    p_wicket_type, p_dismissed_player_id, p_dismissed_end,
    v_old.is_free_hit, v_uid, p_idempotency_key
  )
  RETURNING * INTO v_replacement;

  UPDATE public.innings SET version = version + 1 WHERE id = v_old.innings_id;
  PERFORM public.reconcile_innings_completion_state(v_old.innings_id);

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

REVOKE ALL ON FUNCTION public.correct_delivery(UUID, INTEGER, INTEGER, INTEGER, public.extra_type, BOOLEAN, public.wicket_type, UUID, TEXT, TEXT, TEXT, public.extra_type, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.correct_delivery(UUID, INTEGER, INTEGER, INTEGER, public.extra_type, BOOLEAN, public.wicket_type, UUID, TEXT, TEXT, TEXT, public.extra_type, INTEGER) TO authenticated;
