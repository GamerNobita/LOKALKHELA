import { z } from 'zod';

export const MatchStatusSchema = z.enum(['live', 'upcoming', 'completed']);
export type MatchStatus = z.infer<typeof MatchStatusSchema>;

export const TeamSummarySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  shortName: z.string().min(2).max(5),
  city: z.string().min(1),
  runs: z.number().int().min(0).optional(),
  wickets: z.number().int().min(0).max(10).optional(),
  overs: z.string().optional(),
  isBatting: z.boolean().optional(),
});
export type TeamSummary = z.infer<typeof TeamSummarySchema>;

export const BatterStatSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  runs: z.number().int().min(0),
  balls: z.number().int().min(0),
  fours: z.number().int().min(0),
  sixes: z.number().int().min(0),
  strikeRate: z.number().min(0),
  isStriker: z.boolean().optional(),
  dismissal: z.string().optional(),
});
export type BatterStat = z.infer<typeof BatterStatSchema>;

export const BowlerStatSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  overs: z.string().min(1),
  maidens: z.number().int().min(0),
  runs: z.number().int().min(0),
  wickets: z.number().int().min(0),
  economy: z.number().min(0),
});
export type BowlerStat = z.infer<typeof BowlerStatSchema>;

export const BallTokenSchema = z.object({
  label: z.string().min(1),
  runs: z.number().int().min(0),
  isWicket: z.boolean().optional(),
  isBoundary: z.boolean().optional(),
  isExtra: z.boolean().optional(),
});
export type BallToken = z.infer<typeof BallTokenSchema>;

export const CommentaryItemSchema = z.object({
  id: z.string().min(1),
  overBall: z.string().min(1),
  text: z.string().min(1),
  eventLabel: z.string().min(1),
});
export type CommentaryItem = z.infer<typeof CommentaryItemSchema>;

export const SampleMatchSchema = z.object({
  id: z.string().min(1),
  tournamentName: z.string().min(1),
  formatLabel: z.string().min(1),
  oversLimit: z.number().int().min(1).max(50),
  playersPerSide: z.number().int().min(2).max(11),
  venue: z.string().min(1),
  scheduledAt: z.string().min(1),
  status: MatchStatusSchema,
  tossNote: z.string().min(1),
  statusNote: z.string().min(1),
  target: z.number().int().min(1).optional(),
  requiredRunRate: z.number().min(0).optional(),
  currentRunRate: z.number().min(0).optional(),
  teamA: TeamSummarySchema,
  teamB: TeamSummarySchema,
  batters: z.array(BatterStatSchema),
  bowlers: z.array(BowlerStatSchema),
  currentOverBalls: z.array(BallTokenSchema),
  commentary: z.array(CommentaryItemSchema),
  hasYouTubeStream: z.boolean(),
  hasFacebookStream: z.boolean(),
  streamProfileLabel: z.string(),
});
export type SampleMatch = z.infer<typeof SampleMatchSchema>;
