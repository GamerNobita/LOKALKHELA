import { supabase } from '../lib/supabase';
import {
  mergeUserMatchHistory,
  type UserMatchHistoryEntry,
} from '../lib/matchPermissions';
import {
  CreateMatchInputSchema,
  type CreateMatchInput,
  type MatchMemberRow,
  type MatchRow,
  type Profile,
  type TeamRow,
  type TournamentRow,
  type UserRole,
} from '../types/database';

const MATCH_SELECT_FIELDS = `
  id, tournament_id, owner_id, title, format_label, match_format, overs_limit, players_per_side,
  team_a_id, team_b_id, venue, scheduled_at, status, toss_winner_team_id,
  toss_decision, rules_config, is_public, version,
  team_a:teams!matches_team_a_id_fkey(id, name, short_name, city, logo_url, primary_color, description, created_by, created_at),
  team_b:teams!matches_team_b_id_fkey(id, name, short_name, city, logo_url, primary_color, description, created_by, created_at),
  tournament:tournaments(id, name, slug, format_label, default_overs_limit, default_players_per_side, season_label, is_public)
`;

function requireClient() {
  if (!supabase) {
    throw new Error('Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.');
  }
  return supabase;
}

export async function fetchPublicMatches(): Promise<MatchRow[]> {
  const client = requireClient();
  const { data, error } = await client
    .from('matches')
    .select(MATCH_SELECT_FIELDS)
    .order('scheduled_at', { ascending: false })
    .limit(30);

  if (error) throw error;
  return (data ?? []) as unknown as MatchRow[];
}

export async function fetchMyOwnedMatches(userId: string): Promise<MatchRow[]> {
  const client = requireClient();
  const { data, error } = await client
    .from('matches')
    .select(MATCH_SELECT_FIELDS)
    .eq('owner_id', userId)
    .order('scheduled_at', { ascending: false })
    .limit(100);

  if (error) throw error;
  return (data ?? []) as unknown as MatchRow[];
}

export async function fetchMyMatchHistory(userId: string): Promise<UserMatchHistoryEntry[]> {
  const client = requireClient();
  const [ownedMatches, assignedRes] = await Promise.all([
    fetchMyOwnedMatches(userId),
    client
      .from('match_members')
      .select(`
        id, match_id, user_id, member_role, is_approved, revoked_at, created_at,
        match:matches(${MATCH_SELECT_FIELDS})
      `)
      .eq('user_id', userId)
      .eq('is_approved', true)
      .is('revoked_at', null),
  ]);

  if (assignedRes.error) throw assignedRes.error;

  const assignedRows = (assignedRes.data ?? []) as unknown as Array<{
    match: MatchRow | null;
    member_role: MatchMemberRow['member_role'];
    user_id: string;
    is_approved: boolean;
    revoked_at: string | null;
  }>;

  return mergeUserMatchHistory(ownedMatches, assignedRows, userId);
}

export async function fetchMatchById(matchId: string): Promise<MatchRow | null> {
  const client = requireClient();
  const { data, error } = await client
    .from('matches')
    .select(MATCH_SELECT_FIELDS)
    .eq('id', matchId)
    .maybeSingle();

  if (error) throw error;
  return (data ?? null) as unknown as MatchRow | null;
}

export async function fetchTeams(): Promise<TeamRow[]> {
  const client = requireClient();
  const { data, error } = await client
    .from('teams')
    .select('id, name, short_name, city, logo_url, primary_color, created_at')
    .order('name', { ascending: true });
  if (error) throw error;
  return (data ?? []) as TeamRow[];
}

export async function fetchTournaments(): Promise<TournamentRow[]> {
  const client = requireClient();
  const { data, error } = await client
    .from('tournaments')
    .select('id, name, slug, format_label, default_overs_limit, default_players_per_side, season_label, is_public')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as TournamentRow[];
}

export async function createTeam(input: {
  name: string;
  short_name: string;
  city: string;
}): Promise<TeamRow> {
  const client = requireClient();
  const { data, error } = await client
    .from('teams')
    .insert({
      name: input.name.trim(),
      short_name: input.short_name.trim().toUpperCase(),
      city: input.city.trim(),
    })
    .select('id, name, short_name, city, logo_url, primary_color, created_at')
    .single();
  if (error) throw error;
  return data as TeamRow;
}

