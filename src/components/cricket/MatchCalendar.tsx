import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
} from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';
import type { PublicMatchCardModel } from '../../services/publicService';
import {
  buildCalendarDateWindow,
  filterUpcomingMatchesByDate,
  formatCalendarTime,
  parseMatchDateKey,
} from '../../lib/matchCalendar';
import { Card } from '../ui/Card';
import { Button } from '../ui/Button';
import { Skeleton } from '../ui/Skeleton';

interface MatchCalendarProps {
  matches: PublicMatchCardModel[];
  loading?: boolean;
}

export const MatchCalendar: React.FC<MatchCalendarProps> = ({
  matches,
  loading = false,
}) => {
  const { language, t } = useLanguage();
  const [selectedDateKey, setSelectedDateKey] = useState<string | 'all'>('all');
  const timelineRef = useRef<HTMLDivElement | null>(null);
  const tileRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const upcomingMatches = useMemo(
    () => matches.filter((m) => m.status === 'upcoming'),
    [matches]
  );

  // Use the earliest upcoming match's date or today as timeline anchor so sample
  // and future fixtures both appear cleanly inside the horizontal timeline.
  const referenceDate = useMemo(() => {
    const today = new Date();
    if (upcomingMatches.length === 0) return today;
    const firstKey = parseMatchDateKey(upcomingMatches[0].scheduledAt);
    if (!firstKey) return today;
    const [y, m, d] = firstKey.split('-').map(Number);
    const firstDate = new Date(y, (m ?? 1) - 1, d ?? 1);
    return firstDate < today ? firstDate : today;
  }, [upcomingMatches]);

  const dateBuckets = useMemo(
    () =>
      buildCalendarDateWindow(upcomingMatches, {
        referenceDate,
        daysCount: 7,
        language,
        extraSelectedDateKey: selectedDateKey === 'all' ? null : selectedDateKey,
      }),
    [upcomingMatches, referenceDate, language, selectedDateKey]
  );

  const visibleMatches = useMemo(
    () => filterUpcomingMatchesByDate(upcomingMatches, selectedDateKey),
    [upcomingMatches, selectedDateKey]
  );

  useEffect(() => {
    if (selectedDateKey === 'all') return;
    const targetBtn = tileRefs.current[selectedDateKey];
    if (targetBtn && typeof targetBtn.scrollIntoView === 'function') {
      targetBtn.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
        inline: 'center',
      });
    }
  }, [selectedDateKey]);

  const scrollTimelineBy = (offsetPx: number) => {
    if (!timelineRef.current) return;
    timelineRef.current.scrollBy({ left: offsetPx, behavior: 'smooth' });
  };

  return (
    <section aria-labelledby="match-calendar-heading" className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <CalendarDays className="w-5 h-5 text-[#22C55E] shrink-0" aria-hidden="true" />
            <h2
              id="match-calendar-heading"
              className="font-display text-2xl sm:text-3xl font-bold text-white"
            >
              {t.matchCalendarTitle}
            </h2>
          </div>
          <p className="text-xs sm:text-sm text-[#94A3B8]">{t.matchCalendarSubtitle}</p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <label htmlFor="match-calendar-date-picker" className="sr-only">
            {t.pickDateLabel}
          </label>
          <input
            id="match-calendar-date-picker"
            type="date"
            aria-label={t.pickDateLabel}
            value={selectedDateKey === 'all' ? '' : selectedDateKey}
            onChange={(e) => {
              const val = e.target.value;
              setSelectedDateKey(val ? val : 'all');
            }}
            className="min-h-[44px] rounded-xl bg-[#111C33] border border-white/15 px-3 text-xs font-mono text-white [color-scheme:dark] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22C55E]"
          />

          <div className="hidden sm:flex items-center gap-1">
            <button
              type="button"
              aria-label="Scroll calendar left"
              onClick={() => scrollTimelineBy(-220)}
              className="min-w-[44px] min-h-[44px] rounded-xl bg-[#111C33] border border-white/10 text-[#CBD5E1] hover:text-white hover:border-white/25 flex items-center justify-center transition-colors"
            >
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Scroll calendar right"
              onClick={() => scrollTimelineBy(220)}
              className="min-w-[44px] min-h-[44px] rounded-xl bg-[#111C33] border border-white/10 text-[#CBD5E1] hover:text-white hover:border-white/25 flex items-center justify-center transition-colors"
            >
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* Horizontal Scrolling Date Timeline */}
      <div
        ref={timelineRef}
        role="listbox"
        aria-label={t.matchCalendarTitle}
        className="flex items-stretch gap-2.5 overflow-x-auto snap-x snap-mandatory pb-2 -mx-1 px-1"
      >
        <button
          type="button"
          role="option"
          aria-selected={selectedDateKey === 'all'}
          onClick={() => setSelectedDateKey('all')}
          className={`snap-start shrink-0 min-w-[88px] min-h-[72px] px-3 py-2 rounded-2xl border flex flex-col items-center justify-center gap-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22C55E] ${
            selectedDateKey === 'all'
              ? 'bg-[#15803D] border-[#22C55E] text-white'
              : 'bg-[#111C33] border-white/10 text-[#CBD5E1] hover:border-white/25 hover:text-white'
          }`}
        >
          <span className="text-[11px] font-semibold tracking-wide whitespace-nowrap">
            {t.allUpcomingDates}
          </span>
          <span className="font-mono tabular-nums text-lg font-bold leading-none">
            {upcomingMatches.length}
          </span>
          <span
            className={`text-[10px] ${
              selectedDateKey === 'all' ? 'text-white/90' : 'text-[#94A3B8]'
            }`}
          >
            {t.scheduledMatchesCount}
          </span>
        </button>

        {dateBuckets.map((day) => {
          const isSelected = selectedDateKey === day.dateKey;
          const hasFixtures = day.matchCount > 0;

          return (
            <button
              key={day.dateKey}
              ref={(el) => {
                tileRefs.current[day.dateKey] = el;
              }}
              type="button"
              role="option"
              aria-selected={isSelected}
              onClick={() => setSelectedDateKey(day.dateKey)}
              className={`snap-start shrink-0 min-w-[76px] min-h-[72px] px-3 py-2 rounded-2xl border flex flex-col items-center justify-center gap-0.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22C55E] ${
                isSelected
                  ? 'bg-[#15803D] border-[#22C55E] text-white'
                  : hasFixtures
                  ? 'bg-[#111C33] border-[#22C55E]/40 text-white hover:border-[#22C55E]'
                  : 'bg-[#111C33]/70 border-white/10 text-[#94A3B8] hover:text-white hover:border-white/25'
              }`}
            >
              <span
                className={`text-[11px] font-medium uppercase ${
                  isSelected ? 'text-white/90' : day.isToday ? 'text-[#4ADE80]' : 'text-[#94A3B8]'
                }`}
              >
                {day.weekdayShort}
              </span>
              <span className="font-mono tabular-nums text-lg font-bold leading-tight">
                {day.dayNumber}
              </span>
              <span
                className={`text-[10px] ${
                  isSelected
                    ? 'text-white/90 font-semibold'
                    : hasFixtures
                    ? 'text-[#4ADE80] font-semibold'
                    : 'text-[#64748B]'
                }`}
              >
                {hasFixtures
                  ? `${day.matchCount} ${day.monthShort}`
                  : day.monthShort}
              </span>
            </button>
          );
        })}
      </div>

      {/* Upcoming Matches for Selected Timeline Date */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Skeleton className="h-36 w-full" />
          <Skeleton className="h-36 w-full" />
        </div>
      ) : visibleMatches.length === 0 ? (
        <Card className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <p className="text-sm font-medium text-white">{t.noUpcomingOnDate}</p>
            {selectedDateKey !== 'all' && (
              <p className="font-mono text-xs text-[#94A3B8]">{selectedDateKey}</p>
            )}
          </div>
          {selectedDateKey !== 'all' && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setSelectedDateKey('all')}
            >
              {t.showAllUpcoming}
            </Button>
          )}
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {visibleMatches.map((match) => {
            const dateKey = parseMatchDateKey(match.scheduledAt);
            const timeLabel = formatCalendarTime(match.scheduledAt, language);

            return (
              <Link
                key={match.id}
                to={`/match/${match.id}`}
                className="block group focus-visible:outline-none"
              >
                <Card
                  interactive
                  className="h-full flex flex-col justify-between gap-3.5 group-focus-visible:ring-2 group-focus-visible:ring-[#22C55E]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#FBBF24]">
                      UPCOMING{match.isSample ? ' · Sample' : ''}
                    </span>
                    <span className="inline-flex items-center gap-1.5 font-mono tabular-nums text-[#CBD5E1]">
                      <Clock className="w-3.5 h-3.5 text-[#22C55E]" aria-hidden="true" />
                      <span>
                        {dateKey ? `${dateKey} · ` : ''}
                        {timeLabel}
                      </span>
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    <p className="text-xs text-[#94A3B8] truncate">
                      {match.tournamentName} · {match.formatLabel}
                    </p>
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="px-2 py-1 rounded-lg bg-[#172542] border border-white/10 font-mono text-xs font-bold text-white shrink-0">
                          {match.teamA.shortName}
                        </span>
                        <span className="text-sm sm:text-base font-bold text-white truncate">
                          {match.teamA.name}
                        </span>
                        <span className="text-xs text-[#94A3B8] shrink-0">vs</span>
                        <span className="text-sm sm:text-base font-bold text-white truncate">
                          {match.teamB.name}
                        </span>
                        <span className="px-2 py-1 rounded-lg bg-[#172542] border border-white/10 font-mono text-xs font-bold text-white shrink-0">
                          {match.teamB.shortName}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="pt-2.5 border-t border-white/10 flex items-center justify-between gap-3 text-xs text-[#94A3B8]">
                    <span className="inline-flex items-center gap-1.5 truncate">
                      <MapPin className="w-3.5 h-3.5 text-[#22C55E] shrink-0" aria-hidden="true" />
                      <span className="truncate">{match.venue}</span>
                    </span>
                    <ChevronRight
                      className="w-4 h-4 text-[#64748B] group-hover:text-white shrink-0"
                      aria-hidden="true"
                    />
                  </div>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
};
