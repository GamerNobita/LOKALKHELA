import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { TRANSLATIONS } from '../i18n/translations';
import { CreateMatchInputSchema } from '../types/database';
import { calculateInningsTotal, type Delivery } from '../lib/scoring';
import { pruneConfirmedFromQueue } from '../lib/offlineScoringQueue';
import { mergeDeliveryIdempotently } from '../hooks/useMatchRealtime';
import { calculateRequiredUploadMbps, sanitizePublicWatchUrl } from '../lib/streaming';
import { buildOverlayUrl, parseOverlayConfig } from '../lib/overlay';
import {
  evaluateQuotaRisk,
  FREE_TIER_LIMITS,
  PHONE_ONLY_DEPLOYMENT_STEPS,
  verifyProductionEnvChecklist,
} from '../lib/freeTierGuardrails';

const ROOT = process.cwd();

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.resolve(ROOT, relPath), 'utf8');
}

describe('Phase 8: 20-Category Deployment & Mobile QA Verification', () => {
  it('1. verifies required zero-budget production tech stack in package.json', () => {
    const pkg = JSON.parse(readProjectFile('package.json'));
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    for (const reqPkg of [
      'react',
      'react-dom',
      'react-router-dom',
      'vite',
      'typescript',
      'tailwindcss',
      '@supabase/supabase-js',
      'vite-plugin-pwa',
      'zod',
      'vitest',
    ]) {
      expect(deps[reqPkg]).toBeTruthy();
    }
  });

  it('2. verifies complete English and Bengali translation parity', () => {
    const enKeys = Object.keys(TRANSLATIONS.en).sort();
    const bnKeys = Object.keys(TRANSLATIONS.bn).sort();
    expect(enKeys).toEqual(bnKeys);
    for (const key of enKeys) {
      expect((TRANSLATIONS.en as unknown as Record<string, string>)[key].trim().length).toBeGreaterThan(0);
      expect((TRANSLATIONS.bn as unknown as Record<string, string>)[key].trim().length).toBeGreaterThan(0);
    }
  });

  it('3. verifies PWA icons, manifest config, and Cloudflare Pages SPA _redirects', () => {
    for (const asset of [
      'public/pwa-192x192.png',
      'public/pwa-512x512.png',
      'public/pwa-maskable-512x512.png',
      'public/apple-touch-icon.png',
      'public/icon.svg',
      'public/_redirects',
    ]) {
      expect(fs.existsSync(path.resolve(ROOT, asset))).toBe(true);
    }
    expect(readProjectFile('public/_redirects').trim()).toBe('/* /index.html 200');
  });

  it('4. verifies Supabase schema migrations 001 through 005 are present in order', () => {
    const expected = [
      'supabase/migrations/001_initial_schema.sql',
      'supabase/migrations/002_rls_policies.sql',
      'supabase/migrations/003_security_and_scoring_functions.sql',
      'supabase/migrations/004_scoring_constraints_update.sql',
      'supabase/migrations/005_invitations_and_realtime.sql',
    ];
    for (const file of expected) {
      expect(fs.existsSync(path.resolve(ROOT, file))).toBe(true);
    }
  });

  it('5. verifies RLS is enabled on every core protected table', () => {
    const rlsSql = readProjectFile('supabase/migrations/002_rls_policies.sql');
    for (const table of [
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
      'invitations',
      'stream_sessions',
      'stream_destinations',
    ]) {
      expect(rlsSql).toContain(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY`);
    }
  });

  it('6. verifies zero service_role secrets or raw SQL credentials appear in frontend src/', () => {
    const srcFiles: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== '__tests__') walk(full);
        } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) {
          srcFiles.push(full);
        }
      }
    };
    walk(path.resolve(ROOT, 'src'));

    for (const file of srcFiles) {
      const content = fs.readFileSync(file, 'utf8');
      if (!file.endsWith('freeTierGuardrails.ts')) {
        expect(content).not.toMatch(/service_role/i);
      }
      expect(content).not.toMatch(/postgres(ql)?:\/\//i);
    }
  });

  it('7. verifies scoring domain module computes deterministic cricket totals', () => {
    const sampleDeliveries: Delivery[] = [
      {
        idempotencyKey: 'qa-1',
        matchId: 'm1',
        inningsId: 'i1',
        sequenceNumber: 1,
        overIndex: 0,
        legalBallCount: 1,
        strikerId: 's1',
        nonStrikerId: 's2',
        bowlerId: 'b1',
        batRuns: 6,
        extras: 0,
        extraType: 'none',
        totalRuns: 6,
        isLegalDelivery: true,
        wicketType: 'none',
        dismissedPlayerId: null,
        timestamp: '2026-11-26T10:00:00Z',
        scorerId: 'u1',
      },
      {
        idempotencyKey: 'qa-2',
        matchId: 'm1',
        inningsId: 'i1',
        sequenceNumber: 2,
        overIndex: 0,
        legalBallCount: 1,
        strikerId: 's1',
        nonStrikerId: 's2',
        bowlerId: 'b1',
        batRuns: 0,
        extras: 1,
        extraType: 'wide',
        totalRuns: 1,
        isLegalDelivery: false,
        wicketType: 'none',
        dismissedPlayerId: null,
        timestamp: '2026-11-26T10:01:00Z',
        scorerId: 'u1',
      },
    ];
    const totals = calculateInningsTotal(sampleDeliveries, { oversLimit: 10 });
    expect(totals.totalRuns).toBe(7);
    expect(totals.oversDisplay).toBe('0.1');
    expect(totals.extras.wides).toBe(1);
  });

  it('8. verifies configurable overs (not hardcoded to 20) and players per side validation', () => {
    const t8 = CreateMatchInputSchema.safeParse({
      title: 'Neighborhood T8 Blitz',
      format_label: 'T8',
      overs_limit: 8,
      players_per_side: 7,
      team_a_id: '11111111-1111-4111-8111-111111111111',
      team_b_id: '22222222-2222-4222-8222-222222222222',
      venue: 'Village Ground',
      scheduled_at: '2026-11-26T12:00:00Z',
    });
    expect(t8.success).toBe(true);
  });

  it('9. verifies match-scoped RPC functions for atomic scoring and voiding exist in SQL', () => {
    const fnSql = readProjectFile('supabase/migrations/003_security_and_scoring_functions.sql');
    expect(fnSql).toContain('CREATE OR REPLACE FUNCTION public.commit_delivery');
    expect(fnSql).toContain('CREATE OR REPLACE FUNCTION public.void_delivery');
    expect(fnSql).toContain('idempotency_key');
  });

  it('10. verifies offline queue pruning eliminates duplicate deliveries safely', () => {
    const confirmed: Delivery[] = [
      {
        idempotencyKey: 'dup-key',
        matchId: 'm1',
        inningsId: 'i1',
        sequenceNumber: 1,
        overIndex: 0,
        legalBallCount: 1,
        strikerId: 's1',
        nonStrikerId: 's2',
        bowlerId: 'b1',
        batRuns: 1,
        extras: 0,
        extraType: 'none',
        totalRuns: 1,
        isLegalDelivery: true,
        wicketType: 'none',
        dismissedPlayerId: null,
        timestamp: '2026-11-26T10:00:00Z',
        scorerId: 'u1',
      },
    ];
    // Safe even in Node/SSR environment where window is undefined
    expect(pruneConfirmedFromQueue('i1', confirmed)).toEqual([]);
  });

  it('11. verifies invitation links enforce hashing, expiry, max uses, and immediate revocation', () => {
    const fnSql = readProjectFile('supabase/migrations/003_security_and_scoring_functions.sql');
    const invSql = readProjectFile('supabase/migrations/005_invitations_and_realtime.sql');
    const combinedSql = `${fnSql}\n${invSql}`;
    expect(combinedSql).toContain('token_hash');
    expect(combinedSql).toContain('max_uses');
    expect(combinedSql).toContain('expires_at');
    expect(combinedSql).toContain('revoked_at');
    expect(combinedSql).toContain('create_match_invitation');
    expect(combinedSql).toContain('accept_match_invitation');
    expect(combinedSql).toContain('revoke_match_invitation');
  });

  it('12. verifies realtime merge handles duplicate and voided deliveries idempotently', () => {
    const d1: Delivery = {
      idempotencyKey: 'rt-1',
      matchId: 'm1',
      inningsId: 'i1',
      sequenceNumber: 1,
      overIndex: 0,
      legalBallCount: 1,
      strikerId: 's1',
      nonStrikerId: 's2',
      bowlerId: 'b1',
      batRuns: 4,
      extras: 0,
      extraType: 'none',
      totalRuns: 4,
      isLegalDelivery: true,
      wicketType: 'none',
      dismissedPlayerId: null,
      timestamp: '2026-11-26T10:00:00Z',
      scorerId: 'u1',
    };
    const merged = mergeDeliveryIdempotently([d1], { ...d1, isVoided: true });
    expect(merged).toHaveLength(1);
    expect(merged[0].isVoided).toBe(true);
  });

  it('13. verifies public routes cover matches, directories, search, about, contact, and privacy', () => {
    const appSource = readProjectFile('src/App.tsx');
    for (const route of [
      '/matches',
      '/match/:matchId',
      '/tournaments',
      '/teams',
      '/players',
      '/search',
      '/about',
      '/contact',
      '/privacy',
    ]) {
      expect(appSource).toContain(`path="${route}"`);
    }
  });

  it('14. verifies SEO metadata and Schema.org SportsEvent/WebApplication markup exist', () => {
    const html = readProjectFile('index.html');
    const liveMatchSrc = readProjectFile('src/pages/LiveMatchPage.tsx');
    expect(html).toContain('"@type": "WebApplication"');
    expect(liveMatchSrc).toContain("'@type': 'SportsEvent'");
  });

  it('15. verifies streaming schema and sanitization reject RTMP/RTMPS and private stream keys', () => {
    const schemaSql = readProjectFile('supabase/migrations/001_initial_schema.sql');
    expect(schemaSql).not.toContain('stream_key');
    expect(() =>
      sanitizePublicWatchUrl('rtmps://live-api-s.facebook.com:443/rtmp/SECRET')
    ).toThrow();
  });

  it('16. verifies 480p, 720p, and 1080p bitrate & dual-output upload calculations', () => {
    const p480 = calculateRequiredUploadMbps('480p', 1);
    const p720Dual = calculateRequiredUploadMbps('720p', 2);
    const p1080Dual = calculateRequiredUploadMbps('1080p', 2);
    expect(p480.recommendedUploadMbps).toBeGreaterThan(1);
    expect(p720Dual.safetyHeadroomMbps).toBeGreaterThan(p480.safetyHeadroomMbps);
    expect(p1080Dual.safetyHeadroomMbps).toBeGreaterThan(p720Dual.safetyHeadroomMbps);
  });

  it('17. verifies /overlay/:matchId supports transparent/chroma modes outside AppShell', () => {
    const appSrc = readProjectFile('src/App.tsx');
    expect(appSrc).toContain('path="/overlay/:matchId"');
    const cfg = parseOverlayConfig(undefined, new URLSearchParams('layout=compact&bg=chroma'));
    expect(cfg.bg).toBe('chroma');
    expect(buildOverlayUrl('https://localkhela.pages.dev', 'm-1', cfg)).toContain(
      '/overlay/m-1?layout=compact&fontScale=md&theme=dark&bg=chroma'
    );
  });

  it('18. verifies free-tier quota guardrails flag warning and critical Realtime/DB thresholds', () => {
    const healthy = evaluateQuotaRisk({
      concurrentViewers: 40,
      activeLiveMatches: 1,
      estimatedDbMb: 12,
    });
    expect(healthy.status).toBe('healthy');

    const warning = evaluateQuotaRisk({
      concurrentViewers: 160,
      activeLiveMatches: 2,
      estimatedDbMb: 50,
    });
    expect(warning.status).toBe('warning');

    const critical = evaluateQuotaRisk({
      concurrentViewers: FREE_TIER_LIMITS.supabaseRealtimeConcurrent,
      activeLiveMatches: 2,
      estimatedDbMb: 460,
    });
    expect(critical.status).toBe('critical');
    expect(critical.warnings.length).toBeGreaterThanOrEqual(2);
  });

  it('19. verifies production env checklist detects missing keys and blocks service_role leaks', () => {
    const missing = verifyProductionEnvChecklist({
      supabaseUrl: '',
      supabaseAnonKey: '',
      origin: 'https://localkhela.pages.dev',
    });
    expect(missing.readyForProduction).toBe(false);

    const leaked = verifyProductionEnvChecklist({
      supabaseUrl: 'https://abcdef.supabase.co',
      supabaseAnonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9_service_role_secret_leak',
      origin: 'https://localkhela.pages.dev',
    });
    expect(leaked.readyForProduction).toBe(false);

    const valid = verifyProductionEnvChecklist({
      supabaseUrl: 'https://abcdef.supabase.co',
      supabaseAnonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.anon_public_key_value_here',
      origin: 'https://localkhela.pages.dev',
    });
    expect(valid.readyForProduction).toBe(true);
  });

  it('20. verifies Android-only zero-PC deployment documentation and in-app guide steps exist', () => {
    const guideMd = readProjectFile('DEPLOYMENT_ANDROID_GUIDE.md');
    expect(guideMd).toContain('Cloudflare Pages');
    expect(guideMd).toContain('Google OAuth');
    expect(guideMd).toContain('public/_redirects');
    expect(PHONE_ONLY_DEPLOYMENT_STEPS).toHaveLength(5);
  });
});
