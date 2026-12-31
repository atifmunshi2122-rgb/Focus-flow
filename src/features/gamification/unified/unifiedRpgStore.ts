/**
 * FocusFlow Unified RPG — UID-Scoped Local Store & Shadow Event Bridge (Phase 2B)
 *
 * - Zero Firestore reads/writes/listeners (Firebase Spark compliant).
 * - Feature-flagged: `unifiedRpgEnabled` defaults to FALSE so existing Study RPG,
 *   Hunter Combat, and Hunter Academic remain completely untouched until opted in.
 */

import type { VerifiedProgressionEvent } from '../progressionEvents.ts';
import {
  type ProgressionModelVersion,
  type UnifiedActivityEvent,
  UnifiedApplyResult,
  UnifiedCharacterProgress,
  UnifiedRankStageId,
  UnifiedRankTierId,
} from './unifiedRpgTypes.ts';
import type {
  UnifiedInventoryState,
  UnifiedQuestProgressEntry,
} from './unifiedSystemsEngine.ts';
import {
  applyUnifiedActivityOnce,
  createDefaultUnifiedCharacterProgress,
} from './unifiedRpgEngine.ts';
import { runGuestProgressionResetMigration } from '../guestProgressionReset.ts';

const UNIFIED_RPG_STORAGE_PREFIX = 'ff_unified_rpg_v1_';
const UNIFIED_SERVER_SNAPSHOT_PREFIX = 'ff_unified_server_snapshot_v1_';
export const UNIFIED_RPG_UPDATED_EVENT = 'ff-unified-rpg-updated';

export interface UnifiedServerHydrationSnapshot {
  ownerUid: string;
  progressionEpoch?: number;
  progressionResetAt?: string;
  progressionModelVersion?: ProgressionModelVersion;
  timezone?: string;
  overallXp: number;
  overallLevel: number;
  currentLevelXp?: number;
  levelXpRequired?: number;
  remainingXp?: number;
  progressPercent?: number;
  overallXpStr?: string;
  overallLevelStr?: string;
  currentLevelXpStr?: string;
  levelXpRequiredStr?: string;
  remainingXpStr?: string;
  rankStageId: UnifiedRankStageId;
  rankTierId: UnifiedRankTierId;
  rankStageOrder: number;
  skillPointsTotal: number;
  skillPointsSpent: number;
  skillPointsAvailable: number;
  eligibleForNextTrial: boolean;
  isMaxRankStage: boolean;
  nextStageRequirements?: {
    stageId: UnifiedRankStageId;
    tierId: UnifiedRankTierId;
    stageOrder: number;
    defaultLabel: string;
    minLevel: number;
    levelsRemaining: number;
    minAcademicCount: number;
    academicCurrent: number;
    academicRemaining: number;
    minCombatCount: number;
    combatCurrent: number;
    combatRemaining: number;
    trialRequired: boolean;
    eligibleForTrial: boolean;
  } | null;
  branchStats: UnifiedCharacterProgress['branchStats'];
  wallet: {
    balance: number;
    totalEarned: number;
    totalSpent: number;
    migratedLegacyCoins: number;
    legacyCoinsMigrated: boolean;
    maxAllowedLegacyCoins?: number;
    ownedItemIds: string[];
  };
  quests: Record<string, UnifiedQuestProgressEntry>;
  inventory: UnifiedInventoryState;
  rpgState?: {
    unlockedSkillIds: string[];
    activeDungeon: {
      dungeonId: string;
      tier: string;
      currentFloor: number;
      maxClearedFloor: number;
      clearedEventIds: string[];
    };
    dungeonRuns?: Array<{
      runId: string;
      title: string;
      grade: 'normal' | 'hard' | 's_rank';
      status: 'active' | 'cleared';
      targetVerifiedSessions: number;
      completedVerifiedSessions: number;
      linkedSourceIds: string[];
      createdAt: string;
      completedAt?: string;
      rewardClaimed: boolean;
      consumedKey?: boolean;
    }>;
    activeBoss: {
      bossId: string;
      category: string;
      name: string;
      maxHp: number;
      currentHp: number;
      phase: string;
      defeated: boolean;
      appliedEventIds: string[];
    };
    defeatedBossIds?: string[];
    legionSoldiers: Array<{
      id: string;
      name: string;
      origin: string;
      rank: string;
      bonusStat: string;
      bonusAmount: number;
      summonedAt: string;
    }>;
    relicInventory: Record<string, number>;
  };
  updatedAt: string;
}

