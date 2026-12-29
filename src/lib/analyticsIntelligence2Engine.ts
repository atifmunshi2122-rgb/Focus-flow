import type {
  ExpenseTransaction,
  FocusSession,
  Habit,
  IncomeTransaction,
  Task,
} from '../types/index.ts';
import type { StudyExam, StudyRevision, StudyTopic } from '../types/study.ts';
import { DEFAULT_TIMEZONE, addDays, formatDateInTimezone } from './dateTime.ts';

// ---------------------------------------------------------------------------
// 1. Shared Metric Explanation Registry
// ---------------------------------------------------------------------------

export type MetricId =
  | 'focus_time'
  | 'task_completion_rate'
  | 'study_readiness'
  | 'habit_adherence'
  | 'budget_utilization'
  | 'savings_progress'
  | 'cross_domain_correlation';

export interface MetricDefinition {
  id: MetricId;
  name: string;
  plainDefinition: string;
  formula: string;
  dataSource: string;
  inclusionRules: string;
  exclusionRules: string;
  limitations: string;
  valueNature: 'actual' | 'estimated' | 'projected';
}

export const METRIC_DEFINITIONS: Record<MetricId, MetricDefinition> = {
  focus_time: {
    id: 'focus_time',
    name: 'Verified Focus Time',
    plainDefinition: 'Total minutes spent in completed Pomodoro/focus work sessions.',
    formula: 'SUM(session.durationMinutes) for verified completed work sessions',
    dataSource: 'FocusSession records',
    inclusionRules: 'mode === "work", completed === true, durationMinutes > 0',
    exclusionRules: 'Break sessions, incomplete/interrupted sessions, and invalid durations',
    limitations: 'Reflects recorded timer sessions only; unlogged offline study is not included.',
    valueNature: 'actual',
  },
  task_completion_rate: {
    id: 'task_completion_rate',
    name: 'Task Completion Rate',
    plainDefinition: 'Percentage of eligible period tasks that were completed.',
    formula: 'completedInPeriod / (completedInPeriod + pendingDueInPeriod) * 100',
    dataSource: 'Task OS records',
    inclusionRules: 'Completed tasks filtered by completedAt; pending tasks with dueDate in period',
    exclusionRules: 'Soft-deleted tasks (deletedAt !== null) and unscheduled backlog tasks',
    limitations: 'Tasks completed without a recorded completedAt fall back to updatedAt.',
    valueNature: 'actual',
  },
  study_readiness: {
    id: 'study_readiness',
    name: 'Study Syllabus Progress',
    plainDefinition: 'Share of active syllabus topics with both Theory and Practice completed.',
    formula: 'COUNT(topic.theory && topic.practice) / COUNT(activeTopics) * 100',
    dataSource: 'Study OS topics',
    inclusionRules: 'All non-deleted syllabus topics with equal weight',
    exclusionRules: 'Soft-deleted topics; partial flags (theory-only) do not count as complete',
    limitations: 'Equal topic weight does not account for varying chapter difficulty.',
    valueNature: 'actual',
  },
  habit_adherence: {
    id: 'habit_adherence',
    name: 'Habit Consistency',
    plainDefinition: 'Percentage of scheduled habit opportunities completed in the selected period.',
    formula: 'completedScheduledSlots / eligibleScheduledSlots * 100',
    dataSource: 'Habit OS records & schedule',
    inclusionRules: 'Active non-archived habits on days matching their frequency/customDays',
    exclusionRules: 'Archived habits, deleted habits, and non-scheduled rest days',
    limitations: 'Evaluates calendar dates in the user’s configured timezone.',
    valueNature: 'actual',
  },
  budget_utilization: {
    id: 'budget_utilization',
    name: 'Monthly Budget Utilization',
    plainDefinition: 'Percentage of the configured monthly budget spent during the current month.',
    formula: 'monthExpensePaise / monthlyBudgetPaise * 100',
    dataSource: 'ExpenseTransaction ledger & UserSettings.monthlyBudgetPaise',
    inclusionRules: 'Non-deleted expenses dated within the current calendar month',
    exclusionRules: 'Deleted transactions, budget envelope allocations, and savings transfers',
    limitations: 'Requires an explicit monthly budget > 0; otherwise shown as not configured.',
    valueNature: 'actual',
  },
  savings_progress: {
    id: 'savings_progress',
    name: 'Savings Goal Reserves',
    plainDefinition: 'Total saved amounts recorded across active Savings Goals.',
    formula: 'SUM(goal.savedPaise) across active SavingsGoal records',
    dataSource: 'SavingsGoal records',
    inclusionRules: 'Non-deleted savings goals',
    exclusionRules: 'Does not represent verified external bank account balances',
    limitations: 'Tracks goal allocations inside FocusFlow rather than live bank balances.',
    valueNature: 'actual',
  },
  cross_domain_correlation: {
    id: 'cross_domain_correlation',
    name: 'Cross-Domain Correlation',
    plainDefinition: 'Statistical co-movement observed between two FocusFlow domains.',
    formula: 'Pearson r across paired daily observations in the selected window',
    dataSource: 'FocusSession, Habit, Task, and ExpenseTransaction records',
    inclusionRules: 'Days with paired observations in the selected range',
    exclusionRules: 'Pairs with insufficient sample size (< 3 days)',
    limitations: 'Correlation never implies causation.',
    valueNature: 'actual',
  },
};

