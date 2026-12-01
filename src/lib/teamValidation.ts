import { z } from 'zod';
import type { PlayerRow, TeamRow } from '../types/database';

export function sanitizeOptionalHttpUrl(raw: string | null | undefined): string | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('URL must use http:// or https://');
    }
    return parsed.toString();
  } catch {
    throw new Error('Please enter a valid http:// or https:// image URL.');
  }
}

export const TeamInputSchema = z.object({
  name: z.string().trim().min(2, 'Team name must be at least 2 characters').max(60),
  short_name: z
    .string()
    .trim()
    .min(2, 'Short name must be 2 to 5 characters')
    .max(5, 'Short name must be 2 to 5 characters')
    .transform((s) => s.toUpperCase()),
  city: z.string().trim().max(60).default(''),
  logo_url: z
    .string()
    .trim()
    .nullable()
    .optional()
    .transform((val) => (val ? sanitizeOptionalHttpUrl(val) : null)),
  primary_color: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Primary color must be a valid hex color (e.g. #15803D)')
    .default('#15803D'),
  description: z.string().trim().max(240).default(''),
});

export type TeamInput = z.input<typeof TeamInputSchema>;

export const PlayerInputSchema = z.object({
  team_id: z.string().uuid().nullable(),
  full_name: z.string().trim().min(2, 'Player name must be at least 2 characters').max(80),
  jersey_number: z
    .number()
    .int()
    .min(0, 'Jersey number must be 0–999')
    .max(999, 'Jersey number must be 0–999')
    .nullable()
    .optional(),
  playing_role: z
    .enum(['batter', 'bowler', 'all_rounder', 'wicket_keeper'])
    .default('all_rounder'),
  batting_style: z.string().trim().max(40).nullable().optional(),
  bowling_style: z.string().trim().max(40).nullable().optional(),
  photo_url: z
    .string()
    .trim()
    .nullable()
    .optional()
    .transform((val) => (val ? sanitizeOptionalHttpUrl(val) : null)),
  // Roster-only players never require a LocalKhela auth account or profile ID
  linked_profile_id: z.string().uuid().nullable().optional().default(null),
});

export type PlayerInput = z.input<typeof PlayerInputSchema>;

export interface DuplicatePlayerCheckResult {
  hasDuplicateName: boolean;
  hasDuplicateJersey: boolean;
  conflictingPlayer: PlayerRow | null;
  message: string | null;
}

export function normalizePlayerName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function detectDuplicatePlayers(
  existingTeamPlayers: readonly PlayerRow[],
  candidateName: string,
  candidateJersey: number | null | undefined,
  excludePlayerId?: string
): DuplicatePlayerCheckResult {
  const normalizedCandidate = normalizePlayerName(candidateName);
  const activeRoster = existingTeamPlayers.filter(
    (p) => p.is_active && p.id !== excludePlayerId
  );

  const nameMatch = activeRoster.find(
    (p) => normalizePlayerName(p.full_name) === normalizedCandidate
  );
  if (nameMatch) {
    return {
      hasDuplicateName: true,
      hasDuplicateJersey: false,
      conflictingPlayer: nameMatch,
      message: `A player named "${nameMatch.full_name}" is already in this team.`,
    };
  }

  if (typeof candidateJersey === 'number') {
    const jerseyMatch = activeRoster.find((p) => p.jersey_number === candidateJersey);
    if (jerseyMatch) {
      return {
        hasDuplicateName: false,
        hasDuplicateJersey: true,
        conflictingPlayer: jerseyMatch,
        message: `Jersey #${candidateJersey} is already worn by ${jerseyMatch.full_name}.`,
      };
    }
  }

  return {
    hasDuplicateName: false,
    hasDuplicateJersey: false,
    conflictingPlayer: null,
    message: null,
  };
}

export function canUserManageTeam(
  team: Pick<TeamRow, 'created_by'>,
  userId: string | null | undefined,
  isPlatformAdmin = false
): boolean {
  if (!userId) return false;
  if (isPlatformAdmin) return true;
  return Boolean(team.created_by && team.created_by === userId);
}

export function canUserManagePlayer(
  player: Pick<PlayerRow, 'created_by' | 'team_id'>,
  team: Pick<TeamRow, 'created_by'> | null | undefined,
  userId: string | null | undefined,
  isPlatformAdmin = false
): boolean {
  if (!userId) return false;
  if (isPlatformAdmin) return true;
  if (player.created_by && player.created_by === userId) return true;
  if (team?.created_by && team.created_by === userId) return true;
  return false;
}

export function deriveShortName(teamName: string): string {
  const cleaned = teamName.trim().replace(/[^a-zA-Z0-9\s]/g, '');
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    const initials = words.map((w) => w[0]).join('').slice(0, 4).toUpperCase();
    if (initials.length >= 2) return initials;
  }
  const single = cleaned.replace(/\s+/g, '').slice(0, 3).toUpperCase();
  return single.length >= 2 ? single : 'TM';
}
