/**
 * FocusFlow Unified RPG — Connected Systems Engine (v0.2)
 *
 * Pure deterministic evaluators driven from the single `UnifiedCharacterProgress`:
 * - Multi-stage Achievement Evolution (permanent & idempotent)
 * - Quests (Daily / Weekly / Epic / Legendary / Hidden — never punitive)
 * - Boss & Promotion Trials (Academic / Combat / Supreme, 4 phases, save/resume)
 * - Dungeons (Normal / Elite / Hidden / Legendary / Infinite, floor persistence)
 * - Skill Tree (Academic / Combat / Ultimate, spends Skill Points only)
 * - Inventory & Cosmetic Equipment (zero XP multipliers)
 * - Theme Presentation Registry (5 worlds sharing identical state)
 */

import {
  C2_POLICY_C_MODEL_VERSION,
  type UnifiedActivityType,
  type UnifiedCharacterProgress,
  type UnifiedRankStageId,
  type UnifiedRankTierId,
} from './unifiedRpgTypes.ts';
import type { UnifiedRarity } from './unifiedAnimationQueue.ts';
import {
  buildC2LevelProgress,
  calculateUnifiedLevelProgress,
  computeRetroactiveSkillPoints,
} from './unifiedRpgEngine.ts';
import { DEFAULT_TIMEZONE, formatDateInTimezone } from '../../../lib/dateTime.ts';

// ── 1. Multi-stage Achievement Evolution ────────────────────────────────────

export interface AchievementEvolutionStage {
  stage: 1 | 2 | 3;
  name: string;
  threshold: number;
  rarity: UnifiedRarity;
  unlocksTitleId?: string;
}

export interface AchievementDefinition {
  id: string;
  category: 'academic' | 'combat' | 'rank' | 'milestone';
  title: string;
  metric: 'topicsMastered' | 'verifiedFocusSessions' | 'overallLevel' | 'tasksCompleted';
  stages: readonly AchievementEvolutionStage[];
}

export const CORE_ACHIEVEMENT_DEFINITIONS: readonly AchievementDefinition[] = [
  {
    id: 'ach_knowledge_seeker',
    category: 'academic',
    title: 'Knowledge Seeker',
    metric: 'topicsMastered',
    stages: [
      { stage: 1, name: 'Awakening', threshold: 1, rarity: 'common' },
      { stage: 2, name: 'Enlightened', threshold: 25, rarity: 'rare', unlocksTitleId: 'title_enlightened_scholar' },
      { stage: 3, name: 'Grandmaster', threshold: 100, rarity: 'legendary', unlocksTitleId: 'title_grandmaster_of_study' },
    ],
  },
  {
    id: 'ach_iron_focus',
    category: 'combat',
    title: 'Iron Focus',
    metric: 'verifiedFocusSessions',
    stages: [
      { stage: 1, name: 'Spark', threshold: 5, rarity: 'common' },
      { stage: 2, name: 'Disciplined', threshold: 50, rarity: 'epic', unlocksTitleId: 'title_keeper_of_focus' },
      { stage: 3, name: 'Unbroken', threshold: 200, rarity: 'divine', unlocksTitleId: 'title_focus_ascendant' },
    ],
  },
  {
    id: 'ach_ascendant_path',
    category: 'milestone',
    title: 'Ascendant Path',
    metric: 'overallLevel',
    stages: [
      { stage: 1, name: 'Initiated', threshold: 10, rarity: 'uncommon' },
      { stage: 2, name: 'Veteran', threshold: 50, rarity: 'epic' },
      { stage: 3, name: 'Sovereign', threshold: 150, rarity: 'mythic', unlocksTitleId: 'title_sovereign_ascendant' },
    ],
  },
];

export interface UnlockedAchievementStageRecord {
  achievementId: string;
  stage: 1 | 2 | 3;
  name: string;
  rarity: UnifiedRarity;
  unlocksTitleId?: string;
}

