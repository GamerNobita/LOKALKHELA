import React from 'react';
import {
  DEFAULT_OVERLAY_CONFIG,
  parseOverlayConfig,
  type OverlayConfig,
  type OverlayScoreData,
  type OverlayTheme,
} from '../../lib/overlay';

interface BroadcastScoreOverlayProps {
  data: OverlayScoreData;
  config?: Partial<OverlayConfig>;
}

interface ThemeClasses {
  surface: string;
  header: string;
  subText: string;
  bodyText: string;
  accentBg: string;
  accentText: string;
  border: string;
  chipBg: string;
  tickerBg: string;
}

const THEME_STYLES: Record<OverlayTheme, ThemeClasses> = {
  dark: {
    surface: 'bg-[#0B1324]/92 border-white/15 text-[#F8FAFC]',
    header: 'bg-[#15803D] text-white',
    subText: 'text-[#94A3B8]',
    bodyText: 'text-[#CBD5E1]',
    accentBg: 'bg-[#15803D] text-white',
    accentText: 'text-[#4ADE80]',
    border: 'border-white/10',
    chipBg: 'bg-[#172542] border-white/10 text-white',
    tickerBg: 'bg-[#08101E]/95 border-t border-white/10 text-[#E2E8F0]',
  },
  contrast: {
    surface: 'bg-[#020617]/95 border-[#22C55E]/70 text-white',
    header: 'bg-[#16A34A] text-white',
    subText: 'text-[#CBD5E1]',
    bodyText: 'text-[#F8FAFC]',
    accentBg: 'bg-[#22C55E] text-[#020617]',
    accentText: 'text-[#4ADE80]',
    border: 'border-[#22C55E]/30',
    chipBg: 'bg-[#0F172A] border-[#22C55E]/40 text-white',
    tickerBg: 'bg-black/95 border-t border-[#22C55E]/40 text-white',
  },
  emerald: {
    surface: 'bg-[#062819]/94 border-[#10B981]/50 text-[#ECFDF5]',
    header: 'bg-[#059669] text-white',
    subText: 'text-[#A7F3D0]',
    bodyText: 'text-[#D1FAE5]',
    accentBg: 'bg-[#10B981] text-[#022C22]',
    accentText: 'text-[#6EE7B7]',
    border: 'border-[#10B981]/30',
    chipBg: 'bg-[#064E3B] border-[#34D399]/30 text-white',
    tickerBg: 'bg-[#022C22]/95 border-t border-[#10B981]/30 text-[#ECFDF5]',
  },
  gold: {
    surface: 'bg-[#1C1406]/95 border-[#F59E0B]/60 text-[#FFFBEB]',
    header: 'bg-gradient-to-r from-[#B45309] to-[#D97706] text-white',
    subText: 'text-[#FCD34D]',
    bodyText: 'text-[#FEF3C7]',
    accentBg: 'bg-[#F59E0B] text-[#1C1406]',
    accentText: 'text-[#FBBF24]',
    border: 'border-[#F59E0B]/30',
    chipBg: 'bg-[#2E2009] border-[#F59E0B]/40 text-[#FEF3C7]',
    tickerBg: 'bg-[#120D04]/95 border-t border-[#F59E0B]/30 text-[#FDE68A]',
  },
  light: {
    surface: 'bg-white/95 border-slate-300 text-slate-900',
    header: 'bg-[#15803D] text-white',
    subText: 'text-slate-600',
    bodyText: 'text-slate-700',
    accentBg: 'bg-[#15803D] text-white',
    accentText: 'text-[#15803D]',
    border: 'border-slate-200',
    chipBg: 'bg-slate-100 border-slate-300 text-slate-900',
    tickerBg: 'bg-slate-100 border-t border-slate-200 text-slate-800',
  },
};

