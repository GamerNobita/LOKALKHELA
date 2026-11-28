import React from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import type { PublicMatchCardModel } from '../../services/publicService';
import { Card } from '../ui/Card';

interface MatchSummaryCardProps {
  match: PublicMatchCardModel;
}

export const MatchSummaryCard: React.FC<MatchSummaryCardProps> = ({ match }) => {
  const baseLabel =
    match.status === 'live'
      ? 'LIVE'
      : match.status === 'upcoming'
      ? 'UPCOMING'
      : 'RESULT';
  const statusLabel = match.isSample ? `${baseLabel} · Sample` : baseLabel;

  return (
    <Link to={`/match/${match.id}`} className="block group focus-visible:outline-none">
      <Card
        interactive
        className="h-full flex flex-col justify-between gap-4 group-focus-visible:ring-2 group-focus-visible:ring-[#22C55E]"
      >
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span
              className={`font-semibold tracking-wide ${
                match.status === 'live'
                  ? 'text-[#22C55E]'
                  : match.status === 'upcoming'
                  ? 'text-[#FBBF24]'
                  : 'text-[#94A3B8]'
              }`}
            >
              {statusLabel}
            </span>
            <span className="text-[#94A3B8] truncate">
              {match.tournamentName} · {match.formatLabel}
            </span>
          </div>

          <div className="space-y-2.5 pt-1">
            {[match.teamA, match.teamB].map((team) => (
              <div key={team.id} className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-[#172542] border border-white/10 flex items-center justify-center text-xs font-bold text-[#F8FAFC] shrink-0">
                    {team.shortName}
                  </div>
                  <span
                    className={`text-sm sm:text-base font-semibold truncate ${
                      team.isBatting ? 'text-white' : 'text-[#CBD5E1]'
                    }`}
                  >
                    {team.name}
                  </span>
                </div>

                <div className="font-mono tabular-nums text-right shrink-0">
                  {typeof team.runs === 'number' ? (
                    <span className="text-sm sm:text-base font-bold text-white">
                      {team.runs}/{team.wickets}
                      <span className="ml-1.5 text-xs font-normal text-[#94A3B8]">
                        ({team.overs})
                      </span>
                    </span>
                  ) : (
                    <span className="text-xs text-[#64748B]">—</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="pt-3 border-t border-white/10 flex items-center justify-between gap-2 text-xs text-[#94A3B8]">
          <span className="truncate">{match.statusNote}</span>
          <ChevronRight className="w-4 h-4 text-[#64748B] group-hover:text-white shrink-0" />
        </div>
      </Card>
    </Link>
  );
};
