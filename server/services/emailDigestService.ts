import crypto from 'crypto';
import type { Firestore } from 'firebase-admin/firestore';
import {
  getAdminFirestore,
  hasServiceAccountCredentials,
  lookupFirebaseUserWithServiceAccount,
} from '../firebaseAdmin.js';
import {
  emailNotificationService,
  type EmailDeliveryStatus,
  type EmailNotificationService,
  type EmailTemplateKey,
} from './emailNotificationService.js';
import { normalizeSmartNotificationPreferences } from '../../src/lib/notificationPreferences.js';
import { DEFAULT_TIMEZONE } from '../dateTime.js';
import type { SmartNotificationPreferences } from '../../src/types/notifications.js';

export type DigestReportType = 'daily' | 'weekly' | 'monthly';

export interface ReportingPeriodBounds {
  reportType: DigestReportType;
  /** Unique canonical key: YYYY-MM-DD (daily), YYYY-Www (ISO weekly), YYYY-MM (monthly). */
  periodKey: string;
  label: string;
  timezone: string;
  startYmd: string;
  endYmd: string; // inclusive local calendar date
  startMs: number; // inclusive UTC epoch ms
  endMs: number; // exclusive UTC epoch ms
  previousPeriodKey?: string;
  previousStartYmd?: string;
  previousEndYmd?: string;
  previousStartMs?: number;
  previousEndMs?: number;
}

export interface DigestMetricComparison {
  current: number;
  previous: number;
  delta: number;
  deltaLabel: string;
}

export interface UserDigestReportData {
  uid: string;
  displayName: string;
  period: ReportingPeriodBounds;
  generatedAt: string;
  study: {
    available: boolean;
    sessionsCount: number;
    durationMinutes: number;
    syllabusMilestonesCompleted: number;
    comparisonMinutes?: DigestMetricComparison;
  };
  tasks: {
    available: boolean;
    completedCount: number;
    pendingCount: number;
    completionRatePct: number | null;
    comparisonCompleted?: DigestMetricComparison;
  };
  focus: {
    available: boolean;
    sessionsCount: number;
    focusMinutes: number;
    pomodoroCompleted: number;
    comparisonMinutes?: DigestMetricComparison;
  };
  rpg: {
    available: boolean;
    xpEarned: number;
    level: number | null;
    achievementsUnlocked: string[];
    missionsCompleted: number;
    comparisonXp?: DigestMetricComparison;
  };
  fitness: {
    available: boolean;
    workoutsCompleted: number;
    activeMinutes: number;
    caloriesBurned: number | null;
  };
  finance: {
    available: boolean;
    currency: string;
    incomeMinor: number;
    expenseMinor: number;
    netMinor: number;
    budgetUsedPct: number | null;
    comparisonExpenseMinor?: DigestMetricComparison;
  };
  reputation: {
    available: boolean;
    currentScore: number | null;
    delta: number;
  };
  upcoming: {
    available: boolean;
    items: Array<{ title: string; dueYmd: string; kind: string }>;
  };
  unfinishedGoals: string[];
  suggestions: string[];
}

export interface EmailDigestSweepResult {
  reportType: DigestReportType;
  startedAt: string;
  completedAt: string;
  usersScanned: number;
  eligibleUsers: number;
  sent: number;
  deduped: number;
  skippedUnverified: number;
  skippedPreference: number;
  skippedUnconfigured: number;
  skippedDisabledOrDeleted: number;
  failed: number;
  hasMore: boolean;
  nextCursor: string | null;
}

export interface EmailDigestDeps {
  db?: Firestore | null;
  emailService?: EmailNotificationService;
  lookupUser?: (uid: string) => Promise<{
    uid: string;
    email?: string | null;
    emailVerified?: boolean;
    disabled?: boolean;
  } | null>;
  getPreferences?: (uid: string, db: Firestore | null) => Promise<SmartNotificationPreferences>;
  now?: Date;
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeTimezone(tz?: string | null): string {
  const candidate = (tz || '').trim() || DEFAULT_TIMEZONE || 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: candidate });
    return candidate;
  } catch {
    return DEFAULT_TIMEZONE || 'UTC';
  }
}

/**
 * Returns local YYYY-MM-DD for a UTC timestamp in the given IANA timezone.
 */
export function getLocalYmd(date: Date, timezone: string): string {
  const tz = normalizeTimezone(timezone);
  const parts = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: tz,
  }).formatToParts(date);
  const y = parts.find((p) => p.type === 'year')?.value;
  const m = parts.find((p) => p.type === 'month')?.value;
  const d = parts.find((p) => p.type === 'day')?.value;
  if (y && m && d) return `${y}-${m}-${d}`;
  return date.toISOString().slice(0, 10);
}

/**
 * Converts a local calendar midnight (YYYY-MM-DD 00:00:00) in an IANA timezone to UTC epoch ms.
 * Handles daylight-saving transitions by iterating offset correction twice.
 */
export function localMidnightToUtcMs(ymd: string, timezone: string): number {
  const tz = normalizeTimezone(timezone);
  const [y, m, d] = ymd.split('-').map(Number);
  const guessUtc = Date.UTC(y, m - 1, d, 0, 0, 0, 0);

  const offsetAt = (ms: number): number => {
    const dt = new Date(ms);
    const parts = new Intl.DateTimeFormat('en-US', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
      timeZone: tz,
    }).formatToParts(dt);
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
    const hour = get('hour') === 24 ? 0 : get('hour');
    const tzAsUtc = Date.UTC(get('year'), get('month') - 1, get('day'), hour, get('minute'), get('second'), 0);
    return tzAsUtc - ms;
  };

  const firstPass = guessUtc - offsetAt(guessUtc);
  return guessUtc - offsetAt(firstPass);
}

