import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { parseMatchRulesConfig } from '../lib/impactPlayer';
import {
  calculateInningsTotal,
  mapDbDeliveryToDomain,
  type DbDeliveryRow,
  type Delivery,
  type InningsTotals,
} from '../lib/scoring';
import { SAMPLE_MATCHES, SAMPLE_TEAMS, SAMPLE_TOURNAMENTS } from '../data/sampleMatches';
import type { MatchStatus, SampleMatch } from '../types/cricket';
import type {
  MatchRow,
  MatchSquadMemberRow,
  MatchSubstitutionRow,
  PlayerRow,
  TeamRow,
  TournamentRow,
} from '../types/database';
import type { InningsDbRow } from './scoringService';

export interface MatchResultDbRow {
  match_id: string;
  winner_team_id: string | null;
  result_summary: string;
  is_abandoned: boolean;
  finalized_at: string;
}

export interface PublicMatchCardModel {
  id: string;
  isSample: boolean;
  tournamentId: string | null;
  tournamentName: string;
  formatLabel: string;
  oversLimit: number;
  playersPerSide: number;
  venue: string;
  scheduledAt: string;
  status: MatchStatus;
  statusNote: string;
  teamA: {
    id: string;
    name: string;
    shortName: string;
    runs?: number;
    wickets?: number;
    overs?: string;
    isBatting?: boolean;
  };
  teamB: {
    id: string;
    name: string;
    shortName: string;
    runs?: number;
    wickets?: number;
    overs?: string;
    isBatting?: boolean;
  };
}

export interface PaginatedMatchesResponse {
  items: PublicMatchCardModel[];
  totalCount: number;
  page: number;
  pageSize: number;
  isSampleData: boolean;
}

export interface PublicMatchCenterData {
  match: MatchRow;
  innings: InningsDbRow[];
  deliveriesByInnings: Record<string, Delivery[]>;
  totalsByInnings: Record<string, InningsTotals>;
  players: PlayerRow[];
  squadMembers: MatchSquadMemberRow[];
  substitutions: MatchSubstitutionRow[];
  result: MatchResultDbRow | null;
}

export interface PlayerCareerStats {
  player: PlayerRow;
  team: TeamRow | null;
  matchesPlayed: number;
  inningsBatted: number;
  runsScored: number;
  ballsFaced: number;
  fours: number;
  sixes: number;
  highScore: number;
  strikeRate: number;
  wicketsTaken: number;
  ballsBowled: number;
  runsConceded: number;
  economy: number;
}

function mapSampleToCard(m: SampleMatch): PublicMatchCardModel {
  return {
    id: m.id,
    isSample: true,
    tournamentId: null,
    tournamentName: m.tournamentName,
    formatLabel: m.formatLabel,
    oversLimit: m.oversLimit,
    playersPerSide: m.playersPerSide,
    venue: m.venue,
    scheduledAt: m.scheduledAt,
    status: m.status,
    statusNote: m.statusNote,
    teamA: {
      id: m.teamA.id,
      name: m.teamA.name,
      shortName: m.teamA.shortName,
      runs: m.teamA.runs,
      wickets: m.teamA.wickets,
      overs: m.teamA.overs,
      isBatting: m.teamA.isBatting,
    },
    teamB: {
      id: m.teamB.id,
      name: m.teamB.name,
      shortName: m.teamB.shortName,
      runs: m.teamB.runs,
      wickets: m.teamB.wickets,
      overs: m.teamB.overs,
      isBatting: m.teamB.isBatting,
    },
  };
}

function mapDbStatus(status: MatchRow['status']): MatchStatus {
  if (status === 'live' || status === 'innings_break') return 'live';
  if (status === 'scheduled') return 'upcoming';
  return 'completed';
}

