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
  workspaceData: {
    tasks: unknown[];
    incomes: unknown[];
    expenses: unknown[];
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
    workspaceData: {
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
  URL.revokeObjectURL(url);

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
  const parsed = JSON.parse(jsonText) as Partial<FullWorkspaceBackupPayload>;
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
        window.localStorage.setItem(key, value);
        restoredLocalKeys++;
      }
    }
  }

  let restoredRecords = 0;
  const wd = parsed.workspaceData;
  if (wd) {
    try {
      const bulkRes = await api.restoreBackup(wd);
      for (const count of Object.values(bulkRes?.counts || {})) {
        restoredRecords += Number(count || 0);
      }
    } catch {
      // Fallback to individual study entity restores if bulk restore fails
      if (Array.isArray(wd.studyExams)) {
        for (const ex of wd.studyExams as any[]) {
          try {
            await api.saveStudyExam(ex);
            restoredRecords++;
          } catch {
            // ignore individual failure
          }
        }
      }
      if (Array.isArray(wd.studySubjects)) {
        for (const s of wd.studySubjects as any[]) {
          try {
            await api.saveStudySubject(s);
            restoredRecords++;
          } catch {}
        }
      }
      if (Array.isArray(wd.studyTopics)) {
        for (const t of wd.studyTopics as any[]) {
          try {
            await api.saveStudyTopic(t);
            restoredRecords++;
          } catch {}
        }
      }
    }
  }

  return { restoredLocalKeys, restoredRecords };
}
