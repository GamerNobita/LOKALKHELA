import { supabase } from '../lib/supabase';
import {
  MAX_IMPACT_CANDIDATES_PER_TEAM,
  validateTeamSquadSelection,
  type TeamSquadSelectionDraft,
} from '../lib/impactPlayer';
import type {
  MatchSquadMemberRow,
  MatchSubstitutionRow,
} from '../types/database';

function requireClient() {
  if (!supabase) {
    throw new Error('Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.');
  }
  return supabase;
}

const SQUAD_SELECT =
  'id, match_id, team_id, player_id, squad_role, batting_order, is_captain, is_wicket_keeper, created_at';

const SUBSTITUTION_SELECT =
  'id, match_id, innings_id, team_id, player_out_id, player_in_id, substitution_type, over_index, legal_ball_count, reason, actor_id, is_voided, voided_at, voided_by, void_reason, replaces_substitution_id, created_at';

export async function fetchMatchSquad(matchId: string): Promise<MatchSquadMemberRow[]> {
  const client = requireClient();
  const { data, error } = await client
    .from('match_squad_members')
    .select(SQUAD_SELECT)
    .eq('match_id', matchId)
    .order('batting_order', { ascending: true, nullsFirst: false });

  if (error) throw new Error(error.message);
  return (data ?? []) as MatchSquadMemberRow[];
}

export async function saveMatchSquad(params: {
  matchId: string;
  teamId: string;
  teamName: string;
  playersPerSide: number;
  impactPlayerEnabled: boolean;
  maxImpactSubsPerTeam?: number;
  draft: TeamSquadSelectionDraft;
}): Promise<MatchSquadMemberRow[]> {
  const maxImpactCandidates = Math.max(
    1,
    Math.min(
      MAX_IMPACT_CANDIDATES_PER_TEAM,
      params.maxImpactSubsPerTeam ?? MAX_IMPACT_CANDIDATES_PER_TEAM
    )
  );
  const validation = validateTeamSquadSelection({
    teamName: params.teamName,
    playersPerSide: params.playersPerSide,
    impactPlayerEnabled: params.impactPlayerEnabled,
    maxImpactCandidates,
    draft: params.draft,
  });
  if (!validation.valid) {
    throw new Error(validation.errors.join(' '));
  }

  const client = requireClient();

  const { error: delErr } = await client
    .from('match_squad_members')
    .delete()
    .eq('match_id', params.matchId)
    .eq('team_id', params.teamId);

  if (delErr) throw new Error(delErr.message);

  const rows: Array<{
    match_id: string;
    team_id: string;
    player_id: string;
    squad_role: MatchSquadMemberRow['squad_role'];
    batting_order: number | null;
    is_captain: boolean;
    is_wicket_keeper: boolean;
  }> = [
    ...params.draft.playingXiIds.map((playerId, index) => ({
      match_id: params.matchId,
      team_id: params.teamId,
      player_id: playerId,
      squad_role: 'playing_xi' as const,
      batting_order: index + 1,
      is_captain: index === 0,
      is_wicket_keeper: false,
    })),
    ...params.draft.substituteIds.map((playerId) => ({
      match_id: params.matchId,
      team_id: params.teamId,
      player_id: playerId,
      squad_role: 'substitute' as const,
      batting_order: null,
      is_captain: false,
      is_wicket_keeper: false,
    })),
    ...params.draft.impactCandidateIds.map((playerId) => ({
      match_id: params.matchId,
      team_id: params.teamId,
      player_id: playerId,
      squad_role: 'impact_candidate' as const,
      batting_order: null,
      is_captain: false,
      is_wicket_keeper: false,
    })),
  ];

  if (rows.length === 0) return [];

  const { data, error } = await client
    .from('match_squad_members')
    .insert(rows)
    .select(SQUAD_SELECT);

  if (error) throw new Error(error.message);
  return (data ?? []) as MatchSquadMemberRow[];
}

export async function fetchMatchSubstitutions(
  matchId: string
): Promise<MatchSubstitutionRow[]> {
  const client = requireClient();
  const { data, error } = await client
    .from('match_substitutions')
    .select(SUBSTITUTION_SELECT)
    .eq('match_id', matchId)
    .order('created_at', { ascending: true });

  if (error) throw new Error(error.message);
  return (data ?? []) as MatchSubstitutionRow[];
}

export async function performImpactSubstitutionRpc(params: {
  matchId: string;
  inningsId: string | null;
  teamId: string;
  playerOutId: string;
  playerInId: string;
  reason?: string;
}): Promise<{
  status: string;
  substitution: MatchSubstitutionRow;
  usedSubs: number;
  maxSubs: number;
}> {
  const client = requireClient();
  const { data, error } = await client.rpc('perform_impact_substitution', {
    p_match_id: params.matchId,
    p_innings_id: params.inningsId,
    p_team_id: params.teamId,
    p_player_out_id: params.playerOutId,
    p_player_in_id: params.playerInId,
    p_reason: params.reason ?? 'Impact Player substitution',
  });

  if (error) throw new Error(error.message);
  const payload = data as {
    status: string;
    substitution: MatchSubstitutionRow;
    used_subs: number;
    max_subs: number;
  };
  return {
    status: payload.status,
    substitution: payload.substitution,
    usedSubs: payload.used_subs,
    maxSubs: payload.max_subs,
  };
}

export async function correctOrVoidImpactSubstitutionRpc(params: {
  substitutionId: string;
  reason?: string;
  newPlayerOutId?: string | null;
  newPlayerInId?: string | null;
}): Promise<{
  status: string;
  voided_substitution: MatchSubstitutionRow;
}> {
  const client = requireClient();
  const { data, error } = await client.rpc('correct_or_void_impact_substitution', {
    p_substitution_id: params.substitutionId,
    p_reason: params.reason ?? 'Accidental substitution reversed',
    p_new_player_out_id: params.newPlayerOutId ?? null,
    p_new_player_in_id: params.newPlayerInId ?? null,
  });

  if (error) throw new Error(error.message);
  return data as {
    status: string;
    voided_substitution: MatchSubstitutionRow;
  };
}