function addDaysToYmd(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

/**
 * Computes ISO 8601 week key (YYYY-Www) for a given YYYY-MM-DD calendar date.
 */
export function getIsoWeekKey(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const dayNum = date.getUTCDay() || 7; // Mon=1 .. Sun=7
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1, 12, 0, 0));
  const weekNo = Math.ceil(((date.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function getMondayOfYmd(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const dayNum = dt.getUTCDay() || 7; // Mon=1 .. Sun=7
  return addDaysToYmd(ymd, -(dayNum - 1));
}

function lastDayOfMonth(year: number, month1Based: number): number {
  return new Date(Date.UTC(year, month1Based, 0, 12, 0, 0)).getUTCDate();
}

/**
 * Resolves the exact PREVIOUS COMPLETED reporting period for a user's timezone.
 * - daily: yesterday (YYYY-MM-DD)
 * - weekly: previous completed ISO calendar week (Mon..Sun, YYYY-Www)
 * - monthly: previous completed calendar month (1st..last day, YYYY-MM)
 */
export function resolveCompletedPeriodBounds(
  reportType: DigestReportType,
  now: Date = new Date(),
  timezone: string = DEFAULT_TIMEZONE
): ReportingPeriodBounds {
  const tz = normalizeTimezone(timezone);
  const todayLocal = getLocalYmd(now, tz);

  if (reportType === 'daily') {
    const startYmd = addDaysToYmd(todayLocal, -1);
    const startMs = localMidnightToUtcMs(startYmd, tz);
    const endMs = localMidnightToUtcMs(todayLocal, tz);
    return {
      reportType,
      periodKey: startYmd,
      label: startYmd,
      timezone: tz,
      startYmd,
      endYmd: startYmd,
      startMs,
      endMs,
    };
  }

  if (reportType === 'weekly') {
    const thisWeekMonday = getMondayOfYmd(todayLocal);
    const startYmd = addDaysToYmd(thisWeekMonday, -7);
    const endYmd = addDaysToYmd(thisWeekMonday, -1);
    const prevStartYmd = addDaysToYmd(thisWeekMonday, -14);
    const prevEndYmd = addDaysToYmd(thisWeekMonday, -8);
    const periodKey = getIsoWeekKey(startYmd);
    const previousPeriodKey = getIsoWeekKey(prevStartYmd);
    return {
      reportType,
      periodKey,
      label: `${periodKey} (${startYmd} to ${endYmd})`,
      timezone: tz,
      startYmd,
      endYmd,
      startMs: localMidnightToUtcMs(startYmd, tz),
      endMs: localMidnightToUtcMs(thisWeekMonday, tz),
      previousPeriodKey,
      previousStartYmd: prevStartYmd,
      previousEndYmd: prevEndYmd,
      previousStartMs: localMidnightToUtcMs(prevStartYmd, tz),
      previousEndMs: localMidnightToUtcMs(startYmd, tz),
    };
  }

  // Monthly: previous completed calendar month
  const [curY, curM] = todayLocal.split('-').map(Number);
  const prevY = curM === 1 ? curY - 1 : curY;
  const prevM = curM === 1 ? 12 : curM - 1;
  const prevPrevY = prevM === 1 ? prevY - 1 : prevY;
  const prevPrevM = prevM === 1 ? 12 : prevM - 1;

  const startYmd = `${prevY}-${String(prevM).padStart(2, '0')}-01`;
  const endYmd = `${prevY}-${String(prevM).padStart(2, '0')}-${String(lastDayOfMonth(prevY, prevM)).padStart(2, '0')}`;
  const thisMonthStartYmd = `${curY}-${String(curM).padStart(2, '0')}-01`;

  const prevStartYmd = `${prevPrevY}-${String(prevPrevM).padStart(2, '0')}-01`;
  const prevEndYmd = `${prevPrevY}-${String(prevPrevM).padStart(2, '0')}-${String(lastDayOfMonth(prevPrevY, prevPrevM)).padStart(2, '0')}`;

  const periodKey = `${prevY}-${String(prevM).padStart(2, '0')}`;
  const previousPeriodKey = `${prevPrevY}-${String(prevPrevM).padStart(2, '0')}`;
  return {
    reportType,
    periodKey,
    label: `${periodKey} (${startYmd} to ${endYmd})`,
    timezone: tz,
    startYmd,
    endYmd,
    startMs: localMidnightToUtcMs(startYmd, tz),
    endMs: localMidnightToUtcMs(thisMonthStartYmd, tz),
    previousPeriodKey,
    previousStartYmd: prevStartYmd,
    previousEndYmd: prevEndYmd,
    previousStartMs: localMidnightToUtcMs(prevStartYmd, tz),
    previousEndMs: localMidnightToUtcMs(startYmd, tz),
  };
}

function makeComparison(current: number, previous: number, unit = ''): DigestMetricComparison {
  const delta = current - previous;
  const sign = delta > 0 ? '+' : '';
  const suffix = unit ? ` ${unit}` : '';
  return {
    current,
    previous,
    delta,
    deltaLabel: `${sign}${delta}${suffix} vs previous`,
  };
}

function extractMs(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim()) {
    const parsed = Date.parse(val);
    if (Number.isFinite(parsed)) return parsed;
  }
  if (val && typeof val === 'object' && typeof (val as { toDate?: () => Date }).toDate === 'function') {
    try {
      return (val as { toDate: () => Date }).toDate().getTime();
    } catch {
      return null;
    }
  }
  return null;
}

function isInWindow(doc: Record<string, unknown>, startMs: number, endMs: number, startYmd: string, endYmd: string, fields: string[]): boolean {
  for (const f of fields) {
    const v = doc[f];
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.trim())) {
      const ymd = v.trim();
      return ymd >= startYmd && ymd <= endYmd;
    }
    const ms = extractMs(v);
    if (ms !== null) {
      return ms >= startMs && ms < endMs;
    }
  }
  return false;
}

