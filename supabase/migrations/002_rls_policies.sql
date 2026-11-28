-- ============================================================================
-- LocalKhela Phase 2 Migration 002: Row-Level Security (RLS) Policies
-- ============================================================================

-- Helper functions (SECURITY DEFINER with explicit search_path to avoid RLS recursion)
CREATE OR REPLACE FUNCTION public.current_app_role()
RETURNS public.app_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT role FROM public.profiles WHERE id = auth.uid() AND is_approved = true),
    'viewer'::public.app_role
  );
$$;

CREATE OR REPLACE FUNCTION public.is_owner_or_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND is_approved = true
      AND role IN ('owner', 'admin')
  );
$$;

CREATE OR REPLACE FUNCTION public.is_match_scorer(p_match_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.is_owner_or_admin()
    OR EXISTS (
      SELECT 1
      FROM public.match_members mm
      JOIN public.profiles p ON p.id = mm.user_id
      WHERE mm.match_id = p_match_id
        AND mm.user_id = auth.uid()
        AND mm.is_approved = true
        AND mm.revoked_at IS NULL
        AND p.is_approved = true
        AND mm.member_role IN ('admin', 'scorer', 'assistant_scorer')
    );
$$;

-- Prevent non-admin users from escalating their own role or approval flag
CREATE OR REPLACE FUNCTION public.prevent_profile_role_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF (NEW.role IS DISTINCT FROM OLD.role OR NEW.is_approved IS DISTINCT FROM OLD.is_approved) THEN
    IF NOT public.is_owner_or_admin() AND current_setting('role', true) <> 'service_role' THEN
      RAISE EXCEPTION 'Only an approved Owner or Admin can modify user roles or approval status.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_profile_escalation ON public.profiles;
CREATE TRIGGER trg_prevent_profile_escalation
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.prevent_profile_role_escalation();

-- ----------------------------------------------------------------------------
-- Enable RLS on ALL 14 tables
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.players ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournaments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.match_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.innings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.score_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.match_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stream_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stream_destinations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 1. profiles
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS profiles_select_self_or_admin ON public.profiles;
CREATE POLICY profiles_select_self_or_admin ON public.profiles
  FOR SELECT USING (id = auth.uid() OR public.is_owner_or_admin());

DROP POLICY IF EXISTS profiles_update_self ON public.profiles;
CREATE POLICY profiles_update_self ON public.profiles
  FOR UPDATE USING (id = auth.uid() OR public.is_owner_or_admin())
  WITH CHECK (id = auth.uid() OR public.is_owner_or_admin());

-- ----------------------------------------------------------------------------
-- 2. teams & 3. players & 4. tournaments (public read, admin write)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS teams_public_read ON public.teams;
CREATE POLICY teams_public_read ON public.teams FOR SELECT USING (true);

DROP POLICY IF EXISTS teams_admin_write ON public.teams;
CREATE POLICY teams_admin_write ON public.teams
  FOR ALL USING (public.is_owner_or_admin()) WITH CHECK (public.is_owner_or_admin());

DROP POLICY IF EXISTS players_public_read ON public.players;
CREATE POLICY players_public_read ON public.players FOR SELECT USING (true);

DROP POLICY IF EXISTS players_admin_write ON public.players;
CREATE POLICY players_admin_write ON public.players
  FOR ALL USING (public.is_owner_or_admin()) WITH CHECK (public.is_owner_or_admin());

DROP POLICY IF EXISTS tournaments_public_read ON public.tournaments;
CREATE POLICY tournaments_public_read ON public.tournaments
  FOR SELECT USING (is_public = true OR public.is_owner_or_admin());

DROP POLICY IF EXISTS tournaments_admin_write ON public.tournaments;
CREATE POLICY tournaments_admin_write ON public.tournaments
  FOR ALL USING (public.is_owner_or_admin()) WITH CHECK (public.is_owner_or_admin());

-- ----------------------------------------------------------------------------
-- 5. matches
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS matches_public_or_member_read ON public.matches;
CREATE POLICY matches_public_or_member_read ON public.matches
  FOR SELECT USING (is_public = true OR public.is_match_scorer(id));

DROP POLICY IF EXISTS matches_admin_insert ON public.matches;
CREATE POLICY matches_admin_insert ON public.matches
  FOR INSERT WITH CHECK (public.is_owner_or_admin());

DROP POLICY IF EXISTS matches_admin_update ON public.matches;
CREATE POLICY matches_admin_update ON public.matches
  FOR UPDATE USING (public.is_owner_or_admin()) WITH CHECK (public.is_owner_or_admin());

DROP POLICY IF EXISTS matches_admin_delete ON public.matches;
CREATE POLICY matches_admin_delete ON public.matches
  FOR DELETE USING (public.is_owner_or_admin());

-- ----------------------------------------------------------------------------
-- 6. match_members
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS match_members_select_self_or_admin ON public.match_members;
CREATE POLICY match_members_select_self_or_admin ON public.match_members
  FOR SELECT USING (user_id = auth.uid() OR public.is_owner_or_admin());

DROP POLICY IF EXISTS match_members_admin_write ON public.match_members;
CREATE POLICY match_members_admin_write ON public.match_members
  FOR ALL USING (public.is_owner_or_admin()) WITH CHECK (public.is_owner_or_admin());

-- ----------------------------------------------------------------------------
-- 7. innings
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS innings_public_or_member_read ON public.innings;
CREATE POLICY innings_public_or_member_read ON public.innings
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM public.matches m WHERE m.id = match_id AND (m.is_public = true OR public.is_match_scorer(m.id)))
  );

