/**
 * FocusFlow — Authoritative Server Unified RPG Service
 *
 * Persists a single canonical Unified RPG character state per user inside the
 * existing `users/{uid}/gamification/state` document (`unifiedState` field)
 * using atomic Firestore transactions (zero new collections, zero extra reads,
 * Firebase Spark compliant).
 *
 * Covers:
 * 1. Canonical Overall XP, Overall Level & persisted Branch Stats (Academic + Combat)
 * 2. 21-stage Rank resolution & canonical next-stage requirements
 * 3. Persistent Universal Coin Wallet (idempotent earn, legacy migration, atomic purchase)
 * 4. Unified Quest Center (verified progress + idempotent coin claim, 0 XP double-mint)
 * 5. Cosmetic Inventory & Equipment (zero XP multipliers)
 */

import type { DatabaseSchema } from './db.js';
import type { XPSource } from '../src/features/gamification/types.js';
import { getAdminFirestore, hasServiceAccountCredentials } from './firebaseAdmin.js';
import {
  GamificationPersistenceError,
  hydrateUserGamificationFromFirestore,
  isDurableFirebaseUserId,
} from './gamificationFirestoreStore.js';
import {
  applyUnifiedActivityOnce,
  calculateUnifiedLevelProgress,
  computeRetroactiveSkillPoints,
  createDefaultUnifiedCharacterProgress,
  getAcademicContributionCount,
  getCombatContributionCount,
  resolveUnifiedRankStage,
} from '../src/features/gamification/unified/unifiedRpgEngine.js';
import type {
  UnifiedActivityEvent,
  UnifiedCharacterProgress,
  UnifiedRankStageId,
  UnifiedRankTierId,
} from '../src/features/gamification/unified/unifiedRpgTypes.js';
import {
  COSMETIC_SHOP_CATALOG,
  createDefaultCoinWallet,
  earnUniversalCoins,
  migrateLegacyHunterCoins,
  purchaseCosmeticItem,
  type UniversalCoinWalletState,
} from '../src/features/gamification/unified/unifiedCoinWallet.js';
import {
  CORE_UNIFIED_QUESTS,
  advanceUnifiedQuestOnce,
  claimUnifiedQuestRewardOnce,
  createDefaultInventoryState,
  equipInventoryItem,
  type EquipmentSlot,
  type UnifiedInventoryState,
  type UnifiedQuestProgressEntry,
} from '../src/features/gamification/unified/unifiedSystemsEngine.js';

export interface UnifiedServerState {
  ownerUid: string;
  character: UnifiedCharacterProgress;
  wallet: UniversalCoinWalletState;
  quests: Record<string, UnifiedQuestProgressEntry>;
  inventory: UnifiedInventoryState;
  updatedAt: string;
  schemaVersion: 1;
}

export interface UnifiedNextStageRequirements {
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
}

export interface UnifiedProfileApiResponse {
  ownerUid: string;
  schemaVersion: 1;
  migrationStatus: 'unified_active';
  sourceAuthority: 'server_unified_rpg';
  overallXp: number;
  overallLevel: number;
  currentLevelXp: number;
  levelXpRequired: number;
  progressPercent: number;
  rankStageId: UnifiedRankStageId;
  rankTierId: UnifiedRankTierId;
  rankStageOrder: number;
  skillPointsTotal: number;
  skillPointsSpent: number;
  skillPointsAvailable: number;
  eligibleForNextTrial: boolean;
  isMaxRankStage: boolean;
  nextStageRequirements: UnifiedNextStageRequirements | null;
  branchStats: UnifiedCharacterProgress['branchStats'];
  wallet: {
    balance: number;
    totalEarned: number;
    totalSpent: number;
    migratedLegacyCoins: number;
    legacyCoinsMigrated: boolean;
    ownedItemIds: string[];
  };
  quests: Record<string, UnifiedQuestProgressEntry>;
  inventory: UnifiedInventoryState;
  updatedAt: string;
}

