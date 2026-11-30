import { z } from 'zod';

export const StreamStatusSchema = z.enum([
  'planned',
  'waiting',
  'live',
  'ended',
  'unavailable',
]);
export type StreamStatus = z.infer<typeof StreamStatusSchema>;

export const QualityProfileSchema = z.enum(['480p', '720p', '1080p']);
export type QualityProfileId = z.infer<typeof QualityProfileSchema>;

export interface QualityProfileSpec {
  id: QualityProfileId;
  label: string;
  resolution: string;
  fps: number;
  codec: string;
  keyframeIntervalSec: number;
  minVideoBitrateKbps: number;
  recommendedVideoBitrateKbps: number;
  maxVideoBitrateKbps: number;
  audioBitrateKbps: number;
  singleOutputUploadMbps: string;
  dualOutputUploadMbps: string;
  notes: string;
}

export const STREAM_QUALITY_PROFILES: Record<QualityProfileId, QualityProfileSpec> = {
  '480p': {
    id: '480p',
    label: '480p (Low-Bandwidth Stable)',
    resolution: '854×480',
    fps: 30,
    codec: 'H.264 / AAC · CBR',
    keyframeIntervalSec: 2,
    minVideoBitrateKbps: 1500,
    recommendedVideoBitrateKbps: 2000,
    maxVideoBitrateKbps: 2500,
    audioBitrateKbps: 96,
    singleOutputUploadMbps: '2.0–3.5 Mbps',
    dualOutputUploadMbps: '4.0–6.0 Mbps',
    notes: 'Best fallback for weak 4G/LTE grounds or thermal-limited phones.',
  },
  '720p': {
    id: '720p',
    label: '720p (Recommended Broadcast)',
    resolution: '1280×720',
    fps: 30,
    codec: 'H.264 / AAC · CBR',
    keyframeIntervalSec: 2,
    minVideoBitrateKbps: 3000,
    recommendedVideoBitrateKbps: 3500,
    maxVideoBitrateKbps: 5000,
    audioBitrateKbps: 128,
    singleOutputUploadMbps: '4.0–6.0 Mbps',
    dualOutputUploadMbps: '7.5–11.5 Mbps',
    notes: 'Balanced sharpness for ball flight and scoreboard readability.',
  },
  '1080p': {
    id: '1080p',
    label: '1080p (High-Bandwidth Only)',
    resolution: '1920×1080',
    fps: 30,
    codec: 'H.264 / AAC · CBR',
    keyframeIntervalSec: 2,
    minVideoBitrateKbps: 5000,
    recommendedVideoBitrateKbps: 6000,
    maxVideoBitrateKbps: 8000,
    audioBitrateKbps: 128,
    singleOutputUploadMbps: '6.5–9.5 Mbps',
    dualOutputUploadMbps: '12.5–18.0 Mbps',
    notes: 'Requires verified upload speed headroom and active cooling.',
  },
};

const YOUTUBE_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;

/**
 * Extracts a validated 11-character YouTube video ID from standard watch,
 * share, live, shorts, or embed URLs, or a raw 11-char video ID.
 */
export function extractYouTubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (YOUTUBE_ID_REGEX.test(trimmed)) {
    return trimmed;
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return null;
  }

  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  if (host === 'youtu.be') {
    const candidate = url.pathname.split('/').filter(Boolean)[0] ?? '';
    return YOUTUBE_ID_REGEX.test(candidate) ? candidate : null;
  }

  if (
    host === 'youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'youtube-nocookie.com'
  ) {
    const vParam = url.searchParams.get('v');
    if (vParam && YOUTUBE_ID_REGEX.test(vParam)) {
      return vParam;
    }
    const segments = url.pathname.split('/').filter(Boolean);
    if (
      segments.length >= 2 &&
      (segments[0] === 'live' || segments[0] === 'embed' || segments[0] === 'shorts')
    ) {
      return YOUTUBE_ID_REGEX.test(segments[1]) ? segments[1] : null;
    }
  }

  return null;
}

const SECRET_INGEST_HOSTS = [
  'live-api-s.facebook.com',
  'live-api.facebook.com',
  'rtmp-api.facebook.com',
  'a.rtmp.youtube.com',
  'b.rtmp.youtube.com',
];

/**
 * Validates public watch URLs and explicitly blocks private RTMP/RTMPS ingest
 * URLs, known RTMPS ingest hosts, stream key parameters, or non-HTTP(S) schemes
 * from ever being saved into public tables.
 */
