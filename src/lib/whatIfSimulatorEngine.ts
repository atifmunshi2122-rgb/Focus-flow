/**
 * FocusFlow — Isolated What-If Simulator Engine (100% Deterministic, Zero AI)
 * Operates strictly on read-only snapshots and in-memory copies.
 * NEVER modifies real Tasks, Calendar, Study OS, Habits, Finance, or XP records.
 */

import { addDays } from './dateTime.ts';

export type ScenarioCategory = 'study' | 'schedule' | 'habit' | 'finance';

export interface StudyScenarioParams {
  remainingTopicsCount: number;
  pendingRevisionsCount: number;
  estimatedMinutesPerTopic: number | null; // null = missing duration data
  dailyStudyMinutes: number;
  studyDaysPerWeek: number;
  examDate?: string;
  todayStr: string;
}

export interface StudyScenarioResult {
  isHypothetical: true;
  totalWorkloadMinutes: number | null;
  weeklyCapacityMinutes: number;
  estimatedDaysNeeded: number | null;
  estimatedCompletionDate: string | null;
  isAchievableBeforeExam: boolean | null;
  confidenceLabel:
    | 'based_on_actual_schedule'
    | 'based_on_estimated_durations'
    | 'requires_user_input';
  assumptions: string[];
}

export interface ScheduleScenarioParams {
  baselineBusyMinutesPerDay: number;
  extraBusyMinutesPerDay: number;
  targetWorkMinutesPerDay: number;
  focusSessionMinutes: number;
  restMinutesPerDay: number;
  totalAwakeMinutesPerDay?: number;
}

export interface ScheduleScenarioResult {
  isHypothetical: true;
  totalAwakeMinutes: number;
  availableMinutesAfterBusyAndRest: number;
  overloaded: boolean;
  overloadMinutes: number;
  feasibleFocusSessionsPerDay: number;
  assumptions: string[];
}

export interface HabitScenarioParams {
  targetDaysPerWeek: number;
  plannedRestDaysPerWeek: number;
  simulatedMissedDaysPerMonth: number;
}

export interface HabitScenarioResult {
  isHypothetical: true;
  expectedCompletionsPerMonth: number;
  plannedConsistencyPct: number;
  isTargetFeasible: boolean;
  assumptions: string[];
}

export interface FinanceScenarioParams {
  monthlyIncomePaise: number;
  baselineMonthlyExpensePaise: number;
  monthlyBudgetPaise: number;
  spendingAdjustmentPct: number; // e.g. -15 means 15% spending reduction
  plannedExtraExpensePaise: number;
  savingsTargetPaise: number;
}

export interface FinanceScenarioResult {
  isHypothetical: true;
  projectedExpensePaise: number;
  projectedBalancePaise: number;
  budgetUtilizationPct: number | null;
  meetsSavingsTarget: boolean;
  shortfallPaise: number;
  assumptions: string[];
}

export interface SavedScenarioDefinition {
  id: string;
  ownerUid: string;
  name: string;
  category: ScenarioCategory;
  params: Record<string, string | number | boolean | null>;
  createdAt: string;
  updatedAt: string;
}

const SCENARIO_STORAGE_PREFIX = 'ff_what_if_scenarios_v1_';

export function simulateStudyPlanScenario(params: StudyScenarioParams): StudyScenarioResult {
  const topics = Math.max(0, Math.round(params.remainingTopicsCount));
  const revisions = Math.max(0, Math.round(params.pendingRevisionsCount));
  const dailyMins = Math.max(0, Math.round(params.dailyStudyMinutes));
  const daysPerWeek = Math.max(0, Math.min(7, Math.round(params.studyDaysPerWeek)));
  const weeklyCapacityMinutes = dailyMins * daysPerWeek;

  if (params.estimatedMinutesPerTopic === null || params.estimatedMinutesPerTopic <= 0) {
    return {
      isHypothetical: true,
      totalWorkloadMinutes: null,
      weeklyCapacityMinutes,
      estimatedDaysNeeded: null,
      estimatedCompletionDate: null,
      isAchievableBeforeExam: null,
      confidenceLabel: 'requires_user_input',
      assumptions: [
        'Incomplete information: estimated minutes per topic is required (never fabricated).',
        `${topics} remaining topic(s) and ${revisions} pending revision(s) in baseline.`,
      ],
    };
  }

  const minsPerTopic = Math.round(params.estimatedMinutesPerTopic);
  const revisionMinutes = revisions * 20;
  const totalWorkloadMinutes = topics * minsPerTopic + revisionMinutes;

  if (weeklyCapacityMinutes <= 0) {
    return {
      isHypothetical: true,
      totalWorkloadMinutes,
      weeklyCapacityMinutes: 0,
      estimatedDaysNeeded: null,
      estimatedCompletionDate: null,
      isAchievableBeforeExam: params.examDate ? false : null,
      confidenceLabel: 'requires_user_input',
      assumptions: [
        'Daily study minutes and study days/week must be greater than 0.',
      ],
    };
  }

  const effectiveDailyAverage = weeklyCapacityMinutes / 7;
  const estimatedDaysNeeded = Math.ceil(totalWorkloadMinutes / effectiveDailyAverage);
  const estimatedCompletionDate = addDays(params.todayStr, estimatedDaysNeeded);
  const isAchievableBeforeExam = params.examDate
    ? estimatedCompletionDate <= params.examDate
    : null;

  return {
    isHypothetical: true,
    totalWorkloadMinutes,
    weeklyCapacityMinutes,
    estimatedDaysNeeded,
    estimatedCompletionDate,
    isAchievableBeforeExam,
    confidenceLabel: 'based_on_estimated_durations',
    assumptions: [
      'Hypothetical result — does not modify Study OS or Calendar.',
      `Based on ${topics} topic(s) × ${minsPerTopic}m + ${revisions} revision(s) × 20m.`,
      `Assumes ${dailyMins}m/day across ${daysPerWeek} study day(s)/week.`,
    ],
  };
}