// Per-process in-memory cache keyed by UID (used for local/guest/tests & fast fallback)
const MEMORY_UNIFIED_STATES = new Map<string, UnifiedServerState>();

export function clearMemoryUnifiedStatesForTests(): void {
  MEMORY_UNIFIED_STATES.clear();
}

function isProductionRuntime(): boolean {
  return process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV);
}

function buildBaselineUnifiedServerState(
  db: DatabaseSchema,
  userId: string
): UnifiedServerState {
  const nowIso = new Date().toISOString();
  const profile = (db.gamificationProfiles || []).find((p) => p.userId === userId);
  const overallXp = Math.max(0, Math.floor(Number(profile?.totalXP ?? 0)));
  const levelInfo = calculateUnifiedLevelProgress(overallXp);

  // Derive conservative verified baseline branch counters from already-persisted records
  const verifiedTopics = (db.studyTopics || []).filter(
    (t) => t.userId === userId && !t.deletedAt && Boolean(t.theory && t.practice)
  );
  const verifiedFocus = (db.focusSessions || []).filter(
    (s) =>
      s.userId === userId &&
      !(s as { deletedAt?: unknown }).deletedAt &&
      s.mode === 'work' &&
      (s.status === 'completed' || (s as unknown as { completed?: boolean }).completed === true) &&
      (s as unknown as { source?: string }).source !== 'manual_log'
  );
  const verifiedTasks = (db.tasks || []).filter(
    (t) => t.userId === userId && !t.deletedAt && t.status === 'completed'
  );

  const verifiedFocusMinutes = verifiedFocus.reduce((acc, s) => {
    const secs = (s as unknown as { actualDurationSeconds?: number }).actualDurationSeconds;
    if (typeof secs === 'number' && Number.isFinite(secs) && secs > 0) {
      return acc + Math.round(secs / 60);
    }
    const mins = Number(s.durationMinutes || 0);
    return acc + (Number.isFinite(mins) && mins > 0 ? Math.round(mins) : 0);
  }, 0);

  const baseChar = createDefaultUnifiedCharacterProgress(userId, { unifiedRpgEnabled: true });
  const character: UnifiedCharacterProgress = {
    ...baseChar,
    overallXp,
    overallLevel: levelInfo.overallLevel,
    skillPointsTotal: computeRetroactiveSkillPoints(levelInfo.overallLevel),
    branchStats: {
      academic: {
        topicsMastered: verifiedTopics.length,
        revisionsCompleted: verifiedTopics.reduce(
          (acc, t) => acc + Math.max(0, Number(t.revisionCount || 0)),
          0
        ),
        goalsCompleted: 0,
        studySessionsCompleted: 0,
      },
      combat: {
        verifiedFocusSessions: verifiedFocus.length,
        verifiedFocusMinutes,
        tasksCompleted: verifiedTasks.length,
        habitsCompleted: 0,
        streakMilestones: 0,
      },
    },
  };
  const rankRes = resolveUnifiedRankStage(character);
  character.currentStageId = rankRes.stage.id;

  return {
    ownerUid: userId,
    character,
    wallet: createDefaultCoinWallet(userId),
    quests: {},
    inventory: createDefaultInventoryState([]),
    updatedAt: nowIso,
    schemaVersion: 1,
  };
}

