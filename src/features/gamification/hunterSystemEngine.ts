/**
 * Solo Leveling-Inspired Hunter System Engine (100% Deterministic, Zero AI)
 * UID-scoped local-first gamification layer integrated with Pomodoro, Tasks, and Finance.
 */
import {
  DEFAULT_TIMEZONE,
  addDays,
  formatDateInTimezone,
  getStartOfWeek,
  getTodayDateString,
  getZonedDateParts,
  parseDateString,
} from '../../lib/dateTime.ts';
import {
  validateProgressionEvent,
  type ConsumerDispatchResult,
  type VerifiedProgressionEvent,
} from './progressionEvents.ts';

export type HunterRankCode = 'E' | 'D' | 'C' | 'B' | 'A' | 'S' | 'Monarch';

export interface HunterRankInfo {
  rank: HunterRankCode;
  title: string;
  minPomodoros: number;
  colorClass: string;
  badgeTone: 'neutral' | 'info' | 'accent' | 'warning' | 'danger';
  auraLabel: string;
}

export const HUNTER_RANKS: readonly HunterRankInfo[] = [
  {
    rank: 'E',
    title: 'Awakened Apprentice',
    minPomodoros: 0,
    colorClass: 'text-slate-700 dark:text-slate-300',
    badgeTone: 'neutral',
    auraLabel: 'Gray Mist',
  },
  {
    rank: 'D',
    title: 'Official Hunter',
    minPomodoros: 10,
    colorClass: 'text-slate-700 dark:text-slate-300',
    badgeTone: 'neutral',
    auraLabel: 'Iron Gray',
  },
  {
    rank: 'C',
    title: 'Skilled Hunter',
    minPomodoros: 50,
    colorClass: 'text-sky-700 dark:text-sky-300',
    badgeTone: 'info',
    auraLabel: 'Mana Blue',
  },
  {
    rank: 'B',
    title: 'Elite Hunter',
    minPomodoros: 150,
    colorClass: 'text-sky-700 dark:text-sky-300',
    badgeTone: 'info',
    auraLabel: 'Cobalt Surge',
  },
  {
    rank: 'A',
    title: 'High-Level Hunter',
    minPomodoros: 300,
    colorClass: 'text-violet-700 dark:text-violet-300',
    badgeTone: 'accent',
    auraLabel: 'Violet Sovereign',
  },
  {
    rank: 'S',
    title: 'Nation-Level Power',
    minPomodoros: 500,
    colorClass: 'text-amber-700 dark:text-amber-300',
    badgeTone: 'warning',
    auraLabel: 'Golden Radiance',
  },
  {
    rank: 'Monarch',
    title: 'Monarch of Shadows',
    minPomodoros: 1000,
    colorClass: 'text-rose-700 dark:text-rose-300',
    badgeTone: 'danger',
    auraLabel: 'Shadow Crimson Aura',
  },
] as const;

export const HUNTER_PROCESSED_EVENT_LIMIT = 500;
export const RECOVERY_ZONE_TARGET_SECONDS = 900; // 15 minutes
export const S_RANK_MIN_POMODOROS = 300; // Rank A+

export type HunterStatKey = 'STR' | 'AGI' | 'INT' | 'VIT' | 'LUK';

export type HunterStats = Record<HunterStatKey, number>;

export const HUNTER_STAT_DESCRIPTIONS: Record<HunterStatKey, { name: string; effect: string }> = {
  STR: { name: 'Strength', effect: 'Increases endurance for long-duration focus blocks' },
  AGI: { name: 'Agility', effect: 'Improves momentum when switching between tasks' },
  INT: { name: 'Intelligence', effect: 'Boosts EXP bonus for study & learning sessions' },
  VIT: { name: 'Vitality', effect: 'Raises daily focus stamina & break recovery' },
  LUK: { name: 'Luck', effect: 'Increases rare loot drop rate after dungeons' },
};

export type GateGrade = 'normal' | 'hard' | 's_rank';

export interface HunterDungeon {
  id: string;
  title: string;
  grade: GateGrade;
  targetPomodoros: number;
  completedPomodoros: number;
  status: 'active' | 'cleared';
  createdAt: string;
  clearedAt?: string;
  rewardSoldierName?: string;
}

export interface ShadowSoldier {
  id: string;
  name: string;
  rank: 'Knight' | 'Commander' | 'General' | 'Marshal';
  origin: string;
  bonusStat: HunterStatKey;
  bonusAmount: number;
  state: 'active' | 'near_death';
  summonedAt: string;
}

export type LootItemId =
  | 'recovery_potion'
  | 'mana_crystal'
  | 'shadow_stone'
  | 'monarchs_dagger'
  | 'stat_tome'
  | 'hidden_dungeon_key';

export interface HunterLootItem {
  id: LootItemId;
  name: string;
  effect: string;
  count: number;
}

export interface DailyQuestClaimState {
  pomodoro: boolean;
  expense: boolean;
  task: boolean;
  stretch: boolean;
}

export interface DailySystemQuestProgress {
  dateStr: string;
  pomodorosDone: number;
  expensesLogged: number;
  breakStretched: boolean;
  tasksCompleted: number;
  monarchAuraActiveUntil: string | null;
  claimed: DailyQuestClaimState;
}

export interface WeekendBossState {
  bossName: string;
  rank: 'S-Rank';
  recommendedPomodoros: number;
  damageDealtPomodoros: number;
  status: 'active' | 'defeated' | 'failed';
  rewardItem: string;
  weekKey: string;
}

export type RecoveryZoneStatus = 'idle' | 'active' | 'paused' | 'completed' | 'abandoned';

export interface PenaltyZoneState {
  active: boolean;
  reason: string;
  targetMinutes: number;
  completed: boolean;
  triggeredDateStr: string | null;
  status: RecoveryZoneStatus;
  instanceId: string | null;
  startedAtMs: number | null;
  accumulatedSeconds: number;
  targetSeconds: number;
  completedInstanceIds: string[];
}

export type ShopItemId =
  | 'streak_freeze_scroll'
  | 'revision_elixir_2x'
  | 'sound_aura_pack'
  | 'shadow_stone';

export interface SquadBossState {
  enabled: boolean;
  squadName: string;
  bossName: string;
  totalHpPomodoros: number;
  damageDealt: number;
  hitLog: Array<{ memberName: string; damage: number; timestamp: string }>;
}

export interface ExecutiveReplaySummary {
  weekLabel: string;
  rangeStart: string;
  rangeEnd: string;
  timezone: string;
  peakFocusHour: string;
  topSubjectOrTask: string;
  totalFocusMinutes: number;
  completedSessionCount: number;
  netCashflowPaise: number;
  moneySavedPaise: number;
  incomeTotalPaise: number;
  expenseTotalPaise: number;
  mistakesResolvedCount: number;
  hunterRankLabel: string;
  hunterLevel: number;
}

export interface SystemNotificationEntry {
  id: string;
  kind: 'dungeon_enter' | 'dungeon_clear' | 'quest_complete' | 'level_up' | 'boss';
  title: string;
  lines: string[];
  timestamp: string;
}

export interface HunterAcademicMilestone {
  id: string;
  title: string;
  source: 'study_os' | 'study_rpg';
  sourceId: string;
  evidenceEventId?: string;
  studyAchievementId?: string;
  unlockedAt?: string; // Real ISO timestamp if recorded; omitted if unknown
}

export interface HunterAcademicImportCheckpoint {
  version: number;
  importedTopicIds: string[];
  importedWithDatesCount: number;
  importedWithoutDatesCount: number;
  importedAt: string;
  lastResumeIndex: number;
  completed: boolean;
}

export interface HunterAcademicProgression {
  academicXp: number;
  academicLevel: number;
  completedTopicsCount: number;
  completedRevisionsCount: number;
  completedGoalsCount: number;
  studySessionsCount: number;
  completedTopicQuestsToday: number;
  completedTopicQuestsDateStr: string;
  unlockedMilestones: HunterAcademicMilestone[];
  processedAcademicEventIds: string[];
  /** Lifetime unbounded list of Study OS topic IDs already rewarded (prevents duplicate rewards after reopen/import or 500-event ledger eviction). */
  completedTopicIds?: string[];
  importCheckpoint?: HunterAcademicImportCheckpoint;
}

export const HUNTER_ACADEMIC_REWARDS = {
  topicCompleted: 25,
  revisionCompleted: 15,
  goalCompleted: 40,
  studySessionCompleted: 15,
  streakMilestone: 30,
  academicLevelStepXp: 150,
} as const;

export const STUDY_STREAK_MILESTONES: readonly number[] = [3, 7, 14, 21, 30, 60, 100];

export interface HunterSystemState {
  uid: string;
  level: number;
  xp: number;
  coins: number;
  totalPomodoros: number;
  verifiedFocusSeconds?: number;
  totalCompletedQuests?: number;
  lateNightSessionCount: number;
  processedEventIds: string[];
  unspentStatPoints: number;
  stats: HunterStats;
  systemAlertsEnabled: boolean;
  doubleXpNextSession: boolean;
  daggerBonusUntil: string | null;
  dungeons: HunterDungeon[];
  soldiers: ShadowSoldier[];
  loot: Record<LootItemId, number>;
  dailyQuests: DailySystemQuestProgress;
  weekendBoss: WeekendBossState;
  penaltyZone: PenaltyZoneState;
  squadBoss: SquadBossState;
  unlockedTitles: string[];
  titleUnlockDates?: Record<string, string>;
  equippedTitle: string;
  academic?: HunterAcademicProgression;
  shopInventory: Record<ShopItemId, number>;
  notifications: SystemNotificationEntry[];
  updatedAt: string;
}

export interface VerifiedFocusCompletion {
  uid: string | null | undefined;
  sessionId: string;
  mode: 'work' | 'short_break' | 'long_break' | string;
  status: 'completed' | 'interrupted' | 'in_progress' | string;
  endReason?: 'completed' | 'reset' | 'skipped' | 'abandoned' | string;
  source: 'live_timer' | 'expired_recovery' | 'stopwatch' | 'manual_log' | 'import' | string;
  startedAt: string;
  endedAt?: string;
  durationMinutes?: number;
  actualDurationSeconds?: number;
  label?: string;
  timezone?: string;
}

export interface VerifiedFocusCompletionResult {
  awarded: boolean;
  duplicate: boolean;
  reason?: string;
  state: HunterSystemState;
  latestNotification?: SystemNotificationEntry;
  dailyPomodoroBonusAwarded?: boolean;
}

export interface DailyQuestEvidence {
  verifiedTodayExpenseCount: number;
  verifiedTodayCompletedTaskCount: number;
}

