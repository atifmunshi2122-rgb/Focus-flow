import type { FocusSession, Task } from '../types/index.ts';
import type { StudyTopic } from '../types/study.ts';

export type ArcadeGameId =
  | 'snake'
  | 'pong'
  | 'breakout'
  | '2048'
  | 'memory'
  | 'typing'
  | 'mathblitz';

export type ArcadeDifficulty = 'chill' | 'normal' | 'turbo';

export type ArcadeThemeId = 'cyber_neon' | 'synthwave_gold' | 'emerald_matrix' | 'sakura_retro';

export interface ArcadeGameMeta {
  id: ArcadeGameId;
  title: string;
  emoji: string;
  category: 'Classic' | 'Puzzle' | 'Brain' | 'Speed';
  tagline: string;
  controlsHint: string;
  scoreUnit: string;
}

export const ARCADE_GAMES: ArcadeGameMeta[] = [
  {
    id: 'snake',
    title: 'Neon Snake',
    emoji: '🐍',
    category: 'Classic',
    tagline: 'Eat glowing orbs, chain speed combos, avoid your tail.',
    controlsHint: 'Arrow Keys / WASD or D-pad',
    scoreUnit: 'pts',
  },
  {
    id: 'breakout',
    title: 'Brick Breaker',
    emoji: '🧱',
    category: 'Classic',
    tagline: 'Smash multi-layer neon bricks and chain rally combos.',
    controlsHint: 'Left / Right Arrows, A / D, or Mouse',
    scoreUnit: 'pts',
  },
  {
    id: 'pong',
    title: 'Cyber Pong',
    emoji: '🏓',
    category: 'Classic',
    tagline: 'Out-rally the bot paddle as ball velocity ramps up.',
    controlsHint: 'Up / Down Arrows, W / S, or D-pad',
    scoreUnit: 'pts',
  },
  {
    id: '2048',
    title: '2048 Grid',
    emoji: '🔢',
    category: 'Puzzle',
    tagline: 'Slide and merge matching powers of 2 up to 2048.',
    controlsHint: 'Arrow Keys / WASD or Swipe Buttons',
    scoreUnit: 'pts',
  },
  {
    id: 'memory',
    title: 'Memory Matrix',
    emoji: '🧠',
    category: 'Brain',
    tagline: 'Watch the illuminated grid pattern and recall every tile.',
    controlsHint: 'Click / Tap tiles in any order',
    scoreUnit: 'pts',
  },
  {
    id: 'typing',
    title: 'Code Sprint',
    emoji: '⌨️',
    category: 'Speed',
    tagline: '60-second CS & engineering typing sprint for WPM + accuracy.',
    controlsHint: 'Type each highlighted word & press Space',
    scoreUnit: 'WPM',
  },
  {
    id: 'mathblitz',
    title: 'Binary & Math Blitz',
    emoji: '⚡',
    category: 'Brain',
    tagline: '30-second rapid-fire arithmetic & binary-to-decimal quiz.',
    controlsHint: 'Click answer or press 1–4 keys',
    scoreUnit: 'pts',
  },
];

export interface ArcadeThemeMeta {
  id: ArcadeThemeId;
  name: string;
  borderClass: string;
  glowClass: string;
  accentHex: string;
  bgHex: string;
}

export const ARCADE_THEMES: Record<ArcadeThemeId, ArcadeThemeMeta> = {
  cyber_neon: {
    id: 'cyber_neon',
    name: 'Cyber Neon',
    borderClass: 'border-purple-500/40',
    glowClass: 'shadow-[0_0_24px_rgba(168,85,247,0.22)]',
    accentHex: '#a855f7',
    bgHex: '#060918',
  },
  synthwave_gold: {
    id: 'synthwave_gold',
    name: 'Synthwave Gold',
    borderClass: 'border-amber-400/50',
    glowClass: 'shadow-[0_0_24px_rgba(251,191,36,0.25)]',
    accentHex: '#f59e0b',
    bgHex: '#130b1a',
  },
  emerald_matrix: {
    id: 'emerald_matrix',
    name: 'Emerald Matrix',
    borderClass: 'border-emerald-400/50',
    glowClass: 'shadow-[0_0_24px_rgba(16,185,129,0.24)]',
    accentHex: '#10b981',
    bgHex: '#04120d',
  },
  sakura_retro: {
    id: 'sakura_retro',
    name: 'Sakura Retro',
    borderClass: 'border-pink-400/50',
    glowClass: 'shadow-[0_0_24px_rgba(244,114,182,0.25)]',
    accentHex: '#ec4899',
    bgHex: '#140814',
  },
};

