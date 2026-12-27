import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../../../context/AppContext.tsx';
import { DEFAULT_TIMEZONE } from '../../../lib/dateTime.ts';
import { resolveOwnerUid } from '../../gamification/gameMode/gameModeStore.ts';
import { SYSTEM_POPUP_EVENT } from '../../gamification/systemPopup/systemPopupStore.ts';
import type { RevisionDifficulty } from '../../../types/study.ts';
import {
  MISSION_CATEGORY_META,
  type DailyMission,
  type MissionCategoryId,
} from '../types/mission.types.ts';
import type { UserObjectiveSchedule } from '../types/missionSource.types.ts';
import type { LifeOSPreferences, WeeklyPerformanceReport } from '../types/scheduling.types.ts';
import type {
  CategorySyncState,
  FailedCompletionRecord,
  MissionAuditEntry,
  MissionAuditEventType,
  MissionTemplate,
  MissionUserOverride,
} from '../types/addendum.types.ts';
import type {
  ContextIntelligencePreferences,
  RolloutFlags,
} from '../types/contextIntelligence.types.ts';
import type { LifeOSMissionBoardSnapshot } from '../engine/missionGenerator.ts';
import { buildMissionTemplateRecord } from '../engine/missionTemplates.ts';
import { msUntilNextLocalDay, resolveLocalDateKey } from '../engine/missionScheduler.ts';
import { invalidateMissionBoardCache } from '../services/missionCache.ts';
import {
  buildInitialCategorySyncStates,
  clearMissionUserOverride,
  loadContextIntelligencePrefs,
  loadFailedCompletions,
  loadMissionAuditLog,
  loadMissionTemplates,
  loadRolloutFlags,
  recordMissionAuditEvent,
  rollbackRolloutToSafeShadow,
  saveContextIntelligencePrefs,
  saveMissionTemplates,
  saveMissionUserOverride,
  saveRolloutFlags,
} from '../services/missionControlsStore.ts';
import {
  addUserConfiguredObjective,
  completeSequentialRotationMission,
  DAILY_MISSIONS_UPDATED_EVENT,
  deleteUserConfiguredObjective,
  executeDailyMissionCompletion,
  loadDailyMissionBoard,
  releaseSequentialRotationMissionLock,
  updateMissionPartialProgress,
} from '../services/missionService.ts';
import type { RotationSyncEnvelope } from '../types/sequentialRotation.types.ts';
import { subscribeRotationCrossTab } from '../services/sequentialRotationStore.ts';
import {
  loadLifeOSPreferences,
  rescheduleMissionToDate,
  saveLifeOSPreferences,
} from '../services/missionSchedulerService.ts';

const CATEGORY_LABELS: Record<MissionCategoryId, string> = {
  tasks: MISSION_CATEGORY_META.tasks.label,
  study: MISSION_CATEGORY_META.study.label,
  hunter: MISSION_CATEGORY_META.hunter.label,
  habits: MISSION_CATEGORY_META.habits.label,
  health: MISSION_CATEGORY_META.health.label,
  maintenance: MISSION_CATEGORY_META.maintenance.label,
};

/**
 * Full Life OS Daily Mission Engine hook combining:
 * - Three-sector automatic mission board generation (Tasks, Study OS, Life OS + Hunter)
 * - Daily Lifecycle (Morning Briefing / Midday Reassessment / Evening Review)
 * - Read-only Google Calendar conflict detection
 * - Partial completion tracking & derived User Control Center overrides
 * - Reusable mission templates, Smart Carry-Forward, bounded Audit Trail & Sync Health
 */
