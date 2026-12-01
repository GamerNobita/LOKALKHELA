import { z } from 'zod';
import type { SampleMatch } from '../types/cricket';
import { formatDeliveryToken, type InningsTotals } from './scoring';
import { sanitizeOptionalHttpUrl } from './teamValidation';
import type {
  MatchRow,
  MatchSubstitutionRow,
  PlayerRow,
} from '../types/database';
import type { InningsDbRow } from '../services/scoringService';

export const OverlayLayoutSchema = z.enum([
  'compact',
  'standard',
  'expanded',
  'fullscreen',
]);
export type OverlayLayout = z.infer<typeof OverlayLayoutSchema>;

export const OverlayFontScaleSchema = z.enum(['sm', 'md', 'lg']);
export type OverlayFontScale = z.infer<typeof OverlayFontScaleSchema>;

export const OverlayThemeSchema = z.enum([
  'dark',
  'contrast',
  'emerald',
  'gold',
  'light',
]);
export type OverlayTheme = z.infer<typeof OverlayThemeSchema>;

export const OverlayBgSchema = z.enum(['transparent', 'chroma']);
export type OverlayBg = z.infer<typeof OverlayBgSchema>;

export const OverlayScreenModeSchema = z.enum(['live', 'intro', 'closing']);
export type OverlayScreenMode = z.infer<typeof OverlayScreenModeSchema>;

const FORBIDDEN_OVERLAY_SECRETS = [
  /rtmps?:\/\//i,
  /stream_key=/i,
  /live-api-s\.facebook\.com/i,
  /a\.rtmp\.youtube\.com/i,
];

function sanitizeOverlayText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().slice(0, maxLen);
  if (FORBIDDEN_OVERLAY_SECRETS.some((re) => re.test(trimmed))) {
    return '';
  }
  return trimmed;
}

function safeOverlayLogoUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  if (FORBIDDEN_OVERLAY_SECRETS.some((re) => re.test(raw))) return null;
  try {
    return sanitizeOptionalHttpUrl(raw);
  } catch {
    return null;
  }
}

export const OverlayConfigSchema = z.object({
  layout: OverlayLayoutSchema.default('standard'),
  fontScale: OverlayFontScaleSchema.default('md'),
  theme: OverlayThemeSchema.default('dark'),
  bg: OverlayBgSchema.default('transparent'),
  screenMode: OverlayScreenModeSchema.optional(),
  showTicker: z.boolean().optional(),
  tickerText: z.string().max(160).optional(),
  sponsorName: z.string().max(60).optional(),
  sponsorLogoUrl: z.string().max(300).nullable().optional(),
  promoBannerText: z.string().max(120).optional(),
});

export type OverlayConfig = z.infer<typeof OverlayConfigSchema>;

export const DEFAULT_OVERLAY_CONFIG: OverlayConfig = {
  layout: 'standard',
  fontScale: 'md',
  theme: 'dark',
  bg: 'transparent',
};

export function parseOverlayConfig(
  persisted?: Partial<OverlayConfig> | null,
  searchParams?: URLSearchParams | null
): OverlayConfig {
  const showTickerParam = searchParams?.get('showTicker');
  const rawShowTicker =
    showTickerParam === '0' || showTickerParam === 'false'
      ? false
      : showTickerParam === '1' || showTickerParam === 'true'
      ? true
      : persisted?.showTicker;

  const rawLayout =
    searchParams?.get('layout') ?? persisted?.layout ?? DEFAULT_OVERLAY_CONFIG.layout;
  const rawFontScale =
    searchParams?.get('fontScale') ??
    persisted?.fontScale ??
    DEFAULT_OVERLAY_CONFIG.fontScale;
  const rawTheme =
    searchParams?.get('theme') ?? persisted?.theme ?? DEFAULT_OVERLAY_CONFIG.theme;
  const rawBg = searchParams?.get('bg') ?? persisted?.bg ?? DEFAULT_OVERLAY_CONFIG.bg;
  const rawScreenMode = searchParams?.get('screenMode') ?? persisted?.screenMode;

  const tickerText = sanitizeOverlayText(
    searchParams?.get('tickerText') ?? persisted?.tickerText ?? '',
    160
  );
  const sponsorName = sanitizeOverlayText(
    searchParams?.get('sponsorName') ?? persisted?.sponsorName ?? '',
    60
  );
  const sponsorLogoUrl = safeOverlayLogoUrl(
    searchParams?.get('sponsorLogoUrl') ?? persisted?.sponsorLogoUrl ?? null
  );
  const promoBannerText = sanitizeOverlayText(
    searchParams?.get('promoBannerText') ?? persisted?.promoBannerText ?? '',
    120
  );

  const parsed: OverlayConfig = {
    layout: OverlayLayoutSchema.safeParse(rawLayout).success
      ? (rawLayout as OverlayLayout)
      : DEFAULT_OVERLAY_CONFIG.layout,
    fontScale: OverlayFontScaleSchema.safeParse(rawFontScale).success
      ? (rawFontScale as OverlayFontScale)
      : DEFAULT_OVERLAY_CONFIG.fontScale,
    theme: OverlayThemeSchema.safeParse(rawTheme).success
      ? (rawTheme as OverlayTheme)
      : DEFAULT_OVERLAY_CONFIG.theme,
    bg: OverlayBgSchema.safeParse(rawBg).success
      ? (rawBg as OverlayBg)
      : DEFAULT_OVERLAY_CONFIG.bg,
  };

  if (rawScreenMode && OverlayScreenModeSchema.safeParse(rawScreenMode).success && rawScreenMode !== 'live') {
    parsed.screenMode = rawScreenMode as OverlayScreenMode;
  }
  if (rawShowTicker === false) {
    parsed.showTicker = false;
  }
  if (tickerText) {
    parsed.tickerText = tickerText;
  }
  if (sponsorName) {
    parsed.sponsorName = sponsorName;
  }
  if (sponsorLogoUrl) {
    parsed.sponsorLogoUrl = sponsorLogoUrl;
  }
  if (promoBannerText) {
    parsed.promoBannerText = promoBannerText;
  }

  return parsed;
}

