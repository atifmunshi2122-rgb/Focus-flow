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
  getAcademicContributionCount,
  getCombatContributionCount,
  resolveUnifiedRankStage,
} from './unifiedRpgEngine.ts';
import {
  loadUnifiedCharacterProgress,
  loadUnifiedServerSnapshot,
  type UnifiedServerHydrationSnapshot,
} from './unifiedRpgStore.ts';
import {
  getUnifiedStageDisplayLabel,
  type UnifiedInventoryState,
  type UnifiedQuestProgressEntry,
} from './unifiedSystemsEngine.ts';
import type { HunterSystemState } from '../hunterSystemEngine.ts';

export interface UnifiedNextStageInfo {
  stageId: UnifiedRankStageId;
  tierId: UnifiedRankTierId;
  stageOrder: number;
  label: string;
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
  /** Concise single-line promotion badge suitable for Hero banners across all 5 themes. */
  shortBadgeText: string;
  /** Detailed human-readable promotion requirement summary. */
  requirementSummary: string;
}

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
  nextStage: UnifiedNextStageInfo | null;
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
  walletHydrated: boolean;
  legacyCoinsMigrated: boolean;
  quests: Record<string, UnifiedQuestProgressEntry>;
  inventory: UnifiedInventoryState;
  skillPointsTotal: number;
  skillPointsAvailable: number;
}

const AUTHORITATIVE_XP_CACHE_PREFIX = 'ff_unified_auth_xp_cache_v1_';

