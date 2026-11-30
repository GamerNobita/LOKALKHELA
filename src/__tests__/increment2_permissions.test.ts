import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import {
  canUserScoreMatch,
  filterAuthorizedScorerMatches,
  filterOwnedMatchesForManagement,
  mergeUserMatchHistory,
} from '../lib/matchPermissions';
import { CreateInvitationInputSchema } from '../services/invitationsService';
import type { MatchMemberRow, MatchRow } from '../types/database';

function makeMatch(overrides: Partial<MatchRow> = {}): MatchRow {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    tournament_id: null,
    owner_id: 'owner-user-1',
    title: 'Sample Local Match',
    format_label: 'T10',
    overs_limit: 10,
    players_per_side: 11,
    team_a_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    team_b_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    venue: 'Local Ground',
    scheduled_at: '2026-12-01T10:00:00.000Z',
    status: 'scheduled',
    toss_winner_team_id: null,
    toss_decision: null,
    is_public: true,
    version: 1,
    ...overrides,
  };
}

function makeAssignment(overrides: Partial<MatchMemberRow> = {}): MatchMemberRow {
  return {
    id: 'member-1',
    match_id: '22222222-2222-4222-8222-222222222222',
    user_id: 'scorer-user-1',
    member_role: 'scorer',
    is_approved: true,
    revoked_at: null,
    created_at: '2026-11-30T10:00:00.000Z',
    ...overrides,
  };
}

