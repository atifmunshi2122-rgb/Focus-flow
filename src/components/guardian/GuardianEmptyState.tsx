import React from 'react';
import { ShieldCheck } from 'lucide-react';
import { ThemeBadge, ThemeButton, ThemeCard } from '../ui/ThemePrimitives.tsx';

interface GuardianEmptyStateProps {
  title: string;
  description: string;
  badgeText?: string;
  guidance?: string[];
  actionLabel?: string;
  onAction?: () => void;
  icon?: React.ComponentType<{ className?: string }>;
}

export const GuardianEmptyState: React.FC<GuardianEmptyStateProps> = ({
  title,
  description,
  badgeText = 'Stage 1 · Zero Fabrication',
  guidance = [],
  actionLabel,
  onAction,
  icon: Icon = ShieldCheck,
}) => {
  return (
    <ThemeCard className="p-6 sm:p-8">
      <div className="max-w-2xl space-y-4">
        <div className="flex items-start gap-3">
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
            style={{
              background: 'var(--ff-accent-soft)',
              color: 'var(--ff-accent-text)',
              border: '1px solid var(--ff-accent-border)',
            }}
          >
            <Icon className="w-5 h-5" />
          </div>
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base sm:text-lg font-bold" style={{ color: 'var(--ff-text-primary)' }}>
                {title}
              </h3>
              <ThemeBadge tone="neutral">{badgeText}</ThemeBadge>
            </div>
            <p className="text-xs sm:text-sm leading-relaxed" style={{ color: 'var(--ff-text-secondary)' }}>
              {description}
            </p>
          </div>
        </div>

        {guidance.length > 0 && (
          <ul
            className="space-y-1.5 pl-4 list-disc text-xs"
            style={{ color: 'var(--ff-text-muted)' }}
          >
            {guidance.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        )}

        {actionLabel && onAction && (
          <div className="pt-1">
            <ThemeButton variant="primary" size="sm" onClick={onAction}>
              {actionLabel}
            </ThemeButton>
          </div>
        )}
      </div>
    </ThemeCard>
  );
};

