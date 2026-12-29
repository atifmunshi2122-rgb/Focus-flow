import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStableAnomalyId,
  computeMedian,
  computeMedianAndMad,
  computeRelativeChangePct,
  computeRobustZScore,
  detectPersonalAnomalies,
  evaluateAnomalyFollowUpOutcome,
  loadAnomalyLifecycleMap,
  syncDetectedAnomaliesWithLifecycle,
  transitionAnomalyLifecycle,
} from '../src/lib/anomalyDetectionEngine.ts';
import type {
  ExpenseTransaction,
  FocusSession,
  Habit,
  Task,
} from '../src/types/index.ts';
import type { StudyRevision } from '../src/types/study.ts';

function setupMemoryLocalStorage() {
  const store = new Map<string, string>();
  const mock = {
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
    removeItem(key: string) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
  };
  (globalThis as unknown as { localStorage: typeof mock }).localStorage = mock;
  return mock;
}

function isoDaysAgo(now: Date, daysAgo: number): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo, 10, 0, 0);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}T10:00:00.000Z`;
}

function dateKeyDaysAgo(now: Date, daysAgo: number): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

test('1. Median, MAD, Robust Z-score, and relative change guard against zero MAD and zero baseline', () => {
  assert.equal(computeMedian([10, 30, 20]), 20);
  assert.equal(computeMedian([10, 20, 30, 40]), 25);
  assert.equal(computeMedian([]), null);

  const stats = computeMedianAndMad([10, 12, 14, 16, 100]);
  assert.ok(stats);
  assert.equal(stats.median, 14);
  assert.equal(stats.mad, 2);

  const zeroMad = computeRobustZScore(50, [10, 10, 10, 10, 10]);
  assert.ok(zeroMad);
  assert.equal(zeroMad.zScore, null);
  assert.equal(zeroMad.reason, 'zero_mad');

  const tooSmall = computeRobustZScore(50, [10, 12]);
  assert.ok(tooSmall);
  assert.equal(tooSmall.zScore, null);
  assert.equal(tooSmall.reason, 'insufficient_samples');

  assert.equal(computeRelativeChangePct(50, 0), null);
  assert.equal(computeRelativeChangePct(150, 100), 50);
});

test('2. Insufficient evidence suppresses false anomalies below minimum observation threshold', () => {
  const now = new Date(2026, 11, 29, 12, 0, 0);
  const sessions: FocusSession[] = Array.from({ length: 5 }, (_, i) => ({
    id: `s-${i}`,
    mode: 'work',
    completed: true,
    durationMinutes: 45,
    startedAt: isoDaysAgo(now, i + 1),
  })) as FocusSession[];

  const report = detectPersonalAnomalies({
    uid: 'user-a',
    now,
    sessions,
    tasks: [],
    habits: [],
    incomes: [],
    expenses: [],
    studyTopics: [],
    studyRevisions: [],
    studyExams: [],
  });

  assert.equal(report.anomalies.length, 0);
  const focusNotice = report.insufficientDomains.find((d) => d.domain === 'focus');
  assert.ok(focusNotice);
  assert.equal(focusNotice.observationCount, 5);
  assert.equal(focusNotice.requiredObservations, 14);
});

test('3. Detects anomalies across Focus, Study, Habits, Finance, and Productivity while respecting financeUnavailable', () => {
  const now = new Date(2026, 11, 29, 12, 0, 0);

  // Focus: steady ~120 min/day for baseline weeks 1..5, then spike in latest week (days 0..6)
  const sessions: FocusSession[] = [];
  for (let d = 7; d < 42; d += 2) {
    sessions.push({
      id: `f-base-${d}`,
      mode: 'work',
      completed: true,
      durationMinutes: 60,
      startedAt: isoDaysAgo(now, d),
    } as FocusSession);
  }
  for (let d = 0; d < 7; d += 1) {
    sessions.push({
      id: `f-curr-${d}`,
      mode: 'work',
      completed: true,
      durationMinutes: 180,
      startedAt: isoDaysAgo(now, d),
    } as FocusSession);
  }

  // Study: baseline 1 due/overdue per week, then 10 overdue in latest week
  const studyRevisions: StudyRevision[] = [];
  for (let d = 7; d < 42; d += 3) {
    studyRevisions.push({
      id: `rev-base-${d}`,
      topicTitle: 'Graph Theory',
      subjectCode: 'CS',
      nextRevisionAt: dateKeyDaysAgo(now, d),
      status: d % 6 === 1 ? 'due' : 'mastered',
    } as StudyRevision);
  }
  for (let d = 0; d < 6; d += 1) {
    studyRevisions.push({
      id: `rev-curr-${d}`,
      topicTitle: 'DP',
      subjectCode: 'CS',
      nextRevisionAt: dateKeyDaysAgo(now, d),
      status: 'overdue',
    } as StudyRevision);
    studyRevisions.push({
      id: `rev-curr2-${d}`,
      topicTitle: 'Greedy',
      subjectCode: 'CS',
      nextRevisionAt: dateKeyDaysAgo(now, d),
      status: 'overdue',
    } as StudyRevision);
  }

  // Habits: completed every day in baseline (days 7..35), 0 in latest week
  const habitDates: string[] = [];
  for (let d = 7; d < 36; d += 1) {
    habitDates.push(dateKeyDaysAgo(now, d));
  }
  const habits: Habit[] = [
    {
      id: 'h-1',
      title: 'Morning Review',
      frequency: 'daily',
      completedDates: habitDates,
      bestStreakDays: 29,
    } as Habit,
  ];

  // Finance: 200 INR every 2 days in baseline, 2000 INR/day in latest week
  const expenses: ExpenseTransaction[] = [];
  for (let d = 7; d < 42; d += 2) {
    expenses.push({
      id: `e-base-${d}`,
      date: dateKeyDaysAgo(now, d),
      categoryId: 'food',
      amountPaise: 20000,
    } as ExpenseTransaction);
  }
  for (let d = 0; d < 5; d += 1) {
    expenses.push({
      id: `e-curr-${d}`,
      date: dateKeyDaysAgo(now, d),
      categoryId: 'travel',
      amountPaise: 200000,
    } as ExpenseTransaction);
  }

  // Productivity: 2 tasks completed every 2 days in baseline, 10 in latest week
  const tasks: Task[] = [];
  for (let d = 7; d < 42; d += 2) {
    tasks.push({
      id: `t-base-${d}`,
      userId: 'user-a',
      title: `Task ${d}`,
      status: 'completed',
      priority: 'medium',
      dueDate: null,
      completedAt: isoDaysAgo(now, d),
      createdAt: isoDaysAgo(now, d),
      updatedAt: isoDaysAgo(now, d),
    } as Task);
  }
  for (let d = 0; d < 7; d += 1) {
    for (let k = 0; k < 2; k += 1) {
      tasks.push({
        id: `t-curr-${d}-${k}`,
        userId: 'user-a',
        title: `Sprint ${d}-${k}`,
        status: 'completed',
        priority: 'high',
        dueDate: null,
        completedAt: isoDaysAgo(now, d),
        createdAt: isoDaysAgo(now, d),
        updatedAt: isoDaysAgo(now, d),
      } as Task);
    }
  }

  const fullReport = detectPersonalAnomalies({
    uid: 'user-a',
    now,
    sessions,
    tasks,
    habits,
    incomes: [],
    expenses,
    studyTopics: [],
    studyRevisions,
    studyExams: [],
    financeUnavailable: false,
  });

  const domains = new Set(fullReport.anomalies.map((a) => a.domain));
  assert.ok(domains.has('focus'));
  assert.ok(domains.has('study'));
  assert.ok(domains.has('habits'));
  assert.ok(domains.has('finance'));
  assert.ok(domains.has('productivity'));

  // Partial source failure: financeUnavailable = true must suppress finance anomaly and report source_unavailable
  const partialReport = detectPersonalAnomalies({
    uid: 'user-a',
    now,
    sessions,
    tasks,
    habits,
    incomes: [],
    expenses: [],
    studyTopics: [],
    studyRevisions,
    studyExams: [],
    financeUnavailable: true,
  });

  assert.equal(
    partialReport.anomalies.some((a) => a.domain === 'finance'),
    false
  );
  const finNotice = partialReport.insufficientDomains.find((d) => d.domain === 'finance');
  assert.ok(finNotice);
  assert.equal(finNotice.coverageStatus, 'source_unavailable');
});

test('4. Sustained multi-week shift detection triggers sustained_shift after 3 consecutive shifted weeks', () => {
  const now = new Date(2026, 11, 29, 12, 0, 0);
  const sessions: FocusSession[] = [];
  // Weeks 0, 1, 2 (days 41..21): 30 min every 2 days (~105-120 min/week)
  for (let d = 21; d < 42; d += 2) {
    sessions.push({
      id: `base-${d}`,
      mode: 'work',
      completed: true,
      durationMinutes: 30,
      startedAt: isoDaysAgo(now, d),
    } as FocusSession);
  }
  // Weeks 3, 4, 5 (days 20..0): 120 min every 2 days (~420+ min/week)
  for (let d = 0; d < 21; d += 2) {
    sessions.push({
      id: `shift-${d}`,
      mode: 'work',
      completed: true,
      durationMinutes: 120,
      startedAt: isoDaysAgo(now, d),
    } as FocusSession);
  }

  const report = detectPersonalAnomalies({
    uid: 'user-a',
    now,
    sessions,
    tasks: [],
    habits: [],
    incomes: [],
    expenses: [],
    studyTopics: [],
    studyRevisions: [],
    studyExams: [],
  });

  const focusAnomaly = report.anomalies.find((a) => a.domain === 'focus');
  assert.ok(focusAnomaly);
  assert.equal(focusAnomaly.detectionType, 'sustained_shift');
  assert.equal(focusAnomaly.direction, 'up');
  assert.equal(focusAnomaly.consecutivePeriods, 3);
});

test('5. Lifecycle state transitions, duplicate suppression, snooze expiry, outcome evaluation, and UID isolation', () => {
  setupMemoryLocalStorage();
  const now = new Date(2026, 11, 1, 12, 0, 0);
  const id = buildStableAnomalyId(
    'user-1',
    'focus',
    'weekly_focus_minutes',
    'point_anomaly',
    '2026-11-24..2026-12-01'
  );
  const sampleAnomaly = {
    id,
    uid: 'user-1',
    domain: 'focus' as const,
    metricId: 'weekly_focus_minutes',
    metricLabel: 'Weekly focus minutes',
    detectionType: 'point_anomaly' as const,
    direction: 'down' as const,
    severity: 'notable' as const,
    periodKey: '2026-11-24..2026-12-01',
    periodLabel: '7 days',
    currentValue: 120,
    baselineValue: 300,
    unit: 'min',
    relativeChangePct: -60,
    robustZScore: -2.8,
    observationCount: 20,
    baselineWindowLabel: '5-week baseline',
    evidenceQuality: 'Moderate evidence' as const,
    coverageStatus: 'complete' as const,
    title: 'Focus time dropped below baseline',
    explanation: 'Dropped.',
    safeguardNote: 'Neutral.',
    recommendedAction: {
      label: 'Open Focus Timer',
      targetTab: 'focus',
      actionType: 'review_module' as const,
    },
  };

  // Duplicate suppression: passing the same anomaly twice yields 1 active item
  const firstSync = syncDetectedAnomaliesWithLifecycle(
    'user-1',
    [sampleAnomaly, sampleAnomaly],
    now
  );
  assert.equal(firstSync.active.length, 1);
  assert.equal(firstSync.active[0].lifecycle.state, 'Detected');

  // UID isolation: user-2 cannot see user-1's lifecycle records
  assert.deepEqual(loadAnomalyLifecycleMap('user-2'), {});

  // Snooze for 7 days -> moves to snoozed bucket
  transitionAnomalyLifecycle('user-1', sampleAnomaly, 'snooze', {
    snoozeDays: 7,
    note: 'Exam travel week',
    now,
  });
  const whileSnoozed = syncDetectedAnomaliesWithLifecycle(
    'user-1',
    [sampleAnomaly],
    new Date(2026, 11, 3, 12, 0, 0)
  );
  assert.equal(whileSnoozed.active.length, 0);
  assert.equal(whileSnoozed.snoozed.length, 1);

  // After snooze expires -> resurfaces in active
  const afterSnooze = syncDetectedAnomaliesWithLifecycle(
    'user-1',
    [sampleAnomaly],
    new Date(2026, 11, 10, 12, 0, 0)
  );
  assert.equal(afterSnooze.active.length, 1);

  // Follow-up outcome evaluation
  const rec = afterSnooze.active[0].lifecycle;
  assert.equal(
    evaluateAnomalyFollowUpOutcome(rec, 200, 300, 'down', 1),
    'insufficient_followup'
  );
  assert.equal(
    evaluateAnomalyFollowUpOutcome(rec, 220, 300, 'down', 5),
    'improving'
  );
  assert.equal(
    evaluateAnomalyFollowUpOutcome(rec, 295, 300, 'down', 7),
    'resolved'
  );
  assert.equal(
    evaluateAnomalyFollowUpOutcome(rec, 80, 300, 'down', 5),
    'needs_attention'
  );

  // Dismiss moves to resolvedOrDismissed
  transitionAnomalyLifecycle('user-1', sampleAnomaly, 'dismiss', { now });
  const afterDismiss = syncDetectedAnomaliesWithLifecycle(
    'user-1',
    [sampleAnomaly],
    now
  );
  assert.equal(afterDismiss.active.length, 0);
  assert.equal(afterDismiss.resolvedOrDismissed.length, 1);
  assert.equal(afterDismiss.resolvedOrDismissed[0].lifecycle.state, 'Dismissed');
});