export interface DailyQuestSyncResult {
  state: HunterSystemState;
  claimedRewards: Array<'pomodoro' | 'expense' | 'task'>;
}

export interface TitleEligibilityEvidence {
  resolvedMistakesCount?: number;
  lateNightSessionsCount?: number;
}

export interface TitleEligibilityItem {
  id: string;
  label: string;
  requirement: string;
  rarity: 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';
  eligible: boolean;
  unlocked: boolean;
  equipped: boolean;
  unlockedAt?: string;
  reason?: string;
}

export interface HunterTitleEquipResult {
  ok: boolean;
  reason?: string;
  state: HunterSystemState;
}

export interface CreateDungeonResult {
  ok: boolean;
  reason?: string;
  consumedKey?: boolean;
  state: HunterSystemState;
}

export interface RecoveryZoneCompleteResult {
  ok: boolean;
  reason?: string;
  elapsedSeconds: number;
  remainingSeconds: number;
  state: HunterSystemState;
}

export const HUNTER_TITLES: readonly {
  id: string;
  label: string;
  requirement: string;
  rarity: 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';
}[] = [
  { id: 'awakened_apprentice', label: 'Awakened Apprentice', requirement: 'Default Title', rarity: 'common' },
  {
    id: 'midnight_grinder',
    label: 'Midnight Grinder',
    requirement: 'Complete 1+ verified focus session between 22:00 and 04:59',
    rarity: 'rare',
  },
  { id: 'bug_exorcist', label: 'Bug Exorcist', requirement: 'Resolve 1+ Study Mistake item', rarity: 'uncommon' },
  {
    id: 'monarch_of_focus',
    label: 'Monarch of Focus',
    requirement: 'Complete 10+ verified Pomodoro sessions',
    rarity: 'epic',
  },
  {
    id: 'squad_vanguard',
    label: 'Squad Vanguard',
    requirement: 'Log 1+ hit in Local Practice Raid',
    rarity: 'rare',
  },
] as const;

export const SHOP_CATALOG: Record<ShopItemId, { name: string; priceCoins: number; effect: string }> = {
  streak_freeze_scroll: {
    name: 'Streak Freeze Scroll',
    priceCoins: 80,
    effect: 'Protects your streak for 1 missed day',
  },
  revision_elixir_2x: {
    name: '2x Revision Elixir',
    priceCoins: 100,
    effect: 'Doubles XP for your next revision or focus block',
  },
  sound_aura_pack: {
    name: 'Monarch Sound & Aura Pack',
    priceCoins: 150,
    effect: 'Unlocks Sovereign System Aura cosmetics',
  },
  shadow_stone: {
    name: 'Shadow Stone',
    priceCoins:
      CANONICAL_RELIC_ITEMS.find((i) => i.id === 'shadow_stone')?.costCoins ?? 100,
    effect: 'Used to summon a new Shadow Soldier',
  },
};

const STORAGE_PREFIX = 'ff_hunter_system_v1_';

export const LOOT_CATALOG: Record<LootItemId, { name: string; effect: string }> = {
  recovery_potion: { name: 'Recovery Potion', effect: '+5 minutes to your next break' },
  mana_crystal: { name: 'Mana Crystal', effect: '2x EXP for your next Pomodoro session' },
  shadow_stone: { name: 'Shadow Stone', effect: 'Required for summoning Shadow Soldiers' },
  monarchs_dagger: { name: "Monarch's Dagger", effect: '+50% EXP for completed tasks for 24h' },
  stat_tome: { name: 'Stat Tome', effect: '+1 free Stat Point to allocate' },
  hidden_dungeon_key: { name: 'Hidden Dungeon Key', effect: 'Unlocks an S-Rank Red Gate challenge' },
};

import { CANONICAL_RELIC_ITEMS } from './unified/canonicalCatalog.ts';

function getTodayYmd(timezone: string = DEFAULT_TIMEZONE): string {
  return getTodayDateString(timezone);
}

function getWeekKey(dateStr = getTodayYmd()): string {
  const parsed = parseDateString(dateStr);
  if (!parsed) return getStartOfWeek(new Date(), DEFAULT_TIMEZONE);
  const d = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day, 12, 0, 0));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() - day + 1);
  return d.toISOString().slice(0, 10);
}

export function xpNeededForLevel(level: number): number {
  return 100 + Math.max(0, level - 1) * 50;
}

export function resolveHunterRank(totalPomodoros: number): {
  current: HunterRankInfo;
  next: HunterRankInfo | null;
  progressPct: number;
} {
  let current = HUNTER_RANKS[0];
  let next: HunterRankInfo | null = HUNTER_RANKS[1];
  for (let i = 0; i < HUNTER_RANKS.length; i++) {
    if (totalPomodoros >= HUNTER_RANKS[i].minPomodoros) {
      current = HUNTER_RANKS[i];
      next = HUNTER_RANKS[i + 1] ?? null;
    }
  }
  if (!next) {
    return { current, next: null, progressPct: 100 };
  }
  const span = Math.max(1, next.minPomodoros - current.minPomodoros);
  const done = Math.max(0, totalPomodoros - current.minPomodoros);
  return {
    current,
    next,
    progressPct: Math.min(100, Math.round((done / span) * 100)),
  };
}

export function createDefaultHunterState(uid: string, todayStr = getTodayYmd()): HunterSystemState {
  return {
    uid,
    level: 1,
    xp: 0,
    coins: 0,
    totalPomodoros: 0,
    lateNightSessionCount: 0,
    processedEventIds: [],
    unspentStatPoints: 3,
    stats: { STR: 5, AGI: 5, INT: 5, VIT: 5, LUK: 5 },
    systemAlertsEnabled: true,
    doubleXpNextSession: false,
    daggerBonusUntil: null,
    dungeons: [
      {
        id: 'dg_starter',
        title: 'First Awakening Gate',
        grade: 'normal',
        targetPomodoros: 4,
        completedPomodoros: 0,
        status: 'active',
        createdAt: new Date().toISOString(),
        rewardSoldierName: 'Iron',
      },
    ],
    soldiers: [],
    loot: {
      recovery_potion: 1,
      mana_crystal: 0,
      shadow_stone: 1,
      monarchs_dagger: 0,
      stat_tome: 0,
      hidden_dungeon_key: 0,
    },
    dailyQuests: {
      dateStr: todayStr,
      pomodorosDone: 0,
      expensesLogged: 0,
      breakStretched: false,
      tasksCompleted: 0,
      monarchAuraActiveUntil: null,
      claimed: {
        pomodoro: false,
        expense: false,
        task: false,
        stretch: false,
      },
    },
    weekendBoss: {
      bossName: 'The Deadline',
      rank: 'S-Rank',
      recommendedPomodoros: 20,
      damageDealtPomodoros: 0,
      status: 'active',
      rewardItem: "Vulcan's Armor",
      weekKey: getWeekKey(todayStr),
    },
    penaltyZone: {
      active: false,
      reason: 'Optional 15-minute Recovery Sprint to rebuild momentum and earn +50 XP.',
      targetMinutes: 15,
      completed: false,
      triggeredDateStr: null,
      status: 'idle',
      instanceId: null,
      startedAtMs: null,
      accumulatedSeconds: 0,
      targetSeconds: RECOVERY_ZONE_TARGET_SECONDS,
      completedInstanceIds: [],
    },
    squadBoss: {
      enabled: true,
      squadName: 'Shadow Vanguard',
      bossName: 'Colossal Semester Gate',
      totalHpPomodoros: 60,
      damageDealt: 0,
      hitLog: [],
    },
    unlockedTitles: ['Awakened Apprentice'],
    titleUnlockDates: { awakened_apprentice: new Date().toISOString() },
    equippedTitle: 'Awakened Apprentice',
    academic: {
      academicXp: 0,
      academicLevel: 1,
      completedTopicsCount: 0,
      completedRevisionsCount: 0,
      completedGoalsCount: 0,
      studySessionsCount: 0,
      completedTopicQuestsToday: 0,
      completedTopicQuestsDateStr: todayStr,
      unlockedMilestones: [],
      processedAcademicEventIds: [],
    },
    shopInventory: {
      streak_freeze_scroll: 0,
      revision_elixir_2x: 0,
      sound_aura_pack: 0,
      shadow_stone: 0,
    },
    notifications: [],
    updatedAt: new Date().toISOString(),
  };
}

import { runGuestProgressionResetMigration } from './guestProgressionReset.ts';

