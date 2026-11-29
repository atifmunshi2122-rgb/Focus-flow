import React, { useMemo, useState } from 'react';
import { BatteryCharging, BatteryLow, BatteryMedium, Sparkles, Zap } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { DEFAULT_TIMEZONE } from '../../lib/dateTime.ts';
import {
  computePeakEnergyHeatmap,
  loadEnergyLogs,
  logFocusEnergy,
  type EnergyLevel,
} from '../../lib/focusEnergyEngine.ts';
import { triggerHaptic } from '../../lib/haptics.ts';
import type { FocusSession } from '../../types/index.ts';
import { ThemeBadge, ThemeCard } from '../ui/ThemePrimitives.tsx';

interface FocusEnergyHeatmapCardProps {
  sessions: FocusSession[];
}

export const FocusEnergyHeatmapCard: React.FC<FocusEnergyHeatmapCardProps> = ({ sessions }) => {
  const { firebaseUser, user, settings, showToast } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';
  const tz = settings?.timezone || DEFAULT_TIMEZONE;

  const [energyLogs, setEnergyLogs] = useState(() => loadEnergyLogs(uid));

  const heatmap = useMemo(
    () => computePeakEnergyHeatmap({ sessions, energyLogs, timezone: tz }),
    [sessions, energyLogs, tz]
  );

  const handleTagEnergy = (level: EnergyLevel) => {
    const updated = logFocusEnergy(uid, level, tz);
    setEnergyLogs(updated);
    triggerHaptic('tap');
    showToast(
      level === 'high'
        ? 'Logged High Peak Energy for this time window!'
        : level === 'medium'
        ? 'Logged Steady Medium Energy for this time window.'
        : 'Logged Low Energy — good time for light admin or a break.',
      'info'
    );
  };

  const cellColor = (score: number) => {
    if (score <= 0) return 'var(--ff-surface-subtle)';
    if (score < 35) return 'color-mix(in oklab, var(--ff-accent) 22%, transparent)';
    if (score < 65) return 'color-mix(in oklab, var(--ff-accent) 48%, transparent)';
    if (score < 85) return 'color-mix(in oklab, var(--ff-success) 55%, transparent)';
    return 'color-mix(in oklab, var(--ff-success) 82%, transparent)';
  };

  return (
    <ThemeCard className="p-4 sm:p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center shrink-0">
            <Zap className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">
                Peak Energy &amp; Chronotype Heatmap
              </h3>
              {heatmap.peakBucket && (
                <ThemeBadge tone="success">
                  <Sparkles className="w-3 h-3 mr-0.5 inline" />
                  Peak: {heatmap.peakBucket.label} ({heatmap.peakBucket.rangeLabel})
                </ThemeBadge>
              )}
            </div>
            <p className="text-[11px] text-[var(--ff-text-muted)]">
              Tap your current energy after any session to discover your sharpest deep-work window
            </p>
          </div>
        </div>

        {/* 1-Tap Energy Tagging Pills */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => handleTagEnergy('high')}
            className="cursor-pointer inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 hover:bg-emerald-500/25 transition"
          >
            <BatteryCharging className="w-3.5 h-3.5" /> High
          </button>
          <button
            type="button"
            onClick={() => handleTagEnergy('medium')}
            className="cursor-pointer inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-amber-500/15 border border-amber-500/35 text-amber-400 hover:bg-amber-500/25 transition"
          >
            <BatteryMedium className="w-3.5 h-3.5" /> Med
          </button>
          <button
            type="button"
            onClick={() => handleTagEnergy('low')}
            className="cursor-pointer inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-rose-500/15 border border-rose-500/35 text-rose-400 hover:bg-rose-500/25 transition"
          >
            <BatteryLow className="w-3.5 h-3.5" /> Low
          </button>
        </div>
      </div>

      {/* 7 Time-of-Day Heatmap Buckets */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
        {heatmap.buckets.map((b) => {
          const isPeak = heatmap.peakBucket?.id === b.id;
          const totalVotes = b.energyVotes.high + b.energyVotes.medium + b.energyVotes.low;
          return (
            <div
              key={b.id}
              className={`p-2.5 rounded-xl border flex flex-col justify-between gap-1.5 transition-all ${
                isPeak ? 'ring-1 ring-emerald-400 border-emerald-400/60' : 'border-[var(--ff-border-color)]'
              }`}
              style={{ background: cellColor(b.compositeScore) }}
            >
              <div>
                <div className="text-[11px] font-bold text-[var(--ff-text-primary)]">{b.label}</div>
                <div className="text-[10px] text-[var(--ff-text-muted)] font-mono">{b.rangeLabel}</div>
              </div>
              <div className="pt-1 border-t border-[var(--ff-border-color)]/40 flex items-center justify-between text-[10px] font-mono">
                <span className="font-bold text-[var(--ff-text-primary)]">{b.focusMinutes}m</span>
                <span className="text-[var(--ff-text-muted)]">
                  {totalVotes > 0 ? `${b.avgEnergyScore}%⚡` : `${b.sessionCount}s`}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </ThemeCard>
  );
};
