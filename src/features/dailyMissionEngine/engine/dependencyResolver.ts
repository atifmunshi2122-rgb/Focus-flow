import type { DailyMission } from '../types/mission.types.ts';

/**
 * Resolves explicit, non-fabricated prerequisite dependencies across DailyMission items.
 *
 * Rules:
 * - Reuses existing Study OS stage progression: when a study_topic mission targets
 *   `practice` or `pyq`, it checks whether an earlier incomplete stage mission for the
 *   same `topicId` exists in today's batch.
 * - Supports optional user-configured `customDependencies` (`missionId -> prereqIds[]`).
 * - Never invents fake dependencies and never marks a dependent mission complete when
 *   a prerequisite is still incomplete.
 */
export function resolveMissionDependencies(
  missions: readonly DailyMission[],
  customDependencies: Record<string, string[]> = {}
): DailyMission[] {
  const byId = new Map<string, DailyMission>();
  for (const m of missions) byId.set(m.missionId, m);

  return missions.map((mission) => {
    if (mission.status === 'completed') {
      return {
        ...mission,
        dependencyStatus: 'completed',
        blockedByIds: [],
        blockedReason: null,
      };
    }

    const prereqIds = new Set<string>(customDependencies[mission.missionId] || []);

    // Real Study OS stage prerequisite: theory -> practice -> pyq within same topic
    if (mission.sourceType === 'study_topic' && mission.sourceSubId) {
      if (mission.sourceSubId === 'practice') {
        const theoryKey = `study_topic:${mission.sourceId}:theory`;
        if (byId.has(theoryKey)) prereqIds.add(theoryKey);
      } else if (mission.sourceSubId === 'pyq') {
        const theoryKey = `study_topic:${mission.sourceId}:theory`;
        const practiceKey = `study_topic:${mission.sourceId}:practice`;
        if (byId.has(theoryKey)) prereqIds.add(theoryKey);
        if (byId.has(practiceKey)) prereqIds.add(practiceKey);
      }
    }

    const blockingIds: string[] = [];
    const blockingTitles: string[] = [];
    for (const prereqId of prereqIds) {
      if (prereqId === mission.missionId) continue; // Guard self-cycle
      const prereq = byId.get(prereqId);
      if (prereq && prereq.status !== 'completed') {
        blockingIds.push(prereqId);
        blockingTitles.push(prereq.title);
      }
    }

    if (blockingIds.length > 0) {
      return {
        ...mission,
        dependencyStatus: 'locked',
        blockedByIds: blockingIds,
        blockedReason: `Prerequisite incomplete: ${blockingTitles.slice(0, 2).join(', ')}`,
        completionAction: {
          ...mission.completionAction,
          canQuickComplete: false,
        },
      };
    }

    return {
      ...mission,
      dependencyStatus: 'available',
      blockedByIds: [],
      blockedReason: null,
    };
  });
}
