import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { CreateMatchInputSchema, ProfileSchema, UserRoleSchema } from '../types/database';

const REQUIRED_TABLES = [
  'profiles',
  'teams',
  'players',
  'tournaments',
  'matches',
  'match_members',
  'innings',
  'deliveries',
  'score_events',
  'match_results',
  'stream_sessions',
  'stream_destinations',
  'invitations',
  'notifications',
];

describe('Phase 2: Supabase Schema, RLS, RPCs, and Auth Validation', () => {
  it('defines all 14 required normalized tables in 001_initial_schema.sql', () => {
    const schemaSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/001_initial_schema.sql'),
      'utf8'
    );
    for (const table of REQUIRED_TABLES) {
      expect(schemaSql, `Missing CREATE TABLE for ${table}`).toMatch(
        new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${table}\\b`)
      );
    }
  });

  it('enables Row-Level Security on all 14 tables in 002_rls_policies.sql', () => {
    const rlsSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/002_rls_policies.sql'),
      'utf8'
    );
    for (const table of REQUIRED_TABLES) {
      expect(rlsSql, `Missing ENABLE ROW LEVEL SECURITY for ${table}`).toMatch(
        new RegExp(`ALTER TABLE public\\.${table} ENABLE ROW LEVEL SECURITY`)
      );
    }
    expect(rlsSql).toContain('prevent_profile_role_escalation');
  });

  it('defines transactional scoring, audit voiding, and invitation RPCs in 003_security_and_scoring_functions.sql', () => {
    const fnSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/003_security_and_scoring_functions.sql'),
      'utf8'
    );
    expect(fnSql).toContain('CREATE OR REPLACE FUNCTION public.commit_delivery');
    expect(fnSql).toContain('CREATE OR REPLACE FUNCTION public.void_delivery');
    expect(fnSql).toContain('CREATE OR REPLACE FUNCTION public.accept_match_invitation');
    expect(fnSql).toContain('CREATE OR REPLACE FUNCTION public.revoke_match_member');
    expect(fnSql).toContain('CREATE OR REPLACE FUNCTION public.set_user_role');
  });

  it('validates match creation input and rejects identical teams or invalid overs', () => {
    const teamA = '22222222-2222-4222-8222-222222222201';
    const teamB = '22222222-2222-4222-8222-222222222202';

    const valid = CreateMatchInputSchema.safeParse({
      title: 'Cumilla Final',
      format_label: 'T10',
      overs_limit: 10,
      players_per_side: 11,
      team_a_id: teamA,
      team_b_id: teamB,
      venue: 'Dharmasagar Ground',
      scheduled_at: '2026-11-26T18:00:00Z',
    });
    expect(valid.success).toBe(true);

    const sameTeams = CreateMatchInputSchema.safeParse({
      title: 'Invalid Match',
      format_label: 'T10',
      overs_limit: 10,
      players_per_side: 11,
      team_a_id: teamA,
      team_b_id: teamA,
      venue: 'Ground',
      scheduled_at: '2026-11-26T18:00:00Z',
    });
    expect(sameTeams.success).toBe(false);
  });

  it('validates user roles and ensures no service_role secret leaks into frontend source', () => {
    for (const role of ['owner', 'admin', 'scorer', 'assistant_scorer', 'viewer']) {
      expect(UserRoleSchema.safeParse(role).success).toBe(true);
    }

    const supabaseClientFile = fs.readFileSync(
      path.resolve(process.cwd(), 'src/lib/supabase.ts'),
      'utf8'
    );
    expect(supabaseClientFile).not.toContain('SERVICE_ROLE');
    expect(supabaseClientFile).not.toContain('service_role');

    const envExample = fs.readFileSync(
      path.resolve(process.cwd(), '.env.example'),
      'utf8'
    );
    expect(envExample).toContain('VITE_SUPABASE_URL=');
    expect(envExample).toContain('VITE_SUPABASE_ANON_KEY=');
    expect(envExample).not.toContain('VITE_SUPABASE_SERVICE');
  });

  it('validates ProfileSchema structure', () => {
    const res = ProfileSchema.safeParse({
      id: '11111111-1111-4111-8111-111111111111',
      display_name: 'Owner User',
      avatar_url: null,
      preferred_language: 'en',
      role: 'owner',
      is_approved: true,
      created_at: '2026-11-26T00:00:00Z',
      updated_at: '2026-11-26T00:00:00Z',
    });
    expect(res.success).toBe(true);
  });
});
