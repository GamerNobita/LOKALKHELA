import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  Edit3,
  Plus,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';
import {
  canUserManagePlayer,
  canUserManageTeam,
  deriveShortName,
  detectDuplicatePlayers,
  PlayerInputSchema,
  TeamInputSchema,
} from '../../lib/teamValidation';
import {
  createStandalonePlayer,
  createTeamRich,
  fetchTeamsWithPlayers,
  removePlayerFromTeam,
  transferPlayerToTeam,
  updateStandalonePlayer,
  updateTeamRich,
  type TeamWithRoster,
} from '../../services/teamService';
import type { PlayerRow, PlayingRole, TeamRow } from '../../types/database';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { Input } from '../ui/Input';

interface TeamManagerPanelProps {
  isConfigured: boolean;
  userId?: string | null;
  isPlatformAdmin?: boolean;
  onTeamsUpdated?: (teams: TeamRow[]) => void;
}

const TEAM_COLORS = ['#15803D', '#0EA5E9', '#D97706', '#DC2626', '#7C3AED', '#0F766E'];

const ROLE_LABELS: Record<PlayingRole, string> = {
  batter: 'Batter',
  bowler: 'Bowler',
  all_rounder: 'All-Rounder',
  wicket_keeper: 'Wicket Keeper',
};

const BATTING_STYLES = ['Right-hand bat', 'Left-hand bat'];
const BOWLING_STYLES = [
  'Right-arm fast',
  'Right-arm medium',
  'Left-arm fast',
  'Left-arm medium',
  'Right-arm offbreak',
  'Right-arm legbreak',
  'Slow left-arm orthodox',
  'Left-arm wrist spin',
];

const LOCAL_SEED_TEAMS: TeamWithRoster[] = [
  {
    id: 'local-team-1',
    name: 'Gomti Strikers',
    short_name: 'GOM',
    city: 'Cumilla',
    logo_url: null,
    primary_color: '#15803D',
    description: 'Local neighborhood club squad (offline preview)',
    created_by: 'local-user',
    created_at: new Date().toISOString(),
    players: [
      {
        id: 'local-p1',
        team_id: 'local-team-1',
        full_name: 'Tanvir Hasan',
        playing_role: 'batter',
        batting_style: 'Right-hand bat',
        bowling_style: null,
        jersey_number: 7,
        photo_url: null,
        linked_profile_id: null,
        created_by: 'local-user',
        is_active: true,
      },
      {
        id: 'local-p2',
        team_id: 'local-team-1',
        full_name: 'Rashedul Islam',
        playing_role: 'all_rounder',
        batting_style: 'Left-hand bat',
        bowling_style: 'Slow left-arm orthodox',
        jersey_number: 18,
        photo_url: null,
        linked_profile_id: null,
        created_by: 'local-user',
        is_active: true,
      },
    ],
  },
];

const TeamAvatar: React.FC<{ team: Pick<TeamRow, 'name' | 'short_name' | 'logo_url' | 'primary_color'> }> = ({
  team,
}) => {
  const [imgError, setImgError] = useState(false);
  if (team.logo_url && !imgError) {
    return (
      <img
        src={team.logo_url}
        alt={`${team.name} logo`}
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        className="w-11 h-11 rounded-xl object-cover border border-white/15 shrink-0"
      />
    );
  }
  return (
    <div
      className="w-11 h-11 rounded-xl flex items-center justify-center font-display font-bold text-sm text-white border border-white/15 shrink-0"
      style={{ backgroundColor: team.primary_color || '#15803D' }}
    >
      {team.short_name}
    </div>
  );
};

const PlayerAvatar: React.FC<{ player: Pick<PlayerRow, 'full_name' | 'photo_url'> }> = ({ player }) => {
  const [imgError, setImgError] = useState(false);
  const initials = player.full_name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

  if (player.photo_url && !imgError) {
    return (
      <img
        src={player.photo_url}
        alt={player.full_name}
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        className="w-10 h-10 rounded-xl object-cover border border-white/10 shrink-0"
      />
    );
  }
  return (
    <div className="w-10 h-10 rounded-xl bg-[#172542] border border-white/10 flex items-center justify-center font-semibold text-xs text-[#E2E8F0] shrink-0">
      {initials || 'PL'}
    </div>
  );
};

