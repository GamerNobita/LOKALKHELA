import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { KeyRound, LogIn, Mail, UserPlus, Info } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { getSafeRedirectPath } from '../lib/authRedirect';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';

type AuthMode = 'signin' | 'signup' | 'reset';

export const AuthPage: React.FC = () => {
  const {
    isConfigured,
    user,
    profile,
    signInWithEmail,
    signUpWithEmail,
    signInWithGoogle,
    sendPasswordReset,
  } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const rawRedirect = searchParams.get('redirect');
  const redirectTarget = getSafeRedirectPath(rawRedirect);
  const hasExplicitRedirect = Boolean(rawRedirect && redirectTarget !== '/profile');

  useEffect(() => {
    if (user && hasExplicitRedirect) {
      navigate(redirectTarget, { replace: true });
    }
  }, [user, hasExplicitRedirect, redirectTarget, navigate]);

  const [mode, setMode] = useState<AuthMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setSubmitting(true);

    try {
      if (mode === 'signin') {
        const res = await signInWithEmail(email, password);
        if (res.error) {
          setErrorMsg(res.error);
        } else {
          navigate(redirectTarget);
        }
      } else if (mode === 'signup') {
        const res = await signUpWithEmail(
          email,
          password,
          displayName || 'LocalKhela User',
          hasExplicitRedirect ? redirectTarget : undefined
        );
        if (res.error) {
          setErrorMsg(res.error);
        } else {
          setSuccessMsg(
            'Account created. Check your email inbox for the verification link before signing in.'
          );
        }
      } else {
        const res = await sendPasswordReset(email);
        if (res.error) {
          setErrorMsg(res.error);
        } else {
          setSuccessMsg('Password reset instructions have been sent to your email.');
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleLogin = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    const res = await signInWithGoogle(redirectTarget);
    if (res.error) {
      setErrorMsg(res.error);
    }
  };

  if (user) {
    return (
      <Card className="max-w-md mx-auto my-8 space-y-4 text-center">
        <h1 className="font-display text-3xl font-bold text-white">Signed In</h1>
        <p className="text-sm text-[#CBD5E1]">
          Signed in as <strong className="text-white">{profile?.display_name ?? user.email}</strong>
        </p>
        <p className="text-xs text-[#94A3B8]">
          Role: <span className="text-[#22C55E] font-semibold">{profile?.role ?? 'viewer'}</span>
        </p>
        <div className="flex justify-center gap-3 pt-2">
          <Link
            to={hasExplicitRedirect ? redirectTarget : '/profile'}
            className="inline-flex items-center justify-center min-h-[44px] px-5 rounded-xl bg-[#15803D] hover:bg-[#166534] text-white text-sm font-semibold"
          >
            {hasExplicitRedirect ? 'Continue' : 'Open Profile'}
          </Link>
          <Link
            to="/"
            className="inline-flex items-center justify-center min-h-[44px] px-5 rounded-xl bg-[#172542] border border-white/10 text-white text-sm font-medium"
          >
            Home
          </Link>
        </div>
      </Card>
    );
  }

  return (
    <div className="max-w-md mx-auto space-y-6 py-4">
      <div className="space-y-1">
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-white">
          {mode === 'signin'
            ? 'Sign In to LocalKhela'
            : mode === 'signup'
            ? 'Create Account'
            : 'Reset Password'}
        </h1>
        <p className="text-xs sm:text-sm text-[#94A3B8]">
          Authenticate to score assigned matches, accept invitations, or manage tournaments.
        </p>
      </div>

      {!isConfigured && (
        <Card className="space-y-2 border-[#F59E0B]/30">
          <div className="flex items-center gap-2 text-[#FBBF24]">
            <Info className="w-4 h-4 shrink-0" aria-hidden="true" />
            <p className="text-sm font-semibold">Supabase Keys Required</p>
          </div>
          <p className="text-xs text-[#CBD5E1] leading-relaxed">
            Set <code className="font-mono text-white">VITE_SUPABASE_URL</code> and{' '}
            <code className="font-mono text-white">VITE_SUPABASE_ANON_KEY</code> in your environment (see{' '}
            <code className="font-mono text-white">docs/SUPABASE_SETUP.md</code>) to activate live authentication.
          </p>
        </Card>
      )}

      <Card className="space-y-5">
        {/* Mode Switcher */}
        <div
          role="tablist"
          aria-label="Authentication mode"
          className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#0B1324] border border-white/10"
        >
          {(
            [
              { id: 'signin', label: 'Sign In' },
              { id: 'signup', label: 'Register' },
              { id: 'reset', label: 'Reset' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={mode === tab.id}
              onClick={() => {
                setMode(tab.id);
                setErrorMsg(null);
                setSuccessMsg(null);
              }}
              className={`min-h-[40px] rounded-lg text-xs font-semibold transition-colors ${
                mode === tab.id
                  ? 'bg-[#15803D] text-white'
                  : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'signup' && (
            <Input
              id="auth-display-name"
              label="Full Name"
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="e.g. Tanvir Hasan"
            />
          )}

          <Input
            id="auth-email"
            label="Email Address"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
          />

          {mode !== 'reset' && (
            <Input
              id="auth-password"
              label="Password"
              type="password"
              required
              minLength={6}
              autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimum 6 characters"
            />
          )}

          {errorMsg && (
            <p role="alert" className="text-xs text-[#FCA5A5] bg-[#7F1D1D]/40 border border-[#EF4444]/40 rounded-xl p-3">
              {errorMsg}
            </p>
          )}

          {successMsg && (
            <p role="status" className="text-xs text-[#86EFAC] bg-[#14532D]/40 border border-[#22C55E]/40 rounded-xl p-3">
              {successMsg}
            </p>
          )}

          <Button
            type="submit"
            variant="primary"
            fullWidth
            size="lg"
            disabled={submitting || !isConfigured}
          >
            {mode === 'signin' && <LogIn className="w-4 h-4" aria-hidden="true" />}
            {mode === 'signup' && <UserPlus className="w-4 h-4" aria-hidden="true" />}
            {mode === 'reset' && <KeyRound className="w-4 h-4" aria-hidden="true" />}
            <span>
              {submitting
                ? 'Please wait...'
                : mode === 'signin'
                ? 'Sign In'
                : mode === 'signup'
                ? 'Create Account'
                : 'Send Reset Link'}
            </span>
          </Button>
        </form>

        <div className="relative py-1">
          <div className="border-t border-white/10" />
          <span className="absolute left-1/2 -translate-x-1/2 -top-2 bg-[#111C33] px-2 text-[11px] text-[#94A3B8]">
            or
          </span>
        </div>

        <Button
          type="button"
          variant="secondary"
          fullWidth
          size="lg"
          onClick={handleGoogleLogin}
          disabled={!isConfigured}
        >
          <Mail className="w-4 h-4" aria-hidden="true" />
          <span>Continue with Google</span>
        </Button>
      </Card>

      <Card className="space-y-2 text-xs text-[#94A3B8]">
        <p className="font-semibold text-[#CBD5E1]">Google OAuth Redirect Checklist</p>
        <p className="leading-relaxed">
          Add <code className="font-mono text-white">{typeof window !== 'undefined' ? `${window.location.origin}/*` : '/*'}</code> (or <code className="font-mono text-white">/profile</code> and <code className="font-mono text-white">/invite/*</code>) to Supabase Auth Redirect URLs and set your Supabase callback URL in Google Cloud Console.
        </p>
      </Card>
    </div>
  );
};