export function saveCachedAuthoritativeStudyXp(
  uid: string | null | undefined,
  totalXp: number,
  options?: { allowLowerServerCorrection?: boolean }
): void {
  if (typeof localStorage === 'undefined') return;
  const safeUid = uid?.trim() || 'usr_guest';
  const safeXp = Math.max(0, Math.floor(Number.isFinite(totalXp) ? totalXp : 0));
  try {
    const prev = loadCachedAuthoritativeStudyXp(safeUid);
    // Block stale LOWER local writes unless explicitly confirmed as an authoritative server correction
    if (!options?.allowLowerServerCorrection && prev !== null && safeXp < prev) return;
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

function buildCanonicalNextStageInfo(params: {
  worldId: string;
  rankRes: ReturnType<typeof resolveUnifiedRankStage>;
  overallLevel: number;
  state: UnifiedCharacterProgress;
}): UnifiedNextStageInfo | null {
  const next = params.rankRes.nextStage;
  if (!next) return null;

  const label = getUnifiedStageDisplayLabel(params.worldId, next.id);
  const academicCurrent = getAcademicContributionCount(params.state);
  const combatCurrent = getCombatContributionCount(params.state);
  const levelsRemaining = Math.max(0, next.minLevel - params.overallLevel);
  const academicRemaining = Math.max(0, next.minAcademicCount - academicCurrent);
  const combatRemaining = Math.max(0, next.minCombatCount - combatCurrent);
  const eligibleForTrial = params.rankRes.eligibleForNextTrial;

  const missingParts: string[] = [];
  if (levelsRemaining > 0) missingParts.push(`Lv.${next.minLevel} (+${levelsRemaining})`);
  if (academicRemaining > 0) missingParts.push(`${academicRemaining} Academic`);
  if (combatRemaining > 0) missingParts.push(`${combatRemaining} Focus/Task`);

  let shortBadgeText: string;
  let requirementSummary: string;

  if (missingParts.length === 0) {
    if (next.trialRequired) {
      shortBadgeText = `Trial Ready → ${label}`;
      requirementSummary = `All requirements met — Promotion Trial ready for ${label}.`;
    } else {
      shortBadgeText = `Ready → ${label}`;
      requirementSummary = `Promotion ready for ${label}.`;
    }
  } else {
    shortBadgeText = `${missingParts[0]} → ${label}`;
    requirementSummary = `Next (${label}): Need ${missingParts.join(' · ')}${
      next.trialRequired ? ' + Trial' : ''
    }`;
  }

  return {
    stageId: next.id,
    tierId: next.tierId,
    stageOrder: next.stageOrder,
    label,
    minLevel: next.minLevel,
    levelsRemaining,
    minAcademicCount: next.minAcademicCount,
    academicCurrent,
    academicRemaining,
    minCombatCount: next.minCombatCount,
    combatCurrent,
    combatRemaining,
    trialRequired: next.trialRequired,
    eligibleForTrial,
    shortBadgeText,
    requirementSummary,
  };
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
  serverSnapshot?: UnifiedServerHydrationSnapshot | null;
}): UnifiedRpgViewModel {
  const safeUid = params.uid?.trim() || 'usr_guest';
  const worldId = params.worldId?.trim() || 'solo_leveling';
  const state = params.unifiedState ?? loadUnifiedCharacterProgress(safeUid);
  const cachedAuthXp = loadCachedAuthoritativeStudyXp(safeUid);
  const serverSnap = params.serverSnapshot ?? loadUnifiedServerSnapshot(safeUid);

  const hasExplicitAuthXp =
    typeof params.authoritativeStudyXp === 'number' &&
    Number.isFinite(params.authoritativeStudyXp) &&
    params.authoritativeStudyXp >= 0;

  // Authoritative baseline preference:
  // 1) live authoritative server XP (can legitimately correct stale cache)
  // 2) cached server Unified snapshot XP or cached authoritative Study RPG XP
  // 3) Unified local shadow overallXp (only when no authoritative source exists)
  const baselineXp = hasExplicitAuthXp
    ? Math.floor(params.authoritativeStudyXp!)
    : serverSnap?.overallXp ?? cachedAuthXp ?? state.overallXp;

  const isLoading =
    params.authoritativeHydrated === false &&
    !hasExplicitAuthXp &&
    cachedAuthXp === null &&
    serverSnap === null;
  const levelInfo = calculateUnifiedLevelProgress(baselineXp);

  // Merge verified contribution counters conservatively (never inventing progress or counting unverified Pomodoros)
  const academic = {
    topicsMastered: Math.max(
      serverSnap?.branchStats?.academic?.topicsMastered ?? 0,
      state.branchStats.academic.topicsMastered,
      params.hunterState?.academic?.completedTopicsCount ?? 0
    ),
    revisionsCompleted: Math.max(
      serverSnap?.branchStats?.academic?.revisionsCompleted ?? 0,
      state.branchStats.academic.revisionsCompleted,
      params.hunterState?.academic?.completedRevisionsCount ?? 0
    ),
    goalsCompleted: Math.max(
      serverSnap?.branchStats?.academic?.goalsCompleted ?? 0,
      state.branchStats.academic.goalsCompleted,
      params.hunterState?.academic?.completedGoalsCount ?? 0
    ),
    studySessionsCompleted: Math.max(
      serverSnap?.branchStats?.academic?.studySessionsCompleted ?? 0,
      state.branchStats.academic.studySessionsCompleted,
      params.hunterState?.academic?.studySessionsCount ?? 0
    ),
  };

  const combat = {
    // Do NOT blindly treat legacy totalPomodoros as verified Unified focus sessions.
    verifiedFocusSessions: Math.max(
      serverSnap?.branchStats?.combat?.verifiedFocusSessions ?? 0,
      state.branchStats.combat.verifiedFocusSessions
    ),
    verifiedFocusMinutes: Math.max(
      serverSnap?.branchStats?.combat?.verifiedFocusMinutes ?? 0,
      state.branchStats.combat.verifiedFocusMinutes
    ),
    tasksCompleted: Math.max(
      serverSnap?.branchStats?.combat?.tasksCompleted ?? 0,
      state.branchStats.combat.tasksCompleted
    ),
    habitsCompleted: Math.max(
      serverSnap?.branchStats?.combat?.habitsCompleted ?? 0,
      state.branchStats.combat.habitsCompleted
    ),
    streakMilestones: Math.max(
      serverSnap?.branchStats?.combat?.streakMilestones ?? 0,
      state.branchStats.combat.streakMilestones
    ),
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
  const nextStage = buildCanonicalNextStageInfo({
    worldId,
    rankRes,
    overallLevel: levelInfo.overallLevel,
    state: resolvedState,
  });
  const nextStageLabel = nextStage?.label ?? null;

  const skillPointsTotal = Math.max(
    serverSnap?.skillPointsTotal ?? 0,
    state.skillPointsTotal,
    computeRetroactiveSkillPoints(levelInfo.overallLevel)
  );
  const skillPointsSpent = Math.max(serverSnap?.skillPointsSpent ?? 0, state.skillPointsSpent);
  const skillPointsAvailable = Math.max(0, skillPointsTotal - skillPointsSpent);

  const legacyCoins = Math.max(0, Math.floor(params.hunterState?.coins ?? 0));
  const walletHydrated = Boolean(serverSnap?.wallet);
  const legacyCoinsMigrated = Boolean(serverSnap?.wallet?.legacyCoinsMigrated);
  const coins = walletHydrated
    ? legacyCoinsMigrated || serverSnap!.wallet.balance > 0
      ? serverSnap!.wallet.balance
      : Math.max(serverSnap!.wallet.balance, legacyCoins)
    : legacyCoins;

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
    nextStage,
    eligibleForNextTrial: rankRes.eligibleForNextTrial,
    isMaxRankStage: rankRes.isMaxRankStage,
    academic,
    combat,
    coins,
    walletHydrated,
    legacyCoinsMigrated,
    quests: serverSnap?.quests ?? {},
    inventory: serverSnap?.inventory ?? { ownedItemIds: [], equippedBySlot: {} },
    skillPointsTotal,
    skillPointsAvailable,
  };
}