function normalizeUnifiedServerState(
  raw: Partial<UnifiedServerState> | undefined,
  fallback: UnifiedServerState
): UnifiedServerState {
  if (!raw || typeof raw !== 'object') return fallback;
  const char = raw.character
    ? {
        ...fallback.character,
        ...raw.character,
        ownerUid: fallback.ownerUid,
        branchStats: {
          academic: {
            ...fallback.character.branchStats.academic,
            ...(raw.character.branchStats?.academic || {}),
          },
          combat: {
            ...fallback.character.branchStats.combat,
            ...(raw.character.branchStats?.combat || {}),
          },
        },
        completedTrialStageIds: Array.isArray(raw.character.completedTrialStageIds)
          ? raw.character.completedTrialStageIds
          : fallback.character.completedTrialStageIds,
        lifetimeUniqueSourceKeys: Array.isArray(raw.character.lifetimeUniqueSourceKeys)
          ? raw.character.lifetimeUniqueSourceKeys
          : fallback.character.lifetimeUniqueSourceKeys,
        processedEventIds: Array.isArray(raw.character.processedEventIds)
          ? raw.character.processedEventIds
          : fallback.character.processedEventIds,
        schemaVersion: 1 as const,
      }
    : fallback.character;

  // Never regress below authoritative Study RPG baseline XP
  if (fallback.character.overallXp > char.overallXp) {
    char.overallXp = fallback.character.overallXp;
    const lvl = calculateUnifiedLevelProgress(char.overallXp);
    char.overallLevel = lvl.overallLevel;
    char.skillPointsTotal = Math.max(
      char.skillPointsTotal,
      computeRetroactiveSkillPoints(lvl.overallLevel)
    );
  }
  char.currentStageId = resolveUnifiedRankStage(char).stage.id;

  const wallet: UniversalCoinWalletState = raw.wallet
    ? {
        ...fallback.wallet,
        ...raw.wallet,
        ownerUid: fallback.ownerUid,
        processedEventIds: Array.isArray(raw.wallet.processedEventIds)
          ? raw.wallet.processedEventIds
          : [],
        transactions: Array.isArray(raw.wallet.transactions) ? raw.wallet.transactions : [],
        ownedItemIds: Array.isArray(raw.wallet.ownedItemIds) ? raw.wallet.ownedItemIds : [],
        schemaVersion: 1,
      }
    : fallback.wallet;

  const ownedMerged = Array.from(
    new Set([...(raw.inventory?.ownedItemIds || []), ...wallet.ownedItemIds])
  );
  const inventory: UnifiedInventoryState = {
    ownedItemIds: ownedMerged,
    equippedBySlot: raw.inventory?.equippedBySlot || {},
  };

  return {
    ownerUid: fallback.ownerUid,
    character: char,
    wallet: { ...wallet, ownedItemIds: ownedMerged },
    quests: raw.quests && typeof raw.quests === 'object' ? raw.quests : {},
    inventory,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : fallback.updatedAt,
    schemaVersion: 1,
  };
}

export async function loadUnifiedServerState(
  db: DatabaseSchema,
  userId: string
): Promise<UnifiedServerState> {
  await hydrateUserGamificationFromFirestore(db, userId);
  const baseline = buildBaselineUnifiedServerState(db, userId);
  const mem = MEMORY_UNIFIED_STATES.get(userId);

  if (!isDurableFirebaseUserId(userId) || !hasServiceAccountCredentials()) {
    if (isDurableFirebaseUserId(userId) && isProductionRuntime()) {
      throw new GamificationPersistenceError(
        'Firebase Admin credentials missing in production; refusing ephemeral storage for Unified RPG state.'
      );
    }
    const normalized = normalizeUnifiedServerState(mem, baseline);
    MEMORY_UNIFIED_STATES.set(userId, normalized);
    return normalized;
  }

  try {
    const adminDb = getAdminFirestore();
    const stateRef = adminDb.collection('users').doc(userId).collection('gamification').doc('state');
    const snap = await stateRef.get();
    const docData = snap.exists
      ? (snap.data() as { unifiedState?: Partial<UnifiedServerState> } | undefined)
      : undefined;
    const normalized = normalizeUnifiedServerState(docData?.unifiedState ?? mem, baseline);
    MEMORY_UNIFIED_STATES.set(userId, normalized);
    return normalized;
  } catch (err) {
    if (err instanceof GamificationPersistenceError) throw err;
    throw new GamificationPersistenceError(
      `Failed to hydrate Unified RPG state from Firestore: ${err instanceof Error ? err.message : 'unknown error'}`
    );
  }
}