export function evaluateAchievements(
  state: UnifiedCharacterProgress,
  existingKeys: string[] = []
): {
  unlockedKeys: string[];
  newlyUnlocked: UnlockedAchievementStageRecord[];
} {
  const seen = new Set(existingKeys);
  const newlyUnlocked: UnlockedAchievementStageRecord[] = [];

  for (const def of CORE_ACHIEVEMENT_DEFINITIONS) {
    const value =
      def.metric === 'topicsMastered'
        ? state.branchStats.academic.topicsMastered
        : def.metric === 'verifiedFocusSessions'
        ? state.branchStats.combat.verifiedFocusSessions
        : def.metric === 'tasksCompleted'
        ? state.branchStats.combat.tasksCompleted
        : state.overallLevel;

    for (const s of def.stages) {
      const key = `${def.id}:stage_${s.stage}`;
      if (value >= s.threshold && !seen.has(key)) {
        seen.add(key);
        newlyUnlocked.push({
          achievementId: def.id,
          stage: s.stage,
          name: `${def.title} — ${s.name}`,
          rarity: s.rarity,
          unlocksTitleId: s.unlocksTitleId,
        });
      }
    }
  }

  return { unlockedKeys: Array.from(seen), newlyUnlocked };
}

// ── 2. Boss & 4-Phase Battle Engine ─────────────────────────────────────────

export type BossCategory = 'academic' | 'combat' | 'supreme';
export type BossPhase = 'awakening' | 'defense_break' | 'enrage' | 'final_awakening';

export interface BossBattleState {
  bossId: string;
  category: BossCategory;
  name: string;
  maxHp: number;
  currentHp: number;
  phase: BossPhase;
  defeated: boolean;
  appliedEventIds: string[];
}

export function resolveBossPhase(currentHp: number, maxHp: number): BossPhase {
  if (maxHp <= 0) return 'final_awakening';
  const ratio = currentHp / maxHp;
  if (ratio > 0.7) return 'awakening';
  if (ratio > 0.4) return 'defense_break';
  if (ratio > 0.1) return 'enrage';
  return 'final_awakening';
}

export function applyBossDamageOnce(
  boss: BossBattleState,
  eventId: string,
  damage: number
): { status: 'damaged' | 'defeated' | 'duplicate' | 'invalid'; boss: BossBattleState } {
  const safeDamage = Math.floor(Number.isFinite(damage) ? damage : 0);
  if (!eventId.trim() || safeDamage <= 0) return { status: 'invalid', boss };
  if (boss.appliedEventIds.includes(eventId)) return { status: 'duplicate', boss };
  if (boss.defeated) return { status: 'duplicate', boss };

  const nextHp = Math.max(0, boss.currentHp - safeDamage);
  const defeated = nextHp === 0;
  const nextBoss: BossBattleState = {
    ...boss,
    currentHp: nextHp,
    phase: resolveBossPhase(nextHp, boss.maxHp),
    defeated,
    appliedEventIds: [eventId, ...boss.appliedEventIds].slice(0, 500),
  };

  return { status: defeated ? 'defeated' : 'damaged', boss: nextBoss };
}

// ── 3. Dungeon Floor Persistence ────────────────────────────────────────────

export type DungeonTier = 'normal' | 'elite' | 'hidden' | 'legendary' | 'infinite';

export interface DungeonProgressState {
  dungeonId: string;
  tier: DungeonTier;
  currentFloor: number;
  maxClearedFloor: number;
  clearedEventIds: string[];
}

export function advanceDungeonFloorOnce(
  dungeon: DungeonProgressState,
  eventId: string
): { status: 'advanced' | 'duplicate'; dungeon: DungeonProgressState } {
  if (!eventId.trim() || dungeon.clearedEventIds.includes(eventId)) {
    return { status: 'duplicate', dungeon };
  }
  const nextFloor = dungeon.currentFloor + 1;
  return {
    status: 'advanced',
    dungeon: {
      ...dungeon,
      currentFloor: nextFloor,
      maxClearedFloor: Math.max(dungeon.maxClearedFloor, dungeon.currentFloor),
      clearedEventIds: [eventId, ...dungeon.clearedEventIds].slice(0, 500),
    },
  };
}

// ── 4. Skill Tree (Spends Skill Points Only — Zero XP Multipliers) ────────────

export type SkillBranch = 'academic' | 'combat' | 'ultimate';

export interface SkillNodeSpec {
  id: string;
  branch: SkillBranch;
  name: string;
  costPoints: number;
  rarity: 'common' | 'rare' | 'epic' | 'legendary';
  requiresSkillId?: string;
}

