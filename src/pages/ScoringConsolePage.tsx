import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CloudOff,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../i18n/LanguageContext';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { mergeDeliveryIdempotently, useMatchRealtime } from '../hooks/useMatchRealtime';
import {
  BOWLER_CREDITED_WICKETS,
  buildNextDelivery,
  calculateInningsTotal,
  canBowlerBowlOver,
  formatDeliveryToken,
  generateIdempotencyKey,
  type Delivery,
  type ExtraType,
  type WicketType,
} from '../lib/scoring';
import {
  enqueuePendingDelivery,
  loadPendingQueue,
  reconcilePendingQueue,
  type QueuedDeliveryItem,
} from '../lib/offlineScoringQueue';
import {
  commitDeliveryRpc,
  fetchDeliveriesForInnings,
  fetchInningsForMatch,
  fetchMatchPlayers,
  voidDeliveryRpc,
  type InningsDbRow,
} from '../services/scoringService';
import { fetchMyAssignedMatches, fetchPublicMatches } from '../services/api';
import type { MatchRow, PlayerRow } from '../types/database';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';

interface LocalPlayer {
  id: string;
  name: string;
  teamId: string;
}

const LOCAL_TEAM_BATTING: LocalPlayer[] = [
  { id: 'bat-1', name: 'Tanvir Hasan', teamId: 'team-gomti' },
  { id: 'bat-2', name: 'Rashedul Islam', teamId: 'team-gomti' },
  { id: 'bat-3', name: 'Mahmudul Karim', teamId: 'team-gomti' },
  { id: 'bat-4', name: 'Nayeem Chowdhury', teamId: 'team-gomti' },
  { id: 'bat-5', name: 'Imran Hossain', teamId: 'team-gomti' },
  { id: 'bat-6', name: 'Sakibul Alam', teamId: 'team-gomti' },
];

const LOCAL_TEAM_BOWLING: LocalPlayer[] = [
  { id: 'bowl-1', name: 'Arifur Rahman', teamId: 'team-meghna' },
  { id: 'bowl-2', name: 'Farhan Ahmed', teamId: 'team-meghna' },
  { id: 'bowl-3', name: 'Sajib Mia', teamId: 'team-meghna' },
  { id: 'bowl-4', name: 'Rubel Mia', teamId: 'team-meghna' },
];

const LOCAL_INNINGS_ID = 'local-sample-innings-2';
const LOCAL_MATCH_ID = 'local-sample-match-1';

const WICKET_OPTIONS: { value: WicketType; label: string }[] = [
  { value: 'bowled', label: 'Bowled' },
  { value: 'caught', label: 'Caught' },
  { value: 'lbw', label: 'LBW' },
  { value: 'stumped', label: 'Stumped' },
  { value: 'hit_wicket', label: 'Hit Wicket' },
  { value: 'run_out', label: 'Run Out' },
  { value: 'retired_hurt', label: 'Retired Hurt' },
  { value: 'retired_out', label: 'Retired Out' },
];

