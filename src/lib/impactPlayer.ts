import {
  DEFAULT_MATCH_RULES_CONFIG,
  type MatchRow,
  type MatchRulesConfig,
  type MatchSquadMemberRow,
  type MatchSubstitutionRow,
  type PlayerRow,
} from '../types/database';

export const MAX_IMPACT_CANDIDATES_PER_TEAM = 5;
export const DEFAULT_MAX_IMPACT_SUBS_PER_TEAM = 1;
export const IMPACT_SUB_LIMIT_OPTIONS = [1, 2, 3, 4, 5] as const;

export function parseMatchRulesConfig(
  raw?: Partial<MatchRulesConfig> | null
): MatchRulesConfig {
  return {
    impactPlayerEnabled:
      raw?.impactPlayerEnabled ?? DEFAULT_MATCH_RULES_CONFIG.impactPlayerEnabled,
    maxImpactSubsPerTeam: Math.max(
      1,
      Math.min(
        MAX_IMPACT_CANDIDATES_PER_TEAM,
        Math.trunc(raw?.maxImpactSubsPerTeam ?? DEFAULT_MATCH_RULES_CONFIG.maxImpactSubsPerTeam)
      )
    ),
    powerplayOvers: Math.max(
      0,
      Math.min(50, Math.trunc(raw?.powerplayOvers ?? DEFAULT_MATCH_RULES_CONFIG.powerplayOvers))
    ),
    superOverEnabled: raw?.superOverEnabled ?? DEFAULT_MATCH_RULES_CONFIG.superOverEnabled,
    allowNonConsecutiveBowler:
      raw?.allowNonConsecutiveBowler ?? DEFAULT_MATCH_RULES_CONFIG.allowNonConsecutiveBowler,
  };
}

/**
 * Match-level rules (overs, teams, Impact Player limit 1..5) lock once the
 * match leaves 'scheduled' or once any innings has started.
 */
export function canEditMatchRules(
  match: Pick<MatchRow, 'status'> | null | undefined,
  inningsCount = 0
): boolean {
  if (!match) return true;
  return match.status === 'scheduled' && inningsCount === 0;
}

export interface TeamSquadSelectionDraft {
  playingXiIds: string[];
  substituteIds: string[];
  impactCandidateIds: string[];
}

export interface SquadNominationValidationResult {
  valid: boolean;
  errors: string[];
}

