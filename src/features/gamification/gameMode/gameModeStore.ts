/**
 * FocusFlow Opt-In Game Mode Store & Theme Skin Registry
 * Default status is ALWAYS OFF (gameModeEnabled: false) for zero-overhead boot.
 */

export type GameThemeId =
  | 'solo_leveling'
  | 'jujutsu_kaisen'
  | 'soulsborne'
  | 'cyberpunk'
  | 'minimal_rpg';

export type GameImmersionLevel = 'lite' | 'full';

export interface GameModeSettings {
  gameModeEnabled: boolean;
  hasCompletedSetup: boolean;
  activeTheme: GameThemeId;
  immersionLevel: GameImmersionLevel;
  trackXpWhileOff: boolean;
  /**
   * Independent Academic Tracking policy for Study RPG -> Hunter integration.
   * Defaults to false (OFF). When enabled while Game Mode and trackXpWhileOff are OFF,
   * verified academic events update Hunter academic statistics & milestones ONLY
   * without enabling optional Hunter XP rewards, combat progression, or toasts.
   */
  academicTrackingEnabled?: boolean;
  soundEnabled: boolean;
  updatedAt: string;
}

export interface ThemeRankTier {
  rank: string;
  title: string;
  minPomodoros: number;
  badgeTone: 'neutral' | 'info' | 'accent' | 'warning' | 'danger';
}

export interface ThemePresetAlly {
  name: string;
  origin: string;
  stat: 'STR' | 'AGI' | 'INT' | 'VIT' | 'LUK';
}

export interface GameThemeSkin {
  id: GameThemeId;
  name: string;
  osTitle: string;
  vibe: string;
  systemTag: string;
  recommended?: boolean;
  accentHex: string;
  borderHex: string;
  currencyLabel: string;
  stoneLabel: string;
  allyLabel: string;
  allyPluralLabel: string;
  ranks: readonly ThemeRankTier[];
  tabLabels: {
    status: string;
    quests: string;
    dungeons: string;
    legion: string;
    shop: string;
    replay: string;
  };
  presetAllies: readonly ThemePresetAlly[];
  bossDefaults: {
    soloBossName: string;
    soloRewardItem: string;
    squadName: string;
    squadBossName: string;
  };
}

