import React from 'react';
import type { StampRarity } from '../../../types/fitnessPassport.ts';

interface PassportStampSvgProps {
  iconKey: string;
  rarity: StampRarity;
  unlocked: boolean;
  size?: number;
}

const RARITY_COLORS: Record<StampRarity, { ring: string; fill: string; label: string }> = {
  common: { ring: '#94a3b8', fill: 'rgba(148,163,184,0.12)', label: '#cbd5e1' },
  uncommon: { ring: '#34d399', fill: 'rgba(52,211,153,0.14)', label: '#6ee7b7' },
  rare: { ring: '#38bdf8', fill: 'rgba(56,189,248,0.16)', label: '#7dd3fc' },
  epic: { ring: '#a78bfa', fill: 'rgba(167,139,250,0.16)', label: '#c4b5fd' },
  legendary: { ring: '#fbbf24', fill: 'rgba(251,191,36,0.18)', label: '#fde68a' },
  special_edition: { ring: '#fb7185', fill: 'rgba(251,113,133,0.18)', label: '#fecdd3' },
};

const ICON_EMOJI: Record<string, string> = {
  walk: '🚶',
  run: '🏃',
  cycle: '🚴',
  football: '⚽',
  cricket: '🏏',
  badminton: '🏸',
  basketball: '🏀',
  volleyball: '🏐',
  tt: '🏓',
  swim: '🏊',
  mobility: '🧘',
  workout: '💪',
  creator: '⚡',
  trophy: '🏆',
  compass: '🧭',
  star: '✨',
};

/**
 * Original lightweight SVG passport ink-stamp artwork (zero remote images).
 */
export const PassportStampSvg: React.FC<PassportStampSvgProps> = ({
  iconKey,
  rarity,
  unlocked,
  size = 68,
}) => {
  const palette = unlocked
    ? RARITY_COLORS[rarity]
    : { ring: '#475569', fill: 'rgba(71,85,105,0.08)', label: '#64748b' };

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 80 80"
      aria-hidden="true"
      className={unlocked ? 'drop-shadow-sm' : 'opacity-45 grayscale'}
    >
      <circle
        cx="40"
        cy="40"
        r="35"
        fill={palette.fill}
        stroke={palette.ring}
        strokeWidth="2.5"
        strokeDasharray={unlocked ? 'none' : '4 3'}
      />
      <circle
        cx="40"
        cy="40"
        r="28"
        fill="none"
        stroke={palette.ring}
        strokeWidth="1.2"
        strokeDasharray="2 2"
        opacity="0.8"
      />
      <text
        x="40"
        y="46"
        textAnchor="middle"
        fontSize="24"
      >
        {unlocked ? ICON_EMOJI[iconKey] || '🏅' : '🔒'}
      </text>
      <text
        x="40"
        y="64"
        textAnchor="middle"
        fontSize="6.5"
        fontWeight="700"
        fill={palette.label}
        letterSpacing="0.8"
      >
        {unlocked ? 'STAMPED' : 'LOCKED'}
      </text>
    </svg>
  );
};
