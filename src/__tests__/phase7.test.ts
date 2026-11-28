import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import {
  buildOverlayUrl,
  DEFAULT_OVERLAY_CONFIG,
  mapDbTotalsToOverlayData,
  mapSampleToOverlayData,
  parseOverlayConfig,
} from '../lib/overlay';
import { calculateInningsTotal, type Delivery } from '../lib/scoring';
import { SAMPLE_MATCHES } from '../data/sampleMatches';
import type { MatchRow, PlayerRow } from '../types/database';
import type { InningsDbRow } from '../services/scoringService';

describe('Phase 7: Broadcast Overlay & External Encoder Compatibility', () => {
  it('parses overlay config merging persisted DB values with URL query overrides and safe fallbacks', () => {
    expect(parseOverlayConfig()).toEqual(DEFAULT_OVERLAY_CONFIG);

    const withPersisted = parseOverlayConfig(
      { layout: 'expanded', fontScale: 'lg', theme: 'contrast', bg: 'transparent' },
      new URLSearchParams('layout=compact&bg=chroma')
    );
    expect(withPersisted).toEqual({
      layout: 'compact',
      fontScale: 'lg',
      theme: 'contrast',
      bg: 'chroma',
    });

    // Malformed query param falls back per-field without discarding valid fields
    const malformed = parseOverlayConfig(
      { layout: 'expanded', theme: 'contrast' },
      new URLSearchParams('layout=invalid_mode&fontScale=sm')
    );
    expect(malformed).toEqual({
      layout: 'standard',
      fontScale: 'sm',
      theme: 'contrast',
      bg: 'transparent',
    });
  });

  it('builds clean overlay URLs with transparent default and optional chroma background', () => {
    const transparentUrl = buildOverlayUrl('https://localkhela.pages.dev/', 'match-123', {
      layout: 'standard',
      fontScale: 'md',
      theme: 'dark',
      bg: 'transparent',
    });
    expect(transparentUrl).toBe(
      'https://localkhela.pages.dev/overlay/match-123?layout=standard&fontScale=md&theme=dark'
    );

    const chromaUrl = buildOverlayUrl('https://localkhela.pages.dev', 'match-123', {
      layout: 'compact',
      fontScale: 'lg',
      theme: 'contrast',
      bg: 'chroma',
    });
    expect(chromaUrl).toBe(
      'https://localkhela.pages.dev/overlay/match-123?layout=compact&fontScale=lg&theme=contrast&bg=chroma'
    );
  });

  it('maps both sample matches and Supabase innings totals into overlay score graphics data', () => {
    const sampleData = mapSampleToOverlayData(SAMPLE_MATCHES[0]);
    expect(sampleData.battingTeamShort).toBe(SAMPLE_MATCHES[0].teamB.shortName);
    expect(sampleData.runs).toBe(SAMPLE_MATCHES[0].teamB.runs);
    expect(sampleData.striker).not.toBeNull();
    expect(sampleData.bowler).not.toBeNull();
    expect(sampleData.isSample).toBe(true);

    const mockMatch: MatchRow = {
      id: '44444444-4444-4444-8444-444444444401',
      tournament_id: 't1',
      team_a_id: 'team-a',
      team_b_id: 'team-b',
      title: 'Comilla Tigers vs Dhaka Hawks',
      format_label: 'T10',
      overs_limit: 10,
      players_per_side: 11,
      venue: 'Dharmasagar Ground',
      scheduled_at: '2026-11-26T10:00:00Z',
      status: 'live',
      toss_winner_team_id: 'team-a',
      toss_decision: 'bat',
      is_public: true,
      version: 1,
      team_a: {
        id: 'team-a',
        name: 'Comilla Tigers',
        short_name: 'COM',
        city: 'Comilla',
        logo_url: null,
        primary_color: '#15803D',
        created_at: '2026-11-26T00:00:00Z',
      },
      team_b: {
        id: 'team-b',
        name: 'Dhaka Hawks',
        short_name: 'DHK',
        city: 'Dhaka',
        logo_url: null,
        primary_color: '#0F172A',
        created_at: '2026-11-26T00:00:00Z',
      },
      tournament: {
        id: 't1',
        name: 'Local Cup',
        slug: 'local-cup',
        format_label: 'T10',
        default_overs_limit: 10,
        default_players_per_side: 11,
        season_label: '2026',
        is_public: true,
      },
    };

    const mockInnings: InningsDbRow = {
      id: 'inn-1',
      match_id: mockMatch.id,
      innings_number: 2,
      batting_team_id: 'team-b',
      bowling_team_id: 'team-a',
      target_runs: 95,
      is_completed: false,
      completion_reason: null,
      version: 1,
    };

    const deliveries: Delivery[] = [
      {
        idempotencyKey: 'k1',
        matchId: mockMatch.id,
        inningsId: 'inn-1',
        sequenceNumber: 1,
        overIndex: 0,
        legalBallCount: 1,
        strikerId: 'p1',
        nonStrikerId: 'p2',
        bowlerId: 'p3',
        batRuns: 4,
        extras: 0,
        extraType: 'none',
        totalRuns: 4,
        isLegalDelivery: true,
        wicketType: 'none',
        dismissedPlayerId: null,
        isFreeHit: false,
        timestamp: '2026-11-26T10:01:00Z',
        scorerId: 'scorer-1',
      },
      {
        idempotencyKey: 'k2',
        matchId: mockMatch.id,
        inningsId: 'inn-1',
        sequenceNumber: 2,
        overIndex: 0,
        legalBallCount: 1,
        strikerId: 'p1',
        nonStrikerId: 'p2',
        bowlerId: 'p3',
        batRuns: 5,
        extras: 1,
        extraType: 'no_ball',
        totalRuns: 6,
        isLegalDelivery: false,
        wicketType: 'none',
        dismissedPlayerId: null,
        isFreeHit: false,
        timestamp: '2026-11-26T10:02:00Z',
        scorerId: 'scorer-1',
      },
    ];

    const players: PlayerRow[] = [
      {
        id: 'p1',
        team_id: 'team-b',
        full_name: 'Rafiul Islam',
        batting_style: null,
        bowling_style: null,
        jersey_number: 7,
        is_active: true,
      },
      {
        id: 'p2',
        team_id: 'team-b',
        full_name: 'Tanvir Ahmed',
        batting_style: null,
        bowling_style: null,
        jersey_number: 18,
        is_active: true,
      },
      {
        id: 'p3',
        team_id: 'team-a',
        full_name: 'Mehedi Hasan',
        batting_style: null,
        bowling_style: null,
        jersey_number: 24,
        is_active: true,
      },
    ];

    const totals = calculateInningsTotal(deliveries, { oversLimit: 10, target: 95 });
    const dbOverlay = mapDbTotalsToOverlayData({
      match: mockMatch,
      activeInnings: mockInnings,
      totals,
      players,
    });

    expect(dbOverlay.battingTeamShort).toBe('DHK');
    expect(dbOverlay.runs).toBe(10);
    expect(dbOverlay.oversDisplay).toBe('0.1');
    // Strike rotated after 5 running runs on the no-ball
    expect(dbOverlay.striker).toEqual({ name: 'Tanvir Ahmed', runs: 0, balls: 0 });
    expect(dbOverlay.nonStriker).toEqual({ name: 'Rafiul Islam', runs: 9, balls: 2 });
    expect(dbOverlay.bowler?.name).toBe('Mehedi Hasan');
    expect(dbOverlay.recentBalls).toEqual(['4', 'NB+5']);
    expect(dbOverlay.statusLine).toContain('Need 85 off 59b');
    expect(dbOverlay.isSample).toBe(false);
  });

  it('keeps /overlay/:matchId free of AppShell chrome, admin actions, and private stream keys', () => {
    const appSource = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    const overlayPageSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/OverlayPage.tsx'),
      'utf8'
    );
    const overlayCompSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/stream/BroadcastScoreOverlay.tsx'),
      'utf8'
    );

    // /overlay/:matchId route sits outside <AppShell>
    const overlayRouteIdx = appSource.indexOf('path="/overlay/:matchId"');
    const appShellIdx = appSource.indexOf('<AppShell>');
    expect(overlayRouteIdx).toBeGreaterThan(-1);
    expect(appShellIdx).toBeGreaterThan(overlayRouteIdx);

    // Overlay route and component never touch auth, admin, or stream keys
    for (const src of [overlayPageSource, overlayCompSource]) {
      expect(src).not.toContain('stream_key');
      expect(src).not.toContain('rtmp');
      expect(src).not.toContain('admin');
      expect(src).not.toContain('useAuth');
    }
  });
});