export const GAME_THEME_SKINS: readonly GameThemeSkin[] = [
  {
    id: 'solo_leveling',
    name: 'Solo Leveling',
    osTitle: 'Hunter System — Solo Leveling OS',
    vibe: 'System Windows, Hunter Ranks & Shadow Legion',
    systemTag: '[ SYSTEM ]',
    recommended: true,
    accentHex: '#38BDF8',
    borderHex: 'rgba(56, 189, 248, 0.55)',
    currencyLabel: 'Coins',
    stoneLabel: 'Shadow Stone',
    allyLabel: 'Shadow Soldier',
    allyPluralLabel: 'Shadow Legion',
    ranks: [
      { rank: 'E', title: 'Awakened Apprentice', minPomodoros: 0, badgeTone: 'neutral' },
      { rank: 'D', title: 'Official Hunter', minPomodoros: 10, badgeTone: 'neutral' },
      { rank: 'C', title: 'Skilled Hunter', minPomodoros: 50, badgeTone: 'info' },
      { rank: 'B', title: 'Elite Hunter', minPomodoros: 150, badgeTone: 'info' },
      { rank: 'A', title: 'High-Level Hunter', minPomodoros: 300, badgeTone: 'accent' },
      { rank: 'S', title: 'Nation-Level Power', minPomodoros: 500, badgeTone: 'warning' },
      { rank: 'Monarch', title: 'Monarch of Shadows', minPomodoros: 1000, badgeTone: 'danger' },
    ],
    tabLabels: {
      status: 'Status & Stats',
      quests: 'Daily Quests & Boss',
      dungeons: 'Dungeons & Loot',
      legion: 'Shadow Legion',
      shop: 'Shop & Titles',
      replay: 'Sunday Replay',
    },
    presetAllies: [
      { name: 'Iron', origin: 'Waking up & Morning Focus', stat: 'VIT' },
      { name: 'Igris', origin: 'Deep Study & Exam Mastery', stat: 'INT' },
      { name: 'Tank', origin: 'Long-Duration Focus Streak', stat: 'STR' },
      { name: 'Beru', origin: 'High-Speed Task Execution', stat: 'AGI' },
      { name: 'Bellion', origin: 'Monarch Milestone', stat: 'LUK' },
    ],
    bossDefaults: {
      soloBossName: 'The Deadline',
      soloRewardItem: "Vulcan's Armor",
      squadName: 'Shadow Vanguard',
      squadBossName: 'Colossal Semester Gate',
    },
  },
  {
    id: 'jujutsu_kaisen',
    name: 'Jujutsu Kaisen',
    osTitle: 'Jujutsu Tech — Cursed Energy OS',
    vibe: 'Cursed Energy, Binding Vows & Grade Promotions',
    systemTag: '[ BINDING VOW ]',
    accentHex: '#A855F7',
    borderHex: 'rgba(168, 85, 247, 0.55)',
    currencyLabel: 'Cursed Shards',
    stoneLabel: 'Cursed Object',
    allyLabel: 'Shikigami',
    allyPluralLabel: 'Shikigami Pack',
    ranks: [
      { rank: 'Grade 4', title: 'First-Year Sorcerer', minPomodoros: 0, badgeTone: 'neutral' },
      { rank: 'Grade 3', title: 'Field Sorcerer', minPomodoros: 10, badgeTone: 'neutral' },
      { rank: 'Semi-2', title: 'Vow Keeper', minPomodoros: 50, badgeTone: 'info' },
      { rank: 'Grade 2', title: 'Domain Tactician', minPomodoros: 150, badgeTone: 'info' },
      { rank: 'Semi-1', title: 'Cursed Technique Master', minPomodoros: 300, badgeTone: 'accent' },
      { rank: 'Grade 1', title: 'Apex Sorcerer', minPomodoros: 500, badgeTone: 'warning' },
      { rank: 'Special Grade', title: 'Honored One', minPomodoros: 1000, badgeTone: 'danger' },
    ],
    tabLabels: {
      status: 'Sorcerer Grade',
      quests: 'Binding Vows & Disaster',
      dungeons: 'Domains & Relics',
      legion: 'Shikigami',
      shop: 'Cursed Shop & Titles',
      replay: 'Sunday Replay',
    },
    presetAllies: [
      { name: 'Divine Dog', origin: 'Morning Focus Tracking', stat: 'AGI' },
      { name: 'Nue', origin: 'Rapid Task Switching', stat: 'INT' },
      { name: 'Max Elephant', origin: 'Heavy Deep Work', stat: 'STR' },
      { name: 'Round Deer', origin: 'Break & Recovery', stat: 'VIT' },
      { name: 'Mahoraga', origin: 'S-Rank Exam Adaptation', stat: 'LUK' },
    ],
    bossDefaults: {
      soloBossName: 'Special Grade Burnout',
      soloRewardItem: 'Inverted Spear Relic',
      squadName: 'Tokyo Jujutsu High',
      squadBossName: 'Shibuya Deadline Curtain',
    },
  },
  {
    id: 'soulsborne',
    name: 'Soulsborne',
    osTitle: 'Sites of Grace — Soulsborne OS',
    vibe: 'Fog Gates, Bonfire Rests & Boss Subjugation',
    systemTag: '[ BONFIRE LIT ]',
    accentHex: '#F59E0B',
    borderHex: 'rgba(245, 158, 11, 0.55)',
    currencyLabel: 'Runes',
    stoneLabel: 'Boss Soul',
    allyLabel: 'Spirit Ash',
    allyPluralLabel: 'Spirit Ashes',
    ranks: [
      { rank: 'Tarnished', title: 'Maidenless Wanderer', minPomodoros: 0, badgeTone: 'neutral' },
      { rank: 'Ashen One', title: 'Ember Seeker', minPomodoros: 10, badgeTone: 'neutral' },
      { rank: 'Kindled', title: 'Oathbound Knight', minPomodoros: 50, badgeTone: 'info' },
      { rank: 'Champion', title: 'Cinder Slayer', minPomodoros: 150, badgeTone: 'info' },
      { rank: 'Demigod', title: 'Shardbearer', minPomodoros: 300, badgeTone: 'accent' },
      { rank: 'Lord of Cinder', title: 'Heir of Fire', minPomodoros: 500, badgeTone: 'warning' },
      { rank: 'Elden Lord', title: 'Monarch of the Erdtree', minPomodoros: 1000, badgeTone: 'danger' },
    ],
    tabLabels: {
      status: 'Grace & Stats',
      quests: 'Oaths & Great Boss',
      dungeons: 'Fog Gates & Relics',
      legion: 'Spirit Ashes',
      shop: 'Merchant & Titles',
      replay: 'Sunday Replay',
    },
    presetAllies: [
      { name: 'Lone Wolf', origin: 'Steady Daily Focus', stat: 'AGI' },
      { name: 'Banished Knight Oleg', origin: 'Endurance Sessions', stat: 'STR' },
      { name: 'Latenna', origin: 'Precision Study', stat: 'INT' },
      { name: 'Black Knife Tiche', origin: 'Deadline Sprint', stat: 'LUK' },
      { name: 'Mimic Tear', origin: 'Consistent Habits', stat: 'VIT' },
    ],
    bossDefaults: {
      soloBossName: 'Malenia, Blade of Procrastination',
      soloRewardItem: 'Great Rune of Focus',
      squadName: 'Roundtable Hold',
      squadBossName: 'Radahn, Starscourge Exam',
    },
  },
  {
    id: 'cyberpunk',
    name: 'Cyberpunk Netrunner',
    osTitle: 'Netrunner Rig — Neural Overclock',
    vibe: 'Breach Protocols, RAM Overclock & Eddies',
    systemTag: '[ BREACH PROTOCOL ]',
    accentHex: '#EC4899',
    borderHex: 'rgba(236, 72, 153, 0.55)',
    currencyLabel: 'Eddies',
    stoneLabel: 'ICE Key',
    allyLabel: 'Daemon',
    allyPluralLabel: 'Daemon Deck',
    ranks: [
      { rank: 'Script Kiddie', title: 'Street Deck Rookie', minPomodoros: 0, badgeTone: 'neutral' },
      { rank: 'Runner', title: 'Sub-Net Intruder', minPomodoros: 10, badgeTone: 'neutral' },
      { rank: 'Fixer', title: 'Contract Specialist', minPomodoros: 50, badgeTone: 'info' },
      { rank: 'Breacher', title: 'Blackwall Diver', minPomodoros: 150, badgeTone: 'info' },
      { rank: 'Cyberdeck Ace', title: 'Overclock Architect', minPomodoros: 300, badgeTone: 'accent' },
      { rank: 'Legend', title: 'Afterlife Icon', minPomodoros: 500, badgeTone: 'warning' },
      { rank: 'Netrunner Legend', title: 'Ghost in the Grid', minPomodoros: 1000, badgeTone: 'danger' },
    ],
    tabLabels: {
      status: 'Cyberdeck & RAM',
      quests: 'Gigs & Mainframe',
      dungeons: 'Servers & Cyberware',
      legion: 'Daemon Deck',
      shop: 'Ripperdoc & Titles',
      replay: 'Sunday Replay',
    },
    presetAllies: [
      { name: 'Ping.exe', origin: 'Fast Task Triage', stat: 'AGI' },
      { name: 'Breach_v4', origin: 'Deep Coding Sprint', stat: 'INT' },
      { name: 'Firewall.sys', origin: 'Distraction Resistance', stat: 'VIT' },
      { name: 'Overclock.bin', origin: 'Long Focus Blocks', stat: 'STR' },
      { name: 'ZeroDay.ai', origin: 'Zero-Bug Streak', stat: 'LUK' },
    ],
    bossDefaults: {
      soloBossName: 'Arasaka Blackwall Audit',
      soloRewardItem: 'Militech Cyberdeck Mk.V',
      squadName: 'Afterlife Crew',
      squadBossName: 'Orbital Mainframe Raid',
    },
  },
  {
    id: 'minimal_rpg',
    name: 'Minimal RPG',
    osTitle: 'Focus RPG — Minimal Mode',
    vibe: 'Clean Focus XP, Quests & Subtle Rank Badges',
    systemTag: '[ RPG ]',
    accentHex: '#10B981',
    borderHex: 'rgba(16, 185, 129, 0.55)',
    currencyLabel: 'Credits',
    stoneLabel: 'Mastery Token',
    allyLabel: 'Companion',
    allyPluralLabel: 'Companions',
    ranks: [
      { rank: 'Lv.1', title: 'Novice', minPomodoros: 0, badgeTone: 'neutral' },
      { rank: 'Lv.2', title: 'Apprentice', minPomodoros: 10, badgeTone: 'neutral' },
      { rank: 'Lv.3', title: 'Practitioner', minPomodoros: 50, badgeTone: 'info' },
      { rank: 'Lv.4', title: 'Specialist', minPomodoros: 150, badgeTone: 'info' },
      { rank: 'Lv.5', title: 'Expert', minPomodoros: 300, badgeTone: 'accent' },
      { rank: 'Lv.6', title: 'Master', minPomodoros: 500, badgeTone: 'warning' },
      { rank: 'Grandmaster', title: 'Focus Grandmaster', minPomodoros: 1000, badgeTone: 'danger' },
    ],
    tabLabels: {
      status: 'Status & Stats',
      quests: 'Daily Quests & Goal',
      dungeons: 'Projects & Items',
      legion: 'Companions',
      shop: 'Rewards & Titles',
      replay: 'Sunday Replay',
    },
    presetAllies: [
      { name: 'Owl', origin: 'Deep Study & Reading', stat: 'INT' },
      { name: 'Fox', origin: 'Quick Task Switching', stat: 'AGI' },
      { name: 'Bear', origin: 'Long Focus Endurance', stat: 'STR' },
      { name: 'Turtle', origin: 'Steady Daily Habits', stat: 'VIT' },
      { name: 'Crane', origin: 'Calm Consistency', stat: 'LUK' },
    ],
    bossDefaults: {
      soloBossName: 'Weekly Capstone Goal',
      soloRewardItem: 'Golden Crest',
      squadName: 'Study Circle',
      squadBossName: 'Team Sprint Milestone',
    },
  },
] as const;