function safeMinor(val: unknown, paiseField = false): number {
  if (typeof val === 'number' && Number.isFinite(val)) {
    return paiseField ? Math.round(val) : Math.round(val * 100);
  }
  return 0;
}

function formatMoneyMinor(minor: number, currency = 'INR'): string {
  const major = minor / 100;
  try {
    return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(major);
  } catch {
    return `${currency} ${major.toFixed(2)}`;
  }
}

async function readUserSubcollection(db: Firestore, uid: string, name: string, cap = 400): Promise<Record<string, unknown>[]> {
  try {
    const snap = await db.collection('users').doc(uid).collection(name).limit(cap).get();
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }));
  } catch {
    return [];
  }
}

/**
 * Strictly user-scoped aggregator.
 * NEVER queries global unfiltered collections; ONLY reads inside users/{uid}/...
 * Never fabricates missing data — sets available: false when a module has no records.
 */
export async function aggregateUserDigestData(params: {
  db: Firestore;
  uid: string;
  displayName?: string;
  period: ReportingPeriodBounds;
  now?: Date;
}): Promise<UserDigestReportData> {
  const { db, uid, period } = params;
  const now = params.now ?? new Date();
  const displayName = (params.displayName || 'FocusFlow Member').trim() || 'FocusFlow Member';
  const hasPrev =
    typeof period.previousStartMs === 'number' &&
    typeof period.previousEndMs === 'number' &&
    Boolean(period.previousStartYmd && period.previousEndYmd);

  const [
    tasksDocs,
    focusDocs,
    studySessionDocs,
    revisionDocs,
    examDocs,
    incomeDocs,
    expenseDocs,
    workoutDocs,
    xpEventDocs,
    gamificationDoc,
  ] = await Promise.all([
    readUserSubcollection(db, uid, 'tasks'),
    readUserSubcollection(db, uid, 'focusSessions'),
    readUserSubcollection(db, uid, 'studySessions'),
    readUserSubcollection(db, uid, 'studyRevisions'),
    readUserSubcollection(db, uid, 'studyExams'),
    readUserSubcollection(db, uid, 'incomes'),
    readUserSubcollection(db, uid, 'expenses'),
    readUserSubcollection(db, uid, 'workouts'),
    readUserSubcollection(db, uid, 'xpEvents'),
    db
      .collection('users')
      .doc(uid)
      .collection('gamification')
      .doc('state')
      .get()
      .then((s) => (s.exists ? (s.data() as Record<string, unknown>) : null))
      .catch(() => null),
  ]);

  // --- Tasks ---
  const completedTasksCur = tasksDocs.filter(
    (t) =>
      String(t.status || '').toLowerCase() === 'completed' &&
      isInWindow(t, period.startMs, period.endMs, period.startYmd, period.endYmd, ['completedAt', 'updatedAt', 'dueDate'])
  );
  const completedTasksPrev = hasPrev
    ? tasksDocs.filter(
        (t) =>
          String(t.status || '').toLowerCase() === 'completed' &&
          isInWindow(t, period.previousStartMs!, period.previousEndMs!, period.previousStartYmd!, period.previousEndYmd!, ['completedAt', 'updatedAt', 'dueDate'])
      )
    : [];
  const pendingTasks = tasksDocs.filter((t) => {
    const st = String(t.status || '').toLowerCase();
    return st !== 'completed' && st !== 'archived' && st !== 'deleted';
  });
  const totalTaskDenominator = completedTasksCur.length + pendingTasks.length;

  // --- Focus / Pomodoro ---
  const focusCur = focusDocs.filter(
    (s) =>
      !s.deleted &&
      String(s.mode || 'work') === 'work' &&
      isInWindow(s, period.startMs, period.endMs, period.startYmd, period.endYmd, ['endedAt', 'completedAt', 'startedAt', 'createdAt'])
  );
  const focusPrev = hasPrev
    ? focusDocs.filter(
        (s) =>
          !s.deleted &&
          String(s.mode || 'work') === 'work' &&
          isInWindow(s, period.previousStartMs!, period.previousEndMs!, period.previousStartYmd!, period.previousEndYmd!, ['endedAt', 'completedAt', 'startedAt', 'createdAt'])
      )
    : [];
  const focusMinutesCur = focusCur.reduce((acc, s) => acc + Math.max(0, Number(s.durationMinutes ?? 0)), 0);
  const focusMinutesPrev = focusPrev.reduce((acc, s) => acc + Math.max(0, Number(s.durationMinutes ?? 0)), 0);
  const pomodoroCompleted = focusCur.filter((s) => Boolean(s.completed)).length;

  // --- Study ---
  const studyCur = studySessionDocs.filter((s) =>
    isInWindow(s, period.startMs, period.endMs, period.startYmd, period.endYmd, ['endedAt', 'completedAt', 'startedAt', 'date', 'createdAt'])
  );
  const studyPrev = hasPrev
    ? studySessionDocs.filter((s) =>
        isInWindow(s, period.previousStartMs!, period.previousEndMs!, period.previousStartYmd!, period.previousEndYmd!, ['endedAt', 'completedAt', 'startedAt', 'date', 'createdAt'])
      )
    : [];
  const studyMinutesCur = studyCur.reduce((acc, s) => acc + Math.max(0, Number(s.durationMinutes ?? 0)), 0);
  const studyMinutesPrev = studyPrev.reduce((acc, s) => acc + Math.max(0, Number(s.durationMinutes ?? 0)), 0);
  const syllabusMilestonesCompleted = studyCur.filter((s) => Boolean(s.milestoneCompleted)).length;

  // --- RPG / XP / Reputation ---
  const xpCur = xpEventDocs.filter((e) =>
    isInWindow(e, period.startMs, period.endMs, period.startYmd, period.endYmd, ['createdAt', 'timestamp'])
  );
  const xpPrev = hasPrev
    ? xpEventDocs.filter((e) =>
        isInWindow(e, period.previousStartMs!, period.previousEndMs!, period.previousStartYmd!, period.previousEndYmd!, ['createdAt', 'timestamp'])
      )
    : [];
  const xpEarnedCur = xpCur.reduce((acc, e) => acc + Math.max(0, Number(e.amount ?? e.xp ?? 0)), 0);
  const xpEarnedPrev = xpPrev.reduce((acc, e) => acc + Math.max(0, Number(e.amount ?? e.xp ?? 0)), 0);
  const level = gamificationDoc && typeof gamificationDoc.level === 'number' ? gamificationDoc.level : null;
  const repCurrent =
    gamificationDoc && typeof gamificationDoc.reputation === 'number' ? gamificationDoc.reputation : null;
  const repDelta = xpCur.reduce((acc, e) => acc + (typeof e.reputationDelta === 'number' ? e.reputationDelta : 0), 0);
  const achievementsUnlocked = xpCur
    .filter((e) => String(e.type || '').includes('achievement') || String(e.type || '').includes('badge'))
    .map((e) => String(e.label || e.title || 'Achievement'))
    .slice(0, 8);
  const missionsCompleted = xpCur.filter((e) => String(e.source || e.type || '').includes('mission')).length;

  // --- Fitness / Health ---
  const workoutsCur = workoutDocs.filter((w) =>
    isInWindow(w, period.startMs, period.endMs, period.startYmd, period.endYmd, ['completedAt', 'date', 'createdAt'])
  );
  const activeMinutes = workoutsCur.reduce((acc, w) => acc + Math.max(0, Number(w.durationMinutes ?? 0)), 0);
  const rawCalories = workoutsCur.filter((w) => typeof w.calories === 'number');
  const caloriesBurned =
    rawCalories.length > 0 ? rawCalories.reduce((acc, w) => acc + Math.max(0, Number(w.calories ?? 0)), 0) : null;

  // --- Finance (strictly personal; never pulls other users' shared vault rows) ---
  const incomeCur = incomeDocs.filter((inc) =>
    isInWindow(inc, period.startMs, period.endMs, period.startYmd, period.endYmd, ['date', 'createdAt'])
  );
  const expenseCur = expenseDocs.filter(
    (exp) =>
      !exp.isDeleted &&
      String(exp.classification || 'normal_expense') !== 'money_borrowed' &&
      isInWindow(exp, period.startMs, period.endMs, period.startYmd, period.endYmd, ['date', 'createdAt'])
  );
  const expensePrev = hasPrev
    ? expenseDocs.filter(
        (exp) =>
          !exp.isDeleted &&
          String(exp.classification || 'normal_expense') !== 'money_borrowed' &&
          isInWindow(exp, period.previousStartMs!, period.previousEndMs!, period.previousStartYmd!, period.previousEndYmd!, ['date', 'createdAt'])
      )
    : [];
  const incomeMinor = incomeCur.reduce(
    (acc, inc) => acc + (typeof inc.amountPaise === 'number' ? safeMinor(inc.amountPaise, true) : safeMinor(inc.amount)),
    0
  );
  const expenseMinor = expenseCur.reduce(
    (acc, exp) => acc + (typeof exp.amountPaise === 'number' ? safeMinor(exp.amountPaise, true) : safeMinor(exp.amount)),
    0
  );
  const expensePrevMinor = expensePrev.reduce(
    (acc, exp) => acc + (typeof exp.amountPaise === 'number' ? safeMinor(exp.amountPaise, true) : safeMinor(exp.amount)),
    0
  );
  const currency =
    String(expenseCur[0]?.currency || incomeCur[0]?.currency || 'INR').trim().toUpperCase() || 'INR';

  // --- Upcoming classes / exams / revisions ---
  const todayLocal = getLocalYmd(now, period.timezone);
  const horizonYmd = addDaysToYmd(todayLocal, period.reportType === 'daily' ? 3 : 14);
  const upcomingItems: Array<{ title: string; dueYmd: string; kind: string }> = [];
  for (const rev of revisionDocs) {
    const rawDue = String(rev.nextRevisionAt || rev.dueDate || '').slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(rawDue) && rawDue >= todayLocal && rawDue <= horizonYmd && rev.status !== 'completed') {
      upcomingItems.push({ title: String(rev.topic || rev.title || 'Revision due'), dueYmd: rawDue, kind: 'Revision' });
    }
  }
  for (const exam of examDocs) {
    const rawDate = String(exam.examDate || exam.date || '').slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate) && rawDate >= todayLocal && rawDate <= horizonYmd) {
      upcomingItems.push({ title: String(exam.subject || exam.title || 'Upcoming exam'), dueYmd: rawDate, kind: 'Exam' });
    }
  }
  upcomingItems.sort((a, b) => a.dueYmd.localeCompare(b.dueYmd));

  // --- Grounded suggestions (strictly from real recorded metrics) ---
  const suggestions: string[] = [];
  if (pendingTasks.length > 0 && completedTasksCur.length === 0) {
    suggestions.push(`You have ${pendingTasks.length} pending task(s). Start with one high-priority item to build momentum.`);
  }
  if (focusCur.length > 0 && focusMinutesCur < 60 && period.reportType !== 'daily') {
    suggestions.push('Try scheduling one uninterrupted 25-minute Pomodoro block each morning.');
  }
  if (upcomingItems.length > 0) {
    suggestions.push(`Prepare for "${upcomingItems[0].title}" due ${upcomingItems[0].dueYmd}.`);
  }
  if (expenseMinor > incomeMinor && incomeMinor > 0) {
    suggestions.push('Spending exceeded recorded income during this period — review your budget categories.');
  }

  return {
    uid,
    displayName,
    period,
    generatedAt: now.toISOString(),
    study: {
      available: studyCur.length > 0,
      sessionsCount: studyCur.length,
      durationMinutes: studyMinutesCur,
      syllabusMilestonesCompleted,
      ...(hasPrev ? { comparisonMinutes: makeComparison(studyMinutesCur, studyMinutesPrev, 'min') } : {}),
    },
    tasks: {
      available: tasksDocs.length > 0,
      completedCount: completedTasksCur.length,
      pendingCount: pendingTasks.length,
      completionRatePct: totalTaskDenominator > 0 ? Math.round((completedTasksCur.length / totalTaskDenominator) * 100) : null,
      ...(hasPrev ? { comparisonCompleted: makeComparison(completedTasksCur.length, completedTasksPrev.length) } : {}),
    },
    focus: {
      available: focusCur.length > 0,
      sessionsCount: focusCur.length,
      focusMinutes: focusMinutesCur,
      pomodoroCompleted,
      ...(hasPrev ? { comparisonMinutes: makeComparison(focusMinutesCur, focusMinutesPrev, 'min') } : {}),
    },
    rpg: {
      available: xpCur.length > 0 || gamificationDoc !== null,
      xpEarned: xpEarnedCur,
      level,
      achievementsUnlocked,
      missionsCompleted,
      ...(hasPrev ? { comparisonXp: makeComparison(xpEarnedCur, xpEarnedPrev, 'XP') } : {}),
    },
    fitness: {
      available: workoutsCur.length > 0,
      workoutsCompleted: workoutsCur.length,
      activeMinutes,
      caloriesBurned,
    },
    finance: {
      available: incomeCur.length > 0 || expenseCur.length > 0,
      currency,
      incomeMinor,
      expenseMinor,
      netMinor: incomeMinor - expenseMinor,
      budgetUsedPct: incomeMinor > 0 ? Math.round((expenseMinor / incomeMinor) * 100) : null,
      ...(hasPrev ? { comparisonExpenseMinor: makeComparison(expenseMinor, expensePrevMinor) } : {}),
    },
    reputation: {
      available: repCurrent !== null || repDelta !== 0,
      currentScore: repCurrent,
      delta: repDelta,
    },
    upcoming: {
      available: upcomingItems.length > 0,
      items: upcomingItems.slice(0, 6),
    },
    unfinishedGoals: pendingTasks.slice(0, 5).map((t) => String(t.title || 'Untitled task')),
    suggestions,
  };
}

