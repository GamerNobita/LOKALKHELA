import {
  formatDeliveryToken,
  type BatterInningsSummary,
  type Delivery,
  type FallOfWicket,
  type WicketType,
} from './scoring';
import type { Language } from '../i18n/translations';
import type { MatchRow, TeamRow } from '../types/database';

export type CommentaryFilter = 'all' | 'highlights' | 'extras';

export interface PaginationResult<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  hasPrev: boolean;
  hasNext: boolean;
}

export function paginateSlice<T>(
  allItems: readonly T[],
  page: number,
  pageSize: number
): PaginationResult<T> {
  const safeSize = Math.max(1, pageSize);
  const totalItems = allItems.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safeSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * safeSize;
  return {
    items: allItems.slice(start, start + safeSize),
    page: safePage,
    pageSize: safeSize,
    totalItems,
    totalPages,
    hasPrev: safePage > 1,
    hasNext: safePage < totalPages,
  };
}

export function filterDeliveriesForCommentary(
  deliveries: readonly Delivery[],
  filter: CommentaryFilter
): Delivery[] {
  const active = deliveries.filter((d) => !d.isVoided);
  if (filter === 'highlights') {
    return active.filter((d) => d.batRuns >= 4 || d.wicketType !== 'none');
  }
  if (filter === 'extras') {
    return active.filter((d) => d.extraType !== 'none' || d.extras > 0);
  }
  return active;
}

const WICKET_LABELS: Record<WicketType, { en: string; bn: string }> = {
  none: { en: '', bn: '' },
  bowled: { en: 'Bowled', bn: 'বোল্ড' },
  caught: { en: 'Caught', bn: 'ক্যাচ আউট' },
  lbw: { en: 'LBW', bn: 'এলবিডব্লিউ' },
  stumped: { en: 'Stumped', bn: 'স্টাম্পড' },
  hit_wicket: { en: 'Hit Wicket', bn: 'হিট উইকেট' },
  run_out: { en: 'Run Out', bn: 'রান আউট' },
  retired_hurt: { en: 'Retired Hurt', bn: 'আহত অবসর' },
  retired_out: { en: 'Retired Out', bn: 'রিটায়ার্ড আউট' },
  obstructing_field: { en: 'Obstructing the Field', bn: 'ফিল্ডিংয়ে বাধা' },
  timed_out: { en: 'Timed Out', bn: 'টাইমড আউট' },
};

export function generateDeliveryCommentary(
  delivery: Delivery,
  resolvePlayerName: (id: string) => string,
  language: Language = 'en'
): { overBall: string; token: string; headline: string; detail: string } {
  const bowler = resolvePlayerName(delivery.bowlerId);
  const striker = resolvePlayerName(delivery.strikerId);
  const token = formatDeliveryToken(delivery);
  const overBall = `${delivery.overIndex}.${delivery.legalBallCount}`;

  if (delivery.wicketType !== 'none') {
    const dismissedName = delivery.dismissedPlayerId
      ? resolvePlayerName(delivery.dismissedPlayerId)
      : striker;
    const wLabel = WICKET_LABELS[delivery.wicketType][language];
    return {
      overBall,
      token,
      headline: language === 'bn' ? `উইকেট! (${wLabel})` : `WICKET! (${wLabel})`,
      detail:
        language === 'bn'
          ? `${bowler} এর বলে ${dismissedName} আউট (${wLabel})।`
          : `${bowler} to ${striker}, OUT! ${dismissedName} dismissed (${wLabel}).`,
    };
  }

  if (delivery.extraType === 'wide') {
    return {
      overBall,
      token,
      headline: language === 'bn' ? 'ওয়াইড বল' : 'Wide',
      detail:
        language === 'bn'
          ? `${bowler} থেকে ${striker}-এর বিপক্ষে ওয়াইড, অতিরিক্ত ${delivery.extras} রান।`
          : `${bowler} to ${striker}, wide signaled (+${delivery.extras} extra).`,
    };
  }

  if (delivery.extraType === 'no_ball') {
    return {
      overBall,
      token,
      headline: language === 'bn' ? 'নো-বল (পরের বল ফ্রি-হিট)' : 'No-Ball (Free Hit Next)',
      detail:
        language === 'bn'
          ? `${bowler} এর নো-বল! ব্যাট থেকে ${delivery.batRuns} এবং মোট ${delivery.totalRuns} রান।`
          : `${bowler} oversteps — No-Ball! ${delivery.batRuns} bat runs, ${delivery.totalRuns} total. Free hit next.`,
    };
  }

  if (delivery.extraType === 'bye' || delivery.extraType === 'leg_bye') {
    const label =
      delivery.extraType === 'bye'
        ? language === 'bn'
          ? 'বাই'
          : 'Byes'
        : language === 'bn'
        ? 'লেগ বাই'
        : 'Leg Byes';
    return {
      overBall,
      token,
      headline: label,
      detail:
        language === 'bn'
          ? `${bowler} থেকে ${striker}, ${delivery.extras} ${label} রান।`
          : `${bowler} to ${striker}, ${delivery.extras} ${label.toLowerCase()}.`,
    };
  }

  if (delivery.extraType === 'penalty') {
    return {
      overBall,
      token,
      headline: language === 'bn' ? 'পেনাল্টি রান' : 'Penalty Runs',
      detail:
        language === 'bn'
          ? `ব্যাটিং দলকে ${delivery.extras} পেনাল্টি রান প্রদান করা হয়েছে।`
          : `${delivery.extras} penalty runs awarded to the batting side.`,
    };
  }

  if (delivery.batRuns === 6) {
    return {
      overBall,
      token,
      headline: language === 'bn' ? 'ছক্কা!' : 'SIX!',
      detail:
        language === 'bn'
          ? `${bowler} এর বলে ${striker} এর দারুণ ছক্কা! (৬ রান)`
          : `${bowler} to ${striker}, SIX! Launched cleanly over the rope.`,
    };
  }

  if (delivery.batRuns === 4) {
    return {
      overBall,
      token,
      headline: language === 'bn' ? 'চার!' : 'FOUR!',
      detail:
        language === 'bn'
          ? `${bowler} এর বলে ${striker} বাউন্ডারি মারলেন! (৪ রান)`
          : `${bowler} to ${striker}, FOUR! Driven cleanly to the boundary.`,
    };
  }

  if (delivery.batRuns === 0) {
    return {
      overBall,
      token,
      headline: language === 'bn' ? 'ডট বল' : 'Dot Ball',
      detail:
        language === 'bn'
          ? `${bowler} থেকে ${striker}, কোনো রান নেই।`
          : `${bowler} to ${striker}, no run.`,
    };
  }

  return {
    overBall,
    token,
    headline: language === 'bn' ? `${delivery.batRuns} রান` : `${delivery.batRuns} Run${delivery.batRuns > 1 ? 's' : ''}`,
    detail:
      language === 'bn'
        ? `${bowler} থেকে ${striker}, দৌড়ে ${delivery.batRuns} রান।`
        : `${bowler} to ${striker}, ${delivery.batRuns} run${delivery.batRuns > 1 ? 's' : ''}.`,
  };
}

