import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Lock, Settings } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { buildAuthRedirectUrl } from '../../lib/authRedirect';
import type { UserRole } from '../../types/database';
import { Card } from '../ui/Card';
import { Skeleton } from '../ui/Skeleton';

interface RequireAuthProps {
  allowedRoles?: UserRole[];
  children: React.ReactNode;
  fallbackPreview?: React.ReactNode;
}

export const RequireAuth: React.FC<RequireAuthProps> = ({
  allowedRoles,
  children,
  fallbackPreview,
}) => {
  const { isConfigured, loading, user, profile, role } = useAuth();
  const location = useLocation();
  const loginRedirectUrl = buildAuthRedirectUrl(`${location.pathname}${location.search}`);

  if (!isConfigured) {
    return (
      <div className="space-y-6">
        <Card className="space-y-2 border-[#F59E0B]/30">
          <div className="flex items-center gap-2 text-[#FBBF24]">
            <Settings className="w-5 h-5" aria-hidden="true" />
            <h2 className="text-base font-semibold">Supabase Not Connected Yet</h2>
          </div>
          <p className="text-xs sm:text-sm text-[#CBD5E1] leading-relaxed">
            Set <code className="font-mono text-white">VITE_SUPABASE_URL</code> and{' '}
            <code className="font-mono text-white">VITE_SUPABASE_ANON_KEY</code> after running the SQL migrations in{' '}
            <code className="font-mono text-white">supabase/migrations/</code>. Showing read-only layout preview below.
          </p>
        </Card>
        {fallbackPreview ?? children}
      </div>
    );
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-56" />
        <Skeleton className="h-36 w-full" />
      </div>
    );
  }

  if (!user) {
    return (
      <Card className="max-w-lg mx-auto my-8 space-y-4 text-center">
        <Lock className="w-8 h-8 text-[#22C55E] mx-auto" aria-hidden="true" />
        <div className="space-y-1">
          <h2 className="font-display text-2xl font-bold text-white">Sign In Required</h2>
          <p className="text-sm text-[#94A3B8]">
            You must sign in with a verified LocalKhela account to create matches, manage streams, or score.
          </p>
        </div>
        <Link
          to={loginRedirectUrl}
          className="inline-flex items-center justify-center min-h-[44px] px-6 rounded-xl bg-[#15803D] hover:bg-[#166534] text-white text-sm font-semibold"
        >
          Go to Sign In
        </Link>
      </Card>
    );
  }

  const isEmailVerified = Boolean(user.email_confirmed_at || user.confirmed_at);
  if (!isEmailVerified) {
    return (
      <Card className="max-w-lg mx-auto my-8 space-y-3 text-center">
        <h2 className="font-display text-2xl font-bold text-white">Verify Your Email</h2>
        <p className="text-sm text-[#94A3B8]">
          Please open the verification link sent to <strong className="text-white">{user.email}</strong> before creating or scoring matches.
        </p>
        <Link
          to="/profile"
          className="inline-flex items-center justify-center min-h-[44px] px-5 rounded-xl bg-[#172542] hover:bg-[#1E3259] border border-white/10 text-white text-sm font-medium"
        >
          View My Profile
        </Link>
      </Card>
    );
  }

  if (profile && !profile.is_approved) {
    return (
      <Card className="max-w-lg mx-auto my-8 space-y-3 text-center">
        <h2 className="font-display text-2xl font-bold text-white">Account Suspended</h2>
        <p className="text-sm text-[#94A3B8]">
          This account has been restricted by platform administration and cannot create or score matches.
        </p>
      </Card>
    );
  }

  if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(role)) {
    return (
      <Card className="max-w-lg mx-auto my-8 space-y-3 text-center">
        <h2 className="font-display text-2xl font-bold text-white">Access Restricted</h2>
        <p className="text-sm text-[#94A3B8]">
          Your account does not have platform-level permission for this route.
        </p>
        <Link
          to="/profile"
          className="inline-flex items-center justify-center min-h-[44px] px-5 rounded-xl bg-[#172542] hover:bg-[#1E3259] border border-white/10 text-white text-sm font-medium"
        >
          View My Profile
        </Link>
      </Card>
    );
  }

  return <>{children}</>;
};
