import React, { useId } from 'react';

interface SantsLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showTagline?: boolean;
  showText?: boolean;
  className?: string;
}

export const SantsLogo: React.FC<SantsLogoProps> = ({
  size = 'md',
  showTagline = false,
  showText = true,
  className = '',
}) => {
  const rawId = useId();
  const gradId = `sants-neon-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const innerGradId = `sants-inner-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const iconSizes = {
    sm: 'w-7 h-7',
    md: 'w-8 h-8',
    lg: 'w-11 h-11',
  };

  const textSizes = {
    sm: 'text-base',
    md: 'text-lg',
    lg: 'text-2xl',
  };

  return (
    <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <svg
        viewBox="0 0 40 40"
        className={`${iconSizes[size]} shrink-0 drop-shadow-[0_0_12px_rgba(40,107,255,0.45)]`}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#286BFF" />
            <stop offset="55%" stopColor="#5D64FF" />
            <stop offset="100%" stopColor="#8B5CFF" />
          </linearGradient>
          <linearGradient id={innerGradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#16D9C0" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#8B5CFF" stopOpacity="0.35" />
          </linearGradient>
        </defs>
        {/* Outer geometric rounded play triangle */}
        <path
          d="M10.5 6.8C8.9 5.8 7 6.95 7 8.8V31.2C7 33.05 8.9 34.2 10.5 33.2L31.8 22C33.4 21.1 33.4 18.9 31.8 18L10.5 6.8Z"
          fill={`url(#${gradId})`}
        />
        {/* Inner neon facet */}
        <path
          d="M11 11.2V28.8L26.5 20L11 11.2Z"
          fill={`url(#${innerGradId})`}
        />
        {/* Crisp white inner play glyph */}
        <path
          d="M13.5 14.2V25.8L23.5 20L13.5 14.2Z"
          fill="#F4F7FF"
        />
      </svg>

      {showText && (
        <div className="flex flex-col leading-none">
          <span
            className={`font-display font-extrabold tracking-tight text-[#F4F7FF] whitespace-nowrap ${textSizes[size]}`}
          >
            Sants<span className="text-[#286BFF]">TV</span>
          </span>
          {showTagline && (
            <span className="text-[9px] font-semibold tracking-[0.22em] uppercase text-[#8E9BB8] mt-1 whitespace-nowrap">
              Dark Neon Experience
            </span>
          )}
        </div>
      )}
    </div>
  );
};
