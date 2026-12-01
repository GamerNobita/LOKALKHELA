import fs from 'fs';
import path from 'path';
import { describe, expect, it, vi } from 'vitest';
import {
  canUserManagePlayer,
  canUserManageTeam,
  deriveShortName,
  detectDuplicatePlayers,
  PlayerInputSchema,
  sanitizeOptionalHttpUrl,
  TeamInputSchema,
} from '../lib/teamValidation';
import {
  getActivePlayingPlayersForTeam,
  MAX_IMPACT_CANDIDATES_PER_TEAM,
  parseMatchRulesConfig,
  validateImpactSubstitution,
  validateMatchSquadNominations,
  validateTeamSquadSelection,
} from '../lib/impactPlayer';
import {
  buildNextDelivery,
  calculateInningsTotal,
  calculateMatchResult,
  canBowlerBowlOver,
  formatDeliveryToken,
  validateDelivery,
  type Delivery,
} from '../lib/scoring';
import {
  enqueuePendingDelivery,
  loadPendingQueue,
  reconcilePendingQueue,
} from '../lib/offlineScoringQueue';
import {
  CreateMatchInputSchema,
  type MatchSquadMemberRow,
  type MatchSubstitutionRow,
  type PlayerRow,
} from '../types/database';
import { TRANSLATIONS } from '../i18n/translations';

const ROOT = process.cwd();

const TEAM_A_ID = '11111111-1111-4111-8111-111111111111';
const TEAM_B_ID = '22222222-2222-4222-8222-222222222222';
const MATCH_ID = '33333333-3333-4333-8333-333333333333';
const USER_OWNER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_OTHER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function makePlayer(overrides: Partial<PlayerRow> & { id: string; full_name: string }): PlayerRow {
  return {
    team_id: TEAM_A_ID,
    playing_role: 'all_rounder',
    batting_style: 'Right-hand bat',
    bowling_style: 'Right-arm medium',
    jersey_number: null,
    photo_url: null,
    linked_profile_id: null,
    created_by: USER_OWNER,
    is_active: true,
    ...overrides,
  };
}

describe('1. Easy Team Creation & Standalone Players (No Auth Account Required)', () => {
  it('validates team creation and supports roster-only players with linked_profile_id = null', () => {
    const teamParsed = TeamInputSchema.parse({
      name: 'Dhaka Tigers',
      short_name: 'dht',
      city: 'Dhaka',
      logo_url: 'https://example.com/logo.png',
      primary_color: '#15803D',
      description: 'Neighborhood cricket club',
    });
    expect(teamParsed.short_name).toBe('DHT');
    expect(teamParsed.logo_url).toBe('https://example.com/logo.png');

    // Roster-only player without any auth account or linked_profile_id
    const unregisteredPlayer = PlayerInputSchema.parse({
      team_id: TEAM_A_ID,
      full_name: 'Mehedi Hasan',
      jersey_number: 7,
      playing_role: 'batter',
      batting_style: 'Right-hand bat',
      bowling_style: null,
      photo_url: '',
    });
    expect(unregisteredPlayer.linked_profile_id).toBeNull();
    expect(unregisteredPlayer.photo_url).toBeNull();

    // Optionally linked registered user remains distinct entity
    const registeredPlayer = PlayerInputSchema.parse({
      team_id: TEAM_A_ID,
      full_name: 'Shakib Rahman',
      jersey_number: 75,
      playing_role: 'all_rounder',
      linked_profile_id: USER_OWNER,
    });
    expect(registeredPlayer.linked_profile_id).toBe(USER_OWNER);
  });

  it('rejects unsafe image URLs and derives short names cleanly', () => {
    expect(() => sanitizeOptionalHttpUrl('javascript:alert(1)')).toThrow();
    expect(sanitizeOptionalHttpUrl('  https://cdn.example.com/p.jpg  ')).toBe(
      'https://cdn.example.com/p.jpg'
    );
    expect(deriveShortName('Sylhet Royals XI')).toBe('SRX');
  });

  it('detects duplicate player names (case/whitespace insensitive) and duplicate jersey numbers', () => {
    const existing: PlayerRow[] = [
      makePlayer({ id: 'p-1', full_name: 'Tanvir Hasan', jersey_number: 10 }),
      makePlayer({ id: 'p-2', full_name: 'Arif Mia', jersey_number: 18 }),
      makePlayer({ id: 'p-inactive', full_name: 'Former Player', jersey_number: 99, is_active: false }),
    ];

    const dupName = detectDuplicatePlayers(existing, '  tanvir   hasan ', 12);
    expect(dupName.hasDuplicateName).toBe(true);

    const dupJersey = detectDuplicatePlayers(existing, 'New Batter', 18);
    expect(dupJersey.hasDuplicateJersey).toBe(true);

    // Editing same player excludes self from duplicate error
    const editSelf = detectDuplicatePlayers(existing, 'Tanvir Hasan', 10, 'p-1');
    expect(editSelf.hasDuplicateName).toBe(false);
    expect(editSelf.hasDuplicateJersey).toBe(false);

    // Inactive player can be re-added without duplicate block
    const reuseInactive = detectDuplicatePlayers(existing, 'Former Player', 99);
    expect(reuseInactive.hasDuplicateName).toBe(false);
  });

  it('enforces team & player management ownership isolation', () => {
    const team = { created_by: USER_OWNER };
    const player = { created_by: USER_OWNER, team_id: TEAM_A_ID };

    expect(canUserManageTeam(team, USER_OWNER)).toBe(true);
    expect(canUserManageTeam(team, USER_OTHER)).toBe(false);
    expect(canUserManageTeam(team, null)).toBe(false);

    expect(canUserManagePlayer(player, team, USER_OWNER)).toBe(true);
    expect(canUserManagePlayer(player, team, USER_OTHER)).toBe(false);
    expect(canUserManagePlayer(player, team, USER_OTHER, true)).toBe(true);
  });
});