export const TeamManagerPanel: React.FC<TeamManagerPanelProps> = ({
  isConfigured,
  userId,
  isPlatformAdmin = false,
  onTeamsUpdated,
}) => {
  const { t } = useLanguage();
  const [teams, setTeams] = useState<TeamWithRoster[]>(() =>
    isConfigured ? [] : LOCAL_SEED_TEAMS
  );
  const [loading, setLoading] = useState<boolean>(isConfigured);
  const [selectedTeamId, setSelectedTeamId] = useState<string>(
    isConfigured ? '' : LOCAL_SEED_TEAMS[0].id
  );
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Create / Edit Team form state
  const [editingTeamId, setEditingTeamId] = useState<string | null>(null);
  const [teamName, setTeamName] = useState('');
  const [teamShort, setTeamShort] = useState('');
  const [teamCity, setTeamCity] = useState('');
  const [teamLogoUrl, setTeamLogoUrl] = useState('');
  const [teamColor, setTeamColor] = useState('#15803D');
  const [teamDesc, setTeamDesc] = useState('');
  const [savingTeam, setSavingTeam] = useState(false);

  // Standalone Player form state
  const [editingPlayerId, setEditingPlayerId] = useState<string | null>(null);
  const [playerName, setPlayerName] = useState('');
  const [playerJersey, setPlayerJersey] = useState('');
  const [playerRole, setPlayerRole] = useState<PlayingRole>('all_rounder');
  const [playerBatStyle, setPlayerBatStyle] = useState('Right-hand bat');
  const [playerBowlStyle, setPlayerBowlStyle] = useState('');
  const [playerPhotoUrl, setPlayerPhotoUrl] = useState('');
  const [savingPlayer, setSavingPlayer] = useState(false);

  // Transfer modal state
  const [transferTargetByPlayer, setTransferTargetByPlayer] = useState<Record<string, string>>({});

  const loadTeams = useCallback(async () => {
    if (!isConfigured) return;
    setLoading(true);
    try {
      const list = await fetchTeamsWithPlayers();
      setTeams(list);
      onTeamsUpdated?.(list);
      setSelectedTeamId((prev) =>
        prev && list.some((tm) => tm.id === prev) ? prev : list[0]?.id ?? ''
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load teams.');
    } finally {
      setLoading(false);
    }
  }, [isConfigured, onTeamsUpdated]);

  useEffect(() => {
    loadTeams();
  }, [loadTeams]);

  const selectedTeam = useMemo(
    () => teams.find((tm) => tm.id === selectedTeamId) ?? teams[0] ?? null,
    [teams, selectedTeamId]
  );

  const effectiveUserId = isConfigured ? userId : 'local-user';
  const canManageSelectedTeam = selectedTeam
    ? canUserManageTeam(selectedTeam, effectiveUserId, isPlatformAdmin)
    : false;

  const ownedTransferTargets = useMemo(
    () =>
      teams.filter(
        (tm) =>
          tm.id !== selectedTeam?.id &&
          canUserManageTeam(tm, effectiveUserId, isPlatformAdmin)
      ),
    [teams, selectedTeam?.id, effectiveUserId, isPlatformAdmin]
  );

  const resetTeamForm = () => {
    setEditingTeamId(null);
    setTeamName('');
    setTeamShort('');
    setTeamCity('');
    setTeamLogoUrl('');
    setTeamColor('#15803D');
    setTeamDesc('');
  };

  const resetPlayerForm = () => {
    setEditingPlayerId(null);
    setPlayerName('');
    setPlayerJersey('');
    setPlayerRole('all_rounder');
    setPlayerBatStyle('Right-hand bat');
    setPlayerBowlStyle('');
    setPlayerPhotoUrl('');
  };

  const handleSaveTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    setSavingTeam(true);

    try {
      const computedShort = teamShort.trim() || deriveShortName(teamName);
      const parsed = TeamInputSchema.parse({
        name: teamName,
        short_name: computedShort,
        city: teamCity,
        logo_url: teamLogoUrl || null,
        primary_color: teamColor,
        description: teamDesc,
      });

      if (!isConfigured) {
        if (editingTeamId) {
          setTeams((prev) =>
            prev.map((tm) =>
              tm.id === editingTeamId
                ? {
                    ...tm,
                    ...parsed,
                    logo_url: parsed.logo_url ?? null,
                  }
                : tm
            )
          );
          setStatusMsg(`Updated "${parsed.name}" in preview mode.`);
        } else {
          const newId = `local-team-${Date.now()}`;
          const newTeam: TeamWithRoster = {
            id: newId,
            name: parsed.name,
            short_name: parsed.short_name,
            city: parsed.city,
            logo_url: parsed.logo_url ?? null,
            primary_color: parsed.primary_color,
            description: parsed.description,
            created_by: 'local-user',
            created_at: new Date().toISOString(),
            players: [],
          };
          setTeams((prev) => [...prev, newTeam]);
          setSelectedTeamId(newId);
          setStatusMsg(`Created team "${parsed.name}". Add players below without needing accounts.`);
        }
        resetTeamForm();
        return;
      }

      if (editingTeamId) {
        const updated = await updateTeamRich(editingTeamId, parsed);
        await loadTeams();
        setSelectedTeamId(updated.id);
        setStatusMsg(`Team "${updated.name}" updated.`);
      } else {
        const created = await createTeamRich(parsed);
        await loadTeams();
        setSelectedTeamId(created.id);
        setStatusMsg(`Team "${created.name}" (${created.short_name}) created. Add players below!`);
      }
      resetTeamForm();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save team.');
    } finally {
      setSavingTeam(false);
    }
  };

  const handleSavePlayer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTeam) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setSavingPlayer(true);

    try {
      const jerseyVal =
        playerJersey.trim() === '' ? null : Number(playerJersey.trim());
      if (jerseyVal !== null && (!Number.isInteger(jerseyVal) || jerseyVal < 0 || jerseyVal > 999)) {
        throw new Error('Jersey number must be an integer between 0 and 999.');
      }

      const payload = PlayerInputSchema.parse({
        team_id: selectedTeam.id,
        full_name: playerName,
        playing_role: playerRole,
        batting_style: playerBatStyle || null,
        bowling_style: playerBowlStyle || null,
        jersey_number: jerseyVal,
        photo_url: playerPhotoUrl || null,
        linked_profile_id: null,
      });

      const dup = detectDuplicatePlayers(
        selectedTeam.players,
        payload.full_name,
        payload.jersey_number,
        editingPlayerId ?? undefined
      );
      if (dup.hasDuplicateName || dup.hasDuplicateJersey) {
        throw new Error(dup.message ?? 'Duplicate player detected.');
      }

      if (!isConfigured) {
        if (editingPlayerId) {
          setTeams((prev) =>
            prev.map((tm) =>
              tm.id === selectedTeam.id
                ? {
                    ...tm,
                    players: tm.players.map((pl) =>
                      pl.id === editingPlayerId
                        ? {
                            ...pl,
                            full_name: payload.full_name,
                            playing_role: payload.playing_role,
                            batting_style: payload.batting_style ?? null,
                            bowling_style: payload.bowling_style ?? null,
                            jersey_number: payload.jersey_number ?? null,
                            photo_url: payload.photo_url ?? null,
                          }
                        : pl
                    ),
                  }
                : tm
            )
          );
          setStatusMsg(`Updated player "${payload.full_name}".`);
        } else {
          const newPl: PlayerRow = {
            id: `local-player-${Date.now()}`,
            team_id: selectedTeam.id,
            full_name: payload.full_name,
            playing_role: payload.playing_role,
            batting_style: payload.batting_style ?? null,
            bowling_style: payload.bowling_style ?? null,
            jersey_number: payload.jersey_number ?? null,
            photo_url: payload.photo_url ?? null,
            linked_profile_id: null,
            created_by: 'local-user',
            is_active: true,
          };
          setTeams((prev) =>
            prev.map((tm) =>
              tm.id === selectedTeam.id ? { ...tm, players: [...tm.players, newPl] } : tm
            )
          );
          setStatusMsg(`Added "${payload.full_name}" to ${selectedTeam.name} (no login required).`);
        }
        resetPlayerForm();
        return;
      }

      if (editingPlayerId) {
        await updateStandalonePlayer(editingPlayerId, payload, selectedTeam.players);
        setStatusMsg(`Updated player "${payload.full_name}".`);
      } else {
        await createStandalonePlayer(payload, selectedTeam.players);
        setStatusMsg(`Added "${payload.full_name}" to ${selectedTeam.name}.`);
      }
      resetPlayerForm();
      await loadTeams();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save player.');
    } finally {
      setSavingPlayer(false);
    }
  };

  const handleRemovePlayer = async (player: PlayerRow) => {
    if (!selectedTeam) return;
    setErrorMsg(null);
    setStatusMsg(null);

    try {
      if (!isConfigured) {
        setTeams((prev) =>
          prev.map((tm) =>
            tm.id === selectedTeam.id
              ? { ...tm, players: tm.players.filter((p) => p.id !== player.id) }
              : tm
          )
        );
        setStatusMsg(`Removed "${player.full_name}" from ${selectedTeam.name}.`);
        return;
      }

      await removePlayerFromTeam(player.id);
      setStatusMsg(`Removed "${player.full_name}" from ${selectedTeam.name}.`);
      await loadTeams();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to remove player.');
    }
  };

  const handleTransferPlayer = async (player: PlayerRow) => {
    const targetId = transferTargetByPlayer[player.id] ?? ownedTransferTargets[0]?.id;
    if (!targetId || !selectedTeam) return;
    setErrorMsg(null);
    setStatusMsg(null);

    try {
      const targetTeam = teams.find((tm) => tm.id === targetId);
      if (targetTeam) {
        const dup = detectDuplicatePlayers(targetTeam.players, player.full_name, player.jersey_number);
        if (dup.hasDuplicateName || dup.hasDuplicateJersey) {
          throw new Error(dup.message ?? 'Duplicate player in destination team.');
        }
      }

      if (!isConfigured) {
        setTeams((prev) =>
          prev.map((tm) => {
            if (tm.id === selectedTeam.id) {
              return { ...tm, players: tm.players.filter((p) => p.id !== player.id) };
            }
            if (tm.id === targetId) {
              return {
                ...tm,
                players: [...tm.players, { ...player, team_id: targetId }],
              };
            }
            return tm;
          })
        );
        setStatusMsg(`Transferred "${player.full_name}" to ${targetTeam?.name ?? 'destination team'}.`);
        return;
      }

      await transferPlayerToTeam(player.id, targetId);
      setStatusMsg(`Transferred "${player.full_name}" to ${targetTeam?.name ?? 'destination team'}.`);
      await loadTeams();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to transfer player.');
    }
  };

  return (
    <div className="w-full min-w-0 max-w-full space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 min-w-0">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-white">{t.teamCreatorTitle}</h2>
          <p className="text-xs text-[#94A3B8] break-words">{t.teamCreatorSubtitle}</p>
        </div>
        <span className="text-xs font-mono tabular-nums text-[#22C55E] shrink-0">
          {teams.length} {teams.length === 1 ? 'team' : 'teams'}
        </span>
      </div>

      {errorMsg && (
        <p
          role="alert"
          className="text-xs sm:text-sm text-[#FCA5A5] bg-[#7F1D1D]/40 border border-[#EF4444]/40 rounded-xl p-3"
        >
          {errorMsg}
        </p>
      )}
      {statusMsg && (
        <p
          role="status"
          className="text-xs sm:text-sm text-[#86EFAC] bg-[#14532D]/40 border border-[#22C55E]/40 rounded-xl p-3"
        >
          {statusMsg}
        </p>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start w-full min-w-0">
        {/* Left (Desktop) / First (Mobile & Tablet): Create / Edit Team + Team Switcher */}
        <div className="w-full min-w-0 lg:col-span-5 space-y-5">
          <Card className="w-full min-w-0 space-y-4 scroll-mt-20">
            <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
              <h3 className="text-sm font-semibold text-white flex items-center gap-2 min-w-0">
                <Plus className="w-4 h-4 text-[#22C55E] shrink-0" aria-hidden="true" />
                <span className="break-words">{editingTeamId ? 'Edit Team Details' : 'Create New Team'}</span>
              </h3>
              {editingTeamId && (
                <button
                  type="button"
                  onClick={resetTeamForm}
                  className="text-xs text-[#94A3B8] hover:text-white underline shrink-0"
                >
                  Cancel Edit
                </button>
              )}
            </div>

            <form onSubmit={handleSaveTeam} className="space-y-3 min-w-0">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 min-w-0">
                <div className="sm:col-span-2 min-w-0">
                  <Input
                    id="tm-name"
                    label="Team Name *"
                    value={teamName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setTeamName(val);
                      if (!editingTeamId && !teamShort.trim()) {
                        // Hint short code automatically on blur if needed
                      }
                    }}
                    placeholder="e.g. Dhaka Renegades"
                    required
                  />
                </div>
                <Input
                  id="tm-short"
                  label="Short (2-5) *"
                  value={teamShort}
                  maxLength={5}
                  onChange={(e) => setTeamShort(e.target.value.toUpperCase())}
                  placeholder={teamName ? deriveShortName(teamName) : 'DHK'}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
                <Input
                  id="tm-city"
                  label="Location / Ground"
                  value={teamCity}
                  onChange={(e) => setTeamCity(e.target.value)}
                  placeholder="Cumilla / Mirpur"
                />
                <Input
                  id="tm-logo"
                  label="Logo URL (Optional)"
                  type="url"
                  value={teamLogoUrl}
                  onChange={(e) => setTeamLogoUrl(e.target.value)}
                  placeholder="https://..."
                />
              </div>

              <div className="space-y-1.5 min-w-0">
                <span className="block text-xs text-[#94A3B8]">Team Kit Color</span>
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  {TEAM_COLORS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      aria-label={`Select color ${hex}`}
                      onClick={() => setTeamColor(hex)}
                      className={`w-9 h-9 rounded-lg border-2 shrink-0 transition-transform ${
                        teamColor === hex ? 'border-white scale-105' : 'border-transparent opacity-80'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                  <input
                    type="text"
                    aria-label="Custom team hex color"
                    value={teamColor}
                    onChange={(e) => setTeamColor(e.target.value)}
                    className="w-full max-w-[7.5rem] min-w-0 min-h-[40px] rounded-lg bg-[#0B1324] border border-white/15 px-2.5 font-mono text-base sm:text-xs text-white"
                  />
                </div>
              </div>

              <Input
                id="tm-desc"
                label="Club Bio / Notes (Optional)"
                value={teamDesc}
                onChange={(e) => setTeamDesc(e.target.value)}
                placeholder="Neighborhood tennis-ball / tape-ball club"
              />

              <Button
                type="submit"
                variant="primary"
                size="md"
                className="w-full sm:w-auto"
                disabled={savingTeam || !teamName.trim()}
              >
                {savingTeam
                  ? 'Saving...'
                  : editingTeamId
                  ? 'Save Team Changes'
                  : 'Create Team'}
              </Button>
            </form>
          </Card>

          {/* Directory of Existing Teams */}
          <Card className="w-full min-w-0 space-y-3">
            <div className="flex items-center justify-between gap-2 min-w-0">
              <h3 className="text-sm font-semibold text-white flex items-center gap-2 min-w-0">
                <Users className="w-4 h-4 text-[#22C55E] shrink-0" aria-hidden="true" />
                <span className="break-words">Select Team to Manage Roster</span>
              </h3>
            </div>

            {loading ? (
              <p className="text-xs text-[#94A3B8]">Loading teams...</p>
            ) : teams.length === 0 ? (
              <p className="text-xs text-[#94A3B8]">No teams yet. Create your first club above.</p>
            ) : (
              <ul className="space-y-2 lg:max-h-80 lg:overflow-y-auto lg:pr-1 min-w-0">
                {teams.map((tm) => {
                  const selected = selectedTeam?.id === tm.id;
                  const owned = canUserManageTeam(tm, effectiveUserId, isPlatformAdmin);
                  return (
                    <li key={tm.id} className="min-w-0">
                      <div
                        className={`w-full min-w-0 overflow-hidden rounded-xl border flex items-center justify-between gap-2 transition-colors min-h-[56px] ${
                          selected
                            ? 'bg-[#172542] border-[#22C55E]'
                            : 'bg-[#0B1324] border-white/10 hover:border-white/25'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedTeamId(tm.id);
                            resetPlayerForm();
                          }}
                          className="flex items-center gap-3 min-w-0 flex-1 text-left p-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#22C55E] rounded-xl"
                        >
                          <TeamAvatar team={tm} />
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-white truncate">{tm.name}</p>
                            <p className="text-[11px] text-[#94A3B8] truncate">
                              {tm.city || 'Community'} ·{' '}
                              <span className="font-mono tabular-nums">
                                {tm.players.length} players
                              </span>
                              {owned ? ' · Editable' : ' · Read-only'}
                            </p>
                          </div>
                        </button>
                        {owned && (
                          <button
                            type="button"
                            aria-label={`Edit ${tm.name}`}
                            onClick={() => {
                              setEditingTeamId(tm.id);
                              setTeamName(tm.name);
                              setTeamShort(tm.short_name);
                              setTeamCity(tm.city);
                              setTeamLogoUrl(tm.logo_url ?? '');
                              setTeamColor(tm.primary_color || '#15803D');
                              setTeamDesc(tm.description ?? '');
                            }}
                            className="shrink-0 mr-2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg hover:bg-white/10 text-[#94A3B8] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22C55E]"
                          >
                            <Edit3 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>

        {/* Right (Desktop) / Below (Mobile & Tablet): Selected Team Roster & Standalone Player Form */}
        <div className="w-full min-w-0 lg:col-span-7 space-y-5">
          {!selectedTeam ? (
            <Card className="w-full min-w-0">
              <p className="text-sm text-[#94A3B8]">
                Create or select a team above to add players and manage squad roles.
              </p>
            </Card>
          ) : (
            <>
              <Card className="w-full min-w-0 space-y-4 scroll-mt-20">
                <div className="flex flex-wrap items-center justify-between gap-3 min-w-0">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <TeamAvatar team={selectedTeam} />
                    <div className="min-w-0 flex-1">
                      <h3 className="text-base sm:text-lg font-bold text-white truncate">
                        {selectedTeam.name}
                      </h3>
                      <p className="text-xs text-[#94A3B8] break-words">
                        {selectedTeam.short_name} · {selectedTeam.city || 'Community Club'} ·{' '}
                        <span className="font-mono tabular-nums">
                          {selectedTeam.players.length} active
                        </span>
                      </p>
                    </div>
                  </div>
                </div>

                {canManageSelectedTeam ? (
                  <form
                    onSubmit={handleSavePlayer}
                    className="pt-3 border-t border-white/10 space-y-3 min-w-0"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                      <p className="text-xs font-semibold text-[#4ADE80] flex items-center gap-1.5 min-w-0">
                        <UserPlus className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span className="break-words">
                          {editingPlayerId ? 'Edit Standalone Player' : t.addStandalonePlayer}
                        </span>
                      </p>
                      {editingPlayerId && (
                        <button
                          type="button"
                          onClick={resetPlayerForm}
                          className="text-xs text-[#94A3B8] hover:text-white underline shrink-0"
                        >
                          Cancel Edit
                        </button>
                      )}
                    </div>

                    <p className="text-[11px] text-[#94A3B8] break-words">{t.noAccountRequiredNote}</p>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 min-w-0">
                      <div className="sm:col-span-2 min-w-0">
                        <Input
                          id="pl-name"
                          label="Player Name *"
                          value={playerName}
                          onChange={(e) => setPlayerName(e.target.value)}
                          placeholder="e.g. Mahmudul Hasan"
                          required
                        />
                      </div>
                      <Input
                        id="pl-jersey"
                        label="Jersey #"
                        type="number"
                        inputMode="numeric"
                        min={0}
                        max={999}
                        value={playerJersey}
                        onChange={(e) => setPlayerJersey(e.target.value)}
                        placeholder="45"
                      />
                      <div className="min-w-0">
                        <label htmlFor="pl-role" className="block text-xs text-[#94A3B8] mb-1">
                          Role
                        </label>
                        <select
                          id="pl-role"
                          value={playerRole}
                          onChange={(e) => setPlayerRole(e.target.value as PlayingRole)}
                          className="w-full min-w-0 max-w-full min-h-[44px] rounded-xl bg-[#0B1324] border border-white/15 px-3 text-base sm:text-xs text-white"
                        >
                          <option value="batter">Batter</option>
                          <option value="bowler">Bowler</option>
                          <option value="all_rounder">All-Rounder</option>
                          <option value="wicket_keeper">Wicket Keeper</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 min-w-0">
                      <div className="min-w-0">
                        <label htmlFor="pl-bat" className="block text-xs text-[#94A3B8] mb-1">
                          Batting Style
                        </label>
                        <select
                          id="pl-bat"
                          value={playerBatStyle}
                          onChange={(e) => setPlayerBatStyle(e.target.value)}
                          className="w-full min-w-0 max-w-full min-h-[44px] rounded-xl bg-[#0B1324] border border-white/15 px-3 text-base sm:text-xs text-white"
                        >
                          {BATTING_STYLES.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="min-w-0">
                        <label htmlFor="pl-bowl" className="block text-xs text-[#94A3B8] mb-1">
                          Bowling Style
                        </label>
                        <select
                          id="pl-bowl"
                          value={playerBowlStyle}
                          onChange={(e) => setPlayerBowlStyle(e.target.value)}
                          className="w-full min-w-0 max-w-full min-h-[44px] rounded-xl bg-[#0B1324] border border-white/15 px-3 text-base sm:text-xs text-white"
                        >
                          <option value="">None / Part-time</option>
                          {BOWLING_STYLES.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="sm:col-span-2 lg:col-span-1 min-w-0">
                        <Input
                          id="pl-photo"
                          label="Photo URL (Optional)"
                          type="url"
                          value={playerPhotoUrl}
                          onChange={(e) => setPlayerPhotoUrl(e.target.value)}
                          placeholder="https://..."
                        />
                      </div>
                    </div>

                    <Button
                      type="submit"
                      variant="primary"
                      size="md"
                      className="w-full sm:w-auto"
                      disabled={savingPlayer || !playerName.trim()}
                    >
                      {savingPlayer
                        ? 'Saving...'
                        : editingPlayerId
                        ? 'Save Player Changes'
                        : 'Add Player to Roster'}
                    </Button>
                  </form>
                ) : (
                  <p className="text-xs text-[#94A3B8] pt-3 border-t border-white/10">
                    Created by another organizer — you can view this roster and pick them in matches, while only the team creator can edit players.
                  </p>
                )}
              </Card>

              {/* Roster Cards */}
              <Card className="w-full min-w-0 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 sm:gap-2 min-w-0">
                  <h3 className="text-sm font-semibold text-white">
                    Squad Roster ({selectedTeam.players.length})
                  </h3>
                  <span className="text-[11px] text-[#94A3B8]">
                    Standalone profiles · No account needed
                  </span>
                </div>

                {selectedTeam.players.length === 0 ? (
                  <p className="text-xs text-[#94A3B8]">
                    No players in this team yet. Add players directly above to nominate Playing XI and Impact Candidates.
                  </p>
                ) : (
                  <ul className="divide-y divide-white/10 min-w-0">
                    {selectedTeam.players.map((pl) => {
                      const canEdit = canUserManagePlayer(
                        pl,
                        selectedTeam,
                        effectiveUserId,
                        isPlatformAdmin
                      );
                      const roleText = ROLE_LABELS[pl.playing_role ?? 'all_rounder'];
                      const transferTarget =
                        transferTargetByPlayer[pl.id] ?? ownedTransferTargets[0]?.id ?? '';

                      return (
                        <li
                          key={pl.id}
                          className="py-3 first:pt-0 last:pb-0 flex flex-col md:flex-row md:items-center justify-between gap-3 min-w-0"
                        >
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <PlayerAvatar player={pl} />
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-semibold text-white break-words sm:truncate">
                                {pl.full_name}
                                {pl.jersey_number !== null ? (
                                  <span className="ml-2 font-mono text-xs text-[#22C55E]">
                                    #{pl.jersey_number}
                                  </span>
                                ) : null}
                              </p>
                              <p className="text-[11px] text-[#94A3B8] break-words sm:truncate">
                                {roleText}
                                {pl.batting_style ? ` · ${pl.batting_style}` : ''}
                                {pl.bowling_style ? ` · ${pl.bowling_style}` : ''}
                              </p>
                            </div>
                          </div>

                          {canEdit && (
                            <div className="flex flex-wrap items-center gap-2 w-full md:w-auto md:shrink-0 min-w-0">
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                onClick={() => {
                                  setEditingPlayerId(pl.id);
                                  setPlayerName(pl.full_name);
                                  setPlayerJersey(
                                    pl.jersey_number !== null ? String(pl.jersey_number) : ''
                                  );
                                  setPlayerRole(pl.playing_role ?? 'all_rounder');
                                  setPlayerBatStyle(pl.batting_style ?? 'Right-hand bat');
                                  setPlayerBowlStyle(pl.bowling_style ?? '');
                                  setPlayerPhotoUrl(pl.photo_url ?? '');
                                }}
                              >
                                <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Edit</span>
                              </Button>

                              {ownedTransferTargets.length > 0 && (
                                <div className="flex items-center gap-1 min-w-0 max-w-full">
                                  <select
                                    aria-label={`Transfer destination for ${pl.full_name}`}
                                    value={transferTarget}
                                    onChange={(e) =>
                                      setTransferTargetByPlayer((prev) => ({
                                        ...prev,
                                        [pl.id]: e.target.value,
                                      }))
                                    }
                                    className="min-w-0 max-w-[9rem] min-h-[40px] rounded-lg bg-[#0B1324] border border-white/15 px-2 text-base sm:text-[11px] text-white"
                                  >
                                    {ownedTransferTargets.map((dest) => (
                                      <option key={dest.id} value={dest.id}>
                                        {dest.short_name}
                                      </option>
                                    ))}
                                  </select>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => handleTransferPlayer(pl)}
                                    title={t.transferPlayer}
                                  >
                                    <ArrowRightLeft className="w-3.5 h-3.5" aria-hidden="true" />
                                  </Button>
                                </div>
                              )}

                              <Button
                                type="button"
                                size="sm"
                                variant="danger"
                                onClick={() => handleRemovePlayer(pl)}
                                title={`Remove ${pl.full_name}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              </Button>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Card>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
