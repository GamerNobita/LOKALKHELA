import { z } from 'zod';

export const ExtraTypeSchema = z.enum([
  'none',
  'wide',
  'no_ball',
  'bye',
  'leg_bye',
  'penalty',
]);
export type ExtraType = z.infer<typeof ExtraTypeSchema>;

export const SubExtraTypeSchema = z.enum(['none', 'bye', 'leg_bye']);
export type SubExtraType = z.infer<typeof SubExtraTypeSchema>;

export const DismissedEndSchema = z.enum(['striker_end', 'non_striker_end']);
export type DismissedEnd = z.infer<typeof DismissedEndSchema>;

export const WicketTypeSchema = z.enum([
  'none',
  'bowled',
  'caught',
  'lbw',
  'stumped',
  'hit_wicket',
  'run_out',
  'retired_hurt',
  'retired_out',
  'obstructing_field',
  'timed_out',
]);
export type WicketType = z.infer<typeof WicketTypeSchema>;

export const BOWLER_CREDITED_WICKETS: ReadonlySet<WicketType> = new Set<WicketType>([
  'bowled',
  'caught',
  'lbw',
  'stumped',
  'hit_wicket',
]);

export const NON_TEAM_WICKET_DISMISSALS: ReadonlySet<WicketType> = new Set<WicketType>([
  'none',
  'retired_hurt',
]);

export const DeliverySchema = z.object({
  id: z.string().optional(),
  matchId: z.string().min(1),
  inningsId: z.string().min(1),
  sequenceNumber: z.number().int().min(1),
  overIndex: z.number().int().min(0),
  legalBallCount: z.number().int().min(0).max(6),
  strikerId: z.string().min(1),
  nonStrikerId: z.string().min(1),
  bowlerId: z.string().min(1),
  batRuns: z.number().int().min(0).max(12),
  extras: z.number().int().min(0).max(20),
  extraType: ExtraTypeSchema,
  subExtraType: SubExtraTypeSchema.optional(),
  subExtras: z.number().int().min(0).max(20).optional(),
  totalRuns: z.number().int().min(0),
  isLegalDelivery: z.boolean(),
  wicketType: WicketTypeSchema,
  dismissedPlayerId: z.string().nullable(),
  dismissedEnd: DismissedEndSchema.nullable().optional(),
  replacementBatterId: z.string().nullable().optional(),
  timestamp: z.string().min(1),
  scorerId: z.string().min(1),
  idempotencyKey: z.string().min(1),
  isFreeHit: z.boolean().optional(),
  isVoided: z.boolean().optional(),
});

export type Delivery = z.infer<typeof DeliverySchema>;

export interface ExtrasBreakdown {
  total: number;
  wides: number;
  noBalls: number;
  byes: number;
  legByes: number;
  penalty: number;
}

export interface BatterInningsSummary {
  playerId: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isOut: boolean;
  isRetiredHurt?: boolean;
  wicketType: WicketType;
}

export interface BowlerInningsSummary {
  playerId: string;
  legalBalls: number;
  oversDisplay: string;
  maidens: number;
  runsConceded: number;
  wickets: number;
  economy: number;
}

export interface FallOfWicket {
  wicketNumber: number;
  score: number;
  oversDisplay: string;
  overIndex: number;
  legalBallCount: number;
  dismissedPlayerId: string;
  dismissedEnd?: DismissedEnd | null;
  bowlerId: string;
  wicketType: WicketType;
}

export interface Partnership {
  wicketIndex: number;
  batter1Id: string;
  batter2Id: string;
  runs: number;
  balls: number;
  isUnbroken: boolean;
}

export interface OverSummary {
  overIndex: number;
  overNumber: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  deliveries: Delivery[];
}

export type InningsCompletionReason =
  | 'in_progress'
  | 'all_out'
  | 'overs_completed'
  | 'target_achieved'
  | 'declared';

export interface InningsCalculationOptions {
  oversLimit?: number;
  playersPerSide?: number;
  target?: number;
  powerplayOvers?: number;
  isSuperOver?: boolean;
  isTestMatch?: boolean;
  isDeclared?: boolean;
}

