import { api } from '../../../lib/api.ts';
import type { DailyMission } from '../types/mission.types.ts';
import type { LifeOSNotificationCandidate, LifeOSPreferences } from '../types/scheduling.types.ts';
import { DEFAULT_LIFE_OS_PREFERENCES } from '../types/scheduling.types.ts';
import {
  invalidateMissionBoardCache,
  loadUserConfiguredObjectives,
  saveUserConfiguredObjectives,
} from './missionCache.ts';
import { loadRolloutFlags } from './missionControlsStore.ts';
import { isActionAllowedByRollout } from '../engine/rolloutControl.ts';

const PREFS_STORAGE_PREFIX = 'ff_life_os_prefs_v1_';
const SENT_NOTIF_PREFIX = 'ff_life_os_notified_v1_';

function safeUid(uid: string | null | undefined): string {
  const clean = typeof uid === 'string' ? uid.trim() : '';
  return clean || 'usr_guest';
}

export function loadLifeOSPreferences(uid: string | null | undefined): LifeOSPreferences {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_LIFE_OS_PREFERENCES };
  }
  try {
    const raw = window.localStorage.getItem(`${PREFS_STORAGE_PREFIX}${safeUid(uid)}`);
    if (!raw) return { ...DEFAULT_LIFE_OS_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<LifeOSPreferences>;
    return {
      ...DEFAULT_LIFE_OS_PREFERENCES,
      ...parsed,
      enabledCategories: {
        ...DEFAULT_LIFE_OS_PREFERENCES.enabledCategories,
        ...(parsed.enabledCategories || {}),
      },
      categoryPriorityBoost: {
        ...DEFAULT_LIFE_OS_PREFERENCES.categoryPriorityBoost,
        ...(parsed.categoryPriorityBoost || {}),
      },
      customDependencies: parsed.customDependencies ?? {},
    };
  } catch {
    return { ...DEFAULT_LIFE_OS_PREFERENCES };
  }
}

export function saveLifeOSPreferences(
  uid: string | null | undefined,
  patch: Partial<LifeOSPreferences>
): LifeOSPreferences {
  const current = loadLifeOSPreferences(uid);
  const next: LifeOSPreferences = {
    ...current,
    ...patch,
    enabledCategories: {
      ...current.enabledCategories,
      ...(patch.enabledCategories || {}),
    },
    categoryPriorityBoost: {
      ...current.categoryPriorityBoost,
      ...(patch.categoryPriorityBoost || {}),
    },
    customDependencies: patch.customDependencies ?? current.customDependencies,
  };
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(`${PREFS_STORAGE_PREFIX}${safeUid(uid)}`, JSON.stringify(next));
    } catch {
      // ignore quota errors
    }
  }
  invalidateMissionBoardCache(uid);
  return next;
}

/**
 * Explicit, USER-AUTHORIZED reschedule / postpone bridge.
 * Never silently alters any source due date and never duplicates tasks.
 */
export async function rescheduleMissionToDate(params: {
  userId: string;
  mission: DailyMission;
  targetDate: string; // YYYY-MM-DD
}): Promise<{ ok: boolean; message: string }> {
  const { userId, mission, targetDate } = params;
  const rolloutGate = isActionAllowedByRollout(loadRolloutFlags(userId), 'reschedule_source');
  if (!rolloutGate.allowed) {
    return {
      ok: false,
      message: rolloutGate.reason || 'Read-only shadow preview active.',
    };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
    return { ok: false, message: 'Invalid target date format (expected YYYY-MM-DD).' };
  }

  switch (mission.sourceType) {
    case 'task': {
      await api.updateTask(mission.sourceId, { dueDate: targetDate });
      invalidateMissionBoardCache(userId);
      return { ok: true, message: `Task rescheduled to ${targetDate}.` };
    }
    case 'study_plan_task': {
      const planTasks = await api.getStudyPlanTasks();
      const target = planTasks.find((t) => t.id === mission.sourceId && (!t.userId || t.userId === userId));
      if (!target) return { ok: false, message: 'Study plan task not found.' };
      await api.saveStudyPlanTask({
        ...target,
        scheduledDate: targetDate,
        updatedAt: new Date().toISOString(),
      });
      invalidateMissionBoardCache(userId);
      return { ok: true, message: `Study plan task moved to ${targetDate}.` };
    }
    case 'health_objective':
    case 'maintenance_objective': {
      const existing = loadUserConfiguredObjectives(userId);
      const idx = existing.findIndex((o) => o.id === mission.sourceId && o.userId === userId);
      if (idx < 0) return { ok: false, message: 'Configured objective not found.' };
      const updated = {
        ...existing[idx],
        scheduledDate: targetDate,
        updatedAt: new Date().toISOString(),
      };
      const copy = [...existing];
      copy[idx] = updated;
      saveUserConfiguredObjectives(userId, copy);
      invalidateMissionBoardCache(userId);
      return { ok: true, message: `Objective rescheduled to ${targetDate}.` };
    }
    default:
      return {
        ok: false,
        message: 'Adjust this item directly in its source module to preserve scheduling rules.',
      };
  }
}

