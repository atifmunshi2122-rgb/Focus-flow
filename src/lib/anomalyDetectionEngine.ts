import {
  computeDomainDataCoverage,
  type DomainCoverageReport,
} from './analyticsIntelligence2Engine.ts';
import type {
  ExpenseTransaction,
  FocusSession,
  Habit,
  IncomeTransaction,
  Task,
} from '../types/index.ts';
import type {
  StudyExam,
  StudyRevision,
  StudyTopic,
} from '../types/study.ts';

export type AnomalyDomain =
  | 'focus'
  | 'study'
  | 'habits'
  | 'finance'
  | 'productivity';

export type AnomalySeverity = 'info' | 'notable' | 'high';

export type DetectionType =
  | 'point_anomaly'
  | 'sustained_shift'
  | 'streak_or_missed_pattern';

export type EvidenceQuality =
  | 'Limited evidence'
  | 'Moderate evidence'
  | 'Strong historical support';

export type AnomalyLifecycleState =
  | 'Detected'
  | 'Viewed'
  | 'Reviewed'
  | 'Action Taken'
  | 'Dismissed'
  | 'Monitoring'
  | 'Resolved';

export type FollowUpOutcome =
  | 'improving'
  | 'stable'
  | 'needs_attention'
  | 'resolved'
  | 'insufficient_followup';

export interface AnomalyRecommendedAction {
  label: string;
  targetTab: string;
  actionType:
    | 'review_module'
    | 'adjust_goal'
    | 'review_schedule'
    | 'inspect_trend';
}

export interface DetectedAnomaly {
  id: string;
  uid: string;
  domain: AnomalyDomain;
  metricId: string;
  metricLabel: string;
  detectionType: DetectionType;
  direction: 'up' | 'down';
  severity: AnomalySeverity;
  periodKey: string;
  periodLabel: string;
  currentValue: number;
  baselineValue: number;
  unit: string;
  relativeChangePct: number | null;
  robustZScore: number | null;
  observationCount: number;
  baselineWindowLabel: string;
  evidenceQuality: EvidenceQuality;
  coverageStatus: DomainCoverageReport['status'];
  title: string;
  explanation: string;
  safeguardNote: string;
  recommendedAction: AnomalyRecommendedAction;
  consecutivePeriods?: number;
}

export interface InsufficientDomainNotice {
  domain: AnomalyDomain;
  domainLabel: string;
  observationCount: number;
  requiredObservations: number;
  coverageStatus: DomainCoverageReport['status'];
  reason: string;
}

export interface AnomalyDetectionReport {
  generatedAt: string;
  anomalies: DetectedAnomaly[];
  insufficientDomains: InsufficientDomainNotice[];
  coverage: DomainCoverageReport[];
}

export interface AnomalyLifecycleRecord {
  id: string;
  uid: string;
  state: AnomalyLifecycleState;
  firstDetectedAt: string;
  lastSeenAt: string;
  viewedAt?: string;
  reviewedAt?: string;
  actionTakenAt?: string;
  dismissedAt?: string;
  snoozedUntil?: string;
  resolvedAt?: string;
  note?: string;
  baselineSnapshot: number;
  currentSnapshot: number;
  followUpOutcome?: FollowUpOutcome;
}

export interface AnomalyWithLifecycle extends DetectedAnomaly {
  lifecycle: AnomalyLifecycleRecord;
}

export interface AnomalyDetectionInput {
  uid: string;
  now?: Date;
  sessions: FocusSession[];
  tasks: Task[];
  habits: Habit[];
  incomes: IncomeTransaction[];
  expenses: ExpenseTransaction[];
  studyTopics: StudyTopic[];
  studyRevisions: StudyRevision[];
  studyExams: StudyExam[];
  financeUnavailable?: boolean;
  monthlyBudgetConfigured?: boolean;
}

const MIN_DAILY_OBSERVATIONS = 14;
const MIN_WEEKLY_OBSERVATIONS = 4;
const LIFECYCLE_STORAGE_PREFIX = 'focusflow_anomaly_lifecycle_v1';
const NEUTRAL_SAFEGUARD_NOTE =
  'Computed strictly from your verified FocusFlow records. Statistical variance does not imply causation or any personal/medical diagnosis.';

const DOMAIN_LABELS: Record<AnomalyDomain, string> = {
  focus: 'Focus',
  study: 'Study',
  habits: 'Habits',
  finance: 'Finance',
  productivity: 'Productivity',
};

function toLocalDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseDateKey(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    return trimmed.slice(0, 10);
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return toLocalDateKey(parsed);
}

function shiftDateKey(baseDate: Date, deltaDays: number): string {
  const d = new Date(
    baseDate.getFullYear(),
    baseDate.getMonth(),
    baseDate.getDate() + deltaDays
  );
  return toLocalDateKey(d);
}

function roundTo(value: number, decimals = 1): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function computeMedian(values: number[]): number | null {
  const clean = values
    .filter((v) => Number.isFinite(v))
    .slice()
    .sort((a, b) => a - b);
  if (clean.length === 0) return null;
  const mid = Math.floor(clean.length / 2);
  if (clean.length % 2 === 0) {
    return (clean[mid - 1] + clean[mid]) / 2;
  }
  return clean[mid];
}

export function computeMedianAndMad(
  values: number[]
): { median: number; mad: number; count: number } | null {
  const clean = values.filter((v) => Number.isFinite(v));
  if (clean.length === 0) return null;
  const median = computeMedian(clean);
  if (median === null) return null;
  const absDeviations = clean.map((v) => Math.abs(v - median));
  const mad = computeMedian(absDeviations) ?? 0;
  return { median, mad, count: clean.length };
}

export function computeRobustZScore(
  value: number,
  baselineValues: number[]
): {
  zScore: number | null;
  median: number;
  mad: number;
  reason?: 'insufficient_samples' | 'zero_mad';
} | null {
  if (!Number.isFinite(value)) return null;
  const stats = computeMedianAndMad(baselineValues);
  if (!stats) return null;
  if (stats.count < 3) {
    return {
      zScore: null,
      median: stats.median,
      mad: stats.mad,
      reason: 'insufficient_samples',
    };
  }
  if (stats.mad === 0) {
    return {
      zScore: null,
      median: stats.median,
      mad: 0,
      reason: 'zero_mad',
    };
  }
  const zScore = (0.6745 * (value - stats.median)) / stats.mad;
  return {
    zScore: roundTo(zScore, 2),
    median: stats.median,
    mad: stats.mad,
  };
}

export function computeRelativeChangePct(
  current: number,
  baseline: number
): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(baseline) || baseline === 0) {
    return null;
  }
  return roundTo(((current - baseline) / Math.abs(baseline)) * 100, 1);
}

export function classifyEvidenceQuality(
  observationCount: number,
  coverageStatus: DomainCoverageReport['status']
): EvidenceQuality {
  if (coverageStatus === 'complete' && observationCount >= 28) {
    return 'Strong historical support';
  }
  if (observationCount >= 14 || coverageStatus === 'complete') {
    return 'Moderate evidence';
  }
  return 'Limited evidence';
}

export function buildStableAnomalyId(
  uid: string,
  domain: AnomalyDomain,
  metricId: string,
  detectionType: DetectionType,
  periodKey: string
): string {
  const safeUid = (uid || 'guest').trim() || 'guest';
  return `${safeUid}|${domain}|${metricId}|${detectionType}|${periodKey}`;
}

function deriveSeverity(
  absZ: number | null,
  absRelPct: number | null,
  consecutivePeriods = 0
): AnomalySeverity {
  if (
    (absZ !== null && absZ >= 3.5) ||
    (absRelPct !== null && absRelPct >= 60) ||
    consecutivePeriods >= 3
  ) {
    return 'high';
  }
  if (
    (absZ !== null && absZ >= 2.2) ||
    (absRelPct !== null && absRelPct >= 30) ||
    consecutivePeriods >= 2
  ) {
    return 'notable';
  }
  return 'info';
}

function buildRecentDayKeys(now: Date, totalDays: number): string[] {
  const keys: string[] = [];
  for (let i = totalDays - 1; i >= 0; i -= 1) {
    keys.push(shiftDateKey(now, -i));
  }
  return keys;
}

function groupIntoWeeklyTotals(
  dayKeys: string[],
  dailyMap: Map<string, number>,
  mode: 'sum' | 'average' = 'sum'
): number[] {
  const weeks: number[] = [];
  for (let i = 0; i + 7 <= dayKeys.length; i += 7) {
    const slice = dayKeys.slice(i, i + 7);
    const total = slice.reduce((acc, key) => acc + (dailyMap.get(key) ?? 0), 0);
    weeks.push(mode === 'average' ? total / 7 : total);
  }
  return weeks;
}