async function runUnifiedStateMutation<T>(
  db: DatabaseSchema,
  userId: string,
  mutator: (current: UnifiedServerState) => { next: UnifiedServerState; result: T; changed: boolean }
): Promise<T> {
  const baseline = buildBaselineUnifiedServerState(db, userId);

  if (!isDurableFirebaseUserId(userId) || !hasServiceAccountCredentials()) {
    if (isDurableFirebaseUserId(userId) && isProductionRuntime()) {
      throw new GamificationPersistenceError(
        'Firebase Admin credentials missing in production; refusing ephemeral write for Unified RPG state.'
      );
    }
    const current = normalizeUnifiedServerState(MEMORY_UNIFIED_STATES.get(userId), baseline);
    const { next, result, changed } = mutator(current);
    if (changed) {
      MEMORY_UNIFIED_STATES.set(userId, { ...next, updatedAt: new Date().toISOString() });
    } else {
      MEMORY_UNIFIED_STATES.set(userId, current);
    }
    return result;
  }

  const adminDb = getAdminFirestore();
  const stateRef = adminDb.collection('users').doc(userId).collection('gamification').doc('state');

  try {
    return await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(stateRef);
      const docData = snap.exists
        ? (snap.data() as { unifiedState?: Partial<UnifiedServerState> } | undefined)
        : undefined;
      const current = normalizeUnifiedServerState(
        docData?.unifiedState ?? MEMORY_UNIFIED_STATES.get(userId),
        baseline
      );
      const { next, result, changed } = mutator(current);
      if (changed) {
        const stamped: UnifiedServerState = {
          ...next,
          updatedAt: new Date().toISOString(),
        };
        tx.set(
          stateRef,
          {
            unifiedState: stamped,
            updatedAt: stamped.updatedAt,
          },
          { merge: true }
        );
        MEMORY_UNIFIED_STATES.set(userId, stamped);
      } else {
        MEMORY_UNIFIED_STATES.set(userId, current);
      }
      return result;
    });
  } catch (err) {
    if (err instanceof GamificationPersistenceError) throw err;
    throw new GamificationPersistenceError(
      `Atomic Unified RPG Firestore transaction failed: ${err instanceof Error ? err.message : 'unknown error'}`
    );
  }
}

function advanceQuestsForActivity(
  quests: Record<string, UnifiedQuestProgressEntry>,
  event: UnifiedActivityEvent
): Record<string, UnifiedQuestProgressEntry> {
  if (!event.verified) return quests;
  const nextQuests = { ...quests };
  for (const def of CORE_UNIFIED_QUESTS) {
    if (def.verificationSource !== 'verified_event') continue;
    const matches =
      (def.id === 'q_daily_focus_1' &&
        (event.type === 'VERIFIED_FOCUS_SESSION_COMPLETED' ||
          event.type === 'VERIFIED_STUDY_SESSION_COMPLETED')) ||
      (def.id === 'q_daily_topic_1' && event.type === 'STUDY_TOPIC_MASTERED') ||
      (def.id === 'q_weekly_consistency_5' &&
        (event.type === 'VERIFIED_FOCUS_SESSION_COMPLETED' ||
          event.type === 'VERIFIED_STUDY_SESSION_COMPLETED' ||
          event.type === 'STUDY_TOPIC_MASTERED'));

    if (!matches) continue;
    const res = advanceUnifiedQuestOnce(def, nextQuests[def.id], event.eventId, 1, event.occurredAt);
    nextQuests[def.id] = res.entry;
  }
  return nextQuests;
}

