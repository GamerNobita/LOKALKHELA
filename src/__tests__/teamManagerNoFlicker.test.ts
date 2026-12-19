import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import {
  applyAddedPlayer,
  applyCreatedTeam,
  applyRemovedPlayer,
  applyTransferredPlayer,
  applyUpdatedPlayer,
  applyUpdatedTeam,
  createLatestRequestGuard,
  preserveSelectedTeamId,
  shouldShowInitialTeamLoader,
} from '../lib/teamState';
import type { TeamWithRoster } from '../services/teamService';
import type { PlayerRow, TeamRow } from '../types/database';

const ROOT = process.cwd();

function readFile(relPath: string): string {
  return fs.readFileSync(path.resolve(ROOT, relPath), 'utf8');
}

const makePlayer = (overrides: Partial<PlayerRow> = {}): PlayerRow => ({
  id: 'p-1',
  team_id: 't-1',
  full_name: 'Rafiul Islam',
  playing_role: 'batter',
  batting_style: 'Right-hand bat',
  bowling_style: null,
  jersey_number: 7,
  photo_url: null,
  linked_profile_id: null,
  created_by: 'u-1',
  is_active: true,
  ...overrides,
});

const makeTeam = (overrides: Partial<TeamWithRoster> = {}): TeamWithRoster => ({
  id: 't-1',
  name: 'Alpha CC',
  short_name: 'ALP',
  city: 'Dhaka',
  logo_url: null,
  primary_color: '#15803D',
  description: '',
  created_by: 'u-1',
  created_at: '2026-12-01T00:00:00.000Z',
  players: [],
  ...overrides,
});

