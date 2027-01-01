/**
 * FocusFlow & Finance — 1-Click Full Workspace JSON Backup & Restore (100% Zero-AI)
 *
 * Captures ALL localStorage feature keys (Gaming Zone, Home Workout, Important Tasks,
 * Study Attendance & SGPA, Quick Capture Scratchpad, Sidebar prefs, Tactile Audio)
 * alongside verified Workspace collections in a single portable JSON file.
 */

import { api } from './api.ts';
import { auth } from './firebase.ts';
import { computeBackupDiff, type BackupDiffSummary } from './backupDiffEngine.ts';
import { getTodayDateString } from './dateTime.ts';

export interface WorkspaceBackupManifest {
  schemaVersion: 2;
  exportedAt: string;
  ownerUid: string;
  categories: string[];
  recordCounts: Record<string, number>;
  checksum: string;
  completenessStatus: 'complete' | 'incomplete';
  unavailableCategories: string[];
  memoryBackupPolicy: 'excluded_use_encrypted_memory_backup';
}

export interface FullWorkspaceBackupPayload {
  schema: 'focusflow_full_backup_v2';
  exportedAt: string;
  manifest?: WorkspaceBackupManifest;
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
  // P0 College, Routine, Class Outcomes & Life OS keys
  'focusflow:college_schedule:',
  'focusflow:personal_routine:',
  'focusflow:class_outcomes:',
  'ff_life_os_prefs_v1_',
  'ff_daily_mission_goals_v1_',
  'ff_daily_mission_cfg_v1_',
  'ff_life_os_overrides_v1_',
  'ff_life_os_templates_v1_',
  'ff_life_os_context_v1_',
  'ff_life_os_rollout_v1_',
  'ff_health_objectives_v1_',
  'ff_maintenance_objectives_v1_',
  'ff_mission_config_v1_',
];

const BACKUP_SECRET_PATTERN =
  /(bearer\s+[a-z0-9\-._~+/]+=*|sk-[a-z0-9]{16,}|aiza[0-9a-z\-_]{20,}|ghp_[a-z0-9]{20,}|"accessToken"|"refreshToken")/i;

