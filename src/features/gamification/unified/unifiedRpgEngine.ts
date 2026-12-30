/**
 * FocusFlow Unified RPG — Pure Core Engine (Phase 2A)
 *
 * Implements the approved Option A XP curve:
 * - Levels 1..10 match legacy `xp-calculator.ts` verbatim (`500 + (L-1) * 250`, Lv 10 = 13,500 XP)
 * - Levels 11+ scale smoothly and gently (`2750 + (L-10) * 60` per level) so multi-year
 *   progression through all 21 Rank stages remains challenging yet realistically achievable.
 * - Infinite Level continues forever past Monarch III.
 * - Zero destructive changes, zero Firestore calls, zero XP multipliers or demotions.
 */

import type {
  UnifiedActivityEvent,
  UnifiedActivityPolicy,
  UnifiedApplyResult,
  UnifiedCharacterProgress,
  UnifiedLevelProgress,
  UnifiedRankResolution,
  UnifiedRankStageId,
  UnifiedRankStageSpec,
} from './unifiedRpgTypes.ts';
import {
  CUSTOM_WORKOUT_RATES,
  PRESET_WORKOUT_XP,
  STREAK_REWARDS,
  UNIFIED_EXTRA_XP_REWARDS,
  XP_REWARDS,
} from '../reward-config.ts';
import { calculateFocusSessionXP, calculateStudySessionXP } from '../xp-calculator.ts';

const RECENT_EVENT_LIMIT = 500;
const CURVE_BASE_GAP = 100;
const CURVE_LINEAR_STEP = 25;
const CURVE_QUADRATIC_DIVISOR = 12;
const CUMULATIVE_XP_CACHE: number[] = [0, 0];

/**
 * Canonical 21-stage Rank ladder (7 tiers × 3 substages).
 * Theme universes translate `defaultLabel` / artwork while preserving `id`.
 */
export const UNIFIED_RANK_STAGES: readonly UnifiedRankStageSpec[] = [
  { id: 'E_MINUS', tierId: 'E', stageOrder: 1, substage: 1, defaultLabel: 'E−', minLevel: 1, minAcademicCount: 0, minCombatCount: 0, trialRequired: false },
  { id: 'E', tierId: 'E', stageOrder: 2, substage: 2, defaultLabel: 'E', minLevel: 4, minAcademicCount: 2, minCombatCount: 2, trialRequired: false },
  { id: 'E_PLUS', tierId: 'E', stageOrder: 3, substage: 3, defaultLabel: 'E+', minLevel: 8, minAcademicCount: 5, minCombatCount: 5, trialRequired: true },

  { id: 'D_MINUS', tierId: 'D', stageOrder: 4, substage: 1, defaultLabel: 'D−', minLevel: 12, minAcademicCount: 10, minCombatCount: 10, trialRequired: false },
  { id: 'D', tierId: 'D', stageOrder: 5, substage: 2, defaultLabel: 'D', minLevel: 18, minAcademicCount: 18, minCombatCount: 18, trialRequired: false },
  { id: 'D_PLUS', tierId: 'D', stageOrder: 6, substage: 3, defaultLabel: 'D+', minLevel: 26, minAcademicCount: 28, minCombatCount: 28, trialRequired: true },

  { id: 'C_MINUS', tierId: 'C', stageOrder: 7, substage: 1, defaultLabel: 'C−', minLevel: 35, minAcademicCount: 40, minCombatCount: 40, trialRequired: false },
  { id: 'C', tierId: 'C', stageOrder: 8, substage: 2, defaultLabel: 'C', minLevel: 45, minAcademicCount: 55, minCombatCount: 55, trialRequired: false },
  { id: 'C_PLUS', tierId: 'C', stageOrder: 9, substage: 3, defaultLabel: 'C+', minLevel: 55, minAcademicCount: 70, minCombatCount: 70, trialRequired: true },

  { id: 'B_MINUS', tierId: 'B', stageOrder: 10, substage: 1, defaultLabel: 'B−', minLevel: 68, minAcademicCount: 90, minCombatCount: 90, trialRequired: false },
  { id: 'B', tierId: 'B', stageOrder: 11, substage: 2, defaultLabel: 'B', minLevel: 82, minAcademicCount: 115, minCombatCount: 115, trialRequired: false },
  { id: 'B_PLUS', tierId: 'B', stageOrder: 12, substage: 3, defaultLabel: 'B+', minLevel: 96, minAcademicCount: 140, minCombatCount: 140, trialRequired: true },

  { id: 'A_MINUS', tierId: 'A', stageOrder: 13, substage: 1, defaultLabel: 'A−', minLevel: 112, minAcademicCount: 170, minCombatCount: 170, trialRequired: false },
  { id: 'A', tierId: 'A', stageOrder: 14, substage: 2, defaultLabel: 'A', minLevel: 130, minAcademicCount: 205, minCombatCount: 205, trialRequired: false },
  { id: 'A_PLUS', tierId: 'A', stageOrder: 15, substage: 3, defaultLabel: 'A+', minLevel: 150, minAcademicCount: 245, minCombatCount: 245, trialRequired: true },

  { id: 'S_MINUS', tierId: 'S', stageOrder: 16, substage: 1, defaultLabel: 'S−', minLevel: 172, minAcademicCount: 290, minCombatCount: 290, trialRequired: false },
  { id: 'S', tierId: 'S', stageOrder: 17, substage: 2, defaultLabel: 'S', minLevel: 196, minAcademicCount: 340, minCombatCount: 340, trialRequired: false },
  { id: 'S_PLUS', tierId: 'S', stageOrder: 18, substage: 3, defaultLabel: 'S+', minLevel: 222, minAcademicCount: 400, minCombatCount: 400, trialRequired: true },

  { id: 'MONARCH_I', tierId: 'MONARCH', stageOrder: 19, substage: 1, defaultLabel: 'Monarch I', minLevel: 251, minAcademicCount: 475, minCombatCount: 475, trialRequired: false },
  { id: 'MONARCH_II', tierId: 'MONARCH', stageOrder: 20, substage: 2, defaultLabel: 'Monarch II', minLevel: 290, minAcademicCount: 560, minCombatCount: 560, trialRequired: false },
  { id: 'MONARCH_III', tierId: 'MONARCH', stageOrder: 21, substage: 3, defaultLabel: 'Monarch III', minLevel: 335, minAcademicCount: 650, minCombatCount: 650, trialRequired: true },
];