export function buildOverlayUrl(
  origin: string,
  matchId: string,
  config: Partial<OverlayConfig>
): string {
  const normalized = parseOverlayConfig(config);
  const cleanOrigin = origin.replace(/\/+$/, '');
  const params = new URLSearchParams({
    layout: normalized.layout,
    fontScale: normalized.fontScale,
    theme: normalized.theme,
  });
  if (normalized.bg !== 'transparent') {
    params.set('bg', normalized.bg);
  }
  if (normalized.screenMode && normalized.screenMode !== 'live') {
    params.set('screenMode', normalized.screenMode);
  }
  if (normalized.showTicker === false) {
    params.set('showTicker', '0');
  }
  if (normalized.tickerText) {
    params.set('tickerText', normalized.tickerText);
  }
  if (normalized.sponsorName) {
    params.set('sponsorName', normalized.sponsorName);
  }
  if (normalized.sponsorLogoUrl) {
    params.set('sponsorLogoUrl', normalized.sponsorLogoUrl);
  }
  if (normalized.promoBannerText) {
    params.set('promoBannerText', normalized.promoBannerText);
  }
  return `${cleanOrigin}/overlay/${matchId}?${params.toString()}`;
}

export type OverlayCelebrationEvent = 'four' | 'six' | 'wicket' | null;

export interface OverlayScoreData {
  matchTitle: string;
  tournamentName: string;
  venue: string;
  scheduledAt: string;
  matchStatus: string;
  resultSummary: string | null;
  teamAName: string;
  teamAShort: string;
  teamALogoUrl: string | null;
  teamAColor: string;
  teamARuns: number | null;
  teamAWickets: number | null;
  teamAOvers: string | null;
  teamBName: string;
  teamBShort: string;
  teamBLogoUrl: string | null;
  teamBColor: string;
  teamBRuns: number | null;
  teamBWickets: number | null;
  teamBOvers: string | null;
  battingTeamName: string;
  battingTeamShort: string;
  bowlingTeamShort: string;
  runs: number;
  wickets: number;
  oversDisplay: string;
  oversLimit: number;
  crr: string;
  rrr: string | null;
  target: number | null;
  statusLine: string;
  striker: { name: string; runs: number; balls: number } | null;
  nonStriker: { name: string; runs: number; balls: number } | null;
  bowler: {
    name: string;
    wickets: number;
    runsConceded: number;
    oversDisplay: string;
  } | null;
  recentBalls: string[];
  lastBallToken: string | null;
  celebrationEvent: OverlayCelebrationEvent;
  partnership: { runs: number; balls: number } | null;
  lastFow: string | null;
  isPowerplay: boolean;
  latestSubstitution: string | null;
  isSample: boolean;
}