function detectSustainedShift(weeklySeries: number[]): {
  direction: 'up' | 'down';
  consecutiveWeeks: number;
  baselineMedian: number;
  recentValue: number;
} | null {
  if (weeklySeries.length < 5) return null;
  const baselineWeeks = weeklySeries.slice(0, weeklySeries.length - 3);
  const recentWeeks = weeklySeries.slice(-3);
  const baselineMedian = computeMedian(baselineWeeks);
  if (baselineMedian === null) return null;

  const upThreshold = baselineMedian === 0 ? 1 : baselineMedian * 1.15;
  const downThreshold = baselineMedian * 0.85;

  const allUp = recentWeeks.every((w) => w > upThreshold);
  if (allUp) {
    return {
      direction: 'up',
      consecutiveWeeks: 3,
      baselineMedian: roundTo(baselineMedian, 1),
      recentValue: roundTo(recentWeeks[recentWeeks.length - 1], 1),
    };
  }

  if (baselineMedian > 0) {
    const allDown = recentWeeks.every((w) => w < downThreshold);
    if (allDown) {
      return {
        direction: 'down',
        consecutiveWeeks: 3,
        baselineMedian: roundTo(baselineMedian, 1),
        recentValue: roundTo(recentWeeks[recentWeeks.length - 1], 1),
      };
    }
  }

  return null;
}