function serverSnapshotKey(uid: string | null | undefined): string {
  return `${UNIFIED_SERVER_SNAPSHOT_PREFIX}${uid?.trim() || 'usr_guest'}`;
}

export function loadUnifiedServerSnapshot(
  uid: string | null | undefined
): UnifiedServerHydrationSnapshot | null {
  if (typeof localStorage === 'undefined') return null;
  const safeUid = uid?.trim() || 'usr_guest';
  try {
    const raw = localStorage.getItem(serverSnapshotKey(safeUid));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<UnifiedServerHydrationSnapshot>;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.overallXp !== 'number') {
      return null;
    }
    return parsed as UnifiedServerHydrationSnapshot;
  } catch {
    return null;
  }
}

export function saveUnifiedServerSnapshot(
  uid: string | null | undefined,
  snapshot: UnifiedServerHydrationSnapshot
): void {
  if (typeof localStorage === 'undefined') return;
  const safeUid = uid?.trim() || snapshot.ownerUid?.trim() || 'usr_guest';
  try {
    localStorage.setItem(serverSnapshotKey(safeUid), JSON.stringify({ ...snapshot, ownerUid: safeUid }));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(UNIFIED_RPG_UPDATED_EVENT, {
          detail: { uid: safeUid, serverSnapshot: snapshot },
        })
      );
    }
  } catch {
    // ignore storage quota errors
  }
}

function storageKey(uid: string | null | undefined): string {
  return `${UNIFIED_RPG_STORAGE_PREFIX}${uid?.trim() || 'usr_guest'}`;
}

export function loadUnifiedCharacterProgress(
  uid: string | null | undefined
): UnifiedCharacterProgress {
  const safeUid = uid?.trim() || 'usr_guest';
  runGuestProgressionResetMigration(safeUid);
  if (typeof localStorage === 'undefined') {
    return createDefaultUnifiedCharacterProgress(safeUid);
  }
  try {
    const raw = localStorage.getItem(storageKey(safeUid));
    if (!raw) return createDefaultUnifiedCharacterProgress(safeUid);
    const parsed = JSON.parse(raw) as Partial<UnifiedCharacterProgress>;
    if (!parsed || typeof parsed !== 'object' || parsed.schemaVersion !== 1) {
      return createDefaultUnifiedCharacterProgress(safeUid);
    }
    const base = createDefaultUnifiedCharacterProgress(safeUid, {
      unifiedRpgEnabled: Boolean(parsed.unifiedRpgEnabled),
    });
    return {
      ...base,
      ...parsed,
      ownerUid: safeUid,
      branchStats: {
        academic: {
          ...base.branchStats.academic,
          ...(parsed.branchStats?.academic || {}),
        },
        combat: {
          ...base.branchStats.combat,
          ...(parsed.branchStats?.combat || {}),
        },
      },
      completedTrialStageIds: Array.isArray(parsed.completedTrialStageIds)
        ? parsed.completedTrialStageIds
        : [],
      lifetimeUniqueSourceKeys: Array.isArray(parsed.lifetimeUniqueSourceKeys)
        ? parsed.lifetimeUniqueSourceKeys
        : [],
      processedEventIds: Array.isArray(parsed.processedEventIds)
        ? parsed.processedEventIds
        : [],
      schemaVersion: 1,
    };
  } catch {
    return createDefaultUnifiedCharacterProgress(safeUid);
  }
}

export function saveUnifiedCharacterProgress(state: UnifiedCharacterProgress): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(storageKey(state.ownerUid), JSON.stringify(state));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(UNIFIED_RPG_UPDATED_EVENT, {
          detail: { uid: state.ownerUid, state },
        })
      );
    }
  } catch {
    // ignore storage quota issues
  }
}

export function setUnifiedRpgEnabled(
  uid: string | null | undefined,
  enabled: boolean
): UnifiedCharacterProgress {
  const current = loadUnifiedCharacterProgress(uid);
  const next: UnifiedCharacterProgress = {
    ...current,
    unifiedRpgEnabled: Boolean(enabled),
  };
  saveUnifiedCharacterProgress(next);
  return next;
}

const ISO_DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Maps an existing VerifiedProgressionEvent to a canonical UnifiedActivityEvent
 * with a deterministic `sourceKey` shared across live events, retries, and imports.
 */