export async function fetchPublicMatchesDirectory(params: {
  filter?: 'all' | MatchStatus;
  search?: string;
  page?: number;
  pageSize?: number;
}): Promise<PaginatedMatchesResponse> {
  const filter = params.filter ?? 'all';
  const search = (params.search ?? '').trim().toLowerCase();
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.max(1, params.pageSize ?? 9);

  if (!isSupabaseConfigured || !supabase) {
    const filtered = SAMPLE_MATCHES.filter((m) => {
      if (filter !== 'all' && m.status !== filter) return false;
      if (!search) return true;
      return (
        m.tournamentName.toLowerCase().includes(search) ||
        m.teamA.name.toLowerCase().includes(search) ||
        m.teamB.name.toLowerCase().includes(search) ||
        m.venue.toLowerCase().includes(search)
      );
    }).map(mapSampleToCard);

    const start = (page - 1) * pageSize;
    return {
      items: filtered.slice(start, start + pageSize),
      totalCount: filtered.length,
      page,
      pageSize,
      isSampleData: true,
    };
  }

  let query = supabase
    .from('matches')
    .select(
      `
      id, tournament_id, title, format_label, match_format, overs_limit, players_per_side,
      team_a_id, team_b_id, venue, scheduled_at, status, toss_winner_team_id,
      toss_decision, rules_config, is_public, version,
      team_a:teams!matches_team_a_id_fkey(id, name, short_name, city, logo_url, primary_color, created_at),
      team_b:teams!matches_team_b_id_fkey(id, name, short_name, city, logo_url, primary_color, created_at),
      tournament:tournaments(id, name, slug, format_label, default_overs_limit, default_players_per_side, season_label, is_public)
    `,
      { count: 'exact' }
    )
    .eq('is_public', true)
    .order('scheduled_at', { ascending: false });

  if (filter === 'live') {
    query = query.in('status', ['live', 'innings_break']);
  } else if (filter === 'upcoming') {
    query = query.eq('status', 'scheduled');
  } else if (filter === 'completed') {
    query = query.in('status', ['completed', 'abandoned']);
  }

  if (search) {
    const escaped = search.replace(/[%_,]/g, '');
    if (escaped) {
      query = query.or(`title.ilike.%${escaped}%,venue.ilike.%${escaped}%`);
    }
  }

  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;
  const { data, count, error } = await query.range(from, to);

  if (error) throw new Error(error.message);

  const matches = (data ?? []) as unknown as MatchRow[];
  const matchIds = matches.map((m) => m.id);

  const inningsByMatch: Record<string, InningsDbRow[]> = {};
  const deliveriesByInnings: Record<string, Delivery[]> = {};
  const resultsByMatch: Record<string, MatchResultDbRow> = {};

  if (matchIds.length > 0) {
    const [{ data: inningsRows }, { data: deliveryRows }, { data: resultRows }] =
      await Promise.all([
        supabase
          .from('innings')
          .select(
            'id, match_id, innings_number, batting_team_id, bowling_team_id, target_runs, is_super_over, super_over_round, overs_limit_override, is_completed, completion_reason, version'
          )
          .in('match_id', matchIds)
          .order('innings_number', { ascending: true }),
        supabase
          .from('deliveries')
          .select(
            'id, match_id, innings_id, sequence_number, over_index, legal_ball_count, striker_id, non_striker_id, bowler_id, bat_runs, extras, extra_type, sub_extra_type, sub_extras, total_runs, is_legal_delivery, wicket_type, dismissed_player_id, dismissed_end, is_free_hit, is_voided, scorer_id, idempotency_key, recorded_at'
          )
          .in('match_id', matchIds)
          .eq('is_voided', false)
          .order('sequence_number', { ascending: true }),
        supabase
          .from('match_results')
          .select('match_id, winner_team_id, result_summary, is_abandoned, finalized_at')
          .in('match_id', matchIds),
      ]);

    for (const inn of (inningsRows ?? []) as InningsDbRow[]) {
      inningsByMatch[inn.match_id] = [...(inningsByMatch[inn.match_id] ?? []), inn];
    }
    for (const rawDel of (deliveryRows ?? []) as DbDeliveryRow[]) {
      const mapped = mapDbDeliveryToDomain(rawDel);
      deliveriesByInnings[mapped.inningsId] = [
        ...(deliveriesByInnings[mapped.inningsId] ?? []),
        mapped,
      ];
    }
    for (const res of (resultRows ?? []) as MatchResultDbRow[]) {
      resultsByMatch[res.match_id] = res;
    }
  }

  const cards: PublicMatchCardModel[] = matches.map((m) => {
    const inns = inningsByMatch[m.id] ?? [];
    const activeInn = inns.find((i) => !i.is_completed) ?? inns[inns.length - 1];
    const parsedRules = parseMatchRulesConfig(m.rules_config);

    const teamInningsSummary = (teamId: string) => {
      const teamInn =
        inns.find((i) => i.batting_team_id === teamId && !i.is_super_over) ??
        inns.find((i) => i.batting_team_id === teamId);
      if (!teamInn) return {};
      const totals = calculateInningsTotal(deliveriesByInnings[teamInn.id] ?? [], {
        oversLimit: teamInn.overs_limit_override ?? (teamInn.is_super_over ? 1 : m.overs_limit),
        playersPerSide: m.players_per_side,
        target: teamInn.target_runs ?? undefined,
        powerplayOvers: parsedRules.powerplayOvers,
        isSuperOver: Boolean(teamInn.is_super_over),
      });
      return {
        runs: totals.totalRuns,
        wickets: totals.wickets,
        overs: totals.oversDisplay,
        isBatting: activeInn?.id === teamInn.id && !teamInn.is_completed,
      };
    };

    const resultRow = resultsByMatch[m.id];
    const teamAStats = teamInningsSummary(m.team_a_id);
    const teamBStats = teamInningsSummary(m.team_b_id);

    let statusNote = m.venue;
    if (resultRow?.result_summary) {
      statusNote = resultRow.result_summary;
    } else if (m.status === 'scheduled') {
      statusNote = `Scheduled ${new Date(m.scheduled_at).toLocaleString()}`;
    } else if (activeInn && activeInn.target_runs) {
      const totals = calculateInningsTotal(deliveriesByInnings[activeInn.id] ?? [], {
        oversLimit: activeInn.overs_limit_override ?? (activeInn.is_super_over ? 1 : m.overs_limit),
        playersPerSide: m.players_per_side,
        target: activeInn.target_runs,
        powerplayOvers: parsedRules.powerplayOvers,
        isSuperOver: Boolean(activeInn.is_super_over),
      });
      if (totals.requiredRuns !== null && totals.remainingBalls !== null) {
        const battingName =
          activeInn.batting_team_id === m.team_a_id
            ? m.team_a?.name ?? 'Batting team'
            : m.team_b?.name ?? 'Batting team';
        statusNote = `${battingName} need ${totals.requiredRuns} runs from ${totals.remainingBalls} balls`;
      }
    }

    return {
      id: m.id,
      isSample: false,
      tournamentId: m.tournament_id,
      tournamentName: m.tournament?.name ?? 'Community Match',
      formatLabel: `${m.format_label} · ${m.overs_limit} Overs`,
      oversLimit: m.overs_limit,
      playersPerSide: m.players_per_side,
      venue: m.venue,
      scheduledAt: m.scheduled_at,
      status: mapDbStatus(m.status),
      statusNote,
      teamA: {
        id: m.team_a_id,
        name: m.team_a?.name ?? 'Team A',
        shortName: m.team_a?.short_name ?? 'TMA',
        ...teamAStats,
      },
      teamB: {
        id: m.team_b_id,
        name: m.team_b?.name ?? 'Team B',
        shortName: m.team_b?.short_name ?? 'TMB',
        ...teamBStats,
      },
    };
  });

  return {
    items: cards,
    totalCount: count ?? cards.length,
    page,
    pageSize,
    isSampleData: false,
  };
}

