import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();

function readFile(relPath: string): string {
  return fs.readFileSync(path.resolve(ROOT, relPath), 'utf8');
}

describe('TeamManagerPanel Mobile Responsive Layout Contracts', () => {
  it('uses single-column ordered flow below 1024px and keeps two-column layout at lg (1024px+)', () => {
    const src = readFile('src/components/cricket/TeamManagerPanel.tsx');

    expect(src).toContain('grid-cols-1 lg:grid-cols-12');
    expect(src).toContain('lg:col-span-5');
    expect(src).toContain('lg:col-span-7');

    // Exact mobile stacking order: Create Team -> Select Team -> Add Player -> Squad Roster
    const createTeamIdx = src.indexOf('Create New Team');
    const selectTeamIdx = src.indexOf('Select Team to Manage Roster');
    const addPlayerIdx = src.indexOf('t.addStandalonePlayer');
    const rosterIdx = src.indexOf('Squad Roster (');

    expect(createTeamIdx).toBeGreaterThan(-1);
    expect(selectTeamIdx).toBeGreaterThan(createTeamIdx);
    expect(addPlayerIdx).toBeGreaterThan(selectTeamIdx);
    expect(rosterIdx).toBeGreaterThan(addPlayerIdx);
  });

  it('prevents horizontal overflow, nested mobile scroll traps, sticky/fixed jumps, and iOS input focus zoom', () => {
    const teamSrc = readFile('src/components/cricket/TeamManagerPanel.tsx');
    const inputSrc = readFile('src/components/ui/Input.tsx');
    const appShellSrc = readFile('src/components/layout/AppShell.tsx');
    const adminSrc = readFile('src/pages/AdminDashboardPage.tsx');
    const cssSrc = readFile('src/index.css');

    // No sticky or fixed panels inside TeamManagerPanel
    expect(teamSrc).not.toMatch(/\b(sticky|fixed)\b/);

    // Team list scroll container is only capped on desktop (lg+), not trapped on mobile
    expect(teamSrc).toContain('lg:max-h-80 lg:overflow-y-auto');
    expect(teamSrc).not.toMatch(/className="[^"]*\bmax-h-80 overflow-y-auto\b/);

    // Form controls use 16px (text-base) on mobile to prevent iOS Safari focus auto-zoom
    expect(inputSrc).toContain('text-base sm:text-sm');
    expect(inputSrc).toContain('min-w-0 max-w-full');
    expect(teamSrc).toContain('text-base sm:text-xs');
    expect(teamSrc).toContain('text-base sm:text-[11px]');

    // Sibling buttons instead of nested <span role="button"> inside <button>
    expect(teamSrc).not.toContain('role="button"');

    // Parent layout prevents horizontal overflow without breaking sticky headers
    expect(appShellSrc).toContain('overflow-x-clip');
    expect(appShellSrc).toContain('min-w-0 max-w-7xl');
    expect(adminSrc).toContain('flex-col lg:flex-row lg:items-center');
    expect(cssSrc).toContain('overflow-x: clip');
    // Smooth scrolling is scoped to tablet/desktop so mobile keyboard focus doesn't jump slowly
    expect(cssSrc).toContain('@media (min-width: 768px) and (prefers-reduced-motion: no-preference)');
  });

  it('preserves all Team CRUD, standalone player, deletion, and transfer actions', () => {
    const teamSrc = readFile('src/components/cricket/TeamManagerPanel.tsx');
    for (const sym of [
      'handleSaveTeam',
      'handleSavePlayer',
      'handleRemovePlayer',
      'handleTransferPlayer',
      'createTeamRich',
      'updateTeamRich',
      'createStandalonePlayer',
      'updateStandalonePlayer',
      'removePlayerFromTeam',
      'transferPlayerToTeam',
    ]) {
      expect(teamSrc).toContain(sym);
    }
  });
});
