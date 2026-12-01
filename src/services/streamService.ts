import { isSupabaseConfigured, supabase } from '../lib/supabase';
import {
  extractYouTubeVideoId,
  sanitizePublicWatchUrl,
  STREAM_QUALITY_PROFILES,
  StreamSessionInputSchema,
  type BroadcastMetadata,
  type CodecPreference,
  type QualityProfileId,
  type StreamFpsOption,
  type StreamSessionFormInput,
  type StreamStatus,
  type VideoCodecId,
  type WorkflowMode,
} from '../lib/streaming';
import { resolveRecommendedCodec } from '../lib/broadcastCamera';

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
  codec_preference?: CodecPreference;
  workflow_mode?: WorkflowMode;
  broadcast_metadata?: Partial<BroadcastMetadata> | null;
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
  target_fps?: StreamFpsOption;
  preferred_codec?: VideoCodecId;
  is_enabled: boolean;
}

export interface StreamSessionEventRow {
  id: string;
  stream_session_id: string;
  match_id: string;
  event_type: 'configured' | 'started' | 'stopped' | 'reconnected' | 'profile_changed' | 'ended';
  quality_profile: QualityProfileId;
  codec_used: VideoCodecId;
  target_bitrate_kbps: number;
  target_fps: StreamFpsOption;
  workflow_mode: WorkflowMode;
  notes: string | null;
  actor_id: string;
  created_at: string;
}

export interface MatchStreamBundle {
  session: StreamSessionDbRow | null;
  destinations: StreamDestinationDbRow[];
  events?: StreamSessionEventRow[];
}

const SESSION_SELECT_COLUMNS =
  'id, match_id, youtube_video_id, youtube_watch_url, facebook_live_url, status, selected_quality_profile, codec_preference, workflow_mode, broadcast_metadata, broadcast_notes, overlay_config, started_at, ended_at, updated_at';

const DESTINATION_SELECT_COLUMNS =
  'id, stream_session_id, platform, destination_label, facebook_page_name, public_watch_url, target_bitrate_kbps, target_fps, preferred_codec, is_enabled';

export async function fetchMatchStreamBundle(
  matchId: string,
  includeEvents = false
): Promise<MatchStreamBundle> {
  if (!isSupabaseConfigured || !supabase) {
    return { session: null, destinations: [], events: [] };
  }

  const { data: sessionRow, error: sErr } = await supabase
    .from('stream_sessions')
    .select(SESSION_SELECT_COLUMNS)
    .eq('match_id', matchId)
    .maybeSingle();

  if (sErr) throw new Error(sErr.message);
  if (!sessionRow) return { session: null, destinations: [], events: [] };

  const session = sessionRow as StreamSessionDbRow;
  const [{ data: destRows, error: dErr }, eventsRes] = await Promise.all([
    supabase
      .from('stream_destinations')
      .select(DESTINATION_SELECT_COLUMNS)
      .eq('stream_session_id', session.id),
    includeEvents
      ? supabase
          .from('stream_session_events')
          .select(
            'id, stream_session_id, match_id, event_type, quality_profile, codec_used, target_bitrate_kbps, target_fps, workflow_mode, notes, actor_id, created_at'
          )
          .eq('match_id', matchId)
          .order('created_at', { ascending: false })
          .limit(20)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (dErr) throw new Error(dErr.message);

  return {
    session,
    destinations: (destRows ?? []) as StreamDestinationDbRow[],
    events: (eventsRes.data ?? []) as StreamSessionEventRow[],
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

  const spec = STREAM_QUALITY_PROFILES[parsed.selectedQualityProfile];
  const targetFps: StreamFpsOption = parsed.broadcastMetadata?.targetFps ?? 30;
  const targetBitrateKbps =
    parsed.broadcastMetadata?.targetBitrateKbps ?? spec.recommendedVideoBitrateKbps;

  const codecResolution = resolveRecommendedCodec({
    preference: parsed.codecPreference,
    enableYouTube: parsed.enableYouTubeDestination,
    enableFacebook: parsed.enableFacebookDestination,
  });

  const safeMetadata: BroadcastMetadata = {
    targetFps,
    targetBitrateKbps,
    selectedCodec: codecResolution.selectedCodec,
    orientation: parsed.broadcastMetadata?.orientation ?? 'landscape',
    testedUploadMbps: parsed.broadcastMetadata?.testedUploadMbps ?? null,
    encoderAppLabel: parsed.broadcastMetadata?.encoderAppLabel,
  };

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
        codec_preference: parsed.codecPreference,
        workflow_mode: parsed.workflowMode,
        broadcast_metadata: safeMetadata,
        broadcast_notes: parsed.broadcastNotes || null,
        started_at: parsed.status === 'live' ? nowIso : null,
        ended_at: parsed.status === 'ended' ? nowIso : null,
        updated_by: actorUserId ?? null,
      },
      { onConflict: 'match_id' }
    )
    .select(SESSION_SELECT_COLUMNS)
    .single();

  if (upsertErr) throw new Error(upsertErr.message);
  const session = savedSession as StreamSessionDbRow;

  const destinationRows = [
    {
      stream_session_id: session.id,
      platform: 'youtube' as const,
      destination_label: `YouTube Live (${parsed.selectedQualityProfile})`,
      facebook_page_name: null,
      public_watch_url: youtubeWatchUrl,
      target_bitrate_kbps: targetBitrateKbps,
      target_fps: targetFps,
      preferred_codec: codecResolution.selectedCodec,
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
      target_bitrate_kbps: targetBitrateKbps,
      target_fps: targetFps,
      preferred_codec: 'h264' as const,
      is_enabled: parsed.enableFacebookDestination && Boolean(facebookLiveUrl),
    },
  ];

  const { data: savedDest, error: destErr } = await supabase
    .from('stream_destinations')
    .upsert(destinationRows, { onConflict: 'stream_session_id,platform' })
    .select(DESTINATION_SELECT_COLUMNS);

  if (destErr) throw new Error(destErr.message);

  if (actorUserId) {
    const eventType: StreamSessionEventRow['event_type'] =
      parsed.status === 'live'
        ? 'started'
        : parsed.status === 'ended'
        ? 'ended'
        : parsed.status === 'unavailable'
        ? 'stopped'
        : 'configured';

    await supabase.from('stream_session_events').insert({
      stream_session_id: session.id,
      match_id: parsed.matchId,
      event_type: eventType,
      quality_profile: parsed.selectedQualityProfile,
      codec_used: codecResolution.selectedCodec,
      target_bitrate_kbps: targetBitrateKbps,
      target_fps: targetFps,
      workflow_mode: parsed.workflowMode,
      notes: parsed.broadcastNotes || codecResolution.reason,
      actor_id: actorUserId,
    });
  }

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
      .select(SESSION_SELECT_COLUMNS)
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
    .select(SESSION_SELECT_COLUMNS)
    .single();

  if (insertErr) throw new Error(insertErr.message);
  return inserted as StreamSessionDbRow;
}