export function validateTeamSquadSelection(params: {
  teamName: string;
  playersPerSide: number;
  impactPlayerEnabled: boolean;
  maxImpactCandidates?: number;
  draft: TeamSquadSelectionDraft;
}): SquadNominationValidationResult {
  const errors: string[] = [];
  const { teamName, playersPerSide, impactPlayerEnabled, draft } = params;
  const maxImpact = Math.max(
    1,
    Math.min(
      MAX_IMPACT_CANDIDATES_PER_TEAM,
      Math.trunc(params.maxImpactCandidates ?? MAX_IMPACT_CANDIDATES_PER_TEAM)
    )
  );

  const xiSet = new Set(draft.playingXiIds);
  const subSet = new Set(draft.substituteIds);
  const impactSet = new Set(draft.impactCandidateIds);

  if (xiSet.size !== draft.playingXiIds.length) {
    errors.push(`${teamName}: Duplicate players found in Playing XI.`);
  }
  if (draft.playingXiIds.length > playersPerSide) {
    errors.push(
      `${teamName}: Playing XI cannot exceed ${playersPerSide} players per side.`
    );
  }
  if (draft.impactCandidateIds.length > maxImpact) {
    errors.push(
      `${teamName}: Maximum ${maxImpact} Impact Player candidate${maxImpact === 1 ? '' : 's'} allowed for this match.`
    );
  }
  if (!impactPlayerEnabled && draft.impactCandidateIds.length > 0) {
    errors.push(
      `${teamName}: Enable the Impact Player rule in Match Rules to nominate Impact candidates.`
    );
  }

  for (const id of impactSet) {
    if (xiSet.has(id)) {
      errors.push(`${teamName}: A player cannot be in both Playing XI and Impact Candidates.`);
      break;
    }
    if (subSet.has(id)) {
      errors.push(`${teamName}: A player cannot be both a regular Substitute and Impact Candidate.`);
      break;
    }
  }

  for (const id of subSet) {
    if (xiSet.has(id)) {
      errors.push(`${teamName}: A player cannot be in both Playing XI and Substitutes.`);
      break;
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

export function validateMatchSquadNominations(params: {
  playersPerSide: number;
  impactPlayerEnabled: boolean;
  maxImpactCandidates?: number;
  teamAName: string;
  teamBName: string;
  teamA: TeamSquadSelectionDraft;
  teamB: TeamSquadSelectionDraft;
}): SquadNominationValidationResult {
  const resA = validateTeamSquadSelection({
    teamName: params.teamAName,
    playersPerSide: params.playersPerSide,
    impactPlayerEnabled: params.impactPlayerEnabled,
    maxImpactCandidates: params.maxImpactCandidates,
    draft: params.teamA,
  });
  const resB = validateTeamSquadSelection({
    teamName: params.teamBName,
    playersPerSide: params.playersPerSide,
    impactPlayerEnabled: params.impactPlayerEnabled,
    maxImpactCandidates: params.maxImpactCandidates,
    draft: params.teamB,
  });

  const errors = [...resA.errors, ...resB.errors];

  const allTeamAIds = new Set([
    ...params.teamA.playingXiIds,
    ...params.teamA.substituteIds,
    ...params.teamA.impactCandidateIds,
  ]);
  const allTeamBIds = [
    ...params.teamB.playingXiIds,
    ...params.teamB.substituteIds,
    ...params.teamB.impactCandidateIds,
  ];
  if (allTeamBIds.some((id) => allTeamAIds.has(id))) {
    errors.push('A player cannot be nominated for both Team A and Team B in the same match.');
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

export interface ImpactSubstitutionValidationInput {
  matchStatus: MatchRow['status'];
  isSuperOver?: boolean;
  rulesConfig: MatchRulesConfig;
  squadMembers: readonly MatchSquadMemberRow[];
  existingSubstitutions: readonly MatchSubstitutionRow[];
  teamId: string;
  playerOutId: string;
  playerInId: string;
  isAuthorizedScorer: boolean;
  activeCreasePlayerIds?: readonly string[];
}

export interface ImpactSubstitutionValidationResult {
  valid: boolean;
  errors: string[];
  usedForTeam: number;
  maxForTeam: number;
}

export function validateImpactSubstitution(
  input: ImpactSubstitutionValidationInput
): ImpactSubstitutionValidationResult {
  const errors: string[] = [];
  const maxForTeam = Math.max(
    1,
    Math.min(MAX_IMPACT_CANDIDATES_PER_TEAM, input.rulesConfig.maxImpactSubsPerTeam)
  );
  const activeSubstitutions = input.existingSubstitutions.filter((s) => !s.is_voided);
  const teamSubs = activeSubstitutions.filter(
    (s) => s.team_id === input.teamId && s.substitution_type === 'impact_player'
  );
  const usedForTeam = teamSubs.length;

  if (!input.isAuthorizedScorer) {
    errors.push('Only the Match Owner or an approved match scorer can introduce an Impact Player.');
  }

  if (!input.rulesConfig.impactPlayerEnabled) {
    errors.push('Impact Player substitutions are disabled for this match.');
  }

  if (input.matchStatus === 'completed' || input.matchStatus === 'abandoned') {
    errors.push(`Impact Player substitutions are not allowed when match is ${input.matchStatus}.`);
  }

  if (input.isSuperOver) {
    errors.push('Impact Player substitutions are not allowed during a Super Over.');
  }

  if (!input.playerOutId || !input.playerInId) {
    errors.push('Select both an outgoing Playing XI player and an incoming Impact candidate.');
  } else if (input.playerOutId === input.playerInId) {
    errors.push('Outgoing player and incoming Impact Player must be different.');
  }

  if (usedForTeam >= maxForTeam) {
    errors.push(
      `Substitution limit reached (${usedForTeam}/${maxForTeam} Impact Player substitution${maxForTeam === 1 ? '' : 's'} used by this team).`
    );
  }

  const outMember = input.squadMembers.find(
    (m) => m.team_id === input.teamId && m.player_id === input.playerOutId
  );
  const inMember = input.squadMembers.find(
    (m) => m.team_id === input.teamId && m.player_id === input.playerInId
  );

  if (!outMember || outMember.squad_role !== 'playing_xi') {
    errors.push('Outgoing player must be an active Playing XI member who has not been substituted out.');
  }

  if (!inMember || inMember.squad_role !== 'impact_candidate') {
    errors.push('Incoming player must be an unused nominated Impact Player candidate for this team.');
  }

  const alreadySubstituted = activeSubstitutions.some(
    (s) =>
      s.player_out_id === input.playerOutId ||
      s.player_in_id === input.playerInId ||
      s.player_out_id === input.playerInId ||
      s.player_in_id === input.playerOutId
  );
  if (alreadySubstituted) {
    errors.push('Duplicate substitution: one of the selected players has already been substituted.');
  }

  if (input.activeCreasePlayerIds?.includes(input.playerOutId)) {
    errors.push(
      'An active batter currently at the crease cannot be subbed out mid-stay unless retired or dismissed first.'
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    usedForTeam,
    maxForTeam,
  };
}

export interface ImpactReversalValidationResult {
  valid: boolean;
  errors: string[];
}

export function validateImpactSubstitutionReversal(params: {
  matchStatus: MatchRow['status'];
  substitution: MatchSubstitutionRow;
  isAuthorizedScorer: boolean;
  incomingPlayerHasRecordedBallAfterSub?: boolean;
}): ImpactReversalValidationResult {
  const errors: string[] = [];

  if (!params.isAuthorizedScorer) {
    errors.push('Only the Match Owner or an approved match scorer can reverse a substitution.');
  }
  if (params.substitution.is_voided) {
    errors.push('This substitution has already been voided in the audit log.');
  }
  if (params.matchStatus === 'completed' || params.matchStatus === 'abandoned') {
    errors.push(`Substitutions cannot be reversed after a match is ${params.matchStatus}.`);
  }
  if (params.incomingPlayerHasRecordedBallAfterSub) {
    errors.push(
      'Incoming player already batted or bowled after this substitution. Void those deliveries first before reversing.'
    );
  }

  return { valid: errors.length === 0, errors };
}

export function getActivePlayingPlayersForTeam(
  players: readonly PlayerRow[],
  squadMembers: readonly MatchSquadMemberRow[],
  teamId: string
): PlayerRow[] {
  const teamSquad = squadMembers.filter((m) => m.team_id === teamId);
  if (teamSquad.length === 0) {
    return players.filter((p) => p.team_id === teamId && p.is_active);
  }
  const activeIds = new Set(
    teamSquad
      .filter((m) => m.squad_role === 'playing_xi' || m.squad_role === 'impact_in')
      .map((m) => m.player_id)
  );
  return players.filter((p) => activeIds.has(p.id));
}

export function getImpactCandidatesForTeam(
  players: readonly PlayerRow[],
  squadMembers: readonly MatchSquadMemberRow[],
  teamId: string
): PlayerRow[] {
  const candidateIds = new Set(
    squadMembers
      .filter((m) => m.team_id === teamId && m.squad_role === 'impact_candidate')
      .map((m) => m.player_id)
  );
  return players.filter((p) => candidateIds.has(p.id));
}