export interface SystemToastPayload {
  id: string;
  systemTag: string;
  headline: string;
  rewards: string[];
  accentHex: string;
}

export const GAME_MODE_EVENT = 'ff-game-mode-change';
export const SYSTEM_TOAST_EVENT = 'ff-system-toast';

const STORAGE_PREFIX = 'ff_game_mode_v1_';

/**
 * Canonical owner UID resolver used across all Study RPG, Hunter System,
 * and Game Mode components so every local store reads/writes the exact same key.
 * Precedence: firebaseUser.uid -> user.id -> 'usr_guest'
 */
export function resolveOwnerUid(
  firebaseUserUid?: string | null,
  userId?: string | null
): string {
  const fb = typeof firebaseUserUid === 'string' ? firebaseUserUid.trim() : '';
  if (fb) return fb;
  const u = typeof userId === 'string' ? userId.trim() : '';
  if (u) return u;
  return 'usr_guest';
}

export function createDefaultGameModeSettings(): GameModeSettings {
  return {
    gameModeEnabled: false,
    hasCompletedSetup: false,
    activeTheme: 'solo_leveling',
    immersionLevel: 'lite',
    trackXpWhileOff: false,
    academicTrackingEnabled: false,
    soundEnabled: false,
    updatedAt: new Date(0).toISOString(),
  };
}

