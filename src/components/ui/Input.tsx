import React from 'react';

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
}

export const Input: React.FC<InputProps> = ({
  label,
  error,
  id,
  className = '',
  ...rest
}) => {
  return (
    <div className="space-y-1.5 min-w-0">
      {label && (
        <label htmlFor={id} className="block text-sm font-medium text-[#CBD5E1]">
          {label}
        </label>
      )}
      <input
        id={id}
        className={`w-full min-w-0 max-w-full min-h-[44px] rounded-xl bg-[#0B1324] border border-white/15 px-3.5 py-2.5 text-base sm:text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22C55E] focus-visible:border-[#22C55E] ${className}`}
        {...rest}
      />
      {error && <p className="text-xs text-[#FCA5A5]">{error}</p>}
    </div>
  );
};
