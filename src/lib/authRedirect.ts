export const MATCH_SETUP_ROUTE = '/admin?tab=match-setup';
export const TEAM_MANAGER_ROUTE = '/admin?tab=teams';

/**
 * Validates that a redirect target is a safe, same-origin relative path
 * and avoids looping back onto the auth route itself.
 */
export function getSafeRedirectPath(
  raw: string | null | undefined,
  fallback = '/profile'
): string {
  if (!raw || typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return fallback;
  }
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) {
    return fallback;
  }
  if (trimmed === '/auth' || trimmed.startsWith('/auth?') || trimmed.startsWith('/auth/')) {
    return fallback;
  }
  return trimmed;
}

/**
 * Builds the /auth login/signup route with a validated post-auth redirect target.
 */
export function buildAuthRedirectUrl(targetPath: string): string {
  const safeTarget = getSafeRedirectPath(targetPath, '/profile');
  return `/auth?redirect=${encodeURIComponent(safeTarget)}`;
}

/**
 * Resolves where a protected quick-action card should navigate:
 * - Authenticated users or unconfigured preview mode go directly to the target.
 * - Guests on a configured Supabase deployment go through /auth and return afterward.
 */
export function resolveActionTarget(params: {
  targetPath: string;
  isConfigured: boolean;
  isAuthenticated: boolean;
  authLoading: boolean;
}): string {
  if (params.isConfigured && !params.authLoading && !params.isAuthenticated) {
    return buildAuthRedirectUrl(params.targetPath);
  }
  return getSafeRedirectPath(params.targetPath, '/admin');
}