export function loadGameModeSettings(uid: string | null | undefined): GameModeSettings {
  const defaults = createDefaultGameModeSettings();
  const key = `${STORAGE_PREFIX}${uid?.trim() || 'usr_guest'}`;
  try {
    if (typeof localStorage === 'undefined') return defaults;
    const raw = localStorage.getItem(key);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<GameModeSettings>;
    if (!parsed || typeof parsed !== 'object') return defaults;
    return {
      gameModeEnabled: parsed.gameModeEnabled === true,
      hasCompletedSetup: parsed.hasCompletedSetup === true,
      activeTheme:
        GAME_THEME_SKINS.some((s) => s.id === parsed.activeTheme)
          ? (parsed.activeTheme as GameThemeId)
          : 'solo_leveling',
      immersionLevel: parsed.immersionLevel === 'full' ? 'full' : 'lite',
      trackXpWhileOff: parsed.trackXpWhileOff === true,
      academicTrackingEnabled: parsed.academicTrackingEnabled === true,
      soundEnabled: parsed.soundEnabled === true,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : defaults.updatedAt,
    };
  } catch {
    return defaults;
  }
}

export function saveGameModeSettings(
  uid: string | null | undefined,
  next: GameModeSettings
): void {
  const key = `${STORAGE_PREFIX}${uid?.trim() || 'usr_guest'}`;
  const updated: GameModeSettings = {
    ...next,
    updatedAt: new Date().toISOString(),
  };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, JSON.stringify(updated));
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(GAME_MODE_EVENT, { detail: updated }));
    }
  } catch {
    // Ignore storage quota issues
  }
}