export async function fetchPublicMatchCenter(
  matchId: string
): Promise<PublicMatchCenterData | null> {
  if (!isSupabaseConfigured || !supabase) return null;

  const { data: matchRow, error: matchErr } = await supabase
    .from('matches')
    .select(`
      id, tournament_id, owner_id, title, format_label, match_format, overs_limit, players_per_side,
      team_a_id, team_b_id, venue, scheduled_at, status, toss_winner_team_id,
      toss_decision, rules_config, is_public, version,
      team_a:teams!matches_team_a_id_fkey(id, name, short_name, city, logo_url, primary_color, description, created_at),
      team_b:teams!matches_team_b_id_fkey(id, name, short_name, city, logo_url, primary_color, description, created_at),
      tournament:tournaments(id, name, slug, format_label, default_overs_limit, default_players_per_side, season_label, is_public)
    `)
    .eq('id', matchId)
    .maybeSingle();

  if (matchErr) throw new Error(matchErr.message);
  if (!matchRow) return null;

  const match = matchRow as unknown as MatchRow;
  const parsedRules = parseMatchRulesConfig(match.rules_config);

  const [
    { data: inningsData },
    { data: deliveryData },
    { data: playerData },
    { data: resultData },
    { data: squadData },
    { data: subData },
  ] = await Promise.all([
    supabase
      .from('innings')
      .select(
        'id, match_id, innings_number, batting_team_id, bowling_team_id, target_runs, is_super_over, super_over_round, overs_limit_override, is_completed, completion_reason, version'
      )
      .eq('match_id', match.id)
      .order('innings_number', { ascending: true }),
    supabase
      .from('deliveries')
      .select(
        'id, match_id, innings_id, sequence_number, over_index, legal_ball_count, striker_id, non_striker_id, bowler_id, bat_runs, extras, extra_type, sub_extra_type, sub_extras, total_runs, is_legal_delivery, wicket_type, dismissed_player_id, dismissed_end, is_free_hit, is_voided, scorer_id, idempotency_key, recorded_at'
      )
      .eq('match_id', match.id)
      .eq('is_voided', false)
      .order('sequence_number', { ascending: true }),
    supabase
      .from('players')
      .select(
        'id, team_id, full_name, playing_role, batting_style, bowling_style, jersey_number, photo_url, linked_profile_id, is_active'
      )
      .in('team_id', [match.team_a_id, match.team_b_id])
      .order('full_name', { ascending: true }),
    supabase
      .from('match_results')
      .select('match_id, winner_team_id, result_summary, is_abandoned, finalized_at')
      .eq('match_id', match.id)
      .maybeSingle(),
    supabase
      .from('match_squad_members')
      .select(
        'id, match_id, team_id, player_id, squad_role, batting_order, is_captain, is_wicket_keeper, created_at'
      )
      .eq('match_id', match.id),
    supabase
      .from('match_substitutions')
      .select(
        'id, match_id, innings_id, team_id, player_out_id, player_in_id, substitution_type, over_index, legal_ball_count, reason, actor_id, is_voided, voided_at, voided_by, void_reason, replaces_substitution_id, created_at'
      )
      .eq('match_id', match.id)
      .order('created_at', { ascending: true }),
  ]);

  const innings = (inningsData ?? []) as InningsDbRow[];
  const deliveriesByInnings: Record<string, Delivery[]> = {};
  const totalsByInnings: Record<string, InningsTotals> = {};

  for (const inn of innings) {
    deliveriesByInnings[inn.id] = [];
  }
  for (const raw of (deliveryData ?? []) as DbDeliveryRow[]) {
    const d = mapDbDeliveryToDomain(raw);
    deliveriesByInnings[d.inningsId] = [...(deliveriesByInnings[d.inningsId] ?? []), d];
  }
  for (const inn of innings) {
    totalsByInnings[inn.id] = calculateInningsTotal(deliveriesByInnings[inn.id] ?? [], {
      oversLimit: inn.overs_limit_override ?? (inn.is_super_over ? 1 : match.overs_limit),
      playersPerSide: match.players_per_side,
      target: inn.target_runs ?? undefined,
      powerplayOvers: parsedRules.powerplayOvers,
      isSuperOver: Boolean(inn.is_super_over),
      isTestMatch: match.match_format === 'Test',
    });
  }

  return {
    match,
    innings,
    deliveriesByInnings,
    totalsByInnings,
    players: (playerData ?? []) as PlayerRow[],
    squadMembers: (squadData ?? []) as MatchSquadMemberRow[],
    substitutions: (subData ?? []) as MatchSubstitutionRow[],
    result: (resultData as MatchResultDbRow | null) ?? null,
  };
}

