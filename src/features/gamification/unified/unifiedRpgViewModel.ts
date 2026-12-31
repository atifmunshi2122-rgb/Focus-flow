/**
 * FocusFlow Unified RPG — Single Shared View-Model Selector
 *
 * Guarantees that GamificationHubView, HunterSystemView, SystemQuestsSection,
 * HunterAcademicProgressPanel, and Achievement Passport all read the EXACT same
 * canonical Overall XP, Overall Level, 21-stage Rank, Coin Wallet, and branch
 * contribution stats — with zero competing Level/XP bars and zero Level 1 / 0 XP
 * flashes while hydrating.
 *
 * Authority rule:
 * - When a signed-in `serverSnapshot` (`sourceAuthority: 'server_unified_rpg'`) is
 *   present, server `overallXp`, `overallLevel`, `rankStageId/Order`, `branchStats`,
 *   `nextStageRequirements`, `wallet`, `quests`, and `inventory` are the SOLE authority.
 *   Local/legacy Hunter counters NEVER override server rank or wallet balances.
 */

import {
  C2_POLICY_C_MODEL_VERSION,
  type UnifiedCharacterProgress,
  type UnifiedRankStageId,
  type UnifiedRankTierId,
} from './unifiedRpgTypes.ts';
import {
  buildC2LevelProgress,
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
  /** True multi-axis rank promotion progress percentage (0..100), distinct from Level XP %. */
  promotionProgressPercent: number;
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
  sourceAuthority: 'server_unified_rpg' | 'local_fallback';
  /** True ONLY when a matching server snapshot AND a fresh authenticated server response succeeded. */
  serverSynced: boolean;
  /** Timestamp of the server snapshot currently backing this view model, when present. */
  serverUpdatedAt: string | null;
  /** Raw overall XP from the server snapshot when `server_unified_rpg` is active. */
  serverXp: number | null;
  /** Independent Study RPG `progress.totalXP` baseline used for parity checking (never blindly merged). */
  studyRpgXp: number | null;
  /** True when the server snapshot XP and independent Study RPG XP disagree. */
  xpSyncMismatch: boolean;
  overallXp: number;
  overallLevel: number;
  currentLevelXp: number;
  levelXpRequired: number;
  remainingXp: number;
  progressPercent: number;
  overallXpStr?: string;
  overallLevelStr?: string;
  currentLevelXpStr?: string;
  levelXpRequiredStr?: string;
  remainingXpStr?: string;
  /** True multi-axis progress toward next 21-stage Rank promotion (0..100). */
  rankPromotionPercent: number;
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

function computePromotionProgressPercent(params: {
  overallLevel: number;
  minLevel: number;
  academicCurrent: number;
  minAcademicCount: number;
  combatCurrent: number;
  minCombatCount: number;
  trialRequired: boolean;
  eligibleForTrial: boolean;
}): number {
  const ratios: number[] = [];
  if (params.minLevel > 0) {
    ratios.push(Math.min(1, params.overallLevel / params.minLevel));
  }
  if (params.minAcademicCount > 0) {
    ratios.push(Math.min(1, params.academicCurrent / params.minAcademicCount));
  }
  if (params.minCombatCount > 0) {
    ratios.push(Math.min(1, params.combatCurrent / params.minCombatCount));
  }
  const avg = ratios.length > 0 ? ratios.reduce((a, b) => a + b, 0) / ratios.length : 1;
  const pct = Math.round(avg * 100);
  // If all stat gates are met and awaiting a Promotion Trial, show 99% until trial cleared
  if (pct >= 100 && params.trialRequired && params.eligibleForTrial) {
    return 99;
  }
  return Math.max(0, Math.min(100, pct));
}

function formatNextStageInfo(params: {
  worldId: string;
  stageId: UnifiedRankStageId;
  tierId: UnifiedRankTierId;
  stageOrder: number;
  overallLevel: number;
  minLevel: number;
  academicCurrent: number;
  minAcademicCount: number;
  combatCurrent: number;
  minCombatCount: number;
  trialRequired: boolean;
  eligibleForTrial: boolean;
}): UnifiedNextStageInfo {
  const label = getUnifiedStageDisplayLabel(params.worldId, params.stageId);
  const levelsRemaining = Math.max(0, params.minLevel - params.overallLevel);
  const academicRemaining = Math.max(0, params.minAcademicCount - params.academicCurrent);
  const combatRemaining = Math.max(0, params.minCombatCount - params.combatCurrent);

  const missingParts: string[] = [];
  if (levelsRemaining > 0) missingParts.push(`Lv.${params.minLevel} (+${levelsRemaining})`);
  if (academicRemaining > 0) missingParts.push(`${academicRemaining} Academic`);
  if (combatRemaining > 0) missingParts.push(`${combatRemaining} Focus/Task`);

  let shortBadgeText: string;
  let requirementSummary: string;

  if (missingParts.length === 0) {
    if (params.trialRequired) {
      shortBadgeText = `Trial Ready → ${label}`;
      requirementSummary = `All requirements met — Promotion Trial ready for ${label}.`;
    } else {
      shortBadgeText = `Ready → ${label}`;
      requirementSummary = `Promotion ready for ${label}.`;
    }
  } else {
    shortBadgeText = `${missingParts[0]} → ${label}`;
    requirementSummary = `Next (${label}): Need ${missingParts.join(' · ')}${
      params.trialRequired ? ' + Trial' : ''
    }`;
  }

  const promotionProgressPercent = computePromotionProgressPercent({
    overallLevel: params.overallLevel,
    minLevel: params.minLevel,
    academicCurrent: params.academicCurrent,
    minAcademicCount: params.minAcademicCount,
    combatCurrent: params.combatCurrent,
    minCombatCount: params.minCombatCount,
    trialRequired: params.trialRequired,
    eligibleForTrial: params.eligibleForTrial,
  });

  return {
    stageId: params.stageId,
    tierId: params.tierId,
    stageOrder: params.stageOrder,
    label,
    minLevel: params.minLevel,
    levelsRemaining,
    minAcademicCount: params.minAcademicCount,
    academicCurrent: params.academicCurrent,
    academicRemaining,
    minCombatCount: params.minCombatCount,
    combatCurrent: params.combatCurrent,
    combatRemaining,
    trialRequired: params.trialRequired,
    eligibleForTrial: params.eligibleForTrial,
    promotionProgressPercent,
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
  serverSnapshotVerified?: boolean;
}): UnifiedRpgViewModel {
  const safeUid = params.uid?.trim() || 'usr_guest';
  const worldId = params.worldId?.trim() || 'solo_leveling';
  const state = params.unifiedState ?? loadUnifiedCharacterProgress(safeUid);
  const cachedAuthXp = loadCachedAuthoritativeStudyXp(safeUid);
  const serverSnap = params.serverSnapshot ?? loadUnifiedServerSnapshot(safeUid);
  const hasServerAuthority = Boolean(serverSnap && serverSnap.ownerUid === safeUid);

  const hasExplicitAuthXp =
    typeof params.authoritativeStudyXp === 'number' &&
    Number.isFinite(params.authoritativeStudyXp) &&
    params.authoritativeStudyXp >= 0;

  // Authoritative baseline preference:
  // 1) live authoritative server snapshot XP (sole authority for signed-in users)
  // 2) explicit authoritative Study RPG XP
  // 3) cached authoritative Study RPG XP
  // 4) Unified local shadow overallXp (guest/offline fallback)
  const baselineXp = hasServerAuthority
    ? Math.floor(serverSnap!.overallXp)
    : hasExplicitAuthXp
    ? Math.floor(params.authoritativeStudyXp!)
    : cachedAuthXp ?? state.overallXp;

  const isLoading =
    params.authoritativeHydrated === false &&
    !hasExplicitAuthXp &&
    cachedAuthXp === null &&
    !hasServerAuthority;

  const levelInfo =
    !hasServerAuthority &&
    !hasExplicitAuthXp &&
    cachedAuthXp === null &&
    state.progressionModelVersion === C2_POLICY_C_MODEL_VERSION
      ? buildC2LevelProgress(state)
      : calculateUnifiedLevelProgress(baselineXp);

  // When server snapshot is authoritative, use server branchStats, rank, nextStage, and wallet
  // directly — NEVER merge local/legacy Hunter counters into server-authoritative rank.
  if (hasServerAuthority && serverSnap) {
    const academic = {
      topicsMastered: serverSnap.branchStats?.academic?.topicsMastered ?? 0,
      revisionsCompleted: serverSnap.branchStats?.academic?.revisionsCompleted ?? 0,
      goalsCompleted: serverSnap.branchStats?.academic?.goalsCompleted ?? 0,
      studySessionsCompleted: serverSnap.branchStats?.academic?.studySessionsCompleted ?? 0,
    };
    const combat = {
      verifiedFocusSessions: serverSnap.branchStats?.combat?.verifiedFocusSessions ?? 0,
      verifiedFocusMinutes: serverSnap.branchStats?.combat?.verifiedFocusMinutes ?? 0,
      tasksCompleted: serverSnap.branchStats?.combat?.tasksCompleted ?? 0,
      habitsCompleted: serverSnap.branchStats?.combat?.habitsCompleted ?? 0,
      streakMilestones: serverSnap.branchStats?.combat?.streakMilestones ?? 0,
    };

    const rankLabel = getUnifiedStageDisplayLabel(worldId, serverSnap.rankStageId);
    const req = serverSnap.nextStageRequirements;
    const nextStage = req
      ? formatNextStageInfo({
          worldId,
          stageId: req.stageId,
          tierId: req.tierId,
          stageOrder: req.stageOrder,
          overallLevel: serverSnap.overallLevel,
          minLevel: req.minLevel,
          academicCurrent: req.academicCurrent,
          minAcademicCount: req.minAcademicCount,
          combatCurrent: req.combatCurrent,
          minCombatCount: req.minCombatCount,
          trialRequired: req.trialRequired,
          eligibleForTrial: req.eligibleForTrial,
        })
      : null;

    const rankPromotionPercent = serverSnap.isMaxRankStage
      ? 100
      : nextStage?.promotionProgressPercent ?? 100;

    const serverXp = Math.floor(serverSnap.overallXp);
    const studyRpgXp = hasExplicitAuthXp
      ? Math.floor(params.authoritativeStudyXp!)
      : null;
    const serverSynced =
      hasServerAuthority && params.serverSnapshotVerified === true;
    const isC2Authoritative = serverSnap.progressionModelVersion === C2_POLICY_C_MODEL_VERSION;
    const xpSyncMismatch =
      !isC2Authoritative &&
      hasServerAuthority &&
      params.authoritativeHydrated !== false &&
      hasExplicitAuthXp &&
      Math.floor(serverSnap.overallXp) !== Math.floor(params.authoritativeStudyXp!);

    return {
      ownerUid: safeUid,
      worldId,
      isLoading,
      unifiedRpgEnabled: state.unifiedRpgEnabled,
      sourceAuthority: 'server_unified_rpg',
      serverSynced,
      serverUpdatedAt: typeof serverSnap.updatedAt === 'string' ? serverSnap.updatedAt : null,
      serverXp,
      studyRpgXp,
      xpSyncMismatch,
      overallXp: baselineXp,
      overallLevel: serverSnap.overallLevel,
      currentLevelXp: serverSnap.currentLevelXp ?? levelInfo.currentLevelXp,
      levelXpRequired: serverSnap.levelXpRequired ?? levelInfo.levelXpRequired,
      remainingXp:
        serverSnap.remainingXp ??
        Math.max(
          0,
          (serverSnap.levelXpRequired ?? levelInfo.levelXpRequired) -
            (serverSnap.currentLevelXp ?? levelInfo.currentLevelXp)
        ),
      progressPercent: serverSnap.progressPercent ?? levelInfo.progressPercent,
      ...(serverSnap.overallXpStr ? { overallXpStr: serverSnap.overallXpStr } : {}),
      ...(serverSnap.overallLevelStr ? { overallLevelStr: serverSnap.overallLevelStr } : {}),
      ...(serverSnap.currentLevelXpStr ? { currentLevelXpStr: serverSnap.currentLevelXpStr } : {}),
      ...(serverSnap.levelXpRequiredStr ? { levelXpRequiredStr: serverSnap.levelXpRequiredStr } : {}),
      ...(serverSnap.remainingXpStr ? { remainingXpStr: serverSnap.remainingXpStr } : {}),
      rankPromotionPercent,
      rankStageId: serverSnap.rankStageId,
      rankTierId: serverSnap.rankTierId,
      rankStageOrder: serverSnap.rankStageOrder,
      rankLabel,
      nextStageLabel: nextStage?.label ?? null,
      nextStage,
      eligibleForNextTrial: serverSnap.eligibleForNextTrial,
      isMaxRankStage: serverSnap.isMaxRankStage,
      academic,
      combat,
      // Strictly use server wallet balance when hydrated (never override spent coins with stale legacy balance)
      coins: Math.max(0, Math.floor(serverSnap.wallet?.balance ?? 0)),
      walletHydrated: true,
      legacyCoinsMigrated: Boolean(serverSnap.wallet?.legacyCoinsMigrated),
      quests: serverSnap.quests ?? {},
      inventory: serverSnap.inventory ?? { ownedItemIds: [], equippedBySlot: {} },
      skillPointsTotal: serverSnap.skillPointsTotal,
      skillPointsAvailable: serverSnap.skillPointsAvailable,
    };
  }

  // Local/guest fallback path when no server snapshot is available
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
    verifiedFocusSessions: state.branchStats.combat.verifiedFocusSessions,
    verifiedFocusMinutes: state.branchStats.combat.verifiedFocusMinutes,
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
  const nextStage = rankRes.nextStage
    ? formatNextStageInfo({
        worldId,
        stageId: rankRes.nextStage.id,
        tierId: rankRes.nextStage.tierId,
        stageOrder: rankRes.nextStage.stageOrder,
        overallLevel: levelInfo.overallLevel,
        minLevel: rankRes.nextStage.minLevel,
        academicCurrent: getAcademicContributionCount(resolvedState),
        minAcademicCount: rankRes.nextStage.minAcademicCount,
        combatCurrent: getCombatContributionCount(resolvedState),
        minCombatCount: rankRes.nextStage.minCombatCount,
        trialRequired: rankRes.nextStage.trialRequired,
        eligibleForTrial: rankRes.eligibleForNextTrial,
      })
    : null;

  const rankPromotionPercent = rankRes.isMaxRankStage
    ? 100
    : nextStage?.promotionProgressPercent ?? 100;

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
    sourceAuthority: 'local_fallback',
    serverSynced: false,
    serverUpdatedAt: null,
    serverXp: null,
    studyRpgXp: hasExplicitAuthXp ? Math.floor(params.authoritativeStudyXp!) : null,
    xpSyncMismatch: false,
    overallXp: baselineXp,
    overallLevel: levelInfo.overallLevel,
    currentLevelXp: levelInfo.currentLevelXp,
    levelXpRequired: levelInfo.levelXpRequired,
    remainingXp:
      levelInfo.remainingXp ??
      Math.max(0, levelInfo.levelXpRequired - levelInfo.currentLevelXp),
    progressPercent: levelInfo.progressPercent,
    ...(levelInfo.overallXpStr ? { overallXpStr: levelInfo.overallXpStr } : {}),
    ...(levelInfo.overallLevelStr ? { overallLevelStr: levelInfo.overallLevelStr } : {}),
    ...(levelInfo.currentLevelXpStr ? { currentLevelXpStr: levelInfo.currentLevelXpStr } : {}),
    ...(levelInfo.levelXpRequiredStr ? { levelXpRequiredStr: levelInfo.levelXpRequiredStr } : {}),
    ...(levelInfo.remainingXpStr ? { remainingXpStr: levelInfo.remainingXpStr } : {}),
    rankPromotionPercent,
    rankStageId: rankRes.stage.id,
    rankTierId: rankRes.stage.tierId,
    rankStageOrder: rankRes.stage.stageOrder,
    rankLabel,
    nextStageLabel: nextStage?.label ?? null,
    nextStage,
    eligibleForNextTrial: rankRes.eligibleForNextTrial,
    isMaxRankStage: rankRes.isMaxRankStage,
    academic,
    combat,
    coins: legacyCoins,
    walletHydrated: false,
    legacyCoinsMigrated: false,
    quests: {},
    inventory: { ownedItemIds: [], equippedBySlot: {} },
    skillPointsTotal,
    skillPointsAvailable,
  };
}