describe('2. Match Creation Validation & Squad Rules', () => {
  it('supports T10, T20, ODI, Test, and Custom overs formats while rejecting same-team matches', () => {
    const t20 = CreateMatchInputSchema.parse({
      title: 'Tigers vs Lions Night Cup',
      format_label: 'T20',
      match_format: 'T20',
      overs_limit: 20,
      players_per_side: 11,
      team_a_id: TEAM_A_ID,
      team_b_id: TEAM_B_ID,
      venue: 'Mirpur Ground',
      scheduled_at: '2026-12-15T14:00:00.000Z',
    });
    expect(t20.match_format).toBe('T20');

    const testMatch = CreateMatchInputSchema.parse({
      title: 'Club 4-Day Test',
      format_label: 'Test',
      match_format: 'Test',
      overs_limit: 450,
      players_per_side: 11,
      team_a_id: TEAM_A_ID,
      team_b_id: TEAM_B_ID,
      venue: 'District Stadium',
      scheduled_at: '2026-12-20T09:00:00.000Z',
    });
    expect(testMatch.overs_limit).toBe(450);

    const sameTeam = CreateMatchInputSchema.safeParse({
      title: 'Invalid Derby',
      format_label: 'T10',
      match_format: 'T10',
      overs_limit: 10,
      players_per_side: 11,
      team_a_id: TEAM_A_ID,
      team_b_id: TEAM_A_ID,
      venue: 'Ground 1',
      scheduled_at: '2026-12-15T14:00:00.000Z',
    });
    expect(sameTeam.success).toBe(false);
  });
});