export function getUnifiedXpForLevelGap(level: number): number {
  const safeLevel = Math.max(1, Math.floor(Number.isFinite(level) ? level : 1));
  const offset = safeLevel - 1;
  return CURVE_BASE_GAP + CURVE_LINEAR_STEP * offset + Math.floor((offset * offset) / CURVE_QUADRATIC_DIVISOR);
}

export function getUnifiedTotalXpForLevel(level: number): number {
  const safeLevel = Math.max(1, Math.floor(Number.isFinite(level) ? level : 1));
  if (safeLevel <= 1) return 0;

  while (CUMULATIVE_XP_CACHE.length <= safeLevel) {
    const prevLevel = CUMULATIVE_XP_CACHE.length - 1;
    CUMULATIVE_XP_CACHE.push(CUMULATIVE_XP_CACHE[prevLevel] + getUnifiedXpForLevelGap(prevLevel));
  }
  return CUMULATIVE_XP_CACHE[safeLevel];
}

export function computeDynamicHabitDailyXp(completedCount: number): number {
  const H = Math.max(0, Math.floor(Number.isFinite(completedCount) ? completedCount : 0));
  return Math.min(UNIFIED_EXTRA_XP_REWARDS.habit_completion * H, UNIFIED_EXTRA_XP_REWARDS.habit_daily_cap);
}

export function computeDynamicHabitPerHabitXp(completedCount: number): number {
  const H = Math.max(0, Math.floor(Number.isFinite(completedCount) ? completedCount : 0));
  if (H <= 0) return 0;
  return Math.min(UNIFIED_EXTRA_XP_REWARDS.habit_completion, UNIFIED_EXTRA_XP_REWARDS.habit_daily_cap / H);
}

export type PresetWorkoutCategory = keyof typeof PRESET_WORKOUT_XP;
export type CustomWorkoutExerciseKey = keyof typeof CUSTOM_WORKOUT_RATES;

export function computePresetWorkoutXp(
  category: PresetWorkoutCategory,
  allRequiredExercisesCompleted: boolean
): number {
  if (!allRequiredExercisesCompleted) return 0;
  return PRESET_WORKOUT_XP[category] ?? 0;
}