export async function fetchPublicTournamentsDirectory(): Promise<{
  tournaments: TournamentRow[];
  isSampleData: boolean;
}> {
  if (!isSupabaseConfigured || !supabase) {
    return {
      tournaments: SAMPLE_TOURNAMENTS.map((t) => ({
        id: t.id,
        name: t.name,
        slug: t.id,
        format_label: t.format,
        default_overs_limit: 10,
        default_players_per_side: 11,
        season_label: t.stage,
        is_public: true,
      })),
      isSampleData: true,
    };
  }

  const { data, error } = await supabase
    .from('tournaments')
    .select(
      'id, name, slug, format_label, default_overs_limit, default_players_per_side, season_label, is_public'
    )
    .eq('is_public', true)
    .order('created_at', { ascending: false });

  if (error) throw new Error(error.message);
  return {
    tournaments: (data ?? []) as TournamentRow[],
    isSampleData: false,
  };
}

export async function fetchPublicTournamentDetail(tournamentId: string): Promise<{
  tournament: TournamentRow | null;
  matches: MatchRow[];
  resultsByMatchId: Record<string, MatchResultDbRow>;
  isSampleData: boolean;
}> {
  if (!isSupabaseConfigured || !supabase) {
    const sampleT = SAMPLE_TOURNAMENTS.find((t) => t.id === tournamentId);
    if (!sampleT) {
      return { tournament: null, matches: [], resultsByMatchId: {}, isSampleData: true };
    }
    return {
      tournament: {
        id: sampleT.id,
        name: sampleT.name,
        slug: sampleT.id,
        format_label: sampleT.format,
        default_overs_limit: 10,
        default_players_per_side: 11,
        season_label: sampleT.stage,
        is_public: true,
      },
      matches: [],
      resultsByMatchId: {},
      isSampleData: true,
    };
  }

  const { data: tourney, error: tErr } = await supabase
    .from('tournaments')
    .select(
      'id, name, slug, format_label, default_overs_limit, default_players_per_side, season_label, is_public'
    )
    .eq('id', tournamentId)
    .maybeSingle();

  if (tErr) throw new Error(tErr.message);
  if (!tourney) {
    return { tournament: null, matches: [], resultsByMatchId: {}, isSampleData: false };
  }

  const { data: matchRows, error: mErr } = await supabase
    .from('matches')
    .select(`
      id, tournament_id, title, format_label, overs_limit, players_per_side,
      team_a_id, team_b_id, venue, scheduled_at, status, toss_winner_team_id,
      toss_decision, is_public, version,
      team_a:teams!matches_team_a_id_fkey(id, name, short_name, city, logo_url, primary_color, created_at),
      team_b:teams!matches_team_b_id_fkey(id, name, short_name, city, logo_url, primary_color, created_at)
    `)
    .eq('tournament_id', tournamentId)
    .eq('is_public', true)
    .order('scheduled_at', { ascending: false });

  if (mErr) throw new Error(mErr.message);
  const matches = (matchRows ?? []) as unknown as MatchRow[];

  const resultsByMatchId: Record<string, MatchResultDbRow> = {};
  if (matches.length > 0) {
    const { data: resultRows } = await supabase
      .from('match_results')
      .select('match_id, winner_team_id, result_summary, is_abandoned, finalized_at')
      .in(
        'match_id',
        matches.map((m) => m.id)
      );
    for (const row of (resultRows ?? []) as MatchResultDbRow[]) {
      resultsByMatchId[row.match_id] = row;
    }
  }

  return {
    tournament: tourney as TournamentRow,
    matches,
    resultsByMatchId,
    isSampleData: false,
  };
}