export function isWithinQuietHours(
  currentHour: number | undefined,
  quietHours: { startHour: number; endHour: number } | null | undefined
): boolean {
  if (typeof currentHour !== 'number' || !Number.isFinite(currentHour) || !quietHours) {
    return false;
  }
  const h = ((Math.floor(currentHour) % 24) + 24) % 24;
  const start = ((Math.floor(quietHours.startHour) % 24) + 24) % 24;
  const end = ((Math.floor(quietHours.endHour) % 24) + 24) % 24;
  if (start === end) return false;
  if (start < end) {
    return h >= start && h < end;
  }
  // Overnight quiet hours (e.g., 22:00 -> 07:00)
  return h >= start || h < end;
}

/**
 * Controlled, duplicate-safe notification candidate planner.
 * Strictly honors user consent (`notificationsEnabled`), quiet hours,
 * completed/paused/cancelled/ineligible suppression, and stable dedupe keys.
 */
export function collectLifeOSNotificationCandidates(params: {
  uid: string;
  todayStr: string;
  missions: readonly DailyMission[];
  notificationsEnabled: boolean;
  quietHours?: { startHour: number; endHour: number } | null;
  currentHour?: number;
  suppressedMissionIds?: ReadonlySet<string>;
  seenDedupeKeys?: ReadonlySet<string>;
}): LifeOSNotificationCandidate[] {
  if (!params.notificationsEnabled) return [];
  if (isWithinQuietHours(params.currentHour, params.quietHours)) return [];
  const candidates: LifeOSNotificationCandidate[] = [];

  for (const m of params.missions) {
    if (
      m.status === 'completed' ||
      m.skippedForDate === params.todayStr ||
      m.dependencyStatus === 'locked' ||
      Boolean(m.deferredReason) ||
      Boolean(m.postponedUntilDate && m.postponedUntilDate > params.todayStr) ||
      params.suppressedMissionIds?.has(m.missionId)
    ) {
      continue;
    }
    if (m.priority === 'P0' && m.isOverdue) {
      candidates.push({
        dedupeKey: `lifeos:${params.todayStr}:overdue:${m.missionId}`,
        kind: 'overdue',
        title: `Overdue: ${m.title}`,
        description: m.dueDate ? `Originally due ${m.dueDate}` : 'Action needed today',
        missionId: m.missionId,
      });
    } else if (m.priority === 'P1' && m.isDueToday) {
      candidates.push({
        dedupeKey: `lifeos:${params.todayStr}:due:${m.missionId}`,
        kind: 'critical_deadline',
        title: `Due Today: ${m.title}`,
        description: 'Scheduled deadline for today',
        missionId: m.missionId,
      });
    } else if (m.sourceType === 'study_revision' && m.isDueToday) {
      candidates.push({
        dedupeKey: `lifeos:${params.todayStr}:rev:${m.missionId}`,
        kind: 'due_revision',
        title: `Revision Due: ${m.title}`,
        description: 'Spaced-repetition recall ready',
        missionId: m.missionId,
      });
    }
  }

  const externalSeen = params.seenDedupeKeys;

  // Filter already-emitted alerts today (capped strictly at 3 alerts per day to prevent spam)
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const storageKey = `${SENT_NOTIF_PREFIX}${safeUid(params.uid)}_${params.todayStr}`;
      const raw = window.localStorage.getItem(storageKey);
      const seen = new Set<string>(raw ? (JSON.parse(raw) as string[]) : []);
      return candidates
        .filter((c) => !seen.has(c.dedupeKey) && !externalSeen?.has(c.dedupeKey))
        .slice(0, 3);
    } catch {
      return candidates
        .filter((c) => !externalSeen?.has(c.dedupeKey))
        .slice(0, 3);
    }
  }
  return candidates
    .filter((c) => !externalSeen?.has(c.dedupeKey))
    .slice(0, 3);
}

export function markLifeOSNotificationSent(
  uid: string,
  todayStr: string,
  dedupeKey: string
): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const storageKey = `${SENT_NOTIF_PREFIX}${safeUid(uid)}_${todayStr}`;
    const raw = window.localStorage.getItem(storageKey);
    const seen = new Set<string>(raw ? (JSON.parse(raw) as string[]) : []);
    seen.add(dedupeKey);
    window.localStorage.setItem(storageKey, JSON.stringify(Array.from(seen).slice(-100)));
  } catch {
    // ignore
  }
}
