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

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  RefreshCw,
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
  Search,
  Copy,
  Check,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import {
  api,
  type SanitizedGamificationSyncDiagnostic,
  type ServerBaselinePreview,
} from '../../lib/api.ts';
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
  /** Optional cached Study RPG Hub balance for diagnostic parity checking (read-only; never overwrites server XP). */
  studyRpgHubDiagnosticXp?: number | null;
  /** Browser-only claimed Daily Mission XP excluded from server parity comparison (displayed transparently). */
  localMissionBonusXp?: number;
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
  studyRpgHubDiagnosticXp = null,
  localMissionBonusXp = 0,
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
  const activeUidRef = useRef(uid);
  activeUidRef.current = uid;

  const [unifiedState, setUnifiedState] = useState(() => loadUnifiedCharacterProgress(uid));
  const [serverSnap, setServerSnap] = useState<UnifiedServerHydrationSnapshot | null>(() =>
    loadUnifiedServerSnapshot(uid)
  );
  const [selectedWorld, setSelectedWorld] = useState(worldId);
  const [trialBusy, setTrialBusy] = useState(false);
  const [importBusy, setImportBusy] = useState(false);
  const [skillBusyId, setSkillBusyId] = useState<string | null>(null);
  const [showRpgSyncPanel, setShowRpgSyncPanel] = useState(false);
  const [diagLoading, setDiagLoading] = useState(false);
  const [diagError, setDiagError] = useState<string | null>(null);
  const [diagResult, setDiagResult] = useState<SanitizedGamificationSyncDiagnostic | null>(null);
  const [diagCopied, setDiagCopied] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [baselinePreview, setBaselinePreview] = useState<ServerBaselinePreview | null>(null);
  const [seedBusy, setSeedBusy] = useState(false);
  const [seedError, setSeedError] = useState<string | null>(null);
  const [reconciling, setReconciling] = useState(false);
  const reconciledMismatchKeyRef = useRef<string | null>(null);

  useEffect(() => {
    setDiagLoading(false);
    setDiagError(null);
    setDiagResult(null);
    setDiagCopied(false);
    setPreviewLoading(false);
    setPreviewError(null);
    setBaselinePreview(null);
    setSeedBusy(false);
    setSeedError(null);
  }, [uid]);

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

  const handleInspectServerState = async () => {
    if (diagLoading || !firebaseUser?.uid) return;
    const requestedUid = uid;
    setDiagLoading(true);
    setDiagError(null);
    setDiagCopied(false);
    try {
      const result = await api.getGamificationSyncDiagnostic();
      if (activeUidRef.current !== requestedUid) return;
      setDiagResult(result);
    } catch (err) {
      if (activeUidRef.current !== requestedUid) return;
      setDiagResult(null);
      setDiagError(
        err instanceof Error ? err.message : 'Unable to inspect persisted server state.'
      );
    } finally {
      if (activeUidRef.current === requestedUid) {
        setDiagLoading(false);
      }
    }
  };

  const handleCopyDiagnosticJson = async () => {
    if (!diagResult) return;
    const jsonText = JSON.stringify(diagResult, null, 2);
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(jsonText);
        setDiagCopied(true);
        showToast('Copied sanitized server diagnostic JSON.', 'success');
        window.setTimeout(() => setDiagCopied(false), 2000);
        return;
      }
      showToast('Clipboard unavailable in this browser context.', 'info');
    } catch {
      showToast('Could not copy diagnostic JSON to clipboard.', 'error');
    }
  };

  const handlePreviewServerBaseline = async () => {
    if (previewLoading || !firebaseUser?.uid) return;
    const requestedUid = uid;
    setPreviewLoading(true);
    setPreviewError(null);
    setSeedError(null);
    try {
      const preview = await api.getGamificationBaselinePreview();
      if (activeUidRef.current !== requestedUid) return;
      setBaselinePreview(preview);
    } catch (err) {
      if (activeUidRef.current !== requestedUid) return;
      setBaselinePreview(null);
      setPreviewError(
        err instanceof Error ? err.message : 'Unable to compute server baseline preview.'
      );
    } finally {
      if (activeUidRef.current === requestedUid) {
        setPreviewLoading(false);
      }
    }
  };

  const handleConfirmSeedBaseline = async () => {
    if (
      seedBusy ||
      !firebaseUser?.uid ||
      !baselinePreview?.canSeedBaseline ||
      baselinePreview.computedTotalXP <= 0
    ) {
      return;
    }
    const requestedUid = uid;
    setSeedBusy(true);
    setSeedError(null);
    try {
      const res = await api.seedGamificationBaseline(true);
      if (activeUidRef.current !== requestedUid) return;
      setBaselinePreview(res.preview);
      if (res.seeded && res.profile) {
        setServerSnap(res.profile);
        saveUnifiedServerSnapshot(requestedUid, res.profile);
        setDiagResult((prev) =>
          prev
            ? {
                ...prev,
                hasPersistedStateDoc: true,
                hasPersistedProfile: true,
                profileTotalXP: res.preview.computedTotalXP,
                profileLevel: res.preview.computedLevel,
                profileUserIdMatchesAuth: true,
                hasPersistedUnifiedState: true,
                unifiedOverallXp: res.profile!.overallXp,
                unifiedOverallLevel: res.profile!.overallLevel,
                unifiedUpdatedAt: res.profile!.updatedAt,
                unifiedOwnerUidMatchesAuth: true,
              }
            : prev
        );
        showToast(
          `Seeded server baseline: ${res.preview.computedTotalXP.toLocaleString()} XP (Lv.${res.preview.computedLevel}).`,
          'success'
        );
        onRetryServerProfile?.();
      } else {
        setSeedError(res.reason || 'Server declined to seed baseline.');
      }
    } catch (err) {
      if (activeUidRef.current !== requestedUid) return;
      setSeedError(
        err instanceof Error ? err.message : 'Failed to seed server gamification baseline.'
      );
    } finally {
      if (activeUidRef.current === requestedUid) {
        setSeedBusy(false);
      }
    }
  };

  const hasCachedServerSnapshot = vm.sourceAuthority === 'server_unified_rpg';
  const validHubDiagnosticXp =
    typeof studyRpgHubDiagnosticXp === 'number' &&
    Number.isFinite(studyRpgHubDiagnosticXp) &&
    studyRpgHubDiagnosticXp > 0
      ? Math.floor(studyRpgHubDiagnosticXp)
      : null;
  const hasDiagnosticHubMismatch =
    !vm.xpSyncMismatch &&
    vm.serverXp !== null &&
    validHubDiagnosticXp !== null &&
    validHubDiagnosticXp !== vm.serverXp;
  const anyXpMismatch = vm.xpSyncMismatch || hasDiagnosticHubMismatch;
  const effectiveDisplayStudyXp = vm.xpSyncMismatch ? vm.studyRpgXp : validHubDiagnosticXp;

  const handleReconcileServerState = async () => {
    if (reconciling || !firebaseUser?.uid) return;
    const requestedUid = uid;
    setReconciling(true);
    try {
      const fresh = await api.getUnifiedRpgProfile();
      if (activeUidRef.current !== requestedUid) return;
      if (fresh) {
        setServerSnap(fresh);
        saveUnifiedServerSnapshot(requestedUid, fresh);
      }
      onRetryServerProfile?.();
      showToast('Refreshed Unified Server RPG baseline.', 'success');
    } catch {
      if (activeUidRef.current === requestedUid) {
        showToast('Could not refresh Unified Server state. Please retry.', 'error');
      }
    } finally {
      if (activeUidRef.current === requestedUid) {
        setReconciling(false);
      }
    }
  };

  useEffect(() => {
    if (!anyXpMismatch || !firebaseUser?.uid || vm.serverXp === null || effectiveDisplayStudyXp === null) {
      return;
    }
    const key = `${uid}:${vm.serverXp}:${effectiveDisplayStudyXp}`;
    if (reconciledMismatchKeyRef.current === key) return;
    reconciledMismatchKeyRef.current = key;
    void api
      .getUnifiedRpgProfile()
      .then((fresh) => {
        if (activeUidRef.current !== uid || !fresh) return;
        setServerSnap(fresh);
        saveUnifiedServerSnapshot(uid, fresh);
      })
      .catch(() => {
        // Non-fatal; user can still click Reconcile & Refresh manually
      });
  }, [anyXpMismatch, firebaseUser?.uid, uid, vm.serverXp, effectiveDisplayStudyXp]);
  const mismatchSourceLabel = vm.xpSyncMismatch ? 'Study RPG XP' : 'Study RPG Hub XP';

  // Keep transport reachability distinct from XP parity so the UI never displays "SERVER SYNCED" beside "SYNC MISMATCH".
  const syncBadge = serverProfileError
    ? hasCachedServerSnapshot
      ? { tone: 'warning' as const, label: 'Stale Snapshot' }
      : { tone: 'danger' as const, label: 'Sync Failed' }
    : serverProfileLoading && hasCachedServerSnapshot
      ? { tone: 'info' as const, label: 'Checking Server' }
      : vm.serverSynced
        ? anyXpMismatch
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
              {anyXpMismatch && (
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
          {Boolean(firebaseUser?.uid) && (
            <ThemeButton
              size="sm"
              variant="secondary"
              disabled={diagLoading}
              data-testid="inspect-server-state-btn"
              title="Read-only check of users/{uid}/gamification/state (1 Firestore doc read, zero UIDs or tokens exposed)."
              onClick={() => void handleInspectServerState()}
            >
              <Search className="w-3.5 h-3.5 mr-1.5" />
              {diagLoading ? 'Inspecting…' : 'Inspect Server State'}
            </ThemeButton>
          )}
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
      {anyXpMismatch && vm.serverXp !== null && effectiveDisplayStudyXp !== null && (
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
                · {mismatchSourceLabel}: <strong className="text-[var(--ff-text-primary)]">{effectiveDisplayStudyXp.toLocaleString()} XP</strong>
                {formattedUpdatedAt ? ` · Server updatedAt: ${formattedUpdatedAt}` : ''}.
                Neither balance has been overwritten or summed. Reconcile only after inspecting the authenticated server baseline.
              </p>
            </div>
          </div>
          {firebaseUser?.uid && (
            <ThemeButton
              size="sm"
              variant="secondary"
              data-testid="reconcile-sync-mismatch-btn"
              disabled={reconciling}
              onClick={() => void handleReconcileServerState()}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${reconciling ? 'animate-spin' : ''}`} />
              {reconciling ? 'Syncing…' : 'Reconcile & Refresh'}
            </ThemeButton>
          )}
        </div>
      )}

      {/* Read-Only Server State Diagnostic Panel (on-demand click only; zero UIDs/tokens exposed) */}
      {(diagResult || diagError) && (
        <div
          role="region"
          aria-label="Read-only server state diagnostic"
          data-testid="server-sync-diagnostic-card"
          className="p-3.5 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)] space-y-3 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-bold text-[var(--ff-text-primary)]">
                Persisted Server State Diagnostic
              </span>
              <ThemeBadge tone="info">Read-Only · 1 Doc Read</ThemeBadge>
            </div>
            <div className="flex items-center gap-1.5">
              {diagResult && (
                <ThemeButton
                  size="sm"
                  variant="secondary"
                  data-testid="copy-sync-diagnostic-json-btn"
                  onClick={() => void handleCopyDiagnosticJson()}
                >
                  {diagCopied ? (
                    <Check className="w-3.5 h-3.5 mr-1 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 mr-1" />
                  )}
                  {diagCopied ? 'Copied' : 'Copy JSON'}
                </ThemeButton>
              )}
              <ThemeButton
                size="sm"
                variant="ghost"
                aria-label="Close diagnostic panel"
                onClick={() => {
                  setDiagResult(null);
                  setDiagError(null);
                  setDiagCopied(false);
                  setBaselinePreview(null);
                  setPreviewError(null);
                  setSeedError(null);
                }}
              >
                <X className="w-3.5 h-3.5" />
              </ThemeButton>
            </div>
          </div>

          {diagError ? (
            <div className="text-amber-200 break-words">{diagError}</div>
          ) : (
            diagResult && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 font-mono text-[11px]">
                  {[
                    ['hasPersistedStateDoc', String(diagResult.hasPersistedStateDoc)],
                    ['hasPersistedProfile', String(diagResult.hasPersistedProfile)],
                    ['profileTotalXP', String(diagResult.profileTotalXP)],
                    ['profileLevel', String(diagResult.profileLevel)],
                    ['profileUserIdMatchesAuth', String(diagResult.profileUserIdMatchesAuth)],
                    ['hasPersistedUnifiedState', String(diagResult.hasPersistedUnifiedState)],
                    ['unifiedOverallXp', String(diagResult.unifiedOverallXp)],
                    ['unifiedOverallLevel', String(diagResult.unifiedOverallLevel)],
                    ['unifiedOwnerUidMatchesAuth', String(diagResult.unifiedOwnerUidMatchesAuth)],
                    ['unifiedUpdatedAt', String(diagResult.unifiedUpdatedAt)],
                    ['recentEventIdsCount', String(diagResult.recentEventIdsCount)],
                    [
                      'unifiedLifetimeUniqueSourceKeysCount',
                      String(diagResult.unifiedLifetimeUniqueSourceKeysCount),
                    ],
                    ['unifiedWalletBalance', String(diagResult.unifiedWalletBalance)],
                    ['unifiedLegacyCoinsMigrated', String(diagResult.unifiedLegacyCoinsMigrated)],
                    ['checkedAt', diagResult.checkedAt],
                  ].map(([label, val]) => (
                    <div
                      key={label}
                      className="rounded-lg border border-[var(--ff-border-color)] bg-black/15 px-2.5 py-1.5 min-w-0"
                    >
                      <div className="text-[10px] text-[var(--ff-text-muted)] truncate">{label}</div>
                      <div className="text-[var(--ff-text-primary)] break-all">{val}</div>
                    </div>
                  ))}
                </div>

                {/* Part B: Read-only reconciliation preview for ALL accounts (missing OR existing docs);
                    one-time seed button stays strictly gated on baselinePreview.canSeedBaseline (!hasPersistedStateDoc). */}
                {Boolean(firebaseUser?.uid) && (
                  <div
                    data-testid="server-baseline-reconciliation-box"
                    className="rounded-xl border border-indigo-400/30 bg-indigo-500/10 p-3 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="font-bold text-[var(--ff-text-primary)]">
                          {diagResult.hasPersistedStateDoc
                            ? 'Read-only server reconciliation preview'
                            : 'No persisted server baseline exists yet'}
                        </div>
                        <p className="text-[11px] text-[var(--ff-text-muted)]">
                          {diagResult.hasPersistedStateDoc
                            ? 'Compare the persisted server state against verified Firestore source records (zero writes, never overwrites existing data).'
                            : 'Run a read-only server preview computed directly from your Firestore records (zero client XP trusted, zero coins fabricated).'}
                        </p>
                      </div>
                      <ThemeButton
                        size="sm"
                        variant="secondary"
                        disabled={previewLoading || seedBusy}
                        data-testid="preview-server-baseline-btn"
                        onClick={() => void handlePreviewServerBaseline()}
                      >
                        <Search className="w-3.5 h-3.5 mr-1.5" />
                        {previewLoading ? 'Computing Preview…' : 'Preview Server Baseline'}
                      </ThemeButton>
                    </div>

                    {previewError && (
                      <div className="text-[11px] text-amber-200 break-words">{previewError}</div>
                    )}

                    {baselinePreview && (
                      <div
                        data-testid="server-baseline-preview-details"
                        className="rounded-lg border border-[var(--ff-border-color)] bg-black/20 p-3 space-y-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="font-bold text-[var(--ff-text-primary)]">
                            Server-Computed Baseline: {baselinePreview.computedTotalXP.toLocaleString()} XP · Lv.{baselinePreview.computedLevel} · {baselinePreview.computedRankStageId.replace(/_/g, ' ')} (Stage {baselinePreview.computedRankStageOrder}/21)
                          </div>
                          <ThemeBadge tone={baselinePreview.canSeedBaseline ? 'warning' : 'success'}>
                            {baselinePreview.canSeedBaseline ? 'Ready to Seed Once' : 'Already Persisted'}
                          </ThemeBadge>
                        </div>

                        {baselinePreview.hasPersistedStateDoc && (
                          <div className="rounded-md border border-white/10 bg-black/25 px-2.5 py-1.5 text-[11px] font-mono text-[var(--ff-text-muted)]">
                            Existing Profile: {baselinePreview.existingProfileTotalXP ?? 'null'} XP · Existing Unified: {baselinePreview.existingUnifiedOverallXp ?? 'null'} XP · Delta vs Profile: {baselinePreview.xpDeltaVsServerProfile >= 0 ? `+${baselinePreview.xpDeltaVsServerProfile.toLocaleString()}` : baselinePreview.xpDeltaVsServerProfile.toLocaleString()} XP
                          </div>
                        )}

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono">
                          <div>Tasks: {baselinePreview.sourceCounts.completedTasks} (+{baselinePreview.sourceCounts.completedPlanTasks} plan)</div>
                          <div>Focus: {baselinePreview.sourceCounts.completedFocusSessions} ({baselinePreview.sourceCounts.verifiedFocusMinutes}m)</div>
                          <div>Topics: {baselinePreview.sourceCounts.masteredTopics} mastered ({baselinePreview.sourceCounts.archivedXpTopics} archived)</div>
                          <div>Partial: {baselinePreview.sourceCounts.partialTopics} · Rev: {baselinePreview.sourceCounts.completedRevisions}</div>
                          <div>Study Goals: {baselinePreview.sourceCounts.completedStudyGoals}</div>
                          <div>Habits: {baselinePreview.sourceCounts.habitCheckins} check-ins</div>
                          <div>Bills/Savings: {baselinePreview.sourceCounts.paidBills}/{baselinePreview.sourceCounts.savingsGoalsFunded}</div>
                          <div>Achievements: {baselinePreview.computedAchievementsUnlocked} · SP: {baselinePreview.computedSkillPointsTotal}</div>
                        </div>

                        <p className="text-[11px] text-[var(--ff-text-muted)]">
                          Excludes browser-only claimed daily missions. Coins start at 0 (use Reviewed Legacy Coin Import separately).
                          {baselinePreview.canSeedBaseline
                            ? ' Seed executes once inside a Firestore transaction and refuses to overwrite an existing document.'
                            : ' Automatic overwrite of an existing persisted document is disabled for safety — review the delta above before any manual repair.'}
                        </p>

                        {seedError && (
                          <div className="text-[11px] text-amber-200 break-words">{seedError}</div>
                        )}

                        {baselinePreview.canSeedBaseline && (
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            <ThemeButton
                              size="sm"
                              variant="primary"
                              disabled={seedBusy || baselinePreview.computedTotalXP <= 0}
                              data-testid="confirm-seed-baseline-btn"
                              onClick={() => void handleConfirmSeedBaseline()}
                            >
                              <ShieldCheck className="w-3.5 h-3.5 mr-1.5" />
                              {seedBusy
                                ? 'Seeding Baseline…'
                                : `Confirm One-Time Seed (${baselinePreview.computedTotalXP.toLocaleString()} XP)`}
                            </ThemeButton>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          )}
        </div>
      )}

      {/* Independent Study RPG Baseline Unavailable Notice (no fabricated comparison) */}
      {!anyXpMismatch && studyRpgError && hasCachedServerSnapshot && (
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
            {localMissionBonusXp > 0 && (
              <div
                className="text-[10px] text-[var(--ff-text-muted)] pt-1"
                data-testid="local-mission-bonus-note"
              >
                +{localMissionBonusXp.toLocaleString()} XP local Daily Missions (browser-only, excluded from server parity)
              </div>
            )}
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