// ---------------------------------------------------------------------------
// 2. Data Quality & Coverage Center
// ---------------------------------------------------------------------------

export type DataCoverageClassification =
  | 'complete'
  | 'partial'
  | 'insufficient_history'
  | 'source_unavailable';

export interface DomainCoverageReport {
  domain: 'focus' | 'study' | 'habits' | 'finance' | 'productivity';
  label: string;
  status: DataCoverageClassification;
  validRecords: number;
  inspectedRecords: number;
  missingOrInvalidFields: number;
  scopeNote: string;
}

export function computeDomainDataCoverage(input: {
  sessions: readonly FocusSession[];
  tasks: readonly Task[];
  habits: readonly Habit[];
  incomes: readonly IncomeTransaction[];
  expenses: readonly ExpenseTransaction[];
  studyTopics: readonly StudyTopic[];
  studyRevisions: readonly StudyRevision[];
  studyExams: readonly StudyExam[];
  financeUnavailable?: boolean;
  monthlyBudgetConfigured?: boolean;
}): DomainCoverageReport[] {
  // Focus
  const validSessions = input.sessions.filter(
    (s) => s.mode === 'work' && s.completed && Number.isFinite(s.durationMinutes) && s.durationMinutes > 0
  );
  const invalidSessions = input.sessions.filter(
    (s) => s.mode === 'work' && s.completed && (!Number.isFinite(s.durationMinutes) || s.durationMinutes <= 0)
  ).length;
  const focusDays = new Set(validSessions.map((s) => (s.startedAt || '').slice(0, 10))).size;

  // Study
  const activeTopics = input.studyTopics.filter((t) => !t.deletedAt);
  const topicsWithProgress = activeTopics.filter((t) => Boolean(t.theory || t.practice || t.pyq)).length;

  // Habits
  const activeHabits = input.habits.filter((h) => !h.deletedAt && !h.archived);

  // Productivity
  const activeTasks = input.tasks.filter((t) => !t.deletedAt);
  const completedWithoutTs = activeTasks.filter(
    (t) => t.status === 'completed' && !t.completedAt
  ).length;

  // Finance
  const txCount =
    input.incomes.filter((i) => !i.deletedAt).length +
    input.expenses.filter((e) => !e.deletedAt).length;

  return [
    {
      domain: 'focus',
      label: 'Focus & Time',
      status: focusDays >= 7 ? 'complete' : validSessions.length > 0 ? 'partial' : 'insufficient_history',
      validRecords: validSessions.length,
      inspectedRecords: input.sessions.length,
      missingOrInvalidFields: invalidSessions,
      scopeNote: `${focusDays} distinct day(s) with verified work sessions.`,
    },
    {
      domain: 'study',
      label: 'Study OS',
      status:
        activeTopics.length === 0
          ? 'insufficient_history'
          : topicsWithProgress === activeTopics.length
          ? 'complete'
          : 'partial',
      validRecords: topicsWithProgress,
      inspectedRecords: activeTopics.length,
      missingOrInvalidFields: Math.max(0, activeTopics.length - topicsWithProgress),
      scopeNote: `${input.studyRevisions.length} revision record(s), ${input.studyExams.length} exam(s).`,
    },
    {
      domain: 'habits',
      label: 'Habits & Streaks',
      status: activeHabits.length > 0 ? 'complete' : 'insufficient_history',
      validRecords: activeHabits.length,
      inspectedRecords: input.habits.filter((h) => !h.deletedAt).length,
      missingOrInvalidFields: 0,
      scopeNote: `${activeHabits.length} active habit(s) evaluated.`,
    },
    {
      domain: 'productivity',
      label: 'Tasks & Productivity',
      status:
        activeTasks.length === 0
          ? 'insufficient_history'
          : completedWithoutTs > 0
          ? 'partial'
          : 'complete',
      validRecords: activeTasks.length - completedWithoutTs,
      inspectedRecords: activeTasks.length,
      missingOrInvalidFields: completedWithoutTs,
      scopeNote:
        completedWithoutTs > 0
          ? `${completedWithoutTs} completed task(s) missing completedAt timestamp.`
          : 'All inspected tasks have valid timestamps.',
    },
    {
      domain: 'finance',
      label: 'Finance OS',
      status: input.financeUnavailable
        ? 'source_unavailable'
        : txCount === 0
        ? 'insufficient_history'
        : input.monthlyBudgetConfigured
        ? 'complete'
        : 'partial',
      validRecords: input.financeUnavailable ? 0 : txCount,
      inspectedRecords: input.financeUnavailable ? 0 : txCount,
      missingOrInvalidFields: input.monthlyBudgetConfigured ? 0 : 1,
      scopeNote: input.financeUnavailable
        ? 'Finance summary request failed — never substituted with zeros.'
        : input.monthlyBudgetConfigured
        ? `${txCount} transaction(s) with monthly budget configured.`
        : `${txCount} transaction(s); monthly budget not configured.`,
    },
  ];
}