export type ShopItemRarity = 'common' | 'rare' | 'epic' | 'legendary';

export interface ArcadeShopItem {
  id: string;
  title: string;
  emoji: string;
  description: string;
  costTickets: number;
  kind: 'theme' | 'title' | 'consumable';
  rarity: ShopItemRarity;
  previewHex?: string;
  themeId?: ArcadeThemeId;
  titleText?: string;
  consumableReward?: 'tokens_3' | 'freeze_1';
}

export const ARCADE_SHOP_ITEMS: ArcadeShopItem[] = [
  {
    id: 'theme_synthwave_gold',
    title: 'Synthwave Gold Cabinet',
    emoji: '🌅',
    description: 'Golden sunset arcade trim & warm amber cabinet chrome.',
    costTickets: 80,
    kind: 'theme',
    rarity: 'rare',
    previewHex: '#f59e0b',
    themeId: 'synthwave_gold',
  },
  {
    id: 'theme_emerald_matrix',
    title: 'Emerald Matrix Cabinet',
    emoji: '🟢',
    description: 'Terminal-green phosphor cabinet styling.',
    costTickets: 90,
    kind: 'theme',
    rarity: 'rare',
    previewHex: '#10b981',
    themeId: 'emerald_matrix',
  },
  {
    id: 'theme_sakura_retro',
    title: 'Sakura Retro Cabinet',
    emoji: '🌸',
    description: 'Soft rose-violet Japanese arcade aesthetic.',
    costTickets: 100,
    kind: 'theme',
    rarity: 'epic',
    previewHex: '#ec4899',
    themeId: 'sakura_retro',
  },
  {
    id: 'title_binary_samurai',
    title: 'Title: Binary Samurai',
    emoji: '⚔️',
    description: 'Equip the "Binary Samurai" badge in Gaming Zone.',
    costTickets: 60,
    kind: 'title',
    rarity: 'rare',
    previewHex: '#8b5cf6',
    titleText: 'Binary Samurai',
  },
  {
    id: 'title_focus_grandmaster',
    title: 'Title: Focus Grandmaster',
    emoji: '👑',
    description: 'Equip the "Focus Grandmaster" badge in Gaming Zone.',
    costTickets: 140,
    kind: 'title',
    rarity: 'legendary',
    previewHex: '#f59e0b',
    titleText: 'Focus Grandmaster',
  },
  {
    id: 'pack_tokens_3',
    title: 'Arcade Token Pack (+3 Tokens)',
    emoji: '🪙',
    description: 'Convert 40 tickets into 3 extra playable Arcade Tokens.',
    costTickets: 40,
    kind: 'consumable',
    rarity: 'common',
    previewHex: '#38bdf8',
    consumableReward: 'tokens_3',
  },
  {
    id: 'pack_freeze_1',
    title: 'Bonus Streak Shield (+1 Shield)',
    emoji: '❄️',
    description: 'Bank an extra Streak Shield token in your Gaming Vault.',
    costTickets: 110,
    kind: 'consumable',
    rarity: 'epic',
    previewHex: '#6366f1',
    consumableReward: 'freeze_1',
  },
];

export interface GamingZoneStore {
  highScores: Partial<Record<ArcadeGameId, number>>;
  dailyHighScores?: Record<string, Partial<Record<ArcadeGameId, number>>>;
  gamesPlayed: number;
  ticketsBalance: number;
  ticketsEarnedThisWeek: number;
  ticketsWeekKey: string;
  tokensSpent: number;
  bonusTokens: number;
  bonusFreezeShields: number;
  sfxMuted: boolean;
  ownedShopIds: string[];
  activeTheme: ArcadeThemeId;
  activeTitle: string;
  claimedChallengeDates: string[];
  claimedBossWeeks: string[];
  bossesDefeated: number;
}

