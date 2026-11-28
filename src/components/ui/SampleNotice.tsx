import React from 'react';
import { Info } from 'lucide-react';

interface SampleNoticeProps {
  title: string;
  description: string;
}

export const SampleNotice: React.FC<SampleNoticeProps> = ({ title, description }) => {
  return (
    <div
      role="note"
      className="flex items-start gap-3 rounded-2xl bg-[#111C33] border border-white/10 px-4 py-3.5 text-sm text-[#CBD5E1]"
    >
      <Info className="w-5 h-5 text-[#22C55E] shrink-0 mt-0.5" aria-hidden="true" />
      <div className="space-y-0.5 min-w-0">
        <p className="font-semibold text-[#F8FAFC]">{title}</p>
        <p className="text-xs sm:text-sm text-[#94A3B8] leading-relaxed">{description}</p>
      </div>
    </div>
  );
};