// ---------------------------------------------------------------------------
// 3. Personal Performance Baselines
// ---------------------------------------------------------------------------

export interface PersonalBaselineMetric {
  id: string;
  label: string;
  unit: string;
  currentWeekValue: number;
  rollingWeeklyAverage: number | null;
  bestWeekValue: number | null;
  bestWeekRange: string | null;
  weeksObserved: number;
  deltaFromAverage: number | null;
}

function getMondayKey(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay();
  dt.setUTCDate(dt.getUTCDate() + (dow === 0 ? -6 : 1 - dow));
  return dt.toISOString().slice(0, 10);
}

function toLocalYmd(isoOrYmd: string | null | undefined, tz: string): string {
  if (!isoOrYmd) return '';
  if (isoOrYmd.length === 10) return isoOrYmd;
  try {
    return formatDateInTimezone(new Date(isoOrYmd), tz);
  } catch {
    return isoOrYmd.slice(0, 10);
  }
}

function summarizeWeeklyBuckets(
  buckets: Map<string, number>,
  currentMonday: string
): Omit<PersonalBaselineMetric, 'id' | 'label' | 'unit'> {
  const currentWeekValue = buckets.get(currentMonday) || 0;
  const historical = Array.from(buckets.entries()).filter(([wk]) => wk !== currentMonday);
  const allEntries = Array.from(buckets.entries());
  const weeksObserved = allEntries.length;

  const rollingWeeklyAverage =
    historical.length > 0
      ? Math.round(historical.reduce((s, [, v]) => s + v, 0) / historical.length)
      : null;

  let bestWeekValue: number | null = null;
  let bestWeekRange: string | null = null;
  for (const [wk, val] of allEntries) {
    if (bestWeekValue === null || val > bestWeekValue) {
      bestWeekValue = val;
      bestWeekRange = `${wk} → ${addDays(wk, 6)}`;
    }
  }

  return {
    currentWeekValue,
    rollingWeeklyAverage,
    bestWeekValue,
    bestWeekRange,
    weeksObserved,
    deltaFromAverage:
      rollingWeeklyAverage !== null ? currentWeekValue - rollingWeeklyAverage : null,
  };
}

