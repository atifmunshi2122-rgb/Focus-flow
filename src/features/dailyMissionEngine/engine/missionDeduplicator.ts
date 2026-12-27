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
 * Immutably deduplicates DailyMission items by:
 * 1. Canonical source identity `(userId, sourceType, sourceId, sourceSubId)`.
 * 2. Cross-source Task OS <-> Study OS topic linkage: when an active Task carries
 *    `navigationTarget.topicId` matching a `study_topic` mission's `sourceId`,
 *    Task OS owns the completion action so the user never sees two independent
 *    complete buttons for the same underlying objective.
 *    (Distinct stages of a topic remain supported when no Task owns that topic.)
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

  const stage1 = Array.from(byKey.values());
  const taskOwnedTopicKeys = new Set<string>();
  for (const m of stage1) {
    if (m.sourceType === 'task' && m.navigationTarget.topicId) {
      taskOwnedTopicKeys.add(`${m.userId}|${m.navigationTarget.topicId}`);
    }
  }

  if (taskOwnedTopicKeys.size === 0) {
    return { unique: stage1, duplicatesRemoved };
  }

  const unique: DailyMission[] = [];
  for (const m of stage1) {
    if (m.sourceType === 'study_topic' && taskOwnedTopicKeys.has(`${m.userId}|${m.sourceId}`)) {
      duplicatesRemoved += 1;
      continue;
    }
    unique.push(m);
  }

  return {
    unique,
    duplicatesRemoved,
  };
}
