/**
 * FocusFlow — Authoritative Server Unified RPG Service
 *
 * Persists a single canonical Unified RPG character state per user inside the
 * existing `users/{uid}/gamification/state` document (`unifiedState` field)
 * using atomic Firestore transactions (no new Firestore collections).
 *
 * Security & Integrity Invariants:
 * 1. Server-side event verification against persisted DB/Firestore records — never
 *    trusts client-submitted `verified`, XP, `occurredAt`, or focus duration metadata.
 * 2. P0 Habit Date Verification: requires exact `YYYY-MM-DD` membership in stored
 *    `habit.completedDates` (blocks date-replay XP farming).
 * 3. P0 Streak Milestone Allowlist: enforces canonical `STREAK_REWARDS` milestones
 *    (`3`, `7`, `30`) only (blocks arbitrary integer streak XP farming).
 * 4. Timezone-aware Daily/Weekly Quest resets using user's configured timezone
 *    (default `Asia/Kolkata`) and server-derived event timestamps.
 * 5. Strict 1 Activity -> 1 XP Award -> 1 Branch Update invariant (zero double-minting).
 * 6. Single Universal Coin Wallet powering both Cosmetic Shop & Relic Exchange,
 *    plus server-verified legacy coin migration cap (`25/focus + 20/topic + 10/task`).
 * 7. Unified RPG Extended State (Skill Tree, Active Boss, Active Dungeon, Legion Allies,
 *    Relic Inventory) persisted atomically inside `unifiedState.rpgState`.
 */

import { createHash } from 'node:crypto';
import type { DatabaseSchema } from './db.js';
import { smartNotificationService } from './services/smartNotificationService.js';
import type { XPSource } from '../src/features/gamification/types.js';
import { FieldValue } from 'firebase-admin/firestore';
import { getAdminFirestore, hasServiceAccountCredentials } from './firebaseAdmin.js';
import {
  GamificationPersistenceError,
  hydrateGamificationSourceFromFirestore,
  hydrateUnifiedSourceFromFirestore,
  isDurableFirebaseUserId,
  readAndHydrateGamificationStateDoc,
} from './gamificationFirestoreStore.js';
import { STREAK_REWARDS } from '../src/features/gamification/reward-config.js';
import { addDays, DEFAULT_TIMEZONE, formatDateInTimezone } from '../src/lib/dateTime.js';
import {
  applyPolicyCXpAward,
  applyUnifiedActivityOnce,
  applyDoubleXpSplit,
  applyHealthXpCap,
  buildC2LevelProgress,
  calculateUnifiedLevelProgress,
  compactLifetimeSourceKeys,
  computeCustomWorkoutXp,
  computePresetWorkoutXp,
  computeRetroactiveSkillPoints,
  createDefaultUnifiedCharacterProgress,
  estimateDocumentBytes,
  getAcademicContributionCount,
  getCombatContributionCount,
  MAX_INLINE_LIFETIME_KEYS,
  recordPromotionTrialCompletion,
  resolveUnifiedActivityPolicy,
  resolveUnifiedRankStage,
  type CustomWorkoutExerciseKey,
  type PresetWorkoutCategory,
} from '../src/features/gamification/unified/unifiedRpgEngine.js';
import {
  C2_POLICY_C_MODEL_VERSION,
  type DoubleXpBoostState,
  type GlobalActiveSessionLock,
  type GlobalSessionActivityType,
  type GlobalSessionLockAction,
  type ProgressionModelVersion,
  type UnifiedActivityEvent,
  UnifiedCharacterProgress,
  UnifiedRankStageId,
  UnifiedRankTierId,
  XpLedgerEntry,
  XpLedgerState,
} from '../src/features/gamification/unified/unifiedRpgTypes.js';
import {
  COSMETIC_SHOP_CATALOG,
  MAX_WALLET_TX_HISTORY,
  compactWalletLedgerWithOverflow,
  createDefaultCoinWallet,
  earnUniversalCoins,
  migrateLegacyHunterCoins,
  purchaseCosmeticItem,
  spendUniversalCoins,
  type UniversalCoinWalletState,
} from '../src/features/gamification/unified/unifiedCoinWallet.js';
import {
  CORE_SKILL_TREE,
  CORE_UNIFIED_QUESTS,
  advanceDungeonFloorOnce,
  advanceUnifiedQuestOnce,
  applyBossDamageOnce,
  claimUnifiedQuestRewardOnce,
  createDefaultInventoryState,
  equipInventoryItem,
  normalizeQuestEntryForPeriod,
  resolveUnlockedSkillEffects,
  unlockSkillNode,
  type BossBattleState,
  type DungeonProgressState,
  type EquipmentSlot,
  type UnifiedInventoryState,
  type UnifiedQuestProgressEntry,
} from '../src/features/gamification/unified/unifiedSystemsEngine.js';

import {
  CANONICAL_CATALOG_VERSION,
  CANONICAL_ITEM_CATALOG,
  CANONICAL_RELIC_ITEMS,
  findCanonicalItem,
} from '../src/features/gamification/unified/canonicalCatalog.js';

const MAX_VERIFIED_FOCUS_MINUTES = 240;
const MIN_VERIFIED_FOCUS_MINUTES = 5;
const MAX_LEGACY_COIN_MIGRATION_CEILING = 2500;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface RelicCatalogItem {
  id: 'shadow_stone' | 'focus_elixir' | 'streak_shield' | 'hidden_dungeon_key';
  name: string;
  costCoins: number;
  xpMultiplier: 0;
}

export const RELIC_EXCHANGE_CATALOG: readonly RelicCatalogItem[] = CANONICAL_RELIC_ITEMS.map(
  (item) => ({
    id: item.id as RelicCatalogItem['id'],
    name: item.displayName,
    costCoins: item.costCoins ?? 0,
    xpMultiplier: 0,
  })
);

export interface UnifiedLegionAlly {
  id: string;
  name: string;
  origin: string;
  rank: string;
  bonusStat: string;
  bonusAmount: number;
  summonedAt: string;
}

export type UnifiedDungeonGrade = 'normal' | 'hard' | 's_rank';

export interface UnifiedDungeonRun {
  runId: string;
  title: string;
  grade: UnifiedDungeonGrade;
  status: 'active' | 'cleared';
  targetVerifiedSessions: number;
  completedVerifiedSessions: number;
  linkedSourceIds: string[];
  createdAt: string;
  completedAt?: string;
  rewardClaimed: boolean;
  consumedKey?: boolean;
}

export interface UnifiedRpgExtendedState {
  unlockedSkillIds: string[];
  activeDungeon: DungeonProgressState;
  dungeonRuns?: UnifiedDungeonRun[];
  activeBoss: BossBattleState;
  /** Capped recent history of defeated Boss IDs (ensures one-time defeat recording). */
  defeatedBossIds?: string[];
  legionSoldiers: UnifiedLegionAlly[];
  relicInventory: Record<string, number>;
}

export interface UnifiedServerState {
  ownerUid: string;
  progressionEpoch?: number;
  character: UnifiedCharacterProgress;
  wallet: UniversalCoinWalletState;
  quests: Record<string, UnifiedQuestProgressEntry>;
  inventory: UnifiedInventoryState;
  rpgState: UnifiedRpgExtendedState;
  xpLedger?: XpLedgerState;
  activeSessionLock?: GlobalActiveSessionLock | null;
  doubleXpBoost?: DoubleXpBoostState;
  healthXpByDate?: Record<string, number>;
  updatedAt: string;
  schemaVersion: 1;
}

const MAX_INLINE_XP_LEDGER_ENTRIES = 200;
const MAX_INLINE_XP_EVENT_IDS = 500;

export function isXpLedgerV2Enabled(): boolean {
  return process.env.XP_LEDGER_V2_ENABLED !== 'false';
}

function createDefaultXpLedgerState(): XpLedgerState {
  return {
    recentEntries: [],
    processedEventIds: [],
    totalEntriesCount: 0,
  };
}

function compactXpLedgerWithOverflow(
  ledger: XpLedgerState,
  maxRecent = MAX_INLINE_XP_LEDGER_ENTRIES,
  maxIds = MAX_INLINE_XP_EVENT_IDS
): {
  ledger: XpLedgerState;
  overflowEntries: XpLedgerEntry[];
  overflowEventIds: string[];
} {
  const entries = Array.isArray(ledger.recentEntries) ? ledger.recentEntries : [];
  const ids = Array.isArray(ledger.processedEventIds) ? ledger.processedEventIds : [];
  const inlineEntries = entries.slice(0, maxRecent);
  const overflowEntries = entries.slice(maxRecent);
  const inlineIds = ids.slice(-maxIds);
  const overflowEventIds = ids.length > maxIds ? ids.slice(0, ids.length - maxIds) : [];
  return {
    ledger: {
      recentEntries: inlineEntries,
      processedEventIds: inlineIds,
      totalEntriesCount: Math.max(ledger.totalEntriesCount || 0, entries.length),
    },
    overflowEntries,
    overflowEventIds,
  };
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

export function getServerProgressionEpoch(
  state: Pick<UnifiedServerState, 'progressionEpoch'>
): number {
  return typeof state.progressionEpoch === 'number' &&
    Number.isInteger(state.progressionEpoch) &&
    state.progressionEpoch >= 1
    ? state.progressionEpoch
    : 1;
}

export function isStaleProgressionEpoch(serverEpoch: number, clientEpoch: unknown): boolean {
  if (clientEpoch === undefined || clientEpoch === null) {
    // Missing/legacy epoch events must fail safely after any progression reset.
    return serverEpoch > 1;
  }
  return (
    typeof clientEpoch !== 'number' ||
    !Number.isInteger(clientEpoch) ||
    clientEpoch !== serverEpoch
  );
}

export interface UnifiedProfileApiResponse {
  ownerUid: string;
  progressionEpoch: number;
  progressionModelVersion?: ProgressionModelVersion;
  schemaVersion: 1;
  migrationStatus: 'unified_active';
  sourceAuthority: 'server_unified_rpg';
  timezone: string;
  overallXp: number;
  overallLevel: number;
  currentLevelXp: number;
  levelXpRequired: number;
  remainingXp?: number;
  progressPercent: number;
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
  nextStageRequirements: UnifiedNextStageRequirements | null;
  branchStats: UnifiedCharacterProgress['branchStats'];
  wallet: {
    balance: number;
    totalEarned: number;
    totalSpent: number;
    migratedLegacyCoins: number;
    legacyCoinsMigrated: boolean;
    maxAllowedLegacyCoins: number;
    ownedItemIds: string[];
  };
  quests: Record<string, UnifiedQuestProgressEntry>;
  inventory: UnifiedInventoryState;
  rpgState: UnifiedRpgExtendedState;
  updatedAt: string;
}

// Per-process in-memory cache keyed by UID (used for local/guest/tests & fast fallback)
const MEMORY_UNIFIED_STATES = new Map<string, UnifiedServerState>();

export function clearMemoryUnifiedStatesForTests(): void {
  MEMORY_UNIFIED_STATES.clear();
}

export function cacheMemoryUnifiedState(userId: string, state: UnifiedServerState): void {
  MEMORY_UNIFIED_STATES.set(userId, state);
}

function isProductionRuntime(): boolean {
  return (
    process.env.VERCEL === '1' ||
    Boolean(process.env.VERCEL_ENV) ||
    process.env.NODE_ENV === 'production'
  );
}

function hasDurableFirestoreAccess(): boolean {
  return hasServiceAccountCredentials() || Boolean(process.env.FIRESTORE_EMULATOR_HOST);
}

export function buildDeterministicLedgerEntryId(userId: string, eventId: string): string {
  const digest = createHash('sha256').update(`${userId}::${eventId}`).digest('hex');
  return `xpl_${digest.slice(0, 24)}`;
}

export function getUserTimezone(db: DatabaseSchema, userId: string): string {
  const settings = (db.userSettings || []).find((s) => s.userId === userId);
  return settings?.timezone?.trim() || DEFAULT_TIMEZONE;
}

export function createDefaultRpgExtendedState(): UnifiedRpgExtendedState {
  return {
    unlockedSkillIds: [],
    activeDungeon: {
      dungeonId: 'dungeon_focus_spire',
      tier: 'infinite',
      currentFloor: 1,
      maxClearedFloor: 0,
      clearedEventIds: [],
    },
    activeBoss: {
      bossId: 'boss_weekly_deadline',
      category: 'supreme',
      name: 'The Deadline Sovereign',
      maxHp: 10,
      currentHp: 10,
      phase: 'awakening',
      defeated: false,
      appliedEventIds: [],
    },
    legionSoldiers: [],
    relicInventory: {
      shadow_stone: 0,
      focus_elixir: 0,
      streak_shield: 0,
      hidden_dungeon_key: 0,
    },
  };
}

function getVerifiedTopics(db: DatabaseSchema, userId: string) {
  return (db.studyTopics || []).filter((t) => {
    const tf = t as typeof t & { status?: string; completed?: boolean };
    return (
      tf.userId === userId &&
      !tf.deletedAt &&
      Boolean(
        (tf.theory && tf.practice) ||
          tf.status === 'mastered' ||
          tf.status === 'completed' ||
          tf.completed === true
      )
    );
  });
}

function getVerifiedFocusSessions(db: DatabaseSchema, userId: string) {
  return (db.focusSessions || []).filter((s) => {
    const sf = s as typeof s & {
      deletedAt?: unknown;
      completed?: boolean;
      source?: string;
      serverVerified?: boolean;
    };
    return (
      sf.userId === userId &&
      !sf.deletedAt &&
      sf.mode === 'work' &&
      (sf.status === 'completed' || sf.completed === true) &&
      sf.source !== 'manual_log' &&
      sf.source !== 'import' &&
      sf.source !== 'unverified_direct' &&
      sf.serverVerified === true
    );
  });
}

function getVerifiedTasks(db: DatabaseSchema, userId: string) {
  return (db.tasks || []).filter(
    (t) => t.userId === userId && !t.deletedAt && t.status === 'completed'
  );
}

function extractVerifiedFocusMinutes(session: {
  durationMinutes?: number;
  actualDurationSeconds?: number;
}): number {
  const secs = session.actualDurationSeconds;
  const rawMins =
    typeof secs === 'number' && Number.isFinite(secs) && secs > 0
      ? Math.round(secs / 60)
      : Math.round(Number(session.durationMinutes || 0));
  if (!Number.isFinite(rawMins) || rawMins < MIN_VERIFIED_FOCUS_MINUTES) return 0;
  return Math.min(MAX_VERIFIED_FOCUS_MINUTES, rawMins);
}

function extractValidIsoTimestamp(...candidates: Array<unknown>): string {
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) {
      const parsed = new Date(c);
      if (!Number.isNaN(parsed.getTime())) {
        return parsed.toISOString();
      }
    }
  }
  return new Date().toISOString();
}

/**
 * Computes the maximum legacy coin balance that can be justified from verified
 * server-persisted records (matching legacy Hunter's 25 Coins/focus session +
 * 20/mastered topic + 10/completed task, capped at 2,500).
 */
export function computeVerifiedLegacyCoinCap(
  db: DatabaseSchema,
  userId: string,
  state?: UnifiedServerState | null
): number {
  const verifiedTopics = getVerifiedTopics(db, userId);
  const verifiedFocus = getVerifiedFocusSessions(db, userId);
  const verifiedTasks = getVerifiedTasks(db, userId);
  const dbDerived =
    verifiedFocus.length * 25 + verifiedTopics.length * 20 + verifiedTasks.length * 10;

  const stateDerived = state?.character?.branchStats
    ? Math.max(0, Number(state.character.branchStats.combat?.verifiedFocusSessions || 0)) * 25 +
      Math.max(0, Number(state.character.branchStats.academic?.topicsMastered || 0)) * 20 +
      Math.max(0, Number(state.character.branchStats.combat?.tasksCompleted || 0)) * 10
    : 0;

  const derived = Math.max(dbDerived, stateDerived);
  return Math.min(MAX_LEGACY_COIN_MIGRATION_CEILING, Math.max(0, Math.floor(derived)));
}

function buildBaselineUnifiedServerState(
  db: DatabaseSchema,
  userId: string
): UnifiedServerState {
  const nowIso = new Date().toISOString();
  const profile = (db.gamificationProfiles || []).find((p) => p.userId === userId);
  const overallXp = Math.max(0, Math.floor(Number(profile?.totalXP ?? 0)));
  const levelInfo = calculateUnifiedLevelProgress(overallXp);

  const verifiedTopics = getVerifiedTopics(db, userId);
  const verifiedFocus = getVerifiedFocusSessions(db, userId);
  const verifiedTasks = getVerifiedTasks(db, userId);

  const verifiedFocusMinutes = verifiedFocus.reduce(
    (acc, s) =>
      acc +
      extractVerifiedFocusMinutes(
        s as { durationMinutes?: number; actualDurationSeconds?: number }
      ),
    0
  );

  // Seed lifetimeUniqueSourceKeys with already-counted baseline records so mirroring
  // or replaying those exact records NEVER double-counts branch stats or XP.
  const baselineSourceKeys = Array.from(
    new Set([
      ...verifiedTopics.map((t) => `topic:${t.id}`),
      ...verifiedFocus.map((s) => `focus:${s.id}`),
      ...verifiedTasks.map((t) => `task:${t.id}`),
    ])
  );

  const baseChar = createDefaultUnifiedCharacterProgress(userId, { unifiedRpgEnabled: true });
  const character: UnifiedCharacterProgress = {
    ...baseChar,
    overallXp,
    overallLevel: levelInfo.overallLevel,
    skillPointsTotal: computeRetroactiveSkillPoints(levelInfo.overallLevel),
    lifetimeUniqueSourceKeys: baselineSourceKeys,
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
    rpgState: createDefaultRpgExtendedState(),
    updatedAt: nowIso,
    schemaVersion: 1,
  };
}

