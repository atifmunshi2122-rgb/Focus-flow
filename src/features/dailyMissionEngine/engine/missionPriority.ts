import {
  resolveMissionSector,
  type DailyMission,
  type MissionCategoryId,
  type MissionPriorityTier,
} from '../types/mission.types.ts';

const TIER_TO_RANK: Record<MissionPriorityTier, number> = {
  P0: 0,
  P1: 1,
  P2: 2,
  P3: 3,
  P4: 4,
  P5: 5,
  P6: 6,
  P7: 7,
};

const RANK_TO_TIER: MissionPriorityTier[] = ['P0', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7'];

/**
 * Deterministic Life OS Priority Resolver (P0–P7):
 *  P0 — Critical overdue objectives (never displaced by maintenance)
 *  P1 — Deadlines due today (and overdue non-critical items)
 *  P2 — Scheduled academic work (study plan / topic stages / plans)
 *  P3 — Due revisions
 *  P4 — Scheduled habits and wellness (health)
 *  P5 — High-priority general tasks
 *  P6 — Long-term goals, milestones, weekly quests, boss directives
 *  P7 — Optional maintenance
 */
export function resolveMissionPriority(
  mission: DailyMission,
  categoryPriorityBoost?: Partial<Record<MissionCategoryId, -1 | 0 | 1>>
): {
  priority: MissionPriorityTier;
  priorityRank: number;
} {
  let baseRank: number;

  if (mission.category === 'maintenance') {
    baseRank = 7;
  } else if (
    mission.isOverdue &&
    (mission.isImportant ||
      mission.sourceType === 'study_revision' ||
      mission.sourceType === 'study_plan_task' ||
      mission.sourceType === 'task')
  ) {
    baseRank = 0;
  } else if (mission.sourceType === 'study_revision' && (mission.isDueToday || mission.isOverdue)) {
    baseRank = mission.isOverdue ? 0 : 3;
  } else if (mission.isOverdue || (mission.isDueToday && mission.category === 'tasks')) {
    baseRank = 1;
  } else if (mission.isDueToday && mission.category === 'hunter') {
    baseRank = 1;
  } else if (
    mission.sourceType === 'study_plan_task' ||
    mission.sourceType === 'study_topic' ||
    mission.sourceType === 'study_plan'
  ) {
    baseRank = 2;
  } else if (mission.sourceType === 'study_revision') {
    baseRank = 3;
  } else if (mission.category === 'habits' || mission.category === 'health') {
    baseRank = 4;
  } else if (mission.category === 'tasks' && mission.isImportant) {
    baseRank = 5;
  } else if (mission.sourceType === 'study_goal' || mission.category === 'hunter') {
    baseRank = 6;
  } else {
    baseRank = 5;
  }

  // Honor user priority boosts strictly for non-maintenance P2..P6 items so
  // optional maintenance (P7) can NEVER hide overdue/today deadlines (P0/P1).
  const boost = categoryPriorityBoost?.[mission.category] ?? 0;
  if (boost !== 0 && baseRank >= 2 && mission.category !== 'maintenance') {
    baseRank = Math.max(2, Math.min(6, baseRank + boost));
  }

  return {
    priority: RANK_TO_TIER[baseRank] ?? 'P5',
    priorityRank: baseRank,
  };
}

/**
 * Stamps sector + resolved P0–P7 priority and sorts deterministically:
 *  1. Priority rank ascending (P0 first .. P7 last)
 *  2. Unlocked/available items before locked prerequisite items within same tier
 *  3. Earlier deadline first (undated last)
 *  4. Higher importance score first
 *  5. Stable alphabetical title + missionId tie-breaker
 */
export function prioritizeAndSortMissions(
  missions: readonly DailyMission[],
  categoryPriorityBoost?: Partial<Record<MissionCategoryId, -1 | 0 | 1>>
): DailyMission[] {
  return missions
    .map((m) => {
      const { priority, priorityRank } = resolveMissionPriority(m, categoryPriorityBoost);
      return {
        ...m,
        sector: m.sector ?? resolveMissionSector(m.category),
        priority,
        priorityRank: TIER_TO_RANK[priority],
      };
    })
    .sort((a, b) => {
      if (a.priorityRank !== b.priorityRank) return a.priorityRank - b.priorityRank;

      const aLocked = a.dependencyStatus === 'locked' ? 1 : 0;
      const bLocked = b.dependencyStatus === 'locked' ? 1 : 0;
      if (aLocked !== bLocked) return aLocked - bLocked;

      const da = a.dueDate || '9999-99-99';
      const db = b.dueDate || '9999-99-99';
      if (da !== db) return da.localeCompare(db);

      if (b.importanceScore !== a.importanceScore) return b.importanceScore - a.importanceScore;

      const titleCmp = a.title.localeCompare(b.title);
      if (titleCmp !== 0) return titleCmp;

      return a.missionId.localeCompare(b.missionId);
    });
}
