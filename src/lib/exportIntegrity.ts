import type { ExportModuleId } from './unifiedExportEngine.ts';

export type ExportCollectionKey =
  | 'incomes'
  | 'expenses'
  | 'bills'
  | 'envelopes'
  | 'savingsGoals'
  | 'subscriptions'
  | 'categories'
  | 'tasks'
  | 'sessions'
  | 'habits'
  | 'timeBlocks'
  | 'studySubjects'
  | 'studyTopics'
  | 'studyRevisions';

export type ExportCollectionLoadStatus = 'loaded' | 'cached_stale' | 'failed';

export interface CollectionFetchResult<T> {
  key: ExportCollectionKey;
  label: string;
  status: ExportCollectionLoadStatus;
  data: T[];
}

export const EXPORT_COLLECTION_LABELS: Record<ExportCollectionKey, string> = {
  incomes: 'Income Transactions',
  expenses: 'Expense Transactions',
  bills: 'Recurring Bills',
  envelopes: 'Budget Envelopes',
  savingsGoals: 'Savings Goals',
  subscriptions: 'Subscriptions',
  categories: 'Expense Categories',
  tasks: 'Tasks',
  sessions: 'Focus Sessions',
  habits: 'Habits',
  timeBlocks: 'Calendar & Time Blocks',
  studySubjects: 'Study Subjects',
  studyTopics: 'Study Topics',
  studyRevisions: 'Study Revisions',
};

const ALL_COLLECTION_KEYS = Object.keys(EXPORT_COLLECTION_LABELS) as ExportCollectionKey[];

export const MODULE_TO_COLLECTIONS: Record<ExportModuleId, ExportCollectionKey[]> = {
  finance_overview: ['incomes', 'expenses', 'bills', 'envelopes', 'savingsGoals', 'subscriptions', 'categories'],
  income: ['incomes'],
  expenses: ['expenses', 'categories'],
  transactions: ['incomes', 'expenses', 'categories'],
  bills: ['bills'],
  envelopes: ['envelopes'],
  savings_goals: ['savingsGoals'],
  productivity_overview: ['tasks', 'sessions', 'habits', 'timeBlocks', 'studySubjects', 'studyTopics', 'studyRevisions'],
  tasks: ['tasks'],
  focus_sessions: ['sessions'],
  habits: ['habits'],
  calendar: ['timeBlocks'],
  study_os: ['studySubjects', 'studyTopics', 'studyRevisions'],
  account_backup: ALL_COLLECTION_KEYS,
};

/**
 * Fetch a single export collection while preserving failure and stale-cache visibility
 * instead of silently swallowing errors into an empty array.
 */
export async function trackedCollectionFetch<T>(
  key: ExportCollectionKey,
  fetcher: () => Promise<T[]>,
  cachedFallback?: T[] | null
): Promise<CollectionFetchResult<T>> {
  const label = EXPORT_COLLECTION_LABELS[key];
  try {
    const data = await fetcher();
    return {
      key,
      label,
      status: 'loaded',
      data: Array.isArray(data) ? data : [],
    };
  } catch {
    if (Array.isArray(cachedFallback) && cachedFallback.length > 0) {
      return {
        key,
        label,
        status: 'cached_stale',
        data: cachedFallback,
      };
    }
    return {
      key,
      label,
      status: 'failed',
      data: [],
    };
  }
}

export function getAffectedExportCollections(
  selectedModules: Set<ExportModuleId>,
  statuses: Partial<Record<ExportCollectionKey, ExportCollectionLoadStatus>>
): {
  failed: Array<{ key: ExportCollectionKey; label: string }>;
  stale: Array<{ key: ExportCollectionKey; label: string }>;
} {
  const relevantKeys = new Set<ExportCollectionKey>();
  for (const mod of selectedModules) {
    for (const key of MODULE_TO_COLLECTIONS[mod] || []) {
      relevantKeys.add(key);
    }
  }

  const failed: Array<{ key: ExportCollectionKey; label: string }> = [];
  const stale: Array<{ key: ExportCollectionKey; label: string }> = [];

  for (const key of relevantKeys) {
    const st = statuses[key];
    if (st === 'failed') {
      failed.push({ key, label: EXPORT_COLLECTION_LABELS[key] });
    } else if (st === 'cached_stale') {
      stale.push({ key, label: EXPORT_COLLECTION_LABELS[key] });
    }
  }

  return { failed, stale };
}

export function buildMissingModulesNotice(
  failed: Array<{ label: string }>,
  stale: Array<{ label: string }>
): string {
  const lines = [
    'FocusFlow Partial Export Notice',
    `Generated at: ${new Date().toISOString()}`,
    '',
  ];
  if (failed.length > 0) {
    lines.push('Failed collections (missing from this export):');
    for (const f of failed) lines.push(`- ${f.label}`);
    lines.push('');
  }
  if (stale.length > 0) {
    lines.push('Stale cached collections (may not include latest cloud updates):');
    for (const s of stale) lines.push(`- ${s.label}`);
    lines.push('');
  }
  return lines.join('\n');
}
