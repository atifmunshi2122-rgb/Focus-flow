import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CheckCircle2,
  Coins,
  Crown,
  Sparkles,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { useApp } from '../../../context/AppContext.tsx';
import { api } from '../../../lib/api.ts';
import { clientDataCache } from '../../../lib/dataCache.ts';
import { subscribeTaskCreatedEvents } from '../../../lib/taskLifecycleEvents.ts';
import { DEFAULT_TIMEZONE, getTodayDateString } from '../../../lib/dateTime.ts';
import type { Task } from '../../../types/index.ts';
import {
  acceptQuest,
  announceNewTaskArrived,
  dismissNotificationById,
  isUserCurrentlyTyping,
  loadSystemPopupState,
  markNotificationDisplayed,
  SYSTEM_POPUP_EVENT,
  updateSystemPopupPrefs,
  type SystemPopupState,
} from './systemPopupStore.ts';
import {
  getSystemAudioEngineState,
  installFirstGestureAudioUnlock,
  loadSystemAudioPrefs,
  mapNotificationKindToCue,
  getSystemVoiceCueMessage,
  playBriefingNarration,
  playSystemCue,
  saveSystemAudioPrefs,
  speakBriefingOnUserGesture,
  speakSystemVoiceFromUserGesture,
  stopAllSystemVoice,
  subscribeSystemAudioPrefsChanged,
  subscribeSystemAudioState,
  unlockSystemAudio,
  type SystemAudioEngineState,
} from './systemAudioEngine.ts';
import {
  acceptAllEligibleDailyQuests,
  buildBriefingNarrationScript,
  classifyBriefingTasks,
  partitionBriefingQuests,
  tryAcquireLaunchBriefingSlot,
} from './dailyMissionBriefing.ts';
import {
  getHourlyCheckInStorageKey,
  HourlyCheckInScheduler,
} from './hourlyCheckInScheduler.ts';
import { DailyMissionBriefingModal } from './DailyMissionBriefingModal.tsx';
import { evaluateSystemPopupEligibility } from './popupEligibility.ts';
import {
  HUNTER_EASE_OUT,
  HUNTER_TIMING,
  HunterEnergyButton,
  HunterProgressBar,
  useIsTouchDevice,
} from './hunterSystemMotion.tsx';
import {
  isStreakMilestoneNotification,
  shouldTriggerAchievementAnimation,
  shouldTriggerLevelUpAnimation,
  shouldTriggerXpGainAnimation,
} from './hunterMotionEffectsModel.ts';
import {
  HunterAchievementUnlockEffect,
  HunterFloatingXpBadge,
  HunterLevelUpSequence,
  HunterNotificationStack,
  HunterStreakMilestoneEffect,
} from './HunterSystemEventEffects.tsx';
import { calculateXPProgress } from '../xp-calculator.ts';
import { loadUnifiedServerSnapshot } from '../unified/unifiedRpgStore.ts';
import {
  getThemeSkin,
  loadGameModeSettings,
  resolveOwnerUid,
} from '../gameMode/gameModeStore.ts';
import { useMotionPreferences } from '../../../components/ui/MotionPrimitives.tsx';

function isDocumentVisible(): boolean {
  if (typeof document === 'undefined') return true;
  return document.visibilityState !== 'hidden';
}