export interface InningsTotals {
  totalRuns: number;
  wickets: number;
  legalBalls: number;
  oversCompleted: number;
  ballsInCurrentOver: number;
  oversDisplay: string;
  extras: ExtrasBreakdown;
  fours: number;
  sixes: number;
  currentRunRate: number;
  requiredRuns: number | null;
  remainingBalls: number | null;
  requiredRunRate: number | null;
  isFreeHitNext: boolean;
  isPowerplayActive: boolean;
  powerplayOvers: number;
  activeStrikerId: string | null;
  activeNonStrikerId: string | null;
  activeBowlerId: string | null;
  retiredHurtPlayerIds: string[];
  dismissedPlayerIds: string[];
  batters: Record<string, BatterInningsSummary>;
  bowlers: Record<string, BowlerInningsSummary>;
  fallOfWickets: FallOfWicket[];
  partnerships: Partnership[];
  overs: OverSummary[];
  isCompleted: boolean;
  completionReason: InningsCompletionReason;
}

export interface DeliveryValidationResult {
  valid: boolean;
  errors: string[];
}

export interface SuperOverInningsPair {
  team1Id: string;
  team1Name: string;
  team2Id: string;
  team2Name: string;
  innings1: InningsTotals;
  innings2: InningsTotals | null;
}

export interface MatchOutcomeResult {
  status: 'in_progress' | 'completed' | 'abandoned';
  winnerTeamId: string | null;
  isTied: boolean;
  decidedBySuperOver: boolean;
  summary: string;
}

