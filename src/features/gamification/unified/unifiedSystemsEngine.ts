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

import type { UnifiedCharacterProgress, UnifiedRankTierId } from './unifiedRpgTypes.ts';
import type { UnifiedRarity } from './unifiedAnimationQueue.ts';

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
  const available = state.skillPointsTotal - state.skillPointsSpent;
  if (available < node.costPoints) {
    return { status: 'insufficient_points', state, unlockedSkillIds };
  }
  return {
    status: 'unlocked',
    state: {
      ...state,
      skillPointsSpent: state.skillPointsSpent + node.costPoints,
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
