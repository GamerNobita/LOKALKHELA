import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import {
  CreateInvitationInputSchema,
  evaluateInvitationStatus,
} from '../services/invitationsService';
import { mergeDeliveryIdempotently } from '../hooks/useMatchRealtime';
import type { Delivery } from '../lib/scoring';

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

describe('Phase 4: Scorer Invitations & Realtime Synchronization', () => {
  it('evaluates active, expired, revoked, and exhausted invitation states accurately', () => {
    const now = new Date('2026-11-26T12:00:00Z');

    expect(
      evaluateInvitationStatus(
        {
          revoked_at: null,
          expires_at: '2026-11-27T12:00:00Z',
          use_count: 0,
          max_uses: 1,
        },
        now
      )
    ).toBe('active');

    expect(
      evaluateInvitationStatus(
        {
          revoked_at: '2026-11-26T11:00:00Z',
          expires_at: '2026-11-27T12:00:00Z',
          use_count: 0,
          max_uses: 1,
        },
        now
      )
    ).toBe('revoked');

    expect(
      evaluateInvitationStatus(
        {
          revoked_at: null,
          expires_at: '2026-11-26T11:59:00Z',
          use_count: 0,
          max_uses: 1,
        },
        now
      )
    ).toBe('expired');

    expect(
      evaluateInvitationStatus(
        {
          revoked_at: null,
          expires_at: '2026-11-27T12:00:00Z',
          use_count: 2,
          max_uses: 2,
        },
        now
      )
    ).toBe('exhausted');
  });

  it('validates CreateInvitationInputSchema constraints', () => {
    const valid = CreateInvitationInputSchema.safeParse({
      matchId: '44444444-4444-4444-8444-444444444401',
      invitedRole: 'scorer',
      maxUses: 1,
      expiresInHours: 24,
      requiresAdminApproval: false,
    });
    expect(valid.success).toBe(true);

    const invalidRole = CreateInvitationInputSchema.safeParse({
      matchId: '44444444-4444-4444-8444-444444444401',
      invitedRole: 'owner',
      maxUses: 1,
      expiresInHours: 24,
      requiresAdminApproval: false,
    });
    expect(invalidRole.success).toBe(false);
  });

  it('merges Realtime deliveries idempotently and updates voided deliveries in place', () => {
    const d1 = makeDelivery({ id: 'db-1', sequenceNumber: 1, batRuns: 4, totalRuns: 4, idempotencyKey: 'k1' });
    const d2 = makeDelivery({ id: 'db-2', sequenceNumber: 2, batRuns: 1, totalRuns: 1, idempotencyKey: 'k2' });

    // Duplicate broadcast should not double-append
    let list = mergeDeliveryIdempotently([d1], d1);
    expect(list).toHaveLength(1);

    list = mergeDeliveryIdempotently(list, d2);
    expect(list).toHaveLength(2);

    // Void update broadcast replaces existing delivery in-place
    const d2Voided = { ...d2, isVoided: true };
    list = mergeDeliveryIdempotently(list, d2Voided);
    expect(list).toHaveLength(2);
    expect(list[1].isVoided).toBe(true);
  });

  it('verifies 005_invitations_and_realtime.sql only publishes public-safe tables and hashes invite tokens', () => {
    const sql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/005_invitations_and_realtime.sql'),
      'utf8'
    );
    expect(sql).toContain('ALTER PUBLICATION supabase_realtime ADD TABLE public.deliveries');
    expect(sql).toContain('ALTER PUBLICATION supabase_realtime ADD TABLE public.innings');
    expect(sql).not.toContain('ADD TABLE public.invitations');
    expect(sql).not.toContain('ADD TABLE public.profiles');
    expect(sql).toContain("digest(v_plain_token, 'sha256')");
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.revoke_match_invitation');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.approve_match_member');
  });
});
