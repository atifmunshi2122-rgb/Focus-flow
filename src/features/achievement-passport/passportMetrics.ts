import type { FocusSession, Habit } from '../../types/index.ts';
import type { StudyTopic } from '../../types/study.ts';
import { addDays, DEFAULT_TIMEZONE, getTodayDateString } from '../../lib/dateTime.ts';
import { computeHabitStreak, isHabitScheduledOnDate } from '../../lib/productivityIntelligence.ts';
import type { HunterSystemState } from '../gamification/hunterSystemEngine.ts';

export interface VerifiedPassportMetrics {
  totalFocusSessions: number;
  totalFocusMinutes?: number;
  focusMinutesStatus: 'verified' | 'incomplete' | 'none';
  completedQuestsCount?: number;
  todayVerifiedPomodoros: number;
  completedStudyTopicsCount?: number;
  habitConsistencyPct?: number;
  bestStreakDays?: number;
}

const VERIFIED_SESSION_SOURCES = new Set(['live_timer', 'expired_recovery', 'stopwatch']);

/**
 * Sums actual verified work-session minutes from cached FocusSession records.
 * Strictly excludes break sessions, interrupted/abandoned sessions, manual logs, and imports.
 */
export function computeVerifiedFocusMinutesFromSessions(
  sessions: ReadonlyArray<FocusSession> | null | undefined
): number | undefined {
  if (!Array.isArray(sessions) || sessions.length === 0) return undefined;
  let totalSeconds = 0;
  let foundAny = false;

  for (const s of sessions) {
    if (!s || s.deletedAt) continue;
    if (s.mode && s.mode !== 'work') continue;
    const isCompleted = s.status === 'completed' || (s.status === undefined && s.completed === true);
    if (!isCompleted) continue;
    if (s.endReason && s.endReason !== 'completed') continue;
    if (s.source && !VERIFIED_SESSION_SOURCES.has(s.source)) continue;

    if (typeof s.actualDurationSeconds === 'number' && Number.isFinite(s.actualDurationSeconds) && s.actualDurationSeconds > 0) {
      totalSeconds += Math.floor(s.actualDurationSeconds);
      foundAny = true;
    } else if (typeof s.durationMinutes === 'number' && Number.isFinite(s.durationMinutes) && s.durationMinutes > 0) {
      totalSeconds += Math.floor(s.durationMinutes * 60);
      foundAny = true;
    }
  }

  return foundAny ? Math.floor(totalSeconds / 60) : undefined;
}

/**
 * Counts canonical completed Study OS topics (`theory && practice`),
 * deduplicated by ID and excluding deleted records.
 */
export function computeCompletedStudyTopicsCount(
  topics: ReadonlyArray<StudyTopic> | null | undefined
): number | undefined {
  if (!Array.isArray(topics)) return undefined;
  const seen = new Set<string>();
  let completed = 0;

  for (const t of topics) {
    if (!t || !t.id || t.deletedAt) continue;
    if (seen.has(t.id)) continue;
    seen.add(t.id);
    if (Boolean(t.theory && t.practice)) {
      completed += 1;
    }
  }

  return completed;
}

/**
 * Computes canonical 30-day scheduled habit consistency & best streak across active habits.
 * Returns undefined fields when no active habits exist (never fabricates 0%).
 */
export function computeHabitAggregateMetrics(
  habits: ReadonlyArray<Habit> | null | undefined,
  timezone = DEFAULT_TIMEZONE,
  referenceDateStr?: string
): { habitConsistencyPct?: number; bestStreakDays?: number } {
  if (!Array.isArray(habits)) return {};
  const active = habits.filter((h) => h && !h.deletedAt && !h.archived);
  if (active.length === 0) return {};

  const todayStr = referenceDateStr || getTodayDateString(timezone);
  let bestStreak = 0;
  let scheduledSlots = 0;
  let completedSlots = 0;

  for (const h of active) {
    const streakInfo = computeHabitStreak(h, todayStr);
    if (streakInfo.longestStreak > bestStreak) {
      bestStreak = streakInfo.longestStreak;
    }
    const completedSet = new Set(Array.isArray(h.completedDates) ? h.completedDates : []);
    for (let offset = 0; offset < 30; offset += 1) {
      const dateStr = addDays(todayStr, -offset);
      if (isHabitScheduledOnDate(h, dateStr)) {
        scheduledSlots += 1;
        if (completedSet.has(dateStr)) {
          completedSlots += 1;
        }
      }
    }
  }

  if (scheduledSlots === 0) {
    return bestStreak > 0 ? { bestStreakDays: bestStreak } : {};
  }

  return {
    habitConsistencyPct: Math.min(100, Math.round((completedSlots / scheduledSlots) * 100)),
    bestStreakDays: bestStreak,
  };
}

/**
 * Aggregates truthful Passport metrics from local Hunter state + already-cached app data.
 * Never invents missing historical durations, quest counts, study counts, or habit percentages.
 */
export function computeVerifiedPassportMetrics(params: {
  hunter: HunterSystemState;
  cachedFocusSessions?: ReadonlyArray<FocusSession> | null;
  cachedStudyTopics?: ReadonlyArray<StudyTopic> | null;
  cachedHabits?: ReadonlyArray<Habit> | null;
  timezone?: string;
  todayStr?: string;
}): VerifiedPassportMetrics {
  const { hunter, cachedFocusSessions, cachedStudyTopics, cachedHabits, timezone, todayStr } = params;

  let totalFocusMinutes: number | undefined;
  let focusMinutesStatus: VerifiedPassportMetrics['focusMinutesStatus'] = 'none';

  if (typeof hunter.verifiedFocusSeconds === 'number' && hunter.verifiedFocusSeconds > 0) {
    totalFocusMinutes = Math.floor(hunter.verifiedFocusSeconds / 60);
    focusMinutesStatus = 'verified';
  } else if (hunter.totalPomodoros === 0) {
    totalFocusMinutes = 0;
    focusMinutesStatus = 'verified';
  } else {
    const reconstructed = computeVerifiedFocusMinutesFromSessions(cachedFocusSessions);
    if (reconstructed !== undefined) {
      totalFocusMinutes = reconstructed;
      focusMinutesStatus = 'verified';
    } else {
      totalFocusMinutes = undefined;
      focusMinutesStatus = 'incomplete';
    }
  }

  const completedQuestsCount =
    typeof hunter.totalCompletedQuests === 'number' ? hunter.totalCompletedQuests : undefined;

  const completedStudyTopicsCount = computeCompletedStudyTopicsCount(cachedStudyTopics);
  const habitAgg = computeHabitAggregateMetrics(cachedHabits, timezone, todayStr);

  return {
    totalFocusSessions: hunter.totalPomodoros,
    totalFocusMinutes,
    focusMinutesStatus,
    completedQuestsCount,
    todayVerifiedPomodoros: hunter.dailyQuests.pomodorosDone,
    completedStudyTopicsCount,
    habitConsistencyPct: habitAgg.habitConsistencyPct,
    bestStreakDays: habitAgg.bestStreakDays,
  };
}
