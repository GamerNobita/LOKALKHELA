import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  CalendarPlus,
  Globe,
  Lock,
  Radio,
  Search,
  Smartphone,
  Trophy,
  Users,
} from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { useAuth } from '../contexts/AuthContext';
import {
  MATCH_SETUP_ROUTE,
  resolveActionTarget,
  TEAM_MANAGER_ROUTE,
} from '../lib/authRedirect';
import {
  fetchPublicMatchesDirectory,
  type PublicMatchCardModel,
} from '../services/publicService';
import { Card } from '../components/ui/Card';
import { SampleNotice } from '../components/ui/SampleNotice';
import { Skeleton } from '../components/ui/Skeleton';
import { MatchSummaryCard } from '../components/cricket/MatchSummaryCard';
import { MatchCalendar } from '../components/cricket/MatchCalendar';
import { PWAInstallButton } from '../components/pwa/PWAInstallButton';
import { PageMetadata } from '../components/seo/PageMetadata';

const HERO_IMAGE_PATH = '/src/assets/images/hero_cricket_ground_1795695324754.jpg';

export const HomePage: React.FC = () => {
  const { language, setLanguage, t } = useLanguage();
  const { isConfigured, loading: authLoading, user } = useAuth();
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [matches, setMatches] = useState<PublicMatchCardModel[]>([]);
  const [isSampleData, setIsSampleData] = useState(false);
  const [loading, setLoading] = useState(true);

  const isGuestOnConfiguredApp = isConfigured && !authLoading && !user;
  const createMatchHref = resolveActionTarget({
    targetPath: MATCH_SETUP_ROUTE,
    isConfigured,
    isAuthenticated: Boolean(user),
    authLoading,
  });
  const createTeamHref = resolveActionTarget({
    targetPath: TEAM_MANAGER_ROUTE,
    isConfigured,
    isAuthenticated: Boolean(user),
    authLoading,
  });

  useEffect(() => {
    let active = true;
    fetchPublicMatchesDirectory({ filter: 'all', page: 1, pageSize: 24 })
      .then((res) => {
        if (!active) return;
        setMatches(res.items);
        setIsSampleData(res.isSampleData);
      })
      .catch(() => {
        if (active) setMatches([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const featuredMatch = matches.find((m) => m.status === 'live') ?? matches[0] ?? null;
  const recentOrOtherMatches = featuredMatch
    ? matches.filter((m) => m.id !== featuredMatch.id && m.status !== 'upcoming')
    : [];

  return (
    <div className="space-y-8 sm:space-y-10">
      <PageMetadata
        title="LocalKhela — Live Community Cricket Scoring & Streams"
        description="Follow live ball-by-ball community cricket scores, full scorecards, player stats, and Android-first stream centers with LocalKhela."
        canonicalPath="/"
      />

      {isSampleData && (
        <SampleNotice title={t.sampleBannerTitle} description={t.sampleBannerDesc} />
      )}

      {/* Broadcast Hero Section */}
      <section className="relative overflow-hidden rounded-3xl border border-white/10 bg-[#111C33]">
        <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-7 p-6 sm:p-10 flex flex-col justify-between gap-6 relative z-10">
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs font-medium text-[#22C55E] tracking-wide">
                  {t.tagline} · Android-First PWA
                </p>

                <div
                  role="group"
                  aria-label={t.languageLabel}
                  className="inline-flex items-center rounded-xl bg-[#0B1324] border border-white/10 p-1"
                >
                  <button
                    type="button"
                    onClick={() => setLanguage('en')}
                    className={`min-h-[36px] px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                      language === 'en'
                        ? 'bg-[#15803D] text-white'
                        : 'text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    English
                  </button>
                  <button
                    type="button"
                    onClick={() => setLanguage('bn')}
                    className={`min-h-[36px] px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                      language === 'bn'
                        ? 'bg-[#15803D] text-white'
                        : 'text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    বাংলা
                  </button>
                </div>
              </div>

              <h1 className="font-display text-3xl sm:text-5xl font-bold text-white leading-[1.08] text-balance max-w-2xl">
                {t.heroTitle}
              </h1>

              <p className="text-sm sm:text-base text-[#CBD5E1] max-w-xl leading-relaxed">
                {t.heroSubtitle}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                to={featuredMatch ? `/match/${featuredMatch.id}` : '/matches'}
                className="inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-3 rounded-xl bg-[#15803D] hover:bg-[#166534] text-white text-sm font-semibold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22C55E]"
              >
                <Radio className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{t.heroPrimaryCta}</span>
              </Link>

              <Link
                to="/scorer"
                className="inline-flex items-center justify-center gap-2 min-h-[48px] px-5 py-3 rounded-xl bg-[#172542] hover:bg-[#1E3259] border border-white/10 text-white text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22C55E]"
              >
                <span>{t.heroSecondaryCta}</span>
                <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
              </Link>

              <PWAInstallButton />
            </div>
          </div>

          <div className="lg:col-span-5 relative min-h-[168px] lg:min-h-full bg-[#0B1324]">
            {!heroImgFailed ? (
              <img
                src={HERO_IMAGE_PATH}
                alt="Evening floodlit community cricket match on a green turf ground"
                referrerPolicy="no-referrer"
                onError={() => setHeroImgFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center bg-gradient-to-br from-[#0B1324] via-[#111C33] to-[#14532D]/40">
                <Smartphone className="w-10 h-10 text-[#22C55E] mb-3" aria-hidden="true" />
                <p className="text-sm font-semibold text-white">LocalKhela Match Broadcast</p>
                <p className="text-xs text-[#94A3B8] mt-1">Floodlit Community Cricket</p>
              </div>
            )}
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-t from-[#111C33] via-[#111C33]/30 to-transparent lg:bg-gradient-to-r lg:from-[#111C33] lg:via-[#111C33]/25 lg:to-transparent"
            />
          </div>
        </div>
      </section>

      {/* Primary Action Cards: Create Match & Create Team */}
      <section aria-label={t.homeQuickActionsLabel} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Link
          to={createMatchHref}
          className="group flex flex-col justify-between gap-4 rounded-2xl border border-[#22C55E]/35 bg-gradient-to-br from-[#14532D]/50 via-[#111C33] to-[#111C33] p-5 sm:p-6 transition-colors hover:border-[#22C55E]/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22C55E]"
        >
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-xl bg-[#15803D] text-white flex items-center justify-center shrink-0">
              <CalendarPlus className="w-6 h-6" aria-hidden="true" />
            </div>
            <div className="space-y-1 min-w-0">
              <h2 className="font-display text-xl sm:text-2xl font-bold text-white group-hover:text-[#86EFAC] transition-colors">
                {t.homeCreateMatchTitle}
              </h2>
              <p className="text-xs sm:text-sm text-[#CBD5E1] leading-relaxed">
                {t.homeCreateMatchDesc}
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 pt-1">
            <span className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-[#15803D] group-hover:bg-[#166534] text-white text-sm font-semibold transition-colors whitespace-nowrap">
              <span>{t.homeCreateMatchCta}</span>
              <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
            </span>
            {isGuestOnConfiguredApp && (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#CBD5E1] whitespace-nowrap">
                <Lock className="w-3.5 h-3.5 text-[#22C55E] shrink-0" aria-hidden="true" />
                <span>{t.homeSignInHint}</span>
              </span>
            )}
          </div>
        </Link>

        <Link
          to={createTeamHref}
          className="group flex flex-col justify-between gap-4 rounded-2xl border border-white/15 bg-[#111C33] p-5 sm:p-6 transition-colors hover:border-[#22C55E]/50 hover:bg-[#14223D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22C55E]"
        >
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-xl bg-[#172542] border border-[#22C55E]/30 text-[#22C55E] flex items-center justify-center shrink-0">
              <Users className="w-6 h-6" aria-hidden="true" />
            </div>
            <div className="space-y-1 min-w-0">
              <h2 className="font-display text-xl sm:text-2xl font-bold text-white group-hover:text-[#4ADE80] transition-colors">
                {t.homeCreateTeamTitle}
              </h2>
              <p className="text-xs sm:text-sm text-[#CBD5E1] leading-relaxed">
                {t.homeCreateTeamDesc}
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 pt-1">
            <span className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-[#172542] group-hover:bg-[#1E3259] border border-white/10 text-white text-sm font-semibold transition-colors whitespace-nowrap">
              <span>{t.homeCreateTeamCta}</span>
              <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
            </span>
            {isGuestOnConfiguredApp && (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#CBD5E1] whitespace-nowrap">
                <Lock className="w-3.5 h-3.5 text-[#22C55E] shrink-0" aria-hidden="true" />
                <span>{t.homeSignInHint}</span>
              </span>
            )}
          </div>
        </Link>
      </section>

      {/* Featured Match Spotlight */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
            {t.featuredLiveHeading}
          </h2>
          <Link
            to="/matches"
            className="text-sm font-medium text-[#22C55E] hover:text-[#4ADE80] whitespace-nowrap inline-flex items-center gap-1"
          >
            <span>{t.allMatches}</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        </div>

        {loading ? (
          <Skeleton className="h-44 w-full" />
        ) : !featuredMatch ? (
          <Card className="space-y-3">
            <p className="text-sm text-[#CBD5E1]">
              No public matches have been published yet in the connected database.
            </p>
            <Link
              to="/admin"
              className="inline-flex items-center gap-1 text-sm font-semibold text-[#22C55E] hover:underline"
            >
              <span>Create first match in Match Hub</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          </Card>
        ) : (
          <Card className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            <div className="lg:col-span-7 space-y-4">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#94A3B8]">
                <span className="font-semibold text-[#22C55E]">
                  {featuredMatch.status.toUpperCase()}
                  {featuredMatch.isSample ? ' · Sample' : ''}
                </span>
                <span aria-hidden="true">·</span>
                <span>{featuredMatch.tournamentName}</span>
                <span aria-hidden="true">·</span>
                <span>{featuredMatch.venue}</span>
              </div>

              <div className="space-y-3">
                {[featuredMatch.teamA, featuredMatch.teamB].map((team) => (
                  <div key={team.id} className="flex items-center justify-between gap-4">
                    <span
                      className={`text-base sm:text-xl font-bold ${
                        team.isBatting ? 'text-white' : 'text-[#CBD5E1]'
                      }`}
                    >
                      {team.name}
                    </span>
                    <span className="font-mono tabular-nums text-xl sm:text-2xl font-bold text-white">
                      {typeof team.runs === 'number'
                        ? `${team.runs}/${team.wickets} (${team.overs})`
                        : 'Yet to bat'}
                    </span>
                  </div>
                ))}
              </div>

              <p className="text-sm font-medium text-[#4ADE80]">{featuredMatch.statusNote}</p>
            </div>

            <div className="lg:col-span-5 lg:border-l lg:border-white/10 lg:pl-6 space-y-4">
              <div className="grid grid-cols-2 gap-3 text-center">
                <div className="rounded-xl bg-[#0B1324] border border-white/10 p-3">
                  <p className="text-[11px] text-[#94A3B8]">Format</p>
                  <p className="font-mono tabular-nums text-base font-bold text-white mt-0.5">
                    {featuredMatch.oversLimit} Overs
                  </p>
                </div>
                <div className="rounded-xl bg-[#0B1324] border border-white/10 p-3">
                  <p className="text-[11px] text-[#94A3B8]">Squad Limit</p>
                  <p className="font-mono tabular-nums text-base font-bold text-white mt-0.5">
                    {featuredMatch.playersPerSide} / side
                  </p>
                </div>
              </div>

              <Link
                to={`/match/${featuredMatch.id}`}
                className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#15803D] hover:bg-[#166534] text-white text-sm font-semibold transition-colors"
              >
                <span>{t.viewMatchCenter}</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            </div>
          </Card>
        )}
      </section>

      {/* Match Calendar (Upcoming Fixtures Timeline & Date Picker) */}
      <MatchCalendar matches={matches} loading={loading} />

      {/* Recent Results & Other Live Fixtures */}
      {recentOrOtherMatches.length > 0 && (
        <section className="space-y-4">
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
            {t.recentResultsHeading}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
            {recentOrOtherMatches.map((match) => (
              <MatchSummaryCard key={match.id} match={match} />
            ))}
          </div>
        </section>
      )}

      {/* Quick Public Directory Links */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Link to="/tournaments" className="block group">
          <Card interactive className="flex items-center gap-3">
            <Trophy className="w-5 h-5 text-[#22C55E] shrink-0" aria-hidden="true" />
            <div>
              <h3 className="text-sm font-semibold text-white group-hover:text-[#4ADE80]">
                {t.tournaments}
              </h3>
              <p className="text-xs text-[#94A3B8]">Standings &amp; schedules</p>
            </div>
          </Card>
        </Link>
        <Link to="/players" className="block group">
          <Card interactive className="flex items-center gap-3">
            <Users className="w-5 h-5 text-[#22C55E] shrink-0" aria-hidden="true" />
            <div>
              <h3 className="text-sm font-semibold text-white group-hover:text-[#4ADE80]">
                {t.players} &amp; {t.teams}
              </h3>
              <p className="text-xs text-[#94A3B8]">Career stats &amp; squads</p>
            </div>
          </Card>
        </Link>
        <Link to="/search" className="block group">
          <Card interactive className="flex items-center gap-3">
            <Search className="w-5 h-5 text-[#22C55E] shrink-0" aria-hidden="true" />
            <div>
              <h3 className="text-sm font-semibold text-white group-hover:text-[#4ADE80]">
                {t.search}
              </h3>
              <p className="text-xs text-[#94A3B8]">Matches, teams &amp; grounds</p>
            </div>
          </Card>
        </Link>
      </section>

      {/* Architecture & Phone-First Highlights */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6">
        <Card className="space-y-2">
          <Smartphone className="w-5 h-5 text-[#22C55E]" aria-hidden="true" />
          <h3 className="text-base font-semibold text-white">Android-First Operations</h3>
          <p className="text-sm text-[#94A3B8] leading-relaxed">
            Built to run, score, configure, and deploy directly from Android phones without needing a desktop PC.
          </p>
        </Card>
        <Card className="space-y-2">
          <Radio className="w-5 h-5 text-[#22C55E]" aria-hidden="true" />
          <h3 className="text-base font-semibold text-white">External Encoder Ready</h3>
          <p className="text-sm text-[#94A3B8] leading-relaxed">
            Direct RTMPS workflow for YouTube and Facebook via compatible Android encoders. Zero relay servers or stored video.
          </p>
        </Card>
        <Card className="space-y-2">
          <Globe className="w-5 h-5 text-[#22C55E]" aria-hidden="true" />
          <h3 className="text-base font-semibold text-white">Shared Website Backend</h3>
          <p className="text-sm text-[#94A3B8] leading-relaxed">
            Typed service modules and normalized PostgreSQL schema ready for both this PWA and a future full web portal.
          </p>
        </Card>
      </section>
    </div>
  );
};
