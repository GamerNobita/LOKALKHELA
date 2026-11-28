import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LogOut, ShieldCheck, ClipboardList } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../i18n/LanguageContext';
import { fetchMyAssignedMatches } from '../services/api';
import type { MatchMemberRow } from '../types/database';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';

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
  const [assignments, setAssignments] = useState<MatchMemberRow[]>([]);

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.display_name);
      setPreferredLang(profile.preferred_language);
    }
  }, [profile]);

  useEffect(() => {
    if (user && isConfigured) {
      fetchMyAssignedMatches(user.id)
        .then(setAssignments)
        .catch(() => setAssignments([]));
    }
  }, [user, isConfigured]);

  if (!isConfigured) {
    return (
      <Card className="max-w-lg mx-auto my-8 space-y-3">
        <h1 className="font-display text-2xl font-bold text-white">User Profile</h1>
        <p className="text-sm text-[#94A3B8]">
          Connect Supabase environment variables (`VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`) to enable user accounts and profile management.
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
        <p className="text-sm text-[#94A3B8]">Sign in to view your role, assigned matches, and profile.</p>
        <Link
          to="/auth"
          className="inline-flex items-center justify-center min-h-[44px] px-6 rounded-xl bg-[#15803D] text-white text-sm font-semibold"
        >
          Sign In
        </Link>
      </Card>
    );
  }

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
    <div className="max-w-2xl mx-auto space-y-6">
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
        <div className="flex items-center gap-2 text-white">
          <ShieldCheck className="w-5 h-5 text-[#22C55E]" aria-hidden="true" />
          <h2 className="text-base font-semibold">Account Role &amp; Access</h2>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-sm text-[#CBD5E1]">
          <span>
            Role: <strong className="text-white uppercase">{role}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Status:{' '}
            <strong className={profile?.is_approved ? 'text-[#22C55E]' : 'text-[#FBBF24]'}>
              {profile?.is_approved ? 'Approved' : 'Pending Approval'}
            </strong>
          </span>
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

      <Card className="space-y-3">
        <div className="flex items-center gap-2 text-white">
          <ClipboardList className="w-5 h-5 text-[#22C55E]" aria-hidden="true" />
          <h2 className="text-base font-semibold">Assigned Matches</h2>
        </div>
        {assignments.length === 0 ? (
          <p className="text-xs sm:text-sm text-[#94A3B8]">
            You have no match-specific scorer assignments yet.
          </p>
        ) : (
          <ul className="divide-y divide-white/10 text-sm">
            {assignments.map((a) => (
              <li key={a.id} className="py-2.5 flex items-center justify-between">
                <span className="font-mono text-xs text-white">{a.match_id}</span>
                <span className="text-xs text-[#22C55E] font-semibold">{a.member_role}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
};
