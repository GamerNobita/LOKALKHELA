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

export interface TeamRow {
  id: string;
  name: string;
  short_name: string;
  city: string;
  logo_url: string | null;
  primary_color: string;
  created_at: string;
}

export interface PlayerRow {
  id: string;
  team_id: string | null;
  full_name: string;
  batting_style: string | null;
  bowling_style: string | null;
  jersey_number: number | null;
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
  overs_limit: number;
  players_per_side: number;
  team_a_id: string;
  team_b_id: string;
  venue: string;
  scheduled_at: string;
  status: 'scheduled' | 'live' | 'innings_break' | 'completed' | 'abandoned';
  toss_winner_team_id: string | null;
  toss_decision: 'bat' | 'bowl' | null;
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

export const CreateMatchInputSchema = z
  .object({
    tournament_id: z.string().uuid().nullable().optional(),
    title: z.string().trim().min(3, 'Match title must be at least 3 characters'),
    format_label: z.string().trim().min(2).max(24),
    overs_limit: z.number().int().min(1).max(50),
    players_per_side: z.number().int().min(2).max(11),
    team_a_id: z.string().uuid(),
    team_b_id: z.string().uuid(),
    venue: z.string().trim().min(2, 'Venue is required'),
    scheduled_at: z.string().min(1),
    is_public: z.boolean().default(true),
  })
  .refine((data) => data.team_a_id !== data.team_b_id, {
    message: 'Team A and Team B must be different teams.',
    path: ['team_b_id'],
  });
export type CreateMatchInput = z.infer<typeof CreateMatchInputSchema>;