export function computePersonalBaselines(input: {
  todayStr: string;
  timezone?: string;
  sessions: readonly FocusSession[];
  tasks: readonly Task[];
  habits: readonly Habit[];
}): PersonalBaselineMetric[] {
  const tz = input.timezone || DEFAULT_TIMEZONE;
  const currentMonday = getMondayKey(input.todayStr);

  // Focus weekly buckets
  const focusWeeks = new Map<string, number>();
  for (const s of input.sessions) {
    if (s.mode !== 'work' || !s.completed || !s.durationMinutes || s.durationMinutes <= 0) continue;
    const ymd = toLocalYmd(s.startedAt, tz);
    if (!ymd) continue;
    const wk = getMondayKey(ymd);
    focusWeeks.set(wk, (focusWeeks.get(wk) || 0) + s.durationMinutes);
  }

  // Task completions weekly buckets
  const taskWeeks = new Map<string, number>();
  for (const t of input.tasks) {
    if (t.deletedAt || t.status !== 'completed') continue;
    const ymd = toLocalYmd(t.completedAt || t.updatedAt, tz);
    if (!ymd) continue;
    const wk = getMondayKey(ymd);
    taskWeeks.set(wk, (taskWeeks.get(wk) || 0) + 1);
  }

  // Habit completions weekly buckets
  const habitWeeks = new Map<string, number>();
  for (const h of input.habits) {
    if (h.deletedAt || h.archived) continue;
    for (const d of h.completedDates || []) {
      const wk = getMondayKey(d);
      habitWeeks.set(wk, (habitWeeks.get(wk) || 0) + 1);
    }
  }

  return [
    {
      id: 'baseline_focus',
      label: 'Weekly Focus Time',
      unit: 'min',
      ...summarizeWeeklyBuckets(focusWeeks, currentMonday),
    },
    {
      id: 'baseline_tasks',
      label: 'Weekly Tasks Completed',
      unit: 'tasks',
      ...summarizeWeeklyBuckets(taskWeeks, currentMonday),
    },
    {
      id: 'baseline_habits',
      label: 'Weekly Habit Check-Ins',
      unit: 'check-ins',
      ...summarizeWeeklyBuckets(habitWeeks, currentMonday),
    },
  ];
}

// ---------------------------------------------------------------------------
// 4. Timeline Annotations (UID-scoped, private, non-mutating)
// ---------------------------------------------------------------------------

export type AnnotationCategory =
  | 'Academic'
  | 'Career'
  | 'Personal'
  | 'Health & Wellness'
  | 'Finance'
  | 'Project'
  | 'Achievement'
  | 'Rest & Vacation'
  | 'Custom';

export interface TimelineAnnotation {
  id: string;
  ownerUid: string;
  title: string;
  startDate: string; // YYYY-MM-DD
  endDate?: string; // optional YYYY-MM-DD
  category: AnnotationCategory;
  description?: string;
  createdAt: string;
  updatedAt: string;
}

const ANNOTATIONS_STORAGE_PREFIX = 'ff_analytics_annotations_v1_';

