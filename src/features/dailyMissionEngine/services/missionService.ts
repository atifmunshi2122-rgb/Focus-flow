import { api } from '../../../lib/api.ts';
import { clientDataCache } from '../../../lib/dataCache.ts';
import { emitVerifiedProgressionEvent } from '../../gamification/progressionDispatcher.ts';
import {
  acceptQuest,
  loadSystemPopupState,
} from '../../gamification/systemPopup/systemPopupStore.ts';
import { loadUnifiedServerSnapshot } from '../../gamification/unified/unifiedRpgStore.ts';
import type { RevisionDifficulty, StudyGoal, StudyPlanTask, StudyTopic } from '../../../types/study.ts';
import type { Habit, Task, TimeBlock } from '../../../types/index.ts';
import type { UserConfiguredObjective, UserObjectiveSchedule } from '../types/missionSource.types.ts';
import type { DailyMission } from '../types/mission.types.ts';
import type { WeeklyPerformanceReport } from '../types/scheduling.types.ts';
import {
  generateDailyMissionBoard,
  type LifeOSMissionBoardSnapshot,
} from '../engine/missionGenerator.ts';
import { buildWeeklyPerformanceReport } from '../engine/weeklyReportBuilder.ts';
import { loadLifeOSPreferences } from './missionSchedulerService.ts';
import {
  missionCompletionCoordinator,
  type MissionCompletionDeps,
  type MissionCompletionResult,
} from '../engine/missionCompletion.ts';
import { resolveLocalDateKey } from '../engine/missionScheduler.ts';
import {
  getCachedMissionBoard,
  invalidateMissionBoardCache,
  loadMissionScheduleConfig,
  loadUserConfiguredObjectives,
  saveUserConfiguredObjectives,
  setCachedMissionBoard,
} from './missionCache.ts';

export const DAILY_MISSIONS_UPDATED_EVENT = 'ff-daily-missions-updated';

function emitDailyMissionsUpdated(uid: string): void {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  try {
    window.dispatchEvent(new CustomEvent(DAILY_MISSIONS_UPDATED_EVENT, { detail: { uid } }));
  } catch {
    // ignore
  }
}

function readImportantTaskIds(uid: string): Record<string, boolean> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(`ff_important_tasks_v1_${uid}`);
    return raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

function buildBossObjectiveFromCache(uid: string) {
  const snap = loadUnifiedServerSnapshot(uid);
  const boss = snap?.rpgState?.activeBoss;
  if (!boss || typeof boss.maxHp !== 'number' || typeof boss.currentHp !== 'number') return null;
  if (boss.currentHp <= 0 || boss.maxHp <= 0) return null;
  return {
    id: boss.bossId,
    title: boss.name,
    currentHp: boss.currentHp,
    maxHp: boss.maxHp,
    rewardNote: boss.defeated ? undefined : 'Active weekly boss',
  };
}

/**
 * Loads all source datasets through existing cached APIs (zero new Firestore listeners
 * or collections) and generates a fresh DailyMissionBoardSnapshot.
 */