const STORAGE_PREFIX = 'ff_gaming_zone_v1_';

export function getIsoWeekKey(date: Date = new Date()): string {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function defaultStore(): GamingZoneStore {
  return {
    highScores: {},
    dailyHighScores: {},
    gamesPlayed: 0,
    ticketsBalance: 35,
    ticketsEarnedThisWeek: 0,
    ticketsWeekKey: getIsoWeekKey(),
    tokensSpent: 0,
    bonusTokens: 5,
    bonusFreezeShields: 0,
    sfxMuted: false,
    ownedShopIds: ['theme_cyber_neon'],
    activeTheme: 'cyber_neon',
    activeTitle: 'Focus Challenger',
    claimedChallengeDates: [],
    claimedBossWeeks: [],
    bossesDefeated: 0,
  };
}

export function loadGamingZoneStore(uid?: string | null): GamingZoneStore {
  if (typeof window === 'undefined') return defaultStore();
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${uid || 'guest'}`);
    if (!raw) return defaultStore();
    const parsed = JSON.parse(raw);
    const currentWeek = getIsoWeekKey();
    const sameWeek = parsed.ticketsWeekKey === currentWeek;
    return {
      ...defaultStore(),
      ...parsed,
      highScores: parsed.highScores && typeof parsed.highScores === 'object' ? parsed.highScores : {},
      dailyHighScores:
        parsed.dailyHighScores && typeof parsed.dailyHighScores === 'object'
          ? parsed.dailyHighScores
          : {},
      ownedShopIds: Array.isArray(parsed.ownedShopIds) ? parsed.ownedShopIds : ['theme_cyber_neon'],
      claimedChallengeDates: Array.isArray(parsed.claimedChallengeDates) ? parsed.claimedChallengeDates : [],
      claimedBossWeeks: Array.isArray(parsed.claimedBossWeeks) ? parsed.claimedBossWeeks : [],
      ticketsEarnedThisWeek: sameWeek ? Number(parsed.ticketsEarnedThisWeek || 0) : 0,
      ticketsWeekKey: currentWeek,
    };
  } catch {
    return defaultStore();
  }
}

export function saveGamingZoneStore(uid: string | null | undefined, store: GamingZoneStore): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${uid || 'guest'}`, JSON.stringify(store));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Compute deterministic Arcade Token balance from real FocusFlow progress.
 */
export function computeArcadeTokenBalance(params: {
  tasks: Task[];
  focusSessions: FocusSession[];
  topics: StudyTopic[];
  store: GamingZoneStore;
}) {
  const completedSessions = params.focusSessions.filter(
    (s) =>
      (s.mode === 'work' || !s.mode) &&
      (s.status === 'completed' || (s as unknown as { completed?: boolean }).completed === true)
  ).length;
  const completedTasks = params.tasks.filter(
    (t) => !t.deletedAt && t.status === 'completed'
  ).length;
  const masteredTopics = params.topics.filter(
    (t) => !t.deletedAt && t.theory && t.practice && t.pyq
  ).length;
  const earnedFromWork = completedSessions * 2 + completedTasks * 1 + masteredTopics * 1;
  const totalEarned = earnedFromWork + params.store.bonusTokens;
  const available = Math.max(0, totalEarned - params.store.tokensSpent);
  return {
    available,
    earnedFromWork,
    totalEarned,
    spent: params.store.tokensSpent,
  };
}

/**
 * Deterministic Daily Arcade Challenge (rotates daily by YYYY-MM-DD hash).
 */
export interface DailyArcadeChallenge {
  dateKey: string;
  gameId: ArcadeGameId;
  title: string;
  targetScore: number;
  rewardTickets: number;
  rewardTokens: number;
}

const DAILY_CHALLENGE_POOL: Array<Omit<DailyArcadeChallenge, 'dateKey'>> = [
  { gameId: 'snake', title: 'Score 60+ pts in Neon Snake', targetScore: 60, rewardTickets: 50, rewardTokens: 2 },
  { gameId: 'breakout', title: 'Score 100+ pts in Brick Breaker', targetScore: 100, rewardTickets: 55, rewardTokens: 2 },
  { gameId: 'pong', title: 'Score 35+ pts in Cyber Pong', targetScore: 35, rewardTickets: 45, rewardTokens: 2 },
  { gameId: '2048', title: 'Score 500+ pts in 2048 Grid', targetScore: 500, rewardTickets: 60, rewardTokens: 2 },
  { gameId: 'memory', title: 'Score 120+ pts in Memory Matrix', targetScore: 120, rewardTickets: 55, rewardTokens: 2 },
  { gameId: 'typing', title: 'Hit 35+ WPM in Code Sprint', targetScore: 35, rewardTickets: 60, rewardTokens: 2 },
  { gameId: 'mathblitz', title: 'Score 80+ pts in Binary & Math Blitz', targetScore: 80, rewardTickets: 55, rewardTokens: 2 },
];

export function getDailyArcadeChallenge(dateKey: string = getLocalDateKey()): DailyArcadeChallenge {
  let hash = 0;
  for (let i = 0; i < dateKey.length; i++) {
    hash = (hash * 31 + dateKey.charCodeAt(i)) >>> 0;
  }
  const picked = DAILY_CHALLENGE_POOL[hash % DAILY_CHALLENGE_POOL.length];
  return { dateKey, ...picked };
}

/**
 * Deterministic Weekly Focus Boss Battle (RPG).
 */
export interface WeeklyBossState {
  weekKey: string;
  name: string;
  emoji: string;
  title: string;
  maxHp: number;
  currentHp: number;
  damageDealt: number;
  defeated: boolean;
  claimed: boolean;
  rewardTickets: number;
  rewardTokens: number;
  breakdown: {
    focusMinutes: number;
    focusDmg: number;
    tasksDone: number;
    taskDmg: number;
    topicsMastered: number;
    topicDmg: number;
    arcadeBonusDmg: number;
  };
}

const WEEKLY_BOSSES = [
  { name: 'Procrastination Hydra', emoji: '🐉', title: 'Lord of "I\'ll Do It Tomorrow"', maxHp: 900 },
  { name: 'Doomscroll Leviathan', emoji: '🐙', title: 'Devourer of 3-Hour Reels', maxHp: 1100 },
  { name: 'Distraction Phantom', emoji: '👻', title: 'Whisperer of 47 Open Tabs', maxHp: 1000 },
  { name: 'Burnout Golem', emoji: '🗿', title: 'Titan of Missed Deadlines', maxHp: 1200 },
];

export function computeWeeklyBossState(params: {
  tasks: Task[];
  focusSessions: FocusSession[];
  topics: StudyTopic[];
  store: GamingZoneStore;
  now?: Date;
}): WeeklyBossState {
  const now = params.now || new Date();
  const weekKey = getIsoWeekKey(now);

  // Start of current ISO week (Monday 00:00 local)
  const day = now.getDay();
  const diffToMon = (day === 0 ? -6 : 1) - day;
  const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffToMon, 0, 0, 0, 0);
  const weekStartMs = weekStart.getTime();

  let hash = 0;
  for (let i = 0; i < weekKey.length; i++) {
    hash = (hash * 33 + weekKey.charCodeAt(i)) >>> 0;
  }
  const boss = WEEKLY_BOSSES[hash % WEEKLY_BOSSES.length];

  const focusMinutes = params.focusSessions
    .filter((s) => {
      if (s.mode && s.mode !== 'work') return false;
      if (s.status !== 'completed' && (s as unknown as { completed?: boolean }).completed !== true) {
        return false;
      }
      const ts = new Date(s.endedAt || s.startedAt || 0).getTime();
      return Number.isFinite(ts) && ts >= weekStartMs;
    })
    .reduce((acc, s) => acc + Math.max(0, Number(s.durationMinutes || 0)), 0);

  const tasksDone = params.tasks.filter((t) => {
    if (t.deletedAt || t.status !== 'completed') return false;
    const ts = new Date(t.completedAt || t.updatedAt || 0).getTime();
    return Number.isFinite(ts) && ts >= weekStartMs;
  }).length;

  const topicsMastered = params.topics.filter((t) => {
    if (t.deletedAt || !(t.theory && t.practice && t.pyq)) return false;
    const ts = new Date(t.updatedAt || t.createdAt || 0).getTime();
    return Number.isFinite(ts) && ts >= weekStartMs;
  }).length;

  const focusDmg = Math.round(focusMinutes * 3);
  const taskDmg = tasksDone * 45;
  const topicDmg = topicsMastered * 60;
  const arcadeBonusDmg = Math.min(250, Math.round(params.store.ticketsEarnedThisWeek * 0.5));
  const damageDealt = focusDmg + taskDmg + topicDmg + arcadeBonusDmg;
  const currentHp = Math.max(0, boss.maxHp - damageDealt);

  return {
    weekKey,
    name: boss.name,
    emoji: boss.emoji,
    title: boss.title,
    maxHp: boss.maxHp,
    currentHp,
    damageDealt,
    defeated: currentHp <= 0,
    claimed: params.store.claimedBossWeeks.includes(weekKey),
    rewardTickets: 120,
    rewardTokens: 5,
    breakdown: {
      focusMinutes,
      focusDmg,
      tasksDone,
      taskDmg,
      topicsMastered,
      topicDmg,
      arcadeBonusDmg,
    },
  };
}