function normalizeQuestsMapForPeriod(
  quests: Record<string, UnifiedQuestProgressEntry>,
  nowIso = new Date().toISOString(),
  timezone = DEFAULT_TIMEZONE
): Record<string, UnifiedQuestProgressEntry> {
  const normalized: Record<string, UnifiedQuestProgressEntry> = { ...quests };
  for (const def of CORE_UNIFIED_QUESTS) {
    const existing = normalized[def.id];
    if (existing) {
      const next = normalizeQuestEntryForPeriod(def, existing, nowIso, timezone);
      if (next) normalized[def.id] = next;
    }
  }
  return normalized;
}

function normalizeRpgExtendedState(
  raw: Partial<UnifiedRpgExtendedState> | undefined
): UnifiedRpgExtendedState {
  const def = createDefaultRpgExtendedState();
  if (!raw || typeof raw !== 'object') return def;
  return {
    unlockedSkillIds: Array.isArray(raw.unlockedSkillIds)
      ? Array.from(new Set(raw.unlockedSkillIds.filter((x) => typeof x === 'string')))
      : def.unlockedSkillIds,
    activeDungeon: raw.activeDungeon
      ? {
          ...def.activeDungeon,
          ...raw.activeDungeon,
          clearedEventIds: Array.isArray(raw.activeDungeon.clearedEventIds)
            ? raw.activeDungeon.clearedEventIds
            : [],
        }
      : def.activeDungeon,
    dungeonRuns: Array.isArray(raw.dungeonRuns) ? raw.dungeonRuns.slice(0, 25) : [],
    activeBoss: raw.activeBoss
      ? {
          ...def.activeBoss,
          ...raw.activeBoss,
          appliedEventIds: Array.isArray(raw.activeBoss.appliedEventIds)
            ? raw.activeBoss.appliedEventIds
            : [],
        }
      : def.activeBoss,
    legionSoldiers: Array.isArray(raw.legionSoldiers) ? raw.legionSoldiers : [],
    defeatedBossIds: Array.isArray(raw.defeatedBossIds)
      ? Array.from(new Set(raw.defeatedBossIds.filter((x) => typeof x === 'string'))).slice(0, 50)
      : [],
    relicInventory: {
      ...def.relicInventory,
      ...(raw.relicInventory && typeof raw.relicInventory === 'object' ? raw.relicInventory : {}),
    },
  };
}

