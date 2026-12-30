import { api } from '../../../lib/api.ts';
import { clientDataCache } from '../../../lib/dataCache.ts';
import { googleCalendarClient } from '../../../lib/googleCalendarService.ts';
import { emitVerifiedProgressionEvent } from '../../gamification/progressionDispatcher.ts';
import {
  resolveRecurringOccurrenceKey,
  syncLinkedTasksFromStudyTopic,
  syncTaskAndStudyLifecycle,
} from '../../../lib/crossModuleSync.ts';
import {
  acceptQuest,
  loadSystemPopupState,
} from '../../gamification/systemPopup/systemPopupStore.ts';
import { loadUnifiedServerSnapshot } from '../../gamification/unified/unifiedRpgStore.ts';
import type { RevisionDifficulty, StudyExam, StudyGoal, StudyPlanTask, StudySubject, StudyTopic } from '../../../types/study.ts';
import type { FocusSession, Habit, Task, TimeBlock } from '../../../types/index.ts';
import type { GoogleCalendarEntry } from '../../../types/calendar.ts';
import type { UserConfiguredObjective, UserObjectiveSchedule } from '../types/missionSource.types.ts';
import {
  MISSION_CATEGORY_META,
  MISSION_CATEGORY_ORDER,
  type DailyMission,
  type MissionCategoryId,
} from '../types/mission.types.ts';
import type {
  CategorySyncState,
  PartialProgressResult,
} from '../types/addendum.types.ts';
import type { WeeklyPerformanceReport } from '../types/scheduling.types.ts';
import {
  generateDailyMissionBoard,
  type LifeOSMissionBoardSnapshot,
} from '../engine/missionGenerator.ts';
import { buildWeeklyPerformanceReport } from '../engine/weeklyReportBuilder.ts';
import { loadLifeOSPreferences } from './missionSchedulerService.ts';
import {
  clearFailedCompletion,
  loadCategorySyncMeta,
  loadContextIntelligencePrefs,
  loadFailedCompletions,
  loadMissionUserOverrides,
  loadProcessedCompletionKeys,
  loadRolloutFlags,
  loadStaleBoardSnapshot,
  recordFailedCompletion,
  recordGenerationDiagnostics,
  recordMissionAuditEvent,
  recordProcessedCompletionKey,
  saveCategorySyncSuccess,
  saveStaleBoardSnapshot,
} from './missionControlsStore.ts';
import { isActionAllowedByRollout } from '../engine/rolloutControl.ts';
import {
  buildCanonicalCompletionEventKey,
  verifyMissionIntegrityBeforeCompletion,
} from '../engine/dataIntegrityGuardian.ts';
import type {
  RotationSourceDataset,
  RotationSyncEnvelope,
} from '../types/sequentialRotation.types.ts';
import {
  loadPersistedRotationState,
  loadSequentialSelectorFlag,
  reportRotationCompletionToServer,
  releaseRotationLockLocally,
  syncSequentialRotation,
} from './sequentialRotationStore.ts';
import {
  resolveEffectiveSelectorMode,
  runSequentialShadowEvaluation,
} from '../engine/sequentialRolloutAndSimulation.ts';
import type { AuthoritativeSourceRecord } from '../engine/sourceConflictResolver.ts';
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
  rotation: RotationSyncEnvelope | null;
  source: 'live' | 'cached' | 'partial' | 'offline';
  errors: string[];
  categorySync: Record<MissionCategoryId, CategorySyncState>;
  isOffline: boolean;
}> {
  const { userId, timezone, forceRefresh = false } = params;
  const now = new Date();
  const nowIso = now.toISOString();
  const todayStr = resolveLocalDateKey(now, timezone);
  const config = loadMissionScheduleConfig(userId);
  const preferences = loadLifeOSPreferences(userId);
  const contextPrefs = loadContextIntelligencePrefs(userId);
  const rolloutFlags = loadRolloutFlags(userId);
  const overrides = loadMissionUserOverrides(userId);
  const isOffline =
    typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean' && !navigator.onLine;
  const syncMeta = loadCategorySyncMeta(userId);
  const failedList = loadFailedCompletions(userId);

  const buildCategorySync = (
    catErrors: Partial<Record<MissionCategoryId, string>>,
    usedStale: boolean
  ): Record<MissionCategoryId, CategorySyncState> => {
    const out = {} as Record<MissionCategoryId, CategorySyncState>;
    for (const cat of MISSION_CATEGORY_ORDER) {
      const failedCount = failedList.filter((f) => f.category === cat).length;
      const errMsg = catErrors[cat] ?? null;
      const localOnly = cat === 'health' || cat === 'maintenance' || cat === 'hunter';
      out[cat] = {
        category: cat,
        label: MISSION_CATEGORY_META[cat].label,
        status: localOnly
          ? 'live'
          : isOffline
            ? 'offline'
            : errMsg
              ? usedStale
                ? 'stale'
                : 'failed'
              : 'live',
        lastSyncedAt: localOnly ? nowIso : errMsg ? syncMeta[cat]?.lastSyncedAt ?? null : nowIso,
        errorMessage: errMsg,
        failedActionsCount: failedCount,
        retryAvailable: Boolean(errMsg || isOffline),
        usingStaleCache: Boolean(usedStale && !localOnly),
      };
    }
    return out;
  };

  if (!forceRefresh) {
    const cached = getCachedMissionBoard(userId, todayStr) as LifeOSMissionBoardSnapshot | null;
    if (cached && cached.workloadBalance && cached.schedulePlan && cached.lifecycle) {
      return {
        board: cached,
        weeklyReport: null,
        rotation: null,
        source: isOffline ? 'offline' : 'cached',
        errors: [],
        categorySync: buildCategorySync({}, isOffline),
        isOffline,
      };
    }
  }

  // If strictly offline and a persisted UID-scoped stale snapshot exists, surface honestly
  if (isOffline) {
    const stale = loadStaleBoardSnapshot(userId, todayStr);
    if (stale) {
      return {
        board: stale.snapshot,
        weeklyReport: null,
        rotation: null,
        source: 'offline',
        errors: ['Offline — showing last saved snapshot for this device.'],
        categorySync: buildCategorySync(
          { tasks: 'Offline', study: 'Offline', habits: 'Offline' },
          true
        ),
        isOffline: true,
      };
    }
  }

  const errors: string[] = [];
  const catErrors: Partial<Record<MissionCategoryId, string>> = {};
  const safeLoad = async <T>(
    label: string,
    cat: MissionCategoryId | null,
    fn: () => Promise<T>,
    fallback: T
  ): Promise<T> => {
    try {
      return await fn();
    } catch (err) {
      const msg = err instanceof Error ? err.message : `${label} unavailable`;
      errors.push(label);
      if (cat) catErrors[cat] = msg;
      return fallback;
    }
  };

  // Optional strictly READ-ONLY Google Calendar fetch (never writes/modifies/deletes)
  let googleCalendarConnected = false;
  let googleCalendarLastSyncAt: string | null = null;
  let googleCalendarEvents: GoogleCalendarEntry[] = [];
  let googleCalendarError: string | null = null;

  const loadCalendarReadOnly = async () => {
    if (isOffline) return;
    try {
      const st = await googleCalendarClient.getStatus();
      googleCalendarConnected = Boolean(st.connected);
      googleCalendarLastSyncAt = st.lastSyncAt ?? null;
      if (st.connected) {
        const startIso = `${todayStr}T00:00:00.000Z`;
        const endIso = `${todayStr}T23:59:59.999Z`;
        // Expand +/- 1 day to capture timezone-offset events accurately before local filtering
        const minDate = new Date(Date.parse(startIso) - 86_400_000).toISOString();
        const maxDate = new Date(Date.parse(endIso) + 86_400_000).toISOString();
        googleCalendarEvents = await googleCalendarClient.getEvents({
          calendarId: st.calendarId || 'primary',
          timeMin: minDate,
          timeMax: maxDate,
        });
      }
    } catch (err) {
      googleCalendarError = err instanceof Error ? err.message : 'Calendar read unavailable';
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
    studyExams,
    studySubjects,
    timeBlocks,
    focusSessions,
  ] = await Promise.all([
    safeLoad<Task[]>('Tasks', 'tasks', () => api.getTasks(), clientDataCache.getTasks() ?? []),
    safeLoad<Habit[]>('Habits', 'habits', () => api.getHabits(), []),
    safeLoad<StudyTopic[]>('Study Topics', 'study', () => api.getStudyTopics(), []),
    safeLoad('Study Revisions', 'study', () => api.getStudyRevisions(), []),
    safeLoad('Study Plans', 'study', () => api.getStudyPlans(), []),
    safeLoad<StudyPlanTask[]>('Study Plan Tasks', 'study', () => api.getStudyPlanTasks(), []),
    safeLoad<StudyGoal[]>('Study Goals', 'study', () => api.getStudyGoals(), []),
    safeLoad<StudyExam[]>('Study Exams', 'study', () => api.getStudyExams(), []),
    safeLoad<StudySubject[]>('Study Subjects', 'study', () => api.getStudySubjects(), []),
    safeLoad<TimeBlock[]>('Time Blocks', null, () => api.getTimeBlocks(todayStr), []),
    safeLoad<FocusSession[]>('Focus Sessions', null, () => api.getFocusSessions(), []),
    loadCalendarReadOnly(),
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
      studyExams,
      studySubjects,
      hunterQuests: popupState.quests,
      healthObjectives,
      maintenanceObjectives,
      importantTaskIds: readImportantTaskIds(userId),
      hunterBossObjective: buildBossObjectiveFromCache(userId),
    },
    {
      config,
      preferences,
      contextPrefs,
      rolloutFlags,
      existingTimeBlocks: timeBlocks,
      googleCalendarEvents,
      googleCalendarConnected,
      googleCalendarLastSyncAt,
      googleCalendarError,
      userOverrides: overrides,
      focusSessions,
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

  const healthyCategories = MISSION_CATEGORY_ORDER.filter((c) => !catErrors[c]);
  if (!isOffline && healthyCategories.length > 0) {
    saveCategorySyncSuccess(userId, healthyCategories, nowIso);
  }
  setCachedMissionBoard(board);
  saveStaleBoardSnapshot(userId, todayStr, board);
  recordGenerationDiagnostics(userId, board.generationDiagnostics);

  recordMissionAuditEvent({
    userId,
    eventType: 'mission_generated',
    dateStr: todayStr,
    note: `Generated ${board.missions.length} mission(s) (${board.progress.overdue} overdue).`,
  });

  const rotationSources: RotationSourceDataset = {
    userId,
    todayStr,
    timezone,
    nowIso,
    studySubjects,
    studyTopics,
    studyPlanTasks,
    studyRevisions,
    habits,
    healthObjectives,
  };
  const selectorMode = resolveEffectiveSelectorMode({
    flag: loadSequentialSelectorFlag(userId),
    userId,
  });
  let rotation: RotationSyncEnvelope | null = null;
  if (selectorMode.activeOwner === 'sequential') {
    rotation = await syncSequentialRotation({
      sources: rotationSources,
      allowServerSync: !isOffline,
    });
  } else if (selectorMode.isShadowOnly) {
    const existingState = loadPersistedRotationState(userId, todayStr);
    const shadow = runSequentialShadowEvaluation({
      currentState: existingState,
      sources: rotationSources,
      activeLegacyMissionId: board.criticalDirectives[0]?.missionId ?? null,
    });
    rotation = {
      state: existingState,
      activeMission: null,
      counts: {
        study: studyTopics.filter((t) => !t.deletedAt && !(t.theory && t.practice && t.pyq)).length,
        habit: habits.filter((h) => !h.archived && !h.deletedAt).length,
        health: healthObjectives.filter((o) => !o.archived && !o.deletedAt).length,
      },
      skippedOs: [],
      reason: 'retained_active',
      note: shadow.predictedCanonicalKey
        ? `Shadow preview: next predicted ${shadow.predictedOs?.toUpperCase()} (${shadow.predictedSourceId}); legacy board remains active.`
        : 'Shadow preview active; legacy board remains active.',
      verificationSource: 'client_local',
      pendingServerSync: false,
      syncedAt: null,
    };
  }

  const usedStale = Boolean(isOffline || errors.length > 0);
  return {
    board,
    weeklyReport,
    rotation,
    source: isOffline ? 'offline' : errors.length > 0 ? 'partial' : 'live',
    errors,
    categorySync: buildCategorySync(catErrors, usedStale),
    isOffline,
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
    targetProgress?: number;
    progressUnit?: string;
  }
): UserConfiguredObjective {
  const cleanTitle = input.title.trim().slice(0, 120);
  if (!cleanTitle) {
    throw new Error('Objective title is required.');
  }
  const nowIso = new Date().toISOString();
  const targetProgress =
    typeof input.targetProgress === 'number' && Number.isFinite(input.targetProgress) && input.targetProgress > 1
      ? Math.min(10_000, Math.round(input.targetProgress))
      : undefined;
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
    targetProgress,
    progressUnit: targetProgress ? input.progressUnit?.trim().slice(0, 20) || 'min' : undefined,
    progressByDate: targetProgress ? {} : undefined,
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
      const occurrenceDate = resolveRecurringOccurrenceKey(updated, nowIso);
      await emitVerifiedProgressionEvent({
        ownerUid: userId,
        eventType: 'TASK_COMPLETED',
        sourceModule: 'tasks',
        sourceRecordId: updated.id,
        occurredAt: updated.completedAt || nowIso,
        evidence: {
          title: updated.title,
          timezone,
          occurrenceDate,
          verified: true,
        },
      }).catch(() => undefined);

      if (updated.topicId || updated.subjectCode || (updated.subtasks && updated.subtasks.length > 0)) {
        const [allTopics, allSubjects] = await Promise.all([
          api.getStudyTopics(),
          api.getStudySubjects(),
        ]);
        await syncTaskAndStudyLifecycle({
          uid: userId,
          task: updated,
          previousStatus: 'todo',
          allTopics,
          allSubjects,
          topicSaver: (t) => api.saveStudyTopic(t),
          subjectSaver: (s) => api.saveStudySubject(s),
          timezone,
        }).catch(() => undefined);
      }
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

        const tasks = await api.getTasks().catch(() => []);
        await syncLinkedTasksFromStudyTopic({
          topic: patched,
          tasks,
          updateTaskFn: (id, patch) => api.updateTask(id, patch),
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

/**
 * Re-fetches the single authoritative source record before retry/completion so
 * multi-device updates, deletions, or external reschedules always reconcile first.
 */
export async function fetchFreshAuthoritativeSource(
  mission: DailyMission,
  userId: string,
  todayStr: string
): Promise<AuthoritativeSourceRecord> {
  switch (mission.sourceType) {
    case 'task': {
      const tasks = await api.getTasks();
      const record = tasks.find((t) => t.id === mission.sourceId);
      return { kind: 'task', record };
    }
    case 'habit': {
      const habits = await api.getHabits();
      const record = habits.find((h) => h.id === mission.sourceId);
      return {
        kind: 'habit',
        record,
        dateStr: mission.completionAction.dateStr || todayStr,
      };
    }
    case 'study_topic': {
      const topics = await api.getStudyTopics();
      const record = topics.find((t) => t.id === mission.sourceId);
      return {
        kind: 'study_topic',
        record,
        stage: mission.completionAction.stage,
      };
    }
    case 'study_revision': {
      const revs = await api.getStudyRevisions();
      const record = revs.find((r) => r.id === mission.sourceId);
      return { kind: 'study_revision', record, todayStr };
    }
    case 'study_plan_task': {
      const pts = await api.getStudyPlanTasks();
      const record = pts.find((t) => t.id === mission.sourceId);
      return { kind: 'study_plan_task', record };
    }
    case 'study_goal': {
      const goals = await api.getStudyGoals();
      const record = goals.find((g) => g.id === mission.sourceId);
      return { kind: 'study_goal', record };
    }
    case 'hunter_quest': {
      const popupState = loadSystemPopupState(userId);
      const record = popupState.quests.find((q) => q.id === mission.sourceId);
      return { kind: 'hunter_quest', record };
    }
    default:
      return { kind: 'none', record: null };
  }
}

export async function executeDailyMissionCompletion(params: {
  mission: DailyMission;
  userId: string;
  timezone: string;
  difficulty?: RevisionDifficulty;
}): Promise<MissionCompletionResult> {
  const rolloutFlags = loadRolloutFlags(params.userId);
  const rolloutGate = isActionAllowedByRollout(rolloutFlags, 'complete_source');
  if (!rolloutGate.allowed) {
    return {
      status: 'delegated',
      message: rolloutGate.reason || 'Read-only shadow preview active.',
      sourceType: params.mission.sourceType,
      sourceId: params.mission.sourceId,
    };
  }
  const todayStr = resolveLocalDateKey(new Date(), params.timezone);

  // Reconcile fresh authoritative source state before writing (Data Integrity Guardian)
  if (
    params.mission.sourceType !== 'health_objective' &&
    params.mission.sourceType !== 'maintenance_objective'
  ) {
    try {
      const freshSource = await fetchFreshAuthoritativeSource(params.mission, params.userId, todayStr);
      const check = verifyMissionIntegrityBeforeCompletion({
        mission: params.mission,
        authenticatedUid: params.userId,
        freshSource,
        rolloutFlags,
        processedCompletionKeys: loadProcessedCompletionKeys(params.userId),
      });
      if (!check.ok) {
        if (check.action === 'reconcile_completed' || check.action === 'remove_deleted') {
          invalidateMissionBoardCache(params.userId);
          emitDailyMissionsUpdated(params.userId);
          return {
            status: 'duplicate',
            message: check.message,
            sourceType: params.mission.sourceType,
            sourceId: params.mission.sourceId,
          };
        }
        return {
          status: 'failed',
          message: check.message,
          sourceType: params.mission.sourceType,
          sourceId: params.mission.sourceId,
          error: check.code,
        };
      }
    } catch (err) {
      return {
        status: 'failed',
        message: 'Could not verify authoritative source before completion. Please retry.',
        sourceType: params.mission.sourceType,
        sourceId: params.mission.sourceId,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  const deps = createSourceCompletionDeps(params.userId, params.timezone);
  const res = await missionCompletionCoordinator.execute(params.mission, deps, {
    difficulty: params.difficulty,
  });
  if (res.status === 'completed') {
    recordProcessedCompletionKey(
      params.userId,
      buildCanonicalCompletionEventKey(params.mission, params.userId)
    );
    clearFailedCompletion(params.userId, params.mission.missionId);
    recordMissionAuditEvent({
      userId: params.userId,
      eventType: 'mission_completed',
      dateStr: todayStr,
      mission: params.mission,
      note: `Completed: ${params.mission.title}`,
    });
    invalidateMissionBoardCache(params.userId);
    emitDailyMissionsUpdated(params.userId);
  } else if (res.status === 'failed') {
    recordFailedCompletion(params.userId, {
      missionId: params.mission.missionId,
      sourceType: params.mission.sourceType,
      sourceId: params.mission.sourceId,
      title: params.mission.title,
      category: params.mission.category,
      error: res.error || res.message,
      failedAt: new Date().toISOString(),
    });
    recordMissionAuditEvent({
      userId: params.userId,
      eventType: 'completion_failed',
      dateStr: todayStr,
      mission: params.mission,
      note: `Completion failed: ${res.error || res.message}`,
    });
  }
  return res;
}

/**
 * Authoritative Partial Progress Updater.
 *
 * - Persists partial progress ONLY inside the appropriate source record.
 * - NEVER falsely marks partially completed work as fully completed.
 * - Dispatches completion progression ONLY when actual target is reached.
 */
export async function updateMissionPartialProgress(params: {
  mission: DailyMission;
  userId: string;
  timezone: string;
  currentValue: number;
}): Promise<PartialProgressResult> {
  const rolloutGate = isActionAllowedByRollout(loadRolloutFlags(params.userId), 'complete_source');
  if (!rolloutGate.allowed) {
    return {
      status: 'unsupported',
      message: rolloutGate.reason || 'Read-only shadow preview active.',
    };
  }
  const { mission, userId, timezone } = params;
  const safeValue = Math.max(0, Number(params.currentValue));
  if (!Number.isFinite(safeValue)) {
    return { status: 'failed', message: 'Invalid progress value.' };
  }
  const todayStr = resolveLocalDateKey(new Date(), timezone);

  try {
    if (mission.sourceType === 'study_goal') {
      const goals = await api.getStudyGoals();
      const goal = goals.find((g) => g.id === mission.sourceId && (!g.userId || g.userId === userId));
      if (!goal) return { status: 'failed', message: 'Study goal not found.' };
      const target = Math.max(1, goal.targetValue || 1);
      const clamped = Math.min(target, safeValue);
      const isComplete = clamped >= target;
      const updated: StudyGoal = {
        ...goal,
        currentValue: clamped,
        status: isComplete ? 'completed' : 'active',
        updatedAt: new Date().toISOString(),
      };
      await api.saveStudyGoal(updated);
      if (isComplete && goal.status !== 'completed') {
        await emitVerifiedProgressionEvent({
          ownerUid: userId,
          eventType: 'STUDY_GOAL_COMPLETED',
          sourceModule: 'study_os',
          sourceRecordId: updated.id,
          occurredAt: updated.updatedAt,
          evidence: { title: updated.title, timezone, verified: true },
        }).catch(() => undefined);
      }
      recordMissionAuditEvent({
        userId,
        eventType: isComplete ? 'mission_completed' : 'progress_updated',
        dateStr: todayStr,
        mission,
        note: `Progress ${clamped}/${target}${goal.unit ? ` ${goal.unit}` : ''} on ${mission.title}`,
      });
      invalidateMissionBoardCache(userId);
      emitDailyMissionsUpdated(userId);
      return {
        status: isComplete ? 'completed' : 'updated',
        message: isComplete ? 'Goal target reached!' : `Saved partial progress (${clamped}/${target}).`,
        newCurrent: clamped,
        target,
        unit: goal.unit,
      };
    }

    if (
      mission.sourceType === 'health_objective' ||
      mission.sourceType === 'maintenance_objective'
    ) {
      const existing = loadUserConfiguredObjectives(userId);
      const idx = existing.findIndex((o) => o.id === mission.sourceId && o.userId === userId);
      if (idx < 0) return { status: 'failed', message: 'Objective not found.' };
      const obj = existing[idx];
      const target =
        typeof obj.targetProgress === 'number' && obj.targetProgress > 1
          ? Math.round(obj.targetProgress)
          : 1;
      const clamped = Math.min(target, safeValue);
      const isComplete = clamped >= target;
      const progressByDate = { ...(obj.progressByDate ?? {}), [todayStr]: clamped };
      const completedDates = Array.isArray(obj.completedDates) ? [...obj.completedDates] : [];
      if (isComplete && !completedDates.includes(todayStr)) {
        completedDates.push(todayStr);
      } else if (!isComplete) {
        const i = completedDates.indexOf(todayStr);
        if (i >= 0) completedDates.splice(i, 1);
      }
      const next = [...existing];
      next[idx] = {
        ...obj,
        progressByDate,
        completedDates,
        updatedAt: new Date().toISOString(),
      };
      saveUserConfiguredObjectives(userId, next);
      recordMissionAuditEvent({
        userId,
        eventType: isComplete ? 'mission_completed' : 'progress_updated',
        dateStr: todayStr,
        mission,
        note: `Progress ${clamped}/${target}${obj.progressUnit ? ` ${obj.progressUnit}` : ''} on ${mission.title}`,
      });
      emitDailyMissionsUpdated(userId);
      return {
        status: isComplete ? 'completed' : 'updated',
        message: isComplete
          ? 'Objective completed!'
          : `Saved partial progress (${clamped}/${target}${obj.progressUnit ? ` ${obj.progressUnit}` : ''}).`,
        newCurrent: clamped,
        target,
        unit: obj.progressUnit,
      };
    }

    return {
      status: 'unsupported',
      message: 'Track partial progress directly inside this item’s source module.',
    };
  } catch (err) {
    const error = err instanceof Error ? err.message : 'Unable to update progress.';
    recordMissionAuditEvent({
      userId,
      eventType: 'completion_failed',
      dateStr: todayStr,
      mission,
      note: `Partial progress update failed: ${error}`,
    });
    return { status: 'failed', message: error, error };
  }
}

/**
 * Loads the fresh Study OS, Habit OS, and Health OS datasets needed to verify
 * completion and advance the Sequential Cross-OS Rotation Queue cleanly.
 */
export async function loadRotationSourcesDataset(
  userId: string,
  timezone: string
): Promise<RotationSourceDataset> {
  const now = new Date();
  const nowIso = now.toISOString();
  const todayStr = resolveLocalDateKey(now, timezone);
  const safe = async <T>(fn: () => Promise<T>, fallback: T): Promise<T> => {
    try {
      return await fn();
    } catch {
      return fallback;
    }
  };
  const [studySubjects, studyTopics, studyPlanTasks, studyRevisions, habits] = await Promise.all([
    safe<StudySubject[]>(() => api.getStudySubjects(), []),
    safe<StudyTopic[]>(() => api.getStudyTopics(), []),
    safe<StudyPlanTask[]>(() => api.getStudyPlanTasks(), []),
    safe(() => api.getStudyRevisions(), []),
    safe<Habit[]>(() => api.getHabits(), []),
  ]);
  const healthObjectives = loadUserConfiguredObjectives(userId).filter((o) => o.kind === 'health');
  return {
    userId,
    todayStr,
    timezone,
    nowIso,
    studySubjects,
    studyTopics,
    studyPlanTasks,
    studyRevisions,
    habits,
    healthObjectives,
  };
}

/**
 * Completes the active Sequential Rotation mission via its authoritative source OS
 * module FIRST, then verifies & advances the rotation cursor monotonically.
 */
export async function completeSequentialRotationMission(params: {
  mission: DailyMission;
  canonicalKey: string;
  userId: string;
  timezone: string;
  difficulty?: RevisionDifficulty;
}): Promise<{
  completion: MissionCompletionResult;
  rotation: RotationSyncEnvelope | null;
}> {
  const completion = await executeDailyMissionCompletion({
    mission: params.mission,
    userId: params.userId,
    timezone: params.timezone,
    difficulty: params.difficulty,
  });

  if (completion.status !== 'completed' && completion.status !== 'duplicate') {
    return { completion, rotation: null };
  }

  const sources = await loadRotationSourcesDataset(params.userId, params.timezone);
  const rotation = await reportRotationCompletionToServer({
    userId: params.userId,
    canonicalKey: params.canonicalKey,
    todayStr: sources.todayStr,
    timezone: params.timezone,
    sources,
    sourceConfirmedCompleted: completion.status === 'completed',
  });
  invalidateMissionBoardCache(params.userId);
  emitDailyMissionsUpdated(params.userId);
  return { completion, rotation };
}

export async function releaseSequentialRotationMissionLock(params: {
  userId: string;
  timezone: string;
  action: 'skip' | 'cancel' | 'reschedule';
  targetDate?: string;
}): Promise<RotationSyncEnvelope> {
  const sources = await loadRotationSourcesDataset(params.userId, params.timezone);
  const released = await releaseRotationLockLocally({
    sources,
    action: params.action,
    targetDate: params.targetDate,
  });
  invalidateMissionBoardCache(params.userId);
  emitDailyMissionsUpdated(params.userId);
  return {
    state: released.state,
    activeMission: released.activeMission,
    counts: released.queues.counts,
    skippedOs: released.skippedOs,
    reason: released.reason,
    note: released.note,
    verificationSource: 'client_local',
    pendingServerSync: true,
    syncedAt: null,
  };
}