export function getThemeSkin(themeId: GameThemeId): GameThemeSkin {
  return GAME_THEME_SKINS.find((t) => t.id === themeId) ?? GAME_THEME_SKINS[0];
}

export function resolveThemeRank(
  totalPomodoros: number,
  ranks: readonly ThemeRankTier[]
): {
  current: ThemeRankTier;
  next: ThemeRankTier | null;
  progressPct: number;
} {
  let current = ranks[0];
  let next: ThemeRankTier | null = ranks[1] ?? null;
  for (let i = 0; i < ranks.length; i++) {
    if (totalPomodoros >= ranks[i].minPomodoros) {
      current = ranks[i];
      next = ranks[i + 1] ?? null;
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

export const HUNTER_ACADEMIC_EVENT_TYPES = new Set<string>([
  'STUDY_TOPIC_COMPLETED',
  'STUDY_TOPIC_REOPENED',
  'STUDY_REVISION_COMPLETED',
  'STUDY_GOAL_COMPLETED',
  'STUDY_SESSION_COMPLETED',
  'STUDY_STREAK_MILESTONE',
]);

export function isHunterAcademicEventType(eventType: string): boolean {
  return HUNTER_ACADEMIC_EVENT_TYPES.has(eventType);
}

export interface AcademicTrackingDecision {
  recordAcademicStats: boolean;
  awardAcademicXp: boolean;
  recordCombatProgression: boolean;
  showUiToast: boolean;
  reason:
    | 'game_mode_enabled'
    | 'track_xp_while_off'
    | 'academic_tracking_only'
    | 'academic_tracking_disabled';
}

/**
 * Independent Academic Tracking policy for Study RPG -> Hunter integration.
 * Keeps gameModeEnabled and trackXpWhileOff behavior unchanged for existing Hunter systems.
 *
 * When academicTrackingEnabled is ON (and Game Mode + trackXpWhileOff are OFF):
 * - recordAcademicStats = true
 * - awardAcademicXp = true (awards configured HUNTER_ACADEMIC_REWARDS only)
 * - recordCombatProgression = false (no combat XP, rank, coins, loot, or pomodoros)
 * - showUiToast = false
 */
export function shouldTrackAcademicEvent(
  settings: GameModeSettings
): AcademicTrackingDecision {
  if (settings.gameModeEnabled) {
    return {
      recordAcademicStats: true,
      awardAcademicXp: true,
      recordCombatProgression: true,
      showUiToast: true,
      reason: 'game_mode_enabled',
    };
  }
  if (settings.trackXpWhileOff) {
    return {
      recordAcademicStats: true,
      awardAcademicXp: true,
      recordCombatProgression: true,
      showUiToast: false,
      reason: 'track_xp_while_off',
    };
  }
  if (settings.academicTrackingEnabled === true) {
    return {
      recordAcademicStats: true,
      awardAcademicXp: true,
      recordCombatProgression: false,
      showUiToast: false,
      reason: 'academic_tracking_only',
    };
  }
  return {
    recordAcademicStats: false,
    awardAcademicXp: false,
    recordCombatProgression: false,
    showUiToast: false,
    reason: 'academic_tracking_disabled',
  };
}

export function shouldAwardGameEvent(settings: GameModeSettings): {
  recordState: boolean;
  showUiToast: boolean;
} {
  if (settings.gameModeEnabled) {
    return { recordState: true, showUiToast: true };
  }
  if (settings.trackXpWhileOff) {
    return { recordState: true, showUiToast: false };
  }
  return { recordState: false, showUiToast: false };
}

export function emitSystemToast(params: {
  themeId: GameThemeId;
  headline: string;
  rewards?: string[];
}): void {
  if (typeof window === 'undefined') return;
  const skin = getThemeSkin(params.themeId);
  const payload: SystemToastPayload = {
    id: `st_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    systemTag: skin.systemTag,
    headline: params.headline,
    rewards: params.rewards ?? [],
    accentHex: skin.accentHex,
  };
  window.dispatchEvent(new CustomEvent(SYSTEM_TOAST_EVENT, { detail: payload }));
}