export function computeCustomWorkoutXp(
  completedUnits: Array<{ exercise: CustomWorkoutExerciseKey; units: number }>
): number {
  let rawSum = 0;
  for (const item of completedUnits) {
    const units = Number.isFinite(item.units) ? Math.max(0, item.units) : 0;
    const rate = CUSTOM_WORKOUT_RATES[item.exercise] ?? 0;
    rawSum += units * rate;
  }
  return Math.round(rawSum);
}

export function applyHealthXpCap(
  grossHealthXp: number,
  usedTodayHealthXp: number,
  dailyCap = UNIFIED_EXTRA_XP_REWARDS.health_daily_cap
): { awardedXp: number; capDeduction: number } {
  const safeGross = Math.max(0, Math.floor(Number.isFinite(grossHealthXp) ? grossHealthXp : 0));
  const safeUsed = Math.max(0, Math.floor(Number.isFinite(usedTodayHealthXp) ? usedTodayHealthXp : 0));
  const remaining = Math.max(0, dailyCap - safeUsed);
  const awardedXp = Math.min(safeGross, remaining);
  return { awardedXp, capDeduction: Math.max(0, safeGross - awardedXp) };
}

export function applyDoubleXpSplit(
  eligibleActiveMinutes: number,
  remainingBoostMinutes: number
): { xp: number; consumedBoostMinutes: number } {
  const safeMins = Math.max(0, Math.floor(Number.isFinite(eligibleActiveMinutes) ? eligibleActiveMinutes : 0));
  const safeBoost = Math.max(0, Math.floor(Number.isFinite(remainingBoostMinutes) ? remainingBoostMinutes : 0));
  const boostedMins = Math.min(safeMins, safeBoost);
  const normalMins = safeMins - boostedMins;
  return {
    xp: boostedMins * 2 + normalMins,
    consumedBoostMinutes: boostedMins,
  };
}

export function calculateUnifiedLevelProgress(overallXp: number): UnifiedLevelProgress {
  const safeXp = Math.max(0, Math.floor(Number.isFinite(overallXp) ? overallXp : 0));

  // O(log L) binary search instead of linear loop from Level 1 (exact integer equivalence)
  let low = 1;
  let high = 16;
  while (getUnifiedTotalXpForLevel(high) <= safeXp && high < 100_000) {
    high *= 2;
  }
  while (low < high) {
    const mid = Math.floor((low + high + 1) / 2);
    if (getUnifiedTotalXpForLevel(mid) <= safeXp) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }

  const level = low;
  const levelStartXp = getUnifiedTotalXpForLevel(level);
  const levelXpRequired = getUnifiedXpForLevelGap(level);
  const nextLevelXp = levelStartXp + levelXpRequired;
  const currentLevelXp = safeXp - levelStartXp;
  const progressPercent = Math.min(
    100,
    Math.max(0, Math.round((currentLevelXp / levelXpRequired) * 1000) / 10)
  );
  return {
    overallXp: safeXp,
    overallLevel: level,
    levelStartXp,
    nextLevelXp,
    levelXpRequired,
    currentLevelXp,
    progressPercent,
  };
}

export function computeRetroactiveSkillPoints(overallLevel: number): number {
  const safeLevel = Math.max(1, Math.floor(Number.isFinite(overallLevel) ? overallLevel : 1));
  return Math.floor(safeLevel / 2);
}

export function getAcademicContributionCount(state: UnifiedCharacterProgress): number {
  const a = state.branchStats.academic;
  return a.topicsMastered + a.goalsCompleted + a.revisionsCompleted + a.studySessionsCompleted;
}

export function getCombatContributionCount(state: UnifiedCharacterProgress): number {
  const c = state.branchStats.combat;
  return c.verifiedFocusSessions + Math.floor(c.tasksCompleted / 2) + c.streakMilestones;
}

/**
 * Resolves the player's current 21-stage Rank strictly from Level + branch milestones + trials.
 * Never demotes below an already-attained stage.
 */
