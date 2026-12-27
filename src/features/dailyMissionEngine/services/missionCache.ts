import type {
  DailyMissionBoardSnapshot,
  DailyMissionScheduleConfig,
} from '../types/mission.types.ts';
import type { UserConfiguredObjective } from '../types/missionSource.types.ts';
import {
  DEFAULT_LIFE_OS_PREFERENCES,
  type LifeOSPreferences,
} from '../types/scheduling.types.ts';
import { DEFAULT_MISSION_SCHEDULE_CONFIG } from '../types/mission.types.ts';

const OBJECTIVES_PREFIX = 'ff_daily_mission_goals_v1_';
const CONFIG_PREFIX = 'ff_daily_mission_cfg_v1_';
const BOARD_CACHE_TTL_MS = 90_000;

interface CachedBoardEntry {
  snapshot: DailyMissionBoardSnapshot;
  cachedAt: number;
}

const memoryBoardCache = new Map<string, CachedBoardEntry>();

function safeUid(uid: string | null | undefined): string {
  const clean = typeof uid === 'string' ? uid.trim() : '';
  return clean || 'usr_guest';
}

export function getCachedMissionBoard(
  uid: string | null | undefined,
  dateStr: string,
  ttlMs: number = BOARD_CACHE_TTL_MS
): DailyMissionBoardSnapshot | null {
  const key = `${safeUid(uid)}:${dateStr}`;
  const entry = memoryBoardCache.get(key);
  if (!entry) return null;
  if (entry.snapshot.userId !== safeUid(uid) || entry.snapshot.dateStr !== dateStr) {
    memoryBoardCache.delete(key);
    return null;
  }
  if (Date.now() - entry.cachedAt > ttlMs) return null;
  return entry.snapshot;
}

export function setCachedMissionBoard(snapshot: DailyMissionBoardSnapshot): void {
  const key = `${safeUid(snapshot.userId)}:${snapshot.dateStr}`;
  memoryBoardCache.set(key, {
    snapshot,
    cachedAt: Date.now(),
  });
}

export function invalidateMissionBoardCache(uid?: string | null): void {
  if (!uid) {
    memoryBoardCache.clear();
    return;
  }
  const prefix = `${safeUid(uid)}:`;
  for (const key of Array.from(memoryBoardCache.keys())) {
    if (key.startsWith(prefix)) memoryBoardCache.delete(key);
  }
}

/**
 * Private, UID-scoped local storage for user-configured Health & Maintenance objectives.
 * Never transmitted to external services or AI APIs; zero fabricated default goals.
 */
export function loadUserConfiguredObjectives(
  uid: string | null | undefined
): UserConfiguredObjective[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  const owner = safeUid(uid);
  try {
    const raw = window.localStorage.getItem(`${OBJECTIVES_PREFIX}${owner}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (o): o is UserConfiguredObjective =>
        Boolean(
          o &&
            typeof o === 'object' &&
            typeof (o as UserConfiguredObjective).id === 'string' &&
            typeof (o as UserConfiguredObjective).title === 'string' &&
            ((o as UserConfiguredObjective).kind === 'health' ||
              (o as UserConfiguredObjective).kind === 'maintenance') &&
            (!(o as UserConfiguredObjective).userId ||
              (o as UserConfiguredObjective).userId === owner)
        )
    );
  } catch {
    return [];
  }
}

export function saveUserConfiguredObjectives(
  uid: string | null | undefined,
  objectives: readonly UserConfiguredObjective[]
): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const owner = safeUid(uid);
  try {
    const scoped = objectives.map((o) => ({ ...o, userId: owner }));
    window.localStorage.setItem(`${OBJECTIVES_PREFIX}${owner}`, JSON.stringify(scoped));
  } catch {
    // Ignore storage quota failures gracefully
  }
  invalidateMissionBoardCache(owner);
}

export function loadMissionScheduleConfig(
  uid: string | null | undefined
): DailyMissionScheduleConfig {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_MISSION_SCHEDULE_CONFIG };
  }
  try {
    const raw = window.localStorage.getItem(`${CONFIG_PREFIX}${safeUid(uid)}`);
    if (!raw) return { ...DEFAULT_MISSION_SCHEDULE_CONFIG };
    const parsed = JSON.parse(raw) as Partial<DailyMissionScheduleConfig>;
    const limit = Number(parsed.dailyWorkloadLimit);
    return {
      dailyWorkloadLimit:
        Number.isFinite(limit) && limit >= 1
          ? Math.min(100, Math.round(limit))
          : DEFAULT_MISSION_SCHEDULE_CONFIG.dailyWorkloadLimit,
      includeUnscheduledHighPriorityTopics:
        parsed.includeUnscheduledHighPriorityTopics !== undefined
          ? Boolean(parsed.includeUnscheduledHighPriorityTopics)
          : DEFAULT_MISSION_SCHEDULE_CONFIG.includeUnscheduledHighPriorityTopics,
    };
  } catch {
    return { ...DEFAULT_MISSION_SCHEDULE_CONFIG };
  }
}

export function saveMissionScheduleConfig(
  uid: string | null | undefined,
  config: Partial<DailyMissionScheduleConfig>
): DailyMissionScheduleConfig {
  const merged: DailyMissionScheduleConfig = {
    ...loadMissionScheduleConfig(uid),
    ...config,
  };
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(`${CONFIG_PREFIX}${safeUid(uid)}`, JSON.stringify(merged));
    } catch {
      // ignore
    }
  }
  invalidateMissionBoardCache(uid);
  return merged;
}
