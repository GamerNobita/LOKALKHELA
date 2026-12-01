import { z } from 'zod';
import type { Delivery } from './scoring';
import {
  HighlightCategorySchema,
  type HighlightCategory,
  type MatchHighlightRow,
} from '../types/database';

export { HighlightCategorySchema };
export type { HighlightCategory, MatchHighlightRow };

const FORBIDDEN_SECRET_PATTERNS = [
  /rtmps?:\/\//i,
  /stream_key=/i,
  /live-api-s\.facebook\.com/i,
  /a\.rtmp\.youtube\.com/i,
];

export const HIGHLIGHT_CATEGORY_LABELS: Record<
  HighlightCategory,
  { en: string; bn: string; shortTag: string }
> = {
  six: { en: 'Maximum Six', bn: 'ছক্কা (৬)', shortTag: '6' },
  four: { en: 'Boundary Four', bn: 'চার (৪)', shortTag: '4' },
  wicket: { en: 'Wicket', bn: 'উইকেট', shortTag: 'W' },
  great_catch: { en: 'Great Catch', bn: 'দুর্দান্ত ক্যাচ', shortTag: 'CATCH' },
  run_out: { en: 'Run Out', bn: 'রান-আউট', shortTag: 'RO' },
  custom: { en: 'Key Moment', bn: 'বিশেষ মুহূর্ত', shortTag: 'KEY' },
};

export const CreateHighlightInputSchema = z.object({
  matchId: z.string().uuid(),
  inningsId: z.string().uuid().nullable().optional(),
  overIndex: z.number().int().min(0).max(500).default(0),
  legalBallCount: z.number().int().min(0).max(6).default(0),
  category: HighlightCategorySchema,
  title: z
    .string()
    .trim()
    .min(2, 'Highlight title must be at least 2 characters.')
    .max(120, 'Highlight title must be 120 characters or less.')
    .refine(
      (val) => !FORBIDDEN_SECRET_PATTERNS.some((re) => re.test(val)),
      'Stream keys or RTMP ingest URLs must never be entered in highlight metadata.'
    ),
  notes: z
    .string()
    .trim()
    .max(240, 'Highlight note must be 240 characters or less.')
    .refine(
      (val) => !FORBIDDEN_SECRET_PATTERNS.some((re) => re.test(val)),
      'Stream keys or RTMP ingest URLs must never be entered in highlight notes.'
    )
    .optional(),
});

export type CreateHighlightInput = z.infer<typeof CreateHighlightInputSchema>;

export interface EncoderReplayCapability {
  supportsInstantReplay: boolean;
  supportsClipTrimming: boolean;
  providerName: string;
  reason: string;
}

export interface HighlightClipResult {
  clipUrl: string;
  provider: string;
  durationSeconds?: number;
}

export interface HighlightClipProvider {
  readonly capability: EncoderReplayCapability;
  isAvailable(): boolean;
  generateClipFromMoment(highlight: MatchHighlightRow): Promise<HighlightClipResult | null>;
}

/**
 * Honest capability descriptor for standard plain-RTMP/RTMPS mobile encoders
 * without an external replay/clipping server. LocalKhela records accurate
 * match-synced highlight timestamps/over-ball markers without proxying video.
 */
export const NO_EXTERNAL_REPLAY_CAPABILITY: EncoderReplayCapability = {
  supportsInstantReplay: false,
  supportsClipTrimming: false,
  providerName: 'LocalKhela Moment Logger (Zero-Video-Relay)',
  reason:
    'Plain RTMPS encoders push live video directly to YouTube/Facebook without giving LocalKhela a video buffer. Instant replay playback and automatic clip trimming require connecting an external encoder replay API or future video clip provider.',
};

export const NULL_HIGHLIGHT_CLIP_PROVIDER: HighlightClipProvider = {
  capability: NO_EXTERNAL_REPLAY_CAPABILITY,
  isAvailable: () => false,
  generateClipFromMoment: async () => null,
};

export function deriveHighlightFromDelivery(params: {
  category: HighlightCategory;
  delivery?: Delivery | null;
  resolvePlayerName: (id: string | null) => string;
  customTitle?: string;
}): {
  title: string;
  overIndex: number;
  legalBallCount: number;
} {
  const { category, delivery, resolvePlayerName, customTitle } = params;
  const trimmed = customTitle?.trim();
  const overIndex = delivery?.overIndex ?? 0;
  const legalBallCount = delivery?.legalBallCount ?? 0;

  if (trimmed) {
    return { title: trimmed.slice(0, 120), overIndex, legalBallCount };
  }

  const batter = delivery ? resolvePlayerName(delivery.strikerId) : 'Batter';
  const bowler = delivery ? resolvePlayerName(delivery.bowlerId) : 'Bowler';

  switch (category) {
    case 'six':
      return {
        title: delivery ? `${batter} smashes a SIX off ${bowler}` : 'Maximum Six',
        overIndex,
        legalBallCount,
      };
    case 'four':
      return {
        title: delivery ? `${batter} hits a FOUR off ${bowler}` : 'Boundary Four',
        overIndex,
        legalBallCount,
      };
    case 'wicket':
      return {
        title: delivery
          ? `WICKET! ${resolvePlayerName(delivery.dismissedPlayerId ?? delivery.strikerId)} out (${bowler})`
          : 'Crucial Wicket',
        overIndex,
        legalBallCount,
      };
    case 'great_catch':
      return {
        title: delivery ? `Brilliant catch off ${bowler}` : 'Great Catch',
        overIndex,
        legalBallCount,
      };
    case 'run_out':
      return {
        title: delivery
          ? `Run Out! ${resolvePlayerName(delivery.dismissedPlayerId ?? delivery.strikerId)}`
          : 'Sharp Run Out',
        overIndex,
        legalBallCount,
      };
    case 'custom':
    default:
      return {
        title: delivery ? `Key moment vs ${bowler}` : 'Key Match Moment',
        overIndex,
        legalBallCount,
      };
  }
}

export function sortHighlightsChronological(
  highlights: readonly MatchHighlightRow[],
  includeVoided = false
): MatchHighlightRow[] {
  return highlights
    .filter((h) => includeVoided || !h.is_voided)
    .slice()
    .sort((a, b) => {
      if (a.over_index !== b.over_index) return a.over_index - b.over_index;
      if (a.legal_ball_count !== b.legal_ball_count) {
        return a.legal_ball_count - b.legal_ball_count;
      }
      return (
        new Date(a.event_timestamp).getTime() -
        new Date(b.event_timestamp).getTime()
      );
    });
}