describe('3. Impact Player System (Max 5 Candidates, Configurable Limits & Eligibility)', () => {
  it('enforces maximum 5 Impact Player candidates and prevents cross-role overlaps', () => {
    expect(MAX_IMPACT_CANDIDATES_PER_TEAM).toBe(5);

    const tooManyCandidates = validateTeamSquadSelection({
      teamName: 'Dhaka Tigers',
      playersPerSide: 11,
      impactPlayerEnabled: true,
      draft: {
        playingXiIds: ['p1', 'p2', 'p3'],
        substituteIds: [],
        impactCandidateIds: ['i1', 'i2', 'i3', 'i4', 'i5', 'i6'],
      },
    });
    expect(tooManyCandidates.valid).toBe(false);
    expect(tooManyCandidates.errors[0]).toContain('Maximum 5 Impact Player candidates');

    const overlap = validateMatchSquadNominations({
      playersPerSide: 11,
      impactPlayerEnabled: true,
      teamAName: 'Team A',
      teamBName: 'Team B',
      teamA: {
        playingXiIds: ['shared-player'],
        substituteIds: [],
        impactCandidateIds: ['a-imp-1'],
      },
      teamB: {
        playingXiIds: ['b1'],
        substituteIds: [],
        impactCandidateIds: ['shared-player'],
      },
    });
    expect(overlap.valid).toBe(false);
  });

  it('enforces default 1-per-team limit, configurable limit, crease guard, Super Over block, and duplicate prevention', () => {
    const baseSquad: MatchSquadMemberRow[] = [
      {
        id: 'sq-1',
        match_id: MATCH_ID,
        team_id: TEAM_A_ID,
        player_id: 'a-xi-1',
        squad_role: 'playing_xi',
        batting_order: 1,
        is_captain: true,
        is_wicket_keeper: false,
      },
      {
        id: 'sq-2',
        match_id: MATCH_ID,
        team_id: TEAM_A_ID,
        player_id: 'a-xi-2',
        squad_role: 'playing_xi',
        batting_order: 2,
        is_captain: false,
        is_wicket_keeper: false,
      },
      {
        id: 'sq-3',
        match_id: MATCH_ID,
        team_id: TEAM_A_ID,
        player_id: 'a-imp-1',
        squad_role: 'impact_candidate',
        batting_order: null,
        is_captain: false,
        is_wicket_keeper: false,
      },
      {
        id: 'sq-4',
        match_id: MATCH_ID,
        team_id: TEAM_A_ID,
        player_id: 'a-imp-2',
        squad_role: 'impact_candidate',
        batting_order: null,
        is_captain: false,
        is_wicket_keeper: false,
      },
    ];

    const rules1 = parseMatchRulesConfig({ impactPlayerEnabled: true, maxImpactSubsPerTeam: 1 });

    // Valid substitution
    const ok = validateImpactSubstitution({
      matchStatus: 'live',
      rulesConfig: rules1,
      squadMembers: baseSquad,
      existingSubstitutions: [],
      teamId: TEAM_A_ID,
      playerOutId: 'a-xi-2',
      playerInId: 'a-imp-1',
      isAuthorizedScorer: true,
      activeCreasePlayerIds: ['a-xi-1'],
    });
    expect(ok.valid).toBe(true);

    // Guard against replacing an active batter currently at the crease
    const creaseBlocked = validateImpactSubstitution({
      matchStatus: 'live',
      rulesConfig: rules1,
      squadMembers: baseSquad,
      existingSubstitutions: [],
      teamId: TEAM_A_ID,
      playerOutId: 'a-xi-1',
      playerInId: 'a-imp-1',
      isAuthorizedScorer: true,
      activeCreasePlayerIds: ['a-xi-1'],
    });
    expect(creaseBlocked.valid).toBe(false);

    // Block in Super Over
    const superOverBlocked = validateImpactSubstitution({
      matchStatus: 'live',
      isSuperOver: true,
      rulesConfig: rules1,
      squadMembers: baseSquad,
      existingSubstitutions: [],
      teamId: TEAM_A_ID,
      playerOutId: 'a-xi-2',
      playerInId: 'a-imp-1',
      isAuthorizedScorer: true,
    });
    expect(superOverBlocked.valid).toBe(false);

    // Block second substitution under IPL-style 1/team rule
    const firstSub: MatchSubstitutionRow = {
      id: 'sub-1',
      match_id: MATCH_ID,
      innings_id: 'inn-1',
      team_id: TEAM_A_ID,
      player_out_id: 'a-xi-2',
      player_in_id: 'a-imp-1',
      substitution_type: 'impact_player',
      over_index: 4,
      legal_ball_count: 2,
      reason: 'Tactical bowling sub',
      actor_id: USER_OWNER,
      created_at: '2026-12-01T10:00:00Z',
    };

    const secondUnderLimit1 = validateImpactSubstitution({
      matchStatus: 'live',
      rulesConfig: rules1,
      squadMembers: baseSquad.map((m) =>
        m.player_id === 'a-xi-2'
          ? { ...m, squad_role: 'impact_out' }
          : m.player_id === 'a-imp-1'
          ? { ...m, squad_role: 'impact_in' }
          : m
      ),
      existingSubstitutions: [firstSub],
      teamId: TEAM_A_ID,
      playerOutId: 'a-xi-1',
      playerInId: 'a-imp-2',
      isAuthorizedScorer: true,
    });
    expect(secondUnderLimit1.valid).toBe(false);

    // Allow second substitution when tournament rules configure limit = 2
    const rules2 = parseMatchRulesConfig({ impactPlayerEnabled: true, maxImpactSubsPerTeam: 2 });
    const updatedSquad: MatchSquadMemberRow[] = baseSquad.map((m) =>
      m.player_id === 'a-xi-2'
        ? { ...m, squad_role: 'impact_out' }
        : m.player_id === 'a-imp-1'
        ? { ...m, squad_role: 'impact_in' }
        : m
    );
    const secondUnderLimit2 = validateImpactSubstitution({
      matchStatus: 'live',
      rulesConfig: rules2,
      squadMembers: updatedSquad,
      existingSubstitutions: [firstSub],
      teamId: TEAM_A_ID,
      playerOutId: 'a-xi-1',
      playerInId: 'a-imp-2',
      isAuthorizedScorer: true,
    });
    expect(secondUnderLimit2.valid).toBe(true);

    // Active playing roster reflects impact_in and excludes impact_out
    const rosterPlayers = [
      makePlayer({ id: 'a-xi-1', full_name: 'XI 1' }),
      makePlayer({ id: 'a-xi-2', full_name: 'XI 2' }),
      makePlayer({ id: 'a-imp-1', full_name: 'Impact 1' }),
      makePlayer({ id: 'a-imp-2', full_name: 'Impact 2' }),
    ];
    const activeRoster = getActivePlayingPlayersForTeam(rosterPlayers, updatedSquad, TEAM_A_ID);
    expect(activeRoster.map((p) => p.id)).toEqual(['a-xi-1', 'a-imp-1']);
  });
});

