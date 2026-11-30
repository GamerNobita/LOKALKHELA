import { isSupabaseConfigured, supabase } from '../lib/supabase';
import {
  extractYouTubeVideoId,
  sanitizePublicWatchUrl,
  STREAM_QUALITY_PROFILES,
  StreamSessionInputSchema,
  type QualityProfileId,
  type StreamSessionFormInput,
  type StreamStatus,
} from '../lib/streaming';

import {
  OverlayConfigSchema,
  type OverlayConfig,
} from '../lib/overlay';

export interface StreamSessionDbRow {
  id: string;
  match_id: string;
  youtube_video_id: string | null;
  youtube_watch_url: string | null;
  facebook_live_url: string | null;
  status: StreamStatus;
  selected_quality_profile: QualityProfileId;
  broadcast_notes: string | null;
  overlay_config: Partial<OverlayConfig> | null;
  started_at: string | null;
  ended_at: string | null;
  updated_at: string;
}

export interface StreamDestinationDbRow {
  id: string;
  stream_session_id: string;
  platform: 'youtube' | 'facebook';
  destination_label: string;
  facebook_page_name: string | null;
  public_watch_url: string | null;
  target_bitrate_kbps: number;
  is_enabled: boolean;
}

export interface MatchStreamBundle {
  session: StreamSessionDbRow | null;
  destinations: StreamDestinationDbRow[];
}

export async function fetchMatchStreamBundle(
  matchId: string
): Promise<MatchStreamBundle> {
  if (!isSupabaseConfigured || !supabase) {
    return { session: null, destinations: [] };
  }

  const { data: sessionRow, error: sErr } = await supabase
    .from('stream_sessions')
    .select(
      'id, match_id, youtube_video_id, youtube_watch_url, facebook_live_url, status, selected_quality_profile, broadcast_notes, overlay_config, started_at, ended_at, updated_at'
    )
    .eq('match_id', matchId)
    .maybeSingle();

  if (sErr) throw new Error(sErr.message);
  if (!sessionRow) return { session: null, destinations: [] };

  const session = sessionRow as StreamSessionDbRow;
  const { data: destRows, error: dErr } = await supabase
    .from('stream_destinations')
    .select(
      'id, stream_session_id, platform, destination_label, facebook_page_name, public_watch_url, target_bitrate_kbps, is_enabled'
    )
    .eq('stream_session_id', session.id);

  if (dErr) throw new Error(dErr.message);

  return {
    session,
    destinations: (destRows ?? []) as StreamDestinationDbRow[],
  };
}

