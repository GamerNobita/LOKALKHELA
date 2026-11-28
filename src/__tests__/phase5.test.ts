import { describe, expect, it } from 'vitest';
import {
  computeTournamentStandings,
  filterDeliveriesForCommentary,
  formatDismissalLabel,
  generateDeliveryCommentary,
  paginateSlice,
} from '../lib/matchHistory';
import { buildPageSeoMeta } from '../components/seo/PageMetadata';
import {
  fetchPublicMatchesDirectory,
  fetchPublicPlayersDirectory,
  searchPublicDirectory,
} from '../services/publicService';
import type { Delivery } from '../lib/scoring';
import type { MatchRow } from '../types/database';

function makeDelivery(overrides: Partial<Delivery> & { sequenceNumber: number }): Delivery {
  return {
    matchId: 'm1',
    inningsId: 'i1',
    overIndex: 0,
    legalBallCount: 1,
    strikerId: 'p-bat1',
    nonStrikerId: 'p-bat2',
    bowlerId: 'p-bowl1',
    batRuns: 0,
    extras: 0,
    extraType: 'none',
    totalRuns: 0,
    isLegalDelivery: true,
    wicketType: 'none',
    dismissedPlayerId: null,
    timestamp: '2026-11-26T12:00:00Z',
    scorerId: 's1',
    idempotencyKey: `k-${overrides.sequenceNumber}`,
    isVoided: false,
    ...overrides,
  };
}

const names: Record<string, string> = {
  'p-bat1': 'Tanvir Hasan',
  'p-bat2': 'Rashedul Islam',
  'p-bowl1': 'Arifur Rahman',
};
const resolveName = (id: string) => names[id] ?? id;

