import type { MissionSourceSnapshot } from '../types/missionSource.types.ts';
import type { DailyMission, DailyMissionScheduleConfig } from '../types/mission.types.ts';
import { adaptTasksToMissions } from '../adapters/taskAdapter.ts';
import { adaptStudyToMissions } from '../adapters/studyAdapter.ts';
import { adaptHunterToMissions } from '../adapters/hunterAdapter.ts';
import { adaptHabitsToMissions } from '../adapters/habitAdapter.ts';
import { adaptHealthObjectivesToMissions } from '../adapters/healthAdapter.ts';
import { adaptMaintenanceObjectivesToMissions } from '../adapters/maintenanceAdapter.ts';

/**
 * Collects eligible derived DailyMission items from all 6 source module adapters.
 * Strictly enforces single-user UID isolation across every adapter.
 */
export function collectAllDailyMissions(
  snapshot: MissionSourceSnapshot,
  config?: Partial<DailyMissionScheduleConfig>
): DailyMission[] {
  const userId = (snapshot.userId || '').trim();
  if (!userId) return [];

  const taskMissions = adaptTasksToMissions({
    tasks: snapshot.tasks ?? [],
    userId,
    todayStr: snapshot.todayStr,
    timezone: snapshot.timezone,
    importantTaskIds: snapshot.importantTaskIds,
  });

  const studyMissions = adaptStudyToMissions({
    userId,
    todayStr: snapshot.todayStr,
    timezone: snapshot.timezone,
    studyTopics: snapshot.studyTopics,
    studyRevisions: snapshot.studyRevisions,
    studyPlans: snapshot.studyPlans,
    studyPlanTasks: snapshot.studyPlanTasks,
    studyGoals: snapshot.studyGoals,
    includeUnscheduledHighPriorityTopics: config?.includeUnscheduledHighPriorityTopics ?? true,
  });

  const hunterMissions = adaptHunterToMissions({
    userId,
    todayStr: snapshot.todayStr,
    quests: snapshot.hunterQuests ?? [],
    bossObjective: snapshot.hunterBossObjective,
  });

  const habitMissions = adaptHabitsToMissions({
    habits: snapshot.habits ?? [],
    userId,
    todayStr: snapshot.todayStr,
    timezone: snapshot.timezone,
  });

  const healthMissions = adaptHealthObjectivesToMissions({
    objectives: snapshot.healthObjectives ?? [],
    userId,
    todayStr: snapshot.todayStr,
  });

  const maintenanceMissions = adaptMaintenanceObjectivesToMissions({
    objectives: snapshot.maintenanceObjectives ?? [],
    userId,
    todayStr: snapshot.todayStr,
  });

  return [
    ...taskMissions,
    ...studyMissions,
    ...hunterMissions,
    ...habitMissions,
    ...healthMissions,
    ...maintenanceMissions,
  ];
}
