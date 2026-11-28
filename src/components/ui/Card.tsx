import React from 'react';

interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  padded?: boolean;
  interactive?: boolean;
}

export const Card: React.FC<CardProps> = ({
  padded = true,
  interactive = false,
  className = '',
  children,
  ...rest
}) => {
  return (
    <div
      className={`bg-[#111C33] border border-white/10 rounded-2xl ${
        padded ? 'p-4 sm:p-6' : ''
      } ${
        interactive
          ? 'transition-colors duration-150 hover:border-white/25 hover:bg-[#14203A]'
          : ''
      } ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
};