export async function loadDailyMissionBoard(params: {
  userId: string;
  timezone: string;
  forceRefresh?: boolean;
}): Promise<{
  board: LifeOSMissionBoardSnapshot;
  weeklyReport: WeeklyPerformanceReport | null;
  source: 'live' | 'cached' | 'partial';
  errors: string[];
}> {
  const { userId, timezone, forceRefresh = false } = params;
  const now = new Date();
  const nowIso = now.toISOString();
  const todayStr = resolveLocalDateKey(now, timezone);
  const config = loadMissionScheduleConfig(userId);
  const preferences = loadLifeOSPreferences(userId);

  if (!forceRefresh) {
    const cached = getCachedMissionBoard(userId, todayStr) as LifeOSMissionBoardSnapshot | null;
    if (cached && cached.workloadBalance && cached.schedulePlan) {
      return { board: cached, weeklyReport: null, source: 'cached', errors: [] };
    }
  }

  const errors: string[] = [];
  const safeLoad = async <T>(label: string, fn: () => Promise<T>, fallback: T): Promise<T> => {
    try {
      return await fn();
    } catch {
      errors.push(label);
      return fallback;
    }
  };

  const [
    tasks,
    habits,
    studyTopics,
    studyRevisions,
    studyPlans,
    studyPlanTasks,
    studyGoals,
    timeBlocks,
  ] = await Promise.all([
    safeLoad<Task[]>('Tasks', () => api.getTasks(), clientDataCache.getTasks() ?? []),
    safeLoad<Habit[]>('Habits', () => api.getHabits(), []),
    safeLoad<StudyTopic[]>('Study Topics', () => api.getStudyTopics(), []),
    safeLoad('Study Revisions', () => api.getStudyRevisions(), []),
    safeLoad('Study Plans', () => api.getStudyPlans(), []),
    safeLoad<StudyPlanTask[]>('Study Plan Tasks', () => api.getStudyPlanTasks(), []),
    safeLoad<StudyGoal[]>('Study Goals', () => api.getStudyGoals(), []),
    safeLoad<TimeBlock[]>('Time Blocks', () => api.getTimeBlocks(todayStr), []),
  ]);

  const popupState = loadSystemPopupState(userId);
  const configured = loadUserConfiguredObjectives(userId);
  const healthObjectives = configured.filter((o) => o.kind === 'health');
  const maintenanceObjectives = configured.filter((o) => o.kind === 'maintenance');
  const unifiedSnap = loadUnifiedServerSnapshot(userId);

  const board = generateDailyMissionBoard(
    {
      userId,
      todayStr,
      timezone,
      nowIso,
      tasks,
      habits,
      studyTopics,
      studyRevisions,
      studyPlans,
      studyPlanTasks,
      studyGoals,
      hunterQuests: popupState.quests,
      healthObjectives,
      maintenanceObjectives,
      importantTaskIds: readImportantTaskIds(userId),
      hunterBossObjective: buildBossObjectiveFromCache(userId),
    },
    {
      config,
      preferences,
      existingTimeBlocks: timeBlocks,
    }
  );

  const weeklyReport = buildWeeklyPerformanceReport({
    userId,
    todayStr,
    timezone,
    tasks,
    studyTopics,
    studyRevisions,
    studyPlans,
    studyPlanTasks,
    habits,
    healthObjectives,
    maintenanceObjectives,
    hunterQuests: popupState.quests,
    confirmedTotalXp: unifiedSnap?.overallXp ?? null,
    rankStageId: unifiedSnap?.rankStageId ?? null,
  });

  setCachedMissionBoard(board);
  return {
    board,
    weeklyReport,
    source: errors.length > 0 ? 'partial' : 'live',
    errors,
  };
}

/**
 * Adds a private, user-configured Health or Maintenance objective (never fabricated).
 */