export async function fetchPublicTeamsDirectory(): Promise<{
  teams: TeamRow[];
  isSampleData: boolean;
}> {
  if (!isSupabaseConfigured || !supabase) {
    return {
      teams: SAMPLE_TEAMS.map((t) => ({
        id: t.id,
        name: t.name,
        short_name: t.shortName,
        city: t.city,
        logo_url: null,
        primary_color: '#15803D',
        created_at: '',
      })),
      isSampleData: true,
    };
  }

  const { data, error } = await supabase
    .from('teams')
    .select('id, name, short_name, city, logo_url, primary_color, created_at')
    .order('name', { ascending: true });

  if (error) throw new Error(error.message);
  return { teams: (data ?? []) as TeamRow[], isSampleData: false };
}

export async function fetchPublicTeamDetail(teamId: string): Promise<{
  team: TeamRow | null;
  roster: PlayerRow[];
  matches: MatchRow[];
  isSampleData: boolean;
}> {
  if (!isSupabaseConfigured || !supabase) {
    const sample = SAMPLE_TEAMS.find((t) => t.id === teamId);
    if (!sample) return { team: null, roster: [], matches: [], isSampleData: true };
    const samplePlayers = getSamplePlayersForTeam(teamId);
    return {
      team: {
        id: sample.id,
        name: sample.name,
        short_name: sample.shortName,
        city: sample.city,
        logo_url: null,
        primary_color: '#15803D',
        created_at: '',
      },
      roster: samplePlayers,
      matches: [],
      isSampleData: true,
    };
  }

  const [{ data: teamRow, error: teamErr }, { data: rosterRows }, { data: matchRows }] =
    await Promise.all([
      supabase
        .from('teams')
        .select('id, name, short_name, city, logo_url, primary_color, description, created_at')
        .eq('id', teamId)
        .maybeSingle(),
      supabase
        .from('players')
        .select(
          'id, team_id, full_name, playing_role, batting_style, bowling_style, jersey_number, photo_url, linked_profile_id, is_active'
        )
        .eq('team_id', teamId)
        .eq('is_active', true)
        .order('full_name', { ascending: true }),
      supabase
        .from('matches')
        .select(`
          id, tournament_id, title, format_label, overs_limit, players_per_side,
          team_a_id, team_b_id, venue, scheduled_at, status, toss_winner_team_id,
          toss_decision, is_public, version,
          team_a:teams!matches_team_a_id_fkey(id, name, short_name, city, logo_url, primary_color, created_at),
          team_b:teams!matches_team_b_id_fkey(id, name, short_name, city, logo_url, primary_color, created_at)
        `)
        .or(`team_a_id.eq.${teamId},team_b_id.eq.${teamId}`)
        .eq('is_public', true)
        .order('scheduled_at', { ascending: false })
        .limit(15),
    ]);

  if (teamErr) throw new Error(teamErr.message);

  return {
    team: (teamRow as TeamRow | null) ?? null,
    roster: (rosterRows ?? []) as PlayerRow[],
    matches: (matchRows ?? []) as unknown as MatchRow[],
    isSampleData: false,
  };
}

