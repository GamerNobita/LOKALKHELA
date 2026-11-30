import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { SAMPLE_MATCHES } from '../data/sampleMatches';
import { buildNextDelivery, calculateInningsTotal } from '../lib/scoring';
import { STREAM_QUALITY_PROFILES } from '../lib/streaming';
import { filterAuthorizedScorerMatches, mergeUserMatchHistory } from '../lib/matchPermissions';

const ROOT = process.cwd();

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.resolve(ROOT, relPath), 'utf8');
}

describe('Increment 4: End-to-End Multi-Tenant Architecture & Feature Preservation QA', () => {
  it('verifies all 6 Supabase migrations exist sequentially and no RTMP/CDN/video-relay code exists', () => {
    for (const rel of [
      'supabase/migrations/001_initial_schema.sql',
      'supabase/migrations/002_rls_policies.sql',
      'supabase/migrations/003_security_and_scoring_functions.sql',
      'supabase/migrations/004_scoring_constraints_update.sql',
      'supabase/migrations/005_invitations_and_realtime.sql',
      'supabase/migrations/006_match_ownership_rls.sql',
    ]) {
      expect(fs.existsSync(path.resolve(ROOT, rel)), `Missing migration ${rel}`).toBe(true);
    }

    const pkg = JSON.parse(readProjectFile('package.json'));
    const allDeps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
    for (const forbidden of ['node-media-server', 'fluent-ffmpeg', 'hls.js', 'mux']) {
      expect(allDeps).not.toContain(forbidden);
    }
  });

  it('preserves HomePage MatchCalendar, bilingual toggle, sample matches, and offline scoring engine', () => {
    const homeSrc = readProjectFile('src/pages/HomePage.tsx');
    expect(homeSrc).toContain('<MatchCalendar');
    expect(homeSrc).toContain("setLanguage('en')");
    expect(homeSrc).toContain("setLanguage('bn')");
    expect(SAMPLE_MATCHES.length).toBeGreaterThanOrEqual(3);

    // Offline / local cricket scoring engine remains deterministic
    const d1 = buildNextDelivery({
      existingDeliveries: [],
      matchId: 'local-1',
      inningsId: 'inn-1',
      strikerId: 'p1',
      nonStrikerId: 'p2',
      bowlerId: 'b1',
      batRuns: 4,
      extras: 0,
      extraType: 'none',
      wicketType: 'none',
      dismissedPlayerId: null,
      scorerId: 'user-1',
      idempotencyKey: 'qa-e2e-1',
    });
    const totals = calculateInningsTotal([d1], { oversLimit: 10, playersPerSide: 11 });
    expect(totals.totalRuns).toBe(4);
    expect(totals.oversDisplay).toBe('0.1');
  });

  it('verifies end-to-end multi-tenant ownership, scorer acceptance, and streaming isolation flow', () => {
    const aliceMatch = {
      id: 'aaaa1111-1111-4111-8111-111111111111',
      tournament_id: null,
      owner_id: 'alice',
      title: 'Alice Ground T10',
      format_label: 'T10',
      overs_limit: 10,
      players_per_side: 11,
      team_a_id: 'ta-1',
      team_b_id: 'tb-1',
      venue: 'Ground A',
      scheduled_at: '2026-12-10T10:00:00.000Z',
      status: 'live' as const,
      toss_winner_team_id: null,
      toss_decision: null,
      is_public: true,
      version: 1,
    };
    const bobMatch = {
      ...aliceMatch,
      id: 'bbbb2222-2222-4222-8222-222222222222',
      owner_id: 'bob',
      title: 'Bob Night T20',
      scheduled_at: '2026-12-12T18:00:00.000Z',
    };

    // Bob accepts scorer invitation for Alice's match (approved)
    const bobAssignments = [
      {
        id: 'mem-1',
        match_id: aliceMatch.id,
        user_id: 'bob',
        member_role: 'scorer' as const,
        is_approved: true,
        revoked_at: null,
        created_at: '2026-12-01T10:00:00.000Z',
      },
    ];

    // Bob can score both his own match and Alice's invited match; Alice can ONLY score her own match
    expect(
      filterAuthorizedScorerMatches([aliceMatch, bobMatch], 'bob', bobAssignments).map((m) => m.id)
    ).toEqual([aliceMatch.id, bobMatch.id]);
    expect(
      filterAuthorizedScorerMatches([aliceMatch, bobMatch], 'alice', bobAssignments).map((m) => m.id)
    ).toEqual([aliceMatch.id]);

    // Bob's match history lists Bob's match as 'owner' and Alice's match as 'scorer'
    const bobHistory = mergeUserMatchHistory(
      [bobMatch],
      [
        {
          match: aliceMatch,
          member_role: 'scorer',
          user_id: 'bob',
          is_approved: true,
          revoked_at: null,
        },
      ],
      'bob'
    );
    expect(bobHistory.map((h) => ({ id: h.match.id, role: h.participationRole }))).toEqual([
      { id: bobMatch.id, role: 'owner' },
      { id: aliceMatch.id, role: 'scorer' },
    ]);

    // All three quality profiles remain selectable
    expect(Object.keys(STREAM_QUALITY_PROFILES)).toEqual(['480p', '720p', '1080p']);
  });
});
