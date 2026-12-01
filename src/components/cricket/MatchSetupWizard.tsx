import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Plus,
  Sparkles,
  Users,
} from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';
import {
  IMPACT_SUB_LIMIT_OPTIONS,
  MAX_IMPACT_CANDIDATES_PER_TEAM,
  validateMatchSquadNominations,
  type TeamSquadSelectionDraft,
} from '../../lib/impactPlayer';
import { deriveShortName } from '../../lib/teamValidation';
import { createMatch } from '../../services/api';
import { saveMatchSquad } from '../../services/impactService';
import { createTeamRich, fetchTeamsWithPlayers, type TeamWithRoster } from '../../services/teamService';
import {
  CreateMatchInputSchema,
  type MatchFormat,
  type MatchRow,
  type MatchRulesConfig,
  type TournamentRow,
} from '../../types/database';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { Input } from '../ui/Input';

interface MatchSetupWizardProps {
  isConfigured: boolean;
  initialTeams: TeamWithRoster[];
  tournaments: TournamentRow[];
  onMatchCreated?: (match: MatchRow) => Promise<void> | void;
  onCancel?: () => void;
}

type WizardStep = 1 | 2 | 3 | 4;
type SquadAssignmentRole = 'none' | 'playing_xi' | 'substitute' | 'impact_candidate';

const FORMAT_PRESETS: Array<{
  format: MatchFormat;
  label: string;
  overs: number;
  powerplayOvers: number;
}> = [
  { format: 'T10', label: 'T10', overs: 10, powerplayOvers: 2 },
  { format: 'T20', label: 'T20', overs: 20, powerplayOvers: 6 },
  { format: 'ODI', label: 'ODI', overs: 50, powerplayOvers: 10 },
  { format: 'Test', label: 'Test', overs: 90, powerplayOvers: 0 },
  { format: 'Custom', label: 'Custom', overs: 8, powerplayOvers: 0 },
];

const DEFAULT_DRAFT_SQUAD: TeamSquadSelectionDraft = {
  playingXiIds: [],
  substituteIds: [],
  impactCandidateIds: [],
};

function assignPlayerRoleInDraft(
  draft: TeamSquadSelectionDraft,
  playerId: string,
  nextRole: SquadAssignmentRole
): TeamSquadSelectionDraft {
  const playingXiIds = draft.playingXiIds.filter((id) => id !== playerId);
  const substituteIds = draft.substituteIds.filter((id) => id !== playerId);
  const impactCandidateIds = draft.impactCandidateIds.filter((id) => id !== playerId);

  if (nextRole === 'playing_xi') playingXiIds.push(playerId);
  if (nextRole === 'substitute') substituteIds.push(playerId);
  if (nextRole === 'impact_candidate') impactCandidateIds.push(playerId);

  return { playingXiIds, substituteIds, impactCandidateIds };
}

function getRoleInDraft(draft: TeamSquadSelectionDraft, playerId: string): SquadAssignmentRole {
  if (draft.playingXiIds.includes(playerId)) return 'playing_xi';
  if (draft.substituteIds.includes(playerId)) return 'substitute';
  if (draft.impactCandidateIds.includes(playerId)) return 'impact_candidate';
  return 'none';
}