function computeBackupChecksum(input: unknown): string {
  const s = JSON.stringify(input);
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export function buildWorkspaceBackupManifest(
  ownerUid: string,
  localStorageSnapshot: Record<string, string>,
  workspaceData: FullWorkspaceBackupPayload['workspaceData'],
  unavailableCategories: string[] = [],
  exportedAt = new Date().toISOString(),
  fullApiBackup?: Record<string, unknown> | null
): WorkspaceBackupManifest {
  const recordCounts: Record<string, number> = {
    localStorageKeys: Object.keys(localStorageSnapshot).length,
    tasks: workspaceData.tasks.length,
    incomes: workspaceData.incomes.length,
    expenses: workspaceData.expenses.length,
    bills: workspaceData.bills.length,
    envelopes: workspaceData.envelopes.length,
    subscriptions: workspaceData.subscriptions.length,
    habits: workspaceData.habits.length,
    timeBlocks: workspaceData.timeBlocks.length,
    studySubjects: workspaceData.studySubjects.length,
    studyTopics: workspaceData.studyTopics.length,
    studyExams: workspaceData.studyExams.length,
  };
  const categories = Object.keys(recordCounts).filter((k) => recordCounts[k] > 0);
  const checksumInput =
    fullApiBackup !== undefined && fullApiBackup !== null
      ? { ownerUid, localStorageSnapshot, workspaceData, fullApiBackup }
      : { ownerUid, localStorageSnapshot, workspaceData };
  const checksum = computeBackupChecksum(checksumInput);
  return {
    schemaVersion: 2,
    exportedAt,
    ownerUid,
    categories,
    recordCounts,
    checksum,
    completenessStatus: unavailableCategories.length === 0 ? 'complete' : 'incomplete',
    unavailableCategories,
    memoryBackupPolicy: 'excluded_use_encrypted_memory_backup',
  };
}

export interface WorkspaceRestorePreview {
  valid: boolean;
  checksumValid: boolean;
  ownerMatches: boolean;
  localKeysCount: number;
  existingDuplicateKeys: number;
  newerLocalPreservedCount: number;
  errorReason?: string;
}

export function previewFullWorkspaceBackupRestore(
  jsonText: string,
  currentUid: string
): WorkspaceRestorePreview {
  let parsed: Partial<FullWorkspaceBackupPayload>;
  try {
    parsed = JSON.parse(jsonText) as Partial<FullWorkspaceBackupPayload>;
  } catch {
    return {
      valid: false,
      checksumValid: false,
      ownerMatches: false,
      localKeysCount: 0,
      existingDuplicateKeys: 0,
      newerLocalPreservedCount: 0,
      errorReason: 'Corrupt backup JSON.',
    };
  }
  if (parsed.schema !== 'focusflow_full_backup_v2') {
    return {
      valid: false,
      checksumValid: false,
      ownerMatches: false,
      localKeysCount: 0,
      existingDuplicateKeys: 0,
      newerLocalPreservedCount: 0,
      errorReason: 'Unsupported backup schema.',
    };
  }
  if (BACKUP_SECRET_PATTERN.test(jsonText)) {
    return {
      valid: false,
      checksumValid: false,
      ownerMatches: false,
      localKeysCount: 0,
      existingDuplicateKeys: 0,
      newerLocalPreservedCount: 0,
      errorReason: 'Backup contains disallowed secret/token patterns.',
    };
  }

  let checksumValid = true;
  let ownerMatches = true;
  if (parsed.manifest) {
    const checksumInput =
      parsed.fullApiBackup !== undefined && parsed.fullApiBackup !== null
        ? {
            ownerUid: parsed.manifest.ownerUid,
            localStorageSnapshot: parsed.localStorageSnapshot ?? {},
            workspaceData: parsed.workspaceData,
            fullApiBackup: parsed.fullApiBackup,
          }
        : {
            ownerUid: parsed.manifest.ownerUid,
            localStorageSnapshot: parsed.localStorageSnapshot ?? {},
            workspaceData: parsed.workspaceData,
          };
    const expected = computeBackupChecksum(checksumInput);
    checksumValid = expected === parsed.manifest.checksum;
    ownerMatches = !parsed.manifest.ownerUid || parsed.manifest.ownerUid === currentUid;
  }

  const snapshot = parsed.localStorageSnapshot ?? {};
  let existingDuplicateKeys = 0;
  let newerLocalPreservedCount = 0;

  if (typeof localStorage !== 'undefined') {
    for (const [k, v] of Object.entries(snapshot)) {
      const existing = localStorage.getItem(k);
      if (existing === v) {
        existingDuplicateKeys += 1;
      } else if (existing) {
        try {
          const exObj = JSON.parse(existing) as { version?: number };
          const bkObj = JSON.parse(v) as { version?: number };
          if (
            typeof exObj.version === 'number' &&
            typeof bkObj.version === 'number' &&
            exObj.version > bkObj.version
          ) {
            newerLocalPreservedCount += 1;
          }
        } catch {
          // non-JSON value
        }
      }
    }
  }

  return {
    valid: checksumValid && ownerMatches,
    checksumValid,
    ownerMatches,
    localKeysCount: Object.keys(snapshot).length,
    existingDuplicateKeys,
    newerLocalPreservedCount,
    errorReason: !checksumValid
      ? 'Checksum mismatch.'
      : !ownerMatches
      ? 'Backup owner UID does not match signed-in account.'
      : undefined,
  };
}

export interface WorkspaceRestoreDryRunReport {
  valid: boolean;
  schemaVersion: number | null;
  checksumValid: boolean;
  ownerMatches: boolean;
  categories: string[];
  localKeysCount: number;
  existingDuplicateKeys: number;
  newerLocalPreservedCount: number;
  invalidRecordsCount: number;
  diff: BackupDiffSummary;
  errorReason?: string;
}

/**
 * Non-destructive restore dry-run: validates backup integrity, schema version,
 * ownership, and computes collection-level diffs without modifying any user data.
 */
export function previewFullWorkspaceRestoreDryRun(
  parsed: FullWorkspaceBackupPayload | null | undefined,
  currentUid: string,
  localWorkspaceData: Record<string, unknown> = {}
): WorkspaceRestoreDryRunReport {
  const validation = previewFullWorkspaceBackupRestore(JSON.stringify(parsed || {}), currentUid);
  const incomingWorkspace: Record<string, unknown> =
    parsed && parsed.workspaceData && typeof parsed.workspaceData === 'object'
      ? (parsed.workspaceData as unknown as Record<string, unknown>)
      : {};

  let invalidRecordsCount = 0;
  const categories = Object.keys(incomingWorkspace).filter((k) => {
    const val = incomingWorkspace[k];
    if (!Array.isArray(val)) return false;
    for (const rec of val) {
      if (!rec || typeof rec !== 'object') {
        invalidRecordsCount += 1;
      }
    }
    return true;
  });

  const diff = computeBackupDiff(localWorkspaceData, incomingWorkspace, categories);

  return {
    valid: validation.valid && invalidRecordsCount === 0,
    schemaVersion: parsed?.manifest?.schemaVersion ?? null,
    checksumValid: validation.checksumValid,
    ownerMatches: validation.ownerMatches,
    categories,
    localKeysCount: validation.localKeysCount,
    existingDuplicateKeys: validation.existingDuplicateKeys,
    newerLocalPreservedCount: validation.newerLocalPreservedCount,
    invalidRecordsCount,
    diff,
    errorReason:
      validation.errorReason ||
      (invalidRecordsCount > 0 ? `${invalidRecordsCount} malformed record(s) detected.` : undefined),
  };
}

export async function exportFullWorkspaceBackupJson(options?: {
  ownerUid?: string;
  allowPartial?: boolean;
}): Promise<{
  filename: string;
  localKeysCount: number;
  totalRecordsCount: number;
  completenessStatus: 'complete' | 'incomplete';
  unavailableCategories: string[];
}> {
  const unavailableCategories: string[] = [];
  const fetchTracked = async <T,>(category: string, fn: () => Promise<T[]>): Promise<T[]> => {
    try {
      const res = await fn();
      return Array.isArray(res) ? res : [];
    } catch {
      unavailableCategories.push(category);
      return [];
    }
  };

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
    fetchTracked('tasks', () => api.getTasks()),
    fetchTracked('incomes', () => api.getIncomes()),
    fetchTracked('expenses', () => api.getExpenses()),
    fetchTracked('bills', () => api.getBills('ALL')),
    fetchTracked('envelopes', () => api.getEnvelopes()),
    fetchTracked('subscriptions', () => api.getSubscriptions()),
    fetchTracked('habits', () => api.getHabits()),
    fetchTracked('timeBlocks', () => api.getTimeBlocks()),
    fetchTracked('studySubjects', () => api.getStudySubjects()),
    fetchTracked('studyTopics', () => api.getStudyTopics()),
    fetchTracked('studyExams', () => api.getStudyExams()),
  ]);

  let fullApiBackup: Record<string, unknown> | null = null;
  try {
    fullApiBackup = (await api.exportBackup()) as unknown as Record<string, unknown>;
  } catch {
    unavailableCategories.push('fullApiBackup');
  }

  if (unavailableCategories.length > 0 && !options?.allowPartial) {
    throw new Error(
      `Backup aborted: failed to fetch ${unavailableCategories.join(', ')}. Please check your connection and retry.`
    );
  }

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

  const exportedAt = new Date().toISOString();
  const ownerUid = options?.ownerUid || auth.currentUser?.uid || 'guest';
  const workspaceData: FullWorkspaceBackupPayload['workspaceData'] = {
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
  };
  const manifest = buildWorkspaceBackupManifest(
    ownerUid,
    localStorageSnapshot,
    workspaceData,
    unavailableCategories,
    exportedAt,
    fullApiBackup
  );

  const payload: FullWorkspaceBackupPayload = {
    schema: 'focusflow_full_backup_v2',
    exportedAt,
    manifest,
    localStorageSnapshot,
    ...(fullApiBackup ? { fullApiBackup } : {}),
    workspaceData,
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
    completenessStatus: manifest.completenessStatus,
    unavailableCategories,
  };
}

