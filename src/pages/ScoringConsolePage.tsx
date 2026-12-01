import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeftRight,
  Bookmark,
  CheckCircle2,
  CloudOff,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Trash2,
  UserCheck,
  Zap,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../i18n/LanguageContext';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { mergeDeliveryIdempotently, useMatchRealtime } from '../hooks/useMatchRealtime';
import {
  isMatchOwnedByUser,
  type MatchParticipationRole,
} from '../lib/matchPermissions';
import {
  BOWLER_CREDITED_WICKETS,
  buildNextDelivery,
  calculateInningsTotal,
  canBowlerBowlOver,
  formatDeliveryToken,
  generateIdempotencyKey,
  type Delivery,
  type DismissedEnd,
  type ExtraType,
  type SubExtraType,
  type WicketType,
} from '../lib/scoring';
import {
  getActivePlayingPlayersForTeam,
  getImpactCandidatesForTeam,
  parseMatchRulesConfig,
  validateImpactSubstitution,
  validateImpactSubstitutionReversal,
} from '../lib/impactPlayer';
import {
  deriveHighlightFromDelivery,
  HIGHLIGHT_CATEGORY_LABELS,
  NO_EXTERNAL_REPLAY_CAPABILITY,
  sortHighlightsChronological,
  type HighlightCategory,
} from '../lib/highlights';
import {
  enqueuePendingDelivery,
  loadPendingQueue,
  reconcilePendingQueue,
  type QueuedDeliveryItem,
} from '../lib/offlineScoringQueue';
import {
  commitDeliveryRpc,
  createInningsForMatch,
  fetchDeliveriesForInnings,
  fetchInningsForMatch,
  fetchMatchPlayers,
  voidDeliveryRpc,
  type InningsDbRow,
} from '../services/scoringService';
import {
  correctOrVoidImpactSubstitutionRpc,
  fetchMatchSquad,
  fetchMatchSubstitutions,
  performImpactSubstitutionRpc,
} from '../services/impactService';
import {
  createMatchHighlight,
  fetchMatchHighlights,
  voidMatchHighlight,
} from '../services/highlightService';
import { fetchMyMatchHistory } from '../services/api';
import type {
  MatchHighlightRow,
  MatchRow,
  MatchSquadMemberRow,
  MatchSubstitutionRow,
  PlayerRow,
} from '../types/database';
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
  const { isConfigured, user } = useAuth();
  const [searchParams] = useSearchParams();
  const requestedMatchId = searchParams.get('matchId') ?? '';
  const isOnline = useOnlineStatus();

  // Remote Supabase match state (when configured)
  const [matches, setMatches] = useState<MatchRow[]>([]);
  const [matchRoles, setMatchRoles] = useState<Record<string, MatchParticipationRole>>({});
  const [loadingMatches, setLoadingMatches] = useState<boolean>(false);
  const [selectedMatchId, setSelectedMatchId] = useState<string>('');
  const [allInnings, setAllInnings] = useState<InningsDbRow[]>([]);
  const [inningsCount, setInningsCount] = useState<number>(0);
  const [activeInnings, setActiveInnings] = useState<InningsDbRow | null>(null);
  const [inningsLoading, setInningsLoading] = useState<boolean>(false);
  const [startingInnings, setStartingInnings] = useState<boolean>(false);
  const [battingFirstChoice, setBattingFirstChoice] = useState<'team_a' | 'team_b'>('team_a');
  const [players, setPlayers] = useState<PlayerRow[]>([]);
  const [squadMembers, setSquadMembers] = useState<MatchSquadMemberRow[]>([]);
  const [substitutions, setSubstitutions] = useState<MatchSubstitutionRow[]>([]);
  const [highlights, setHighlights] = useState<MatchHighlightRow[]>([]);
  const [localHighlights, setLocalHighlights] = useState<MatchHighlightRow[]>([]);
  const [customHighlightTitle, setCustomHighlightTitle] = useState<string>('');
  const [savingHighlight, setSavingHighlight] = useState<boolean>(false);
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
  const [noBallSubType, setNoBallSubType] = useState<SubExtraType>('none');
  const [wicketModalOpen, setWicketModalOpen] = useState(false);
  const [wicketType, setWicketType] = useState<WicketType>('caught');
  const [dismissedSide, setDismissedSide] = useState<'striker' | 'non_striker'>('striker');
  const [dismissedEnd, setDismissedEnd] = useState<DismissedEnd>('striker_end');
  const [runOutRuns, setRunOutRuns] = useState<number>(0);
  const [nextBatterId, setNextBatterId] = useState<string>('bat-3');
  const [validationError, setValidationError] = useState<string | null>(null);

  // Impact Player substitution drawer
  const [impactDrawerOpen, setImpactDrawerOpen] = useState(false);
  const [impactTeamId, setImpactTeamId] = useState<string>('');
  const [impactOutId, setImpactOutId] = useState<string>('');
  const [impactInId, setImpactInId] = useState<string>('');
  const [impactReason, setImpactReason] = useState<string>('Tactical Impact Substitution');
  const [submittingImpact, setSubmittingImpact] = useState(false);
  const [reversingSubId, setReversingSubId] = useState<string | null>(null);

  const isRemoteMode = isConfigured && Boolean(user) && Boolean(activeInnings);

  // Load only matches owned by user OR approved active match_members assignments
  useEffect(() => {
    if (!isConfigured || !user) return;
    let active = true;
    setLoadingMatches(true);

    async function loadMatches() {
      try {
        const historyEntries = await fetchMyMatchHistory(user!.id);
        if (!active) return;

        const authorizedMatches = historyEntries.map((entry) => entry.match);
        const rolesMap: Record<string, MatchParticipationRole> = {};
        for (const entry of historyEntries) {
          rolesMap[entry.match.id] = entry.participationRole;
        }

        setMatches(authorizedMatches);
        setMatchRoles(rolesMap);

        if (authorizedMatches.length === 0) {
          setSelectedMatchId('');
          return;
        }

        if (requestedMatchId && authorizedMatches.some((m) => m.id === requestedMatchId)) {
          setSelectedMatchId(requestedMatchId);
        } else {
          setSelectedMatchId((prev) =>
            prev && authorizedMatches.some((m) => m.id === prev)
              ? prev
              : authorizedMatches[0].id
          );
        }
      } catch (err) {
        if (active) {
          setSyncError(err instanceof Error ? err.message : 'Unable to load authorized matches.');
        }
      } finally {
        if (active) setLoadingMatches(false);
      }
    }

    loadMatches();
    return () => {
      active = false;
    };
  }, [isConfigured, user, requestedMatchId]);

  const reloadRemoteInnings = useCallback(async (match: MatchRow) => {
    setInningsLoading(true);
    try {
      const [inningsList, matchPlayers, squadList, subsList, highlightList] = await Promise.all([
        fetchInningsForMatch(match.id),
        fetchMatchPlayers(match.team_a_id, match.team_b_id),
        fetchMatchSquad(match.id).catch(() => []),
        fetchMatchSubstitutions(match.id).catch(() => []),
        fetchMatchHighlights(match.id).catch(() => []),
      ]);
      setPlayers(matchPlayers);
      setSquadMembers(squadList);
      setSubstitutions(subsList);
      setHighlights(highlightList);
      setAllInnings(inningsList);
      setInningsCount(inningsList.length);
      setImpactTeamId((prev) =>
        prev === match.team_a_id || prev === match.team_b_id ? prev : match.team_a_id
      );

      const currentInnings =
        inningsList.find((i) => !i.is_completed) ?? inningsList[inningsList.length - 1] ?? null;
      setActiveInnings(currentInnings);

      if (currentInnings) {
        const deliveries = await fetchDeliveriesForInnings(currentInnings.id);
        setServerDeliveries(deliveries);
        setPendingQueue(loadPendingQueue(currentInnings.id));

        const battingRoster = getActivePlayingPlayersForTeam(
          matchPlayers,
          squadList,
          currentInnings.batting_team_id
        );
        const bowlingRoster = getActivePlayingPlayersForTeam(
          matchPlayers,
          squadList,
          currentInnings.bowling_team_id
        );
        const rules = parseMatchRulesConfig(match.rules_config);
        const computed = calculateInningsTotal(deliveries, {
          oversLimit:
            currentInnings.overs_limit_override ??
            (currentInnings.is_super_over ? 1 : match.overs_limit),
          playersPerSide: match.players_per_side,
          target: currentInnings.target_runs ?? undefined,
          powerplayOvers: rules.powerplayOvers,
          isSuperOver: Boolean(currentInnings.is_super_over),
          isTestMatch: match.match_format === 'Test',
        });

        setStrikerId(computed.activeStrikerId ?? battingRoster[0]?.id ?? '');
        setNonStrikerId(computed.activeNonStrikerId ?? battingRoster[1]?.id ?? '');
        setBowlerId(computed.activeBowlerId ?? bowlingRoster[0]?.id ?? '');
      } else {
        setServerDeliveries([]);
        setPendingQueue([]);
      }
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Failed to load innings state.');
    } finally {
      setInningsLoading(false);
    }
  }, []);

  const selectedMatch = useMemo(
    () => matches.find((m) => m.id === selectedMatchId) ?? null,
    [matches, selectedMatchId]
  );

  const matchRules = useMemo(
    () => parseMatchRulesConfig(selectedMatch?.rules_config),
    [selectedMatch]
  );

  useEffect(() => {
    if (selectedMatch) {
      reloadRemoteInnings(selectedMatch);
    } else if (isConfigured) {
      setActiveInnings(null);
      setAllInnings([]);
      setInningsCount(0);
      setSquadMembers([]);
      setSubstitutions([]);
      setHighlights([]);
    }
  }, [selectedMatch, reloadRemoteInnings, isConfigured]);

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
    onSubstitutionChange: () => {
      if (selectedMatch) {
        reloadRemoteInnings(selectedMatch);
      }
    },
    onHighlightChange: () => {
      if (selectedMatch) {
        fetchMatchHighlights(selectedMatch.id)
          .then(setHighlights)
          .catch(() => undefined);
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
        oversLimit:
          activeInnings.overs_limit_override ??
          (activeInnings.is_super_over ? 1 : selectedMatch.overs_limit),
        playersPerSide: selectedMatch.players_per_side,
        target: activeInnings.target_runs ?? undefined,
        powerplayOvers: matchRules.powerplayOvers,
        isSuperOver: Boolean(activeInnings.is_super_over),
        isTestMatch: selectedMatch.match_format === 'Test',
      };
    }
    return {
      oversLimit: localOversLimit,
      playersPerSide: 11,
      target: localTarget,
      powerplayOvers: 3,
    };
  }, [isRemoteMode, selectedMatch, activeInnings, matchRules, localOversLimit, localTarget]);

  const totals = useMemo(
    () => calculateInningsTotal(combinedDeliveries, inningsOptions),
    [combinedDeliveries, inningsOptions]
  );

  const battingPlayers: LocalPlayer[] = useMemo(() => {
    if (isRemoteMode && activeInnings) {
      return getActivePlayingPlayersForTeam(
        players,
        squadMembers,
        activeInnings.batting_team_id
      ).map((p) => ({ id: p.id, name: p.full_name, teamId: p.team_id ?? '' }));
    }
    return LOCAL_TEAM_BATTING;
  }, [isRemoteMode, activeInnings, players, squadMembers]);

  const bowlingPlayers: LocalPlayer[] = useMemo(() => {
    if (isRemoteMode && activeInnings) {
      return getActivePlayingPlayersForTeam(
        players,
        squadMembers,
        activeInnings.bowling_team_id
      ).map((p) => ({ id: p.id, name: p.full_name, teamId: p.team_id ?? '' }));
    }
    return LOCAL_TEAM_BOWLING;
  }, [isRemoteMode, activeInnings, players, squadMembers]);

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
    subExtraType?: SubExtraType;
    subExtras?: number;
    wicketType: WicketType;
    dismissedPlayerId: string | null;
    dismissedEnd?: DismissedEnd | null;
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
        subExtraType: params.subExtraType,
        subExtras: params.subExtras,
        wicketType: params.wicketType,
        dismissedPlayerId: params.dismissedPlayerId,
        dismissedEnd: params.dismissedEnd ?? null,
        replacementBatterId: params.replacementBatterId ?? null,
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
      setNoBallSubType('none');
      setRunOutRuns(0);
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
    !canBowlerBowlOver(
      combinedDeliveries,
      bowlerId,
      totals.oversCompleted,
      matchRules.allowNonConsecutiveBowler
    );

  const availableReplacementBatters = battingPlayers.filter(
    (p) =>
      p.id !== strikerId &&
      p.id !== nonStrikerId &&
      !totals.batters[p.id]?.isOut
  );

  const strikerStats = totals.batters[strikerId];
  const nonStrikerStats = totals.batters[nonStrikerId];
  const bowlerStats = totals.bowlers[bowlerId];

  const selectedMatchIsOwned = Boolean(
    selectedMatch && user && isMatchOwnedByUser(selectedMatch, user.id)
  );

  const isChasingInningsTied = Boolean(
    activeInnings &&
      activeInnings.target_runs !== null &&
      totals.isCompleted &&
      totals.totalRuns === activeInnings.target_runs - 1
  );

  const superOverRoundInnings = activeInnings?.is_super_over
    ? allInnings.filter((i) => i.is_super_over && i.super_over_round === activeInnings.super_over_round)
    : [];

  const needsSecondSuperOverInnings = Boolean(
    activeInnings?.is_super_over &&
      totals.isCompleted &&
      superOverRoundInnings.length === 1
  );

  const canStartNewSuperOver = Boolean(
    isRemoteMode &&
      selectedMatch &&
      activeInnings &&
      selectedMatchIsOwned &&
      matchRules.superOverEnabled &&
      isChasingInningsTied &&
      !needsSecondSuperOverInnings &&
      allInnings.length >= 2
  );

  const impactXiPlayers = useMemo(() => {
    if (!selectedMatch || !impactTeamId) return [];
    const teamSquad = squadMembers.filter(
      (m) => m.team_id === impactTeamId && m.squad_role === 'playing_xi'
    );
    const xiIds = new Set(teamSquad.map((m) => m.player_id));
    return players.filter((p) => xiIds.has(p.id));
  }, [selectedMatch, impactTeamId, squadMembers, players]);

  const impactCandidates = useMemo(() => {
    if (!selectedMatch || !impactTeamId) return [];
    return getImpactCandidatesForTeam(players, squadMembers, impactTeamId);
  }, [selectedMatch, impactTeamId, players, squadMembers]);

  const impactValidation = useMemo(() => {
    if (!selectedMatch || !impactTeamId) return null;
    return validateImpactSubstitution({
      matchStatus: selectedMatch.status,
      isSuperOver: Boolean(activeInnings?.is_super_over),
      rulesConfig: matchRules,
      squadMembers,
      existingSubstitutions: substitutions,
      teamId: impactTeamId,
      playerOutId: impactOutId,
      playerInId: impactInId,
      isAuthorizedScorer: Boolean(selectedMatch && matchRoles[selectedMatch.id]),
      activeCreasePlayerIds: [strikerId, nonStrikerId],
    });
  }, [
    selectedMatch,
    impactTeamId,
    activeInnings,
    matchRules,
    squadMembers,
    substitutions,
    impactOutId,
    impactInId,
    matchRoles,
    strikerId,
    nonStrikerId,
  ]);

  const handlePerformImpactSubstitution = async () => {
    if (!selectedMatch || !impactValidation?.valid) return;
    setSubmittingImpact(true);
    setSyncError(null);
    setValidationError(null);
    try {
      await performImpactSubstitutionRpc({
        matchId: selectedMatch.id,
        inningsId: activeInnings?.id ?? null,
        teamId: impactTeamId,
        playerOutId: impactOutId,
        playerInId: impactInId,
        reason: impactReason.trim() || 'Impact Player substitution',
      });
      setImpactOutId('');
      setImpactInId('');
      setImpactDrawerOpen(false);
      await reloadRemoteInnings(selectedMatch);
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Unable to perform Impact Player substitution.');
    } finally {
      setSubmittingImpact(false);
    }
  };

  const handleReverseImpactSubstitution = async (sub: MatchSubstitutionRow) => {
    if (!selectedMatch) return;
    const activeDeliveriesAfterSub = combinedDeliveries.some(
      (d) =>
        !d.isVoided &&
        (d.overIndex > sub.over_index ||
          (d.overIndex === sub.over_index && d.legalBallCount > sub.legal_ball_count)) &&
        (d.strikerId === sub.player_in_id ||
          d.nonStrikerId === sub.player_in_id ||
          d.bowlerId === sub.player_in_id)
    );
    const revCheck = validateImpactSubstitutionReversal({
      matchStatus: selectedMatch.status,
      substitution: sub,
      isAuthorizedScorer: Boolean(matchRoles[selectedMatch.id]),
      incomingPlayerHasRecordedBallAfterSub: activeDeliveriesAfterSub,
    });
    if (!revCheck.valid) {
      setValidationError(revCheck.errors[0]);
      return;
    }

    setReversingSubId(sub.id);
    setSyncError(null);
    setValidationError(null);
    try {
      await correctOrVoidImpactSubstitutionRpc({
        substitutionId: sub.id,
        reason: 'Scorer corrected accidental Impact Player substitution',
      });
      await reloadRemoteInnings(selectedMatch);
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Unable to reverse Impact Player substitution.');
    } finally {
      setReversingSubId(null);
    }
  };

  const handleQuickMarkHighlight = async (category: HighlightCategory) => {
    setValidationError(null);
    setSyncError(null);
    const latestActiveDelivery =
      combinedDeliveries.filter((d) => !d.isVoided).slice(-1)[0] ?? null;
    const derived = deriveHighlightFromDelivery({
      category,
      delivery: latestActiveDelivery,
      resolvePlayerName: findPlayerName,
      customTitle: category === 'custom' ? customHighlightTitle : undefined,
    });

    if (!isRemoteMode || !selectedMatch) {
      const nowIso = new Date().toISOString();
      const localEntry: MatchHighlightRow = {
        id: `local-hl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        match_id: LOCAL_MATCH_ID,
        innings_id: LOCAL_INNINGS_ID,
        delivery_id: null,
        over_index: latestActiveDelivery?.overIndex ?? totals.oversCompleted,
        legal_ball_count: latestActiveDelivery?.legalBallCount ?? totals.ballsInCurrentOver,
        category,
        title: derived.title,
        notes: null,
        event_timestamp: nowIso,
        created_by: user?.id ?? 'local-preview-scorer',
        created_at: nowIso,
        is_voided: false,
      };
      setLocalHighlights((prev) => [...prev, localEntry]);
      if (category === 'custom') setCustomHighlightTitle('');
      return;
    }

    setSavingHighlight(true);
    try {
      const created = await createMatchHighlight(
        {
          matchId: selectedMatch.id,
          inningsId: activeInnings?.id ?? null,
          overIndex: latestActiveDelivery?.overIndex ?? totals.oversCompleted,
          legalBallCount: latestActiveDelivery?.legalBallCount ?? totals.ballsInCurrentOver,
          category,
          title: derived.title,
        },
        user!.id
      );
      setHighlights((prev) => [...prev, created]);
      if (category === 'custom') setCustomHighlightTitle('');
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Unable to mark match highlight.');
    } finally {
      setSavingHighlight(false);
    }
  };

  const handleVoidHighlight = async (highlightId: string) => {
    if (!isRemoteMode) {
      setLocalHighlights((prev) => prev.filter((h) => h.id !== highlightId));
      return;
    }
    try {
      await voidMatchHighlight(highlightId);
      setHighlights((prev) => prev.filter((h) => h.id !== highlightId));
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Unable to remove highlight marker.');
    }
  };

  const handleStartFirstInnings = async () => {
    if (!selectedMatch || !selectedMatchIsOwned) return;
    setStartingInnings(true);
    setSyncError(null);
    try {
      const battingTeamId =
        battingFirstChoice === 'team_a' ? selectedMatch.team_a_id : selectedMatch.team_b_id;
      const bowlingTeamId =
        battingFirstChoice === 'team_a' ? selectedMatch.team_b_id : selectedMatch.team_a_id;
      await createInningsForMatch({
        matchId: selectedMatch.id,
        inningsNumber: 1,
        battingTeamId,
        bowlingTeamId,
      });
      await reloadRemoteInnings(selectedMatch);
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Unable to start 1st innings.');
    } finally {
      setStartingInnings(false);
    }
  };

  const handleStartSecondInnings = async () => {
    if (!selectedMatch || !selectedMatchIsOwned || !activeInnings) return;
    setStartingInnings(true);
    setSyncError(null);
    try {
      await createInningsForMatch({
        matchId: selectedMatch.id,
        inningsNumber: 2,
        battingTeamId: activeInnings.bowling_team_id,
        bowlingTeamId: activeInnings.batting_team_id,
        targetRuns: totals.totalRuns + 1,
      });
      await reloadRemoteInnings(selectedMatch);
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Unable to start 2nd innings.');
    } finally {
      setStartingInnings(false);
    }
  };

  const handleStartSuperOverFirstInnings = async () => {
    if (!selectedMatch || !selectedMatchIsOwned || !activeInnings) return;
    setStartingInnings(true);
    setSyncError(null);
    try {
      const prevMaxRound = allInnings.reduce(
        (max, inn) => Math.max(max, inn.super_over_round ?? 0),
        0
      );
      await createInningsForMatch({
        matchId: selectedMatch.id,
        inningsNumber: allInnings.length + 1,
        battingTeamId: activeInnings.batting_team_id,
        bowlingTeamId: activeInnings.bowling_team_id,
        isSuperOver: true,
        superOverRound: prevMaxRound + 1,
        oversLimitOverride: 1,
      });
      await reloadRemoteInnings(selectedMatch);
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Unable to start Super Over.');
    } finally {
      setStartingInnings(false);
    }
  };

  const handleStartSuperOverSecondInnings = async () => {
    if (!selectedMatch || !selectedMatchIsOwned || !activeInnings) return;
    setStartingInnings(true);
    setSyncError(null);
    try {
      await createInningsForMatch({
        matchId: selectedMatch.id,
        inningsNumber: allInnings.length + 1,
        battingTeamId: activeInnings.bowling_team_id,
        bowlingTeamId: activeInnings.batting_team_id,
        targetRuns: totals.totalRuns + 1,
        isSuperOver: true,
        superOverRound: activeInnings.super_over_round ?? 1,
        oversLimitOverride: 1,
      });
      await reloadRemoteInnings(selectedMatch);
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Unable to start Super Over 2nd innings.');
    } finally {
      setStartingInnings(false);
    }
  };

  if (isConfigured && user && loadingMatches) {
    return (
      <div className="space-y-4">
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-white">
          {t.scorerConsoleTitle}
        </h1>
        <Card>
          <p className="text-sm text-[#94A3B8]">Loading your owned and assigned matches...</p>
        </Card>
      </div>
    );
  }

  if (isConfigured && user && !loadingMatches && matches.length === 0) {
    return (
      <div className="space-y-4 max-w-2xl">
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-white">
          {t.scorerConsoleTitle}
        </h1>
        <Card className="space-y-4">
          <h2 className="text-lg font-semibold text-white">No Owned or Assigned Matches Yet</h2>
          <p className="text-sm text-[#94A3B8] leading-relaxed">
            You can score any match you create yourself, or any match where the Match Owner has invited and approved you as a Scorer or Assistant Scorer.
          </p>
          {syncError && (
            <p role="alert" className="text-xs text-[#FCA5A5] bg-[#7F1D1D]/40 border border-[#EF4444]/40 rounded-xl p-3">
              {syncError}
            </p>
          )}
          <div className="flex flex-wrap gap-3">
            <Link
              to="/admin"
              className="inline-flex items-center justify-center min-h-[44px] px-5 rounded-xl bg-[#15803D] hover:bg-[#166534] text-sm font-semibold text-white whitespace-nowrap"
            >
              Create Match in Match Hub
            </Link>
            <Link
              to="/profile"
              className="inline-flex items-center justify-center min-h-[44px] px-5 rounded-xl bg-[#172542] hover:bg-[#1E3259] border border-white/10 text-sm font-medium text-white whitespace-nowrap"
            >
              View Match History
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header & Authoritative Sync State */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-white">
            {t.scorerConsoleTitle}
          </h1>
          <p className="text-xs sm:text-sm text-[#94A3B8]">
            {isConfigured && selectedMatch
              ? activeInnings
                ? `${selectedMatch.title} · Innings ${activeInnings.innings_number}`
                : `${selectedMatch.title} · Innings Not Started`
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
          ) : isConfigured ? (
            <span className="text-[#94A3B8]">
              {inningsLoading ? 'Loading innings...' : 'Waiting for innings initialization'}
            </span>
          ) : (
            <span className="text-[#94A3B8]">
              Engine Ready · Connect Supabase for server persistence
            </span>
          )}
        </div>
      </div>

      {/* Authorized Match Selector when Supabase is configured */}
      {isConfigured && matches.length > 0 && (
        <Card className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-3">
          <label htmlFor="assigned-match-select" className="text-xs font-medium text-[#CBD5E1]">
            Authorized Match ({matches.length})
          </label>
          <select
            id="assigned-match-select"
            value={selectedMatchId}
            onChange={(e) => setSelectedMatchId(e.target.value)}
            className="min-h-[44px] rounded-xl bg-[#0B1324] border border-white/15 px-3 text-sm text-white"
          >
            {matches.map((m) => {
              const participation = matchRoles[m.id];
              const roleTag =
                participation === 'owner'
                  ? 'Owner'
                  : participation === 'assistant_scorer'
                  ? 'Assistant Scorer'
                  : 'Scorer';
              return (
                <option key={m.id} value={m.id}>
                  {m.title} ({m.overs_limit} ov · {roleTag})
                </option>
              );
            })}
          </select>
        </Card>
      )}

      {/* Uninitialized innings card for remote mode */}
      {isConfigured && selectedMatch && !inningsLoading && !activeInnings && (
        <Card className="space-y-4">
          <h2 className="text-base sm:text-lg font-semibold text-white">
            Start 1st Innings for {selectedMatch.title}
          </h2>
          {selectedMatchIsOwned ? (
            <div className="space-y-4">
              <p className="text-xs sm:text-sm text-[#94A3B8]">
                Select the team batting first to initialize the 1st innings on Supabase and unlock live scoring.
              </p>
              <div className="flex flex-col sm:flex-row sm:items-end gap-3">
                <div className="flex-1">
                  <label htmlFor="batting-first-select" className="block text-xs text-[#94A3B8] mb-1">
                    Batting First
                  </label>
                  <select
                    id="batting-first-select"
                    value={battingFirstChoice}
                    onChange={(e) =>
                      setBattingFirstChoice(e.target.value === 'team_b' ? 'team_b' : 'team_a')
                    }
                    className="w-full min-h-[44px] rounded-xl bg-[#0B1324] border border-white/15 px-3 text-sm text-white"
                  >
                    <option value="team_a">
                      {selectedMatch.team_a?.name ?? 'Team A'}
                    </option>
                    <option value="team_b">
                      {selectedMatch.team_b?.name ?? 'Team B'}
                    </option>
                  </select>
                </div>
                <Button
                  variant="primary"
                  size="md"
                  onClick={handleStartFirstInnings}
                  disabled={startingInnings}
                >
                  <Play className="w-4 h-4" aria-hidden="true" />
                  <span>{startingInnings ? 'Starting...' : 'Start 1st Innings'}</span>
                </Button>
              </div>
            </div>
          ) : (
            <p className="text-xs sm:text-sm text-[#CBD5E1]">
              This match does not have an active innings yet. Ask the Match Owner to initialize the 1st innings before live scoring begins.
            </p>
          )}
        </Card>
      )}

      {/* Prompt Match Owner to start 2nd innings once 1st innings completes */}
      {isRemoteMode &&
        !activeInnings?.is_super_over &&
        activeInnings?.innings_number === 1 &&
        totals.isCompleted &&
        inningsCount < 2 &&
        selectedMatchIsOwned && (
          <Card className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-[#22C55E]/40">
            <div className="space-y-1">
              <p className="text-sm font-semibold text-white">
                1st Innings Completed ({totals.totalRuns}/{totals.wickets})
              </p>
              <p className="text-xs text-[#94A3B8]">
                Target for 2nd innings: {totals.totalRuns + 1} runs.
              </p>
            </div>
            <Button
              variant="primary"
              size="md"
              onClick={handleStartSecondInnings}
              disabled={startingInnings}
            >
              <Play className="w-4 h-4" aria-hidden="true" />
              <span>{startingInnings ? 'Starting...' : 'Start 2nd Innings'}</span>
            </Button>
          </Card>
        )}

      {/* Super Over Controls on Tied Chasing Innings or Between Super Over Halves */}
      {canStartNewSuperOver && (
        <Card className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-[#F59E0B]/40">
          <div className="space-y-1">
            <p className="text-sm font-semibold text-white">
              {t.superOverLabel}: Match Tied ({totals.totalRuns}/{totals.wickets})
            </p>
            <p className="text-xs text-[#94A3B8]">
              Initialize a 1-over, 2-wicket Super Over decider.
            </p>
          </div>
          <Button
            variant="primary"
            size="md"
            onClick={handleStartSuperOverFirstInnings}
            disabled={startingInnings}
          >
            <Zap className="w-4 h-4" aria-hidden="true" />
            <span>{startingInnings ? 'Starting...' : t.startSuperOverAction}</span>
          </Button>
        </Card>
      )}

      {isRemoteMode && needsSecondSuperOverInnings && selectedMatchIsOwned && (
        <Card className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-[#F59E0B]/40">
          <div className="space-y-1">
            <p className="text-sm font-semibold text-white">
              {t.superOverLabel} 1st Half Completed ({totals.totalRuns}/{totals.wickets})
            </p>
            <p className="text-xs text-[#94A3B8]">
              Target for {t.superOverLabel} chase: {totals.totalRuns + 1} runs off 6 balls.
            </p>
          </div>
          <Button
            variant="primary"
            size="md"
            onClick={handleStartSuperOverSecondInnings}
            disabled={startingInnings}
          >
            <Play className="w-4 h-4" aria-hidden="true" />
            <span>{startingInnings ? 'Starting...' : `Start ${t.superOverLabel} 2nd Half`}</span>
          </Button>
        </Card>
      )}

      {totals.isFreeHitNext && (!isConfigured || Boolean(activeInnings)) && (
        <div
          role="status"
          className="rounded-2xl bg-[#14532D]/50 border border-[#22C55E]/50 px-4 py-3 flex items-center gap-2.5 text-sm font-semibold text-[#86EFAC]"
        >
          <ShieldAlert className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span>FREE HIT ACTIVE — Bowler-credited dismissals are disabled for this delivery.</span>
        </div>
      )}

      {needsBowlerChange && (!isConfigured || Boolean(activeInnings)) && (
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

      {(!isConfigured || Boolean(activeInnings)) && (

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Live Computed Totals & Active Players */}
        <div className="lg:col-span-5 space-y-4">
          <Card className="space-y-4">
            <div className="flex items-baseline justify-between gap-4">
              <div>
                <p className="text-xs text-[#94A3B8]">
                  {totals.isCompleted
                    ? `Innings Completed (${totals.completionReason.replace('_', ' ')})`
                    : activeInnings?.is_super_over
                    ? `${t.superOverLabel} · Round ${activeInnings.super_over_round ?? 1}`
                    : 'Innings Score'}
                  {totals.isPowerplayActive ? (
                    <span className="text-[#4ADE80] font-semibold"> · {t.powerplayActiveLabel}</span>
                  ) : null}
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
                    totals.oversCompleted,
                    matchRules.allowNonConsecutiveBowler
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

          {/* Impact Player Substitution Card (Remote Matches with Impact Rule Enabled) */}
          {isRemoteMode && selectedMatch && matchRules.impactPlayerEnabled && (
            <Card className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-white">
                  <ArrowLeftRight className="w-4 h-4 text-[#22C55E]" aria-hidden="true" />
                  <h2 className="text-sm font-semibold">{t.impactPlayerTitle}</h2>
                </div>
                <Button
                  size="sm"
                  variant={impactDrawerOpen ? 'ghost' : 'secondary'}
                  onClick={() => setImpactDrawerOpen((prev) => !prev)}
                  disabled={squadMembers.length === 0 || Boolean(activeInnings?.is_super_over)}
                >
                  {impactDrawerOpen ? 'Close' : 'Substitute'}
                </Button>
              </div>

              {squadMembers.length === 0 ? (
                <p className="text-xs text-[#94A3B8]">
                  No squad nominations recorded for this match.
                </p>
              ) : (
                <>
                  {impactDrawerOpen && (
                    <div className="rounded-xl bg-[#0B1324] border border-white/15 p-3 space-y-3">
                      <div className="grid grid-cols-1 gap-2.5">
                        <div>
                          <label
                            htmlFor="impact-team-select"
                            className="block text-[11px] text-[#94A3B8] mb-1"
                          >
                            Team
                          </label>
                          <select
                            id="impact-team-select"
                            value={impactTeamId}
                            onChange={(e) => {
                              setImpactTeamId(e.target.value);
                              setImpactOutId('');
                              setImpactInId('');
                            }}
                            className="w-full min-h-[44px] rounded-lg bg-[#111C33] border border-white/15 px-2.5 text-xs text-white"
                          >
                            <option value={selectedMatch.team_a_id}>
                              {selectedMatch.team_a?.name ?? 'Team A'}
                            </option>
                            <option value={selectedMatch.team_b_id}>
                              {selectedMatch.team_b?.name ?? 'Team B'}
                            </option>
                          </select>
                        </div>

                        <div>
                          <label
                            htmlFor="impact-out-select"
                            className="block text-[11px] text-[#94A3B8] mb-1"
                          >
                            Outgoing Playing XI Player
                          </label>
                          <select
                            id="impact-out-select"
                            value={impactOutId}
                            onChange={(e) => setImpactOutId(e.target.value)}
                            className="w-full min-h-[44px] rounded-lg bg-[#111C33] border border-white/15 px-2.5 text-xs text-white"
                          >
                            <option value="">Select outgoing player</option>
                            {impactXiPlayers.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.full_name}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label
                            htmlFor="impact-in-select"
                            className="block text-[11px] text-[#94A3B8] mb-1"
                          >
                            Incoming Impact Candidate
                          </label>
                          <select
                            id="impact-in-select"
                            value={impactInId}
                            onChange={(e) => setImpactInId(e.target.value)}
                            className="w-full min-h-[44px] rounded-lg bg-[#111C33] border border-white/15 px-2.5 text-xs text-white"
                          >
                            <option value="">Select Impact candidate</option>
                            {impactCandidates.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.full_name}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label
                            htmlFor="impact-reason-input"
                            className="block text-[11px] text-[#94A3B8] mb-1"
                          >
                            Reason / Note
                          </label>
                          <input
                            id="impact-reason-input"
                            type="text"
                            value={impactReason}
                            onChange={(e) => setImpactReason(e.target.value)}
                            className="w-full min-h-[44px] rounded-lg bg-[#111C33] border border-white/15 px-3 text-xs text-white"
                          />
                        </div>
                      </div>

                      {impactValidation && !impactValidation.valid && impactOutId && impactInId && (
                        <p className="text-xs text-[#FCA5A5]">
                          {impactValidation.errors[0]}
                        </p>
                      )}

                      <div className="flex items-center justify-between gap-2 text-[11px] text-[#94A3B8]">
                        <span>
                          Used: {impactValidation?.usedForTeam ?? 0}/{matchRules.maxImpactSubsPerTeam}
                        </span>
                        <Button
                          size="md"
                          variant="primary"
                          disabled={submittingImpact || !impactValidation?.valid}
                          onClick={handlePerformImpactSubstitution}
                        >
                          {submittingImpact ? 'Applying...' : 'Confirm Impact Sub'}
                        </Button>
                      </div>
                    </div>
                  )}

                  {substitutions.length > 0 && (
                    <ul className="divide-y divide-white/10 text-xs">
                      {substitutions.map((sub) => (
                        <li
                          key={sub.id}
                          className={`py-2 flex items-center justify-between gap-2 ${
                            sub.is_voided ? 'opacity-55' : ''
                          }`}
                        >
                          <div className="min-w-0 space-y-0.5">
                            <p className={`text-[#CBD5E1] truncate ${sub.is_voided ? 'line-through' : ''}`}>
                              {findPlayerName(sub.player_out_id)} →{' '}
                              <strong className="text-[#4ADE80]">{findPlayerName(sub.player_in_id)}</strong>
                            </p>
                            {sub.is_voided && (
                              <p className="text-[11px] text-[#FCA5A5]">
                                Reversed: {sub.void_reason ?? 'Accidental sub voided'}
                              </p>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-mono text-[11px] text-[#94A3B8]">
                              {sub.over_index}.{sub.legal_ball_count} ov
                            </span>
                            {!sub.is_voided && selectedMatch && (
                              <button
                                type="button"
                                disabled={reversingSubId === sub.id}
                                onClick={() => handleReverseImpactSubstitution(sub)}
                                className="px-2 py-1 rounded-md border border-[#EF4444]/40 text-[11px] font-semibold text-[#FCA5A5] hover:bg-[#7F1D1D]/40 disabled:opacity-50"
                              >
                                {reversingSubId === sub.id ? '...' : t.reverseSubAction}
                              </button>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </Card>
          )}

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
                      setNoBallSubType('none');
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
                    setDismissedEnd('striker_end');
                    setRunOutRuns(0);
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

                {extraPanel === 'no_ball' && (
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        { id: 'none', label: 'No-Ball (Penalty / Bat)' },
                        { id: 'bye', label: 'No-Ball + Bye' },
                        { id: 'leg_bye', label: 'No-Ball + Leg-Bye' },
                      ] as const
                    ).map((mode) => (
                      <Button
                        key={mode.id}
                        size="sm"
                        variant={noBallSubType === mode.id ? 'primary' : 'secondary'}
                        onClick={() => {
                          setNoBallSubType(mode.id);
                          setExtraRunsInput(mode.id === 'none' ? 1 : 2);
                        }}
                      >
                        {mode.label}
                      </Button>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  {(extraPanel === 'penalty' ? [5] : [1, 2, 3, 4, 5]).map((val) => {
                    const isSubByeMode = extraPanel === 'no_ball' && noBallSubType !== 'none';
                    return (
                      <Button
                        key={val}
                        size="sm"
                        variant={extraRunsInput === val ? 'primary' : 'secondary'}
                        disabled={isSubByeMode && val === 1}
                        onClick={() => setExtraRunsInput(val)}
                      >
                        {isSubByeMode
                          ? `1 NB + ${val - 1} ${noBallSubType === 'bye' ? 'B' : 'LB'}`
                          : extraPanel === 'wide' || extraPanel === 'no_ball'
                          ? val === 1
                            ? '1 (Penalty only)'
                            : `1 + ${val - 1} run${val > 2 ? 's' : ''}`
                          : `${val} run${val > 1 ? 's' : ''}`}
                      </Button>
                    );
                  })}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="primary"
                    size="md"
                    onClick={() => {
                      const isSubByeMode = extraPanel === 'no_ball' && noBallSubType !== 'none';
                      const subRuns = isSubByeMode ? Math.max(1, extraRunsInput - 1) : 0;
                      commitScoringEvent({
                        batRuns: 0,
                        extras: isSubByeMode ? 1 : extraRunsInput,
                        extraType: extraPanel,
                        subExtraType: isSubByeMode ? noBallSubType : 'none',
                        subExtras: subRuns,
                        wicketType: 'none',
                        dismissedPlayerId: null,
                      });
                    }}
                  >
                    Confirm Extra
                  </Button>
                  {extraPanel === 'no_ball' && noBallSubType === 'none' && (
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
                      onChange={(e) => {
                        const nextW = e.target.value as WicketType;
                        setWicketType(nextW);
                        if (nextW !== 'run_out' && nextW !== 'retired_hurt' && nextW !== 'retired_out') {
                          setDismissedSide('striker');
                        }
                      }}
                      className="w-full min-h-[44px] rounded-lg bg-[#111C33] border border-white/15 px-2.5 text-xs text-white"
                    >
                      {WICKET_OPTIONS.map((opt) => {
                        const blockedOnFreeHit =
                          totals.isFreeHitNext && BOWLER_CREDITED_WICKETS.has(opt.value);
                        const labelText =
                          opt.value === 'retired_hurt'
                            ? 'Retired Hurt (Can return)'
                            : opt.label;
                        return (
                          <option key={opt.value} value={opt.value} disabled={blockedOnFreeHit}>
                            {labelText} {blockedOnFreeHit ? '(Free Hit)' : ''}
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
                            {totals.batters[p.id]?.isRetiredHurt ? ' (Retired Hurt — Return)' : ''}
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                </div>

                {wicketType === 'run_out' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <label htmlFor="runout-end-select" className="block text-[11px] text-[#94A3B8] mb-1">
                        {t.runOutEndLabel}
                      </label>
                      <select
                        id="runout-end-select"
                        value={dismissedEnd}
                        onChange={(e) =>
                          setDismissedEnd(
                            e.target.value === 'non_striker_end'
                              ? 'non_striker_end'
                              : 'striker_end'
                          )
                        }
                        className="w-full min-h-[44px] rounded-lg bg-[#111C33] border border-white/15 px-2.5 text-xs text-white"
                      >
                        <option value="striker_end">{t.strikerEndLabel}</option>
                        <option value="non_striker_end">{t.nonStrikerEndLabel}</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="runout-runs-select" className="block text-[11px] text-[#94A3B8] mb-1">
                        Completed Runs Before Run-Out
                      </label>
                      <div id="runout-runs-select" className="flex gap-2">
                        {[0, 1, 2, 3].map((r) => (
                          <button
                            key={r}
                            type="button"
                            onClick={() => setRunOutRuns(r)}
                            className={`min-h-[44px] flex-1 rounded-lg text-xs font-mono font-bold border ${
                              runOutRuns === r
                                ? 'bg-[#15803D] border-[#22C55E] text-white'
                                : 'bg-[#111C33] border-white/15 text-[#CBD5E1]'
                            }`}
                          >
                            {r}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex gap-2">
                  <Button
                    variant="danger"
                    size="md"
                    onClick={() =>
                      commitScoringEvent({
                        batRuns: wicketType === 'run_out' ? runOutRuns : 0,
                        extras: 0,
                        extraType: 'none',
                        wicketType,
                        dismissedPlayerId: dismissedSide === 'striker' ? strikerId : nonStrikerId,
                        dismissedEnd: wicketType === 'run_out' ? dismissedEnd : null,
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

          {/* Quick-Mark Highlight Moments & Replay Capability Notice (Section E) */}
          {(() => {
            const visibleHighlights = sortHighlightsChronological(
              isRemoteMode ? highlights : localHighlights
            );
            return (
              <Card className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-white">
                    <Sparkles className="w-4 h-4 text-[#FBBF24]" aria-hidden="true" />
                    <h2 className="text-sm font-semibold">{t.markHighlightLabel}</h2>
                  </div>
                  <span className="font-mono text-[11px] text-[#94A3B8]">
                    {visibleHighlights.length} marked
                  </span>
                </div>

                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  {(
                    ['four', 'six', 'wicket', 'great_catch', 'run_out', 'custom'] as const
                  ).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      disabled={savingHighlight}
                      onClick={() => handleQuickMarkHighlight(cat)}
                      className="min-h-[40px] px-2.5 rounded-xl bg-[#0B1324] hover:bg-[#172542] border border-white/15 text-xs font-semibold text-white flex items-center justify-center gap-1 disabled:opacity-50"
                    >
                      <Bookmark className="w-3.5 h-3.5 text-[#FBBF24]" aria-hidden="true" />
                      <span>{HIGHLIGHT_CATEGORY_LABELS[cat].shortTag}</span>
                    </button>
                  ))}
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    maxLength={120}
                    value={customHighlightTitle}
                    onChange={(e) => setCustomHighlightTitle(e.target.value)}
                    placeholder="Optional custom moment note (then tap KEY)..."
                    className="flex-1 min-h-[40px] rounded-xl bg-[#0B1324] border border-white/15 px-3 text-xs text-white"
                  />
                </div>

                <p className="text-[11px] text-[#94A3B8] leading-relaxed">
                  {NO_EXTERNAL_REPLAY_CAPABILITY.supportsInstantReplay
                    ? 'External encoder replay enabled.'
                    : t.replayCapabilityNote}
                </p>

                {visibleHighlights.length > 0 && (
                  <ul className="divide-y divide-white/10 text-xs max-h-48 overflow-y-auto">
                    {visibleHighlights
                      .slice()
                      .reverse()
                      .map((hl) => (
                        <li key={hl.id} className="py-2 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <span className="font-mono font-bold text-[#FBBF24] mr-2">
                              {hl.over_index}.{hl.legal_ball_count}
                            </span>
                            <span className="text-white font-medium">{hl.title}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleVoidHighlight(hl.id)}
                            aria-label={`Remove highlight ${hl.title}`}
                            className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#FCA5A5] shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                  </ul>
                )}
              </Card>
            );
          })()}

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
      )}
    </div>
  );
};
