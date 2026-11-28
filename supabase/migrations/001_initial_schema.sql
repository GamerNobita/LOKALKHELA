-- ============================================================================
-- LocalKhela Phase 2 Migration 001: Core Normalized PostgreSQL Schema
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- Enums
-- ----------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE public.app_role AS ENUM (
    'owner',
    'admin',
    'scorer',
    'assistant_scorer',
    'viewer'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.match_status AS ENUM (
    'scheduled',
    'live',
    'innings_break',
    'completed',
    'abandoned'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.extra_type AS ENUM (
    'none',
    'wide',
    'no_ball',
    'bye',
    'leg_bye',
    'penalty'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.wicket_type AS ENUM (
    'none',
    'bowled',
    'caught',
    'lbw',
    'stumped',
    'hit_wicket',
    'run_out',
    'retired_hurt',
    'retired_out',
    'obstructing_field',
    'timed_out'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.stream_status AS ENUM (
    'planned',
    'waiting',
    'live',
    'ended',
    'unavailable'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ----------------------------------------------------------------------------
-- 1. profiles
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL DEFAULT 'Cricket Fan',
  avatar_url TEXT,
  preferred_language TEXT NOT NULL DEFAULT 'en' CHECK (preferred_language IN ('en', 'bn')),
  role public.app_role NOT NULL DEFAULT 'viewer',
  is_approved BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 2. teams
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.teams (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  short_name TEXT NOT NULL CHECK (char_length(short_name) BETWEEN 2 AND 5),
  city TEXT NOT NULL DEFAULT '',
  logo_url TEXT,
  primary_color TEXT NOT NULL DEFAULT '#15803D',
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 3. players
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.players (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id UUID REFERENCES public.teams(id) ON DELETE SET NULL,
  full_name TEXT NOT NULL,
  batting_style TEXT,
  bowling_style TEXT,
  jersey_number INTEGER CHECK (jersey_number IS NULL OR (jersey_number >= 0 AND jersey_number <= 999)),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 4. tournaments
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tournaments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  format_label TEXT NOT NULL DEFAULT 'T10',
  default_overs_limit INTEGER NOT NULL DEFAULT 10 CHECK (default_overs_limit BETWEEN 1 AND 50),
  default_players_per_side INTEGER NOT NULL DEFAULT 11 CHECK (default_players_per_side BETWEEN 2 AND 11),
  season_label TEXT NOT NULL DEFAULT '2026',
  is_public BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 5. matches
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.matches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id UUID REFERENCES public.tournaments(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  format_label TEXT NOT NULL DEFAULT 'T10',
  overs_limit INTEGER NOT NULL DEFAULT 10 CHECK (overs_limit BETWEEN 1 AND 50),
  players_per_side INTEGER NOT NULL DEFAULT 11 CHECK (players_per_side BETWEEN 2 AND 11),
  team_a_id UUID NOT NULL REFERENCES public.teams(id) ON DELETE RESTRICT,
  team_b_id UUID NOT NULL REFERENCES public.teams(id) ON DELETE RESTRICT,
  venue TEXT NOT NULL,
  scheduled_at TIMESTAMPTZ NOT NULL,
  status public.match_status NOT NULL DEFAULT 'scheduled',
  toss_winner_team_id UUID REFERENCES public.teams(id) ON DELETE SET NULL,
  toss_decision TEXT CHECK (toss_decision IN ('bat', 'bowl')),
  is_public BOOLEAN NOT NULL DEFAULT true,
  active_scorer_lock_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (team_a_id <> team_b_id)
);

-- ----------------------------------------------------------------------------
-- 6. match_members (match-specific scorer & assistant scorer permissions)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.match_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id UUID NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  member_role public.app_role NOT NULL CHECK (member_role IN ('admin', 'scorer', 'assistant_scorer')),
  is_approved BOOLEAN NOT NULL DEFAULT false,
  revoked_at TIMESTAMPTZ,
  assigned_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (match_id, user_id)
);

-- ----------------------------------------------------------------------------
-- 7. innings
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.innings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id UUID NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  innings_number INTEGER NOT NULL CHECK (innings_number IN (1, 2)),
  batting_team_id UUID NOT NULL REFERENCES public.teams(id) ON DELETE RESTRICT,
  bowling_team_id UUID NOT NULL REFERENCES public.teams(id) ON DELETE RESTRICT,
  target_runs INTEGER CHECK (target_runs IS NULL OR target_runs >= 1),
  is_completed BOOLEAN NOT NULL DEFAULT false,
  completion_reason TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (match_id, innings_number),
  CHECK (batting_team_id <> bowling_team_id)
);

-- ----------------------------------------------------------------------------
-- 8. deliveries (authoritative ball-by-ball event source)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id UUID NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  innings_id UUID NOT NULL REFERENCES public.innings(id) ON DELETE CASCADE,
  sequence_number INTEGER NOT NULL CHECK (sequence_number >= 1),
  over_index INTEGER NOT NULL CHECK (over_index >= 0),
  legal_ball_count INTEGER NOT NULL CHECK (legal_ball_count BETWEEN 0 AND 6),
  striker_id UUID NOT NULL REFERENCES public.players(id) ON DELETE RESTRICT,
  non_striker_id UUID NOT NULL REFERENCES public.players(id) ON DELETE RESTRICT,
  bowler_id UUID NOT NULL REFERENCES public.players(id) ON DELETE RESTRICT,
  bat_runs INTEGER NOT NULL DEFAULT 0 CHECK (bat_runs BETWEEN 0 AND 7),
  extras INTEGER NOT NULL DEFAULT 0 CHECK (extras >= 0),
  extra_type public.extra_type NOT NULL DEFAULT 'none',
  total_runs INTEGER NOT NULL CHECK (total_runs = bat_runs + extras),
  is_legal_delivery BOOLEAN NOT NULL DEFAULT true,
  wicket_type public.wicket_type NOT NULL DEFAULT 'none',
  dismissed_player_id UUID REFERENCES public.players(id) ON DELETE RESTRICT,
  is_free_hit BOOLEAN NOT NULL DEFAULT false,
  is_voided BOOLEAN NOT NULL DEFAULT false,
  scorer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  idempotency_key TEXT NOT NULL UNIQUE,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (innings_id, sequence_number),
  CHECK (striker_id <> non_striker_id),
  CHECK (
    (wicket_type = 'none' AND dismissed_player_id IS NULL) OR
    (wicket_type <> 'none' AND dismissed_player_id IS NOT NULL)
  )
);

-- ----------------------------------------------------------------------------
-- 9. score_events (append-only correction & scoring audit log)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.score_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id UUID NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  innings_id UUID NOT NULL REFERENCES public.innings(id) ON DELETE CASCADE,
  delivery_id UUID REFERENCES public.deliveries(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('commit', 'void', 'correct', 'innings_complete', 'match_complete')),
  reason TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  actor_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 10. match_results
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.match_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id UUID NOT NULL UNIQUE REFERENCES public.matches(id) ON DELETE CASCADE,
  winner_team_id UUID REFERENCES public.teams(id) ON DELETE SET NULL,
  result_summary TEXT NOT NULL,
  is_abandoned BOOLEAN NOT NULL DEFAULT false,
  finalized_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  finalized_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 11. stream_sessions (NO stream keys stored here)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.stream_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id UUID NOT NULL UNIQUE REFERENCES public.matches(id) ON DELETE CASCADE,
  youtube_video_id TEXT,
  youtube_watch_url TEXT,
  facebook_live_url TEXT,
  status public.stream_status NOT NULL DEFAULT 'planned',
  selected_quality_profile TEXT NOT NULL DEFAULT '720p' CHECK (selected_quality_profile IN ('480p', '720p', '1080p')),
  broadcast_notes TEXT,
  overlay_config JSONB NOT NULL DEFAULT '{"layout":"standard","fontScale":"md","theme":"dark"}'::jsonb,
  started_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 12. stream_destinations (public-safe destination metadata ONLY; no stream keys)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.stream_destinations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stream_session_id UUID NOT NULL REFERENCES public.stream_sessions(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('youtube', 'facebook')),
  destination_label TEXT NOT NULL,
  public_watch_url TEXT,
  target_bitrate_kbps INTEGER NOT NULL DEFAULT 3500 CHECK (target_bitrate_kbps BETWEEN 500 AND 12000),
  is_enabled BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (stream_session_id, platform)
);

-- ----------------------------------------------------------------------------
-- 13. invitations (hashed token, expiry, usage limits, revocation)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id UUID NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  invited_role public.app_role NOT NULL CHECK (invited_role IN ('scorer', 'assistant_scorer', 'admin')),
  requires_admin_approval BOOLEAN NOT NULL DEFAULT false,
  max_uses INTEGER NOT NULL DEFAULT 1 CHECK (max_uses >= 1),
  use_count INTEGER NOT NULL DEFAULT 0 CHECK (use_count >= 0 AND use_count <= max_uses),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 14. notifications
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  match_id UUID REFERENCES public.matches(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- Indexes for fast mobile & website queries
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_players_team ON public.players(team_id);
CREATE INDEX IF NOT EXISTS idx_matches_status_scheduled ON public.matches(status, scheduled_at DESC);
CREATE INDEX IF NOT EXISTS idx_matches_tournament ON public.matches(tournament_id);
CREATE INDEX IF NOT EXISTS idx_match_members_user ON public.match_members(user_id, match_id);
CREATE INDEX IF NOT EXISTS idx_innings_match ON public.innings(match_id, innings_number);
CREATE INDEX IF NOT EXISTS idx_deliveries_innings_seq ON public.deliveries(innings_id, sequence_number) WHERE is_voided = false;
CREATE INDEX IF NOT EXISTS idx_deliveries_match ON public.deliveries(match_id);
CREATE INDEX IF NOT EXISTS idx_score_events_match ON public.score_events(match_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_invitations_match ON public.invitations(match_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON public.notifications(user_id, is_read, created_at DESC);

-- ----------------------------------------------------------------------------
-- Updated-at trigger & Auth profile bootstrap trigger
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_touch ON public.profiles;
CREATE TRIGGER trg_profiles_touch BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_teams_touch ON public.teams;
CREATE TRIGGER trg_teams_touch BEFORE UPDATE ON public.teams FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_players_touch ON public.players;
CREATE TRIGGER trg_players_touch BEFORE UPDATE ON public.players FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_tournaments_touch ON public.tournaments;
CREATE TRIGGER trg_tournaments_touch BEFORE UPDATE ON public.tournaments FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_matches_touch ON public.matches;
CREATE TRIGGER trg_matches_touch BEFORE UPDATE ON public.matches FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_match_members_touch ON public.match_members;
CREATE TRIGGER trg_match_members_touch BEFORE UPDATE ON public.match_members FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_innings_touch ON public.innings;
CREATE TRIGGER trg_innings_touch BEFORE UPDATE ON public.innings FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_stream_sessions_touch ON public.stream_sessions;
CREATE TRIGGER trg_stream_sessions_touch BEFORE UPDATE ON public.stream_sessions FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Bootstrap profile row on Supabase Auth signup (always defaults role to 'viewer')
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, display_name, avatar_url, role, is_approved)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data ->> 'full_name', NEW.raw_user_meta_data ->> 'name', split_part(COALESCE(NEW.email, 'User'), '@', 1)),
    NEW.raw_user_meta_data ->> 'avatar_url',
    'viewer',
    true
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