describe('4. Cricket Scoring Engine Audit (Laws, Edge Cases & Super Overs)', () => {
  it('handles No-Ball + Byes / Leg-Byes without charging bowler conceded runs', () => {
    const nbBye = buildNextDelivery({
      existingDeliveries: [],
      matchId: MATCH_ID,
      inningsId: 'inn-1',
      strikerId: 'bat-1',
      nonStrikerId: 'bat-2',
      bowlerId: 'bowl-1',
      batRuns: 0,
      extras: 1,
      extraType: 'no_ball',
      subExtraType: 'bye',
      subExtras: 2,
      wicketType: 'none',
      dismissedPlayerId: null,
      scorerId: USER_OWNER,
      idempotencyKey: 'nb-bye-1',
    });

    expect(nbBye.totalRuns).toBe(3);
    expect(nbBye.isLegalDelivery).toBe(false);
    expect(formatDeliveryToken(nbBye)).toBe('NB+B2');

    const totals = calculateInningsTotal([nbBye], { oversLimit: 10, powerplayOvers: 3 });
    expect(totals.totalRuns).toBe(3);
    expect(totals.extras.noBalls).toBe(1);
    expect(totals.extras.byes).toBe(2);
    expect(totals.extras.total).toBe(3);
    expect(totals.bowlers['bowl-1'].runsConceded).toBe(1); // Only the 1 NB penalty, NOT the 2 byes
    expect(totals.isFreeHitNext).toBe(true);
    expect(totals.isPowerplayActive).toBe(true);

    // Wide does not consume the active free hit
    const wideOnFh = buildNextDelivery({
      existingDeliveries: [nbBye],
      matchId: MATCH_ID,
      inningsId: 'inn-1',
      strikerId: 'bat-1',
      nonStrikerId: 'bat-2',
      bowlerId: 'bowl-1',
      batRuns: 0,
      extras: 1,
      extraType: 'wide',
      wicketType: 'none',
      dismissedPlayerId: null,
      scorerId: USER_OWNER,
      idempotencyKey: 'wd-fh-2',
    });
    const afterWide = calculateInningsTotal([nbBye, wideOnFh], { oversLimit: 10, powerplayOvers: 3 });
    expect(afterWide.isFreeHitNext).toBe(true);

    // Bowler wicket is rejected while free hit is active
    expect(() =>
      buildNextDelivery({
        existingDeliveries: [nbBye, wideOnFh],
        matchId: MATCH_ID,
        inningsId: 'inn-1',
        strikerId: 'bat-1',
        nonStrikerId: 'bat-2',
        bowlerId: 'bowl-1',
        batRuns: 0,
        extras: 0,
        extraType: 'none',
        wicketType: 'bowled',
        dismissedPlayerId: 'bat-1',
        scorerId: USER_OWNER,
        idempotencyKey: 'fh-illegal-wkt',
      })
    ).toThrow(/free hit/i);
  });

  it('resolves Run-Out end selection (striker_end vs non_striker_end) & over-end rotation accurately', () => {
    // Non-striker run out at striker_end while running a single: replacement should be at striker_end!
    const d1 = buildNextDelivery({
      existingDeliveries: [],
      matchId: MATCH_ID,
      inningsId: 'inn-1',
      strikerId: 'bat-1',
      nonStrikerId: 'bat-2',
      bowlerId: 'bowl-1',
      batRuns: 1,
      extras: 0,
      extraType: 'none',
      wicketType: 'run_out',
      dismissedPlayerId: 'bat-2',
      dismissedEnd: 'striker_end',
      replacementBatterId: 'bat-3',
      scorerId: USER_OWNER,
      idempotencyKey: 'ro-1',
    });
    const tot = calculateInningsTotal([d1]);
    expect(tot.activeStrikerId).toBe('bat-3');
    expect(tot.activeNonStrikerId).toBe('bat-1');
    expect(tot.fallOfWickets[0].dismissedEnd).toBe('striker_end');
  });

  it('allows Retired Hurt batters to return later while counting Retired Out as a team wicket', () => {
    const hurtBall = buildNextDelivery({
      existingDeliveries: [],
      matchId: MATCH_ID,
      inningsId: 'inn-1',
      strikerId: 'bat-1',
      nonStrikerId: 'bat-2',
      bowlerId: 'bowl-1',
      batRuns: 0,
      extras: 0,
      extraType: 'none',
      wicketType: 'retired_hurt',
      dismissedPlayerId: 'bat-1',
      replacementBatterId: 'bat-3',
      scorerId: USER_OWNER,
      idempotencyKey: 'rh-1',
    });
    const afterHurt = calculateInningsTotal([hurtBall]);
    expect(afterHurt.wickets).toBe(0);
    expect(afterHurt.retiredHurtPlayerIds).toEqual(['bat-1']);
    expect(afterHurt.batters['bat-1'].isRetiredHurt).toBe(true);

    // Retired hurt batter returns later and hits a 4
    const returnBall = buildNextDelivery({
      existingDeliveries: [hurtBall],
      matchId: MATCH_ID,
      inningsId: 'inn-1',
      strikerId: 'bat-1',
      nonStrikerId: 'bat-2',
      bowlerId: 'bowl-1',
      batRuns: 4,
      extras: 0,
      extraType: 'none',
      wicketType: 'none',
      dismissedPlayerId: null,
      scorerId: USER_OWNER,
      idempotencyKey: 'rh-return-2',
    });
    const afterReturn = calculateInningsTotal([hurtBall, returnBall]);
    expect(afterReturn.batters['bat-1'].isRetiredHurt).toBe(false);
    expect(afterReturn.batters['bat-1'].runs).toBe(4);
    expect(afterReturn.retiredHurtPlayerIds).toEqual([]);

    // Retired out IS a team wicket
    const retiredOutBall = buildNextDelivery({
      existingDeliveries: [hurtBall, returnBall],
      matchId: MATCH_ID,
      inningsId: 'inn-1',
      strikerId: 'bat-2',
      nonStrikerId: 'bat-1',
      bowlerId: 'bowl-1',
      batRuns: 0,
      extras: 0,
      extraType: 'none',
      wicketType: 'retired_out',
      dismissedPlayerId: 'bat-2',
      scorerId: USER_OWNER,
      idempotencyKey: 'ro-out-3',
    });
    const afterRetOut = calculateInningsTotal([hurtBall, returnBall, retiredOutBall]);
    expect(afterRetOut.wickets).toBe(1);
    expect(afterRetOut.batters['bat-2'].isOut).toBe(true);
  });

  it('completes Super Over at 2 wickets and resolves tied matches via Super Over winner', () => {
    const soW1 = buildNextDelivery({
      existingDeliveries: [],
      matchId: MATCH_ID,
      inningsId: 'so-1',
      strikerId: 'a1',
      nonStrikerId: 'a2',
      bowlerId: 'b1',
      batRuns: 0,
      extras: 0,
      extraType: 'none',
      wicketType: 'bowled',
      dismissedPlayerId: 'a1',
      replacementBatterId: 'a3',
      scorerId: USER_OWNER,
      idempotencyKey: 'so-w1',
    });
    const soW2 = buildNextDelivery({
      existingDeliveries: [soW1],
      matchId: MATCH_ID,
      inningsId: 'so-1',
      strikerId: 'a3',
      nonStrikerId: 'a2',
      bowlerId: 'b1',
      batRuns: 0,
      extras: 0,
      extraType: 'none',
      wicketType: 'caught',
      dismissedPlayerId: 'a3',
      scorerId: USER_OWNER,
      idempotencyKey: 'so-w2',
    });
    const soTotals1 = calculateInningsTotal([soW1, soW2], { isSuperOver: true, playersPerSide: 11 });
    expect(soTotals1.isCompleted).toBe(true);
    expect(soTotals1.completionReason).toBe('all_out');

    // Super over chase scores 4 runs to win
    const soChaseBall = buildNextDelivery({
      existingDeliveries: [],
      matchId: MATCH_ID,
      inningsId: 'so-2',
      strikerId: 'b1',
      nonStrikerId: 'b2',
      bowlerId: 'a1',
      batRuns: 4,
      extras: 0,
      extraType: 'none',
      wicketType: 'none',
      dismissedPlayerId: null,
      scorerId: USER_OWNER,
      idempotencyKey: 'so-chase-1',
    });
    const soTotals2 = calculateInningsTotal([soChaseBall], {
      isSuperOver: true,
      target: 1,
      playersPerSide: 11,
    });
    expect(soTotals2.isCompleted).toBe(true);
    expect(soTotals2.completionReason).toBe('target_achieved');

    const reg1 = calculateInningsTotal([], { oversLimit: 10, isDeclared: true });
    const reg2 = calculateInningsTotal([], { oversLimit: 10, isDeclared: true });
    const outcome = calculateMatchResult({
      team1Id: TEAM_A_ID,
      team1Name: 'Team A',
      team2Id: TEAM_B_ID,
      team2Name: 'Team B',
      innings1: reg1,
      innings2: reg2,
      superOvers: [
        {
          team1Id: TEAM_A_ID,
          team1Name: 'Team A',
          team2Id: TEAM_B_ID,
          team2Name: 'Team B',
          innings1: soTotals1,
          innings2: soTotals2,
        },
      ],
    });
    expect(outcome.decidedBySuperOver).toBe(true);
    expect(outcome.winnerTeamId).toBe(TEAM_B_ID);
    expect(outcome.summary).toContain('Super Over');
  });

  it('respects consecutive-over bowler rule and tournament override flag', () => {
    const over0Deliveries: Delivery[] = [];
    for (let i = 0; i < 6; i += 1) {
      over0Deliveries.push(
        buildNextDelivery({
          existingDeliveries: over0Deliveries,
          matchId: MATCH_ID,
          inningsId: 'inn-bowler',
          strikerId: 'bat-1',
          nonStrikerId: 'bat-2',
          bowlerId: 'bowl-1',
          batRuns: 0,
          extras: 0,
          extraType: 'none',
          wicketType: 'none',
          dismissedPlayerId: null,
          scorerId: USER_OWNER,
          idempotencyKey: `ov0-${i}`,
        })
      );
    }
    expect(canBowlerBowlOver(over0Deliveries, 'bowl-1', 1, false)).toBe(false);
    expect(canBowlerBowlOver(over0Deliveries, 'bowl-1', 1, true)).toBe(true);
  });
});

