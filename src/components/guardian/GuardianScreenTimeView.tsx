import React from 'react';
import { Clock, RefreshCw, ShieldAlert, Smartphone, TrendingDown, TrendingUp } from 'lucide-react';
import type {
  GuardianDeviceDto,
  GuardianFamilyBundle,
  GuardianFamilyUsageResponse,
} from '../../lib/guardianApi.ts';
import { ThemeBadge, ThemeButton, ThemeCard } from '../ui/ThemePrimitives.tsx';

interface GuardianScreenTimeViewProps {
  families: GuardianFamilyBundle[];
  selectedFamilyId: string;
  onSelectFamilyId: (familyId: string) => void;
  selectedDeviceId: string;
  onSelectDeviceId: (deviceId: string) => void;
  usage: GuardianFamilyUsageResponse | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
}

export function formatDurationMs(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0m';
  const totalMinutes = Math.round(ms / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
}

export function deriveDeviceStateLabel(device: GuardianDeviceDto): {
  label: string;
  tone: 'emerald' | 'amber' | 'rose' | 'neutral';
} {
  if (device.status === 'revoked') return { label: 'Revoked', tone: 'rose' };
  if (device.platform !== 'android') return { label: 'Unsupported (Stage 3 is Android)', tone: 'neutral' };
  if (device.usageAccessStatus === 'denied') return { label: 'Permission Required', tone: 'amber' };
  if (!device.lastUsageSyncAt) return { label: 'Waiting for First Sync', tone: 'amber' };
  if (device.status === 'offline') return { label: 'Offline', tone: 'amber' };
  if (device.status === 'connected') return { label: 'Connected', tone: 'emerald' };
  return { label: 'Paired', tone: 'neutral' };
}

export const GuardianScreenTimeView: React.FC<GuardianScreenTimeViewProps> = ({
  families,
  selectedFamilyId,
  onSelectFamilyId,
  selectedDeviceId,
  onSelectDeviceId,
  usage,
  loading,
  error,
  onRefresh,
}) => {
  if (families.length === 0) {
    return (
      <ThemeCard variant="inset" className="p-6 text-center">
        <p className="text-sm text-[var(--ff-text-muted)]">
          Create or join a Family Circle and pair an Android device to view Screen Time insights.
        </p>
      </ThemeCard>
    );
  }

  const activeBundle = families.find((f) => f.family.id === selectedFamilyId) || families[0];
  const androidDevices = activeBundle.devices.filter((d) => d.platform === 'android');
  const devicesNeedingPermission = androidDevices.filter((d) => d.usageAccessStatus === 'denied');
  const maxDayMs = Math.max(1, ...(usage?.dailySeries.map((d) => d.totalForegroundMs) || [1]));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {families.length > 1 && (
            <select
              value={activeBundle.family.id}
              onChange={(e) => onSelectFamilyId(e.target.value)}
              className="rounded-lg border border-[var(--ff-border-subtle)] bg-[var(--ff-surface-elevated)] px-3 py-1.5 text-xs text-[var(--ff-text-primary)]"
            >
              {families.map((b) => (
                <option key={b.family.id} value={b.family.id}>
                  {b.family.name}
                </option>
              ))}
            </select>
          )}
          <select
            value={selectedDeviceId}
            onChange={(e) => onSelectDeviceId(e.target.value)}
            className="rounded-lg border border-[var(--ff-border-subtle)] bg-[var(--ff-surface-elevated)] px-3 py-1.5 text-xs text-[var(--ff-text-primary)]"
          >
            <option value="">All Family Android Devices</option>
            {androidDevices.map((d) => (
              <option key={d.id} value={d.id}>
                {d.nickname}
              </option>
            ))}
          </select>
        </div>

        <ThemeButton variant="secondary" size="sm" onClick={onRefresh} disabled={loading}>
          <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
          Refresh Usage
        </ThemeButton>
      </div>

      {error && (
        <ThemeCard variant="inset" className="border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300">
          {error}
        </ThemeCard>
      )}

      {devicesNeedingPermission.length > 0 && (
        <ThemeCard variant="inset" className="border-amber-500/40 bg-amber-500/10 p-4">
          <div className="flex items-start gap-3">
            <ShieldAlert size={18} className="mt-0.5 shrink-0 text-amber-400" />
            <div className="space-y-1 text-xs">
              <p className="font-semibold text-amber-300">
                Usage Access Permission Required on {devicesNeedingPermission.map((d) => d.nickname).join(', ')}
              </p>
              <p className="text-[var(--ff-text-muted)]">
                Open the FocusFlow Guardian Android app on that device, tap <strong>Open Usage Access Settings</strong>,
                and enable Usage Access for FocusFlow Guardian. Usage data is never fabricated while permission is denied.
              </p>
            </div>
          </div>
        </ThemeCard>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <ThemeCard variant="elevated" className="p-4">
          <div className="flex items-center justify-between text-xs text-[var(--ff-text-muted)]">
            <span>Today&apos;s Total Screen Time</span>
            <Clock size={14} className="text-emerald-400" />
          </div>
          <p className="mt-2 text-2xl font-bold text-[var(--ff-text-primary)]">
            {usage ? formatDurationMs(usage.todayTotalMs) : '0m'}
          </p>
          <p className="mt-1 text-[11px] text-[var(--ff-text-muted)]">
            {usage?.todayDateStr || 'Waiting for sync'}
          </p>
        </ThemeCard>

        <ThemeCard variant="elevated" className="p-4">
          <div className="flex items-center justify-between text-xs text-[var(--ff-text-muted)]">
            <span>Day-over-Day Trend</span>
            {usage && usage.trendDeltaMs <= 0 ? (
              <TrendingDown size={14} className="text-emerald-400" />
            ) : (
              <TrendingUp size={14} className="text-amber-400" />
            )}
          </div>
          <p className="mt-2 text-2xl font-bold text-[var(--ff-text-primary)]">
            {usage
              ? `${usage.trendDeltaMs >= 0 ? '+' : '-'}${formatDurationMs(Math.abs(usage.trendDeltaMs))}`
              : '—'}
          </p>
          <p className="mt-1 text-[11px] text-[var(--ff-text-muted)]">
            vs yesterday ({usage ? formatDurationMs(usage.previousDayTotalMs) : '0m'})
          </p>
        </ThemeCard>

        <ThemeCard variant="elevated" className="p-4">
          <div className="flex items-center justify-between text-xs text-[var(--ff-text-muted)]">
            <span>Last Synchronization</span>
            <Smartphone size={14} className="text-sky-400" />
          </div>
          <p className="mt-2 text-sm font-semibold text-[var(--ff-text-primary)]">
            {usage?.lastSyncAt ? new Date(usage.lastSyncAt).toLocaleString() : 'Waiting for first sync'}
          </p>
          <p className="mt-1 text-[11px] text-[var(--ff-text-muted)]">
            {androidDevices.length} Android device(s) paired
          </p>
        </ThemeCard>
      </div>

      <ThemeCard variant="elevated" className="p-5">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[var(--ff-text-primary)]">Daily Screen Time Trend</h3>
          <ThemeBadge tone="neutral">{usage?.dailySeries.length || 0} day(s)</ThemeBadge>
        </div>

        {!usage || usage.dailySeries.length === 0 ? (
          <p className="py-6 text-center text-xs text-[var(--ff-text-muted)]">
            No synced daily usage records yet. Pair an Android device, grant Usage Access, and run a sync.
          </p>
        ) : (
          <div className="space-y-2.5">
            {usage.dailySeries.map((day) => {
              const pct = Math.max(4, Math.round((day.totalForegroundMs / maxDayMs) * 100));
              return (
                <div key={day.id} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono text-[var(--ff-text-primary)]">{day.dateStr}</span>
                    <span className="font-semibold text-emerald-400">{formatDurationMs(day.totalForegroundMs)}</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--ff-surface-subtle)]">
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </ThemeCard>
    </div>
  );
};