/**
 * Pure Web Audio API 8-Bit Chiptune SFX Engine (zero external audio files, 100% deterministic)
 */
export type ArcadeSfxType =
  | 'click'
  | 'score'
  | 'bounce'
  | 'combo'
  | 'levelup'
  | 'gameover'
  | 'victory'
  | 'buy';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  type: OscillatorType = 'square',
  gainPeak = 0.08
) {
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(gainPeak, now + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export function playArcadeSfx(type: ArcadeSfxType, muted: boolean): void {
  if (muted) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  switch (type) {
    case 'click':
      playTone(ctx, 520, 0, 0.05, 'square', 0.045);
      break;
    case 'bounce':
      playTone(ctx, 440, 0, 0.06, 'triangle', 0.07);
      break;
    case 'score':
      playTone(ctx, 587.33, 0, 0.07, 'square', 0.065);
      playTone(ctx, 880, 0.06, 0.09, 'square', 0.065);
      break;
    case 'combo':
      playTone(ctx, 523.25, 0, 0.06, 'square', 0.065);
      playTone(ctx, 659.25, 0.05, 0.06, 'square', 0.065);
      playTone(ctx, 1046.5, 0.1, 0.12, 'square', 0.07);
      break;
    case 'levelup':
      playTone(ctx, 440, 0, 0.08, 'square', 0.065);
      playTone(ctx, 554.37, 0.08, 0.08, 'square', 0.065);
      playTone(ctx, 659.25, 0.16, 0.08, 'square', 0.065);
      playTone(ctx, 880, 0.24, 0.16, 'square', 0.075);
      break;
    case 'gameover':
      playTone(ctx, 392, 0, 0.12, 'sawtooth', 0.07);
      playTone(ctx, 311.13, 0.12, 0.12, 'sawtooth', 0.07);
      playTone(ctx, 233.08, 0.24, 0.24, 'sawtooth', 0.07);
      break;
    case 'victory':
      playTone(ctx, 523.25, 0, 0.09, 'square', 0.07);
      playTone(ctx, 659.25, 0.09, 0.09, 'square', 0.07);
      playTone(ctx, 783.99, 0.18, 0.09, 'square', 0.07);
      playTone(ctx, 1046.5, 0.27, 0.22, 'square', 0.08);
      break;
    case 'buy':
      playTone(ctx, 659.25, 0, 0.07, 'triangle', 0.08);
      playTone(ctx, 987.77, 0.07, 0.14, 'triangle', 0.08);
      break;
  }
}
