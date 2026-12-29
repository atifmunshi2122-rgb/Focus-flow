import type { Bill, Habit, Task, TimeBlock } from '../../../types/index.ts';
import type { StudyExam, StudyRevision } from '../../../types/study.ts';
import type { OpportunityRecord } from '../../../types/opportunity.ts';
import type { NavTab } from '../../../context/AppContext.tsx';
import { addDays } from '../../../lib/dateTime.ts';
import { isHabitScheduledOnDate } from '../../../lib/productivityIntelligence.ts';

export type OrchestratorSourceModule =
  | 'tasks'
  | 'study'
  | 'habits'
  | 'calendar'
  | 'opportunity'
  | 'finance';

export type OrchestratorPriorityLevel =
  | 'overdue_critical'
  | 'due_today'
  | 'fixed_commitment'
  | 'study_revision'
  | 'scheduled_habit'
  | 'upcoming_deadline'
  | 'optional_growth';

export interface OrchestratorBusyWindow {
  startMinute: number;
  endMinute: number;
  title?: string;
}

export interface OrchestratorPlanItem {
  dedupeKey: string;
  sourceModule: OrchestratorSourceModule;
  sourceId: string;
  title: string;
  reason: string;
  priority: OrchestratorPriorityLevel;
  priorityRank: number;
  deadline?: string;
  durationMinutes: number;
  suggestedSlot: { startMinute: number; endMinute: number; label: string } | null;
  completionState: 'pending' | 'completed';
  targetTab: NavTab;
  unscheduledReason?: string;
}

export interface DailyLifeOrchestratorInput {
  userId: string;
  todayStr: string;
  timezone: string;
  tasks?: readonly Task[];
  studyRevisions?: readonly StudyRevision[];
  studyExams?: readonly StudyExam[];
  habits?: readonly Habit[];
  timeBlocks?: readonly TimeBlock[];
  opportunities?: readonly OpportunityRecord[];
  bills?: readonly Bill[];
  busyWindows?: readonly OrchestratorBusyWindow[];
  dayStartMinute?: number;
  dayEndMinute?: number;
}

export interface DailyLifeOrchestratorPlan {
  todayStr: string;
  items: OrchestratorPlanItem[];
  unscheduledCount: number;
  totalPlannedMinutes: number;
  sourceCounts: Record<OrchestratorSourceModule, number>;
}

const PRIORITY_RANK_MAP: Record<OrchestratorPriorityLevel, number> = {
  overdue_critical: 1,
  due_today: 2,
  fixed_commitment: 3,
  study_revision: 4,
  scheduled_habit: 5,
  upcoming_deadline: 6,
  optional_growth: 7,
};

function formatMinuteLabel(min: number): string {
  const clamped = Math.max(0, Math.min(1440, Math.round(min)));
  const h = String(Math.floor(clamped / 60)).padStart(2, '0');
  const m = String(clamped % 60).padStart(2, '0');
  return `${h}:${m}`;
}

function overlapsAny(
  start: number,
  end: number,
  occupied: readonly { startMinute: number; endMinute: number }[]
): boolean {
  for (const w of occupied) {
    if (start < w.endMinute && end > w.startMinute) return true;
  }
  return false;
}

function findNextAvailableSlot(
  durationMinutes: number,
  occupied: readonly { startMinute: number; endMinute: number }[],
  dayStart: number,
  dayEnd: number
): { startMinute: number; endMinute: number; label: string } | null {
  const dur = Math.max(5, Math.min(240, Math.round(durationMinutes || 30)));
  for (let start = dayStart; start + dur <= dayEnd; start += 15) {
    const end = start + dur;
    if (!overlapsAny(start, end, occupied)) {
      return {
        startMinute: start,
        endMinute: end,
        label: `${formatMinuteLabel(start)}–${formatMinuteLabel(end)}`,
      };
    }
  }
  return null;
}

/**
 * Deterministic Daily Life Orchestrator (derived view, zero duplicate storage).
 * Collects today's relevant commitments across Tasks, Study OS, Habits, Calendar/TimeBlocks,
 * Opportunity OS, and Finance Bills, deduplicates by canonical source key, and assigns
 * non-overlapping slots outside known busy windows.
 */