function evaluateSeriesAnomaly(params: {
  uid: string;
  domain: AnomalyDomain;
  metricId: string;
  metricLabel: string;
  unit: string;
  dayKeys: string[];
  dailyValues: Map<string, number>;
  activeObservationCount: number;
  coverageStatus: DomainCoverageReport['status'];
  weeklyMode: 'sum' | 'average';
  minRelPct?: number;
  recommendedAction: AnomalyRecommendedAction;
  upTitle: string;
  downTitle: string;
}): DetectedAnomaly | null {
  const {
    uid,
    domain,
    metricId,
    metricLabel,
    unit,
    dayKeys,
    dailyValues,
    activeObservationCount,
    coverageStatus,
    weeklyMode,
    minRelPct = 25,
    recommendedAction,
    upTitle,
    downTitle,
  } = params;

  const weeklySeries = groupIntoWeeklyTotals(dayKeys, dailyValues, weeklyMode);
  if (
    activeObservationCount < MIN_DAILY_OBSERVATIONS &&
    weeklySeries.length < MIN_WEEKLY_OBSERVATIONS
  ) {
    return null;
  }

  const periodKey = `${dayKeys[dayKeys.length - 7]}..${dayKeys[dayKeys.length - 1]}`;
  const evidenceQuality = classifyEvidenceQuality(
    activeObservationCount,
    coverageStatus
  );

  // Check sustained multi-week shift first when 5+ weeks are available
  const sustained = detectSustainedShift(weeklySeries);
  if (sustained) {
    const relPct = computeRelativeChangePct(
      sustained.recentValue,
      sustained.baselineMedian
    );
    const zCheck = computeRobustZScore(
      sustained.recentValue,
      weeklySeries.slice(0, -3)
    );
    const direction = sustained.direction;
    const severity = deriveSeverity(
      zCheck?.zScore !== null && zCheck?.zScore !== undefined
        ? Math.abs(zCheck.zScore)
        : null,
      relPct !== null ? Math.abs(relPct) : null,
      sustained.consecutiveWeeks
    );

    return {
      id: buildStableAnomalyId(
        uid,
        domain,
        metricId,
        'sustained_shift',
        periodKey
      ),
      uid,
      domain,
      metricId,
      metricLabel,
      detectionType: 'sustained_shift',
      direction,
      severity,
      periodKey,
      periodLabel: `Last 3 weeks ending ${dayKeys[dayKeys.length - 1]}`,
      currentValue: roundTo(sustained.recentValue, 1),
      baselineValue: roundTo(sustained.baselineMedian, 1),
      unit,
      relativeChangePct: relPct,
      robustZScore: zCheck?.zScore ?? null,
      observationCount: activeObservationCount,
      baselineWindowLabel: `${weeklySeries.length - 3}-week baseline`,
      evidenceQuality,
      coverageStatus,
      title: direction === 'up' ? upTitle : downTitle,
      explanation: `${metricLabel} has shifted ${
        direction === 'up' ? 'above' : 'below'
      } your ${weeklySeries.length - 3}-week median (${roundTo(
        sustained.baselineMedian,
        1
      )} ${unit}) for ${sustained.consecutiveWeeks} consecutive weeks, reaching ${roundTo(
        sustained.recentValue,
        1
      )} ${unit}.`,
      safeguardNote: NEUTRAL_SAFEGUARD_NOTE,
      recommendedAction,
      consecutivePeriods: sustained.consecutiveWeeks,
    };
  }

  // Otherwise check latest 7-day window against prior baseline weeks
  if (weeklySeries.length < 2) return null;
  const currentWeek = weeklySeries[weeklySeries.length - 1];
  const baselineWeeks = weeklySeries.slice(0, -1);
  const zCheck = computeRobustZScore(currentWeek, baselineWeeks);
  const baselineMedian = zCheck?.median ?? computeMedian(baselineWeeks);
  if (baselineMedian === null) return null;

  const relPct = computeRelativeChangePct(currentWeek, baselineMedian);
  const absRelPct = relPct !== null ? Math.abs(relPct) : null;
  const absZ =
    zCheck?.zScore !== null && zCheck?.zScore !== undefined
      ? Math.abs(zCheck.zScore)
      : null;

  const isZeroBaselineSpike =
    baselineMedian === 0 && currentWeek > 0 && activeObservationCount >= MIN_DAILY_OBSERVATIONS;
  const isSignificant =
    isZeroBaselineSpike ||
    (absZ !== null && absZ >= 2.0 && (absRelPct === null || absRelPct >= minRelPct)) ||
    (zCheck?.reason === 'zero_mad' && absRelPct !== null && absRelPct >= Math.max(35, minRelPct));

  if (!isSignificant) return null;

  const direction: 'up' | 'down' = currentWeek >= baselineMedian ? 'up' : 'down';
  const severity = deriveSeverity(absZ, absRelPct);

  return {
    id: buildStableAnomalyId(
      uid,
      domain,
      metricId,
      'point_anomaly',
      periodKey
    ),
    uid,
    domain,
    metricId,
    metricLabel,
    detectionType: 'point_anomaly',
    direction,
    severity,
    periodKey,
    periodLabel: `7 days (${dayKeys[dayKeys.length - 7]} to ${dayKeys[dayKeys.length - 1]})`,
    currentValue: roundTo(currentWeek, 1),
    baselineValue: roundTo(baselineMedian, 1),
    unit,
    relativeChangePct: relPct,
    robustZScore: zCheck?.zScore ?? null,
    observationCount: activeObservationCount,
    baselineWindowLabel: `${baselineWeeks.length}-week baseline`,
    evidenceQuality,
    coverageStatus,
    title: direction === 'up' ? upTitle : downTitle,
    explanation:
      relPct !== null
        ? `${metricLabel} is ${roundTo(currentWeek, 1)} ${unit} vs your ${baselineWeeks.length}-week median of ${roundTo(baselineMedian, 1)} ${unit} (${relPct > 0 ? '+' : ''}${relPct}%).`
        : `${metricLabel} is ${roundTo(currentWeek, 1)} ${unit} vs a ${baselineWeeks.length}-week median of 0 ${unit}.`,
    safeguardNote: NEUTRAL_SAFEGUARD_NOTE,
    recommendedAction,
  };
}

