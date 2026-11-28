import type { PublicMatchCardModel } from '../services/publicService';

export interface CalendarDayBucket {
  dateKey: string; // YYYY-MM-DD
  weekdayShort: string;
  dayNumber: string;
  monthShort: string;
  isToday: boolean;
  matchCount: number;
}

/**
 * Extracts a canonical YYYY-MM-DD key from either ISO timestamps
 * (e.g. "2026-11-27T18:00:00Z") or human-readable sample timestamps
 * (e.g. "2026-11-27 18:00 BST").
 */
export function parseMatchDateKey(scheduledAt: string): string | null {
  const trimmed = scheduledAt.trim();
  const isoPrefixMatch = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed);
  if (isoPrefixMatch) {
    return isoPrefixMatch[1];
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  const yyyy = parsed.getFullYear();
  const mm = String(parsed.getMonth() + 1).padStart(2, '0');
  const dd = String(parsed.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Formats a match's scheduled time cleanly for display on Match Calendar cards.
 */
export function formatCalendarTime(scheduledAt: string, language: 'en' | 'bn' = 'en'): string {
  const trimmed = scheduledAt.trim();
  // Handle sample string like "2026-11-27 18:00 BST"
  const sampleTimeMatch = /^\d{4}-\d{2}-\d{2}\s+(\d{2}:\d{2}(?:\s+[A-Z]{2,5})?)$/.exec(trimmed);
  if (sampleTimeMatch) {
    return sampleTimeMatch[1];
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return trimmed;
  }

  try {
    return new Intl.DateTimeFormat(language === 'bn' ? 'bn-BD' : 'en-US', {
      hour: 'numeric',
      minute: '2-digit',
    }).format(parsed);
  } catch {
    return trimmed;
  }
}

export function getTodayDateKey(referenceDate: Date = new Date()): string {
  const yyyy = referenceDate.getFullYear();
  const mm = String(referenceDate.getMonth() + 1).padStart(2, '0');
  const dd = String(referenceDate.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function formatDayLabels(
  dateKey: string,
  language: 'en' | 'bn'
): { weekdayShort: string; dayNumber: string; monthShort: string } {
  const [y, m, d] = dateKey.split('-').map(Number);
  const utcDate = new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1));
  const locale = language === 'bn' ? 'bn-BD' : 'en-US';
  try {
    return {
      weekdayShort: new Intl.DateTimeFormat(locale, {
        weekday: 'short',
        timeZone: 'UTC',
      }).format(utcDate),
      dayNumber: String(d).padStart(2, '0'),
      monthShort: new Intl.DateTimeFormat(locale, {
        month: 'short',
        timeZone: 'UTC',
      }).format(utcDate),
    };
  } catch {
    return {
      weekdayShort: 'Day',
      dayNumber: String(d).padStart(2, '0'),
      monthShort: '',
    };
  }
}

/**
 * Builds a chronologically sorted horizontal timeline combining a rolling
 * 7-day window from `referenceDate` with every distinct upcoming match date.
 */
export function buildCalendarDateWindow(
  upcomingMatches: readonly PublicMatchCardModel[],
  options: {
    referenceDate?: Date;
    daysCount?: number;
    language?: 'en' | 'bn';
    extraSelectedDateKey?: string | null;
  } = {}
): CalendarDayBucket[] {
  const referenceDate = options.referenceDate ?? new Date();
  const daysCount = Math.max(1, options.daysCount ?? 7);
  const language = options.language ?? 'en';
  const todayKey = getTodayDateKey(referenceDate);

  const countByDate = new Map<string, number>();
  for (const match of upcomingMatches) {
    const key = parseMatchDateKey(match.scheduledAt);
    if (!key) continue;
    countByDate.set(key, (countByDate.get(key) ?? 0) + 1);
  }

  const allKeys = new Set<string>();
  for (let i = 0; i < daysCount; i += 1) {
    const dt = new Date(
      referenceDate.getFullYear(),
      referenceDate.getMonth(),
      referenceDate.getDate() + i
    );
    allKeys.add(getTodayDateKey(dt));
  }

  for (const matchDateKey of countByDate.keys()) {
    allKeys.add(matchDateKey);
  }

  if (options.extraSelectedDateKey && /^\d{4}-\d{2}-\d{2}$/.test(options.extraSelectedDateKey)) {
    allKeys.add(options.extraSelectedDateKey);
  }

  return Array.from(allKeys)
    .sort((a, b) => a.localeCompare(b))
    .map((dateKey) => {
      const labels = formatDayLabels(dateKey, language);
      return {
        dateKey,
        weekdayShort: labels.weekdayShort,
        dayNumber: labels.dayNumber,
        monthShort: labels.monthShort,
        isToday: dateKey === todayKey,
        matchCount: countByDate.get(dateKey) ?? 0,
      };
    });
}

/**
 * Filters and sorts upcoming matches either for all dates or a specific YYYY-MM-DD date.
 */
export function filterUpcomingMatchesByDate(
  matches: readonly PublicMatchCardModel[],
  selectedDateKey: string | 'all'
): PublicMatchCardModel[] {
  const upcoming = matches
    .filter((m) => m.status === 'upcoming')
    .sort((a, b) => {
      const keyA = parseMatchDateKey(a.scheduledAt) ?? a.scheduledAt;
      const keyB = parseMatchDateKey(b.scheduledAt) ?? b.scheduledAt;
      if (keyA !== keyB) return keyA.localeCompare(keyB);
      return a.scheduledAt.localeCompare(b.scheduledAt);
    });

  if (selectedDateKey === 'all') {
    return upcoming;
  }

  return upcoming.filter((m) => parseMatchDateKey(m.scheduledAt) === selectedDateKey);
}