describe('Phase 5: Public Match Pages, Ball-by-Ball History, Directory & SEO', () => {
  it('generates English and Bengali commentary for boundaries, extras, and wickets', () => {
    const six = makeDelivery({ sequenceNumber: 1, overIndex: 2, legalBallCount: 4, batRuns: 6, totalRuns: 6 });
    const enSix = generateDeliveryCommentary(six, resolveName, 'en');
    const bnSix = generateDeliveryCommentary(six, resolveName, 'bn');
    expect(enSix.overBall).toBe('2.4');
    expect(enSix.headline).toBe('SIX!');
    expect(enSix.detail).toContain('Tanvir Hasan');
    expect(bnSix.headline).toBe('ছক্কা!');

    const wkt = makeDelivery({
      sequenceNumber: 2,
      overIndex: 2,
      legalBallCount: 5,
      wicketType: 'bowled',
      dismissedPlayerId: 'p-bat1',
    });
    const enWkt = generateDeliveryCommentary(wkt, resolveName, 'en');
    expect(enWkt.token).toBe('W');
    expect(enWkt.detail).toContain('Bowled');
  });

  it('filters voided deliveries, highlights, and extras accurately', () => {
    const deliveries: Delivery[] = [
      makeDelivery({ sequenceNumber: 1, batRuns: 1, totalRuns: 1 }),
      makeDelivery({ sequenceNumber: 2, batRuns: 4, totalRuns: 4 }),
      makeDelivery({ sequenceNumber: 3, extraType: 'wide', extras: 1, totalRuns: 1, isLegalDelivery: false }),
      makeDelivery({ sequenceNumber: 4, batRuns: 6, totalRuns: 6, isVoided: true }),
    ];

    expect(filterDeliveriesForCommentary(deliveries, 'all')).toHaveLength(3);
    expect(filterDeliveriesForCommentary(deliveries, 'highlights')).toHaveLength(1);
    expect(filterDeliveriesForCommentary(deliveries, 'extras')).toHaveLength(1);
  });

  it('formats dismissal labels and paginates slices safely', () => {
    const label = formatDismissalLabel(
      {
        playerId: 'p-bat1',
        runs: 22,
        balls: 14,
        fours: 2,
        sixes: 1,
        strikeRate: 157.14,
        isOut: true,
        wicketType: 'bowled',
      },
      [
        {
          wicketNumber: 1,
          score: 34,
          oversDisplay: '3.2',
          overIndex: 3,
          legalBallCount: 2,
          dismissedPlayerId: 'p-bat1',
          bowlerId: 'p-bowl1',
          wicketType: 'bowled',
        },
      ],
      resolveName
    );
    expect(label).toBe('b Arifur Rahman');

    const paged = paginateSlice([1, 2, 3, 4, 5], 2, 2);
    expect(paged.items).toEqual([3, 4]);
    expect(paged.totalPages).toBe(3);
    expect(paged.hasPrev).toBe(true);
    expect(paged.hasNext).toBe(true);
  });

  it('computes tournament standings points accurately', () => {
    const matches: MatchRow[] = [
      {
        id: 'm1',
        tournament_id: 't1',
        title: 'A vs B',
        format_label: 'T10',
        overs_limit: 10,
        players_per_side: 11,
        team_a_id: 'ta',
        team_b_id: 'tb',
        venue: 'Ground 1',
        scheduled_at: '2026-11-26T10:00:00Z',
        status: 'completed',
        toss_winner_team_id: null,
        toss_decision: null,
        is_public: true,
        version: 1,
        team_a: { id: 'ta', name: 'Alpha', short_name: 'ALP', city: 'Dhaka', logo_url: null, primary_color: '#15803D', created_at: '' },
        team_b: { id: 'tb', name: 'Beta', short_name: 'BET', city: 'Cumilla', logo_url: null, primary_color: '#15803D', created_at: '' },
      },
      {
        id: 'm2',
        tournament_id: 't1',
        title: 'A vs B Return',
        format_label: 'T10',
        overs_limit: 10,
        players_per_side: 11,
        team_a_id: 'ta',
        team_b_id: 'tb',
        venue: 'Ground 1',
        scheduled_at: '2026-11-27T10:00:00Z',
        status: 'abandoned',
        toss_winner_team_id: null,
        toss_decision: null,
        is_public: true,
        version: 1,
        team_a: { id: 'ta', name: 'Alpha', short_name: 'ALP', city: 'Dhaka', logo_url: null, primary_color: '#15803D', created_at: '' },
        team_b: { id: 'tb', name: 'Beta', short_name: 'BET', city: 'Cumilla', logo_url: null, primary_color: '#15803D', created_at: '' },
      },
    ];

    const standings = computeTournamentStandings(matches, {
      m1: { winner_team_id: 'ta', is_abandoned: false },
      m2: { winner_team_id: null, is_abandoned: true },
    });

    expect(standings[0]).toMatchObject({ teamId: 'ta', played: 2, won: 1, tiedOrNr: 1, points: 3 });
    expect(standings[1]).toMatchObject({ teamId: 'tb', played: 2, lost: 1, tiedOrNr: 1, points: 1 });
  });

  it('builds canonical SEO metadata and serves public directory data in unconfigured sample mode', async () => {
    const seo = buildPageSeoMeta(
      'Gomti Strikers vs Meghna Royals',
      'Live scorecard and commentary.',
      '/match/123',
      'https://localkhela.pages.dev/'
    );
    expect(seo.fullTitle).toBe('Gomti Strikers vs Meghna Royals | LocalKhela');
    expect(seo.canonicalUrl).toBe('https://localkhela.pages.dev/match/123');

    const matchesRes = await fetchPublicMatchesDirectory({ filter: 'live', page: 1, pageSize: 5 });
    expect(matchesRes.isSampleData).toBe(true);
    expect(matchesRes.items.length).toBeGreaterThanOrEqual(1);

    const playersRes = await fetchPublicPlayersDirectory('Tanvir');
    expect(playersRes.players.some((p) => p.full_name.includes('Tanvir'))).toBe(true);

    const searchRes = await searchPublicDirectory('Cumilla');
    expect(searchRes.matches.length).toBeGreaterThanOrEqual(1);
    expect(searchRes.tournaments.length).toBeGreaterThanOrEqual(1);
  });
});
