import type { DailyMission } from '../types/mission.types.ts';

/**
 * Generates a canonical deduplication key anchored to the authoritative source record
 * (never to free-form display text alone) so retries, reloads, or cross-module links
 * never duplicate a mission or grant rewards twice.
 */
export function buildMissionDedupeKey(
  mission: Pick<DailyMission, 'userId' | 'sourceType' | 'sourceId' | 'sourceSubId'>
): string {
  const uid = (mission.userId || '').trim();
  const sub = mission.sourceSubId ? String(mission.sourceSubId).trim() : '';
  return `${uid}|${mission.sourceType}|${mission.sourceId}|${sub}`;
}

function preferMission(existing: DailyMission, candidate: DailyMission): DailyMission {
  // Prefer completed status over stale pending when merging duplicates of the same source
  if (candidate.status === 'completed' && existing.status !== 'completed') return candidate;
  if (existing.status === 'completed' && candidate.status !== 'completed') return existing;
  // Prefer newer updatedAt timestamp
  const existingTs = Date.parse(existing.updatedAt || '') || 0;
  const candidateTs = Date.parse(candidate.updatedAt || '') || 0;
  if (candidateTs > existingTs) return candidate;
  // Prefer higher priority (lower rank number)
  if (candidate.priorityRank < existing.priorityRank) return candidate;
  return existing;
}

/**
 * Immutably deduplicates DailyMission items by canonical source identity.
 * Also collapses duplicate Task OS entries that mirror the exact same sourceId.
 */
export function deduplicateMissions(missions: readonly DailyMission[]): {
  unique: DailyMission[];
  duplicatesRemoved: number;
} {
  const byKey = new Map<string, DailyMission>();
  let duplicatesRemoved = 0;

  for (const mission of missions) {
    if (!mission || !mission.sourceId) continue;
    const key = buildMissionDedupeKey(mission);
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, mission);
    } else {
      duplicatesRemoved += 1;
      byKey.set(key, preferMission(existing, mission));
    }
  }

  return {
    unique: Array.from(byKey.values()),
    duplicatesRemoved,
  };
}
