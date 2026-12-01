import { supabase } from '../lib/supabase';
import {
  CreateHighlightInputSchema,
  type CreateHighlightInput,
} from '../lib/highlights';
import type { MatchHighlightRow } from '../types/database';

function requireClient() {
  if (!supabase) {
    throw new Error('Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.');
  }
  return supabase;
}

const HIGHLIGHT_SELECT_FIELDS =
  'id, match_id, innings_id, delivery_id, category, title, notes, over_index, legal_ball_count, event_timestamp, is_voided, created_by, created_at';

export async function fetchMatchHighlights(
  matchId: string
): Promise<MatchHighlightRow[]> {
  const client = requireClient();
  const { data, error } = await client
    .from('match_highlights')
    .select(HIGHLIGHT_SELECT_FIELDS)
    .eq('match_id', matchId)
    .eq('is_voided', false)
    .order('over_index', { ascending: true })
    .order('legal_ball_count', { ascending: true })
    .order('event_timestamp', { ascending: true });
  if (error) throw error;
  return (data ?? []) as MatchHighlightRow[];
}

export async function createMatchHighlight(
  input: CreateHighlightInput,
  createdBy: string
): Promise<MatchHighlightRow> {
  const parsed = CreateHighlightInputSchema.parse(input);
  const client = requireClient();
  const { data, error } = await client
    .from('match_highlights')
    .insert({
      match_id: parsed.matchId,
      innings_id: parsed.inningsId ?? null,
      over_index: parsed.overIndex,
      legal_ball_count: parsed.legalBallCount,
      category: parsed.category,
      title: parsed.title,
      notes: parsed.notes ?? null,
      created_by: createdBy,
    })
    .select(HIGHLIGHT_SELECT_FIELDS)
    .single();
  if (error) throw error;
  return data as MatchHighlightRow;
}

export async function voidMatchHighlight(highlightId: string): Promise<void> {
  const client = requireClient();
  const { error } = await client
    .from('match_highlights')
    .update({ is_voided: true })
    .eq('id', highlightId);
  if (error) throw error;
}
