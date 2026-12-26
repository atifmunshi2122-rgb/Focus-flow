/**
 * FocusFlow Unified RPG — Single Shared View-Model Selector
 *
 * Guarantees that GamificationHubView, HunterSystemView, SystemQuestsSection,
 * HunterAcademicProgressPanel, and Achievement Passport all read the EXACT same
 * canonical Overall XP, Overall Level, 21-stage Rank, Coin Wallet, and branch
 * contribution stats — with zero competing Level/XP bars and zero Level 1 / 0 XP
 * flashes while hydrating.
 */

import type { UnifiedCharacterProgress, UnifiedRankStageId, UnifiedRankTierId } from './unifiedRpgTypes.ts';
import {
  calculateUnifiedLevelProgress,
  computeRetroactiveSkillPoints,
  resolveUnifiedRankStage,
} from './unifiedRpgEngine.ts';
import { loadUnifiedCharacterProgress } from './unifiedRpgStore.ts';
import { getUnifiedStageDisplayLabel } from './unifiedSystemsEngine.ts';
import type { HunterSystemState } from '../hunterSystemEngine.ts';

export interface UnifiedRpgViewModel {
  ownerUid: string;
  worldId: string;
  isLoading: boolean;
  unifiedRpgEnabled: boolean;
  overallXp: number;
  overallLevel: number;
  currentLevelXp: number;
  levelXpRequired: number;
  progressPercent: number;
  rankStageId: UnifiedRankStageId;
  rankTierId: UnifiedRankTierId;
  rankStageOrder: number;
  rankLabel: string;
  nextStageLabel: string | null;
  eligibleForNextTrial: boolean;
  isMaxRankStage: boolean;
  academic: {
    topicsMastered: number;
    revisionsCompleted: number;
    goalsCompleted: number;
    studySessionsCompleted: number;
  };
  combat: {
    verifiedFocusSessions: number;
    verifiedFocusMinutes: number;
    tasksCompleted: number;
    habitsCompleted: number;
    streakMilestones: number;
  };
  coins: number;
  skillPointsTotal: number;
  skillPointsAvailable: number;
}

const AUTHORITATIVE_XP_CACHE_PREFIX = 'ff_unified_auth_xp_cache_v1_';

export function saveCachedAuthoritativeStudyXp(
  uid: string | null | undefined,
  totalXp: number
): void {
  if (typeof localStorage === 'undefined') return;
  const safeUid = uid?.trim() || 'usr_guest';
  const safeXp = Math.max(0, Math.floor(Number.isFinite(totalXp) ? totalXp : 0));
  try {
    const prev = loadCachedAuthoritativeStudyXp(safeUid);
    // Never overwrite a higher legitimate authoritative XP value with a lower stale value
    if (prev !== null && safeXp < prev) return;
    localStorage.setItem(`${AUTHORITATIVE_XP_CACHE_PREFIX}${safeUid}`, String(safeXp));
  } catch {
    // ignore storage quota errors
  }
}

export function loadCachedAuthoritativeStudyXp(
  uid: string | null | undefined
): number | null {
  if (typeof localStorage === 'undefined') return null;
  const safeUid = uid?.trim() || 'usr_guest';
  try {
    const raw = localStorage.getItem(`${AUTHORITATIVE_XP_CACHE_PREFIX}${safeUid}`);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : null;
  } catch {
    return null;
  }
}

/**
 * Computes the single canonical Unified RPG View Model for a given UID.
 * Never adds Study RPG XP + Hunter Combat XP + Hunter Academic XP together.
 */