describe('Increment 2: Multi-Tenant Match Permissions, Scorer Isolation & Invitations', () => {
  it('filterOwnedMatchesForManagement strictly returns only matches owned by the current user and excludes orphaned/other-owner matches', () => {
    const ownMatch = makeMatch({ id: 'm-own', owner_id: 'user-a' });
    const otherMatch = makeMatch({ id: 'm-other', owner_id: 'user-b' });
    const orphanMatch = makeMatch({ id: 'm-orphan', owner_id: null });

    const filtered = filterOwnedMatchesForManagement(
      [ownMatch, otherMatch, orphanMatch],
      'user-a'
    );

    expect(filtered.map((m) => m.id)).toEqual(['m-own']);
    expect(filterOwnedMatchesForManagement([ownMatch], null)).toEqual([]);
  });

  it('canUserScoreMatch and filterAuthorizedScorerMatches isolate scoring strictly by ownership or approved active match assignment', () => {
    const ownedMatch = makeMatch({ id: 'm-owned', owner_id: 'user-1' });
    const invitedMatch = makeMatch({ id: 'm-invited', owner_id: 'user-2' });
    const pendingMatch = makeMatch({ id: 'm-pending', owner_id: 'user-2' });
    const revokedMatch = makeMatch({ id: 'm-revoked', owner_id: 'user-2' });
    const legacyAdminRoleMatch = makeMatch({ id: 'm-legacy-admin', owner_id: 'user-2' });
    const unrelatedMatch = makeMatch({ id: 'm-unrelated', owner_id: 'user-3' });

    const assignments: MatchMemberRow[] = [
      makeAssignment({
        match_id: 'm-invited',
        user_id: 'user-1',
        member_role: 'assistant_scorer',
        is_approved: true,
        revoked_at: null,
      }),
      makeAssignment({
        match_id: 'm-pending',
        user_id: 'user-1',
        member_role: 'scorer',
        is_approved: false,
        revoked_at: null,
      }),
      makeAssignment({
        match_id: 'm-revoked',
        user_id: 'user-1',
        member_role: 'scorer',
        is_approved: true,
        revoked_at: '2026-11-30T11:00:00.000Z',
      }),
      makeAssignment({
        match_id: 'm-legacy-admin',
        user_id: 'user-1',
        member_role: 'admin',
        is_approved: true,
        revoked_at: null,
      }),
      makeAssignment({
        match_id: 'm-unrelated',
        user_id: 'user-99',
        member_role: 'scorer',
        is_approved: true,
        revoked_at: null,
      }),
    ];

    expect(canUserScoreMatch(ownedMatch, 'user-1', assignments)).toBe(true);
    expect(canUserScoreMatch(invitedMatch, 'user-1', assignments)).toBe(true);
    expect(canUserScoreMatch(pendingMatch, 'user-1', assignments)).toBe(false);
    expect(canUserScoreMatch(revokedMatch, 'user-1', assignments)).toBe(false);
    expect(canUserScoreMatch(legacyAdminRoleMatch, 'user-1', assignments)).toBe(false);
    expect(canUserScoreMatch(unrelatedMatch, 'user-1', assignments)).toBe(false);

    const authorized = filterAuthorizedScorerMatches(
      [ownedMatch, invitedMatch, pendingMatch, revokedMatch, legacyAdminRoleMatch, unrelatedMatch],
      'user-1',
      assignments
    );
    expect(authorized.map((m) => m.id)).toEqual(['m-owned', 'm-invited']);
  });

  it('mergeUserMatchHistory deduplicates with owner precedence, excludes revoked/pending assignments, and sorts newest first', () => {
    const ownedOlder = makeMatch({
      id: 'm-1',
      owner_id: 'user-1',
      scheduled_at: '2026-12-01T10:00:00.000Z',
    });
    const assignedNewer = makeMatch({
      id: 'm-2',
      owner_id: 'user-2',
      scheduled_at: '2026-12-05T14:00:00.000Z',
    });
    const revokedMatch = makeMatch({
      id: 'm-3',
      owner_id: 'user-2',
      scheduled_at: '2026-12-06T14:00:00.000Z',
    });

    const history = mergeUserMatchHistory(
      [ownedOlder],
      [
        // Duplicate of ownedOlder as scorer should stay 'owner'
        {
          match: ownedOlder,
          member_role: 'scorer',
          user_id: 'user-1',
          is_approved: true,
          revoked_at: null,
        },
        {
          match: assignedNewer,
          member_role: 'assistant_scorer',
          user_id: 'user-1',
          is_approved: true,
          revoked_at: null,
        },
        {
          match: revokedMatch,
          member_role: 'scorer',
          user_id: 'user-1',
          is_approved: true,
          revoked_at: '2026-11-30T12:00:00.000Z',
        },
      ],
      'user-1'
    );

    expect(history.map((e) => ({ id: e.match.id, role: e.participationRole }))).toEqual([
      { id: 'm-2', role: 'assistant_scorer' },
      { id: 'm-1', role: 'owner' },
    ]);
  });

  it('CreateInvitationInputSchema allows only scorer and assistant_scorer roles and rejects admin/owner', () => {
    const base = {
      matchId: '11111111-1111-4111-8111-111111111111',
      maxUses: 1,
      expiresInHours: 24,
      requiresAdminApproval: false,
    };

    expect(CreateInvitationInputSchema.safeParse({ ...base, invitedRole: 'scorer' }).success).toBe(
      true
    );
    expect(
      CreateInvitationInputSchema.safeParse({ ...base, invitedRole: 'assistant_scorer' }).success
    ).toBe(true);
    expect(CreateInvitationInputSchema.safeParse({ ...base, invitedRole: 'admin' }).success).toBe(
      false
    );
    expect(CreateInvitationInputSchema.safeParse({ ...base, invitedRole: 'owner' }).success).toBe(
      false
    );
  });

  it('removes global admin/owner route locks and cross-match bypasses from App, RequireAuth, Scorer, and Match Hub', () => {
    const appSource = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    const requireAuthSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/auth/RequireAuth.tsx'),
      'utf8'
    );
    const scorerSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/ScoringConsolePage.tsx'),
      'utf8'
    );
    const hubSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/AdminDashboardPage.tsx'),
      'utf8'
    );

    // Every verified user can access /scorer, /admin, and /my-matches without allowedRoles gates
    expect(appSource).not.toContain('allowedRoles={[');
    expect(appSource).toContain('/my-matches');
    expect(requireAuthSource).toContain('email_confirmed_at');
    expect(requireAuthSource).toContain('confirmed_at');

    // Scoring console must only load user-authorized matches via fetchMyMatchHistory
    expect(scorerSource).toContain('fetchMyMatchHistory');
    expect(scorerSource).not.toContain('fetchPublicMatches');

    // Match Hub must scope to owned matches and disallow admin invitations
    expect(hubSource).toContain('fetchMyOwnedMatches');
    expect(hubSource).toContain('fetchScoreEventsForOwnedMatches');
    expect(hubSource).not.toContain('fetchPublicMatches');
    expect(hubSource).not.toContain('fetchRecentScoreEventsForAdmin');
    expect(hubSource).not.toContain('<option value="admin">Match Admin</option>');
  });
});