/**
 * Renders responsive branded FocusFlow HTML + plain-text email report.
 * Never fabricates missing metrics; never includes tokens, passwords, or secrets.
 */
export function renderDigestEmail(data: UserDigestReportData): {
  templateKey: EmailTemplateKey;
  subject: string;
  htmlBody: string;
  textBody: string;
  deepLinkUrl: string;
} {
  const baseUrl = (process.env.APP_PUBLIC_URL || 'https://focus-flow-by-atif.vercel.app').replace(/\/+$/, '');
  const titleMap: Record<DigestReportType, string> = {
    daily: 'Daily Report',
    weekly: 'Weekly Report',
    monthly: 'Monthly Report',
  };
  const templateKey: EmailTemplateKey = `${data.period.reportType}_digest`;
  const heading = titleMap[data.period.reportType];
  const subject = `[FocusFlow ${heading}] ${data.period.label}`;
  const deepLinkUrl = `${baseUrl}/?tab=analytics#analytics`;

  const row = (label: string, value: string, hint?: string) => `
    <tr>
      <td style="padding:10px 0;border-bottom:1px solid #1f2937;color:#94a3b8;font-size:13px;">${escapeHtml(label)}</td>
      <td style="padding:10px 0;border-bottom:1px solid #1f2937;color:#f8fafc;font-size:13px;font-weight:600;text-align:right;">
        ${escapeHtml(value)}${hint ? `<div style="font-size:11px;font-weight:400;color:#38bdf8;">${escapeHtml(hint)}</div>` : ''}
      </td>
    </tr>`;

  const unavailable = 'No data recorded for this period';

  const htmlRows = [
    row(
      'Study',
      data.study.available ? `${data.study.sessionsCount} session(s) · ${data.study.durationMinutes} min` : unavailable,
      data.study.available && data.study.comparisonMinutes ? data.study.comparisonMinutes.deltaLabel : undefined
    ),
    row(
      'Tasks',
      data.tasks.available
        ? `${data.tasks.completedCount} completed · ${data.tasks.pendingCount} pending${data.tasks.completionRatePct !== null ? ` (${data.tasks.completionRatePct}%)` : ''}`
        : unavailable,
      data.tasks.available && data.tasks.comparisonCompleted ? data.tasks.comparisonCompleted.deltaLabel : undefined
    ),
    row(
      'Focus & Pomodoro',
      data.focus.available ? `${data.focus.focusMinutes} min · ${data.focus.pomodoroCompleted} completed` : unavailable,
      data.focus.available && data.focus.comparisonMinutes ? data.focus.comparisonMinutes.deltaLabel : undefined
    ),
    row(
      'RPG & XP',
      data.rpg.available
        ? `+${data.rpg.xpEarned} XP${data.rpg.level !== null ? ` · Level ${data.rpg.level}` : ''}${data.rpg.missionsCompleted ? ` · ${data.rpg.missionsCompleted} mission(s)` : ''}`
        : unavailable,
      data.rpg.available && data.rpg.comparisonXp ? data.rpg.comparisonXp.deltaLabel : undefined
    ),
    row(
      'Reputation',
      data.reputation.available
        ? `${data.reputation.currentScore !== null ? data.reputation.currentScore : '—'} (${data.reputation.delta >= 0 ? '+' : ''}${data.reputation.delta})`
        : unavailable
    ),
    row(
      'Fitness & Health',
      data.fitness.available
        ? `${data.fitness.workoutsCompleted} workout(s) · ${data.fitness.activeMinutes} min${data.fitness.caloriesBurned !== null ? ` · ${data.fitness.caloriesBurned} kcal` : ''}`
        : unavailable
    ),
    row(
      'Finance Summary',
      data.finance.available
        ? `In: ${formatMoneyMinor(data.finance.incomeMinor, data.finance.currency)} · Out: ${formatMoneyMinor(data.finance.expenseMinor, data.finance.currency)} · Net: ${formatMoneyMinor(data.finance.netMinor, data.finance.currency)}`
        : unavailable
    ),
  ].join('');

  const upcomingHtml = data.upcoming.available
    ? `<div style="margin-top:20px;">
        <div style="font-size:12px;text-transform:uppercase;letter-spacing:0.06em;color:#38bdf8;font-weight:700;margin-bottom:8px;">Upcoming &amp; Reminders</div>
        ${data.upcoming.items
          .map(
            (i) =>
              `<div style="font-size:13px;color:#cbd5e1;padding:4px 0;">• <strong>${escapeHtml(i.kind)}:</strong> ${escapeHtml(i.title)} <span style="color:#94a3b8;">(${escapeHtml(i.dueYmd)})</span></div>`
          )
          .join('')}
      </div>`
    : '';

  const suggestionsHtml =
    data.suggestions.length > 0
      ? `<div style="margin-top:20px;padding:12px 14px;border-radius:10px;background:#1e293b;">
          <div style="font-size:12px;text-transform:uppercase;letter-spacing:0.06em;color:#38bdf8;font-weight:700;margin-bottom:6px;">Insights From Your Activity</div>
          ${data.suggestions.map((s) => `<div style="font-size:12px;color:#e2e8f0;padding:3px 0;">• ${escapeHtml(s)}</div>`).join('')}
        </div>`
      : '';

  const htmlBody = `<!doctype html>
<html lang="en">
<body style="margin:0;padding:24px;background:#0f172a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#e2e8f0;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;background:#111827;border:1px solid #1f2937;border-radius:16px;overflow:hidden;">
    <tr>
      <td style="padding:22px 24px;background:linear-gradient(135deg,#0f172a,#1e293b);border-bottom:1px solid #1f2937;">
        <div style="font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:#38bdf8;font-weight:700;">FocusFlow ${escapeHtml(heading)}</div>
        <h1 style="margin:6px 0 2px;font-size:20px;color:#f8fafc;">Hi ${escapeHtml(data.displayName)}</h1>
        <div style="font-size:12px;color:#94a3b8;">Period: ${escapeHtml(data.period.label)} (${escapeHtml(data.period.timezone)})</div>
      </td>
    </tr>
    <tr>
      <td style="padding:20px 24px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0">${htmlRows}</table>
        ${upcomingHtml}
        ${suggestionsHtml}
        <div style="margin-top:24px;">
          <a href="${escapeHtml(deepLinkUrl)}" style="display:inline-block;padding:10px 18px;background:#0ea5e9;color:#0f172a;text-decoration:none;border-radius:8px;font-weight:700;font-size:13px;">Open FocusFlow Analytics</a>
        </div>
      </td>
    </tr>
    <tr>
      <td style="padding:14px 24px;border-top:1px solid #1f2937;font-size:11px;color:#64748b;">
        This report contains only your authorized FocusFlow account data. Manage Daily, Weekly, and Monthly email reports in Settings → Notifications.
      </td>
    </tr>
  </table>
</body>
</html>`;

  const textLines = [
    `FOCUSFLOW ${heading.toUpperCase()} — ${data.period.label} (${data.period.timezone})`,
    `Hi ${data.displayName},`,
    '',
    `Study: ${data.study.available ? `${data.study.sessionsCount} session(s), ${data.study.durationMinutes} min` : unavailable}`,
    `Tasks: ${data.tasks.available ? `${data.tasks.completedCount} completed, ${data.tasks.pendingCount} pending` : unavailable}`,
    `Focus & Pomodoro: ${data.focus.available ? `${data.focus.focusMinutes} min, ${data.focus.pomodoroCompleted} completed` : unavailable}`,
    `RPG & XP: ${data.rpg.available ? `+${data.rpg.xpEarned} XP${data.rpg.level !== null ? `, Level ${data.rpg.level}` : ''}` : unavailable}`,
    `Reputation: ${data.reputation.available ? `${data.reputation.currentScore ?? '—'} (${data.reputation.delta >= 0 ? '+' : ''}${data.reputation.delta})` : unavailable}`,
    `Fitness & Health: ${data.fitness.available ? `${data.fitness.workoutsCompleted} workout(s), ${data.fitness.activeMinutes} min` : unavailable}`,
    `Finance: ${data.finance.available ? `In ${formatMoneyMinor(data.finance.incomeMinor, data.finance.currency)}, Out ${formatMoneyMinor(data.finance.expenseMinor, data.finance.currency)}` : unavailable}`,
    '',
    ...(data.upcoming.available
      ? ['Upcoming:', ...data.upcoming.items.map((i) => `- ${i.kind}: ${i.title} (${i.dueYmd})`), '']
      : []),
    ...(data.suggestions.length > 0 ? ['Suggestions:', ...data.suggestions.map((s) => `- ${s}`), ''] : []),
    `Open FocusFlow: ${deepLinkUrl}`,
    'Manage report preferences in Settings -> Notifications.',
  ];

  return {
    templateKey,
    subject,
    htmlBody,
    textBody: textLines.join('\n'),
    deepLinkUrl,
  };
}