export function simulateScheduleScenario(params: ScheduleScenarioParams): ScheduleScenarioResult {
  const awake = Math.max(240, Math.min(1200, Math.round(params.totalAwakeMinutesPerDay ?? 960))); // 16h default
  const busy = Math.max(0, Math.round(params.baselineBusyMinutesPerDay)) + Math.max(0, Math.round(params.extraBusyMinutesPerDay));
  const rest = Math.max(0, Math.round(params.restMinutesPerDay));
  const targetWork = Math.max(0, Math.round(params.targetWorkMinutesPerDay));
  const sessionLen = Math.max(10, Math.min(180, Math.round(params.focusSessionMinutes || 25)));

  const available = Math.max(0, awake - busy - rest);
  const overloaded = targetWork > available;
  const overloadMinutes = Math.max(0, targetWork - available);
  const feasibleFocusSessionsPerDay = Math.floor(Math.min(available, targetWork) / sessionLen);

  return {
    isHypothetical: true,
    totalAwakeMinutes: awake,
    availableMinutesAfterBusyAndRest: available,
    overloaded,
    overloadMinutes,
    feasibleFocusSessionsPerDay,
    assumptions: [
      'Hypothetical schedule check — real Calendar events & Time Blocks are untouched.',
      `Assumes ${awake}m awake window minus ${busy}m busy & ${rest}m rest.`,
    ],
  };
}

export function simulateHabitScenario(params: HabitScenarioParams): HabitScenarioResult {
  const targetDays = Math.max(0, Math.min(7, Math.round(params.targetDaysPerWeek)));
  const restDays = Math.max(0, Math.min(7, Math.round(params.plannedRestDaysPerWeek)));
  const missedPerMonth = Math.max(0, Math.min(30, Math.round(params.simulatedMissedDaysPerMonth)));

  const isTargetFeasible = targetDays + restDays <= 7;
  const plannedPerMonth = Math.round((targetDays / 7) * 30);
  const expectedCompletionsPerMonth = Math.max(0, plannedPerMonth - missedPerMonth);
  const plannedConsistencyPct =
    plannedPerMonth > 0 ? Math.round((expectedCompletionsPerMonth / plannedPerMonth) * 100) : 0;

  return {
    isHypothetical: true,
    expectedCompletionsPerMonth,
    plannedConsistencyPct,
    isTargetFeasible,
    assumptions: [
      'Hypothetical consistency model — does not predict or alter actual habit streaks.',
      `30-day window with ${targetDays} target day(s)/week and ${restDays} rest day(s)/week.`,
    ],
  };
}

export function simulateFinanceScenario(params: FinanceScenarioParams): FinanceScenarioResult {
  const income = Math.max(0, Math.round(params.monthlyIncomePaise));
  const baseExpense = Math.max(0, Math.round(params.baselineMonthlyExpensePaise));
  const budget = Math.max(0, Math.round(params.monthlyBudgetPaise));
  const adjFactor = 1 + params.spendingAdjustmentPct / 100;
  const extra = Math.max(0, Math.round(params.plannedExtraExpensePaise));
  const savingsTarget = Math.max(0, Math.round(params.savingsTargetPaise));

  const projectedExpensePaise = Math.max(0, Math.round(baseExpense * adjFactor) + extra);
  const projectedBalancePaise = income - projectedExpensePaise;
  const budgetUtilizationPct =
    budget > 0 ? Math.round((projectedExpensePaise / budget) * 100) : null;
  const meetsSavingsTarget = projectedBalancePaise >= savingsTarget;
  const shortfallPaise = Math.max(0, savingsTarget - projectedBalancePaise);

  return {
    isHypothetical: true,
    projectedExpensePaise,
    projectedBalancePaise,
    budgetUtilizationPct,
    meetsSavingsTarget,
    shortfallPaise,
    assumptions: [
      'Hypothetical projection — no real transactions, bills, or budgets are modified.',
      `Applies ${params.spendingAdjustmentPct}% adjustment to baseline spending plus extra planned expenses.`,
    ],
  };
}

export function loadSavedScenarios(uid?: string | null): SavedScenarioDefinition[] {
  const safeUid = (uid || '').trim() || 'usr_guest';
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(`${SCENARIO_STORAGE_PREFIX}${safeUid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedScenarioDefinition[];
    return Array.isArray(parsed) ? parsed.filter((s) => s.ownerUid === safeUid) : [];
  } catch {
    return [];
  }
}

export function saveScenarioDefinition(
  uid: string | null | undefined,
  scenario: Omit<SavedScenarioDefinition, 'ownerUid' | 'createdAt' | 'updatedAt'> & {
    createdAt?: string;
  }
): SavedScenarioDefinition[] {
  const safeUid = (uid || '').trim() || 'usr_guest';
  const now = new Date().toISOString();
  const existing = loadSavedScenarios(safeUid);
  const record: SavedScenarioDefinition = {
    ...scenario,
    ownerUid: safeUid,
    createdAt: scenario.createdAt || now,
    updatedAt: now,
  };
  const next = [record, ...existing.filter((s) => s.id !== record.id)].slice(0, 25);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(`${SCENARIO_STORAGE_PREFIX}${safeUid}`, JSON.stringify(next));
    } catch {
      // ignore quota errors
    }
  }
  return next;
}