export async function saveMatchStreamSession(
  rawInput: StreamSessionFormInput,
  actorUserId?: string
): Promise<MatchStreamBundle> {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('Supabase is not configured.');
  }

  const parsed = StreamSessionInputSchema.parse(rawInput);

  let youtubeVideoId: string | null = null;
  let youtubeWatchUrl: string | null = null;
  if (parsed.youtubeInput) {
    const extracted = extractYouTubeVideoId(parsed.youtubeInput);
    if (!extracted) {
      throw new Error(
        'Enter a valid YouTube Live watch URL (https://youtube.com/...) or 11-character video ID.'
      );
    }
    youtubeVideoId = extracted;
    youtubeWatchUrl = `https://www.youtube.com/watch?v=${extracted}`;
  }

  const facebookLiveUrl = sanitizePublicWatchUrl(parsed.facebookLiveUrl);
  const facebookPageName = parsed.facebookPageName?.trim() || null;
  const nowIso = new Date().toISOString();

  const { data: savedSession, error: upsertErr } = await supabase
    .from('stream_sessions')
    .upsert(
      {
        match_id: parsed.matchId,
        youtube_video_id: youtubeVideoId,
        youtube_watch_url: youtubeWatchUrl,
        facebook_live_url: facebookLiveUrl,
        status: parsed.status,
        selected_quality_profile: parsed.selectedQualityProfile,
        broadcast_notes: parsed.broadcastNotes || null,
        started_at: parsed.status === 'live' ? nowIso : null,
        ended_at: parsed.status === 'ended' ? nowIso : null,
        updated_by: actorUserId ?? null,
      },
      { onConflict: 'match_id' }
    )
    .select(
      'id, match_id, youtube_video_id, youtube_watch_url, facebook_live_url, status, selected_quality_profile, broadcast_notes, overlay_config, started_at, ended_at, updated_at'
    )
    .single();

  if (upsertErr) throw new Error(upsertErr.message);
  const session = savedSession as StreamSessionDbRow;
  const spec = STREAM_QUALITY_PROFILES[parsed.selectedQualityProfile];

  const destinationRows = [
    {
      stream_session_id: session.id,
      platform: 'youtube' as const,
      destination_label: `YouTube Live (${parsed.selectedQualityProfile})`,
      facebook_page_name: null,
      public_watch_url: youtubeWatchUrl,
      target_bitrate_kbps: spec.recommendedVideoBitrateKbps,
      is_enabled: parsed.enableYouTubeDestination && Boolean(youtubeVideoId),
    },
    {
      stream_session_id: session.id,
      platform: 'facebook' as const,
      destination_label: facebookPageName
        ? `${facebookPageName} (${parsed.selectedQualityProfile})`
        : `Owner Facebook Page (${parsed.selectedQualityProfile})`,
      facebook_page_name: facebookPageName,
      public_watch_url: facebookLiveUrl,
      target_bitrate_kbps: spec.recommendedVideoBitrateKbps,
      is_enabled: parsed.enableFacebookDestination && Boolean(facebookLiveUrl),
    },
  ];

  const { data: savedDest, error: destErr } = await supabase
    .from('stream_destinations')
    .upsert(destinationRows, { onConflict: 'stream_session_id,platform' })
    .select(
      'id, stream_session_id, platform, destination_label, facebook_page_name, public_watch_url, target_bitrate_kbps, is_enabled'
    );

  if (destErr) throw new Error(destErr.message);

  return {
    session,
    destinations: (savedDest ?? []) as StreamDestinationDbRow[],
  };
}

export async function saveMatchOverlayConfig(
  matchId: string,
  rawConfig: OverlayConfig,
  actorUserId?: string
): Promise<StreamSessionDbRow> {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('Supabase is not configured.');
  }

  const parsedConfig = OverlayConfigSchema.parse(rawConfig);

  const { data: existing, error: fetchErr } = await supabase
    .from('stream_sessions')
    .select('id')
    .eq('match_id', matchId)
    .maybeSingle();

  if (fetchErr) throw new Error(fetchErr.message);

  if (existing?.id) {
    const { data: updated, error: updateErr } = await supabase
      .from('stream_sessions')
      .update({
        overlay_config: parsedConfig,
        updated_by: actorUserId ?? null,
      })
      .eq('id', existing.id)
      .select(
        'id, match_id, youtube_video_id, youtube_watch_url, facebook_live_url, status, selected_quality_profile, broadcast_notes, overlay_config, started_at, ended_at, updated_at'
      )
      .single();

    if (updateErr) throw new Error(updateErr.message);
    return updated as StreamSessionDbRow;
  }

  const { data: inserted, error: insertErr } = await supabase
    .from('stream_sessions')
    .insert({
      match_id: matchId,
      status: 'planned',
      selected_quality_profile: '720p',
      overlay_config: parsedConfig,
      updated_by: actorUserId ?? null,
    })
    .select(
      'id, match_id, youtube_video_id, youtube_watch_url, facebook_live_url, status, selected_quality_profile, broadcast_notes, overlay_config, started_at, ended_at, updated_at'
    )
    .single();

  if (insertErr) throw new Error(insertErr.message);
  return inserted as StreamSessionDbRow;
}
