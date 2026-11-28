import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import type { MatchStatus } from '../types/cricket';
import {
  fetchPublicMatchesDirectory,
  type PublicMatchCardModel,
} from '../services/publicService';
import { MatchSummaryCard } from '../components/cricket/MatchSummaryCard';
import { SampleNotice } from '../components/ui/SampleNotice';
import { Input } from '../components/ui/Input';
import { Button } from '../components/ui/Button';
import { Skeleton } from '../components/ui/Skeleton';
import { PageMetadata } from '../components/seo/PageMetadata';

type FilterTab = 'all' | MatchStatus;
const PAGE_SIZE = 9;

export const MatchesPage: React.FC = () => {
  const { t } = useLanguage();
  const [filter, setFilter] = useState<FilterTab>('all');
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<PublicMatchCardModel[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [isSampleData, setIsSampleData] = useState(false);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query);
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErrorMsg(null);

    fetchPublicMatchesDirectory({
      filter,
      search: debouncedQuery,
      page,
      pageSize: PAGE_SIZE,
    })
      .then((res) => {
        if (!active) return;
        setItems(res.items);
        setTotalCount(res.totalCount);
        setIsSampleData(res.isSampleData);
      })
      .catch((err: Error) => {
        if (active) setErrorMsg(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [filter, debouncedQuery, page]);

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  const tabs: { id: FilterTab; label: string }[] = [
    { id: 'all', label: t.filterAll },
    { id: 'live', label: t.filterLive },
    { id: 'upcoming', label: t.filterUpcoming },
    { id: 'completed', label: t.filterCompleted },
  ];

  return (
    <div className="space-y-6">
      <PageMetadata
        title="Live, Upcoming & Completed Cricket Matches | LocalKhela"
        description="Browse live neighborhood cricket matches, upcoming fixtures, and verified final scorecards on LocalKhela."
        canonicalPath="/matches"
      />

      <div className="space-y-1">
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-white">
          {t.navMatches}
        </h1>
        <p className="text-sm text-[#94A3B8]">
          Live streams, scheduled fixtures, and ball-by-ball scorecards
        </p>
      </div>

      {isSampleData && (
        <SampleNotice title={t.sampleBannerTitle} description={t.sampleBannerDesc} />
      )}

      {/* Filter & Debounced Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div
          role="tablist"
          aria-label="Match status filter"
          className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#111C33] border border-white/10 self-start"
        >
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={filter === tab.id}
              onClick={() => {
                setFilter(tab.id);
                setPage(1);
              }}
              className={`min-h-[40px] px-3.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                filter === tab.id
                  ? 'bg-[#15803D] text-white'
                  : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-80">
          <Search
            className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.searchPlaceholder}
            className="pl-10"
            aria-label={t.searchPlaceholder}
          />
        </div>
      </div>

      {errorMsg && (
        <p role="alert" className="text-sm text-[#FCA5A5] bg-[#7F1D1D]/40 border border-[#EF4444]/40 rounded-xl p-4">
          {errorMsg}
        </p>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
          {[1, 2, 3].map((idx) => (
            <Skeleton key={idx} className="h-44 w-full" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl bg-[#111C33] border border-white/10 p-8 text-center text-sm text-[#94A3B8]">
          {t.noMatchesFound}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
            {items.map((match) => (
              <MatchSummaryCard key={match.id} match={match} />
            ))}
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between gap-4 pt-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                <span>{t.previousPage}</span>
              </Button>
              <span className="font-mono tabular-nums text-xs text-[#94A3B8]">
                Page {page} / {totalPages}
              </span>
              <Button
                variant="secondary"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                <span>{t.nextPage}</span>
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
};
