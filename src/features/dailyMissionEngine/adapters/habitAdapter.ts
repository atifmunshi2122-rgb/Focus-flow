import type { Habit } from '../../../types/index.ts';
import type { DailyMission } from '../types/mission.types.ts';
import { getZonedDateParts } from '../../../lib/dateTime.ts';

function getDayOfWeekForDateKey(dateStr: string, timezone: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return getZonedDateParts(new Date(), timezone).dayOfWeek;
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();
}

function getWeekDatesUpToToday(todayStr: string): string[] {
  const [y, m, d] = todayStr.split('-').map(Number);
  if (!y || !m || !d) return [todayStr];
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const dow = dt.getUTCDay(); // 0 = Sun
  const mondayOffset = dow === 0 ? 6 : dow - 1;
  const dates: string[] = [];
  for (let i = 0; i <= mondayOffset; i++) {
    const cur = new Date(Date.UTC(y, m - 1, d - mondayOffset + i, 12, 0, 0));
    dates.push(cur.toISOString().slice(0, 10));
  }
  return dates;
}

function computePreviousDayKey(todayStr: string): string {
  const [y, m, d] = todayStr.split('-').map(Number);
  if (!y || !m || !d) return '';
  return new Date(Date.UTC(y, m - 1, d - 1, 12, 0, 0)).toISOString().slice(0, 10);
}

/**
 * Adapts Habit OS records into DailyMission items.
 * Strictly includes ONLY habits scheduled for the current local day.
 */
export function adaptHabitsToMissions(params: {
  habits: readonly Habit[];
  userId: string;
  todayStr: string;
  timezone: string;
}): DailyMission[] {
  const { habits, userId, todayStr, timezone } = params;
  const todayDow = getDayOfWeekForDateKey(todayStr, timezone);
  const yesterdayStr = computePreviousDayKey(todayStr);
  const weekKeys = new Set(getWeekDatesUpToToday(todayStr));
  const out: DailyMission[] = [];

  for (const habit of Array.isArray(habits) ? habits : []) {
    if (!habit || habit.archived || habit.deletedAt) continue;
    if (habit.userId && habit.userId !== userId) continue;

    const completedDates = Array.isArray(habit.completedDates) ? habit.completedDates : [];
    const completedToday = completedDates.includes(todayStr);

    // Schedule gating: only include habits scheduled for today
    if (habit.frequency === 'custom') {
      const days = Array.isArray(habit.customDays) ? habit.customDays : [];
      if (!days.includes(todayDow)) continue;
    }

    const doneThisWeek = completedDates.filter((d: string) => weekKeys.has(d)).length;
    const weeklyTarget = Math.max(1, Math.min(7, Number(habit.targetDaysPerWeek) || 7));
    if (habit.frequency === 'weekly' && doneThisWeek >= weeklyTarget && !completedToday) {
      continue; // Weekly target already satisfied
    }

    const streakAtRisk = !completedToday && Boolean(yesterdayStr && completedDates.includes(yesterdayStr));

    out.push({
      missionId: `habit:${habit.id}:${todayStr}`,
      sourceType: 'habit',
      sourceId: habit.id,
      sourceSubId: todayStr,
      userId,
      title: habit.title,
      description: streakAtRisk
        ? `Streak protection · Completed yesterday · ${habit.category || 'Habit'}`
        : habit.frequency === 'weekly'
          ? `Weekly target ${doneThisWeek}/${weeklyTarget} · ${habit.category || 'Habit'}`
          : `${habit.category || 'Daily habit'}${habit.reminderTime ? ` · ${habit.reminderTime}` : ''}`,
      category: 'habits',
      priority: 'P3',
      priorityRank: 3,
      importanceScore: streakAtRisk ? 18 : 10,
      status: completedToday ? 'completed' : 'pending',
      scheduledDate: todayStr,
      dueDate: todayStr,
      isOverdue: false,
      isDueToday: !completedToday,
      isImportant: streakAtRisk,
      estimatedMinutes: 10,
      progress:
        habit.frequency === 'weekly'
          ? {
              current: Math.min(doneThisWeek, weeklyTarget),
              target: weeklyTarget,
              percent: Math.min(100, Math.round((doneThisWeek / weeklyTarget) * 100)),
              unit: 'days/wk',
            }
          : {
              current: completedToday ? 1 : 0,
              target: 1,
              percent: completedToday ? 100 : 0,
            },
      completionAction: {
        kind: 'toggle_habit',
        sourceId: habit.id,
        sourceSubId: todayStr,
        dateStr: todayStr,
        canQuickComplete: !completedToday,
        label: completedToday ? 'Completed Today' : 'Check In',
      },
      navigationTarget: {
        tab: 'habits',
      },
      rewardReference: null,
      completedAt: completedToday ? `${todayStr}T12:00:00.000Z` : null,
      createdAt: habit.createdAt,
      updatedAt: habit.updatedAt,
      tags: ['habit', habit.frequency, ...(streakAtRisk ? ['streak_protection'] : [])],
    });
  }

  return out;
}