DROP POLICY IF EXISTS innings_scorer_write ON public.innings;
CREATE POLICY innings_scorer_write ON public.innings
  FOR ALL USING (public.is_match_scorer(match_id)) WITH CHECK (public.is_match_scorer(match_id));

-- ----------------------------------------------------------------------------
-- 8. deliveries (public read on public matches; write only via match scorer or RPC)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS deliveries_public_or_member_read ON public.deliveries;
CREATE POLICY deliveries_public_or_member_read ON public.deliveries
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM public.matches m WHERE m.id = match_id AND (m.is_public = true OR public.is_match_scorer(m.id)))
  );

DROP POLICY IF EXISTS deliveries_scorer_insert ON public.deliveries;
CREATE POLICY deliveries_scorer_insert ON public.deliveries
  FOR INSERT WITH CHECK (public.is_match_scorer(match_id) AND scorer_id = auth.uid());

DROP POLICY IF EXISTS deliveries_scorer_update ON public.deliveries;
CREATE POLICY deliveries_scorer_update ON public.deliveries
  FOR UPDATE USING (public.is_match_scorer(match_id)) WITH CHECK (public.is_match_scorer(match_id));

-- ----------------------------------------------------------------------------
-- 9. score_events (append-only audit log; no direct UPDATE/DELETE)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS score_events_read ON public.score_events;
CREATE POLICY score_events_read ON public.score_events
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM public.matches m WHERE m.id = match_id AND (m.is_public = true OR public.is_match_scorer(m.id)))
  );

DROP POLICY IF EXISTS score_events_insert_scorer ON public.score_events;
CREATE POLICY score_events_insert_scorer ON public.score_events
  FOR INSERT WITH CHECK (public.is_match_scorer(match_id) AND actor_id = auth.uid());

-- ----------------------------------------------------------------------------
-- 10. match_results
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS match_results_read ON public.match_results;
CREATE POLICY match_results_read ON public.match_results
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM public.matches m WHERE m.id = match_id AND (m.is_public = true OR public.is_match_scorer(m.id)))
  );

DROP POLICY IF EXISTS match_results_scorer_write ON public.match_results;
CREATE POLICY match_results_scorer_write ON public.match_results
  FOR ALL USING (public.is_match_scorer(match_id)) WITH CHECK (public.is_match_scorer(match_id));

-- ----------------------------------------------------------------------------
-- 11. stream_sessions & 12. stream_destinations (public read, admin write)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS stream_sessions_read ON public.stream_sessions;
CREATE POLICY stream_sessions_read ON public.stream_sessions
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM public.matches m WHERE m.id = match_id AND (m.is_public = true OR public.is_owner_or_admin()))
  );

DROP POLICY IF EXISTS stream_sessions_admin_write ON public.stream_sessions;
CREATE POLICY stream_sessions_admin_write ON public.stream_sessions
  FOR ALL USING (public.is_owner_or_admin()) WITH CHECK (public.is_owner_or_admin());

DROP POLICY IF EXISTS stream_destinations_read ON public.stream_destinations;
CREATE POLICY stream_destinations_read ON public.stream_destinations
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.stream_sessions ss
      JOIN public.matches m ON m.id = ss.match_id
      WHERE ss.id = stream_session_id AND (m.is_public = true OR public.is_owner_or_admin())
    )
  );

DROP POLICY IF EXISTS stream_destinations_admin_write ON public.stream_destinations;
CREATE POLICY stream_destinations_admin_write ON public.stream_destinations
  FOR ALL USING (public.is_owner_or_admin()) WITH CHECK (public.is_owner_or_admin());

-- ----------------------------------------------------------------------------
-- 13. invitations (strictly admin/owner only; viewers/public cannot read tokens)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS invitations_admin_only ON public.invitations;
CREATE POLICY invitations_admin_only ON public.invitations
  FOR ALL USING (public.is_owner_or_admin()) WITH CHECK (public.is_owner_or_admin());

-- ----------------------------------------------------------------------------
-- 14. notifications (strictly private to recipient)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS notifications_self_read_update ON public.notifications;
CREATE POLICY notifications_self_read_update ON public.notifications
  FOR SELECT USING (user_id = auth.uid());

DROP POLICY IF EXISTS notifications_self_mark_read ON public.notifications;
CREATE POLICY notifications_self_mark_read ON public.notifications
  FOR UPDATE USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS notifications_admin_insert ON public.notifications;
CREATE POLICY notifications_admin_insert ON public.notifications
  FOR INSERT WITH CHECK (public.is_owner_or_admin());
