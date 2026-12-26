import type { FocusSession, Habit } from '../../types/index.ts';
import type { StudyTopic } from '../../types/study.ts';
import { addDays, DEFAULT_TIMEZONE, formatDateInTimezone, getTodayDateString } from '../../lib/dateTime.ts';
import { computeHabitStreak, isHabitScheduledOnDate } from '../../lib/productivityIntelligence.ts';
import type { HunterSystemState } from '../gamification/hunterSystemEngine.ts';

export interface VerifiedPassportMetrics {
  totalFocusSessions: number;
  totalFocusMinutes?: number;
  longestFocusSessionMinutes?: number;
  bestDailyFocusMinutes?: number;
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
 * Counts actual verified completed work sessions from cached FocusSession records.
 * Strictly excludes break sessions, interrupted/abandoned sessions, manual logs, and imports.
 */
export function computeVerifiedFocusSessionsCount(
  sessions: ReadonlyArray<FocusSession> | null | undefined
): number | undefined {
  if (!Array.isArray(sessions)) return undefined;
  let count = 0;
  for (const s of sessions) {
    if (!s || s.deletedAt) continue;
    if (s.mode && s.mode !== 'work') continue;
    const isCompleted = s.status === 'completed' || (s.status === undefined && s.completed === true);
    if (!isCompleted) continue;
    if (s.endReason && s.endReason !== 'completed') continue;
    if (s.source && !VERIFIED_SESSION_SOURCES.has(s.source)) continue;
    count += 1;
  }
  return count;
}

/**
 * Computes longest verified session and best single-day focus total from cached sessions.
 * Strictly excludes breaks, interrupted/abandoned sessions, manual logs, imports, and deleted rows.
 */
export function computeVerifiedFocusRecords(
  sessions: ReadonlyArray<FocusSession> | null | undefined,
  timezone = DEFAULT_TIMEZONE
): { longestFocusSessionMinutes?: number; bestDailyFocusMinutes?: number } {
  if (!Array.isArray(sessions) || sessions.length === 0) return {};
  let longestMins = 0;
  const dailyTotals = new Map<string, number>();

  for (const s of sessions) {
    if (!s || s.deletedAt) continue;
    if (s.mode && s.mode !== 'work') continue;
    const isCompleted = s.status === 'completed' || (s.status === undefined && s.completed === true);
    if (!isCompleted) continue;
    if (s.endReason && s.endReason !== 'completed') continue;
    if (s.source && !VERIFIED_SESSION_SOURCES.has(s.source)) continue;

    let mins = 0;
    if (typeof s.actualDurationSeconds === 'number' && Number.isFinite(s.actualDurationSeconds) && s.actualDurationSeconds > 0) {
      mins = Math.floor(s.actualDurationSeconds / 60);
    } else if (typeof s.durationMinutes === 'number' && Number.isFinite(s.durationMinutes) && s.durationMinutes > 0) {
      mins = Math.floor(s.durationMinutes);
    }
    if (mins <= 0) continue;
    if (mins > longestMins) longestMins = mins;

    const stamp = s.endedAt || s.startedAt;
    if (stamp) {
      const dayKey = formatDateInTimezone(stamp, timezone);
      dailyTotals.set(dayKey, (dailyTotals.get(dayKey) || 0) + mins);
    }
  }

  let bestDaily = 0;
  for (const v of dailyTotals.values()) {
    if (v > bestDaily) bestDaily = v;
  }

  return {
    ...(longestMins > 0 ? { longestFocusSessionMinutes: longestMins } : {}),
    ...(bestDaily > 0 ? { bestDailyFocusMinutes: bestDaily } : {}),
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

  const cachedVerifiedSessions = computeVerifiedFocusSessionsCount(cachedFocusSessions);
  const totalFocusSessions = Math.max(hunter.totalPomodoros, cachedVerifiedSessions ?? 0);

  let totalFocusMinutes: number | undefined;
  let focusMinutesStatus: VerifiedPassportMetrics['focusMinutesStatus'] = 'none';

  const reconstructedMinutes = computeVerifiedFocusMinutesFromSessions(cachedFocusSessions);
  if (typeof hunter.verifiedFocusSeconds === 'number' && hunter.verifiedFocusSeconds > 0) {
    const hunterMins = Math.floor(hunter.verifiedFocusSeconds / 60);
    totalFocusMinutes =
      reconstructedMinutes !== undefined ? Math.max(hunterMins, reconstructedMinutes) : hunterMins;
    focusMinutesStatus = 'verified';
  } else if (reconstructedMinutes !== undefined) {
    totalFocusMinutes = reconstructedMinutes;
    focusMinutesStatus = 'verified';
  } else if (totalFocusSessions === 0) {
    totalFocusMinutes = 0;
    focusMinutesStatus = 'verified';
  } else {
    totalFocusMinutes = undefined;
    focusMinutesStatus = 'incomplete';
  }

  const completedQuestsCount =
    typeof hunter.totalCompletedQuests === 'number' ? hunter.totalCompletedQuests : undefined;

  const cachedStudyCount = computeCompletedStudyTopicsCount(cachedStudyTopics);
  const hunterAcademicTopics = hunter.academic?.completedTopicsCount ?? 0;
  const completedStudyTopicsCount =
    cachedStudyCount !== undefined
      ? Math.max(cachedStudyCount, hunterAcademicTopics)
      : hunterAcademicTopics > 0
        ? hunterAcademicTopics
        : undefined;

  const habitAgg = computeHabitAggregateMetrics(cachedHabits, timezone, todayStr);
  const focusRecords = computeVerifiedFocusRecords(cachedFocusSessions, timezone);

  return {
    totalFocusSessions,
    totalFocusMinutes,
    longestFocusSessionMinutes: focusRecords.longestFocusSessionMinutes,
    bestDailyFocusMinutes: focusRecords.bestDailyFocusMinutes,
    focusMinutesStatus,
    completedQuestsCount,
    todayVerifiedPomodoros: hunter.dailyQuests.pomodorosDone,
    completedStudyTopicsCount,
    habitConsistencyPct: habitAgg.habitConsistencyPct,
    bestStreakDays: habitAgg.bestStreakDays,
  };
}