export function useDailyMissionEngine(options?: { autoLoad?: boolean }) {
  const autoLoad = options?.autoLoad ?? true;
  const { user, firebaseUser, settings, showToast } = useApp();
  const uid = resolveOwnerUid(firebaseUser?.uid, user?.id);
  const timezone = settings?.timezone || DEFAULT_TIMEZONE;

  const [board, setBoard] = useState<LifeOSMissionBoardSnapshot | null>(null);
  const [weeklyReport, setWeeklyReport] = useState<WeeklyPerformanceReport | null>(null);
  const [rotation, setRotation] = useState<RotationSyncEnvelope | null>(null);
  const [preferences, setPreferences] = useState<LifeOSPreferences>(() => loadLifeOSPreferences(uid));
  const [contextPrefs, setContextPrefs] = useState<ContextIntelligencePreferences>(() =>
    loadContextIntelligencePrefs(uid)
  );
  const [rolloutFlags, setRolloutFlags] = useState<RolloutFlags>(() => loadRolloutFlags(uid));
  const [categorySync, setCategorySync] = useState<Record<MissionCategoryId, CategorySyncState>>(() =>
    buildInitialCategorySyncStates(uid, CATEGORY_LABELS)
  );
  const [isOffline, setIsOffline] = useState<boolean>(
    () => typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean' && !navigator.onLine
  );
  const [failedActions, setFailedActions] = useState<FailedCompletionRecord[]>(() =>
    loadFailedCompletions(uid)
  );
  const [templates, setTemplates] = useState<MissionTemplate[]>(() => loadMissionTemplates(uid));
  const [auditLog, setAuditLog] = useState<MissionAuditEntry[]>(() => loadMissionAuditLog(uid));
  const [loading, setLoading] = useState<boolean>(autoLoad);
  const [source, setSource] = useState<'live' | 'cached' | 'partial' | 'offline'>('live');
  const [errors, setErrors] = useState<string[]>([]);
  const [busyMissionId, setBusyMissionId] = useState<string | null>(null);
  const reqIdRef = useRef(0);

  useEffect(() => {
    setPreferences(loadLifeOSPreferences(uid));
    setContextPrefs(loadContextIntelligencePrefs(uid));
    setRolloutFlags(loadRolloutFlags(uid));
    setCategorySync(buildInitialCategorySyncStates(uid, CATEGORY_LABELS));
    setFailedActions(loadFailedCompletions(uid));
    setTemplates(loadMissionTemplates(uid));
    setAuditLog(loadMissionAuditLog(uid));
  }, [uid]);

  const refresh = useCallback(
    async (forceRefresh = true) => {
      const reqId = ++reqIdRef.current;
      if (forceRefresh) setLoading((prev) => prev || board === null);
      try {
        const res = await loadDailyMissionBoard({ userId: uid, timezone, forceRefresh });
        if (reqIdRef.current !== reqId) return;
        setBoard(res.board);
        if (res.weeklyReport) setWeeklyReport(res.weeklyReport);
        if (res.rotation) setRotation(res.rotation);
        setSource(res.source);
        setErrors(res.errors);
        setCategorySync(res.categorySync);
        setIsOffline(res.isOffline);
        setFailedActions(loadFailedCompletions(uid));
        setAuditLog(loadMissionAuditLog(uid));
      } catch (err) {
        if (reqIdRef.current !== reqId) return;
        setErrors([err instanceof Error ? err.message : 'Unable to refresh Life OS missions.']);
      } finally {
        if (reqIdRef.current === reqId) setLoading(false);
      }
    },
    [uid, timezone, board]
  );

  // Listen to browser online/offline transitions cleanly (single event hook, zero polling)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onOnline = () => {
      setIsOffline(false);
      if (autoLoad) void refresh(true);
    };
    const onOffline = () => {
      setIsOffline(true);
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [autoLoad, refresh]);

  useEffect(() => {
    if (!autoLoad) return;
    void refresh(true);

    const onUpdated = () => {
      void refresh(true);
    };
    window.addEventListener(DAILY_MISSIONS_UPDATED_EVENT, onUpdated);
    window.addEventListener(SYSTEM_POPUP_EVENT, onUpdated);
    const unsubTabs = subscribeRotationCrossTab(uid, () => {
      void refresh(true);
    });
    return () => {
      window.removeEventListener(DAILY_MISSIONS_UPDATED_EVENT, onUpdated);
      window.removeEventListener(SYSTEM_POPUP_EVENT, onUpdated);
      unsubTabs();
    };
  }, [uid, timezone, autoLoad]); // eslint-disable-line react-hooks/exhaustive-deps

  // Single-shot midnight boundary refresh (zero polling!)
  useEffect(() => {
    if (!autoLoad) return;
    const delayMs = msUntilNextLocalDay(new Date(), timezone);
    const timer = window.setTimeout(() => {
      void refresh(true);
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [uid, timezone, autoLoad, board?.dateStr]); // eslint-disable-line react-hooks/exhaustive-deps

  const logAuditEvent = useCallback(
    (eventType: MissionAuditEventType, note: string, mission?: DailyMission | null) => {
      const dateStr = board?.dateStr || resolveLocalDateKey(new Date(), timezone);
      const next = recordMissionAuditEvent({
        userId: uid,
        eventType,
        dateStr,
        note,
        mission: mission ?? null,
      });
      setAuditLog(next);
    },
    [uid, timezone, board?.dateStr]
  );

  const completeRotationMission = useCallback(
    async (
      mission: DailyMission,
      canonicalKey: string,
      opts?: { difficulty?: RevisionDifficulty }
    ) => {
      setBusyMissionId(mission.missionId);
      try {
        const res = await completeSequentialRotationMission({
          mission,
          canonicalKey,
          userId: uid,
          timezone,
          difficulty: opts?.difficulty,
        });
        if (res.rotation) setRotation(res.rotation);
        setFailedActions(loadFailedCompletions(uid));
        setAuditLog(loadMissionAuditLog(uid));
        if (res.completion.status === 'completed') {
          showToast?.(res.completion.message, 'success');
          await refresh(true);
        } else if (res.completion.status === 'failed') {
          showToast?.(res.completion.error || res.completion.message, 'error');
        } else if (res.completion.status === 'duplicate' || res.completion.status === 'delegated') {
          showToast?.(res.completion.message, 'info');
        }
        return res;
      } finally {
        setBusyMissionId((cur) => (cur === mission.missionId ? null : cur));
      }
    },
    [uid, timezone, refresh, showToast]
  );

  const releaseRotationLock = useCallback(
    async (action: 'skip' | 'cancel' | 'reschedule', targetDate?: string) => {
      try {
        const next = await releaseSequentialRotationMissionLock({
          userId: uid,
          timezone,
          action,
          targetDate,
        });
        setRotation(next);
        showToast?.(next.note, 'info');
        await refresh(true);
        return next;
      } catch (err) {
        showToast?.(err instanceof Error ? err.message : 'Unable to release lock.', 'error');
        return null;
      }
    },
    [uid, timezone, refresh, showToast]
  );

  const completeMission = useCallback(
    async (mission: DailyMission, opts?: { difficulty?: RevisionDifficulty }) => {
      setBusyMissionId(mission.missionId);
      try {
        const res = await executeDailyMissionCompletion({
          mission,
          userId: uid,
          timezone,
          difficulty: opts?.difficulty,
        });
        setFailedActions(loadFailedCompletions(uid));
        setAuditLog(loadMissionAuditLog(uid));
        if (res.status === 'completed') {
          showToast?.(res.message, 'success');
          await refresh(true);
        } else if (res.status === 'failed') {
          showToast?.(res.error || res.message, 'error');
        } else if (res.status === 'duplicate') {
          showToast?.(res.message, 'info');
        }
        return res;
      } finally {
        setBusyMissionId((cur) => (cur === mission.missionId ? null : cur));
      }
    },
    [uid, timezone, refresh, showToast]
  );

  const updatePartialProgress = useCallback(
    async (mission: DailyMission, currentValue: number) => {
      setBusyMissionId(mission.missionId);
      try {
        const res = await updateMissionPartialProgress({
          mission,
          userId: uid,
          timezone,
          currentValue,
        });
        setAuditLog(loadMissionAuditLog(uid));
        showToast?.(res.message, res.status === 'failed' ? 'error' : res.status === 'completed' ? 'success' : 'info');
        if (res.status === 'updated' || res.status === 'completed') {
          await refresh(true);
        }
        return res;
      } finally {
        setBusyMissionId((cur) => (cur === mission.missionId ? null : cur));
      }
    },
    [uid, timezone, refresh, showToast]
  );

  const rescheduleMission = useCallback(
    async (mission: DailyMission, targetDate: string) => {
      setBusyMissionId(mission.missionId);
      try {
        const res = await rescheduleMissionToDate({ userId: uid, mission, targetDate });
        showToast?.(res.message, res.ok ? 'success' : 'info');
        if (res.ok) {
          logAuditEvent('mission_rescheduled', `Rescheduled "${mission.title}" to ${targetDate}`, mission);
          await refresh(true);
        }
        return res;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Reschedule failed.';
        showToast?.(msg, 'error');
        return { ok: false, message: msg };
      } finally {
        setBusyMissionId((cur) => (cur === mission.missionId ? null : cur));
      }
    },
    [uid, refresh, showToast, logAuditEvent]
  );

  const applyOverride = useCallback(
    async (
      mission: DailyMission,
      patch: Partial<Omit<MissionUserOverride, 'missionId' | 'updatedAt'>>,
      auditHint?: { eventType: MissionAuditEventType; note: string }
    ) => {
      saveMissionUserOverride(uid, mission.missionId, patch);
      invalidateMissionBoardCache(uid);
      if (auditHint) {
        logAuditEvent(auditHint.eventType, auditHint.note, mission);
      }
      await refresh(true);
    },
    [uid, refresh, logAuditEvent]
  );

  const resetOverride = useCallback(
    async (missionId: string) => {
      clearMissionUserOverride(uid, missionId);
      invalidateMissionBoardCache(uid);
      await refresh(true);
    },
    [uid, refresh]
  );

  const updatePreferences = useCallback(
    async (patch: Partial<LifeOSPreferences>) => {
      const next = saveLifeOSPreferences(uid, patch);
      setPreferences(next);
      await refresh(true);
    },
    [uid, refresh]
  );

  const updateContextPrefs = useCallback(
    async (patch: Partial<ContextIntelligencePreferences>) => {
      const next = saveContextIntelligencePrefs(uid, patch);
      setContextPrefs(next);
      invalidateMissionBoardCache(uid);
      await refresh(true);
    },
    [uid, refresh]
  );

  const updateRolloutFlags = useCallback(
    async (patch: Partial<Omit<RolloutFlags, 'updatedAt'>>) => {
      const next = saveRolloutFlags(uid, patch);
      setRolloutFlags(next);
      invalidateMissionBoardCache(uid);
      showToast?.('Rollout flag updated.', 'info');
      await refresh(true);
    },
    [uid, refresh, showToast]
  );

  const rollbackToShadow = useCallback(async () => {
    const next = rollbackRolloutToSafeShadow(uid);
    setRolloutFlags(next);
    invalidateMissionBoardCache(uid);
    showToast?.('Rolled back to read-only Shadow Preview mode.', 'info');
    await refresh(true);
  }, [uid, refresh, showToast]);

  const createObjective = useCallback(
    async (input: {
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
    }) => {
      const created = addUserConfiguredObjective(uid, input);
      showToast?.(`Added ${input.kind === 'health' ? 'Health' : 'Maintenance'} goal.`, 'success');
      await refresh(true);
      return created;
    },
    [uid, refresh, showToast]
  );

  const removeObjective = useCallback(
    async (objectiveId: string) => {
      deleteUserConfiguredObjective(uid, objectiveId);
      showToast?.('Objective removed.', 'info');
      await refresh(true);
    },
    [uid, refresh, showToast]
  );

  const createTemplate = useCallback(
    (input: Omit<MissionTemplate, 'id' | 'userId' | 'createdAt' | 'updatedAt'>) => {
      const rec = buildMissionTemplateRecord(uid, input);
      const next = [rec, ...templates];
      saveMissionTemplates(uid, next);
      setTemplates(next);
      showToast?.(`Saved template "${rec.title}". No duplicate tasks created.`, 'success');
      return rec;
    },
    [uid, templates, showToast]
  );

  const removeTemplate = useCallback(
    (templateId: string) => {
      const next = templates.filter((t) => t.id !== templateId);
      saveMissionTemplates(uid, next);
      setTemplates(next);
      showToast?.('Template removed.', 'info');
    },
    [uid, templates, showToast]
  );

  const applyTemplateAsObjective = useCallback(
    async (template: MissionTemplate) => {
      const kind: 'health' | 'maintenance' =
        template.category === 'health' ? 'health' : 'maintenance';
      await createObjective({
        kind,
        title: template.title,
        description: template.objectiveStructure.length
          ? template.objectiveStructure.join(' · ')
          : template.description,
        schedule: template.schedule,
        daysOfWeek: template.daysOfWeek,
        scheduledDate: template.schedule === 'once' ? board?.dateStr : undefined,
        estimatedMinutes: template.estimatedMinutes,
        targetProgress: template.targetProgress,
        progressUnit: template.progressUnit,
      });
    },
    [createObjective, board?.dateStr]
  );

  return {
    uid,
    timezone,
    board,
    weeklyReport,
    rotation,
    preferences,
    contextPrefs,
    rolloutFlags,
    categorySync,
    isOffline,
    failedActions,
    templates,
    auditLog,
    loading,
    source,
    errors,
    busyMissionId,
    refresh,
    completeMission,
    completeRotationMission,
    releaseRotationLock,
    updatePartialProgress,
    rescheduleMission,
    applyOverride,
    resetOverride,
    updatePreferences,
    updateContextPrefs,
    updateRolloutFlags,
    rollbackToShadow,
    createObjective,
    removeObjective,
    createTemplate,
    removeTemplate,
    applyTemplateAsObjective,
    logAuditEvent,
  };
}
