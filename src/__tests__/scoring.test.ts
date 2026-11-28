import { beforeEach, describe, expect, it } from 'vitest';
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
  pruneConfirmedFromQueue,
  reconcilePendingQueue,
  savePendingQueue,
} from '../lib/offlineScoringQueue';

function makeDelivery(overrides: Partial<Delivery> & { sequenceNumber: number }): Delivery {
  return {
    matchId: 'match-1',
    inningsId: 'inn-1',
    overIndex: 0,
    legalBallCount: 1,
    strikerId: 'p1',
    nonStrikerId: 'p2',
    bowlerId: 'b1',
    batRuns: 0,
    extras: 0,
    extraType: 'none',
    totalRuns: 0,
    isLegalDelivery: true,
    wicketType: 'none',
    dismissedPlayerId: null,
    timestamp: '2026-11-26T12:00:00Z',
    scorerId: 'scorer-1',
    idempotencyKey: `key-${overrides.sequenceNumber}`,
    ...overrides,
  };
}

describe('Phase 3: Cricket Scoring Engine & Consistency Suite', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, 'window', {
      value: {
        localStorage: {
          getItem: (k: string) => store.get(k) ?? null,
          setItem: (k: string, v: string) => store.set(k, v),
          removeItem: (k: string) => store.delete(k),
        },
      },
      configurable: true,
    });
  });

  it('1. calculates basic batting runs (0, 1, 2, 3, 4, 5, 6) and overthrows', () => {
    const deliveries: Delivery[] = [
      makeDelivery({ sequenceNumber: 1, batRuns: 0, totalRuns: 0 }),
      makeDelivery({ sequenceNumber: 2, legalBallCount: 2, batRuns: 1, totalRuns: 1 }),
      makeDelivery({ sequenceNumber: 3, legalBallCount: 3, strikerId: 'p2', nonStrikerId: 'p1', batRuns: 2, totalRuns: 2 }),
      makeDelivery({ sequenceNumber: 4, legalBallCount: 4, strikerId: 'p2', nonStrikerId: 'p1', batRuns: 3, totalRuns: 3 }),
      makeDelivery({ sequenceNumber: 5, legalBallCount: 5, strikerId: 'p1', nonStrikerId: 'p2', batRuns: 4, totalRuns: 4 }),
      // 1 run + 4 overthrow = 5 bat runs
      makeDelivery({ sequenceNumber: 6, legalBallCount: 6, strikerId: 'p1', nonStrikerId: 'p2', batRuns: 5, totalRuns: 5 }),
      makeDelivery({ sequenceNumber: 7, overIndex: 1, legalBallCount: 1, strikerId: 'p2', nonStrikerId: 'p1', bowlerId: 'b2', batRuns: 6, totalRuns: 6 }),
    ];

    const totals = calculateInningsTotal(deliveries);
    expect(totals.totalRuns).toBe(21);
    expect(totals.legalBalls).toBe(7);
    expect(totals.oversDisplay).toBe('1.1');
    expect(totals.fours).toBe(1);
    expect(totals.sixes).toBe(1);
    expect(totals.batters.p1.runs).toBe(10); // 1 + 4 + 5
    expect(totals.batters.p2.runs).toBe(11); // 2 + 3 + 6
  });

  it('2. handles wide deliveries without incrementing legal balls or batter balls faced', () => {
    const d1 = makeDelivery({
      sequenceNumber: 1,
      legalBallCount: 0,
      extras: 2, // 1 wide + 1 run crossed
      extraType: 'wide',
      totalRuns: 2,
      isLegalDelivery: false,
    });
    expect(validateDelivery(d1).valid).toBe(true);
    expect(formatDeliveryToken(d1)).toBe('WD+1');

    const totals = calculateInningsTotal([d1]);
    expect(totals.totalRuns).toBe(2);
    expect(totals.legalBalls).toBe(0);
    expect(totals.extras.wides).toBe(2);
    expect(totals.batters.p1.balls).toBe(0);
    expect(totals.bowlers.b1.runsConceded).toBe(2);
    // 1 run crossed on wide rotates strike
    expect(totals.activeStrikerId).toBe('p2');
  });

  it('3. handles no-balls with bat runs, free hit trigger, and bowler dismissal restriction', () => {
    const nb = makeDelivery({
      sequenceNumber: 1,
      legalBallCount: 0,
      batRuns: 4,
      extras: 1,
      extraType: 'no_ball',
      totalRuns: 5,
      isLegalDelivery: false,
    });
    expect(formatDeliveryToken(nb)).toBe('NB+4');

    const invalidDismissal = makeDelivery({
      sequenceNumber: 2,
      legalBallCount: 0,
      extras: 1,
      extraType: 'no_ball',
      totalRuns: 1,
      isLegalDelivery: false,
      wicketType: 'bowled',
      dismissedPlayerId: 'p1',
    });
    expect(validateDelivery(invalidDismissal).valid).toBe(false);

    const totals = calculateInningsTotal([nb]);
    expect(totals.totalRuns).toBe(5);
    expect(totals.legalBalls).toBe(0);
    expect(totals.isFreeHitNext).toBe(true);
    expect(totals.batters.p1.runs).toBe(4);
    expect(totals.batters.p1.balls).toBe(1);
    expect(totals.bowlers.b1.runsConceded).toBe(5);
  });

  it('4. handles byes and leg-byes as team extras only (excluded from batter and bowler runs)', () => {
    const bye = makeDelivery({
      sequenceNumber: 1,
      legalBallCount: 1,
      extras: 2,
      extraType: 'bye',
      totalRuns: 2,
    });
    const lb = makeDelivery({
      sequenceNumber: 2,
      legalBallCount: 2,
      extras: 1,
      extraType: 'leg_bye',
      totalRuns: 1,
    });
    const totals = calculateInningsTotal([bye, lb]);
    expect(totals.totalRuns).toBe(3);
    expect(totals.extras.byes).toBe(2);
    expect(totals.extras.legByes).toBe(1);
    expect(totals.batters.p1.runs).toBe(0);
    expect(totals.bowlers.b1.runsConceded).toBe(0);
    expect(totals.activeStrikerId).toBe('p2');
  });

  it('5. handles run-outs on striker or non-striker without crediting wicket to bowler', () => {
    const roNonStriker = makeDelivery({
      sequenceNumber: 1,
      legalBallCount: 1,
      batRuns: 1,
      totalRuns: 1,
      wicketType: 'run_out',
      dismissedPlayerId: 'p2',
    });
    expect(validateDelivery(roNonStriker).valid).toBe(true);
    const totals = calculateInningsTotal([roNonStriker]);
    expect(totals.wickets).toBe(1);
    expect(totals.batters.p2.isOut).toBe(true);
    expect(totals.batters.p1.isOut).toBe(false);
    expect(totals.bowlers.b1.wickets).toBe(0);
    expect(totals.fallOfWickets).toHaveLength(1);
    expect(totals.fallOfWickets[0].dismissedPlayerId).toBe('p2');
  });

  it('6. enforces bowler wicket attribution rules (including retired_hurt non-wicket)', () => {
    const deliveries: Delivery[] = [
      makeDelivery({ sequenceNumber: 1, legalBallCount: 1, wicketType: 'bowled', dismissedPlayerId: 'p1' }),
      makeDelivery({ sequenceNumber: 2, legalBallCount: 2, strikerId: 'p3', wicketType: 'caught', dismissedPlayerId: 'p3' }),
      makeDelivery({ sequenceNumber: 3, legalBallCount: 3, strikerId: 'p4', wicketType: 'lbw', dismissedPlayerId: 'p4' }),
      makeDelivery({ sequenceNumber: 4, legalBallCount: 4, strikerId: 'p5', wicketType: 'stumped', dismissedPlayerId: 'p5' }),
      makeDelivery({ sequenceNumber: 5, legalBallCount: 5, strikerId: 'p6', wicketType: 'hit_wicket', dismissedPlayerId: 'p6' }),
      makeDelivery({ sequenceNumber: 6, legalBallCount: 6, strikerId: 'p7', wicketType: 'retired_hurt', dismissedPlayerId: 'p7' }),
      makeDelivery({ sequenceNumber: 7, overIndex: 1, bowlerId: 'b2', legalBallCount: 1, strikerId: 'p8', wicketType: 'retired_out', dismissedPlayerId: 'p8' }),
    ];

    const totals = calculateInningsTotal(deliveries);
    expect(totals.bowlers.b1.wickets).toBe(5);
    expect(totals.bowlers.b2.wickets).toBe(0); // retired_out not credited to bowler
    expect(totals.wickets).toBe(6); // retired_hurt does NOT count as team wicket
  });

  it('7. handles strike rotation across odd runs and over completion', () => {
    const deliveries: Delivery[] = [
      makeDelivery({ sequenceNumber: 1, legalBallCount: 1, batRuns: 0, totalRuns: 0 }),
      makeDelivery({ sequenceNumber: 2, legalBallCount: 2, batRuns: 0, totalRuns: 0 }),
      makeDelivery({ sequenceNumber: 3, legalBallCount: 3, batRuns: 0, totalRuns: 0 }),
      makeDelivery({ sequenceNumber: 4, legalBallCount: 4, batRuns: 0, totalRuns: 0 }),
      makeDelivery({ sequenceNumber: 5, legalBallCount: 5, batRuns: 0, totalRuns: 0 }),
      // 1 run on 6th ball: strike swaps once for 1 run, then swaps again at end of over -> p1 keeps strike!
      makeDelivery({ sequenceNumber: 6, legalBallCount: 6, batRuns: 1, totalRuns: 1 }),
    ];

    const totals = calculateInningsTotal(deliveries);
    expect(totals.oversDisplay).toBe('1.0');
    expect(totals.activeStrikerId).toBe('p1');
    expect(totals.activeNonStrikerId).toBe('p2');
  });

  it('8. tracks over completion, maiden overs, and consecutive-over bowler restriction', () => {
    const deliveries: Delivery[] = [1, 2, 3, 4, 5, 6].map((n) =>
      makeDelivery({ sequenceNumber: n, legalBallCount: n, batRuns: 0, totalRuns: 0 })
    );
    const totals = calculateInningsTotal(deliveries);
    expect(totals.bowlers.b1.maidens).toBe(1);
    expect(totals.bowlers.b1.oversDisplay).toBe('1.0');
    expect(canBowlerBowlOver(deliveries, 'b1', 1)).toBe(false);
    expect(canBowlerBowlOver(deliveries, 'b2', 1)).toBe(true);
  });

  it('9. preserves free hit across wides/no-balls and clears after legal ball', () => {
    const nb = makeDelivery({
      sequenceNumber: 1,
      legalBallCount: 0,
      extras: 1,
      extraType: 'no_ball',
      totalRuns: 1,
      isLegalDelivery: false,
    });
    const wdOnFreeHit = makeDelivery({
      sequenceNumber: 2,
      legalBallCount: 0,
      extras: 1,
      extraType: 'wide',
      totalRuns: 1,
      isLegalDelivery: false,
      isFreeHit: true,
    });
    expect(calculateInningsTotal([nb, wdOnFreeHit]).isFreeHitNext).toBe(true);

    const caughtOnFreeHit = makeDelivery({
      sequenceNumber: 3,
      legalBallCount: 1,
      wicketType: 'caught',
      dismissedPlayerId: 'p1',
      isFreeHit: true,
    });
    expect(validateDelivery(caughtOnFreeHit, { isFreeHit: true }).valid).toBe(false);

    const legalDot = makeDelivery({ sequenceNumber: 3, legalBallCount: 1, isFreeHit: true });
    expect(calculateInningsTotal([nb, wdOnFreeHit, legalDot]).isFreeHitNext).toBe(false);
  });

  it('10. detects innings completion (overs, all-out, target) and computes match results', () => {
    const inn1Deliveries = [1, 2, 3, 4, 5, 6].map((n) =>
      makeDelivery({ sequenceNumber: n, legalBallCount: n, batRuns: 4, totalRuns: 4 })
    );
    const inn1 = calculateInningsTotal(inn1Deliveries, { oversLimit: 1, playersPerSide: 11 });
    expect(inn1.isCompleted).toBe(true);
    expect(inn1.completionReason).toBe('overs_completed');
    expect(inn1.totalRuns).toBe(24);

    // Chasing team scores 25 in 5 balls -> target achieved
    const inn2Deliveries = [1, 2, 3, 4, 5].map((n) =>
      makeDelivery({
        inningsId: 'inn-2',
        sequenceNumber: n,
        legalBallCount: n,
        batRuns: 5,
        totalRuns: 5,
      })
    );
    const inn2 = calculateInningsTotal(inn2Deliveries, {
      oversLimit: 1,
      playersPerSide: 11,
      target: inn1.totalRuns + 1,
    });
    expect(inn2.isCompleted).toBe(true);
    expect(inn2.completionReason).toBe('target_achieved');

    const result = calculateMatchResult({
      team1Id: 't1',
      team1Name: 'Meghna',
      team2Id: 't2',
      team2Name: 'Gomti',
      innings1: inn1,
      innings2: inn2,
      playersPerSide: 11,
    });
    expect(result.status).toBe('completed');
    expect(result.winnerTeamId).toBe('t2');
    expect(result.summary).toBe('Gomti won by 10 wickets');

    const abandoned = calculateMatchResult({
      team1Id: 't1',
      team1Name: 'Meghna',
      team2Id: 't2',
      team2Name: 'Gomti',
      innings1: inn1,
      innings2: null,
      isAbandoned: true,
    });
    expect(abandoned.status).toBe('abandoned');
  });

  it('11. deduplicates idempotency keys, computes partnerships, and handles non-destructive voiding', () => {
    const d1 = buildNextDelivery({
      existingDeliveries: [],
      matchId: 'm1',
      inningsId: 'i1',
      strikerId: 'p1',
      nonStrikerId: 'p2',
      bowlerId: 'b1',
      batRuns: 4,
      extras: 0,
      extraType: 'none',
      wicketType: 'none',
      dismissedPlayerId: null,
      scorerId: 's1',
      idempotencyKey: 'same-key',
    });
    const d1Duplicate = { ...d1, sequenceNumber: 2 };
    const d2Voided = makeDelivery({
      sequenceNumber: 3,
      legalBallCount: 2,
      batRuns: 6,
      totalRuns: 6,
      isVoided: true,
    });

    const totals = calculateInningsTotal([d1, d1Duplicate, d2Voided]);
    expect(totals.totalRuns).toBe(4);
    expect(totals.legalBalls).toBe(1);
    expect(totals.partnerships).toHaveLength(1);
    expect(totals.partnerships[0].runs).toBe(4);
    expect(totals.partnerships[0].isUnbroken).toBe(true);
  });

  it('12. reconciles offline pending deliveries safely and preserves queue on VERSION_CONFLICT', async () => {
    const d1 = makeDelivery({ sequenceNumber: 1, batRuns: 1, totalRuns: 1, idempotencyKey: 'q-1' });
    const d2 = makeDelivery({ sequenceNumber: 2, batRuns: 4, totalRuns: 4, idempotencyKey: 'q-2' });
    const d3 = makeDelivery({ sequenceNumber: 3, batRuns: 6, totalRuns: 6, idempotencyKey: 'q-3' });

    savePendingQueue('inn-q', []);
    enqueuePendingDelivery('inn-q', d1);
    enqueuePendingDelivery('inn-q', d2);
    enqueuePendingDelivery('inn-q', d2); // duplicate key ignored
    enqueuePendingDelivery('inn-q', d3);

    expect(loadPendingQueue('inn-q')).toHaveLength(3);

    // Suppose d1 was already committed on server before reconnect
    const pruned = pruneConfirmedFromQueue('inn-q', [d1]);
    expect(pruned).toHaveLength(2);

    // Simulate d2 succeeding and d3 hitting a VERSION_CONFLICT
    let callCount = 0;
    const result = await reconcilePendingQueue({
      inningsId: 'inn-q',
      initialVersion: 5,
      confirmedDeliveries: [d1],
      commitFn: async (_delivery, expectedVersion) => {
        callCount += 1;
        if (callCount === 1) {
          expect(expectedVersion).toBe(5);
          return { status: 'committed', newVersion: 6 };
        }
        throw new Error('VERSION_CONFLICT: expected 6, actual 7');
      },
    });

    expect(result.syncedCount).toBe(1);
    expect(result.latestVersion).toBe(6);
    expect(result.conflictOrError).toContain('VERSION_CONFLICT');
    expect(result.remainingQueue).toHaveLength(1);
    expect(result.remainingQueue[0].delivery.idempotencyKey).toBe('q-3');
    expect(result.remainingQueue[0].syncState).toBe('failed');
  });
});