export async function restoreFullWorkspaceBackupJson(
  jsonText: string,
  options?: { currentUid?: string; allowLegacyUnverified?: boolean }
): Promise<{ restoredLocalKeys: number; restoredRecords: number }> {
  let parsed: Partial<FullWorkspaceBackupPayload>;
  try {
    parsed = JSON.parse(jsonText) as Partial<FullWorkspaceBackupPayload>;
  } catch {
    throw new Error('Corrupt backup file: could not parse JSON.');
  }
  if (parsed.schema !== 'focusflow_full_backup_v2') {
    throw new Error('Invalid FocusFlow backup file schema.');
  }
  const currentUid = options?.currentUid || auth.currentUser?.uid || 'guest';
  const preview = previewFullWorkspaceBackupRestore(jsonText, currentUid);
  if (!preview.valid) {
    throw new Error(preview.errorReason || 'Backup validation failed.');
  }
  if (!parsed.manifest && !options?.allowLegacyUnverified) {
    throw new Error('Backup is missing a verification manifest (checksum and owner metadata).');
  }
  if (parsed.manifest?.completenessStatus === 'incomplete') {
    throw new Error(
      `Refusing to restore incomplete backup (missing: ${(parsed.manifest.unavailableCategories || []).join(', ')}).`
    );
  }

  let restoredLocalKeys = 0;
  if (parsed.localStorageSnapshot && typeof window !== 'undefined' && window.localStorage) {
    for (const [key, value] of Object.entries(parsed.localStorageSnapshot)) {
      if (
        typeof value === 'string' &&
        !BACKUP_SECRET_PATTERN.test(value) &&
        INCLUDED_LOCAL_PREFIXES.some((prefix) => key.startsWith(prefix))
      ) {
        try {
          const existing = window.localStorage.getItem(key);
          if (existing) {
            try {
              const exObj = JSON.parse(existing) as { version?: number };
              const bkObj = JSON.parse(value) as { version?: number };
              if (
                typeof exObj.version === 'number' &&
                typeof bkObj.version === 'number' &&
                exObj.version > bkObj.version
              ) {
                continue; // Never overwrite newer local version
              }
            } catch {
              // proceed for non-versioned keys
            }
          }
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
