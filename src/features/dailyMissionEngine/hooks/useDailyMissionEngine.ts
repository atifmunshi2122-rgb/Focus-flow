import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../../../context/AppContext.tsx';
import { DEFAULT_TIMEZONE } from '../../../lib/dateTime.ts';
import { resolveOwnerUid } from '../../gamification/gameMode/gameModeStore.ts';
import { SYSTEM_POPUP_EVENT } from '../../gamification/systemPopup/systemPopupStore.ts';
import type { RevisionDifficulty } from '../../../types/study.ts';
import type { DailyMission } from '../types/mission.types.ts';
import type { UserObjectiveSchedule } from '../types/missionSource.types.ts';
import type { LifeOSPreferences, WeeklyPerformanceReport } from '../types/scheduling.types.ts';
import type { LifeOSMissionBoardSnapshot } from '../engine/missionGenerator.ts';
import { msUntilNextLocalDay } from '../engine/missionScheduler.ts';
import {
  addUserConfiguredObjective,
  DAILY_MISSIONS_UPDATED_EVENT,
  deleteUserConfiguredObjective,
  executeDailyMissionCompletion,
  loadDailyMissionBoard,
} from '../services/missionService.ts';
import {
  loadLifeOSPreferences,
  rescheduleMissionToDate,
  saveLifeOSPreferences,
} from '../services/missionSchedulerService.ts';

/**
 * Full Life OS Daily Mission Engine hook combining:
 * - Three-sector automatic mission board generation (Tasks, Study OS, Life OS + Hunter)
 * - Dependency evaluation, workload balancing, non-overlapping time-block schedule plan
 * - Missed-mission recovery & explicit user-authorized rescheduling
 * - Real 7-day Weekly Performance Report & Life OS customization preferences
 */
export function useDailyMissionEngine(options?: { autoLoad?: boolean }) {
  const autoLoad = options?.autoLoad ?? true;
  const { user, firebaseUser, settings, showToast } = useApp();
  const uid = resolveOwnerUid(firebaseUser?.uid, user?.id);
  const timezone = settings?.timezone || DEFAULT_TIMEZONE;

  const [board, setBoard] = useState<LifeOSMissionBoardSnapshot | null>(null);
  const [weeklyReport, setWeeklyReport] = useState<WeeklyPerformanceReport | null>(null);
  const [preferences, setPreferences] = useState<LifeOSPreferences>(() => loadLifeOSPreferences(uid));
  const [loading, setLoading] = useState<boolean>(autoLoad);
  const [source, setSource] = useState<'live' | 'cached' | 'partial'>('live');
  const [errors, setErrors] = useState<string[]>([]);
  const [busyMissionId, setBusyMissionId] = useState<string | null>(null);
  const reqIdRef = useRef(0);

  useEffect(() => {
    setPreferences(loadLifeOSPreferences(uid));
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
        setSource(res.source);
        setErrors(res.errors);
      } catch (err) {
        if (reqIdRef.current !== reqId) return;
        setErrors([err instanceof Error ? err.message : 'Unable to refresh Life OS missions.']);
      } finally {
        if (reqIdRef.current === reqId) setLoading(false);
      }
    },
    [uid, timezone, board]
  );

  useEffect(() => {
    if (!autoLoad) return;
    void refresh(true);

    const onUpdated = () => {
      void refresh(true);
    };
    window.addEventListener(DAILY_MISSIONS_UPDATED_EVENT, onUpdated);
    window.addEventListener(SYSTEM_POPUP_EVENT, onUpdated);
    return () => {
      window.removeEventListener(DAILY_MISSIONS_UPDATED_EVENT, onUpdated);
      window.removeEventListener(SYSTEM_POPUP_EVENT, onUpdated);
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

  const rescheduleMission = useCallback(
    async (mission: DailyMission, targetDate: string) => {
      setBusyMissionId(mission.missionId);
      try {
        const res = await rescheduleMissionToDate({ userId: uid, mission, targetDate });
        showToast?.(res.message, res.ok ? 'success' : 'info');
        if (res.ok) await refresh(true);
        return res;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Reschedule failed.';
        showToast?.(msg, 'error');
        return { ok: false, message: msg };
      } finally {
        setBusyMissionId((cur) => (cur === mission.missionId ? null : cur));
      }
    },
    [uid, refresh, showToast]
  );

  const updatePreferences = useCallback(
    async (patch: Partial<LifeOSPreferences>) => {
      const next = saveLifeOSPreferences(uid, patch);
      setPreferences(next);
      await refresh(true);
    },
    [uid, refresh]
  );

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

  return {
    uid,
    timezone,
    board,
    weeklyReport,
    preferences,
    loading,
    source,
    errors,
    busyMissionId,
    refresh,
    completeMission,
    rescheduleMission,
    updatePreferences,
    createObjective,
    removeObjective,
  };
}
