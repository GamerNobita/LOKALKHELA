import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  CalendarPlus,
  Users,
  UserPlus,
  Radio,
  Gauge,
  Copy,
  Check,
  Layers,
  ExternalLink,
  ShieldCheck,
  AlertTriangle,
  Play,
  ClipboardList,
  Lock,
} from 'lucide-react';
import { SAMPLE_MATCHES, SAMPLE_TEAMS, SAMPLE_TOURNAMENTS } from '../data/sampleMatches';
import { useLanguage } from '../i18n/LanguageContext';
import { useAuth } from '../contexts/AuthContext';
import {
  filterOwnedMatchesForManagement,
  type UserMatchHistoryEntry,
} from '../lib/matchPermissions';
import {
  canEditMatchRules,
  IMPACT_SUB_LIMIT_OPTIONS,
  parseMatchRulesConfig,
} from '../lib/impactPlayer';
import { sanitizeOptionalHttpUrl } from '../lib/teamValidation';
import {
  adminRevokeMatchMember,
  adminSetUserRole,
  fetchAllProfilesForAdmin,
  fetchMyMatchHistory,
  fetchMyOwnedMatches,
  fetchScoreEventsForOwnedMatches,
  fetchTournaments,
  updateMatchOwnerSettings,
  type ScoreEventAuditRow,
} from '../services/api';
import {
  fetchTeamsWithPlayers,
  type TeamWithRoster,
} from '../services/teamService';
import {
  createInningsForMatch,
  fetchInningsForMatch,
  type InningsDbRow,
} from '../services/scoringService';
import {
  approveMatchMember,
  createMatchInvitation,
  evaluateInvitationStatus,
  fetchInvitationsForMatch,
  fetchMatchMembersForMatch,
  revokeMatchInvitation,
  type InvitationRow,
  type MatchMemberWithProfile,
} from '../services/invitationsService';
import {
  fetchMatchStreamBundle,
  saveMatchOverlayConfig,
} from '../services/streamService';
import {
  buildOverlayUrl,
  DEFAULT_OVERLAY_CONFIG,
  mapSampleToOverlayData,
  parseOverlayConfig,
  type OverlayBg,
  type OverlayConfig,
  type OverlayFontScale,
  type OverlayLayout,
  type OverlayScreenMode,
  type OverlayTheme,
} from '../lib/overlay';
import {
  evaluateQuotaRisk,
  FREE_TIER_LIMITS,
  PHONE_ONLY_DEPLOYMENT_STEPS,
  verifyProductionEnvChecklist,
} from '../lib/freeTierGuardrails';
import { BroadcastScoreOverlay } from '../components/stream/BroadcastScoreOverlay';
import { BroadcastStudioPanel } from '../components/stream/BroadcastStudioPanel';
import { TeamManagerPanel } from '../components/cricket/TeamManagerPanel';
import { MatchSetupWizard } from '../components/cricket/MatchSetupWizard';
import type {
  MatchRow,
  Profile,
  TeamRow,
  TournamentRow,
  UserRole,
} from '../types/database';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { SampleNotice } from '../components/ui/SampleNotice';

type AdminTab =
  | 'overview'
  | 'teams'
  | 'match-setup'
  | 'invitations'
  | 'users'
  | 'streaming'
  | 'overlay'
  | 'deploy-qa';

const VALID_ADMIN_TABS: readonly AdminTab[] = [
  'overview',
  'teams',
  'match-setup',
  'invitations',
  'users',
  'streaming',
  'overlay',
  'deploy-qa',
];

function resolveRequestedAdminTab(
  rawTab: string | null,
  isPlatformAdmin: boolean
): AdminTab | null {
  if (!rawTab) return null;
  if (!(VALID_ADMIN_TABS as readonly string[]).includes(rawTab)) return null;
  if (rawTab === 'users' && !isPlatformAdmin) return null;
  return rawTab as AdminTab;
}