export function loadHunterState(uid: string | null | undefined, todayStr = getTodayYmd()): HunterSystemState {
  const safeUid = uid?.trim() || 'usr_guest';
  runGuestProgressionResetMigration(safeUid);
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${safeUid}`);
    if (!raw) return createDefaultHunterState(safeUid, todayStr);
    const parsed = JSON.parse(raw) as Partial<HunterSystemState>;
    if (!parsed || typeof parsed !== 'object' || parsed.uid !== safeUid) {
      return createDefaultHunterState(safeUid, todayStr);
    }
    const base = createDefaultHunterState(safeUid, todayStr);
    const parsedPz = parsed.penaltyZone || ({} as Partial<PenaltyZoneState>);
    const mergedPz: PenaltyZoneState = {
      ...base.penaltyZone,
      ...parsedPz,
      status:
        parsedPz.status ||
        (parsedPz.active ? 'active' : parsedPz.completed ? 'completed' : 'idle'),
      targetSeconds:
        typeof parsedPz.targetSeconds === 'number' && parsedPz.targetSeconds > 0
          ? parsedPz.targetSeconds
          : RECOVERY_ZONE_TARGET_SECONDS,
      accumulatedSeconds:
        typeof parsedPz.accumulatedSeconds === 'number' && parsedPz.accumulatedSeconds >= 0
          ? parsedPz.accumulatedSeconds
          : 0,
      startedAtMs: typeof parsedPz.startedAtMs === 'number' ? parsedPz.startedAtMs : null,
      instanceId: typeof parsedPz.instanceId === 'string' ? parsedPz.instanceId : null,
      completedInstanceIds: Array.isArray(parsedPz.completedInstanceIds)
        ? parsedPz.completedInstanceIds.slice(0, 100)
        : [],
    };

    const merged: HunterSystemState = {
      ...base,
      ...parsed,
      uid: safeUid,
      verifiedFocusSeconds:
        typeof parsed.verifiedFocusSeconds === 'number' && parsed.verifiedFocusSeconds >= 0
          ? parsed.verifiedFocusSeconds
          : undefined,
      totalCompletedQuests:
        typeof parsed.totalCompletedQuests === 'number' && parsed.totalCompletedQuests >= 0
          ? parsed.totalCompletedQuests
          : undefined,
      lateNightSessionCount:
        typeof parsed.lateNightSessionCount === 'number' && parsed.lateNightSessionCount >= 0
          ? parsed.lateNightSessionCount
          : 0,
      processedEventIds: Array.isArray(parsed.processedEventIds)
        ? parsed.processedEventIds.filter((x): x is string => typeof x === 'string').slice(0, HUNTER_PROCESSED_EVENT_LIMIT)
        : [],
      stats: { ...base.stats, ...(parsed.stats || {}) },
      loot: { ...base.loot, ...(parsed.loot || {}) },
      penaltyZone: mergedPz,
      squadBoss: {
        ...base.squadBoss,
        ...(parsed.squadBoss || {}),
        hitLog: Array.isArray(parsed.squadBoss?.hitLog) ? parsed.squadBoss!.hitLog : [],
      },
      unlockedTitles:
        Array.isArray(parsed.unlockedTitles) && parsed.unlockedTitles.length > 0
          ? parsed.unlockedTitles
          : base.unlockedTitles,
      titleUnlockDates:
        parsed.titleUnlockDates && typeof parsed.titleUnlockDates === 'object'
          ? parsed.titleUnlockDates
          : undefined,
      equippedTitle:
        typeof parsed.equippedTitle === 'string' && parsed.equippedTitle
          ? parsed.equippedTitle
          : base.equippedTitle,
      academic: {
        academicXp:
          typeof parsed.academic?.academicXp === 'number' && parsed.academic.academicXp >= 0
            ? parsed.academic.academicXp
            : 0,
        academicLevel:
          typeof parsed.academic?.academicLevel === 'number' && parsed.academic.academicLevel >= 1
            ? parsed.academic.academicLevel
            : 1,
        completedTopicsCount:
          typeof parsed.academic?.completedTopicsCount === 'number' &&
          parsed.academic.completedTopicsCount >= 0
            ? parsed.academic.completedTopicsCount
            : 0,
        completedRevisionsCount:
          typeof parsed.academic?.completedRevisionsCount === 'number' &&
          parsed.academic.completedRevisionsCount >= 0
            ? parsed.academic.completedRevisionsCount
            : 0,
        completedGoalsCount:
          typeof parsed.academic?.completedGoalsCount === 'number' &&
          parsed.academic.completedGoalsCount >= 0
            ? parsed.academic.completedGoalsCount
            : 0,
        studySessionsCount:
          typeof parsed.academic?.studySessionsCount === 'number' &&
          parsed.academic.studySessionsCount >= 0
            ? parsed.academic.studySessionsCount
            : 0,
        completedTopicQuestsToday:
          parsed.academic?.completedTopicQuestsDateStr === todayStr &&
          typeof parsed.academic?.completedTopicQuestsToday === 'number'
            ? parsed.academic.completedTopicQuestsToday
            : 0,
        completedTopicQuestsDateStr: todayStr,
        unlockedMilestones: Array.isArray(parsed.academic?.unlockedMilestones)
          ? parsed.academic.unlockedMilestones.slice(0, 100)
          : [],
        processedAcademicEventIds: Array.isArray(parsed.academic?.processedAcademicEventIds)
          ? parsed.academic.processedAcademicEventIds
              .filter((x): x is string => typeof x === 'string')
              .slice(0, HUNTER_PROCESSED_EVENT_LIMIT)
          : [],
        completedTopicIds: Array.isArray(parsed.academic?.completedTopicIds)
          ? parsed.academic.completedTopicIds.filter((x): x is string => typeof x === 'string')
          : [],
        ...(parsed.academic?.importCheckpoint && typeof parsed.academic.importCheckpoint === 'object'
          ? { importCheckpoint: parsed.academic.importCheckpoint }
          : {}),
      },
      shopInventory: { ...base.shopInventory, ...(parsed.shopInventory || {}) },
      dungeons: Array.isArray(parsed.dungeons) ? parsed.dungeons : base.dungeons,
      soldiers: Array.isArray(parsed.soldiers) ? parsed.soldiers : [],
      notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
    };

    // Daily quest rollover if date changed
    if (!merged.dailyQuests || merged.dailyQuests.dateStr !== todayStr) {
      merged.dailyQuests = {
        dateStr: todayStr,
        pomodorosDone: 0,
        expensesLogged: 0,
        breakStretched: false,
        tasksCompleted: 0,
        monarchAuraActiveUntil: merged.dailyQuests?.monarchAuraActiveUntil ?? null,
        claimed: {
          pomodoro: false,
          expense: false,
          task: false,
          stretch: false,
        },
      };
    } else {
      merged.dailyQuests = {
        ...base.dailyQuests,
        ...merged.dailyQuests,
        claimed: {
          pomodoro: Boolean(merged.dailyQuests.claimed?.pomodoro),
          expense: Boolean(merged.dailyQuests.claimed?.expense),
          task: Boolean(merged.dailyQuests.claimed?.task),
          stretch: Boolean(merged.dailyQuests.claimed?.stretch ?? merged.dailyQuests.breakStretched),
        },
      };
    }

    // Weekly boss rollover if new week
    const wk = getWeekKey(todayStr);
    if (!merged.weekendBoss || merged.weekendBoss.weekKey !== wk) {
      merged.weekendBoss = {
        ...base.weekendBoss,
        weekKey: wk,
      };
    }
    return merged;
  } catch {
    return createDefaultHunterState(safeUid, todayStr);
  }
}

export function saveHunterState(state: HunterSystemState): void {
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${state.uid}`, JSON.stringify(state));
  } catch {
    // Ignore storage quota issues
  }
}

