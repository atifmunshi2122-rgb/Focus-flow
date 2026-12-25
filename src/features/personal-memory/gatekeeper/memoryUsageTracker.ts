/**
 * Personal Memory OS — Module-Specific Firebase Spark Usage Estimator
 * Tracks local estimates only (never claims exact billing data).
 */

export interface MemorySparkUsageStats {
  estimatedReads: number;
  estimatedWrites: number;
  estimatedDeletes: number;
  driveRequests: number;
  lastBackupBytes: number;
  lastMasterFileId: string | null;
  lastMasterFolderId: string | null;
  lastSyncedChecksum: string | null;
  pendingChangesCount: number;
  backupVersion: number;
  lastExportAt: string | null;
  lastImportAt: string | null;
}

const USAGE_PREFIX = 'ff_memory_spark_usage_v1_';

export function defaultMemorySparkUsage(): MemorySparkUsageStats {
  return {
    estimatedReads: 0,
    estimatedWrites: 0,
    estimatedDeletes: 0,
    driveRequests: 0,
    lastBackupBytes: 0,
    lastMasterFileId: null,
    lastMasterFolderId: null,
    lastSyncedChecksum: null,
    pendingChangesCount: 0,
    backupVersion: 0,
    lastExportAt: null,
    lastImportAt: null,
  };
}

export function loadMemorySparkUsage(uid?: string | null): MemorySparkUsageStats {
  if (typeof window === 'undefined') return defaultMemorySparkUsage();
  try {
    const raw = window.localStorage.getItem(`${USAGE_PREFIX}${uid || 'usr_guest'}`);
    if (!raw) return defaultMemorySparkUsage();
    return { ...defaultMemorySparkUsage(), ...(JSON.parse(raw) as Partial<MemorySparkUsageStats>) };
  } catch {
    return defaultMemorySparkUsage();
  }
}

export function saveMemorySparkUsage(
  uid: string | null | undefined,
  stats: MemorySparkUsageStats
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${USAGE_PREFIX}${uid || 'usr_guest'}`, JSON.stringify(stats));
  } catch {
    // ignore quota error
  }
}