export const SystemQuestPopup: React.FC = () => {
  const { user, firebaseUser, authStatus, settings, setCurrentTab, setActiveTaskId, showToast } = useApp();
  const uid = resolveOwnerUid(firebaseUser?.uid, user?.id);
  const popupEligibility = evaluateSystemPopupEligibility({
    authStatus,
    firebaseUid: firebaseUser?.uid,
    pathname: typeof window !== 'undefined' ? window.location.pathname : undefined,
  });
  const isPopupEligible = popupEligibility.eligible;
  const timezone = settings?.timezone || DEFAULT_TIMEZONE;
  const todayStr = useMemo(() => getTodayDateString(timezone), [timezone]);
  const { isDisabled: reducedMotion } = useMotionPreferences();

  const [state, setState] = useState<SystemPopupState>(() => loadSystemPopupState(uid));
  const [typingDeferred, setTypingDeferred] = useState(false);
  const [pageVisible, setPageVisible] = useState<boolean>(() => isDocumentVisible());
  const [animatedXp, setAnimatedXp] = useState(0);
  const [audioState, setAudioState] = useState<SystemAudioEngineState>(() =>
    getSystemAudioEngineState()
  );
  const [autoplayNoticeShown, setAutoplayNoticeShown] = useState(false);

  // Automatic App-Launch Daily Mission Briefing & Hourly Check-In state
  const [briefingOpen, setBriefingOpen] = useState(false);
  const [briefingMode, setBriefingMode] = useState<'launch_briefing' | 'hourly_checkin'>('launch_briefing');
  const hourlySchedulerRef = useRef<HourlyCheckInScheduler | null>(null);
  const [briefingTasks, setBriefingTasks] = useState<Task[]>([]);
  const [briefingLoading, setBriefingLoading] = useState(false);
  const [briefingError, setBriefingError] = useState<string | null>(null);
  const [briefingSourceLabel, setBriefingSourceLabel] = useState<'live' | 'cached' | 'unavailable'>('live');
  const [liveStreakDays, setLiveStreakDays] = useState<number | null>(null);
  const [voiceEnabled, setVoiceEnabled] = useState<boolean>(() => loadSystemAudioPrefs(uid).voiceEnabled);
  const briefingAutoAttemptedSessionRef = useRef<number>(0);
  const briefingSessionIdRef = useRef<number>(0);
  const briefingIntroStartedRef = useRef(false);
  const briefingFetchTokenRef = useRef<number>(0);

  const lastPlayedIdRef = useRef<string | null>(null);
  const displayedIdRef = useRef<string | null>(null);

  useEffect(() => {
    installFirstGestureAudioUnlock();
    const unsub = subscribeSystemAudioState((next) => setAudioState(next));
    return () => {
      unsub();
      stopAllSystemVoice();
    };
  }, []);

  useEffect(() => {
    setState(loadSystemPopupState(uid));
    setVoiceEnabled(loadSystemAudioPrefs(uid).voiceEnabled);
    lastPlayedIdRef.current = null;
    displayedIdRef.current = null;
    animatedEventKeysRef.current.clear();
    briefingAutoAttemptedSessionRef.current = 0;

    if (!isPopupEligible) {
      setBriefingOpen(false);
      setBriefingTasks([]);
      setBriefingError(null);
      setLiveStreakDays(null);
      stopAllSystemVoice();
      return;
    }

    const onUpdate = (e: Event) => {
      const detail = (e as CustomEvent<SystemPopupState>).detail;
      if (detail && detail.uid === (uid?.trim() || 'usr_guest')) {
        setState(detail);
      }
    };
    const unsubscribeAudioPrefs = subscribeSystemAudioPrefsChanged(uid, (nextPrefs) => {
      setVoiceEnabled(nextPrefs.voiceEnabled);
      if (nextPrefs.muted || !nextPrefs.voiceEnabled) {
        stopAllSystemVoice();
      }
    });
    const unsubscribeTaskCreated = subscribeTaskCreatedEvents((event) => {
      const safeUid = uid?.trim() || 'usr_guest';
      if (event.userId && event.userId !== safeUid) return;
      announceNewTaskArrived(safeUid, event.taskId, event.title);
    });
    window.addEventListener(SYSTEM_POPUP_EVENT, onUpdate);
    return () => {
      unsubscribeAudioPrefs();
      unsubscribeTaskCreated();
      window.removeEventListener(SYSTEM_POPUP_EVENT, onUpdate);
    };
  }, [uid, isPopupEligible]);

  const loadBriefingTasks = useCallback(() => {
    const fetchToken = ++briefingFetchTokenRef.current;
    setBriefingError(null);

    const cachedTasks = clientDataCache.getTasks();
    if (Array.isArray(cachedTasks) && cachedTasks.length > 0) {
      setBriefingTasks(cachedTasks);
      setBriefingSourceLabel('cached');
    } else {
      setBriefingTasks([]);
    }
    setBriefingLoading(true);

    void api
      .getTasks()
      .then((rows) => {
        if (briefingFetchTokenRef.current !== fetchToken) return;
        setBriefingTasks(Array.isArray(rows) ? rows : []);
        setBriefingSourceLabel('live');
        setBriefingError(null);
      })
      .catch((err) => {
        if (briefingFetchTokenRef.current !== fetchToken) return;
        if (Array.isArray(cachedTasks) && cachedTasks.length > 0) {
          setBriefingTasks(cachedTasks);
          setBriefingSourceLabel('cached');
          setBriefingError(null);
        } else {
          setBriefingSourceLabel('unavailable');
          setBriefingError(
            err instanceof Error
              ? err.message
              : 'Unable to load your Tasks right now. Please open Tasks to retry.'
          );
        }
      })
      .finally(() => {
        if (briefingFetchTokenRef.current === fetchToken) {
          setBriefingLoading(false);
        }
      });
  }, []);

  // Automatic once-per-document-boot Daily Mission Briefing trigger.
  // Strictly gated to resolved authenticated sessions (`isPopupEligible`).
  // Never opens during auth loading, on guest/public pages, or after logout.
  useEffect(() => {
    if (!isPopupEligible) return;
    if (!tryAcquireLaunchBriefingSlot(uid)) return;
    briefingSessionIdRef.current += 1;
    briefingAutoAttemptedSessionRef.current = 0;
    briefingIntroStartedRef.current = false;
    setBriefingMode('launch_briefing');
    setBriefingOpen(true);
    loadBriefingTasks();
  }, [uid, isPopupEligible, loadBriefingTasks]);

  // Foreground-only 60-minute Hourly Progress Check-In Scheduler (zero Firestore writes)
  useEffect(() => {
    if (!isPopupEligible) {
      hourlySchedulerRef.current?.stop();
      hourlySchedulerRef.current = null;
      return;
    }
    const scheduler = new HourlyCheckInScheduler({
      storageKey: getHourlyCheckInStorageKey(uid),
      onDue: () => {
        briefingSessionIdRef.current += 1;
        briefingAutoAttemptedSessionRef.current = 0;
        setBriefingMode('hourly_checkin');
        setBriefingOpen(true);
        loadBriefingTasks();
      },
    });
    hourlySchedulerRef.current = scheduler;
    scheduler.start();
    return () => {
      scheduler.stop();
      if (hourlySchedulerRef.current === scheduler) {
        hourlySchedulerRef.current = null;
      }
    };
  }, [uid, isPopupEligible, loadBriefingTasks]);

  const importantMap = useMemo<Record<string, boolean>>(() => {
    if (typeof window === 'undefined') return {};
    try {
      const raw = window.localStorage.getItem(`ff_important_tasks_v1_${uid}`);
      return raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
    } catch {
      return {};
    }
  }, [uid, briefingOpen]);

  const briefingQuestSummary = useMemo(
    () => partitionBriefingQuests(state.quests, todayStr),
    [state.quests, todayStr]
  );

  const briefingTasksSummary = useMemo(
    () =>
      classifyBriefingTasks({
        tasks: briefingTasks,
        ownerUid: uid,
        todayStr,
        timezone,
        importantMap,
      }),
    [briefingTasks, uid, todayStr, timezone, importantMap]
  );

  // Best-effort automatic System Voice narration ONCE per open briefing session.
  // Does NOT permanently block explicit user-gesture recovery (Enable Voice / Replay / Test Voice).
  useEffect(() => {
    if (!briefingOpen || briefingLoading || !pageVisible) return;
    const sessionId = briefingSessionIdRef.current;
    if (briefingAutoAttemptedSessionRef.current === sessionId) return;
    briefingAutoAttemptedSessionRef.current = sessionId;

    const audioPrefs = loadSystemAudioPrefs(uid);
    const effectiveMuted = state.prefs.soundMuted || audioPrefs.muted;
    if (effectiveMuted || !audioPrefs.voiceEnabled) {
      stopAllSystemVoice();
      return;
    }

    const script = buildBriefingNarrationScript({
      quests: briefingQuestSummary,
      tasksSummary: briefingTasksSummary,
      mode: 'priority',
      language: audioPrefs.voiceLanguage,
    });
    briefingIntroStartedRef.current = true;
    void playBriefingNarration(script, { ...audioPrefs, muted: false }, { playChime: true });
  }, [
    briefingOpen,
    briefingLoading,
    pageVisible,
    uid,
    state.prefs.soundMuted,
    briefingQuestSummary,
    briefingTasksSummary,
  ]);

  // Hydrate real currentStreak once per open briefing via the existing 20s-deduped
  // `/gamification/profile` endpoint (zero new Firestore listeners or collections).
  useEffect(() => {
    if (!briefingOpen) return;
    if (!uid || uid === 'usr_guest' || uid.startsWith('gst_')) {
      setLiveStreakDays(null);
      return;
    }
    let cancelled = false;
    void api
      .getGamificationProfile()
      .then((res) => {
        if (cancelled) return;
        const streak = res?.profile?.currentStreak;
        if (typeof streak === 'number' && Number.isFinite(streak) && streak >= 0) {
          setLiveStreakDays(Math.floor(streak));
        } else {
          setLiveStreakDays(null);
        }
      })
      .catch(() => {
        if (!cancelled) setLiveStreakDays(null);
      });
    return () => {
      cancelled = true;
    };
  }, [briefingOpen, uid]);

  const cachedUnifiedSnap = useMemo(() => loadUnifiedServerSnapshot(uid), [uid, briefingOpen]);
  const briefingStats = useMemo(() => {
    const isSignedIn = Boolean(uid && uid !== 'usr_guest' && !uid.startsWith('gst_'));
    if (isSignedIn && cachedUnifiedSnap) {
      return {
        level: cachedUnifiedSnap.overallLevel,
        totalXP: cachedUnifiedSnap.overallXp,
        streakDays: liveStreakDays,
      };
    }
    return {
      level: state.level,
      totalXP: state.totalXP,
      streakDays: liveStreakDays,
    };
  }, [uid, cachedUnifiedSnap, state.level, state.totalXP, liveStreakDays]);

  const handleDismissBriefing = useCallback(() => {
    stopAllSystemVoice();
    if (briefingMode === 'hourly_checkin') {
      hourlySchedulerRef.current?.acknowledge();
      setBriefingMode('launch_briefing');
    }
    setBriefingOpen(false);
  }, [briefingMode]);

  const handleReplayBriefing = useCallback(() => {
    const audioPrefs = loadSystemAudioPrefs(uid);
    if (state.prefs.soundMuted || audioPrefs.muted || !audioPrefs.voiceEnabled) return;
    const script = buildBriefingNarrationScript({
      quests: briefingQuestSummary,
      tasksSummary: briefingTasksSummary,
      mode: 'priority',
      language: audioPrefs.voiceLanguage,
    });
    // Synchronous call directly inside click handler preserves browser user gesture!
    briefingIntroStartedRef.current = true;
    speakBriefingOnUserGesture(script, { ...audioPrefs, muted: false });
  }, [uid, state.prefs.soundMuted, briefingQuestSummary, briefingTasksSummary]);

  const handleReadAllTasks = useCallback(() => {
    const audioPrefs = loadSystemAudioPrefs(uid);
    if (state.prefs.soundMuted || audioPrefs.muted || !audioPrefs.voiceEnabled) return;
    const script = buildBriefingNarrationScript({
      quests: briefingQuestSummary,
      tasksSummary: briefingTasksSummary,
      mode: 'all',
      skipIntro: true,
      language: audioPrefs.voiceLanguage,
    });
    speakBriefingOnUserGesture(script, { ...audioPrefs, muted: false });
  }, [uid, state.prefs.soundMuted, briefingQuestSummary, briefingTasksSummary]);

  const handleEnableBriefingVoice = useCallback(() => {
    const audioPrefs = loadSystemAudioPrefs(uid);
    if (state.prefs.soundMuted || audioPrefs.muted || !audioPrefs.voiceEnabled) return;
    const script = buildBriefingNarrationScript({
      quests: briefingQuestSummary,
      tasksSummary: briefingTasksSummary,
      mode: 'priority',
      skipIntro: false,
      language: audioPrefs.voiceLanguage,
    });
    briefingIntroStartedRef.current = true;
    speakBriefingOnUserGesture(script, { ...audioPrefs, muted: false });
  }, [uid, state.prefs.soundMuted, briefingQuestSummary, briefingTasksSummary]);

  const handleToggleVoiceEnabled = useCallback(() => {
    setVoiceEnabled((prev) => {
      const next = !prev;
      saveSystemAudioPrefs(uid, { voiceEnabled: next });
      if (!next) stopAllSystemVoice();
      return next;
    });
  }, [uid]);

  const current = state.queue[0] ?? null;

  // Defer showing queued popup while the user is actively typing or tab is hidden.
  useEffect(() => {
    if (!current && !briefingOpen) {
      setTypingDeferred(false);
      setPageVisible(isDocumentVisible());
      return;
    }
    const recheck = () => {
      setTypingDeferred(isUserCurrentlyTyping());
      setPageVisible(isDocumentVisible());
    };
    recheck();
    window.addEventListener('focusin', recheck);
    window.addEventListener('focusout', recheck);
    window.addEventListener('focus', recheck);
    document.addEventListener('visibilitychange', recheck);
    return () => {
      window.removeEventListener('focusin', recheck);
      window.removeEventListener('focusout', recheck);
      window.removeEventListener('focus', recheck);
      document.removeEventListener('visibilitychange', recheck);
    };
  }, [current?.id, briefingOpen]);

  // Briefing takes priority over queued notifications (never deletes or drops them).
  const isActuallyVisible = Boolean(
    isPopupEligible && !briefingOpen && current && !typingDeferred && pageVisible
  );

  // Allow keyboard users to dismiss the queued modal notification with Escape.
  useEffect(() => {
    if (!isActuallyVisible || !current) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        stopAllSystemVoice();
        setState(dismissNotificationById(uid, current.id));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isActuallyVisible, current?.id, uid]);

  // Mark notification displayed STRICTLY when actually presented to the user
  useEffect(() => {
    if (!isActuallyVisible || !current) return;
    if (displayedIdRef.current === current.id || current.displayedAt) return;
    displayedIdRef.current = current.id;
    markNotificationDisplayed(uid, current.id);
  }, [isActuallyVisible, current?.id, current?.displayedAt, uid]);

  // Play cinematic sound + optional voice ONCE per visible notification
  useEffect(() => {
    if (!isActuallyVisible || !current) return;
    if (lastPlayedIdRef.current === current.id) return;
    lastPlayedIdRef.current = current.id;

    const audioPrefs = loadSystemAudioPrefs(uid);
    const effectiveMuted = state.prefs.soundMuted || audioPrefs.muted;
    if (effectiveMuted) {
      stopAllSystemVoice();
      return;
    }

    const cue = mapNotificationKindToCue(current.kind);
    const isTaskArrival = current.kind === 'NEW_TASK_ARRIVED';
    void playSystemCue(
      cue,
      { ...audioPrefs, muted: false },
      isTaskArrival
        ? { customVoiceText: `New task arrived. ${current.title}.`, forceTts: true }
        : undefined
    ).then((res) => {
      if (res.blockedByAutoplay && !autoplayNoticeShown) {
        setAutoplayNoticeShown(true);
      }
    });
  }, [isActuallyVisible, current?.id, current?.kind, uid, state.prefs.soundMuted, autoplayNoticeShown]);

  // Animated XP counter when reward/quest/level notification appears
  useEffect(() => {
    const targetXp = current?.earnedXP ?? 0;
    if (!isActuallyVisible || !current || targetXp <= 0) {
      setAnimatedXp(0);
      return;
    }
    if (reducedMotion || state.prefs.animationsDisabled) {
      setAnimatedXp(targetXp);
      return;
    }
    let frame = 0;
    const totalFrames = 20;
    const timer = window.setInterval(() => {
      frame += 1;
      setAnimatedXp(Math.round((targetXp * frame) / totalFrames));
      if (frame >= totalFrames) window.clearInterval(timer);
    }, 22);
    return () => window.clearInterval(timer);
  }, [isActuallyVisible, current?.id, current?.earnedXP, reducedMotion, state.prefs.animationsDisabled]);

  const gm = loadGameModeSettings(uid);
  const skin = gm.gameModeEnabled ? getThemeSkin(gm.activeTheme) : null;
  const accentHex = skin ? skin.accentHex : '#22D3EE';
  const noAnim = reducedMotion || state.prefs.animationsDisabled;

  const isTouchDevice = useIsTouchDevice();
  const animatedEventKeysRef = useRef<Set<string>>(new Set());

  const showBriefing = Boolean(isPopupEligible && briefingOpen && pageVisible);
  const isNewQuest = Boolean(current && current.kind === 'NEW_QUEST_AVAILABLE' && current.questId);
  const isRankUp = Boolean(current && current.kind === 'RANK_EVOLUTION');
  const isLevelUp = Boolean(
    current &&
      current.kind === 'LEVEL_UP' &&
      typeof current.previousLevel === 'number' &&
      typeof current.newLevel === 'number' &&
      current.newLevel > current.previousLevel
  );
  const isAchievementUnlock = Boolean(current && current.kind === 'ACHIEVEMENT_UNLOCKED');
  const isStreakMilestone = Boolean(current && isStreakMilestoneNotification(current));
  const nextQueuedIsLevelUp = Boolean(state.queue[1] && state.queue[1].kind === 'LEVEL_UP');
  const xpProgress = useMemo(() => {
    const snap = loadUnifiedServerSnapshot(uid);
    if (
      snap &&
      snap.progressionModelVersion === 'c2_policy_c_v1' &&
      typeof snap.levelXpRequired === 'number' &&
      snap.levelXpRequired > 0
    ) {
      const currentLevelXP = Math.max(0, Math.floor(snap.currentLevelXp ?? 0));
      const levelXPRequired = Math.max(1, Math.floor(snap.levelXpRequired));
      return {
        totalXP: snap.overallXp,
        level: snap.overallLevel,
        currentLevelXP,
        nextLevelXP: snap.overallXp + Math.max(0, levelXPRequired - currentLevelXP),
        levelXPRequired,
        progressPercent:
          typeof snap.progressPercent === 'number'
            ? snap.progressPercent
            : Math.min(100, Math.max(0, Math.round((currentLevelXP / levelXPRequired) * 1000) / 10)),
      };
    }
    return calculateXPProgress(state.totalXP);
  }, [state.totalXP, uid]);

  // Mark genuinely triggered one-shot event keys so rerenders/duplicates never replay them
  useEffect(() => {
    if (!isActuallyVisible || !current) return;
    if (
      isLevelUp &&
      shouldTriggerLevelUpAnimation(
        current.previousLevel,
        current.newLevel,
        animatedEventKeysRef.current,
        `lvl_${current.dedupeKey}`
      )
    ) {
      animatedEventKeysRef.current.add(`lvl_${current.dedupeKey}`);
    }
    if (
      isAchievementUnlock &&
      shouldTriggerAchievementAnimation(current, animatedEventKeysRef.current)
    ) {
      animatedEventKeysRef.current.add(current.dedupeKey);
    }
    if (
      current.earnedXP &&
      shouldTriggerXpGainAnimation(
        `xp_${current.dedupeKey}`,
        current.earnedXP,
        animatedEventKeysRef.current
      )
    ) {
      animatedEventKeysRef.current.add(`xp_${current.dedupeKey}`);
    }
  }, [isActuallyVisible, current, isLevelUp, isAchievementUnlock]);

  const handleToggleMute = () => {
    const audioPrefs = loadSystemAudioPrefs(uid);
    const effectiveMuted = state.prefs.soundMuted || audioPrefs.muted;
    const nextMuted = !effectiveMuted;
    saveSystemAudioPrefs(uid, { muted: nextMuted });
    if (nextMuted) stopAllSystemVoice();
    setState(updateSystemPopupPrefs(uid, { soundMuted: nextMuted }));
  };

  const handleDismiss = () => {
    if (!current) return;
    stopAllSystemVoice();
    setState(dismissNotificationById(uid, current.id));
  };

  const handleDismissQueuedById = (notificationId: string) => {
    setState(dismissNotificationById(uid, notificationId));
  };

  const handleEnableAudio = async () => {
    if (!current) return;
    const ok = await unlockSystemAudio();
    if (ok && !state.prefs.soundMuted) {
      const audioPrefs = loadSystemAudioPrefs(uid);
      const cue = mapNotificationKindToCue(current.kind);
      await playSystemCue(cue, { ...audioPrefs, muted: false }, { sfxOnly: true });
    }
  };

  const handlePlayNotificationVoice = () => {
    if (!current) return;
    const audioPrefs = loadSystemAudioPrefs(uid);
    const effectiveMuted = state.prefs.soundMuted || audioPrefs.muted;
    if (effectiveMuted || !audioPrefs.voiceEnabled) return;
    const cue = mapNotificationKindToCue(current.kind);
    const newTaskPrefix =
      audioPrefs.voiceLanguage === 'hi'
        ? 'नया टास्क आया है।'
        : audioPrefs.voiceLanguage === 'bn'
          ? 'নতুন টাস্ক এসেছে।'
          : 'New task arrived.';
    const text =
      current.kind === 'NEW_TASK_ARRIVED'
        ? `${newTaskPrefix} ${current.title}.`
        : getSystemVoiceCueMessage(cue, audioPrefs.voiceLanguage);
    speakSystemVoiceFromUserGesture(text, { ...audioPrefs, muted: false });
  };

  return (
    <>
      <AnimatePresence mode="wait">
        {showBriefing ? (
          <DailyMissionBriefingModal
            key={`briefing-${briefingMode}`}
            mode={briefingMode}
            accentHex={accentHex}
            themeLabel={skin?.name}
            todayStr={todayStr}
            timezone={timezone}
            quests={briefingQuestSummary}
            tasksSummary={briefingTasksSummary}
            tasksLoading={briefingLoading}
            tasksError={briefingError}
            tasksSourceLabel={briefingSourceLabel}
            audioState={audioState}
            muted={state.prefs.soundMuted || loadSystemAudioPrefs(uid).muted}
            voiceEnabled={voiceEnabled}
            noAnim={noAnim}
            stats={briefingStats}
            onToggleMute={handleToggleMute}
            onToggleVoiceEnabled={handleToggleVoiceEnabled}
            onReplayBriefing={handleReplayBriefing}
            onReadAllTasks={handleReadAllTasks}
            onStopVoice={stopAllSystemVoice}
            onEnableVoice={handleEnableBriefingVoice}
            onTestVoice={() => {
              const audioPrefs = loadSystemAudioPrefs(uid);
              if (state.prefs.soundMuted || audioPrefs.muted || !audioPrefs.voiceEnabled) return;
              speakSystemVoiceFromUserGesture(
                'System voice check complete. Your mission briefing voice is ready.',
                { ...audioPrefs, muted: false }
              );
            }}
            onAcceptAllDaily={() => {
              const res = acceptAllEligibleDailyQuests(uid, todayStr);
              setState(res.state);
              if (res.acceptedCount > 0) {
                showToast?.(
                  `Activated ${res.acceptedCount} daily mission${res.acceptedCount === 1 ? '' : 's'}.`,
                  'success'
                );
              }
            }}
            onAcceptSingleQuest={(questId) => {
              setState(acceptQuest(uid, questId).state);
            }}
            onStartFocus={() => {
              const topTask = briefingTasksSummary.priorityTasks[0]?.task;
              if (topTask?.id) {
                setActiveTaskId(topTask.id);
              }
              handleDismissBriefing();
              setCurrentTab('focus');
            }}
            onViewAllTasks={() => {
              handleDismissBriefing();
              setCurrentTab('tasks');
            }}
            onOpenQuestCenter={() => {
              handleDismissBriefing();
              setCurrentTab('daily_missions');
            }}
            onDismiss={handleDismissBriefing}
          />
        ) : isActuallyVisible && current ? (
          <motion.div
            key={`queued-backdrop-${current.id}`}
            initial={noAnim ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={noAnim ? { opacity: 0 } : { opacity: 0 }}
            transition={{
              duration: noAnim ? 0 : HUNTER_TIMING.backdrop,
              ease: HUNTER_EASE_OUT,
            }}
            className={`fixed inset-0 z-[90] flex items-center justify-center p-4 backdrop-blur-md overflow-y-auto ${
              isLevelUp ? 'bg-[#01040B]/88' : 'bg-slate-950/76'
            }`}
            role="dialog"
            aria-modal="true"
            aria-label={current.header}
          >
            <motion.div
              key={current.id}
              initial={
                noAnim
                  ? false
                  : {
                      opacity: 0,
                      scale: 0.92,
                      y: 16,
                      clipPath: 'inset(6% 2% 6% 2% round 16px)',
                    }
              }
              animate={{
                opacity: 1,
                scale: 1,
                y: 0,
                clipPath: 'inset(0% 0% 0% 0% round 16px)',
              }}
              exit={
                noAnim
                  ? { opacity: 0 }
                  : {
                      opacity: 0,
                      scale: 0.94,
                      y: -8,
                      transition: { duration: HUNTER_TIMING.exit, ease: HUNTER_EASE_OUT },
                    }
              }
              transition={{
                duration: noAnim ? 0 : HUNTER_TIMING.frame,
                ease: HUNTER_EASE_OUT,
              }}
              className="relative my-auto w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl border bg-[#050B18]/94 p-5 text-slate-100 shadow-2xl will-change-transform"
              style={{
                borderColor: isAchievementUnlock || isStreakMilestone ? '#FBBF24CC' : `${accentHex}CC`,
                boxShadow: `0 0 42px ${accentHex}40, 0 0 1px ${accentHex}, inset 0 0 28px rgba(56, 189, 248, 0.14)`,
              }}
            >
              {/* Animated cyan border glow & moving top edge sweep */}
              {!noAnim && (
                <>
                  <div
                    aria-hidden="true"
                    className="ff-hunter-border-glow pointer-events-none absolute -inset-[1px] rounded-2xl border"
                    style={{
                      borderColor: `${accentHex}88`,
                      boxShadow: `0 0 22px ${accentHex}33`,
                    }}
                  />
                  {current.important && (
                    <div
                      aria-hidden="true"
                      className="ff-hunter-important-flash pointer-events-none absolute inset-0 rounded-2xl border-2"
                      style={{
                        borderColor: isAchievementUnlock || isStreakMilestone ? '#FBBF24' : accentHex,
                      }}
                    />
                  )}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-4 top-0 h-[1.5px] overflow-hidden"
                  >
                    <div
                      className="ff-hunter-edge-sweep h-full w-1/3"
                      style={{
                        background: `linear-gradient(90deg, transparent, ${accentHex}, transparent)`,
                      }}
                    />
                  </div>
                  {/* One-shot horizontal scanning beam on materialization */}
                  <motion.div
                    aria-hidden="true"
                    initial={{ y: '-12%', opacity: 0 }}
                    animate={{ y: '108%', opacity: [0, 0.72, 0] }}
                    transition={{ duration: HUNTER_TIMING.scanBeam, delay: 0.14, ease: HUNTER_EASE_OUT }}
                    className="pointer-events-none absolute inset-x-0 top-0 h-14 will-change-transform"
                    style={{
                      background: `linear-gradient(180deg, transparent 0%, ${accentHex}2E 52%, transparent 100%)`,
                    }}
                  />
                </>
              )}

              {/* Holographic double-frame inner glow */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-1.5 rounded-xl border opacity-35"
                style={{ borderColor: accentHex }}
              />

              {/* Holographic corner brackets */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-0 left-0 h-5 w-5 rounded-tl-2xl border-t-2 border-l-2"
                style={{ borderColor: accentHex }}
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-0 right-0 h-5 w-5 rounded-tr-2xl border-t-2 border-r-2"
                style={{ borderColor: accentHex }}
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute bottom-0 left-0 h-5 w-5 rounded-bl-2xl border-b-2 border-l-2"
                style={{ borderColor: accentHex }}
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute bottom-0 right-0 h-5 w-5 rounded-br-2xl border-b-2 border-r-2"
                style={{ borderColor: accentHex }}
              />

              {/* Subtle scanline texture */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-2xl opacity-15"
                style={{
                  backgroundImage:
                    'repeating-linear-gradient(0deg, transparent, transparent 2px, rgba(34, 211, 238, 0.14) 2px, rgba(34, 211, 238, 0.14) 4px)',
                }}
              />

              {/* Controlled holographic particles (reduced on touch, disabled under reduced motion) */}
              {!noAnim && (
                <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl">
                  {(isTouchDevice ? [0, 1] : [0, 1, 2, 3]).map((i) => (
                    <span
                      key={i}
                      className="ff-hunter-dust absolute h-1 w-1 rounded-full"
                      style={{
                        left: `${18 + i * 21}%`,
                        bottom: `${14 + (i % 2) * 18}%`,
                        backgroundColor: accentHex,
                        boxShadow: `0 0 8px ${accentHex}`,
                        animationDuration: `${4.6 + i * 0.9}s`,
                        animationDelay: `${i * 0.6}s`,
                      }}
                    />
                  ))}
                </div>
              )}

              <div className="relative space-y-4">
                <div className="flex items-center justify-between gap-2 border-b border-cyan-400/25 pb-2.5">
                  <div className="flex items-center gap-2 min-w-0">
                    {isRankUp ? (
                      <Crown className="h-4 w-4 shrink-0" style={{ color: '#FBBF24' }} />
                    ) : (
                      <Zap className="h-4 w-4 shrink-0" style={{ color: accentHex }} />
                    )}
                    <span
                      className="font-mono text-xs font-bold tracking-[0.22em] truncate"
                      style={{ color: isRankUp ? '#FBBF24' : accentHex }}
                    >
                      {current.header}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={handleToggleMute}
                      className="rounded-lg p-1 text-slate-300 hover:bg-white/10 transition-colors"
                      title={state.prefs.soundMuted ? 'Unmute System Sound & Voice' : 'Mute System Sound & Voice'}
                      aria-label="Toggle System Sound"
                    >
                      {state.prefs.soundMuted ? (
                        <VolumeX className="h-3.5 w-3.5" />
                      ) : (
                        <Volume2 className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={handleDismiss}
                      className="rounded-lg p-1 text-slate-300 hover:bg-white/10 transition-colors"
                      aria-label="Dismiss Notification"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Contextual Event-Driven Sequences (Sections 1, 4, 5) */}
                {isLevelUp && current.previousLevel && current.newLevel ? (
                  <HunterLevelUpSequence
                    previousLevel={current.previousLevel}
                    newLevel={current.newLevel}
                    totalXP={state.totalXP}
                    earnedXP={current.earnedXP}
                    accentHex={accentHex}
                    noAnim={noAnim}
                    isTouchDevice={isTouchDevice}
                  />
                ) : isAchievementUnlock ? (
                  <HunterAchievementUnlockEffect
                    title={current.title}
                    description={current.description}
                    earnedXP={current.earnedXP}
                    coinsAwarded={current.coinsAwarded}
                    noAnim={noAnim}
                    isTouchDevice={isTouchDevice}
                  />
                ) : isStreakMilestone ? (
                  <HunterStreakMilestoneEffect notification={current} noAnim={noAnim} />
                ) : (
                  <div className="space-y-1.5">
                    <div
                      className="inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-widest"
                      style={{
                        borderColor: `${accentHex}55`,
                        backgroundColor: `${accentHex}1A`,
                        color: isRankUp ? '#FDE68A' : '#A5F3FC',
                      }}
                    >
                      {current.kind.replace(/_/g, ' ')}
                    </div>
                    <h3 className="text-lg font-bold tracking-tight text-white">{current.title}</h3>
                    <p className="text-xs leading-relaxed text-slate-300">{current.description}</p>
                  </div>
                )}

                {current.objectives && current.objectives.length > 0 && (
                  <div className="space-y-2 rounded-xl border border-blue-400/25 bg-slate-900/75 p-3 text-xs">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-cyan-300">
                      Objectives
                    </div>
                    {current.objectives.map((obj, idx) => {
                      const pct = Math.min(100, Math.round((obj.current / Math.max(1, obj.target)) * 100));
                      const done = obj.current >= obj.target;
                      return (
                        <div key={obj.id} className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 text-slate-200 min-w-0">
                              <CheckCircle2
                                className={`h-3.5 w-3.5 shrink-0 transition-colors duration-300 ${
                                  done ? 'text-emerald-400' : 'text-slate-500'
                                }`}
                              />
                              <span className="truncate">{obj.label}</span>
                            </span>
                            <span className="font-mono text-[11px] text-cyan-200 shrink-0 tabular-nums">
                              {obj.current}/{obj.target}
                            </span>
                          </div>
                          <div className="flex items-center">
                            <HunterProgressBar
                              percent={pct}
                              done={done}
                              accentHex={accentHex}
                              noAnim={noAnim}
                              delay={0.22 + idx * 0.06}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Section 2: Legitimate XP Gain Indicator + Live XP Progress Bar */}
                {!isLevelUp &&
                  !isAchievementUnlock &&
                  (current.rewardXP ||
                    current.earnedXP ||
                    current.coinsAwarded ||
                    current.newLevel ||
                    current.newRankLabel) && (
                    <div className="relative space-y-2 rounded-xl border border-cyan-400/25 bg-cyan-500/10 px-3 py-2.5 text-xs">
                      {current.earnedXP && current.earnedXP > 0 ? (
                        <HunterFloatingXpBadge
                          eventKey={`popup-xp-${current.dedupeKey}`}
                          xp={current.earnedXP}
                          noAnim={noAnim}
                          className="absolute -top-3.5 right-3"
                        />
                      ) : null}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2.5">
                          {current.earnedXP ? (
                            <span className="flex items-center gap-1.5 font-mono font-bold text-emerald-300 tabular-nums drop-shadow-[0_0_8px_rgba(52,211,153,0.4)]">
                              <Sparkles className="h-3.5 w-3.5" />+{animatedXp} XP
                            </span>
                          ) : current.rewardXP ? (
                            <span className="font-mono font-semibold text-cyan-200 tabular-nums">
                              REWARD: +{current.rewardXP} XP
                            </span>
                          ) : null}
                          {current.coinsAwarded ? (
                            <span className="flex items-center gap-1 font-mono font-bold text-amber-300 tabular-nums drop-shadow-[0_0_8px_rgba(251,191,36,0.38)]">
                              <Coins className="h-3.5 w-3.5" />+{current.coinsAwarded} Coins
                            </span>
                          ) : null}
                        </div>
                        {isRankUp && current.newRankLabel && (
                          <span className="font-mono font-bold text-amber-300">
                            → {current.newRankLabel}
                          </span>
                        )}
                        {state.queue.length > 1 && (
                          <span className="font-mono text-[10px] text-slate-300">
                            +{state.queue.length - 1} queued
                          </span>
                        )}
                      </div>

                      {current.earnedXP && current.earnedXP > 0 ? (
                        <div className="space-y-1 pt-0.5">
                          <div className="flex items-center justify-between font-mono text-[10px] text-slate-300 tabular-nums">
                            <span>LV.{xpProgress.level}</span>
                            <span>
                              {xpProgress.currentLevelXP}/{xpProgress.levelXPRequired} XP
                            </span>
                          </div>
                          <div className="flex items-center">
                            <HunterProgressBar
                              percent={xpProgress.progressPercent}
                              accentHex={accentHex}
                              noAnim={noAnim}
                              delay={0.18}
                            />
                          </div>
                          {nextQueuedIsLevelUp && (
                            <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-cyan-200">
                              Threshold crossed — Level-Up sequence ready next
                            </div>
                          )}
                        </div>
                      ) : null}
                    </div>
                  )}

                {/* Independent recovery prompts for blocked SpeechSynthesis vs blocked Web Audio */}
                {(audioState.speechAutoplayBlocked ||
                  audioState.speechStatus === 'blocked' ||
                  audioState.speechStatus === 'failed') &&
                  !state.prefs.soundMuted &&
                  voiceEnabled && (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-200">
                      <span>
                        {audioState.speechAutoplayBlocked || audioState.speechStatus === 'blocked'
                          ? 'Browser blocked automatic voice narration.'
                          : `Voice narration did not start (${audioState.lastPlaybackError || 'speech_error'}).`}
                      </span>
                      <button
                        type="button"
                        onClick={handlePlayNotificationVoice}
                        className="shrink-0 rounded border border-amber-300/50 px-2 py-0.5 font-semibold hover:bg-amber-400/15"
                      >
                        Play Voice
                      </button>
                    </div>
                  )}
                {audioState.audioContextBlocked && !state.prefs.soundMuted && (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-200">
                    <span>Browser blocked Web Audio sound effects.</span>
                    <button
                      type="button"
                      onClick={() => void handleEnableAudio()}
                      className="shrink-0 rounded border border-amber-300/50 px-2 py-0.5 font-semibold hover:bg-amber-400/15"
                    >
                      Enable Audio
                    </button>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      setState(
                        updateSystemPopupPrefs(uid, {
                          animationsDisabled: !state.prefs.animationsDisabled,
                        })
                      )
                    }
                    className="text-[11px] text-slate-400 underline hover:text-slate-200"
                  >
                    {state.prefs.animationsDisabled ? 'Enable Animations' : 'Disable Animations'}
                  </button>

                  <div className="flex items-center gap-2">
                    {isNewQuest && current.questId ? (
                      <>
                        <HunterEnergyButton
                          noAnim={noAnim}
                          onClick={handleDismiss}
                          className="rounded-lg border border-white/20 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/10"
                        >
                          LATER
                        </HunterEnergyButton>
                        <HunterEnergyButton
                          noAnim={noAnim}
                          onClick={() => {
                            stopAllSystemVoice();
                            setState(acceptQuest(uid, current.questId!).state);
                          }}
                          className="rounded-lg px-3.5 py-1.5 text-xs font-bold text-slate-950 shadow-lg"
                          style={{ backgroundColor: accentHex }}
                        >
                          ACCEPT QUEST
                        </HunterEnergyButton>
                      </>
                    ) : (
                      <HunterEnergyButton
                        noAnim={noAnim}
                        onClick={handleDismiss}
                        className="rounded-lg px-4 py-1.5 text-xs font-bold text-slate-950"
                        style={{ backgroundColor: accentHex }}
                      >
                        DISMISS
                      </HunterEnergyButton>
                    )}
                  </div>
                </div>
              </div>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* Section 7: Non-overlapping stacked queued notifications preview rail */}
      {!showBriefing && isActuallyVisible && state.queue.length > 1 && (
        <HunterNotificationStack
          notifications={state.queue.slice(1)}
          accentHex={accentHex}
          noAnim={noAnim}
          onDismissItem={handleDismissQueuedById}
        />
      )}
    </>
  );
};