export function normalizeUnifiedServerState(
  raw: Partial<UnifiedServerState> | undefined,
  fallback: UnifiedServerState,
  timezone = DEFAULT_TIMEZONE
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

  const hasProgressionReset =
    Array.isArray(raw.xpLedger?.processedEventIds) &&
    raw.xpLedger!.processedEventIds.some((id) => typeof id === 'string' && id.startsWith('progression_reset:'));

  // Never regress below authoritative Study RPG baseline XP (unless user has an explicit Global Progression Reset epoch)
  if (!hasProgressionReset && fallback.character.overallXp > char.overallXp) {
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

  const rawLedger = raw.xpLedger;
  const xpLedger: XpLedgerState = rawLedger
    ? {
        recentEntries: Array.isArray(rawLedger.recentEntries) ? rawLedger.recentEntries : [],
        processedEventIds: Array.isArray(rawLedger.processedEventIds)
          ? rawLedger.processedEventIds
          : [],
        totalEntriesCount:
          typeof rawLedger.totalEntriesCount === 'number' && Number.isFinite(rawLedger.totalEntriesCount)
            ? Math.max(0, Math.floor(rawLedger.totalEntriesCount))
            : Array.isArray(rawLedger.recentEntries)
            ? rawLedger.recentEntries.length
            : 0,
      }
    : createDefaultXpLedgerState();

  const activeSessionLock: GlobalActiveSessionLock | null =
    raw.activeSessionLock &&
    typeof raw.activeSessionLock === 'object' &&
    typeof raw.activeSessionLock.sessionId === 'string' &&
    raw.activeSessionLock.userId === fallback.ownerUid
      ? raw.activeSessionLock
      : null;

  return {
    ownerUid: fallback.ownerUid,
    character: char,
    wallet: { ...wallet, ownedItemIds: ownedMerged },
    quests:
      raw.quests && typeof raw.quests === 'object'
        ? normalizeQuestsMapForPeriod(raw.quests, new Date().toISOString(), timezone)
        : {},
    inventory,
    rpgState: normalizeRpgExtendedState(raw.rpgState),
    xpLedger,
    activeSessionLock,
    doubleXpBoost:
      raw.doubleXpBoost && typeof raw.doubleXpBoost === 'object'
        ? {
            status:
              raw.doubleXpBoost.status === 'READY' || raw.doubleXpBoost.status === 'ACTIVE'
                ? raw.doubleXpBoost.status
                : 'IDLE',
            remainingActiveMinutes: Math.max(
              0,
              Math.floor(Number(raw.doubleXpBoost.remainingActiveMinutes ?? 0))
            ),
            ...(typeof raw.doubleXpBoost.activeChargeId === 'string'
              ? { activeChargeId: raw.doubleXpBoost.activeChargeId }
              : {}),
            ...(typeof raw.doubleXpBoost.activatedAt === 'string'
              ? { activatedAt: raw.doubleXpBoost.activatedAt }
              : {}),
          }
        : { status: 'IDLE', remainingActiveMinutes: 0 },
    healthXpByDate:
      raw.healthXpByDate && typeof raw.healthXpByDate === 'object'
        ? raw.healthXpByDate
        : {},
    progressionEpoch: getServerProgressionEpoch({
      progressionEpoch:
        typeof raw.progressionEpoch === 'number'
          ? raw.progressionEpoch
          : fallback.progressionEpoch,
    }),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : fallback.updatedAt,
    schemaVersion: 1,
  };
}

export async function loadUnifiedServerState(
  db: DatabaseSchema,
  userId: string
): Promise<UnifiedServerState> {
  // Single Firestore doc read hydrates BOTH legacy gamification profile AND unifiedState (halves latency & Spark reads)
  const { rawDoc } = await readAndHydrateGamificationStateDoc(db, userId);
  const timezone = getUserTimezone(db, userId);
  const baseline = buildBaselineUnifiedServerState(db, userId);

  if (!isDurableFirebaseUserId(userId) || !hasDurableFirestoreAccess()) {
    if (isDurableFirebaseUserId(userId) && isProductionRuntime()) {
      throw new GamificationPersistenceError(
        'Firebase Admin credentials missing in production; refusing ephemeral storage for Unified RPG state.'
      );
    }
    const mem = MEMORY_UNIFIED_STATES.get(userId);
    const normalized = normalizeUnifiedServerState(mem, baseline, timezone);
    MEMORY_UNIFIED_STATES.set(userId, normalized);
    return normalized;
  }

  // When durable Firestore persistence is active, NEVER fall back to stale in-memory cache
  // if the document does not exist or lacks `unifiedState`.
  const docData = rawDoc as {
    unifiedState?: Partial<UnifiedServerState>;
    profile?: { totalXP?: number; currentStreak?: number; longestStreak?: number };
  } | null;
  if (!docData) {
    MEMORY_UNIFIED_STATES.delete(userId);
  }
  const normalized = normalizeUnifiedServerState(docData?.unifiedState, baseline, timezone);
  if (docData?.unifiedState) {
    MEMORY_UNIFIED_STATES.set(userId, normalized);
  }
  return normalized;
}

/**
 * Conservative size guard strictly below Firestore's 1 MiB (1,048,576 byte) limit.
 */
export const MAX_UNIFIED_STATE_DOC_BYTES = 800_000;

/**
 * Deterministic shard bucket (00..15) for archived lifetime unique source keys.
 */
export function getLifetimeDedupeShardId(sourceKey: string): string {
  let hash = 2166136261;
  for (let i = 0; i < sourceKey.length; i++) {
    hash ^= sourceKey.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const bucket = (hash >>> 0) % 16;
  return `shard_${String(bucket).padStart(2, '0')}`;
}

async function runUnifiedStateMutation<T>(
  db: DatabaseSchema,
  userId: string,
  mutator: (
    current: UnifiedServerState,
    timezone: string
  ) => { next: UnifiedServerState; result: T; changed: boolean },
  options?: {
    lifetimeCheckSourceKey?: string;
    coinIdempotencyCheckKey?: string;
    xpLedgerCheckEventId?: string;
    xpLedgerTargetEventId?: string;
  }
): Promise<T> {
  const timezone = getUserTimezone(db, userId);

  if (!isDurableFirebaseUserId(userId) || !hasDurableFirestoreAccess()) {
    if (isDurableFirebaseUserId(userId) && isProductionRuntime()) {
      throw new GamificationPersistenceError(
        'Firebase Admin credentials missing in production; refusing ephemeral write for Unified RPG state.'
      );
    }
    const baseline = buildBaselineUnifiedServerState(db, userId);
    const current = normalizeUnifiedServerState(MEMORY_UNIFIED_STATES.get(userId), baseline, timezone);
    const { next, result, changed } = mutator(current, timezone);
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
    let committedState: UnifiedServerState | null = null;
    const result = await adminDb.runTransaction(async (tx) => {
      committedState = null;
      const snap = await tx.get(stateRef);
      const docData = snap.exists
        ? (snap.data() as {
            unifiedState?: Partial<UnifiedServerState>;
            profile?: { totalXP?: number; currentStreak?: number; longestStreak?: number };
          } | undefined)
        : undefined;

      // Read-only view of db with hydrated profile.totalXP inside the transaction so retries never mutate shared db state.
      let txDb: DatabaseSchema = db;
      if (docData?.profile && typeof docData.profile.totalXP === 'number') {
        const existingProfiles = db.gamificationProfiles || [];
        const existingIdx = existingProfiles.findIndex((p) => p.userId === userId);
        const nextProfiles = [...existingProfiles];
        if (existingIdx >= 0) {
          nextProfiles[existingIdx] = {
            ...nextProfiles[existingIdx],
            ...docData.profile,
          } as typeof nextProfiles[number];
        } else {
          nextProfiles.push({
            userId,
            ...docData.profile,
          } as typeof nextProfiles[number]);
        }
        txDb = { ...db, gamificationProfiles: nextProfiles };
      }

      const baseline = buildBaselineUnifiedServerState(txDb, userId);
      let current = normalizeUnifiedServerState(docData?.unifiedState, baseline, timezone);

      // Replay guard: check sharded archive doc if the incoming lifetime sourceKey
      // was previously compacted out of the inline array.
      const checkKey = options?.lifetimeCheckSourceKey;
      if (
        checkKey &&
        !current.character.lifetimeUniqueSourceKeys.includes(checkKey)
      ) {
        const shardId = getLifetimeDedupeShardId(checkKey);
        const shardRef = stateRef.collection('lifetime_dedupe').doc(shardId);
        const shardSnap = await tx.get(shardRef);
        const shardKeys = shardSnap.exists ? (shardSnap.data()?.keys as string[] | undefined) : undefined;
        if (Array.isArray(shardKeys) && shardKeys.includes(checkKey)) {
          current = {
            ...current,
            character: {
              ...current.character,
              lifetimeUniqueSourceKeys: [...current.character.lifetimeUniqueSourceKeys, checkKey],
            },
          };
        }
      }

      // Permanent coin idempotency replay guard: check sharded archive doc if an older
      // event/request ID was compacted outside the inline 500-entry window.
      const coinCheckKey = options?.coinIdempotencyCheckKey;
      if (coinCheckKey && !current.wallet.processedEventIds.includes(coinCheckKey)) {
        const coinShardId = getLifetimeDedupeShardId(coinCheckKey);
        const coinShardRef = stateRef.collection('coin_idempotency').doc(coinShardId);
        const coinShardSnap = await tx.get(coinShardRef);
        const coinShardKeys = coinShardSnap.exists
          ? (coinShardSnap.data()?.keys as string[] | undefined)
          : undefined;
        if (Array.isArray(coinShardKeys) && coinShardKeys.includes(coinCheckKey)) {
          current = {
            ...current,
            wallet: {
              ...current.wallet,
              processedEventIds: [...current.wallet.processedEventIds, coinCheckKey],
            },
          };
        }
      }

      // Permanent XP ledger idempotency replay guard across sharded archive docs.
      const xpCheckKey = options?.xpLedgerCheckEventId;
      const currentLedger = current.xpLedger || createDefaultXpLedgerState();
      if (xpCheckKey && !currentLedger.processedEventIds.includes(xpCheckKey)) {
        const xpShardId = getLifetimeDedupeShardId(xpCheckKey);
        const xpShardRef = stateRef.collection('xp_idempotency').doc(xpShardId);
        const xpShardSnap = await tx.get(xpShardRef);
        const xpShardKeys = xpShardSnap.exists
          ? (xpShardSnap.data()?.keys as string[] | undefined)
          : undefined;
        if (Array.isArray(xpShardKeys) && xpShardKeys.includes(xpCheckKey)) {
          current = {
            ...current,
            xpLedger: {
              ...currentLedger,
              processedEventIds: [...currentLedger.processedEventIds, xpCheckKey],
            },
          };
        }
      }

      // Secondary XP ledger existence check (used for compensating adjustment target validation).
      const xpTargetCheckKey = options?.xpLedgerTargetEventId;
      const postCheckLedger = current.xpLedger || createDefaultXpLedgerState();
      if (xpTargetCheckKey && !postCheckLedger.processedEventIds.includes(xpTargetCheckKey)) {
        const targetShardId = getLifetimeDedupeShardId(xpTargetCheckKey);
        const targetShardRef = stateRef.collection('xp_idempotency').doc(targetShardId);
        const targetShardSnap = await tx.get(targetShardRef);
        const targetShardKeys = targetShardSnap.exists
          ? (targetShardSnap.data()?.keys as string[] | undefined)
          : undefined;
        if (Array.isArray(targetShardKeys) && targetShardKeys.includes(xpTargetCheckKey)) {
          current = {
            ...current,
            xpLedger: {
              ...postCheckLedger,
              processedEventIds: [...postCheckLedger.processedEventIds, xpTargetCheckKey],
            },
          };
        }
      }

      const { next, result: txResult, changed } = mutator(current, timezone);
      if (changed) {
        const { inlineKeys, overflowKeys } = compactLifetimeSourceKeys(
          next.character.lifetimeUniqueSourceKeys,
          MAX_INLINE_LIFETIME_KEYS
        );

        const {
          wallet: inlineWallet,
          overflowTransactions,
          overflowEventIds,
        } = compactWalletLedgerWithOverflow(next.wallet, MAX_WALLET_TX_HISTORY);

        const {
          ledger: inlineXpLedger,
          overflowEntries: overflowXpEntries,
          overflowEventIds: overflowXpEventIds,
        } = compactXpLedgerWithOverflow(next.xpLedger || createDefaultXpLedgerState());

        const stamped: UnifiedServerState = {
          ...next,
          character: {
            ...next.character,
            lifetimeUniqueSourceKeys: inlineKeys,
          },
          wallet: inlineWallet,
          xpLedger: inlineXpLedger,
          updatedAt: new Date().toISOString(),
        };

        // Hard document-size guard below Firestore's 1 MiB limit.
        const payload = {
          unifiedState: stamped,
          profile: {
            ...(docData?.profile || {}),
            totalXP: stamped.character.overallXp,
            level: stamped.character.overallLevel,
            updatedAt: stamped.updatedAt,
          },
          updatedAt: stamped.updatedAt,
        };
        const estimatedBytes = estimateDocumentBytes(payload);
        if (estimatedBytes > MAX_UNIFIED_STATE_DOC_BYTES) {
          throw new GamificationPersistenceError(
            `Unified RPG state document (${estimatedBytes} bytes) exceeds safe budget (${MAX_UNIFIED_STATE_DOC_BYTES} bytes).`
          );
        }

        // Archive overflow dedupe keys BEFORE replacing inline keys so zero keys are ever lost.
        if (overflowKeys.length > 0) {
          const byShard = new Map<string, string[]>();
          for (const key of overflowKeys) {
            const shardId = getLifetimeDedupeShardId(key);
            const bucket = byShard.get(shardId) ?? [];
            bucket.push(key);
            byShard.set(shardId, bucket);
          }
          for (const [shardId, keys] of byShard.entries()) {
            const shardRef = stateRef.collection('lifetime_dedupe').doc(shardId);
            tx.set(
              shardRef,
              {
                keys: FieldValue.arrayUnion(...keys),
                updatedAt: stamped.updatedAt,
              },
              { merge: true }
            );
          }
        }

        // Archive overflow coin ledger transactions & idempotency keys permanently (append-only).
        if (overflowTransactions.length > 0) {
          for (const overflowTx of overflowTransactions) {
            const ledgerRef = stateRef.collection('coin_ledger').doc(overflowTx.txId);
            tx.set(ledgerRef, overflowTx, { merge: false });
          }
        }
        if (overflowEventIds.length > 0) {
          const coinByShard = new Map<string, string[]>();
          for (const eventKey of overflowEventIds) {
            const shardId = getLifetimeDedupeShardId(eventKey);
            const bucket = coinByShard.get(shardId) ?? [];
            bucket.push(eventKey);
            coinByShard.set(shardId, bucket);
          }
          for (const [shardId, keys] of coinByShard.entries()) {
            const shardRef = stateRef.collection('coin_idempotency').doc(shardId);
            tx.set(
              shardRef,
              {
                keys: FieldValue.arrayUnion(...keys),
                updatedAt: stamped.updatedAt,
              },
              { merge: true }
            );
          }
        }

        // Archive overflow XP ledger entries & idempotency keys permanently (append-only, never edited).
        if (overflowXpEntries.length > 0) {
          for (const overflowEntry of overflowXpEntries) {
            const xpDocRef = stateRef.collection('xp_ledger').doc(overflowEntry.entryId);
            tx.set(xpDocRef, overflowEntry, { merge: false });
          }
        }
        if (overflowXpEventIds.length > 0) {
          const xpByShard = new Map<string, string[]>();
          for (const eventKey of overflowXpEventIds) {
            const shardId = getLifetimeDedupeShardId(eventKey);
            const bucket = xpByShard.get(shardId) ?? [];
            bucket.push(eventKey);
            xpByShard.set(shardId, bucket);
          }
          for (const [shardId, keys] of xpByShard.entries()) {
            const shardRef = stateRef.collection('xp_idempotency').doc(shardId);
            tx.set(
              shardRef,
              {
                keys: FieldValue.arrayUnion(...keys),
                updatedAt: stamped.updatedAt,
              },
              { merge: true }
            );
          }
        }

        tx.set(stateRef, payload, { merge: true });
        committedState = stamped;
      } else {
        committedState = current;
      }
      return txResult;
    });
    // Update in-process memory cache & db profile projection STRICTLY after Firestore transaction commits successfully
    const postCommitState = committedState as UnifiedServerState | null;
    if (postCommitState) {
      MEMORY_UNIFIED_STATES.set(userId, postCommitState);
      db.gamificationProfiles = db.gamificationProfiles || [];
      const existingIdx = db.gamificationProfiles.findIndex((p) => p.userId === userId);
      if (existingIdx >= 0) {
        db.gamificationProfiles[existingIdx] = {
          ...db.gamificationProfiles[existingIdx],
          totalXP: postCommitState.character.overallXp,
          level: postCommitState.character.overallLevel,
          updatedAt: postCommitState.updatedAt,
        } as typeof db.gamificationProfiles[number];
      }
    }
    return result;
  } catch (err) {
    if (err instanceof GamificationPersistenceError) throw err;
    throw new GamificationPersistenceError(
      `Atomic Unified RPG Firestore transaction failed: ${err instanceof Error ? err.message : 'unknown error'}`
    );
  }
}

function advanceQuestsForActivity(
  quests: Record<string, UnifiedQuestProgressEntry>,
  event: UnifiedActivityEvent,
  timezone = DEFAULT_TIMEZONE
): Record<string, UnifiedQuestProgressEntry> {
  if (!event.verified) return quests;
  const nextQuests = normalizeQuestsMapForPeriod(quests, event.occurredAt, timezone);
  for (const def of CORE_UNIFIED_QUESTS) {
    if (def.verificationSource !== 'verified_event') continue;
    // Declarative quest-to-event mapping from CORE_UNIFIED_QUESTS (single source of truth).
    if (!def.eventTypes || !def.eventTypes.includes(event.type)) continue;
    const res = advanceUnifiedQuestOnce(
      def,
      nextQuests[def.id],
      event.eventId,
      1,
      event.occurredAt,
      timezone
    );
    nextQuests[def.id] = res.entry;
  }
  return nextQuests;
}

export interface UnifiedLegionBonusSummary {
  byStat: Record<'STR' | 'INT' | 'VIT' | 'AGI' | 'LUK', number>;
  totalPassivePoints: number;
  activeAllyCount: number;
  academicBossDamageBonus: number;
  combatBossDamageBonus: number;
}

const MAX_LEGION_BONUS_PER_STAT = 25;

/**
 * Authoritative server-side resolver for Shadow Legion passive bonuses.
 * Deduplicates strictly by `ally.id` so the same ally bonus can never be applied twice.
 * STR boosts combat Boss damage (+1 per 3 STR); INT boosts academic Boss damage (+1 per 3 INT).
 */
export function calculateLegionBonuses(
  legionSoldiers: readonly UnifiedLegionAlly[] = []
): UnifiedLegionBonusSummary {
  const byStat: Record<'STR' | 'INT' | 'VIT' | 'AGI' | 'LUK', number> = {
    STR: 0,
    INT: 0,
    VIT: 0,
    AGI: 0,
    LUK: 0,
  };
  const seenIds = new Set<string>();
  let activeAllyCount = 0;

  for (const ally of legionSoldiers) {
    if (!ally || typeof ally.id !== 'string' || !ally.id || seenIds.has(ally.id)) continue;
    const statKey = String(ally.bonusStat || '').trim().toUpperCase() as keyof typeof byStat;
    if (!(statKey in byStat)) continue;
    const amount = Number(ally.bonusAmount);
    if (!Number.isFinite(amount) || amount <= 0) continue;

    seenIds.add(ally.id);
    activeAllyCount += 1;
    byStat[statKey] = Math.min(MAX_LEGION_BONUS_PER_STAT, byStat[statKey] + Math.round(amount));
  }

  const totalPassivePoints = byStat.STR + byStat.INT + byStat.VIT + byStat.AGI + byStat.LUK;
  return {
    byStat,
    totalPassivePoints,
    activeAllyCount,
    academicBossDamageBonus: Math.floor(byStat.INT / 3),
    combatBossDamageBonus: Math.floor(byStat.STR / 3),
  };
}

/**
 * Versioned server Boss damage policy (Phase 5).
 * Base damage = 1 per qualifying event; adds Skill Tree bonuses from server-owned
 * `unlockedSkillIds` plus active Shadow Legion passive stat bonuses.
 * Client never supplies damage values. XP/Coin multiplier = 0.
 */
export function computeServerBossDamage(
  event: Pick<UnifiedActivityEvent, 'type' | 'verified'>,
  unlockedSkillIds: readonly string[],
  legionSoldiers: readonly UnifiedLegionAlly[] = []
): number {
  if (!event.verified) return 0;
  const effects = resolveUnlockedSkillEffects(unlockedSkillIds);
  const legion = calculateLegionBonuses(legionSoldiers);
  if (event.type === 'STUDY_TOPIC_MASTERED' || event.type === 'STUDY_GOAL_COMPLETED') {
    return 1 + Math.max(0, effects.academicBossDamageBonus) + legion.academicBossDamageBonus;
  }
  if (
    event.type === 'VERIFIED_FOCUS_SESSION_COMPLETED' ||
    event.type === 'VERIFIED_STUDY_SESSION_COMPLETED'
  ) {
    return 1 + Math.max(0, effects.combatBossDamageBonus) + legion.combatBossDamageBonus;
  }
  return 0;
}

function advanceRpgStateForActivity(
  rpgState: UnifiedRpgExtendedState,
  event: UnifiedActivityEvent
): UnifiedRpgExtendedState {
  if (!event.verified) return rpgState;
  const damage = computeServerBossDamage(event, rpgState.unlockedSkillIds, rpgState.legionSoldiers);
  if (damage <= 0) return rpgState;

  const bossRes = applyBossDamageOnce(rpgState.activeBoss, event.eventId, damage);
  const existingDefeated = Array.isArray(rpgState.defeatedBossIds) ? rpgState.defeatedBossIds : [];
  const defeatedBossIds =
    bossRes.status === 'defeated' && !existingDefeated.includes(bossRes.boss.bossId)
      ? [bossRes.boss.bossId, ...existingDefeated].slice(0, 50)
      : existingDefeated;

  const dungeonRes =
    event.type === 'VERIFIED_FOCUS_SESSION_COMPLETED' ||
    event.type === 'VERIFIED_STUDY_SESSION_COMPLETED'
      ? advanceDungeonFloorOnce(rpgState.activeDungeon, event.eventId)
      : { dungeon: rpgState.activeDungeon };

  // Advance the first active named Gate run on verified focus/study session (matches legacy
  // createHunterDungeon / recordVerifiedFocusCompletion semantics with strict source deduplication).
  let nextDungeonRuns = Array.isArray(rpgState.dungeonRuns) ? rpgState.dungeonRuns : [];
  if (
    (event.type === 'VERIFIED_FOCUS_SESSION_COMPLETED' ||
      event.type === 'VERIFIED_STUDY_SESSION_COMPLETED') &&
    nextDungeonRuns.length > 0
  ) {
    const firstActiveIdx = nextDungeonRuns.findIndex((r) => r.status === 'active');
    if (firstActiveIdx >= 0) {
      const targetRun = nextDungeonRuns[firstActiveIdx];
      const dedupeKey = event.sourceKey || event.sourceRecordId;
      if (!targetRun.linkedSourceIds.includes(dedupeKey)) {
        const nextCount = targetRun.completedVerifiedSessions + 1;
        const cleared = nextCount >= targetRun.targetVerifiedSessions;
        const updatedRun: UnifiedDungeonRun = {
          ...targetRun,
          completedVerifiedSessions: nextCount,
          status: cleared ? 'cleared' : 'active',
          linkedSourceIds: [dedupeKey, ...targetRun.linkedSourceIds].slice(0, 50),
          ...(cleared ? { completedAt: event.occurredAt } : {}),
        };
        nextDungeonRuns = nextDungeonRuns.map((r, i) => (i === firstActiveIdx ? updatedRun : r));
      }
    }
  }

  return {
    ...rpgState,
    activeBoss: bossRes.boss,
    defeatedBossIds,
    activeDungeon: dungeonRes.dungeon,
    dungeonRuns: nextDungeonRuns,
  };
}

function resolveCoinRewardForActivity(
  event: UnifiedActivityEvent
): { amount: number; reason: 'study_activity' | 'focus_session' | 'task_completion' } | null {
  if (!event.verified) return null;
  switch (event.type) {
    case 'VERIFIED_FOCUS_SESSION_COMPLETED':
      return { amount: 25, reason: 'focus_session' };
    case 'VERIFIED_STUDY_SESSION_COMPLETED':
      return { amount: 25, reason: 'study_activity' };
    case 'STUDY_TOPIC_MASTERED':
      return { amount: 20, reason: 'study_activity' };
    case 'STUDY_GOAL_COMPLETED':
      return { amount: 25, reason: 'study_activity' };
    case 'STUDY_REVISION_COMPLETED':
      return { amount: 10, reason: 'study_activity' };
    case 'TASK_COMPLETED':
      return { amount: 10, reason: 'task_completion' };
    default:
      return null;
  }
}

/**
 * Server-side source verification for `/gamification/unified-event`.
 * Never trusts client-supplied `verified`, XP, `occurredAt`, or focus duration metadata.
 */
async function verifyUnifiedEventAgainstDatabase(
  db: DatabaseSchema,
  userId: string,
  event: UnifiedActivityEvent
): Promise<{
  ok: boolean;
  reason?: string;
  canonicalSourceKey?: string;
  verifiedOccurredAt?: string;
  verifiedDurationMinutes?: number;
  verifiedStreakDays?: number;
}> {
  const sourceId = event.sourceRecordId.trim();
  if (!sourceId) return { ok: false, reason: 'missing_source_record_id' };

  // Hydrate point source doc from Firestore for durable users when absent locally
  if (event.type === 'STUDY_TOPIC_MASTERED' || event.type === 'STUDY_TOPIC_REOPENED') {
    await hydrateGamificationSourceFromFirestore(db, userId, 'topic_completion', sourceId);
    const topic = (db.studyTopics || []).find(
      (t) => t.id === sourceId && t.userId === userId && !t.deletedAt
    );
    if (!topic) return { ok: false, reason: 'unverified_source_record' };
    const tf = topic as typeof topic & {
      status?: string;
      completed?: boolean;
      completedAt?: string;
      updatedAt?: string;
      createdAt?: string;
    };
    const verifiedOccurredAt = extractValidIsoTimestamp(tf.completedAt, tf.updatedAt, tf.createdAt);
    if (event.type === 'STUDY_TOPIC_REOPENED') {
      return { ok: true, canonicalSourceKey: `topic_reopen:${sourceId}`, verifiedOccurredAt };
    }
    const isMastered = Boolean(
      (tf.theory && tf.practice) ||
        tf.status === 'mastered' ||
        tf.status === 'completed' ||
        tf.completed === true
    );
    if (!isMastered) return { ok: false, reason: 'unverified_source_record' };
    return { ok: true, canonicalSourceKey: `topic:${sourceId}`, verifiedOccurredAt };
  }

  if (
    event.type === 'VERIFIED_FOCUS_SESSION_COMPLETED' ||
    event.type === 'VERIFIED_STUDY_SESSION_COMPLETED'
  ) {
    await hydrateGamificationSourceFromFirestore(db, userId, 'focus_session', sourceId);
    const session = (db.focusSessions || []).find(
      (s) => s.id === sourceId && s.userId === userId
    );
    const sf = session as
      | (typeof session & {
          deletedAt?: unknown;
          completed?: boolean;
          source?: string;
          serverVerified?: boolean;
          actualDurationSeconds?: number;
          endedAt?: string;
          startedAt?: string;
          updatedAt?: string;
        })
      | undefined;
    if (
      !sf ||
      sf.deletedAt ||
      sf.mode !== 'work' ||
      !(sf.status === 'completed' || sf.completed === true) ||
      sf.source === 'manual_log' ||
      sf.source === 'import' ||
      sf.source === 'unverified_direct' ||
      sf.serverVerified !== true
    ) {
      return { ok: false, reason: 'unverified_source_record' };
    }
    const mins = extractVerifiedFocusMinutes(sf);
    if (mins < MIN_VERIFIED_FOCUS_MINUTES) {
      return { ok: false, reason: 'unverified_focus_duration' };
    }
    const verifiedOccurredAt = extractValidIsoTimestamp(sf.endedAt, sf.updatedAt, sf.startedAt);
    return {
      ok: true,
      canonicalSourceKey: `focus:${sourceId}`,
      verifiedOccurredAt,
      verifiedDurationMinutes: mins,
    };
  }

  if (event.type === 'TASK_COMPLETED') {
    await hydrateGamificationSourceFromFirestore(db, userId, 'task_completion', sourceId);
    const task = (db.tasks || []).find(
      (t) => t.id === sourceId && t.userId === userId && !t.deletedAt && t.status === 'completed'
    );
    if (!task) return { ok: false, reason: 'unverified_source_record' };
    const tf = task as typeof task & { completedAt?: string; updatedAt?: string };
    return {
      ok: true,
      canonicalSourceKey: `task:${sourceId}`,
      verifiedOccurredAt: extractValidIsoTimestamp(tf.completedAt, tf.updatedAt),
    };
  }

  if (event.type === 'STUDY_REVISION_COMPLETED') {
    await hydrateUnifiedSourceFromFirestore(db, userId, 'study_revision', sourceId);
    const rev = (db.studyRevisions || []).find(
      (r) =>
        r.id === sourceId &&
        r.userId === userId &&
        !r.deletedAt &&
        (r.status === 'mastered' || (r.repetition ?? 0) > 0)
    );
    if (!rev) return { ok: false, reason: 'unverified_source_record' };
    const authoritativeRep = Math.max(1, Math.floor(Number(rev.repetition ?? 0)));
    const rf = rev as typeof rev & { lastReviewedAt?: string; updatedAt?: string };
    return {
      ok: true,
      // Occurrence-scoped identity derived strictly from persisted DB `rev.repetition`
      // (never client-supplied metadata) so genuine 2nd/3rd revisions reward cleanly
      // while replays of the same occurrence are permanently blocked.
      canonicalSourceKey: `revision:${sourceId}:${authoritativeRep}`,
      verifiedOccurredAt: extractValidIsoTimestamp(rf.lastReviewedAt, rf.updatedAt),
    };
  }

  if (event.type === 'STUDY_GOAL_COMPLETED') {
    await hydrateUnifiedSourceFromFirestore(db, userId, 'study_goal', sourceId);
    const studyGoals =
      (
        db as unknown as {
          studyGoals?: Array<{
            id: string;
            userId: string;
            deletedAt?: string | null;
            status?: string;
            targetValue?: number;
            currentValue?: number;
            completedAt?: string;
            updatedAt?: string;
          }>;
        }
      ).studyGoals || [];
    const goal = studyGoals.find(
      (g) =>
        g.id === sourceId &&
        g.userId === userId &&
        !g.deletedAt &&
        (g.status === 'completed' ||
          ((g.targetValue || 0) > 0 && (g.currentValue || 0) >= (g.targetValue || 0)))
    );
    if (!goal) return { ok: false, reason: 'unverified_source_record' };
    return {
      ok: true,
      canonicalSourceKey: `goal:${sourceId}`,
      verifiedOccurredAt: extractValidIsoTimestamp(goal.completedAt, goal.updatedAt),
    };
  }

  // P0 Security Fix: Always require explicit YYYY-MM-DD metadata.habitDate (never fall back
  // silently to server "today") and verify exact date membership in stored `habit.completedDates`.
  if (event.type === 'HABIT_COMPLETED') {
    await hydrateUnifiedSourceFromFirestore(db, userId, 'habit', sourceId);
    const rawHabitDate =
      typeof event.metadata?.habitDate === 'string' ? event.metadata.habitDate.trim() : '';
    if (!ISO_DATE_RE.test(rawHabitDate)) {
      return { ok: false, reason: 'invalid_or_missing_habit_date' };
    }
    const habits =
      (
        db as unknown as {
          habits?: Array<{
            id: string;
            userId: string;
            deletedAt?: string | null;
            completedDates?: string[];
          }>;
        }
      ).habits || [];
    const habit = habits.find(
      (h) =>
        h.id === sourceId &&
        h.userId === userId &&
        !h.deletedAt &&
        Array.isArray(h.completedDates) &&
        h.completedDates.length > 0
    );
    if (!habit || !Array.isArray(habit.completedDates)) {
      return { ok: false, reason: 'unverified_source_record' };
    }
    if (!habit.completedDates.includes(rawHabitDate)) {
      return { ok: false, reason: 'unverified_habit_date' };
    }
    return {
      ok: true,
      canonicalSourceKey: `habit:${sourceId}:${rawHabitDate}`,
      verifiedOccurredAt: `${rawHabitDate}T12:00:00.000Z`,
    };
  }

  // P0 Security Fix: Strict server-side allowlist from canonical `STREAK_REWARDS` (3, 7, 30).
  if (event.type === 'STREAK_MILESTONE_REACHED') {
    const milestone = Number(sourceId);
    if (
      !Number.isInteger(milestone) ||
      !Object.prototype.hasOwnProperty.call(STREAK_REWARDS, milestone)
    ) {
      return { ok: false, reason: 'invalid_streak_milestone' };
    }
    await readAndHydrateGamificationStateDoc(db, userId);
    const profile = (db.gamificationProfiles || []).find((p) => p.userId === userId);
    if (!profile || Math.max(profile.currentStreak || 0, profile.longestStreak || 0) < milestone) {
      return { ok: false, reason: 'unverified_source_record' };
    }
    return {
      ok: true,
      canonicalSourceKey: `streak:${milestone}`,
      verifiedOccurredAt: new Date().toISOString(),
      verifiedStreakDays: milestone,
    };
  }

  // ACHIEVEMENT_UNLOCKED and unknown types are strictly server-only
  return { ok: false, reason: 'unverified_source_record' };
}

function advanceServerCharacterXp(
  char: UnifiedCharacterProgress,
  awardedXp: number
): UnifiedCharacterProgress {
  const safeDelta = Math.max(0, Math.floor(Number.isFinite(awardedXp) ? awardedXp : 0));
  if (char.progressionModelVersion === C2_POLICY_C_MODEL_VERSION) {
    const reduced = applyPolicyCXpAward(
      {
        overallXp: char.overallXpStr ?? char.overallXp,
        overallLevel: char.overallLevelStr ?? char.overallLevel,
        currentLevelXp: char.currentLevelXpStr ?? char.currentLevelXp ?? 0,
      },
      safeDelta
    );
    if (reduced.status !== 'applied') {
      return char;
    }
    const nextChar: UnifiedCharacterProgress = {
      ...char,
      overallXp: reduced.overallXp,
      overallLevel: reduced.overallLevel,
      currentLevelXp: reduced.currentLevelXp,
      ...(reduced.overallXpStr ? { overallXpStr: reduced.overallXpStr } : {}),
      ...(reduced.overallLevelStr ? { overallLevelStr: reduced.overallLevelStr } : {}),
      ...(reduced.currentLevelXpStr ? { currentLevelXpStr: reduced.currentLevelXpStr } : {}),
      skillPointsTotal: Math.max(
        char.skillPointsTotal,
        computeRetroactiveSkillPoints(reduced.overallLevel)
      ),
    };
    nextChar.currentStageId = resolveUnifiedRankStage(nextChar).stage.id;
    return nextChar;
  }

  const nextOverallXp = Math.max(0, char.overallXp + safeDelta);
  const lvl = calculateUnifiedLevelProgress(nextOverallXp);
  const nextChar: UnifiedCharacterProgress = {
    ...char,
    overallXp: nextOverallXp,
    overallLevel: lvl.overallLevel,
    skillPointsTotal: Math.max(
      char.skillPointsTotal,
      computeRetroactiveSkillPoints(lvl.overallLevel)
    ),
  };
  nextChar.currentStageId = resolveUnifiedRankStage(nextChar).stage.id;
  return nextChar;
}

export function buildUnifiedProfileResponse(
  state: UnifiedServerState,
  nowIso = new Date().toISOString(),
  timezone = DEFAULT_TIMEZONE,
  maxAllowedLegacyCoins = 0
): UnifiedProfileApiResponse {
  const char = state.character;
  const levelInfo =
    char.progressionModelVersion === C2_POLICY_C_MODEL_VERSION
      ? buildC2LevelProgress(char)
      : calculateUnifiedLevelProgress(char.overallXp);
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

  const latestResetEntry = (state.xpLedger?.recentEntries || []).find(
    (entry) => entry.source === 'progression_reset' && typeof entry.createdAt === 'string'
  );

  return {
    ownerUid: state.ownerUid,
    progressionEpoch: getServerProgressionEpoch(state),
    ...(latestResetEntry?.createdAt ? { progressionResetAt: latestResetEntry.createdAt } : {}),
    ...(char.progressionModelVersion ? { progressionModelVersion: char.progressionModelVersion } : {}),
    schemaVersion: 1,
    migrationStatus: 'unified_active',
    sourceAuthority: 'server_unified_rpg',
    timezone,
    overallXp: levelInfo.overallXp,
    overallLevel: levelInfo.overallLevel,
    currentLevelXp: levelInfo.currentLevelXp,
    levelXpRequired: levelInfo.levelXpRequired,
    remainingXp:
      levelInfo.remainingXp ??
      Math.max(0, levelInfo.levelXpRequired - levelInfo.currentLevelXp),
    progressPercent: levelInfo.progressPercent,
    ...(levelInfo.overallXpStr ? { overallXpStr: levelInfo.overallXpStr } : {}),
    ...(levelInfo.overallLevelStr ? { overallLevelStr: levelInfo.overallLevelStr } : {}),
    ...(levelInfo.currentLevelXpStr ? { currentLevelXpStr: levelInfo.currentLevelXpStr } : {}),
    ...(levelInfo.levelXpRequiredStr ? { levelXpRequiredStr: levelInfo.levelXpRequiredStr } : {}),
    ...(levelInfo.remainingXpStr ? { remainingXpStr: levelInfo.remainingXpStr } : {}),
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
      maxAllowedLegacyCoins,
      ownedItemIds: state.wallet.ownedItemIds,
    },
    quests: normalizeQuestsMapForPeriod(state.quests, nowIso, timezone),
    inventory: state.inventory,
    rpgState: normalizeRpgExtendedState(state.rpgState),
    updatedAt: state.updatedAt,
  };
}

export async function recordServerUnifiedEvent(
  db: DatabaseSchema,
  userId: string,
  event: UnifiedActivityEvent
): Promise<{
  status: 'applied' | 'duplicate' | 'ineligible' | 'stale_epoch';
  reason?: string;
  progressionEpoch?: number;
  xpAwarded: number;
  coinsAwarded: number;
  profile: UnifiedProfileApiResponse;
}> {
  const timezone = getUserTimezone(db, userId);
  // Enforce server progression epoch BEFORE verification or any state mutation
  const preState = await loadUnifiedServerState(db, userId);
  const preEpoch = getServerProgressionEpoch(preState);
  if (isStaleProgressionEpoch(preEpoch, event.progressionEpoch)) {
    const preCap = computeVerifiedLegacyCoinCap(db, userId, preState);
    return {
      status: 'stale_epoch',
      reason: 'stale_or_missing_progression_epoch',
      progressionEpoch: preEpoch,
      xpAwarded: 0,
      coinsAwarded: 0,
      profile: buildUnifiedProfileResponse(preState, new Date().toISOString(), timezone, preCap),
    };
  }

  // Always verify against persisted DB/Firestore records; never trust client `verified`, `occurredAt`, or duration.
  const verification = await verifyUnifiedEventAgainstDatabase(db, userId, event);
  if (!verification.ok) {
    const current = await loadUnifiedServerState(db, userId);
    const cap = computeVerifiedLegacyCoinCap(db, userId, current);
    return {
      status: 'ineligible',
      reason: verification.reason || 'unverified_source_record',
      xpAwarded: 0,
      coinsAwarded: 0,
      profile: buildUnifiedProfileResponse(current, new Date().toISOString(), timezone, cap),
    };
  }

  return runUnifiedStateMutation<{
    status: 'applied' | 'duplicate' | 'ineligible' | 'stale_epoch';
    reason?: string;
    progressionEpoch?: number;
    xpAwarded: number;
    coinsAwarded: number;
    profile: UnifiedProfileApiResponse;
  }>(db, userId, (current, tz) => {
    const serverEpoch = getServerProgressionEpoch(current);
    const serverOccurredAt = verification.verifiedOccurredAt || new Date().toISOString();
    const currentCap = computeVerifiedLegacyCoinCap(db, userId, current);
    if (isStaleProgressionEpoch(serverEpoch, event.progressionEpoch)) {
      return {
        next: current,
        changed: false,
        result: {
          status: 'stale_epoch',
          reason: 'stale_or_missing_progression_epoch',
          progressionEpoch: serverEpoch,
          xpAwarded: 0,
          coinsAwarded: 0,
          profile: buildUnifiedProfileResponse(current, serverOccurredAt, tz, currentCap),
        },
      };
    }
    const normalizedEvent: UnifiedActivityEvent = {
      ...event,
      ownerUid: userId,
      sourceKey: verification.canonicalSourceKey || event.sourceKey,
      occurredAt: serverOccurredAt,
      verified: true,
      metadata: {
        ...(verification.verifiedDurationMinutes !== undefined
          ? { durationMinutes: verification.verifiedDurationMinutes }
          : {}),
        ...(verification.verifiedStreakDays !== undefined
          ? { streakDays: verification.verifiedStreakDays }
          : {}),
      },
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
          profile: buildUnifiedProfileResponse(current, serverOccurredAt, tz, currentCap),
        },
      };
    }

    const activityPolicy = resolveUnifiedActivityPolicy(normalizedEvent);
    const canonicalKey = verification.canonicalSourceKey || normalizedEvent.sourceKey;
    const directCoinEventId = activityPolicy?.lifetimeUnique
      ? `direct_coin:${canonicalKey}`
      : `direct_coin:${normalizedEvent.eventId}`;

    // Cross-pipeline idempotency guard: if Legacy Mirror already granted this exact
    // canonical source key (even under a different eventId), block duplicate XP/Coins/Quests.
    if (
      activityPolicy?.lifetimeUnique &&
      current.wallet.processedEventIds.includes(directCoinEventId)
    ) {
      return {
        next: current,
        changed: false,
        result: {
          status: 'duplicate',
          reason: 'duplicate_canonical_source_coin_key',
          xpAwarded: 0,
          coinsAwarded: 0,
          profile: buildUnifiedProfileResponse(current, serverOccurredAt, tz, currentCap),
        },
      };
    }

    const nextQuests = advanceQuestsForActivity(current.quests, normalizedEvent, tz);
    const nextRpgState = advanceRpgStateForActivity(current.rpgState, normalizedEvent);
    let nextWallet = current.wallet;
    let coinsAwarded = 0;
    const coinPolicy = resolveCoinRewardForActivity(normalizedEvent);
    if (coinPolicy) {
      const earnRes = earnUniversalCoins(nextWallet, {
        sourceEventId: directCoinEventId,
        amount: coinPolicy.amount,
        reason: coinPolicy.reason,
        note: `Verified ${normalizedEvent.type}`,
        occurredAt: serverOccurredAt,
      });
      if (earnRes.status === 'earned') {
        nextWallet = earnRes.wallet;
        coinsAwarded = coinPolicy.amount;
      }
    }

    let nextChar = applyRes.state;
    let totalXpAwarded = applyRes.xpAwarded;
    let nextBoost = current.doubleXpBoost;
    let multiplierApplied = 1;
    if (
      (normalizedEvent.type === 'VERIFIED_FOCUS_SESSION_COMPLETED' ||
        normalizedEvent.type === 'VERIFIED_STUDY_SESSION_COMPLETED') &&
      nextBoost &&
      (nextBoost.status === 'READY' || nextBoost.status === 'ACTIVE') &&
      nextBoost.remainingActiveMinutes > 0 &&
      applyRes.xpAwarded > 0
    ) {
      const eligibleMinutes = Math.max(
        0,
        Math.floor(Number(normalizedEvent.metadata?.durationMinutes ?? applyRes.xpAwarded))
      );
      const split = applyDoubleXpSplit(eligibleMinutes, nextBoost.remainingActiveMinutes);
      const bonusXp = Math.max(0, split.xp - eligibleMinutes);
      if (bonusXp > 0) {
        nextChar = advanceServerCharacterXp(nextChar, bonusXp);
        totalXpAwarded += bonusXp;
        multiplierApplied =
          eligibleMinutes > 0 ? Number((split.xp / eligibleMinutes).toFixed(4)) : 1;
      }
      const remainingBoost = Math.max(
        0,
        nextBoost.remainingActiveMinutes - split.consumedBoostMinutes
      );
      nextBoost = {
        ...nextBoost,
        status: remainingBoost > 0 ? 'ACTIVE' : 'IDLE',
        remainingActiveMinutes: remainingBoost,
      };
    }

    const currentLedger = current.xpLedger || createDefaultXpLedgerState();
    const nextLedger: XpLedgerState =
      isXpLedgerV2Enabled() && totalXpAwarded > 0 && !currentLedger.processedEventIds.includes(normalizedEvent.eventId)
        ? {
            recentEntries: [
              {
                entryId: buildDeterministicLedgerEntryId(userId, normalizedEvent.eventId),
                eventId: normalizedEvent.eventId,
                userId,
                source: normalizedEvent.type,
                entryType: 'award',
                baseXp: applyRes.xpAwarded,
                multiplierApplied,
                capDeduction: 0,
                finalXp: totalXpAwarded,
                metadata: {
                  sourceKey: canonicalKey,
                  sourceRecordId: normalizedEvent.sourceRecordId,
                },
                createdAt: serverOccurredAt,
              },
              ...currentLedger.recentEntries,
            ],
            processedEventIds: [...currentLedger.processedEventIds, normalizedEvent.eventId],
            totalEntriesCount: (currentLedger.totalEntriesCount || 0) + 1,
          }
        : currentLedger;

    const nextState: UnifiedServerState = {
      ...current,
      character: nextChar,
      ...(nextBoost ? { doubleXpBoost: nextBoost } : {}),
      wallet: nextWallet,
      quests: nextQuests,
      rpgState: nextRpgState,
      xpLedger: nextLedger,
    };

    const prevLevel = current.character.overallLevel;
    const prevRankStageId = current.character.currentStageId;
    const prevRankStageOrder = resolveUnifiedRankStage(current.character).stage.stageOrder;
    const nextCap = computeVerifiedLegacyCoinCap(db, userId, nextState);
    return {
      next: nextState,
      changed: true,
      result: {
        status: 'applied',
        xpAwarded: totalXpAwarded,
        coinsAwarded,
        prevLevel,
        prevRankStageId,
        prevRankStageOrder,
        eventId: normalizedEvent.eventId,
        eventType: normalizedEvent.type,
        profile: buildUnifiedProfileResponse(nextState, serverOccurredAt, tz, nextCap),
      },
    };
  }, {
    lifetimeCheckSourceKey: verification.canonicalSourceKey || event.sourceKey,
    coinIdempotencyCheckKey: `direct_coin:${verification.canonicalSourceKey || event.sourceKey}`,
    xpLedgerCheckEventId: event.eventId,
  }).then(async (res) => {
    if (res.status === 'applied') {
      const meta = res as {
        prevLevel?: number;
        prevRankStageId?: string;
        prevRankStageOrder?: number;
        eventId?: string;
        eventType?: string;
      };
      const prevLevel = meta.prevLevel ?? res.profile.overallLevel;
      const dispatches: Array<Promise<unknown>> = [];

      if (res.profile.overallLevel > prevLevel) {
        dispatches.push(
          smartNotificationService
            .dispatchNotification({
              ownerUid: userId,
              category: 'rpg',
              eventType: 'rpg_level_up',
              priority: 'normal',
              title: `Level Up! Level ${res.profile.overallLevel}`,
              body: `You reached Level ${res.profile.overallLevel} in FocusFlow RPG.`,
              severity: 'success',
              targetTab: 'rpg',
              idempotencyKey: `rpg_lvl:${userId}:${res.profile.overallLevel}`,
              bypassSelfGuard: true,
            })
            .catch((err) => {
              console.warn('[UnifiedRPG] Level Up notification dispatch failed:', {
                uidSuffix: userId.slice(-6),
                level: res.profile.overallLevel,
                error: err instanceof Error ? err.message : 'dispatch_failed',
              });
            })
        );
      }

      const prevStageId = meta.prevRankStageId;
      const prevStageOrder = meta.prevRankStageOrder ?? 0;
      if (
        prevStageId &&
        res.profile.rankStageId &&
        res.profile.rankStageId !== prevStageId &&
        res.profile.rankStageOrder > prevStageOrder
      ) {
        const rankLabel = res.profile.rankStageId.replace(/_/g, ' ');
        dispatches.push(
          smartNotificationService
            .dispatchNotification({
              ownerUid: userId,
              category: 'rpg',
              eventType: 'rpg_rank_up',
              priority: 'normal',
              title: `Rank Up! ${rankLabel}`,
              body: `Your Hunter Rank evolved from ${prevStageId.replace(/_/g, ' ')} to ${rankLabel}.`,
              severity: 'success',
              targetTab: 'rpg',
              highlightValue: rankLabel,
              idempotencyKey: `rpg_rank:${userId}:${res.profile.rankStageId}`,
              bypassSelfGuard: true,
            })
            .catch((err) => {
              console.warn('[UnifiedRPG] Rank Up notification dispatch failed:', {
                uidSuffix: userId.slice(-6),
                rankStageId: res.profile.rankStageId,
                error: err instanceof Error ? err.message : 'dispatch_failed',
              });
            })
        );
      }

      if (res.xpAwarded > 0 && meta.eventId) {
        const label = (meta.eventType || 'activity').toLowerCase().replace(/_/g, ' ');
        dispatches.push(
          smartNotificationService
            .dispatchNotification({
              ownerUid: userId,
              category: 'rpg',
              eventType: 'rpg_xp_earned',
              priority: 'low',
              xpAmount: res.xpAwarded,
              title: `+${res.xpAwarded} Verified XP`,
              body: `Earned ${res.xpAwarded} verified XP (${label}).`,
              severity: 'info',
              targetTab: 'rpg',
              idempotencyKey: `rpg_xp:${userId}:${meta.eventId}`,
              bypassSelfGuard: true,
            })
            .catch((err) => {
              console.warn('[UnifiedRPG] XP notification dispatch failed:', {
                uidSuffix: userId.slice(-6),
                eventId: meta.eventId,
                error: err instanceof Error ? err.message : 'dispatch_failed',
              });
            })
        );
      }

      // Await notification persistence so serverless runtimes do not drop them after HTTP response
      if (dispatches.length > 0) {
        await Promise.allSettled(dispatches);
      }
    }
    return res;
  });
}

