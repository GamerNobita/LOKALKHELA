import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Tv, Layers, Wifi, ChevronLeft, ChevronRight, Sparkles } from 'lucide-react';
import { SAMPLE_MATCHES } from '../data/sampleMatches';
import { useLanguage } from '../i18n/LanguageContext';
import { isSupabaseConfigured } from '../lib/supabase';
import {
  calculateMatchResult,
  formatDeliveryToken,
  type Delivery,
  type SuperOverInningsPair,
} from '../lib/scoring';
import {
  filterDeliveriesForCommentary,
  formatDismissalLabel,
  generateDeliveryCommentary,
  paginateSlice,
  type CommentaryFilter,
} from '../lib/matchHistory';
import {
  HIGHLIGHT_CATEGORY_LABELS,
  sortHighlightsChronological,
} from '../lib/highlights';
import { useMatchRealtime, mergeDeliveryIdempotently } from '../hooks/useMatchRealtime';
import {
  fetchPublicMatchCenter,
  type PublicMatchCenterData,
} from '../services/publicService';
import {
  fetchMatchStreamBundle,
  type MatchStreamBundle,
} from '../services/streamService';
import { fetchMatchHighlights } from '../services/highlightService';
import type { MatchHighlightRow } from '../types/database';
import { YouTubeLivePlayer } from '../components/stream/YouTubeLivePlayer';
import { BroadcastScoreOverlay } from '../components/stream/BroadcastScoreOverlay';
import {
  DEFAULT_OVERLAY_CONFIG,
  mapDbTotalsToOverlayData,
  mapSampleToOverlayData,
  parseOverlayConfig,
} from '../lib/overlay';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { SampleNotice } from '../components/ui/SampleNotice';
import { Skeleton } from '../components/ui/Skeleton';
import { PageMetadata } from '../components/seo/PageMetadata';