/**
 * Sends a single user's digest report for the given period using the durable EmailNotificationService outbox.
 * Independent of FCM push subscriptions. Strictly enforces verified email & user preferences.
 */
export async function dispatchUserEmailDigest(params: {
  uid: string;
  reportType: DigestReportType;
  deps?: EmailDigestDeps;
}): Promise<{ status: EmailDeliveryStatus | 'skipped_disabled_or_deleted'; deduped: boolean; periodKey?: string }> {
  const { uid, reportType } = params;
  const deps = params.deps ?? {};
  const now = deps.now ?? new Date();
  const db = deps.db !== undefined ? deps.db : hasServiceAccountCredentials() ? getAdminFirestore() : null;
  const emailSvc = deps.emailService ?? emailNotificationService;
  const lookupUser = deps.lookupUser ?? lookupFirebaseUserWithServiceAccount;

  if (!uid || uid.startsWith('gst_')) {
    return { status: 'skipped_disabled_or_deleted', deduped: false };
  }
  if (!db) {
    return { status: 'skipped_unconfigured', deduped: false };
  }

  // Verify user account still exists and is not disabled/deleted
  const authUser = await lookupUser(uid).catch(() => null);
  if (!authUser || authUser.disabled) {
    return { status: 'skipped_disabled_or_deleted', deduped: false };
  }
  if (!authUser.email || !authUser.emailVerified) {
    return { status: 'skipped_unverified', deduped: false };
  }

  // Read user doc for display name & timezone (strictly scoped to users/{uid})
  const userSnap = await db.collection('users').doc(uid).get().catch(() => null);
  if (!userSnap || !userSnap.exists) {
    return { status: 'skipped_disabled_or_deleted', deduped: false };
  }
  const userData = (userSnap.data() || {}) as Record<string, unknown>;
  const prefs = deps.getPreferences
    ? await deps.getPreferences(uid, db)
    : await db
        .collection('users')
        .doc(uid)
        .collection('notificationPreferences')
        .doc('default')
        .get()
        .then((s) => normalizeSmartNotificationPreferences(s.exists ? s.data() : null, String(userData.timezone || DEFAULT_TIMEZONE)))
        .catch(() => normalizeSmartNotificationPreferences(null, String(userData.timezone || DEFAULT_TIMEZONE)));

  const prefEnabled =
    reportType === 'daily'
      ? prefs.emailDigest.dailyReport
      : reportType === 'weekly'
        ? prefs.emailDigest.weeklyReport
        : prefs.emailDigest.monthlyReport;

  const userTimezone = normalizeTimezone(
    typeof userData.timezone === 'string' && userData.timezone.trim()
      ? userData.timezone
      : prefs.quietHours?.timezone || DEFAULT_TIMEZONE
  );
  const period = resolveCompletedPeriodBounds(reportType, now, userTimezone);

  if (!prefs.masterEmailEnabled || !prefEnabled) {
    return { status: 'skipped_preference', deduped: false, periodKey: period.periodKey };
  }

  const reportData = await aggregateUserDigestData({
    db,
    uid,
    displayName: typeof userData.displayName === 'string' ? userData.displayName : typeof userData.name === 'string' ? userData.name : 'FocusFlow Member',
    period,
    now,
  });

  const rendered = renderDigestEmail(reportData);
  const uidHash = crypto.createHash('sha256').update(uid).digest('hex').slice(0, 16);
  const idempotencyKey = `email_digest:${reportType}:${period.periodKey}:u_${uidHash}`;
  const res = await emailSvc.sendEmail({
    ownerUid: uid,
    toEmail: authUser.email,
    emailVerified: true,
    templateKey: rendered.templateKey,
    context: {
      title: rendered.subject,
      message: `Your FocusFlow ${reportType} report for ${period.label}.`,
      deepLinkUrl: rendered.deepLinkUrl,
    },
    preRendered: {
      subject: rendered.subject,
      htmlBody: rendered.htmlBody,
      textBody: rendered.textBody,
      deepLinkUrl: rendered.deepLinkUrl,
    },
    idempotencyKey,
    mandatory: false,
    emailEnabled: prefs.masterEmailEnabled,
    categoryEmailEnabled: prefEnabled,
    now,
  });

  return { status: res.status, deduped: res.deduped, periodKey: period.periodKey };
}

