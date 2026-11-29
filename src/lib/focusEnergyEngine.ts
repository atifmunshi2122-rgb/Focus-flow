/**
 * 100% Deterministic Focus Peak Energy Tagging & Time-of-Day Heatmap Engine (Zero-AI)
 */

import type { FocusSession } from '../types/index.ts';
import { DEFAULT_TIMEZONE, getZonedDateParts } from './dateTime.ts';

export type EnergyLevel = 'high' | 'medium' | 'low';

export interface EnergyLogEntry {
  id: string;
  timestamp: string;
  hour: number; // 0-23
  energy: EnergyLevel;
  note?: string;
}

export interface TimeSlotBucket {
  id: string;
  label: string;
  rangeLabel: string;
  startHour: number;
  endHour: number; // exclusive
  focusMinutes: number;
  sessionCount: number;
  energyVotes: { high: number; medium: number; low: number };
  avgEnergyScore: number; // 0 - 100
  compositeScore: number; // 0 - 100 combining focus minutes + energy
}

export const TIME_BUCKETS: Array<{ id: string; label: string; rangeLabel: string; startHour: number; endHour: number }> = [
  { id: 'early', label: 'Early', rangeLabel: '5–8 AM', startHour: 5, endHour: 8 },
  { id: 'morning', label: 'Morning', rangeLabel: '8–11 AM', startHour: 8, endHour: 11 },
  { id: 'midday', label: 'Midday', rangeLabel: '11 AM–2 PM', startHour: 11, endHour: 14 },
  { id: 'afternoon', label: 'Afternoon', rangeLabel: '2–5 PM', startHour: 14, endHour: 17 },
  { id: 'evening', label: 'Evening', rangeLabel: '5–8 PM', startHour: 17, endHour: 20 },
  { id: 'night', label: 'Night', rangeLabel: '8 PM–12 AM', startHour: 20, endHour: 24 },
  { id: 'late', label: 'Late Night', rangeLabel: '12–5 AM', startHour: 0, endHour: 5 },
];

function storageKey(uid?: string | null): string {
  return `ff_focus_energy_v1_${uid || 'usr_guest'}`;
}

export function loadEnergyLogs(uid?: string | null): EnergyLogEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(storageKey(uid));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function logFocusEnergy(
  uid: string | null | undefined,
  energy: EnergyLevel,
  timezone = DEFAULT_TIMEZONE,
  note?: string
): EnergyLogEntry[] {
  const now = new Date();
  const parts = getZonedDateParts(now, timezone);
  const entry: EnergyLogEntry = {
    id: `en_${Date.now().toString(36)}`,
    timestamp: now.toISOString(),
    hour: parts.hour,
    energy,
    note: note?.trim() || undefined,
  };
  const next = [entry, ...loadEnergyLogs(uid)].slice(0, 180);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(storageKey(uid), JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }
  return next;
}

export function computePeakEnergyHeatmap(input: {
  sessions: FocusSession[];
  energyLogs: EnergyLogEntry[];
  timezone?: string;
}): {
  buckets: TimeSlotBucket[];
  peakBucket: TimeSlotBucket | null;
  totalEnergyCheckins: number;
} {
  const tz = input.timezone || DEFAULT_TIMEZONE;

  const buckets: TimeSlotBucket[] = TIME_BUCKETS.map((b) => ({
    ...b,
    focusMinutes: 0,
    sessionCount: 0,
    energyVotes: { high: 0, medium: 0, low: 0 },
    avgEnergyScore: 0,
    compositeScore: 0,
  }));

  const findBucket = (hour: number) =>
    buckets.find((b) => hour >= b.startHour && hour < b.endHour) || buckets[buckets.length - 1];

  for (const s of input.sessions) {
    if (!s.completed || (s.mode && s.mode !== 'work') || !s.startedAt) continue;
    const d = new Date(s.startedAt);
    if (Number.isNaN(d.getTime())) continue;
    const { hour } = getZonedDateParts(d, tz);
    const bucket = findBucket(hour);
    const mins =
      typeof s.actualDurationSeconds === 'number' && s.actualDurationSeconds > 0
        ? Math.round(s.actualDurationSeconds / 60)
        : s.durationMinutes || Math.round((s.durationSeconds || 0) / 60) || 25;
    bucket.focusMinutes += mins;
    bucket.sessionCount += 1;
  }

  for (const log of input.energyLogs) {
    const bucket = findBucket(log.hour);
    bucket.energyVotes[log.energy] += 1;
  }

  const maxMins = Math.max(1, ...buckets.map((b) => b.focusMinutes));
  for (const b of buckets) {
    const totalVotes = b.energyVotes.high + b.energyVotes.medium + b.energyVotes.low;
    if (totalVotes > 0) {
      const weighted = b.energyVotes.high * 100 + b.energyVotes.medium * 60 + b.energyVotes.low * 25;
      b.avgEnergyScore = Math.round(weighted / totalVotes);
    }
    const minsScore = Math.round((b.focusMinutes / maxMins) * 100);
    b.compositeScore =
      totalVotes > 0 && b.focusMinutes > 0
        ? Math.round(minsScore * 0.55 + b.avgEnergyScore * 0.45)
        : totalVotes > 0
        ? b.avgEnergyScore
        : minsScore;
  }

  const activeBuckets = buckets.filter((b) => b.compositeScore > 0);
  const peakBucket =
    activeBuckets.length > 0
      ? [...activeBuckets].sort((a, b) => b.compositeScore - a.compositeScore)[0]
      : null;

  return {
    buckets,
    peakBucket,
    totalEnergyCheckins: input.energyLogs.length,
  };
}