export const CORE_SKILL_TREE: readonly SkillNodeSpec[] = [
  { id: 'skill_acad_recall', branch: 'academic', name: 'Spaced Recall Insight', costPoints: 1, rarity: 'common' },
  { id: 'skill_acad_synthesis', branch: 'academic', name: 'Deep Synthesis', costPoints: 2, rarity: 'rare', requiresSkillId: 'skill_acad_recall' },
  { id: 'skill_combat_tempo', branch: 'combat', name: 'Steady Tempo', costPoints: 1, rarity: 'common' },
  { id: 'skill_combat_endurance', branch: 'combat', name: 'Focus Endurance', costPoints: 2, rarity: 'rare', requiresSkillId: 'skill_combat_tempo' },
  { id: 'skill_ult_sovereign', branch: 'ultimate', name: 'Sovereign Resolve', costPoints: 3, rarity: 'legendary', requiresSkillId: 'skill_acad_synthesis' },
];

export interface SkillEffectSummary {
  academicBossDamageBonus: number;
  combatBossDamageBonus: number;
  relicDropBonusPct: number;
  hasSovereignAura: boolean;
  /** Enforced invariant: skills never multiply Overall XP or Coins. */
  xpMultiplier: 0;
  activeEffectLabels: string[];
}

/**
 * Resolves actual deterministic gameplay effects from unlocked Skill Tree nodes.
 * Never multiplies Overall XP or Coins (prevents farming / economy inflation).
 */
export function resolveUnlockedSkillEffects(
  unlockedSkillIds: readonly string[]
): SkillEffectSummary {
  const unlocked = new Set(unlockedSkillIds);
  let academicBossDamageBonus = 0;
  let combatBossDamageBonus = 0;
  let relicDropBonusPct = 0;
  let hasSovereignAura = false;
  const activeEffectLabels: string[] = [];

  if (unlocked.has('skill_acad_recall')) {
    academicBossDamageBonus += 2;
    activeEffectLabels.push('+2 Academic Boss Damage');
  }
  if (unlocked.has('skill_acad_synthesis')) {
    academicBossDamageBonus += 4;
    relicDropBonusPct += 5;
    activeEffectLabels.push('+4 Academic Boss Damage, +5% Relic Find');
  }
  if (unlocked.has('skill_combat_tempo')) {
    combatBossDamageBonus += 2;
    activeEffectLabels.push('+2 Combat Boss Damage');
  }
  if (unlocked.has('skill_combat_endurance')) {
    combatBossDamageBonus += 4;
    relicDropBonusPct += 5;
    activeEffectLabels.push('+4 Combat Boss Damage, +5% Relic Find');
  }
  if (unlocked.has('skill_ult_sovereign')) {
    academicBossDamageBonus += 5;
    combatBossDamageBonus += 5;
    hasSovereignAura = true;
    activeEffectLabels.push('+5 All Boss Damage & Sovereign Aura');
  }

  return {
    academicBossDamageBonus,
    combatBossDamageBonus,
    relicDropBonusPct,
    hasSovereignAura,
    xpMultiplier: 0,
    activeEffectLabels,
  };
}

export function unlockSkillNode(
  state: UnifiedCharacterProgress,
  unlockedSkillIds: string[],
  skillId: string
): {
  status: 'unlocked' | 'already_unlocked' | 'missing_dependency' | 'insufficient_points' | 'not_found';
  state: UnifiedCharacterProgress;
  unlockedSkillIds: string[];
} {
  const node = CORE_SKILL_TREE.find((n) => n.id === skillId);
  if (!node) return { status: 'not_found', state, unlockedSkillIds };
  if (unlockedSkillIds.includes(node.id)) return { status: 'already_unlocked', state, unlockedSkillIds };
  if (node.requiresSkillId && !unlockedSkillIds.includes(node.requiresSkillId)) {
    return { status: 'missing_dependency', state, unlockedSkillIds };
  }
  const levelInfo =
    state.progressionModelVersion === C2_POLICY_C_MODEL_VERSION
      ? buildC2LevelProgress(state)
      : calculateUnifiedLevelProgress(state.overallXp);
  const effectiveTotal = Math.max(
    0,
    Math.floor(Number.isFinite(state.skillPointsTotal) ? state.skillPointsTotal : 0),
    computeRetroactiveSkillPoints(levelInfo.overallLevel)
  );
  const safeSpent = Math.max(
    0,
    Math.floor(Number.isFinite(state.skillPointsSpent) ? state.skillPointsSpent : 0)
  );
  const available = Math.max(0, effectiveTotal - safeSpent);
  if (available < node.costPoints) {
    return { status: 'insufficient_points', state, unlockedSkillIds };
  }
  return {
    status: 'unlocked',
    state: {
      ...state,
      skillPointsTotal: effectiveTotal,
      skillPointsSpent: safeSpent + node.costPoints,
    },
    unlockedSkillIds: [...unlockedSkillIds, node.id],
  };
}

