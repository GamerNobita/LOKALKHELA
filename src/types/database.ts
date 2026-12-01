import { z } from 'zod';

export const UserRoleSchema = z.enum([
  'owner',
  'admin',
  'scorer',
  'assistant_scorer',
  'viewer',
]);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const ProfileSchema = z.object({
  id: z.string().uuid(),
  display_name: z.string().min(1),
  avatar_url: z.string().nullable(),
  preferred_language: z.enum(['en', 'bn']),
  role: UserRoleSchema,
  is_approved: z.boolean(),
  created_at: z.string(),
  updated_at: z.string(),
});
export type Profile = z.infer<typeof ProfileSchema>;

export const PlayingRoleSchema = z.enum([
  'batter',
  'bowler',
  'all_rounder',
  'wicket_keeper',
]);
export type PlayingRole = z.infer<typeof PlayingRoleSchema>;

export const MatchFormatSchema = z.enum(['T10', 'T20', 'ODI', 'Test', 'Custom']);
export type MatchFormat = z.infer<typeof MatchFormatSchema>;

export const MatchRulesConfigSchema = z.object({
  impactPlayerEnabled: z.boolean().default(false),
  maxImpactSubsPerTeam: z.number().int().min(1).max(5).default(1),
  powerplayOvers: z.number().int().min(0).max(50).default(0),
  superOverEnabled: z.boolean().default(true),
  allowNonConsecutiveBowler: z.boolean().default(false),
});
export type MatchRulesConfig = z.infer<typeof MatchRulesConfigSchema>;

export const DEFAULT_MATCH_RULES_CONFIG: MatchRulesConfig = {
  impactPlayerEnabled: false,
  maxImpactSubsPerTeam: 1,
  powerplayOvers: 0,
  superOverEnabled: true,
  allowNonConsecutiveBowler: false,
};

export interface TeamRow {
  id: string;
  name: string;
  short_name: string;
  city: string;
  logo_url: string | null;
  primary_color: string;
  description?: string;
  created_by?: string | null;
  created_at: string;
}

export interface PlayerRow {
  id: string;
  team_id: string | null;
  full_name: string;
  playing_role?: PlayingRole;
  batting_style: string | null;
  bowling_style: string | null;
  jersey_number: number | null;
  photo_url?: string | null;
  linked_profile_id?: string | null;
  created_by?: string | null;
  is_active: boolean;
}

export interface TournamentRow {
  id: string;
  name: string;
  slug: string;
  format_label: string;
  default_overs_limit: number;
  default_players_per_side: number;
  season_label: string;
  is_public: boolean;
}

export interface MatchRow {
  id: string;
  tournament_id: string | null;
  owner_id?: string | null;
  title: string;
  format_label: string;
  match_format?: MatchFormat;
  overs_limit: number;
  players_per_side: number;
  team_a_id: string;
  team_b_id: string;
  venue: string;
  scheduled_at: string;
  status: 'scheduled' | 'live' | 'innings_break' | 'completed' | 'abandoned';
  toss_winner_team_id: string | null;
  toss_decision: 'bat' | 'bowl' | null;
  rules_config?: Partial<MatchRulesConfig> | null;
  is_public: boolean;
  version: number;
  team_a?: TeamRow;
  team_b?: TeamRow;
  tournament?: TournamentRow | null;
}

export interface MatchMemberRow {
  id: string;
  match_id: string;
  user_id: string;
  member_role: 'admin' | 'scorer' | 'assistant_scorer';
  is_approved: boolean;
  revoked_at: string | null;
  created_at: string;
}

export type SquadRole =
  | 'playing_xi'
  | 'substitute'
  | 'impact_candidate'
  | 'impact_in'
  | 'impact_out';

export interface MatchSquadMemberRow {
  id: string;
  match_id: string;
  team_id: string;
  player_id: string;
  squad_role: SquadRole;
  batting_order: number | null;
  is_captain: boolean;
  is_wicket_keeper: boolean;
  created_at?: string;
}

export interface MatchSubstitutionRow {
  id: string;
  match_id: string;
  innings_id: string | null;
  team_id: string;
  player_out_id: string;
  player_in_id: string;
  substitution_type: 'impact_player' | 'concussion' | 'tactical';
  over_index: number;
  legal_ball_count: number;
  reason: string | null;
  actor_id: string;
  is_voided?: boolean;
  voided_at?: string | null;
  voided_by?: string | null;
  void_reason?: string | null;
  replaces_substitution_id?: string | null;
  created_at: string;
}

export const HighlightCategorySchema = z.enum([
  'six',
  'four',
  'wicket',
  'great_catch',
  'run_out',
  'custom',
]);
export type HighlightCategory = z.infer<typeof HighlightCategorySchema>;

export interface MatchHighlightRow {
  id: string;
  match_id: string;
  innings_id: string | null;
  delivery_id: string | null;
  category: HighlightCategory;
  title: string;
  notes: string | null;
  over_index: number;
  legal_ball_count: number;
  event_timestamp: string;
  is_voided: boolean;
  created_by: string;
  created_at: string;
}

export const CreateMatchInputSchema = z
  .object({
    tournament_id: z.string().uuid().nullable().optional(),
    title: z.string().trim().min(3, 'Match title must be at least 3 characters'),
    format_label: z.string().trim().min(2).max(24),
    match_format: MatchFormatSchema.default('T10'),
    overs_limit: z.number().int().min(1).max(450),
    players_per_side: z.number().int().min(2).max(11),
    team_a_id: z.string().uuid(),
    team_b_id: z.string().uuid(),
    venue: z.string().trim().min(2, 'Venue is required'),
    scheduled_at: z.string().min(1),
    toss_winner_team_id: z.string().uuid().nullable().optional(),
    toss_decision: z.enum(['bat', 'bowl']).nullable().optional(),
    rules_config: MatchRulesConfigSchema.optional(),
    is_public: z.boolean().default(true),
  })
  .refine((data) => data.team_a_id !== data.team_b_id, {
    message: 'Team A and Team B must be different teams.',
    path: ['team_b_id'],
  });
export type CreateMatchInput = z.infer<typeof CreateMatchInputSchema>;
