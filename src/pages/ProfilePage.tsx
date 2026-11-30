import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LogOut, ShieldCheck, ClipboardList, CalendarPlus } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../i18n/LanguageContext';
import { fetchMyMatchHistory } from '../services/api';
import type { UserMatchHistoryEntry } from '../lib/matchPermissions';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';

const ROLE_LABELS: Record<UserMatchHistoryEntry['participationRole'], string> = {
  owner: 'Match Owner',
  scorer: 'Scorer',
  assistant_scorer: 'Assistant Scorer',
};

export const ProfilePage: React.FC = () => {
  const { isConfigured, loading, user, profile, role, updateProfile, signOut } = useAuth();
  const { setLanguage } = useLanguage();
  const navigate = useNavigate();

  const [displayName, setDisplayName] = useState(profile?.display_name ?? '');
  const [preferredLang, setPreferredLang] = useState<'en' | 'bn'>(
    profile?.preferred_language ?? 'en'
  );
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [matchHistory, setMatchHistory] = useState<UserMatchHistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.display_name);
      setPreferredLang(profile.preferred_language);
    }
  }, [profile]);

  useEffect(() => {
    if (!user || !isConfigured) return;
    let active = true;
    setHistoryLoading(true);
    fetchMyMatchHistory(user.id)
      .then((entries) => {
        if (active) setMatchHistory(entries);
      })
      .catch(() => {
        if (active) setMatchHistory([]);
      })
      .finally(() => {
        if (active) setHistoryLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user, isConfigured]);

  if (!isConfigured) {
    return (
      <Card className="max-w-lg mx-auto my-8 space-y-3">
        <h1 className="font-display text-2xl font-bold text-white">User Profile</h1>
        <p className="text-sm text-[#94A3B8]">
          Connect Supabase environment variables (`VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`) to enable user accounts, match history, and profile management.
        </p>
        <Link
          to="/auth"
          className="inline-flex items-center justify-center min-h-[44px] px-5 rounded-xl bg-[#15803D] text-white text-sm font-semibold"
        >
          View Auth Setup
        </Link>
      </Card>
    );
  }

  if (loading) {
    return <p className="text-sm text-[#94A3B8] py-8">Loading profile...</p>;
  }

  if (!user) {
    return (
      <Card className="max-w-md mx-auto my-8 space-y-4 text-center">
        <h1 className="font-display text-2xl font-bold text-white">Not Signed In</h1>
        <p className="text-sm text-[#94A3B8]">Sign in to view your matches, scorer invitations, and profile.</p>
        <Link
          to="/auth"
          className="inline-flex items-center justify-center min-h-[44px] px-6 rounded-xl bg-[#15803D] text-white text-sm font-semibold"
        >
          Sign In
        </Link>
      </Card>
    );
  }

  const isEmailVerified = Boolean(user.email_confirmed_at || user.confirmed_at);
  const isAccountActive = isEmailVerified && (profile ? profile.is_approved : true);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    const res = await updateProfile({
      display_name: displayName,
      preferred_language: preferredLang,
    });
    if (res.error) {
      setMessage(res.error);
    } else {
      setLanguage(preferredLang);
      setMessage('Profile updated.');
    }
    setSaving(false);
  };

  const handleSignOut = async () => {
    await signOut();
    navigate('/');
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-white">My Profile</h1>
          <p className="text-xs sm:text-sm text-[#94A3B8]">{user.email}</p>
        </div>
        <Button variant="secondary" size="sm" onClick={handleSignOut}>
          <LogOut className="w-4 h-4" aria-hidden="true" />
          <span>Sign Out</span>
        </Button>
      </div>

      <Card className="space-y-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 text-white">
            <ShieldCheck className="w-5 h-5 text-[#22C55E]" aria-hidden="true" />
            <h2 className="text-base font-semibold">Account &amp; Match Permissions</h2>
          </div>
          <Link
            to="/admin"
            className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-xl bg-[#15803D] hover:bg-[#166534] text-white text-xs font-semibold whitespace-nowrap shrink-0"
          >
            <CalendarPlus className="w-4 h-4" aria-hidden="true" />
            <span>Open Match Hub</span>
          </Link>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-sm text-[#CBD5E1]">
          <span>
            Status:{' '}
            <strong className={isAccountActive ? 'text-[#22C55E]' : 'text-[#FBBF24]'}>
              {!isEmailVerified
                ? 'Email Verification Required'
                : isAccountActive
                ? 'Verified & Active (Can Create, Score & Stream Matches)'
                : 'Account Suspended'}
            </strong>
          </span>
          {(role === 'owner' || role === 'admin') && (
            <>
              <span aria-hidden="true">·</span>
              <span>
                Platform Role: <strong className="text-white">{role}</strong>
              </span>
            </>
          )}
        </div>
      </Card>

      <Card>
        <form onSubmit={handleSave} className="space-y-4">
          <Input
            id="profile-display-name"
            label="Display Name"
            type="text"
            required
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
          />

          <div className="space-y-1.5">
            <label htmlFor="profile-lang" className="block text-sm font-medium text-[#CBD5E1]">
              Preferred Language
            </label>
            <select
              id="profile-lang"
              value={preferredLang}
              onChange={(e) => setPreferredLang(e.target.value === 'bn' ? 'bn' : 'en')}
              className="w-full min-h-[44px] rounded-xl bg-[#0B1324] border border-white/15 px-3.5 text-sm text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22C55E]"
            >
              <option value="en">English</option>
              <option value="bn">বাংলা (Bengali)</option>
            </select>
          </div>

          {message && <p className="text-xs text-[#4ADE80]">{message}</p>}

          <Button type="submit" variant="primary" disabled={saving}>
            {saving ? 'Saving...' : 'Save Changes'}
          </Button>
        </form>
      </Card>

      <Card className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-white">
            <ClipboardList className="w-5 h-5 text-[#22C55E]" aria-hidden="true" />
            <h2 className="text-base font-semibold">My Match History</h2>
          </div>
          <span className="font-mono tabular-nums text-xs text-[#94A3B8]">
            {matchHistory.length} {matchHistory.length === 1 ? 'match' : 'matches'}
          </span>
        </div>

        {historyLoading ? (
          <p className="text-xs sm:text-sm text-[#94A3B8]">Loading your match history...</p>
        ) : matchHistory.length === 0 ? (
          <div className="space-y-3">
            <p className="text-xs sm:text-sm text-[#94A3B8]">
              You have not created a match or accepted a scorer invitation yet.
            </p>
            <Link
              to="/admin"
              className="inline-flex items-center justify-center min-h-[40px] px-4 rounded-xl bg-[#172542] hover:bg-[#1E3259] border border-white/10 text-xs font-semibold text-white whitespace-nowrap"
            >
              Create Your First Match
            </Link>
          </div>
        ) : (
          <ul className="divide-y divide-white/10 text-sm">
            {matchHistory.map(({ match, participationRole }) => (
              <li
                key={match.id}
                className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <p className="font-semibold text-white truncate">{match.title}</p>
                  <p className="text-xs text-[#94A3B8] flex flex-wrap items-center gap-1.5">
                    <span className="text-[#22C55E] font-medium">
                      {ROLE_LABELS[participationRole]}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{match.format_label}</span>
                    <span aria-hidden="true">·</span>
                    <span>{match.status.replace('_', ' ')}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {new Date(match.scheduled_at).toLocaleDateString()}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{match.venue}</span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Link
                    to={`/scorer?matchId=${match.id}`}
                    className="inline-flex items-center justify-center min-h-[40px] px-3.5 rounded-lg bg-[#15803D] hover:bg-[#166534] text-xs font-semibold text-white whitespace-nowrap"
                  >
                    Score
                  </Link>
                  {participationRole === 'owner' && (
                    <Link
                      to={`/admin?matchId=${match.id}`}
                      className="inline-flex items-center justify-center min-h-[40px] px-3.5 rounded-lg bg-[#172542] hover:bg-[#1E3259] border border-white/10 text-xs font-medium text-white whitespace-nowrap"
                    >
                      Manage
                    </Link>
                  )}
                  <Link
                    to={`/match/${match.id}`}
                    className="inline-flex items-center justify-center min-h-[40px] px-3 rounded-lg bg-transparent hover:bg-white/5 border border-white/10 text-xs font-medium text-[#CBD5E1] whitespace-nowrap"
                  >
                    View
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
};
