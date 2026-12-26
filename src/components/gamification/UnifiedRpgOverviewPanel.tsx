/**
 * FocusFlow Unified RPG — Canonical Character Overview Panel
 *
 * Powered by `getUnifiedRpgViewModel()` so GamificationHubView, HunterSystemView,
 * and SystemQuestsSection ALWAYS display the exact same:
 * - Overall XP & infinite Overall Level
 * - 21-stage canonical Rank (theme-specific substage label)
 * - Academic & Combat contribution branches (counts only — NO competing XP/Level bars)
 * - Single Universal Coin Wallet readout (server-authoritative when signed in; never
 *   overridden by stale legacy local coins after spending)
 * - Reviewed Legacy Coin Import flow (explicit user confirmation, server-capped)
 * - Skill Points, Unified Skill Tree & Server RPG Sync, and Promotion Trial completion
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  ShieldCheck,
  Sparkles,
  BookOpen,
  Swords,
  Coins,
  Eye,
  Award,
  ChevronDown,
  ChevronUp,
  ArrowRightLeft,
  AlertTriangle,
  RotateCcw,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { api } from '../../lib/api.ts';
import { ThemeBadge, ThemeButton, ThemeCard } from '../ui/ThemePrimitives.tsx';
import {
  loadUnifiedCharacterProgress,
  loadUnifiedServerSnapshot,
  saveUnifiedServerSnapshot,
  UNIFIED_RPG_UPDATED_EVENT,
  type UnifiedServerHydrationSnapshot,
} from '../../features/gamification/unified/unifiedRpgStore.ts';
import {
  CORE_SKILL_TREE,
  UNIFIED_THEME_PRESENTATION,
} from '../../features/gamification/unified/unifiedSystemsEngine.ts';
import {
  getUnifiedRpgViewModel,
  saveCachedAuthoritativeStudyXp,
} from '../../features/gamification/unified/unifiedRpgViewModel.ts';
import type { HunterSystemState } from '../../features/gamification/hunterSystemEngine.ts';

interface UnifiedRpgOverviewPanelProps {
  worldId?: string;
  authoritativeStudyXp?: number | null;
  authoritativeHydrated?: boolean;
  studyRpgError?: string | null;
  hunterState?: HunterSystemState | null;
  legacyCoins?: number;
  serverSnapshotVerified?: boolean;
  serverProfileError?: string | null;
  serverProfileLoading?: boolean;
  onRetryServerProfile?: () => void;
  onWorldChange?: (worldId: string) => void;
  onOpenPassport?: () => void;
}

export const UnifiedRpgOverviewPanel: React.FC<UnifiedRpgOverviewPanelProps> = ({
  worldId = 'solo_leveling',
  authoritativeStudyXp,
  authoritativeHydrated = true,
  studyRpgError = null,
  hunterState,
  legacyCoins,
  serverSnapshotVerified = false,
  serverProfileError = null,
  serverProfileLoading = false,
  onRetryServerProfile,
  onWorldChange,
  onOpenPassport,
}) => {
  const { user, firebaseUser, showToast } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';

  const [unifiedState, setUnifiedState] = useState(() => loadUnifiedCharacterProgress(uid));
  const [serverSnap, setServerSnap] = useState<UnifiedServerHydrationSnapshot | null>(() =>
    loadUnifiedServerSnapshot(uid)
  );
  const [selectedWorld, setSelectedWorld] = useState(worldId);
  const [trialBusy, setTrialBusy] = useState(false);
  const [importBusy, setImportBusy] = useState(false);
  const [skillBusyId, setSkillBusyId] = useState<string | null>(null);
  const [showRpgSyncPanel, setShowRpgSyncPanel] = useState(false);

  useEffect(() => {
    setSelectedWorld(worldId);
  }, [worldId]);

  useEffect(() => {
    if (
      typeof authoritativeStudyXp === 'number' &&
      Number.isFinite(authoritativeStudyXp) &&
      authoritativeStudyXp > 0
    ) {
      saveCachedAuthoritativeStudyXp(uid, authoritativeStudyXp);
    }
  }, [uid, authoritativeStudyXp]);

  useEffect(() => {
    setUnifiedState(loadUnifiedCharacterProgress(uid));
    setServerSnap(loadUnifiedServerSnapshot(uid));
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ uid?: string; state?: typeof unifiedState }>).detail;
      if (detail?.uid === uid && detail.state) {
        setUnifiedState(detail.state);
      }
      setServerSnap(loadUnifiedServerSnapshot(uid));
    };
    window.addEventListener(UNIFIED_RPG_UPDATED_EVENT, handler);
    return () => window.removeEventListener(UNIFIED_RPG_UPDATED_EVENT, handler);
  }, [uid]);

  const vm = useMemo(
    () =>
      getUnifiedRpgViewModel({
        uid,
        worldId: selectedWorld,
        authoritativeStudyXp,
        authoritativeHydrated,
        hunterState,
        unifiedState,
        serverSnapshot: serverSnap,
        serverSnapshotVerified,
      }),
    [uid, selectedWorld, authoritativeStudyXp, authoritativeHydrated, hunterState, unifiedState, serverSnap, serverSnapshotVerified]
  );

  // Block wallet & server mutations while a cached snapshot is not freshly verified
  const mutationsBlocked = vm.sourceAuthority === 'server_unified_rpg' && !vm.serverSynced;

  // When server wallet is hydrated, ALWAYS trust server balance (never override spent coins with stale legacy balance)
  const displayedCoins = vm.walletHydrated
    ? vm.coins
    : typeof legacyCoins === 'number' && legacyCoins >= 0
    ? legacyCoins
    : vm.coins;

  const localLegacyCoinBalance = Math.max(0, Math.floor(legacyCoins ?? hunterState?.coins ?? 0));
  const verifiedLegacyCap = Math.max(0, Math.floor(serverSnap?.wallet?.maxAllowedLegacyCoins ?? 0));
  const importableLegacyCoins = Math.min(localLegacyCoinBalance, verifiedLegacyCap);
  const showLegacyImportPanel =
    vm.walletHydrated && !vm.legacyCoinsMigrated && localLegacyCoinBalance > 0;

  const unlockedSkillIds = serverSnap?.rpgState?.unlockedSkillIds ?? [];

  const handleCompleteTrial = async () => {
    if (trialBusy) return;
    setTrialBusy(true);
    try {
      const res = await api.completeUnifiedPromotionTrial();
      if (!res) {
        showToast('Sign in to complete your server-verified Promotion Trial.', 'info');
        return;
      }
      if (res.status === 'completed' && res.profile) {
        setServerSnap(res.profile);
        saveUnifiedServerSnapshot(uid, res.profile);
        showToast('Promotion Trial completed! Your Unified Rank has advanced.', 'success');
      } else if (res.status === 'already_completed') {
        showToast('This Promotion Trial is already completed.', 'info');
      } else {
        showToast('Promotion Trial requirements are not yet met.', 'info');
      }
    } finally {
      setTrialBusy(false);
    }
  };

  const handleReviewedLegacyCoinImport = async () => {
    if (importBusy || importableLegacyCoins <= 0) return;
    setImportBusy(true);
    try {
      const res = await api.migrateLegacyHunterCoins(importableLegacyCoins, true);
      if (!res) {
        showToast('Sign in to confirm reviewed legacy coin import.', 'info');
        return;
      }
      if (res.applied) {
        const snap = serverSnap ?? loadUnifiedServerSnapshot(uid);
        if (snap) {
          const nextSnap: UnifiedServerHydrationSnapshot = {
            ...snap,
            wallet: {
              ...snap.wallet,
              balance: res.wallet.balance,
              totalEarned: res.wallet.totalEarned,
              totalSpent: res.wallet.totalSpent,
              migratedLegacyCoins: res.wallet.migratedLegacyCoins,
              legacyCoinsMigrated: Boolean(res.wallet.legacyCoinsMigrated),
              maxAllowedLegacyCoins: res.maxAllowedLegacyCoins,
              ownedItemIds: res.wallet.ownedItemIds,
            },
          };
          setServerSnap(nextSnap);
          saveUnifiedServerSnapshot(uid, nextSnap);
        }
        showToast(
          `Imported ${importableLegacyCoins.toLocaleString()} verified legacy coins into your Universal Wallet.`,
          'success'
        );
      } else {
        showToast(
          res.reason === 'already_migrated'
            ? 'Legacy coins were already imported for this account.'
            : 'Requested amount exceeds server-verified activity cap.',
          'info'
        );
      }
    } finally {
      setImportBusy(false);
    }
  };

  const handleUnlockSkill = async (skillId: string) => {
    if (skillBusyId) return;
    setSkillBusyId(skillId);
    try {
      const res = await api.unlockUnifiedSkill(skillId);
      if (!res) {
        showToast('Sign in to unlock server-synced skills.', 'info');
        return;
      }
      if (res.status === 'unlocked' && res.profile) {
        setServerSnap(res.profile);
        saveUnifiedServerSnapshot(uid, res.profile);
        showToast('Skill unlocked and synced to your Unified RPG profile!', 'success');
      } else if (res.status === 'missing_dependency') {
        showToast('Unlock the prerequisite skill first.', 'info');
      } else if (res.status === 'insufficient_points') {
        showToast('Not enough Skill Points available.', 'info');
      }
    } finally {
      setSkillBusyId(null);
    }
  };

  const formattedUpdatedAt = useMemo(() => {
    if (!vm.serverUpdatedAt) return null;
    const d = new Date(vm.serverUpdatedAt);
    if (Number.isNaN(d.getTime())) return vm.serverUpdatedAt;
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }, [vm.serverUpdatedAt]);

  const hasCachedServerSnapshot = vm.sourceAuthority === 'server_unified_rpg';
  // Keep transport reachability distinct from XP parity so the UI never displays "SERVER SYNCED" beside "SYNC MISMATCH".
  const syncBadge = serverProfileError
    ? hasCachedServerSnapshot
      ? { tone: 'warning' as const, label: 'Stale Snapshot' }
      : { tone: 'danger' as const, label: 'Sync Failed' }
    : serverProfileLoading && hasCachedServerSnapshot
      ? { tone: 'info' as const, label: 'Checking Server' }
      : vm.serverSynced
        ? vm.xpSyncMismatch
          ? { tone: 'info' as const, label: 'Server Reachable' }
          : { tone: 'success' as const, label: 'Server Synced' }
        : hasCachedServerSnapshot
          ? { tone: 'warning' as const, label: 'Stale Snapshot' }
          : { tone: 'neutral' as const, label: 'Local / Offline' };

  return (
    <ThemeCard className="p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-indigo-500/15 text-indigo-300 shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-base font-bold text-[var(--ff-text-primary)]">
                Unified Character Identity
              </h3>
              <ThemeBadge tone="info">21-Stage Rank</ThemeBadge>
              <ThemeBadge tone={syncBadge.tone}>{syncBadge.label}</ThemeBadge>
              {vm.xpSyncMismatch && (
                <ThemeBadge tone="warning">SYNC MISMATCH</ThemeBadge>
              )}
              {formattedUpdatedAt && hasCachedServerSnapshot && (
                <span className="text-[10px] font-mono text-[var(--ff-text-muted)]">
                  Snapshot: {formattedUpdatedAt}
                </span>
              )}
              {vm.eligibleForNextTrial && (
                <ThemeBadge tone="warning">Trial Ready</ThemeBadge>
              )}
            </div>
            <p className="text-xs text-[var(--ff-text-muted)]">
              Single Overall XP, infinite Level &amp; Coin Wallet — Academic &amp; Combat are contribution branches.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {vm.eligibleForNextTrial && (
            <ThemeButton
              size="sm"
              variant="primary"
              disabled={trialBusy || mutationsBlocked}
              title={mutationsBlocked ? 'Refresh and verify the server profile before completing a trial.' : undefined}
              onClick={() => void handleCompleteTrial()}
            >
              <Award className="w-3.5 h-3.5 mr-1.5" />
              {trialBusy ? 'Completing Trial…' : 'Complete Promotion Trial'}
            </ThemeButton>
          )}
          <ThemeBadge tone="neutral">
            <Sparkles className="w-3 h-3 mr-1 inline" />
            {vm.skillPointsAvailable} SP available
          </ThemeBadge>
          {onOpenPassport && (
            <ThemeButton size="sm" variant="ghost" onClick={onOpenPassport}>
              <Eye className="w-3.5 h-3.5 mr-1.5" />
              QR Passport
            </ThemeButton>
          )}
        </div>
      </div>

      {/* World / Theme selector — changes presentation labels ONLY, never XP/Level/Rank/Coins */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
        {Object.values(UNIFIED_THEME_PRESENTATION).map((w) => {
          const prettyLabel =
            w.worldId === 'minimal_rpg'
              ? 'Minimal RPG'
              : w.worldId
                  .split('_')
                  .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
                  .join(' ');
          return (
            <button
              key={w.worldId}
              type="button"
              onClick={() => {
                setSelectedWorld(w.worldId);
                onWorldChange?.(w.worldId);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border shrink-0 whitespace-nowrap transition-colors ${
                selectedWorld === w.worldId
                  ? 'border-[var(--ff-accent)] bg-[var(--ff-accent)]/15 text-[var(--ff-text-primary)]'
                  : 'border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)] text-[var(--ff-text-muted)]'
              }`}
            >
              {prettyLabel}
            </button>
          );
        })}
      </div>

      {/* Explicit API Error Banner (never masquerade a failed fetch as Server Synced) */}
      {serverProfileError && (
        <div
          role="alert"
          data-testid="unified-profile-error-banner"
          className="p-3.5 rounded-xl border border-amber-500/40 bg-amber-500/10 flex flex-wrap items-center justify-between gap-3 text-xs"
        >
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="min-w-0 space-y-0.5">
              <div className="font-bold text-amber-200">
                {hasCachedServerSnapshot ? 'SYNC FAILED — STALE SNAPSHOT' : 'SYNC FAILED'}
              </div>
              <p className="text-[var(--ff-text-muted)] break-words">
                {serverProfileError}
                {hasCachedServerSnapshot && formattedUpdatedAt
                  ? ` Showing cached server snapshot from ${formattedUpdatedAt}. Wallet mutations are paused until re-verified.`
                  : ''}
              </p>
            </div>
          </div>
          {onRetryServerProfile && (
            <ThemeButton size="sm" variant="secondary" onClick={onRetryServerProfile}>
              <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
              Retry
            </ThemeButton>
          )}
        </div>
      )}

      {/* Explicit Server vs Independent Study RPG XP Mismatch Guard (diagnostic only — never merges).
          Retry is reserved strictly for failed/stale reads so two stacked Retry buttons never appear. */}
      {vm.xpSyncMismatch && vm.serverXp !== null && vm.studyRpgXp !== null && (
        <div
          role="status"
          data-testid="unified-xp-mismatch-banner"
          className="p-3.5 rounded-xl border border-amber-500/40 bg-amber-500/10 flex flex-wrap items-center justify-between gap-3 text-xs"
        >
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="min-w-0 space-y-0.5">
              <div className="font-bold text-amber-200">SYNC MISMATCH</div>
              <p className="text-[var(--ff-text-muted)] break-words">
                Unified Server XP: <strong className="text-[var(--ff-text-primary)]">{vm.serverXp.toLocaleString()} XP</strong>{' '}
                · Study RPG XP: <strong className="text-[var(--ff-text-primary)]">{vm.studyRpgXp.toLocaleString()} XP</strong>
                {formattedUpdatedAt ? ` · Server updatedAt: ${formattedUpdatedAt}` : ''}.
                Neither balance has been overwritten or summed. Reconcile only after inspecting the authenticated server baseline.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Independent Study RPG Baseline Unavailable Notice (no fabricated comparison) */}
      {!vm.xpSyncMismatch && studyRpgError && hasCachedServerSnapshot && (
        <div
          role="status"
          data-testid="study-rpg-baseline-error"
          className="px-3.5 py-2.5 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)] text-[11px] text-[var(--ff-text-muted)]"
        >
          Study RPG baseline unavailable for parity check: {studyRpgError}
        </div>
      )}

      {/* Single Player Status Plate (loading skeleton prevents Level 1 / 0 XP flash) */}
      {vm.isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 animate-pulse">
          <div className="h-24 rounded-xl bg-slate-700/25 border border-[var(--ff-border-color)]" />
          <div className="h-24 rounded-xl bg-slate-700/25 border border-[var(--ff-border-color)]" />
          <div className="h-24 rounded-xl bg-slate-700/25 border border-[var(--ff-border-color)]" />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="p-4 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)] space-y-1">
            <div className="text-[11px] uppercase tracking-wider text-[var(--ff-text-muted)] font-semibold">
              Overall Level &amp; Rank
            </div>
            <div
              className="text-lg sm:text-xl font-black text-[var(--ff-text-primary)] break-words"
              data-testid="unified-level-rank"
            >
              Lv.{vm.overallLevel} · {vm.rankLabel}
            </div>
            <div className="text-xs text-[var(--ff-text-muted)]" data-testid="unified-xp-readout">
              {vm.overallXp.toLocaleString()} XP · {vm.currentLevelXp.toLocaleString()} /{' '}
              {vm.levelXpRequired.toLocaleString()} ({vm.progressPercent}%)
            </div>
            <div className="w-full h-1.5 rounded-full bg-slate-700/40 overflow-hidden mt-2">
              <div
                className="h-full bg-indigo-400 transition-all"
                style={{ width: `${vm.progressPercent}%` }}
              />
            </div>
          </div>

          <div className="p-4 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)] space-y-1">
            <div className="text-[11px] uppercase tracking-wider text-[var(--ff-text-muted)] font-semibold flex items-center gap-1.5">
              <BookOpen className="w-3.5 h-3.5 text-sky-400" />
              Academic Branch (Stats Only)
            </div>
            <div className="text-sm font-semibold text-[var(--ff-text-primary)]">
              {vm.academic.topicsMastered} topics · {vm.academic.revisionsCompleted} revisions
            </div>
            <div className="text-xs text-[var(--ff-text-muted)]">
              {vm.academic.goalsCompleted} goals · {vm.academic.studySessionsCompleted} study sessions
            </div>
          </div>

          <div className="p-4 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)] space-y-1">
            <div className="text-[11px] uppercase tracking-wider text-[var(--ff-text-muted)] font-semibold flex items-center gap-1.5">
              <Swords className="w-3.5 h-3.5 text-amber-400" />
              Combat Branch &amp; Wallet
            </div>
            <div className="text-sm font-semibold text-[var(--ff-text-primary)]">
              {vm.combat.verifiedFocusSessions} focus · {vm.combat.tasksCompleted} tasks
            </div>
            <div
              className="text-xs text-amber-300 flex items-center gap-1"
              data-testid="unified-coin-wallet"
            >
              <Coins className="w-3.5 h-3.5" />
              {displayedCoins.toLocaleString()} Universal Coins
            </div>
          </div>
        </div>
      )}

      {/* Reviewed Legacy Coin Import Flow (one-time, server-capped, never automatic) */}
      {showLegacyImportPanel && (
        <div
          className="p-3.5 rounded-xl border border-amber-500/35 bg-amber-500/10 flex flex-wrap items-center justify-between gap-3"
          data-testid="legacy-coin-review-panel"
        >
          <div className="space-y-0.5 text-xs">
            <div className="font-bold text-amber-200 flex items-center gap-1.5">
              <ArrowRightLeft className="w-3.5 h-3.5" />
              Review &amp; Import Legacy Coins
            </div>
            <div className="text-[var(--ff-text-muted)]">
              Local legacy balance: <strong>{localLegacyCoinBalance.toLocaleString()}</strong> · Server-verified cap:{' '}
              <strong>{verifiedLegacyCap.toLocaleString()}</strong>
              {importableLegacyCoins > 0
                ? ` · Eligible to import: ${importableLegacyCoins.toLocaleString()} coins (one-time).`
                : ' · Complete verified activities to unlock legacy coin verification.'}
            </div>
          </div>
          <ThemeButton
            size="sm"
            variant="primary"
            disabled={importBusy || importableLegacyCoins <= 0 || mutationsBlocked}
            title={mutationsBlocked ? 'Verify server profile before importing legacy coins.' : undefined}
            onClick={() => void handleReviewedLegacyCoinImport()}
          >
            {importBusy
              ? 'Importing…'
              : `Confirm Reviewed Import (${importableLegacyCoins.toLocaleString()})`}
          </ThemeButton>
        </div>
      )}

      {/* Compact Collapsible Unified Skill Tree & Server RPG Sync */}
      {vm.walletHydrated && (
        <div className="rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)] overflow-hidden">
          <button
            type="button"
            onClick={() => setShowRpgSyncPanel((prev) => !prev)}
            className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-semibold text-[var(--ff-text-primary)] hover:bg-white/5 transition-colors"
          >
            <span className="flex items-center gap-2">
              <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
              Unified Skill Tree &amp; Server RPG Sync ({unlockedSkillIds.length}/{CORE_SKILL_TREE.length} skills · {vm.skillPointsAvailable} SP)
            </span>
            {showRpgSyncPanel ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {showRpgSyncPanel && (
            <div className="px-4 pb-4 pt-1 space-y-3 border-t border-[var(--ff-border-color)]">
              {serverSnap?.rpgState && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] text-[var(--ff-text-muted)]">
                  <div className="rounded-lg border border-[var(--ff-border-color)] px-2.5 py-2">
                    <span className="font-semibold text-[var(--ff-text-primary)]">Boss:</span>{' '}
                    {serverSnap.rpgState.activeBoss.name} ({serverSnap.rpgState.activeBoss.currentHp}/
                    {serverSnap.rpgState.activeBoss.maxHp} HP)
                  </div>
                  <div className="rounded-lg border border-[var(--ff-border-color)] px-2.5 py-2">
                    <span className="font-semibold text-[var(--ff-text-primary)]">Dungeon:</span>{' '}
                    Floor {serverSnap.rpgState.activeDungeon.currentFloor} (Max cleared:{' '}
                    {serverSnap.rpgState.activeDungeon.maxClearedFloor})
                  </div>
                  <div className="rounded-lg border border-[var(--ff-border-color)] px-2.5 py-2">
                    <span className="font-semibold text-[var(--ff-text-primary)]">Legion:</span>{' '}
                    {serverSnap.rpgState.legionSoldiers.length} server-synced allies
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {CORE_SKILL_TREE.map((node) => {
                  const unlocked = unlockedSkillIds.includes(node.id);
                  const prereqMet = !node.requiresSkillId || unlockedSkillIds.includes(node.requiresSkillId);
                  const canAfford = vm.skillPointsAvailable >= node.costPoints;
                  const busy = skillBusyId === node.id;
                  return (
                    <div
                      key={node.id}
                      className="rounded-lg border border-[var(--ff-border-color)] p-2.5 flex flex-col justify-between gap-2 text-xs"
                    >
                      <div>
                        <div className="font-bold text-[var(--ff-text-primary)]">{node.name}</div>
                        <div className="text-[11px] text-[var(--ff-text-muted)] capitalize">
                          {node.rarity} · {node.branch} mastery
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] uppercase tracking-wider text-[var(--ff-text-muted)]">
                          {node.branch} · {node.costPoints} SP
                        </span>
                        {unlocked ? (
                          <ThemeBadge tone="success">Unlocked</ThemeBadge>
                        ) : (
                          <ThemeButton
                            size="sm"
                            variant="secondary"
                            disabled={!prereqMet || !canAfford || busy || mutationsBlocked}
                            title={mutationsBlocked ? 'Verify server profile before unlocking skills.' : undefined}
                            onClick={() => void handleUnlockSkill(node.id)}
                          >
                            {busy ? 'Unlocking…' : !prereqMet ? 'Locked' : `Unlock (${node.costPoints} SP)`}
                          </ThemeButton>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </ThemeCard>
  );
};