export function loadTimelineAnnotations(uid?: string | null): TimelineAnnotation[] {
  const safeUid = (uid || '').trim() || 'usr_guest';
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(`${ANNOTATIONS_STORAGE_PREFIX}${safeUid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as TimelineAnnotation[];
    return Array.isArray(parsed) ? parsed.filter((a) => a.ownerUid === safeUid) : [];
  } catch {
    return [];
  }
}

export function saveTimelineAnnotation(
  uid: string | null | undefined,
  input: Omit<TimelineAnnotation, 'ownerUid' | 'createdAt' | 'updatedAt'> & { createdAt?: string }
): TimelineAnnotation[] {
  const safeUid = (uid || '').trim() || 'usr_guest';
  const now = new Date().toISOString();
  const existing = loadTimelineAnnotations(safeUid);
  const record: TimelineAnnotation = {
    ...input,
    ownerUid: safeUid,
    createdAt: input.createdAt || now,
    updatedAt: now,
  };
  const next = [record, ...existing.filter((a) => a.id !== record.id)].sort((a, b) =>
    b.startDate.localeCompare(a.startDate)
  );
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(`${ANNOTATIONS_STORAGE_PREFIX}${safeUid}`, JSON.stringify(next));
    } catch {}
  }
  return next;
}

export function deleteTimelineAnnotation(
  uid: string | null | undefined,
  annotationId: string
): TimelineAnnotation[] {
  const safeUid = (uid || '').trim() || 'usr_guest';
  const next = loadTimelineAnnotations(safeUid).filter((a) => a.id !== annotationId);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(`${ANNOTATIONS_STORAGE_PREFIX}${safeUid}`, JSON.stringify(next));
    } catch {}
  }
  return next;
}

// ---------------------------------------------------------------------------
// 5. Personal Report Builder
// ---------------------------------------------------------------------------

export type ReportTemplateId =
  | 'monthly_life'
  | 'study_performance'
  | 'semester_progress'
  | 'focus_productivity'
  | 'habit_consistency'
  | 'financial_summary'
  | 'custom';

export type ReportDomainKey = 'study' | 'focus' | 'habits' | 'productivity' | 'finance';

export interface ReportBuilderConfig {
  templateId: ReportTemplateId;
  title: string;
  domains: ReportDomainKey[];
  includeBaseline: boolean;
  includeAnnotations: boolean;
  includeCoverageStatement: boolean;
}

export const REPORT_TEMPLATES: Record<ReportTemplateId, Omit<ReportBuilderConfig, 'templateId'>> = {
  monthly_life: {
    title: 'Monthly Life Report',
    domains: ['study', 'focus', 'habits', 'productivity', 'finance'],
    includeBaseline: true,
    includeAnnotations: true,
    includeCoverageStatement: true,
  },
  study_performance: {
    title: 'Study Performance Report',
    domains: ['study', 'focus'],
    includeBaseline: true,
    includeAnnotations: true,
    includeCoverageStatement: true,
  },
  semester_progress: {
    title: 'Semester Progress Report',
    domains: ['study', 'productivity'],
    includeBaseline: true,
    includeAnnotations: true,
    includeCoverageStatement: true,
  },
  focus_productivity: {
    title: 'Focus & Productivity Report',
    domains: ['focus', 'productivity'],
    includeBaseline: true,
    includeAnnotations: false,
    includeCoverageStatement: true,
  },
  habit_consistency: {
    title: 'Habit Consistency Report',
    domains: ['habits'],
    includeBaseline: true,
    includeAnnotations: false,
    includeCoverageStatement: true,
  },
  financial_summary: {
    title: 'Financial Summary Report',
    domains: ['finance'],
    includeBaseline: false,
    includeAnnotations: false,
    includeCoverageStatement: true,
  },
  custom: {
    title: 'Custom FocusFlow Report',
    domains: ['focus', 'productivity', 'finance'],
    includeBaseline: true,
    includeAnnotations: true,
    includeCoverageStatement: true,
  },
};

export interface CustomReportPreview {
  title: string;
  periodLabel: string;
  includedDomains: ReportDomainKey[];
  excludedDomains: Array<{ domain: ReportDomainKey; reason: string }>;
  annotationsCount: number;
}

export function buildCustomReportPreview(
  config: ReportBuilderConfig,
  periodLabel: string,
  coverage: readonly DomainCoverageReport[],
  annotationsCount: number
): CustomReportPreview {
  const includedDomains: ReportDomainKey[] = [];
  const excludedDomains: Array<{ domain: ReportDomainKey; reason: string }> = [];

  for (const dom of config.domains) {
    const cov = coverage.find((c) => c.domain === dom);
    if (cov && cov.status === 'source_unavailable') {
      excludedDomains.push({
        domain: dom,
        reason: 'Source unavailable (request failed — omitted rather than fabricated as zero).',
      });
    } else {
      includedDomains.push(dom);
    }
  }

  return {
    title: config.title,
    periodLabel,
    includedDomains,
    excludedDomains,
    annotationsCount: config.includeAnnotations ? annotationsCount : 0,
  };
}