describe('5. Offline Scoring Consistency & Validation', () => {
  it('queues and reconciles deliveries including run-out end and no-ball subExtras', async () => {
    const store = new Map<string, string>();
    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window: unknown }).window = {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, val: string) => {
          store.set(key, val);
        },
        removeItem: (key: string) => {
          store.delete(key);
        },
      },
    };

    try {
      const inningsId = 'offline-test-inn';
      const d1 = buildNextDelivery({
        existingDeliveries: [],
        matchId: MATCH_ID,
        inningsId,
        strikerId: 'bat-1',
        nonStrikerId: 'bat-2',
        bowlerId: 'bowl-1',
        batRuns: 0,
        extras: 1,
        extraType: 'no_ball',
        subExtraType: 'leg_bye',
        subExtras: 1,
        wicketType: 'run_out',
        dismissedPlayerId: 'bat-2',
        dismissedEnd: 'non_striker_end',
        scorerId: USER_OWNER,
        idempotencyKey: 'off-del-1',
      });

      expect(validateDelivery(d1).valid).toBe(true);
      const queued = enqueuePendingDelivery(inningsId, d1);
      expect(queued).toHaveLength(1);
      expect(loadPendingQueue(inningsId)[0].delivery.dismissedEnd).toBe('non_striker_end');
      expect(loadPendingQueue(inningsId)[0].delivery.subExtras).toBe(1);

      const commitSpy = vi.fn().mockResolvedValue({
        status: 'committed' as const,
        newVersion: 2,
      });

      const reconciled = await reconcilePendingQueue({
        inningsId,
        initialVersion: 1,
        confirmedDeliveries: [],
        commitFn: commitSpy,
      });

      expect(reconciled.syncedCount).toBe(1);
      expect(reconciled.remainingQueue).toEqual([]);
      expect(reconciled.latestVersion).toBe(2);
      expect(commitSpy).toHaveBeenCalledWith(
        expect.objectContaining({ idempotencyKey: 'off-del-1' }),
        1
      );
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window: unknown }).window = prevWindow;
      }
    }
  });
});

