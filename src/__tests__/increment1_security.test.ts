import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';

const migration006Path = path.resolve(
  process.cwd(),
  'supabase/migrations/006_match_ownership_rls.sql'
);

function readMigration006(): string {
  return fs.readFileSync(migration006Path, 'utf8');
}

function extractSqlBlock(sql: string, startMarker: string, endMarker: string): string {
  const start = sql.indexOf(startMarker);
  if (start === -1) return '';
  const end = sql.indexOf(endMarker, start + startMarker.length);
  return end === -1 ? sql.slice(start) : sql.slice(start, end);
}

describe('Increment 1: Match Ownership, Safe Migration & Multi-Tenant RLS', () => {
  it('adds owner_id safely without arbitrary fallback and preserves orphaned rows for manual review', () => {
    const sql = readMigration006();

    expect(sql).toContain('ADD COLUMN IF NOT EXISTS owner_id UUID REFERENCES public.profiles(id)');
    expect(sql).toContain('ALTER COLUMN owner_id SET DEFAULT auth.uid()');

    // Backfill strictly requires non-null created_by matching an existing profile
    expect(sql).toContain('SET owner_id = m.created_by');
    expect(sql).toContain('WHERE m.owner_id IS NULL');
    expect(sql).toContain('AND m.created_by IS NOT NULL');

    // Must never assign orphaned matches to an arbitrary first profile/owner
    expect(sql).not.toMatch(/LIMIT\s+1/i);
    expect(sql).toContain('CREATE OR REPLACE VIEW public.unresolved_match_ownership');
    expect(sql).toContain('RAISE NOTICE');
  });

  it('allows any verified authenticated user to create matches without manual platform approval', () => {
    const sql = readMigration006();
    const fnBlock = extractSqlBlock(
      sql,
      'CREATE OR REPLACE FUNCTION public.is_verified_authenticated_user()',
      '$$;'
    );

    expect(fnBlock).toContain('auth.uid() IS NOT NULL');
    expect(fnBlock).toContain('email_confirmed_at');
    expect(fnBlock).toContain('confirmed_at');
    expect(fnBlock).not.toContain("role IN ('owner', 'admin')");

    expect(sql).toContain('CREATE POLICY matches_verified_owner_insert ON public.matches');
    expect(sql).toContain('public.is_verified_authenticated_user()');
    expect(sql).toContain('AND owner_id = auth.uid()');
  });

  it('prevents owner_id reassignment by ordinary users and blocks cross-match control', () => {
    const sql = readMigration006();

    // Immutable owner_id trigger on matches
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.prevent_match_owner_change()');
    expect(sql).toContain('CREATE TRIGGER trg_prevent_match_owner_change');
    expect(sql).toContain('BEFORE UPDATE ON public.matches');
    expect(sql).toContain('OLD.owner_id IS NULL AND public.is_platform_admin()');

    // Match updates/deletes, invitations, members, and streaming are strictly Match Owner scoped
    expect(sql).toContain('CREATE POLICY matches_owner_update ON public.matches');
    expect(sql).toContain('FOR UPDATE USING (public.is_match_owner(id))');
    expect(sql).toContain('CREATE POLICY matches_owner_delete ON public.matches');
    expect(sql).toContain('FOR DELETE USING (public.is_match_owner(id))');

    expect(sql).toContain('CREATE POLICY stream_sessions_owner_write ON public.stream_sessions');
    expect(sql).toContain('FOR ALL USING (public.is_match_owner(match_id))');

    expect(sql).toContain('CREATE POLICY stream_destinations_owner_write ON public.stream_destinations');
    expect(sql).toContain('public.is_stream_session_owner(stream_session_id)');

    // Old global admin bypass function must be dropped cleanly
    expect(sql).toContain('DROP FUNCTION IF EXISTS public.is_owner_or_admin();');
  });

  it('scopes scorer permissions strictly to match owner or approved non-revoked match_members', () => {
    const sql = readMigration006();
    const scorerFn = extractSqlBlock(
      sql,
      'CREATE OR REPLACE FUNCTION public.is_match_scorer(p_match_id UUID)',
      '$$;'
    );

    expect(scorerFn).toContain('public.is_verified_authenticated_user()');
    expect(scorerFn).toContain('public.is_match_owner(p_match_id)');
    expect(scorerFn).toContain('mm.match_id = p_match_id');
    expect(scorerFn).toContain('mm.user_id = auth.uid()');
    expect(scorerFn).toContain('mm.is_approved = true');
    expect(scorerFn).toContain('mm.revoked_at IS NULL');
    expect(scorerFn).toContain("mm.member_role IN ('scorer', 'assistant_scorer')");

    // No global admin bypass inside is_match_scorer
    expect(scorerFn).not.toContain('is_owner_or_admin');
    expect(scorerFn).not.toContain('is_platform_admin');
  });

  it('restricts invitations to scorer/assistant_scorer, enforces match ownership, and prevents profile role escalation', () => {
    const sql = readMigration006();

    expect(sql).toContain("CHECK (invited_role IN ('scorer', 'assistant_scorer')) NOT VALID");

    const createInvFn = extractSqlBlock(
      sql,
      'CREATE OR REPLACE FUNCTION public.create_match_invitation(',
      '$$;'
    );
    expect(createInvFn).toContain('public.is_match_owner(p_match_id)');
    expect(createInvFn).toContain("p_invited_role NOT IN ('scorer', 'assistant_scorer')");
    expect(createInvFn).not.toContain('is_owner_or_admin');

    const revokeInvFn = extractSqlBlock(
      sql,
      'CREATE OR REPLACE FUNCTION public.revoke_match_invitation(',
      '$$;'
    );
    expect(revokeInvFn).toContain('public.is_match_owner(v_match_id)');

    const approveMemberFn = extractSqlBlock(
      sql,
      'CREATE OR REPLACE FUNCTION public.approve_match_member(',
      '$$;'
    );
    expect(approveMemberFn).toContain('public.is_match_owner(p_match_id)');
    expect(approveMemberFn).toContain("member_role IN ('scorer', 'assistant_scorer')");

    const revokeMemberFn = extractSqlBlock(
      sql,
      'CREATE OR REPLACE FUNCTION public.revoke_match_member(',
      '$$;'
    );
    expect(revokeMemberFn).toContain('public.is_match_owner(p_match_id)');

    const acceptFn = extractSqlBlock(
      sql,
      'CREATE OR REPLACE FUNCTION public.accept_match_invitation(',
      '$$;'
    );
    expect(acceptFn).toContain('public.is_verified_authenticated_user()');
    expect(acceptFn).toContain("v_inv.invited_role NOT IN ('scorer', 'assistant_scorer')");
    // Must NEVER escalate global public.profiles.role upon accepting a match invite
    expect(acceptFn).not.toMatch(/UPDATE\s+public\.profiles/i);
  });

  it('hardens SECURITY DEFINER search_path, revokes anon execution on RPCs, and preserves existing data', () => {
    const sql = readMigration006();
    const sqlNoComments = sql.replace(/--.*$/gm, '');

    const secDefinerMatches = sqlNoComments.match(/\bSECURITY DEFINER\b/g) ?? [];
    const searchPathMatches = sqlNoComments.match(/\bSET search_path\s*=\s*public\b/g) ?? [];
    expect(secDefinerMatches.length).toBeGreaterThanOrEqual(14);
    expect(searchPathMatches.length).toBe(secDefinerMatches.length);
    expect(sqlNoComments).not.toContain('pg_temp');

    // Mutation RPCs must revoke execution from PUBLIC and anon
    for (const rpcName of [
      'commit_delivery',
      'void_delivery',
      'correct_delivery',
      'create_match_invitation',
      'revoke_match_invitation',
      'accept_match_invitation',
      'approve_match_member',
      'revoke_match_member',
      'set_user_role',
      'assign_orphaned_match_owner',
    ]) {
      expect(sql).toContain(`REVOKE ALL ON FUNCTION public.${rpcName}`);
      expect(sql).toContain(`FROM PUBLIC, anon`);
    }

    // Non-destructive guarantees & zero stream key storage
    expect(sql).not.toMatch(/DROP\s+TABLE/i);
    expect(sql).not.toMatch(/TRUNCATE\s+/i);
    expect(sql).not.toMatch(/DELETE\s+FROM/i);
    expect(sql).not.toContain('stream_key');
    expect(sql).not.toContain('ingest_url');
  });
});
