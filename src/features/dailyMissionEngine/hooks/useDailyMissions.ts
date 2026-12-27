import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../../../context/AppContext.tsx';
import { DEFAULT_TIMEZONE } from '../../../lib/dateTime.ts';
import { resolveOwnerUid } from '../../gamification/gameMode/gameModeStore.ts';
import { SYSTEM_POPUP_EVENT } from '../../gamification/systemPopup/systemPopupStore.ts';
import type { RevisionDifficulty } from '../../../types/study.ts';
import type { DailyMission, DailyMissionBoardSnapshot } from '../types/mission.types.ts';
import type { UserObjectiveSchedule } from '../types/missionSource.types.ts';
import { msUntilNextLocalDay } from '../engine/missionScheduler.ts';
import {
  addUserConfiguredObjective,
  DAILY_MISSIONS_UPDATED_EVENT,
  deleteUserConfiguredObjective,
  executeDailyMissionCompletion,
  loadDailyMissionBoard,
} from '../services/missionService.ts';
import { loadMissionScheduleConfig, saveMissionScheduleConfig } from '../services/missionCache.ts';

export function useDailyMissions(options?: { autoLoad?: boolean }) {
  const autoLoad = options?.autoLoad ?? true;
  const { user, firebaseUser, settings, showToast } = useApp();
  const uid = resolveOwnerUid(firebaseUser?.uid, user?.id);
  const timezone = settings?.timezone || DEFAULT_TIMEZONE;

  const [board, setBoard] = useState<DailyMissionBoardSnapshot | null>(null);
  const [loading, setLoading] = useState<boolean>(autoLoad);
  const [source, setSource] = useState<'live' | 'cached' | 'partial' | 'offline'>('live');
  const [errors, setErrors] = useState<string[]>([]);
  const [busyMissionId, setBusyMissionId] = useState<string | null>(null);
  const reqIdRef = useRef(0);

  const refresh = useCallback(
    async (forceRefresh = true) => {
      const reqId = ++reqIdRef.current;
      if (forceRefresh) setLoading((prev) => prev || board === null);
      try {
        const res = await loadDailyMissionBoard({ userId: uid, timezone, forceRefresh });
        if (reqIdRef.current !== reqId) return;
        setBoard(res.board);
        setSource(res.source);
        setErrors(res.errors);
      } catch (err) {
        if (reqIdRef.current !== reqId) return;
        setErrors([err instanceof Error ? err.message : 'Unable to refresh daily missions.']);
      } finally {
        if (reqIdRef.current === reqId) setLoading(false);
      }
    },
    [uid, timezone, board]
  );

  // Initial load + listen to local mission / quest updates (zero polling!)
  useEffect(() => {
    if (!autoLoad) return;
    void refresh(false);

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

  // Single-shot refresh at the user's next local midnight boundary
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

  const updateWorkloadLimit = useCallback(
    async (dailyWorkloadLimit: number) => {
      saveMissionScheduleConfig(uid, { dailyWorkloadLimit });
      await refresh(true);
    },
    [uid, refresh]
  );

  return {
    uid,
    timezone,
    board,
    loading,
    source,
    errors,
    busyMissionId,
    config: board?.config ?? loadMissionScheduleConfig(uid),
    refresh,
    completeMission,
    createObjective,
    removeObjective,
    updateWorkloadLimit,
  };
}
