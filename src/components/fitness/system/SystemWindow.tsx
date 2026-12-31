import React from 'react';
import { Check } from 'lucide-react';

export function resolveRankAccentColor(rank: string): string {
  const upper = rank.toUpperCase();
  if (upper.startsWith('MONARCH') || upper.startsWith('NATIONAL') || upper.startsWith('S')) {
    return '#f4d35e';
  }
  if (upper.startsWith('A')) return '#ff5b8c';
  if (upper.startsWith('B')) return '#a78bfa';
  if (upper.startsWith('C')) return '#5b8cff';
  if (upper.startsWith('D')) return '#c98a4b';
  return '#6b7a9e';
}

interface SystemWindowProps {
  id?: string;
  label?: string;
  rightSlot?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  as?: 'div' | 'section';
}

/**
 * Signature Solo-Leveling-inspired System Window container with 4-corner
 * bracket ticks, deep midnight gradient, and optional mono ◆ diamond header.
 */
export const SystemWindow: React.FC<SystemWindowProps> = ({
  id,
  label,
  rightSlot,
  children,
  className = '',
  as: Tag = 'div',
}) => {
  return (
    <Tag id={id} className={`sys-panel rounded-xl ${className}`}>
      <span className="sys-tick-bl" aria-hidden="true" />
      <span className="sys-tick-br" aria-hidden="true" />
      {(label || rightSlot) && (
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          {label ? <div className="sys-label">{label}</div> : <span />}
          {rightSlot}
        </div>
      )}
      {children}
    </Tag>
  );
};

interface SystemOctagonCheckProps {
  checked: boolean;
  ariaLabel?: string;
  size?: 'sm' | 'md';
}

export const SystemOctagonCheck: React.FC<SystemOctagonCheckProps> = ({
  checked,
  ariaLabel,
  size = 'md',
}) => {
  const dim = size === 'sm' ? 'w-4 h-4' : 'w-[22px] h-[22px]';
  return (
    <span
      role="img"
      aria-label={ariaLabel}
      className={`sys-q-check ${dim} ${checked ? 'done' : ''}`}
    >
      {checked && <Check className="w-3 h-3 text-[#070a12] stroke-[3]" />}
    </span>
  );
};
