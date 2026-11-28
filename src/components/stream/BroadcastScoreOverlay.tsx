import React from 'react';
import type { OverlayConfig, OverlayScoreData } from '../../lib/overlay';

interface BroadcastScoreOverlayProps {
  data: OverlayScoreData;
  config: OverlayConfig;
}

export const BroadcastScoreOverlay: React.FC<BroadcastScoreOverlayProps> = ({
  data,
  config,
}) => {
  const sizeClass =
    config.fontScale === 'sm'
      ? 'text-xs'
      : config.fontScale === 'lg'
      ? 'text-base'
      : 'text-sm';

  const surfaceClass =
    config.theme === 'contrast'
      ? 'bg-[#020617]/95 border-[#22C55E]/70 text-white'
      : 'bg-[#0B1324]/92 border-white/15 text-[#F8FAFC]';

  if (config.layout === 'compact') {
    return (
      <div
        className={`w-full max-w-xl rounded-xl border px-3 py-2 shadow-xl backdrop-blur-md ${surfaceClass} ${sizeClass}`}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <span className="px-2 py-0.5 rounded bg-[#15803D] text-white font-display font-bold tracking-wide text-xs">
              {data.battingTeamShort}
            </span>
            <span className="font-mono tabular-nums font-bold text-white text-base sm:text-lg">
              {data.runs}/{data.wickets}
            </span>
            <span className="font-mono tabular-nums text-[#CBD5E1] text-xs">
              ({data.oversDisplay}/{data.oversLimit})
            </span>
          </div>
          <div className="flex items-center gap-2 text-xs text-[#CBD5E1] font-mono tabular-nums shrink-0">
            <span>CRR {data.crr}</span>
            {data.target && <span className="text-[#4ADE80]">T:{data.target}</span>}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`w-full max-w-4xl rounded-2xl border overflow-hidden shadow-2xl backdrop-blur-md ${surfaceClass} ${sizeClass}`}
    >
      {config.layout === 'expanded' && (
        <div className="px-4 py-1.5 bg-[#15803D] text-white flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold tracking-wide">
          <span className="truncate">
            {data.tournamentName} · {data.matchTitle}
          </span>
          <span className="truncate">
            {data.statusLine}
            {data.isSample ? ' (Sample)' : ''}
          </span>
        </div>
      )}

      <div className="px-4 py-2.5 grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
        {/* Team & Score Block */}
        <div className="md:col-span-5 flex items-center justify-between md:justify-start gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="px-2.5 py-1 rounded-lg bg-[#15803D] text-white font-display font-bold tracking-wider text-sm shrink-0">
              {data.battingTeamShort}
            </div>
            <div className="min-w-0">
              <p className="text-[11px] text-[#94A3B8] truncate">
                vs {data.bowlingTeamShort} {data.target ? `· Target ${data.target}` : ''}
              </p>
              <p className="font-mono tabular-nums text-xl sm:text-2xl font-bold text-white leading-tight">
                {data.runs}/{data.wickets}{' '}
                <span className="text-xs sm:text-sm font-normal text-[#CBD5E1]">
                  ({data.oversDisplay}/{data.oversLimit})
                </span>
              </p>
            </div>
          </div>

          <span className="md:hidden font-mono tabular-nums text-xs text-[#4ADE80]">
            CRR {data.crr}
          </span>
        </div>

        {/* Batters Block */}
        <div className="md:col-span-4 border-t md:border-t-0 md:border-l border-white/10 pt-2 md:pt-0 md:pl-3 space-y-0.5 text-xs">
          {data.striker ? (
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-white truncate">
                {data.striker.name} *
              </span>
              <span className="font-mono tabular-nums text-white shrink-0">
                {data.striker.runs} ({data.striker.balls})
              </span>
            </div>
          ) : (
            <p className="text-[#94A3B8]">Batters pending</p>
          )}
          {data.nonStriker && (
            <div className="flex items-center justify-between gap-2 text-[#CBD5E1]">
              <span className="truncate">{data.nonStriker.name}</span>
              <span className="font-mono tabular-nums shrink-0">
                {data.nonStriker.runs} ({data.nonStriker.balls})
              </span>
            </div>
          )}
        </div>

        {/* Bowler & This Over Block */}
        <div className="md:col-span-3 border-t md:border-t-0 md:border-l border-white/10 pt-2 md:pt-0 md:pl-3 space-y-1 text-xs">
          {data.bowler ? (
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-[#CBD5E1] truncate">
                {data.bowler.name}
              </span>
              <span className="font-mono tabular-nums text-[#22C55E] font-bold shrink-0">
                {data.bowler.wickets}-{data.bowler.runsConceded} ({data.bowler.oversDisplay})
              </span>
            </div>
          ) : (
            <p className="text-[#94A3B8]">CRR {data.crr}</p>
          )}

          {data.recentBalls.length > 0 && (
            <div className="flex items-center gap-1 flex-wrap">
              {data.recentBalls.map((tok, i) => (
                <span
                  key={`${tok}-${i}`}
                  className="min-w-[22px] h-5 px-1 rounded bg-[#172542] border border-white/10 font-mono tabular-nums text-[10px] font-bold text-white flex items-center justify-center"
                >
                  {tok}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