export function resolveUnifiedRankStage(state: UnifiedCharacterProgress): UnifiedRankResolution {
  const academicCount = getAcademicContributionCount(state);
  const combatCount = getCombatContributionCount(state);
  const trials = new Set(state.completedTrialStageIds);
  const currentIdx = Math.max(
    0,
    UNIFIED_RANK_STAGES.findIndex((s) => s.id === state.currentStageId)
  );

  let highestIdx = currentIdx;
  for (let i = currentIdx + 1; i < UNIFIED_RANK_STAGES.length; i++) {
    const prev = UNIFIED_RANK_STAGES[i - 1];
    const candidate = UNIFIED_RANK_STAGES[i];
    const meetsStats =
      state.overallLevel >= candidate.minLevel &&
      academicCount >= candidate.minAcademicCount &&
      combatCount >= candidate.minCombatCount;
    const trialOk = !prev.trialRequired || trials.has(prev.id);
    if (meetsStats && trialOk) {
      highestIdx = i;
    } else {
      break;
    }
  }

  const stage = UNIFIED_RANK_STAGES[highestIdx];
  const nextStage = UNIFIED_RANK_STAGES[highestIdx + 1] ?? null;
  const eligibleForNextTrial = Boolean(
    nextStage &&
      stage.trialRequired &&
      !trials.has(stage.id) &&
      state.overallLevel >= nextStage.minLevel &&
      academicCount >= nextStage.minAcademicCount &&
      combatCount >= nextStage.minCombatCount
  );

  const monarchIIIMinLevel = UNIFIED_RANK_STAGES[UNIFIED_RANK_STAGES.length - 1].minLevel;
  const prestigeLevelOffset =
    stage.id === 'MONARCH_III' ? Math.max(0, state.overallLevel - monarchIIIMinLevel) : 0;

  return {
    stage,
    nextStage,
    eligibleForNextTrial,
    isMaxRankStage: stage.id === 'MONARCH_III',
    prestigeLevelOffset,
  };
}

export function createDefaultUnifiedCharacterProgress(
  ownerUid: string,
  options?: { unifiedRpgEnabled?: boolean }
): UnifiedCharacterProgress {
  return {
    ownerUid: ownerUid.trim() || 'usr_guest',
    unifiedRpgEnabled: Boolean(options?.unifiedRpgEnabled),
    overallXp: 0,
    overallLevel: 1,
    currentStageId: 'E_MINUS',
    completedTrialStageIds: [],
    skillPointsTotal: 0,
    skillPointsSpent: 0,
    branchStats: {
      academic: {
        topicsMastered: 0,
        revisionsCompleted: 0,
        goalsCompleted: 0,
        studySessionsCompleted: 0,
      },
      combat: {
        verifiedFocusSessions: 0,
        verifiedFocusMinutes: 0,
        tasksCompleted: 0,
        habitsCompleted: 0,
        streakMilestones: 0,
      },
    },
    questProgress: 0,
    bossProgress: 0,
    lifetimeUniqueSourceKeys: [],
    processedEventIds: [],
    lastEventAt: null,
    schemaVersion: 1,
  };
}

/**
 * Central reward policy mapping a verified activity to one Overall XP award.
 * Reopening a topic never grants negative or duplicate XP.
 */
