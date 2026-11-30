/**
 * FocusFlow & Finance — 1-Click Full Workspace JSON Backup & Restore (100% Zero-AI)
 *
 * Captures ALL localStorage feature keys (Gaming Zone, Home Workout, Important Tasks,
 * Study Attendance & SGPA, Quick Capture Scratchpad, Sidebar prefs, Tactile Audio)
 * alongside verified Workspace collections in a single portable JSON file.
 */

import { api } from './api.ts';
import { getTodayDateString } from './dateTime.ts';

export interface FullWorkspaceBackupPayload {
  schema: 'focusflow_full_backup_v2';
  exportedAt: string;
  localStorageSnapshot: Record<string, string>;
  fullApiBackup?: Record<string, unknown>;
  workspaceData: {
    tasks: unknown[];
    incomes: unknown[];
    expenses: unknown[];
    incomeTransactions?: unknown[];
    expenseTransactions?: unknown[];
    bills: unknown[];
    envelopes: unknown[];
    subscriptions: unknown[];
    habits: unknown[];
    timeBlocks: unknown[];
    studySubjects: unknown[];
    studyTopics: unknown[];
    studyExams: unknown[];
  };
}

const INCLUDED_LOCAL_PREFIXES = [
  'ff_gaming_zone_',
  'ff_home_workout_',
  'ff_fitness_store_',
  'ff_important_tasks_',
  'ff_study_attendance_gpa_',
  'ff_study_gpa_profile_',
  'ff_quick_scratchpad_',
  'ff_quick_capture_',
  'ff_sidebar_collapsed_',
  'ff_tactile_sfx_',
  'ff_career_os_',
  'ff_nightly_journal_',
  'ff_90day_goals_',
  'ff_cloze_note_',
  'ff_playlist_book_',
  'ff_concept_mindmap_',
  'ff_snippet_vault_',
  'ff_multistage_routines_',
  'ff_reusable_checklists_',
  'ff_impulse_wishlist_',
  'ff_impulse_daily_budget_',
  'ff_gadget_warranty_',
  'ff_debt_simulator_',
  'ff_split_ledger_',
  'ff_my_upi_id_',
  'ff_sub_audit_unused_',
];

