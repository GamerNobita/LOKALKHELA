import React, { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { CheckCircle2, Lock, ShieldAlert, UserCheck } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { acceptMatchInvitation } from '../services/api';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';

export const InviteAcceptPage: React.FC = () => {
  const { token } = useParams<{ token: string }>();
  const { isConfigured, loading, user, refreshProfile } = useAuth();
  const navigate = useNavigate();

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [acceptedResult, setAcceptedResult] = useState<{
    match_id: string;
    role: string;
    requires_approval: boolean;
  } | null>(null);

  if (!isConfigured) {
    return (
      <Card className="max-w-lg mx-auto my-8 space-y-3">
        <h1 className="font-display text-2xl font-bold text-white">Scorer Invitation</h1>
        <p className="text-sm text-[#94A3B8]">
          Connect Supabase environment variables (`VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`) to accept match invitations.
        </p>
      </Card>
    );
  }

  if (loading) {
    return <p className="text-sm text-[#94A3B8] py-8 text-center">Checking account session...</p>;
  }

  if (!token) {
    return (
      <Card className="max-w-md mx-auto my-8 space-y-3 text-center">
        <ShieldAlert className="w-8 h-8 text-[#EF4444] mx-auto" aria-hidden="true" />
        <h1 className="font-display text-2xl font-bold text-white">Invalid Invitation Link</h1>
        <p className="text-sm text-[#94A3B8]">No invitation token was provided in this link.</p>
      </Card>
    );
  }

  if (!user) {
    const encodedRedirect = encodeURIComponent(`/invite/${token}`);
    return (
      <Card className="max-w-md mx-auto my-8 space-y-4 text-center">
        <Lock className="w-8 h-8 text-[#22C55E] mx-auto" aria-hidden="true" />
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-bold text-white">Sign In to Accept Invitation</h1>
          <p className="text-sm text-[#94A3B8]">
            For match security, scorer invitations require an authenticated LocalKhela account. Public links never grant access on their own.
          </p>
        </div>
        <Link
          to={`/auth?redirect=${encodedRedirect}`}
          className="inline-flex items-center justify-center min-h-[48px] px-6 rounded-xl bg-[#15803D] hover:bg-[#166534] text-white text-sm font-semibold"
        >
          Sign In or Register to Accept
        </Link>
      </Card>
    );
  }

  const handleAccept = async () => {
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await acceptMatchInvitation(token);
      await refreshProfile();
      setAcceptedResult({
        match_id: res.match_id,
        role: res.role,
        requires_approval: res.requires_approval,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to accept invitation.');
    } finally {
      setSubmitting(false);
    }
  };

  if (acceptedResult) {
    return (
      <Card className="max-w-md mx-auto my-8 space-y-4 text-center">
        <CheckCircle2 className="w-9 h-9 text-[#22C55E] mx-auto" aria-hidden="true" />
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-bold text-white">Invitation Accepted</h1>
          <p className="text-sm text-[#CBD5E1]">
            Assigned role: <strong className="text-white">{acceptedResult.role}</strong>
          </p>
          <p className="text-xs text-[#94A3B8]">
            {acceptedResult.requires_approval
              ? 'The Match Owner must approve your match membership before scoring controls unlock.'
              : 'Your match assignment is active. You can open the Scoring Console now.'}
          </p>
        </div>
        <div className="flex justify-center gap-3 pt-2">
          <Button
            variant="primary"
            onClick={() => navigate(`/scorer?matchId=${acceptedResult.match_id}`)}
          >
            Open Scorer Console
          </Button>
          <Button variant="secondary" onClick={() => navigate('/profile')}>
            View Profile
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <Card className="max-w-md mx-auto my-8 space-y-5">
      <div className="flex items-center gap-2.5 text-white">
        <UserCheck className="w-6 h-6 text-[#22C55E]" aria-hidden="true" />
        <h1 className="font-display text-2xl font-bold">Accept Match Invitation</h1>
      </div>

      <p className="text-sm text-[#CBD5E1] leading-relaxed">
        You are signed in as <strong className="text-white">{user.email}</strong>. Accept this invitation to link your account to the assigned match.
      </p>

      {errorMsg && (
        <p
          role="alert"
          className="text-xs text-[#FCA5A5] bg-[#7F1D1D]/40 border border-[#EF4444]/40 rounded-xl p-3"
        >
          {errorMsg}
        </p>
      )}

      <div className="flex flex-wrap gap-3">
        <Button variant="primary" size="lg" fullWidth onClick={handleAccept} disabled={submitting}>
          {submitting ? 'Verifying Invitation...' : 'Accept Match Role'}
        </Button>
      </div>
    </Card>
  );
};