export const MatchSetupWizard: React.FC<MatchSetupWizardProps> = ({
  isConfigured,
  initialTeams,
  tournaments,
  onMatchCreated,
  onCancel,
}) => {
  const { t } = useLanguage();
  const [step, setStep] = useState<WizardStep>(1);
  const [teams, setTeams] = useState<TeamWithRoster[]>(initialTeams);

  useEffect(() => {
    if (initialTeams.length > 0) {
      setTeams(initialTeams);
    }
  }, [initialTeams]);

  // Step 1: Teams & Format
  const [teamAId, setTeamAId] = useState<string>(initialTeams[0]?.id ?? '');
  const [teamBId, setTeamBId] = useState<string>(initialTeams[1]?.id ?? '');
  const [matchFormat, setMatchFormat] = useState<MatchFormat>('T10');
  const [formatLabel, setFormatLabel] = useState('T10');
  const [oversLimit, setOversLimit] = useState<number>(10);
  const [playersPerSide, setPlayersPerSide] = useState<number>(11);
  const [matchTitle, setMatchTitle] = useState('');
  const [titleManuallyEdited, setTitleManuallyEdited] = useState(false);

  // Quick inline team creator inside Step 1
  const [quickTeamOpen, setQuickTeamOpen] = useState<'A' | 'B' | null>(null);
  const [quickTeamName, setQuickTeamName] = useState('');
  const [quickTeamShort, setQuickTeamShort] = useState('');
  const [quickTeamCity, setQuickTeamCity] = useState('');
  const [creatingQuickTeam, setCreatingQuickTeam] = useState(false);

  // Step 2: Venue & Schedule
  const [venue, setVenue] = useState('Dharmasagar Outer Ground');
  const [scheduledAt, setScheduledAt] = useState(() =>
    new Date(Date.now() + 3600_000).toISOString().slice(0, 16)
  );
  const [tournamentId, setTournamentId] = useState('');
  const [isPublic, setIsPublic] = useState(true);

  // Step 3: Playing XI, Substitutes & Impact Candidates
  const [teamASquad, setTeamASquad] = useState<TeamSquadSelectionDraft>(DEFAULT_DRAFT_SQUAD);
  const [teamBSquad, setTeamBSquad] = useState<TeamSquadSelectionDraft>(DEFAULT_DRAFT_SQUAD);
  const [squadTeamTab, setSquadTeamTab] = useState<'A' | 'B'>('A');

  // Step 4: Rules, Toss & Review
  const [tossWinnerTeamId, setTossWinnerTeamId] = useState('');
  const [tossDecision, setTossDecision] = useState<'bat' | 'bowl' | ''>('');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [rulesConfig, setRulesConfig] = useState<MatchRulesConfig>({
    impactPlayerEnabled: false,
    maxImpactSubsPerTeam: 1,
    powerplayOvers: 2,
    superOverEnabled: true,
    allowNonConsecutiveBowler: false,
  });

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (teams.length >= 2 && !teamAId && !teamBId) {
      setTeamAId(teams[0].id);
      setTeamBId(teams[1].id);
    }
  }, [teams, teamAId, teamBId]);

  const teamA = useMemo(() => teams.find((tm) => tm.id === teamAId) ?? null, [teams, teamAId]);
  const teamB = useMemo(() => teams.find((tm) => tm.id === teamBId) ?? null, [teams, teamBId]);

  useEffect(() => {
    if (!titleManuallyEdited && teamA && teamB) {
      setMatchTitle(`${teamA.name} vs ${teamB.name}`);
    }
  }, [teamA, teamB, titleManuallyEdited]);

  const handleSelectFormat = (preset: (typeof FORMAT_PRESETS)[number]) => {
    setMatchFormat(preset.format);
    setFormatLabel(preset.label);
    setOversLimit(preset.overs);
    setRulesConfig((prev) => ({ ...prev, powerplayOvers: preset.powerplayOvers }));
  };

  const handleQuickCreateTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickTeamName.trim()) return;
    setErrorMsg(null);
    setCreatingQuickTeam(true);

    try {
      const shortCode = quickTeamShort.trim().toUpperCase() || deriveShortName(quickTeamName);
      if (!isConfigured) {
        const localTeam: TeamWithRoster = {
          id: `local-quick-${Date.now()}`,
          name: quickTeamName.trim(),
          short_name: shortCode,
          city: quickTeamCity.trim(),
          logo_url: null,
          primary_color: '#15803D',
          created_at: new Date().toISOString(),
          players: [],
        };
        setTeams((prev) => [...prev, localTeam]);
        if (quickTeamOpen === 'A') setTeamAId(localTeam.id);
        else setTeamBId(localTeam.id);
      } else {
        const created = await createTeamRich({
          name: quickTeamName.trim(),
          short_name: shortCode,
          city: quickTeamCity.trim(),
          primary_color: '#15803D',
          description: '',
        });
        const refreshed = await fetchTeamsWithPlayers();
        setTeams(refreshed);
        if (quickTeamOpen === 'A') setTeamAId(created.id);
        else setTeamBId(created.id);
      }
      setQuickTeamOpen(null);
      setQuickTeamName('');
      setQuickTeamShort('');
      setQuickTeamCity('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to quick-create team.');
    } finally {
      setCreatingQuickTeam(false);
    }
  };

  const handleSquadRoleChange = (
    side: 'A' | 'B',
    playerId: string,
    role: SquadAssignmentRole
  ) => {
    setErrorMsg(null);
    const updater = (prev: TeamSquadSelectionDraft) => assignPlayerRoleInDraft(prev, playerId, role);
    if (side === 'A') {
      setTeamASquad(updater);
    } else {
      setTeamBSquad(updater);
    }
    if (role === 'impact_candidate' && !rulesConfig.impactPlayerEnabled) {
      setRulesConfig((prev) => ({ ...prev, impactPlayerEnabled: true }));
    }
  };

  const handleAutoSelectFirstXi = (side: 'A' | 'B') => {
    const targetTeam = side === 'A' ? teamA : teamB;
    if (!targetTeam) return;
    const xiIds = targetTeam.players.slice(0, playersPerSide).map((p) => p.id);
    const remaining = targetTeam.players.slice(playersPerSide);
    const impactCap = Math.min(MAX_IMPACT_CANDIDATES_PER_TEAM, rulesConfig.maxImpactSubsPerTeam);
    const impactIds = rulesConfig.impactPlayerEnabled
      ? remaining.slice(0, impactCap).map((p) => p.id)
      : [];
    const subIds = rulesConfig.impactPlayerEnabled
      ? remaining.slice(impactCap).map((p) => p.id)
      : remaining.map((p) => p.id);

    const draft: TeamSquadSelectionDraft = {
      playingXiIds: xiIds,
      substituteIds: subIds,
      impactCandidateIds: impactIds,
    };
    if (side === 'A') setTeamASquad(draft);
    else setTeamBSquad(draft);
  };

  const validateBeforePublish = (): boolean => {
    setErrorMsg(null);

    if (!teamAId || !teamBId || teamAId === teamBId) {
      setErrorMsg('Please select two distinct teams (Team A and Team B).');
      return false;
    }

    const inputCheck = CreateMatchInputSchema.safeParse({
      tournament_id: tournamentId || null,
      title: matchTitle.trim() || `${teamA?.name ?? 'Team A'} vs ${teamB?.name ?? 'Team B'}`,
      format_label: formatLabel.trim() || matchFormat,
      match_format: matchFormat,
      overs_limit: Number(oversLimit),
      players_per_side: Number(playersPerSide),
      team_a_id: teamAId,
      team_b_id: teamBId,
      venue: venue.trim(),
      scheduled_at: new Date(scheduledAt).toISOString(),
      toss_winner_team_id: tossWinnerTeamId || null,
      toss_decision: tossDecision || null,
      rules_config: rulesConfig,
      is_public: isPublic,
    });

    if (!inputCheck.success) {
      setErrorMsg(inputCheck.error.issues.map((i) => i.message).join(' '));
      return false;
    }

    const squadValidation = validateMatchSquadNominations({
      playersPerSide,
      impactPlayerEnabled: rulesConfig.impactPlayerEnabled,
      maxImpactCandidates: rulesConfig.maxImpactSubsPerTeam,
      teamAName: teamA?.name ?? 'Team A',
      teamBName: teamB?.name ?? 'Team B',
      teamA: teamASquad,
      teamB: teamBSquad,
    });

    if (!squadValidation.valid) {
      setErrorMsg(squadValidation.errors.join(' '));
      return false;
    }

    return true;
  };

  const handlePublishMatch = async () => {
    setSuccessMsg(null);
    if (!isConfigured) {
      const squadCheck = validateMatchSquadNominations({
        playersPerSide,
        impactPlayerEnabled: rulesConfig.impactPlayerEnabled,
        maxImpactCandidates: rulesConfig.maxImpactSubsPerTeam,
        teamAName: teamA?.name ?? 'Team A',
        teamBName: teamB?.name ?? 'Team B',
        teamA: teamASquad,
        teamB: teamBSquad,
      });
      if (!squadCheck.valid) {
        setErrorMsg(squadCheck.errors.join(' '));
        return;
      }
      setErrorMsg(null);
      setSuccessMsg(
        `Preview Match Ready: "${matchTitle || 'Club Match'}" (${matchFormat}, ${oversLimit} ov, ${playersPerSide}/side${
          rulesConfig.impactPlayerEnabled
            ? `, Impact Player ON · max ${rulesConfig.maxImpactSubsPerTeam} sub/team`
            : ''
        }). Connect Supabase to save live.`
      );
      return;
    }

    if (!validateBeforePublish()) return;
    setSubmitting(true);
    setErrorMsg(null);

    try {
      const created = await createMatch({
        tournament_id: tournamentId || null,
        title: matchTitle.trim() || `${teamA?.name ?? 'Team A'} vs ${teamB?.name ?? 'Team B'}`,
        format_label: formatLabel.trim() || matchFormat,
        match_format: matchFormat,
        overs_limit: Number(oversLimit),
        players_per_side: Number(playersPerSide),
        team_a_id: teamAId,
        team_b_id: teamBId,
        venue: venue.trim(),
        scheduled_at: new Date(scheduledAt).toISOString(),
        toss_winner_team_id: tossWinnerTeamId || null,
        toss_decision: tossDecision || null,
        rules_config: rulesConfig,
        is_public: isPublic,
      });

      const hasTeamASquad =
        teamASquad.playingXiIds.length +
          teamASquad.substituteIds.length +
          teamASquad.impactCandidateIds.length >
        0;
      const hasTeamBSquad =
        teamBSquad.playingXiIds.length +
          teamBSquad.substituteIds.length +
          teamBSquad.impactCandidateIds.length >
        0;

      if (hasTeamASquad) {
        await saveMatchSquad({
          matchId: created.id,
          teamId: created.team_a_id,
          teamName: teamA?.name ?? 'Team A',
          playersPerSide: created.players_per_side,
          impactPlayerEnabled: rulesConfig.impactPlayerEnabled,
          maxImpactSubsPerTeam: rulesConfig.maxImpactSubsPerTeam,
          draft: teamASquad,
        });
      }
      if (hasTeamBSquad) {
        await saveMatchSquad({
          matchId: created.id,
          teamId: created.team_b_id,
          teamName: teamB?.name ?? 'Team B',
          playersPerSide: created.players_per_side,
          impactPlayerEnabled: rulesConfig.impactPlayerEnabled,
          maxImpactSubsPerTeam: rulesConfig.maxImpactSubsPerTeam,
          draft: teamBSquad,
        });
      }

      setSuccessMsg(`Match "${created.title}" published! You are the Match Owner.`);
      setTeamASquad(DEFAULT_DRAFT_SQUAD);
      setTeamBSquad(DEFAULT_DRAFT_SQUAD);
      await onMatchCreated?.(created);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to create match.');
    } finally {
      setSubmitting(false);
    }
  };

  const activeSquadTeam = squadTeamTab === 'A' ? teamA : teamB;
  const activeSquadDraft = squadTeamTab === 'A' ? teamASquad : teamBSquad;

  return (
    <Card className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-white">{t.matchWizardTitle}</h2>
          <p className="text-xs text-[#94A3B8]">{t.matchWizardSubtitle}</p>
        </div>
        <span className="font-mono text-xs text-[#22C55E]">Step {step} / 4</span>
      </div>

      {/* Stepper Header */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-1.5 p-1 rounded-xl bg-[#0B1324] border border-white/10">
        {(
          [
            { id: 1, label: t.stepTeamsFormat },
            { id: 2, label: t.stepVenueSchedule },
            { id: 3, label: t.stepSquadImpact },
            { id: 4, label: t.stepTossRulesReview },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setStep(item.id)}
            className={`min-h-[42px] px-2.5 rounded-lg text-xs font-semibold text-left sm:text-center transition-colors ${
              step === item.id
                ? 'bg-[#15803D] text-white'
                : step > item.id
                ? 'text-[#4ADE80] hover:bg-white/5'
                : 'text-[#94A3B8] hover:text-white'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {errorMsg && (
        <p
          role="alert"
          className="text-xs sm:text-sm text-[#FCA5A5] bg-[#7F1D1D]/40 border border-[#EF4444]/40 rounded-xl p-3"
        >
          {errorMsg}
        </p>
      )}
      {successMsg && (
        <p
          role="status"
          className="text-xs sm:text-sm text-[#86EFAC] bg-[#14532D]/40 border border-[#22C55E]/40 rounded-xl p-3"
        >
          {successMsg}
        </p>
      )}

      {/* STEP 1: Teams & Format */}
      {step === 1 && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="wiz-team-a" className="text-xs text-[#94A3B8]">
                  Team A *
                </label>
                <button
                  type="button"
                  onClick={() => setQuickTeamOpen(quickTeamOpen === 'A' ? null : 'A')}
                  className="text-[11px] font-semibold text-[#22C55E] hover:underline flex items-center gap-1"
                >
                  <Plus className="w-3 h-3" aria-hidden="true" />
                  <span>Quick Create Team</span>
                </button>
              </div>
              <select
                id="wiz-team-a"
                value={teamAId}
                onChange={(e) => setTeamAId(e.target.value)}
                className="w-full min-h-[44px] rounded-xl bg-[#0B1324] border border-white/15 px-3 text-sm text-white"
              >
                <option value="">Select Team A</option>
                {teams.map((tm) => (
                  <option key={tm.id} value={tm.id} disabled={tm.id === teamBId}>
                    {tm.name} ({tm.short_name}) · {tm.players.length} players
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="wiz-team-b" className="text-xs text-[#94A3B8]">
                  Team B *
                </label>
                <button
                  type="button"
                  onClick={() => setQuickTeamOpen(quickTeamOpen === 'B' ? null : 'B')}
                  className="text-[11px] font-semibold text-[#22C55E] hover:underline flex items-center gap-1"
                >
                  <Plus className="w-3 h-3" aria-hidden="true" />
                  <span>Quick Create Team</span>
                </button>
              </div>
              <select
                id="wiz-team-b"
                value={teamBId}
                onChange={(e) => setTeamBId(e.target.value)}
                className="w-full min-h-[44px] rounded-xl bg-[#0B1324] border border-white/15 px-3 text-sm text-white"
              >
                <option value="">Select Team B</option>
                {teams.map((tm) => (
                  <option key={tm.id} value={tm.id} disabled={tm.id === teamAId}>
                    {tm.name} ({tm.short_name}) · {tm.players.length} players
                  </option>
                ))}
              </select>
            </div>
          </div>

          {quickTeamOpen && (
            <form
              onSubmit={handleQuickCreateTeam}
              className="rounded-xl bg-[#0B1324] border border-[#22C55E]/40 p-3.5 space-y-3"
            >
              <p className="text-xs font-semibold text-[#4ADE80]">
                Quick Create Team {quickTeamOpen}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <Input
                  id="quick-tm-name"
                  label="Team Name *"
                  value={quickTeamName}
                  onChange={(e) => setQuickTeamName(e.target.value)}
                  placeholder="Shapla XI"
                  required
                />
                <Input
                  id="quick-tm-short"
                  label="Short (2-5)"
                  value={quickTeamShort}
                  maxLength={5}
                  onChange={(e) => setQuickTeamShort(e.target.value.toUpperCase())}
                  placeholder={quickTeamName ? deriveShortName(quickTeamName) : 'SHP'}
                />
                <Input
                  id="quick-tm-city"
                  label="Location"
                  value={quickTeamCity}
                  onChange={(e) => setQuickTeamCity(e.target.value)}
                  placeholder="Area / Ground"
                />
              </div>
              <div className="flex gap-2">
                <Button type="submit" size="sm" variant="primary" disabled={creatingQuickTeam}>
                  {creatingQuickTeam ? 'Creating...' : 'Create & Select'}
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setQuickTeamOpen(null)}>
                  Cancel
                </Button>
              </div>
            </form>
          )}

          <div className="space-y-2">
            <span className="block text-xs text-[#94A3B8]">Match Format</span>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
              {FORMAT_PRESETS.map((preset) => (
                <button
                  key={preset.format}
                  type="button"
                  onClick={() => handleSelectFormat(preset)}
                  className={`min-h-[44px] rounded-xl border text-xs font-semibold transition-colors ${
                    matchFormat === preset.format
                      ? 'bg-[#15803D] border-[#22C55E] text-white'
                      : 'bg-[#0B1324] border-white/10 text-[#CBD5E1] hover:border-white/25'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              id="wiz-match-title"
              label="Match Title"
              value={matchTitle}
              onChange={(e) => {
                setTitleManuallyEdited(true);
                setMatchTitle(e.target.value);
              }}
              placeholder="e.g. Friday Cup Semi-Final"
            />
            <Input
              id="wiz-overs-limit"
              label={matchFormat === 'Test' ? 'Overs/Day Cap' : 'Overs per Innings'}
              type="number"
              min={1}
              max={450}
              value={oversLimit}
              onChange={(e) => setOversLimit(Math.max(1, Number(e.target.value)))}
            />
            <Input
              id="wiz-players-side"
              label="Players per Side"
              type="number"
              min={2}
              max={11}
              value={playersPerSide}
              onChange={(e) => setPlayersPerSide(Math.min(11, Math.max(2, Number(e.target.value))))}
            />
          </div>
        </div>
      )}

      {/* STEP 2: Venue & Schedule */}
      {step === 2 && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              id="wiz-venue"
              label="Venue / Ground *"
              value={venue}
              onChange={(e) => setVenue(e.target.value)}
              placeholder="e.g. Dhaka Residential Field"
              required
            />
            <Input
              id="wiz-scheduled-at"
              label="Date & Start Time *"
              type="datetime-local"
              value={scheduledAt}
              onChange={(e) => setScheduledAt(e.target.value)}
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
            <div>
              <label htmlFor="wiz-tournament" className="block text-xs text-[#94A3B8] mb-1">
                Tournament (Optional)
              </label>
              <select
                id="wiz-tournament"
                value={tournamentId}
                onChange={(e) => setTournamentId(e.target.value)}
                className="w-full min-h-[44px] rounded-xl bg-[#0B1324] border border-white/15 px-3 text-sm text-white"
              >
                <option value="">Standalone Match</option>
                {tournaments.map((tr) => (
                  <option key={tr.id} value={tr.id}>
                    {tr.name}
                  </option>
                ))}
              </select>
            </div>

            <label className="inline-flex items-center gap-2.5 text-xs sm:text-sm text-[#CBD5E1] cursor-pointer min-h-[44px]">
              <input
                type="checkbox"
                checked={isPublic}
                onChange={(e) => setIsPublic(e.target.checked)}
                className="w-4 h-4 accent-[#15803D]"
              />
              <span>Publish match to public Match Center</span>
            </label>
          </div>
        </div>
      )}

      {/* STEP 3: Playing XI, Substitutes & Impact Candidates */}
      {step === 3 && (
        <div className="space-y-4">
          <div className="rounded-xl bg-[#0B1324] border border-white/10 p-3.5 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="space-y-0.5">
                <p className="text-xs font-semibold text-white flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-[#22C55E]" aria-hidden="true" />
                  <span>Squad Selection &amp; Impact Player Nominations (Optional)</span>
                </p>
                <p className="text-[11px] text-[#94A3B8]">{t.impactCandidatesNote}</p>
              </div>

              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#4ADE80] cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={rulesConfig.impactPlayerEnabled}
                  onChange={(e) =>
                    setRulesConfig((prev) => ({ ...prev, impactPlayerEnabled: e.target.checked }))
                  }
                  className="w-4 h-4 accent-[#15803D]"
                />
                <span>Enable Impact Player</span>
              </label>
            </div>

            {rulesConfig.impactPlayerEnabled && (
              <div className="pt-2.5 border-t border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="space-y-0.5">
                  <p className="text-xs font-medium text-white">{t.impactLimitLabel}</p>
                  <p className="text-[11px] text-[#94A3B8]">{t.impactLimitHelp}</p>
                </div>
                <div className="flex items-center gap-1.5" role="group" aria-label="Max Impact Players per team">
                  {IMPACT_SUB_LIMIT_OPTIONS.map((limit) => (
                    <button
                      key={limit}
                      type="button"
                      onClick={() =>
                        setRulesConfig((prev) => ({ ...prev, maxImpactSubsPerTeam: limit }))
                      }
                      className={`min-w-[40px] min-h-[40px] rounded-lg border font-mono text-xs font-bold transition-colors ${
                        rulesConfig.maxImpactSubsPerTeam === limit
                          ? 'bg-[#15803D] border-[#22C55E] text-white'
                          : 'bg-[#111C33] border-white/15 text-[#CBD5E1] hover:border-white/30'
                      }`}
                    >
                      {limit}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { side: 'A' as const, tm: teamA, draft: teamASquad },
                { side: 'B' as const, tm: teamB, draft: teamBSquad },
              ] as const
            ).map((item) => (
              <button
                key={item.side}
                type="button"
                onClick={() => setSquadTeamTab(item.side)}
                className={`min-h-[48px] px-3 py-2 rounded-xl border text-left transition-colors ${
                  squadTeamTab === item.side
                    ? 'bg-[#172542] border-[#22C55E] text-white'
                    : 'bg-[#0B1324] border-white/10 text-[#94A3B8]'
                }`}
              >
                <p className="text-xs font-semibold truncate">{item.tm?.name ?? `Team ${item.side}`}</p>
                <p className="font-mono text-[11px] text-[#CBD5E1]">
                  XI: {item.draft.playingXiIds.length}/{playersPerSide} · Sub:{' '}
                  {item.draft.substituteIds.length} · Impact:{' '}
                  {item.draft.impactCandidateIds.length}/
                  {rulesConfig.impactPlayerEnabled ? rulesConfig.maxImpactSubsPerTeam : 0}
                </p>
              </button>
            ))}
          </div>

          {activeSquadTeam && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-[#94A3B8]">
                  Assign roles for {activeSquadTeam.name} ({activeSquadTeam.players.length} available)
                </p>
                {activeSquadTeam.players.length > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => handleAutoSelectFirstXi(squadTeamTab)}
                  >
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Auto-Fill First {Math.min(playersPerSide, activeSquadTeam.players.length)}</span>
                  </Button>
                )}
              </div>

              {activeSquadTeam.players.length === 0 ? (
                <p className="text-xs text-[#94A3B8] rounded-xl bg-[#0B1324] border border-white/10 p-4">
                  No players registered in {activeSquadTeam.name} yet. You can publish the match now and add players anytime in Teams &amp; Players.
                </p>
              ) : (
                <ul className="divide-y divide-white/10 max-h-72 overflow-y-auto rounded-xl bg-[#0B1324] border border-white/10 px-3">
                  {activeSquadTeam.players.map((pl) => {
                    const currentRole = getRoleInDraft(activeSquadDraft, pl.id);
                    return (
                      <li
                        key={pl.id}
                        className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <span className="font-semibold text-white">{pl.full_name}</span>
                          <span className="ml-2 text-[11px] text-[#94A3B8]">
                            {pl.playing_role?.replace('_', ' ') ?? 'all rounder'}
                            {pl.jersey_number !== null ? ` · #${pl.jersey_number}` : ''}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1 shrink-0">
                          {(
                            [
                              { id: 'playing_xi', label: t.playingXiLabel },
                              { id: 'substitute', label: t.substitutesLabel },
                              { id: 'impact_candidate', label: 'Impact' },
                              { id: 'none', label: 'Off' },
                            ] as const
                          ).map((btn) => (
                            <button
                              key={btn.id}
                              type="button"
                              onClick={() => handleSquadRoleChange(squadTeamTab, pl.id, btn.id)}
                              className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-semibold border transition-colors ${
                                currentRole === btn.id
                                  ? btn.id === 'playing_xi'
                                    ? 'bg-[#15803D] border-[#22C55E] text-white'
                                    : btn.id === 'impact_candidate'
                                    ? 'bg-[#1D4ED8] border-[#60A5FA] text-white'
                                    : btn.id === 'substitute'
                                    ? 'bg-[#334155] border-white/30 text-white'
                                    : 'bg-[#1E293B] border-white/20 text-[#94A3B8]'
                                  : 'bg-transparent border-white/10 text-[#94A3B8] hover:text-white'
                              }`}
                            >
                              {btn.label}
                            </button>
                          ))}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </div>
      )}

      {/* STEP 4: Rules, Toss & Review */}
      {step === 4 && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="wiz-toss-winner" className="block text-xs text-[#94A3B8] mb-1">
                Toss Winner (Optional)
              </label>
              <select
                id="wiz-toss-winner"
                value={tossWinnerTeamId}
                onChange={(e) => setTossWinnerTeamId(e.target.value)}
                className="w-full min-h-[44px] rounded-xl bg-[#0B1324] border border-white/15 px-3 text-sm text-white"
              >
                <option value="">Toss Pending</option>
                {teamA && <option value={teamA.id}>{teamA.name}</option>}
                {teamB && <option value={teamB.id}>{teamB.name}</option>}
              </select>
            </div>
            <div>
              <label htmlFor="wiz-toss-decision" className="block text-xs text-[#94A3B8] mb-1">
                Toss Decision
              </label>
              <select
                id="wiz-toss-decision"
                value={tossDecision}
                onChange={(e) =>
                  setTossDecision(
                    e.target.value === 'bat' || e.target.value === 'bowl' ? e.target.value : ''
                  )
                }
                disabled={!tossWinnerTeamId}
                className="w-full min-h-[44px] rounded-xl bg-[#0B1324] border border-white/15 px-3 text-sm text-white disabled:opacity-50"
              >
                <option value="">Select Decision</option>
                <option value="bat">Bat First</option>
                <option value="bowl">Bowl First</option>
              </select>
            </div>
          </div>

          {/* Collapsible Advanced Match Rules */}
          <div className="rounded-xl bg-[#0B1324] border border-white/10">
            <button
              type="button"
              onClick={() => setAdvancedOpen((prev) => !prev)}
              className="w-full min-h-[44px] px-4 py-2.5 flex items-center justify-between text-xs font-semibold text-white"
            >
              <span>Advanced Rules (Powerplays, Impact Sub Limit, Super Over)</span>
              {advancedOpen ? (
                <ChevronUp className="w-4 h-4 text-[#94A3B8]" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-4 h-4 text-[#94A3B8]" aria-hidden="true" />
              )}
            </button>
            {advancedOpen && (
              <div className="px-4 pb-4 pt-2 border-t border-white/10 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    id="wiz-powerplay-overs"
                    label="Powerplay Overs"
                    type="number"
                    min={0}
                    max={Math.min(50, oversLimit)}
                    value={rulesConfig.powerplayOvers}
                    onChange={(e) =>
                      setRulesConfig((prev) => ({
                        ...prev,
                        powerplayOvers: Math.max(0, Math.min(50, Number(e.target.value))),
                      }))
                    }
                  />
                  <Input
                    id="wiz-max-impact"
                    label="Max Impact Subs per Team (1–5)"
                    type="number"
                    min={1}
                    max={5}
                    value={rulesConfig.maxImpactSubsPerTeam}
                    onChange={(e) =>
                      setRulesConfig((prev) => ({
                        ...prev,
                        maxImpactSubsPerTeam: Math.max(1, Math.min(5, Number(e.target.value))),
                      }))
                    }
                  />
                </div>
                <div className="flex flex-wrap gap-5 text-xs text-[#CBD5E1]">
                  <label className="inline-flex items-center gap-2 cursor-pointer min-h-[36px]">
                    <input
                      type="checkbox"
                      checked={rulesConfig.impactPlayerEnabled}
                      onChange={(e) =>
                        setRulesConfig((prev) => ({
                          ...prev,
                          impactPlayerEnabled: e.target.checked,
                        }))
                      }
                      className="w-4 h-4 accent-[#15803D]"
                    />
                    <span>Impact Player Enabled</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer min-h-[36px]">
                    <input
                      type="checkbox"
                      checked={rulesConfig.superOverEnabled}
                      onChange={(e) =>
                        setRulesConfig((prev) => ({ ...prev, superOverEnabled: e.target.checked }))
                      }
                      className="w-4 h-4 accent-[#15803D]"
                    />
                    <span>Super Over Tie-Breaker</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer min-h-[36px]">
                    <input
                      type="checkbox"
                      checked={rulesConfig.allowNonConsecutiveBowler}
                      onChange={(e) =>
                        setRulesConfig((prev) => ({
                          ...prev,
                          allowNonConsecutiveBowler: e.target.checked,
                        }))
                      }
                      className="w-4 h-4 accent-[#15803D]"
                    />
                    <span>Allow Back-to-Back Overs by Bowler (Street Rules)</span>
                  </label>
                </div>
              </div>
            )}
          </div>

          {/* Review Summary */}
          <div className="rounded-xl bg-[#0B1324] border border-white/10 p-4 space-y-2 text-xs">
            <p className="font-semibold text-white">Review Match Summary</p>
            <p className="text-[#CBD5E1]">
              {matchTitle || `${teamA?.name ?? 'Team A'} vs ${teamB?.name ?? 'Team B'}`} ·{' '}
              <span className="font-mono">{matchFormat} ({oversLimit} ov)</span> · {playersPerSide}/side
            </p>
            <p className="text-[#94A3B8]">
              {venue || 'Ground TBD'} · {new Date(scheduledAt).toLocaleString()}
            </p>
            <p className="text-[#94A3B8]">
              Powerplay: {rulesConfig.powerplayOvers} ov · Impact Player:{' '}
              {rulesConfig.impactPlayerEnabled
                ? `Enabled (max ${rulesConfig.maxImpactSubsPerTeam}/team)`
                : 'Disabled'}{' '}
              · Super Over: {rulesConfig.superOverEnabled ? 'Enabled' : 'Disabled'}
            </p>
          </div>
        </div>
      )}

      {/* Wizard Navigation */}
      <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          {step > 1 && (
            <Button
              type="button"
              variant="secondary"
              size="md"
              onClick={() => setStep((prev) => (prev - 1) as WizardStep)}
            >
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              <span>Back</span>
            </Button>
          )}
          {onCancel && (
            <Button type="button" variant="ghost" size="md" onClick={onCancel}>
              Overview
            </Button>
          )}
        </div>

        <div>
          {step < 4 ? (
            <Button
              type="button"
              variant="primary"
              size="md"
              onClick={() => setStep((prev) => (prev + 1) as WizardStep)}
            >
              <span>Next</span>
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </Button>
          ) : (
            <Button
              type="button"
              variant="primary"
              size="md"
              disabled={submitting}
              onClick={handlePublishMatch}
            >
              <Check className="w-4 h-4" aria-hidden="true" />
              <span>
                {submitting
                  ? 'Publishing Match...'
                  : isConfigured
                  ? 'Publish Match'
                  : 'Validate & Preview Match'}
              </span>
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
};