// ── 5. Theme Presentation Registry (5 Worlds, Shared Progression State) ─────

export interface ThemeQuestPresentation {
  worldId: string;
  questBoardLabel: string;
  /** Original theme-inspired rank labels mapped to canonical tiers (not claimed as official canon). */
  tierDisplayNames: Record<UnifiedRankTierId, string>;
  usesOriginalInspiredLabels: boolean;
}

export const UNIFIED_THEME_PRESENTATION: Record<string, ThemeQuestPresentation> = {
  solo_leveling: {
    worldId: 'solo_leveling',
    questBoardLabel: 'Shadow Training Mission',
    usesOriginalInspiredLabels: true,
    tierDisplayNames: {
      E: 'E-Rank Hunter',
      D: 'D-Rank Hunter',
      C: 'C-Rank Hunter',
      B: 'B-Rank Hunter',
      A: 'A-Rank Hunter',
      S: 'S-Rank Hunter',
      MONARCH: 'Shadow Monarch',
    },
  },
  jujutsu_kaisen: {
    worldId: 'jujutsu_kaisen',
    questBoardLabel: 'Cursed Energy Training',
    usesOriginalInspiredLabels: true,
    tierDisplayNames: {
      E: 'Grade 4 Sorcerer',
      D: 'Grade 3 Sorcerer',
      C: 'Semi-Grade 2',
      B: 'Grade 2 Sorcerer',
      A: 'Grade 1 Sorcerer',
      S: 'Special Grade',
      MONARCH: 'Honored Sovereign',
    },
  },
  cyberpunk: {
    worldId: 'cyberpunk',
    questBoardLabel: 'Night City Contract',
    usesOriginalInspiredLabels: true,
    tierDisplayNames: {
      E: 'Street Rookie',
      D: 'Grid Runner',
      C: 'Cipher Agent',
      B: 'Chrome Operative',
      A: 'Netrunner Elite',
      S: 'Apex Legend',
      MONARCH: 'Cyber Monarch',
    },
  },
  soulsborne: {
    worldId: 'soulsborne',
    questBoardLabel: "Tarnished's Trial",
    usesOriginalInspiredLabels: true,
    tierDisplayNames: {
      E: 'Ashen Pilgrim',
      D: 'Vow Bearer',
      C: 'Knight Errant',
      B: 'Champion of Grace',
      A: 'Keeper of Embers',
      S: 'Demigod Challenger',
      MONARCH: 'Elden Sovereign',
    },
  },
  minimal_rpg: {
    worldId: 'minimal_rpg',
    questBoardLabel: 'Daily Discipline Quest',
    usesOriginalInspiredLabels: true,
    tierDisplayNames: {
      E: 'Novice',
      D: 'Apprentice',
      C: 'Adept',
      B: 'Vanguard',
      A: 'Master',
      S: 'Grandmaster',
      MONARCH: 'Sovereign',
    },
  },
};

const SUBSTAGE_SUFFIX: Record<UnifiedRankStageId, string> = {
  E_MINUS: '−', E: '', E_PLUS: '+',
  D_MINUS: '−', D: '', D_PLUS: '+',
  C_MINUS: '−', C: '', C_PLUS: '+',
  B_MINUS: '−', B: '', B_PLUS: '+',
  A_MINUS: '−', A: '', A_PLUS: '+',
  S_MINUS: '−', S: '', S_PLUS: '+',
  MONARCH_I: 'I', MONARCH_II: 'II', MONARCH_III: 'III',
};

