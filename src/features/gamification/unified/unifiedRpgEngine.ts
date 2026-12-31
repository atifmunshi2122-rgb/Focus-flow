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

import {
  C2_POLICY_C_MODEL_VERSION,
  type UnifiedActivityEvent,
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

// =============================================================================
// Approved C2 + Policy C (Multi-Level Overflow Carry + 1 XP Baseline) Engine
// =============================================================================

export const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);
export const MAX_LEVEL_UPS_PER_EVENT = 10_000;
const DECIMAL_INT_RE = /^\d+$/;

export function parseSafeBigInt(value: unknown, fallback?: bigint): bigint | null {
  if (typeof value === 'bigint') {
    return value >= 0n ? value : null;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || !Number.isInteger(value) || value < 0) return null;
    if (!Number.isSafeInteger(value)) return null;
    return BigInt(value);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!DECIMAL_INT_RE.test(trimmed)) return null;
    return BigInt(trimmed);
  }
  return fallback !== undefined ? fallback : null;
}

export function bigIntToSafeNumberOrUndefined(value: bigint): number | undefined {
  if (value < 0n || value > MAX_SAFE_BIGINT) return undefined;
  return Number(value);
}

export function formatXpDisplay(value: number | string | bigint): string {
  if (typeof value === 'bigint') {
    return value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (DECIMAL_INT_RE.test(trimmed)) {
      return trimmed.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    }
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? Math.floor(parsed).toLocaleString('en-US') : '0';
  }
  if (!Number.isFinite(value)) return '0';
  return Math.floor(Math.max(0, value)).toLocaleString('en-US');
}

export function computeBigIntProgressPercent(
  currentLevelXp: bigint,
  levelXpRequired: bigint
): number {
  if (levelXpRequired <= 0n || currentLevelXp <= 0n) return 0;
  if (currentLevelXp >= levelXpRequired) return 100;
  // Scaled integer ratio (0..1000 -> 0.0..100.0%) without converting huge BigInts to Number
  const scaled = (currentLevelXp * 1000n) / levelXpRequired;
  const pct = Number(scaled) / 10;
  return Math.min(100, Math.max(0, pct));
}

/**
 * Approved C2 XP requirement formula (exact BigInt integer arithmetic):
 * gap(L) = 100 + 15*n + floor(n^2 / 18) + floor(n^3 / 15000), where n = L - 1.
 */
export function getC2XpForLevelGapBigInt(level: number | bigint): bigint {
  const parsed = parseSafeBigInt(level, 1n) ?? 1n;
  const safeLevel = parsed < 1n ? 1n : parsed;
  const n = safeLevel - 1n;
  return 100n + 15n * n + (n * n) / 18n + (n * n * n) / 15000n;
}

export function getC2XpForLevelGap(level: number): number {
  const gap = getC2XpForLevelGapBigInt(level);
  return gap <= MAX_SAFE_BIGINT ? Number(gap) : Number.MAX_SAFE_INTEGER;
}

export function getC2TotalXpForLevelBigInt(level: number | bigint): bigint {
  const parsed = parseSafeBigInt(level, 1n) ?? 1n;
  const safeLevel = parsed < 1n ? 1n : parsed;
  let total = 0n;
  for (let l = 1n; l < safeLevel; l += 1n) {
    total += getC2XpForLevelGapBigInt(l);
  }
  return total;
}

export interface PolicyCXpStateInput {
  overallXp: number | string | bigint;
  overallLevel: number | string | bigint;
  currentLevelXp: number | string | bigint;
}

export interface PolicyCReduceResult {
  status: 'applied' | 'invalid';
  reason?: string;
  overallXp: number;
  overallXpStr?: string;
  overallLevel: number;
  overallLevelStr?: string;
  currentLevelXp: number;
  currentLevelXpStr?: string;
  levelXpRequired: number;
  levelXpRequiredStr?: string;
  remainingXp: number;
  remainingXpStr?: string;
  progressPercent: number;
  levelsGained: number;
  consumedXp: bigint;
  leftoverAddedXp: bigint;
  awardedXp: bigint;
}

function toSafeNumberAndOptionalStr(val: bigint): { num: number; str?: string } {
  if (val <= MAX_SAFE_BIGINT) {
    return { num: Number(val) };
  }
  return { num: Number.MAX_SAFE_INTEGER, str: val.toString() };
}

/**
 * Pure canonical Policy C (Multi-Level Overflow Carry + 1 XP baseline) reducer.
 * - Zero side effects (no localStorage, Firestore, HTTP, React, or Date).
 * - Invariant: awardedXp === consumedXp + leftoverAddedXp.
 * - 1 XP baseline on each newly reached level is NEVER added to overallXp.
 */
