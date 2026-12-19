import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import {
  buildAuthRedirectUrl,
  getSafeRedirectPath,
  MATCH_SETUP_ROUTE,
  resolveActionTarget,
  TEAM_MANAGER_ROUTE,
} from '../lib/authRedirect';
import { TRANSLATIONS } from '../i18n/translations';

const ROOT = process.cwd();

function readFile(relPath: string): string {
  return fs.readFileSync(path.resolve(ROOT, relPath), 'utf8');
}

describe('HomePage Primary Action Cards & Auth Redirect Flow', () => {
  it('sanitizes redirect targets and prevents open redirects or /auth loops', () => {
    expect(getSafeRedirectPath('/admin?tab=match-setup')).toBe('/admin?tab=match-setup');
    expect(getSafeRedirectPath('/admin?tab=teams')).toBe('/admin?tab=teams');
    expect(getSafeRedirectPath('https://evil.example/steal')).toBe('/profile');
    expect(getSafeRedirectPath('//evil.example/steal')).toBe('/profile');
    expect(getSafeRedirectPath('/\\evil.example')).toBe('/profile');
    expect(getSafeRedirectPath('/auth?redirect=/admin')).toBe('/profile');
    expect(getSafeRedirectPath(null)).toBe('/profile');
  });

  it('builds auth redirect URLs for guests and sends authenticated or preview users directly to targets', () => {
    expect(buildAuthRedirectUrl(MATCH_SETUP_ROUTE)).toBe(
      '/auth?redirect=%2Fadmin%3Ftab%3Dmatch-setup'
    );
    expect(buildAuthRedirectUrl(TEAM_MANAGER_ROUTE)).toBe(
      '/auth?redirect=%2Fadmin%3Ftab%3Dteams'
    );

    // Guest on configured Supabase app goes through login/signup first
    expect(
      resolveActionTarget({
        targetPath: MATCH_SETUP_ROUTE,
        isConfigured: true,
        isAuthenticated: false,
        authLoading: false,
      })
    ).toBe('/auth?redirect=%2Fadmin%3Ftab%3Dmatch-setup');

    expect(
      resolveActionTarget({
        targetPath: TEAM_MANAGER_ROUTE,
        isConfigured: true,
        isAuthenticated: false,
        authLoading: false,
      })
    ).toBe('/auth?redirect=%2Fadmin%3Ftab%3Dteams');

    // Authenticated user navigates directly
    expect(
      resolveActionTarget({
        targetPath: MATCH_SETUP_ROUTE,
        isConfigured: true,
        isAuthenticated: true,
        authLoading: false,
      })
    ).toBe('/admin?tab=match-setup');

    // Unconfigured preview mode navigates directly without login trap
    expect(
      resolveActionTarget({
        targetPath: TEAM_MANAGER_ROUTE,
        isConfigured: false,
        isAuthenticated: false,
        authLoading: false,
      })
    ).toBe('/admin?tab=teams');
  });

  it('places Create Match and Create Team cards above Live Matches on HomePage while preserving existing sections', () => {
    const homeSrc = readFile('src/pages/HomePage.tsx');
    const createMatchIdx = homeSrc.indexOf('t.homeCreateMatchTitle');
    const createTeamIdx = homeSrc.indexOf('t.homeCreateTeamTitle');
    const featuredLiveIdx = homeSrc.indexOf('t.featuredLiveHeading');

    expect(createMatchIdx).toBeGreaterThan(-1);
    expect(createTeamIdx).toBeGreaterThan(-1);
    expect(featuredLiveIdx).toBeGreaterThan(createMatchIdx);
    expect(featuredLiveIdx).toBeGreaterThan(createTeamIdx);

    expect(homeSrc).toContain('grid-cols-1 sm:grid-cols-2');
    expect(homeSrc).toContain('MATCH_SETUP_ROUTE');
    expect(homeSrc).toContain('TEAM_MANAGER_ROUTE');
    expect(homeSrc).toContain('CalendarPlus');
    expect(homeSrc).toContain('Users');
    expect(homeSrc).toContain('<MatchCalendar');
    expect(homeSrc).toContain('t.homeSignInHint');
  });

  it('deep-links AdminDashboardPage tabs from ?tab= and preserves post-auth redirects across RequireAuth, AuthPage, and AuthContext', () => {
    const adminSrc = readFile('src/pages/AdminDashboardPage.tsx');
    const requireAuthSrc = readFile('src/components/auth/RequireAuth.tsx');
    const authPageSrc = readFile('src/pages/AuthPage.tsx');
    const authCtxSrc = readFile('src/contexts/AuthContext.tsx');

    expect(adminSrc).toContain("searchParams.get('tab')");
    expect(adminSrc).toContain("updated.set('tab', nextTab)");
    expect(adminSrc).toContain('<MatchSetupWizard');
    expect(adminSrc).toContain('<TeamManagerPanel');

    expect(requireAuthSrc).toContain('buildAuthRedirectUrl');
    expect(authPageSrc).toContain('getSafeRedirectPath');
    expect(authPageSrc).toContain('navigate(redirectTarget, { replace: true })');
    expect(authCtxSrc).toContain('buildAuthRedirectUrl(safePath)');
  });

  it('keeps EN and BN translations complete for the new HomePage action cards', () => {
    const requiredKeys = [
      'homeQuickActionsLabel',
      'homeCreateMatchTitle',
      'homeCreateMatchDesc',
      'homeCreateMatchCta',
      'homeCreateTeamTitle',
      'homeCreateTeamDesc',
      'homeCreateTeamCta',
      'homeSignInHint',
    ] as const;

    for (const key of requiredKeys) {
      expect(TRANSLATIONS.en[key].trim().length).toBeGreaterThan(0);
      expect(TRANSLATIONS.bn[key].trim().length).toBeGreaterThan(0);
    }
  });
});