function resolveCoinRewardForActivity(
  event: UnifiedActivityEvent
): { amount: number; reason: 'study_activity' | 'focus_session' } | null {
  if (!event.verified) return null;
  switch (event.type) {
    case 'VERIFIED_FOCUS_SESSION_COMPLETED':
      return { amount: 15, reason: 'focus_session' };
    case 'VERIFIED_STUDY_SESSION_COMPLETED':
      return { amount: 15, reason: 'study_activity' };
    case 'STUDY_TOPIC_MASTERED':
      return { amount: 20, reason: 'study_activity' };
    case 'STUDY_GOAL_COMPLETED':
      return { amount: 25, reason: 'study_activity' };
    case 'STUDY_REVISION_COMPLETED':
      return { amount: 10, reason: 'study_activity' };
    case 'TASK_COMPLETED':
      return { amount: 10, reason: 'focus_session' };
    default:
      return null;
  }
}

export function buildUnifiedProfileResponse(state: UnifiedServerState): UnifiedProfileApiResponse {
  const char = state.character;
  const levelInfo = calculateUnifiedLevelProgress(char.overallXp);
  const rankRes = resolveUnifiedRankStage({
    ...char,
    overallLevel: levelInfo.overallLevel,
  });
  const academicCurrent = getAcademicContributionCount(char);
  const combatCurrent = getCombatContributionCount(char);

  const nextStageRequirements: UnifiedNextStageRequirements | null = rankRes.nextStage
    ? {
        stageId: rankRes.nextStage.id,
        tierId: rankRes.nextStage.tierId,
        stageOrder: rankRes.nextStage.stageOrder,
        defaultLabel: rankRes.nextStage.defaultLabel,
        minLevel: rankRes.nextStage.minLevel,
        levelsRemaining: Math.max(0, rankRes.nextStage.minLevel - levelInfo.overallLevel),
        minAcademicCount: rankRes.nextStage.minAcademicCount,
        academicCurrent,
        academicRemaining: Math.max(0, rankRes.nextStage.minAcademicCount - academicCurrent),
        minCombatCount: rankRes.nextStage.minCombatCount,
        combatCurrent,
        combatRemaining: Math.max(0, rankRes.nextStage.minCombatCount - combatCurrent),
        trialRequired: rankRes.nextStage.trialRequired,
        eligibleForTrial: rankRes.eligibleForNextTrial,
      }
    : null;

  const skillPointsTotal = Math.max(
    char.skillPointsTotal,
    computeRetroactiveSkillPoints(levelInfo.overallLevel)
  );
  const skillPointsAvailable = Math.max(0, skillPointsTotal - char.skillPointsSpent);

  return {
    ownerUid: state.ownerUid,
    schemaVersion: 1,
    migrationStatus: 'unified_active',
    sourceAuthority: 'server_unified_rpg',
    overallXp: char.overallXp,
    overallLevel: levelInfo.overallLevel,
    currentLevelXp: levelInfo.currentLevelXp,
    levelXpRequired: levelInfo.levelXpRequired,
    progressPercent: levelInfo.progressPercent,
    rankStageId: rankRes.stage.id,
    rankTierId: rankRes.stage.tierId,
    rankStageOrder: rankRes.stage.stageOrder,
    skillPointsTotal,
    skillPointsSpent: char.skillPointsSpent,
    skillPointsAvailable,
    eligibleForNextTrial: rankRes.eligibleForNextTrial,
    isMaxRankStage: rankRes.isMaxRankStage,
    nextStageRequirements,
    branchStats: char.branchStats,
    wallet: {
      balance: state.wallet.balance,
      totalEarned: state.wallet.totalEarned,
      totalSpent: state.wallet.totalSpent,
      migratedLegacyCoins: state.wallet.migratedLegacyCoins,
      legacyCoinsMigrated: Boolean(state.wallet.legacyCoinsMigrated),
      ownedItemIds: state.wallet.ownedItemIds,
    },
    quests: state.quests,
    inventory: state.inventory,
    updatedAt: state.updatedAt,
  };
}

