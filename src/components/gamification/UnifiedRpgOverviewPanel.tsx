/**
 * FocusFlow Unified RPG — Canonical Character Overview Panel
 *
 * Powered by `getUnifiedRpgViewModel()` so GamificationHubView, HunterSystemView,
 * and SystemQuestsSection ALWAYS display the exact same:
 * - Overall XP & infinite Overall Level
 * - 21-stage canonical Rank (theme-specific substage label)
 * - Academic & Combat contribution branches (counts only — NO competing XP/Level bars)
 * - Single Universal Coin Wallet readout (legacy Hunter Coins preserved)
 * - Skill Points & Promotion Trial readiness
 *
 * Shows a clean loading skeleton while hydrating (never flashes Level 1 / 0 XP).
 * Zero Firestore reads/writes and zero automatic production migration.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { ShieldCheck, Sparkles, BookOpen, Swords, Coins, Eye } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { ThemeBadge, ThemeButton, ThemeCard } from '../ui/ThemePrimitives.tsx';
import {
  loadUnifiedCharacterProgress,
  UNIFIED_RPG_UPDATED_EVENT,
} from '../../features/gamification/unified/unifiedRpgStore.ts';
import { UNIFIED_THEME_PRESENTATION } from '../../features/gamification/unified/unifiedSystemsEngine.ts';
import {
  getUnifiedRpgViewModel,
  saveCachedAuthoritativeStudyXp,
} from '../../features/gamification/unified/unifiedRpgViewModel.ts';
import type { HunterSystemState } from '../../features/gamification/hunterSystemEngine.ts';

interface UnifiedRpgOverviewPanelProps {
  worldId?: string;
  authoritativeStudyXp?: number | null;
  authoritativeHydrated?: boolean;
  hunterState?: HunterSystemState | null;
  legacyCoins?: number;
  onWorldChange?: (worldId: string) => void;
  onOpenPassport?: () => void;
}

export const UnifiedRpgOverviewPanel: React.FC<UnifiedRpgOverviewPanelProps> = ({
  worldId = 'solo_leveling',
  authoritativeStudyXp,
  authoritativeHydrated = true,
  hunterState,
  legacyCoins,
  onWorldChange,
  onOpenPassport,
}) => {
  const { user, firebaseUser } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';

  const [unifiedState, setUnifiedState] = useState(() => loadUnifiedCharacterProgress(uid));
  const [selectedWorld, setSelectedWorld] = useState(worldId);

  useEffect(() => {
    setSelectedWorld(worldId);
  }, [worldId]);

  useEffect(() => {
    if (typeof authoritativeStudyXp === 'number' && Number.isFinite(authoritativeStudyXp) && authoritativeStudyXp > 0) {
      saveCachedAuthoritativeStudyXp(uid, authoritativeStudyXp);
    }
  }, [uid, authoritativeStudyXp]);

  useEffect(() => {
    setUnifiedState(loadUnifiedCharacterProgress(uid));
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ uid?: string; state?: typeof unifiedState }>).detail;
      if (detail?.uid === uid && detail.state) {
        setUnifiedState(detail.state);
      }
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
      }),
    [uid, selectedWorld, authoritativeStudyXp, authoritativeHydrated, hunterState, unifiedState]
  );

  const displayedCoins =
    typeof legacyCoins === 'number' && legacyCoins > vm.coins ? legacyCoins : vm.coins;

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
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {Object.values(UNIFIED_THEME_PRESENTATION).map((w) => (
          <button
            key={w.worldId}
            type="button"
            onClick={() => {
              setSelectedWorld(w.worldId);
              onWorldChange?.(w.worldId);
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border shrink-0 transition-colors ${
              selectedWorld === w.worldId
                ? 'border-[var(--ff-accent)] bg-[var(--ff-accent)]/15 text-[var(--ff-text-primary)]'
                : 'border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)] text-[var(--ff-text-muted)]'
            }`}
          >
            {w.worldId.replace('_', ' ')}
          </button>
        ))}
      </div>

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
    </ThemeCard>
  );
};
