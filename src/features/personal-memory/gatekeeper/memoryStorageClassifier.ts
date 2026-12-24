/**
 * Personal Memory OS — Deterministic Storage Classifier (Zero AI)
 * Classifies records for the Balanced Hybrid Architecture:
 * Firestore (ACTIVE / IMPORTANT) | Google Drive (ARCHIVED / ARCHIVE_CANDIDATE) | IndexedDB (working cache).
 *
 * Default 90-day inactivity rule is a SUGGESTION ONLY — never archives or deletes automatically.
 */

import type { PersonalMemoryItem } from '../types/personalMemory.ts';

export type StorageClass =
  | 'ACTIVE'
  | 'IMPORTANT'
  | 'ARCHIVE_CANDIDATE'
  | 'ARCHIVED'
  | 'RESTORE_PENDING'
  | 'CONFLICT'
  | 'INVALID';

export interface ClassifiedMemoryRecord {
  id: string;
  title: string;
  storageClass: StorageClass;
  reason: string;
  ageDays: number;
  sizeBytes: number;
}

export interface StorageClassificationSummary {
  counts: Record<StorageClass, number>;
  records: ClassifiedMemoryRecord[];
  archiveCandidateBytes: number;
  activeBytes: number;
}

export function classifyMemoryRecord(
  memory: PersonalMemoryItem,
  todayStr: string,
  options?: {
    inactivityThresholdDays?: number;
    linkedActiveIds?: Set<string>;
    conflictingIds?: Set<string>;
    restorePendingIds?: Set<string>;
  }
): ClassifiedMemoryRecord {
  const thresholdDays = Math.max(1, options?.inactivityThresholdDays ?? 90);
  const sizeBytes = new TextEncoder().encode(JSON.stringify(memory)).length;

  const todayMs = new Date(`${todayStr.slice(0, 10)}T12:00:00Z`).getTime();
  const updatedMs = new Date(memory.updatedAt || memory.createdAt).getTime();
  const ageDays =
    Number.isFinite(todayMs) && Number.isFinite(updatedMs)
      ? Math.max(0, Math.floor((todayMs - updatedMs) / 86_400_000))
      : 0;

  if (!memory.id || !memory.ownerUid || !memory.title?.trim()) {
    return { id: memory.id || 'unknown', title: memory.title || 'Invalid', storageClass: 'INVALID', reason: 'Missing required identity/title fields.', ageDays, sizeBytes };
  }
  if (options?.conflictingIds?.has(memory.id)) {
    return { id: memory.id, title: memory.title, storageClass: 'CONFLICT', reason: 'Unresolved revision conflict.', ageDays, sizeBytes };
  }
  if (options?.restorePendingIds?.has(memory.id)) {
    return { id: memory.id, title: memory.title, storageClass: 'RESTORE_PENDING', reason: 'Selected for restoration from Drive.', ageDays, sizeBytes };
  }
  if (memory.archived) {
    return { id: memory.id, title: memory.title, storageClass: 'ARCHIVED', reason: 'Marked archived (eligible for Drive archive package).', ageDays, sizeBytes };
  }
  if (
    memory.pinned ||
    memory.importance === 'high' ||
    memory.importance === 'critical' ||
    options?.linkedActiveIds?.has(memory.id)
  ) {
    return { id: memory.id, title: memory.title, storageClass: 'IMPORTANT', reason: 'Pinned, high importance, or linked to active records.', ageDays, sizeBytes };
  }
  if (
    memory.status === 'learned' &&
    !memory.nextReviewAt &&
    ageDays >= thresholdDays
  ) {
    return {
      id: memory.id,
      title: memory.title,
      storageClass: 'ARCHIVE_CANDIDATE',
      reason: `Inactive for ${ageDays}d (≥${thresholdDays}d threshold), learned & no active review.`,
      ageDays,
      sizeBytes,
    };
  }
  return { id: memory.id, title: memory.title, storageClass: 'ACTIVE', reason: 'Active working memory.', ageDays, sizeBytes };
}

export function classifyAllMemories(
  memories: PersonalMemoryItem[],
  todayStr: string,
  options?: {
    inactivityThresholdDays?: number;
    linkedActiveIds?: Set<string>;
    conflictingIds?: Set<string>;
    restorePendingIds?: Set<string>;
  }
): StorageClassificationSummary {
  const counts: Record<StorageClass, number> = {
    ACTIVE: 0,
    IMPORTANT: 0,
    ARCHIVE_CANDIDATE: 0,
    ARCHIVED: 0,
    RESTORE_PENDING: 0,
    CONFLICT: 0,
    INVALID: 0,
  };
  let archiveCandidateBytes = 0;
  let activeBytes = 0;

  const records = memories.map((m) => {
    const classified = classifyMemoryRecord(m, todayStr, options);
    counts[classified.storageClass] += 1;
    if (classified.storageClass === 'ARCHIVE_CANDIDATE' || classified.storageClass === 'ARCHIVED') {
      archiveCandidateBytes += classified.sizeBytes;
    } else if (classified.storageClass === 'ACTIVE' || classified.storageClass === 'IMPORTANT') {
      activeBytes += classified.sizeBytes;
    }
    return classified;
  });

  return { counts, records, archiveCandidateBytes, activeBytes };
}