export async function recordServerUnifiedEvent(
  db: DatabaseSchema,
  userId: string,
  event: UnifiedActivityEvent
): Promise<{
  status: 'applied' | 'duplicate' | 'ineligible';
  reason?: string;
  xpAwarded: number;
  coinsAwarded: number;
  profile: UnifiedProfileApiResponse;
}> {
  return runUnifiedStateMutation<{
    status: 'applied' | 'duplicate' | 'ineligible';
    reason?: string;
    xpAwarded: number;
    coinsAwarded: number;
    profile: UnifiedProfileApiResponse;
  }>(db, userId, (current) => {
    const normalizedEvent: UnifiedActivityEvent = {
      ...event,
      ownerUid: userId,
    };
    const applyRes = applyUnifiedActivityOnce(current.character, normalizedEvent);
    if (applyRes.status !== 'applied') {
      return {
        next: current,
        changed: false,
        result: {
          status: applyRes.status,
          reason: applyRes.reason,
          xpAwarded: 0,
          coinsAwarded: 0,
          profile: buildUnifiedProfileResponse(current),
        },
      };
    }

    const nextQuests = advanceQuestsForActivity(current.quests, normalizedEvent);
    let nextWallet = current.wallet;
    let coinsAwarded = 0;
    const coinPolicy = resolveCoinRewardForActivity(normalizedEvent);
    if (coinPolicy) {
      const earnRes = earnUniversalCoins(nextWallet, {
        sourceEventId: `coin_${normalizedEvent.eventId}`,
        amount: coinPolicy.amount,
        reason: coinPolicy.reason,
        note: `Verified ${normalizedEvent.type}`,
        occurredAt: normalizedEvent.occurredAt,
      });
      if (earnRes.status === 'earned') {
        nextWallet = earnRes.wallet;
        coinsAwarded = coinPolicy.amount;
      }
    }

    const nextState: UnifiedServerState = {
      ...current,
      character: applyRes.state,
      wallet: nextWallet,
      quests: nextQuests,
    };

    return {
      next: nextState,
      changed: true,
      result: {
        status: 'applied',
        xpAwarded: applyRes.xpAwarded,
        coinsAwarded,
        profile: buildUnifiedProfileResponse(nextState),
      },
    };
  });
}

/**
 * Mirrors an already-verified `/gamification/award` event into the authoritative
 * Unified Server State so Study RPG and Unified RPG never diverge on the backend.
 */