export function detectPersonalAnomalies(
  input: AnomalyDetectionInput
): AnomalyDetectionReport {
  const now = input.now ?? new Date();
  const uid = (input.uid || 'guest').trim() || 'guest';
  const dayKeys = buildRecentDayKeys(now, 42); // 6 full weeks
  const keySet = new Set(dayKeys);

  const coverage = computeDomainDataCoverage({
    sessions: input.sessions,
    tasks: input.tasks,
    habits: input.habits,
    incomes: input.incomes,
    expenses: input.expenses,
    studyTopics: input.studyTopics,
    studyRevisions: input.studyRevisions,
    studyExams: input.studyExams,
    financeUnavailable: input.financeUnavailable,
    monthlyBudgetConfigured: input.monthlyBudgetConfigured,
  });

  const coverageByDomain = new Map<string, DomainCoverageReport>();
  coverage.forEach((c) => coverageByDomain.set(c.domain, c));

  const anomalies: DetectedAnomaly[] = [];
  const insufficientDomains: InsufficientDomainNotice[] = [];

  const checkUnavailable = (domain: AnomalyDomain): DomainCoverageReport | null => {
    const cov = coverageByDomain.get(domain);
    if (cov && cov.status === 'source_unavailable') {
      insufficientDomains.push({
        domain,
        domainLabel: DOMAIN_LABELS[domain],
        observationCount: 0,
        requiredObservations: MIN_DAILY_OBSERVATIONS,
        coverageStatus: cov.status,
        reason: `${DOMAIN_LABELS[domain]} data source is currently unavailable, so no anomaly was inferred.`,
      });
      return null;
    }
    return cov ?? null;
  };

  // 1. Focus domain
  const focusCov = checkUnavailable('focus');
  if (focusCov) {
    const focusDaily = new Map<string, number>();
    const observedDays = new Set<string>();
    for (const s of input.sessions) {
      if (s.mode !== 'work' || !s.completed || s.durationMinutes <= 0) continue;
      const dayKey = parseDateKey(s.startedAt);
      if (!dayKey || !keySet.has(dayKey)) continue;
      observedDays.add(dayKey);
      focusDaily.set(dayKey, (focusDaily.get(dayKey) ?? 0) + s.durationMinutes);
    }
    if (observedDays.size < MIN_DAILY_OBSERVATIONS) {
      insufficientDomains.push({
        domain: 'focus',
        domainLabel: 'Focus',
        observationCount: observedDays.size,
        requiredObservations: MIN_DAILY_OBSERVATIONS,
        coverageStatus: focusCov.status,
        reason: `Need at least ${MIN_DAILY_OBSERVATIONS} recorded focus days in the 6-week window (currently ${observedDays.size}).`,
      });
    } else {
      const detected = evaluateSeriesAnomaly({
        uid,
        domain: 'focus',
        metricId: 'weekly_focus_minutes',
        metricLabel: 'Weekly focus minutes',
        unit: 'min',
        dayKeys,
        dailyValues: focusDaily,
        activeObservationCount: observedDays.size,
        coverageStatus: focusCov.status,
        weeklyMode: 'sum',
        recommendedAction: {
          label: 'Open Focus Timer',
          targetTab: 'focus',
          actionType: 'review_module',
        },
        upTitle: 'Focus time increased above baseline',
        downTitle: 'Focus time dropped below baseline',
      });
      if (detected) anomalies.push(detected);
    }
  }

  // 2. Study domain
  const studyCov = checkUnavailable('study');
  if (studyCov) {
    const revisionDaily = new Map<string, number>();
    const observedDays = new Set<string>();
    for (const rev of input.studyRevisions) {
      if (rev.deletedAt) continue;
      const dayKey = parseDateKey(rev.nextRevisionAt);
      if (!dayKey || !keySet.has(dayKey)) continue;
      observedDays.add(dayKey);
      if (rev.status === 'overdue' || rev.status === 'due') {
        revisionDaily.set(dayKey, (revisionDaily.get(dayKey) ?? 0) + 1);
      }
    }
    if (observedDays.size < MIN_DAILY_OBSERVATIONS) {
      insufficientDomains.push({
        domain: 'study',
        domainLabel: 'Study',
        observationCount: observedDays.size,
        requiredObservations: MIN_DAILY_OBSERVATIONS,
        coverageStatus: studyCov.status,
        reason: `Need at least ${MIN_DAILY_OBSERVATIONS} days of Study revision scheduling history (currently ${observedDays.size}).`,
      });
    } else {
      const detected = evaluateSeriesAnomaly({
        uid,
        domain: 'study',
        metricId: 'weekly_due_overdue_revisions',
        metricLabel: 'Due & overdue revisions',
        unit: 'revisions',
        dayKeys,
        dailyValues: revisionDaily,
        activeObservationCount: observedDays.size,
        coverageStatus: studyCov.status,
        weeklyMode: 'sum',
        recommendedAction: {
          label: 'Review Study OS',
          targetTab: 'study',
          actionType: 'review_schedule',
        },
        upTitle: 'Revision backlog rose above baseline',
        downTitle: 'Revision backlog decreased below baseline',
      });
      if (detected) anomalies.push(detected);
    }
  }

  // 3. Habits domain
  const habitsCov = checkUnavailable('habits');
  if (habitsCov) {
    const activeHabits = input.habits.filter((h) => !h.deletedAt && !h.archived);
    const habitDaily = new Map<string, number>();
    const observedDays = new Set<string>();
    if (activeHabits.length > 0) {
      for (const h of activeHabits) {
        for (const rawDate of h.completedDates ?? []) {
          const dayKey = parseDateKey(rawDate);
          if (!dayKey || !keySet.has(dayKey)) continue;
          observedDays.add(dayKey);
          habitDaily.set(dayKey, (habitDaily.get(dayKey) ?? 0) + 1);
        }
      }
    }
    const habitRateDaily = new Map<string, number>();
    if (activeHabits.length > 0) {
      for (const dayKey of dayKeys) {
        const count = habitDaily.get(dayKey) ?? 0;
        habitRateDaily.set(
          dayKey,
          roundTo((count / activeHabits.length) * 100, 1)
        );
      }
    }
    if (observedDays.size < MIN_DAILY_OBSERVATIONS || activeHabits.length === 0) {
      insufficientDomains.push({
        domain: 'habits',
        domainLabel: 'Habits',
        observationCount: observedDays.size,
        requiredObservations: MIN_DAILY_OBSERVATIONS,
        coverageStatus: habitsCov.status,
        reason: `Need at least ${MIN_DAILY_OBSERVATIONS} recorded habit completion days (currently ${observedDays.size}).`,
      });
    } else {
      const detected = evaluateSeriesAnomaly({
        uid,
        domain: 'habits',
        metricId: 'weekly_habit_completion_rate',
        metricLabel: 'Habit completion rate',
        unit: '%',
        dayKeys,
        dailyValues: habitRateDaily,
        activeObservationCount: observedDays.size,
        coverageStatus: habitsCov.status,
        weeklyMode: 'average',
        minRelPct: 20,
        recommendedAction: {
          label: 'Inspect Habits & Streaks',
          targetTab: 'habits',
          actionType: 'review_module',
        },
        upTitle: 'Habit completion rate climbed above baseline',
        downTitle: 'Habit completion rate dipped below baseline',
      });
      if (detected) anomalies.push(detected);
    }
  }

  // 4. Finance domain
  const financeCov = checkUnavailable('finance');
  if (financeCov) {
    const expenseDaily = new Map<string, number>();
    const observedDays = new Set<string>();
    for (const exp of input.expenses) {
      if (exp.deletedAt || exp.amountPaise <= 0) continue;
      const dayKey = parseDateKey(exp.date);
      if (!dayKey || !keySet.has(dayKey)) continue;
      observedDays.add(dayKey);
      expenseDaily.set(
        dayKey,
        (expenseDaily.get(dayKey) ?? 0) + exp.amountPaise / 100
      );
    }
    if (observedDays.size < MIN_DAILY_OBSERVATIONS) {
      insufficientDomains.push({
        domain: 'finance',
        domainLabel: 'Finance',
        observationCount: observedDays.size,
        requiredObservations: MIN_DAILY_OBSERVATIONS,
        coverageStatus: financeCov.status,
        reason: `Need at least ${MIN_DAILY_OBSERVATIONS} days with recorded expenses (currently ${observedDays.size}).`,
      });
    } else {
      const detected = evaluateSeriesAnomaly({
        uid,
        domain: 'finance',
        metricId: 'weekly_expense_total',
        metricLabel: 'Weekly expenses',
        unit: 'INR',
        dayKeys,
        dailyValues: expenseDaily,
        activeObservationCount: observedDays.size,
        coverageStatus: financeCov.status,
        weeklyMode: 'sum',
        recommendedAction: {
          label: 'Review Finance Overview',
          targetTab: 'finance',
          actionType: 'inspect_trend',
        },
        upTitle: 'Weekly spending rose above baseline',
        downTitle: 'Weekly spending decreased below baseline',
      });
      if (detected) anomalies.push(detected);
    }
  }

  // 5. Productivity domain
  const prodCov = checkUnavailable('productivity');
  if (prodCov) {
    const taskDaily = new Map<string, number>();
    const observedDays = new Set<string>();
    for (const t of input.tasks) {
      if (t.deletedAt) continue;
      const createdKey = parseDateKey(t.createdAt);
      if (createdKey && keySet.has(createdKey)) observedDays.add(createdKey);
      if (t.status === 'completed' && t.completedAt) {
        const doneKey = parseDateKey(t.completedAt);
        if (doneKey && keySet.has(doneKey)) {
          observedDays.add(doneKey);
          taskDaily.set(doneKey, (taskDaily.get(doneKey) ?? 0) + 1);
        }
      }
    }
    if (observedDays.size < MIN_DAILY_OBSERVATIONS) {
      insufficientDomains.push({
        domain: 'productivity',
        domainLabel: 'Productivity',
        observationCount: observedDays.size,
        requiredObservations: MIN_DAILY_OBSERVATIONS,
        coverageStatus: prodCov.status,
        reason: `Need at least ${MIN_DAILY_OBSERVATIONS} active task history days (currently ${observedDays.size}).`,
      });
    } else {
      const detected = evaluateSeriesAnomaly({
        uid,
        domain: 'productivity',
        metricId: 'weekly_completed_tasks',
        metricLabel: 'Weekly completed tasks',
        unit: 'tasks',
        dayKeys,
        dailyValues: taskDaily,
        activeObservationCount: observedDays.size,
        coverageStatus: prodCov.status,
        weeklyMode: 'sum',
        recommendedAction: {
          label: 'Open Tasks',
          targetTab: 'tasks',
          actionType: 'review_module',
        },
        upTitle: 'Task completion pace increased above baseline',
        downTitle: 'Task completion pace dropped below baseline',
      });
      if (detected) anomalies.push(detected);
    }
  }

  const severityOrder: Record<AnomalySeverity, number> = {
    high: 0,
    notable: 1,
    info: 2,
  };
  anomalies.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);

  return {
    generatedAt: now.toISOString(),
    anomalies,
    insufficientDomains,
    coverage,
  };
}