export function formatDismissalLabel(
  batter: BatterInningsSummary,
  fallOfWickets: readonly FallOfWicket[],
  resolvePlayerName: (id: string) => string
): string {
  if (!batter.isOut) return 'not out';
  const fow = fallOfWickets.find((f) => f.dismissedPlayerId === batter.playerId);
  const bowlerName = fow ? resolvePlayerName(fow.bowlerId) : '';
  switch (batter.wicketType) {
    case 'bowled':
      return bowlerName ? `b ${bowlerName}` : 'bowled';
    case 'caught':
      return bowlerName ? `c & b ${bowlerName}` : 'caught';
    case 'lbw':
      return bowlerName ? `lbw b ${bowlerName}` : 'lbw';
    case 'stumped':
      return bowlerName ? `st b ${bowlerName}` : 'stumped';
    case 'hit_wicket':
      return bowlerName ? `hit wicket b ${bowlerName}` : 'hit wicket';
    case 'run_out':
      return 'run out';
    case 'retired_hurt':
      return 'retired hurt';
    case 'retired_out':
      return 'retired out';
    default:
      return batter.wicketType.replace('_', ' ');
  }
}

export interface TournamentStandingRow {
  teamId: string;
  teamName: string;
  shortName: string;
  played: number;
  won: number;
  lost: number;
  tiedOrNr: number;
  points: number;
}

export function computeTournamentStandings(
  matches: readonly MatchRow[],
  resultsByMatchId: Record<string, { winner_team_id: string | null; is_abandoned: boolean }>
): TournamentStandingRow[] {
  const table = new Map<string, TournamentStandingRow>();

  const ensureTeam = (team?: TeamRow, fallbackId?: string) => {
    const id = team?.id ?? fallbackId ?? '';
    if (!id) return null;
    if (!table.has(id)) {
      table.set(id, {
        teamId: id,
        teamName: team?.name ?? id,
        shortName: team?.short_name ?? id.slice(0, 3).toUpperCase(),
        played: 0,
        won: 0,
        lost: 0,
        tiedOrNr: 0,
        points: 0,
      });
    }
    return table.get(id)!;
  };

  for (const m of matches) {
    const teamA = ensureTeam(m.team_a, m.team_a_id);
    const teamB = ensureTeam(m.team_b, m.team_b_id);
    if (!teamA || !teamB) continue;

    if (m.status !== 'completed' && m.status !== 'abandoned') continue;
    const result = resultsByMatchId[m.id];

    teamA.played += 1;
    teamB.played += 1;

    if (!result || result.is_abandoned || !result.winner_team_id) {
      teamA.tiedOrNr += 1;
      teamB.tiedOrNr += 1;
      teamA.points += 1;
      teamB.points += 1;
    } else if (result.winner_team_id === m.team_a_id) {
      teamA.won += 1;
      teamA.points += 2;
      teamB.lost += 1;
    } else if (result.winner_team_id === m.team_b_id) {
      teamB.won += 1;
      teamB.points += 2;
      teamA.lost += 1;
    }
  }

  return Array.from(table.values()).sort(
    (a, b) => b.points - a.points || b.won - a.won || a.teamName.localeCompare(b.teamName)
  );
}
