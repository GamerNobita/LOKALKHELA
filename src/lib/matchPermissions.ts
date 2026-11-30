import type { MatchMemberRow, MatchRow } from '../types/database';

export type MatchParticipationRole = 'owner' | 'scorer' | 'assistant_scorer';

export interface UserMatchHistoryEntry {
  match: MatchRow;
  participationRole: MatchParticipationRole;
}

export function isMatchOwnedByUser(
  match: Pick<MatchRow, 'owner_id'>,
  userId: string | null | undefined
): boolean {
  if (!userId || !match.owner_id) return false;
  return match.owner_id === userId;
}

export function filterOwnedMatchesForManagement(
  matches: MatchRow[],
  userId: string | null | undefined
): MatchRow[] {
  if (!userId) return [];
  return matches.filter((m) => isMatchOwnedByUser(m, userId));
}

export function isApprovedActiveMemberForMatch(
  assignment: Pick<MatchMemberRow, 'match_id' | 'user_id' | 'member_role' | 'is_approved' | 'revoked_at'>,
  matchId: string,
  userId: string
): boolean {
  return (
    assignment.match_id === matchId &&
    assignment.user_id === userId &&
    assignment.is_approved === true &&
    assignment.revoked_at === null &&
    (assignment.member_role === 'scorer' || assignment.member_role === 'assistant_scorer')
  );
}

export function canUserScoreMatch(
  match: Pick<MatchRow, 'id' | 'owner_id'>,
  userId: string | null | undefined,
  assignments: Pick<
    MatchMemberRow,
    'match_id' | 'user_id' | 'member_role' | 'is_approved' | 'revoked_at'
  >[]
): boolean {
  if (!userId) return false;
  if (isMatchOwnedByUser(match, userId)) return true;
  return assignments.some((a) => isApprovedActiveMemberForMatch(a, match.id, userId));
}

export function filterAuthorizedScorerMatches(
  candidateMatches: MatchRow[],
  userId: string | null | undefined,
  assignments: Pick<
    MatchMemberRow,
    'match_id' | 'user_id' | 'member_role' | 'is_approved' | 'revoked_at'
  >[]
): MatchRow[] {
  if (!userId) return [];
  const seen = new Set<string>();
  const result: MatchRow[] = [];

  for (const match of candidateMatches) {
    if (seen.has(match.id)) continue;
    if (canUserScoreMatch(match, userId, assignments)) {
      seen.add(match.id);
      result.push(match);
    }
  }
  return result;
}

export function mergeUserMatchHistory(
  ownedMatches: MatchRow[],
  assignedRecords: Array<{
    match: MatchRow | null;
    member_role: MatchMemberRow['member_role'];
    user_id: string;
    is_approved: boolean;
    revoked_at: string | null;
  }>,
  userId: string
): UserMatchHistoryEntry[] {
  const byMatchId = new Map<string, UserMatchHistoryEntry>();

  for (const match of ownedMatches) {
    if (isMatchOwnedByUser(match, userId)) {
      byMatchId.set(match.id, { match, participationRole: 'owner' });
    }
  }

  for (const item of assignedRecords) {
    if (!item.match) continue;
    if (
      item.user_id !== userId ||
      !item.is_approved ||
      item.revoked_at !== null
    ) {
      continue;
    }
    if (byMatchId.has(item.match.id)) continue;

    const normalizedRole: MatchParticipationRole =
      item.member_role === 'assistant_scorer' ? 'assistant_scorer' : 'scorer';

    byMatchId.set(item.match.id, {
      match: item.match,
      participationRole: normalizedRole,
    });
  }

  return Array.from(byMatchId.values()).sort(
    (a, b) =>
      new Date(b.match.scheduled_at).getTime() - new Date(a.match.scheduled_at).getTime()
  );
}
