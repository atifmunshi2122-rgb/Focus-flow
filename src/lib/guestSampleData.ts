import { addDays, getTodayDateString } from './dateTime.ts';
import type {
  Bill,
  BudgetEnvelope,
  ExpenseTransaction,
  FocusSession,
  Habit,
  IncomeTransaction,
  SavingsGoal,
  Task,
} from '../types/index.ts';

const GUEST_SESSION_KEY = 'ff_demo_session_id';
const SAMPLE_FLAG_KEY = 'ff_guest_sample_seeded_v1';

function getGuestSessionId(): string {
  if (typeof window === 'undefined' || !window.localStorage) return 'gst_demo';
  const existing = window.localStorage.getItem(GUEST_SESSION_KEY);
  if (existing) return existing;
  const created = `gst_${Date.now().toString(36)}_local`;
  window.localStorage.setItem(GUEST_SESSION_KEY, created);
  return created;
}

function readGuestBucket<T>(sessionId: string, bucket: string, fallback: T): T {
  if (typeof window === 'undefined' || !window.localStorage) return fallback;
  try {
    const raw = window.localStorage.getItem(`ff_guest_v2_${sessionId}_${bucket}`);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeGuestBucket<T>(sessionId: string, bucket: string, value: T): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(`ff_guest_v2_${sessionId}_${bucket}`, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

export function isGuestSampleDataLoaded(): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  return window.localStorage.getItem(SAMPLE_FLAG_KEY) === '1';
}

/**
 * Populates deterministic local-only sample data for Guest Mode across Tasks, Habits,
 * Focus Sessions, and Finance (Income, Expenses, Bills, Envelopes, Savings Goals).
 * Never touches signed-in Firestore collections.
 */
export function loadGuestSampleData(timeZone?: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const sessionId = getGuestSessionId();
  const today = getTodayDateString(timeZone);
  const monthKey = today.slice(0, 7);
  const yesterday = addDays(today, -1);
  const twoDaysAgo = addDays(today, -2);
  const nextWeek = addDays(today, 5);
  const nowIso = new Date().toISOString();

  const sampleTasks: Task[] = [
    {
      id: 'sample_task_1',
      userId: sessionId,
      title: 'Revise DBMS Normalization & B+ Trees',
      description: 'Sample academic task — 2 Pomodoro sprints',
      priority: 'high',
      status: 'todo',
      estimatedPomodoros: 2,
      completedPomodoros: 1,
      dueDate: today,
      category: 'Study',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'sample_task_2',
      userId: sessionId,
      title: 'Solve 3 Graph BFS/DFS Problems',
      description: 'Sample DSA prep task',
      priority: 'medium',
      status: 'todo',
      estimatedPomodoros: 2,
      completedPomodoros: 0,
      dueDate: addDays(today, 1),
      category: 'Career',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'sample_task_3',
      userId: sessionId,
      title: 'Reconcile Monthly Hostel & Mess Budget',
      description: 'Sample finance checklist item',
      priority: 'low',
      status: 'completed',
      estimatedPomodoros: 1,
      completedPomodoros: 1,
      dueDate: yesterday,
      category: 'Finance',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const sampleHabits: Habit[] = [
    {
      id: 'sample_habit_1',
      userId: sessionId,
      title: 'Deep Study (50m+)',
      frequency: 'daily',
      category: 'Study',
      targetDaysPerWeek: 7,
      completedDates: [twoDaysAgo, yesterday, today],
      bestStreakDays: 3,
      color: '#6366f1',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'sample_habit_2',
      userId: sessionId,
      title: 'Zero Impulse Spend Day',
      frequency: 'daily',
      category: 'Finance',
      targetDaysPerWeek: 6,
      completedDates: [twoDaysAgo, today],
      bestStreakDays: 2,
      color: '#10b981',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const sampleSessions: FocusSession[] = [
    {
      id: 'sample_focus_1',
      userId: sessionId,
      taskId: 'sample_task_1',
      mode: 'work',
      durationMinutes: 50,
      durationSeconds: 3000,
      completed: true,
      startedAt: nowIso,
      endedAt: nowIso,
    },
    {
      id: 'sample_focus_2',
      userId: sessionId,
      taskId: 'sample_task_2',
      mode: 'work',
      durationMinutes: 25,
      durationSeconds: 1500,
      completed: true,
      startedAt: `${yesterday}T10:00:00.000Z`,
      endedAt: `${yesterday}T10:25:00.000Z`,
    },
  ];

  const sampleIncomes: IncomeTransaction[] = [
    {
      id: 'sample_inc_1',
      userId: sessionId,
      source: 'Monthly Allowance',
      category: 'Allowance',
      amountPaise: 1500000, // ₹15,000
      date: `${monthKey}-01`,
      notes: 'Sample monthly allowance',
      createdAt: nowIso,
    },
  ];

  const sampleExpenses: ExpenseTransaction[] = [
    {
      id: 'sample_exp_1',
      userId: sessionId,
      type: 'variable',
      billId: null,
      categoryId: 'cat_food',
      categoryName: 'Food & Dining',
      amountPaise: 24000, // ₹240
      date: today,
      description: 'Campus Canteen Lunch',
      paymentMethod: 'upi_bank',
      notes: 'Sample expense',
      createdAt: nowIso,
    },
    {
      id: 'sample_exp_2',
      userId: sessionId,
      type: 'variable',
      billId: null,
      categoryId: 'cat_transport',
      categoryName: 'Transport',
      amountPaise: 12000, // ₹120
      date: yesterday,
      description: 'Metro & Auto Commute',
      paymentMethod: 'upi_bank',
      notes: 'Sample expense',
      createdAt: nowIso,
    },
  ];

  const sampleBills: Bill[] = [
    {
      id: 'sample_bill_1',
      userId: sessionId,
      recurringExpenseId: null,
      name: 'Broadband & Mobile Plan',
      categoryId: 'cat_housing',
      amountPaise: 79900, // ₹799
      dueDate: nextWeek,
      status: 'UNPAID',
      paymentDate: null,
      periodKey: monthKey,
      notes: 'Sample recurring bill',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const sampleEnvelopes: BudgetEnvelope[] = [
    {
      id: 'sample_env_1',
      userId: sessionId,
      name: 'Food & Dining',
      categoryId: 'cat_food',
      allocatedPaise: 450000,
      monthKey,
      color: '#f59e0b',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'sample_env_2',
      userId: sessionId,
      name: 'Transport & Commute',
      categoryId: 'cat_transport',
      allocatedPaise: 150000,
      monthKey,
      color: '#0ea5e9',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const sampleGoals: SavingsGoal[] = [
    {
      id: 'sample_goal_1',
      userId: sessionId,
      title: 'Emergency Buffer',
      targetPaise: 2500000,
      savedPaise: 650000,
      targetDate: addDays(today, 90),
      color: '#10b981',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const mergeById = <T extends { id: string }>(existing: T[], incoming: T[]): T[] => {
    const filtered = existing.filter((x) => !x.id.startsWith('sample_'));
    return [...incoming, ...filtered];
  };

  writeGuestBucket(sessionId, 'tasks', mergeById(readGuestBucket<Task[]>(sessionId, 'tasks', []), sampleTasks));
  writeGuestBucket(sessionId, 'habits', mergeById(readGuestBucket<Habit[]>(sessionId, 'habits', []), sampleHabits));
  writeGuestBucket(
    sessionId,
    'focus_sessions',
    mergeById(readGuestBucket<FocusSession[]>(sessionId, 'focus_sessions', []), sampleSessions)
  );
  writeGuestBucket(
    sessionId,
    'income',
    mergeById(readGuestBucket<IncomeTransaction[]>(sessionId, 'income', []), sampleIncomes)
  );
  writeGuestBucket(
    sessionId,
    'expenses',
    mergeById(readGuestBucket<ExpenseTransaction[]>(sessionId, 'expenses', []), sampleExpenses)
  );
  writeGuestBucket(sessionId, 'bills', mergeById(readGuestBucket<Bill[]>(sessionId, 'bills', []), sampleBills));
  writeGuestBucket(
    sessionId,
    'envelopes',
    mergeById(readGuestBucket<BudgetEnvelope[]>(sessionId, 'envelopes', []), sampleEnvelopes)
  );
  writeGuestBucket(
    sessionId,
    'savings_goals',
    mergeById(readGuestBucket<SavingsGoal[]>(sessionId, 'savings_goals', []), sampleGoals)
  );

  window.localStorage.setItem(SAMPLE_FLAG_KEY, '1');
}

export function clearGuestSampleData(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const sessionId = getGuestSessionId();
  const buckets = [
    'tasks',
    'habits',
    'focus_sessions',
    'income',
    'expenses',
    'bills',
    'envelopes',
    'savings_goals',
  ];
  for (const b of buckets) {
    const existing = readGuestBucket<Array<{ id?: string }>>(sessionId, b, []);
    const cleaned = existing.filter((item) => !String(item?.id || '').startsWith('sample_'));
    writeGuestBucket(sessionId, b, cleaned);
  }
  window.localStorage.removeItem(SAMPLE_FLAG_KEY);
}
