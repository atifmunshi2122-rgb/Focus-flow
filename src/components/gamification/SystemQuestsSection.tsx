import React, { useCallback, useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  Bell,
  CheckCircle2,
  Coins,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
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
import {
  describeSystemVoiceFailure,
  getSystemAudioEngineState,
  getSystemVoiceCueMessage,
  listAvailableSystemVoices,
  loadSystemAudioPrefs,
  playSystemCue,
  resetSystemAudioPrefs,
  saveSystemAudioPrefs,
  speakSystemVoiceFromUserGesture,
  stopAllSystemVoice,
  subscribeSystemAudioPrefsChanged,
  subscribeSystemAudioState,
  unlockSystemAudio,
  type SystemAudioEngineState,
  type SystemAudioPrefs,
  type SystemVoiceLanguage,
} from '../../features/gamification/systemPopup/systemAudioEngine.ts';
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
  type UnifiedQuestCategory,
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
  const osReducedMotion = useReducedMotion();

  const [state, setState] = useState<SystemPopupState>(() => loadSystemPopupState(uid));
  const [serverSnap, setServerSnap] = useState<UnifiedServerHydrationSnapshot | null>(() =>
    loadUnifiedServerSnapshot(uid)
  );
  const [unifiedQuestProgress, setUnifiedQuestProgress] = useState<
    Record<string, UnifiedQuestProgressEntry>
  >(() => loadUnifiedServerSnapshot(uid)?.quests ?? {});
  const [claimingQuestId, setClaimingQuestId] = useState<string | null>(null);
  const [questCategoryFilter, setQuestCategoryFilter] = useState<'all' | UnifiedQuestCategory>('all');
  const [title, setTitle] = useState('');
  const [objectiveLabel, setObjectiveLabel] = useState('');
  const [target, setTarget] = useState(1);
  const [audioPrefs, setAudioPrefs] = useState<SystemAudioPrefs>(() => loadSystemAudioPrefs(uid));
  const [audioEngineState, setAudioEngineState] = useState<SystemAudioEngineState>(() =>
    getSystemAudioEngineState()
  );
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [showAudioSettings, setShowAudioSettings] = useState(false);
  const [audioStatusNote, setAudioStatusNote] = useState<string | null>(null);
  const [activeVoiceTestAttemptId, setActiveVoiceTestAttemptId] = useState<number | null>(null);

  useEffect(() => {
    setAudioPrefs(loadSystemAudioPrefs(uid));
    const unsubState = subscribeSystemAudioState((next) => setAudioEngineState(next));
    const unsubPrefs = subscribeSystemAudioPrefsChanged(uid, (nextPrefs) => {
      setAudioPrefs({
        ...nextPrefs,
        voiceLanguage: nextPrefs.voiceLanguage ?? 'en',
      });
    });
    return () => {
      unsubState();
      unsubPrefs();
    };
  }, [uid]);

  useEffect(() => {
    if (!showAudioSettings) return;
    let active = true;
    void listAvailableSystemVoices(600).then((voices) => {
      if (active) setAvailableVoices(voices);
    });
    return () => {
      active = false;
    };
  }, [showAudioSettings]);

  const updateAudioPref = (patch: Partial<SystemAudioPrefs>) => {
    const next = saveSystemAudioPrefs(uid, patch);
    setAudioPrefs(next);
    if (patch.muted !== undefined) {
      if (patch.muted) stopAllSystemVoice();
      setState(updateSystemPopupPrefs(uid, { soundMuted: patch.muted }));
    }
    if (patch.voiceEnabled === false) {
      stopAllSystemVoice();
    }
  };

  const handleTestSystemSound = async () => {
    setActiveVoiceTestAttemptId(null);
    setAudioStatusNote(null);
    await unlockSystemAudio();
    const effective = { ...audioPrefs, muted: state.prefs.soundMuted || audioPrefs.muted };
    const res = await playSystemCue('level_up', effective, { sfxOnly: true });
    if (effective.muted || !effective.soundEnabled) {
      setAudioStatusNote('Unmute and enable Sound Effects to hear the chime.');
    } else if (res.audioContextBlocked || res.blockedByAutoplay) {
      setAudioStatusNote('Browser blocked Web Audio autoplay — click Enable Audio below.');
    } else if (res.sfxPlayed) {
      setAudioStatusNote('Played synthesized holographic SFX (0 XP/Coins awarded).');
    } else {
      setAudioStatusNote('Web Audio is unavailable in this browser.');
    }
  };

  // Strictly synchronous click handler: invokes speechSynthesis.speak() immediately
  // inside the browser user-gesture stack before any async work or AudioContext await.
  const handleTestSystemVoice = () => {
    setAudioStatusNote(null);
    const latest = loadSystemAudioPrefs(uid);
    const effective: SystemAudioPrefs = {
      ...latest,
      muted: state.prefs.soundMuted || latest.muted,
    };
    if (effective.muted || !effective.voiceEnabled || effective.masterVolume <= 0 || effective.voiceVolume <= 0) {
      setActiveVoiceTestAttemptId(null);
      setAudioStatusNote('Unmute and enable System Voice to test narration.');
      return;
    }

    const attempt = speakSystemVoiceFromUserGesture(
      getSystemVoiceCueMessage('system_online', effective.voiceLanguage),
      effective
    );
    setActiveVoiceTestAttemptId(attempt.attemptId);

    if (!attempt.accepted) {
      setAudioStatusNote(describeSystemVoiceFailure(attempt.reason));
      return;
    }

    // Do NOT report playback as successful here — wait for utterance.onstart via audioEngineState.
    setAudioStatusNote('Voice request sent. Waiting for browser confirmation…');
  };

  const liveVoiceStatusText = (() => {
    if (
      activeVoiceTestAttemptId !== null &&
      audioEngineState.lastSpeechAttemptId === activeVoiceTestAttemptId
    ) {
      switch (audioEngineState.speechStatus) {
        case 'queued':
          return 'Waiting for browser voice confirmation…';
        case 'speaking':
          return 'System Voice is speaking (confirmed by browser; 0 XP/Coins awarded).';
        case 'completed':
          return 'System Voice playback completed (confirmed by browser; 0 XP/Coins awarded).';
        case 'cancelled':
          return 'System Voice playback stopped.';
        case 'blocked':
          return describeSystemVoiceFailure(audioEngineState.lastPlaybackError || 'not-allowed');
        case 'failed':
          return `${describeSystemVoiceFailure(audioEngineState.lastPlaybackError)} (${audioEngineState.lastPlaybackError || 'speech_error'})`;
        default:
          break;
      }
    }
    return audioStatusNote;
  })();

  const handleRestoreAudioDefaults = () => {
    stopAllSystemVoice();
    const defaults = resetSystemAudioPrefs(uid);
    setAudioPrefs(defaults);
    setState(updateSystemPopupPrefs(uid, { soundMuted: false }));
    setAudioStatusNote('Audio preferences restored to defaults.');
  };

  const vm = getUnifiedRpgViewModel({
    uid,
    worldId,
    authoritativeStudyXp: canonicalXp,
    authoritativeHydrated: canonicalHydrated,
    serverSnapshot: serverSnap,
  });

  useEffect(() => {
    let cancelled = false;
    setState(loadSystemPopupState(uid));
    setServerSnap(loadUnifiedServerSnapshot(uid));
    setUnifiedQuestProgress(loadUnifiedServerSnapshot(uid)?.quests ?? {});

    void hydrateSystemPopupFromIndexedDb(uid).then((hydrated) => {
      if (cancelled) return;
      if (hydrated.uid && hydrated.uid !== (uid?.trim() || 'usr_guest')) return;
      setState(hydrated);
    });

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
          const periodKey = res.quests?.[questId]?.periodKey || 'current';
          enqueueSystemNotification(uid, {
            dedupeKey: `quest_reward_claimed_${questId}_${periodKey}`,
            kind: 'REWARD_UNLOCKED',
            title: `Quest Reward Claimed`,
            description: `"${questTitle}" reward issued from server.`,
            questId,
            coinsAwarded: res.coinsAwarded,
            important: true,
          });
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
      <ThemeCard className="p-5 space-y-4 border-violet-400/20 bg-gradient-to-br from-[#0B1021] via-[#090D1B] to-[#0D1326]">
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
              onClick={() => updateAudioPref({ muted: !state.prefs.soundMuted })}
            >
              {state.prefs.soundMuted ? (
                <>
                  <VolumeX className="h-3.5 w-3.5 mr-1 inline" /> Sound: Muted
                </>
              ) : (
                <>
                  <Volume2 className="h-3.5 w-3.5 mr-1 inline" /> Sound: On
                </>
              )}
            </ThemeButton>
            <ThemeButton
              size="sm"
              variant="secondary"
              onClick={() => setShowAudioSettings((v) => !v)}
              data-testid="toggle-system-audio-settings"
            >
              Audio &amp; Voice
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

        {showAudioSettings && (
          <div
            data-testid="system-audio-settings-panel"
            className="rounded-xl border border-cyan-400/25 bg-cyan-500/5 p-4 space-y-3 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold flex items-center gap-2">
                <Volume2 className="h-4 w-4 text-cyan-400" />
                System Sound &amp; Voice Controls (Local Only)
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <ThemeBadge tone={audioEngineState.contextState === 'running' ? 'success' : 'neutral'}>
                  Audio: {audioEngineState.contextState}
                </ThemeBadge>
                <ThemeBadge tone={audioEngineState.speechSupported ? 'info' : 'neutral'}>
                  TTS: {audioEngineState.speechSupported ? 'Available' : 'Unsupported'}
                </ThemeBadge>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <label className="flex items-center justify-between gap-2 rounded-lg border border-current/10 px-3 py-2 cursor-pointer">
                <span>Sound Effects</span>
                <input
                  type="checkbox"
                  checked={audioPrefs.soundEnabled && !state.prefs.soundMuted}
                  onChange={(e) =>
                    updateAudioPref({
                      soundEnabled: e.target.checked,
                      ...(e.target.checked && state.prefs.soundMuted ? { muted: false } : {}),
                    })
                  }
                />
              </label>
              <label className="flex items-center justify-between gap-2 rounded-lg border border-current/10 px-3 py-2 cursor-pointer">
                <span>System Voice</span>
                <input
                  type="checkbox"
                  checked={audioPrefs.voiceEnabled && !state.prefs.soundMuted}
                  onChange={(e) =>
                    updateAudioPref({
                      voiceEnabled: e.target.checked,
                      ...(e.target.checked && state.prefs.soundMuted ? { muted: false } : {}),
                    })
                  }
                />
              </label>
              <div className="rounded-lg border border-current/10 px-3 py-2 space-y-1">
                <div className="flex justify-between text-[11px] opacity-80">
                  <span>Master Volume</span>
                  <span>{Math.round(audioPrefs.masterVolume * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={audioPrefs.masterVolume}
                  onChange={(e) => updateAudioPref({ masterVolume: Number(e.target.value) })}
                  className="w-full"
                />
              </div>
              <div className="rounded-lg border border-current/10 px-3 py-2 space-y-1">
                <div className="flex justify-between text-[11px] opacity-80">
                  <span>SFX Volume</span>
                  <span>{Math.round(audioPrefs.soundVolume * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={audioPrefs.soundVolume}
                  onChange={(e) => updateAudioPref({ soundVolume: Number(e.target.value) })}
                  className="w-full"
                />
              </div>
              <div className="rounded-lg border border-current/10 px-3 py-2 space-y-1">
                <div className="flex justify-between text-[11px] opacity-80">
                  <span>Voice Volume</span>
                  <span>{Math.round(audioPrefs.voiceVolume * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={audioPrefs.voiceVolume}
                  onChange={(e) => updateAudioPref({ voiceVolume: Number(e.target.value) })}
                  className="w-full"
                />
              </div>
              <div className="rounded-lg border border-current/10 px-3 py-2 space-y-1">
                <label htmlFor="system-voice-language-select" className="block text-[11px] opacity-80">
                  Voice Language
                </label>
                <select
                  id="system-voice-language-select"
                  value={audioPrefs.voiceLanguage || 'en'}
                  onChange={(e) =>
                    updateAudioPref({
                      voiceLanguage: e.target.value as SystemVoiceLanguage,
                      selectedVoiceURI: null,
                    })
                  }
                  className="ff-input w-full text-xs py-1"
                >
                  <option value="en">English (en-US)</option>
                  <option value="hi">Hindi (हिन्दी · hi-IN)</option>
                  <option value="bn">Bangla (বাংলা · bn-IN)</option>
                </select>
                {audioPrefs.voiceLanguage !== 'en' &&
                !availableVoices.some((v) =>
                  (v.lang || '').toLowerCase().startsWith(audioPrefs.voiceLanguage)
                ) ? (
                  <p className="text-[10px] text-amber-300/90">
                    No {audioPrefs.voiceLanguage === 'hi' ? 'Hindi' : 'Bangla'} OS voice detected yet — macOS users can download one in System Settings → Accessibility → Spoken Content → System Voice.
                  </p>
                ) : null}
              </div>
              <div className="rounded-lg border border-current/10 px-3 py-2 space-y-1">
                <label htmlFor="system-voice-select" className="block text-[11px] opacity-80">
                  Browser TTS Voice Fallback
                </label>
                <select
                  id="system-voice-select"
                  value={audioPrefs.selectedVoiceURI || ''}
                  onChange={(e) =>
                    updateAudioPref({ selectedVoiceURI: e.target.value || null })
                  }
                  className="ff-input w-full text-xs py-1"
                >
                  <option value="">Auto (best available voice)</option>
                  {availableVoices.map((v) => (
                    <option key={v.voiceURI} value={v.voiceURI}>
                      {v.name} ({v.lang})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <ThemeButton
                  size="sm"
                  variant="secondary"
                  onClick={() => void handleTestSystemSound()}
                  data-testid="test-system-sound-btn"
                >
                  Test System Sound
                </ThemeButton>
                <ThemeButton
                  size="sm"
                  variant="secondary"
                  onClick={handleTestSystemVoice}
                  data-testid="test-system-voice-btn"
                >
                  Test System Voice
                </ThemeButton>
                {(audioEngineState.speechStatus === 'speaking' || audioEngineState.speechStatus === 'queued') && (
                  <ThemeButton
                    size="sm"
                    variant="secondary"
                    onClick={stopAllSystemVoice}
                    data-testid="stop-system-voice-btn"
                  >
                    Stop Voice
                  </ThemeButton>
                )}
                {audioEngineState.speechAutoplayBlocked && (
                  <ThemeButton
                    size="sm"
                    variant="primary"
                    onClick={handleTestSystemVoice}
                    data-testid="enable-system-voice-btn"
                  >
                    Enable Voice
                  </ThemeButton>
                )}
                {(audioEngineState.audioContextBlocked || audioEngineState.contextState === 'suspended') && (
                  <ThemeButton
                    size="sm"
                    variant="primary"
                    onClick={() => void unlockSystemAudio()}
                  >
                    Enable Audio
                  </ThemeButton>
                )}
              </div>
              <ThemeButton
                size="sm"
                variant="ghost"
                onClick={handleRestoreAudioDefaults}
              >
                <RotateCcw className="h-3.5 w-3.5 mr-1 inline" /> Restore Defaults
              </ThemeButton>
            </div>

            <p className="text-[11px] opacity-70">
              Optional original MP3 clips placed in <code>public/audio/system/</code> are processed through Web Audio cathedral reverb. Browser <code>speechSynthesis</code> fallback runs directly without Web Audio reverb.
            </p>
            {liveVoiceStatusText && (
              <div
                role="status"
                aria-live="polite"
                data-testid="system-voice-status-note"
                className={`text-[11px] font-medium ${
                  audioEngineState.speechStatus === 'failed' || audioEngineState.speechStatus === 'blocked'
                    ? 'text-amber-600 dark:text-amber-300'
                    : 'text-cyan-700 dark:text-cyan-300'
                }`}
              >
                {liveVoiceStatusText}
              </div>
            )}
          </div>
        )}

        {/* Canonical Verified Unified Quests (Server-Persisted) */}
        <div
          role="tablist"
          aria-label="Filter unified missions by category"
          className="flex flex-wrap items-center gap-1.5"
        >
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'focus', label: 'Focus' },
              { id: 'study', label: 'Study' },
              { id: 'tasks', label: 'Tasks' },
              { id: 'habits', label: 'Habits' },
              { id: 'weekly', label: 'Weekly' },
              { id: 'personal', label: 'Personal' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={questCategoryFilter === tab.id}
              onClick={() => setQuestCategoryFilter(tab.id)}
              className={`cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                questCategoryFilter === tab.id
                  ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200'
                  : 'border-current/10 bg-transparent opacity-75 hover:opacity-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="grid gap-2.5 grid-cols-1 xl:grid-cols-2">
          {CORE_UNIFIED_QUESTS.filter(
            (def) => questCategoryFilter === 'all' || (def.category || def.cadence) === questCategoryFilter
          ).map((def) => {
            const entry = unifiedQuestProgress[def.id];
            const current = entry?.progress ?? 0;
            const remaining = Math.max(0, def.target - current);
            const pct = Math.min(100, Math.round((current / Math.max(1, def.target)) * 100));
            const isVerified = def.verificationSource === 'verified_event';
            const isClaimed = entry?.status === 'claimed';
            const isReady = entry?.status === 'completed';
            const questTier =
              def.cadence === 'weekly'
                ? 'Main Quest'
                : def.category === 'habits' || def.category === 'personal'
                ? 'Side Quest'
                : 'Daily Quest';
            const questTierTone =
              questTier === 'Main Quest'
                ? 'border-violet-400/35 bg-violet-500/15 text-violet-200'
                : questTier === 'Daily Quest'
                ? 'border-sky-400/35 bg-sky-500/15 text-sky-200'
                : 'border-slate-500/35 bg-slate-500/15 text-slate-300';

            return (
              <motion.div
                key={def.id}
                layout={!state.prefs.animationsDisabled && !osReducedMotion}
                transition={{
                  duration: state.prefs.animationsDisabled || osReducedMotion ? 0 : 0.22,
                }}
                className={`min-w-0 overflow-hidden rounded-xl border p-3.5 space-y-2 text-xs transition-all ${
                  isClaimed
                    ? 'border-emerald-500/35 bg-emerald-500/[0.06]'
                    : isReady
                    ? 'border-violet-400/50 bg-[#121933]/90 shadow-[0_0_24px_-12px_rgba(152,120,255,0.5)]'
                    : 'border-white/10 bg-[#0A0F1F]/75 hover:border-violet-400/30'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 basis-[180px]">
                    <div className="flex items-center gap-1.5 flex-wrap mb-1">
                      <span
                        className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${questTierTone}`}
                      >
                        {questTier}
                      </span>
                    </div>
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
                      {(def.category || def.cadence).toUpperCase()} · {def.cadence.toUpperCase()}
                      {entry?.periodKey ? ` · ${entry.periodKey}` : ''}
                    </span>
                    <span>
                      {current}/{def.target} ({pct}%)
                      {remaining > 0 ? ` · ${remaining} left` : ''}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        isClaimed
                          ? 'bg-emerald-400'
                          : isReady
                          ? 'bg-gradient-to-r from-violet-400 to-sky-400'
                          : 'bg-cyan-400'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <span className="text-[10px] opacity-65 min-w-0 flex-1">
                    {isClaimed
                      ? 'Verified & rewarded by server'
                      : isVerified
                      ? 'Auto-tracked from verified server events'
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
              </motion.div>
            );
          })}
        </div>
        <p className="text-[10px] opacity-65">
          Finance budget-review &amp; Health wellness check-in missions remain unavailable until server-persisted verified records exist (no fabricated rewards).
        </p>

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
