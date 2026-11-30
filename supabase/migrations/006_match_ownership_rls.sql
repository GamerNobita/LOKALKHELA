-- ============================================================================
-- LocalKhela Migration 006: Per-Match Ownership & Multi-Tenant Match-Level RLS
-- ============================================================================
-- Goals:
-- 1. Every verified authenticated user can create and own matches immediately
--    (no manual platform-admin approval or global owner/admin role required).
-- 2. Add owner_id to public.matches with safe backfill from verified created_by
--    records ONLY; preserve orphaned rows for manual review without arbitrary
--    ownership assignment.
-- 3. Enforce strict match-level RLS: only the match owner can manage match
--    settings, invitations, members, and streaming destinations; approved
--    match-specific scorers can score only their assigned matches.
-- 4. Restrict match invitations to ('scorer', 'assistant_scorer') and remove
--    global profile role escalation from accept_match_invitation.
-- 5. Keep global platform administration isolated from match ownership.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Additive Schema Changes (Non-Destructive; Zero Data Dropped)
-- ----------------------------------------------------------------------------
ALTER TABLE public.matches
  ADD COLUMN IF NOT EXISTS owner_id UUID REFERENCES public.profiles(id) ON DELETE RESTRICT;

ALTER TABLE public.matches
  ALTER COLUMN owner_id SET DEFAULT auth.uid();

-- Safe backfill ONLY when ownership is reliably established via created_by
UPDATE public.matches m
SET owner_id = m.created_by
WHERE m.owner_id IS NULL
  AND m.created_by IS NOT NULL
  AND EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = m.created_by
  );

CREATE INDEX IF NOT EXISTS idx_matches_owner ON public.matches(owner_id);

-- Track creator on teams, tournaments, and players for creator-scoped setup isolation
ALTER TABLE public.teams
  ALTER COLUMN created_by SET DEFAULT auth.uid();

ALTER TABLE public.tournaments
  ALTER COLUMN created_by SET DEFAULT auth.uid();

ALTER TABLE public.players
  ADD COLUMN IF NOT EXISTS created_by UUID DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE SET NULL;

-- Additive public Page label for per-owner Facebook streaming (no keys/secrets)
ALTER TABLE public.stream_destinations
  ADD COLUMN IF NOT EXISTS facebook_page_name TEXT;

-- Enforce invitation role safety on new rows while preserving any legacy rows
ALTER TABLE public.invitations
  DROP CONSTRAINT IF EXISTS invitations_invited_role_check;
ALTER TABLE public.invitations
  ADD CONSTRAINT invitations_invited_role_check
  CHECK (invited_role IN ('scorer', 'assistant_scorer')) NOT VALID;

-- Safe manual-review view for orphaned matches lacking a reliable owner_id
CREATE OR REPLACE VIEW public.unresolved_match_ownership
WITH (security_invoker = true) AS
SELECT
  id,
  title,
  venue,
  scheduled_at,
  created_by,
  created_at
FROM public.matches
WHERE owner_id IS NULL;

REVOKE ALL ON public.unresolved_match_ownership FROM PUBLIC, anon, authenticated;

-- Report unresolved records during migration execution without arbitrary assignment
DO $$
DECLARE
  v_unresolved_count INTEGER;
  v_unresolved_ids TEXT;
BEGIN
  SELECT COUNT(*), COALESCE(string_agg(id::text, ', ' ORDER BY created_at), '')
  INTO v_unresolved_count, v_unresolved_ids
  FROM public.matches
  WHERE owner_id IS NULL;

  IF v_unresolved_count > 0 THEN
    RAISE NOTICE 'LocalKhela Migration 006: % unresolved match record(s) with NULL owner_id preserved for manual review: %',
      v_unresolved_count, v_unresolved_ids;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. Security Helper Functions (SECURITY DEFINER, Safe search_path, No Recursion)
-- ----------------------------------------------------------------------------