export function applyPolicyCXpAward(
  state: PolicyCXpStateInput,
  awardedXpInput: number | string | bigint
): PolicyCReduceResult {
  const startOverallXp = parseSafeBigInt(state.overallXp);
  const startLevel = parseSafeBigInt(state.overallLevel);
  const startCurrentXp = parseSafeBigInt(state.currentLevelXp);
  const awardedXp = parseSafeBigInt(awardedXpInput);

  if (
    startOverallXp === null ||
    startLevel === null ||
    startLevel < 1n ||
    startCurrentXp === null ||
    awardedXp === null
  ) {
    const safeLvl = startLevel && startLevel >= 1n ? startLevel : 1n;
    const req = getC2XpForLevelGapBigInt(safeLvl);
    const cur = startCurrentXp ?? 0n;
    const rem = req > cur ? req - cur : 0n;
    return {
      status: 'invalid',
      reason: 'invalid_xp_state_or_award',
      overallXp: Number(startOverallXp ?? 0n),
      overallLevel: Number(safeLvl),
      currentLevelXp: Number(cur),
      levelXpRequired: Number(req <= MAX_SAFE_BIGINT ? req : MAX_SAFE_BIGINT),
      remainingXp: Number(rem <= MAX_SAFE_BIGINT ? rem : MAX_SAFE_BIGINT),
      progressPercent: computeBigIntProgressPercent(cur, req),
      levelsGained: 0,
      consumedXp: 0n,
      leftoverAddedXp: 0n,
      awardedXp: 0n,
    };
  }

  let level = startLevel;
  let currentXp = startCurrentXp;
  const nextOverallXp = startOverallXp + awardedXp;
  let remaining = awardedXp;
  let consumed = 0n;
  let levelsGained = 0;

  while (true) {
    const req = getC2XpForLevelGapBigInt(level);
    if (currentXp + remaining < req) {
      break;
    }
    if (levelsGained >= MAX_LEVEL_UPS_PER_EVENT) {
      const safeReq = getC2XpForLevelGapBigInt(startLevel);
      const safeRem = safeReq > startCurrentXp ? safeReq - startCurrentXp : 0n;
      return {
        status: 'invalid',
        reason: 'unbounded_award_exceeded',
        overallXp: Number(startOverallXp <= MAX_SAFE_BIGINT ? startOverallXp : MAX_SAFE_BIGINT),
        overallLevel: Number(startLevel <= MAX_SAFE_BIGINT ? startLevel : MAX_SAFE_BIGINT),
        currentLevelXp: Number(startCurrentXp <= MAX_SAFE_BIGINT ? startCurrentXp : MAX_SAFE_BIGINT),
        levelXpRequired: Number(safeReq <= MAX_SAFE_BIGINT ? safeReq : MAX_SAFE_BIGINT),
        remainingXp: Number(safeRem <= MAX_SAFE_BIGINT ? safeRem : MAX_SAFE_BIGINT),
        progressPercent: computeBigIntProgressPercent(startCurrentXp, safeReq),
        levelsGained: 0,
        consumedXp: 0n,
        leftoverAddedXp: 0n,
        awardedXp: 0n,
      };
    }
    const needed = req > currentXp ? req - currentXp : 0n;
    remaining -= needed;
    consumed += needed;
    level += 1n;
    levelsGained += 1;
    currentXp = 1n; // 1 XP progression baseline (NEVER added to overallXp)
  }

  currentXp += remaining;
  const finalReq = getC2XpForLevelGapBigInt(level);
  const finalRemaining = finalReq > currentXp ? finalReq - currentXp : 0n;

  const ox = toSafeNumberAndOptionalStr(nextOverallXp);
  const ol = toSafeNumberAndOptionalStr(level);
  const cx = toSafeNumberAndOptionalStr(currentXp);
  const rq = toSafeNumberAndOptionalStr(finalReq);
  const rm = toSafeNumberAndOptionalStr(finalRemaining);

  return {
    status: 'applied',
    overallXp: ox.num,
    ...(ox.str ? { overallXpStr: ox.str } : {}),
    overallLevel: ol.num,
    ...(ol.str ? { overallLevelStr: ol.str } : {}),
    currentLevelXp: cx.num,
    ...(cx.str ? { currentLevelXpStr: cx.str } : {}),
    levelXpRequired: rq.num,
    ...(rq.str ? { levelXpRequiredStr: rq.str } : {}),
    remainingXp: rm.num,
    ...(rm.str ? { remainingXpStr: rm.str } : {}),
    progressPercent: computeBigIntProgressPercent(currentXp, finalReq),
    levelsGained,
    consumedXp: consumed,
    leftoverAddedXp: remaining,
    awardedXp,
  };
}