function getSamplePlayersDirectory(): (PlayerRow & { teamName: string })[] {
  const m = SAMPLE_MATCHES[0];
  const batters = m.batters.map((b, idx) => ({
    id: b.id,
    team_id: 'team-gomti',
    teamName: 'Gomti Strikers',
    full_name: b.name,
    batting_style: idx % 2 === 0 ? 'Right-hand bat' : 'Left-hand bat',
    bowling_style: idx === 0 ? 'Right-arm medium' : null,
    jersey_number: idx + 7,
    is_active: true,
  }));
  const bowlers = m.bowlers.map((bw, idx) => ({
    id: bw.id,
    team_id: 'team-meghna',
    teamName: 'Meghna Royals XI',
    full_name: bw.name,
    batting_style: 'Right-hand bat',
    bowling_style: idx % 2 === 0 ? 'Right-arm fast' : 'Slow left-arm orthodox',
    jersey_number: idx + 18,
    is_active: true,
  }));
  return [...batters, ...bowlers];
}

function getSamplePlayersForTeam(teamId: string): PlayerRow[] {
  return getSamplePlayersDirectory()
    .filter((p) => p.team_id === teamId)
    .map(({ teamName: _ignored, ...rest }) => rest);
}

export async function fetchPublicPlayersDirectory(search = ''): Promise<{
  players: (PlayerRow & { teamName: string })[];
  isSampleData: boolean;
}> {
  const q = search.trim().toLowerCase();
  if (!isSupabaseConfigured || !supabase) {
    const all = getSamplePlayersDirectory();
    return {
      players: q
        ? all.filter(
            (p) =>
              p.full_name.toLowerCase().includes(q) || p.teamName.toLowerCase().includes(q)
          )
        : all,
      isSampleData: true,
    };
  }

  let query = supabase
    .from('players')
    .select(
      'id, team_id, full_name, playing_role, batting_style, bowling_style, jersey_number, photo_url, linked_profile_id, is_active, team:teams(name)'
    )
    .eq('is_active', true)
    .order('full_name', { ascending: true })
    .limit(60);

  if (q) {
    const escaped = q.replace(/[%_,]/g, '');
    if (escaped) {
      query = query.ilike('full_name', `%${escaped}%`);
    }
  }

  const { data, error } = await query;
  if (error) throw new Error(error.message);

  const rows = ((data ?? []) as unknown as Array<
    PlayerRow & { team?: { name: string } | null }
  >).map((r) => ({
    id: r.id,
    team_id: r.team_id,
    full_name: r.full_name,
    playing_role: r.playing_role,
    batting_style: r.batting_style,
    bowling_style: r.bowling_style,
    jersey_number: r.jersey_number,
    photo_url: r.photo_url,
    linked_profile_id: r.linked_profile_id,
    is_active: r.is_active,
    teamName: r.team?.name ?? 'Free Agent',
  }));

  return { players: rows, isSampleData: false };
}