describe('Team Manager Flicker & Re-Fetch Loop Regression Tests', () => {
  it('shows the blocking Loading teams state only on initial empty mount, never during background refreshes', () => {
    // Cold initial load (nothing loaded yet, 0 teams)
    expect(
      shouldShowInitialTeamLoader({
        isInitialLoading: true,
        hasLoadedOnce: false,
        teamCount: 0,
      })
    ).toBe(true);

    // Background refresh when teams are already displayed — MUST NOT flicker to loader
    expect(
      shouldShowInitialTeamLoader({
        isInitialLoading: true,
        hasLoadedOnce: true,
        teamCount: 2,
      })
    ).toBe(false);

    // Background refresh when account genuinely has 0 teams after first fetch
    expect(
      shouldShowInitialTeamLoader({
        isInitialLoading: false,
        hasLoadedOnce: true,
        teamCount: 0,
      })
    ).toBe(false);

    // Seeded initial teams supplied by parent — NEVER flashes loader
    expect(
      shouldShowInitialTeamLoader({
        isInitialLoading: false,
        hasLoadedOnce: true,
        teamCount: 1,
      })
    ).toBe(false);
  });

  it('preserves selectedTeamId across refreshes when the team still exists and falls back safely otherwise', () => {
    const t1 = makeTeam({ id: 't-1', name: 'Alpha CC' });
    const t2 = makeTeam({ id: 't-2', name: 'Bravo XI', short_name: 'BRV' });

    expect(preserveSelectedTeamId([t1, t2], 't-2')).toBe('t-2');
    expect(preserveSelectedTeamId([t1, t2], 'deleted-id')).toBe('t-1');
    expect(preserveSelectedTeamId([t1, t2], 't-1', 't-2')).toBe('t-2');
    expect(preserveSelectedTeamId([], 't-1')).toBe('');
  });

  it('updates only the affected team or player for CRUD & transfer operations without full-list reload', () => {
    const p1 = makePlayer({ id: 'p-1', team_id: 't-1', full_name: 'Arif' });
    const p2 = makePlayer({ id: 'p-2', team_id: 't-2', full_name: 'Babu', jersey_number: 10 });
    const t1 = makeTeam({ id: 't-1', name: 'Alpha CC', players: [p1] });
    const t2 = makeTeam({ id: 't-2', name: 'Bravo XI', short_name: 'BRV', players: [p2] });

    // Create team
    const newTeam: TeamRow = {
      id: 't-3',
      name: 'Comets',
      short_name: 'CMT',
      city: 'Cumilla',
      logo_url: null,
      primary_color: '#0EA5E9',
      description: '',
      created_by: 'u-1',
      created_at: '2026-12-02T00:00:00.000Z',
    };
    const afterCreate = applyCreatedTeam([t1, t2], newTeam);
    expect(afterCreate.map((tm) => tm.id)).toEqual(['t-1', 't-2', 't-3']);
    // Unrelated team object reference preserved
    expect(afterCreate[0]).toBe(t1);
    expect(afterCreate[1]).toBe(t2);

    // Update team metadata keeps its existing players intact
    const afterTeamEdit = applyUpdatedTeam(afterCreate, {
      ...t1,
      city: 'Sylhet',
    });
    expect(afterTeamEdit.find((tm) => tm.id === 't-1')?.city).toBe('Sylhet');
    expect(afterTeamEdit.find((tm) => tm.id === 't-1')?.players).toEqual([p1]);

    // Add player updates only the target team
    const p3 = makePlayer({ id: 'p-3', team_id: 't-1', full_name: 'Shakib', jersey_number: 75 });
    const afterAddPlayer = applyAddedPlayer([t1, t2], 't-1', p3);
    expect(afterAddPlayer[0].players.map((p) => p.id)).toEqual(['p-1', 'p-3']);
    expect(afterAddPlayer[1]).toBe(t2);

    // Edit player updates only that player
    const afterEditPlayer = applyUpdatedPlayer(afterAddPlayer, 't-1', {
      ...p3,
      jersey_number: 99,
    });
    expect(afterEditPlayer[0].players.find((p) => p.id === 'p-3')?.jersey_number).toBe(99);
    expect(afterEditPlayer[1]).toBe(t2);

    // Transfer player moves atomically between source & destination
    const afterTransfer = applyTransferredPlayer(afterEditPlayer, 't-1', 't-2', p1);
    expect(afterTransfer[0].players.map((p) => p.id)).toEqual(['p-3']);
    expect(afterTransfer[1].players.map((p) => p.id)).toEqual(['p-1', 'p-2']);
    expect(afterTransfer[1].players.find((p) => p.id === 'p-1')?.team_id).toBe('t-2');

    // Remove player removes only that player
    const afterRemove = applyRemovedPlayer(afterTransfer, 't-1', 'p-3');
    expect(afterRemove[0].players).toEqual([]);
    expect(afterRemove[1].players.map((p) => p.id)).toEqual(['p-1', 'p-2']);
  });

  it('drops stale out-of-order concurrent responses so older data never overwrites newer state', async () => {
    const guard = createLatestRequestGuard();
    const applied: string[] = [];

    const req1 = guard.next();
    const req2 = guard.next();

    // Newer request resolves first
    await Promise.resolve().then(() => {
      if (guard.isLatest(req2)) applied.push('fresh-response');
    });

    // Older slower request resolves afterwards — must be ignored
    await Promise.resolve().then(() => {
      if (guard.isLatest(req1)) applied.push('stale-response');
    });

    expect(applied).toEqual(['fresh-response']);
  });

  it('breaks the AdminDashboardPage <-> TeamManagerPanel callback loop and avoids unnecessary Realtime/CRUD reloads', () => {
    const teamSrc = readFile('src/components/cricket/TeamManagerPanel.tsx');
    const adminSrc = readFile('src/pages/AdminDashboardPage.tsx');
    const realtimeSrc = readFile('src/hooks/useMatchRealtime.ts');

    // Root cause #1 fixed: onTeamsUpdated stored in ref, NOT in loadTeams deps
    expect(teamSrc).toContain('onTeamsUpdatedRef.current = onTeamsUpdated');
    expect(teamSrc).not.toMatch(/\[isConfigured,\s*onTeamsUpdated\]/);

    // Root cause #2 fixed: AdminDashboardPage passes memoized callback & primitive userId
    expect(adminSrc).toContain('const handleTeamsUpdated = useCallback(');
    expect(adminSrc).toContain('onTeamsUpdated={handleTeamsUpdated}');
    expect(adminSrc).not.toMatch(/onTeamsUpdated=\{\(list\)\s*=>/);
    expect(adminSrc).toContain('const userId = user?.id ?? null;');
    // teams tab no longer triggers a duplicate parallel fetchTeamsWithPlayers inside AdminDashboardPage
    expect(adminSrc).not.toContain("activeTab === 'teams' || activeTab === 'match-setup'");

    // Root cause #3 fixed: CRUD handlers update affected team/player locally, zero await loadTeams()
    const mutationBlock = teamSrc.slice(teamSrc.indexOf('const handleSaveTeam'));
    expect(mutationBlock).not.toContain('await loadTeams(');
    expect(teamSrc).toContain('requestGuardRef.current.isLatest(seq)');
    expect(teamSrc).toContain('shouldShowInitialTeamLoader(');
    expect(teamSrc).toContain('preserveSelectedTeamId(');

    // Realtime hook stays properly ref-stabilized with [matchId, enabled] and cleanup
    expect(realtimeSrc).toContain('callbacksRef.current =');
    expect(realtimeSrc).toContain('}, [matchId, enabled]);');
    expect(realtimeSrc).toContain('removeChannel(channel)');
    // TeamManagerPanel does not mount Realtime subscriptions at all
    expect(teamSrc).not.toContain('useMatchRealtime');
  });
});
