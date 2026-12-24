/**
 * Personal Memory OS — Storage & Quota Optimizer (Zero AI)
 * Estimates document sizes locally (never claims exact Firebase billing totals).
 */

import type { PersonalMemoryItem } from '../types/personalMemory.ts';
import { classifyAllMemories } from './memoryStorageClassifier.ts';

export const CONSERVATIVE_DOC_LIMIT_BYTES = 131_072; // 128 KB conservative cap

export interface StorageOptimizationReport {
  totalRecords: number;
  activeCount: number;
  importantCount: number;
  archiveCandidateCount: number;
  archivedCount: number;
  estimatedActiveBytes: number;
  estimatedArchiveCandidateBytes: number;
  oversizedRecordIds: string[];
  estimatedReductionPct: number;
}

export function analyzeMemoryStorage(
  memories: PersonalMemoryItem[],
  todayStr: string,
  inactivityThresholdDays = 90
): StorageOptimizationReport {
  const summary = classifyAllMemories(memories, todayStr, { inactivityThresholdDays });
  const totalBytes = summary.activeBytes + summary.archiveCandidateBytes;
  const oversizedRecordIds = summary.records
    .filter((r) => r.sizeBytes > CONSERVATIVE_DOC_LIMIT_BYTES)
    .map((r) => r.id);

  const estimatedReductionPct =
    totalBytes > 0 ? Math.round((summary.archiveCandidateBytes / totalBytes) * 100) : 0;

  return {
    totalRecords: memories.length,
    activeCount: summary.counts.ACTIVE,
    importantCount: summary.counts.IMPORTANT,
    archiveCandidateCount: summary.counts.ARCHIVE_CANDIDATE,
    archivedCount: summary.counts.ARCHIVED,
    estimatedActiveBytes: summary.activeBytes,
    estimatedArchiveCandidateBytes: summary.archiveCandidateBytes,
    oversizedRecordIds,
    estimatedReductionPct,
  };
}
