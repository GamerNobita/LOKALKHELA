import type { TeamWithRoster } from '../services/teamService';
import type { PlayerRow, TeamRow } from '../types/database';

/**
 * Tracks the latest async request ID so stale/out-of-order concurrent
 * responses can never overwrite newer state.
 */
export function createLatestRequestGuard() {
  let latestSeq = 0;
  return {
    next(): number {
      latestSeq += 1;
      return latestSeq;
    },
    isLatest(seq: number): boolean {
      return seq === latestSeq;
    },
    current(): number {
      return latestSeq;
    },
  };
}

/**
 * Shows the blocking "Loading teams..." placeholder strictly during the
 * first fetch before any team list has loaded — never during background refreshes.
 */
export function shouldShowInitialTeamLoader(params: {
  isInitialLoading: boolean;
  hasLoadedOnce: boolean;
  teamCount: number;
}): boolean {
  return params.isInitialLoading && !params.hasLoadedOnce && params.teamCount === 0;
}

/**
 * Keeps the user's selected team selected across refreshes whenever it still exists.
 */
export function preserveSelectedTeamId(
  teams: readonly TeamWithRoster[],
  currentSelectedId: string,
  preferredId?: string
): string {
  if (preferredId && teams.some((tm) => tm.id === preferredId)) {
    return preferredId;
  }
  if (currentSelectedId && teams.some((tm) => tm.id === currentSelectedId)) {
    return currentSelectedId;
  }
  return teams[0]?.id ?? '';
}

function sortTeamsByName(teams: readonly TeamWithRoster[]): TeamWithRoster[] {
  return [...teams].sort((a, b) => a.name.localeCompare(b.name));
}

function sortPlayersByName(players: readonly PlayerRow[]): PlayerRow[] {
  return [...players].sort((a, b) => a.full_name.localeCompare(b.full_name));
}

export function applyCreatedTeam(
  teams: readonly TeamWithRoster[],
  created: TeamRow
): TeamWithRoster[] {
  if (teams.some((tm) => tm.id === created.id)) {
    return applyUpdatedTeam(teams, created);
  }
  return sortTeamsByName([...teams, { ...created, players: [] }]);
}

export function applyUpdatedTeam(
  teams: readonly TeamWithRoster[],
  updated: TeamRow
): TeamWithRoster[] {
  return sortTeamsByName(
    teams.map((tm) =>
      tm.id === updated.id
        ? {
            ...tm,
            ...updated,
            players: tm.players,
          }
        : tm
    )
  );
}

export function applyAddedPlayer(
  teams: readonly TeamWithRoster[],
  teamId: string,
  player: PlayerRow
): TeamWithRoster[] {
  return teams.map((tm) => {
    if (tm.id !== teamId) return tm;
    const withoutDup = tm.players.filter((p) => p.id !== player.id);
    return {
      ...tm,
      players: sortPlayersByName([...withoutDup, player]),
    };
  });
}

export function applyUpdatedPlayer(
  teams: readonly TeamWithRoster[],
  teamId: string,
  player: PlayerRow
): TeamWithRoster[] {
  return teams.map((tm) => {
    if (tm.id !== teamId) return tm;
    return {
      ...tm,
      players: sortPlayersByName(
        tm.players.map((p) => (p.id === player.id ? player : p))
      ),
    };
  });
}

export function applyRemovedPlayer(
  teams: readonly TeamWithRoster[],
  teamId: string,
  playerId: string
): TeamWithRoster[] {
  return teams.map((tm) => {
    if (tm.id !== teamId) return tm;
    return {
      ...tm,
      players: tm.players.filter((p) => p.id !== playerId),
    };
  });
}

export function applyTransferredPlayer(
  teams: readonly TeamWithRoster[],
  sourceTeamId: string,
  targetTeamId: string,
  player: PlayerRow
): TeamWithRoster[] {
  if (sourceTeamId === targetTeamId) return [...teams];
  return teams.map((tm) => {
    if (tm.id === sourceTeamId) {
      return {
        ...tm,
        players: tm.players.filter((p) => p.id !== player.id),
      };
    }
    if (tm.id === targetTeamId) {
      const withoutDup = tm.players.filter((p) => p.id !== player.id);
      return {
        ...tm,
        players: sortPlayersByName([
          ...withoutDup,
          { ...player, team_id: targetTeamId },
        ]),
      };
    }
    return tm;
  });
}