type MatchTab = 'scorecard' | 'commentary' | 'overs' | 'broadcast';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const LiveMatchPage: React.FC = () => {
  const { matchId } = useParams<{ matchId: string }>();
  const { language, t } = useLanguage();
  const [activeTab, setActiveTab] = useState<MatchTab>('scorecard');
  const [selectedInningsNum, setSelectedInningsNum] = useState<number | null>(null);
  const [commentaryFilter, setCommentaryFilter] = useState<CommentaryFilter>('all');
  const [commentaryPage, setCommentaryPage] = useState(1);
  const [showPlayerOverlay, setShowPlayerOverlay] = useState(true);

  const isLiveUuidMatch = isSupabaseConfigured && Boolean(matchId && UUID_REGEX.test(matchId));

  const [centerData, setCenterData] = useState<PublicMatchCenterData | null>(null);
  const [streamBundle, setStreamBundle] = useState<MatchStreamBundle>({
    session: null,
    destinations: [],
  });
  const [highlights, setHighlights] = useState<MatchHighlightRow[]>([]);
  const [dbLoading, setDbLoading] = useState<boolean>(isLiveUuidMatch);
  const [dbError, setDbError] = useState<string | null>(null);

  const loadLiveMatch = useCallback(async () => {
    if (!isLiveUuidMatch || !matchId) return;
    try {
      const [data, stream, hlList] = await Promise.all([
        fetchPublicMatchCenter(matchId),
        fetchMatchStreamBundle(matchId).catch(() => ({ session: null, destinations: [] })),
        fetchMatchHighlights(matchId).catch(() => []),
      ]);
      setCenterData(data);
      setStreamBundle(stream);
      setHighlights(hlList);
    } catch (err) {
      setDbError(err instanceof Error ? err.message : 'Unable to load live match data.');
    } finally {
      setDbLoading(false);
    }
  }, [isLiveUuidMatch, matchId]);

  useEffect(() => {
    loadLiveMatch();
  }, [loadLiveMatch]);

  const activeDbInnings = useMemo(() => {
    if (!centerData || centerData.innings.length === 0) return null;
    if (selectedInningsNum !== null) {
      const chosen = centerData.innings.find((i) => i.innings_number === selectedInningsNum);
      if (chosen) return chosen;
    }
    return (
      centerData.innings.find((i) => !i.is_completed) ??
      centerData.innings[centerData.innings.length - 1]
    );
  }, [centerData, selectedInningsNum]);

  const { connectionState: realtimeState } = useMatchRealtime({
    matchId: isLiveUuidMatch ? matchId : null,
    enabled: isLiveUuidMatch && Boolean(centerData?.match),
    onDeliveryChange: (incoming) => {
      setCenterData((prev) => {
        if (!prev) return prev;
        const currentList = prev.deliveriesByInnings[incoming.inningsId] ?? [];
        const updatedList = mergeDeliveryIdempotently(currentList, incoming);
        return {
          ...prev,
          deliveriesByInnings: {
            ...prev.deliveriesByInnings,
            [incoming.inningsId]: updatedList,
          },
        };
      });
      loadLiveMatch();
    },
    onInningsChange: loadLiveMatch,
    onMatchChange: loadLiveMatch,
    onStreamChange: loadLiveMatch,
    onSubstitutionChange: loadLiveMatch,
    onHighlightChange: loadLiveMatch,
    onResyncRequired: loadLiveMatch,
  });

  // Reset commentary page when switching innings or filter
  useEffect(() => {
    setCommentaryPage(1);
  }, [commentaryFilter, activeDbInnings?.id]);

  if (isLiveUuidMatch) {
    if (dbLoading) {
      return (
        <div className="space-y-4 py-4">
          <Skeleton className="h-10 w-48" />
          <Skeleton className="h-48 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      );
    }

    if (dbError || !centerData) {
      return (
        <Card className="max-w-lg mx-auto my-8 space-y-3">
          <h1 className="font-display text-2xl font-bold text-white">Match Unavailable</h1>
          <p className="text-sm text-[#94A3B8]">
            {dbError ?? 'This match does not exist or is not publicly visible.'}
          </p>
          <Link to="/matches" className="text-sm font-semibold text-[#22C55E] hover:underline">
            {t.allMatches}
          </Link>
        </Card>
      );
    }

    const {
      match,
      innings,
      deliveriesByInnings,
      totalsByInnings,
      players,
      squadMembers,
      substitutions,
      result,
    } = centerData;
    const playerName = (id: string) =>
      players.find((p) => p.id === id)?.full_name ?? id;
    const teamNameForId = (teamId: string) =>
      teamId === match.team_a_id ? match.team_a?.name ?? 'Team A' : match.team_b?.name ?? 'Team B';

    const regularInnings = innings.filter((i) => !i.is_super_over);
    const superOverInnings = innings.filter((i) => i.is_super_over);
    const superOverPairs: SuperOverInningsPair[] = [];
    if (superOverInnings.length > 0) {
      const rounds = Array.from(
        new Set(superOverInnings.map((i) => i.super_over_round ?? 1))
      ).sort((a, b) => a - b);
      for (const r of rounds) {
        const pair = superOverInnings.filter((i) => (i.super_over_round ?? 1) === r);
        const firstSo = pair[0];
        const secondSo = pair[1] ?? null;
        if (firstSo && totalsByInnings[firstSo.id]) {
          superOverPairs.push({
            team1Id: firstSo.batting_team_id,
            team1Name: teamNameForId(firstSo.batting_team_id),
            team2Id: firstSo.bowling_team_id,
            team2Name: teamNameForId(firstSo.bowling_team_id),
            innings1: totalsByInnings[firstSo.id],
            innings2: secondSo ? totalsByInnings[secondSo.id] ?? null : null,
          });
        }
      }
    }

    const computedMatchOutcome =
      regularInnings.length >= 2 && totalsByInnings[regularInnings[0].id]
        ? calculateMatchResult({
            team1Id: regularInnings[0].batting_team_id,
            team1Name: teamNameForId(regularInnings[0].batting_team_id),
            team2Id: regularInnings[0].bowling_team_id,
            team2Name: teamNameForId(regularInnings[0].bowling_team_id),
            innings1: totalsByInnings[regularInnings[0].id],
            innings2: totalsByInnings[regularInnings[1].id] ?? null,
            playersPerSide: match.players_per_side,
            isAbandoned: match.status === 'abandoned',
            superOvers: superOverPairs,
          })
        : null;

    const currentTotals = activeDbInnings ? totalsByInnings[activeDbInnings.id] ?? null : null;
    const currentDeliveries: Delivery[] = activeDbInnings
      ? deliveriesByInnings[activeDbInnings.id] ?? []
      : [];

    const filteredCommentary = filterDeliveriesForCommentary(
      currentDeliveries,
      commentaryFilter
    )
      .slice()
      .reverse();
    const pagedCommentary = paginateSlice(filteredCommentary, commentaryPage, 24);

    const currentOver = currentTotals?.overs.find(
      (o) => o.overIndex === currentTotals.oversCompleted
    );

    const battingTeamName =
      activeDbInnings?.batting_team_id === match.team_a_id
        ? match.team_a?.name ?? 'Team A'
        : match.team_b?.name ?? 'Team B';

    const matchJsonLd = {
      '@context': 'https://schema.org',
      '@type': 'SportsEvent',
      name: match.title,
      sport: 'Cricket',
      startDate: match.scheduled_at,
      location: {
        '@type': 'Place',
        name: match.venue,
      },
      competitor: [
        { '@type': 'SportsTeam', name: match.team_a?.name ?? 'Team A' },
        { '@type': 'SportsTeam', name: match.team_b?.name ?? 'Team B' },
      ],
    };

    return (
      <div className="space-y-6">
        <PageMetadata
          title={`${match.title} — Live Scorecard & Commentary | LocalKhela`}
          description={`Follow ${match.title} (${match.format_label}, ${match.overs_limit} overs) live scorecard, over history, and ball-by-ball commentary from ${match.venue}.`}
          canonicalPath={`/match/${match.id}`}
          jsonLd={matchJsonLd}
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            to="/matches"
            className="inline-flex items-center gap-2 min-h-[44px] text-sm font-medium text-[#CBD5E1] hover:text-white"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>{t.allMatches}</span>
          </Link>
          <div className="flex items-center gap-3 text-xs text-[#94A3B8]">
            <span>
              {match.tournament?.name ?? 'Local Match'} · {match.format_label} ({match.overs_limit} ov) · {match.venue}
            </span>
            <span className="inline-flex items-center gap-1 text-[#22C55E] font-medium">
              <Wifi className="w-3.5 h-3.5" aria-hidden="true" />
              {realtimeState}
            </span>
          </div>
        </div>

        {/* Video Embed Player (Independent of Scorecard speed) */}
        <div className="space-y-2.5">
          <YouTubeLivePlayer
            youtubeVideoId={streamBundle.session?.youtube_video_id}
            youtubeWatchUrl={streamBundle.session?.youtube_watch_url}
            facebookLiveUrl={streamBundle.session?.facebook_live_url}
            facebookPageName={
              streamBundle.destinations.find((d) => d.platform === 'facebook')
                ?.facebook_page_name ?? null
            }
            status={streamBundle.session?.status ?? 'planned'}
            qualityProfile={streamBundle.session?.selected_quality_profile ?? '720p'}
            broadcastNotes={streamBundle.session?.broadcast_notes}
          />

          <div className="rounded-xl bg-[#111C33] border border-white/10 p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-white">Website Player Overlay</p>
                <p className="text-[11px] text-[#94A3B8]">
                  Displays inside LocalKhela only — does not burn graphics into YouTube/Facebook streams unless your encoder uses the `/overlay` source.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setShowPlayerOverlay((prev) => !prev)}
              >
                {showPlayerOverlay ? 'Hide Overlay' : 'Show Overlay'}
              </Button>
            </div>
            {showPlayerOverlay && (
              <BroadcastScoreOverlay
                data={mapDbTotalsToOverlayData({
                  match,
                  activeInnings: activeDbInnings,
                  totals: currentTotals,
                  players,
                  innings,
                  totalsByInnings,
                  substitutions,
                  resultSummary:
                    result?.result_summary ?? computedMatchOutcome?.summary ?? null,
                })}
                config={{
                  ...parseOverlayConfig(streamBundle.session?.overlay_config),
                  layout: 'compact',
                }}
              />
            )}
          </div>
        </div>

        {/* Main Match Score Header */}
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[#22C55E]">
              {match.status.toUpperCase()} · {match.players_per_side}/side
              {currentTotals?.isPowerplayActive ? ` · ${t.powerplayActiveLabel}` : ''}
            </span>
            {match.toss_winner_team_id && (
              <span className="text-[#94A3B8]">
                Toss:{' '}
                {match.toss_winner_team_id === match.team_a_id
                  ? match.team_a?.name
                  : match.team_b?.name}{' '}
                ({match.toss_decision ?? 'bat'})
              </span>
            )}
          </div>

          <div className="space-y-2.5">
            {innings.length === 0 ? (
              <div className="flex items-baseline justify-between gap-4">
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
                  {match.title}
                </h1>
                <span className="text-sm text-[#94A3B8]">Match not started yet</span>
              </div>
            ) : (
              innings.map((inn) => {
                const tot = totalsByInnings[inn.id];
                const tName =
                  inn.batting_team_id === match.team_a_id
                    ? match.team_a?.name ?? 'Team A'
                    : match.team_b?.name ?? 'Team B';
                const label = inn.is_super_over
                  ? `${t.superOverLabel}${
                      inn.super_over_round && inn.super_over_round > 1
                        ? ` #${inn.super_over_round}`
                        : ''
                    } — ${tName}`
                  : tName;
                const isSelected = activeDbInnings?.id === inn.id;
                return (
                  <div key={inn.id} className="flex items-center justify-between gap-4">
                    <span
                      className={`text-base sm:text-xl font-bold ${
                        isSelected ? 'text-white' : 'text-[#CBD5E1]'
                      }`}
                    >
                      {label}
                    </span>
                    <span className="font-mono tabular-nums text-xl sm:text-2xl font-bold text-white">
                      {tot ? `${tot.totalRuns}/${tot.wickets} (${tot.oversDisplay})` : '0/0 (0.0)'}
                    </span>
                  </div>
                );
              })
            )}
          </div>

          {result?.result_summary ||
          (computedMatchOutcome &&
            (computedMatchOutcome.status === 'completed' || computedMatchOutcome.isTied)) ? (
            <p className="text-sm font-semibold text-[#4ADE80] pt-2 border-t border-white/10">
              {result?.result_summary ?? computedMatchOutcome?.summary}
            </p>
          ) : (
            currentTotals && (
              <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm font-mono tabular-nums text-[#CBD5E1]">
                <span>CRR {currentTotals.currentRunRate.toFixed(2)}</span>
                {currentTotals.requiredRuns !== null && (
                  <span className="text-[#4ADE80] font-sans font-medium">
                    {battingTeamName} need {currentTotals.requiredRuns} off {currentTotals.remainingBalls}b
                    {currentTotals.requiredRunRate !== null
                      ? ` (RRR ${currentTotals.requiredRunRate.toFixed(2)})`
                      : ''}
                  </span>
                )}
                <span>
                  Extras {currentTotals.extras.total} (W:{currentTotals.extras.wides}, NB:
                  {currentTotals.extras.noBalls}, B:{currentTotals.extras.byes}, LB:
                  {currentTotals.extras.legByes})
                </span>
              </div>
            )
          )}
        </Card>

        {/* Innings Switcher when 2 or more innings exist */}
        {innings.length > 1 && (
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#111C33] border border-white/10">
            {innings.map((inn) => {
              const tName =
                inn.batting_team_id === match.team_a_id
                  ? match.team_a?.short_name ?? 'Team A'
                  : match.team_b?.short_name ?? 'Team B';
              const active = activeDbInnings?.id === inn.id;
              return (
                <button
                  key={inn.id}
                  type="button"
                  onClick={() => setSelectedInningsNum(inn.innings_number)}
                  className={`min-h-[40px] px-4 rounded-lg text-xs font-semibold transition-colors ${
                    active ? 'bg-[#15803D] text-white' : 'text-[#94A3B8] hover:text-white'
                  }`}
                >
                  {inn.is_super_over ? `${t.superOverLabel} (${tName})` : `${t.inningsLabel} ${inn.innings_number} (${tName})`}
                </button>
              );
            })}
          </div>
        )}

        {/* Current Over Strip */}
        {currentOver && currentOver.deliveries.length > 0 && (
          <Card className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">{t.thisOver}</h2>
              <span className="text-xs font-mono text-[#94A3B8]">
                Over {currentOver.overNumber} · {currentOver.runs} runs
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {currentOver.deliveries.map((d) => (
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
                  {formatDeliveryToken(d)}
                </span>
              ))}
            </div>
          </Card>
        )}

        {/* 4-Tab Match Details Switcher */}
        <div
          role="tablist"
          aria-label="Match details tabs"
          className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-xl bg-[#111C33] border border-white/10"
        >
          {(
            [
              { id: 'scorecard', label: 'Scorecard' },
              { id: 'commentary', label: t.ballByBall },
              { id: 'overs', label: t.overHistory },
              { id: 'broadcast', label: 'Broadcast' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-[44px] px-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                activeTab === tab.id
                  ? 'bg-[#15803D] text-white'
                  : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {activeTab === 'scorecard' && currentTotals && (
          <div className="space-y-6">
            <Card padded={false} className="overflow-hidden">
              <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-white">{t.battingScorecard}</h2>
                <span className="text-xs text-[#94A3B8]">{battingTeamName}</span>
              </div>
              {Object.keys(currentTotals.batters).length === 0 ? (
                <p className="p-4 text-sm text-[#94A3B8]">No batting deliveries recorded yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs sm:text-sm">
                    <thead className="text-[11px] text-[#94A3B8] border-b border-white/10">
                      <tr>
                        <th className="py-2.5 px-4 font-medium">Batter</th>
                        <th className="py-2.5 px-2 text-right font-medium">R</th>
                        <th className="py-2.5 px-2 text-right font-medium">B</th>
                        <th className="py-2.5 px-2 text-right font-medium">4s</th>
                        <th className="py-2.5 px-2 text-right font-medium">6s</th>
                        <th className="py-2.5 px-4 text-right font-medium">SR</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {Object.values(currentTotals.batters).map((b) => (
                        <tr key={b.playerId}>
                          <td className="py-2.5 px-4">
                            <Link
                              to={`/players/${b.playerId}`}
                              className="font-medium text-white hover:text-[#4ADE80]"
                            >
                              {playerName(b.playerId)}
                              {currentTotals.activeStrikerId === b.playerId && !b.isOut ? ' *' : ''}
                            </Link>
                            <p className="text-[11px] text-[#94A3B8]">
                              {formatDismissalLabel(b, currentTotals.fallOfWickets, playerName)}
                            </p>
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums font-bold text-white">
                            {b.runs}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[#CBD5E1]">
                            {b.balls}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[#CBD5E1]">
                            {b.fours}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[#CBD5E1]">
                            {b.sixes}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#94A3B8]">
                            {b.strikeRate.toFixed(1)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            <Card padded={false} className="overflow-hidden">
              <div className="px-4 py-3 border-b border-white/10">
                <h2 className="text-sm font-semibold text-white">{t.bowlingFigures}</h2>
              </div>
              {Object.keys(currentTotals.bowlers).length === 0 ? (
                <p className="p-4 text-sm text-[#94A3B8]">No bowling deliveries recorded yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs sm:text-sm">
                    <thead className="text-[11px] text-[#94A3B8] border-b border-white/10">
                      <tr>
                        <th className="py-2.5 px-4 font-medium">Bowler</th>
                        <th className="py-2.5 px-2 text-right font-medium">O</th>
                        <th className="py-2.5 px-2 text-right font-medium">M</th>
                        <th className="py-2.5 px-2 text-right font-medium">R</th>
                        <th className="py-2.5 px-2 text-right font-medium">W</th>
                        <th className="py-2.5 px-4 text-right font-medium">ECO</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {Object.values(currentTotals.bowlers).map((bw) => (
                        <tr key={bw.playerId}>
                          <td className="py-2.5 px-4 font-medium text-white">
                            <Link
                              to={`/players/${bw.playerId}`}
                              className="hover:text-[#4ADE80]"
                            >
                              {playerName(bw.playerId)}
                            </Link>
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[#CBD5E1]">
                            {bw.oversDisplay}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[#CBD5E1]">
                            {bw.maidens}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[#CBD5E1]">
                            {bw.runsConceded}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums font-bold text-[#22C55E]">
                            {bw.wickets}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#94A3B8]">
                            {bw.economy.toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            {/* Fall of Wickets & Partnerships */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <Card className="space-y-3">
                <h2 className="text-sm font-semibold text-white">{t.fallOfWickets}</h2>
                {currentTotals.fallOfWickets.length === 0 ? (
                  <p className="text-xs text-[#94A3B8]">No wickets lost in this innings.</p>
                ) : (
                  <ul className="divide-y divide-white/10 text-xs">
                    {currentTotals.fallOfWickets.map((fow) => (
                      <li key={fow.wicketNumber} className="py-2 flex items-center justify-between gap-3">
                        <span className="font-mono font-bold text-[#F87171]">
                          {fow.wicketNumber}-{fow.score} ({fow.oversDisplay} ov)
                        </span>
                        <span className="text-[#CBD5E1]">
                          {playerName(fow.dismissedPlayerId)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>

              <Card className="space-y-3">
                <h2 className="text-sm font-semibold text-white">{t.partnerships}</h2>
                {currentTotals.partnerships.length === 0 ? (
                  <p className="text-xs text-[#94A3B8]">No partnerships recorded yet.</p>
                ) : (
                  <ul className="divide-y divide-white/10 text-xs">
                    {currentTotals.partnerships.map((p) => (
                      <li key={p.wicketIndex} className="py-2 flex items-center justify-between gap-3">
                        <span className="text-[#CBD5E1] truncate">
                          {playerName(p.batter1Id)} &amp; {playerName(p.batter2Id)}
                          {p.isUnbroken ? ' *' : ''}
                        </span>
                        <span className="font-mono tabular-nums font-semibold text-white shrink-0">
                          {p.runs} ({p.balls}b)
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>

            {(squadMembers.length > 0 || substitutions.length > 0) && (
              <Card className="space-y-4">
                <h2 className="text-sm font-semibold text-white">{t.impactSubHistoryTitle}</h2>

                {substitutions.length > 0 ? (
                  <ul className="divide-y divide-white/10 text-xs">
                    {substitutions.map((sub) => (
                      <li
                        key={sub.id}
                        className={`py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 ${
                          sub.is_voided ? 'opacity-60' : ''
                        }`}
                      >
                        <div className="text-[#CBD5E1] space-y-0.5">
                          <p className={sub.is_voided ? 'line-through' : ''}>
                            <span className="font-semibold text-white">
                              {teamNameForId(sub.team_id)}:
                            </span>{' '}
                            {playerName(sub.player_out_id)} →{' '}
                            <span className="text-[#4ADE80] font-semibold">
                              {playerName(sub.player_in_id)}
                            </span>
                            {sub.reason ? ` (${sub.reason})` : ''}
                          </p>
                          {sub.is_voided && (
                            <p className="text-[11px] text-[#FCA5A5]">
                              Correction / Voided: {sub.void_reason ?? 'Accidental substitution reversed'}
                            </p>
                          )}
                        </div>
                        <span className="font-mono text-[#94A3B8] shrink-0">
                          Over {sub.over_index}.{sub.legal_ball_count}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-[#94A3B8]">No Impact Player substitutions made yet.</p>
                )}

                {squadMembers.some(
                  (m) => m.squad_role === 'impact_candidate' || m.squad_role === 'impact_in'
                ) && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-white/10 text-xs">
                    {[
                      { id: match.team_a_id, name: match.team_a?.name ?? 'Team A' },
                      { id: match.team_b_id, name: match.team_b?.name ?? 'Team B' },
                    ].map((tm) => {
                      const candidates = squadMembers.filter(
                        (m) =>
                          m.team_id === tm.id &&
                          (m.squad_role === 'impact_candidate' || m.squad_role === 'impact_in')
                      );
                      if (candidates.length === 0) return null;
                      return (
                        <div key={tm.id} className="space-y-1">
                          <p className="font-semibold text-[#CBD5E1]">
                            {tm.name} — {t.impactCandidatesLabel}
                          </p>
                          <p className="text-[#94A3B8]">
                            {candidates
                              .map(
                                (c) =>
                                  `${playerName(c.player_id)}${
                                    c.squad_role === 'impact_in' ? ' (Subbed In)' : ''
                                  }`
                              )
                              .join(', ')}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>
            )}

            {/* Match Highlights Timeline (Section E) */}
            {(() => {
              const sortedHighlights = sortHighlightsChronological(highlights);
              return (
                <Card className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-white">
                      <Sparkles className="w-4 h-4 text-[#FBBF24]" aria-hidden="true" />
                      <h2 className="text-sm font-semibold">{t.highlightsTitle}</h2>
                    </div>
                    <span className="font-mono text-xs text-[#94A3B8]">
                      {sortedHighlights.length}
                    </span>
                  </div>
                  {sortedHighlights.length === 0 ? (
                    <p className="text-xs text-[#94A3B8]">{t.replayCapabilityNote}</p>
                  ) : (
                    <>
                      <ul className="divide-y divide-white/10 text-xs">
                        {sortedHighlights.map((hl) => (
                          <li key={hl.id} className="py-2.5 flex items-start justify-between gap-3">
                            <div className="space-y-0.5 min-w-0">
                              <p className="font-semibold text-white">
                                <span className="font-mono text-[#FBBF24] mr-2">
                                  {hl.over_index}.{hl.legal_ball_count}
                                </span>
                                <span className="px-1.5 py-0.5 rounded bg-[#172542] text-[10px] font-mono text-[#FDE68A] mr-2">
                                  {HIGHLIGHT_CATEGORY_LABELS[hl.category].shortTag}
                                </span>
                                {hl.title}
                              </p>
                              {hl.notes && <p className="text-[#94A3B8]">{hl.notes}</p>}
                            </div>
                            <span className="font-mono text-[11px] text-[#94A3B8] shrink-0">
                              {new Date(hl.event_timestamp).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </li>
                        ))}
                      </ul>
                      <p className="text-[11px] text-[#94A3B8] pt-2 border-t border-white/10">
                        {t.replayCapabilityNote}
                      </p>
                    </>
                  )}
                </Card>
              );
            })()}
          </div>
        )}

        {activeTab === 'commentary' && (
          <Card className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-white">{t.ballByBall}</h2>
              <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#0B1324] border border-white/10">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'highlights', label: '4s / 6s / W' },
                    { id: 'extras', label: 'Extras' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setCommentaryFilter(f.id)}
                    className={`min-h-[34px] px-3 rounded-lg text-xs font-medium ${
                      commentaryFilter === f.id
                        ? 'bg-[#15803D] text-white'
                        : 'text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {pagedCommentary.items.length === 0 ? (
              <p className="text-sm text-[#94A3B8]">No deliveries match this commentary filter.</p>
            ) : (
              <>
                <ul className="divide-y divide-white/10">
                  {pagedCommentary.items.map((d) => {
                    const line = generateDeliveryCommentary(d, playerName, language);
                    return (
                      <li
                        key={d.idempotencyKey}
                        className="py-3 first:pt-0 last:pb-0 flex items-start gap-3"
                      >
                        <span className="font-mono tabular-nums text-xs font-bold text-[#22C55E] min-w-[44px] pt-0.5">
                          {line.overBall}
                        </span>
                        <div className="space-y-0.5 min-w-0">
                          <span className="text-xs font-semibold text-white">
                            [{line.token}] {line.headline}
                          </span>
                          <p className="text-xs sm:text-sm text-[#CBD5E1] leading-relaxed">
                            {line.detail}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ul>

                {pagedCommentary.totalPages > 1 && (
                  <div className="pt-3 border-t border-white/10 flex items-center justify-between">
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!pagedCommentary.hasPrev}
                      onClick={() => setCommentaryPage((p) => p - 1)}
                    >
                      <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                      <span>{t.previousPage}</span>
                    </Button>
                    <span className="font-mono text-xs text-[#94A3B8]">
                      {pagedCommentary.page} / {pagedCommentary.totalPages}
                    </span>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!pagedCommentary.hasNext}
                      onClick={() => setCommentaryPage((p) => p + 1)}
                    >
                      <span>{t.nextPage}</span>
                      <ChevronRight className="w-4 h-4" aria-hidden="true" />
                    </Button>
                  </div>
                )}
              </>
            )}
          </Card>
        )}

        {activeTab === 'overs' && currentTotals && (
          <Card className="space-y-4">
            <h2 className="text-sm font-semibold text-white">{t.overHistory}</h2>
            {currentTotals.overs.length === 0 ? (
              <p className="text-sm text-[#94A3B8]">No completed or active overs yet.</p>
            ) : (
              <ul className="divide-y divide-white/10">
                {currentTotals.overs
                  .slice()
                  .reverse()
                  .map((ov) => {
                    const bowlerId = ov.deliveries[ov.deliveries.length - 1]?.bowlerId;
                    return (
                      <li key={ov.overIndex} className="py-3 first:pt-0 last:pb-0 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-white">
                            Over {ov.overNumber}
                            {bowlerId ? ` · ${playerName(bowlerId)}` : ''}
                          </span>
                          <span className="font-mono tabular-nums text-[#22C55E] font-bold">
                            {ov.runs} runs · {ov.wickets} wkt
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {ov.deliveries.map((d) => (
                            <span
                              key={d.idempotencyKey}
                              className="min-w-[34px] h-8 px-2 rounded-lg bg-[#0B1324] border border-white/10 font-mono text-xs font-semibold text-[#E2E8F0] flex items-center justify-center"
                            >
                              {formatDeliveryToken(d)}
                            </span>
                          ))}
                        </div>
                      </li>
                    );
                  })}
              </ul>
            )}
          </Card>
        )}

        {activeTab === 'broadcast' && (() => {
          const fbDest = streamBundle.destinations.find((d) => d.platform === 'facebook');
          return (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <Card className="space-y-3">
                <div className="flex items-center gap-2 text-white">
                  <Tv className="w-5 h-5 text-[#22C55E]" aria-hidden="true" />
                  <h2 className="text-sm font-semibold">Direct External Broadcast Status</h2>
                </div>
                <p className="text-xs sm:text-sm text-[#94A3B8] leading-relaxed">
                  Profile: {streamBundle.session?.selected_quality_profile ?? '720p'} · Status:{' '}
                  {(streamBundle.session?.status ?? 'planned').toUpperCase()}
                  {fbDest?.facebook_page_name ? ` · Facebook Page: ${fbDest.facebook_page_name}` : ''}. The Match Owner&apos;s external mobile encoder pushes direct RTMPS to their own YouTube channel and/or own Facebook Page without LocalKhela relaying video.
                </p>
              </Card>
            <Card className="space-y-3">
              <div className="flex items-center gap-2 text-white">
                <Layers className="w-5 h-5 text-[#22C55E]" aria-hidden="true" />
                <h2 className="text-sm font-semibold">Broadcast Score Overlay</h2>
              </div>
              <p className="text-xs sm:text-sm text-[#94A3B8] leading-relaxed">
                External Android encoders with web-view / browser-source support can load the transparent overlay route directly over camera video, or use chroma-key green if transparency is unsupported.
              </p>
              <div className="flex flex-wrap gap-2">
                <Link
                  to={`/overlay/${match.id}`}
                  className="inline-flex items-center justify-center min-h-[44px] px-4 rounded-xl bg-[#15803D] text-white text-xs font-semibold hover:bg-[#166534]"
                >
                  Open Transparent Overlay
                </Link>
                <Link
                  to={`/overlay/${match.id}?bg=chroma`}
                  className="inline-flex items-center justify-center min-h-[44px] px-4 rounded-xl bg-[#0B1324] border border-white/15 text-[#CBD5E1] text-xs font-semibold hover:text-white"
                >
                  Chroma Green Overlay
                </Link>
              </div>
              </Card>
            </div>
          );
        })()}
      </div>
    );
  }

  // Sample fallback view when Supabase is not configured or viewing a sample fixture slug
  const match =
    SAMPLE_MATCHES.find((m) => m.id === matchId) ?? SAMPLE_MATCHES[0];

  const sampleJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'SportsEvent',
    name: `${match.teamA.name} vs ${match.teamB.name}`,
    sport: 'Cricket',
    location: { '@type': 'Place', name: match.venue },
  };

  return (
    <div className="space-y-6">
      <PageMetadata
        title={`${match.teamA.name} vs ${match.teamB.name} | LocalKhela`}
        description={`${match.tournamentName} (${match.formatLabel}) at ${match.venue}. ${match.statusNote}`}
        canonicalPath={`/match/${match.id}`}
        jsonLd={sampleJsonLd}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/matches"
          className="inline-flex items-center gap-2 min-h-[44px] text-sm font-medium text-[#CBD5E1] hover:text-white"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>{t.allMatches}</span>
        </Link>
        <span className="text-xs text-[#94A3B8]">
          {match.tournamentName} · {match.formatLabel} · {match.venue}
        </span>
      </div>

      <SampleNotice title={t.sampleBannerTitle} description={t.sampleBannerDesc} />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 space-y-4">
          <YouTubeLivePlayer
            youtubeVideoId={null}
            youtubeWatchUrl={null}
            facebookLiveUrl={null}
            status={match.status === 'live' ? 'waiting' : match.status === 'completed' ? 'ended' : 'planned'}
            qualityProfile="720p"
            broadcastNotes="Sample fixture mode — configure a real YouTube Live video ID and your own Facebook Page watch link in Match Hub once Supabase is connected."
          />

          <div className="rounded-xl bg-[#111C33] border border-white/10 p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-white">Website Player Overlay</p>
                <p className="text-[11px] text-[#94A3B8]">
                  Displays inside LocalKhela only — external Android encoders must add{' '}
                  <Link to={`/overlay/${match.id}`} className="text-[#4ADE80] underline">
                    /overlay/{match.id}
                  </Link>{' '}
                  as a browser source to show graphics on YouTube/Facebook.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setShowPlayerOverlay((prev) => !prev)}
              >
                {showPlayerOverlay ? 'Hide Overlay' : 'Show Overlay'}
              </Button>
            </div>
            {showPlayerOverlay && (
              <BroadcastScoreOverlay
                data={mapSampleToOverlayData(match)}
                config={{
                  ...DEFAULT_OVERLAY_CONFIG,
                  layout: 'compact',
                }}
              />
            )}
          </div>

          <Card className="space-y-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#22C55E]">
                {match.status.toUpperCase()} · Sample Match Center
              </span>
              <span className="text-[#94A3B8]">{match.tossNote}</span>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between gap-4">
                <span className="text-base font-medium text-[#CBD5E1]">
                  {match.teamA.name}
                </span>
                <span className="font-mono tabular-nums text-lg font-semibold text-[#CBD5E1]">
                  {typeof match.teamA.runs === 'number'
                    ? `${match.teamA.runs}/${match.teamA.wickets} (${match.teamA.overs})`
                    : 'Yet to bat'}
                </span>
              </div>

              <div className="flex items-center justify-between gap-4">
                <span className="text-xl sm:text-2xl font-bold text-white">
                  {match.teamB.name}
                </span>
                <span className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-white">
                  {typeof match.teamB.runs === 'number'
                    ? `${match.teamB.runs}/${match.teamB.wickets} (${match.teamB.overs})`
                    : 'Yet to bat'}
                </span>
              </div>
            </div>

            <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm">
              <span className="font-medium text-[#4ADE80]">{match.statusNote}</span>
              <div className="flex items-center gap-4 font-mono tabular-nums text-[#CBD5E1]">
                {match.target && <span>Target {match.target}</span>}
                {match.currentRunRate && <span>CRR {match.currentRunRate.toFixed(2)}</span>}
                {match.requiredRunRate && <span>RRR {match.requiredRunRate.toFixed(2)}</span>}
              </div>
            </div>
          </Card>
        </div>

        <div className="lg:col-span-5 space-y-4">
          {match.currentOverBalls.length > 0 && (
            <Card className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white">{t.thisOver}</h3>
                <span className="text-xs font-mono text-[#94A3B8]">
                  Over {Math.floor(Number(match.teamB.overs ?? 0)) + 1}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {match.currentOverBalls.map((ball, idx) => (
                  <span
                    key={`${ball.label}-${idx}`}
                    className={`w-10 h-10 rounded-xl font-mono tabular-nums text-xs font-bold flex items-center justify-center border ${
                      ball.isBoundary
                        ? 'bg-[#15803D] border-[#22C55E] text-white'
                        : ball.isWicket
                        ? 'bg-[#991B1B] border-[#F87171] text-white'
                        : ball.isExtra
                        ? 'bg-[#1E3259] border-[#60A5FA]/40 text-[#93C5FD]'
                        : 'bg-[#0B1324] border-white/10 text-[#E2E8F0]'
                    }`}
                  >
                    {ball.label}
                  </span>
                ))}
              </div>
            </Card>
          )}

          <div
            role="tablist"
            aria-label="Match details tabs"
            className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#111C33] border border-white/10"
          >
            {(
              [
                { id: 'scorecard', label: 'Scorecard' },
                { id: 'commentary', label: 'Commentary' },
                { id: 'overs', label: 'Over History' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[44px] px-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                  activeTab === tab.id
                    ? 'bg-[#15803D] text-white'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {activeTab === 'scorecard' && (
            <div className="space-y-4">
              <Card padded={false} className="overflow-hidden">
                <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-white">{t.battingScorecard}</h3>
                  <span className="text-xs text-[#94A3B8]">{match.teamB.name}</span>
                </div>
                {match.batters.length === 0 ? (
                  <p className="p-4 text-sm text-[#94A3B8]">Innings has not started in this sample fixture.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs sm:text-sm">
                      <thead className="text-[11px] text-[#94A3B8] border-b border-white/10">
                        <tr>
                          <th className="py-2.5 px-4 font-medium">Batter</th>
                          <th className="py-2.5 px-2 text-right font-medium">R</th>
                          <th className="py-2.5 px-2 text-right font-medium">B</th>
                          <th className="py-2.5 px-2 text-right font-medium">4s</th>
                          <th className="py-2.5 px-2 text-right font-medium">6s</th>
                          <th className="py-2.5 px-4 text-right font-medium">SR</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {match.batters.map((b) => (
                          <tr key={b.id}>
                            <td className="py-2.5 px-4">
                              <Link
                                to={`/players/${b.id}`}
                                className="font-medium text-white hover:text-[#4ADE80]"
                              >
                                {b.name}
                                {b.isStriker ? ' *' : ''}
                              </Link>
                              <p className="text-[11px] text-[#94A3B8]">
                                {b.dismissal ?? 'not out'}
                              </p>
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono tabular-nums font-bold text-white">
                              {b.runs}
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[#CBD5E1]">
                              {b.balls}
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[#CBD5E1]">
                              {b.fours}
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[#CBD5E1]">
                              {b.sixes}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#94A3B8]">
                              {b.strikeRate.toFixed(1)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>

              <Card padded={false} className="overflow-hidden">
                <div className="px-4 py-3 border-b border-white/10">
                  <h3 className="text-sm font-semibold text-white">{t.bowlingFigures}</h3>
                </div>
                {match.bowlers.length === 0 ? (
                  <p className="p-4 text-sm text-[#94A3B8]">No bowling figures recorded yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs sm:text-sm">
                      <thead className="text-[11px] text-[#94A3B8] border-b border-white/10">
                        <tr>
                          <th className="py-2.5 px-4 font-medium">Bowler</th>
                          <th className="py-2.5 px-2 text-right font-medium">O</th>
                          <th className="py-2.5 px-2 text-right font-medium">M</th>
                          <th className="py-2.5 px-2 text-right font-medium">R</th>
                          <th className="py-2.5 px-2 text-right font-medium">W</th>
                          <th className="py-2.5 px-4 text-right font-medium">ECO</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {match.bowlers.map((bw) => (
                          <tr key={bw.id}>
                            <td className="py-2.5 px-4 font-medium text-white">
                              <Link
                                to={`/players/${bw.id}`}
                                className="hover:text-[#4ADE80]"
                              >
                                {bw.name}
                              </Link>
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[#CBD5E1]">
                              {bw.overs}
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[#CBD5E1]">
                              {bw.maidens}
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[#CBD5E1]">
                              {bw.runs}
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono tabular-nums font-bold text-[#22C55E]">
                              {bw.wickets}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#94A3B8]">
                              {bw.economy.toFixed(2)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            </div>
          )}

          {activeTab === 'commentary' && (
            <Card className="space-y-4">
              <h3 className="text-sm font-semibold text-white">{t.ballByBall}</h3>
              {match.commentary.length === 0 ? (
                <p className="text-sm text-[#94A3B8]">No commentary entries in this sample fixture.</p>
              ) : (
                <ul className="divide-y divide-white/10">
                  {match.commentary.map((c) => (
                    <li key={c.id} className="py-3 first:pt-0 last:pb-0 flex items-start gap-3">
                      <span className="font-mono tabular-nums text-xs font-bold text-[#22C55E] min-w-[44px] pt-0.5">
                        {c.overBall}
                      </span>
                      <div className="space-y-1 min-w-0">
                        <span className="text-xs font-semibold text-white">
                          Event: {c.eventLabel}
                        </span>
                        <p className="text-xs sm:text-sm text-[#CBD5E1] leading-relaxed">
                          {c.text}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}

          {activeTab === 'overs' && (
            <Card className="space-y-3">
              <div className="flex items-center gap-2 text-white">
                <Layers className="w-5 h-5 text-[#22C55E]" aria-hidden="true" />
                <h3 className="text-sm font-semibold">{t.overHistory}</h3>
              </div>
              {match.currentOverBalls.length === 0 ? (
                <p className="text-xs text-[#94A3B8]">No over-by-over ball data in this sample fixture.</p>
              ) : (
                <div className="space-y-2">
                  <p className="text-xs text-[#CBD5E1]">Latest Active Over</p>
                  <div className="flex flex-wrap gap-2">
                    {match.currentOverBalls.map((b, i) => (
                      <span
                        key={`${b.label}-${i}`}
                        className="min-w-[36px] h-9 px-2 rounded-lg bg-[#0B1324] border border-white/10 font-mono text-xs text-white flex items-center justify-center"
                      >
                        {b.label}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </Card>
          )}
        </div>
      </div>
    </div>
  );
};
