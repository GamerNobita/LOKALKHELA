import { z } from 'zod';
import { supabase } from '../lib/supabase';
import type { UserRole } from '../types/database';

export const CreateInvitationInputSchema = z.object({
  matchId: z.string().uuid('Select a valid match'),
  invitedRole: z.enum(['scorer', 'assistant_scorer', 'admin']),
  maxUses: z.number().int().min(1).max(50),
  expiresInHours: z.number().int().min(1).max(168),
  requiresAdminApproval: z.boolean(),
});
export type CreateInvitationInput = z.infer<typeof CreateInvitationInputSchema>;

export interface InvitationRow {
  id: string;
  match_id: string;
  invited_role: UserRole;
  requires_admin_approval: boolean;
  max_uses: number;
  use_count: number;
  expires_at: string;
  revoked_at: string | null;
  created_at: string;
}

export interface MatchMemberWithProfile {
  id: string;
  match_id: string;
  user_id: string;
  member_role: 'admin' | 'scorer' | 'assistant_scorer';
  is_approved: boolean;
  revoked_at: string | null;
  created_at: string;
  profile?: {
    display_name: string;
    role: UserRole;
  } | null;
}

export type InvitationComputedStatus = 'active' | 'expired' | 'revoked' | 'exhausted';

export function evaluateInvitationStatus(
  inv: Pick<InvitationRow, 'revoked_at' | 'expires_at' | 'use_count' | 'max_uses'>,
  now: Date = new Date()
): InvitationComputedStatus {
  if (inv.revoked_at) return 'revoked';
  if (new Date(inv.expires_at).getTime() <= now.getTime()) return 'expired';
  if (inv.use_count >= inv.max_uses) return 'exhausted';
  return 'active';
}

function requireClient() {
  if (!supabase) {
    throw new Error('Supabase is not configured.');
  }
  return supabase;
}

export async function createMatchInvitation(input: CreateInvitationInput): Promise<{
  invitationId: string;
  plainToken: string;
  invitePath: string;
  expiresAt: string;
}> {
  const parsed = CreateInvitationInputSchema.parse(input);
  const client = requireClient();

  const { data, error } = await client.rpc('create_match_invitation', {
    p_match_id: parsed.matchId,
    p_invited_role: parsed.invitedRole,
    p_max_uses: parsed.maxUses,
    p_expires_in_hours: parsed.expiresInHours,
    p_requires_admin_approval: parsed.requiresAdminApproval,
  });

  if (error) throw new Error(error.message);

  const payload = data as {
    invitation_id: string;
    plain_token: string;
    expires_at: string;
  };

  return {
    invitationId: payload.invitation_id,
    plainToken: payload.plain_token,
    invitePath: `/invite/${payload.plain_token}`,
    expiresAt: payload.expires_at,
  };
}

export async function fetchInvitationsForMatch(matchId: string): Promise<InvitationRow[]> {
  const client = requireClient();
  const { data, error } = await client
    .from('invitations')
    .select(
      'id, match_id, invited_role, requires_admin_approval, max_uses, use_count, expires_at, revoked_at, created_at'
    )
    .eq('match_id', matchId)
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as InvitationRow[];
}

export async function revokeMatchInvitation(invitationId: string): Promise<void> {
  const client = requireClient();
  const { error } = await client.rpc('revoke_match_invitation', {
    p_invitation_id: invitationId,
  });
  if (error) throw new Error(error.message);
}

export async function fetchMatchMembersForMatch(
  matchId: string
): Promise<MatchMemberWithProfile[]> {
  const client = requireClient();
  const { data, error } = await client
    .from('match_members')
    .select(
      'id, match_id, user_id, member_role, is_approved, revoked_at, created_at, profile:profiles!match_members_user_id_fkey(display_name, role)'
    )
    .eq('match_id', matchId)
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as MatchMemberWithProfile[];
}

export async function approveMatchMember(
  matchId: string,
  userId: string,
  isApproved: boolean
): Promise<void> {
  const client = requireClient();
  const { error } = await client.rpc('approve_match_member', {
    p_match_id: matchId,
    p_user_id: userId,
    p_is_approved: isApproved,
  });
  if (error) throw new Error(error.message);
}