export async function syncLegacyAwardIntoUnifiedState(
  db: DatabaseSchema,
  userId: string,
  params: {
    eventId: string;
    source: XPSource;
    sourceId: string;
    authoritativeTotalXp: number;
    durationMinutes?: number;
  }
): Promise<void> {
  const typeMap: Record<XPSource, UnifiedActivityEvent['type'] | null> = {
    topic_completion: 'STUDY_TOPIC_MASTERED',
    focus_session: 'VERIFIED_FOCUS_SESSION_COMPLETED',
    task_completion: 'TASK_COMPLETED',
    daily_goal: 'STUDY_GOAL_COMPLETED',
    streak: 'STREAK_MILESTONE_REACHED',
    achievement: null,
  };
  const sourceKeyPrefix: Record<XPSource, string> = {
    topic_completion: 'topic',
    focus_session: 'focus',
    task_completion: 'task',
    daily_goal: 'goal',
    streak: 'streak',
    achievement: 'achievement',
  };

  const mappedType = typeMap[params.source];
  if (!mappedType) return;

  await runUnifiedStateMutation(db, userId, (current) => {
    const durationMinutes =
      mappedType === 'VERIFIED_FOCUS_SESSION_COMPLETED'
        ? Math.max(5, Math.round(Number(params.durationMinutes ?? 25)))
        : undefined;
    const unifiedEvent: UnifiedActivityEvent = {
      eventId: params.eventId,
      sourceKey: `${sourceKeyPrefix[params.source]}:${params.sourceId}`,
      ownerUid: userId,
      type: mappedType,
      sourceRecordId: params.sourceId,
      occurredAt: new Date().toISOString(),
      verified: true,
      ...(durationMinutes !== undefined ? { metadata: { durationMinutes } } : {}),
    };

    const applyRes = applyUnifiedActivityOnce(current.character, unifiedEvent);
    const syncedChar = { ...applyRes.state };
    // Keep authoritative overallXp monotonically aligned with server profile totalXP
    if (params.authoritativeTotalXp > syncedChar.overallXp) {
      syncedChar.overallXp = Math.floor(params.authoritativeTotalXp);
      const lvl = calculateUnifiedLevelProgress(syncedChar.overallXp);
      syncedChar.overallLevel = lvl.overallLevel;
      syncedChar.skillPointsTotal = Math.max(
        syncedChar.skillPointsTotal,
        computeRetroactiveSkillPoints(lvl.overallLevel)
      );
      syncedChar.currentStageId = resolveUnifiedRankStage(syncedChar).stage.id;
    }

    const nextQuests =
      applyRes.status === 'applied'
        ? advanceQuestsForActivity(current.quests, unifiedEvent)
        : current.quests;

    let nextWallet = current.wallet;
    const coinPolicy = applyRes.status === 'applied' ? resolveCoinRewardForActivity(unifiedEvent) : null;
    if (coinPolicy) {
      const earnRes = earnUniversalCoins(nextWallet, {
        sourceEventId: `coin_${unifiedEvent.eventId}`,
        amount: coinPolicy.amount,
        reason: coinPolicy.reason,
        note: `Verified ${unifiedEvent.type}`,
        occurredAt: unifiedEvent.occurredAt,
      });
      if (earnRes.status === 'earned') {
        nextWallet = earnRes.wallet;
      }
    }

    const nextState: UnifiedServerState = {
      ...current,
      character: syncedChar,
      wallet: nextWallet,
      quests: nextQuests,
    };
    return { next: nextState, changed: true, result: undefined };
  });
}

export async function migrateServerLegacyHunterCoins(
  db: DatabaseSchema,
  userId: string,
  legacyCoins: number
): Promise<{ applied: boolean; wallet: UniversalCoinWalletState }> {
  return runUnifiedStateMutation<{ applied: boolean; wallet: UniversalCoinWalletState }>(
    db,
    userId,
    (current) => {
      const res = migrateLegacyHunterCoins(current.wallet, legacyCoins);
      if (!res.applied) {
        return { next: current, changed: false, result: { applied: false, wallet: current.wallet } };
      }
      const nextState: UnifiedServerState = { ...current, wallet: res.wallet };
      return { next: nextState, changed: true, result: { applied: true, wallet: res.wallet } };
    }
  );
}

export async function purchaseServerCosmeticItem(
  db: DatabaseSchema,
  userId: string,
  itemId: string,
  purchaseRequestId: string
): Promise<{
  status: 'purchased' | 'already_owned' | 'not_found' | 'duplicate' | 'insufficient_funds' | 'invalid';
  wallet: UniversalCoinWalletState;
  inventory: UnifiedInventoryState;
}> {
  return runUnifiedStateMutation<{
    status: 'purchased' | 'already_owned' | 'not_found' | 'duplicate' | 'insufficient_funds' | 'invalid';
    wallet: UniversalCoinWalletState;
    inventory: UnifiedInventoryState;
  }>(db, userId, (current) => {
    const res = purchaseCosmeticItem(current.wallet, itemId, purchaseRequestId);
    if (res.status !== 'purchased') {
      return {
        next: current,
        changed: false,
        result: { status: res.status, wallet: current.wallet, inventory: current.inventory },
      };
    }
    const nextInventory: UnifiedInventoryState = {
      ...current.inventory,
      ownedItemIds: Array.from(new Set([...current.inventory.ownedItemIds, itemId])),
    };
    const nextState: UnifiedServerState = {
      ...current,
      wallet: res.wallet,
      inventory: nextInventory,
    };
    return {
      next: nextState,
      changed: true,
      result: { status: 'purchased', wallet: res.wallet, inventory: nextInventory },
    };
  });
}