export function addUserConfiguredObjective(
  uid: string,
  input: {
    kind: 'health' | 'maintenance';
    title: string;
    description?: string;
    schedule: UserObjectiveSchedule;
    daysOfWeek?: number[];
    scheduledDate?: string;
    estimatedMinutes?: number;
    importance?: 'low' | 'medium' | 'high';
  }
): UserConfiguredObjective {
  const cleanTitle = input.title.trim().slice(0, 120);
  if (!cleanTitle) {
    throw new Error('Objective title is required.');
  }
  const nowIso = new Date().toISOString();
  const created: UserConfiguredObjective = {
    id: `${input.kind}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    userId: uid,
    kind: input.kind,
    title: cleanTitle,
    description: input.description?.trim().slice(0, 240) || '',
    schedule: input.schedule,
    daysOfWeek: input.daysOfWeek,
    scheduledDate: input.scheduledDate,
    estimatedMinutes:
      Number.isFinite(Number(input.estimatedMinutes)) && Number(input.estimatedMinutes) > 0
        ? Math.min(240, Math.round(Number(input.estimatedMinutes)))
        : 15,
    importance: input.importance ?? 'medium',
    completedDates: [],
    archived: false,
    deletedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const existing = loadUserConfiguredObjectives(uid);
  saveUserConfiguredObjectives(uid, [created, ...existing]);
  emitDailyMissionsUpdated(uid);
  return created;
}

export function deleteUserConfiguredObjective(uid: string, objectiveId: string): void {
  const existing = loadUserConfiguredObjectives(uid);
  const next = existing.filter((o) => o.id !== objectiveId);
  saveUserConfiguredObjectives(uid, next);
  emitDailyMissionsUpdated(uid);
}

export function completeUserConfiguredObjectiveForDate(
  uid: string,
  objectiveId: string,
  dateStr: string
): void {
  const existing = loadUserConfiguredObjectives(uid);
  const idx = existing.findIndex((o) => o.id === objectiveId && o.userId === uid);
  if (idx < 0) throw new Error('Objective not found.');
  const target = existing[idx];
  const dates = Array.isArray(target.completedDates) ? target.completedDates : [];
  if (dates.includes(dateStr)) return;
  const updated: UserConfiguredObjective = {
    ...target,
    completedDates: [...dates, dateStr],
    updatedAt: new Date().toISOString(),
  };
  const next = [...existing];
  next[idx] = updated;
  saveUserConfiguredObjectives(uid, next);
}

/**
 * Authoritative completion bridge delegating strictly to each source module's real API
 * and existing verified progression dispatcher. Zero duplicate source writes, zero fake XP.
 */
export function createSourceCompletionDeps(
  userId: string,
  timezone: string
): MissionCompletionDeps {
  return {
    async completeTask(taskId) {
      const nowIso = new Date().toISOString();
      const updated = await api.updateTask(taskId, {
        status: 'completed',
        completedAt: nowIso,
      });
      await emitVerifiedProgressionEvent({
        ownerUid: userId,
        eventType: 'TASK_COMPLETED',
        sourceModule: 'tasks',
        sourceRecordId: updated.id,
        occurredAt: updated.completedAt || nowIso,
        evidence: {
          title: updated.title,
          timezone,
          verified: true,
        },
      }).catch(() => undefined);
    },

    async completeStudyTopicStage(topicId, stage) {
      const topics = await api.getStudyTopics();
      const topic = topics.find((t) => t.id === topicId && (!t.userId || t.userId === userId));
      if (!topic) throw new Error('Study topic not found.');

      const patched: StudyTopic = {
        ...topic,
        theory: stage === 'theory' ? true : topic.theory,
        practice: stage === 'practice' ? true : topic.practice,
        pyq: stage === 'pyq' ? true : topic.pyq,
        updatedAt: new Date().toISOString(),
      };
      await api.saveStudyTopic(patched);

      // Only emit mastery progression when ALL 3 stages are genuinely completed
      if (patched.theory && patched.practice && patched.pyq) {
        await emitVerifiedProgressionEvent({
          ownerUid: userId,
          eventType: 'STUDY_TOPIC_COMPLETED',
          sourceModule: 'study_os',
          sourceRecordId: patched.id,
          occurredAt: patched.updatedAt,
          evidence: {
            title: `${patched.subjectCode}: ${patched.topic}`,
            timezone,
            verified: true,
          },
        }).catch(() => undefined);
      }
    },

    async recordStudyRecall(revisionId, difficulty) {
      const updated = await api.recordStudyRecall(revisionId, difficulty);
      if (updated) {
        await emitVerifiedProgressionEvent({
          ownerUid: userId,
          eventType: 'STUDY_REVISION_COMPLETED',
          sourceModule: 'study_os',
          sourceRecordId: updated.id,
          occurredAt: updated.updatedAt || new Date().toISOString(),
          evidence: {
            title: updated.topicTitle,
            timezone,
            verified: true,
          },
        }).catch(() => undefined);
      }
    },

    async completeStudyPlanTask(planTaskId) {
      const tasks = await api.getStudyPlanTasks();
      const target = tasks.find((t) => t.id === planTaskId && (!t.userId || t.userId === userId));
      if (!target) throw new Error('Study plan task not found.');
      await api.saveStudyPlanTask({
        ...target,
        status: 'completed',
        completedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    },

    async advanceStudyGoal(goalId) {
      const goals = await api.getStudyGoals();
      const goal = goals.find((g) => g.id === goalId && (!g.userId || g.userId === userId));
      if (!goal) throw new Error('Study goal not found.');
      const nextValue = Math.min(goal.targetValue || 1, (goal.currentValue || 0) + 1);
      const isNowComplete = nextValue >= (goal.targetValue || 1);
      const updated: StudyGoal = {
        ...goal,
        currentValue: nextValue,
        status: isNowComplete ? 'completed' : goal.status,
        updatedAt: new Date().toISOString(),
      };
      await api.saveStudyGoal(updated);
      if (isNowComplete) {
        await emitVerifiedProgressionEvent({
          ownerUid: userId,
          eventType: 'STUDY_GOAL_COMPLETED',
          sourceModule: 'study_os',
          sourceRecordId: updated.id,
          occurredAt: updated.updatedAt,
          evidence: {
            title: updated.title,
            timezone,
            verified: true,
          },
        }).catch(() => undefined);
      }
    },

    async acceptHunterQuest(questId) {
      acceptQuest(userId, questId);
    },

    async toggleHabitForDate(habitId, dateStr) {
      await api.toggleHabit(habitId, dateStr);
      await emitVerifiedProgressionEvent({
        ownerUid: userId,
        eventType: 'HABIT_COMPLETED',
        sourceModule: 'habits',
        sourceRecordId: habitId,
        occurredAt: `${dateStr.slice(0, 10)}T12:00:00.000Z`,
        evidence: {
          dateStr: dateStr.slice(0, 10),
          timezone,
          verified: true,
        },
      }).catch(() => undefined);
    },

    async completeUserObjective(objectiveId, dateStr) {
      completeUserConfiguredObjectiveForDate(userId, objectiveId, dateStr);
    },
  };
}

export async function executeDailyMissionCompletion(params: {
  mission: DailyMission;
  userId: string;
  timezone: string;
  difficulty?: RevisionDifficulty;
}): Promise<MissionCompletionResult> {
  const deps = createSourceCompletionDeps(params.userId, params.timezone);
  const res = await missionCompletionCoordinator.execute(params.mission, deps, {
    difficulty: params.difficulty,
  });
  if (res.status === 'completed') {
    invalidateMissionBoardCache(params.userId);
    emitDailyMissionsUpdated(params.userId);
  }
  return res;
}