const STAGE_TO_TIER: Record<UnifiedRankStageId, UnifiedRankTierId> = {
  E_MINUS: 'E', E: 'E', E_PLUS: 'E',
  D_MINUS: 'D', D: 'D', D_PLUS: 'D',
  C_MINUS: 'C', C: 'C', C_PLUS: 'C',
  B_MINUS: 'B', B: 'B', B_PLUS: 'B',
  A_MINUS: 'A', A: 'A', A_PLUS: 'A',
  S_MINUS: 'S', S: 'S', S_PLUS: 'S',
  MONARCH_I: 'MONARCH', MONARCH_II: 'MONARCH', MONARCH_III: 'MONARCH',
};

const TIER_TO_ARTWORK_RANK_ID: Record<UnifiedRankTierId, string> = {
  E: 'tier_0',
  D: 'tier_1',
  C: 'tier_2',
  B: 'tier_3',
  A: 'tier_4',
  S: 'tier_5',
  MONARCH: 'tier_6',
};

const TIER_TO_ORDER: Record<UnifiedRankTierId, number> = {
  E: 1,
  D: 2,
  C: 3,
  B: 4,
  A: 5,
  S: 6,
  MONARCH: 7,
};

/**
 * Explicitly maps any of the 21 canonical Unified stages to its exact tier
 * artwork slot (`tier_0`..`tier_6`) and WebP path across all 5 worlds.
 * Never guesses from display labels and never silently falls back to E-Rank.
 */
export function resolveUnifiedStageArtwork(
  worldId: string,
  stageId: UnifiedRankStageId
): {
  tierId: UnifiedRankTierId;
  artworkRankId: string;
  tierOrder: number;
  substageLabel: string;
  displayLabel: string;
} {
  const tierId = STAGE_TO_TIER[stageId];
  const artworkRankId = TIER_TO_ARTWORK_RANK_ID[tierId];
  const tierOrder = TIER_TO_ORDER[tierId];
  const substageLabel = SUBSTAGE_SUFFIX[stageId] || 'Base';
  const displayLabel = getUnifiedStageDisplayLabel(worldId, stageId);
  return {
    tierId,
    artworkRankId,
    tierOrder,
    substageLabel,
    displayLabel,
  };
}

/**
 * Resolves a distinct, original theme-inspired display label for EVERY one of the
 * 21 canonical stages across all 5 supported worlds (never claimed as official canon).
 */
export function getUnifiedStageDisplayLabel(
  worldId: string,
  stageId: UnifiedRankStageId
): string {
  const theme = UNIFIED_THEME_PRESENTATION[worldId] || UNIFIED_THEME_PRESENTATION.solo_leveling;
  const tierId = STAGE_TO_TIER[stageId];
  const baseName = theme.tierDisplayNames[tierId];
  const suffix = SUBSTAGE_SUFFIX[stageId];
  if (!suffix) return baseName;
  if (tierId === 'MONARCH') return `${baseName} ${suffix}`;
  return `${baseName} (${suffix})`;
}

// ── 6. Unified Quest Engine (Verified vs Self-Reported Personal Separation) ──

export type UnifiedQuestCadence = 'daily' | 'weekly' | 'personal' | 'epic' | 'legendary' | 'hidden';
export type UnifiedQuestStatus = 'active' | 'completed' | 'claimed' | 'expired';
export type UnifiedQuestCategory =
  | 'focus'
  | 'study'
  | 'tasks'
  | 'habits'
  | 'finance'
  | 'health'
  | 'weekly'
  | 'personal';

export interface UnifiedQuestDefinition {
  id: string;
  cadence: UnifiedQuestCadence;
  category?: UnifiedQuestCategory;
  title: string;
  description: string;
  target: number;
  /** Verified quests may grant Overall XP / Coins. Self-reported personal quests MUST NOT mint verified XP. */
  verificationSource: 'verified_event' | 'self_reported';
  /** Declarative list of verified UnifiedActivityType events that advance this quest. */
  eventTypes?: readonly UnifiedActivityType[];
  rewardCoins: number;
  rewardXp: number;
  hiddenUntilUnlocked?: boolean;
}

export interface UnifiedQuestProgressEntry {
  questId: string;
  progress: number;
  status: UnifiedQuestStatus;
  periodKey?: string;
  claimedEventId?: string;
  appliedEventIds: string[];
  updatedAt: string;
}