export const ScoringConsolePage: React.FC = () => {
  const { t } = useLanguage();
  const { isConfigured, user, role } = useAuth();
  const isOnline = useOnlineStatus();

  // Remote Supabase match state (when configured)
  const [matches, setMatches] = useState<MatchRow[]>([]);
  const [selectedMatchId, setSelectedMatchId] = useState<string>('');
  const [activeInnings, setActiveInnings] = useState<InningsDbRow | null>(null);
  const [players, setPlayers] = useState<PlayerRow[]>([]);
  const [serverDeliveries, setServerDeliveries] = useState<Delivery[]>([]);
  const [pendingQueue, setPendingQueue] = useState<QueuedDeliveryItem[]>([]);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);

  // Local engine fallback state (used when Supabase is not configured)
  const [localDeliveries, setLocalDeliveries] = useState<Delivery[]>([]);
  const [localOversLimit] = useState<number>(10);
  const [localTarget] = useState<number>(119);

  // Active batter & bowler selections
  const [strikerId, setStrikerId] = useState<string>('bat-1');
  const [nonStrikerId, setNonStrikerId] = useState<string>('bat-2');
  const [bowlerId, setBowlerId] = useState<string>('bowl-1');

  // Extra & Wicket modal controls
  const [overthrowBonus, setOverthrowBonus] = useState<number>(0);
  const [extraPanel, setExtraPanel] = useState<ExtraType | null>(null);
  const [extraRunsInput, setExtraRunsInput] = useState<number>(1);
  const [wicketModalOpen, setWicketModalOpen] = useState(false);
  const [wicketType, setWicketType] = useState<WicketType>('caught');
  const [dismissedSide, setDismissedSide] = useState<'striker' | 'non_striker'>('striker');
  const [nextBatterId, setNextBatterId] = useState<string>('bat-3');
  const [validationError, setValidationError] = useState<string | null>(null);

  const isRemoteMode = isConfigured && Boolean(user) && Boolean(activeInnings);

  // Load assigned / public matches when Supabase is configured
  useEffect(() => {
    if (!isConfigured || !user) return;
    let active = true;

    async function loadMatches() {
      try {
        const [allMatches, myAssignments] = await Promise.all([
          fetchPublicMatches(),
          role === 'owner' || role === 'admin'
            ? Promise.resolve([])
            : fetchMyAssignedMatches(user!.id),
        ]);

        if (!active) return;

        const allowedIds = new Set(myAssignments.map((a) => a.match_id));
        const filtered =
          role === 'owner' || role === 'admin'
            ? allMatches
            : allMatches.filter((m) => allowedIds.has(m.id));

        setMatches(filtered);
        if (filtered.length > 0 && !selectedMatchId) {
          setSelectedMatchId(filtered[0].id);
        }
      } catch (err) {
        if (active) {
          setSyncError(err instanceof Error ? err.message : 'Unable to load matches.');
        }
      }
    }

    loadMatches();
    return () => {
      active = false;
    };
  }, [isConfigured, user, role, selectedMatchId]);

  const reloadRemoteInnings = useCallback(async (match: MatchRow) => {
    try {
      const [inningsList, matchPlayers] = await Promise.all([
        fetchInningsForMatch(match.id),
        fetchMatchPlayers(match.team_a_id, match.team_b_id),
      ]);
      setPlayers(matchPlayers);

      const currentInnings =
        inningsList.find((i) => !i.is_completed) ?? inningsList[inningsList.length - 1] ?? null;
      setActiveInnings(currentInnings);

      if (currentInnings) {
        const deliveries = await fetchDeliveriesForInnings(currentInnings.id);
        setServerDeliveries(deliveries);
        setPendingQueue(loadPendingQueue(currentInnings.id));

        const battingRoster = matchPlayers.filter(
          (p) => p.team_id === currentInnings.batting_team_id
        );
        const bowlingRoster = matchPlayers.filter(
          (p) => p.team_id === currentInnings.bowling_team_id
        );
        const computed = calculateInningsTotal(deliveries, {
          oversLimit: match.overs_limit,
          playersPerSide: match.players_per_side,
          target: currentInnings.target_runs ?? undefined,
        });

        setStrikerId(computed.activeStrikerId ?? battingRoster[0]?.id ?? '');
        setNonStrikerId(computed.activeNonStrikerId ?? battingRoster[1]?.id ?? '');
        setBowlerId(computed.activeBowlerId ?? bowlingRoster[0]?.id ?? '');
      }
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Failed to load innings state.');
    }
  }, []);

  const selectedMatch = useMemo(
    () => matches.find((m) => m.id === selectedMatchId) ?? null,
    [matches, selectedMatchId]
  );

  useEffect(() => {
    if (selectedMatch) {
      reloadRemoteInnings(selectedMatch);
    }
  }, [selectedMatch, reloadRemoteInnings]);

  const { connectionState: realtimeState } = useMatchRealtime({
    matchId: isRemoteMode ? selectedMatch?.id : null,
    enabled: isRemoteMode,
    onDeliveryChange: (incoming) => {
      if (activeInnings && incoming.inningsId === activeInnings.id) {
        setServerDeliveries((prev) => mergeDeliveryIdempotently(prev, incoming));
      }
    },
    onInningsChange: () => {
      if (selectedMatch) {
        reloadRemoteInnings(selectedMatch);
      }
    },
    onResyncRequired: () => {
      if (selectedMatch) {
        reloadRemoteInnings(selectedMatch);
      }
    },
  });

  // Combined authoritative + pending queue deliveries for real-time engine computation
  const combinedDeliveries = useMemo(() => {
    if (!isRemoteMode) return localDeliveries;
    return [...serverDeliveries, ...pendingQueue.map((q) => q.delivery)];
  }, [isRemoteMode, localDeliveries, serverDeliveries, pendingQueue]);

  const inningsOptions = useMemo(() => {
    if (isRemoteMode && selectedMatch && activeInnings) {
      return {
        oversLimit: selectedMatch.overs_limit,
        playersPerSide: selectedMatch.players_per_side,
        target: activeInnings.target_runs ?? undefined,
      };
    }
    return {
      oversLimit: localOversLimit,
      playersPerSide: 11,
      target: localTarget,
    };
  }, [isRemoteMode, selectedMatch, activeInnings, localOversLimit, localTarget]);

  const totals = useMemo(
    () => calculateInningsTotal(combinedDeliveries, inningsOptions),
    [combinedDeliveries, inningsOptions]
  );

  const battingPlayers: LocalPlayer[] = useMemo(() => {
    if (isRemoteMode && activeInnings) {
      return players
        .filter((p) => p.team_id === activeInnings.batting_team_id)
        .map((p) => ({ id: p.id, name: p.full_name, teamId: p.team_id ?? '' }));
    }
    return LOCAL_TEAM_BATTING;
  }, [isRemoteMode, activeInnings, players]);

  const bowlingPlayers: LocalPlayer[] = useMemo(() => {
    if (isRemoteMode && activeInnings) {
      return players
        .filter((p) => p.team_id === activeInnings.bowling_team_id)
        .map((p) => ({ id: p.id, name: p.full_name, teamId: p.team_id ?? '' }));
    }
    return LOCAL_TEAM_BOWLING;
  }, [isRemoteMode, activeInnings, players]);

  const syncQueueNow = useCallback(async () => {
    if (!isRemoteMode || !activeInnings || !isOnline || isSyncing) return;
    const queue = loadPendingQueue(activeInnings.id);
    if (queue.length === 0) return;

    setIsSyncing(true);
    setSyncError(null);
    try {
      const freshDeliveries = await fetchDeliveriesForInnings(activeInnings.id);
      const res = await reconcilePendingQueue({
        inningsId: activeInnings.id,
        initialVersion: activeInnings.version,
        confirmedDeliveries: freshDeliveries,
        commitFn: commitDeliveryRpc,
      });

      setPendingQueue(res.remainingQueue);
      if (res.conflictOrError) {
        setSyncError(res.conflictOrError);
      }
      if (selectedMatch) {
        await reloadRemoteInnings(selectedMatch);
      }
    } finally {
      setIsSyncing(false);
    }
  }, [isRemoteMode, activeInnings, isOnline, isSyncing, selectedMatch, reloadRemoteInnings]);

  // Automatically attempt queue reconciliation when connectivity returns
  useEffect(() => {
    if (isOnline && isRemoteMode && pendingQueue.length > 0) {
      syncQueueNow();
    }
  }, [isOnline, isRemoteMode, pendingQueue.length, syncQueueNow]);

  const findPlayerName = (id: string | null) => {
    if (!id) return '—';
    return (
      battingPlayers.find((p) => p.id === id)?.name ??
      bowlingPlayers.find((p) => p.id === id)?.name ??
      id
    );
  };

  const commitScoringEvent = async (params: {
    batRuns: number;
    extras: number;
    extraType: ExtraType;
    wicketType: WicketType;
    dismissedPlayerId: string | null;
    replacementBatterId?: string;
  }) => {
    setValidationError(null);
    setSyncError(null);

    if (totals.isCompleted) {
      setValidationError(`Innings already completed (${totals.completionReason}).`);
      return;
    }

    if (!strikerId || !nonStrikerId || !bowlerId || strikerId === nonStrikerId) {
      setValidationError('Select distinct striker, non-striker, and bowler first.');
      return;
    }

    let nextDelivery: Delivery;
    try {
      nextDelivery = buildNextDelivery({
        existingDeliveries: combinedDeliveries,
        matchId: isRemoteMode && selectedMatch ? selectedMatch.id : LOCAL_MATCH_ID,
        inningsId: isRemoteMode && activeInnings ? activeInnings.id : LOCAL_INNINGS_ID,
        strikerId,
        nonStrikerId,
        bowlerId,
        batRuns: params.batRuns,
        extras: params.extras,
        extraType: params.extraType,
        wicketType: params.wicketType,
        dismissedPlayerId: params.dismissedPlayerId,
        scorerId: user?.id ?? 'local-preview-scorer',
        idempotencyKey: generateIdempotencyKey('lk'),
      });
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : 'Invalid cricket scoring action.');
      return;
    }

    // Recompute strike & replacement batter after committing
    const applyNextBatters = (updatedList: Delivery[]) => {
      const nextTotals = calculateInningsTotal(updatedList, inningsOptions);
      let nextS = nextTotals.activeStrikerId ?? strikerId;
      let nextNS = nextTotals.activeNonStrikerId ?? nonStrikerId;

      if (params.wicketType !== 'none' && params.dismissedPlayerId && params.replacementBatterId) {
        if (nextS === params.dismissedPlayerId) nextS = params.replacementBatterId;
        if (nextNS === params.dismissedPlayerId) nextNS = params.replacementBatterId;
      }

      setStrikerId(nextS);
      setNonStrikerId(nextNS);
      setOverthrowBonus(0);
      setExtraPanel(null);
      setWicketModalOpen(false);
    };

    if (!isRemoteMode) {
      const updated = [...localDeliveries, nextDelivery];
      setLocalDeliveries(updated);
      applyNextBatters(updated);
      return;
    }

    // Remote Supabase mode with offline queue fallback & version-conflict protection
    if (!isOnline || pendingQueue.length > 0) {
      const queued = enqueuePendingDelivery(activeInnings!.id, nextDelivery);
      setPendingQueue(queued);
      applyNextBatters([...serverDeliveries, ...queued.map((q) => q.delivery)]);
      return;
    }

    try {
      const result = await commitDeliveryRpc(nextDelivery, activeInnings!.version);
      const nextServer = [...serverDeliveries, result.delivery];
      setServerDeliveries(nextServer);
      if (typeof result.newVersion === 'number') {
        setActiveInnings((prev) => (prev ? { ...prev, version: result.newVersion! } : prev));
      }
      applyNextBatters(nextServer);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Server commit failed';
      if (msg.includes('VERSION_CONFLICT') && selectedMatch) {
        setSyncError('Another scorer updated this innings. Resynchronized from server — retry your ball.');
        await reloadRemoteInnings(selectedMatch);
      } else {
        // Queue locally so delivery is never lost on intermittent mobile data
        const queued = enqueuePendingDelivery(activeInnings!.id, nextDelivery, msg);
        setPendingQueue(queued);
        setSyncError(`Queued locally (${msg}). Tap Sync Pending when connection stabilizes.`);
        applyNextBatters([...serverDeliveries, ...queued.map((q) => q.delivery)]);
      }
    }
  };

  const handleUndoLast = async () => {
    setValidationError(null);
    setSyncError(null);
    const activeList = combinedDeliveries.filter((d) => !d.isVoided);
    const last = activeList[activeList.length - 1];
    if (!last) return;

    // If last delivery is still only in the local pending queue, drop it from queue
    if (isRemoteMode && pendingQueue.some((q) => q.delivery.idempotencyKey === last.idempotencyKey)) {
      const updatedQ = pendingQueue.filter(
        (q) => q.delivery.idempotencyKey !== last.idempotencyKey
      );
      setPendingQueue(updatedQ);
      return;
    }

    if (!isRemoteMode) {
      setLocalDeliveries((prev) =>
        prev.map((d) =>
          d.idempotencyKey === last.idempotencyKey ? { ...d, isVoided: true } : d
        )
      );
      return;
    }

    if (!last.id || !activeInnings) return;
    try {
      await voidDeliveryRpc(last.id, activeInnings.version, 'Scorer undo last delivery');
      if (selectedMatch) {
        await reloadRemoteInnings(selectedMatch);
      }
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Unable to undo delivery.');
    }
  };

  const currentOverSummary = totals.overs.find((o) => o.overIndex === totals.oversCompleted);
  const needsBowlerChange =
    totals.legalBalls > 0 &&
    totals.ballsInCurrentOver === 0 &&
    !totals.isCompleted &&
    !canBowlerBowlOver(combinedDeliveries, bowlerId, totals.oversCompleted);

  const availableReplacementBatters = battingPlayers.filter(
    (p) =>
      p.id !== strikerId &&
      p.id !== nonStrikerId &&
      !totals.batters[p.id]?.isOut
  );

  const strikerStats = totals.batters[strikerId];
  const nonStrikerStats = totals.batters[nonStrikerId];
  const bowlerStats = totals.bowlers[bowlerId];

  return (
    <div className="space-y-5">
      {/* Header & Authoritative Sync State */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-white">
            {t.scorerConsoleTitle}
          </h1>
          <p className="text-xs sm:text-sm text-[#94A3B8]">
            {isRemoteMode && selectedMatch
              ? `${selectedMatch.title} · Innings ${activeInnings?.innings_number}`
              : 'Local Scoring Engine Mode (Phase 3 Domain Engine)'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          {isRemoteMode ? (
            pendingQueue.length > 0 ? (
              <div className="flex items-center gap-2 text-[#FBBF24]">
                <CloudOff className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Pending Offline Sync ({pendingQueue.length} queued)</span>
                {isOnline && (
                  <Button size="sm" variant="secondary" onClick={syncQueueNow} disabled={isSyncing}>
                    {isSyncing ? 'Syncing...' : 'Sync Pending'}
                  </Button>
                )}
              </div>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-[#22C55E] font-medium">
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                Confirmed on Server (v{activeInnings?.version}) · Realtime: {realtimeState}
              </span>
            )
          ) : (
            <span className="text-[#94A3B8]">
              Engine Ready · Connect Supabase for server persistence
            </span>
          )}
        </div>
      </div>

      {/* Assigned Match Selector when Supabase is configured */}
      {isConfigured && matches.length > 0 && (
        <Card className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-3">
          <label htmlFor="assigned-match-select" className="text-xs font-medium text-[#CBD5E1]">
            Assigned Match
          </label>
          <select
            id="assigned-match-select"
            value={selectedMatchId}
            onChange={(e) => setSelectedMatchId(e.target.value)}
            className="min-h-[44px] rounded-xl bg-[#0B1324] border border-white/15 px-3 text-sm text-white"
          >
            {matches.map((m) => (
              <option key={m.id} value={m.id}>
                {m.title} ({m.overs_limit} ov)
              </option>
            ))}
          </select>
        </Card>
      )}

      {totals.isFreeHitNext && (
        <div
          role="status"
          className="rounded-2xl bg-[#14532D]/50 border border-[#22C55E]/50 px-4 py-3 flex items-center gap-2.5 text-sm font-semibold text-[#86EFAC]"
        >
          <ShieldAlert className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span>FREE HIT ACTIVE — Bowler-credited dismissals are disabled for this delivery.</span>
        </div>
      )}

      {needsBowlerChange && (
        <div
          role="alert"
          className="rounded-2xl bg-[#78350F]/40 border border-[#F59E0B]/40 px-4 py-3 flex items-center gap-2.5 text-sm text-[#FDE68A]"
        >
          <UserCheck className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span>
            Over {totals.oversCompleted} complete. Select a different bowler for Over{' '}
            {totals.oversCompleted + 1}.
          </span>
        </div>
      )}

      {(validationError || syncError) && (
        <div
          role="alert"
          className="rounded-2xl bg-[#7F1D1D]/40 border border-[#EF4444]/40 px-4 py-3 flex items-start gap-2.5 text-xs sm:text-sm text-[#FCA5A5]"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{validationError ?? syncError}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Live Computed Totals & Active Players */}
        <div className="lg:col-span-5 space-y-4">
          <Card className="space-y-4">
            <div className="flex items-baseline justify-between gap-4">
              <div>
                <p className="text-xs text-[#94A3B8]">
                  {totals.isCompleted
                    ? `Innings Completed (${totals.completionReason.replace('_', ' ')})`
                    : 'Innings Score'}
                </p>
                <p className="text-lg font-bold text-white">
                  {isRemoteMode && selectedMatch
                    ? selectedMatch.title
                    : 'Gomti Strikers'}
                </p>
              </div>
              <div className="text-right font-mono tabular-nums">
                <p className="text-3xl sm:text-4xl font-bold text-white">
                  {totals.totalRuns}/{totals.wickets}
                </p>
                <p className="text-xs text-[#94A3B8]">
                  {totals.oversDisplay} / {inningsOptions.oversLimit}.0 {t.overs}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums text-[#CBD5E1] pt-2 border-t border-white/10">
              <span>CRR {totals.currentRunRate.toFixed(2)}</span>
              {totals.requiredRuns !== null && (
                <span>
                  Need {totals.requiredRuns} off {totals.remainingBalls}b (RRR{' '}
                  {totals.requiredRunRate?.toFixed(2)})
                </span>
              )}
              <span>Extras {totals.extras.total}</span>
            </div>

            {/* Striker & Non-Striker Selectors */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-white/10">
              <div className="rounded-xl bg-[#0B1324] border border-white/10 p-3 space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="striker-select" className="text-[11px] text-[#22C55E] font-semibold">
                    {t.striker} *
                  </label>
                  <span className="font-mono tabular-nums text-xs text-white">
                    {strikerStats?.runs ?? 0} ({strikerStats?.balls ?? 0})
                  </span>
                </div>
                <select
                  id="striker-select"
                  value={strikerId}
                  onChange={(e) => setStrikerId(e.target.value)}
                  className="w-full min-h-[40px] rounded-lg bg-[#111C33] border border-white/15 px-2 text-xs text-white"
                >
                  {battingPlayers.map((p) => (
                    <option key={p.id} value={p.id} disabled={p.id === nonStrikerId}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="rounded-xl bg-[#0B1324] border border-white/10 p-3 space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="nonstriker-select" className="text-[11px] text-[#94A3B8] font-semibold">
                    {t.nonStriker}
                  </label>
                  <span className="font-mono tabular-nums text-xs text-white">
                    {nonStrikerStats?.runs ?? 0} ({nonStrikerStats?.balls ?? 0})
                  </span>
                </div>
                <select
                  id="nonstriker-select"
                  value={nonStrikerId}
                  onChange={(e) => setNonStrikerId(e.target.value)}
                  className="w-full min-h-[40px] rounded-lg bg-[#111C33] border border-white/15 px-2 text-xs text-white"
                >
                  {battingPlayers.map((p) => (
                    <option key={p.id} value={p.id} disabled={p.id === strikerId}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Bowler Selector */}
            <div className="rounded-xl bg-[#0B1324] border border-white/10 p-3 space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="bowler-select" className="text-[11px] text-[#94A3B8] font-semibold">
                  {t.bowler}
                </label>
                <span className="font-mono tabular-nums text-xs text-[#CBD5E1]">
                  {bowlerStats
                    ? `${bowlerStats.oversDisplay}-${bowlerStats.maidens}-${bowlerStats.runsConceded}-${bowlerStats.wickets}`
                    : '0.0-0-0-0'}
                </span>
              </div>
              <select
                id="bowler-select"
                value={bowlerId}
                onChange={(e) => setBowlerId(e.target.value)}
                className="w-full min-h-[40px] rounded-lg bg-[#111C33] border border-white/15 px-2 text-xs text-white"
              >
                {bowlingPlayers.map((p) => {
                  const eligible = canBowlerBowlOver(
                    combinedDeliveries,
                    p.id,
                    totals.oversCompleted
                  );
                  return (
                    <option key={p.id} value={p.id} disabled={!eligible}>
                      {p.name} {!eligible ? '(Bowled previous over)' : ''}
                    </option>
                  );
                })}
              </select>
            </div>
          </Card>

          {/* Current Over Strip */}
          <Card className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">
                Over {totals.oversCompleted + 1}
              </h2>
              <span className="font-mono tabular-nums text-xs text-[#94A3B8]">
                {currentOverSummary?.runs ?? 0} runs
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {!currentOverSummary || currentOverSummary.deliveries.length === 0 ? (
                <p className="text-xs text-[#64748B]">Waiting for first ball of this over.</p>
              ) : (
                currentOverSummary.deliveries.map((d) => {
                  const token = formatDeliveryToken(d);
                  return (
                    <span
                      key={d.idempotencyKey}
                      className={`min-w-[40px] h-10 px-2 rounded-xl font-mono tabular-nums text-xs font-bold flex items-center justify-center border ${
                        d.wicketType !== 'none'
                          ? 'bg-[#991B1B] border-[#F87171] text-white'
                          : d.batRuns >= 4
                          ? 'bg-[#15803D] border-[#22C55E] text-white'
                          : !d.isLegalDelivery
                          ? 'bg-[#1E3259] border-[#60A5FA]/40 text-[#93C5FD]'
                          : 'bg-[#0B1324] border-white/10 text-white'
                      }`}
                    >
                      {token}
                    </span>
                  );
                })
              )}
            </div>
          </Card>
        </div>

        {/* Thumb-Zone Keypad & Controls */}
        <div className="lg:col-span-7 space-y-4">
          <Card className="space-y-5">
            {/* Bat Runs + Overthrows */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-semibold text-[#94A3B8] uppercase tracking-wider">
                  {t.runsHeading} {overthrowBonus > 0 ? `(+${overthrowBonus} Overthrow)` : ''}
                </h2>
                <div className="flex items-center gap-1">
                  {[0, 1, 2, 4].map((ot) => (
                    <button
                      key={ot}
                      type="button"
                      onClick={() => setOverthrowBonus(ot)}
                      className={`min-h-[32px] px-2 rounded-lg text-[11px] font-mono border ${
                        overthrowBonus === ot
                          ? 'bg-[#15803D] border-[#22C55E] text-white'
                          : 'bg-[#0B1324] border-white/10 text-[#94A3B8]'
                      }`}
                    >
                      {ot === 0 ? 'No OT' : `+${ot} OT`}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-4 sm:grid-cols-7 gap-2.5">
                {[0, 1, 2, 3, 4, 5, 6].map((run) => (
                  <Button
                    key={run}
                    variant={run === 4 || run === 6 ? 'primary' : 'score'}
                    size="touch"
                    disabled={totals.isCompleted}
                    onClick={() =>
                      commitScoringEvent({
                        batRuns: run + overthrowBonus,
                        extras: 0,
                        extraType: 'none',
                        wicketType: 'none',
                        dismissedPlayerId: null,
                      })
                    }
                  >
                    {run}
                  </Button>
                ))}
              </div>
            </div>

            {/* Extras & Wicket */}
            <div className="space-y-2.5">
              <h2 className="text-xs font-semibold text-[#94A3B8] uppercase tracking-wider">
                {t.extrasAndWicketHeading}
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
                {(
                  [
                    { id: 'wide', label: 'Wide', defaultRuns: 1 },
                    { id: 'no_ball', label: 'No-Ball', defaultRuns: 1 },
                    { id: 'bye', label: 'Bye', defaultRuns: 1 },
                    { id: 'leg_bye', label: 'Leg Bye', defaultRuns: 1 },
                    { id: 'penalty', label: 'Penalty', defaultRuns: 5 },
                  ] as const
                ).map((item) => (
                  <Button
                    key={item.id}
                    variant={extraPanel === item.id ? 'primary' : 'secondary'}
                    size="touch"
                    disabled={totals.isCompleted}
                    onClick={() => {
                      setExtraPanel(extraPanel === item.id ? null : item.id);
                      setExtraRunsInput(item.defaultRuns);
                    }}
                  >
                    {item.label}
                  </Button>
                ))}
                <Button
                  variant="danger"
                  size="touch"
                  disabled={totals.isCompleted}
                  onClick={() => {
                    setWicketType(totals.isFreeHitNext ? 'run_out' : 'caught');
                    setDismissedSide('striker');
                    setNextBatterId(availableReplacementBatters[0]?.id ?? '');
                    setWicketModalOpen((prev) => !prev);
                  }}
                >
                  Wicket
                </Button>
              </div>
            </div>

            {/* Extra Details Drawer */}
            {extraPanel && (
              <div className="rounded-xl bg-[#0B1324] border border-white/15 p-4 space-y-3">
                <p className="text-xs font-semibold text-white">
                  Configure {extraPanel.replace('_', ' ').toUpperCase()} Runs
                </p>
                <div className="flex flex-wrap gap-2">
                  {(extraPanel === 'penalty' ? [5] : [1, 2, 3, 4, 5]).map((val) => (
                    <Button
                      key={val}
                      size="sm"
                      variant={extraRunsInput === val ? 'primary' : 'secondary'}
                      onClick={() => setExtraRunsInput(val)}
                    >
                      {extraPanel === 'wide' || extraPanel === 'no_ball'
                        ? val === 1
                          ? '1 (Penalty only)'
                          : `1 + ${val - 1} run${val > 2 ? 's' : ''}`
                        : `${val} run${val > 1 ? 's' : ''}`}
                    </Button>
                  ))}
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="primary"
                    size="md"
                    onClick={() =>
                      commitScoringEvent({
                        batRuns: 0,
                        extras: extraRunsInput,
                        extraType: extraPanel,
                        wicketType: 'none',
                        dismissedPlayerId: null,
                      })
                    }
                  >
                    Confirm Extra
                  </Button>
                  {extraPanel === 'no_ball' && (
                    <Button
                      variant="secondary"
                      size="md"
                      onClick={() =>
                        commitScoringEvent({
                          batRuns: 4,
                          extras: 1,
                          extraType: 'no_ball',
                          wicketType: 'none',
                          dismissedPlayerId: null,
                        })
                      }
                    >
                      NB + 4 Bat Runs
                    </Button>
                  )}
                  <Button variant="ghost" size="md" onClick={() => setExtraPanel(null)}>
                    Cancel
                  </Button>
                </div>
              </div>
            )}

            {/* Wicket Configuration Drawer */}
            {wicketModalOpen && (
              <div className="rounded-xl bg-[#0B1324] border border-[#EF4444]/40 p-4 space-y-3">
                <p className="text-sm font-semibold text-white">Record Wicket</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label htmlFor="wicket-type-select" className="block text-[11px] text-[#94A3B8] mb-1">
                      Dismissal Type
                    </label>
                    <select
                      id="wicket-type-select"
                      value={wicketType}
                      onChange={(e) => setWicketType(e.target.value as WicketType)}
                      className="w-full min-h-[44px] rounded-lg bg-[#111C33] border border-white/15 px-2.5 text-xs text-white"
                    >
                      {WICKET_OPTIONS.map((opt) => {
                        const blockedOnFreeHit =
                          totals.isFreeHitNext && BOWLER_CREDITED_WICKETS.has(opt.value);
                        return (
                          <option key={opt.value} value={opt.value} disabled={blockedOnFreeHit}>
                            {opt.label} {blockedOnFreeHit ? '(Free Hit)' : ''}
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="dismissed-side-select" className="block text-[11px] text-[#94A3B8] mb-1">
                      Dismissed Batter
                    </label>
                    <select
                      id="dismissed-side-select"
                      value={dismissedSide}
                      onChange={(e) =>
                        setDismissedSide(e.target.value === 'non_striker' ? 'non_striker' : 'striker')
                      }
                      className="w-full min-h-[44px] rounded-lg bg-[#111C33] border border-white/15 px-2.5 text-xs text-white"
                    >
                      <option value="striker">Striker: {findPlayerName(strikerId)}</option>
                      <option
                        value="non_striker"
                        disabled={wicketType !== 'run_out' && wicketType !== 'retired_hurt' && wicketType !== 'retired_out'}
                      >
                        Non-Striker: {findPlayerName(nonStrikerId)}
                      </option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="next-batter-select" className="block text-[11px] text-[#94A3B8] mb-1">
                      Incoming Batter
                    </label>
                    <select
                      id="next-batter-select"
                      value={nextBatterId}
                      onChange={(e) => setNextBatterId(e.target.value)}
                      className="w-full min-h-[44px] rounded-lg bg-[#111C33] border border-white/15 px-2.5 text-xs text-white"
                    >
                      {availableReplacementBatters.length === 0 ? (
                        <option value="">All Out</option>
                      ) : (
                        availableReplacementBatters.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                </div>

                <div className="flex gap-2">
                  <Button
                    variant="danger"
                    size="md"
                    onClick={() =>
                      commitScoringEvent({
                        batRuns: 0,
                        extras: 0,
                        extraType: 'none',
                        wicketType,
                        dismissedPlayerId: dismissedSide === 'striker' ? strikerId : nonStrikerId,
                        replacementBatterId: nextBatterId || undefined,
                      })
                    }
                  >
                    Confirm Wicket
                  </Button>
                  <Button variant="ghost" size="md" onClick={() => setWicketModalOpen(false)}>
                    Cancel
                  </Button>
                </div>
              </div>
            )}

            {/* Undo & Reset */}
            <div className="pt-4 border-t border-white/10 grid grid-cols-2 gap-3">
              <Button
                variant="secondary"
                size="lg"
                onClick={handleUndoLast}
                disabled={combinedDeliveries.filter((d) => !d.isVoided).length === 0}
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                <span>Undo Last Ball</span>
              </Button>
              {!isRemoteMode && (
                <Button
                  variant="ghost"
                  size="lg"
                  onClick={() => {
                    setLocalDeliveries([]);
                    setStrikerId('bat-1');
                    setNonStrikerId('bat-2');
                    setBowlerId('bowl-1');
                    setValidationError(null);
                  }}
                >
                  <RefreshCw className="w-4 h-4" aria-hidden="true" />
                  <span>Reset Local Innings</span>
                </Button>
              )}
            </div>
          </Card>

          {/* Scoring Event & Audit History */}
          <Card className="space-y-3">
            <h2 className="text-sm font-semibold text-white">Scoring Event History</h2>
            {combinedDeliveries.length === 0 ? (
              <p className="text-xs text-[#94A3B8]">No deliveries recorded in this innings yet.</p>
            ) : (
              <ul className="divide-y divide-white/10 text-xs max-h-60 overflow-y-auto">
                {[...combinedDeliveries]
                  .reverse()
                  .slice(0, 12)
                  .map((d) => {
                    const isPending = pendingQueue.some(
                      (q) => q.delivery.idempotencyKey === d.idempotencyKey
                    );
                    return (
                      <li
                        key={d.idempotencyKey}
                        className={`py-2 flex items-center justify-between gap-3 ${
                          d.isVoided ? 'opacity-50 line-through' : ''
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="font-mono tabular-nums text-[#22C55E] font-bold">
                            #{d.sequenceNumber} ({d.overIndex}.{d.legalBallCount})
                          </span>
                          <span className="text-white font-semibold">
                            {formatDeliveryToken(d)}
                          </span>
                          <span className="text-[#94A3B8] truncate">
                            {findPlayerName(d.strikerId)} vs {findPlayerName(d.bowlerId)}
                          </span>
                        </div>
                        <span className="shrink-0 text-[11px] text-[#94A3B8]">
                          {d.isVoided
                            ? 'Voided'
                            : isPending
                            ? 'Pending Sync'
                            : isRemoteMode
                            ? 'Saved'
                            : 'Local'}
                        </span>
                      </li>
                    );
                  })}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
};
