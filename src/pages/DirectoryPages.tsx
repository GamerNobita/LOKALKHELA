import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Mail, MapPin, Search, ShieldCheck, Trophy, User, Users } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { computeTournamentStandings } from '../lib/matchHistory';
import { formatOvers } from '../lib/scoring';
import {
  fetchPublicPlayersDirectory,
  fetchPublicPlayerProfile,
  fetchPublicTeamDetail,
  fetchPublicTeamsDirectory,
  fetchPublicTournamentDetail,
  fetchPublicTournamentsDirectory,
  searchPublicDirectory,
  type PlayerCareerStats,
  type PublicMatchCardModel,
} from '../services/publicService';
import type { MatchRow, PlayerRow, TeamRow, TournamentRow } from '../types/database';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';
import { SampleNotice } from '../components/ui/SampleNotice';
import { Skeleton } from '../components/ui/Skeleton';
import { MatchSummaryCard } from '../components/cricket/MatchSummaryCard';
import { PageMetadata } from '../components/seo/PageMetadata';

function formatPlayingRole(role?: PlayerRow['playing_role']): string | null {
  if (!role) return null;
  if (role === 'all_rounder') return 'All-Rounder';
  if (role === 'wicket_keeper') return 'Wicket-Keeper';
  if (role === 'batter') return 'Batter';
  if (role === 'bowler') return 'Bowler';
  return null;
}