export function generateIdempotencyKey(prefix = 'lk'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Validates a delivery against standard cricket scoring laws before committing.
 */
export function validateDelivery(
  delivery: Delivery,
  context?: { isFreeHit?: boolean }
): DeliveryValidationResult {
  const errors: string[] = [];

  const parsed = DeliverySchema.safeParse(delivery);
  if (!parsed.success) {
    return {
      valid: false,
      errors: parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
    };
  }

  const subExtraType: SubExtraType = delivery.subExtraType ?? 'none';
  const subExtras = delivery.subExtras ?? 0;

  if (delivery.totalRuns !== delivery.batRuns + delivery.extras + subExtras) {
    errors.push('totalRuns must equal batRuns + extras + subExtras.');
  }

  if (delivery.strikerId === delivery.nonStrikerId) {
    errors.push('strikerId and nonStrikerId must be distinct players.');
  }

  if (delivery.extraType !== 'no_ball' && (subExtraType !== 'none' || subExtras > 0)) {
    errors.push('subExtraType and subExtras are only allowed on a no-ball.');
  }

  if (delivery.extraType === 'none' && delivery.extras !== 0) {
    errors.push('extras must be 0 when extraType is "none".');
  }

  if (delivery.extraType === 'wide') {
    if (delivery.isLegalDelivery) {
      errors.push('Wide deliveries cannot be legal deliveries.');
    }
    if (delivery.batRuns !== 0) {
      errors.push('Bat runs must be 0 on a wide delivery.');
    }
    if (delivery.extras < 1) {
      errors.push('Wide deliveries must award at least 1 extra run.');
    }
    if (
      delivery.wicketType !== 'none' &&
      delivery.wicketType !== 'stumped' &&
      delivery.wicketType !== 'run_out' &&
      delivery.wicketType !== 'obstructing_field' &&
      delivery.wicketType !== 'retired_hurt' &&
      delivery.wicketType !== 'retired_out'
    ) {
      errors.push(`Wicket type "${delivery.wicketType}" cannot occur on a wide.`);
    }
  }

  if (delivery.extraType === 'no_ball') {
    if (delivery.isLegalDelivery) {
      errors.push('No-ball deliveries cannot be legal deliveries.');
    }
    if (delivery.extras < 1) {
      errors.push('No-ball deliveries must include at least 1 penalty extra run.');
    }
    if (subExtraType !== 'none') {
      if (delivery.batRuns !== 0) {
        errors.push('Bat runs must be 0 when recording bye/leg-bye runs off a no-ball.');
      }
      if (subExtras < 1) {
        errors.push('No-ball with bye/leg-bye must award at least 1 bye/leg-bye run.');
      }
    } else if (subExtras !== 0) {
      errors.push('subExtras must be 0 when subExtraType is "none".');
    }
    if (BOWLER_CREDITED_WICKETS.has(delivery.wicketType)) {
      errors.push(`Wicket type "${delivery.wicketType}" cannot occur on a no-ball.`);
    }
  }

  if (delivery.extraType === 'bye' || delivery.extraType === 'leg_bye') {
    if (delivery.batRuns !== 0) {
      errors.push(`Bat runs must be 0 on a ${delivery.extraType} delivery.`);
    }
    if (delivery.extras < 1) {
      errors.push(`${delivery.extraType} deliveries must award at least 1 extra run.`);
    }
    if (!delivery.isLegalDelivery) {
      errors.push(`${delivery.extraType} deliveries must count as legal deliveries.`);
    }
  }

  if (delivery.extraType === 'penalty') {
    if (delivery.batRuns !== 0) {
      errors.push('Bat runs must be 0 on penalty runs.');
    }
    if (delivery.extras < 1) {
      errors.push('Penalty deliveries must award at least 1 extra run.');
    }
    if (delivery.isLegalDelivery) {
      errors.push('Penalty run awards must not consume a legal delivery.');
    }
  }

  if (delivery.wicketType === 'none') {
    if (delivery.dismissedPlayerId !== null) {
      errors.push('dismissedPlayerId must be null when wicketType is "none".');
    }
    if (delivery.dismissedEnd) {
      errors.push('dismissedEnd must be null when wicketType is "none".');
    }
  }

  if (delivery.wicketType !== 'none' && !delivery.dismissedPlayerId) {
    errors.push('dismissedPlayerId is required when a wicket occurs.');
  }

  if (
    delivery.dismissedPlayerId &&
    delivery.dismissedPlayerId !== delivery.strikerId &&
    delivery.dismissedPlayerId !== delivery.nonStrikerId
  ) {
    errors.push('dismissedPlayerId must be either the striker or non-striker.');
  }

  if (
    delivery.dismissedPlayerId === delivery.nonStrikerId &&
    delivery.wicketType !== 'run_out' &&
    delivery.wicketType !== 'retired_hurt' &&
    delivery.wicketType !== 'retired_out' &&
    delivery.wicketType !== 'obstructing_field'
  ) {
    errors.push(`Non-striker cannot be dismissed via "${delivery.wicketType}".`);
  }

  const isFreeHit = context?.isFreeHit ?? delivery.isFreeHit ?? false;
  if (isFreeHit && BOWLER_CREDITED_WICKETS.has(delivery.wicketType)) {
    errors.push(`Wicket type "${delivery.wicketType}" is not allowed on a free hit.`);
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

export function formatOvers(legalBalls: number): string {
  const safeBalls = Math.max(0, Math.floor(legalBalls));
  return `${Math.floor(safeBalls / 6)}.${safeBalls % 6}`;
}

export function formatDeliveryToken(delivery: Delivery): string {
  const wicketSuffix = delivery.wicketType !== 'none' ? 'W' : '';
  if (delivery.extraType === 'wide') {
    const extraSuffix = delivery.extras > 1 ? `+${delivery.extras - 1}` : '';
    return `WD${extraSuffix}${wicketSuffix ? `+${wicketSuffix}` : ''}`;
  }
  if (delivery.extraType === 'no_ball') {
    const batPart = delivery.batRuns > 0 ? `+${delivery.batRuns}` : '';
    const subTag =
      delivery.subExtraType === 'bye' && (delivery.subExtras ?? 0) > 0
        ? `+B${delivery.subExtras}`
        : delivery.subExtraType === 'leg_bye' && (delivery.subExtras ?? 0) > 0
        ? `+LB${delivery.subExtras}`
        : '';
    const extraPart = delivery.extras > 1 ? `+${delivery.extras - 1}` : '';
    return `NB${batPart}${subTag}${extraPart}${wicketSuffix ? `+${wicketSuffix}` : ''}`;
  }
  if (delivery.extraType === 'bye') {
    return `B${delivery.extras}${wicketSuffix ? `+${wicketSuffix}` : ''}`;
  }
  if (delivery.extraType === 'leg_bye') {
    return `LB${delivery.extras}${wicketSuffix ? `+${wicketSuffix}` : ''}`;
  }
  if (delivery.extraType === 'penalty') {
    return `P${delivery.extras}`;
  }
  if (delivery.wicketType !== 'none') {
    return delivery.batRuns > 0 ? `${delivery.batRuns}+W` : 'W';
  }
  return String(delivery.batRuns);
}

/**
 * Checks whether a bowler is eligible to bowl the given over index
 * (cannot bowl two consecutive overs in standard limited-overs cricket).
 */
export function canBowlerBowlOver(
  deliveries: readonly Delivery[],
  bowlerId: string,
  targetOverIndex: number,
  allowNonConsecutiveOverride = false
): boolean {
  if (allowNonConsecutiveOverride || targetOverIndex <= 0) return true;
  const active = deliveries.filter((d) => !d.isVoided);
  const prevOverDeliveries = active.filter((d) => d.overIndex === targetOverIndex - 1);
  if (prevOverDeliveries.length === 0) return true;
  const lastPrevBowler = prevOverDeliveries[prevOverDeliveries.length - 1]?.bowlerId;
  return lastPrevBowler !== bowlerId;
}

/**
 * Builds the next validated Delivery object given current deliveries and scorer action.
 */
export function buildNextDelivery(params: {
  existingDeliveries: readonly Delivery[];
  matchId: string;
  inningsId: string;
  strikerId: string;
  nonStrikerId: string;
  bowlerId: string;
  batRuns: number;
  extras: number;
  extraType: ExtraType;
  subExtraType?: SubExtraType;
  subExtras?: number;
  wicketType: WicketType;
  dismissedPlayerId: string | null;
  dismissedEnd?: DismissedEnd | null;
  replacementBatterId?: string | null;
  scorerId: string;
  idempotencyKey?: string;
  timestamp?: string;
}): Delivery {
  const allDeliveries = [...params.existingDeliveries];
  const maxSequence = allDeliveries.reduce(
    (max, d) => Math.max(max, d.sequenceNumber),
    0
  );
  const currentTotals = calculateInningsTotal(allDeliveries);

  const isLegalDelivery =
    params.extraType !== 'wide' &&
    params.extraType !== 'no_ball' &&
    params.extraType !== 'penalty';

  const overIndex = currentTotals.oversCompleted;
  const legalBallCount = isLegalDelivery
    ? currentTotals.ballsInCurrentOver + 1
    : currentTotals.ballsInCurrentOver;

  const subExtraType = params.subExtraType ?? 'none';
  const subExtras = params.subExtras ?? 0;

  const draft: Delivery = {
    matchId: params.matchId,
    inningsId: params.inningsId,
    sequenceNumber: maxSequence + 1,
    overIndex,
    legalBallCount,
    strikerId: params.strikerId,
    nonStrikerId: params.nonStrikerId,
    bowlerId: params.bowlerId,
    batRuns: params.batRuns,
    extras: params.extras,
    extraType: params.extraType,
    subExtraType,
    subExtras,
    totalRuns: params.batRuns + params.extras + subExtras,
    isLegalDelivery,
    wicketType: params.wicketType,
    dismissedPlayerId: params.dismissedPlayerId,
    dismissedEnd: params.dismissedEnd ?? null,
    replacementBatterId: params.replacementBatterId ?? null,
    isFreeHit: currentTotals.isFreeHitNext,
    timestamp: params.timestamp ?? new Date().toISOString(),
    scorerId: params.scorerId,
    idempotencyKey: params.idempotencyKey ?? generateIdempotencyKey('del'),
    isVoided: false,
  };

  const validation = validateDelivery(draft, { isFreeHit: currentTotals.isFreeHitNext });
  if (!validation.valid) {
    throw new Error(validation.errors.join(' '));
  }

  return draft;
}

/**
 * Deterministically computes full innings totals, extras breakdown,
 * batter/bowler statistics, fall of wickets, partnerships, over summaries,
 * powerplay status, strike state, and completion status from delivery records.
 */
export function calculateInningsTotal(
  deliveries: readonly Delivery[],
  options: InningsCalculationOptions = {}
): InningsTotals {
  const seenKeys = new Set<string>();
  const activeDeliveries = [...deliveries]
    .filter((d) => !d.isVoided)
    .sort((a, b) => a.sequenceNumber - b.sequenceNumber)
    .filter((d) => {
      if (seenKeys.has(d.idempotencyKey)) {
        return false;
      }
      seenKeys.add(d.idempotencyKey);
      return true;
    });

  const extras: ExtrasBreakdown = {
    total: 0,
    wides: 0,
    noBalls: 0,
    byes: 0,
    legByes: 0,
    penalty: 0,
  };

  const batters: Record<string, BatterInningsSummary> = {};
  const bowlers: Record<string, BowlerInningsSummary> = {};
  const fallOfWickets: FallOfWicket[] = [];
  const partnerships: Partnership[] = [];
  const overMap = new Map<number, OverSummary>();
  const retiredHurtSet = new Set<string>();
  const dismissedSet = new Set<string>();

  const ensureBatter = (playerId: string): BatterInningsSummary => {
    if (!batters[playerId]) {
      batters[playerId] = {
        playerId,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        isOut: false,
        isRetiredHurt: false,
        wicketType: 'none',
      };
    }
    return batters[playerId];
  };

  const ensureBowler = (playerId: string): BowlerInningsSummary => {
    if (!bowlers[playerId]) {
      bowlers[playerId] = {
        playerId,
        legalBalls: 0,
        oversDisplay: '0.0',
        maidens: 0,
        runsConceded: 0,
        wickets: 0,
        economy: 0,
      };
    }
    return bowlers[playerId];
  };

  let totalRuns = 0;
  let wickets = 0;
  let legalBalls = 0;
  let fours = 0;
  let sixes = 0;
  let isFreeHitNext = false;
  let activeStrikerId: string | null = null;
  let activeNonStrikerId: string | null = null;
  let activeBowlerId: string | null = null;

  let currentPartnership: Partnership | null = null;

  for (const delivery of activeDeliveries) {
    const subExtraType = delivery.subExtraType ?? 'none';
    const subExtras = delivery.subExtras ?? 0;

    totalRuns += delivery.totalRuns;
    extras.total += delivery.extras + subExtras;

    if (delivery.extraType === 'wide') extras.wides += delivery.extras;
    if (delivery.extraType === 'no_ball') {
      extras.noBalls += delivery.extras;
      if (subExtraType === 'bye') extras.byes += subExtras;
      if (subExtraType === 'leg_bye') extras.legByes += subExtras;
    }
    if (delivery.extraType === 'bye') extras.byes += delivery.extras;
    if (delivery.extraType === 'leg_bye') extras.legByes += delivery.extras;
    if (delivery.extraType === 'penalty') extras.penalty += delivery.extras;

    if (delivery.isLegalDelivery) {
      legalBalls += 1;
    }

    if (!currentPartnership) {
      currentPartnership = {
        wicketIndex: wickets + 1,
        batter1Id: delivery.strikerId,
        batter2Id: delivery.nonStrikerId,
        runs: 0,
        balls: 0,
        isUnbroken: true,
      };
    }
    currentPartnership.runs += delivery.totalRuns;
    if (delivery.extraType !== 'wide' && delivery.extraType !== 'penalty') {
      currentPartnership.balls += 1;
    }

    // Batter accounting (if a retired_hurt batter returns later, clear active retired flag)
    const striker = ensureBatter(delivery.strikerId);
    const nonStriker = ensureBatter(delivery.nonStrikerId);
    if (retiredHurtSet.has(delivery.strikerId)) {
      retiredHurtSet.delete(delivery.strikerId);
      striker.isRetiredHurt = false;
      striker.wicketType = 'none';
    }
    if (retiredHurtSet.has(delivery.nonStrikerId)) {
      retiredHurtSet.delete(delivery.nonStrikerId);
      nonStriker.isRetiredHurt = false;
      nonStriker.wicketType = 'none';
    }

    if (delivery.extraType !== 'wide' && delivery.extraType !== 'penalty') {
      striker.balls += 1;
    }
    striker.runs += delivery.batRuns;
    if (delivery.batRuns === 4) {
      striker.fours += 1;
      fours += 1;
    } else if (delivery.batRuns === 6) {
      striker.sixes += 1;
      sixes += 1;
    }

    // Bowler accounting (byes, leg-byes, subExtras off no-ball, and penalty runs are not charged to bowler)
    const bowler = ensureBowler(delivery.bowlerId);
    if (delivery.isLegalDelivery) {
      bowler.legalBalls += 1;
    }
    if (
      delivery.extraType !== 'bye' &&
      delivery.extraType !== 'leg_bye' &&
      delivery.extraType !== 'penalty'
    ) {
      bowler.runsConceded += delivery.batRuns + delivery.extras;
    }

    // Wicket accounting
    if (!NON_TEAM_WICKET_DISMISSALS.has(delivery.wicketType)) {
      wickets += 1;
      const dismissedId = delivery.dismissedPlayerId ?? delivery.strikerId;
      const dismissedBatter = ensureBatter(dismissedId);
      dismissedBatter.isOut = true;
      dismissedBatter.isRetiredHurt = false;
      dismissedBatter.wicketType = delivery.wicketType;
      dismissedSet.add(dismissedId);
      retiredHurtSet.delete(dismissedId);

      fallOfWickets.push({
        wicketNumber: wickets,
        score: totalRuns,
        oversDisplay: formatOvers(legalBalls),
        overIndex: delivery.overIndex,
        legalBallCount: delivery.legalBallCount,
        dismissedPlayerId: dismissedId,
        dismissedEnd: delivery.dismissedEnd ?? null,
        bowlerId: delivery.bowlerId,
        wicketType: delivery.wicketType,
      });

      currentPartnership.isUnbroken = false;
      partnerships.push(currentPartnership);
      currentPartnership = null;
    } else if (delivery.wicketType === 'retired_hurt') {
      const retiredId = delivery.dismissedPlayerId ?? delivery.strikerId;
      const retiredBatter = ensureBatter(retiredId);
      retiredBatter.isRetiredHurt = true;
      retiredBatter.wicketType = 'retired_hurt';
      retiredHurtSet.add(retiredId);

      currentPartnership.isUnbroken = false;
      partnerships.push(currentPartnership);
      currentPartnership = null;
    }

    if (BOWLER_CREDITED_WICKETS.has(delivery.wicketType)) {
      bowler.wickets += 1;
    }

    // Free-hit state tracking
    if (delivery.extraType === 'no_ball') {
      isFreeHitNext = true;
    } else if (isFreeHitNext && delivery.extraType === 'wide') {
      isFreeHitNext = true;
    } else if (delivery.isLegalDelivery) {
      isFreeHitNext = false;
    }

    // Group by overIndex
    const existingOver = overMap.get(delivery.overIndex) ?? {
      overIndex: delivery.overIndex,
      overNumber: delivery.overIndex + 1,
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      deliveries: [],
    };
    existingOver.runs += delivery.totalRuns;
    if (!NON_TEAM_WICKET_DISMISSALS.has(delivery.wicketType)) {
      existingOver.wickets += 1;
    }
    if (delivery.isLegalDelivery) {
      existingOver.legalBalls += 1;
    }
    existingOver.deliveries.push(delivery);
    overMap.set(delivery.overIndex, existingOver);

    // Strike rotation & run-out end resolution
    const runsCrossed =
      delivery.extraType === 'wide' || delivery.extraType === 'no_ball'
        ? delivery.batRuns + Math.max(0, delivery.extras - 1) + subExtras
        : delivery.extraType === 'penalty'
        ? 0
        : delivery.batRuns + delivery.extras;

    let nextStriker = delivery.strikerId;
    let nextNonStriker = delivery.nonStrikerId;

    if (delivery.wicketType !== 'none' && delivery.dismissedPlayerId) {
      const dismissedId = delivery.dismissedPlayerId;
      const notOutId =
        dismissedId === delivery.strikerId ? delivery.nonStrikerId : delivery.strikerId;
      const incomingOrPlaceholder = delivery.replacementBatterId ?? dismissedId;

      if (delivery.dismissedEnd === 'striker_end') {
        nextStriker = incomingOrPlaceholder;
        nextNonStriker = notOutId;
      } else if (delivery.dismissedEnd === 'non_striker_end') {
        nextStriker = notOutId;
        nextNonStriker = incomingOrPlaceholder;
      } else {
        if (runsCrossed % 2 === 1) {
          [nextStriker, nextNonStriker] = [nextNonStriker, nextStriker];
        }
        if (delivery.replacementBatterId) {
          if (nextStriker === dismissedId) nextStriker = delivery.replacementBatterId;
          if (nextNonStriker === dismissedId) nextNonStriker = delivery.replacementBatterId;
        }
      }
    } else if (runsCrossed % 2 === 1) {
      [nextStriker, nextNonStriker] = [nextNonStriker, nextStriker];
    }

    // End of legal 6-ball over swaps strike
    if (delivery.isLegalDelivery && legalBalls % 6 === 0) {
      [nextStriker, nextNonStriker] = [nextNonStriker, nextStriker];
    }

    activeStrikerId = nextStriker;
    activeNonStrikerId = nextNonStriker;
    activeBowlerId = delivery.bowlerId;
  }

  if (currentPartnership) {
    partnerships.push(currentPartnership);
  }

  // Finalize batter strike rates
  for (const batter of Object.values(batters)) {
    batter.strikeRate =
      batter.balls > 0 ? Number(((batter.runs / batter.balls) * 100).toFixed(2)) : 0;
  }

  // Finalize bowler maidens, overs display, and economy
  const bowlerOverRuns = new Map<string, Map<number, { legalBalls: number; bowlerRuns: number }>>();
  for (const d of activeDeliveries) {
    const byOver = bowlerOverRuns.get(d.bowlerId) ?? new Map();
    const entry = byOver.get(d.overIndex) ?? { legalBalls: 0, bowlerRuns: 0 };
    if (d.isLegalDelivery) entry.legalBalls += 1;
    if (d.extraType !== 'bye' && d.extraType !== 'leg_bye' && d.extraType !== 'penalty') {
      entry.bowlerRuns += d.batRuns + d.extras;
    }
    byOver.set(d.overIndex, entry);
    bowlerOverRuns.set(d.bowlerId, byOver);
  }

  for (const bowler of Object.values(bowlers)) {
    bowler.oversDisplay = formatOvers(bowler.legalBalls);
    bowler.economy =
      bowler.legalBalls > 0
        ? Number(((bowler.runsConceded * 6) / bowler.legalBalls).toFixed(2))
        : 0;
    const byOver = bowlerOverRuns.get(bowler.playerId);
    if (byOver) {
      let maidens = 0;
      for (const stats of byOver.values()) {
        if (stats.legalBalls === 6 && stats.bowlerRuns === 0) {
          maidens += 1;
        }
      }
      bowler.maidens = maidens;
    }
  }

  const oversCompleted = Math.floor(legalBalls / 6);
  const ballsInCurrentOver = legalBalls % 6;
  const oversDisplay = formatOvers(legalBalls);
  const currentRunRate =
    legalBalls > 0 ? Number(((totalRuns * 6) / legalBalls).toFixed(2)) : 0;

  const rawMaxWickets = Math.max(1, (options.playersPerSide ?? 11) - 1);
  const maxWickets = options.isSuperOver ? Math.min(2, rawMaxWickets) : rawMaxWickets;
  const effectiveOversLimit = options.isSuperOver ? 1 : options.oversLimit;
  const maxLegalBalls =
    typeof effectiveOversLimit === 'number' && !options.isTestMatch
      ? effectiveOversLimit * 6
      : typeof options.oversLimit === 'number' && options.isTestMatch
      ? options.oversLimit * 6
      : null;

  let requiredRuns: number | null = null;
  let remainingBalls: number | null = null;
  let requiredRunRate: number | null = null;

  if (typeof options.target === 'number') {
    requiredRuns = Math.max(0, options.target - totalRuns);
    if (maxLegalBalls !== null) {
      remainingBalls = Math.max(0, maxLegalBalls - legalBalls);
      requiredRunRate =
        remainingBalls > 0 && requiredRuns > 0
          ? Number(((requiredRuns * 6) / remainingBalls).toFixed(2))
          : 0;
    }
  }

  let completionReason: InningsCompletionReason = 'in_progress';
  if (options.isDeclared) {
    completionReason = 'declared';
  } else if (typeof options.target === 'number' && totalRuns >= options.target) {
    completionReason = 'target_achieved';
  } else if (wickets >= maxWickets) {
    completionReason = 'all_out';
  } else if (maxLegalBalls !== null && legalBalls >= maxLegalBalls) {
    completionReason = 'overs_completed';
  }

  const powerplayOvers = Math.max(0, options.powerplayOvers ?? 0);
  const isPowerplayActive =
    !options.isSuperOver &&
    powerplayOvers > 0 &&
    oversCompleted < powerplayOvers &&
    completionReason === 'in_progress';

  const overs = Array.from(overMap.values()).sort((a, b) => a.overIndex - b.overIndex);

  return {
    totalRuns,
    wickets,
    legalBalls,
    oversCompleted,
    ballsInCurrentOver,
    oversDisplay,
    extras,
    fours,
    sixes,
    currentRunRate,
    requiredRuns,
    remainingBalls,
    requiredRunRate,
    isFreeHitNext,
    isPowerplayActive,
    powerplayOvers,
    activeStrikerId,
    activeNonStrikerId,
    activeBowlerId,
    retiredHurtPlayerIds: Array.from(retiredHurtSet),
    dismissedPlayerIds: Array.from(dismissedSet),
    batters,
    bowlers,
    fallOfWickets,
    partnerships,
    overs,
    isCompleted: completionReason !== 'in_progress',
    completionReason,
  };
}

/**
 * Calculates final match outcome from two innings totals, supporting
 * win by runs, win by wickets, ties, Super Overs, and abandoned states.
 */
export function calculateMatchResult(params: {
  team1Id: string;
  team1Name: string;
  team2Id: string;
  team2Name: string;
  innings1: InningsTotals;
  innings2: InningsTotals | null;
  playersPerSide?: number;
  isAbandoned?: boolean;
  superOvers?: readonly SuperOverInningsPair[];
}): MatchOutcomeResult {
  if (params.isAbandoned) {
    return {
      status: 'abandoned',
      winnerTeamId: null,
      isTied: false,
      decidedBySuperOver: false,
      summary: 'Match abandoned',
    };
  }

  if (!params.innings2 || !params.innings2.isCompleted) {
    return {
      status: 'in_progress',
      winnerTeamId: null,
      isTied: false,
      decidedBySuperOver: false,
      summary: 'Match in progress',
    };
  }

  const maxWickets = Math.max(1, (params.playersPerSide ?? 11) - 1);
  const target = params.innings1.totalRuns + 1;

  if (params.innings2.totalRuns >= target) {
    const wicketsRemaining = Math.max(1, maxWickets - params.innings2.wickets);
    return {
      status: 'completed',
      winnerTeamId: params.team2Id,
      isTied: false,
      decidedBySuperOver: false,
      summary: `${params.team2Name} won by ${wicketsRemaining} wicket${wicketsRemaining === 1 ? '' : 's'}`,
    };
  }

  if (params.innings2.totalRuns === params.innings1.totalRuns) {
    if (params.superOvers && params.superOvers.length > 0) {
      const latestSo = params.superOvers[params.superOvers.length - 1];
      if (!latestSo.innings2 || !latestSo.innings2.isCompleted) {
        return {
          status: 'in_progress',
          winnerTeamId: null,
          isTied: true,
          decidedBySuperOver: false,
          summary: 'Match tied — Super Over in progress',
        };
      }
      if (latestSo.innings2.totalRuns > latestSo.innings1.totalRuns) {
        return {
          status: 'completed',
          winnerTeamId: latestSo.team2Id,
          isTied: true,
          decidedBySuperOver: true,
          summary: `${latestSo.team2Name} won via Super Over`,
        };
      }
      if (latestSo.innings1.totalRuns > latestSo.innings2.totalRuns) {
        return {
          status: 'completed',
          winnerTeamId: latestSo.team1Id,
          isTied: true,
          decidedBySuperOver: true,
          summary: `${latestSo.team1Name} won via Super Over`,
        };
      }
      return {
        status: 'completed',
        winnerTeamId: null,
        isTied: true,
        decidedBySuperOver: true,
        summary: 'Match tied (Super Over tied)',
      };
    }

    return {
      status: 'completed',
      winnerTeamId: null,
      isTied: true,
      decidedBySuperOver: false,
      summary: 'Match tied',
    };
  }

  const runMargin = params.innings1.totalRuns - params.innings2.totalRuns;
  return {
    status: 'completed',
    winnerTeamId: params.team1Id,
    isTied: false,
    decidedBySuperOver: false,
    summary: `${params.team1Name} won by ${runMargin} run${runMargin === 1 ? '' : 's'}`,
  };
}

export interface DbDeliveryRow {
  id: string;
  match_id: string;
  innings_id: string;
  sequence_number: number;
  over_index: number;
  legal_ball_count: number;
  striker_id: string;
  non_striker_id: string;
  bowler_id: string;
  bat_runs: number;
  extras: number;
  extra_type: ExtraType;
  sub_extra_type?: SubExtraType | null;
  sub_extras?: number | null;
  total_runs: number;
  is_legal_delivery: boolean;
  wicket_type: WicketType;
  dismissed_player_id: string | null;
  dismissed_end?: DismissedEnd | null;
  is_free_hit: boolean;
  is_voided: boolean;
  scorer_id: string;
  idempotency_key: string;
  recorded_at: string;
}

export function mapDbDeliveryToDomain(row: DbDeliveryRow): Delivery {
  return {
    id: row.id,
    matchId: row.match_id,
    inningsId: row.innings_id,
    sequenceNumber: row.sequence_number,
    overIndex: row.over_index,
    legalBallCount: row.legal_ball_count,
    strikerId: row.striker_id,
    nonStrikerId: row.non_striker_id,
    bowlerId: row.bowler_id,
    batRuns: row.bat_runs,
    extras: row.extras,
    extraType: row.extra_type,
    subExtraType: row.sub_extra_type ?? 'none',
    subExtras: row.sub_extras ?? 0,
    totalRuns: row.total_runs,
    isLegalDelivery: row.is_legal_delivery,
    wicketType: row.wicket_type,
    dismissedPlayerId: row.dismissed_player_id,
    dismissedEnd: row.dismissed_end ?? null,
    isFreeHit: row.is_free_hit,
    isVoided: row.is_voided,
    scorerId: row.scorer_id,
    idempotencyKey: row.idempotency_key,
    timestamp: row.recorded_at,
  };
}