export function mapDbTotalsToOverlayData(params: {
  match: MatchRow;
  activeInnings: InningsDbRow | null;
  totals: InningsTotals | null;
  players: PlayerRow[];
  innings?: InningsDbRow[];
  totalsByInnings?: Record<string, InningsTotals>;
  substitutions?: MatchSubstitutionRow[];
  resultSummary?: string | null;
}): OverlayScoreData {
  const {
    match,
    activeInnings,
    totals,
    players,
    innings = [],
    totalsByInnings = {},
    substitutions = [],
    resultSummary = null,
  } = params;
  const resolveName = (id: string | null) =>
    id ? players.find((p) => p.id === id)?.full_name ?? 'Player' : '—';

  const battingIsA =
    !activeInnings || activeInnings.batting_team_id === match.team_a_id;
  const battingTeam = battingIsA ? match.team_a : match.team_b;
  const bowlingTeam = battingIsA ? match.team_b : match.team_a;

  const strikerSummary = totals?.activeStrikerId
    ? totals.batters[totals.activeStrikerId]
    : null;
  const nonStrikerSummary = totals?.activeNonStrikerId
    ? totals.batters[totals.activeNonStrikerId]
    : null;
  const bowlerSummary = totals?.activeBowlerId
    ? totals.bowlers[totals.activeBowlerId]
    : null;

  const currentOver = totals
    ? totals.overs.find((o) => o.overIndex === totals.oversCompleted) ??
      totals.overs[totals.overs.length - 1] ??
      null
    : null;
  const recentBalls = currentOver
    ? currentOver.deliveries.slice(-6).map((d) => formatDeliveryToken(d))
    : [];

  const lastDelivery = currentOver?.deliveries[currentOver.deliveries.length - 1] ?? null;
  const lastBallToken = lastDelivery ? formatDeliveryToken(lastDelivery) : null;
  let celebrationEvent: OverlayCelebrationEvent = null;
  if (lastDelivery && !lastDelivery.isVoided) {
    if (lastDelivery.wicketType !== 'none') {
      celebrationEvent = 'wicket';
    } else if (lastDelivery.batRuns >= 6) {
      celebrationEvent = 'six';
    } else if (lastDelivery.batRuns === 4) {
      celebrationEvent = 'four';
    }
  }

  let statusLine = `${match.format_label} · ${match.venue}`;
  if (resultSummary) {
    statusLine = resultSummary;
  } else if (
    totals?.requiredRuns !== null &&
    totals?.requiredRuns !== undefined &&
    totals.remainingBalls !== null
  ) {
    statusLine = `Need ${totals.requiredRuns} off ${totals.remainingBalls}b`;
  } else if (totals?.isFreeHitNext) {
    statusLine = 'FREE HIT';
  }
  if (!resultSummary && totals?.isPowerplayActive) {
    statusLine = `POWERPLAY · ${statusLine}`;
  }

  const teamAInn = innings.find(
    (i) => !i.is_super_over && i.batting_team_id === match.team_a_id
  );
  const teamBInn = innings.find(
    (i) => !i.is_super_over && i.batting_team_id === match.team_b_id
  );
  const teamATot = teamAInn ? totalsByInnings[teamAInn.id] ?? null : null;
  const teamBTot = teamBInn ? totalsByInnings[teamBInn.id] ?? null : null;

  const currentPartnership =
    totals && totals.partnerships.length > 0
      ? totals.partnerships[totals.partnerships.length - 1]
      : null;

  const latestFowObj =
    totals && totals.fallOfWickets.length > 0
      ? totals.fallOfWickets[totals.fallOfWickets.length - 1]
      : null;
  const lastFow = latestFowObj
    ? `${latestFowObj.wicketNumber}-${latestFowObj.score} (${resolveName(latestFowObj.dismissedPlayerId)}, ${latestFowObj.oversDisplay})`
    : null;

  const activeSubs = substitutions.filter((s) => !s.is_voided);
  const latestSubRow =
    activeSubs.length > 0 ? activeSubs[activeSubs.length - 1] : null;
  const latestSubstitution = latestSubRow
    ? `Impact: ${resolveName(latestSubRow.player_in_id)} IN for ${resolveName(latestSubRow.player_out_id)}`
    : null;

  return {
    matchTitle: match.title,
    tournamentName: match.tournament?.name ?? 'LocalKhela Live',
    venue: match.venue,
    scheduledAt: match.scheduled_at,
    matchStatus: match.status,
    resultSummary,
    teamAName: match.team_a?.name ?? 'Team A',
    teamAShort: match.team_a?.short_name ?? 'TMA',
    teamALogoUrl: match.team_a?.logo_url ?? null,
    teamAColor: match.team_a?.primary_color ?? '#15803D',
    teamARuns: teamATot ? teamATot.totalRuns : null,
    teamAWickets: teamATot ? teamATot.wickets : null,
    teamAOvers: teamATot ? teamATot.oversDisplay : null,
    teamBName: match.team_b?.name ?? 'Team B',
    teamBShort: match.team_b?.short_name ?? 'TMB',
    teamBLogoUrl: match.team_b?.logo_url ?? null,
    teamBColor: match.team_b?.primary_color ?? '#1D4ED8',
    teamBRuns: teamBTot ? teamBTot.totalRuns : null,
    teamBWickets: teamBTot ? teamBTot.wickets : null,
    teamBOvers: teamBTot ? teamBTot.oversDisplay : null,
    battingTeamName: battingTeam?.name ?? 'Team A',
    battingTeamShort: battingTeam?.short_name ?? 'TMA',
    bowlingTeamShort: bowlingTeam?.short_name ?? 'TMB',
    runs: totals?.totalRuns ?? 0,
    wickets: totals?.wickets ?? 0,
    oversDisplay: totals?.oversDisplay ?? '0.0',
    oversLimit: match.overs_limit,
    crr: totals ? totals.currentRunRate.toFixed(2) : '0.00',
    rrr:
      totals?.requiredRunRate !== null && totals?.requiredRunRate !== undefined
        ? totals.requiredRunRate.toFixed(2)
        : null,
    target: activeInnings?.target_runs ?? null,
    statusLine,
    striker:
      totals?.activeStrikerId && strikerSummary
        ? {
            name: resolveName(totals.activeStrikerId),
            runs: strikerSummary.runs,
            balls: strikerSummary.balls,
          }
        : null,
    nonStriker:
      totals?.activeNonStrikerId && nonStrikerSummary
        ? {
            name: resolveName(totals.activeNonStrikerId),
            runs: nonStrikerSummary.runs,
            balls: nonStrikerSummary.balls,
          }
        : null,
    bowler:
      totals?.activeBowlerId && bowlerSummary
        ? {
            name: resolveName(totals.activeBowlerId),
            wickets: bowlerSummary.wickets,
            runsConceded: bowlerSummary.runsConceded,
            oversDisplay: bowlerSummary.oversDisplay,
          }
        : null,
    recentBalls,
    lastBallToken,
    celebrationEvent,
    partnership: currentPartnership
      ? { runs: currentPartnership.runs, balls: currentPartnership.balls }
      : null,
    lastFow,
    isPowerplay: Boolean(totals?.isPowerplayActive),
    latestSubstitution,
    isSample: false,
  };
}

