import React from 'react';
import { AppWindow, RefreshCw } from 'lucide-react';
import type { GuardianFamilyBundle, GuardianFamilyUsageResponse } from '../../lib/guardianApi.ts';
import { ThemeBadge, ThemeButton, ThemeCard } from '../ui/ThemePrimitives.tsx';
import { formatDurationMs } from './GuardianScreenTimeView.tsx';

interface GuardianAppInsightsViewProps {
  families: GuardianFamilyBundle[];
  usage: GuardianFamilyUsageResponse | null;
  loading: boolean;
  onRefresh: () => void;
}

export const GuardianAppInsightsView: React.FC<GuardianAppInsightsViewProps> = ({
  families,
  usage,
  loading,
  onRefresh,
}) => {
  if (families.length === 0) {
    return (
      <ThemeCard variant="inset" className="p-6 text-center">
        <p className="text-sm text-[var(--ff-text-muted)]">
          Pair an Android device inside a Family Circle to view per-application foreground insights.
        </p>
      </ThemeCard>
    );
  }

  const topApps = usage?.topApps || [];
  const categorized = topApps.filter((a) => a.category !== 'unknown');
  const categoryTotals = new Map<string, number>();
  for (const app of categorized) {
    categoryTotals.set(app.category, (categoryTotals.get(app.category) || 0) + app.foregroundMs);
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold text-[var(--ff-text-primary)]">Most-Used Applications</h3>
          <p className="text-xs text-[var(--ff-text-muted)]">
            Aggregated foreground duration from verified Android UsageStatsManager summaries.
          </p>
        </div>
        <ThemeButton variant="secondary" size="sm" onClick={onRefresh} disabled={loading}>
          <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
          Refresh
        </ThemeButton>
      </div>

      {topApps.length === 0 ? (
        <ThemeCard variant="inset" className="p-6 text-center">
          <AppWindow size={24} className="mx-auto mb-2 text-[var(--ff-text-muted)]" />
          <p className="text-xs text-[var(--ff-text-muted)]">
            Waiting for first Android usage sync. No simulated app breakdown is shown.
          </p>
        </ThemeCard>
      ) : (
        <ThemeCard variant="elevated" className="divide-y divide-[var(--ff-border-subtle)]">
          {topApps.map((app) => (
            <div key={app.packageName} className="flex flex-col gap-2 p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-[var(--ff-text-primary)]">{app.appName}</p>
                  <p className="truncate font-mono text-[11px] text-[var(--ff-text-muted)]">{app.packageName}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {app.category !== 'unknown' && (
                    <ThemeBadge tone="neutral">{app.category}</ThemeBadge>
                  )}
                  <span className="text-sm font-semibold text-emerald-400">
                    {formatDurationMs(app.foregroundMs)}
                  </span>
                  <span className="text-xs text-[var(--ff-text-muted)]">{app.sharePercent}%</span>
                </div>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--ff-surface-subtle)]">
                <div
                  className="h-full rounded-full bg-emerald-500"
                  style={{ width: `${Math.max(2, Math.min(100, app.sharePercent))}%` }}
                />
              </div>
            </div>
          ))}
        </ThemeCard>
      )}

      {categoryTotals.size > 0 && (
        <ThemeCard variant="elevated" className="p-4">
          <h4 className="mb-3 text-xs font-semibold uppercase tracking-wider text-[var(--ff-text-muted)]">
            Category Breakdown (Verified Android Metadata Only)
          </h4>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {Array.from(categoryTotals.entries())
              .sort((a, b) => b[1] - a[1])
              .map(([category, ms]) => (
                <div
                  key={category}
                  className="rounded-lg border border-[var(--ff-border-subtle)] bg-[var(--ff-surface-subtle)] p-3"
                >
                  <p className="text-xs capitalize text-[var(--ff-text-muted)]">{category}</p>
                  <p className="mt-1 text-sm font-bold text-[var(--ff-text-primary)]">{formatDurationMs(ms)}</p>
                </div>
              ))}
          </div>
        </ThemeCard>
      )}
    </div>
  );
};
