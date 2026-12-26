import React, { useCallback, useEffect, useState } from 'react';
import { Bell, CheckCircle2, Coins, Plus, ShieldCheck, Sparkles, Zap } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { api } from '../../lib/api.ts';
import {
  acceptQuest,
  createPersonalQuest,
  enqueueSystemNotification,
  hydrateSystemPopupFromIndexedDb,
  loadSystemPopupState,
  recordQuestProgress,
  SYSTEM_POPUP_EVENT,
  updateSystemPopupPrefs,
  type SystemPopupState,
} from '../../features/gamification/systemPopup/systemPopupStore.ts';
import { resolveOwnerUid } from '../../features/gamification/gameMode/gameModeStore.ts';
import { getUnifiedRpgViewModel } from '../../features/gamification/unified/unifiedRpgViewModel.ts';
import {
  loadUnifiedServerSnapshot,
  saveUnifiedServerSnapshot,
  UNIFIED_RPG_UPDATED_EVENT,
  type UnifiedServerHydrationSnapshot,
} from '../../features/gamification/unified/unifiedRpgStore.ts';
import {
  CORE_UNIFIED_QUESTS,
  type UnifiedQuestProgressEntry,
} from '../../features/gamification/unified/unifiedSystemsEngine.ts';
import { ThemeBadge, ThemeButton, ThemeCard } from '../ui/ThemePrimitives.tsx';

export interface SystemQuestsSectionProps {
  canonicalXp?: number | null;
  canonicalHydrated?: boolean;
  worldId?: string;
}