export async function exportFullWorkspaceBackupJson(): Promise<{
  filename: string;
  localKeysCount: number;
  totalRecordsCount: number;
}> {
  const [
    tasks,
    incomes,
    expenses,
    bills,
    envelopes,
    subscriptions,
    habits,
    timeBlocks,
    studySubjects,
    studyTopics,
    studyExams,
  ] = await Promise.all([
    api.getTasks().catch(() => []),
    api.getIncomes().catch(() => []),
    api.getExpenses().catch(() => []),
    api.getBills('ALL').catch(() => []),
    api.getEnvelopes().catch(() => []),
    api.getSubscriptions().catch(() => []),
    api.getHabits().catch(() => []),
    api.getTimeBlocks().catch(() => []),
    api.getStudySubjects().catch(() => []),
    api.getStudyTopics().catch(() => []),
    api.getStudyExams().catch(() => []),
  ]);

  const fullApiBackup = await api.exportBackup().catch(() => null);

  const localStorageSnapshot: Record<string, string> = {};
  if (typeof window !== 'undefined' && window.localStorage) {
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (!k) continue;
      if (INCLUDED_LOCAL_PREFIXES.some((prefix) => k.startsWith(prefix))) {
        const val = window.localStorage.getItem(k);
        if (val !== null) localStorageSnapshot[k] = val;
      }
    }
  }

  const payload: FullWorkspaceBackupPayload = {
    schema: 'focusflow_full_backup_v2',
    exportedAt: new Date().toISOString(),
    localStorageSnapshot,
    ...(fullApiBackup ? { fullApiBackup: fullApiBackup as unknown as Record<string, unknown> } : {}),
    workspaceData: {
      tasks,
      incomes,
      expenses,
      incomeTransactions: incomes,
      expenseTransactions: expenses,
      bills,
      envelopes,
      subscriptions,
      habits,
      timeBlocks,
      studySubjects,
      studyTopics,
      studyExams,
    },
  };

  const json = JSON.stringify(payload, null, 2);
  const dateStamp = getTodayDateString();
  const filename = `focusflow-full-backup-${dateStamp}.json`;

  const blob = new Blob([json], { type: 'application/json;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  const totalRecordsCount =
    tasks.length +
    incomes.length +
    expenses.length +
    bills.length +
    envelopes.length +
    subscriptions.length +
    habits.length +
    timeBlocks.length +
    studySubjects.length +
    studyTopics.length +
    studyExams.length;

  return {
    filename,
    localKeysCount: Object.keys(localStorageSnapshot).length,
    totalRecordsCount,
  };
}

export async function restoreFullWorkspaceBackupJson(
  jsonText: string
): Promise<{ restoredLocalKeys: number; restoredRecords: number }> {
  let parsed: Partial<FullWorkspaceBackupPayload>;
  try {
    parsed = JSON.parse(jsonText) as Partial<FullWorkspaceBackupPayload>;
  } catch {
    throw new Error('Corrupt backup file: could not parse JSON.');
  }
  if (parsed.schema !== 'focusflow_full_backup_v2' && !parsed.localStorageSnapshot && !parsed.workspaceData) {
    throw new Error('Invalid FocusFlow backup file format.');
  }

  let restoredLocalKeys = 0;
  if (parsed.localStorageSnapshot && typeof window !== 'undefined' && window.localStorage) {
    for (const [key, value] of Object.entries(parsed.localStorageSnapshot)) {
      if (
        typeof value === 'string' &&
        INCLUDED_LOCAL_PREFIXES.some((prefix) => key.startsWith(prefix))
      ) {
        try {
          window.localStorage.setItem(key, value);
          restoredLocalKeys++;
        } catch {
          // Skip keys if localStorage quota is exceeded
        }
      }
    }
  }

  let restoredRecords = 0;
  const wd = parsed.workspaceData;
  const restoreSource = (parsed.fullApiBackup || wd) as Record<string, unknown> | undefined;
  if (restoreSource) {
    const normalizedPayload: Record<string, any> = {
      ...restoreSource,
      incomeTransactions: restoreSource.incomeTransactions ?? restoreSource.incomes ?? [],
      expenseTransactions: restoreSource.expenseTransactions ?? restoreSource.expenses ?? [],
    };
    try {
      const bulkRes = await api.restoreBackup(normalizedPayload);
      for (const count of Object.values(bulkRes?.counts || {})) {
        restoredRecords += Number(count || 0);
      }
    } catch {
      // Fallback to individual entity restores if bulk restore fails
      const tryRestore = async <T,>(items: unknown, fn: (item: T) => Promise<unknown>) => {
        if (!Array.isArray(items)) return;
        for (const item of items as T[]) {
          try {
            await fn(item);
            restoredRecords++;
          } catch {
            // ignore individual failure
          }
        }
      };
      await tryRestore(normalizedPayload.tasks, (t: any) => api.createTask(t));
      await tryRestore(normalizedPayload.incomeTransactions, (inc: any) => api.createIncome(inc));
      await tryRestore(normalizedPayload.expenseTransactions, (exp: any) => api.createExpense(exp));
      await tryRestore(normalizedPayload.bills, (b: any) => api.createBill(b));
      await tryRestore(normalizedPayload.envelopes, (env: any) => api.createEnvelope(env));
      await tryRestore(normalizedPayload.subscriptions, (sub: any) => api.createSubscription(sub));
      await tryRestore(normalizedPayload.habits, (h: any) => api.createHabit(h));
      await tryRestore(normalizedPayload.timeBlocks, (tb: any) => api.createTimeBlock(tb));
      await tryRestore(normalizedPayload.studyExams, (ex: any) => api.saveStudyExam(ex));
      await tryRestore(normalizedPayload.studySubjects, (s: any) => api.saveStudySubject(s));
      await tryRestore(normalizedPayload.studyTopics, (t: any) => api.saveStudyTopic(t));
    }
  }

  return { restoredLocalKeys, restoredRecords };
}
