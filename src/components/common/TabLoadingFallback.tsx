import React from 'react';
import type { NavTab } from '../../context/AppContext.tsx';

export type FallbackVariant = 'dashboard' | 'list' | 'calendar' | 'analytics' | 'settings' | 'generic';

interface TabLoadingFallbackProps {
  label?: string;
  tab?: NavTab;
  variant?: FallbackVariant;
}

export function resolveFallbackVariant(tab?: NavTab, explicit?: FallbackVariant): FallbackVariant {
  if (explicit) return explicit;
  switch (tab) {
    case 'dashboard':
    case 'daily_missions':
      return 'dashboard';
    case 'calendar':
    case 'timeblocks':
    case 'planner':
      return 'calendar';
    case 'analytics':
    case 'finance':
    case 'gamification':
    case 'hunter_system':
      return 'analytics';
    case 'settings':
    case 'recovery':
    case 'exports':
    case 'environment_studio':
      return 'settings';
    case 'tasks':
    case 'habits':
    case 'transactions':
    case 'bills':
    case 'subscriptions':
    case 'opportunity_os':
    case 'mistake_memory':
    case 'personal_memory':
    case 'diary':
      return 'list';
    default:
      return 'generic';
  }
}

export const TabLoadingFallback: React.FC<TabLoadingFallbackProps> = ({
  label = 'Loading view...',
  tab,
  variant,
}) => {
  const activeVariant = resolveFallbackVariant(tab, variant);

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={label}
      data-fallback-variant={activeVariant}
      className="flex flex-col w-full"
      style={{ gap: 'var(--ff-section-gap, 1.5rem)' }}
    >
      <span className="sr-only">{label}</span>

      {/* View Header Skeleton */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div
            className="w-10 h-10 rounded-xl ff-skeleton shrink-0"
            style={{ borderRadius: 'var(--ff-radius-button, 10px)' }}
          />
          <div className="space-y-2">
            <div className="h-5 w-44 rounded-md ff-skeleton" />
            <div className="h-3 w-64 max-w-full rounded-md ff-skeleton opacity-70" />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="h-8 w-24 rounded-lg ff-skeleton" />
          <div className="h-8 w-28 rounded-lg ff-skeleton" />
        </div>
      </div>

      {activeVariant === 'calendar' && (
        <div
          className="ff-card p-5 space-y-4"
          style={{ borderRadius: 'var(--ff-radius-card, 16px)' }}
        >
          <div className="flex justify-between items-center">
            <div className="h-5 w-36 rounded ff-skeleton" />
            <div className="flex gap-2">
              <div className="h-8 w-8 rounded-lg ff-skeleton" />
              <div className="h-8 w-8 rounded-lg ff-skeleton" />
            </div>
          </div>
          <div className="grid grid-cols-7 gap-2">
            {Array.from({ length: 21 }).map((_, idx) => (
              <div key={idx} className="h-14 rounded-lg ff-skeleton opacity-75" />
            ))}
          </div>
        </div>
      )}

      {activeVariant === 'list' && (
        <div
          className="ff-card p-5 space-y-3 min-h-[260px]"
          style={{ borderRadius: 'var(--ff-radius-card, 16px)' }}
        >
          <div className="flex flex-wrap gap-2 pb-2 border-b ff-divider">
            <div className="h-9 flex-1 min-w-[180px] rounded-lg ff-skeleton" />
            <div className="h-9 w-28 rounded-lg ff-skeleton" />
          </div>
          {[1, 2, 3, 4, 5].map((row) => (
            <div key={row} className="h-12 w-full rounded-xl ff-skeleton opacity-80" />
          ))}
        </div>
      )}

      {activeVariant === 'settings' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="ff-card p-4 space-y-2.5" style={{ borderRadius: 'var(--ff-radius-card, 16px)' }}>
            {[1, 2, 3, 4, 5].map((row) => (
              <div key={row} className="h-9 w-full rounded-lg ff-skeleton opacity-80" />
            ))}
          </div>
          <div className="lg:col-span-2 ff-card p-6 space-y-4" style={{ borderRadius: 'var(--ff-radius-card, 16px)' }}>
            <div className="h-5 w-48 rounded ff-skeleton" />
            <div className="h-24 w-full rounded-xl ff-skeleton opacity-75" />
            <div className="h-24 w-full rounded-xl ff-skeleton opacity-65" />
          </div>
        </div>
      )}

      {(activeVariant === 'dashboard' || activeVariant === 'analytics' || activeVariant === 'generic') && (
        <>
          <div
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4"
            style={{ gap: 'var(--ff-grid-gap, 1rem)' }}
          >
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="ff-card p-4 space-y-3"
                style={{ borderRadius: 'var(--ff-radius-card, 16px)' }}
              >
                <div className="flex items-center justify-between">
                  <div className="h-3 w-20 rounded ff-skeleton opacity-80" />
                  <div className="w-6 h-6 rounded-md ff-skeleton opacity-60" />
                </div>
                <div className="h-7 w-28 rounded ff-skeleton font-mono" />
                <div className="h-2.5 w-32 rounded ff-skeleton opacity-60" />
              </div>
            ))}
          </div>

          <div
            className="ff-card p-6 space-y-4 min-h-[200px]"
            style={{ borderRadius: 'var(--ff-radius-card, 16px)' }}
          >
            <div className="flex justify-between items-center pb-2 border-b ff-divider">
              <div className="h-4 w-40 rounded ff-skeleton" />
              <div className="h-7 w-24 rounded ff-skeleton" />
            </div>
            <div className="space-y-3 pt-2">
              <div className="h-10 w-full rounded-lg ff-skeleton opacity-90" />
              <div className="h-10 w-full rounded-lg ff-skeleton opacity-80" />
              <div className="h-10 w-full rounded-lg ff-skeleton opacity-70" />
            </div>
          </div>
        </>
      )}
    </div>
  );
};