export const TournamentsPage: React.FC = () => {
  const { t } = useLanguage();
  const [tournaments, setTournaments] = useState<TournamentRow[]>([]);
  const [isSampleData, setIsSampleData] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetchPublicTournamentsDirectory()
      .then((res) => {
        if (!active) return;
        setTournaments(res.tournaments);
        setIsSampleData(res.isSampleData);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="space-y-6">
      <PageMetadata
        title="Cricket Tournaments & Standings | LocalKhela"
        description="Explore local and community cricket tournaments, overs formats, schedules, and points standings on LocalKhela."
        canonicalPath="/tournaments"
      />

      <h1 className="font-display text-3xl sm:text-4xl font-bold text-white">{t.tournaments}</h1>
      {isSampleData && (
        <SampleNotice title={t.sampleBannerTitle} description={t.sampleBannerDesc} />
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-32 w-full" />
          ))}
        </div>
      ) : tournaments.length === 0 ? (
        <Card className="text-sm text-[#94A3B8]">No public tournaments published yet.</Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {tournaments.map((tourney) => (
            <Link key={tourney.id} to={`/tournaments/${tourney.id}`} className="block group">
              <Card interactive className="space-y-2 h-full">
                <div className="flex items-center justify-between text-xs text-[#22C55E] font-semibold">
                  <span>{tourney.season_label}</span>
                  <Trophy className="w-4 h-4" aria-hidden="true" />
                </div>
                <h2 className="text-lg font-bold text-white group-hover:text-[#4ADE80]">
                  {tourney.name}
                </h2>
                <p className="text-xs text-[#94A3B8]">
                  {tourney.format_label} · {tourney.default_overs_limit} ov ·{' '}
                  {tourney.default_players_per_side}/side
                </p>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
};

export const TournamentDetailPage: React.FC = () => {
  const { tournamentId } = useParams<{ tournamentId: string }>();
  const { t } = useLanguage();
  const [tournament, setTournament] = useState<TournamentRow | null>(null);
  const [matches, setMatches] = useState<MatchRow[]>([]);
  const [resultsByMatchId, setResultsByMatchId] = useState<
    Record<string, { winner_team_id: string | null; is_abandoned: boolean; result_summary: string }>
  >({});
  const [isSampleData, setIsSampleData] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!tournamentId) return;
    let active = true;
    fetchPublicTournamentDetail(tournamentId)
      .then((res) => {
        if (!active) return;
        setTournament(res.tournament);
        setMatches(res.matches);
        setResultsByMatchId(res.resultsByMatchId);
        setIsSampleData(res.isSampleData);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [tournamentId]);

  const standings = useMemo(
    () => computeTournamentStandings(matches, resultsByMatchId),
    [matches, resultsByMatchId]
  );

  if (loading) {
    return <Skeleton className="h-48 w-full" />;
  }

  if (!tournament) {
    return (
      <Card className="max-w-lg mx-auto my-8 space-y-3">
        <h1 className="font-display text-2xl font-bold text-white">Tournament Not Found</h1>
        <Link to="/tournaments" className="text-sm font-semibold text-[#22C55E] hover:underline">
          Back to {t.tournaments}
        </Link>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <PageMetadata
        title={`${tournament.name} — Schedule & Standings | LocalKhela`}
        description={`${tournament.name} (${tournament.format_label}) fixtures, results, and team standings.`}
        canonicalPath={`/tournaments/${tournament.id}`}
      />

      <Link
        to="/tournaments"
        className="inline-flex items-center gap-2 min-h-[44px] text-sm text-[#CBD5E1] hover:text-white"
      >
        <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        <span>{t.tournaments}</span>
      </Link>

      {isSampleData && (
        <SampleNotice title={t.sampleBannerTitle} description={t.sampleBannerDesc} />
      )}

      <Card className="space-y-2">
        <p className="text-xs font-semibold text-[#22C55E]">{tournament.season_label}</p>
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-white">
          {tournament.name}
        </h1>
        <p className="text-sm text-[#94A3B8]">
          Format: {tournament.format_label} · Default {tournament.default_overs_limit} overs ·{' '}
          {tournament.default_players_per_side} players per side
        </p>
      </Card>

      <Card padded={false} className="overflow-hidden">
        <div className="px-4 py-3 border-b border-white/10">
          <h2 className="text-sm font-semibold text-white">{t.standings}</h2>
        </div>
        {standings.length === 0 ? (
          <p className="p-4 text-sm text-[#94A3B8]">
            Standings populate automatically once tournament matches are completed.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="text-[11px] text-[#94A3B8] border-b border-white/10">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Team</th>
                  <th className="py-2.5 px-2 text-right font-medium">P</th>
                  <th className="py-2.5 px-2 text-right font-medium">W</th>
                  <th className="py-2.5 px-2 text-right font-medium">L</th>
                  <th className="py-2.5 px-2 text-right font-medium">T/NR</th>
                  <th className="py-2.5 px-4 text-right font-medium">PTS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {standings.map((row) => (
                  <tr key={row.teamId}>
                    <td className="py-2.5 px-4 font-medium text-white">
                      <Link to={`/teams/${row.teamId}`} className="hover:text-[#4ADE80]">
                        {row.teamName}
                      </Link>
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[#CBD5E1]">
                      {row.played}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[#22C55E]">
                      {row.won}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[#CBD5E1]">
                      {row.lost}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[#94A3B8]">
                      {row.tiedOrNr}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold text-white">
                      {row.points}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {matches.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-base font-semibold text-white">Tournament Matches</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {matches.map((m) => (
              <Link key={m.id} to={`/match/${m.id}`} className="block group">
                <Card interactive className="space-y-1.5">
                  <p className="text-xs font-semibold text-[#22C55E]">
                    {m.status.toUpperCase()} · {m.overs_limit} ov
                  </p>
                  <p className="text-base font-bold text-white group-hover:text-[#4ADE80]">
                    {m.title}
                  </p>
                  <p className="text-xs text-[#94A3B8]">
                    {m.venue} · {resultsByMatchId[m.id]?.result_summary ?? new Date(m.scheduled_at).toLocaleString()}
                  </p>
                </Card>
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export const TeamsPage: React.FC = () => {
  const { t } = useLanguage();
  const [teams, setTeams] = useState<TeamRow[]>([]);
  const [isSampleData, setIsSampleData] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetchPublicTeamsDirectory()
      .then((res) => {
        if (!active) return;
        setTeams(res.teams);
        setIsSampleData(res.isSampleData);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="space-y-6">
      <PageMetadata
        title="Cricket Teams & Squad Rosters | LocalKhela"
        description="Browse local cricket teams, club rosters, and match histories on LocalKhela."
        canonicalPath="/teams"
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-white">{t.teams}</h1>
        <Link
          to="/admin"
          className="inline-flex items-center justify-center min-h-[44px] px-4 rounded-xl bg-[#15803D] hover:bg-[#166534] text-xs sm:text-sm font-semibold text-white whitespace-nowrap"
        >
          {t.manageTeamsAction}
        </Link>
      </div>
      {isSampleData && (
        <SampleNotice title={t.sampleBannerTitle} description={t.sampleBannerDesc} />
      )}

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-32 w-full" />
          ))}
        </div>
      ) : teams.length === 0 ? (
        <Card className="text-sm text-[#94A3B8]">No teams added yet.</Card>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {teams.map((team) => (
            <Link key={team.id} to={`/teams/${team.id}`} className="block group">
              <Card interactive className="space-y-2 h-full">
                {team.logo_url ? (
                  <img
                    src={team.logo_url}
                    alt={`${team.name} logo`}
                    referrerPolicy="no-referrer"
                    className="w-10 h-10 rounded-xl object-cover border border-white/10"
                  />
                ) : (
                  <div className="w-10 h-10 rounded-xl bg-[#172542] border border-white/10 flex items-center justify-center font-bold text-sm text-white">
                    {team.short_name}
                  </div>
                )}
                <h2 className="text-base font-bold text-white group-hover:text-[#4ADE80]">
                  {team.name}
                </h2>
                <p className="text-xs text-[#94A3B8]">{team.city || 'Community Club'}</p>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
};

export const TeamProfilePage: React.FC = () => {
  const { teamId } = useParams<{ teamId: string }>();
  const { t } = useLanguage();
  const [team, setTeam] = useState<TeamRow | null>(null);
  const [roster, setRoster] = useState<PlayerRow[]>([]);
  const [matches, setMatches] = useState<MatchRow[]>([]);
  const [isSampleData, setIsSampleData] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!teamId) return;
    let active = true;
    fetchPublicTeamDetail(teamId)
      .then((res) => {
        if (!active) return;
        setTeam(res.team);
        setRoster(res.roster);
        setMatches(res.matches);
        setIsSampleData(res.isSampleData);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [teamId]);

  if (loading) return <Skeleton className="h-48 w-full" />;

  if (!team) {
    return (
      <Card className="max-w-lg mx-auto my-8 space-y-3">
        <h1 className="font-display text-2xl font-bold text-white">Team Not Found</h1>
        <Link to="/teams" className="text-sm font-semibold text-[#22C55E] hover:underline">
          Back to {t.teams}
        </Link>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <PageMetadata
        title={`${team.name} — Squad & Match History | LocalKhela`}
        description={`View ${team.name} (${team.short_name}) squad players, club city, and recent fixtures on LocalKhela.`}
        canonicalPath={`/teams/${team.id}`}
      />

      <Link
        to="/teams"
        className="inline-flex items-center gap-2 min-h-[44px] text-sm text-[#CBD5E1] hover:text-white"
      >
        <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        <span>{t.teams}</span>
      </Link>

      {isSampleData && (
        <SampleNotice title={t.sampleBannerTitle} description={t.sampleBannerDesc} />
      )}

      <Card className="flex items-center gap-4">
        {team.logo_url ? (
          <img
            src={team.logo_url}
            alt={`${team.name} logo`}
            referrerPolicy="no-referrer"
            className="w-14 h-14 rounded-2xl object-cover border border-white/10 shrink-0"
          />
        ) : (
          <div className="w-14 h-14 rounded-2xl bg-[#172542] border border-white/10 flex items-center justify-center font-display text-2xl font-bold text-white shrink-0">
            {team.short_name}
          </div>
        )}
        <div className="space-y-0.5 min-w-0">
          <h1 className="font-display text-3xl font-bold text-white">{team.name}</h1>
          <p className="text-xs sm:text-sm text-[#94A3B8]">{team.city || 'Community Club'}</p>
          {team.description ? (
            <p className="text-xs text-[#CBD5E1] pt-1">{team.description}</p>
          ) : null}
        </div>
      </Card>

      <Card className="space-y-3">
        <div className="flex items-center gap-2 text-white">
          <Users className="w-4 h-4 text-[#22C55E]" aria-hidden="true" />
          <h2 className="text-sm font-semibold">Squad Roster ({roster.length})</h2>
        </div>
        {roster.length === 0 ? (
          <p className="text-xs text-[#94A3B8]">No active players registered in this squad yet.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {roster.map((p) => {
              const roleLabel = formatPlayingRole(p.playing_role);
              return (
                <Link
                  key={p.id}
                  to={`/players/${p.id}`}
                  className="rounded-xl bg-[#0B1324] border border-white/10 hover:border-[#22C55E]/50 p-3 flex items-center justify-between gap-3 transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {p.photo_url ? (
                      <img
                        src={p.photo_url}
                        alt={p.full_name}
                        referrerPolicy="no-referrer"
                        className="w-9 h-9 rounded-lg object-cover border border-white/10 shrink-0"
                      />
                    ) : (
                      <div className="w-9 h-9 rounded-lg bg-[#172542] border border-white/10 flex items-center justify-center shrink-0">
                        <User className="w-4 h-4 text-[#22C55E]" aria-hidden="true" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">{p.full_name}</p>
                      <p className="text-[11px] text-[#94A3B8] truncate">
                        {[roleLabel, p.batting_style, p.bowling_style].filter(Boolean).join(' · ') ||
                          'Squad Player'}
                      </p>
                    </div>
                  </div>
                  {p.jersey_number !== null && (
                    <span className="font-mono text-xs text-[#22C55E] font-bold shrink-0">
                      #{p.jersey_number}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        )}
      </Card>

      {matches.length > 0 && (
        <Card className="space-y-3">
          <h2 className="text-sm font-semibold text-white">Recent &amp; Upcoming Fixtures</h2>
          <ul className="divide-y divide-white/10 text-xs sm:text-sm">
            {matches.map((m) => (
              <li key={m.id} className="py-2.5 flex items-center justify-between gap-3">
                <Link to={`/match/${m.id}`} className="font-medium text-white hover:text-[#4ADE80]">
                  {m.title}
                </Link>
                <span className="text-xs text-[#94A3B8] shrink-0">
                  {m.status.toUpperCase()} · {m.overs_limit} ov
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
};

export const PlayersPage: React.FC = () => {
  const { t } = useLanguage();
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [players, setPlayers] = useState<(PlayerRow & { teamName: string })[]>([]);
  const [isSampleData, setIsSampleData] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query), 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchPublicPlayersDirectory(debouncedQuery)
      .then((res) => {
        if (!active) return;
        setPlayers(res.players);
        setIsSampleData(res.isSampleData);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [debouncedQuery]);

  return (
    <div className="space-y-6">
      <PageMetadata
        title="Cricket Players & Career Stats | LocalKhela"
        description="Search community cricket players and inspect batting and bowling career statistics on LocalKhela."
        canonicalPath="/players"
      />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-white">{t.players}</h1>
        <div className="relative w-full sm:w-80">
          <Search
            className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search player name..."
            className="pl-10"
            aria-label="Search player name"
          />
        </div>
      </div>

      {isSampleData && (
        <SampleNotice title={t.sampleBannerTitle} description={t.sampleBannerDesc} />
      )}

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24 w-full" />
          ))}
        </div>
      ) : players.length === 0 ? (
        <Card className="text-sm text-[#94A3B8]">No players match your search.</Card>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {players.map((p) => {
            const roleLabel = formatPlayingRole(p.playing_role);
            return (
              <Link key={p.id} to={`/players/${p.id}`} className="block group">
                <Card interactive className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {p.photo_url ? (
                      <img
                        src={p.photo_url}
                        alt={p.full_name}
                        referrerPolicy="no-referrer"
                        className="w-10 h-10 rounded-xl object-cover border border-white/10 shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-xl bg-[#172542] border border-white/10 flex items-center justify-center shrink-0">
                        <User className="w-5 h-5 text-[#22C55E]" aria-hidden="true" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-white group-hover:text-[#4ADE80] truncate">
                        {p.full_name}
                      </p>
                      <p className="text-xs text-[#94A3B8] truncate">
                        {[p.teamName, roleLabel].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                  </div>
                  {p.jersey_number !== null && (
                    <span className="font-mono text-xs text-[#22C55E] font-bold shrink-0">
                      #{p.jersey_number}
                    </span>
                  )}
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const PlayerProfilePage: React.FC = () => {
  const { playerId } = useParams<{ playerId: string }>();
  const { t } = useLanguage();
  const [stats, setStats] = useState<PlayerCareerStats | null>(null);
  const [isSampleData, setIsSampleData] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!playerId) return;
    let active = true;
    fetchPublicPlayerProfile(playerId)
      .then((res) => {
        if (!active) return;
        setStats(res.stats);
        setIsSampleData(res.isSampleData);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [playerId]);

  if (loading) return <Skeleton className="h-48 w-full" />;

  if (!stats) {
    return (
      <Card className="max-w-lg mx-auto my-8 space-y-3">
        <h1 className="font-display text-2xl font-bold text-white">Player Not Found</h1>
        <Link to="/players" className="text-sm font-semibold text-[#22C55E] hover:underline">
          Back to {t.players}
        </Link>
      </Card>
    );
  }

  const { player, team } = stats;

  return (
    <div className="space-y-6 max-w-4xl">
      <PageMetadata
        title={`${player.full_name} — Player Stats | LocalKhela`}
        description={`Batting and bowling statistics for ${player.full_name} (${team?.name ?? 'Community Cricket'}) on LocalKhela.`}
        canonicalPath={`/players/${player.id}`}
      />

      <Link
        to="/players"
        className="inline-flex items-center gap-2 min-h-[44px] text-sm text-[#CBD5E1] hover:text-white"
      >
        <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        <span>{t.players}</span>
      </Link>

      {isSampleData && (
        <SampleNotice title={t.sampleBannerTitle} description={t.sampleBannerDesc} />
      )}

      <Card className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          {player.photo_url ? (
            <img
              src={player.photo_url}
              alt={player.full_name}
              referrerPolicy="no-referrer"
              className="w-14 h-14 rounded-2xl object-cover border border-white/10 shrink-0"
            />
          ) : (
            <div className="w-14 h-14 rounded-2xl bg-[#172542] border border-white/10 flex items-center justify-center shrink-0">
              <User className="w-7 h-7 text-[#22C55E]" aria-hidden="true" />
            </div>
          )}
          <div className="space-y-1 min-w-0">
            <h1 className="font-display text-3xl sm:text-4xl font-bold text-white truncate">
              {player.full_name}
            </h1>
            <p className="text-xs sm:text-sm text-[#94A3B8]">
              {team ? (
                <Link to={`/teams/${team.id}`} className="text-[#22C55E] hover:underline">
                  {team.name}
                </Link>
              ) : (
                'Unassigned'
              )}
              {formatPlayingRole(player.playing_role)
                ? ` · ${formatPlayingRole(player.playing_role)}`
                : ''}
              {player.batting_style ? ` · ${player.batting_style}` : ''}
              {player.bowling_style ? ` · ${player.bowling_style}` : ''}
            </p>
          </div>
        </div>
        {player.jersey_number !== null && (
          <div className="font-mono text-2xl font-bold text-[#22C55E] shrink-0">
            #{player.jersey_number}
          </div>
        )}
      </Card>

      <div className="space-y-3">
        <h2 className="text-sm font-semibold text-[#CBD5E1]">{t.careerStats}</h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <Card>
            <p className="text-xs text-[#94A3B8]">Matches</p>
            <p className="font-mono tabular-nums text-2xl font-bold text-white mt-1">
              {stats.matchesPlayed}
            </p>
          </Card>
          <Card>
            <p className="text-xs text-[#94A3B8]">Runs (HS {stats.highScore})</p>
            <p className="font-mono tabular-nums text-2xl font-bold text-white mt-1">
              {stats.runsScored}
            </p>
          </Card>
          <Card>
            <p className="text-xs text-[#94A3B8]">Strike Rate</p>
            <p className="font-mono tabular-nums text-2xl font-bold text-[#22C55E] mt-1">
              {stats.strikeRate.toFixed(1)}
            </p>
          </Card>
          <Card>
            <p className="text-xs text-[#94A3B8]">Wickets ({formatOvers(stats.ballsBowled)} ov)</p>
            <p className="font-mono tabular-nums text-2xl font-bold text-white mt-1">
              {stats.wicketsTaken}
            </p>
          </Card>
        </div>
      </div>

      <Card className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
        <div>
          <p className="text-[#94A3B8]">Innings Batted</p>
          <p className="font-mono text-sm font-semibold text-white mt-0.5">{stats.inningsBatted}</p>
        </div>
        <div>
          <p className="text-[#94A3B8]">4s / 6s</p>
          <p className="font-mono text-sm font-semibold text-white mt-0.5">
            {stats.fours} / {stats.sixes}
          </p>
        </div>
        <div>
          <p className="text-[#94A3B8]">Runs Conceded</p>
          <p className="font-mono text-sm font-semibold text-white mt-0.5">{stats.runsConceded}</p>
        </div>
        <div>
          <p className="text-[#94A3B8]">Economy Rate</p>
          <p className="font-mono text-sm font-semibold text-white mt-0.5">
            {stats.economy.toFixed(2)}
          </p>
        </div>
      </Card>
    </div>
  );
};

export const SearchPage: React.FC = () => {
  const { t } = useLanguage();
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [results, setResults] = useState<{
    matches: PublicMatchCardModel[];
    teams: TeamRow[];
    players: (PlayerRow & { teamName: string })[];
    tournaments: TournamentRow[];
    isSampleData: boolean;
  }>({ matches: [], teams: [], players: [], tournaments: [], isSampleData: false });

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query), 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    searchPublicDirectory(debouncedQuery)
      .then((res) => {
        if (active) setResults(res);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [debouncedQuery]);

  return (
    <div className="space-y-6">
      <PageMetadata
        title="Search Matches, Teams & Players | LocalKhela"
        description="Search live cricket matches, grounds, clubs, players, and tournaments across LocalKhela."
        canonicalPath="/search"
      />

      <div className="space-y-1">
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-white">{t.search}</h1>
        <p className="text-sm text-[#94A3B8]">
          Find matches, tournaments, clubs, and players across LocalKhela
        </p>
      </div>

      <div className="relative max-w-xl">
        <Search
          className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
          aria-hidden="true"
        />
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search matches, teams, players, or tournaments..."
          className="pl-10"
          aria-label="Search LocalKhela"
        />
      </div>

      {results.isSampleData && (
        <SampleNotice title={t.sampleBannerTitle} description={t.sampleBannerDesc} />
      )}

      {loading ? (
        <Skeleton className="h-40 w-full" />
      ) : (
        <div className="space-y-8">
          <section className="space-y-3">
            <h2 className="text-sm font-semibold text-[#CBD5E1]">
              Matches ({results.matches.length})
            </h2>
            {results.matches.length === 0 ? (
              <p className="text-xs text-[#94A3B8]">No matching fixtures found.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {results.matches.map((m) => (
                  <MatchSummaryCard key={m.id} match={m} />
                ))}
              </div>
            )}
          </section>

          <section className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <Card className="space-y-3">
              <h2 className="text-sm font-semibold text-white">
                {t.tournaments} ({results.tournaments.length})
              </h2>
              <ul className="divide-y divide-white/10 text-xs">
                {results.tournaments.map((tr) => (
                  <li key={tr.id} className="py-2">
                    <Link
                      to={`/tournaments/${tr.id}`}
                      className="font-medium text-white hover:text-[#4ADE80]"
                    >
                      {tr.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>

            <Card className="space-y-3">
              <h2 className="text-sm font-semibold text-white">
                {t.teams} ({results.teams.length})
              </h2>
              <ul className="divide-y divide-white/10 text-xs">
                {results.teams.map((tm) => (
                  <li key={tm.id} className="py-2">
                    <Link
                      to={`/teams/${tm.id}`}
                      className="font-medium text-white hover:text-[#4ADE80]"
                    >
                      {tm.name} ({tm.short_name})
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>

            <Card className="space-y-3">
              <h2 className="text-sm font-semibold text-white">
                {t.players} ({results.players.length})
              </h2>
              <ul className="divide-y divide-white/10 text-xs">
                {results.players.map((pl) => (
                  <li key={pl.id} className="py-2 flex items-center justify-between gap-2">
                    <Link
                      to={`/players/${pl.id}`}
                      className="font-medium text-white hover:text-[#4ADE80] truncate"
                    >
                      {pl.full_name}
                    </Link>
                    <span className="text-[#94A3B8] shrink-0">{pl.teamName}</span>
                  </li>
                ))}
              </ul>
            </Card>
          </section>
        </div>
      )}
    </div>
  );
};

export const AboutPage: React.FC = () => {
  const { t } = useLanguage();
  return (
    <div className="space-y-6 max-w-3xl">
      <PageMetadata
        title="About LocalKhela — Community Cricket Platform"
        description="Learn how LocalKhela runs zero-budget live cricket scoring and Android-first broadcast workflows."
        canonicalPath="/about"
      />
      <h1 className="font-display text-3xl sm:text-4xl font-bold text-white">{t.navAbout} LocalKhela</h1>
      <Card className="space-y-4 text-sm text-[#CBD5E1] leading-relaxed">
        <p>
          <strong className="text-white">LocalKhela</strong> (<em>Cricket. Live. Together.</em>) is an Android-first Progressive Web App built for local and community cricket tournaments with zero server infrastructure cost.
        </p>
        <p>
          Video streaming uses external Android encoders pushing direct RTMPS to YouTube Live and Facebook Pages, while LocalKhela handles match organization, ball-by-ball scoring, scorecards, and transparent browser-source overlays.
        </p>
        <p>
          All match totals, overs, strike rates, maidens, fall of wickets, and partnerships are computed deterministically from validated delivery records.
        </p>
      </Card>
    </div>
  );
};

export const ContactPage: React.FC = () => {
  const { t } = useLanguage();
  return (
    <div className="space-y-6 max-w-3xl">
      <PageMetadata
        title="Contact & Match Support | LocalKhela"
        description="Reach tournament organizers, report scorecard corrections, or request scorer access on LocalKhela."
        canonicalPath="/contact"
      />
      <h1 className="font-display text-3xl sm:text-4xl font-bold text-white">{t.contact}</h1>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card className="space-y-2">
          <div className="flex items-center gap-2 text-white">
            <ShieldCheck className="w-5 h-5 text-[#22C55E]" aria-hidden="true" />
            <h2 className="text-base font-semibold">Scorer Access &amp; Invitations</h2>
          </div>
          <p className="text-xs sm:text-sm text-[#94A3B8] leading-relaxed">
            Match scorer invitations are issued exclusively by your tournament Owner or Admin as expiring, single-use links. Never share invite URLs in public group chats.
          </p>
        </Card>
        <Card className="space-y-2">
          <div className="flex items-center gap-2 text-white">
            <Mail className="w-5 h-5 text-[#22C55E]" aria-hidden="true" />
            <h2 className="text-base font-semibold">Scorecard Corrections</h2>
          </div>
          <p className="text-xs sm:text-sm text-[#94A3B8] leading-relaxed">
            Every delivery edit or undo is recorded in the match audit log. Contact your ground scorer or tournament Admin if a completed match scorecard requires review.
          </p>
        </Card>
      </div>
      <Card className="flex items-center gap-3 text-xs sm:text-sm text-[#CBD5E1]">
        <MapPin className="w-4 h-4 text-[#22C55E] shrink-0" aria-hidden="true" />
        <span>Built for Android-operated community grounds · Operated on Cloudflare Pages &amp; Supabase free tiers.</span>
      </Card>
    </div>
  );
};

export const PrivacyPage: React.FC = () => {
  const { t } = useLanguage();
  return (
    <div className="space-y-6 max-w-3xl">
      <PageMetadata
        title="Privacy Policy & Data Security | LocalKhela"
        description="Read how LocalKhela protects user accounts, stream keys, and public cricket match records."
        canonicalPath="/privacy"
      />
      <h1 className="font-display text-3xl sm:text-4xl font-bold text-white">{t.privacy}</h1>
      <Card className="space-y-3 text-sm text-[#CBD5E1] leading-relaxed">
        <p>
          LocalKhela never hosts, proxies, or stores live match video files or private RTMPS stream keys in public database tables or client bundles.
        </p>
        <p>
          Public match scorecards, team rosters, player statistics, and tournament standings are visible without sign-in once marked public. Private admin, invitation, and scorer actions require authenticated sessions enforced by PostgreSQL Row-Level Security (RLS).
        </p>
      </Card>
    </div>
  );
};

export const NotFoundPage: React.FC = () => (
  <div className="py-16 text-center space-y-4">
    <PageMetadata
      title="Page Not Found | LocalKhela"
      description="The requested LocalKhela page could not be found."
    />
    <h1 className="font-display text-4xl font-bold text-white">Page Not Found</h1>
    <p className="text-sm text-[#94A3B8]">
      The requested route does not exist in this build.
    </p>
    <Link
      to="/"
      className="inline-flex items-center justify-center min-h-[44px] px-5 rounded-xl bg-[#15803D] hover:bg-[#166534] text-white text-sm font-semibold"
    >
      Back to Home
    </Link>
  </div>
);