export function sanitizePublicWatchUrl(input: string | null | undefined): string | null {
  const trimmed = (input ?? '').trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();
  if (lower.startsWith('rtmp://') || lower.startsWith('rtmps://')) {
    throw new Error(
      'Do not enter private RTMP/RTMPS ingest URLs or stream keys here. Only public watch links are allowed.'
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Enter a valid https:// watch URL.');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Watch URLs must use https://.');
  }

  const host = parsed.hostname.toLowerCase();
  if (SECRET_INGEST_HOSTS.some((ingestHost) => host === ingestHost || host.endsWith(`.${ingestHost}`))) {
    throw new Error(
      'Do not enter private RTMP/RTMPS ingest URLs or stream keys here. Only public watch links are allowed.'
    );
  }

  if (
    parsed.searchParams.has('s_sw') ||
    parsed.searchParams.has('s_vt') ||
    parsed.searchParams.has('stream_key') ||
    /\/rtmp\//i.test(parsed.pathname)
  ) {
    throw new Error(
      'Do not paste stream keys or RTMPS parameters into LocalKhela. Paste only the public viewer watch URL.'
    );
  }

  return parsed.toString();
}

export function calculateRequiredUploadMbps(
  profileId: QualityProfileId,
  destinationCount: 1 | 2
): {
  totalBitrateKbps: number;
  recommendedUploadMbps: number;
  safetyHeadroomMbps: number;
} {
  const spec = STREAM_QUALITY_PROFILES[profileId];
  const perStreamKbps = spec.recommendedVideoBitrateKbps + spec.audioBitrateKbps;
  const totalBitrateKbps = perStreamKbps * destinationCount;
  const rawMbps = totalBitrateKbps / 1000;
  // Require ~35% headroom for mobile cellular jitter
  const safetyHeadroomMbps = Number((rawMbps * 1.35).toFixed(1));
  return {
    totalBitrateKbps,
    recommendedUploadMbps: Number(rawMbps.toFixed(1)),
    safetyHeadroomMbps,
  };
}

export const StreamSessionInputSchema = z.object({
  matchId: z.string().uuid('Select a valid match'),
  youtubeInput: z.string().trim().optional().default(''),
  facebookLiveUrl: z.string().trim().optional().default(''),
  facebookPageName: z
    .string()
    .trim()
    .max(120, 'Facebook Page name must be 120 characters or less')
    .refine(
      (val) => !/rtmps?:\/\//i.test(val) && !/stream_key/i.test(val),
      'Do not enter RTMP/RTMPS URLs or stream keys in Facebook Page Name.'
    )
    .optional()
    .default(''),
  status: StreamStatusSchema,
  selectedQualityProfile: QualityProfileSchema,
  broadcastNotes: z.string().trim().max(500).optional().default(''),
  enableYouTubeDestination: z.boolean().default(true),
  enableFacebookDestination: z.boolean().default(false),
});

export type StreamSessionFormInput = z.infer<typeof StreamSessionInputSchema>;

export interface DualRtmpsGuideStep {
  step: number;
  title: string;
  detail: string;
}

export const DUAL_RTMPS_ENCODER_GUIDE: DualRtmpsGuideStep[] = [
  {
    step: 1,
    title: 'Prepare Your Own Channels (No Central Page)',
    detail:
      'Open YouTube Studio on your own YouTube account and Facebook Live Producer on your own Facebook Page. LocalKhela never owns a central broadcast Page or relays your video.',
  },
  {
    step: 2,
    title: 'Configure Private RTMPS Keys Only in Your Mobile Encoder',
    detail:
      'Copy the RTMPS Server URL and Stream Key from YouTube Studio and from your own Facebook Page directly into a dual-output mobile encoder app (such as PRISM Live Studio, Larix Broadcaster, or Streamlabs Mobile). Never paste stream keys into LocalKhela.',
  },
  {
    step: 3,
    title: 'Select Bitrate Profile (480p / 720p / 1080p) & Start Simultaneous Push',
    detail:
      'Match your encoder resolution and CBR bitrate to your ground upload speed (for example, 720p dual push requires ~7.5–11.5 Mbps sustained upload), add the /overlay/:matchId browser source if supported, then go live to both destinations from the encoder.',
  },
  {
    step: 4,
    title: 'Publish Only Public Watch Links Here',
    detail:
      'Paste only your public YouTube Live watch link, your Facebook Page name, and your public Facebook Live post/video URL below so spectators on LocalKhela can watch and follow live scores.',
  },
];

export const SINGLE_PHONE_CHECKLIST = [
  'Requires an Android encoder app that supports background/picture-in-picture RTMPS streaming while switching to LocalKhela, OR a dedicated camera phone.',
  'Heavy thermal throttling risk on budget Android phones during simultaneous camera encoding + scoring in direct sunlight.',
  'Test a 5-minute private unlisted stream before match toss to verify audio, battery temperature, and upload stability.',
];

export const MULTI_PHONE_CHECKLIST = [
  'Phone 1 (Camera / Encoder): Mounted on tripod running your external Android encoder app pushing direct RTMPS to your YouTube channel and/or your own Facebook Page.',
  'Phone 2 (Scorer): Runs LocalKhela /scorer PWA to commit ball-by-ball deliveries with instant Realtime sync.',
  'Verify upload speed at the ground (need ~35% headroom above combined destination bitrates) and confirm dual-RTMPS support inside your chosen encoder app.',
];