export const AdminDashboardPage: React.FC = () => {
  const { t } = useLanguage();
  const { isConfigured, user, role } = useAuth();
  const userId = user?.id ?? null;
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedMatchId = searchParams.get('matchId') ?? '';
  const requestedTabParam = searchParams.get('tab');
  const isPlatformAdmin = role === 'owner' || role === 'admin';

  const [activeTab, setActiveTabState] = useState<AdminTab>(() => {
    const resolved = resolveRequestedAdminTab(requestedTabParam, isPlatformAdmin);
    if (resolved) return resolved;
    return requestedMatchId ? 'match-setup' : 'overview';
  });

  const setActiveTab = useCallback(
    (nextTab: AdminTab) => {
      setActiveTabState(nextTab);
      setSearchParams(
        (prev) => {
          const updated = new URLSearchParams(prev);
          if (nextTab === 'overview') {
            updated.delete('tab');
          } else {
            updated.set('tab', nextTab);
          }
          return updated;
        },
        { replace: true }
      );
    },
    [setSearchParams]
  );

  useEffect(() => {
    const resolved = resolveRequestedAdminTab(requestedTabParam, isPlatformAdmin);
    if (resolved) {
      setActiveTabState(resolved);
    } else if (!requestedTabParam && !requestedMatchId) {
      setActiveTabState('overview');
    }
  }, [requestedTabParam, requestedMatchId, isPlatformAdmin]);
  const [dbTeams, setDbTeams] = useState<TeamRow[]>([]);
  const [dbTeamsWithRoster, setDbTeamsWithRoster] = useState<TeamWithRoster[]>([]);
  const [dbTournaments, setDbTournaments] = useState<TournamentRow[]>([]);
  const [auditEvents, setAuditEvents] = useState<ScoreEventAuditRow[]>([]);
  const [setupErrorMsg, setSetupErrorMsg] = useState<string | null>(null);
  const [draftNotice, setDraftNotice] = useState<string | null>(null);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [profilesLoading, setProfilesLoading] = useState(false);
  const [roleStatusMsg, setRoleStatusMsg] = useState<string | null>(null);

  // Owned match settings & innings management state
  const [dbMatches, setDbMatches] = useState<MatchRow[]>([]);
  const [matchHistory, setMatchHistory] = useState<UserMatchHistoryEntry[]>([]);
  const [managedMatchId, setManagedMatchId] = useState<string>(requestedMatchId);
  const [managedStatus, setManagedStatus] = useState<MatchRow['status']>('scheduled');
  const [managedTossWinnerId, setManagedTossWinnerId] = useState<string>('');
  const [managedTossDecision, setManagedTossDecision] = useState<'bat' | 'bowl' | ''>('');
  const [managedOversLimit, setManagedOversLimit] = useState<number>(20);
  const [managedImpactEnabled, setManagedImpactEnabled] = useState<boolean>(true);
  const [managedMaxImpactSubs, setManagedMaxImpactSubs] = useState<number>(1);
  const [managedPowerplayOvers, setManagedPowerplayOvers] = useState<number>(6);
  const [managedInnings, setManagedInnings] = useState<InningsDbRow[]>([]);
  const [managedBattingFirst, setManagedBattingFirst] = useState<'team_a' | 'team_b'>('team_a');
  const [managedTargetRuns, setManagedTargetRuns] = useState<string>('');
  const [managedSaving, setManagedSaving] = useState<boolean>(false);

  // Invitations & match members state
  const [inviteMatchId, setInviteMatchId] = useState<string>(requestedMatchId);
  const [inviteRole, setInviteRole] = useState<'scorer' | 'assistant_scorer'>('scorer');
  const [inviteMaxUses, setInviteMaxUses] = useState<number>(1);
  const [inviteExpiresHours, setInviteExpiresHours] = useState<number>(24);
  const [inviteNeedsApproval, setInviteNeedsApproval] = useState<boolean>(false);
  const [generatedInviteUrl, setGeneratedInviteUrl] = useState<string | null>(null);
  const [copiedInvite, setCopiedInvite] = useState<boolean>(false);
  const [invitations, setInvitations] = useState<InvitationRow[]>([]);
  const [matchMembers, setMatchMembers] = useState<MatchMemberWithProfile[]>([]);
  const [inviteStatusMsg, setInviteStatusMsg] = useState<string | null>(null);

  // Stream studio selected match state
  const [streamMatchId, setStreamMatchId] = useState<string>(requestedMatchId);

  // Overlay config state
  const [overlayMatchId, setOverlayMatchId] = useState<string>(requestedMatchId);
  const [overlayLayout, setOverlayLayout] = useState<OverlayLayout>(DEFAULT_OVERLAY_CONFIG.layout);
  const [overlayFontScale, setOverlayFontScale] = useState<OverlayFontScale>(
    DEFAULT_OVERLAY_CONFIG.fontScale
  );
  const [overlayTheme, setOverlayTheme] = useState<OverlayTheme>(DEFAULT_OVERLAY_CONFIG.theme);
  const [overlayBg, setOverlayBg] = useState<OverlayBg>(DEFAULT_OVERLAY_CONFIG.bg);
  const [overlayScreenMode, setOverlayScreenMode] = useState<OverlayScreenMode>(
    DEFAULT_OVERLAY_CONFIG.screenMode ?? 'live'
  );
  const [overlayShowTicker, setOverlayShowTicker] = useState<boolean>(
    DEFAULT_OVERLAY_CONFIG.showTicker ?? true
  );
  const [overlayTickerText, setOverlayTickerText] = useState<string>('');
  const [overlaySponsorName, setOverlaySponsorName] = useState<string>('');
  const [overlaySponsorLogoUrl, setOverlaySponsorLogoUrl] = useState<string>('');
  const [overlayPromoBannerText, setOverlayPromoBannerText] = useState<string>('');
  const [overlaySaveMsg, setOverlaySaveMsg] = useState<string | null>(null);
  const [overlayErrorMsg, setOverlayErrorMsg] = useState<string | null>(null);
  const [overlaySaving, setOverlaySaving] = useState<boolean>(false);
  const [copiedOverlayUrl, setCopiedOverlayUrl] = useState<boolean>(false);

  // Free-tier quota estimator state (Phase 8)
  const [estViewers, setEstViewers] = useState<number>(60);
  const [estActiveMatches, setEstActiveMatches] = useState<number>(1);
  const [estDbMb, setEstDbMb] = useState<number>(25);

  const syncMatchSelectors = useCallback(
    (ownedRows: MatchRow[], preferredMatchId?: string) => {
      const targetId =
        preferredMatchId && ownedRows.some((m) => m.id === preferredMatchId)
          ? preferredMatchId
          : requestedMatchId && ownedRows.some((m) => m.id === requestedMatchId)
          ? requestedMatchId
          : ownedRows[0]?.id ?? '';

      setManagedMatchId((prev) =>
        preferredMatchId
          ? targetId
          : prev && ownedRows.some((m) => m.id === prev)
          ? prev
          : targetId
      );
      setInviteMatchId((prev) =>
        preferredMatchId
          ? targetId
          : prev && ownedRows.some((m) => m.id === prev)
          ? prev
          : targetId
      );
      setStreamMatchId((prev) =>
        preferredMatchId
          ? targetId
          : prev && ownedRows.some((m) => m.id === prev)
          ? prev
          : targetId
      );
      setOverlayMatchId((prev) =>
        preferredMatchId
          ? targetId
          : prev && ownedRows.some((m) => m.id === prev)
          ? prev
          : targetId
      );
    },
    [requestedMatchId]
  );

  const handleTeamsUpdated = useCallback((list: TeamWithRoster[]) => {
    setDbTeamsWithRoster(list);
    setDbTeams(list);
  }, []);

  const loadOwnedMatchesAndHistory = useCallback(
    async (preferredMatchId?: string) => {
      if (!isConfigured || !userId) return [];
      const [rawOwned, history] = await Promise.all([
        fetchMyOwnedMatches(userId),
        fetchMyMatchHistory(userId),
      ]);
      const ownedRows = filterOwnedMatchesForManagement(rawOwned, userId);
      setDbMatches(ownedRows);
      setMatchHistory(history);
      syncMatchSelectors(ownedRows, preferredMatchId);
      return ownedRows;
    },
    [isConfigured, userId, syncMatchSelectors]
  );

  const loadManagedMatchInnings = useCallback(
    async (matchId: string) => {
      if (!isConfigured || !matchId) {
        setManagedInnings([]);
        return;
      }
      try {
        const list = await fetchInningsForMatch(matchId);
        setManagedInnings(list);
      } catch (err) {
        setSetupErrorMsg(err instanceof Error ? err.message : 'Unable to load match innings.');
      }
    },
    [isConfigured]
  );

  const loadInviteContext = useCallback(async (matchId: string) => {
    if (!isConfigured || !matchId) return;
    try {
      const [invs, members] = await Promise.all([
        fetchInvitationsForMatch(matchId),
        fetchMatchMembersForMatch(matchId),
      ]);
      setInvitations(invs);
      setMatchMembers(members);
    } catch (err) {
      setInviteStatusMsg(err instanceof Error ? err.message : 'Unable to load match permissions.');
    }
  }, [isConfigured]);

  useEffect(() => {
    if (!isConfigured || !userId) return;
    loadOwnedMatchesAndHistory().catch((err: Error) => setSetupErrorMsg(err.message));
  }, [isConfigured, userId, loadOwnedMatchesAndHistory]);

  useEffect(() => {
    if (activeTab === 'users' && isConfigured && isPlatformAdmin) {
      setProfilesLoading(true);
      fetchAllProfilesForAdmin()
        .then(setProfiles)
        .catch((err: Error) => setRoleStatusMsg(err.message))
        .finally(() => setProfilesLoading(false));
    }
    if (
      (activeTab === 'overview' || activeTab === 'match-setup') &&
      isConfigured &&
      userId
    ) {
      Promise.all([fetchTeamsWithPlayers(), fetchTournaments(), loadOwnedMatchesAndHistory()])
        .then(async ([teamsWithRoster, tournaments, ownedRows]) => {
          setDbTeamsWithRoster(teamsWithRoster);
          setDbTeams(teamsWithRoster);
          setDbTournaments(tournaments);
          const events = await fetchScoreEventsForOwnedMatches(
            ownedRows.map((m) => m.id),
            15
          );
          setAuditEvents(events);
        })
        .catch((err: Error) => setSetupErrorMsg(err.message));
    }
    if (
      (activeTab === 'invitations' || activeTab === 'streaming' || activeTab === 'overlay') &&
      isConfigured &&
      userId
    ) {
      loadOwnedMatchesAndHistory().catch((err: Error) => {
        setInviteStatusMsg(err.message);
        setOverlayErrorMsg(err.message);
      });
    }
  }, [
    activeTab,
    isConfigured,
    userId,
    isPlatformAdmin,
    loadOwnedMatchesAndHistory,
  ]);

  useEffect(() => {
    const selected = dbMatches.find((m) => m.id === managedMatchId);
    if (selected) {
      const parsedRules = parseMatchRulesConfig(selected.rules_config);
      setManagedStatus(selected.status);
      setManagedTossWinnerId(selected.toss_winner_team_id ?? '');
      setManagedTossDecision(selected.toss_decision ?? '');
      setManagedOversLimit(selected.overs_limit);
      setManagedImpactEnabled(parsedRules.impactPlayerEnabled);
      setManagedMaxImpactSubs(parsedRules.maxImpactSubsPerTeam);
      setManagedPowerplayOvers(parsedRules.powerplayOvers);
      loadManagedMatchInnings(selected.id);
    } else {
      setManagedInnings([]);
    }
  }, [dbMatches, managedMatchId, loadManagedMatchInnings]);

  useEffect(() => {
    if (activeTab === 'invitations' && inviteMatchId) {
      loadInviteContext(inviteMatchId);
    }
  }, [activeTab, inviteMatchId, loadInviteContext]);

  useEffect(() => {
    if (activeTab !== 'overlay' || !isConfigured || !overlayMatchId) return;
    let active = true;
    fetchMatchStreamBundle(overlayMatchId)
      .then((bundle) => {
        if (!active) return;
        const parsed = parseOverlayConfig(bundle.session?.overlay_config);
        setOverlayLayout(parsed.layout);
        setOverlayFontScale(parsed.fontScale);
        setOverlayTheme(parsed.theme);
        setOverlayBg(parsed.bg);
        setOverlayScreenMode(parsed.screenMode ?? 'live');
        setOverlayShowTicker(parsed.showTicker ?? true);
        setOverlayTickerText(parsed.tickerText ?? '');
        setOverlaySponsorName(parsed.sponsorName ?? '');
        setOverlaySponsorLogoUrl(parsed.sponsorLogoUrl ?? '');
        setOverlayPromoBannerText(parsed.promoBannerText ?? '');
      })
      .catch((err: Error) => {
        if (active) setOverlayErrorMsg(err.message);
      });
    return () => {
      active = false;
    };
  }, [activeTab, isConfigured, overlayMatchId]);

  const handleCreateInvitation = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviteStatusMsg(null);
    setGeneratedInviteUrl(null);
    try {
      const created = await createMatchInvitation({
        matchId: inviteMatchId,
        invitedRole: inviteRole,
        maxUses: inviteMaxUses,
        expiresInHours: inviteExpiresHours,
        requiresAdminApproval: inviteNeedsApproval,
      });
      setGeneratedInviteUrl(`${window.location.origin}${created.invitePath}`);
      await loadInviteContext(inviteMatchId);
      setInviteStatusMsg('Invitation created. Share link privately with the assigned scorer.');
    } catch (err) {
      setInviteStatusMsg(err instanceof Error ? err.message : 'Failed to create invitation.');
    }
  };

  const handleCopyInvite = async () => {
    if (!generatedInviteUrl || !navigator.clipboard) return;
    await navigator.clipboard.writeText(generatedInviteUrl);
    setCopiedInvite(true);
    setTimeout(() => setCopiedInvite(false), 2000);
  };

  const handleRoleChange = async (userId: string, newRole: UserRole, isApproved: boolean) => {
    setRoleStatusMsg(null);
    try {
      await adminSetUserRole(userId, newRole, isApproved);
      const updated = await fetchAllProfilesForAdmin();
      setProfiles(updated);
      setRoleStatusMsg('User role updated via Supabase RPC.');
    } catch (err) {
      setRoleStatusMsg(err instanceof Error ? err.message : 'Failed to update role.');
    }
  };

  const handleUpdateManagedMatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!managedMatchId) return;
    const selected = dbMatches.find((m) => m.id === managedMatchId);
    const rulesEditable = canEditMatchRules(selected, managedInnings.length);
    setManagedSaving(true);
    setSetupErrorMsg(null);
    setDraftNotice(null);
    try {
      const baseRules = parseMatchRulesConfig(selected?.rules_config);
      const updated = await updateMatchOwnerSettings(managedMatchId, {
        status: managedStatus,
        toss_winner_team_id: managedTossWinnerId || null,
        toss_decision: managedTossDecision || null,
        ...(rulesEditable
          ? {
              overs_limit: managedOversLimit,
              rules_config: {
                ...baseRules,
                impactPlayerEnabled: managedImpactEnabled,
                maxImpactSubsPerTeam: managedMaxImpactSubs,
                powerplayOvers: managedPowerplayOvers,
              },
            }
          : {}),
      });
      await loadOwnedMatchesAndHistory(updated.id);
      setDraftNotice(`Updated match settings for "${updated.title}".`);
    } catch (err) {
      setSetupErrorMsg(err instanceof Error ? err.message : 'Unable to update match settings.');
    } finally {
      setManagedSaving(false);
    }
  };

  const handleCreateManagedInnings = async (inningsNumber: 1 | 2) => {
    const selected = dbMatches.find((m) => m.id === managedMatchId);
    if (!selected) return;
    setManagedSaving(true);
    setSetupErrorMsg(null);
    setDraftNotice(null);
    try {
      const firstInnings = managedInnings.find((i) => i.innings_number === 1);
      const battingTeamId =
        inningsNumber === 1
          ? managedBattingFirst === 'team_a'
            ? selected.team_a_id
            : selected.team_b_id
          : firstInnings
          ? firstInnings.bowling_team_id
          : managedBattingFirst === 'team_a'
          ? selected.team_b_id
          : selected.team_a_id;
      const bowlingTeamId =
        battingTeamId === selected.team_a_id ? selected.team_b_id : selected.team_a_id;
      const parsedTarget =
        inningsNumber === 2 && managedTargetRuns.trim() !== ''
          ? Number(managedTargetRuns)
          : null;

      await createInningsForMatch({
        matchId: selected.id,
        inningsNumber,
        battingTeamId,
        bowlingTeamId,
        targetRuns: Number.isFinite(parsedTarget) ? parsedTarget : null,
      });
      await loadManagedMatchInnings(selected.id);
      setDraftNotice(`Innings ${inningsNumber} initialized for "${selected.title}".`);
    } catch (err) {
      setSetupErrorMsg(
        err instanceof Error ? err.message : `Unable to initialize Innings ${inningsNumber}.`
      );
    } finally {
      setManagedSaving(false);
    }
  };

  return (
    <div className="w-full min-w-0 max-w-full space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 min-w-0">
        <div className="min-w-0">
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-white">
            {t.adminDashboardTitle}
          </h1>
          <p className="text-xs sm:text-sm text-[#94A3B8]">
            Match Owner workspace · Create matches, manage scorers, live streaming &amp; QA
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Match Hub workspace views"
          className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#111C33] border border-white/10 w-full lg:w-auto max-w-full min-w-0"
        >
          {(
            [
              { id: 'overview', label: 'Overview' },
              { id: 'teams', label: t.teamsTabLabel },
              { id: 'match-setup', label: 'Match Setup' },
              { id: 'invitations', label: 'Invitations' },
              ...(isPlatformAdmin ? [{ id: 'users', label: 'Platform Users' } as const] : []),
              { id: 'streaming', label: 'Stream Profiles' },
              { id: 'overlay', label: 'Overlay' },
              { id: 'deploy-qa', label: 'Deploy & QA' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-[44px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                activeTab === tab.id
                  ? 'bg-[#15803D] text-white'
                  : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {!isConfigured && (
        <SampleNotice title={t.adminDashboardTitle} description={t.adminPreviewNote} />
      )}

      {activeTab === 'overview' && (
        <div className="space-y-6">
          {/* Summary Metrics */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <Card>
              <p className="text-xs text-[#94A3B8]">
                {isConfigured ? 'My Owned Matches' : 'Sample Matches'}
              </p>
              <p className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-white mt-1">
                {isConfigured ? dbMatches.length : SAMPLE_MATCHES.length}
              </p>
            </Card>
            <Card>
              <p className="text-xs text-[#94A3B8]">
                {isConfigured ? 'Registered Teams' : 'Sample Teams'}
              </p>
              <p className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-white mt-1">
                {isConfigured ? dbTeams.length : SAMPLE_TEAMS.length}
              </p>
            </Card>
            <Card>
              <p className="text-xs text-[#94A3B8]">Tournaments</p>
              <p className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-white mt-1">
                {isConfigured ? dbTournaments.length : SAMPLE_TOURNAMENTS.length}
              </p>
            </Card>
            <Card>
              <p className="text-xs text-[#94A3B8]">Infra Budget</p>
              <p className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-[#22C55E] mt-1">
                $0
              </p>
            </Card>
          </div>

          {isConfigured && (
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
              {matchHistory.length === 0 ? (
                <p className="text-xs sm:text-sm text-[#94A3B8]">
                  You do not own or score any matches yet. Create a match in Match Setup or accept a scorer invite link.
                </p>
              ) : (
                <ul className="divide-y divide-white/10 text-xs sm:text-sm">
                  {matchHistory.map(({ match, participationRole }) => (
                    <li
                      key={match.id}
                      className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <p className="font-semibold text-white truncate">{match.title}</p>
                        <p className="text-xs text-[#94A3B8] flex flex-wrap items-center gap-1.5">
                          <span className="text-[#22C55E] font-medium">
                            {participationRole === 'owner'
                              ? 'Match Owner'
                              : participationRole === 'assistant_scorer'
                              ? 'Assistant Scorer'
                              : 'Scorer'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{match.format_label}</span>
                          <span aria-hidden="true">·</span>
                          <span>{match.status.replace('_', ' ')}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {new Date(match.scheduled_at).toLocaleDateString()}
                          </span>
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
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setManagedMatchId(match.id);
                              setInviteMatchId(match.id);
                              setStreamMatchId(match.id);
                              setOverlayMatchId(match.id);
                              setActiveTab('match-setup');
                            }}
                          >
                            Manage
                          </Button>
                        )}
                        <Link
                          to={`/match/${match.id}`}
                          className="inline-flex items-center justify-center min-h-[40px] px-3 rounded-lg border border-white/10 text-xs font-medium text-[#CBD5E1] hover:bg-white/5 whitespace-nowrap"
                        >
                          View
                        </Link>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}

          {/* Core Workflows */}
          <div className="space-y-3">
            <h2 className="text-sm font-semibold text-[#CBD5E1]">{t.quickActions}</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <Card className="flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <CalendarPlus className="w-5 h-5 text-[#22C55E]" aria-hidden="true" />
                  <h3 className="text-base font-semibold text-white">{t.createMatchAction}</h3>
                  <p className="text-xs text-[#94A3B8]">
                    Configure custom overs (T10, T20, etc.), players per side, venue, and schedule.
                  </p>
                </div>
                <Button variant="secondary" size="sm" onClick={() => setActiveTab('match-setup')}>
                  Open Match Setup
                </Button>
              </Card>

              <Card className="flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <Users className="w-5 h-5 text-[#22C55E]" aria-hidden="true" />
                  <h3 className="text-base font-semibold text-white">{t.manageTeamsAction}</h3>
                  <p className="text-xs text-[#94A3B8]">
                    Create teams, add standalone players without login accounts, edit &amp; transfer rosters.
                  </p>
                </div>
                <Button variant="secondary" size="sm" onClick={() => setActiveTab('teams')}>
                  Manage Teams &amp; Players
                </Button>
              </Card>

              <Card className="flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <UserPlus className="w-5 h-5 text-[#22C55E]" aria-hidden="true" />
                  <h3 className="text-base font-semibold text-white">{t.inviteScorerAction}</h3>
                  <p className="text-xs text-[#94A3B8]">
                    Expiring single-use scorer invites with match-scoped RLS and instant revocation.
                  </p>
                </div>
                <Button variant="secondary" size="sm" onClick={() => setActiveTab('invitations')}>
                  Manage Invites
                </Button>
              </Card>

              <Card className="flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <Radio className="w-5 h-5 text-[#22C55E]" aria-hidden="true" />
                  <h3 className="text-base font-semibold text-white">{t.streamSetupAction}</h3>
                  <p className="text-xs text-[#94A3B8]">
                    External Android encoder bitrates, dual-RTMPS checks, overlays, and deployment QA.
                  </p>
                </div>
                <Button variant="secondary" size="sm" onClick={() => setActiveTab('deploy-qa')}>
                  Deploy &amp; QA
                </Button>
              </Card>
            </div>
          </div>

          {/* Free Tier Guardrails */}
          <Card className="space-y-3">
            <div className="flex items-center gap-2 text-white">
              <Gauge className="w-5 h-5 text-[#22C55E]" aria-hidden="true" />
              <h2 className="text-base font-semibold">{t.freeTierTitle}</h2>
            </div>
            <ul className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs text-[#CBD5E1]">
              <li className="rounded-xl bg-[#0B1324] border border-white/10 p-3">
                No hosted RTMP relay, no video file uploads, and no paid media CDN.
              </li>
              <li className="rounded-xl bg-[#0B1324] border border-white/10 p-3">
                Static PWA hosting on Cloudflare Pages free tier; Supabase free tier DB &amp; Realtime.
              </li>
              <li className="rounded-xl bg-[#0B1324] border border-white/10 p-3">
                Stream keys are never stored in public tables or exposed to viewers.
              </li>
            </ul>
          </Card>
        </div>
      )}

      {activeTab === 'teams' && (
        <TeamManagerPanel
          isConfigured={isConfigured}
          userId={userId}
          isPlatformAdmin={isPlatformAdmin}
          initialTeams={dbTeamsWithRoster}
          onTeamsUpdated={handleTeamsUpdated}
        />
      )}

      {activeTab === 'match-setup' && (
        <div className="space-y-6">
          <MatchSetupWizard
            isConfigured={isConfigured}
            initialTeams={dbTeamsWithRoster}
            tournaments={dbTournaments}
            onCancel={() => setActiveTab('overview')}
            onMatchCreated={async (created) => {
              const refreshed = await loadOwnedMatchesAndHistory(created.id);
              const events = await fetchScoreEventsForOwnedMatches(
                refreshed.map((m) => m.id),
                15
              );
              setAuditEvents(events);
            }}
          />

          {setupErrorMsg && (
            <p role="alert" className="text-xs text-[#FCA5A5] bg-[#7F1D1D]/40 border border-[#EF4444]/40 rounded-xl p-3">
              {setupErrorMsg}
            </p>
          )}
          {draftNotice && (
            <p className="text-xs sm:text-sm text-[#4ADE80]" role="status">
              {draftNotice}
            </p>
          )}

          {isConfigured && dbMatches.length > 0 && (() => {
            const managedMatch = dbMatches.find((m) => m.id === managedMatchId) ?? dbMatches[0];
            const hasInnings1 = managedInnings.some((i) => i.innings_number === 1);
            const hasInnings2 = managedInnings.some((i) => i.innings_number === 2);

            return (
              <Card className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-semibold text-white">
                      Manage My Match (Toss, Status &amp; Start Innings)
                    </h3>
                    <p className="text-xs text-[#94A3B8]">
                      Only matches owned by you appear here. Initialize innings or update toss details anytime.
                    </p>
                  </div>
                  <Link
                    to={`/scorer?matchId=${managedMatch.id}`}
                    className="inline-flex items-center justify-center min-h-[40px] px-4 rounded-xl bg-[#15803D] hover:bg-[#166534] text-xs font-semibold text-white whitespace-nowrap shrink-0"
                  >
                    Open Scorer Console
                  </Link>
                </div>

                <form onSubmit={handleUpdateManagedMatch} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div>
                      <label htmlFor="managed-match-select" className="block text-xs text-[#94A3B8] mb-1">
                        Owned Match
                      </label>
                      <select
                        id="managed-match-select"
                        value={managedMatch.id}
                        onChange={(e) => setManagedMatchId(e.target.value)}
                        className="w-full min-h-[44px] rounded-xl bg-[#0B1324] border border-white/15 px-3 text-xs text-white"
                      >
                        {dbMatches.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.title}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label htmlFor="managed-status-select" className="block text-xs text-[#94A3B8] mb-1">
                        Match Status
                      </label>
                      <select
                        id="managed-status-select"
                        value={managedStatus}
                        onChange={(e) => setManagedStatus(e.target.value as MatchRow['status'])}
                        className="w-full min-h-[44px] rounded-xl bg-[#0B1324] border border-white/15 px-3 text-xs text-white"
                      >
                        <option value="scheduled">Scheduled</option>
                        <option value="live">Live</option>
                        <option value="innings_break">Innings Break</option>
                        <option value="completed">Completed</option>
                        <option value="abandoned">Abandoned</option>
                      </select>
                    </div>

                    <div>
                      <label htmlFor="managed-toss-winner" className="block text-xs text-[#94A3B8] mb-1">
                        Toss Winner
                      </label>
                      <select
                        id="managed-toss-winner"
                        value={managedTossWinnerId}
                        onChange={(e) => setManagedTossWinnerId(e.target.value)}
                        className="w-full min-h-[44px] rounded-xl bg-[#0B1324] border border-white/15 px-3 text-xs text-white"
                      >
                        <option value="">Not Decided</option>
                        <option value={managedMatch.team_a_id}>
                          {managedMatch.team_a?.name ?? 'Team A'}
                        </option>
                        <option value={managedMatch.team_b_id}>
                          {managedMatch.team_b?.name ?? 'Team B'}
                        </option>
                      </select>
                    </div>

                    <div>
                      <label htmlFor="managed-toss-decision" className="block text-xs text-[#94A3B8] mb-1">
                        Toss Decision
                      </label>
                      <select
                        id="managed-toss-decision"
                        value={managedTossDecision}
                        onChange={(e) =>
                          setManagedTossDecision(
                            e.target.value === 'bat' || e.target.value === 'bowl'
                              ? e.target.value
                              : ''
                          )
                        }
                        className="w-full min-h-[44px] rounded-xl bg-[#0B1324] border border-white/15 px-3 text-xs text-white"
                      >
                        <option value="">Not Set</option>
                        <option value="bat">Bat First</option>
                        <option value="bowl">Bowl First</option>
                      </select>
                    </div>
                  </div>

                  {/* Pre-Match Rules Configuration (Locked once match starts) */}
                  {(() => {
                    const rulesEditable = canEditMatchRules(managedMatch, managedInnings.length);
                    return (
                      <div className="rounded-xl bg-[#0B1324] border border-white/10 p-3.5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-white">
                            {t.impactLimitLabel} &amp; Match Rules
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                              rulesEditable ? 'text-[#4ADE80]' : 'text-[#FDE68A]'
                            }`}
                          >
                            {!rulesEditable && <Lock className="w-3.5 h-3.5" aria-hidden="true" />}
                            <span>
                              {rulesEditable ? 'Editable before match starts' : t.rulesLockedBadge}
                            </span>
                          </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                          <div>
                            <label htmlFor="managed-overs-limit" className="block text-[11px] text-[#94A3B8] mb-1">
                              Overs Limit
                            </label>
                            <input
                              id="managed-overs-limit"
                              type="number"
                              min={1}
                              max={90}
                              disabled={!rulesEditable}
                              value={managedOversLimit}
                              onChange={(e) => setManagedOversLimit(Math.max(1, Math.min(90, Number(e.target.value) || 20)))}
                              className="w-full min-h-[40px] rounded-lg bg-[#111C33] border border-white/15 px-3 text-xs text-white disabled:opacity-50"
                            />
                          </div>

                          <div>
                            <label htmlFor="managed-powerplay" className="block text-[11px] text-[#94A3B8] mb-1">
                              Powerplay Overs
                            </label>
                            <input
                              id="managed-powerplay"
                              type="number"
                              min={0}
                              max={50}
                              disabled={!rulesEditable}
                              value={managedPowerplayOvers}
                              onChange={(e) => setManagedPowerplayOvers(Math.max(0, Math.min(50, Number(e.target.value) || 0)))}
                              className="w-full min-h-[40px] rounded-lg bg-[#111C33] border border-white/15 px-3 text-xs text-white disabled:opacity-50"
                            />
                          </div>

                          <label className="inline-flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer min-h-[40px]">
                            <input
                              type="checkbox"
                              disabled={!rulesEditable}
                              checked={managedImpactEnabled}
                              onChange={(e) => setManagedImpactEnabled(e.target.checked)}
                              className="w-4 h-4 accent-[#15803D]"
                            />
                            <span>Enable Impact Players</span>
                          </label>
                        </div>

                        {managedImpactEnabled && (
                          <div className="space-y-1.5">
                            <p className="text-[11px] text-[#94A3B8]">{t.impactLimitHelp}</p>
                            <div className="flex flex-wrap gap-2">
                              {IMPACT_SUB_LIMIT_OPTIONS.map((opt) => (
                                <button
                                  key={opt}
                                  type="button"
                                  disabled={!rulesEditable}
                                  onClick={() => setManagedMaxImpactSubs(opt)}
                                  className={`min-h-[40px] min-w-[44px] px-3 rounded-lg text-xs font-mono font-bold border transition-colors disabled:opacity-50 ${
                                    managedMaxImpactSubs === opt
                                      ? 'bg-[#15803D] border-[#22C55E] text-white'
                                      : 'bg-[#111C33] border-white/15 text-[#CBD5E1]'
                                  }`}
                                >
                                  {opt}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  <Button type="submit" size="sm" variant="secondary" disabled={managedSaving}>
                    {managedSaving ? 'Saving...' : 'Save Match Settings'}
                  </Button>
                </form>

                <div className="pt-4 border-t border-white/10 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-[#CBD5E1]">
                      Innings Initialization ({managedInnings.length}/2 created)
                    </p>
                  </div>

                  {managedInnings.length > 0 && (
                    <ul className="space-y-1.5 text-xs text-[#CBD5E1]">
                      {managedInnings.map((inn) => (
                        <li
                          key={inn.id}
                          className="rounded-lg bg-[#0B1324] border border-white/10 px-3 py-2 flex items-center justify-between gap-2"
                        >
                          <span>
                            Innings {inn.innings_number}
                            {inn.target_runs ? ` · Target ${inn.target_runs}` : ''}
                          </span>
                          <span className="text-[#94A3B8]">
                            {inn.is_completed ? 'Completed' : 'Active'}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}

                  {!hasInnings1 && (
                    <div className="flex flex-col sm:flex-row sm:items-end gap-3">
                      <div className="flex-1">
                        <label
                          htmlFor="managed-batting-first"
                          className="block text-xs text-[#94A3B8] mb-1"
                        >
                          1st Innings Batting Side
                        </label>
                        <select
                          id="managed-batting-first"
                          value={managedBattingFirst}
                          onChange={(e) =>
                            setManagedBattingFirst(
                              e.target.value === 'team_b' ? 'team_b' : 'team_a'
                            )
                          }
                          className="w-full min-h-[44px] rounded-xl bg-[#0B1324] border border-white/15 px-3 text-xs text-white"
                        >
                          <option value="team_a">
                            {managedMatch.team_a?.name ?? 'Team A'}
                          </option>
                          <option value="team_b">
                            {managedMatch.team_b?.name ?? 'Team B'}
                          </option>
                        </select>
                      </div>
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        disabled={managedSaving}
                        onClick={() => handleCreateManagedInnings(1)}
                      >
                        <Play className="w-4 h-4" aria-hidden="true" />
                        <span>Start 1st Innings</span>
                      </Button>
                    </div>
                  )}

                  {hasInnings1 && !hasInnings2 && (
                    <div className="flex flex-col sm:flex-row sm:items-end gap-3">
                      <div className="flex-1">
                        <Input
                          id="managed-target-runs"
                          label="2nd Innings Target Runs (Optional)"
                          type="number"
                          min={1}
                          value={managedTargetRuns}
                          onChange={(e) => setManagedTargetRuns(e.target.value)}
                          placeholder="e.g. 120"
                        />
                      </div>
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        disabled={managedSaving}
                        onClick={() => handleCreateManagedInnings(2)}
                      >
                        <Play className="w-4 h-4" aria-hidden="true" />
                        <span>Start 2nd Innings</span>
                      </Button>
                    </div>
                  )}
                </div>
              </Card>
            );
          })()}

          {isConfigured && (
            <Card className="space-y-3">
              <h3 className="text-sm font-semibold text-white">Match Correction &amp; Substitution Audit Log</h3>
              {auditEvents.length === 0 ? (
                <p className="text-xs text-[#94A3B8]">No scoring, substitution, or correction events recorded yet.</p>
              ) : (
                <ul className="divide-y divide-white/10 text-xs max-h-72 overflow-y-auto">
                  {auditEvents.map((ev) => (
                    <li key={ev.id} className="py-2 flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono font-semibold text-[#22C55E]">
                          {ev.event_type.toUpperCase()}
                        </span>
                        <p className="text-[#CBD5E1]">{ev.reason ?? 'Delivery recorded'}</p>
                      </div>
                      <span className="font-mono text-[11px] text-[#94A3B8] shrink-0">
                        {new Date(ev.created_at).toLocaleTimeString()}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </div>
      )}

      {activeTab === 'invitations' && (
        <div className="space-y-6">
          <Card className="space-y-4">
            <h2 className="text-base sm:text-lg font-semibold text-white">
              Scorer Invitations &amp; Match Permissions
            </h2>
            {!isConfigured ? (
              <p className="text-sm text-[#94A3B8]">
                Connect Supabase environment variables and run migrations 005 and 006 to create expiring, match-scoped scorer invitations for your own matches.
              </p>
            ) : dbMatches.length === 0 ? (
              <div className="space-y-3">
                <p className="text-sm text-[#94A3B8]">
                  Create a match in Match Setup first before generating scorer invitations.
                </p>
                <Button type="button" size="sm" variant="secondary" onClick={() => setActiveTab('match-setup')}>
                  Go to Match Setup
                </Button>
              </div>
            ) : (
              <form onSubmit={handleCreateInvitation} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label htmlFor="invite-match" className="block text-xs text-[#94A3B8] mb-1">
                      My Owned Match
                    </label>
                    <select
                      id="invite-match"
                      value={inviteMatchId}
                      onChange={(e) => setInviteMatchId(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl bg-[#0B1324] border border-white/15 px-3 text-xs text-white"
                    >
                      {dbMatches.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.title}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="invite-role" className="block text-xs text-[#94A3B8] mb-1">
                      Assigned Role
                    </label>
                    <select
                      id="invite-role"
                      value={inviteRole}
                      onChange={(e) =>
                        setInviteRole(
                          e.target.value === 'assistant_scorer' ? 'assistant_scorer' : 'scorer'
                        )
                      }
                      className="w-full min-h-[44px] rounded-xl bg-[#0B1324] border border-white/15 px-3 text-xs text-white"
                    >
                      <option value="scorer">Scorer</option>
                      <option value="assistant_scorer">Assistant Scorer</option>
                    </select>
                  </div>

                  <Input
                    id="invite-max-uses"
                    label="Max Uses"
                    type="number"
                    min={1}
                    max={50}
                    value={inviteMaxUses}
                    onChange={(e) => setInviteMaxUses(Number(e.target.value))}
                  />

                  <Input
                    id="invite-expires-hours"
                    label="Expires (Hours)"
                    type="number"
                    min={1}
                    max={168}
                    value={inviteExpiresHours}
                    onChange={(e) => setInviteExpiresHours(Number(e.target.value))}
                  />
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer min-h-[36px]">
                  <input
                    type="checkbox"
                    checked={inviteNeedsApproval}
                    onChange={(e) => setInviteNeedsApproval(e.target.checked)}
                    className="w-4 h-4 accent-[#15803D]"
                  />
                  <span>Require manual Match Owner approval after user accepts link</span>
                </label>

                <div className="flex flex-wrap items-center gap-3">
                  <Button type="submit" variant="primary" disabled={!inviteMatchId}>
                    Generate Invite Link
                  </Button>
                  {inviteStatusMsg && (
                    <span className="text-xs text-[#4ADE80]">{inviteStatusMsg}</span>
                  )}
                </div>

                {generatedInviteUrl && (
                  <div className="rounded-xl bg-[#0B1324] border border-[#22C55E]/40 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <span className="font-mono text-xs text-white break-all">
                      {generatedInviteUrl}
                    </span>
                    <Button type="button" size="sm" variant="secondary" onClick={handleCopyInvite}>
                      {copiedInvite ? (
                        <>
                          <Check className="w-4 h-4" aria-hidden="true" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-4 h-4" aria-hidden="true" />
                          <span>Copy Link</span>
                        </>
                      )}
                    </Button>
                  </div>
                )}
              </form>
            )}
          </Card>

          {isConfigured && inviteMatchId && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <Card className="space-y-3">
                <h3 className="text-sm font-semibold text-white">Match Invitations</h3>
                {invitations.length === 0 ? (
                  <p className="text-xs text-[#94A3B8]">No invitations created for this match yet.</p>
                ) : (
                  <ul className="divide-y divide-white/10 text-xs">
                    {invitations.map((inv) => {
                      const status = evaluateInvitationStatus(inv);
                      return (
                        <li key={inv.id} className="py-2.5 flex items-center justify-between gap-3">
                          <div className="space-y-0.5">
                            <p className="font-semibold text-white">
                              {inv.invited_role} · {inv.use_count}/{inv.max_uses} used
                            </p>
                            <p className="text-[#94A3B8]">
                              Status: {status} · Expires {new Date(inv.expires_at).toLocaleString()}
                            </p>
                          </div>
                          {status === 'active' && (
                            <Button
                              size="sm"
                              variant="danger"
                              onClick={async () => {
                                try {
                                  await revokeMatchInvitation(inv.id);
                                  await loadInviteContext(inviteMatchId);
                                  setInviteStatusMsg('Invitation revoked immediately.');
                                } catch (err) {
                                  setInviteStatusMsg(
                                    err instanceof Error ? err.message : 'Unable to revoke invitation.'
                                  );
                                }
                              }}
                            >
                              Revoke
                            </Button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Card>

              <Card className="space-y-3">
                <h3 className="text-sm font-semibold text-white">Assigned Match Scorers</h3>
                {matchMembers.length === 0 ? (
                  <p className="text-xs text-[#94A3B8]">No scorers assigned to this match yet.</p>
                ) : (
                  <ul className="divide-y divide-white/10 text-xs">
                    {matchMembers.map((member) => (
                      <li key={member.id} className="py-2.5 flex items-center justify-between gap-3">
                        <div className="space-y-0.5">
                          <p className="font-semibold text-white">
                            {member.profile?.display_name ?? member.user_id}
                          </p>
                          <p className="text-[#94A3B8]">
                            {member.member_role} ·{' '}
                            {member.revoked_at
                              ? 'Revoked'
                              : member.is_approved
                              ? 'Approved'
                              : 'Pending Approval'}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          {!member.is_approved && !member.revoked_at && (
                            <Button
                              size="sm"
                              variant="primary"
                              onClick={async () => {
                                try {
                                  await approveMatchMember(inviteMatchId, member.user_id, true);
                                  await loadInviteContext(inviteMatchId);
                                  setInviteStatusMsg('Match scorer approved.');
                                } catch (err) {
                                  setInviteStatusMsg(
                                    err instanceof Error ? err.message : 'Unable to approve scorer.'
                                  );
                                }
                              }}
                            >
                              Approve
                            </Button>
                          )}
                          {!member.revoked_at && (
                            <Button
                              size="sm"
                              variant="danger"
                              onClick={async () => {
                                try {
                                  await adminRevokeMatchMember(inviteMatchId, member.user_id);
                                  await loadInviteContext(inviteMatchId);
                                  setInviteStatusMsg('Match scorer permission revoked.');
                                } catch (err) {
                                  setInviteStatusMsg(
                                    err instanceof Error ? err.message : 'Unable to revoke scorer.'
                                  );
                                }
                              }}
                            >
                              Revoke
                            </Button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>
          )}
        </div>
      )}

      {activeTab === 'users' && isPlatformAdmin && (
        <Card className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-base sm:text-lg font-semibold text-white">
              Platform Administration · User Accounts
            </h2>
            {roleStatusMsg && (
              <span className="text-xs text-[#4ADE80]">{roleStatusMsg}</span>
            )}
          </div>
          {!isConfigured ? (
            <p className="text-sm text-[#94A3B8]">
              Connect Supabase environment variables to view and manage user accounts via PostgreSQL RLS.
            </p>
          ) : profilesLoading ? (
            <p className="text-sm text-[#94A3B8]">Loading user profiles...</p>
          ) : profiles.length === 0 ? (
            <p className="text-sm text-[#94A3B8]">No user profiles found yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="text-[11px] text-[#94A3B8] border-b border-white/10">
                  <tr>
                    <th className="py-2.5 pr-4 font-medium">User</th>
                    <th className="py-2.5 px-3 font-medium">Role</th>
                    <th className="py-2.5 pl-3 font-medium">Approval</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {profiles.map((p) => (
                    <tr key={p.id}>
                      <td className="py-3 pr-4">
                        <p className="font-medium text-white">{p.display_name}</p>
                        <p className="font-mono text-[11px] text-[#64748B]">{p.id}</p>
                      </td>
                      <td className="py-3 px-3">
                        <select
                          aria-label={`Role for ${p.display_name}`}
                          value={p.role}
                          onChange={(e) =>
                            handleRoleChange(p.id, e.target.value as UserRole, p.is_approved)
                          }
                          className="min-h-[40px] rounded-lg bg-[#0B1324] border border-white/15 px-2.5 text-xs text-white"
                        >
                          <option value="viewer">viewer</option>
                          <option value="assistant_scorer">assistant_scorer</option>
                          <option value="scorer">scorer</option>
                          <option value="admin">admin</option>
                          <option value="owner">owner</option>
                        </select>
                      </td>
                      <td className="py-3 pl-3">
                        <Button
                          size="sm"
                          variant={p.is_approved ? 'secondary' : 'primary'}
                          onClick={() => handleRoleChange(p.id, p.role, !p.is_approved)}
                        >
                          {p.is_approved ? 'Approved' : 'Approve'}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {activeTab === 'streaming' && (
        <BroadcastStudioPanel
          isConfigured={isConfigured}
          userId={user?.id}
          ownedMatches={dbMatches}
          selectedMatchId={streamMatchId}
          onSelectMatchId={setStreamMatchId}
          onGoToMatchSetup={() => setActiveTab('match-setup')}
        />
      )}

      {activeTab === 'overlay' && (() => {
        const targetMatchId =
          isConfigured && overlayMatchId ? overlayMatchId : SAMPLE_MATCHES[0].id;
        let validatedSponsorLogo: string | null = null;
        try {
          validatedSponsorLogo = sanitizeOptionalHttpUrl(overlaySponsorLogoUrl);
        } catch {
          validatedSponsorLogo = null;
        }
        const currentOverlayConfig: OverlayConfig = {
          layout: overlayLayout,
          fontScale: overlayFontScale,
          theme: overlayTheme,
          bg: overlayBg,
          screenMode: overlayScreenMode,
          showTicker: overlayShowTicker,
          tickerText: overlayTickerText,
          sponsorName: overlaySponsorName,
          sponsorLogoUrl: validatedSponsorLogo,
          promoBannerText: overlayPromoBannerText,
        };
        const origin =
          typeof window !== 'undefined' ? window.location.origin : 'https://localkhela.pages.dev';
        const generatedOverlayUrl = buildOverlayUrl(
          origin,
          targetMatchId,
          currentOverlayConfig
        );
        const relativeOverlayPath = generatedOverlayUrl.replace(origin, '');
        const previewData = mapSampleToOverlayData(SAMPLE_MATCHES[0]);

        return (
          <div className="space-y-6">
            <Card className="space-y-4">
              <div className="flex items-center gap-2 text-white">
                <Layers className="w-5 h-5 text-[#22C55E]" aria-hidden="true" />
                <h2 className="text-base sm:text-lg font-semibold">
                  Broadcast Overlay Configuration &amp; Browser-Source URL
                </h2>
              </div>
              <p className="text-xs sm:text-sm text-[#94A3B8] leading-relaxed">
                Configure themes, responsive lower-third/fullscreen layouts, intro/closing cards, live ticker, and sponsor branding for external mobile encoders, OBS, or vMix.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
                <div>
                  <label htmlFor="overlay-match" className="block text-xs text-[#94A3B8] mb-1">
                    Target Match
                  </label>
                  {isConfigured && dbMatches.length > 0 ? (
                    <select
                      id="overlay-match"
                      value={overlayMatchId}
                      onChange={(e) => setOverlayMatchId(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl bg-[#0B1324] border border-white/15 px-3 text-xs text-white"
                    >
                      {dbMatches.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.title}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="min-h-[44px] rounded-xl bg-[#0B1324] border border-white/10 px-3 flex items-center text-xs text-[#CBD5E1]">
                      Sample ({SAMPLE_MATCHES[0].teamA.shortName} vs {SAMPLE_MATCHES[0].teamB.shortName})
                    </div>
                  )}
                </div>

                <div>
                  <label htmlFor="overlay-layout" className="block text-xs text-[#94A3B8] mb-1">
                    Layout Mode
                  </label>
                  <select
                    id="overlay-layout"
                    value={overlayLayout}
                    onChange={(e) => setOverlayLayout(e.target.value as OverlayLayout)}
                    className="w-full min-h-[44px] rounded-xl bg-[#0B1324] border border-white/15 px-3 text-xs text-white"
                  >
                    <option value="compact">Compact (Single Bar)</option>
                    <option value="standard">Standard (Lower Third)</option>
                    <option value="expanded">Expanded (Header + Ticker)</option>
                    <option value="fullscreen">Fullscreen Score Card</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="overlay-screen-mode" className="block text-xs text-[#94A3B8] mb-1">
                    Screen Mode
                  </label>
                  <select
                    id="overlay-screen-mode"
                    value={overlayScreenMode}
                    onChange={(e) => setOverlayScreenMode(e.target.value as OverlayScreenMode)}
                    className="w-full min-h-[44px] rounded-xl bg-[#0B1324] border border-white/15 px-3 text-xs text-white"
                  >
                    <option value="live">Live Scoreboard</option>
                    <option value="intro">Match Intro Card</option>
                    <option value="closing">Closing / Result Card</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="overlay-font" className="block text-xs text-[#94A3B8] mb-1">
                    Font Scale
                  </label>
                  <select
                    id="overlay-font"
                    value={overlayFontScale}
                    onChange={(e) => setOverlayFontScale(e.target.value as OverlayFontScale)}
                    className="w-full min-h-[44px] rounded-xl bg-[#0B1324] border border-white/15 px-3 text-xs text-white"
                  >
                    <option value="sm">Small (sm)</option>
                    <option value="md">Medium (md)</option>
                    <option value="lg">Large (lg)</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="overlay-theme" className="block text-xs text-[#94A3B8] mb-1">
                    Overlay Theme
                  </label>
                  <select
                    id="overlay-theme"
                    value={overlayTheme}
                    onChange={(e) => setOverlayTheme(e.target.value as OverlayTheme)}
                    className="w-full min-h-[44px] rounded-xl bg-[#0B1324] border border-white/15 px-3 text-xs text-white"
                  >
                    <option value="dark">Broadcast Dark</option>
                    <option value="contrast">High Contrast</option>
                    <option value="emerald">Emerald Pitch</option>
                    <option value="gold">Championship Gold</option>
                    <option value="light">Daylight White</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="overlay-bg" className="block text-xs text-[#94A3B8] mb-1">
                    Canvas Background
                  </label>
                  <select
                    id="overlay-bg"
                    value={overlayBg}
                    onChange={(e) => setOverlayBg(e.target.value as OverlayBg)}
                    className="w-full min-h-[44px] rounded-xl bg-[#0B1324] border border-white/15 px-3 text-xs text-white"
                  >
                    <option value="transparent">Transparent Alpha</option>
                    <option value="chroma">Chroma Green (#00B140)</option>
                  </select>
                </div>
              </div>

              {/* Ticker & Sponsor Branding */}
              <div className="rounded-xl bg-[#0B1324] border border-white/10 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-white">
                    Broadcast Ticker &amp; Sponsor Branding (Optional)
                  </p>
                  <label className="inline-flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={overlayShowTicker}
                      onChange={(e) => setOverlayShowTicker(e.target.checked)}
                      className="w-4 h-4 accent-[#15803D]"
                    />
                    <span>Show Score Ticker</span>
                  </label>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <Input
                    id="overlay-ticker-text"
                    label="Custom Score Ticker Text"
                    type="text"
                    maxLength={160}
                    value={overlayTickerText}
                    onChange={(e) => setOverlayTickerText(e.target.value)}
                    placeholder="e.g. Finals Day · Cumilla Stadium"
                  />
                  <Input
                    id="overlay-sponsor-name"
                    label="Sponsor Name"
                    type="text"
                    maxLength={60}
                    value={overlaySponsorName}
                    onChange={(e) => setOverlaySponsorName(e.target.value)}
                    placeholder="e.g. Padma Sports"
                  />
                  <Input
                    id="overlay-sponsor-logo"
                    label="Sponsor Logo URL (https://)"
                    type="url"
                    maxLength={300}
                    value={overlaySponsorLogoUrl}
                    onChange={(e) => setOverlaySponsorLogoUrl(e.target.value)}
                    placeholder="https://example.com/logo.png"
                  />
                  <Input
                    id="overlay-promo-text"
                    label="Promo Banner Text"
                    type="text"
                    maxLength={120}
                    value={overlayPromoBannerText}
                    onChange={(e) => setOverlayPromoBannerText(e.target.value)}
                    placeholder="e.g. Follow LocalKhela for full scorecard"
                  />
                </div>
              </div>

              {/* Live Overlay Preview Canvas */}
              <div className="space-y-2">
                <p className="text-xs font-medium text-[#CBD5E1]">
                  Live Graphic Preview ({overlayScreenMode} · {overlayLayout} · {overlayTheme} · {overlayBg})
                </p>
                <div
                  className={`rounded-xl border border-white/15 p-4 sm:p-6 flex items-end justify-center min-h-[160px] ${
                    overlayBg === 'chroma'
                      ? 'bg-[#00B140]'
                      : 'bg-gradient-to-br from-[#0B1324] via-[#132240] to-[#0B1324]'
                  }`}
                >
                  <BroadcastScoreOverlay data={previewData} config={currentOverlayConfig} />
                </div>
              </div>

              {/* Copyable Overlay URL */}
              <div className="rounded-xl bg-[#0B1324] border border-[#22C55E]/40 p-3 space-y-2">
                <p className="text-[11px] font-medium text-[#94A3B8]">
                  Public Browser-Source URL (Read-only, zero stream keys or admin actions)
                </p>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <span className="font-mono text-xs text-white break-all">
                    {generatedOverlayUrl}
                  </span>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={async () => {
                        if (!navigator.clipboard) return;
                        await navigator.clipboard.writeText(generatedOverlayUrl);
                        setCopiedOverlayUrl(true);
                        setTimeout(() => setCopiedOverlayUrl(false), 2000);
                      }}
                    >
                      {copiedOverlayUrl ? (
                        <>
                          <Check className="w-4 h-4" aria-hidden="true" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-4 h-4" aria-hidden="true" />
                          <span>Copy URL</span>
                        </>
                      )}
                    </Button>
                    <Link
                      to={relativeOverlayPath}
                      className="inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded-xl bg-[#15803D] text-white text-xs font-semibold hover:bg-[#166534]"
                    >
                      <ExternalLink className="w-4 h-4" aria-hidden="true" />
                      <span>Open Route</span>
                    </Link>
                  </div>
                </div>
              </div>

              {overlayErrorMsg && (
                <p role="alert" className="text-xs text-[#FCA5A5] bg-[#7F1D1D]/40 border border-[#EF4444]/40 rounded-xl p-3">
                  {overlayErrorMsg}
                </p>
              )}
              {overlaySaveMsg && (
                <p role="status" className="text-xs text-[#86EFAC] bg-[#14532D]/40 border border-[#22C55E]/40 rounded-xl p-3">
                  {overlaySaveMsg}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-3">
                <Button
                  type="button"
                  variant="primary"
                  disabled={!isConfigured || !overlayMatchId || overlaySaving}
                  onClick={async () => {
                    if (!isConfigured || !overlayMatchId) return;
                    setOverlaySaveMsg(null);
                    setOverlayErrorMsg(null);
                    setOverlaySaving(true);
                    try {
                      if (overlaySponsorLogoUrl.trim()) {
                        sanitizeOptionalHttpUrl(overlaySponsorLogoUrl);
                      }
                      await saveMatchOverlayConfig(
                        overlayMatchId,
                        currentOverlayConfig,
                        user?.id
                      );
                      setOverlaySaveMsg('Overlay configuration saved and synced via Realtime.');
                    } catch (err) {
                      setOverlayErrorMsg(
                        err instanceof Error ? err.message : 'Unable to save overlay config.'
                      );
                    } finally {
                      setOverlaySaving(false);
                    }
                  }}
                >
                  {overlaySaving ? 'Saving Overlay...' : 'Save Overlay Config'}
                </Button>
                {!isConfigured && (
                  <span className="text-xs text-[#94A3B8]">
                    Connect Supabase to persist default overlay settings per match; query-string overrides always work immediately.
                  </span>
                )}
              </div>
            </Card>

            {/* External Encoder Compatibility & Manual Fallback Guide */}
            <Card className="space-y-3">
              <h3 className="text-sm font-semibold text-white">
                External Android Encoder Compatibility &amp; Fallback Modes
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-[#CBD5E1]">
                <div className="rounded-xl bg-[#0B1324] border border-white/10 p-4 space-y-1.5">
                  <p className="font-semibold text-[#4ADE80]">
                    1. Encoders Supporting Web / Browser-Source Overlays
                  </p>
                  <p className="text-[#94A3B8] leading-relaxed">
                    Add the copied <span className="font-mono text-white">/overlay/:matchId</span> URL as a Web Widget / Browser Source layer in compatible Android encoders (for example, Prism Live Studio, Larix Broadcaster web overlay, or Streamlabs mobile web source). Use <span className="font-mono text-white">?bg=transparent</span> for alpha compositing or <span className="font-mono text-white">?bg=chroma</span> if your encoder requires green-screen keying.
                  </p>
                </div>
                <div className="rounded-xl bg-[#0B1324] border border-white/10 p-4 space-y-1.5">
                  <p className="font-semibold text-[#FDE68A]">
                    2. Encoders Without Live Web-Overlay Support (Fallback)
                  </p>
                  <p className="text-[#94A3B8] leading-relaxed">
                    If your Android encoder cannot render live web overlays alongside RTMPS video, use your encoder app&apos;s built-in text/image widget for periodic score updates, and keep LocalKhela&apos;s Website Player Overlay enabled so viewers watching on LocalKhela always see live ball-by-ball score graphics.
                  </p>
                </div>
              </div>
            </Card>
          </div>
        );
      })()}

      {activeTab === 'deploy-qa' && (() => {
        const origin = typeof window !== 'undefined' ? window.location.origin : '';
        const envCheck = verifyProductionEnvChecklist({
          supabaseUrl: import.meta.env.VITE_SUPABASE_URL ?? '',
          supabaseAnonKey: import.meta.env.VITE_SUPABASE_ANON_KEY ?? '',
          origin,
        });
        const quotaReport = evaluateQuotaRisk({
          concurrentViewers: estViewers,
          activeLiveMatches: estActiveMatches,
          estimatedDbMb: estDbMb,
        });

        return (
          <div className="space-y-6">
            {/* Environment & Security Check */}
            <Card className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-white">
                  <ShieldCheck className="w-5 h-5 text-[#22C55E]" aria-hidden="true" />
                  <h2 className="text-base sm:text-lg font-semibold">
                    Production Environment &amp; Security Readiness
                  </h2>
                </div>
                <span
                  className={`text-xs font-semibold ${
                    envCheck.readyForProduction ? 'text-[#4ADE80]' : 'text-[#FDE68A]'
                  }`}
                >
                  {envCheck.readyForProduction ? 'Ready' : 'Setup Needed'}
                </span>
              </div>

              <ul className="space-y-2">
                {envCheck.checks.map((chk) => (
                  <li
                    key={chk.id}
                    className="rounded-xl bg-[#0B1324] border border-white/10 p-3 flex items-start justify-between gap-3 text-xs"
                  >
                    <div className="space-y-0.5">
                      <p className="font-semibold text-white">{chk.label}</p>
                      <p className="text-[#94A3B8]">{chk.detail}</p>
                    </div>
                    <span
                      className={`font-mono font-bold shrink-0 ${
                        chk.passed ? 'text-[#22C55E]' : 'text-[#F59E0B]'
                      }`}
                    >
                      {chk.passed ? 'PASS' : 'WARN'}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>

            {/* Free-Tier Quota Guardrails Estimator */}
            <Card className="space-y-4">
              <div className="flex items-center gap-2 text-white">
                <Gauge className="w-5 h-5 text-[#22C55E]" aria-hidden="true" />
                <h2 className="text-base sm:text-lg font-semibold">
                  Free-Tier Quota Guardrails ({FREE_TIER_LIMITS.supabaseRealtimeConcurrent} Realtime Conn /{' '}
                  {FREE_TIER_LIMITS.supabaseDbMb} MB DB)
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Input
                  id="est-viewers"
                  label="Concurrent Viewer Tabs"
                  type="number"
                  min={0}
                  max={5000}
                  value={estViewers}
                  onChange={(e) => setEstViewers(Math.max(0, Number(e.target.value)))}
                />
                <Input
                  id="est-matches"
                  label="Simultaneous Live Matches"
                  type="number"
                  min={0}
                  max={50}
                  value={estActiveMatches}
                  onChange={(e) => setEstActiveMatches(Math.max(0, Number(e.target.value)))}
                />
                <Input
                  id="est-db-mb"
                  label="Estimated DB Size (MB)"
                  type="number"
                  min={0}
                  max={2000}
                  value={estDbMb}
                  onChange={(e) => setEstDbMb(Math.max(0, Number(e.target.value)))}
                />
              </div>

              <div className="rounded-xl bg-[#0B1324] border border-white/10 p-4 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-white">
                    Estimated Realtime Load: {quotaReport.realtimeConnectionsNeeded} /{' '}
                    {FREE_TIER_LIMITS.supabaseRealtimeConcurrent} ({quotaReport.realtimeUtilizationPct}%)
                  </span>
                  <span
                    className={`font-mono font-bold ${
                      quotaReport.status === 'critical'
                        ? 'text-[#F87171]'
                        : quotaReport.status === 'warning'
                        ? 'text-[#FDE68A]'
                        : 'text-[#4ADE80]'
                    }`}
                  >
                    {quotaReport.status.toUpperCase()}
                  </span>
                </div>

                {quotaReport.warnings.map((w) => (
                  <p key={w} className="flex items-start gap-2 text-[#FDE68A]">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{w}</span>
                  </p>
                ))}

                <ul className="list-disc pl-4 text-[#94A3B8] space-y-1 pt-1">
                  {quotaReport.recommendations.map((rec) => (
                    <li key={rec}>{rec}</li>
                  ))}
                </ul>
              </div>
            </Card>

            {/* Phone-Only Deployment Steps */}
            <Card className="space-y-4">
              <h2 className="text-base sm:text-lg font-semibold text-white">
                Android-Only Zero-Budget Deployment Guide
              </h2>
              <div className="space-y-3">
                {PHONE_ONLY_DEPLOYMENT_STEPS.map((st) => (
                  <div
                    key={st.step}
                    className="rounded-xl bg-[#0B1324] border border-white/10 p-4 space-y-1.5 text-xs"
                  >
                    <p className="font-semibold text-white">
                      Step {st.step}: {st.title}
                    </p>
                    <p className="font-mono text-[11px] text-[#4ADE80]">{st.toolOnAndroid}</p>
                    <ul className="list-disc pl-4 text-[#CBD5E1] space-y-1 pt-1">
                      {st.instructions.map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        );
      })()}
    </div>
  );
};