export const BroadcastScoreOverlay: React.FC<BroadcastScoreOverlayProps> = ({
  data,
  config: rawConfig,
}) => {
  const config = parseOverlayConfig({ ...DEFAULT_OVERLAY_CONFIG, ...rawConfig });
  const screenMode = config.screenMode ?? 'live';
  const showTicker = config.showTicker ?? true;
  const theme = THEME_STYLES[config.theme];

  const sizeClass =
    config.fontScale === 'sm'
      ? 'text-xs'
      : config.fontScale === 'lg'
      ? 'text-base'
      : 'text-sm';

  const celebrationBadge =
    data.celebrationEvent === 'wicket'
      ? { label: 'WICKET!', cls: 'bg-[#DC2626] text-white' }
      : data.celebrationEvent === 'six'
      ? { label: 'MAXIMUM 6!', cls: 'bg-[#D97706] text-white' }
      : data.celebrationEvent === 'four'
      ? { label: 'BOUNDARY 4!', cls: 'bg-[#16A34A] text-white' }
      : null;

  const activeTickerSegments = [
    config.tickerText || data.statusLine,
    data.partnership ? `Partnership ${data.partnership.runs} (${data.partnership.balls}b)` : null,
    data.lastFow ? `Last Wkt: ${data.lastFow}` : null,
    data.latestSubstitution,
    config.promoBannerText || null,
  ].filter(Boolean);

  const renderSponsorCluster = () => {
    if (!config.sponsorName && !config.sponsorLogoUrl) return null;
    return (
      <div className="flex items-center gap-2 shrink-0">
        {config.sponsorLogoUrl && (
          <img
            src={config.sponsorLogoUrl}
            alt={config.sponsorName || 'Sponsor'}
            referrerPolicy="no-referrer"
            className="h-6 w-auto max-w-[72px] rounded object-contain bg-white/90 px-1 py-0.5"
          />
        )}
        {config.sponsorName && (
          <span className="text-[11px] font-semibold uppercase tracking-wide opacity-90">
            {config.sponsorName}
          </span>
        )}
      </div>
    );
  };

  // Match Intro or Closing / Full Result screen mode
  if (screenMode === 'intro' || screenMode === 'closing') {
    const isClosing = screenMode === 'closing';
    return (
      <div
        className={`w-full max-w-3xl rounded-2xl border overflow-hidden shadow-2xl backdrop-blur-md ${theme.surface} ${sizeClass}`}
      >
        <div
          className={`px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-bold tracking-wide uppercase ${theme.header}`}
        >
          <span>{data.tournamentName}</span>
          <div className="flex items-center gap-3">
            <span>{isClosing ? 'Match Summary' : 'Match Intro'}</span>
            {renderSponsorCluster()}
          </div>
        </div>

        <div className="p-5 sm:p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 items-center gap-4 text-center">
            <div className="space-y-1">
              {data.teamALogoUrl && (
                <img
                  src={data.teamALogoUrl}
                  alt={data.teamAName}
                  referrerPolicy="no-referrer"
                  className="w-12 h-12 rounded-xl object-cover mx-auto border border-white/15"
                />
              )}
              <p className="font-display text-xl sm:text-2xl font-bold">{data.teamAName}</p>
              <p className={`text-xs font-semibold ${theme.subText}`}>{data.teamAShort}</p>
              {isClosing && data.teamARuns !== null && (
                <p className="font-mono tabular-nums text-lg font-bold">
                  {data.teamARuns}/{data.teamAWickets} ({data.teamAOvers})
                </p>
              )}
            </div>

            <div className="space-y-1">
              <span
                className={`inline-block px-3 py-1 rounded-lg text-xs font-bold uppercase ${theme.accentBg}`}
              >
                {isClosing ? 'Final' : `${data.oversLimit} Overs`}
              </span>
              <p className={`text-xs ${theme.subText}`}>{data.venue}</p>
            </div>

            <div className="space-y-1">
              {data.teamBLogoUrl && (
                <img
                  src={data.teamBLogoUrl}
                  alt={data.teamBName}
                  referrerPolicy="no-referrer"
                  className="w-12 h-12 rounded-xl object-cover mx-auto border border-white/15"
                />
              )}
              <p className="font-display text-xl sm:text-2xl font-bold">{data.teamBName}</p>
              <p className={`text-xs font-semibold ${theme.subText}`}>{data.teamBShort}</p>
              {isClosing && data.teamBRuns !== null && (
                <p className="font-mono tabular-nums text-lg font-bold">
                  {data.teamBRuns}/{data.teamBWickets} ({data.teamBOvers})
                </p>
              )}
            </div>
          </div>

          <div className={`rounded-xl border px-4 py-3 text-center ${theme.border}`}>
            <p className={`font-semibold text-sm sm:text-base ${theme.accentText}`}>
              {isClosing
                ? data.resultSummary ?? data.statusLine
                : config.promoBannerText || `${data.matchTitle} · Live Broadcast Coming Up`}
            </p>
          </div>
        </div>
      </div>
    );
  }

  // Compact layout (single bar)
  if (config.layout === 'compact') {
    return (
      <div
        className={`w-full max-w-xl rounded-xl border px-3 py-2 shadow-xl backdrop-blur-md transition-all ${theme.surface} ${sizeClass}`}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <span className={`px-2 py-0.5 rounded font-display font-bold tracking-wide text-xs ${theme.accentBg}`}>
              {data.battingTeamShort}
            </span>
            <span className="font-mono tabular-nums font-bold text-base sm:text-lg">
              {data.runs}/{data.wickets}
            </span>
            <span className={`font-mono tabular-nums text-xs ${theme.bodyText}`}>
              ({data.oversDisplay}/{data.oversLimit})
            </span>
            {data.isPowerplay && (
              <span className="px-1.5 py-0.5 rounded bg-[#F59E0B] text-[#111827] text-[10px] font-bold">
                PP
              </span>
            )}
            {celebrationBadge && (
              <span className={`px-2 py-0.5 rounded text-[10px] font-extrabold tracking-wide ${celebrationBadge.cls}`}>
                {celebrationBadge.label}
              </span>
            )}
          </div>
          <div className={`flex items-center gap-2 text-xs font-mono tabular-nums shrink-0 ${theme.bodyText}`}>
            <span>CRR {data.crr}</span>
            {data.rrr && <span>RRR {data.rrr}</span>}
            {data.target && <span className={theme.accentText}>T:{data.target}</span>}
          </div>
        </div>
      </div>
    );
  }

  // Fullscreen scoreboard card layout
  if (config.layout === 'fullscreen') {
    return (
      <div
        className={`w-full max-w-5xl rounded-2xl border overflow-hidden shadow-2xl backdrop-blur-md ${theme.surface} ${sizeClass}`}
      >
        <div className={`px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold ${theme.header}`}>
          <span>
            {data.tournamentName} · {data.matchTitle}
          </span>
          <div className="flex items-center gap-3">
            {data.isPowerplay && (
              <span className="px-2 py-0.5 rounded bg-black/25 text-white text-[11px] font-bold">
                POWERPLAY
              </span>
            )}
            {celebrationBadge && (
              <span className={`px-2.5 py-0.5 rounded text-[11px] font-extrabold ${celebrationBadge.cls}`}>
                {celebrationBadge.label}
              </span>
            )}
            {renderSponsorCluster()}
          </div>
        </div>

        <div className="p-5 sm:p-6 grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
          <div className="md:col-span-6 space-y-3">
            <div className="flex items-center gap-3">
              <div className={`px-3 py-1.5 rounded-xl font-display font-bold tracking-wider text-base ${theme.accentBg}`}>
                {data.battingTeamShort}
              </div>
              <div>
                <p className={`text-xs ${theme.subText}`}>
                  {data.battingTeamName} vs {data.bowlingTeamShort}
                </p>
                <p className="font-mono tabular-nums text-3xl sm:text-4xl font-bold leading-tight">
                  {data.runs}/{data.wickets}{' '}
                  <span className={`text-sm sm:text-base font-normal ${theme.bodyText}`}>
                    ({data.oversDisplay}/{data.oversLimit})
                  </span>
                </p>
              </div>
            </div>

            <div className={`flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums ${theme.bodyText}`}>
              <span>CRR {data.crr}</span>
              {data.rrr && <span>RRR {data.rrr}</span>}
              {data.target && <span className={theme.accentText}>Target {data.target}</span>}
              {data.partnership && (
                <span>
                  P&apos;ship {data.partnership.runs} ({data.partnership.balls}b)
                </span>
              )}
            </div>
            <p className={`text-xs font-semibold ${theme.accentText}`}>{data.statusLine}</p>
          </div>

          <div className={`md:col-span-6 border-t md:border-t-0 md:border-l pt-4 md:pt-0 md:pl-5 space-y-3 ${theme.border}`}>
            <div className="space-y-1.5 text-xs sm:text-sm">
              {data.striker && (
                <div className="flex items-center justify-between">
                  <span className="font-bold">{data.striker.name} *</span>
                  <span className="font-mono tabular-nums font-bold">
                    {data.striker.runs} ({data.striker.balls})
                  </span>
                </div>
              )}
              {data.nonStriker && (
                <div className={`flex items-center justify-between ${theme.bodyText}`}>
                  <span>{data.nonStriker.name}</span>
                  <span className="font-mono tabular-nums">
                    {data.nonStriker.runs} ({data.nonStriker.balls})
                  </span>
                </div>
              )}
              {data.bowler && (
                <div className={`flex items-center justify-between pt-2 border-t ${theme.border}`}>
                  <span className={theme.bodyText}>Bowler: {data.bowler.name}</span>
                  <span className={`font-mono tabular-nums font-bold ${theme.accentText}`}>
                    {data.bowler.wickets}-{data.bowler.runsConceded} ({data.bowler.oversDisplay})
                  </span>
                </div>
              )}
            </div>

            {data.recentBalls.length > 0 && (
              <div className="flex items-center gap-1.5 flex-wrap">
                {data.recentBalls.map((tok, i) => (
                  <span
                    key={`${tok}-${i}`}
                    className={`min-w-[26px] h-6 px-1.5 rounded border font-mono tabular-nums text-[11px] font-bold flex items-center justify-center ${theme.chipBg}`}
                  >
                    {tok}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {showTicker && activeTickerSegments.length > 0 && (
          <div className={`px-5 py-2 text-xs flex flex-wrap items-center justify-between gap-2 ${theme.tickerBg}`}>
            <span className="truncate font-medium">
              {activeTickerSegments.join('  •  ')}
            </span>
          </div>
        )}
      </div>
    );
  }

  // Standard and Expanded lower-third layouts
  return (
    <div
      className={`w-full max-w-4xl rounded-2xl border overflow-hidden shadow-2xl backdrop-blur-md transition-all ${theme.surface} ${sizeClass}`}
    >
      {(config.layout === 'expanded' ||
        Boolean(celebrationBadge) ||
        Boolean(config.sponsorName) ||
        Boolean(config.sponsorLogoUrl) ||
        data.isPowerplay) && (
        <div
          className={`px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold tracking-wide ${theme.header}`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="truncate">
              {data.tournamentName} · {data.matchTitle}
            </span>
            {data.isPowerplay && (
              <span className="px-1.5 py-0.5 rounded bg-black/25 text-white text-[10px] font-bold shrink-0">
                PP
              </span>
            )}
            {celebrationBadge && (
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-extrabold shrink-0 ${celebrationBadge.cls}`}
              >
                {celebrationBadge.label}
              </span>
            )}
          </div>

          <div className="flex items-center gap-3 min-w-0">
            <span className="truncate">
              {data.statusLine}
              {data.isSample ? ' (Sample)' : ''}
            </span>
            {renderSponsorCluster()}
          </div>
        </div>
      )}

      <div className="px-4 py-2.5 grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
        {/* Team & Score Block */}
        <div className="md:col-span-5 flex items-center justify-between md:justify-start gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`px-2.5 py-1 rounded-lg font-display font-bold tracking-wider text-sm shrink-0 ${theme.accentBg}`}
            >
              {data.battingTeamShort}
            </div>
            <div className="min-w-0">
              <p className={`text-[11px] truncate ${theme.subText}`}>
                vs {data.bowlingTeamShort}
                {data.target ? ` · Target ${data.target}` : ''}
                {data.rrr ? ` · RRR ${data.rrr}` : ''}
              </p>
              <p className="font-mono tabular-nums text-xl sm:text-2xl font-bold leading-tight">
                {data.runs}/{data.wickets}{' '}
                <span className={`text-xs sm:text-sm font-normal ${theme.bodyText}`}>
                  ({data.oversDisplay}/{data.oversLimit})
                </span>
              </p>
            </div>
          </div>

          <span className={`md:hidden font-mono tabular-nums text-xs ${theme.accentText}`}>
            CRR {data.crr}
          </span>
        </div>

        {/* Batters Block */}
        <div
          className={`md:col-span-4 border-t md:border-t-0 md:border-l pt-2 md:pt-0 md:pl-3 space-y-0.5 text-xs ${theme.border}`}
        >
          {data.striker ? (
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold truncate">{data.striker.name} *</span>
              <span className="font-mono tabular-nums shrink-0 font-semibold">
                {data.striker.runs} ({data.striker.balls})
              </span>
            </div>
          ) : (
            <p className={theme.subText}>Batters pending</p>
          )}
          {data.nonStriker && (
            <div className={`flex items-center justify-between gap-2 ${theme.bodyText}`}>
              <span className="truncate">{data.nonStriker.name}</span>
              <span className="font-mono tabular-nums shrink-0">
                {data.nonStriker.runs} ({data.nonStriker.balls})
              </span>
            </div>
          )}
        </div>

        {/* Bowler & This Over Block */}
        <div
          className={`md:col-span-3 border-t md:border-t-0 md:border-l pt-2 md:pt-0 md:pl-3 space-y-1 text-xs ${theme.border}`}
        >
          {data.bowler ? (
            <div className="flex items-center justify-between gap-2">
              <span className={`font-medium truncate ${theme.bodyText}`}>
                {data.bowler.name}
              </span>
              <span className={`font-mono tabular-nums font-bold shrink-0 ${theme.accentText}`}>
                {data.bowler.wickets}-{data.bowler.runsConceded} ({data.bowler.oversDisplay})
              </span>
            </div>
          ) : (
            <p className={theme.subText}>CRR {data.crr}</p>
          )}

          {data.recentBalls.length > 0 && (
            <div className="flex items-center gap-1 flex-wrap">
              {data.recentBalls.map((tok, i) => (
                <span
                  key={`${tok}-${i}`}
                  className={`min-w-[22px] h-5 px-1 rounded border font-mono tabular-nums text-[10px] font-bold flex items-center justify-center ${theme.chipBg}`}
                >
                  {tok}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {showTicker &&
        (config.layout === 'expanded' ||
          Boolean(config.tickerText) ||
          Boolean(config.promoBannerText) ||
          Boolean(data.latestSubstitution)) &&
        activeTickerSegments.length > 0 && (
          <div className={`px-4 py-1.5 text-[11px] flex items-center justify-between gap-3 ${theme.tickerBg}`}>
            <span className="truncate">{activeTickerSegments.join('  •  ')}</span>
            <span className={`font-mono tabular-nums shrink-0 ${theme.accentText}`}>
              CRR {data.crr}
            </span>
          </div>
        )}
    </div>
  );
};