-- Separate global platform administration check (NEVER grants match-level bypass)
CREATE OR REPLACE FUNCTION public.is_platform_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM auth.users u
      WHERE u.id = auth.uid()
        AND COALESCE(u.email_confirmed_at, u.confirmed_at) IS NOT NULL
        AND (u.banned_until IS NULL OR u.banned_until <= now())
    )
    AND EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.is_approved = true
        AND p.role IN ('owner', 'admin')
    );
$$;

-- Verified authenticated user check (NO manual platform approval or global role needed)
CREATE OR REPLACE FUNCTION public.is_verified_authenticated_user()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM auth.users u
      WHERE u.id = auth.uid()
        AND COALESCE(u.email_confirmed_at, u.confirmed_at) IS NOT NULL
        AND (u.banned_until IS NULL OR u.banned_until <= now())
    )
    AND EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.is_approved = true
    );
$$;

-- Strict single Match Owner check
CREATE OR REPLACE FUNCTION public.is_match_owner(p_match_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT public.is_verified_authenticated_user()
    AND EXISTS (
      SELECT 1
      FROM public.matches m
      WHERE m.id = p_match_id
        AND m.owner_id IS NOT NULL
        AND m.owner_id = auth.uid()
    );
$$;

-- Strict Match-Specific Scorer check (Match Owner OR approved non-revoked match member)
CREATE OR REPLACE FUNCTION public.is_match_scorer(p_match_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT public.is_verified_authenticated_user()
    AND (
      public.is_match_owner(p_match_id)
      OR EXISTS (
        SELECT 1
        FROM public.match_members mm
        WHERE mm.match_id = p_match_id
          AND mm.user_id = auth.uid()
          AND mm.is_approved = true
          AND mm.revoked_at IS NULL
          AND mm.member_role IN ('scorer', 'assistant_scorer')
      )
    );
$$;

-- Helper for profile visibility without RLS recursion (self, platform admin, or match owner viewing own match's scorers)
CREATE OR REPLACE FUNCTION public.can_read_profile(p_profile_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT auth.uid() IS NOT NULL
    AND (
      p_profile_id = auth.uid()
      OR public.is_platform_admin()
      OR EXISTS (
        SELECT 1
        FROM public.match_members mm
        JOIN public.matches m ON m.id = mm.match_id
        WHERE mm.user_id = p_profile_id
          AND m.owner_id = auth.uid()
      )
    );
$$;

-- Helper for match-related read access without RLS recursion
CREATE OR REPLACE FUNCTION public.can_read_match(p_match_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.matches m
    WHERE m.id = p_match_id
      AND (
        m.is_public = true
        OR (
          auth.uid() IS NOT NULL
          AND (
            m.owner_id = auth.uid()
            OR public.is_match_scorer(m.id)
          )
        )
      )
  );
$$;

-- Helper for stream_destinations ownership without RLS recursion
CREATE OR REPLACE FUNCTION public.is_stream_session_owner(p_stream_session_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT public.is_verified_authenticated_user()
    AND EXISTS (
      SELECT 1
      FROM public.stream_sessions ss
      JOIN public.matches m ON m.id = ss.match_id
      WHERE ss.id = p_stream_session_id
        AND m.owner_id IS NOT NULL
        AND m.owner_id = auth.uid()
    );
$$;

-- ----------------------------------------------------------------------------
-- 3. Immutability & Privilege Escalation Protection Triggers
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prevent_profile_role_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF (NEW.role IS DISTINCT FROM OLD.role OR NEW.is_approved IS DISTINCT FROM OLD.is_approved) THEN
    IF current_setting('role', true) <> 'service_role' AND NOT public.is_platform_admin() THEN
      RAISE EXCEPTION 'Only a Platform Admin can modify global user roles or suspension status.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.prevent_match_owner_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
    IF current_setting('role', true) = 'service_role' THEN
      RETURN NEW;
    END IF;
    -- Allow platform admin ONLY to resolve orphaned matches that had NULL owner_id
    IF OLD.owner_id IS NULL AND public.is_platform_admin() THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Match owner_id cannot be reassigned or transferred.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_match_owner_change ON public.matches;
CREATE TRIGGER trg_prevent_match_owner_change
  BEFORE UPDATE ON public.matches
  FOR EACH ROW EXECUTE FUNCTION public.prevent_match_owner_change();

CREATE OR REPLACE FUNCTION public.enforce_match_insert_owner()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF current_setting('role', true) = 'service_role' THEN
    RETURN NEW;
  END IF;

  IF auth.uid() IS NULL OR NOT public.is_verified_authenticated_user() THEN
    RAISE EXCEPTION 'Verified authenticated account required to create a match.';
  END IF;

  IF NEW.owner_id IS NULL THEN
    NEW.owner_id := auth.uid();
  ELSIF NEW.owner_id <> auth.uid() THEN
    RAISE EXCEPTION 'Matches must be created with owner_id equal to the authenticated user.';
  END IF;

  NEW.created_by := auth.uid();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_match_insert_owner ON public.matches;
CREATE TRIGGER trg_enforce_match_insert_owner
  BEFORE INSERT ON public.matches
  FOR EACH ROW EXECUTE FUNCTION public.enforce_match_insert_owner();

-- ----------------------------------------------------------------------------
-- 4. Replace RLS Policies Across Tables (Strict Match-Level Isolation)
-- ----------------------------------------------------------------------------

-- 4.1 profiles
DROP POLICY IF EXISTS profiles_select_self_or_admin ON public.profiles;
CREATE POLICY profiles_select_scoped ON public.profiles
  FOR SELECT USING (public.can_read_profile(id));

DROP POLICY IF EXISTS profiles_update_self ON public.profiles;
CREATE POLICY profiles_update_self_or_platform_admin ON public.profiles
  FOR UPDATE USING (id = auth.uid() OR public.is_platform_admin())
  WITH CHECK (id = auth.uid() OR public.is_platform_admin());

-- 4.2 teams
DROP POLICY IF EXISTS teams_admin_write ON public.teams;
DROP POLICY IF EXISTS teams_verified_insert ON public.teams;
DROP POLICY IF EXISTS teams_creator_update ON public.teams;
DROP POLICY IF EXISTS teams_creator_delete ON public.teams;

CREATE POLICY teams_verified_insert ON public.teams
  FOR INSERT WITH CHECK (
    public.is_verified_authenticated_user()
    AND COALESCE(created_by, auth.uid()) = auth.uid()
  );

CREATE POLICY teams_creator_update ON public.teams
  FOR UPDATE USING (created_by = auth.uid() OR public.is_platform_admin())
  WITH CHECK (created_by = auth.uid() OR public.is_platform_admin());

CREATE POLICY teams_creator_delete ON public.teams
  FOR DELETE USING (created_by = auth.uid() OR public.is_platform_admin());

-- 4.3 players
DROP POLICY IF EXISTS players_admin_write ON public.players;
DROP POLICY IF EXISTS players_verified_insert ON public.players;
DROP POLICY IF EXISTS players_owner_update ON public.players;
DROP POLICY IF EXISTS players_owner_delete ON public.players;

CREATE POLICY players_verified_insert ON public.players
  FOR INSERT WITH CHECK (
    public.is_verified_authenticated_user()
    AND COALESCE(created_by, auth.uid()) = auth.uid()
    AND (
      team_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.teams t
        WHERE t.id = team_id AND t.created_by = auth.uid()
      )
    )
  );

CREATE POLICY players_owner_update ON public.players
  FOR UPDATE USING (
    created_by = auth.uid()
    OR EXISTS (SELECT 1 FROM public.teams t WHERE t.id = team_id AND t.created_by = auth.uid())
    OR public.is_platform_admin()
  )
  WITH CHECK (
    created_by = auth.uid()
    OR EXISTS (SELECT 1 FROM public.teams t WHERE t.id = team_id AND t.created_by = auth.uid())
    OR public.is_platform_admin()
  );

CREATE POLICY players_owner_delete ON public.players
  FOR DELETE USING (
    created_by = auth.uid()
    OR EXISTS (SELECT 1 FROM public.teams t WHERE t.id = team_id AND t.created_by = auth.uid())
    OR public.is_platform_admin()
  );

-- 4.4 tournaments
DROP POLICY IF EXISTS tournaments_public_read ON public.tournaments;
DROP POLICY IF EXISTS tournaments_admin_write ON public.tournaments;
DROP POLICY IF EXISTS tournaments_public_or_creator_read ON public.tournaments;
DROP POLICY IF EXISTS tournaments_verified_insert ON public.tournaments;
DROP POLICY IF EXISTS tournaments_creator_update ON public.tournaments;
DROP POLICY IF EXISTS tournaments_creator_delete ON public.tournaments;

CREATE POLICY tournaments_public_or_creator_read ON public.tournaments
  FOR SELECT USING (
    is_public = true
    OR created_by = auth.uid()
    OR public.is_platform_admin()
  );

CREATE POLICY tournaments_verified_insert ON public.tournaments
  FOR INSERT WITH CHECK (
    public.is_verified_authenticated_user()
    AND COALESCE(created_by, auth.uid()) = auth.uid()
  );

CREATE POLICY tournaments_creator_update ON public.tournaments
  FOR UPDATE USING (created_by = auth.uid() OR public.is_platform_admin())
  WITH CHECK (created_by = auth.uid() OR public.is_platform_admin());

CREATE POLICY tournaments_creator_delete ON public.tournaments
  FOR DELETE USING (created_by = auth.uid() OR public.is_platform_admin());

-- 4.5 matches (Strict owner_id enforcement; no global admin bypass)
DROP POLICY IF EXISTS matches_public_or_member_read ON public.matches;
DROP POLICY IF EXISTS matches_admin_insert ON public.matches;
DROP POLICY IF EXISTS matches_admin_update ON public.matches;
DROP POLICY IF EXISTS matches_admin_delete ON public.matches;

CREATE POLICY matches_public_or_participant_read ON public.matches
  FOR SELECT USING (
    is_public = true
    OR owner_id = auth.uid()
    OR public.is_match_scorer(id)
  );

CREATE POLICY matches_verified_owner_insert ON public.matches
  FOR INSERT WITH CHECK (
    public.is_verified_authenticated_user()
    AND owner_id = auth.uid()
  );

CREATE POLICY matches_owner_update ON public.matches
  FOR UPDATE USING (public.is_match_owner(id))
  WITH CHECK (public.is_match_owner(id) AND owner_id = auth.uid());

CREATE POLICY matches_owner_delete ON public.matches
  FOR DELETE USING (public.is_match_owner(id));

-- 4.6 match_members (Match Owner manages members for their own match ONLY)
DROP POLICY IF EXISTS match_members_select_self_or_admin ON public.match_members;
DROP POLICY IF EXISTS match_members_admin_write ON public.match_members;

CREATE POLICY match_members_select_self_or_owner ON public.match_members
  FOR SELECT USING (
    user_id = auth.uid()
    OR public.is_match_owner(match_id)
  );

CREATE POLICY match_members_owner_insert ON public.match_members
  FOR INSERT WITH CHECK (
    public.is_match_owner(match_id)
    AND member_role IN ('scorer', 'assistant_scorer')
  );

CREATE POLICY match_members_owner_update ON public.match_members
  FOR UPDATE USING (public.is_match_owner(match_id))
  WITH CHECK (
    public.is_match_owner(match_id)
    AND member_role IN ('scorer', 'assistant_scorer')
  );

CREATE POLICY match_members_owner_delete ON public.match_members
  FOR DELETE USING (public.is_match_owner(match_id));

-- 4.7 innings (Owner sets up/deletes innings; owner or approved match scorer updates)
DROP POLICY IF EXISTS innings_public_or_member_read ON public.innings;
DROP POLICY IF EXISTS innings_scorer_write ON public.innings;

CREATE POLICY innings_read_policy ON public.innings
  FOR SELECT USING (public.can_read_match(match_id));

CREATE POLICY innings_owner_insert ON public.innings
  FOR INSERT WITH CHECK (public.is_match_owner(match_id));

CREATE POLICY innings_scorer_update ON public.innings
  FOR UPDATE USING (public.is_match_scorer(match_id))
  WITH CHECK (public.is_match_scorer(match_id));

CREATE POLICY innings_owner_delete ON public.innings
  FOR DELETE USING (public.is_match_owner(match_id));

-- 4.8 deliveries
DROP POLICY IF EXISTS deliveries_public_or_member_read ON public.deliveries;
DROP POLICY IF EXISTS deliveries_scorer_insert ON public.deliveries;
DROP POLICY IF EXISTS deliveries_scorer_update ON public.deliveries;

CREATE POLICY deliveries_read_policy ON public.deliveries
  FOR SELECT USING (public.can_read_match(match_id));

CREATE POLICY deliveries_scorer_insert ON public.deliveries
  FOR INSERT WITH CHECK (public.is_match_scorer(match_id) AND scorer_id = auth.uid());

CREATE POLICY deliveries_scorer_update ON public.deliveries
  FOR UPDATE USING (public.is_match_scorer(match_id))
  WITH CHECK (public.is_match_scorer(match_id));

-- 4.9 score_events (append-only)
DROP POLICY IF EXISTS score_events_read ON public.score_events;
DROP POLICY IF EXISTS score_events_insert_scorer ON public.score_events;

CREATE POLICY score_events_read_policy ON public.score_events
  FOR SELECT USING (public.can_read_match(match_id));

CREATE POLICY score_events_insert_scorer ON public.score_events
  FOR INSERT WITH CHECK (public.is_match_scorer(match_id) AND actor_id = auth.uid());

-- 4.10 match_results
DROP POLICY IF EXISTS match_results_read ON public.match_results;
DROP POLICY IF EXISTS match_results_scorer_write ON public.match_results;

CREATE POLICY match_results_read_policy ON public.match_results
  FOR SELECT USING (public.can_read_match(match_id));

CREATE POLICY match_results_scorer_insert ON public.match_results
  FOR INSERT WITH CHECK (public.is_match_scorer(match_id));

CREATE POLICY match_results_scorer_update ON public.match_results
  FOR UPDATE USING (public.is_match_scorer(match_id))
  WITH CHECK (public.is_match_scorer(match_id));

CREATE POLICY match_results_owner_delete ON public.match_results
  FOR DELETE USING (public.is_match_owner(match_id));

-- 4.11 stream_sessions & 4.12 stream_destinations (Match Owner ONLY)
DROP POLICY IF EXISTS stream_sessions_read ON public.stream_sessions;
DROP POLICY IF EXISTS stream_sessions_admin_write ON public.stream_sessions;

CREATE POLICY stream_sessions_read_policy ON public.stream_sessions
  FOR SELECT USING (public.can_read_match(match_id));

CREATE POLICY stream_sessions_owner_write ON public.stream_sessions
  FOR ALL USING (public.is_match_owner(match_id))
  WITH CHECK (public.is_match_owner(match_id));

DROP POLICY IF EXISTS stream_destinations_read ON public.stream_destinations;
DROP POLICY IF EXISTS stream_destinations_admin_write ON public.stream_destinations;

CREATE POLICY stream_destinations_read_policy ON public.stream_destinations
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.stream_sessions ss
      WHERE ss.id = stream_session_id AND public.can_read_match(ss.match_id)
    )
  );

CREATE POLICY stream_destinations_owner_write ON public.stream_destinations
  FOR ALL USING (public.is_stream_session_owner(stream_session_id))
  WITH CHECK (public.is_stream_session_owner(stream_session_id));

-- 4.13 invitations (Match Owner ONLY; scorer/assistant_scorer ONLY)
DROP POLICY IF EXISTS invitations_admin_only ON public.invitations;

CREATE POLICY invitations_match_owner_only ON public.invitations
  FOR ALL USING (public.is_match_owner(match_id))
  WITH CHECK (
    public.is_match_owner(match_id)
    AND invited_role IN ('scorer', 'assistant_scorer')
  );

-- 4.14 notifications
DROP POLICY IF EXISTS notifications_admin_insert ON public.notifications;

CREATE POLICY notifications_authorized_insert ON public.notifications
  FOR INSERT WITH CHECK (
    public.is_platform_admin()
    OR (match_id IS NOT NULL AND public.is_match_owner(match_id))
  );

-- ----------------------------------------------------------------------------
-- 5. Hardened SECURITY DEFINER RPCs (Match-Owner Scoped & Safe search_path)
-- ----------------------------------------------------------------------------

-- 5.1 Invitation creation: Match Owner only, scorer/assistant_scorer only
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
SET search_path = public, extensions, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_plain_token TEXT;
  v_hash TEXT;
  v_expires_at TIMESTAMPTZ;
  v_inv public.invitations;
BEGIN
  IF v_uid IS NULL OR NOT public.is_match_owner(p_match_id) THEN
    RAISE EXCEPTION 'Only the verified Match Owner can create invitations for this match.';
  END IF;

  IF p_invited_role NOT IN ('scorer', 'assistant_scorer') THEN
    RAISE EXCEPTION 'Match invitations only allow scorer or assistant_scorer roles.';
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

-- 5.2 Invitation revocation: Match Owner of that invitation's match only
CREATE OR REPLACE FUNCTION public.revoke_match_invitation(p_invitation_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_match_id UUID;
BEGIN
  SELECT match_id INTO v_match_id
  FROM public.invitations
  WHERE id = p_invitation_id;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF NOT public.is_match_owner(v_match_id) THEN
    RAISE EXCEPTION 'Only the Match Owner can revoke invitations for this match.';
  END IF;

  UPDATE public.invitations
  SET revoked_at = now()
  WHERE id = p_invitation_id AND revoked_at IS NULL;

  RETURN FOUND;
END;
$$;

-- 5.3 Invitation acceptance: Verified authenticated user only; NEVER escalates global role
CREATE OR REPLACE FUNCTION public.accept_match_invitation(p_plain_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_hash TEXT;
  v_inv public.invitations;
BEGIN
  IF v_uid IS NULL OR NOT public.is_verified_authenticated_user() THEN
    RAISE EXCEPTION 'You must sign in with a verified account before accepting a scorer invitation.';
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

  IF v_inv.invited_role NOT IN ('scorer', 'assistant_scorer') THEN
    RAISE EXCEPTION 'Invitation role is no longer permitted.';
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
    is_approved = CASE
      WHEN v_inv.requires_admin_approval THEN public.match_members.is_approved
      ELSE true
    END,
    revoked_at = NULL,
    updated_at = now();

  RETURN jsonb_build_object(
    'status', 'accepted',
    'match_id', v_inv.match_id,
    'role', v_inv.invited_role,
    'requires_approval', v_inv.requires_admin_approval
  );
END;
$$;

-- 5.4 Approve or unapprove match member: Match Owner only
CREATE OR REPLACE FUNCTION public.approve_match_member(
  p_match_id UUID,
  p_user_id UUID,
  p_is_approved BOOLEAN DEFAULT true
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NOT public.is_match_owner(p_match_id) THEN
    RAISE EXCEPTION 'Only the Match Owner can approve scorers for this match.';
  END IF;

  UPDATE public.match_members
  SET
    is_approved = p_is_approved,
    revoked_at = CASE WHEN p_is_approved THEN NULL ELSE revoked_at END,
    updated_at = now()
  WHERE match_id = p_match_id
    AND user_id = p_user_id
    AND member_role IN ('scorer', 'assistant_scorer');

  RETURN FOUND;
END;
$$;

-- 5.5 Revoke match member: Match Owner only
CREATE OR REPLACE FUNCTION public.revoke_match_member(p_match_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NOT public.is_match_owner(p_match_id) THEN
    RAISE EXCEPTION 'Only the Match Owner can revoke scorers for this match.';
  END IF;

  UPDATE public.match_members
  SET revoked_at = now(), is_approved = false, updated_at = now()
  WHERE match_id = p_match_id AND user_id = p_user_id;

  RETURN FOUND;
END;
$$;

-- 5.6 Global user role management: Platform Admin ONLY (separate from match ownership)
CREATE OR REPLACE FUNCTION public.set_user_role(
  p_target_user_id UUID,
  p_new_role public.app_role,
  p_is_approved BOOLEAN DEFAULT true
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_caller_role public.app_role;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Platform Admin permission required.';
  END IF;

  v_caller_role := public.current_app_role();
  IF p_new_role = 'owner' AND v_caller_role <> 'owner' THEN
    RAISE EXCEPTION 'Only a Platform Owner can assign the global Owner role.';
  END IF;

  UPDATE public.profiles
  SET role = p_new_role, is_approved = p_is_approved
  WHERE id = p_target_user_id;

  RETURN FOUND;
END;
$$;

-- 5.7 Manual recovery RPC for legacy orphaned matches (ONLY when owner_id IS NULL)
CREATE OR REPLACE FUNCTION public.assign_orphaned_match_owner(
  p_match_id UUID,
  p_owner_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF current_setting('role', true) <> 'service_role' AND NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Platform Admin permission required to resolve orphaned match ownership.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_owner_id AND is_approved = true) THEN
    RAISE EXCEPTION 'Target owner profile not found or suspended.';
  END IF;

  UPDATE public.matches
  SET owner_id = p_owner_id, updated_at = now()
  WHERE id = p_match_id AND owner_id IS NULL;

  RETURN FOUND;
END;
$$;

-- 5.8 Restrict RPC execution strictly to authenticated users (never anon)
REVOKE ALL ON FUNCTION public.commit_delivery(UUID, UUID, INTEGER, INTEGER, INTEGER, UUID, UUID, UUID, INTEGER, INTEGER, public.extra_type, BOOLEAN, public.wicket_type, UUID, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.commit_delivery(UUID, UUID, INTEGER, INTEGER, INTEGER, UUID, UUID, UUID, INTEGER, INTEGER, public.extra_type, BOOLEAN, public.wicket_type, UUID, BOOLEAN, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.void_delivery(UUID, INTEGER, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.void_delivery(UUID, INTEGER, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.correct_delivery(UUID, INTEGER, INTEGER, INTEGER, public.extra_type, BOOLEAN, public.wicket_type, UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.correct_delivery(UUID, INTEGER, INTEGER, INTEGER, public.extra_type, BOOLEAN, public.wicket_type, UUID, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.create_match_invitation(UUID, public.app_role, INTEGER, INTEGER, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_match_invitation(UUID, public.app_role, INTEGER, INTEGER, BOOLEAN) TO authenticated;

REVOKE ALL ON FUNCTION public.revoke_match_invitation(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_match_invitation(UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.accept_match_invitation(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_match_invitation(TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.approve_match_member(UUID, UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_match_member(UUID, UUID, BOOLEAN) TO authenticated;

REVOKE ALL ON FUNCTION public.revoke_match_member(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_match_member(UUID, UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.set_user_role(UUID, public.app_role, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_user_role(UUID, public.app_role, BOOLEAN) TO authenticated;

REVOKE ALL ON FUNCTION public.assign_orphaned_match_owner(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_orphaned_match_owner(UUID, UUID) TO authenticated;

-- Remove obsolete global bypass helper (no CASCADE so any stray dependency fails loudly)
DROP FUNCTION IF EXISTS public.is_owner_or_admin();