export function mapVerifiedEventToUnifiedEvent(
  event: VerifiedProgressionEvent
): UnifiedActivityEvent | null {
  const recordId = event.sourceRecordId.trim();
  if (!recordId) return null;

  const rawHabitDate =
    typeof event.evidence?.dateStr === 'string' ? event.evidence.dateStr.trim() : '';

  const ownerUid = event.ownerUid.trim() || 'usr_guest';
  // Preserve ONLY the epoch already stamped on the event at creation time.
  // Never substitute the current snapshot epoch here, or old queued events could bypass reset protection.
  const progressionEpoch =
    typeof event.progressionEpoch === 'number' &&
    Number.isInteger(event.progressionEpoch) &&
    event.progressionEpoch >= 1
      ? event.progressionEpoch
      : undefined;

  const base = {
    eventId: event.eventId,
    ownerUid,
    sourceRecordId: recordId,
    occurredAt: event.occurredAt,
    verified: event.evidence?.verified !== false,
    ...(progressionEpoch !== undefined ? { progressionEpoch } : {}),
    metadata: {
      durationMinutes:
        typeof event.evidence?.durationMinutes === 'number'
          ? event.evidence.durationMinutes
          : undefined,
      streakDays:
        typeof event.evidence?.streakDays === 'number'
          ? event.evidence.streakDays
          : undefined,
      title: typeof event.evidence?.title === 'string' ? event.evidence.title : undefined,
      subjectCode:
        typeof event.evidence?.subjectCode === 'string'
          ? event.evidence.subjectCode
          : undefined,
    },
  };

  switch (event.eventType) {
    case 'STUDY_TOPIC_COMPLETED':
      return { ...base, type: 'STUDY_TOPIC_MASTERED', sourceKey: `topic:${recordId}` };
    case 'STUDY_TOPIC_REOPENED':
      return { ...base, type: 'STUDY_TOPIC_REOPENED', sourceKey: `topic_reopen:${recordId}:${event.occurredAt}` };
    case 'STUDY_REVISION_COMPLETED': {
      const rep = event.evidence?.repetition ?? 1;
      return { ...base, type: 'STUDY_REVISION_COMPLETED', sourceKey: `revision:${recordId}:${String(rep)}` };
    }
    case 'STUDY_GOAL_COMPLETED':
      return { ...base, type: 'STUDY_GOAL_COMPLETED', sourceKey: `goal:${recordId}` };
    case 'STUDY_SESSION_COMPLETED':
      return { ...base, type: 'VERIFIED_STUDY_SESSION_COMPLETED', sourceKey: `focus:${recordId}` };
    case 'FOCUS_SESSION_COMPLETED':
      return { ...base, type: 'VERIFIED_FOCUS_SESSION_COMPLETED', sourceKey: `focus:${recordId}` };
    case 'TASK_COMPLETED':
      return { ...base, type: 'TASK_COMPLETED', sourceKey: `task:${recordId}` };
    case 'HABIT_COMPLETED': {
      // Preserve explicit evidence.dateStr verbatim (never rewrite historical completions to UTC today).
      // Reject malformed evidence.dateStr rather than silently substituting another date.
      let habitDate = '';
      if (rawHabitDate) {
        if (!ISO_DATE_ONLY_RE.test(rawHabitDate)) return null;
        habitDate = rawHabitDate;
      } else {
        const fallbackDate = event.occurredAt.slice(0, 10);
        if (!ISO_DATE_ONLY_RE.test(fallbackDate)) return null;
        habitDate = fallbackDate;
      }
      return {
        ...base,
        type: 'HABIT_COMPLETED',
        sourceKey: `habit:${recordId}:${habitDate}`,
        metadata: {
          ...base.metadata,
          habitDate,
        },
      };
    }
    case 'STUDY_STREAK_MILESTONE': {
      const days = event.evidence?.streakDays ?? 0;
      return { ...base, type: 'STREAK_MILESTONE_REACHED', sourceKey: `streak:${String(days)}` };
    }
    default:
      return null;
  }
}

/**
 * Shadow-records a verified progression event into Unified RPG local state ONLY
 * when `unifiedRpgEnabled` is true for that user. Strict no-op when disabled.
 */
export function recordUnifiedShadowEvent(
  event: VerifiedProgressionEvent
): UnifiedApplyResult | null {
  const uid = event.ownerUid?.trim() || 'usr_guest';
  const current = loadUnifiedCharacterProgress(uid);
  if (!current.unifiedRpgEnabled) {
    return null;
  }
  const unifiedEvent = mapVerifiedEventToUnifiedEvent(event);
  if (!unifiedEvent) {
    return null;
  }
  const result = applyUnifiedActivityOnce(current, unifiedEvent);
  if (result.status === 'applied') {
    saveUnifiedCharacterProgress(result.state);
  }
  return result;
}