export function mapSampleToOverlayData(match: SampleMatch): OverlayScoreData {
  const battingTeam = match.teamB.isBatting ? match.teamB : match.teamA;
  const bowlingTeam = match.teamB.isBatting ? match.teamA : match.teamB;
  const striker =
    match.batters.find((b) => b.isStriker) ?? match.batters[0] ?? null;
  const nonStriker =
    match.batters.find((b) => b.id !== striker?.id && !b.dismissal) ??
    match.batters[1] ??
    null;
  const bowler = match.bowlers[0] ?? null;
  const lastBall =
    match.currentOverBalls[match.currentOverBalls.length - 1] ?? null;

  return {
    matchTitle: `${match.teamA.shortName} vs ${match.teamB.shortName}`,
    tournamentName: match.tournamentName,
    venue: match.venue,
    scheduledAt: match.scheduledAt,
    matchStatus: match.status,
    resultSummary: match.status === 'completed' ? match.statusNote : null,
    teamAName: match.teamA.name,
    teamAShort: match.teamA.shortName,
    teamALogoUrl: null,
    teamAColor: '#15803D',
    teamARuns: match.teamA.runs ?? null,
    teamAWickets: match.teamA.wickets ?? null,
    teamAOvers: match.teamA.overs ?? null,
    teamBName: match.teamB.name,
    teamBShort: match.teamB.shortName,
    teamBLogoUrl: null,
    teamBColor: '#1D4ED8',
    teamBRuns: match.teamB.runs ?? null,
    teamBWickets: match.teamB.wickets ?? null,
    teamBOvers: match.teamB.overs ?? null,
    battingTeamName: battingTeam.name,
    battingTeamShort: battingTeam.shortName,
    bowlingTeamShort: bowlingTeam.shortName,
    runs: battingTeam.runs ?? 0,
    wickets: battingTeam.wickets ?? 0,
    oversDisplay: battingTeam.overs ?? '0.0',
    oversLimit: match.oversLimit,
    crr: (match.currentRunRate ?? 0).toFixed(2),
    rrr: match.requiredRunRate ? match.requiredRunRate.toFixed(2) : null,
    target: match.target ?? null,
    statusLine: match.statusNote,
    striker: striker
      ? { name: striker.name, runs: striker.runs, balls: striker.balls }
      : null,
    nonStriker: nonStriker
      ? { name: nonStriker.name, runs: nonStriker.runs, balls: nonStriker.balls }
      : null,
    bowler: bowler
      ? {
          name: bowler.name,
          wickets: bowler.wickets,
          runsConceded: bowler.runs,
          oversDisplay: bowler.overs,
        }
      : null,
    recentBalls: match.currentOverBalls.slice(-6).map((b) => b.label),
    lastBallToken: lastBall?.label ?? null,
    celebrationEvent: lastBall?.isWicket
      ? 'wicket'
      : lastBall?.label === '6'
      ? 'six'
      : lastBall?.label === '4'
      ? 'four'
      : null,
    partnership: null,
    lastFow: null,
    isPowerplay: false,
    latestSubstitution: null,
    isSample: true,
  };
}
