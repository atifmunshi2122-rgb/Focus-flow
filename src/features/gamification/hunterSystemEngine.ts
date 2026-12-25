/**
 * Solo Leveling-Inspired Hunter System Engine (100% Deterministic, Zero AI)
 * UID-scoped local-first gamification layer integrated with Pomodoro, Tasks, and Finance.
 */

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

export interface DailySystemQuestProgress {
  dateStr: string;
  pomodorosDone: number;
  expensesLogged: number;
  breakStretched: boolean;
  tasksCompleted: number;
  monarchAuraActiveUntil: string | null;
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

export interface PenaltyZoneState {
  active: boolean;
  reason: string;
  targetMinutes: number;
  completed: boolean;
  triggeredDateStr: string | null;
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
  peakFocusHour: string;
  topSubjectOrTask: string;
  totalFocusMinutes: number;
  moneySavedPaise: number;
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

export interface HunterSystemState {
  uid: string;
  level: number;
  xp: number;
  coins: number;
  totalPomodoros: number;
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
  equippedTitle: string;
  shopInventory: Record<ShopItemId, number>;
  notifications: SystemNotificationEntry[];
  updatedAt: string;
}

export const HUNTER_TITLES: readonly { id: string; label: string; requirement: string }[] = [
  { id: 'awakened_apprentice', label: 'Awakened Apprentice', requirement: 'Default Title' },
  { id: 'midnight_grinder', label: 'Midnight Grinder', requirement: 'Complete a late-night focus session or unlock via Milestone' },
  { id: 'bug_exorcist', label: 'Bug Exorcist', requirement: 'Resolve Study / Mistake items' },
  { id: 'monarch_of_focus', label: 'Monarch of Focus', requirement: 'Reach 10+ Pomodoros or Monarch Rank' },
  { id: 'squad_vanguard', label: 'Squad Vanguard', requirement: 'Deal damage in Co-op Squad Boss Raid' },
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
    priceCoins: 120,
    effect: 'Used to summon a new Shadow Soldier',
  },
};

export const LOOT_CATALOG: Record<LootItemId, { name: string; effect: string }> = {
  recovery_potion: { name: 'Recovery Potion', effect: '+5 minutes to your next break' },
  mana_crystal: { name: 'Mana Crystal', effect: '2x EXP for your next Pomodoro session' },
  shadow_stone: { name: 'Shadow Stone', effect: 'Required for summoning Shadow Soldiers' },
  monarchs_dagger: { name: "Monarch's Dagger", effect: '+50% EXP for completed tasks for 24h' },
  stat_tome: { name: 'Stat Tome', effect: '+1 free Stat Point to allocate' },
  hidden_dungeon_key: { name: 'Hidden Dungeon Key', effect: 'Unlocks an S-Rank Red Gate challenge' },
};

const STORAGE_PREFIX = 'ff_hunter_system_v1_';

function getTodayYmd(): string {
  return new Date().toISOString().slice(0, 10);
}

function getWeekKey(dateStr = getTodayYmd()): string {
  const d = new Date(`${dateStr}T12:00:00Z`);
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
      reason: 'Daily Quest incomplete — 15m Recovery Sprint required to protect streak.',
      targetMinutes: 15,
      completed: false,
      triggeredDateStr: null,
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
    equippedTitle: 'Awakened Apprentice',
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

export function loadHunterState(uid: string | null | undefined, todayStr = getTodayYmd()): HunterSystemState {
  const safeUid = uid?.trim() || 'usr_guest';
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${safeUid}`);
    if (!raw) return createDefaultHunterState(safeUid, todayStr);
    const parsed = JSON.parse(raw) as Partial<HunterSystemState>;
    if (!parsed || typeof parsed !== 'object' || parsed.uid !== safeUid) {
      return createDefaultHunterState(safeUid, todayStr);
    }
    const base = createDefaultHunterState(safeUid, todayStr);
    const merged: HunterSystemState = {
      ...base,
      ...parsed,
      uid: safeUid,
      stats: { ...base.stats, ...(parsed.stats || {}) },
      loot: { ...base.loot, ...(parsed.loot || {}) },
      penaltyZone: { ...base.penaltyZone, ...(parsed.penaltyZone || {}) },
      squadBoss: {
        ...base.squadBoss,
        ...(parsed.squadBoss || {}),
        hitLog: Array.isArray(parsed.squadBoss?.hitLog) ? parsed.squadBoss!.hitLog : [],
      },
      unlockedTitles: Array.isArray(parsed.unlockedTitles) && parsed.unlockedTitles.length > 0
        ? parsed.unlockedTitles
        : base.unlockedTitles,
      equippedTitle: typeof parsed.equippedTitle === 'string' && parsed.equippedTitle
        ? parsed.equippedTitle
        : base.equippedTitle,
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
          level >= 10 ? 'Skill unlocked: Shadow Extraction Mastery' : 'Skill unlocked: Continuous Focus',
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

export function recordHunterPomodoroComplete(
  uid: string | null | undefined,
  label = 'Focus Dungeon',
  todayStr = getTodayYmd()
): { state: HunterSystemState; latestNotification: SystemNotificationEntry } {
  let state = loadHunterState(uid, todayStr);
  const nowIso = new Date().toISOString();
  const auraActive =
    Boolean(state.dailyQuests.monarchAuraActiveUntil) &&
    state.dailyQuests.monarchAuraActiveUntil! > nowIso;

  let xpGain = 150 + state.stats.INT * 2;
  if (state.doubleXpNextSession || auraActive) {
    xpGain *= 2;
  }

  const nextPomodoros = state.totalPomodoros + 1;
  const droppedId = determinePomodoroLoot(nextPomodoros, state.stats.LUK);
  const loot = { ...state.loot, [droppedId]: (state.loot[droppedId] || 0) + 1 };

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

  const dailyQuests: DailySystemQuestProgress = {
    ...state.dailyQuests,
    pomodorosDone: state.dailyQuests.pomodorosDone + 1,
  };

  state = {
    ...state,
    totalPomodoros: nextPomodoros,
    coins: state.coins + 25,
    doubleXpNextSession: false,
    loot,
    dungeons,
    weekendBoss,
    dailyQuests,
    updatedAt: nowIso,
  };

  state = applyXpAndLevelUp(state, xpGain);
  const lines = [
    `Dungeon "${dungeonClearedTitle || label}" progress recorded!`,
    `EXP +${xpGain} | Coins +25`,
    `Item acquired: "${LOOT_CATALOG[droppedId].name}"`,
  ];
  const notifications = pushNotification(state, {
    kind: 'dungeon_clear',
    title: dungeonClearedTitle ? '[System] Dungeon Cleared!' : '[System] Focus Session Cleared!',
    lines,
  });
  state = { ...state, notifications };
  saveHunterState(state);
  return { state, latestNotification: notifications[0] };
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

export function createHunterDungeon(
  uid: string | null | undefined,
  title: string,
  grade: GateGrade
): HunterSystemState {
  const state = loadHunterState(uid);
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
  const notifications = pushNotification(state, {
    kind: 'dungeon_enter',
    title: `[System] Entered ${grade.toUpperCase()} Gate`,
    lines: [`Dungeon: "${dungeon.title}"`, `Target: ${targetPomodoros} Pomodoro sessions`],
  });
  const next = { ...state, dungeons: [dungeon, ...state.dungeons], notifications, updatedAt: new Date().toISOString() };
  saveHunterState(next);
  return next;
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
  } else if (itemId === 'hidden_dungeon_key') {
    state = { ...state, loot };
    saveHunterState(state);
    state = createHunterDungeon(uid, 'Red Gate: Secret Monarch Trial', 's_rank');
    return { ok: true, state, message: 'Hidden S-Rank Red Gate unlocked!' };
  } else if (itemId === 'shadow_stone') {
    return { ok: false, state, message: 'Use Shadow Stones in the Shadow Legion tab to summon soldiers.' };
  } else {
    state = { ...state, loot };
    message = 'Recovery Potion consumed: enjoy +5m on your next break!';
  }
  state = { ...state, updatedAt: new Date().toISOString() };
  saveHunterState(state);
  return { ok: true, state, message };
}

export function markDailyStretchQuest(uid: string | null | undefined, todayStr = getTodayYmd()): HunterSystemState {
  const state = loadHunterState(uid, todayStr);
  if (state.dailyQuests.breakStretched) return state;
  const next: HunterSystemState = {
    ...state,
    stats: { ...state.stats, VIT: state.stats.VIT + 1 },
    dailyQuests: { ...state.dailyQuests, breakStretched: true },
    updatedAt: new Date().toISOString(),
  };
  saveHunterState(next);
  return next;
}

export function triggerPenaltyZone(
  uid: string | null | undefined,
  reason = 'Missed Daily Quest — complete a 15-minute Recovery Sprint to rescue your streak.',
  todayStr = getTodayYmd()
): HunterSystemState {
  const state = loadHunterState(uid, todayStr);
  const next: HunterSystemState = {
    ...state,
    penaltyZone: {
      active: true,
      reason,
      targetMinutes: 15,
      completed: false,
      triggeredDateStr: todayStr,
    },
    updatedAt: new Date().toISOString(),
  };
  saveHunterState(next);
  return next;
}

export function completePenaltyZone(uid: string | null | undefined): HunterSystemState {
  let state = loadHunterState(uid);
  state = {
    ...state,
    penaltyZone: {
      ...state.penaltyZone,
      active: false,
      completed: true,
    },
    updatedAt: new Date().toISOString(),
  };
  state = applyXpAndLevelUp(state, 50);
  saveHunterState(state);
  return state;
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
    doubleXpNextSession:
      itemId === 'revision_elixir_2x' ? true : state.doubleXpNextSession,
    shopInventory: {
      ...state.shopInventory,
      [itemId]: (state.shopInventory[itemId] || 0) + 1,
    },
    updatedAt: new Date().toISOString(),
  };
  saveHunterState(next);
  return { ok: true, state: next, message: `Purchased ${item.name}!` };
}

export function unlockAndEquipTitle(
  uid: string | null | undefined,
  titleLabel: string
): HunterSystemState {
  const state = loadHunterState(uid);
  const unlocked = state.unlockedTitles.includes(titleLabel)
    ? state.unlockedTitles
    : [...state.unlockedTitles, titleLabel];
  const next: HunterSystemState = {
    ...state,
    unlockedTitles: unlocked,
    equippedTitle: titleLabel,
    updatedAt: new Date().toISOString(),
  };
  saveHunterState(next);
  return next;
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

export function buildExecutiveReplaySummary(params: {
  uid: string | null | undefined;
  focusSessions: Array<{ startedAt?: string | null; durationMinutes?: number | null; subjectCode?: string | null }>;
  incomes: Array<{ amountPaise?: number | null }>;
  expenses: Array<{ amountPaise?: number | null }>;
  mistakesResolvedCount: number;
  weekLabel?: string;
}): ExecutiveReplaySummary {
  const hunter = loadHunterState(params.uid);
  const rank = resolveHunterRank(hunter.totalPomodoros).current;

  const hourBuckets = new Array<number>(24).fill(0);
  const subjectMinutes: Record<string, number> = {};
  let totalFocusMinutes = 0;

  for (const s of params.focusSessions) {
    const mins = typeof s.durationMinutes === 'number' ? s.durationMinutes : 0;
    totalFocusMinutes += mins;
    if (s.startedAt) {
      const h = new Date(s.startedAt).getHours();
      if (h >= 0 && h < 24) hourBuckets[h] += mins;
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
      : 'No sessions logged';

  const topEntry = Object.entries(subjectMinutes).sort((a, b) => b[1] - a[1])[0];
  const topSubjectOrTask = topEntry ? `${topEntry[0]} (${topEntry[1]}m)` : 'General Deep Work';

  const incomeTotal = params.incomes.reduce((acc, i) => acc + (i.amountPaise || 0), 0);
  const expenseTotal = params.expenses.reduce((acc, e) => acc + (e.amountPaise || 0), 0);

  return {
    weekLabel: params.weekLabel || 'This Week',
    peakFocusHour,
    topSubjectOrTask,
    totalFocusMinutes,
    moneySavedPaise: Math.max(0, incomeTotal - expenseTotal),
    mistakesResolvedCount: params.mistakesResolvedCount,
    hunterRankLabel: `${rank.rank}-Rank (${rank.title})`,
    hunterLevel: hunter.level,
  };
}