describe('6. Migration 007 Security, RLS, Translations & Feature Preservation QA', () => {
  it('verifies migration 007 SQL defines RLS, SECURITY DEFINER RPCs, server scoring checks, and nullable linked_profile_id', () => {
    const sqlPath = path.resolve(ROOT, 'supabase/migrations/007_teams_impact_and_scoring_audit.sql');
    expect(fs.existsSync(sqlPath)).toBe(true);
    const sql = fs.readFileSync(sqlPath, 'utf8');

    expect(sql).toContain('ALTER TABLE public.match_squad_members ENABLE ROW LEVEL SECURITY');
    expect(sql).toContain('ALTER TABLE public.match_substitutions ENABLE ROW LEVEL SECURITY');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.perform_impact_substitution');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.transfer_player_between_teams');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.validate_delivery_payload');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.verify_delivery_participants');
    expect(sql).toContain('SET search_path = public, auth');
    expect(sql).toContain('linked_profile_id UUID REFERENCES public.profiles(id)');
    expect(sql).not.toMatch(/INSERT INTO auth\.users/i);
  });

  it('maintains strict English & Bangla translation key parity', () => {
    const enKeys = Object.keys(TRANSLATIONS.en).sort();
    const bnKeys = Object.keys(TRANSLATIONS.bn).sort();
    expect(enKeys).toEqual(bnKeys);
  });
});