/**
 * Mirrors an already-verified `/gamification/award` event into the authoritative
 * Unified Server State WITHOUT double-minting XP or double-counting branch stats.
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

  if (mappedType === 'VERIFIED_FOCUS_SESSION_COMPLETED') {
    const dbSession = (db.focusSessions || []).find(
      (s) => s.id === params.sourceId && s.userId === userId
    ) as
      | ((typeof db.focusSessions)[number] & {
          deletedAt?: unknown;
          source?: string | null;
          serverVerified?: boolean;
        })
      | undefined;
    if (
      !dbSession ||
      dbSession.deletedAt ||
      !dbSession.completed ||
      dbSession.mode !== 'work' ||
      dbSession.source === 'manual_log' ||
      dbSession.source === 'import' ||
      dbSession.source === 'unverified_direct' ||
      dbSession.serverVerified !== true
    ) {
      return;
    }
  }

  await runUnifiedStateMutation(db, userId, (current, tz) => {
    let durationMinutes: number | undefined;
    if (mappedType === 'VERIFIED_FOCUS_SESSION_COMPLETED') {
      const dbSession = (db.focusSessions || []).find(
        (s) => s.id === params.sourceId && s.userId === userId
      );
      durationMinutes = dbSession
        ? Math.max(
            MIN_VERIFIED_FOCUS_MINUTES,
            extractVerifiedFocusMinutes(
              dbSession as { durationMinutes?: number; actualDurationSeconds?: number }
            ) || MIN_VERIFIED_FOCUS_MINUTES
          )
        : Math.max(
            MIN_VERIFIED_FOCUS_MINUTES,
            Math.min(MAX_VERIFIED_FOCUS_MINUTES, Math.round(Number(params.durationMinutes ?? 25)))
          );
    }

    const nowIso = new Date().toISOString();
    const unifiedEvent: UnifiedActivityEvent = {
      eventId: params.eventId,
      sourceKey: `${sourceKeyPrefix[params.source]}:${params.sourceId}`,
      ownerUid: userId,
      type: mappedType,
      sourceRecordId: params.sourceId,
      occurredAt: nowIso,
      verified: true,
      metadata: {
        ...(durationMinutes !== undefined ? { durationMinutes } : {}),
        ...(mappedType === 'STREAK_MILESTONE_REACHED' ? { streakDays: Number(params.sourceId) } : {}),
      },
    };

    const basePolicy = resolveUnifiedActivityPolicy(unifiedEvent);
    const zeroXpMirrorPolicy = basePolicy ? { ...basePolicy, overallXp: 0 } : undefined;
    const applyRes = zeroXpMirrorPolicy
      ? applyUnifiedActivityOnce(current.character, unifiedEvent, zeroXpMirrorPolicy)
      : { status: 'ineligible' as const, state: current.character };

    let syncedChar = { ...applyRes.state };
    const targetXp = Math.max(syncedChar.overallXp, Math.floor(params.authoritativeTotalXp));
    if (targetXp > syncedChar.overallXp) {
      syncedChar = advanceServerCharacterXp(syncedChar, targetXp - syncedChar.overallXp);
    }

    const canonicalSourceKey = `${sourceKeyPrefix[params.source]}:${params.sourceId}`;
    const directCoinEventId = basePolicy?.lifetimeUnique
      ? `direct_coin:${canonicalSourceKey}`
      : `direct_coin:${params.eventId}`;

    const alreadyProcessedEvent = current.character.processedEventIds.includes(params.eventId);
    const alreadyGrantedDirectCoin =
      current.wallet.processedEventIds.includes(directCoinEventId) ||
      current.wallet.processedEventIds.includes(`coin_${params.eventId}`);

    // Note: Do NOT gate first-time Coin minting on `character.lifetimeUniqueSourceKeys`
    // because cold-start baselines seed already-completed DB tasks there for XP protection;
    // `direct_coin:${canonicalSourceKey}` in `wallet.processedEventIds` (+ permanent
    // `coin_idempotency` archive shard) is the exact authoritative Coin replay guard.
    const shouldGrantEventSideEffects = !alreadyProcessedEvent && !alreadyGrantedDirectCoin;
    if (!alreadyProcessedEvent && !syncedChar.processedEventIds.includes(params.eventId)) {
      syncedChar.processedEventIds = [params.eventId, ...syncedChar.processedEventIds].slice(0, 500);
    }

    const nextQuests = shouldGrantEventSideEffects
      ? advanceQuestsForActivity(current.quests, unifiedEvent, tz)
      : current.quests;

    const nextRpgState = shouldGrantEventSideEffects
      ? advanceRpgStateForActivity(current.rpgState, unifiedEvent)
      : current.rpgState;

    let nextWallet = current.wallet;
    const coinPolicy = shouldGrantEventSideEffects ? resolveCoinRewardForActivity(unifiedEvent) : null;
    if (coinPolicy) {
      const earnRes = earnUniversalCoins(nextWallet, {
        sourceEventId: directCoinEventId,
        amount: coinPolicy.amount,
        reason: coinPolicy.reason,
        note: `Verified ${unifiedEvent.type}`,
        occurredAt: nowIso,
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
      rpgState: nextRpgState,
    };
    return { next: nextState, changed: true, result: undefined };
  }, {
    lifetimeCheckSourceKey: `${sourceKeyPrefix[params.source]}:${params.sourceId}`,
    coinIdempotencyCheckKey: `direct_coin:${sourceKeyPrefix[params.source]}:${params.sourceId}`,
  });
}

export async function migrateServerLegacyHunterCoins(
  db: DatabaseSchema,
  userId: string,
  legacyCoins: number
): Promise<{
  applied: boolean;
  reason?: string;
  maxAllowedLegacyCoins: number;
  wallet: UniversalCoinWalletState;
}> {
  const initialCap = computeVerifiedLegacyCoinCap(db, userId);
  const requested = Math.max(0, Math.floor(Number.isFinite(legacyCoins) ? legacyCoins : 0));

  return runUnifiedStateMutation<{
    applied: boolean;
    reason?: string;
    maxAllowedLegacyCoins: number;
    wallet: UniversalCoinWalletState;
  }>(db, userId, (current) => {
    const maxAllowedLegacyCoins = Math.max(
      initialCap,
      computeVerifiedLegacyCoinCap(db, userId, current)
    );
    if (current.wallet.legacyCoinsMigrated) {
      return {
        next: current,
        changed: false,
        result: {
          applied: false,
          reason: 'already_migrated',
          maxAllowedLegacyCoins,
          wallet: current.wallet,
        },
      };
    }

    if (requested <= 0 || maxAllowedLegacyCoins <= 0 || requested > maxAllowedLegacyCoins) {
      return {
        next: current,
        changed: false,
        result: {
          applied: false,
          reason: 'unverified_legacy_coin_claim',
          maxAllowedLegacyCoins,
          wallet: current.wallet,
        },
      };
    }

    const res = migrateLegacyHunterCoins(current.wallet, requested);
    if (!res.applied) {
      return {
        next: current,
        changed: false,
        result: {
          applied: false,
          maxAllowedLegacyCoins,
          wallet: current.wallet,
        },
      };
    }
    const nextState: UnifiedServerState = { ...current, wallet: res.wallet };
    return {
      next: nextState,
      changed: true,
      result: { applied: true, maxAllowedLegacyCoins, wallet: res.wallet },
    };
  });
}

export async function completeServerPromotionTrial(
  db: DatabaseSchema,
  userId: string
): Promise<{
  status: 'completed' | 'not_eligible' | 'already_completed';
  promotedToStageId: UnifiedRankStageId;
  profile: UnifiedProfileApiResponse;
}> {
  return runUnifiedStateMutation<{
    status: 'completed' | 'not_eligible' | 'already_completed';
    promotedToStageId: UnifiedRankStageId;
    profile: UnifiedProfileApiResponse;
  }>(db, userId, (current, tz) => {
    const rankRes = resolveUnifiedRankStage(current.character);
    const currentCap = computeVerifiedLegacyCoinCap(db, userId, current);
    if (current.character.completedTrialStageIds.includes(rankRes.stage.id)) {
      return {
        next: current,
        changed: false,
        result: {
          status: 'already_completed',
          promotedToStageId: rankRes.stage.id,
          profile: buildUnifiedProfileResponse(current, new Date().toISOString(), tz, currentCap),
        },
      };
    }
    if (!rankRes.eligibleForNextTrial) {
      return {
        next: current,
        changed: false,
        result: {
          status: 'not_eligible',
          promotedToStageId: rankRes.stage.id,
          profile: buildUnifiedProfileResponse(current, new Date().toISOString(), tz, currentCap),
        },
      };
    }

    const promotedChar = recordPromotionTrialCompletion(current.character, rankRes.stage.id);
    const nextState: UnifiedServerState = {
      ...current,
      character: promotedChar,
    };
    const nextCap = computeVerifiedLegacyCoinCap(db, userId, nextState);
    return {
      next: nextState,
      changed: true,
      result: {
        status: 'completed',
        promotedToStageId: promotedChar.currentStageId,
        profile: buildUnifiedProfileResponse(nextState, new Date().toISOString(), tz, nextCap),
      },
    };
  });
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

/**
 * Single Universal Wallet Relic Exchange purchase (replaces split local `hunter.coins` spending).
 * Deducts atomically from `state.wallet` and increments `state.rpgState.relicInventory[relicId]`.
 */