export async function fetchPublicPlayerProfile(playerId: string): Promise<{
  stats: PlayerCareerStats | null;
  isSampleData: boolean;
}> {
  if (!isSupabaseConfigured || !supabase) {
    const sample = getSamplePlayersDirectory().find((p) => p.id === playerId);
    if (!sample) return { stats: null, isSampleData: true };
    const batMatch = SAMPLE_MATCHES[0].batters.find((b) => b.id === playerId);
    const bowlMatch = SAMPLE_MATCHES[0].bowlers.find((bw) => bw.id === playerId);
    return {
      stats: {
        player: sample,
        team: {
          id: sample.team_id ?? 'team',
          name: sample.teamName,
          short_name: sample.teamName.slice(0, 3).toUpperCase(),
          city: 'Cumilla',
          logo_url: null,
          primary_color: '#15803D',
          created_at: '',
        },
        matchesPlayed: 1,
        inningsBatted: batMatch ? 1 : 0,
        runsScored: batMatch?.runs ?? 0,
        ballsFaced: batMatch?.balls ?? 0,
        fours: batMatch?.fours ?? 0,
        sixes: batMatch?.sixes ?? 0,
        highScore: batMatch?.runs ?? 0,
        strikeRate: batMatch?.strikeRate ?? 0,
        wicketsTaken: bowlMatch?.wickets ?? 0,
        ballsBowled: bowlMatch ? Number(bowlMatch.overs.split('.')[0]) * 6 + Number(bowlMatch.overs.split('.')[1] ?? 0) : 0,
        runsConceded: bowlMatch?.runs ?? 0,
        economy: bowlMatch?.economy ?? 0,
      },
      isSampleData: true,
    };
  }

  const { data: playerRow, error: pErr } = await supabase
    .from('players')
    .select(
      'id, team_id, full_name, playing_role, batting_style, bowling_style, jersey_number, photo_url, linked_profile_id, is_active, team:teams(id, name, short_name, city, logo_url, primary_color, description, created_at)'
    )
    .eq('id', playerId)
    .maybeSingle();

  if (pErr) throw new Error(pErr.message);
  if (!playerRow) return { stats: null, isSampleData: false };

  const typed = playerRow as unknown as PlayerRow & { team?: TeamRow | null };

  const { data: delRows, error: dErr } = await supabase
    .from('deliveries')
    .select(
      'id, match_id, innings_id, sequence_number, over_index, legal_ball_count, striker_id, non_striker_id, bowler_id, bat_runs, extras, extra_type, sub_extra_type, sub_extras, total_runs, is_legal_delivery, wicket_type, dismissed_player_id, dismissed_end, is_free_hit, is_voided, scorer_id, idempotency_key, recorded_at'
    )
    .eq('is_voided', false)
    .or(`striker_id.eq.${playerId},non_striker_id.eq.${playerId},bowler_id.eq.${playerId},dismissed_player_id.eq.${playerId}`)
    .order('sequence_number', { ascending: true });

  if (dErr) throw new Error(dErr.message);

  const deliveries = ((delRows ?? []) as DbDeliveryRow[]).map(mapDbDeliveryToDomain);
  const byInnings = new Map<string, Delivery[]>();
  const matchSet = new Set<string>();
  for (const d of deliveries) {
    matchSet.add(d.matchId);
    byInnings.set(d.inningsId, [...(byInnings.get(d.inningsId) ?? []), d]);
  }

  let inningsBatted = 0;
  let runsScored = 0;
  let ballsFaced = 0;
  let fours = 0;
  let sixes = 0;
  let highScore = 0;
  let wicketsTaken = 0;
  let ballsBowled = 0;
  let runsConceded = 0;

  for (const innDeliveries of byInnings.values()) {
    const totals = calculateInningsTotal(innDeliveries);
    const bat = totals.batters[playerId];
    if (bat && (bat.balls > 0 || bat.isOut || bat.runs > 0)) {
      inningsBatted += 1;
      runsScored += bat.runs;
      ballsFaced += bat.balls;
      fours += bat.fours;
      sixes += bat.sixes;
      if (bat.runs > highScore) highScore = bat.runs;
    }
    const bowl = totals.bowlers[playerId];
    if (bowl) {
      wicketsTaken += bowl.wickets;
      ballsBowled += bowl.legalBalls;
      runsConceded += bowl.runsConceded;
    }
  }

  return {
    stats: {
      player: typed,
      team: typed.team ?? null,
      matchesPlayed: matchSet.size,
      inningsBatted,
      runsScored,
      ballsFaced,
      fours,
      sixes,
      highScore,
      strikeRate: ballsFaced > 0 ? Number(((runsScored / ballsFaced) * 100).toFixed(2)) : 0,
      wicketsTaken,
      ballsBowled,
      runsConceded,
      economy: ballsBowled > 0 ? Number(((runsConceded * 6) / ballsBowled).toFixed(2)) : 0,
    },
    isSampleData: false,
  };
}

export async function searchPublicDirectory(query: string): Promise<{
  matches: PublicMatchCardModel[];
  teams: TeamRow[];
  players: (PlayerRow & { teamName: string })[];
  tournaments: TournamentRow[];
  isSampleData: boolean;
}> {
  const q = query.trim().toLowerCase();
  const [matchesRes, teamsRes, playersRes, tourneysRes] = await Promise.all([
    fetchPublicMatchesDirectory({ filter: 'all', search: q, page: 1, pageSize: 12 }),
    fetchPublicTeamsDirectory(),
    fetchPublicPlayersDirectory(q),
    fetchPublicTournamentsDirectory(),
  ]);

  return {
    matches: matchesRes.items,
    teams: q
      ? teamsRes.teams.filter(
          (t) =>
            t.name.toLowerCase().includes(q) ||
            t.short_name.toLowerCase().includes(q) ||
            t.city.toLowerCase().includes(q)
        )
      : teamsRes.teams,
    players: playersRes.players,
    tournaments: q
      ? tourneysRes.tournaments.filter((tr) => tr.name.toLowerCase().includes(q))
      : tourneysRes.tournaments,
    isSampleData: matchesRes.isSampleData,
  };
}