function getLifecycleStorageKey(uid: string): string {
  const safeUid = (uid || 'guest').trim() || 'guest';
  return `${LIFECYCLE_STORAGE_PREFIX}:${safeUid}`;
}

export function loadAnomalyLifecycleMap(
  uid: string
): Record<string, AnomalyLifecycleRecord> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(getLifecycleStorageKey(uid));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, AnomalyLifecycleRecord>;
    if (!parsed || typeof parsed !== 'object') return {};
    // Enforce UID ownership isolation on read
    const safeUid = (uid || 'guest').trim() || 'guest';
    const filtered: Record<string, AnomalyLifecycleRecord> = {};
    for (const [key, rec] of Object.entries(parsed)) {
      if (rec && rec.uid === safeUid && key.startsWith(`${safeUid}|`)) {
        filtered[key] = rec;
      }
    }
    return filtered;
  } catch {
    return {};
  }
}

function saveAnomalyLifecycleMap(
  uid: string,
  map: Record<string, AnomalyLifecycleRecord>
): void {
  if (typeof localStorage === 'undefined') return;
  try {
    // Keep storage bounded to at most 150 recent lifecycle records per UID
    const entries = Object.entries(map)
      .sort((a, b) =>
        (b[1].lastSeenAt || '').localeCompare(a[1].lastSeenAt || '')
      )
      .slice(0, 150);
    localStorage.setItem(
      getLifecycleStorageKey(uid),
      JSON.stringify(Object.fromEntries(entries))
    );
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function evaluateAnomalyFollowUpOutcome(
  record: AnomalyLifecycleRecord,
  latestValue: number,
  baselineValue: number,
  direction: 'up' | 'down',
  elapsedDays: number
): FollowUpOutcome {
  if (elapsedDays < 3) return 'insufficient_followup';
  const prevDist = Math.abs(record.currentSnapshot - baselineValue);
  const currDist = Math.abs(latestValue - baselineValue);

  if (currDist <= Math.max(0.05 * Math.abs(baselineValue), 0.5)) {
    return 'resolved';
  }
  if (currDist < prevDist * 0.85) {
    return 'improving';
  }
  if (
    (direction === 'down' && latestValue < record.currentSnapshot) ||
    (direction === 'up' && latestValue > record.currentSnapshot)
  ) {
    return 'needs_attention';
  }
  return 'stable';
}

export function syncDetectedAnomaliesWithLifecycle(
  uid: string,
  anomalies: DetectedAnomaly[],
  now = new Date()
): {
  active: AnomalyWithLifecycle[];
  snoozed: AnomalyWithLifecycle[];
  resolvedOrDismissed: AnomalyWithLifecycle[];
} {
  const safeUid = (uid || 'guest').trim() || 'guest';
  const map = loadAnomalyLifecycleMap(safeUid);
  const nowIso = now.toISOString();
  const seenIds = new Set<string>();

  const active: AnomalyWithLifecycle[] = [];
  const snoozed: AnomalyWithLifecycle[] = [];
  const resolvedOrDismissed: AnomalyWithLifecycle[] = [];

  for (const anomaly of anomalies) {
    if (seenIds.has(anomaly.id)) continue; // Duplicate suppression
    seenIds.add(anomaly.id);

    const existing = map[anomaly.id];
    let record: AnomalyLifecycleRecord;
    if (!existing) {
      record = {
        id: anomaly.id,
        uid: safeUid,
        state: 'Detected',
        firstDetectedAt: nowIso,
        lastSeenAt: nowIso,
        baselineSnapshot: anomaly.baselineValue,
        currentSnapshot: anomaly.currentValue,
      };
    } else {
      const elapsedDays = Math.max(
        0,
        (now.getTime() - new Date(existing.firstDetectedAt).getTime()) /
          (1000 * 60 * 60 * 24)
      );
      const outcome =
        existing.state === 'Action Taken' || existing.state === 'Monitoring'
          ? evaluateAnomalyFollowUpOutcome(
              existing,
              anomaly.currentValue,
              anomaly.baselineValue,
              anomaly.direction,
              elapsedDays
            )
          : existing.followUpOutcome;

      record = {
        ...existing,
        lastSeenAt: nowIso,
        followUpOutcome: outcome,
      };
    }

    map[anomaly.id] = record;

    const item: AnomalyWithLifecycle = { ...anomaly, lifecycle: record };
    if (record.state === 'Dismissed' || record.state === 'Resolved') {
      resolvedOrDismissed.push(item);
    } else if (
      record.snoozedUntil &&
      new Date(record.snoozedUntil).getTime() > now.getTime()
    ) {
      snoozed.push(item);
    } else {
      active.push(item);
    }
  }

  saveAnomalyLifecycleMap(safeUid, map);
  return { active, snoozed, resolvedOrDismissed };
}

export function transitionAnomalyLifecycle(
  uid: string,
  anomaly: DetectedAnomaly,
  action:
    | 'view'
    | 'review'
    | 'take_action'
    | 'dismiss'
    | 'snooze'
    | 'resolve'
    | 'reopen',
  options?: { note?: string; snoozeDays?: number; now?: Date }
): AnomalyLifecycleRecord {
  const safeUid = (uid || 'guest').trim() || 'guest';
  const now = options?.now ?? new Date();
  const nowIso = now.toISOString();
  const map = loadAnomalyLifecycleMap(safeUid);
  const existing: AnomalyLifecycleRecord = map[anomaly.id] ?? {
    id: anomaly.id,
    uid: safeUid,
    state: 'Detected',
    firstDetectedAt: nowIso,
    lastSeenAt: nowIso,
    baselineSnapshot: anomaly.baselineValue,
    currentSnapshot: anomaly.currentValue,
  };

  const next: AnomalyLifecycleRecord = {
    ...existing,
    lastSeenAt: nowIso,
    note: options?.note !== undefined ? options.note : existing.note,
  };

  switch (action) {
    case 'view':
      next.state = existing.state === 'Detected' ? 'Viewed' : existing.state;
      next.viewedAt = existing.viewedAt ?? nowIso;
      break;
    case 'review':
      next.state = 'Reviewed';
      next.reviewedAt = nowIso;
      next.snoozedUntil = undefined;
      break;
    case 'take_action':
      next.state = 'Action Taken';
      next.actionTakenAt = nowIso;
      next.snoozedUntil = undefined;
      break;
    case 'dismiss':
      next.state = 'Dismissed';
      next.dismissedAt = nowIso;
      next.snoozedUntil = undefined;
      break;
    case 'snooze': {
      const days = Math.max(1, options?.snoozeDays ?? 7);
      const until = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
      next.state = 'Monitoring';
      next.snoozedUntil = until.toISOString();
      break;
    }
    case 'resolve':
      next.state = 'Resolved';
      next.resolvedAt = nowIso;
      next.followUpOutcome = 'resolved';
      next.snoozedUntil = undefined;
      break;
    case 'reopen':
      next.state = 'Reviewed';
      next.dismissedAt = undefined;
      next.resolvedAt = undefined;
      next.snoozedUntil = undefined;
      break;
  }

  map[anomaly.id] = next;
  saveAnomalyLifecycleMap(safeUid, map);
  return next;
}
