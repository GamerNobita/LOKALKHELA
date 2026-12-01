import { supabase } from '../lib/supabase';
import {
  mapDbDeliveryToDomain,
  validateDelivery,
  type DbDeliveryRow,
  type Delivery,
  type DismissedEnd,
  type ExtraType,
  type SubExtraType,
  type WicketType,
} from '../lib/scoring';
import type { PlayerRow } from '../types/database';

export interface InningsDbRow {
  id: string;
  match_id: string;
  innings_number: number;
  batting_team_id: string;
  bowling_team_id: string;
  target_runs: number | null;
  is_super_over?: boolean;
  super_over_round?: number | null;
  overs_limit_override?: number | null;
  is_completed: boolean;
  completion_reason: string | null;
  version: number;
}

export interface ScoreEventDbRow {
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

const INNINGS_SELECT =
  'id, match_id, innings_number, batting_team_id, bowling_team_id, target_runs, is_super_over, super_over_round, overs_limit_override, is_completed, completion_reason, version';

const DELIVERY_SELECT =
  'id, match_id, innings_id, sequence_number, over_index, legal_ball_count, striker_id, non_striker_id, bowler_id, bat_runs, extras, extra_type, sub_extra_type, sub_extras, total_runs, is_legal_delivery, wicket_type, dismissed_player_id, dismissed_end, is_free_hit, is_voided, scorer_id, idempotency_key, recorded_at';

function requireClient() {
  if (!supabase) {
    throw new Error('Supabase is not configured.');
  }
  return supabase;
}

export async function fetchMatchPlayers(teamAId: string, teamBId: string): Promise<PlayerRow[]> {
  const client = requireClient();
  const { data, error } = await client
    .from('players')
    .select(
      'id, team_id, full_name, playing_role, batting_style, bowling_style, jersey_number, photo_url, linked_profile_id, created_by, is_active'
    )
    .in('team_id', [teamAId, teamBId])
    .eq('is_active', true)
    .order('full_name', { ascending: true });
  if (error) throw error;
  return (data ?? []) as PlayerRow[];
}

export async function fetchInningsForMatch(matchId: string): Promise<InningsDbRow[]> {
  const client = requireClient();
  const { data, error } = await client
    .from('innings')
    .select(INNINGS_SELECT)
    .eq('match_id', matchId)
    .order('innings_number', { ascending: true });
  if (error) throw error;
  return (data ?? []) as InningsDbRow[];
}

export async function createInningsForMatch(params: {
  matchId: string;
  inningsNumber: number;
  battingTeamId: string;
  bowlingTeamId: string;
  targetRuns?: number | null;
  isSuperOver?: boolean;
  superOverRound?: number | null;
  oversLimitOverride?: number | null;
}): Promise<InningsDbRow> {
  const client = requireClient();
  const { data, error } = await client
    .from('innings')
    .insert({
      match_id: params.matchId,
      innings_number: params.inningsNumber,
      batting_team_id: params.battingTeamId,
      bowling_team_id: params.bowlingTeamId,
      target_runs: params.targetRuns ?? null,
      is_super_over: params.isSuperOver ?? false,
      super_over_round: params.superOverRound ?? null,
      overs_limit_override: params.oversLimitOverride ?? null,
    })
    .select(INNINGS_SELECT)
    .single();
  if (error) throw error;
  return data as InningsDbRow;
}

export async function fetchDeliveriesForInnings(inningsId: string): Promise<Delivery[]> {
  const client = requireClient();
  const { data, error } = await client
    .from('deliveries')
    .select(DELIVERY_SELECT)
    .eq('innings_id', inningsId)
    .order('sequence_number', { ascending: true });
  if (error) throw error;
  return ((data ?? []) as DbDeliveryRow[]).map(mapDbDeliveryToDomain);
}

export async function fetchScoreEventsForMatch(matchId: string): Promise<ScoreEventDbRow[]> {
  const client = requireClient();
  const { data, error } = await client
    .from('score_events')
    .select('id, match_id, innings_id, delivery_id, event_type, reason, actor_id, created_at')
    .eq('match_id', matchId)
    .order('created_at', { ascending: false })
    .limit(40);
  if (error) throw error;
  return (data ?? []) as ScoreEventDbRow[];
}

export async function commitDeliveryRpc(
  delivery: Delivery,
  expectedVersion: number
): Promise<{
  status: 'committed' | 'duplicate_ignored';
  newVersion?: number;
  delivery: Delivery;
}> {
  const check = validateDelivery(delivery);
  if (!check.valid) {
    throw new Error(check.errors.join(' '));
  }

  const client = requireClient();
  const { data, error } = await client.rpc('commit_delivery', {
    p_match_id: delivery.matchId,
    p_innings_id: delivery.inningsId,
    p_expected_version: expectedVersion,
    p_over_index: delivery.overIndex,
    p_legal_ball_count: delivery.legalBallCount,
    p_striker_id: delivery.strikerId,
    p_non_striker_id: delivery.nonStrikerId,
    p_bowler_id: delivery.bowlerId,
    p_bat_runs: delivery.batRuns,
    p_extras: delivery.extras,
    p_extra_type: delivery.extraType,
    p_is_legal_delivery: delivery.isLegalDelivery,
    p_wicket_type: delivery.wicketType,
    p_dismissed_player_id: delivery.dismissedPlayerId,
    p_is_free_hit: delivery.isFreeHit ?? false,
    p_idempotency_key: delivery.idempotencyKey,
    p_dismissed_end: delivery.dismissedEnd ?? null,
    p_sub_extra_type: delivery.subExtraType ?? 'none',
    p_sub_extras: delivery.subExtras ?? 0,
  });

  if (error) {
    throw new Error(error.message);
  }

  const payload = data as {
    status: 'committed' | 'duplicate_ignored';
    new_version?: number;
    delivery: DbDeliveryRow;
  };

  return {
    status: payload.status,
    newVersion: payload.new_version,
    delivery: mapDbDeliveryToDomain(payload.delivery),
  };
}

export async function voidDeliveryRpc(
  deliveryId: string,
  expectedVersion: number,
  reason = 'Undo last delivery'
): Promise<{ status: string; newVersion?: number }> {
  const client = requireClient();
  const { data, error } = await client.rpc('void_delivery', {
    p_delivery_id: deliveryId,
    p_expected_version: expectedVersion,
    p_reason: reason,
  });
  if (error) throw new Error(error.message);
  const payload = data as { status: string; new_version?: number };
  return { status: payload.status, newVersion: payload.new_version };
}

export async function correctDeliveryRpc(params: {
  oldDeliveryId: string;
  expectedVersion: number;
  batRuns: number;
  extras: number;
  extraType: ExtraType;
  isLegalDelivery: boolean;
  wicketType: WicketType;
  dismissedPlayerId: string | null;
  dismissedEnd?: DismissedEnd | null;
  subExtraType?: SubExtraType;
  subExtras?: number;
  reason: string;
  idempotencyKey: string;
}): Promise<{ status: string; newVersion?: number; delivery: Delivery }> {
  const client = requireClient();
  const { data, error } = await client.rpc('correct_delivery', {
    p_old_delivery_id: params.oldDeliveryId,
    p_expected_version: params.expectedVersion,
    p_bat_runs: params.batRuns,
    p_extras: params.extras,
    p_extra_type: params.extraType,
    p_is_legal_delivery: params.isLegalDelivery,
    p_wicket_type: params.wicketType,
    p_dismissed_player_id: params.dismissedPlayerId,
    p_reason: params.reason,
    p_idempotency_key: params.idempotencyKey,
    p_dismissed_end: params.dismissedEnd ?? null,
    p_sub_extra_type: params.subExtraType ?? 'none',
    p_sub_extras: params.subExtras ?? 0,
  });
  if (error) throw new Error(error.message);
  const payload = data as {
    status: string;
    new_version?: number;
    delivery: DbDeliveryRow;
  };
  return {
    status: payload.status,
    newVersion: payload.new_version,
    delivery: mapDbDeliveryToDomain(payload.delivery),
  };
}