export async function purchaseServerRelicItem(
  db: DatabaseSchema,
  userId: string,
  relicId: string,
  purchaseRequestId: string
): Promise<{
  status: 'purchased' | 'not_found' | 'unavailable' | 'duplicate' | 'insufficient_funds' | 'invalid';
  reason?: string;
  wallet: UniversalCoinWalletState;
  rpgState: UnifiedRpgExtendedState;
}> {
  const item = RELIC_EXCHANGE_CATALOG.find((r) => r.id === relicId);
  if (!item) {
    const current = await loadUnifiedServerState(db, userId);
    return { status: 'not_found', wallet: current.wallet, rpgState: current.rpgState };
  }
  const canonical = findCanonicalItem(item.id, CANONICAL_RELIC_ITEMS);
  if (canonical && canonical.purchasable === false) {
    const current = await loadUnifiedServerState(db, userId);
    return {
      status: 'unavailable',
      reason:
        canonical.unavailableReason ||
        'Item activation effect is pending approval; purchase disabled.',
      wallet: current.wallet,
      rpgState: current.rpgState,
    };
  }
  const safeReqId = purchaseRequestId.trim();
  if (!safeReqId) {
    const current = await loadUnifiedServerState(db, userId);
    return { status: 'invalid', wallet: current.wallet, rpgState: current.rpgState };
  }

  const txEventId = `relic_buy_${safeReqId}`;
  return runUnifiedStateMutation<{
    status: 'purchased' | 'not_found' | 'unavailable' | 'duplicate' | 'insufficient_funds' | 'invalid';
    reason?: string;
    wallet: UniversalCoinWalletState;
    rpgState: UnifiedRpgExtendedState;
  }>(
    db,
    userId,
    (current) => {
      const spend = spendUniversalCoins(current.wallet, {
        sourceEventId: txEventId,
        amount: item.costCoins,
        reason: 'shop_purchase',
        note: `Relic Exchange: ${item.name}`,
        occurredAt: new Date().toISOString(),
      });
      if (spend.status !== 'spent') {
        return {
          next: current,
          changed: false,
          result: { status: spend.status, wallet: current.wallet, rpgState: current.rpgState },
        };
      }

      const nextRpgState: UnifiedRpgExtendedState = {
        ...current.rpgState,
        relicInventory: {
          ...current.rpgState.relicInventory,
          [item.id]: (current.rpgState.relicInventory[item.id] || 0) + 1,
        },
      };

      const nextState: UnifiedServerState = {
        ...current,
        wallet: spend.wallet,
        rpgState: nextRpgState,
      };

      return {
        next: nextState,
        changed: true,
        result: { status: 'purchased', wallet: spend.wallet, rpgState: nextRpgState },
      };
    },
    { coinIdempotencyCheckKey: txEventId }
  );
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

export async function unlockServerSkillNode(
  db: DatabaseSchema,
  userId: string,
  skillId: string
): Promise<{
  status: 'unlocked' | 'already_unlocked' | 'missing_dependency' | 'insufficient_points' | 'not_found';
  profile: UnifiedProfileApiResponse;
}> {
  return runUnifiedStateMutation<{
    status: 'unlocked' | 'already_unlocked' | 'missing_dependency' | 'insufficient_points' | 'not_found';
    profile: UnifiedProfileApiResponse;
  }>(db, userId, (current, tz) => {
    const res = unlockSkillNode(current.character, current.rpgState.unlockedSkillIds, skillId);
    if (res.status !== 'unlocked') {
      const cap = computeVerifiedLegacyCoinCap(db, userId, current);
      return {
        next: current,
        changed: false,
        result: {
          status: res.status,
          profile: buildUnifiedProfileResponse(current, new Date().toISOString(), tz, cap),
        },
      };
    }
    const nextState: UnifiedServerState = {
      ...current,
      character: res.state,
      rpgState: {
        ...current.rpgState,
        unlockedSkillIds: res.unlockedSkillIds,
      },
    };
    const cap = computeVerifiedLegacyCoinCap(db, userId, nextState);
    return {
      next: nextState,
      changed: true,
      result: {
        status: 'unlocked',
        profile: buildUnifiedProfileResponse(nextState, new Date().toISOString(), tz, cap),
      },
    };
  });
}

// Matches canonical `HunterStatKey` (STR | AGI | INT | VIT | LUK) — rejects unsupported stats.
const ALLOWED_ALLY_BONUS_STATS = new Set(['STR', 'INT', 'VIT', 'AGI', 'LUK']);

export async function summonServerLegionAlly(
  db: DatabaseSchema,
  userId: string,
  params: { name: string; origin: string; bonusStat: string; requestId?: string }
): Promise<{
  status: 'summoned' | 'duplicate' | 'insufficient_stones' | 'invalid';
  ally?: UnifiedLegionAlly;
  rpgState: UnifiedRpgExtendedState;
}> {
  const cleanName = params.name.trim().slice(0, 48);
  const cleanOrigin = params.origin.trim().slice(0, 64) || 'Verified Milestone';
  const rawStat = params.bonusStat.trim().toUpperCase();
  const cleanStat = ALLOWED_ALLY_BONUS_STATS.has(rawStat) ? rawStat : '';
  const rawReqId = typeof params.requestId === 'string' ? params.requestId.trim() : '';
  if (!rawReqId) {
    const current = await loadUnifiedServerState(db, userId);
    return { status: 'invalid', rpgState: current.rpgState };
  }
  const cleanRequestId = rawReqId.slice(0, 96).replace(/[^a-zA-Z0-9_-]/g, '_');
  if (!cleanName || !cleanStat || !cleanRequestId) {
    const current = await loadUnifiedServerState(db, userId);
    return { status: 'invalid', rpgState: current.rpgState };
  }

  const scopedIdemKey = `legion_summon:${userId}:${cleanRequestId}`;
  return runUnifiedStateMutation<{
    status: 'summoned' | 'duplicate' | 'insufficient_stones' | 'invalid';
    ally?: UnifiedLegionAlly;
    rpgState: UnifiedRpgExtendedState;
  }>(
    db,
    userId,
    (current) => {
      // Idempotent retry: never consume a second Shadow Stone for the same requestId
      const existingAlly = current.rpgState.legionSoldiers.find(
        (a) => a.id === `ally_${cleanRequestId}`
      );
      if (existingAlly || current.wallet.processedEventIds.includes(scopedIdemKey)) {
        return {
          next: current,
          changed: false,
          result: { status: 'duplicate', ally: existingAlly, rpgState: current.rpgState },
        };
      }
      const stones = current.rpgState.relicInventory.shadow_stone || 0;
      if (stones < 1) {
        return {
          next: current,
          changed: false,
          result: { status: 'insufficient_stones', rpgState: current.rpgState },
        };
      }
      const nowIso = new Date().toISOString();
      const ally: UnifiedLegionAlly = {
        id: `ally_${cleanRequestId}`,
        name: cleanName,
        origin: cleanOrigin,
        rank: current.character.currentStageId,
        bonusStat: cleanStat,
        bonusAmount: 1,
        summonedAt: nowIso,
      };
      const nextRpgState: UnifiedRpgExtendedState = {
        ...current.rpgState,
        relicInventory: {
          ...current.rpgState.relicInventory,
          shadow_stone: stones - 1,
        },
        legionSoldiers: [ally, ...current.rpgState.legionSoldiers].slice(0, 100),
      };
      const nextWallet = {
        ...current.wallet,
        processedEventIds: [scopedIdemKey, ...current.wallet.processedEventIds],
      };
      return {
        next: { ...current, rpgState: nextRpgState, wallet: nextWallet },
        changed: true,
        result: { status: 'summoned', ally, rpgState: nextRpgState },
      };
    },
    { coinIdempotencyCheckKey: scopedIdemKey }
  );
}

export async function useServerUnifiedRelic(
  db: DatabaseSchema,
  userId: string,
  params: { relicId: string; requestId?: string }
): Promise<{
  status: 'used' | 'duplicate' | 'insufficient_quantity' | 'invalid';
  message: string;
  rpgState: UnifiedRpgExtendedState;
}> {
  const requestedId = params.relicId.trim().toLowerCase();
  const canonical = findCanonicalItem(requestedId);

  // Guardrail (P0-04): Shadow Stones are summoning materials ONLY — never destructively burn them.
  if (canonical?.id === 'shadow_stone') {
    const current = await loadUnifiedServerState(db, userId);
    return {
      status: 'invalid',
      message: 'Shadow Extraction Stones are used in the Shadow Legion tab to summon allies.',
      rpgState: current.rpgState,
    };
  }

  // Guardrail: Hidden Dungeon Keys are consumed atomically ONLY when creating an S-Rank Gate.
  if (canonical?.id === 'hidden_dungeon_key') {
    const current = await loadUnifiedServerState(db, userId);
    return {
      status: 'invalid',
      message: 'Hidden Dungeon Keys are consumed automatically when creating an S-Rank Gate.',
      rpgState: current.rpgState,
    };
  }

  if (!canonical || !canonical.allowedOperations.includes('use')) {
    const current = await loadUnifiedServerState(db, userId);
    return { status: 'invalid', message: 'Unsupported consumable relic item.', rpgState: current.rpgState };
  }

  const rawRequestId = typeof params.requestId === 'string' ? params.requestId.trim() : '';
  if (!rawRequestId) {
    const current = await loadUnifiedServerState(db, userId);
    return {
      status: 'invalid',
      message: 'A stable operation requestId is required to consume a relic.',
      rpgState: current.rpgState,
    };
  }
  const cleanRequestId = `relic_use:${userId}:${canonical.id}:${rawRequestId
    .slice(0, 96)
    .replace(/[^a-zA-Z0-9_-]/g, '_')}`;

  return runUnifiedStateMutation<{
    status: 'used' | 'duplicate' | 'insufficient_quantity' | 'invalid';
    message: string;
    rpgState: UnifiedRpgExtendedState;
  }>(
    db,
    userId,
    (current) => {
      if (current.wallet.processedEventIds.includes(cleanRequestId)) {
        return {
          next: current,
          changed: false,
          result: { status: 'duplicate' as const, message: 'Relic already used for this request.', rpgState: current.rpgState },
        };
      }

      // Resolve inventory slot cleanly (supports legacy `dungeon_key` alias where applicable).
      const inventorySlot =
        (current.rpgState.relicInventory[canonical.id] || 0) > 0
          ? canonical.id
          : canonical.legacyAliases.find((alias) => (current.rpgState.relicInventory[alias] || 0) > 0) ??
            canonical.id;

      const owned = current.rpgState.relicInventory[inventorySlot] || 0;
      if (owned < 1) {
        return {
          next: current,
          changed: false,
          result: {
            status: 'insufficient_quantity' as const,
            message: `You do not have enough ${canonical.displayName}.`,
            rpgState: current.rpgState,
          },
        };
      }

      let nextBoss = current.rpgState.activeBoss;
      let message = `Consumed 1 ${canonical.displayName}.`;

      if (canonical.id === 'health_potion') {
        if (!nextBoss || !nextBoss.bossId || nextBoss.defeated || nextBoss.currentHp <= 0) {
          return {
            next: current,
            changed: false,
            result: {
              status: 'invalid' as const,
              message: 'No active Boss to strike — Health Potion was not consumed.',
              rpgState: current.rpgState,
            },
          };
        }
        const bonusDmg = 10;
        const dmgRes = applyBossDamageOnce(nextBoss, cleanRequestId, bonusDmg);
        nextBoss = dmgRes.boss;
        message = `Used Health Potion for a +${bonusDmg} bonus strike against ${nextBoss.name}!`;
      }

      const existingDefeated = Array.isArray(current.rpgState.defeatedBossIds)
        ? current.rpgState.defeatedBossIds
        : [];
      const defeatedBossIds =
        nextBoss.defeated && !existingDefeated.includes(nextBoss.bossId)
          ? [nextBoss.bossId, ...existingDefeated].slice(0, 50)
          : existingDefeated;

      const nextRpgState: UnifiedRpgExtendedState = {
        ...current.rpgState,
        relicInventory: {
          ...current.rpgState.relicInventory,
          [inventorySlot]: owned - 1,
        },
        activeBoss: nextBoss,
        defeatedBossIds,
      };
      const nextWallet = {
        ...current.wallet,
        processedEventIds: [cleanRequestId, ...current.wallet.processedEventIds],
      };

      return {
        next: { ...current, rpgState: nextRpgState, wallet: nextWallet },
        changed: true,
        result: { status: 'used' as const, message, rpgState: nextRpgState },
      };
    },
    { coinIdempotencyCheckKey: cleanRequestId }
  );
}

const GATE_TARGETS_BY_GRADE: Readonly<Record<UnifiedDungeonGrade, number>> = {
  normal: 4,
  hard: 8,
  s_rank: 12,
};
const S_RANK_GATE_MIN_VERIFIED_SESSIONS = 300;
const MAX_SERVER_DUNGEON_RUNS = 25;
const MAX_ACTIVE_SERVER_DUNGEON_RUNS = 10;

export async function createServerDungeonRun(
  db: DatabaseSchema,
  userId: string,
  params: { title: string; grade: UnifiedDungeonGrade; requestId?: string }
): Promise<{
  status: 'created' | 'duplicate' | 'not_eligible' | 'invalid';
  reason?: string;
  run?: UnifiedDungeonRun;
  rpgState: UnifiedRpgExtendedState;
}> {
  const cleanTitle = params.title.trim().slice(0, 64);
  if (!cleanTitle || !(params.grade in GATE_TARGETS_BY_GRADE)) {
    const current = await loadUnifiedServerState(db, userId);
    return { status: 'invalid', reason: 'Valid title and grade are required.', rpgState: current.rpgState };
  }
  const rawRequestId = typeof params.requestId === 'string' ? params.requestId.trim() : '';
  if (!rawRequestId) {
    const current = await loadUnifiedServerState(db, userId);
    return {
      status: 'invalid',
      reason: 'A stable operation requestId is required to create a Gate.',
      rpgState: current.rpgState,
    };
  }
  const cleanRequestId = `run_${rawRequestId.slice(0, 96).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  const scopedGateKey = `dungeon_create:${userId}:${cleanRequestId}`;

  return runUnifiedStateMutation<{
    status: 'created' | 'duplicate' | 'not_eligible' | 'invalid';
    reason?: string;
    run?: UnifiedDungeonRun;
    rpgState: UnifiedRpgExtendedState;
  }>(
    db,
    userId,
    (current) => {
      const runs = Array.isArray(current.rpgState.dungeonRuns) ? current.rpgState.dungeonRuns : [];
      const existing = runs.find((r) => r.runId === cleanRequestId);
      if (existing || current.wallet.processedEventIds.includes(scopedGateKey)) {
        return {
          next: current,
          changed: false,
          result: { status: 'duplicate', run: existing, rpgState: current.rpgState },
        };
      }

      const activeRunCount = runs.filter((r) => r.status === 'active').length;
      if (activeRunCount >= MAX_ACTIVE_SERVER_DUNGEON_RUNS) {
        return {
          next: current,
          changed: false,
          result: {
            status: 'not_eligible',
            reason: `Active Gate limit reached (${MAX_ACTIVE_SERVER_DUNGEON_RUNS}). Complete or claim an active Gate before opening a new one.`,
            rpgState: current.rpgState,
          },
        };
      }

      let consumedKey = false;
      const nextInventory = { ...current.rpgState.relicInventory };
      if (params.grade === 's_rank') {
        const viaRank =
          current.character.branchStats.combat.verifiedFocusSessions >=
          S_RANK_GATE_MIN_VERIFIED_SESSIONS;
        if (!viaRank) {
          const keySlot =
            (nextInventory.hidden_dungeon_key || 0) > 0
              ? 'hidden_dungeon_key'
              : (nextInventory.dungeon_key || 0) > 0
              ? 'dungeon_key'
              : null;
          if (!keySlot) {
            return {
              next: current,
              changed: false,
              result: {
                status: 'not_eligible',
                reason: `S-Rank gates require ${S_RANK_GATE_MIN_VERIFIED_SESSIONS} verified focus sessions or 1 Hidden Dungeon Key.`,
                rpgState: current.rpgState,
              },
            };
          }
          nextInventory[keySlot] = (nextInventory[keySlot] || 0) - 1;
          consumedKey = true;
        }
      }

      const newRun: UnifiedDungeonRun = {
        runId: cleanRequestId,
        title: cleanTitle,
        grade: params.grade,
        status: 'active',
        targetVerifiedSessions: GATE_TARGETS_BY_GRADE[params.grade],
        completedVerifiedSessions: 0,
        linkedSourceIds: [],
        createdAt: new Date().toISOString(),
        rewardClaimed: false,
        ...(consumedKey ? { consumedKey: true } : {}),
      };

      const allWithNew = [newRun, ...runs];
      const activeRuns = allWithNew.filter((r) => r.status === 'active');
      const archivedRuns = allWithNew.filter((r) => r.status !== 'active');
      const retainedRuns = [
        ...activeRuns,
        ...archivedRuns.slice(0, Math.max(0, MAX_SERVER_DUNGEON_RUNS - activeRuns.length)),
      ];

      const nextRpgState: UnifiedRpgExtendedState = {
        ...current.rpgState,
        relicInventory: nextInventory,
        dungeonRuns: retainedRuns,
      };
      const nextWallet = {
        ...current.wallet,
        processedEventIds: [scopedGateKey, ...current.wallet.processedEventIds],
      };

      return {
        next: { ...current, rpgState: nextRpgState, wallet: nextWallet },
        changed: true,
        result: { status: 'created', run: newRun, rpgState: nextRpgState },
      };
    },
    { coinIdempotencyCheckKey: scopedGateKey }
  );
}

export async function claimServerDungeonRun(
  db: DatabaseSchema,
  userId: string,
  runId: string
): Promise<{
  status: 'claimed' | 'already_claimed' | 'not_ready' | 'not_found';
  run?: UnifiedDungeonRun;
  rpgState: UnifiedRpgExtendedState;
}> {
  const cleanId = runId.trim();
  return runUnifiedStateMutation<{
    status: 'claimed' | 'already_claimed' | 'not_ready' | 'not_found';
    run?: UnifiedDungeonRun;
    rpgState: UnifiedRpgExtendedState;
  }>(db, userId, (current) => {
    const runs = Array.isArray(current.rpgState.dungeonRuns) ? current.rpgState.dungeonRuns : [];
    const idx = runs.findIndex((r) => r.runId === cleanId);
    if (idx < 0) {
      return {
        next: current,
        changed: false,
        result: { status: 'not_found', rpgState: current.rpgState },
      };
    }
    const target = runs[idx];
    if (target.rewardClaimed) {
      return {
        next: current,
        changed: false,
        result: { status: 'already_claimed', run: target, rpgState: current.rpgState },
      };
    }
    if (target.status !== 'cleared' || target.completedVerifiedSessions < target.targetVerifiedSessions) {
      return {
        next: current,
        changed: false,
        result: { status: 'not_ready', run: target, rpgState: current.rpgState },
      };
    }

    const updated: UnifiedDungeonRun = { ...target, rewardClaimed: true };
    const nextRuns = runs.map((r, i) => (i === idx ? updated : r));
    const nextRpgState: UnifiedRpgExtendedState = {
      ...current.rpgState,
      dungeonRuns: nextRuns,
    };
    return {
      next: { ...current, rpgState: nextRpgState },
      changed: true,
      result: { status: 'claimed', run: updated, rpgState: nextRpgState },
    };
  });
}

export async function spawnNextServerBoss(
  db: DatabaseSchema,
  userId: string,
  previousBossId?: string
): Promise<{
  status: 'spawned' | 'boss_still_active' | 'already_spawned';
  rpgState: UnifiedRpgExtendedState;
}> {
  return runUnifiedStateMutation<{
    status: 'spawned' | 'boss_still_active' | 'already_spawned';
    rpgState: UnifiedRpgExtendedState;
  }>(db, userId, (current) => {
    const active = current.rpgState.activeBoss;
    const cleanPrev = typeof previousBossId === 'string' ? previousBossId.trim() : '';
    if (cleanPrev && cleanPrev !== active.bossId) {
      return {
        next: current,
        changed: false,
        result: { status: 'already_spawned' as const, rpgState: current.rpgState },
      };
    }
    if (!active.defeated) {
      return {
        next: current,
        changed: false,
        result: { status: 'boss_still_active' as const, rpgState: current.rpgState },
      };
    }
    const existingDefeated = Array.isArray(current.rpgState.defeatedBossIds)
      ? current.rpgState.defeatedBossIds
      : [];
    const defeatedBossIds = existingDefeated.includes(active.bossId)
      ? existingDefeated
      : [active.bossId, ...existingDefeated].slice(0, 50);

    const nextMaxHp = Math.min(2000, Math.round(active.maxHp * 1.35));
    const nextBoss: BossBattleState = {
      bossId: `boss_tier_${current.character.overallLevel}_${Date.now()}`,
      category: active.category,
      name: `Ascended ${active.name.replace(/^Ascended\s+/, '')}`,
      maxHp: nextMaxHp,
      currentHp: nextMaxHp,
      phase: 'awakening',
      defeated: false,
      appliedEventIds: [],
    };
    const nextRpgState: UnifiedRpgExtendedState = {
      ...current.rpgState,
      activeBoss: nextBoss,
      defeatedBossIds,
    };
    return {
      next: { ...current, rpgState: nextRpgState },
      changed: true,
      result: { status: 'spawned' as const, rpgState: nextRpgState },
    };
  });
}

export async function claimServerUnifiedQuest(
  db: DatabaseSchema,
  userId: string,
  questId: string,
  claimEventId: string,
  nowIso = new Date().toISOString()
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
  }>(db, userId, (current, tz) => {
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

    const normalizedQuests = normalizeQuestsMapForPeriod(current.quests, nowIso, tz);
    const entry = normalizedQuests[questId];
    if (!entry) {
      return {
        next: current,
        changed: false,
        result: {
          status: 'not_ready',
          coinsAwarded: 0,
          xpAwarded: 0,
          quests: normalizedQuests,
          wallet: current.wallet,
        },
      };
    }

    const claimRes = claimUnifiedQuestRewardOnce(def, entry, claimEventId, nowIso, tz);
    if (
      claimRes.status === 'not_ready' ||
      claimRes.status === 'already_claimed' ||
      claimRes.status === 'self_reported_no_verified_reward'
    ) {
      return {
        next: current,
        changed: false,
        result: {
          status: claimRes.status,
          coinsAwarded: 0,
          xpAwarded: 0,
          quests: normalizedQuests,
          wallet: current.wallet,
        },
      };
    }

    let nextWallet = current.wallet;
    let coinsAwarded = 0;
    if (claimRes.status === 'claimed' && claimRes.coinsAwarded > 0) {
      const earnRes = earnUniversalCoins(nextWallet, {
        sourceEventId: `quest_reward:${questId}:${claimRes.entry.periodKey}`,
        amount: claimRes.coinsAwarded,
        reason: 'quest_reward',
        note: `Claimed quest: ${def.title}`,
        occurredAt: nowIso,
      });
      if (earnRes.status === 'earned') {
        nextWallet = earnRes.wallet;
        coinsAwarded = claimRes.coinsAwarded;
      }
    }

    const nextQuests = { ...normalizedQuests, [questId]: claimRes.entry };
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

const ALLOWED_SESSION_ACTIVITY_TYPES = new Set<GlobalSessionActivityType>([
  'pomodoro',
  'study',
  'preset_workout',
  'custom_workout',
]);

export async function recordServerXpLedgerEvent(
  db: DatabaseSchema,
  userId: string,
  input: {
    eventId: string;
    source: string;
    baseXp: number;
    multiplierApplied?: number;
    capDeduction?: number;
    progressionEpoch?: number;
    metadata?: Record<string, string | number | boolean>;
  }
): Promise<{
  status: 'applied' | 'duplicate' | 'invalid' | 'disabled' | 'stale_epoch';
  reason?: string;
  progressionEpoch?: number;
  xpAwarded: number;
  overallXp: number;
  overallLevel: number;
  entry?: XpLedgerEntry;
}> {
  if (!isXpLedgerV2Enabled()) {
    const current = await loadUnifiedServerState(db, userId);
    return {
      status: 'disabled',
      xpAwarded: 0,
      overallXp: current.character.overallXp,
      overallLevel: current.character.overallLevel,
    };
  }

  const eventId = typeof input.eventId === 'string' ? input.eventId.trim() : '';
  const source = typeof input.source === 'string' ? input.source.trim() : '';
  const baseXp = Number.isFinite(input.baseXp) ? Math.max(0, Math.floor(input.baseXp)) : -1;
  const capDeduction = Number.isFinite(input.capDeduction ?? 0)
    ? Math.max(0, Math.floor(input.capDeduction ?? 0))
    : 0;
  const multiplierApplied =
    typeof input.multiplierApplied === 'number' && Number.isFinite(input.multiplierApplied)
      ? Math.max(1, input.multiplierApplied)
      : 1;

  if (!eventId || !source || baseXp < 0) {
    const current = await loadUnifiedServerState(db, userId);
    return {
      status: 'invalid',
      xpAwarded: 0,
      overallXp: current.character.overallXp,
      overallLevel: current.character.overallLevel,
    };
  }

  return runUnifiedStateMutation<{
    status: 'applied' | 'duplicate' | 'invalid' | 'disabled' | 'stale_epoch';
    reason?: string;
    progressionEpoch?: number;
    xpAwarded: number;
    overallXp: number;
    overallLevel: number;
    entry?: XpLedgerEntry;
  }>(
    db,
    userId,
    (current) => {
      const serverEpoch = getServerProgressionEpoch(current);
      if (isStaleProgressionEpoch(serverEpoch, input.progressionEpoch)) {
        return {
          next: current,
          changed: false,
          result: {
            status: 'stale_epoch',
            reason: 'stale_or_missing_progression_epoch',
            progressionEpoch: serverEpoch,
            xpAwarded: 0,
            overallXp: current.character.overallXp,
            overallLevel: current.character.overallLevel,
          },
        };
      }
      const ledger = current.xpLedger || createDefaultXpLedgerState();
      if (ledger.processedEventIds.includes(eventId)) {
        return {
          next: current,
          changed: false,
          result: {
            status: 'duplicate',
            xpAwarded: 0,
            overallXp: current.character.overallXp,
            overallLevel: current.character.overallLevel,
          },
        };
      }

      const grossXp = Math.floor(baseXp * multiplierApplied);
      const finalXp = Math.max(0, grossXp - capDeduction);
      const nowIso = new Date().toISOString();
      const entry: XpLedgerEntry = {
        entryId: buildDeterministicLedgerEntryId(userId, eventId),
        eventId,
        userId,
        source,
        entryType: 'award',
        baseXp,
        multiplierApplied,
        capDeduction,
        finalXp,
        ...(input.metadata ? { metadata: input.metadata } : {}),
        createdAt: nowIso,
      };

      const nextChar = advanceServerCharacterXp(current.character, finalXp);

      const nextLedger: XpLedgerState = {
        recentEntries: [entry, ...ledger.recentEntries],
        processedEventIds: [...ledger.processedEventIds, eventId],
        totalEntriesCount: (ledger.totalEntriesCount || 0) + 1,
      };

      return {
        next: {
          ...current,
          character: nextChar,
          xpLedger: nextLedger,
        },
        changed: true,
        result: {
          status: 'applied',
          xpAwarded: finalXp,
          overallXp: nextChar.overallXp,
          overallLevel: nextChar.overallLevel,
          entry,
        },
      };
    },
    { xpLedgerCheckEventId: eventId }
  );
}

export async function recordServerCompensatingXpAdjustment(
  db: DatabaseSchema,
  userId: string,
  input: {
    adjustmentId: string;
    adjustsEventId: string;
    deltaXp: number;
    reason: string;
  }
): Promise<{
  status: 'applied' | 'duplicate' | 'invalid' | 'disabled';
  deltaXp: number;
  overallXp: number;
  overallLevel: number;
  entry?: XpLedgerEntry;
}> {
  if (!isXpLedgerV2Enabled()) {
    const current = await loadUnifiedServerState(db, userId);
    return {
      status: 'disabled',
      deltaXp: 0,
      overallXp: current.character.overallXp,
      overallLevel: current.character.overallLevel,
    };
  }

  const adjustmentId = typeof input.adjustmentId === 'string' ? input.adjustmentId.trim() : '';
  const adjustsEventId =
    typeof input.adjustsEventId === 'string' ? input.adjustsEventId.trim() : '';
  const reason = typeof input.reason === 'string' ? input.reason.trim().slice(0, 240) : '';
  const deltaXp = Number.isFinite(input.deltaXp) ? Math.trunc(input.deltaXp) : 0;

  if (!adjustmentId || !adjustsEventId || !reason || deltaXp === 0) {
    const current = await loadUnifiedServerState(db, userId);
    return {
      status: 'invalid',
      deltaXp: 0,
      overallXp: current.character.overallXp,
      overallLevel: current.character.overallLevel,
    };
  }

  return runUnifiedStateMutation<{
    status: 'applied' | 'duplicate' | 'invalid' | 'disabled';
    deltaXp: number;
    overallXp: number;
    overallLevel: number;
    entry?: XpLedgerEntry;
  }>(
    db,
    userId,
    (current) => {
      const ledger = current.xpLedger || createDefaultXpLedgerState();
      if (ledger.processedEventIds.includes(adjustmentId)) {
        return {
          next: current,
          changed: false,
          result: {
            status: 'duplicate',
            deltaXp: 0,
            overallXp: current.character.overallXp,
            overallLevel: current.character.overallLevel,
          },
        };
      }
      if (!ledger.processedEventIds.includes(adjustsEventId)) {
        return {
          next: current,
          changed: false,
          result: {
            status: 'invalid',
            deltaXp: 0,
            overallXp: current.character.overallXp,
            overallLevel: current.character.overallLevel,
          },
        };
      }

      const nowIso = new Date().toISOString();
      const entry: XpLedgerEntry = {
        entryId: buildDeterministicLedgerEntryId(userId, adjustmentId),
        eventId: adjustmentId,
        userId,
        source: 'compensating_adjustment',
        entryType: 'compensating_adjustment',
        baseXp: deltaXp,
        multiplierApplied: 1,
        capDeduction: 0,
        finalXp: deltaXp,
        adjustsEventId,
        reason,
        createdAt: nowIso,
      };

      const nextChar =
        deltaXp >= 0
          ? advanceServerCharacterXp(current.character, deltaXp)
          : (() => {
              const nextOverallXp = Math.max(0, current.character.overallXp + deltaXp);
              if (current.character.progressionModelVersion === C2_POLICY_C_MODEL_VERSION) {
                const nextCur = Math.max(
                  current.character.overallLevel > 1 ? 1 : 0,
                  (current.character.currentLevelXp ?? 0) + deltaXp
                );
                return {
                  ...current.character,
                  overallXp: nextOverallXp,
                  currentLevelXp: nextCur,
                };
              }
              const lvl = calculateUnifiedLevelProgress(nextOverallXp);
              const updated: UnifiedCharacterProgress = {
                ...current.character,
                overallXp: nextOverallXp,
                overallLevel: lvl.overallLevel,
                skillPointsTotal: Math.max(
                  current.character.skillPointsSpent,
                  computeRetroactiveSkillPoints(lvl.overallLevel)
                ),
              };
              updated.currentStageId = resolveUnifiedRankStage(updated).stage.id;
              return updated;
            })();

      // Append-only: never edit or delete historical entries
      const nextLedger: XpLedgerState = {
        recentEntries: [entry, ...ledger.recentEntries],
        processedEventIds: [...ledger.processedEventIds, adjustmentId],
        totalEntriesCount: (ledger.totalEntriesCount || 0) + 1,
      };

      return {
        next: {
          ...current,
          character: nextChar,
          xpLedger: nextLedger,
        },
        changed: true,
        result: {
          status: 'applied',
          deltaXp,
          overallXp: nextChar.overallXp,
          overallLevel: nextChar.overallLevel,
          entry,
        },
      };
    },
    { xpLedgerCheckEventId: adjustmentId, xpLedgerTargetEventId: adjustsEventId }
  );
}

export async function getServerXpLedgerHistory(
  db: DatabaseSchema,
  userId: string,
  limit = 50
): Promise<{ entries: XpLedgerEntry[]; totalEntriesCount: number; ledgerEnabled: boolean }> {
  const state = await loadUnifiedServerState(db, userId);
  const ledger = state.xpLedger || createDefaultXpLedgerState();
  const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
  let entries = ledger.recentEntries.slice(0, safeLimit);

  if (
    entries.length < safeLimit &&
    (ledger.totalEntriesCount || 0) > ledger.recentEntries.length &&
    isDurableFirebaseUserId(userId) &&
    hasDurableFirestoreAccess()
  ) {
    const adminDb = getAdminFirestore();
    const stateRef = adminDb.collection('users').doc(userId).collection('gamification').doc('state');
    const archiveSnap = await stateRef
      .collection('xp_ledger')
      .orderBy('createdAt', 'desc')
      .limit(safeLimit)
      .get();
    const seen = new Set(entries.map((e) => e.entryId));
    for (const docSnap of archiveSnap.docs) {
      const archived = docSnap.data() as XpLedgerEntry;
      if (archived && typeof archived.entryId === 'string' && !seen.has(archived.entryId)) {
        seen.add(archived.entryId);
        entries.push(archived);
        if (entries.length >= safeLimit) break;
      }
    }
  }

  return {
    entries,
    totalEntriesCount: ledger.totalEntriesCount || ledger.recentEntries.length,
    ledgerEnabled: isXpLedgerV2Enabled(),
  };
}

export async function getGlobalActiveSessionLock(
  db: DatabaseSchema,
  userId: string
): Promise<GlobalActiveSessionLock | null> {
  const state = await loadUnifiedServerState(db, userId);
  return state.activeSessionLock || null;
}

export async function acquireGlobalActiveSessionLock(
  db: DatabaseSchema,
  userId: string,
  input: {
    sessionId: string;
    activityType: GlobalSessionActivityType;
    deviceId?: string;
  }
): Promise<{
  status: 'acquired' | 'already_held' | 'conflict' | 'invalid';
  lock: GlobalActiveSessionLock | null;
}> {
  const sessionId = typeof input.sessionId === 'string' ? input.sessionId.trim() : '';
  const deviceId =
    typeof input.deviceId === 'string' && input.deviceId.trim()
      ? input.deviceId.trim().slice(0, 64)
      : undefined;
  if (!sessionId || !ALLOWED_SESSION_ACTIVITY_TYPES.has(input.activityType)) {
    return { status: 'invalid', lock: null };
  }

  return runUnifiedStateMutation<{
    status: 'acquired' | 'already_held' | 'conflict' | 'invalid';
    lock: GlobalActiveSessionLock | null;
  }>(db, userId, (current) => {
    const existing = current.activeSessionLock || null;
    if (existing) {
      if (
        existing.sessionId === sessionId &&
        existing.activityType === input.activityType &&
        (existing.deviceId || undefined) === deviceId
      ) {
        return {
          next: current,
          changed: false,
          result: { status: 'already_held', lock: existing },
        };
      }
      return {
        next: current,
        changed: false,
        result: { status: 'conflict', lock: existing },
      };
    }

    const nowIso = new Date().toISOString();
    const lock: GlobalActiveSessionLock = {
      sessionId,
      userId,
      activityType: input.activityType,
      status: 'running',
      ...(deviceId ? { deviceId } : {}),
      startedAt: nowIso,
      updatedAt: nowIso,
      lastTransitionAt: nowIso,
    };

    return {
      next: {
        ...current,
        activeSessionLock: lock,
      },
      changed: true,
      result: { status: 'acquired', lock },
    };
  });
}

const ALLOWED_SESSION_TRANSITIONS: Record<
  GlobalActiveSessionLock['status'],
  ReadonlySet<GlobalSessionLockAction>
> = {
  running: new Set<GlobalSessionLockAction>(['pause', 'interrupt', 'complete', 'abandon']),
  paused: new Set<GlobalSessionLockAction>(['resume', 'interrupt', 'complete', 'abandon']),
  interrupted: new Set<GlobalSessionLockAction>(['resume', 'complete', 'abandon']),
};

export async function transitionGlobalActiveSessionLock(
  db: DatabaseSchema,
  userId: string,
  input: {
    sessionId: string;
    action: GlobalSessionLockAction;
  }
): Promise<{
  status: 'updated' | 'released' | 'not_found' | 'mismatch' | 'invalid' | 'invalid_transition';
  lock: GlobalActiveSessionLock | null;
}> {
  const sessionId = typeof input.sessionId === 'string' ? input.sessionId.trim() : '';
  if (
    !sessionId ||
    !['pause', 'resume', 'interrupt', 'complete', 'abandon'].includes(input.action)
  ) {
    return { status: 'invalid', lock: null };
  }

  return runUnifiedStateMutation<{
    status: 'updated' | 'released' | 'not_found' | 'mismatch' | 'invalid' | 'invalid_transition';
    lock: GlobalActiveSessionLock | null;
  }>(db, userId, (current) => {
    const existing = current.activeSessionLock || null;
    if (!existing) {
      return {
        next: current,
        changed: false,
        result: { status: 'not_found', lock: null },
      };
    }
    if (existing.sessionId !== sessionId) {
      return {
        next: current,
        changed: false,
        result: { status: 'mismatch', lock: existing },
      };
    }

    const allowed = ALLOWED_SESSION_TRANSITIONS[existing.status];
    if (!allowed || !allowed.has(input.action)) {
      return {
        next: current,
        changed: false,
        result: { status: 'invalid_transition', lock: existing },
      };
    }

    if (input.action === 'complete' || input.action === 'abandon') {
      return {
        next: {
          ...current,
          activeSessionLock: null,
        },
        changed: true,
        result: { status: 'released', lock: null },
      };
    }

    const nextStatus =
      input.action === 'pause'
        ? 'paused'
        : input.action === 'interrupt'
        ? 'interrupted'
        : 'running';
    const nowIso = new Date().toISOString();
    const updated: GlobalActiveSessionLock = {
      ...existing,
      status: nextStatus,
      updatedAt: nowIso,
      lastTransitionAt: nowIso,
    };

    return {
      next: {
        ...current,
        activeSessionLock: updated,
      },
      changed: true,
      result: { status: 'updated', lock: updated },
    };
  });
}

export async function recordServerDynamicHabitDailyPool(
  db: DatabaseSchema,
  userId: string,
  localDate: string,
  _clientCompletedHabitCount?: number,
  progressionEpoch?: number
) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(localDate)) {
    const current = await loadUnifiedServerState(db, userId);
    return {
      status: 'invalid' as const,
      xpAwarded: 0,
      overallXp: current.character.overallXp,
      overallLevel: current.character.overallLevel,
    };
  }
  const dbWithHabits = db as DatabaseSchema & {
    habits?: Array<{ userId?: string; deletedAt?: string | null; completedDates?: string[] }>;
  };
  let userHabits = (dbWithHabits.habits || []).filter((h) => h.userId === userId && !h.deletedAt);
  if (userHabits.length === 0 && hasServiceAccountCredentials()) {
    try {
      const snap = await getAdminFirestore()
        .collection('users')
        .doc(userId)
        .collection('habits')
        .get();
      userHabits = snap.docs
        .map((d) => d.data() as { userId?: string; deletedAt?: string | null; completedDates?: string[] })
        .filter((h) => !h.deletedAt);
    } catch {
      // ignore fallback errors
    }
  }
  const verifiedHabitCount = userHabits.filter(
    (h) => Array.isArray(h.completedDates) && h.completedDates.includes(localDate)
  ).length;
  if (verifiedHabitCount <= 0) {
    const current = await loadUnifiedServerState(db, userId);
    return {
      status: 'invalid' as const,
      xpAwarded: 0,
      overallXp: current.character.overallXp,
      overallLevel: current.character.overallLevel,
    };
  }
  const dailyXp = Math.min(5 * verifiedHabitCount, 100);
  return recordServerXpLedgerEvent(db, userId, {
    eventId: `habit_daily_pool:${localDate}`,
    source: 'habit_daily_pool',
    baseXp: dailyXp,
    progressionEpoch,
    metadata: { localDate, completedHabits: verifiedHabitCount },
  });
}

async function hydrateUserFocusSessionsIfNeeded(db: DatabaseSchema, userId: string): Promise<void> {
  const hasLocal = (db.focusSessions || []).some((s) => s.userId === userId);
  if (hasLocal || !hasServiceAccountCredentials()) return;
  try {
    const snap = await getAdminFirestore()
      .collection('users')
      .doc(userId)
      .collection('focus_sessions')
      .get();
    for (const d of snap.docs) {
      const data = d.data() as DatabaseSchema['focusSessions'][number];
      if (data && data.id && !(db.focusSessions || []).some((s) => s.id === data.id && s.userId === userId)) {
        db.focusSessions.push({ ...data, userId });
      }
    }
  } catch {
    // ignore fallback errors
  }
}

export async function recordServerPomodoroDailyBonus(
  db: DatabaseSchema,
  userId: string,
  localDate: string,
  _clientQualifyingSessionsCount?: number,
  progressionEpoch?: number
) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(localDate)) {
    const current = await loadUnifiedServerState(db, userId);
    return {
      status: 'invalid' as const,
      xpAwarded: 0,
      overallXp: current.character.overallXp,
      overallLevel: current.character.overallLevel,
    };
  }
  await hydrateUserFocusSessionsIfNeeded(db, userId);
  const tz = getUserTimezone(db, userId);
  const verifiedSessionsCount = getVerifiedFocusSessions(db, userId).filter((s) => {
    const sf = s as typeof s & { startedAt?: string; endedAt?: string };
    const ts = sf.startedAt || sf.endedAt;
    if (!ts) return false;
    const d = formatDateInTimezone(ts, tz);
    return d === localDate && extractVerifiedFocusMinutes(sf) >= MIN_VERIFIED_FOCUS_MINUTES;
  }).length;

  if (verifiedSessionsCount < 4) {
    const current = await loadUnifiedServerState(db, userId);
    return {
      status: 'invalid' as const,
      xpAwarded: 0,
      overallXp: current.character.overallXp,
      overallLevel: current.character.overallLevel,
    };
  }
  return recordServerXpLedgerEvent(db, userId, {
    eventId: `pomodoro_daily_bonus:${localDate}`,
    source: 'pomodoro_daily_bonus',
    baseXp: 25,
    progressionEpoch,
    metadata: { localDate, qualifyingSessionsCount: verifiedSessionsCount },
  });
}

export async function recordServerWeeklyDungeonXp(
  db: DatabaseSchema,
  userId: string,
  weekStart: string,
  difficulty: 'NORMAL' | 'HARD' | 'ELITE',
  progressionEpoch?: number
) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStart)) {
    const current = await loadUnifiedServerState(db, userId);
    return {
      status: 'invalid' as const,
      xpAwarded: 0,
      overallXp: current.character.overallXp,
      overallLevel: current.character.overallLevel,
    };
  }
  await hydrateUserFocusSessionsIfNeeded(db, userId);
  const tz = getUserTimezone(db, userId);
  const weekEnd = addDays(weekStart, 6);
  const verifiedFocusMinutes = getVerifiedFocusSessions(db, userId)
    .filter((s) => {
      const sf = s as typeof s & { startedAt?: string; endedAt?: string };
      const ts = sf.startedAt || sf.endedAt;
      if (!ts) return false;
      const d = formatDateInTimezone(ts, tz);
      return d >= weekStart && d <= weekEnd;
    })
    .reduce((sum, s) => sum + extractVerifiedFocusMinutes(s as { durationMinutes?: number; actualDurationSeconds?: number }), 0);

  const requiredFocusByDiff = { NORMAL: 60, HARD: 120, ELITE: 180 } as const;
  if (verifiedFocusMinutes < requiredFocusByDiff[difficulty]) {
    const current = await loadUnifiedServerState(db, userId);
    return {
      status: 'invalid' as const,
      xpAwarded: 0,
      overallXp: current.character.overallXp,
      overallLevel: current.character.overallLevel,
    };
  }
  const xpByDiff = { NORMAL: 25, HARD: 50, ELITE: 75 } as const;
  return recordServerXpLedgerEvent(db, userId, {
    eventId: `weekly_dungeon:${weekStart}`,
    source: 'weekly_dungeon',
    baseXp: xpByDiff[difficulty],
    progressionEpoch,
    metadata: { weekStart, difficulty, verifiedFocusMinutes },
  });
}

export async function previewGlobalProgressionReset(
  db: DatabaseSchema,
  userId: string,
  migrationVersion: string
) {
  const current = await loadUnifiedServerState(db, userId);
  return {
    dryRun: true as const,
    writePerformed: false as const,
    migrationVersion,
    userId,
    previousXp: current.character.overallXp,
    previousLevel: current.character.overallLevel,
    previousStageId: current.character.currentStageId,
    newXp: 0,
    newLevel: 1,
    newStageId: 'E_MINUS' as const,
    preservedHistoryEntries: current.xpLedger?.totalEntriesCount ?? 0,
  };
}

export async function executePerUserProgressionReset(
  db: DatabaseSchema,
  userId: string,
  migrationVersion: string,
  options?: { confirmIsolatedExecution?: boolean }
) {
  if (!options?.confirmIsolatedExecution) {
    throw new GamificationPersistenceError(
      'Global progression reset requires explicit authorization.'
    );
  }
  const resetEventId = `progression_reset:${migrationVersion}:${userId}`;
  return runUnifiedStateMutation<{
    status: 'reset' | 'already_reset';
    previousXp: number;
    overallXp: number;
    overallLevel: number;
  }>(
    db,
    userId,
    (current) => {
      const ledger = current.xpLedger || createDefaultXpLedgerState();
      if (ledger.processedEventIds.includes(resetEventId)) {
        return {
          next: current,
          changed: false,
          result: {
            status: 'already_reset',
            previousXp: 0,
            overallXp: current.character.overallXp,
            overallLevel: current.character.overallLevel,
          },
        };
      }
      const previousXp = current.character.overallXp;
      const nowIso = new Date().toISOString();
      const resetEntry: XpLedgerEntry = {
        entryId: buildDeterministicLedgerEntryId(userId, resetEventId),
        eventId: resetEventId,
        userId,
        source: 'progression_reset',
        entryType: 'compensating_adjustment',
        baseXp: -previousXp,
        multiplierApplied: 1,
        capDeduction: 0,
        finalXp: -previousXp,
        reason: `Global progression reset (${migrationVersion})`,
        metadata: { migrationVersion, previousXp, newXp: 0 },
        createdAt: nowIso,
      };
      return {
        next: {
          ...current,
          character: {
            ...current.character,
            overallXp: 0,
            overallLevel: 1,
            currentStageId: 'E_MINUS',
            completedTrialStageIds: [],
          },
          xpLedger: {
            recentEntries: [resetEntry, ...ledger.recentEntries],
            processedEventIds: [...ledger.processedEventIds, resetEventId],
            totalEntriesCount: (ledger.totalEntriesCount || 0) + 1,
          },
        },
        changed: true,
        result: {
          status: 'reset',
          previousXp,
          overallXp: 0,
          overallLevel: 1,
        },
      };
    },
    { xpLedgerCheckEventId: resetEventId }
  );
}

export const DAILY_HEALTH_QUEST_BONUS_XP = {
  workout: 35,
  walking: 45,
  hydration: 20,
  mobility: 20,
  sleep: 20,
  custom: 15,
} as const;

export type DailyHealthQuestKey = keyof typeof DAILY_HEALTH_QUEST_BONUS_XP;

export async function activateServerDoubleXpBoost(
  db: DatabaseSchema,
  userId: string,
  chargeId: string
): Promise<{ status: 'activated' | 'already_active' | 'invalid'; boost: DoubleXpBoostState }> {
  const safeChargeId = typeof chargeId === 'string' ? chargeId.trim() : '';
  if (!safeChargeId) {
    return { status: 'invalid', boost: { status: 'IDLE', remainingActiveMinutes: 0 } };
  }
  return runUnifiedStateMutation<{ status: 'activated' | 'already_active' | 'invalid'; boost: DoubleXpBoostState }>(
    db,
    userId,
    (current) => {
    const existing = current.doubleXpBoost || { status: 'IDLE', remainingActiveMinutes: 0 };
    if (existing.status === 'READY' || (existing.status === 'ACTIVE' && existing.remainingActiveMinutes > 0)) {
      return { next: current, changed: false, result: { status: 'already_active' as const, boost: existing } };
    }
    const nextBoost: DoubleXpBoostState = {
      status: 'READY',
      remainingActiveMinutes: 30,
      activeChargeId: safeChargeId,
      activatedAt: new Date().toISOString(),
    };
    return {
      next: { ...current, doubleXpBoost: nextBoost },
      changed: true,
      result: { status: 'activated' as const, boost: nextBoost },
    };
  });
}

export async function recordServerWorkoutXp(
  db: DatabaseSchema,
  userId: string,
  input: {
    workoutId: string;
    localDate: string;
    mode: 'preset' | 'custom';
    presetCategory?: PresetWorkoutCategory;
    allRequiredExercisesCompleted?: boolean;
    customUnits?: Array<{ exercise: CustomWorkoutExerciseKey; units: number }>;
    eligibleActiveMinutes?: number;
    progressionEpoch?: number;
  }
): Promise<{
  status: 'applied' | 'duplicate' | 'invalid' | 'disabled' | 'stale_epoch';
  xpAwarded: number;
  capDeduction: number;
  overallXp: number;
  overallLevel: number;
}> {
  if (!isXpLedgerV2Enabled()) {
    const cur = await loadUnifiedServerState(db, userId);
    return { status: 'disabled', xpAwarded: 0, capDeduction: 0, overallXp: cur.character.overallXp, overallLevel: cur.character.overallLevel };
  }
  const workoutId = typeof input.workoutId === 'string' ? input.workoutId.trim() : '';
  const localDate = typeof input.localDate === 'string' ? input.localDate.trim() : '';
  if (!/^[a-zA-Z0-9_-]{3,128}$/.test(workoutId) || !/^\d{4}-\d{2}-\d{2}$/.test(localDate)) {
    const cur = await loadUnifiedServerState(db, userId);
    return { status: 'invalid', xpAwarded: 0, capDeduction: 0, overallXp: cur.character.overallXp, overallLevel: cur.character.overallLevel };
  }

  if (input.mode === 'preset' && !input.allRequiredExercisesCompleted) {
    const cur = await loadUnifiedServerState(db, userId);
    return { status: 'invalid', xpAwarded: 0, capDeduction: 0, overallXp: cur.character.overallXp, overallLevel: cur.character.overallLevel };
  }
  if (input.mode === 'custom') {
    const units = Array.isArray(input.customUnits) ? input.customUnits : [];
    const validUnits = units.filter(
      (u) => u && typeof u.units === 'number' && Number.isFinite(u.units) && u.units > 0 && u.units <= 500
    );
    if (validUnits.length === 0 || validUnits.length > 10) {
      const cur = await loadUnifiedServerState(db, userId);
      return { status: 'invalid', xpAwarded: 0, capDeduction: 0, overallXp: cur.character.overallXp, overallLevel: cur.character.overallLevel };
    }
  }
  const activeMinsCheck = input.eligibleActiveMinutes ?? 15;
  if (typeof activeMinsCheck !== 'number' || !Number.isFinite(activeMinsCheck) || activeMinsCheck < 5 || activeMinsCheck > 240) {
    const cur = await loadUnifiedServerState(db, userId);
    return { status: 'invalid', xpAwarded: 0, capDeduction: 0, overallXp: cur.character.overallXp, overallLevel: cur.character.overallLevel };
  }

  const baseXp =
    input.mode === 'preset'
      ? computePresetWorkoutXp(input.presetCategory || 'home', Boolean(input.allRequiredExercisesCompleted))
      : computeCustomWorkoutXp(Array.isArray(input.customUnits) ? input.customUnits : []);
  if (baseXp <= 0) {
    const cur = await loadUnifiedServerState(db, userId);
    return { status: 'invalid', xpAwarded: 0, capDeduction: 0, overallXp: cur.character.overallXp, overallLevel: cur.character.overallLevel };
  }
  const eventId = `workout:${workoutId}`;

  return runUnifiedStateMutation<{
    status: 'applied' | 'duplicate' | 'invalid' | 'disabled' | 'stale_epoch';
    xpAwarded: number;
    capDeduction: number;
    overallXp: number;
    overallLevel: number;
  }>(
    db,
    userId,
    (current) => {
      const serverEpoch = getServerProgressionEpoch(current);
      if (isStaleProgressionEpoch(serverEpoch, input.progressionEpoch)) {
        return {
          next: current,
          changed: false,
          result: { status: 'stale_epoch' as const, xpAwarded: 0, capDeduction: 0, overallXp: current.character.overallXp, overallLevel: current.character.overallLevel },
        };
      }
      const ledger = current.xpLedger || createDefaultXpLedgerState();
      if (ledger.processedEventIds.includes(eventId)) {
        return {
          next: current,
          changed: false,
          result: { status: 'duplicate' as const, xpAwarded: 0, capDeduction: 0, overallXp: current.character.overallXp, overallLevel: current.character.overallLevel },
        };
      }
      const workoutsTodayCount = (ledger.recentEntries || []).filter(
        (e) =>
          (e.source === 'workout_preset' || e.source === 'workout_custom') &&
          e.metadata?.localDate === localDate
      ).length;
      if (workoutsTodayCount >= 3) {
        return {
          next: current,
          changed: false,
          result: { status: 'invalid' as const, xpAwarded: 0, capDeduction: 0, overallXp: current.character.overallXp, overallLevel: current.character.overallLevel },
        };
      }
      let boost = current.doubleXpBoost || { status: 'IDLE' as const, remainingActiveMinutes: 0 };
      let multiplierApplied = 1;
      let grossXp = baseXp;
      if ((boost.status === 'READY' || boost.status === 'ACTIVE') && boost.remainingActiveMinutes > 0 && baseXp > 0) {
        const activeMins = Math.max(1, Math.floor(Number(input.eligibleActiveMinutes ?? 15)));
        const consumed = Math.min(activeMins, boost.remainingActiveMinutes);
        const remaining = boost.remainingActiveMinutes - consumed;
        multiplierApplied = consumed >= activeMins ? 2 : 1 + consumed / activeMins;
        grossXp = Math.round(baseXp * multiplierApplied);
        boost = {
          ...boost,
          status: remaining > 0 ? 'ACTIVE' : 'IDLE',
          remainingActiveMinutes: remaining,
        };
      }
      const healthMap = { ...(current.healthXpByDate || {}) };
      const usedToday = healthMap[localDate] || 0;
      const { awardedXp, capDeduction } = applyHealthXpCap(grossXp, usedToday);
      healthMap[localDate] = usedToday + awardedXp;

      const boundedHealthMap: Record<string, number> = {};
      for (const k of Object.keys(healthMap).sort().slice(-14)) {
        boundedHealthMap[k] = healthMap[k];
      }

      const nowIso = new Date().toISOString();
      const entry: XpLedgerEntry = {
        entryId: buildDeterministicLedgerEntryId(userId, eventId),
        eventId,
        userId,
        source: `workout_${input.mode}`,
        entryType: 'award',
        baseXp,
        multiplierApplied,
        capDeduction,
        finalXp: awardedXp,
        metadata: { localDate, mode: input.mode },
        createdAt: nowIso,
      };
      const nextChar = advanceServerCharacterXp(current.character, awardedXp);

      return {
        next: {
          ...current,
          character: nextChar,
          doubleXpBoost: boost,
          healthXpByDate: boundedHealthMap,
          xpLedger: {
            recentEntries: [entry, ...ledger.recentEntries],
            processedEventIds: [...ledger.processedEventIds, eventId],
            totalEntriesCount: (ledger.totalEntriesCount || 0) + 1,
          },
        },
        changed: true,
        result: {
          status: 'applied' as const,
          xpAwarded: awardedXp,
          capDeduction,
          overallXp: nextChar.overallXp,
          overallLevel: nextChar.overallLevel,
        },
      };
    },
    { xpLedgerCheckEventId: eventId }
  ).then((res) => {
    if (res.status === 'applied' && res.xpAwarded > 0) {
      void smartNotificationService
        .dispatchNotification({
          ownerUid: userId,
          category: 'fitness',
          eventType: 'fitness_workout_completed',
          priority: 'normal',
          title: 'Workout Completed',
          body: `Verified workout logged (+${res.xpAwarded} XP).`,
          severity: 'success',
          targetTab: 'fitness',
          targetSubId: workoutId,
          idempotencyKey: `fitness_workout:${userId}:${workoutId}`,
          bypassSelfGuard: true,
        })
        .catch(() => {});
    }
    return res;
  });
}

export async function recordServerDailyHealthQuestXp(
  db: DatabaseSchema,
  userId: string,
  localDate: string,
  questKey: DailyHealthQuestKey,
  progressionEpoch?: number
) {
  if (!isXpLedgerV2Enabled()) {
    const cur = await loadUnifiedServerState(db, userId);
    return { status: 'disabled' as const, xpAwarded: 0, capDeduction: 0, overallXp: cur.character.overallXp, overallLevel: cur.character.overallLevel };
  }
  const baseXp = DAILY_HEALTH_QUEST_BONUS_XP[questKey];
  if (!baseXp || !/^\d{4}-\d{2}-\d{2}$/.test(localDate)) {
    const cur = await loadUnifiedServerState(db, userId);
    return { status: 'invalid' as const, xpAwarded: 0, capDeduction: 0, overallXp: cur.character.overallXp, overallLevel: cur.character.overallLevel };
  }
  const eventId = `health_quest:${localDate}:${questKey}`;

  return runUnifiedStateMutation<{
    status: 'applied' | 'duplicate' | 'invalid' | 'disabled' | 'stale_epoch';
    xpAwarded: number;
    capDeduction: number;
    overallXp: number;
    overallLevel: number;
  }>(
    db,
    userId,
    (current) => {
      const serverEpoch = getServerProgressionEpoch(current);
      if (isStaleProgressionEpoch(serverEpoch, progressionEpoch)) {
        return {
          next: current,
          changed: false,
          result: { status: 'stale_epoch' as const, xpAwarded: 0, capDeduction: 0, overallXp: current.character.overallXp, overallLevel: current.character.overallLevel },
        };
      }
      const ledger = current.xpLedger || createDefaultXpLedgerState();
      if (ledger.processedEventIds.includes(eventId)) {
        return {
          next: current,
          changed: false,
          result: { status: 'duplicate' as const, xpAwarded: 0, capDeduction: 0, overallXp: current.character.overallXp, overallLevel: current.character.overallLevel },
        };
      }
      const questsTodayCount = (ledger.recentEntries || []).filter(
        (e) => e.source === 'health_quest' && e.metadata?.localDate === localDate
      ).length;
      if (questsTodayCount >= 4) {
        return {
          next: current,
          changed: false,
          result: { status: 'invalid' as const, xpAwarded: 0, capDeduction: 0, overallXp: current.character.overallXp, overallLevel: current.character.overallLevel },
        };
      }
      if (questKey === 'workout') {
        const hasWorkoutToday = (ledger.recentEntries || []).some(
          (e) =>
            (e.source === 'workout_preset' || e.source === 'workout_custom') &&
            e.metadata?.localDate === localDate
        );
        if (!hasWorkoutToday) {
          return {
            next: current,
            changed: false,
            result: { status: 'invalid' as const, xpAwarded: 0, capDeduction: 0, overallXp: current.character.overallXp, overallLevel: current.character.overallLevel },
          };
        }
      }
      const healthMap = { ...(current.healthXpByDate || {}) };
      const usedToday = healthMap[localDate] || 0;
      const { awardedXp, capDeduction } = applyHealthXpCap(baseXp, usedToday);
      healthMap[localDate] = usedToday + awardedXp;

      const boundedHealthMap: Record<string, number> = {};
      for (const k of Object.keys(healthMap).sort().slice(-14)) {
        boundedHealthMap[k] = healthMap[k];
      }

      const nowIso = new Date().toISOString();
      const entry: XpLedgerEntry = {
        entryId: buildDeterministicLedgerEntryId(userId, eventId),
        eventId,
        userId,
        source: 'health_quest',
        entryType: 'award',
        baseXp,
        multiplierApplied: 1,
        capDeduction,
        finalXp: awardedXp,
        metadata: { localDate, questKey },
        createdAt: nowIso,
      };
      const nextChar = advanceServerCharacterXp(current.character, awardedXp);

      return {
        next: {
          ...current,
          character: nextChar,
          healthXpByDate: boundedHealthMap,
          xpLedger: {
            recentEntries: [entry, ...ledger.recentEntries],
            processedEventIds: [...ledger.processedEventIds, eventId],
            totalEntriesCount: (ledger.totalEntriesCount || 0) + 1,
          },
        },
        changed: true,
        result: {
          status: 'applied' as const,
          xpAwarded: awardedXp,
          capDeduction,
          overallXp: nextChar.overallXp,
          overallLevel: nextChar.overallLevel,
        },
      };
    },
    { xpLedgerCheckEventId: eventId }
  );
}

export {
  COSMETIC_SHOP_CATALOG,
  CORE_UNIFIED_QUESTS,
  CORE_SKILL_TREE,
  CANONICAL_CATALOG_VERSION,
  CANONICAL_ITEM_CATALOG,
};