export function buildDailyLifeOrchestratorPlan(
  input: DailyLifeOrchestratorInput
): DailyLifeOrchestratorPlan {
  const uid = (input.userId || '').trim();
  const todayStr = input.todayStr;
  const dayStart = input.dayStartMinute ?? 480; // 08:00
  const dayEnd = input.dayEndMinute ?? 1320; // 22:00

  const dedupeMap = new Map<string, OrchestratorPlanItem>();
  const addCandidate = (candidate: Omit<OrchestratorPlanItem, 'priorityRank' | 'suggestedSlot'> & {
    fixedSlot?: { startMinute: number; endMinute: number } | null;
  }) => {
    const key = candidate.dedupeKey;
    if (dedupeMap.has(key)) return;
    dedupeMap.set(key, {
      ...candidate,
      priorityRank: PRIORITY_RANK_MAP[candidate.priority],
      suggestedSlot: candidate.fixedSlot
        ? {
            ...candidate.fixedSlot,
            label: `${formatMinuteLabel(candidate.fixedSlot.startMinute)}–${formatMinuteLabel(candidate.fixedSlot.endMinute)}`,
          }
        : null,
    });
  };

  const occupiedWindows: Array<{ startMinute: number; endMinute: number }> = [
    ...(input.busyWindows || []).map((w) => ({
      startMinute: w.startMinute,
      endMinute: w.endMinute,
    })),
  ];

  // 1. Fixed TimeBlocks for today
  for (const tb of input.timeBlocks || []) {
    if (tb.deletedAt || tb.date !== todayStr || tb.completed) continue;
    occupiedWindows.push({ startMinute: tb.startMinute, endMinute: tb.endMinute });
    addCandidate({
      dedupeKey: `${uid}|calendar|${tb.id}|${todayStr}`,
      sourceModule: 'calendar',
      sourceId: tb.id,
      title: tb.title,
      reason: `Scheduled time block (${tb.category})`,
      priority: 'fixed_commitment',
      deadline: todayStr,
      durationMinutes: Math.max(15, tb.endMinute - tb.startMinute),
      fixedSlot: { startMinute: tb.startMinute, endMinute: tb.endMinute },
      completionState: 'pending',
      targetTab: 'timeblocks',
    });
  }

  // 2. Tasks (overdue high/medium or due today, excluding completed/deleted)
  for (const t of input.tasks || []) {
    if (t.deletedAt || t.status === 'completed') continue;
    const isOverdue = Boolean(t.dueDate && t.dueDate < todayStr);
    const isDueToday = t.dueDate === todayStr;
    if (!isOverdue && !isDueToday && t.priority !== 'high') continue;

    const priority: OrchestratorPriorityLevel =
      isOverdue && t.priority === 'high'
        ? 'overdue_critical'
        : isDueToday || isOverdue
        ? 'due_today'
        : 'optional_growth';

    addCandidate({
      dedupeKey: `${uid}|tasks|${t.id}|${todayStr}`,
      sourceModule: 'tasks',
      sourceId: t.id,
      title: t.title,
      reason: isOverdue
        ? `Overdue task (was due ${t.dueDate})`
        : isDueToday
        ? 'Task due today'
        : 'High-priority task',
      priority,
      deadline: t.dueDate || undefined,
      durationMinutes: Math.max(15, (t.estimatedPomodoros || 1) * 25),
      completionState: 'pending',
      targetTab: 'tasks',
    });
  }

  // 3. Study OS (due revisions + upcoming exams within 7 days)
  for (const rev of input.studyRevisions || []) {
    if (rev.deletedAt || rev.status === 'mastered' || !rev.nextRevisionAt || rev.nextRevisionAt > todayStr) continue;
    addCandidate({
      dedupeKey: `${uid}|study|rev:${rev.id}|${todayStr}`,
      sourceModule: 'study',
      sourceId: rev.id,
      title: `Revision: ${rev.topicTitle || rev.subjectCode || 'Study Topic'}`,
      reason:
        rev.nextRevisionAt < todayStr
          ? `Overdue spaced repetition (scheduled ${rev.nextRevisionAt})`
          : 'Spaced repetition due today',
      priority: 'study_revision',
      deadline: rev.nextRevisionAt,
      durationMinutes: 25,
      completionState: 'pending',
      targetTab: 'study',
    });
  }

  const examHorizon = addDays(todayStr, 7);
  for (const exam of input.studyExams || []) {
    if (exam.deletedAt || !exam.examDate || exam.examDate < todayStr || exam.examDate > examHorizon) {
      continue;
    }
    addCandidate({
      dedupeKey: `${uid}|study|exam:${exam.id}|${todayStr}`,
      sourceModule: 'study',
      sourceId: exam.id,
      title: `Exam Prep: ${exam.title}`,
      reason: exam.examDate === todayStr ? 'Exam is today' : `Exam on ${exam.examDate}`,
      priority: exam.examDate === todayStr ? 'due_today' : 'upcoming_deadline',
      deadline: exam.examDate,
      durationMinutes: 45,
      completionState: 'pending',
      targetTab: 'study',
    });
  }

  // 4. Habits scheduled today (not yet completed today)
  for (const hab of input.habits || []) {
    if (hab.deletedAt) continue;
    if (!isHabitScheduledOnDate(hab, todayStr)) continue;
    const completedToday = (hab.completedDates || []).includes(todayStr);
    if (completedToday) continue;
    addCandidate({
      dedupeKey: `${uid}|habits|${hab.id}|${todayStr}`,
      sourceModule: 'habits',
      sourceId: hab.id,
      title: hab.title,
      reason: `Scheduled habit (${hab.frequency})`,
      priority: 'scheduled_habit',
      deadline: todayStr,
      durationMinutes: 15,
      completionState: 'pending',
      targetTab: 'habits',
    });
  }

  // 5. Opportunity OS deadlines within 3 days
  const oppHorizon = addDays(todayStr, 3);
  for (const opp of input.opportunities || []) {
    if (opp.deletedAt || !opp.applicationDeadline) continue;
    if (
      opp.status === 'applied' ||
      opp.status === 'accepted' ||
      opp.status === 'rejected' ||
      opp.status === 'expired'
    ) {
      continue;
    }
    if (opp.applicationDeadline < todayStr || opp.applicationDeadline > oppHorizon) continue;
    addCandidate({
      dedupeKey: `${uid}|opportunity|${opp.id}|${todayStr}`,
      sourceModule: 'opportunity',
      sourceId: opp.id,
      title: `Apply: ${opp.title}`,
      reason:
        opp.applicationDeadline === todayStr
          ? 'Application deadline is today'
          : `Application deadline ${opp.applicationDeadline}`,
      priority: opp.applicationDeadline === todayStr ? 'due_today' : 'upcoming_deadline',
      deadline: opp.applicationDeadline,
      durationMinutes: 30,
      completionState: 'pending',
      targetTab: 'opportunity_os',
    });
  }

  // 6. Finance Bills overdue or due today
  for (const bill of input.bills || []) {
    if (bill.deletedAt || bill.status === 'PAID') continue;
    const isOverdue = bill.status === 'OVERDUE' || (bill.dueDate && bill.dueDate < todayStr);
    const isDueToday = bill.dueDate === todayStr;
    if (!isOverdue && !isDueToday) continue;
    addCandidate({
      dedupeKey: `${uid}|finance|bill:${bill.id}|${todayStr}`,
      sourceModule: 'finance',
      sourceId: bill.id,
      title: `Pay Bill: ${bill.name}`,
      reason: isOverdue ? `Overdue bill (due ${bill.dueDate})` : 'Bill due today',
      priority: isOverdue ? 'overdue_critical' : 'due_today',
      deadline: bill.dueDate,
      durationMinutes: 15,
      completionState: 'pending',
      targetTab: 'bills',
    });
  }

  // Deterministic sort: priorityRank asc -> deadline asc -> title asc
  const sorted = Array.from(dedupeMap.values()).sort((a, b) => {
    if (a.priorityRank !== b.priorityRank) return a.priorityRank - b.priorityRank;
    const dA = a.deadline || '9999-12-31';
    const dB = b.deadline || '9999-12-31';
    if (dA !== dB) return dA.localeCompare(dB);
    return a.title.localeCompare(b.title);
  });

  let unscheduledCount = 0;
  let totalPlannedMinutes = 0;
  const sourceCounts: Record<OrchestratorSourceModule, number> = {
    tasks: 0,
    study: 0,
    habits: 0,
    calendar: 0,
    opportunity: 0,
    finance: 0,
  };

  for (const item of sorted) {
    sourceCounts[item.sourceModule] += 1;
    if (item.suggestedSlot) {
      totalPlannedMinutes += item.durationMinutes;
      continue;
    }
    const slot = findNextAvailableSlot(item.durationMinutes, occupiedWindows, dayStart, dayEnd);
    if (slot) {
      item.suggestedSlot = slot;
      occupiedWindows.push({ startMinute: slot.startMinute, endMinute: slot.endMinute });
      totalPlannedMinutes += item.durationMinutes;
    } else {
      unscheduledCount += 1;
      item.unscheduledReason = 'No non-overlapping time window remaining today';
    }
  }

  return {
    todayStr,
    items: sorted,
    unscheduledCount,
    totalPlannedMinutes,
    sourceCounts,
  };
}
