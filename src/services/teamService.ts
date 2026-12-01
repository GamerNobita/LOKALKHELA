import { supabase } from '../lib/supabase';
import {
  detectDuplicatePlayers,
  PlayerInputSchema,
  TeamInputSchema,
  type PlayerInput,
  type TeamInput,
} from '../lib/teamValidation';
import type { PlayerRow, TeamRow } from '../types/database';

function requireClient() {
  if (!supabase) {
    throw new Error('Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.');
  }
  return supabase;
}

const TEAM_SELECT =
  'id, name, short_name, city, logo_url, primary_color, description, created_by, created_at';

const PLAYER_SELECT =
  'id, team_id, full_name, playing_role, batting_style, bowling_style, jersey_number, photo_url, linked_profile_id, created_by, is_active';

export interface TeamWithRoster extends TeamRow {
  players: PlayerRow[];
}

export async function fetchTeamsWithPlayers(): Promise<TeamWithRoster[]> {
  const client = requireClient();
  const [teamsRes, playersRes] = await Promise.all([
    client.from('teams').select(TEAM_SELECT).order('name', { ascending: true }),
    client
      .from('players')
      .select(PLAYER_SELECT)
      .eq('is_active', true)
      .order('full_name', { ascending: true }),
  ]);

  if (teamsRes.error) throw new Error(teamsRes.error.message);
  if (playersRes.error) throw new Error(playersRes.error.message);

  const teams = (teamsRes.data ?? []) as TeamRow[];
  const players = (playersRes.data ?? []) as PlayerRow[];
  const byTeam = new Map<string, PlayerRow[]>();

  for (const p of players) {
    if (!p.team_id) continue;
    byTeam.set(p.team_id, [...(byTeam.get(p.team_id) ?? []), p]);
  }

  return teams.map((t) => ({
    ...t,
    players: byTeam.get(t.id) ?? [],
  }));
}

export async function fetchTeamRoster(teamId: string): Promise<PlayerRow[]> {
  const client = requireClient();
  const { data, error } = await client
    .from('players')
    .select(PLAYER_SELECT)
    .eq('team_id', teamId)
    .eq('is_active', true)
    .order('full_name', { ascending: true });

  if (error) throw new Error(error.message);
  return (data ?? []) as PlayerRow[];
}

export async function createTeamRich(input: TeamInput): Promise<TeamRow> {
  const parsed = TeamInputSchema.parse(input);
  const client = requireClient();

  const { data, error } = await client
    .from('teams')
    .insert({
      name: parsed.name,
      short_name: parsed.short_name,
      city: parsed.city,
      logo_url: parsed.logo_url ?? null,
      primary_color: parsed.primary_color,
      description: parsed.description,
    })
    .select(TEAM_SELECT)
    .single();

  if (error) throw new Error(error.message);
  return data as TeamRow;
}

export async function updateTeamRich(
  teamId: string,
  updates: Partial<TeamInput>
): Promise<TeamRow> {
  const client = requireClient();
  const currentRes = await client.from('teams').select(TEAM_SELECT).eq('id', teamId).single();
  if (currentRes.error) throw new Error(currentRes.error.message);
  const current = currentRes.data as TeamRow;

  const parsed = TeamInputSchema.parse({
    name: updates.name ?? current.name,
    short_name: updates.short_name ?? current.short_name,
    city: updates.city ?? current.city,
    logo_url: updates.logo_url !== undefined ? updates.logo_url : current.logo_url,
    primary_color: updates.primary_color ?? current.primary_color,
    description: updates.description ?? current.description ?? '',
  });

  const { data, error } = await client
    .from('teams')
    .update({
      name: parsed.name,
      short_name: parsed.short_name,
      city: parsed.city,
      logo_url: parsed.logo_url ?? null,
      primary_color: parsed.primary_color,
      description: parsed.description,
    })
    .eq('id', teamId)
    .select(TEAM_SELECT)
    .single();

  if (error) throw new Error(error.message);
  return data as TeamRow;
}

export async function deleteTeam(teamId: string): Promise<void> {
  const client = requireClient();
  const { error } = await client.from('teams').delete().eq('id', teamId);
  if (error) throw new Error(error.message);
}

