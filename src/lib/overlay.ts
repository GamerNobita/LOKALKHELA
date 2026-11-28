import { z } from 'zod';
import type { SampleMatch } from '../types/cricket';
import { formatDeliveryToken, type InningsTotals } from './scoring';
import type { MatchRow, PlayerRow } from '../types/database';
import type { InningsDbRow } from '../services/scoringService';

export const OverlayLayoutSchema = z.enum(['compact', 'standard', 'expanded']);
export type OverlayLayout = z.infer<typeof OverlayLayoutSchema>;

export const OverlayFontScaleSchema = z.enum(['sm', 'md', 'lg']);
export type OverlayFontScale = z.infer<typeof OverlayFontScaleSchema>;

export const OverlayThemeSchema = z.enum(['dark', 'contrast']);
export type OverlayTheme = z.infer<typeof OverlayThemeSchema>;

export const OverlayBgSchema = z.enum(['transparent', 'chroma']);
export type OverlayBg = z.infer<typeof OverlayBgSchema>;

export const OverlayConfigSchema = z.object({
  layout: OverlayLayoutSchema.default('standard'),
  fontScale: OverlayFontScaleSchema.default('md'),
  theme: OverlayThemeSchema.default('dark'),
  bg: OverlayBgSchema.default('transparent'),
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
  const merged = {
    layout: searchParams?.get('layout') ?? persisted?.layout ?? DEFAULT_OVERLAY_CONFIG.layout,
    fontScale:
      searchParams?.get('fontScale') ?? persisted?.fontScale ?? DEFAULT_OVERLAY_CONFIG.fontScale,
    theme: searchParams?.get('theme') ?? persisted?.theme ?? DEFAULT_OVERLAY_CONFIG.theme,
    bg: searchParams?.get('bg') ?? persisted?.bg ?? DEFAULT_OVERLAY_CONFIG.bg,
  };

  const result = OverlayConfigSchema.safeParse(merged);
  if (result.success) return result.data;

  // Fallback field-by-field safely if one query param is malformed
  return {
    layout: OverlayLayoutSchema.safeParse(merged.layout).success
      ? (merged.layout as OverlayLayout)
      : DEFAULT_OVERLAY_CONFIG.layout,
    fontScale: OverlayFontScaleSchema.safeParse(merged.fontScale).success
      ? (merged.fontScale as OverlayFontScale)
      : DEFAULT_OVERLAY_CONFIG.fontScale,
    theme: OverlayThemeSchema.safeParse(merged.theme).success
      ? (merged.theme as OverlayTheme)
      : DEFAULT_OVERLAY_CONFIG.theme,
    bg: OverlayBgSchema.safeParse(merged.bg).success
      ? (merged.bg as OverlayBg)
      : DEFAULT_OVERLAY_CONFIG.bg,
  };
}

export function buildOverlayUrl(
  origin: string,
  matchId: string,
  config: OverlayConfig
): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const params = new URLSearchParams({
    layout: config.layout,
    fontScale: config.fontScale,
    theme: config.theme,
  });
  if (config.bg !== 'transparent') {
    params.set('bg', config.bg);
  }
  return `${cleanOrigin}/overlay/${matchId}?${params.toString()}`;
}

export interface OverlayScoreData {
  matchTitle: string;
  tournamentName: string;
  battingTeamName: string;
  battingTeamShort: string;
  bowlingTeamShort: string;
  runs: number;
  wickets: number;
  oversDisplay: string;
  oversLimit: number;
  crr: string;
  target: number | null;
  statusLine: string;
  striker: { name: string; runs: number; balls: number } | null;
  nonStriker: { name: string; runs: number; balls: number } | null;
  bowler: { name: string; wickets: number; runsConceded: number; oversDisplay: string } | null;
  recentBalls: string[];
  isSample: boolean;
}

export function mapDbTotalsToOverlayData(params: {
  match: MatchRow;
  activeInnings: InningsDbRow | null;
  totals: InningsTotals | null;
  players: PlayerRow[];
}): OverlayScoreData {
  const { match, activeInnings, totals, players } = params;
  const resolveName = (id: string | null) =>
    id ? players.find((p) => p.id === id)?.full_name ?? 'Player' : '—';

  const battingIsA = !activeInnings || activeInnings.batting_team_id === match.team_a_id;
  const battingTeam = battingIsA ? match.team_a : match.team_b;
  const bowlingTeam = battingIsA ? match.team_b : match.team_a;

  const strikerSummary =
    totals?.activeStrikerId ? totals.batters[totals.activeStrikerId] : null;
  const nonStrikerSummary =
    totals?.activeNonStrikerId ? totals.batters[totals.activeNonStrikerId] : null;
  const bowlerSummary =
    totals?.activeBowlerId ? totals.bowlers[totals.activeBowlerId] : null;

  const currentOver = totals
    ? totals.overs.find((o) => o.overIndex === totals.oversCompleted)
    : null;
  const recentBalls = currentOver
    ? currentOver.deliveries.slice(-6).map((d) => formatDeliveryToken(d))
    : [];

  let statusLine = `${match.format_label} · ${match.venue}`;
  if (totals?.requiredRuns !== null && totals?.requiredRuns !== undefined && totals.remainingBalls !== null) {
    statusLine = `Need ${totals.requiredRuns} off ${totals.remainingBalls}b`;
  } else if (totals?.isFreeHitNext) {
    statusLine = 'FREE HIT';
  }

  return {
    matchTitle: match.title,
    tournamentName: match.tournament?.name ?? 'LocalKhela Live',
    battingTeamName: battingTeam?.name ?? 'Team A',
    battingTeamShort: battingTeam?.short_name ?? 'TMA',
    bowlingTeamShort: bowlingTeam?.short_name ?? 'TMB',
    runs: totals?.totalRuns ?? 0,
    wickets: totals?.wickets ?? 0,
    oversDisplay: totals?.oversDisplay ?? '0.0',
    oversLimit: match.overs_limit,
    crr: totals ? totals.currentRunRate.toFixed(2) : '0.00',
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
    isSample: false,
  };
}

export function mapSampleToOverlayData(match: SampleMatch): OverlayScoreData {
  const battingTeam = match.teamB.isBatting ? match.teamB : match.teamA;
  const bowlingTeam = match.teamB.isBatting ? match.teamA : match.teamB;
  const striker = match.batters.find((b) => b.isStriker) ?? match.batters[0] ?? null;
  const nonStriker =
    match.batters.find((b) => b.id !== striker?.id && !b.dismissal) ?? match.batters[1] ?? null;
  const bowler = match.bowlers[0] ?? null;

  return {
    matchTitle: `${match.teamA.shortName} vs ${match.teamB.shortName}`,
    tournamentName: match.tournamentName,
    battingTeamName: battingTeam.name,
    battingTeamShort: battingTeam.shortName,
    bowlingTeamShort: bowlingTeam.shortName,
    runs: battingTeam.runs ?? 0,
    wickets: battingTeam.wickets ?? 0,
    oversDisplay: battingTeam.overs ?? '0.0',
    oversLimit: match.oversLimit,
    crr: (match.currentRunRate ?? 0).toFixed(2),
    target: match.target ?? null,
    statusLine: match.statusNote,
    striker: striker ? { name: striker.name, runs: striker.runs, balls: striker.balls } : null,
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
    isSample: true,
  };
}
