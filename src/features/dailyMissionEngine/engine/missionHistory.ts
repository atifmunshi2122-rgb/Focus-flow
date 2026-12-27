import type { MissionAuditEntry, MissionAuditEventType } from '../types/addendum.types.ts';
import type { DailyMission, MissionCategoryId } from '../types/mission.types.ts';

export const MAX_MISSION_AUDIT_ENTRIES = 250;

export function createMissionAuditEntry(params: {
  userId: string;
  eventType: MissionAuditEventType;
  dateStr: string;
  note: string;
  mission?: Pick<DailyMission, 'missionId' | 'sourceType' | 'sourceId' | 'category'> | null;
  category?: MissionCategoryId | null;
  timestamp?: string;
}): MissionAuditEntry {
  const ts = params.timestamp ?? new Date().toISOString();
  return {
    id: `aud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    userId: params.userId,
    eventType: params.eventType,
    missionId: params.mission?.missionId ?? null,
    sourceType: params.mission?.sourceType ?? null,
    sourceId: params.mission?.sourceId ?? null,
    category: params.mission?.category ?? params.category ?? null,
    dateStr: params.dateStr,
    timestamp: ts,
    note: params.note.trim().slice(0, 180),
  };
}

/**
 * Appends a compact audit entry while deduplicating noisy repeated `mission_generated`
 * or `mission_viewed` logs for the exact same mission/date inside a bounded ring buffer.
 */
export function appendAuditEntryBounded(
  existing: readonly MissionAuditEntry[],
  entry: MissionAuditEntry,
  maxEntries: number = MAX_MISSION_AUDIT_ENTRIES
): MissionAuditEntry[] {
  if (entry.eventType === 'mission_generated') {
    const duplicateGen = existing.some(
      (e) =>
        e.userId === entry.userId &&
        e.eventType === 'mission_generated' &&
        e.dateStr === entry.dateStr &&
        e.note === entry.note
    );
    if (duplicateGen) return [...existing];
  }
  if (entry.eventType === 'mission_viewed' && entry.missionId) {
    const latest = existing[0];
    if (
      latest &&
      latest.userId === entry.userId &&
      latest.eventType === 'mission_viewed' &&
      latest.missionId === entry.missionId &&
      latest.dateStr === entry.dateStr
    ) {
      return [...existing];
    }
  }
  return [entry, ...existing].slice(0, Math.max(10, maxEntries));
}