export function buildC2LevelProgress(char: {
  overallXp: number;
  overallLevel: number;
  currentLevelXp?: number;
  overallXpStr?: string;
  overallLevelStr?: string;
  currentLevelXpStr?: string;
}): UnifiedLevelProgress {
  const oxBig = parseSafeBigInt(char.overallXpStr ?? char.overallXp, 0n) ?? 0n;
  const olBig = parseSafeBigInt(char.overallLevelStr ?? char.overallLevel, 1n) ?? 1n;
  const safeOl = olBig < 1n ? 1n : olBig;
  const cxBig = parseSafeBigInt(char.currentLevelXpStr ?? char.currentLevelXp ?? 0, 0n) ?? 0n;
  const reqBig = getC2XpForLevelGapBigInt(safeOl);
  const remBig = reqBig > cxBig ? reqBig - cxBig : 0n;

  const ox = toSafeNumberAndOptionalStr(oxBig);
  const ol = toSafeNumberAndOptionalStr(safeOl);
  const cx = toSafeNumberAndOptionalStr(cxBig);
  const rq = toSafeNumberAndOptionalStr(reqBig);
  const rm = toSafeNumberAndOptionalStr(remBig);

  return {
    overallXp: ox.num,
    overallLevel: ol.num,
    levelStartXp: 0,
    nextLevelXp: rq.num,
    levelXpRequired: rq.num,
    currentLevelXp: cx.num,
    remainingXp: rm.num,
    progressPercent: computeBigIntProgressPercent(cxBig, reqBig),
    ...(ox.str ? { overallXpStr: ox.str } : {}),
    ...(ol.str ? { overallLevelStr: ol.str } : {}),
    ...(cx.str ? { currentLevelXpStr: cx.str } : {}),
    ...(rq.str ? { levelXpRequiredStr: rq.str } : {}),
    ...(rm.str ? { remainingXpStr: rm.str } : {}),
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

  const isC2 = state.progressionModelVersion === C2_POLICY_C_MODEL_VERSION;
  let nextOverallXp = state.overallXp + policy.overallXp;
  let nextOverallLevel = state.overallLevel;
  let nextCurrentLevelXp = state.currentLevelXp;
  let nextOverallXpStr = state.overallXpStr;
  let nextOverallLevelStr = state.overallLevelStr;
  let nextCurrentLevelXpStr = state.currentLevelXpStr;
  let levelsGained = 0;

  if (isC2) {
    const reduced = applyPolicyCXpAward(
      {
        overallXp: state.overallXpStr ?? state.overallXp,
        overallLevel: state.overallLevelStr ?? state.overallLevel,
        currentLevelXp: state.currentLevelXpStr ?? state.currentLevelXp ?? 0,
      },
      policy.overallXp
    );
    if (reduced.status !== 'applied') {
      return {
        status: 'ineligible',
        reason: reduced.reason || 'invalid_xp_award',
        xpAwarded: 0,
        levelsGained: 0,
        skillPointsAwarded: 0,
        state,
      };
    }
    nextOverallXp = reduced.overallXp;
    nextOverallLevel = reduced.overallLevel;
    nextCurrentLevelXp = reduced.currentLevelXp;
    nextOverallXpStr = reduced.overallXpStr;
    nextOverallLevelStr = reduced.overallLevelStr;
    nextCurrentLevelXpStr = reduced.currentLevelXpStr;
    levelsGained = reduced.levelsGained;
  } else {
    const levelInfo = calculateUnifiedLevelProgress(nextOverallXp);
    nextOverallLevel = levelInfo.overallLevel;
    levelsGained = Math.max(0, levelInfo.overallLevel - state.overallLevel);
  }

  const expectedSkillPoints = computeRetroactiveSkillPoints(nextOverallLevel);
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
    overallLevel: nextOverallLevel,
    ...(nextCurrentLevelXp !== undefined ? { currentLevelXp: nextCurrentLevelXp } : {}),
    ...(nextOverallXpStr !== undefined ? { overallXpStr: nextOverallXpStr } : {}),
    ...(nextOverallLevelStr !== undefined ? { overallLevelStr: nextOverallLevelStr } : {}),
    ...(nextCurrentLevelXpStr !== undefined ? { currentLevelXpStr: nextCurrentLevelXpStr } : {}),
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