function pushNotification(
  state: HunterSystemState,
  entry: Omit<SystemNotificationEntry, 'id' | 'timestamp'>
): SystemNotificationEntry[] {
  const item: SystemNotificationEntry = {
    ...entry,
    id: `sys_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
  };
  return [item, ...state.notifications].slice(0, 30);
}

function applyXpAndLevelUp(state: HunterSystemState, gainedXp: number): HunterSystemState {
  let xp = state.xp + Math.max(0, Math.round(gainedXp));
  let level = state.level;
  let unspentStatPoints = state.unspentStatPoints;
  let notifications = state.notifications;

  while (xp >= xpNeededForLevel(level)) {
    xp -= xpNeededForLevel(level);
    level += 1;
    unspentStatPoints += 3;
    notifications = pushNotification(
      { ...state, notifications },
      {
        kind: 'level_up',
        title: '[System] Level Up!',
        lines: [
          `Lv.${level - 1} → Lv.${level}`,
          'Stat Points +3 awarded',
          level >= 10
            ? 'Skill unlocked: Shadow Extraction Mastery'
            : 'Skill unlocked: Continuous Focus',
        ],
      }
    );
  }
  return { ...state, level, xp, unspentStatPoints, notifications };
}

/** Deterministic loot table based on Pomodoro count + LUK stat (zero Math.random reliance for core fairness). */
export function determinePomodoroLoot(totalPomodoros: number, luk: number): LootItemId {
  const score = (totalPomodoros * 7 + luk * 3) % 20;
  if (score === 0) return 'hidden_dungeon_key';
  if (score <= 2) return 'stat_tome';
  if (score <= 5) return 'monarchs_dagger';
  if (score <= 10) return 'shadow_stone';
  if (score <= 15) return 'mana_crystal';
  return 'recovery_potion';
}

const ALLOWED_FOCUS_SOURCES = new Set(['live_timer', 'expired_recovery', 'stopwatch']);

export type FocusVerificationFailureReason =
  | 'missing_session_id'
  | 'non_work_mode'
  | 'incomplete_session'
  | 'non_completed_end_reason'
  | 'unverified_source';

/**
 * Pure canonical focus session verification helper.
 * Shared by both full Hunter combat progression and academic-only Study Session tracking
 * so there is one single anti-exploit verification contract.
 */
export function verifyFocusCompletionEvidence(
  event: Pick<VerifiedFocusCompletion, 'sessionId' | 'mode' | 'status' | 'endReason' | 'source'>
): { valid: true; sessionId: string } | { valid: false; reason: FocusVerificationFailureReason } {
  const rawId = typeof event.sessionId === 'string' ? event.sessionId.trim() : '';
  if (!rawId) {
    return { valid: false, reason: 'missing_session_id' };
  }
  if (event.mode !== 'work') {
    return { valid: false, reason: 'non_work_mode' };
  }
  if (event.status !== 'completed') {
    return { valid: false, reason: 'incomplete_session' };
  }
  if (event.endReason && event.endReason !== 'completed') {
    return { valid: false, reason: 'non_completed_end_reason' };
  }
  if (!ALLOWED_FOCUS_SOURCES.has(event.source)) {
    return { valid: false, reason: 'unverified_source' };
  }
  return { valid: true, sessionId: rawId };
}

/**
 * Authoritative, idempotent focus completion handler.
 * Accepts ONLY genuine, confirmed, persisted work sessions keyed by sessionId.
 * Rejects breaks, interrupted/skipped/abandoned sessions, manual logs, imports, and duplicate sessionIds.
 */
export function recordVerifiedFocusCompletion(
  event: VerifiedFocusCompletion
): VerifiedFocusCompletionResult {
  const tz = event.timezone || DEFAULT_TIMEZONE;
  const fallbackToday = getTodayYmd(tz);
  const check = verifyFocusCompletionEvidence(event);
  if (!check.valid) {
    return {
      awarded: false,
      duplicate: false,
      reason: check.reason,
      state: loadHunterState(event.uid, fallbackToday),
    };
  }
  const rawId = check.sessionId;

  const completionDateStr = (() => {
    const candidate = event.endedAt || event.startedAt;
    if (candidate) {
      const parsed = new Date(candidate);
      if (!Number.isNaN(parsed.getTime())) {
        return formatDateInTimezone(parsed, tz);
      }
    }
    return fallbackToday;
  })();

  let state = loadHunterState(event.uid, completionDateStr);
  const eventKey = `focus_${rawId}`;
  if (state.processedEventIds.includes(eventKey)) {
    return {
      awarded: false,
      duplicate: true,
      reason: 'already_processed',
      state,
    };
  }

  const nowIso = new Date().toISOString();
  const useUnifiedV2 =
    typeof process === 'undefined' || process.env?.UNIFIED_XP_ECONOMY_V2 !== 'false';
  const auraActive =
    Boolean(state.dailyQuests.monarchAuraActiveUntil) &&
    state.dailyQuests.monarchAuraActiveUntil! > nowIso;

  let xpGain: number;
  if (useUnifiedV2) {
    // Retire legacy INT * 2, doubleXpNextSession, and Monarch Aura 2x multiplier; preserve INT & cosmetic aura.
    const mins = Math.floor(Math.max(0, Number(event.durationMinutes || 0)));
    xpGain = mins >= 5 ? mins : 0;
  } else {
    xpGain = 150 + state.stats.INT * 2;
    if (state.doubleXpNextSession || auraActive) {
      xpGain *= 2;
    }
  }

  const nextPomodoros = state.totalPomodoros + 1;
  const droppedId = determinePomodoroLoot(nextPomodoros, state.stats.LUK);
  const loot = { ...state.loot, [droppedId]: (state.loot[droppedId] || 0) + 1 };

  // Detect late-night local start window (22:00 - 04:59) for Midnight Grinder title
  let lateNightIncrement = 0;
  if (event.startedAt) {
    const startDate = new Date(event.startedAt);
    if (!Number.isNaN(startDate.getTime())) {
      const zoned = getZonedDateParts(startDate, tz);
      if (zoned.hour >= 22 || zoned.hour < 5) {
        lateNightIncrement = 1;
      }
    }
  }

  // Advance first active dungeon + weekend boss
  let dungeonClearedTitle: string | null = null;
  const dungeons = state.dungeons.map((d, idx) => {
    if (d.status !== 'active') return d;
    const isFirstActive = state.dungeons.findIndex((x) => x.status === 'active') === idx;
    if (!isFirstActive) return d;
    const nextDone = d.completedPomodoros + 1;
    if (nextDone >= d.targetPomodoros) {
      dungeonClearedTitle = d.title;
      return { ...d, completedPomodoros: nextDone, status: 'cleared' as const, clearedAt: nowIso };
    }
    return { ...d, completedPomodoros: nextDone };
  });

  const weekendBoss =
    state.weekendBoss.status === 'active'
      ? {
          ...state.weekendBoss,
          damageDealtPomodoros: state.weekendBoss.damageDealtPomodoros + 1,
          status:
            state.weekendBoss.damageDealtPomodoros + 1 >= state.weekendBoss.recommendedPomodoros
              ? ('defeated' as const)
              : ('active' as const),
        }
      : state.weekendBoss;

  const nextDailyPomodoros = state.dailyQuests.pomodorosDone + 1;
  let dailyPomodoroBonusAwarded = false;
  const nextClaimed: DailyQuestClaimState = { ...state.dailyQuests.claimed };
  if (nextDailyPomodoros >= 4 && !nextClaimed.pomodoro) {
    nextClaimed.pomodoro = true;
    dailyPomodoroBonusAwarded = true;
  }

  const dailyQuests: DailySystemQuestProgress = {
    ...state.dailyQuests,
    pomodorosDone: nextDailyPomodoros,
    claimed: nextClaimed,
  };

  const processedEventIds = [eventKey, ...state.processedEventIds].slice(
    0,
    HUNTER_PROCESSED_EVENT_LIMIT
  );

  const sessionSeconds =
    typeof event.actualDurationSeconds === 'number' &&
    Number.isFinite(event.actualDurationSeconds) &&
    event.actualDurationSeconds > 0
      ? Math.floor(event.actualDurationSeconds)
      : typeof event.durationMinutes === 'number' &&
        Number.isFinite(event.durationMinutes) &&
        event.durationMinutes > 0
      ? Math.floor(event.durationMinutes * 60)
      : 0;

  const nextTitleUnlockDates: Record<string, string> = {
    ...(state.titleUnlockDates || {}),
  };
  if (lateNightIncrement > 0 && !nextTitleUnlockDates.midnight_grinder) {
    nextTitleUnlockDates.midnight_grinder = nowIso;
  }
  if (nextPomodoros >= 10 && !nextTitleUnlockDates.monarch_of_focus) {
    nextTitleUnlockDates.monarch_of_focus = nowIso;
  }

  state = {
    ...state,
    totalPomodoros: nextPomodoros,
    verifiedFocusSeconds:
      (typeof state.verifiedFocusSeconds === 'number' ? state.verifiedFocusSeconds : 0) +
      sessionSeconds,
    totalCompletedQuests:
      (typeof state.totalCompletedQuests === 'number' ? state.totalCompletedQuests : 0) +
      (dailyPomodoroBonusAwarded ? 1 : 0),
    lateNightSessionCount: (state.lateNightSessionCount || 0) + lateNightIncrement,
    processedEventIds,
    coins: state.coins + 25,
    doubleXpNextSession: false,
    loot,
    dungeons,
    weekendBoss,
    dailyQuests,
    titleUnlockDates: nextTitleUnlockDates,
    updatedAt: nowIso,
  };

  state = applyXpAndLevelUp(state, xpGain + (dailyPomodoroBonusAwarded ? 100 : 0));

  const lines = [
    `Dungeon "${dungeonClearedTitle || event.label || 'Focus Dungeon'}" progress recorded!`,
    `EXP +${xpGain} | Coins +25`,
    `Item acquired: "${LOOT_CATALOG[droppedId].name}"`,
  ];
  if (dailyPomodoroBonusAwarded) {
    lines.push('Daily Directive (4/4 Pomodoros) claimed: +100 Bonus XP!');
  }

  const notifications = pushNotification(state, {
    kind: 'dungeon_clear',
    title: dungeonClearedTitle ? '[System] Dungeon Cleared!' : '[System] Focus Session Cleared!',
    lines,
  });
  state = { ...state, notifications };
  saveHunterState(state);
  return {
    awarded: true,
    duplicate: false,
    state,
    latestNotification: notifications[0],
    dailyPomodoroBonusAwarded,
  };
}

/**
 * Legacy helper retained for unit-test compatibility.
 * Production UI must NOT call this directly; use recordVerifiedFocusCompletion from authoritative timer persistence.
 */
export function recordHunterPomodoroComplete(
  uid: string | null | undefined,
  label = 'Focus Dungeon',
  todayStr = getTodayYmd()
): { state: HunterSystemState; latestNotification: SystemNotificationEntry } {
  const syntheticId = `legacy_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const startedAt = `${todayStr}T12:00:00+05:30`;
  const res = recordVerifiedFocusCompletion({
    uid,
    sessionId: syntheticId,
    mode: 'work',
    status: 'completed',
    endReason: 'completed',
    source: 'live_timer',
    startedAt,
    endedAt: startedAt,
    durationMinutes: 25,
    label,
    timezone: DEFAULT_TIMEZONE,
  });
  return {
    state: res.state,
    latestNotification:
      res.latestNotification ||
      res.state.notifications[0] || {
        id: `sys_${Date.now()}`,
        kind: 'dungeon_clear',
        title: '[System] Focus Session Cleared!',
        lines: [`Dungeon "${label}" progress recorded!`],
        timestamp: new Date().toISOString(),
      },
  };
}

/**
 * Synchronizes current-day verified Task & Expense evidence and awards each Daily Quest reward
 * strictly once per local day.
 */
export function syncAndClaimDailyQuests(
  uid: string | null | undefined,
  evidence: DailyQuestEvidence,
  todayStr = getTodayYmd()
): DailyQuestSyncResult {
  let state = loadHunterState(uid, todayStr);
  const expCount = Math.max(0, Math.floor(evidence.verifiedTodayExpenseCount || 0));
  const taskCount = Math.max(0, Math.floor(evidence.verifiedTodayCompletedTaskCount || 0));

  const claimed: DailyQuestClaimState = { ...state.dailyQuests.claimed };
  const claimedRewards: Array<'pomodoro' | 'expense' | 'task'> = [];
  let changed =
    state.dailyQuests.expensesLogged !== expCount ||
    state.dailyQuests.tasksCompleted !== taskCount;

  let nextCoins = state.coins;
  let nextLoot = { ...state.loot };
  let bonusXp = 0;
  const rewardLines: string[] = [];

  if (state.dailyQuests.pomodorosDone >= 4 && !claimed.pomodoro) {
    claimed.pomodoro = true;
    const useUnifiedV2 =
      typeof process === 'undefined' || process.env?.UNIFIED_XP_ECONOMY_V2 !== 'false';
    const dailyBonus = useUnifiedV2 ? 25 : 100;
    bonusXp += dailyBonus;
    claimedRewards.push('pomodoro');
    rewardLines.push(`4/4 Verified Pomodoros → +${dailyBonus} XP`);
    changed = true;
  }

  if (expCount >= 1 && !claimed.expense) {
    claimed.expense = true;
    nextCoins += 30;
    claimedRewards.push('expense');
    rewardLines.push('Daily Expense Logged → +30 Coins');
    changed = true;
  }

  if (taskCount >= 1 && !claimed.task) {
    claimed.task = true;
    nextLoot = {
      ...nextLoot,
      shadow_stone: (nextLoot.shadow_stone || 0) + 1,
    };
    claimedRewards.push('task');
    rewardLines.push('Daily Task Completed → +1 Shadow Stone');
    changed = true;
  }

  if (!changed) {
    return { state, claimedRewards };
  }

  state = {
    ...state,
    coins: nextCoins,
    loot: nextLoot,
    totalCompletedQuests:
      (typeof state.totalCompletedQuests === 'number' ? state.totalCompletedQuests : 0) +
      claimedRewards.length,
    dailyQuests: {
      ...state.dailyQuests,
      expensesLogged: expCount,
      tasksCompleted: taskCount,
      claimed,
    },
    updatedAt: new Date().toISOString(),
  };

  if (bonusXp > 0) {
    state = applyXpAndLevelUp(state, bonusXp);
  }

  if (rewardLines.length > 0) {
    const notifications = pushNotification(state, {
      kind: 'quest_complete',
      title: '[System] Daily Directive Claimed!',
      lines: rewardLines,
    });
    state = { ...state, notifications };
  }

  saveHunterState(state);
  return { state, claimedRewards };
}

export function allocateHunterStat(
  uid: string | null | undefined,
  stat: HunterStatKey
): HunterSystemState {
  const state = loadHunterState(uid);
  if (state.unspentStatPoints <= 0) return state;
  const next: HunterSystemState = {
    ...state,
    unspentStatPoints: state.unspentStatPoints - 1,
    stats: { ...state.stats, [stat]: state.stats[stat] + 1 },
    updatedAt: new Date().toISOString(),
  };
  saveHunterState(next);
  return next;
}

export function canCreateSRankGate(state: HunterSystemState): {
  allowed: boolean;
  viaRank: boolean;
  viaKey: boolean;
  reason?: string;
} {
  if (state.totalPomodoros >= S_RANK_MIN_POMODOROS) {
    return { allowed: true, viaRank: true, viaKey: false };
  }
  if ((state.loot.hidden_dungeon_key || 0) >= 1) {
    return { allowed: true, viaRank: false, viaKey: true };
  }
  return {
    allowed: false,
    viaRank: false,
    viaKey: false,
    reason: `S-Rank gates require Rank A (${S_RANK_MIN_POMODOROS} verified Pomodoros) or 1 Hidden Dungeon Key.`,
  };
}

export function createHunterDungeon(
  uid: string | null | undefined,
  title: string,
  grade: GateGrade
): CreateDungeonResult {
  const state = loadHunterState(uid);
  const activeCount = state.dungeons.filter((d) => d.status === 'active').length;
  if (activeCount >= 10) {
    return {
      ok: false,
      reason: 'Active Gate limit reached (10). Complete or claim an active Gate before opening a new one.',
      consumedKey: false,
      state,
    };
  }
  let consumedKey = false;
  let nextLoot = state.loot;

  if (grade === 's_rank') {
    const check = canCreateSRankGate(state);
    if (!check.allowed) {
      return { ok: false, reason: check.reason, consumedKey: false, state };
    }
    if (check.viaKey && !check.viaRank) {
      consumedKey = true;
      nextLoot = {
        ...state.loot,
        hidden_dungeon_key: Math.max(0, (state.loot.hidden_dungeon_key || 0) - 1),
      };
    }
  }

  const targetPomodoros = grade === 's_rank' ? 12 : grade === 'hard' ? 8 : 4;
  const dungeon: HunterDungeon = {
    id: `dg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: title.trim() || 'Unnamed Gate',
    grade,
    targetPomodoros,
    completedPomodoros: 0,
    status: 'active',
    createdAt: new Date().toISOString(),
  };
  const lines = [
    `Dungeon: "${dungeon.title}"`,
    `Target: ${targetPomodoros} Pomodoro sessions`,
  ];
  if (consumedKey) {
    lines.push('Consumed 1 Hidden Dungeon Key');
  }
  const notifications = pushNotification(state, {
    kind: 'dungeon_enter',
    title: `[System] Entered ${grade.toUpperCase()} Gate`,
    lines,
  });
  const next: HunterSystemState = {
    ...state,
    loot: nextLoot,
    dungeons: [dungeon, ...state.dungeons],
    notifications,
    updatedAt: new Date().toISOString(),
  };
  saveHunterState(next);
  return { ok: true, consumedKey, state: next };
}

export function summonShadowSoldier(
  uid: string | null | undefined,
  name: string,
  origin: string,
  bonusStat: HunterStatKey = 'STR'
): { ok: boolean; state: HunterSystemState; reason?: string } {
  const state = loadHunterState(uid);
  if ((state.loot.shadow_stone || 0) < 1) {
    return { ok: false, state, reason: 'Requires 1 Shadow Stone to summon a Shadow Soldier.' };
  }
  const count = state.soldiers.length;
  const rank: ShadowSoldier['rank'] =
    count >= 10 ? 'Marshal' : count >= 5 ? 'General' : count >= 2 ? 'Commander' : 'Knight';
  const soldier: ShadowSoldier = {
    id: `sh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: name.trim() || 'Shadow Knight',
    rank,
    origin: origin.trim() || 'Cleared Dungeon',
    bonusStat,
    bonusAmount: 1,
    state: 'active',
    summonedAt: new Date().toISOString(),
  };
  const next: HunterSystemState = {
    ...state,
    loot: { ...state.loot, shadow_stone: state.loot.shadow_stone - 1 },
    soldiers: [soldier, ...state.soldiers],
    stats: { ...state.stats, [bonusStat]: state.stats[bonusStat] + 1 },
    updatedAt: new Date().toISOString(),
  };
  saveHunterState(next);
  return { ok: true, state: next };
}

export function useHunterLootItem(
  uid: string | null | undefined,
  itemId: LootItemId
): { ok: boolean; state: HunterSystemState; message: string } {
  let state = loadHunterState(uid);
  if ((state.loot[itemId] || 0) < 1) {
    return { ok: false, state, message: `No ${LOOT_CATALOG[itemId].name} available.` };
  }
  if (itemId === 'shadow_stone') {
    return {
      ok: false,
      state,
      message: 'Use Shadow Stones in the Shadow Legion tab to summon soldiers.',
    };
  }
  if (itemId === 'hidden_dungeon_key') {
    const loot = { ...state.loot, hidden_dungeon_key: state.loot.hidden_dungeon_key - 1 };
    const dungeon: HunterDungeon = {
      id: `dg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: 'Red Gate: Secret Monarch Trial',
      grade: 's_rank',
      targetPomodoros: 12,
      completedPomodoros: 0,
      status: 'active',
      createdAt: new Date().toISOString(),
    };
    const notifications = pushNotification(state, {
      kind: 'dungeon_enter',
      title: '[System] Entered S_RANK Gate',
      lines: [
        `Dungeon: "${dungeon.title}"`,
        'Target: 12 Pomodoro sessions',
        'Consumed 1 Hidden Dungeon Key',
      ],
    });
    const next: HunterSystemState = {
      ...state,
      loot,
      dungeons: [dungeon, ...state.dungeons],
      notifications,
      updatedAt: new Date().toISOString(),
    };
    saveHunterState(next);
    return { ok: true, state: next, message: 'Hidden S-Rank Red Gate unlocked!' };
  }

  const loot = { ...state.loot, [itemId]: state.loot[itemId] - 1 };
  let message = `Used ${LOOT_CATALOG[itemId].name}.`;

  if (itemId === 'mana_crystal') {
    state = { ...state, loot, doubleXpNextSession: true };
    message = 'Mana Crystal active: 2x EXP on your next Pomodoro session!';
  } else if (itemId === 'stat_tome') {
    state = { ...state, loot, unspentStatPoints: state.unspentStatPoints + 1 };
    message = 'Stat Tome consumed: +1 unspent Stat Point!';
  } else if (itemId === 'monarchs_dagger') {
    const until = new Date(Date.now() + 86_400_000).toISOString();
    state = { ...state, loot, daggerBonusUntil: until };
    message = "Monarch's Dagger equipped: +50% task EXP for 24 hours!";
  } else {
    state = { ...state, loot };
    message = 'Recovery Potion consumed: enjoy +5m on your next break!';
  }
  state = { ...state, updatedAt: new Date().toISOString() };
  saveHunterState(state);
  return { ok: true, state, message };
}

export function markDailyStretchQuest(
  uid: string | null | undefined,
  todayStr = getTodayYmd()
): HunterSystemState {
  const state = loadHunterState(uid, todayStr);
  if (state.dailyQuests.breakStretched || state.dailyQuests.claimed.stretch) return state;
  const next: HunterSystemState = {
    ...state,
    stats: { ...state.stats, VIT: state.stats.VIT + 1 },
    totalCompletedQuests:
      (typeof state.totalCompletedQuests === 'number' ? state.totalCompletedQuests : 0) + 1,
    dailyQuests: {
      ...state.dailyQuests,
      breakStretched: true,
      claimed: {
        ...state.dailyQuests.claimed,
        stretch: true,
      },
    },
    updatedAt: new Date().toISOString(),
  };
  saveHunterState(next);
  return next;
}

export function getRecoveryZoneElapsedSeconds(
  pz: PenaltyZoneState,
  nowMs = Date.now()
): { elapsedSeconds: number; clockInvalid: boolean } {
  const base = Math.max(0, Math.floor(pz.accumulatedSeconds || 0));
  if (pz.status === 'active' && pz.startedAtMs != null) {
    if (nowMs < pz.startedAtMs) {
      return { elapsedSeconds: base, clockInvalid: true };
    }
    return {
      elapsedSeconds: base + Math.floor((nowMs - pz.startedAtMs) / 1000),
      clockInvalid: false,
    };
  }
  if (pz.status === 'paused') {
    return { elapsedSeconds: base, clockInvalid: false };
  }
  if (pz.status === 'completed') {
    return { elapsedSeconds: Math.max(base, pz.targetSeconds || RECOVERY_ZONE_TARGET_SECONDS), clockInvalid: false };
  }
  return { elapsedSeconds: 0, clockInvalid: false };
}

export function startRecoveryZone(
  uid: string | null | undefined,
  reason = 'Optional 15-minute Recovery Sprint to rebuild momentum and earn +50 XP.',
  todayStr = getTodayYmd(),
  nowMs = Date.now()
): HunterSystemState {
  const state = loadHunterState(uid, todayStr);
  const instanceId = `rz_${nowMs}_${Math.random().toString(36).slice(2, 6)}`;
  const next: HunterSystemState = {
    ...state,
    penaltyZone: {
      ...state.penaltyZone,
      active: true,
      reason,
      targetMinutes: 15,
      targetSeconds: RECOVERY_ZONE_TARGET_SECONDS,
      completed: false,
      triggeredDateStr: todayStr,
      status: 'active',
      instanceId,
      startedAtMs: nowMs,
      accumulatedSeconds: 0,
    },
    updatedAt: new Date().toISOString(),
  };
  saveHunterState(next);
  return next;
}

export function triggerPenaltyZone(
  uid: string | null | undefined,
  reason = 'Optional 15-minute Recovery Sprint to rebuild momentum and earn +50 XP.',
  todayStr = getTodayYmd(),
  nowMs = Date.now()
): HunterSystemState {
  return startRecoveryZone(uid, reason, todayStr, nowMs);
}

export function pauseRecoveryZone(
  uid: string | null | undefined,
  nowMs = Date.now()
): HunterSystemState {
  const state = loadHunterState(uid);
  if (state.penaltyZone.status !== 'active' || state.penaltyZone.startedAtMs == null) {
    return state;
  }
  const { elapsedSeconds } = getRecoveryZoneElapsedSeconds(state.penaltyZone, nowMs);
  const next: HunterSystemState = {
    ...state,
    penaltyZone: {
      ...state.penaltyZone,
      active: true,
      status: 'paused',
      startedAtMs: null,
      accumulatedSeconds: elapsedSeconds,
    },
    updatedAt: new Date().toISOString(),
  };
  saveHunterState(next);
  return next;
}

export function resumeRecoveryZone(
  uid: string | null | undefined,
  nowMs = Date.now()
): HunterSystemState {
  const state = loadHunterState(uid);
  if (state.penaltyZone.status !== 'paused') {
    return state;
  }
  const next: HunterSystemState = {
    ...state,
    penaltyZone: {
      ...state.penaltyZone,
      active: true,
      status: 'active',
      startedAtMs: nowMs,
    },
    updatedAt: new Date().toISOString(),
  };
  saveHunterState(next);
  return next;
}

export function abandonRecoveryZone(uid: string | null | undefined): HunterSystemState {
  const state = loadHunterState(uid);
  const next: HunterSystemState = {
    ...state,
    penaltyZone: {
      ...state.penaltyZone,
      active: false,
      completed: false,
      status: 'abandoned',
      startedAtMs: null,
      accumulatedSeconds: 0,
      instanceId: null,
    },
    updatedAt: new Date().toISOString(),
  };
  saveHunterState(next);
  return next;
}

export function completePenaltyZone(
  uid: string | null | undefined,
  nowMs = Date.now()
): RecoveryZoneCompleteResult {
  let state = loadHunterState(uid);
  const pz = state.penaltyZone;
  const targetSecs = pz.targetSeconds || RECOVERY_ZONE_TARGET_SECONDS;

  if (!pz.active || (pz.status !== 'active' && pz.status !== 'paused')) {
    return {
      ok: false,
      reason: 'No active Recovery Zone sprint to complete.',
      elapsedSeconds: 0,
      remainingSeconds: targetSecs,
      state,
    };
  }

  if (pz.instanceId && pz.completedInstanceIds.includes(pz.instanceId)) {
    return {
      ok: false,
      reason: 'Recovery Zone reward already claimed for this sprint.',
      elapsedSeconds: targetSecs,
      remainingSeconds: 0,
      state,
    };
  }

  const { elapsedSeconds, clockInvalid } = getRecoveryZoneElapsedSeconds(pz, nowMs);
  if (clockInvalid) {
    return {
      ok: false,
      reason: 'System clock moved backward; recovery elapsed time cannot be verified.',
      elapsedSeconds,
      remainingSeconds: Math.max(0, targetSecs - elapsedSeconds),
      state,
    };
  }

  if (elapsedSeconds < targetSecs) {
    const remainingSeconds = targetSecs - elapsedSeconds;
    return {
      ok: false,
      reason: `Complete the full 15-minute sprint (${remainingSeconds}s remaining).`,
      elapsedSeconds,
      remainingSeconds,
      state,
    };
  }

  const completedInstanceIds = pz.instanceId
    ? [pz.instanceId, ...pz.completedInstanceIds].slice(0, 100)
    : pz.completedInstanceIds;

  state = {
    ...state,
    penaltyZone: {
      ...pz,
      active: false,
      completed: true,
      status: 'completed',
      startedAtMs: null,
      accumulatedSeconds: elapsedSeconds,
      completedInstanceIds,
    },
    updatedAt: new Date().toISOString(),
  };
  state = applyXpAndLevelUp(state, 50);
  const notifications = pushNotification(state, {
    kind: 'quest_complete',
    title: '[System] Recovery Sprint Complete!',
    lines: ['Verified 15-minute Recovery Zone cleared', 'EXP +50 awarded'],
  });
  state = { ...state, notifications };
  saveHunterState(state);
  return {
    ok: true,
    elapsedSeconds,
    remainingSeconds: 0,
    state,
  };
}

export function buyHunterShopItem(
  uid: string | null | undefined,
  itemId: ShopItemId
): { ok: boolean; state: HunterSystemState; message: string } {
  const state = loadHunterState(uid);
  const item = SHOP_CATALOG[itemId];
  if (state.coins < item.priceCoins) {
    return {
      ok: false,
      state,
      message: `Need ${item.priceCoins} Coins (you have ${state.coins}).`,
    };
  }
  const nextLoot =
    itemId === 'shadow_stone'
      ? { ...state.loot, shadow_stone: (state.loot.shadow_stone || 0) + 1 }
      : state.loot;
  const next: HunterSystemState = {
    ...state,
    coins: state.coins - item.priceCoins,
    loot: nextLoot,
    doubleXpNextSession: itemId === 'revision_elixir_2x' ? true : state.doubleXpNextSession,
    shopInventory: {
      ...state.shopInventory,
      [itemId]: (state.shopInventory[itemId] || 0) + 1,
    },
    updatedAt: new Date().toISOString(),
  };
  saveHunterState(next);
  return { ok: true, state: next, message: `Purchased ${item.name}!` };
}

export function getTitleEligibility(
  state: HunterSystemState,
  evidence: TitleEligibilityEvidence = {}
): TitleEligibilityItem[] {
  const lateNightTotal =
    (state.lateNightSessionCount || 0) + Math.max(0, evidence.lateNightSessionsCount || 0);
  const mistakesTotal = Math.max(0, evidence.resolvedMistakesCount || 0);

  return HUNTER_TITLES.map((t) => {
    const legacyUnlocked = state.unlockedTitles.includes(t.label);
    let eligible = false;
    let reason: string | undefined;

    switch (t.id) {
      case 'awakened_apprentice':
        eligible = true;
        break;
      case 'midnight_grinder':
        eligible = lateNightTotal >= 1;
        if (!eligible) {
          reason = 'Complete 1+ verified focus session between 22:00 and 04:59.';
        }
        break;
      case 'bug_exorcist':
        eligible = mistakesTotal >= 1;
        if (!eligible) {
          reason = 'Resolve at least 1 study mistake to unlock Bug Exorcist.';
        }
        break;
      case 'monarch_of_focus':
        eligible = state.totalPomodoros >= 10;
        if (!eligible) {
          reason = `Complete ${Math.max(0, 10 - state.totalPomodoros)} more verified Pomodoro sessions (${state.totalPomodoros}/10).`;
        }
        break;
      case 'squad_vanguard':
        eligible = state.squadBoss.damageDealt >= 1;
        if (!eligible) {
          reason = 'Log at least 1 practice hit in Personal Raid to unlock Squad Vanguard.';
        }
        break;
    }

    const unlocked = eligible || legacyUnlocked;
    return {
      id: t.id,
      label: t.label,
      requirement: t.requirement,
      rarity: t.rarity,
      eligible,
      unlocked,
      equipped: state.equippedTitle === t.label,
      unlockedAt: state.titleUnlockDates?.[t.id],
      reason: unlocked ? undefined : reason,
    };
  });
}

export function unlockAndEquipTitle(
  uid: string | null | undefined,
  titleIdOrLabel: string,
  evidence: TitleEligibilityEvidence = {}
): HunterTitleEquipResult {
  const state = loadHunterState(uid);
  const eligibility = getTitleEligibility(state, evidence);
  const match = eligibility.find(
    (item) => item.id === titleIdOrLabel || item.label === titleIdOrLabel
  );
  if (!match) {
    return { ok: false, reason: `Unknown title: "${titleIdOrLabel}".`, state };
  }
  if (!match.unlocked) {
    return {
      ok: false,
      reason: match.reason || match.requirement,
      state,
    };
  }
  const unlocked = state.unlockedTitles.includes(match.label)
    ? state.unlockedTitles
    : [...state.unlockedTitles, match.label];
  const nextUnlockDates = { ...(state.titleUnlockDates || {}) };
  if (!nextUnlockDates[match.id]) {
    nextUnlockDates[match.id] = new Date().toISOString();
  }
  const next: HunterSystemState = {
    ...state,
    unlockedTitles: unlocked,
    titleUnlockDates: nextUnlockDates,
    equippedTitle: match.label,
    updatedAt: new Date().toISOString(),
  };
  saveHunterState(next);
  return { ok: true, state: next };
}

export function recordSquadBossHit(
  uid: string | null | undefined,
  memberName = 'You',
  damage = 1
): HunterSystemState {
  const state = loadHunterState(uid);
  const nextDamage = Math.min(
    state.squadBoss.totalHpPomodoros,
    state.squadBoss.damageDealt + Math.max(1, damage)
  );
  const unlockedTitles = state.unlockedTitles.includes('Squad Vanguard')
    ? state.unlockedTitles
    : [...state.unlockedTitles, 'Squad Vanguard'];
  const next: HunterSystemState = {
    ...state,
    unlockedTitles,
    squadBoss: {
      ...state.squadBoss,
      damageDealt: nextDamage,
      hitLog: [
        { memberName: memberName.trim() || 'You', damage, timestamp: new Date().toISOString() },
        ...state.squadBoss.hitLog,
      ].slice(0, 20),
    },
    updatedAt: new Date().toISOString(),
  };
  saveHunterState(next);
  return next;
}

export function getWeeklyReplayWindow(
  referenceDate: Date | string = new Date(),
  timezone: string = DEFAULT_TIMEZONE
): {
  rangeStart: string;
  rangeEnd: string;
  nextMonday: string;
  timezone: string;
  weekLabel: string;
} {
  const safeTz = timezone || DEFAULT_TIMEZONE;
  const rangeStart = getStartOfWeek(referenceDate, safeTz);
  const rangeEnd = addDays(rangeStart, 6);
  const nextMonday = addDays(rangeStart, 7);
  return {
    rangeStart,
    rangeEnd,
    nextMonday,
    timezone: safeTz,
    weekLabel: `${rangeStart} to ${rangeEnd}`,
  };
}

function extractDateYmdInTimezone(
  raw: string | null | undefined,
  timezone: string
): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return parseDateString(trimmed) ? trimmed : null;
  }
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return null;
  return formatDateInTimezone(d, timezone);
}

export function buildExecutiveReplaySummary(params: {
  uid: string | null | undefined;
  focusSessions: Array<{
    startedAt?: string | null;
    durationMinutes?: number | null;
    subjectCode?: string | null;
    mode?: string | null;
    status?: string | null;
    completed?: boolean | null;
    deletedAt?: string | null;
  }>;
  incomes: Array<{
    amountPaise?: number | null;
    date?: string | null;
    receivedAt?: string | null;
    createdAt?: string | null;
    deletedAt?: string | null;
  }>;
  expenses: Array<{
    amountPaise?: number | null;
    date?: string | null;
    createdAt?: string | null;
    deletedAt?: string | null;
  }>;
  mistakes?: Array<{
    resolved?: boolean | null;
    resolvedAt?: string | null;
    updatedAt?: string | null;
    date?: string | null;
    deletedAt?: string | null;
  }>;
  mistakesResolvedCount?: number;
  timezone?: string;
  referenceDate?: Date | string;
  weekLabel?: string;
}): ExecutiveReplaySummary {
  const timezone = params.timezone || DEFAULT_TIMEZONE;
  const windowInfo = getWeeklyReplayWindow(params.referenceDate ?? new Date(), timezone);
  const { rangeStart, rangeEnd } = windowInfo;

  const hunter = loadHunterState(params.uid);
  const rank = resolveHunterRank(hunter.totalPomodoros).current;

  const hourBuckets = new Array<number>(24).fill(0);
  const subjectMinutes: Record<string, number> = {};
  let totalFocusMinutes = 0;
  let completedSessionCount = 0;

  for (const s of params.focusSessions) {
    if (!s || s.deletedAt) continue;
    if (s.mode && s.mode !== 'work') continue;
    if (s.completed === false || (s.status && s.status !== 'completed')) continue;

    const ymd = extractDateYmdInTimezone(s.startedAt, timezone);
    if (!ymd || ymd < rangeStart || ymd > rangeEnd) continue;

    const mins = typeof s.durationMinutes === 'number' && s.durationMinutes > 0 ? s.durationMinutes : 0;
    totalFocusMinutes += mins;
    completedSessionCount += 1;

    if (s.startedAt) {
      const startDate = new Date(s.startedAt);
      if (!Number.isNaN(startDate.getTime())) {
        const h = getZonedDateParts(startDate, timezone).hour;
        if (h >= 0 && h < 24) hourBuckets[h] += mins;
      }
    }
    if (s.subjectCode) {
      subjectMinutes[s.subjectCode] = (subjectMinutes[s.subjectCode] || 0) + mins;
    }
  }

  let peakHour = 0;
  for (let h = 1; h < 24; h++) {
    if (hourBuckets[h] > hourBuckets[peakHour]) peakHour = h;
  }
  const peakFocusHour =
    totalFocusMinutes > 0
      ? `${String(peakHour).padStart(2, '0')}:00 – ${String((peakHour + 1) % 24).padStart(2, '0')}:00`
      : 'No completed focus sessions this week';

  const topEntry = Object.entries(subjectMinutes).sort((a, b) => b[1] - a[1])[0];
  const topSubjectOrTask =
    totalFocusMinutes <= 0
      ? 'No completed focus sessions this week'
      : topEntry
      ? `${topEntry[0]} (${topEntry[1]}m)`
      : 'Unlabeled Focus Sessions';

  let incomeTotalPaise = 0;
  for (const inc of params.incomes) {
    if (!inc || inc.deletedAt) continue;
    const ymd = extractDateYmdInTimezone(inc.date ?? inc.receivedAt ?? inc.createdAt, timezone);
    if (!ymd || ymd < rangeStart || ymd > rangeEnd) continue;
    incomeTotalPaise += typeof inc.amountPaise === 'number' ? inc.amountPaise : 0;
  }

  let expenseTotalPaise = 0;
  for (const exp of params.expenses) {
    if (!exp || exp.deletedAt) continue;
    const ymd = extractDateYmdInTimezone(exp.date ?? exp.createdAt, timezone);
    if (!ymd || ymd < rangeStart || ymd > rangeEnd) continue;
    expenseTotalPaise += typeof exp.amountPaise === 'number' ? exp.amountPaise : 0;
  }

  const netCashflowPaise = incomeTotalPaise - expenseTotalPaise;

  let mistakesResolvedCount = 0;
  if (Array.isArray(params.mistakes)) {
    for (const m of params.mistakes) {
      if (!m || m.deletedAt || !m.resolved) continue;
      const ymd = extractDateYmdInTimezone(m.resolvedAt ?? m.updatedAt ?? m.date, timezone);
      if (!ymd || ymd < rangeStart || ymd > rangeEnd) continue;
      mistakesResolvedCount += 1;
    }
  } else {
    mistakesResolvedCount = Math.max(0, params.mistakesResolvedCount || 0);
  }

  return {
    weekLabel: params.weekLabel || windowInfo.weekLabel,
    rangeStart,
    rangeEnd,
    timezone,
    peakFocusHour,
    topSubjectOrTask,
    totalFocusMinutes,
    completedSessionCount,
    netCashflowPaise,
    moneySavedPaise: netCashflowPaise,
    incomeTotalPaise,
    expenseTotalPaise,
    mistakesResolvedCount,
    hunterRankLabel: `${rank.rank}-Rank (${rank.title})`,
    hunterLevel: hunter.level,
  };
}

function defaultAcademicBlock(todayStr: string): HunterAcademicProgression {
  return {
    academicXp: 0,
    academicLevel: 1,
    completedTopicsCount: 0,
    completedRevisionsCount: 0,
    completedGoalsCount: 0,
    studySessionsCount: 0,
    completedTopicQuestsToday: 0,
    completedTopicQuestsDateStr: todayStr,
    unlockedMilestones: [],
    processedAcademicEventIds: [],
  };
}

export interface HunterEventProcessingOptions {
  /**
   * When false, records verified academic statistics & milestones ONLY
   * without awarding optional Hunter Academic XP or advancing academic level.
   * Defaults to true to preserve existing Game Mode / trackXpWhileOff behavior.
   */
  awardAcademicXp?: boolean;
  /**
   * When true, suppresses Hunter notification pushes (used for silent academic tracking).
   */
  suppressNotification?: boolean;
}

/**
 * Consumes a validated shared progression event into Hunter System's Academic Progression
 * or Verified Focus/Task paths with independent idempotency and strict UID isolation.
 */
export function recordVerifiedHunterProgressionEvent(
  rawEvent: VerifiedProgressionEvent,
  options?: HunterEventProcessingOptions
): ConsumerDispatchResult<HunterSystemState> {
  const awardAcademicXp = options?.awardAcademicXp !== false;
  const suppressNotification = options?.suppressNotification === true;
  const checked = validateProgressionEvent(rawEvent);
  if (!checked.valid) {
    return {
      ok: false,
      awarded: false,
      duplicate: false,
      reason: 'invalid_event',
      error: checked.error,
    };
  }
  const event = checked.event;
  const tz = typeof event.evidence.timezone === 'string' ? event.evidence.timezone : DEFAULT_TIMEZONE;
  const todayStr = formatDateInTimezone(new Date(event.occurredAt), tz);
  let state = loadHunterState(event.ownerUid, todayStr);

  // Enforce strict UID isolation (never allow User A's event to mutate User B's state)
  if (state.uid !== event.ownerUid.trim()) {
    return {
      ok: false,
      awarded: false,
      duplicate: false,
      reason: 'uid_mismatch',
      error: 'Event ownerUid does not match Hunter profile UID.',
    };
  }

  // Reopening a completed topic never grants negative or duplicate XP
  if (event.eventType === 'STUDY_TOPIC_REOPENED') {
    return {
      ok: true,
      awarded: false,
      duplicate: false,
      reason: 'topic_reopened_no_reward',
      data: state,
    };
  }

  // Verified focus sessions delegate to the canonical anti-exploit focus verifier
  if (event.eventType === 'FOCUS_SESSION_COMPLETED') {
    const focusRes = recordVerifiedFocusCompletion({
      uid: event.ownerUid,
      sessionId: event.sourceRecordId,
      mode: String(event.evidence.mode || 'work'),
      status: String(event.evidence.status || 'completed'),
      endReason: String(event.evidence.endReason || 'completed'),
      source: String(event.evidence.source || 'live_timer'),
      startedAt: String(event.evidence.startedAt || event.occurredAt),
      endedAt: event.occurredAt,
      durationMinutes: Number(event.evidence.durationMinutes || 0),
      actualDurationSeconds: Number(event.evidence.actualDurationSeconds || 0),
      label: typeof event.evidence.title === 'string' ? event.evidence.title : 'Focus Dungeon',
      timezone: tz,
    });
    return {
      ok: true,
      awarded: focusRes.awarded,
      duplicate: focusRes.duplicate,
      reason: focusRes.reason,
      data: focusRes.state,
    };
  }

  const academic: HunterAcademicProgression = {
    ...defaultAcademicBlock(todayStr),
    ...(state.academic || {}),
  };

  if (academic.processedAcademicEventIds.includes(event.eventId)) {
    return {
      ok: true,
      awarded: false,
      duplicate: true,
      reason: 'already_processed_by_hunter',
      data: state,
    };
  }

  let xpDelta = 0;
  let topicsDelta = 0;
  let revisionsDelta = 0;
  let goalsDelta = 0;
  let studySessionsDelta = 0;
  let topicQuestDelta = 0;
  let milestoneToAdd: HunterAcademicMilestone | null = null;
  let notificationTitle = '';
  let notificationLine = '';

  let topicIdToAdd: string | null = null;
  switch (event.eventType) {
    case 'STUDY_TOPIC_COMPLETED': {
      const lifetimeDone = new Set<string>([
        ...(academic.completedTopicIds || []),
        ...(academic.importCheckpoint?.importedTopicIds || []),
      ]);
      if (lifetimeDone.has(event.sourceRecordId)) {
        return {
          ok: true,
          awarded: false,
          duplicate: true,
          reason: 'already_completed_topic_lifetime',
          data: state,
        };
      }
      topicIdToAdd = event.sourceRecordId;
      xpDelta = HUNTER_ACADEMIC_REWARDS.topicCompleted;
      topicsDelta = 1;
      topicQuestDelta = 1;
      const nextTotal = academic.completedTopicsCount + 1;
      const title = typeof event.evidence.title === 'string' ? event.evidence.title : 'Study Topic';
      if ([1, 5, 10, 25, 50, 100].includes(nextTotal)) {
        milestoneToAdd = {
          id: `acad_topics_${nextTotal}`,
          title: `Mastered ${nextTotal} Study Topic${nextTotal > 1 ? 's' : ''}`,
          source: 'study_os',
          sourceId: event.sourceRecordId,
          evidenceEventId: event.eventId,
          unlockedAt: event.occurredAt,
        };
      }
      notificationTitle = '[Academic] Topic Mastered';
      notificationLine = `"${title}" → +${xpDelta} Academic XP`;
      break;
    }
    case 'STUDY_REVISION_COMPLETED': {
      const rep = Number(event.evidence.repetition ?? 0);
      const status = String(event.evidence.status || '');
      if (rep <= 0 && status !== 'mastered') {
        return {
          ok: false,
          awarded: false,
          duplicate: false,
          reason: 'missing_revision_evidence',
          error: 'Revision completion requires positive repetition or mastered status.',
        };
      }
      xpDelta = HUNTER_ACADEMIC_REWARDS.revisionCompleted;
      revisionsDelta = 1;
      const nextRevs = academic.completedRevisionsCount + 1;
      if ([1, 5, 20, 50].includes(nextRevs)) {
        milestoneToAdd = {
          id: `acad_revisions_${nextRevs}`,
          title: `Completed ${nextRevs} Spaced Revision${nextRevs > 1 ? 's' : ''}`,
          source: 'study_os',
          sourceId: event.sourceRecordId,
          evidenceEventId: event.eventId,
          unlockedAt: event.occurredAt,
        };
      }
      notificationTitle = '[Academic] Revision Verified';
      notificationLine = `+${xpDelta} Academic XP (Revision #${nextRevs})`;
      break;
    }
    case 'STUDY_GOAL_COMPLETED': {
      xpDelta = HUNTER_ACADEMIC_REWARDS.goalCompleted;
      goalsDelta = 1;
      const goalTitle = typeof event.evidence.title === 'string' ? event.evidence.title : 'Study Goal';
      milestoneToAdd = {
        id: `acad_goal_${event.sourceRecordId}`,
        title: `Goal Achieved: ${goalTitle}`,
        source: 'study_os',
        sourceId: event.sourceRecordId,
        evidenceEventId: event.eventId,
        unlockedAt: event.occurredAt,
      };
      notificationTitle = '[Academic] Study Goal Achieved';
      notificationLine = `"${goalTitle}" → +${xpDelta} Academic XP`;
      break;
    }
    case 'STUDY_SESSION_COMPLETED': {
      const hasStudyContext = Boolean(
        (typeof event.evidence.subjectCode === 'string' && event.evidence.subjectCode.trim()) ||
        (typeof event.evidence.topicId === 'string' && event.evidence.topicId.trim()) ||
        (typeof event.evidence.studyActivityType === 'string' && event.evidence.studyActivityType.trim())
      );
      if (!hasStudyContext || Number(event.evidence.durationMinutes || 0) < 5) {
        return {
          ok: true,
          awarded: false,
          duplicate: false,
          reason: 'insufficient_study_session_evidence',
          data: state,
        };
      }
      xpDelta = HUNTER_ACADEMIC_REWARDS.studySessionCompleted;
      studySessionsDelta = 1;
      const contextLabel =
        (typeof event.evidence.subjectCode === 'string' && event.evidence.subjectCode.trim()) ||
        (typeof event.evidence.title === 'string' && event.evidence.title.trim()) ||
        'Study Session';
      notificationTitle = '[Academic] Subject Study Session';
      notificationLine = `${contextLabel} → +${xpDelta} Academic XP`;
      break;
    }
    case 'STUDY_STREAK_MILESTONE': {
      const days = Number(event.evidence.streakDays || 0);
      if (days < 3) {
        return {
          ok: true,
          awarded: false,
          duplicate: false,
          reason: 'streak_threshold_not_met',
          data: state,
        };
      }
      xpDelta = HUNTER_ACADEMIC_REWARDS.streakMilestone;
      milestoneToAdd = {
        id: `acad_streak_${days}`,
        title: `${days}-Day Study Streak Milestone`,
        source: 'study_rpg',
        sourceId: event.sourceRecordId,
        evidenceEventId: event.eventId,
        unlockedAt: event.occurredAt,
      };
      notificationTitle = '[Academic] Study Streak Milestone';
      notificationLine = `${days}-Day Streak → +${xpDelta} Academic XP`;
      break;
    }
    case 'TASK_COMPLETED': {
      const synced = syncAndClaimDailyQuests(
        event.ownerUid,
        {
          verifiedTodayExpenseCount: state.dailyQuests.expensesLogged,
          verifiedTodayCompletedTaskCount: state.dailyQuests.tasksCompleted + 1,
        },
        todayStr
      );
      state = {
        ...synced.state,
        academic: {
          ...academic,
          processedAcademicEventIds: [event.eventId, ...academic.processedAcademicEventIds].slice(
            0,
            HUNTER_PROCESSED_EVENT_LIMIT
          ),
        },
      };
      saveHunterState(state);
      return {
        ok: true,
        awarded: synced.claimedRewards.length > 0,
        duplicate: false,
        data: state,
      };
    }
    default:
      return { ok: true, awarded: false, duplicate: false, reason: 'unhandled_event', data: state };
  }

  const effectiveXpDelta = awardAcademicXp ? xpDelta : 0;
  const nextAcademicXp = academic.academicXp + effectiveXpDelta;
  const nextAcademicLevel = Math.max(
    1,
    1 + Math.floor(nextAcademicXp / HUNTER_ACADEMIC_REWARDS.academicLevelStepXp)
  );
  const existingMilestones = academic.unlockedMilestones;
  const nextMilestones =
    milestoneToAdd && !existingMilestones.some((m) => m.id === milestoneToAdd!.id)
      ? [milestoneToAdd, ...existingMilestones].slice(0, 100)
      : existingMilestones;

  const nextCompletedTopicIds = topicIdToAdd
    ? Array.from(new Set([...(academic.completedTopicIds || []), topicIdToAdd]))
    : academic.completedTopicIds;

  const nextAcademic: HunterAcademicProgression = {
    academicXp: nextAcademicXp,
    academicLevel: nextAcademicLevel,
    completedTopicsCount: academic.completedTopicsCount + topicsDelta,
    completedRevisionsCount: academic.completedRevisionsCount + revisionsDelta,
    completedGoalsCount: academic.completedGoalsCount + goalsDelta,
    studySessionsCount: academic.studySessionsCount + studySessionsDelta,
    completedTopicQuestsToday:
      (academic.completedTopicQuestsDateStr === todayStr ? academic.completedTopicQuestsToday : 0) +
      topicQuestDelta,
    completedTopicQuestsDateStr: todayStr,
    unlockedMilestones: nextMilestones,
    processedAcademicEventIds: [event.eventId, ...academic.processedAcademicEventIds].slice(
      0,
      HUNTER_PROCESSED_EVENT_LIMIT
    ),
    ...(nextCompletedTopicIds ? { completedTopicIds: nextCompletedTopicIds } : {}),
    ...(academic.importCheckpoint ? { importCheckpoint: academic.importCheckpoint } : {}),
  };

  let notifications = state.notifications;
  if (notificationTitle && !suppressNotification) {
    notifications = pushNotification(state, {
      kind: 'quest_complete',
      title: notificationTitle,
      lines: [
        awardAcademicXp
          ? notificationLine
          : 'Academic statistic recorded (optional Hunter XP disabled)',
      ],
    });
  }

  state = {
    ...state,
    academic: nextAcademic,
    notifications,
    updatedAt: new Date().toISOString(),
  };
  saveHunterState(state);
  return {
    ok: true,
    awarded: effectiveXpDelta > 0,
    duplicate: false,
    reason: awardAcademicXp ? undefined : 'academic_stats_recorded_no_xp',
    data: state,
  };
}

/**
 * Safely cross-references unlocked Study RPG academic/streak achievements into Hunter's
 * supporting academic milestones without granting duplicate XP, fabricating dates, or looping.
 */
export function crossReferenceStudyRpgAchievements(
  uid: string | null | undefined,
  studyAchievements: ReadonlyArray<{
    id: string;
    title: string;
    category?: string;
    unlocked: boolean;
    unlockedAt?: number;
  }>,
  todayStr = getTodayYmd()
): HunterSystemState {
  const state = loadHunterState(uid, todayStr);
  const academic: HunterAcademicProgression = {
    ...defaultAcademicBlock(todayStr),
    ...(state.academic || {}),
  };

  const existingIds = new Set(academic.unlockedMilestones.map((m) => m.id));
  const additions: HunterAcademicMilestone[] = [];

  for (const ach of studyAchievements) {
    if (!ach || !ach.id || !ach.unlocked) continue;
    if (ach.category !== 'academics' && ach.category !== 'streaks') continue;
    const refId = `study_rpg_ach_${ach.id}`;
    if (existingIds.has(refId)) continue;

    // Preserve real unlock date when present; omit rather than inventing current date if absent.
    const unlockedIso =
      typeof ach.unlockedAt === 'number' && Number.isFinite(ach.unlockedAt) && ach.unlockedAt > 0
        ? new Date(ach.unlockedAt).toISOString()
        : undefined;

    existingIds.add(refId);
    additions.push({
      id: refId,
      title: ach.title,
      source: 'study_rpg',
      sourceId: ach.id,
      studyAchievementId: ach.id,
      ...(unlockedIso ? { unlockedAt: unlockedIso } : {}),
    });
  }

  if (additions.length === 0) return state;

  const next: HunterSystemState = {
    ...state,
    academic: {
      ...academic,
      unlockedMilestones: [...additions, ...academic.unlockedMilestones].slice(0, 100),
    },
    updatedAt: new Date().toISOString(),
  };
  saveHunterState(next);
  return next;
}

/**
 * Links completed Study OS Skill Tree unit nodes into Hunter Academic milestone
 * evidence without granting duplicate XP, inventing dates, or triggering circular unlocks.
 */
export function crossReferenceStudySkillNodes(
  uid: string | null | undefined,
  skillNodes: ReadonlyArray<{
    id: string;
    title: string;
    subjectCode?: string;
    subjectName?: string;
    status: string;
    masteredTopics?: number;
    totalTopics?: number;
    unlockedAt?: string;
  }>,
  todayStr = getTodayYmd()
): HunterSystemState {
  const state = loadHunterState(uid, todayStr);
  const academic: HunterAcademicProgression = {
    ...defaultAcademicBlock(todayStr),
    ...(state.academic || {}),
  };

  const existingIds = new Set(academic.unlockedMilestones.map((m) => m.id));
  const additions: HunterAcademicMilestone[] = [];

  for (const node of skillNodes) {
    if (!node || !node.id || node.status !== 'completed') continue;
    const total = Number(node.totalTopics ?? 0);
    const mastered = Number(node.masteredTopics ?? 0);
    if (total <= 0 || mastered < total) continue;

    const refId = `study_skill_${node.id}`;
    if (existingIds.has(refId)) continue;
    existingIds.add(refId);

    const parsedTs = node.unlockedAt ? Date.parse(node.unlockedAt) : NaN;
    const unlockedIso =
      Number.isFinite(parsedTs) && parsedTs > 0 ? new Date(parsedTs).toISOString() : undefined;

    const labelPrefix = node.subjectName || node.subjectCode;
    additions.push({
      id: refId,
      title: labelPrefix ? `Skill Unlocked: ${labelPrefix} — ${node.title}` : `Skill Unlocked: ${node.title}`,
      source: 'study_rpg',
      sourceId: node.id,
      studyAchievementId: node.id,
      ...(unlockedIso ? { unlockedAt: unlockedIso } : {}),
    });
  }

  if (additions.length === 0) return state;

  const next: HunterSystemState = {
    ...state,
    academic: {
      ...academic,
      unlockedMilestones: [...additions, ...academic.unlockedMilestones].slice(0, 100),
    },
    updatedAt: new Date().toISOString(),
  };
  saveHunterState(next);
  return next;
}