export async function createMatch(input: CreateMatchInput): Promise<MatchRow> {
  const parsed = CreateMatchInputSchema.parse(input);
  const client = requireClient();
  const { data, error } = await client
    .from('matches')
    .insert({
      tournament_id: parsed.tournament_id ?? null,
      title: parsed.title,
      format_label: parsed.format_label,
      match_format: parsed.match_format,
      overs_limit: parsed.overs_limit,
      players_per_side: parsed.players_per_side,
      team_a_id: parsed.team_a_id,
      team_b_id: parsed.team_b_id,
      venue: parsed.venue,
      scheduled_at: parsed.scheduled_at,
      toss_winner_team_id: parsed.toss_winner_team_id ?? null,
      toss_decision: parsed.toss_decision ?? null,
      rules_config: parsed.rules_config ?? {},
      is_public: parsed.is_public,
    })
    .select(MATCH_SELECT_FIELDS)
    .single();
  if (error) throw error;
  return data as unknown as MatchRow;
}

export async function updateMatchOwnerSettings(
  matchId: string,
  updates: {
    title?: string;
    venue?: string;
    scheduled_at?: string;
    overs_limit?: number;
    players_per_side?: number;
    match_format?: MatchRow['match_format'];
    rules_config?: MatchRow['rules_config'];
    status?: MatchRow['status'];
    toss_winner_team_id?: string | null;
    toss_decision?: 'bat' | 'bowl' | null;
    is_public?: boolean;
  }
): Promise<MatchRow> {
  const client = requireClient();
  const { data, error } = await client
    .from('matches')
    .update(updates)
    .eq('id', matchId)
    .select(MATCH_SELECT_FIELDS)
    .single();
  if (error) throw error;
  return data as unknown as MatchRow;
}

export async function fetchMyAssignedMatches(userId: string): Promise<MatchMemberRow[]> {
  const client = requireClient();
  const { data, error } = await client
    .from('match_members')
    .select('id, match_id, user_id, member_role, is_approved, revoked_at, created_at')
    .eq('user_id', userId)
    .eq('is_approved', true)
    .is('revoked_at', null);
  if (error) throw error;
  return (data ?? []) as MatchMemberRow[];
}

export async function fetchAllProfilesForAdmin(): Promise<Profile[]> {
  const client = requireClient();
  const { data, error } = await client
    .from('profiles')
    .select('id, display_name, avatar_url, preferred_language, role, is_approved, created_at, updated_at')
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) throw error;
  return (data ?? []) as Profile[];
}

export async function adminSetUserRole(
  targetUserId: string,
  newRole: UserRole,
  isApproved: boolean
): Promise<void> {
  const client = requireClient();
  const { error } = await client.rpc('set_user_role', {
    p_target_user_id: targetUserId,
    p_new_role: newRole,
    p_is_approved: isApproved,
  });
  if (error) throw error;
}

export async function adminRevokeMatchMember(matchId: string, userId: string): Promise<void> {
  const client = requireClient();
  const { error } = await client.rpc('revoke_match_member', {
    p_match_id: matchId,
    p_user_id: userId,
  });
  if (error) throw error;
}

export async function acceptMatchInvitation(plainToken: string): Promise<{
  status: string;
  match_id: string;
  role: UserRole;
  requires_approval: boolean;
}> {
  const client = requireClient();
  const { data, error } = await client.rpc('accept_match_invitation', {
    p_plain_token: plainToken.trim(),
  });
  if (error) throw error;
  return data as {
    status: string;
    match_id: string;
    role: UserRole;
    requires_approval: boolean;
  };
}

export async function createPlayer(input: {
  team_id: string;
  full_name: string;
  jersey_number?: number | null;
}): Promise<{ id: string; full_name: string }> {
  const client = requireClient();
  const { data, error } = await client
    .from('players')
    .insert({
      team_id: input.team_id,
      full_name: input.full_name.trim(),
      jersey_number: input.jersey_number ?? null,
      is_active: true,
    })
    .select('id, full_name')
    .single();
  if (error) throw error;
  return data as { id: string; full_name: string };
}

export interface ScoreEventAuditRow {
  id: string;
  match_id: string;
  innings_id: string;
  delivery_id: string | null;
  event_type:
    | 'commit'
    | 'void'
    | 'correct'
    | 'innings_complete'
    | 'match_complete'
    | 'substitution'
    | 'super_over';
  reason: string | null;
  actor_id: string;
  created_at: string;
}

export async function fetchScoreEventsForOwnedMatches(
  matchIds: string[],
  limit = 25
): Promise<ScoreEventAuditRow[]> {
  if (matchIds.length === 0) return [];
  const client = requireClient();
  const { data, error } = await client
    .from('score_events')
    .select('id, match_id, innings_id, delivery_id, event_type, reason, actor_id, created_at')
    .in('match_id', matchIds)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as ScoreEventAuditRow[];
}

export async function fetchRecentScoreEventsForAdmin(
  limit = 25
): Promise<ScoreEventAuditRow[]> {
  const client = requireClient();
  const { data, error } = await client
    .from('score_events')
    .select('id, match_id, innings_id, delivery_id, event_type, reason, actor_id, created_at')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as ScoreEventAuditRow[];
}