/**
 * Adds a standalone cricket player profile to a team roster.
 * Never creates or requires an auth account / profile ID.
 */
export async function createStandalonePlayer(
  input: PlayerInput,
  existingRoster?: readonly PlayerRow[]
): Promise<PlayerRow> {
  const parsed = PlayerInputSchema.parse({
    ...input,
    linked_profile_id: null,
  });

  if (parsed.team_id) {
    const roster = existingRoster ?? (await fetchTeamRoster(parsed.team_id));
    const dup = detectDuplicatePlayers(roster, parsed.full_name, parsed.jersey_number);
    if (dup.hasDuplicateName || dup.hasDuplicateJersey) {
      throw new Error(dup.message ?? 'Duplicate player detected in this team.');
    }
  }

  const client = requireClient();
  const { data, error } = await client
    .from('players')
    .insert({
      team_id: parsed.team_id,
      full_name: parsed.full_name,
      playing_role: parsed.playing_role,
      batting_style: parsed.batting_style ?? null,
      bowling_style: parsed.bowling_style ?? null,
      jersey_number: parsed.jersey_number ?? null,
      photo_url: parsed.photo_url ?? null,
      linked_profile_id: null,
      is_active: true,
    })
    .select(PLAYER_SELECT)
    .single();

  if (error) throw new Error(error.message);
  return data as PlayerRow;
}

export async function updateStandalonePlayer(
  playerId: string,
  updates: Partial<PlayerInput>,
  existingRoster?: readonly PlayerRow[]
): Promise<PlayerRow> {
  const client = requireClient();
  const currentRes = await client.from('players').select(PLAYER_SELECT).eq('id', playerId).single();
  if (currentRes.error) throw new Error(currentRes.error.message);
  const current = currentRes.data as PlayerRow;

  const parsed = PlayerInputSchema.parse({
    team_id: updates.team_id !== undefined ? updates.team_id : current.team_id,
    full_name: updates.full_name ?? current.full_name,
    playing_role: updates.playing_role ?? current.playing_role ?? 'all_rounder',
    batting_style:
      updates.batting_style !== undefined ? updates.batting_style : current.batting_style,
    bowling_style:
      updates.bowling_style !== undefined ? updates.bowling_style : current.bowling_style,
    jersey_number:
      updates.jersey_number !== undefined ? updates.jersey_number : current.jersey_number,
    photo_url: updates.photo_url !== undefined ? updates.photo_url : current.photo_url,
    linked_profile_id: current.linked_profile_id ?? null,
  });

  if (parsed.team_id) {
    const roster = existingRoster ?? (await fetchTeamRoster(parsed.team_id));
    const dup = detectDuplicatePlayers(roster, parsed.full_name, parsed.jersey_number, playerId);
    if (dup.hasDuplicateName || dup.hasDuplicateJersey) {
      throw new Error(dup.message ?? 'Duplicate player detected in this team.');
    }
  }

  const { data, error } = await client
    .from('players')
    .update({
      team_id: parsed.team_id,
      full_name: parsed.full_name,
      playing_role: parsed.playing_role,
      batting_style: parsed.batting_style ?? null,
      bowling_style: parsed.bowling_style ?? null,
      jersey_number: parsed.jersey_number ?? null,
      photo_url: parsed.photo_url ?? null,
    })
    .eq('id', playerId)
    .select(PLAYER_SELECT)
    .single();

  if (error) throw new Error(error.message);
  return data as PlayerRow;
}

export async function removePlayerFromTeam(playerId: string): Promise<void> {
  const client = requireClient();
  const { error } = await client
    .from('players')
    .update({ team_id: null, is_active: false })
    .eq('id', playerId);

  if (error) throw new Error(error.message);
}

export async function transferPlayerToTeam(
  playerId: string,
  targetTeamId: string
): Promise<void> {
  const client = requireClient();
  const { error } = await client.rpc('transfer_player_between_teams', {
    p_player_id: playerId,
    p_target_team_id: targetTeamId,
  });

  if (error) throw new Error(error.message);
}