export async function equipServerCosmeticItem(
  db: DatabaseSchema,
  userId: string,
  slot: EquipmentSlot,
  itemId: string
): Promise<{ status: 'equipped' | 'not_owned'; inventory: UnifiedInventoryState }> {
  return runUnifiedStateMutation<{
    status: 'equipped' | 'not_owned';
    inventory: UnifiedInventoryState;
  }>(db, userId, (current) => {
    const res = equipInventoryItem(current.inventory, slot, itemId);
    if (res.status !== 'equipped') {
      return {
        next: current,
        changed: false,
        result: { status: 'not_owned', inventory: current.inventory },
      };
    }
    const nextState: UnifiedServerState = { ...current, inventory: res.inventory };
    return {
      next: nextState,
      changed: true,
      result: { status: 'equipped', inventory: res.inventory },
    };
  });
}

export async function claimServerUnifiedQuest(
  db: DatabaseSchema,
  userId: string,
  questId: string,
  claimEventId: string
): Promise<{
  status: 'claimed' | 'not_ready' | 'already_claimed' | 'self_reported_no_verified_reward' | 'not_found';
  coinsAwarded: number;
  xpAwarded: number;
  quests: Record<string, UnifiedQuestProgressEntry>;
  wallet: UniversalCoinWalletState;
}> {
  return runUnifiedStateMutation<{
    status: 'claimed' | 'not_ready' | 'already_claimed' | 'self_reported_no_verified_reward' | 'not_found';
    coinsAwarded: number;
    xpAwarded: number;
    quests: Record<string, UnifiedQuestProgressEntry>;
    wallet: UniversalCoinWalletState;
  }>(db, userId, (current) => {
    const def = CORE_UNIFIED_QUESTS.find((q) => q.id === questId);
    if (!def) {
      return {
        next: current,
        changed: false,
        result: {
          status: 'not_found',
          coinsAwarded: 0,
          xpAwarded: 0,
          quests: current.quests,
          wallet: current.wallet,
        },
      };
    }

    const entry = current.quests[questId];
    if (!entry) {
      return {
        next: current,
        changed: false,
        result: {
          status: 'not_ready',
          coinsAwarded: 0,
          xpAwarded: 0,
          quests: current.quests,
          wallet: current.wallet,
        },
      };
    }

    const claimRes = claimUnifiedQuestRewardOnce(def, entry, claimEventId);
    if (claimRes.status === 'not_ready' || claimRes.status === 'already_claimed') {
      return {
        next: current,
        changed: false,
        result: {
          status: claimRes.status,
          coinsAwarded: 0,
          xpAwarded: 0,
          quests: current.quests,
          wallet: current.wallet,
        },
      };
    }

    let nextWallet = current.wallet;
    let coinsAwarded = 0;
    if (claimRes.status === 'claimed' && claimRes.coinsAwarded > 0) {
      const earnRes = earnUniversalCoins(nextWallet, {
        sourceEventId: `quest_claim_${questId}_${claimEventId}`,
        amount: claimRes.coinsAwarded,
        reason: 'quest_reward',
        note: `Claimed quest: ${def.title}`,
      });
      if (earnRes.status === 'earned') {
        nextWallet = earnRes.wallet;
        coinsAwarded = claimRes.coinsAwarded;
      }
    }

    const nextQuests = { ...current.quests, [questId]: claimRes.entry };
    const nextState: UnifiedServerState = {
      ...current,
      quests: nextQuests,
      wallet: nextWallet,
    };

    return {
      next: nextState,
      changed: true,
      result: {
        status: claimRes.status,
        coinsAwarded,
        xpAwarded: 0, // Verified XP is minted solely by source activity events (no double-mint)
        quests: nextQuests,
        wallet: nextWallet,
      },
    };
  });
}

export { COSMETIC_SHOP_CATALOG, CORE_UNIFIED_QUESTS };