export function resolveUnifiedActivityPolicy(event: UnifiedActivityEvent): UnifiedActivityPolicy | null {
  switch (event.type) {
    case 'STUDY_TOPIC_MASTERED':
      return {
        overallXp: XP_REWARDS.topic_completion,
        academicDelta: 1,
        combatDelta: 0,
        questProgressDelta: 1,
        bossProgressDelta: 1,
        lifetimeUnique: true,
      };
    case 'STUDY_TOPIC_REOPENED':
      return {
        overallXp: 0,
        academicDelta: 0,
        combatDelta: 0,
        questProgressDelta: 0,
        bossProgressDelta: 0,
        lifetimeUnique: false,
      };
    case 'STUDY_REVISION_COMPLETED':
      return {
        overallXp: UNIFIED_EXTRA_XP_REWARDS.study_revision,
        academicDelta: 1,
        combatDelta: 0,
        questProgressDelta: 1,
        bossProgressDelta: 1,
        lifetimeUnique: true,
      };
    case 'STUDY_GOAL_COMPLETED':
      return {
        overallXp: XP_REWARDS.daily_goal,
        academicDelta: 1,
        combatDelta: 0,
        questProgressDelta: 1,
        bossProgressDelta: 2,
        lifetimeUnique: true,
      };
    case 'VERIFIED_STUDY_SESSION_COMPLETED': {
      const mins = Math.max(0, Math.floor(Number(event.metadata?.durationMinutes ?? 0)));
      const xp = calculateStudySessionXP(mins);
      if (xp <= 0) return null;
      return {
        overallXp: xp,
        academicDelta: 1,
        combatDelta: 1,
        questProgressDelta: 1,
        bossProgressDelta: 1,
        lifetimeUnique: true,
      };
    }
    case 'VERIFIED_FOCUS_SESSION_COMPLETED': {
      const mins = Math.max(0, Math.floor(Number(event.metadata?.durationMinutes ?? 0)));
      const xp = calculateFocusSessionXP(mins);
      if (xp <= 0) return null;
      return {
        overallXp: xp,
        academicDelta: 0,
        combatDelta: 1,
        questProgressDelta: 1,
        bossProgressDelta: 1,
        lifetimeUnique: true,
      };
    }
    case 'TASK_COMPLETED':
      return {
        overallXp: XP_REWARDS.task_completion,
        academicDelta: 0,
        combatDelta: 1,
        questProgressDelta: 1,
        bossProgressDelta: 0,
        lifetimeUnique: true,
      };
    case 'HABIT_COMPLETED':
      return {
        overallXp: UNIFIED_EXTRA_XP_REWARDS.habit_completion,
        academicDelta: 0,
        combatDelta: 1,
        questProgressDelta: 1,
        bossProgressDelta: 0,
        lifetimeUnique: true,
      };
    case 'STREAK_MILESTONE_REACHED': {
      const milestone = Number(event.metadata?.streakDays ?? event.sourceRecordId);
      const milestoneXp = Number.isInteger(milestone) ? STREAK_REWARDS[milestone] : undefined;
      if (!milestoneXp) return null;
      return {
        overallXp: milestoneXp,
        academicDelta: 0,
        combatDelta: 1,
        questProgressDelta: 1,
        bossProgressDelta: 2,
        lifetimeUnique: true,
      };
    }
    case 'ACHIEVEMENT_UNLOCKED':
      return {
        overallXp: XP_REWARDS.achievement,
        academicDelta: 0,
        combatDelta: 0,
        questProgressDelta: 0,
        bossProgressDelta: 1,
        lifetimeUnique: true,
      };
    default:
      return null;
  }
}

/**
 * Pure single-ledger idempotent progression reducer:
 * One Real Activity -> One Verified Event -> One Overall XP Award -> All Relevant Counters.
 */
export function applyUnifiedActivityOnce(
  state: UnifiedCharacterProgress,
  event: UnifiedActivityEvent,
  policyOverride?: UnifiedActivityPolicy
): UnifiedApplyResult {
  if (
    !event.verified ||
    !event.eventId.trim() ||
    !event.sourceKey.trim() ||
    event.ownerUid.trim() !== state.ownerUid
  ) {
    return {
      status: 'ineligible',
      reason: event.ownerUid.trim() !== state.ownerUid ? 'owner_mismatch' : 'unverified_or_invalid_event',
      xpAwarded: 0,
      levelsGained: 0,
      skillPointsAwarded: 0,
      state,
    };
  }

  if (state.processedEventIds.includes(event.eventId)) {
    return {
      status: 'duplicate',
      reason: 'duplicate_event_id',
      xpAwarded: 0,
      levelsGained: 0,
      skillPointsAwarded: 0,
      state,
    };
  }

  const policy = policyOverride ?? resolveUnifiedActivityPolicy(event);
  if (!policy) {
    return {
      status: 'ineligible',
      reason: 'policy_ineligible',
      xpAwarded: 0,
      levelsGained: 0,
      skillPointsAwarded: 0,
      state,
    };
  }

  if (policy.lifetimeUnique && state.lifetimeUniqueSourceKeys.includes(event.sourceKey)) {
    return {
      status: 'duplicate',
      reason: 'duplicate_lifetime_source_key',
      xpAwarded: 0,
      levelsGained: 0,
      skillPointsAwarded: 0,
      state,
    };
  }

  const nextOverallXp = state.overallXp + policy.overallXp;
  const levelInfo = calculateUnifiedLevelProgress(nextOverallXp);
  const levelsGained = Math.max(0, levelInfo.overallLevel - state.overallLevel);
  const expectedSkillPoints = computeRetroactiveSkillPoints(levelInfo.overallLevel);
  const skillPointsAwarded = Math.max(0, expectedSkillPoints - state.skillPointsTotal);

  const academic = { ...state.branchStats.academic };
  const combat = { ...state.branchStats.combat };

  switch (event.type) {
    case 'STUDY_TOPIC_MASTERED':
      academic.topicsMastered += policy.academicDelta;
      break;
    case 'STUDY_REVISION_COMPLETED':
      academic.revisionsCompleted += policy.academicDelta;
      break;
    case 'STUDY_GOAL_COMPLETED':
      academic.goalsCompleted += policy.academicDelta;
      break;
    case 'VERIFIED_STUDY_SESSION_COMPLETED':
      academic.studySessionsCompleted += policy.academicDelta;
      combat.verifiedFocusSessions += policy.combatDelta;
      combat.verifiedFocusMinutes += Math.max(0, Math.round(Number(event.metadata?.durationMinutes ?? 0)));
      break;
    case 'VERIFIED_FOCUS_SESSION_COMPLETED':
      combat.verifiedFocusSessions += policy.combatDelta;
      combat.verifiedFocusMinutes += Math.max(0, Math.round(Number(event.metadata?.durationMinutes ?? 0)));
      break;
    case 'TASK_COMPLETED':
      combat.tasksCompleted += policy.combatDelta;
      break;
    case 'HABIT_COMPLETED':
      combat.habitsCompleted += policy.combatDelta;
      break;
    case 'STREAK_MILESTONE_REACHED':
      combat.streakMilestones += policy.combatDelta;
      break;
    default:
      break;
  }

  const nextLifetimeKeys =
    policy.lifetimeUnique && !state.lifetimeUniqueSourceKeys.includes(event.sourceKey)
      ? [...state.lifetimeUniqueSourceKeys, event.sourceKey]
      : state.lifetimeUniqueSourceKeys;

  const nextProcessedIds = [event.eventId, ...state.processedEventIds].slice(0, RECENT_EVENT_LIMIT);

  const provisional: UnifiedCharacterProgress = {
    ...state,
    overallXp: nextOverallXp,
    overallLevel: levelInfo.overallLevel,
    skillPointsTotal: state.skillPointsTotal + skillPointsAwarded,
    branchStats: { academic, combat },
    questProgress: state.questProgress + policy.questProgressDelta,
    bossProgress: state.bossProgress + policy.bossProgressDelta,
    lifetimeUniqueSourceKeys: nextLifetimeKeys,
    processedEventIds: nextProcessedIds,
    lastEventAt: event.occurredAt,
  };

  const rankResolution = resolveUnifiedRankStage(provisional);
  const nextState: UnifiedCharacterProgress = {
    ...provisional,
    currentStageId: rankResolution.stage.id,
  };

  return {
    status: 'applied',
    xpAwarded: policy.overallXp,
    levelsGained,
    skillPointsAwarded,
    state: nextState,
  };
}

