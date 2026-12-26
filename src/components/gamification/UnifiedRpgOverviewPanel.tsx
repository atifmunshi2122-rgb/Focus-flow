/**
 * FocusFlow Unified RPG — Opt-In Preview & Status Panel (Zero Firestore Reads/Writes)
 *
 * Displays ONE unified player identity (Overall Level, Overall XP, 21-stage Rank with
 * theme-specific substage label, Academic & Combat contribution counts — NO competing
 * XP/Level bars — and ONE universal Coin Wallet readout) plus a safe opt-in shadow
 * flag toggle (`unifiedRpgEnabled`, default OFF).
 *
 * Does NOT run production migration or overwrite legacy Study RPG / Hunter balances.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { ShieldCheck, Sparkles, BookOpen, Swords, Coins, Eye } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { ThemeBadge, ThemeButton, ThemeCard } from '../ui/ThemePrimitives.tsx';
import {
  calculateUnifiedLevelProgress,
  resolveUnifiedRankStage,
} from '../../features/gamification/unified/unifiedRpgEngine.ts';
import {
  loadUnifiedCharacterProgress,
  setUnifiedRpgEnabled,
  UNIFIED_RPG_UPDATED_EVENT,
} from '../../features/gamification/unified/unifiedRpgStore.ts';
import {
  getUnifiedStageDisplayLabel,
  UNIFIED_THEME_PRESENTATION,
} from '../../features/gamification/unified/unifiedSystemsEngine.ts';
import { createDefaultCoinWallet } from '../../features/gamification/unified/unifiedCoinWallet.ts';

interface UnifiedRpgOverviewPanelProps {
  worldId?: string;
  legacyCoins?: number;
  authoritativeBaselineXp?: number;
  onOpenPassport?: () => void;
}

export const UnifiedRpgOverviewPanel: React.FC<UnifiedRpgOverviewPanelProps> = ({
  worldId = 'solo_leveling',
  legacyCoins = 0,
  authoritativeBaselineXp,
  onOpenPassport,
}) => {
  const { user, firebaseUser } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';

  const [state, setState] = useState(() => loadUnifiedCharacterProgress(uid));
  const [selectedWorld, setSelectedWorld] = useState(worldId);

  useEffect(() => {
    setState(loadUnifiedCharacterProgress(uid));
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ uid?: string; state?: typeof state }>).detail;
      if (detail?.uid === uid && detail.state) {
        setState(detail.state);
      }
    };
    window.addEventListener(UNIFIED_RPG_UPDATED_EVENT, handler);
    return () => window.removeEventListener(UNIFIED_RPG_UPDATED_EVENT, handler);
  }, [uid]);

  const effectiveXp =
    authoritativeBaselineXp !== undefined && state.overallXp === 0
      ? authoritativeBaselineXp
      : state.overallXp;
  const levelInfo = useMemo(() => calculateUnifiedLevelProgress(effectiveXp), [effectiveXp]);
  const rankRes = useMemo(
    () =>
      resolveUnifiedRankStage({
        ...state,
        overallXp: effectiveXp,
        overallLevel: levelInfo.overallLevel,
      }),
    [state, effectiveXp, levelInfo.overallLevel]
  );

  const stageLabel = getUnifiedStageDisplayLabel(selectedWorld, rankRes.stage.id);
  const wallet = useMemo(() => createDefaultCoinWallet(uid), [uid]);
  const displayedCoins = wallet.balance > 0 ? wallet.balance : Math.max(0, legacyCoins);

  const handleToggleShadow = () => {
    const next = setUnifiedRpgEnabled(uid, !state.unifiedRpgEnabled);
    setState(next);
  };

  return (
    <ThemeCard className="p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-indigo-500/15 text-indigo-300">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-base font-bold text-[var(--ff-text-primary)]">
                Unified RPG Identity (Shadow Preview)
              </h3>
              <ThemeBadge tone={state.unifiedRpgEnabled ? 'success' : 'neutral'}>
                {state.unifiedRpgEnabled ? 'Shadow ON' : 'Shadow OFF'}
              </ThemeBadge>
              <ThemeBadge tone="neutral">No Production Migration</ThemeBadge>
            </div>
            <p className="text-xs text-[var(--ff-text-muted)]">
              One Overall XP, one Infinite Level, 21-stage Rank &amp; one Coin Wallet — Academic &amp; Combat are contribution branches only.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <ThemeButton size="sm" variant="secondary" onClick={handleToggleShadow}>
            <Sparkles className="w-3.5 h-3.5 mr-1.5" />
            {state.unifiedRpgEnabled ? 'Disable Shadow Mode' : 'Enable Shadow Mode'}
          </ThemeButton>
          {onOpenPassport && (
            <ThemeButton size="sm" variant="ghost" onClick={onOpenPassport}>
              <Eye className="w-3.5 h-3.5 mr-1.5" />
              QR Passport
            </ThemeButton>
          )}
        </div>
      </div>

      {/* World / Theme selector (changes presentation labels ONLY, never XP/Level/Rank) */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {Object.values(UNIFIED_THEME_PRESENTATION).map((w) => (
          <button
            key={w.worldId}
            type="button"
            onClick={() => setSelectedWorld(w.worldId)}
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

      {/* Single Player Status Plate */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="p-4 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)] space-y-1">
          <div className="text-[11px] uppercase tracking-wider text-[var(--ff-text-muted)] font-semibold">
            Overall Level &amp; Rank
          </div>
          <div className="text-xl font-black text-[var(--ff-text-primary)]">
            Lv.{levelInfo.overallLevel} · {stageLabel}
          </div>
          <div className="text-xs text-[var(--ff-text-muted)]">
            {effectiveXp.toLocaleString()} XP · {levelInfo.currentLevelXp.toLocaleString()} / {levelInfo.levelXpRequired.toLocaleString()} ({levelInfo.progressPercent}%)
          </div>
          <div className="w-full h-1.5 rounded-full bg-slate-700/40 overflow-hidden mt-2">
            <div
              className="h-full bg-indigo-400 transition-all"
              style={{ width: `${levelInfo.progressPercent}%` }}
            />
          </div>
        </div>

        <div className="p-4 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)] space-y-1">
          <div className="text-[11px] uppercase tracking-wider text-[var(--ff-text-muted)] font-semibold flex items-center gap-1.5">
            <BookOpen className="w-3.5 h-3.5 text-sky-400" />
            Academic Branch (Stats Only)
          </div>
          <div className="text-sm font-semibold text-[var(--ff-text-primary)]">
            {state.branchStats.academic.topicsMastered} topics · {state.branchStats.academic.revisionsCompleted} revisions
          </div>
          <div className="text-xs text-[var(--ff-text-muted)]">
            {state.branchStats.academic.goalsCompleted} goals · {state.branchStats.academic.studySessionsCompleted} study sessions
          </div>
        </div>

        <div className="p-4 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)] space-y-1">
          <div className="text-[11px] uppercase tracking-wider text-[var(--ff-text-muted)] font-semibold flex items-center gap-1.5">
            <Swords className="w-3.5 h-3.5 text-amber-400" />
            Combat Branch &amp; Wallet
          </div>
          <div className="text-sm font-semibold text-[var(--ff-text-primary)]">
            {state.branchStats.combat.verifiedFocusSessions} focus · {state.branchStats.combat.tasksCompleted} tasks
          </div>
          <div className="text-xs text-amber-300 flex items-center gap-1">
            <Coins className="w-3.5 h-3.5" />
            {displayedCoins.toLocaleString()} Universal Coins (legacy preserved)
          </div>
        </div>
      </div>
    </ThemeCard>
  );
};