export function getUnifiedRpgViewModel(params: {
  uid: string | null | undefined;
  worldId?: string;
  authoritativeStudyXp?: number | null;
  authoritativeHydrated?: boolean;
  hunterState?: HunterSystemState | null;
  unifiedState?: UnifiedCharacterProgress | null;
}): UnifiedRpgViewModel {
  const safeUid = params.uid?.trim() || 'usr_guest';
  const worldId = params.worldId?.trim() || 'solo_leveling';
  const state = params.unifiedState ?? loadUnifiedCharacterProgress(safeUid);
  const cachedAuthXp = loadCachedAuthoritativeStudyXp(safeUid);

  const hasExplicitAuthXp =
    typeof params.authoritativeStudyXp === 'number' &&
    Number.isFinite(params.authoritativeStudyXp) &&
    params.authoritativeStudyXp >= 0;

  // Authoritative baseline preference:
  // 1) live authoritative Study RPG totalXP (never summed with Hunter XP)
  // 2) cached authoritative Study RPG totalXP (prevents Level 1 / 0 XP flash across tabs)
  // 3) Unified shadow overallXp (only when explicitly higher or no authoritative cache exists)
  const baselineXp = hasExplicitAuthXp
    ? Math.max(Math.floor(params.authoritativeStudyXp!), cachedAuthXp ?? 0)
    : cachedAuthXp ?? state.overallXp;

  const isLoading = params.authoritativeHydrated === false && !hasExplicitAuthXp && cachedAuthXp === null;
  const levelInfo = calculateUnifiedLevelProgress(baselineXp);

  // Merge contribution counters conservatively (never inventing progress)
  const academic = {
    topicsMastered: Math.max(
      state.branchStats.academic.topicsMastered,
      params.hunterState?.academic?.completedTopicsCount ?? 0
    ),
    revisionsCompleted: Math.max(
      state.branchStats.academic.revisionsCompleted,
      params.hunterState?.academic?.completedRevisionsCount ?? 0
    ),
    goalsCompleted: Math.max(
      state.branchStats.academic.goalsCompleted,
      params.hunterState?.academic?.completedGoalsCount ?? 0
    ),
    studySessionsCompleted: Math.max(
      state.branchStats.academic.studySessionsCompleted,
      params.hunterState?.academic?.studySessionsCount ?? 0
    ),
  };

  const combat = {
    verifiedFocusSessions: Math.max(
      state.branchStats.combat.verifiedFocusSessions,
      params.hunterState?.totalPomodoros ?? 0
    ),
    verifiedFocusMinutes: Math.max(
      state.branchStats.combat.verifiedFocusMinutes,
      (params.hunterState as (HunterSystemState & { totalVerifiedFocusMinutes?: number }) | null | undefined)
        ?.totalVerifiedFocusMinutes ?? 0
    ),
    tasksCompleted: state.branchStats.combat.tasksCompleted,
    habitsCompleted: state.branchStats.combat.habitsCompleted,
    streakMilestones: state.branchStats.combat.streakMilestones,
  };

  const resolvedState: UnifiedCharacterProgress = {
    ...state,
    ownerUid: safeUid,
    overallXp: baselineXp,
    overallLevel: levelInfo.overallLevel,
    branchStats: { academic, combat },
  };
  const rankRes = resolveUnifiedRankStage(resolvedState);
  const rankLabel = getUnifiedStageDisplayLabel(worldId, rankRes.stage.id);
  const nextStageLabel = rankRes.nextStage
    ? getUnifiedStageDisplayLabel(worldId, rankRes.nextStage.id)
    : null;

  const skillPointsTotal = Math.max(
    state.skillPointsTotal,
    computeRetroactiveSkillPoints(levelInfo.overallLevel)
  );
  const skillPointsAvailable = Math.max(0, skillPointsTotal - state.skillPointsSpent);
  const legacyCoins = Math.max(0, Math.floor(params.hunterState?.coins ?? 0));

  return {
    ownerUid: safeUid,
    worldId,
    isLoading,
    unifiedRpgEnabled: state.unifiedRpgEnabled,
    overallXp: baselineXp,
    overallLevel: levelInfo.overallLevel,
    currentLevelXp: levelInfo.currentLevelXp,
    levelXpRequired: levelInfo.levelXpRequired,
    progressPercent: levelInfo.progressPercent,
    rankStageId: rankRes.stage.id,
    rankTierId: rankRes.stage.tierId,
    rankStageOrder: rankRes.stage.stageOrder,
    rankLabel,
    nextStageLabel,
    eligibleForNextTrial: rankRes.eligibleForNextTrial,
    isMaxRankStage: rankRes.isMaxRankStage,
    academic,
    combat,
    coins: legacyCoins,
    skillPointsTotal,
    skillPointsAvailable,
  };
}