export const SystemQuestsSection: React.FC<SystemQuestsSectionProps> = ({
  canonicalXp,
  canonicalHydrated = true,
  worldId = 'solo_leveling',
}) => {
  const { user, firebaseUser, showToast, setCurrentTab } = useApp();
  const uid = resolveOwnerUid(firebaseUser?.uid, user?.id);

  const [state, setState] = useState<SystemPopupState>(() => loadSystemPopupState(uid));
  const [serverSnap, setServerSnap] = useState<UnifiedServerHydrationSnapshot | null>(() =>
    loadUnifiedServerSnapshot(uid)
  );
  const [unifiedQuestProgress, setUnifiedQuestProgress] = useState<
    Record<string, UnifiedQuestProgressEntry>
  >(() => loadUnifiedServerSnapshot(uid)?.quests ?? {});
  const [claimingQuestId, setClaimingQuestId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [objectiveLabel, setObjectiveLabel] = useState('');
  const [target, setTarget] = useState(1);

  const vm = getUnifiedRpgViewModel({
    uid,
    worldId,
    authoritativeStudyXp: canonicalXp,
    authoritativeHydrated: canonicalHydrated,
    serverSnapshot: serverSnap,
  });

  useEffect(() => {
    setState(loadSystemPopupState(uid));
    setServerSnap(loadUnifiedServerSnapshot(uid));
    setUnifiedQuestProgress(loadUnifiedServerSnapshot(uid)?.quests ?? {});

    void hydrateSystemPopupFromIndexedDb(uid).then((hydrated) => {
      setState(hydrated);
    });

    let cancelled = false;
    if (uid && uid !== 'usr_guest' && !uid.startsWith('gst_')) {
      void api.getUnifiedQuests().then((res) => {
        if (cancelled || !res) return;
        setUnifiedQuestProgress(res.progress || {});
      });
    }

    const onUpdate = (e: Event) => {
      const detail = (e as CustomEvent<SystemPopupState>).detail;
      if (detail && detail.uid === (uid?.trim() || 'usr_guest')) {
        setState(detail);
      }
    };
    const onUnified = () => {
      const snap = loadUnifiedServerSnapshot(uid);
      setServerSnap(snap);
      if (snap?.quests) setUnifiedQuestProgress(snap.quests);
    };
    window.addEventListener(SYSTEM_POPUP_EVENT, onUpdate);
    window.addEventListener(UNIFIED_RPG_UPDATED_EVENT, onUnified);
    return () => {
      cancelled = true;
      window.removeEventListener(SYSTEM_POPUP_EVENT, onUpdate);
      window.removeEventListener(UNIFIED_RPG_UPDATED_EVENT, onUnified);
    };
  }, [uid]);

  const handleClaimUnifiedQuest = useCallback(
    async (questId: string, questTitle: string) => {
      if (claimingQuestId) return;
      setClaimingQuestId(questId);
      try {
        const res = await api.claimUnifiedQuest(questId);
        if (!res) {
          showToast('Sign in to claim verified Unified Quest rewards.', 'info');
          return;
        }
        if (res.status === 'claimed') {
          setUnifiedQuestProgress(res.quests);
          const existingSnap = loadUnifiedServerSnapshot(uid);
          if (existingSnap) {
            saveUnifiedServerSnapshot(uid, {
              ...existingSnap,
              quests: res.quests,
              wallet: {
                balance: res.wallet.balance,
                totalEarned: res.wallet.totalEarned,
                totalSpent: res.wallet.totalSpent,
                migratedLegacyCoins: res.wallet.migratedLegacyCoins,
                legacyCoinsMigrated: Boolean(res.wallet.legacyCoinsMigrated),
                ownedItemIds: res.wallet.ownedItemIds,
              },
            });
          }
          showToast(
            `Claimed "${questTitle}": +${res.coinsAwarded} Universal Coins (0 duplicate XP).`,
            'success'
          );
        } else if (res.status === 'already_claimed') {
          showToast('This quest reward has already been claimed.', 'info');
        } else if (res.status === 'self_reported_no_verified_reward') {
          showToast('Self-reported personal quests do not award verified XP or Coins.', 'info');
        } else {
          showToast('Complete the verified objective first before claiming.', 'info');
        }
      } finally {
        setClaimingQuestId(null);
      }
    },
    [claimingQuestId, showToast, uid]
  );

  const activeQuests = state.quests.filter((q) => q.status === 'active');
  const availableQuests = state.quests.filter((q) => q.status === 'available');

  const handleCreatePersonal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const res = createPersonalQuest(uid, {
      title,
      description: `Personal quest: ${objectiveLabel.trim() || title.trim()}`,
      objectiveLabel: objectiveLabel.trim() || title.trim(),
      target,
      rewardXP: 0,
    });
    setState(res.state);
    if (res.created) {
      setTitle('');
      setObjectiveLabel('');
      setTarget(1);
    } else {
      showToast('A quest with that title already exists.', 'info');
    }
  };

  return (
    <div id="unified-quest-center" className="space-y-4">
      <ThemeCard className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold flex items-center gap-2">
              <Zap className="h-4 w-4 text-cyan-700 dark:text-cyan-300" />
              Unified Quest Center & Notifications
            </h3>
            <p className="text-xs opacity-75">
              {vm.isLoading
                ? 'Loading canonical progression…'
                : `Unified Lv.${vm.overallLevel} · ${vm.rankLabel} (${vm.overallXp.toLocaleString()} XP) · ${vm.coins} Universal Coins`}{' '}
              • Verified quests award Coins only (0 XP double-minting) • TZ:{' '}
              {serverSnap?.timezone || 'Asia/Kolkata'}
              {(state.pendingOfflineSources?.length ?? 0) > 0
                ? ` • ${state.pendingOfflineSources!.length} pending verification`
                : ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ThemeButton
              size="sm"
              variant="secondary"
              onClick={() => setCurrentTab('study')}
            >
              Open Study OS
            </ThemeButton>
            <ThemeButton
              size="sm"
              variant="secondary"
              onClick={() =>
                setState(
                  updateSystemPopupPrefs(uid, { soundMuted: !state.prefs.soundMuted })
                )
              }
            >
              {state.prefs.soundMuted ? 'Sound: Muted' : 'Sound: On'}
            </ThemeButton>
            <ThemeButton
              size="sm"
              variant="secondary"
              onClick={() =>
                setState(
                  updateSystemPopupPrefs(uid, {
                    animationsDisabled: !state.prefs.animationsDisabled,
                  })
                )
              }
            >
              {state.prefs.animationsDisabled ? 'Animations: Off' : 'Animations: On'}
            </ThemeButton>
          </div>
        </div>

        {/* Canonical Verified Unified Quests (Server-Persisted) */}
        <div className="grid gap-2.5 grid-cols-1 xl:grid-cols-2">
          {CORE_UNIFIED_QUESTS.map((def) => {
            const entry = unifiedQuestProgress[def.id];
            const current = entry?.progress ?? 0;
            const pct = Math.min(100, Math.round((current / Math.max(1, def.target)) * 100));
            const isVerified = def.verificationSource === 'verified_event';
            const isClaimed = entry?.status === 'claimed';
            const isReady = entry?.status === 'completed';

            return (
              <div
                key={def.id}
                className="min-w-0 overflow-hidden rounded-xl border border-current/10 p-3.5 space-y-2 text-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 basis-[180px]">
                    <div className="font-semibold flex items-center gap-1.5 min-w-0">
                      {isVerified ? (
                        <ShieldCheck className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      )}
                      <span className="break-words">{def.title}</span>
                    </div>
                    <div className="text-[11px] opacity-70 mt-0.5 break-words">{def.description}</div>
                  </div>
                  <div className="shrink-0 whitespace-nowrap">
                    <ThemeBadge tone={isClaimed ? 'success' : isVerified ? 'info' : 'neutral'}>
                      {isVerified ? (
                        <span className="inline-flex items-center gap-1 whitespace-nowrap">
                          <Coins className="h-3 w-3 shrink-0" /> +{def.rewardCoins} Coins
                        </span>
                      ) : (
                        <span className="whitespace-nowrap">Self-Reported · 0 XP</span>
                      )}
                    </ThemeBadge>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex flex-wrap justify-between gap-1 text-[11px] opacity-75 font-mono tabular-nums">
                    <span>
                      {def.cadence.toUpperCase()}
                      {entry?.periodKey ? ` · ${entry.periodKey}` : ''}
                    </span>
                    <span>
                      {current}/{def.target} ({pct}%)
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-current/10">
                    <div
                      className="h-full rounded-full bg-cyan-400 transition-all duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <span className="text-[10px] opacity-65 min-w-0 flex-1">
                    {isVerified
                      ? 'Auto-tracked from verified activities'
                      : 'Personal habit check-in (no verified rewards)'}
                  </span>
                  {isVerified && (
                    <ThemeButton
                      size="xs"
                      variant={isReady ? 'primary' : 'secondary'}
                      disabled={!isReady || isClaimed || claimingQuestId === def.id}
                      onClick={() => void handleClaimUnifiedQuest(def.id, def.title)}
                    >
                      {isClaimed
                        ? 'Claimed'
                        : claimingQuestId === def.id
                        ? 'Claiming…'
                        : isReady
                        ? `Claim +${def.rewardCoins} Coins`
                        : 'In Progress'}
                    </ThemeButton>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <form onSubmit={handleCreatePersonal} className="grid gap-2 grid-cols-1 md:grid-cols-2 xl:grid-cols-4 pt-2 border-t border-current/10">
          <input
            id="personal-quest-title"
            name="personalQuestTitle"
            type="text"
            aria-label="Personal quest title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="New self-reported personal quest (0 verified XP)..."
            className="ff-input md:col-span-2 min-w-0"
          />
          <input
            id="personal-quest-objective"
            name="personalQuestObjective"
            type="text"
            aria-label="Personal quest objective"
            value={objectiveLabel}
            onChange={(e) => setObjectiveLabel(e.target.value)}
            placeholder="Objective (e.g. Solve 5 problems)"
            className="ff-input min-w-0"
          />
          <div className="flex gap-2 min-w-0">
            <input
              id="personal-quest-target"
              name="personalQuestTarget"
              type="number"
              min={1}
              max={100}
              value={target}
              onChange={(e) => setTarget(Number(e.target.value) || 1)}
              className="ff-input w-20 shrink-0"
              aria-label="Target count"
            />
            <ThemeButton type="submit" variant="primary" disabled={!title.trim()}>
              <Plus className="h-4 w-4" /> Create
            </ThemeButton>
          </div>
        </form>
      </ThemeCard>

      {/* Personal Self-Reported Quests (0 Verified XP) */}
      <ThemeCard className="p-5 space-y-3">
        <h4 className="text-sm font-semibold">
          Personal Self-Reported Quests ({activeQuests.filter((q) => q.cadence === 'personal').length})
        </h4>
        {activeQuests.filter((q) => q.cadence === 'personal').length === 0 ? (
          <p className="text-xs opacity-70">
            Create a personal habit check-in above to track self-reported goals (mints 0 verified XP or Coins).
          </p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2 text-xs">
            {activeQuests
              .filter((q) => q.cadence === 'personal')
              .map((q) => (
                <div key={q.id} className="rounded-xl border border-current/10 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{q.title}</span>
                    <ThemeBadge tone="neutral">Self-Reported · 0 XP</ThemeBadge>
                  </div>
                  {q.objectives.map((o) => (
                    <div key={o.id} className="flex items-center justify-between opacity-80">
                      <span>{o.label}</span>
                      <span>
                        {o.current}/{o.target}
                      </span>
                    </div>
                  ))}
                  <ThemeButton
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      setState(recordQuestProgress(uid, q.id, 1, { selfReported: true }))
                    }
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Log +1 (SELF-REPORTED)
                  </ThemeButton>
                </div>
              ))}
          </div>
        )}
      </ThemeCard>

      {/* Deprecated Legacy Local Quests collapsed so they do not compete with Unified Quest Center */}
      {(activeQuests.some((q) => q.cadence !== 'personal') || availableQuests.length > 0) && (
        <details className="rounded-2xl border border-current/10 bg-current/[0.02] p-4 text-xs">
          <summary className="cursor-pointer font-semibold opacity-75">
            Legacy Local Quests Archive ({activeQuests.filter((q) => q.cadence !== 'personal').length} active · {availableQuests.length} available — superseded by Unified Quest Center)
          </summary>
          <div className="mt-3 grid gap-3 lg:grid-cols-2">
            <div className="space-y-2">
              {activeQuests
                .filter((q) => q.cadence !== 'personal')
                .map((q) => (
                  <div key={q.id} className="rounded-xl border border-current/10 p-3 space-y-1.5 opacity-80">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">{q.title}</span>
                      <ThemeBadge tone="neutral">Legacy</ThemeBadge>
                    </div>
                    {q.objectives.map((o) => (
                      <div key={o.id} className="flex items-center justify-between opacity-75">
                        <span>{o.label}</span>
                        <span>
                          {o.current}/{o.target}
                        </span>
                      </div>
                    ))}
                  </div>
                ))}
            </div>
            <div className="space-y-2">
              {availableQuests.slice(0, 4).map((q) => (
                <div key={q.id} className="flex items-center justify-between gap-2 rounded-xl border border-current/10 p-3 opacity-80">
                  <div>
                    <div className="font-semibold">{q.title}</div>
                    <div className="opacity-70">{q.cadence.toUpperCase()} · Legacy</div>
                  </div>
                  <div className="flex gap-1.5">
                    <ThemeButton
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        setState(
                          enqueueSystemNotification(uid, {
                            dedupeKey: `preview_${q.id}_${Date.now()}`,
                            kind: 'NEW_QUEST_AVAILABLE',
                            title: q.title,
                            description: q.description,
                            questId: q.id,
                            objectives: q.objectives,
                            rewardXP: 0,
                            important: true,
                          }).state
                        )
                      }
                    >
                      <Sparkles className="h-3.5 w-3.5" /> Popup
                    </ThemeButton>
                    <ThemeButton
                      size="sm"
                      variant="primary"
                      onClick={() => setState(acceptQuest(uid, q.id).state)}
                    >
                      Accept
                    </ThemeButton>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </details>
      )}

      <ThemeCard className="p-5 space-y-2">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Bell className="h-4 w-4 text-cyan-700 dark:text-cyan-300" />
          System Notification Log ({state.history.length})
        </div>
        {state.history.length === 0 ? (
          <p className="text-xs opacity-70">No System notifications recorded yet.</p>
        ) : (
          <div className="max-h-[220px] space-y-1.5 overflow-y-auto text-xs">
            {state.history.slice(0, 15).map((h) => (
              <div key={h.id} className="flex items-center justify-between rounded-lg border border-current/10 px-3 py-2">
                <div>
                  <span className="font-mono font-semibold text-cyan-700 dark:text-cyan-300">
                    [{h.kind}]
                  </span>{' '}
                  {h.title}
                </div>
                <span className="opacity-65">{new Date(h.createdAt).toLocaleTimeString()}</span>
              </div>
            ))}
          </div>
        )}
      </ThemeCard>
    </div>
  );
};