/**
 * Maximum number of `lifetimeUniqueSourceKeys` retained inline on the main
 * `users/{uid}/gamification/state` Firestore document. Older keys are archived
 * into sharded server-side dedupe documents — never discarded — so duplicate
 * replay protection stays intact while preventing 1 MiB document growth.
 */
export const MAX_INLINE_LIFETIME_KEYS = 2_000;

export function compactLifetimeSourceKeys(
  keys: readonly string[],
  maxInline: number = MAX_INLINE_LIFETIME_KEYS
): { inlineKeys: string[]; overflowKeys: string[] } {
  const seen = new Set<string>();
  const deduped: string[] = [];
  for (const key of keys) {
    if (typeof key === 'string' && key.length > 0 && !seen.has(key)) {
      seen.add(key);
      deduped.push(key);
    }
  }
  const safeMax = Math.max(1, Math.floor(maxInline));
  if (deduped.length <= safeMax) {
    return { inlineKeys: deduped, overflowKeys: [] };
  }
  const splitIndex = deduped.length - safeMax;
  return {
    overflowKeys: deduped.slice(0, splitIndex),
    inlineKeys: deduped.slice(splitIndex),
  };
}

export function estimateDocumentBytes(value: unknown): number {
  const serialized = JSON.stringify(value) ?? '';
  return new TextEncoder().encode(serialized).byteLength;
}

/**
 * Unlocks a Promotion Trial completion without mutating XP or demoting rank.
 */
export function recordPromotionTrialCompletion(
  state: UnifiedCharacterProgress,
  stageId: UnifiedRankStageId
): UnifiedCharacterProgress {
  const completed = state.completedTrialStageIds.includes(stageId)
    ? state.completedTrialStageIds
    : [...state.completedTrialStageIds, stageId];
  const updated: UnifiedCharacterProgress = {
    ...state,
    completedTrialStageIds: completed,
  };
  const resolved = resolveUnifiedRankStage(updated);
  return {
    ...updated,
    currentStageId: resolved.stage.id,
  };
}