export function getQuestPeriodKey(
  cadence: UnifiedQuestCadence,
  nowIso = new Date().toISOString(),
  timezone = DEFAULT_TIMEZONE
): string {
  const parsed = new Date(nowIso);
  const dt = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const safeTz = timezone?.trim() || DEFAULT_TIMEZONE;
  const dateStr = formatDateInTimezone(dt, safeTz);
  if (cadence === 'daily') return dateStr;
  if (cadence === 'weekly') {
    const [y, m, d] = dateStr.split('-').map(Number);
    const tmp = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
    const dayNum = tmp.getUTCDay() || 7;
    tmp.setUTCDate(tmp.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil(((tmp.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
    return `${tmp.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
  }
  return 'lifetime';
}

export function normalizeQuestEntryForPeriod(
  def: UnifiedQuestDefinition,
  entry: UnifiedQuestProgressEntry | undefined,
  nowIso = new Date().toISOString(),
  timezone = DEFAULT_TIMEZONE
): UnifiedQuestProgressEntry | undefined {
  if (!entry) return undefined;
  if (def.cadence !== 'daily' && def.cadence !== 'weekly') return entry;
  const currentPeriod = getQuestPeriodKey(def.cadence, nowIso, timezone);
  const entryPeriod =
    entry.periodKey || getQuestPeriodKey(def.cadence, entry.updatedAt || nowIso, timezone);
  if (entryPeriod === currentPeriod) {
    return entry.periodKey ? entry : { ...entry, periodKey: currentPeriod };
  }
  // New day or ISO week started in user's configured timezone — reset recurring quest cleanly
  return {
    questId: def.id,
    progress: 0,
    status: 'active',
    periodKey: currentPeriod,
    appliedEventIds: [],
    updatedAt: nowIso,
  };
}

export const CORE_UNIFIED_QUESTS: readonly UnifiedQuestDefinition[] = [
  {
    id: 'q_daily_focus_1',
    cadence: 'daily',
    category: 'focus',
    title: 'Complete 2 Verified Focus Sessions',
    description: 'Finish two live Pomodoro/focus sessions to build daily momentum.',
    target: 2,
    verificationSource: 'verified_event',
    eventTypes: ['VERIFIED_FOCUS_SESSION_COMPLETED'],
    rewardCoins: 30,
    rewardXp: 0, // XP comes strictly from the source activity event (no double-mint)
  },
  {
    id: 'q_daily_topic_1',
    cadence: 'daily',
    category: 'study',
    title: 'Master 1 Study Topic',
    description: 'Persist mastery of one Study OS syllabus topic.',
    target: 1,
    verificationSource: 'verified_event',
    eventTypes: ['STUDY_TOPIC_MASTERED'],
    rewardCoins: 25,
    rewardXp: 0,
  },
  {
    id: 'q_daily_tasks_3',
    cadence: 'daily',
    category: 'tasks',
    title: 'Complete 3 Tasks',
    description: 'Complete three verified tasks owned by your account today.',
    target: 3,
    verificationSource: 'verified_event',
    eventTypes: ['TASK_COMPLETED'],
    rewardCoins: 15,
    rewardXp: 0,
  },
  {
    id: 'q_daily_habits_3',
    cadence: 'daily',
    category: 'habits',
    title: 'Build Your Habit Rhythm',
    description: 'Complete three distinct verified habit check-ins today.',
    target: 3,
    verificationSource: 'verified_event',
    eventTypes: ['HABIT_COMPLETED'],
    rewardCoins: 15,
    rewardXp: 0,
  },
  {
    id: 'q_weekly_consistency_5',
    cadence: 'weekly',
    category: 'weekly',
    title: 'Weekly Focus Vanguard',
    description: 'Complete 5 verified focus or study sessions this week.',
    target: 5,
    verificationSource: 'verified_event',
    eventTypes: ['VERIFIED_FOCUS_SESSION_COMPLETED', 'VERIFIED_STUDY_SESSION_COMPLETED'],
    rewardCoins: 90,
    rewardXp: 0,
  },
  {
    id: 'q_personal_journal',
    cadence: 'personal',
    category: 'personal',
    title: 'Personal Daily Reflection',
    description: 'Self-reported reflection check-in (tracks habit only — mints 0 verified XP).',
    target: 1,
    verificationSource: 'self_reported',
    rewardCoins: 0,
    rewardXp: 0,
  },
];

export function advanceUnifiedQuestOnce(
  def: UnifiedQuestDefinition,
  entry: UnifiedQuestProgressEntry | undefined,
  eventId: string,
  delta: number,
  nowIso = new Date().toISOString(),
  timezone = DEFAULT_TIMEZONE
): { status: 'updated' | 'completed' | 'duplicate' | 'already_claimed'; entry: UnifiedQuestProgressEntry } {
  const periodKey = getQuestPeriodKey(def.cadence, nowIso, timezone);
  const normalized = normalizeQuestEntryForPeriod(def, entry, nowIso, timezone);
  const current: UnifiedQuestProgressEntry = normalized ?? {
    questId: def.id,
    progress: 0,
    status: 'active',
    periodKey,
    appliedEventIds: [],
    updatedAt: nowIso,
  };
  if (current.status === 'claimed') {
    return { status: 'already_claimed', entry: current };
  }
  if (!eventId.trim() || current.appliedEventIds.includes(eventId) || delta <= 0) {
    return { status: 'duplicate', entry: current };
  }
  const nextProgress = Math.min(def.target, current.progress + Math.floor(delta));
  const nextStatus: UnifiedQuestStatus = nextProgress >= def.target ? 'completed' : 'active';
  return {
    status: nextStatus === 'completed' ? 'completed' : 'updated',
    entry: {
      ...current,
      periodKey,
      progress: nextProgress,
      status: nextStatus,
      appliedEventIds: [eventId, ...current.appliedEventIds].slice(0, 200),
      updatedAt: nowIso,
    },
  };
}

export function claimUnifiedQuestRewardOnce(
  def: UnifiedQuestDefinition,
  entry: UnifiedQuestProgressEntry,
  claimEventId: string,
  nowIso = new Date().toISOString(),
  timezone = DEFAULT_TIMEZONE
): {
  status: 'claimed' | 'not_ready' | 'already_claimed' | 'self_reported_no_verified_reward';
  entry: UnifiedQuestProgressEntry;
  coinsAwarded: number;
  xpAwarded: number;
} {
  const normalized = normalizeQuestEntryForPeriod(def, entry, nowIso, timezone) ?? entry;
  if (normalized.status === 'claimed') {
    return { status: 'already_claimed', entry: normalized, coinsAwarded: 0, xpAwarded: 0 };
  }
  if (normalized.progress < def.target || normalized.status !== 'completed') {
    return { status: 'not_ready', entry: normalized, coinsAwarded: 0, xpAwarded: 0 };
  }
  const claimedEntry: UnifiedQuestProgressEntry = {
    ...normalized,
    status: 'claimed',
    claimedEventId: claimEventId,
    updatedAt: nowIso,
  };
  if (def.verificationSource === 'self_reported') {
    return {
      status: 'self_reported_no_verified_reward',
      entry: claimedEntry,
      coinsAwarded: 0,
      xpAwarded: 0,
    };
  }
  return {
    status: 'claimed',
    entry: claimedEntry,
    coinsAwarded: Math.max(0, def.rewardCoins),
    xpAwarded: Math.max(0, def.rewardXp),
  };
}

// ── 7. Inventory & Equipment State Machine (Cosmetic-First, 0 XP Multiplier) ─

export type EquipmentSlot = 'skin' | 'frame' | 'nameplate' | 'aura' | 'decoration' | 'relic';

export interface UnifiedInventoryState {
  ownedItemIds: string[];
  equippedBySlot: Partial<Record<EquipmentSlot, string>>;
}

export function createDefaultInventoryState(ownedItemIds: string[] = []): UnifiedInventoryState {
  return {
    ownedItemIds: Array.from(new Set(ownedItemIds)),
    equippedBySlot: {},
  };
}

export function equipInventoryItem(
  inventory: UnifiedInventoryState,
  slot: EquipmentSlot,
  itemId: string
): { status: 'equipped' | 'not_owned'; inventory: UnifiedInventoryState } {
  if (!inventory.ownedItemIds.includes(itemId)) {
    return { status: 'not_owned', inventory };
  }
  return {
    status: 'equipped',
    inventory: {
      ...inventory,
      equippedBySlot: {
        ...inventory.equippedBySlot,
        [slot]: itemId,
      },
    },
  };
}

export function unequipInventorySlot(
  inventory: UnifiedInventoryState,
  slot: EquipmentSlot
): UnifiedInventoryState {
  const next = { ...inventory.equippedBySlot };
  delete next[slot];
  return {
    ...inventory,
    equippedBySlot: next,
  };
}
