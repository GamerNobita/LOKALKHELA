import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import {
  buildCalendarDateWindow,
  filterUpcomingMatchesByDate,
  formatCalendarTime,
  parseMatchDateKey,
} from '../lib/matchCalendar';
import type { PublicMatchCardModel } from '../services/publicService';

function makeMockMatch(
  overrides: Partial<PublicMatchCardModel> & Pick<PublicMatchCardModel, 'id' | 'scheduledAt' | 'status'>
): PublicMatchCardModel {
  return {
    isSample: false,
    tournamentId: 't-1',
    tournamentName: 'Local Cup',
    formatLabel: 'T10',
    oversLimit: 10,
    playersPerSide: 11,
    venue: 'Main Ground',
    statusNote: 'Starts soon',
    teamA: { id: 'ta', name: 'Team Alpha', shortName: 'ALP' },
    teamB: { id: 'tb', name: 'Team Bravo', shortName: 'BRV' },
    ...overrides,
  };
}

describe('MatchCalendar domain & HomePage integration', () => {
  it('parses YYYY-MM-DD date keys from both ISO and sample BST scheduledAt formats', () => {
    expect(parseMatchDateKey('2026-11-27 18:00 BST')).toBe('2026-11-27');
    expect(parseMatchDateKey('2026-12-03T14:30:00Z')).toBe('2026-12-03');
    expect(parseMatchDateKey('2026-12-05T19:00:00+06:00')).toBe('2026-12-05');
    expect(parseMatchDateKey('invalid-date')).toBeNull();
  });

  it('formats scheduled match times cleanly', () => {
    expect(formatCalendarTime('2026-11-27 18:00 BST', 'en')).toBe('18:00 BST');
    expect(formatCalendarTime('2026-11-27T12:30:00Z', 'en').length).toBeGreaterThan(0);
  });

  it('builds a chronological horizontal date window with fixture counts and custom picked dates', () => {
    const matches: PublicMatchCardModel[] = [
      makeMockMatch({ id: 'm1', scheduledAt: '2026-11-27 18:00 BST', status: 'upcoming' }),
      makeMockMatch({ id: 'm2', scheduledAt: '2026-11-27 20:00 BST', status: 'upcoming' }),
      makeMockMatch({ id: 'm3', scheduledAt: '2026-12-10T15:00:00Z', status: 'upcoming' }),
    ];

    const buckets = buildCalendarDateWindow(matches, {
      referenceDate: new Date(2026, 10, 26), // 2026-11-26 local
      daysCount: 7,
      language: 'en',
      extraSelectedDateKey: '2026-12-15',
    });

    // 7 rolling days + 2026-12-10 + 2026-12-15 = 9 buckets
    expect(buckets).toHaveLength(9);
    expect(buckets[0].dateKey).toBe('2026-11-26');
    expect(buckets[0].isToday).toBe(true);
    expect(buckets[1].dateKey).toBe('2026-11-27');
    expect(buckets[1].matchCount).toBe(2);
    expect(buckets.find((b) => b.dateKey === '2026-12-10')?.matchCount).toBe(1);
    expect(buckets.find((b) => b.dateKey === '2026-12-15')?.matchCount).toBe(0);
  });

  it('filters strictly upcoming matches sorted chronologically and supports per-date filtering', () => {
    const matches: PublicMatchCardModel[] = [
      makeMockMatch({ id: 'live-1', scheduledAt: '2026-11-27 14:00 BST', status: 'live' }),
      makeMockMatch({ id: 'done-1', scheduledAt: '2026-11-25 14:00 BST', status: 'completed' }),
      makeMockMatch({ id: 'up-late', scheduledAt: '2026-11-29 18:00 BST', status: 'upcoming' }),
      makeMockMatch({ id: 'up-early', scheduledAt: '2026-11-27 16:00 BST', status: 'upcoming' }),
    ];

    const allUpcoming = filterUpcomingMatchesByDate(matches, 'all');
    expect(allUpcoming.map((m) => m.id)).toEqual(['up-early', 'up-late']);

    const nov27 = filterUpcomingMatchesByDate(matches, '2026-11-27');
    expect(nov27.map((m) => m.id)).toEqual(['up-early']);

    const emptyDay = filterUpcomingMatchesByDate(matches, '2026-11-28');
    expect(emptyDay).toHaveLength(0);
  });

  it('mounts MatchCalendar inside HomePage with horizontal scroll timeline and date picker', () => {
    const homeSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/HomePage.tsx'), 'utf8');
    const calSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/cricket/MatchCalendar.tsx'),
      'utf8'
    );
    expect(homeSrc).toContain('<MatchCalendar');
    expect(calSrc).toContain('type="date"');
    expect(calSrc).toContain('overflow-x-auto');
  });
});