/**
 * Paginated all-user sweep for Daily, Weekly, or Monthly email reports.
 * Uses cursor-based Firestore pagination so large populations process reliably without dropping users.
 * Never checks FCM registration status — users without push subscriptions still receive reports.
 */
export async function runEmailDigestSweep(params: {
  reportType: DigestReportType;
  pageSize?: number;
  maxUsers?: number;
  startAfterUid?: string | null;
  deps?: EmailDigestDeps;
}): Promise<EmailDigestSweepResult> {
  const { reportType } = params;
  const deps = params.deps ?? {};
  const now = deps.now ?? new Date();
  const startedAt = now.toISOString();
  const db = deps.db !== undefined ? deps.db : hasServiceAccountCredentials() ? getAdminFirestore() : null;

  const result: EmailDigestSweepResult = {
    reportType,
    startedAt,
    completedAt: startedAt,
    usersScanned: 0,
    eligibleUsers: 0,
    sent: 0,
    deduped: 0,
    skippedUnverified: 0,
    skippedPreference: 0,
    skippedUnconfigured: 0,
    skippedDisabledOrDeleted: 0,
    failed: 0,
    hasMore: false,
    nextCursor: null,
  };

  if (!db) {
    result.completedAt = new Date().toISOString();
    return result;
  }

  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 50));
  const maxUsers = Math.max(pageSize, params.maxUsers ?? 500);
  let cursorUid: string | null = params.startAfterUid ?? null;

  // Recover cursor from persisted state if none passed
  if (cursorUid === null) {
    const stateSnap = await db
      .collection('_system_email_digest_state')
      .doc(reportType)
      .get()
      .catch(() => null);
    if (stateSnap?.exists) {
      const sData = stateSnap.data() as Record<string, unknown>;
      if (typeof sData.nextCursor === 'string' && sData.nextCursor) {
        cursorUid = sData.nextCursor;
      }
    }
  }

  while (result.usersScanned < maxUsers) {
    const remaining = maxUsers - result.usersScanned;
    const take = Math.min(pageSize, remaining);
    let q = db.collection('users').orderBy('__name__').limit(take);
    if (cursorUid) {
      q = q.startAfter(cursorUid);
    }
    const snap = await q.get();
    if (snap.empty) {
      cursorUid = null;
      result.hasMore = false;
      result.nextCursor = null;
      break;
    }

    for (const doc of snap.docs) {
      result.usersScanned++;
      cursorUid = doc.id;
      try {
        const res = await dispatchUserEmailDigest({ uid: doc.id, reportType, deps });
        if (res.deduped) {
          result.deduped++;
        } else if (res.status === 'sent') {
          result.eligibleUsers++;
          result.sent++;
        } else if (res.status === 'skipped_unverified') {
          result.skippedUnverified++;
        } else if (res.status === 'skipped_preference') {
          result.skippedPreference++;
        } else if (res.status === 'skipped_unconfigured') {
          result.eligibleUsers++;
          result.skippedUnconfigured++;
        } else if (res.status === 'skipped_disabled_or_deleted') {
          result.skippedDisabledOrDeleted++;
        } else if (res.status === 'failed' || res.status === 'queued') {
          result.eligibleUsers++;
          result.failed++;
        }
      } catch {
        result.failed++;
      }
    }

    if (snap.docs.length < take) {
      cursorUid = null;
      result.hasMore = false;
      result.nextCursor = null;
      break;
    }
    result.hasMore = true;
    result.nextCursor = cursorUid;
  }

  result.completedAt = new Date().toISOString();
  await db
    .collection('_system_email_digest_state')
    .doc(reportType)
    .set(
      {
        reportType,
        nextCursor: result.hasMore ? result.nextCursor : null,
        lastRunStartedAt: result.startedAt,
        lastRunCompletedAt: result.completedAt,
        lastUsersScanned: result.usersScanned,
        lastSent: result.sent,
        lastFailed: result.failed,
      },
      { merge: true }
    )
    .catch(() => {});

  return result;
}
