import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CheckCircle2,
  ChevronRight,
  ChevronsUp,
  Circle,
  Flame,
  Gem,
  Play,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  BriefingQuestSummary,
  BriefingTasksSummary,
} from './dailyMissionBriefing.ts';
import {
  buildCompactBriefingViewModel,
  type CompactPriorityMissionItem,
} from './compactBriefingModel.ts';
import {
  describeSystemVoiceFailure,
  type SystemAudioEngineState,
} from './systemAudioEngine.ts';
import {
  AwakeningCrestSvg,
  FocusFlowEmblemSvg,
  HunterBriefingHudDecor,
  ObjectiveHorizonBackdropSvg,
} from './HunterBriefingHudDecor.tsx';
import {
  HUNTER_EASE_OUT,
  HUNTER_SPRING,
  HUNTER_TIMING,
  HunterCountUpNumber,
  HunterEnergyButton,
  HunterProgressBar,
  HunterWordReveal,
  useIsTouchDevice,
} from './hunterSystemMotion.tsx';
import {
  computeParallaxOffset,
  detectNewlyCompletedMissionIds,
} from './hunterMotionEffectsModel.ts';
import { HunterFloatingXpBadge } from './HunterSystemEventEffects.tsx';
import { resolveSystemPresentation } from './systemPresentationResolver.ts';

export interface DailyMissionBriefingModalProps {
  mode?: 'launch_briefing' | 'hourly_checkin';
  accentHex: string;
  themeLabel?: string;
  todayStr: string;
  timezone: string;
  quests: BriefingQuestSummary;
  tasksSummary: BriefingTasksSummary;
  tasksLoading: boolean;
  tasksError: string | null;
  tasksSourceLabel: 'live' | 'cached' | 'unavailable';
  audioState: SystemAudioEngineState;
  muted: boolean;
  voiceEnabled: boolean;
  noAnim: boolean;
  /** Live user stats from existing app state / authoritative APIs (null renders '—'). */
  stats?: {
    level?: number | null;
    totalXP?: number | null;
    streakDays?: number | null;
  };
  onToggleMute: () => void;
  onToggleVoiceEnabled?: () => void;
  onReplayBriefing?: () => void;
  onReadAllTasks?: () => void;
  onStopVoice?: () => void;
  onEnableVoice?: () => void;
  onTestVoice?: () => void;
  onAcceptAllDaily?: () => void;
  onAcceptSingleQuest: (questId: string) => void;
  onStartFocus: () => void;
  onViewAllTasks: () => void;
  onOpenQuestCenter: () => void;
  onDismiss: () => void;
}

/**
 * FocusFlow Hunter System — Compact Cinematic Daily Mission Briefing Modal.
 *
 * Five-section hierarchy (One popup = one purpose = one primary action):
 *  01. Compact System Header (identity, Daily Briefing + date/tz, truthful status, sound, close)
 *  02. Welcome Hero + single TODAY'S OBJECTIVE centerpiece with live DAILY PROGRESS
 *  03. Compact horizontal LEVEL | TOTAL XP | STREAK strip (live data or '—')
 *  04. Priority Mission Preview (strictly top 2–3 items max + remaining count)
 *  05. Primary Action Footer (dominant START FOCUS SESSION + secondary VIEW ALL MISSIONS →)
 *
 * Full Quest Board, Task Manager, Voice Console, Achievements, and Analytics
 * remain in their dedicated existing destinations.
 */
export const DailyMissionBriefingModal: React.FC<DailyMissionBriefingModalProps> = ({
  mode = 'launch_briefing',
  accentHex,
  themeLabel,
  todayStr,
  timezone,
  quests,
  tasksSummary,
  tasksLoading,
  tasksError,
  tasksSourceLabel,
  audioState,
  muted,
  voiceEnabled,
  noAnim,
  stats,
  onToggleMute,
  onEnableVoice,
  onAcceptSingleQuest,
  onStartFocus,
  onViewAllTasks,
  onOpenQuestCenter,
  onDismiss,
}) => {
  const [recentlyCompletedIds, setRecentlyCompletedIds] = useState<Set<string>>(() => new Set());
  const [recentlyAcceptedIds, setRecentlyAcceptedIds] = useState<Set<string>>(() => new Set());
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const parallaxRafRef = useRef<number | null>(null);
  const parallaxPendingRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [selectedMissionId, setSelectedMissionId] = useState<string | null>(null);
  const prevStatsRef = useRef<{
    level: number | null;
    totalXP: number | null;
    streakDays: number | null;
  } | null>(null);
  const [statFlash, setStatFlash] = useState<{
    level: boolean;
    xp: boolean;
    streak: boolean;
  }>({ level: false, xp: false, streak: false });
  const prevMissionDoneRef = useRef<Map<string, boolean> | null>(null);
  const completionTimersRef = useRef<Set<number>>(new Set());
  const isTouchDevice = useIsTouchDevice();

  // Cleanup independent completion/acceptance timers and pending parallax rAF on unmount only
  useEffect(() => {
    const timers = completionTimersRef.current;
    return () => {
      for (const t of timers) window.clearTimeout(t);
      timers.clear();
      if (parallaxRafRef.current !== null) {
        window.cancelAnimationFrame(parallaxRafRef.current);
        parallaxRafRef.current = null;
      }
    };
  }, []);

  // Escape dismissal, Tab/Shift+Tab focus trap, inert background, scroll lock, and focus restoration
  useEffect(() => {
    const previouslyFocused =
      typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const dialogEl = dialogRef.current;
    dialogEl?.focus();

    let restoreBodyScroll: (() => void) | null = null;
    if (typeof document !== 'undefined' && typeof window !== 'undefined') {
      const scrollY = window.scrollY;
      const htmlEl = document.documentElement;
      const bodyEl = document.body;
      const scrollbarWidth = Math.max(0, window.innerWidth - htmlEl.clientWidth);
      const prevHtmlOverflow = htmlEl.style.overflow;
      const prevBodyOverflow = bodyEl.style.overflow;
      const prevBodyPosition = bodyEl.style.position;
      const prevBodyTop = bodyEl.style.top;
      const prevBodyLeft = bodyEl.style.left;
      const prevBodyRight = bodyEl.style.right;
      const prevBodyWidth = bodyEl.style.width;
      const prevBodyPaddingRight = bodyEl.style.paddingRight;

      htmlEl.style.overflow = 'hidden';
      bodyEl.style.overflow = 'hidden';
      bodyEl.style.position = 'fixed';
      bodyEl.style.top = `-${scrollY}px`;
      bodyEl.style.left = '0';
      bodyEl.style.right = '0';
      bodyEl.style.width = '100%';
      if (scrollbarWidth > 0) {
        bodyEl.style.paddingRight = `${scrollbarWidth}px`;
      }

      restoreBodyScroll = () => {
        htmlEl.style.overflow = prevHtmlOverflow;
        bodyEl.style.overflow = prevBodyOverflow;
        bodyEl.style.position = prevBodyPosition;
        bodyEl.style.top = prevBodyTop;
        bodyEl.style.left = prevBodyLeft;
        bodyEl.style.right = prevBodyRight;
        bodyEl.style.width = prevBodyWidth;
        bodyEl.style.paddingRight = prevBodyPaddingRight;
        window.scrollTo(0, scrollY);
      };
    }

    const inertedElements: HTMLElement[] = [];
    if (dialogEl && typeof document !== 'undefined') {
      let current: HTMLElement | null = dialogEl;
      while (current && current !== document.body) {
        const parentEl: HTMLElement | null = current.parentElement;
        if (parentEl) {
          for (const child of Array.from(parentEl.children)) {
            if (child instanceof HTMLElement && child !== current && !child.inert) {
              child.inert = true;
              inertedElements.push(child);
            }
          }
        }
        current = parentEl;
      }
    }

    const getFocusableElements = (): HTMLElement[] => {
      if (!dialogEl) return [];
      const selector = [
        'a[href]',
        'button:not([disabled])',
        'input:not([disabled])',
        'select:not([disabled])',
        'textarea:not([disabled])',
        '[tabindex]:not([tabindex="-1"])',
      ].join(',');
      return Array.from(dialogEl.querySelectorAll<HTMLElement>(selector)).filter(
        (el) =>
          !el.hasAttribute('disabled') &&
          el.getAttribute('aria-hidden') !== 'true' &&
          el.offsetParent !== null
      );
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onDismiss();
        return;
      }
      if (e.key !== 'Tab' || !dialogEl) return;

      const focusables = getFocusableElements();
      if (focusables.length === 0) {
        e.preventDefault();
        dialogEl.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;

      if (e.shiftKey) {
        if (!active || active === first || active === dialogEl || !dialogEl.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (!active || active === last || !dialogEl.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      for (const el of inertedElements) {
        el.inert = false;
      }
      restoreBodyScroll?.();
      previouslyFocused?.focus?.();
    };
  }, [onDismiss]);

  const viewModel = useMemo(
    () =>
      buildCompactBriefingViewModel({
        quests,
        tasksSummary,
        todayStr,
        mode,
        stats: {
          level: stats?.level ?? null,
          totalXP: stats?.totalXP ?? null,
          streakDays: stats?.streakDays ?? null,
        },
      }),
    [quests, tasksSummary, todayStr, mode, stats?.level, stats?.totalXP, stats?.streakDays]
  );

  // Track genuine incomplete -> completed mission transitions without delaying user actions
  const trackedCompletionRows = useMemo(
    () =>
      [...quests.activeDaily, ...quests.availableDaily, ...quests.completedDaily, ...quests.weeklyQuests].map(
        (q) => ({
          id: q.id,
          status:
            q.status === 'completed'
              ? ('completed' as const)
              : q.status === 'active'
                ? ('active' as const)
                : ('new' as const),
          progress: q.objectives?.[0]?.current ?? 0,
          target: Math.max(1, q.objectives?.[0]?.target ?? 1),
        })
      ),
    [quests]
  );

  useEffect(() => {
    const nextMap = new Map<string, boolean>();
    for (const row of trackedCompletionRows) {
      nextMap.set(row.id, row.status === 'completed' || row.progress >= row.target);
    }
    if (prevMissionDoneRef.current === null) {
      prevMissionDoneRef.current = nextMap;
      return;
    }
    const newlyCompleted = detectNewlyCompletedMissionIds(
      prevMissionDoneRef.current,
      trackedCompletionRows
    );
    prevMissionDoneRef.current = nextMap;
    if (newlyCompleted.length === 0) return;

    setRecentlyCompletedIds((prev) => {
      const next = new Set(prev);
      for (const id of newlyCompleted) next.add(id);
      return next;
    });

    const timer = window.setTimeout(() => {
      completionTimersRef.current.delete(timer);
      setRecentlyCompletedIds((prev) => {
        const next = new Set(prev);
        for (const id of newlyCompleted) next.delete(id);
        return next;
      });
    }, 2200);
    completionTimersRef.current.add(timer);
  }, [trackedCompletionRows]);

  // GPU-only CSS variable parallax via requestAnimationFrame (zero React rerenders on pointer move)
  const scheduleParallaxCssVars = (offset: { x: number; y: number }) => {
    parallaxPendingRef.current = offset;
    if (parallaxRafRef.current !== null) return;
    parallaxRafRef.current = window.requestAnimationFrame(() => {
      parallaxRafRef.current = null;
      const el = dialogRef.current;
      if (!el) return;
      el.style.setProperty('--ff-px', `${parallaxPendingRef.current.x}px`);
      el.style.setProperty('--ff-py', `${parallaxPendingRef.current.y}px`);
    });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (noAnim || isTouchDevice || e.pointerType === 'touch') return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const normX = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
    const normY = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
    scheduleParallaxCssVars(computeParallaxOffset(normX, normY, { isTouchDevice, noAnim, maxPx: 6 }));
  };

  const handlePointerLeave = () => {
    scheduleParallaxCssVars({ x: 0, y: 0 });
  };

  const mainTitle =
    mode === 'hourly_checkin' ? 'HOURLY CHECK-IN.' : 'WELCOME BACK, HUNTER.';
  const subtitle =
    mode === 'hourly_checkin'
      ? 'Keep your momentum steady for the next hour.'
      : 'Your next mission is waiting.';

  const handleMissionRowActivate = (item: CompactPriorityMissionItem) => {
    setSelectedMissionId(item.id);
    if (item.sourceKind === 'quest') {
      const questId = item.id.slice('quest:'.length);
      if (item.status === 'available') {
        onAcceptSingleQuest(questId);
        setRecentlyAcceptedIds((prev) => {
          const next = new Set(prev);
          next.add(questId);
          return next;
        });
        const timer = window.setTimeout(() => {
          completionTimersRef.current.delete(timer);
          setRecentlyAcceptedIds((prev) => {
            const next = new Set(prev);
            next.delete(questId);
            return next;
          });
        }, 2000);
        completionTimersRef.current.add(timer);
      } else {
        onOpenQuestCenter();
      }
      return;
    }
    onViewAllTasks();
  };

  const { objective, progress, missions, remainingMissionCount, stats: liveStats } = viewModel;

  const presentation = useMemo(
    () =>
      resolveSystemPresentation({
        onboardingCompleted: true,
        loading: tasksLoading && missions.length === 0,
        hasError: Boolean(tasksError && missions.length === 0),
        hasPendingMissions: missions.some((m) => !m.completed),
        hasNewMissionCompletion: recentlyCompletedIds.size > 0,
        hasNewWorkoutCompletion: false,
        hasNewStreakMilestone: statFlash.streak,
      }),
    [tasksLoading, missions, tasksError, recentlyCompletedIds.size, statFlash.streak]
  );

  // Phase 3: IntersectionObserver scroll-based reveal with immediate fallback
  useEffect(() => {
    const root = scrollContainerRef.current;
    if (!root) return;
    const targets = Array.from(root.querySelectorAll<HTMLElement>('[data-system-reveal]'));
    if (noAnim || typeof IntersectionObserver === 'undefined') {
      for (const el of targets) el.classList.add('is-visible');
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
          }
        }
      },
      { root, threshold: 0.08 }
    );
    for (const el of targets) observer.observe(el);
    return () => observer.disconnect();
  }, [noAnim, missions.length]);

  useEffect(() => {
    const cur = {
      level: liveStats.level ?? null,
      totalXP: liveStats.totalXP ?? null,
      streakDays: liveStats.streakDays ?? null,
    };
    if (!prevStatsRef.current) {
      prevStatsRef.current = cur;
      return;
    }
    const prev = prevStatsRef.current;
    const lvlUp = cur.level !== null && prev.level !== null && cur.level > prev.level;
    const xpUp = cur.totalXP !== null && prev.totalXP !== null && cur.totalXP > prev.totalXP;
    const streakUp =
      cur.streakDays !== null && prev.streakDays !== null && cur.streakDays > prev.streakDays;
    prevStatsRef.current = cur;
    if (!lvlUp && !xpUp && !streakUp) return;
    setStatFlash({ level: lvlUp, xp: xpUp, streak: streakUp });
    const t = window.setTimeout(() => setStatFlash({ level: false, xp: false, streak: false }), 700);
    return () => window.clearTimeout(t);
  }, [liveStats.level, liveStats.totalXP, liveStats.streakDays]);
  const voiceBlocked =
    !muted &&
    voiceEnabled &&
    audioState.speechSupported &&
    (audioState.speechAutoplayBlocked || audioState.speechStatus === 'blocked');
  const voiceFailed =
    !muted && voiceEnabled && audioState.speechSupported && audioState.speechStatus === 'failed';
  const voiceNeedsRecovery = Boolean((voiceBlocked || voiceFailed) && onEnableVoice);
  const voiceRecoveryTitle = voiceBlocked
    ? describeSystemVoiceFailure(audioState.lastPlaybackError || 'not-allowed')
    : describeSystemVoiceFailure(audioState.lastPlaybackError);

  const remainingBadgeText =
    remainingMissionCount > 0
      ? `${remainingMissionCount} more ${remainingMissionCount === 1 ? 'mission' : 'missions'}`
      : '';

  const showOnlineBadge = tasksSourceLabel === 'live' && !tasksError;
  const showCachedBadge = tasksSourceLabel === 'cached' && !tasksError;

  return (
    <motion.div
      key="daily-mission-briefing-backdrop"
      initial={noAnim ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: noAnim ? 0 : HUNTER_TIMING.backdrop, ease: HUNTER_EASE_OUT }}
      className="fixed inset-0 z-[92] flex items-center justify-center bg-[#02050E]/86 p-3 sm:p-6 backdrop-blur-md overflow-hidden overscroll-contain"
      role="dialog"
      aria-modal="true"
      aria-label="Daily Mission Briefing"
      data-testid="daily-mission-briefing-modal"
    >
      {/* Centered balanced HUD frame (desktop up to 900px, single-column mobile) */}
      <motion.div
        ref={dialogRef}
        tabIndex={-1}
        initial={
          noAnim
            ? false
            : {
                opacity: 0,
                scale: 0.95,
                y: 14,
              }
        }
        animate={{
          opacity: 1,
          scale: 1,
          y: 0,
        }}
        exit={
          noAnim
            ? { opacity: 0 }
            : {
                opacity: 0,
                scale: 0.95,
                y: 10,
                transition: { duration: HUNTER_TIMING.exit, ease: HUNTER_EASE_OUT },
              }
        }
        transition={{
          duration: noAnim ? 0 : HUNTER_TIMING.frame,
          delay: noAnim ? 0 : 0.04,
          ease: HUNTER_EASE_OUT,
        }}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        className={`relative w-full max-w-[780px] lg:max-w-[900px] max-h-[calc(100dvh-1.5rem)] pt-6 focus:outline-none will-change-transform ${
          noAnim ? 'ff-no-anim' : ''
        }`}
      >
        {/* Top-center overlapping Starlight Crest Medallion */}
        <motion.div
          initial={noAnim ? false : { opacity: 0, scale: 0.7, y: 6 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{
            duration: noAnim ? 0 : 0.36,
            delay: noAnim ? 0 : HUNTER_TIMING.logoDelay,
            ease: HUNTER_EASE_OUT,
          }}
          className="pointer-events-none absolute left-1/2 top-0 z-20 -translate-x-1/2 flex items-center justify-center"
        >
          <div
            className="system-compass relative rounded-full p-1"
            style={{
              background: 'radial-gradient(circle, rgba(8,19,42,0.98) 55%, transparent 100%)',
              boxShadow: `0 0 22px ${accentHex}44`,
            }}
          >
            <div className="system-compass-ring">
              <AwakeningCrestSvg accentHex={accentHex} className="h-11 w-11 sm:h-12 sm:w-12" />
            </div>
          </div>
        </motion.div>

        {/* Main HUD Surface: pinned header + single scrollable middle body + pinned CTA footer */}
        <div
          data-motion={noAnim ? 'off' : 'full'}
          data-system-state={presentation.state}
          className="system-popup-panel relative flex max-h-[calc(100dvh-3rem)] w-full min-w-0 flex-col overflow-hidden rounded-[1.35rem] border bg-[#060C1C]/96 text-slate-100 shadow-2xl"
          style={{
            borderColor: `${accentHex}88`,
            boxShadow: `0 0 0 1px rgba(186,230,253,0.14), 0 0 44px ${accentHex}1F, 0 28px 64px rgba(0,0,0,0.78), inset 0 1px 0 rgba(224,242,254,0.2)`,
          }}
        >
          <div aria-hidden="true" className="system-hud-environment" />
          <div aria-hidden="true" className="system-energy-background" />
          {!noAnim && <div aria-hidden="true" className="system-data-scanline" />}
          {/* Ambient HUD framing & one-shot opening ignition */}
          <HunterBriefingHudDecor
            accentHex={accentHex}
            noAnim={noAnim}
            isTouchDevice={isTouchDevice}
          />

          {/* 01 / COMPACT SYSTEM HEADER */}
          <header className="relative z-10 shrink-0 flex items-center justify-between gap-3 border-b border-sky-300/12 bg-[#060C1C]/90 px-4 pt-6 pb-3 sm:px-8 sm:pt-7 sm:pb-3.5 backdrop-blur-sm">
            <motion.div
              initial={noAnim ? false : { opacity: 0, x: -6 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{
                duration: noAnim ? 0 : 0.28,
                delay: noAnim ? 0 : HUNTER_TIMING.logoDelay,
                ease: HUNTER_EASE_OUT,
              }}
              className="flex items-center gap-2.5 min-w-0"
            >
              <FocusFlowEmblemSvg accentHex={accentHex} className="h-7 w-7 shrink-0" />
              <div className="min-w-0 leading-tight">
                <div className="font-mono text-[11px] font-extrabold tracking-[0.2em] text-white truncate">
                  FOCUSFLOW <span style={{ color: accentHex }}>SYSTEM</span>
                </div>
                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-mono text-[9px] font-semibold uppercase tracking-[0.18em] text-sky-300/75">
                  <span>DAILY BRIEFING</span>
                  {todayStr && (
                    <span className="text-slate-400/85 tabular-nums">· {todayStr}</span>
                  )}
                  {timezone && (
                    <span className="hidden sm:inline text-slate-400/75">· {timezone}</span>
                  )}
                  {themeLabel && (
                    <span className="hidden md:inline text-slate-400/70">· {themeLabel}</span>
                  )}
                </div>
              </div>
            </motion.div>

            <motion.div
              initial={noAnim ? false : { opacity: 0, x: 6 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{
                duration: noAnim ? 0 : 0.28,
                delay: noAnim ? 0 : HUNTER_TIMING.statusDelay,
                ease: HUNTER_EASE_OUT,
              }}
              className="flex items-center gap-1.5 shrink-0"
            >
              {showOnlineBadge && (
                <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-cyan-300/25 bg-cyan-500/10 px-2.5 py-1 font-mono text-[9px] font-bold uppercase tracking-[0.18em] text-cyan-200/90">
                  <span className={`h-1.5 w-1.5 rounded-full bg-emerald-400 ${noAnim ? '' : 'animate-pulse'}`} />
                  ONLINE
                </span>
              )}
              {audioState.isSpeaking && !muted && (
                <span
                  aria-label="Voice playing"
                  className="hidden sm:inline-flex items-center gap-0.5 rounded-full border border-cyan-300/35 bg-cyan-500/12 px-2 py-1"
                >
                  <span className="system-voice-bar" style={{ animationDelay: '0ms' }} />
                  <span className="system-voice-bar" style={{ animationDelay: '150ms' }} />
                  <span className="system-voice-bar" style={{ animationDelay: '300ms' }} />
                  <span className="system-voice-bar" style={{ animationDelay: '120ms' }} />
                </span>
              )}
              {showCachedBadge && (
                <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-amber-300/30 bg-amber-500/12 px-2.5 py-1 font-mono text-[9px] font-bold uppercase tracking-[0.18em] text-amber-200/90">
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                  CACHED
                </span>
              )}
              {voiceNeedsRecovery && (
                <button
                  type="button"
                  onClick={onEnableVoice}
                  title={voiceRecoveryTitle}
                  aria-label="Play Briefing Voice"
                  className="cursor-pointer inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-amber-300/45 bg-amber-500/15 px-2.5 py-1 font-mono text-[9px] font-bold uppercase tracking-wider text-amber-100 transition hover:bg-amber-500/25 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
                >
                  <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">PLAY VOICE</span>
                </button>
              )}
              <HunterEnergyButton
                noAnim={noAnim}
                onClick={onToggleMute}
                aria-label={muted ? 'Unmute System' : 'Mute System'}
                title={muted ? 'Unmute System' : 'Mute System'}
                className="cursor-pointer grid h-10 w-10 sm:h-9 sm:w-9 place-items-center rounded-lg border border-sky-300/18 bg-slate-900/65 text-slate-200 transition hover:border-cyan-300/45 hover:bg-slate-800/80 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
              >
                {muted ? (
                  <VolumeX className="h-4 w-4 text-rose-300" aria-hidden="true" />
                ) : (
                  <Volume2 className="h-4 w-4 text-cyan-200" aria-hidden="true" />
                )}
              </HunterEnergyButton>
              <HunterEnergyButton
                noAnim={noAnim}
                onClick={onDismiss}
                aria-label="Close Daily Mission Briefing"
                className="cursor-pointer grid h-10 w-10 sm:h-9 sm:w-9 place-items-center rounded-lg border border-sky-300/18 bg-slate-900/65 text-slate-200 transition hover:border-rose-300/45 hover:bg-slate-800/80 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </HunterEnergyButton>
            </motion.div>
          </header>

          {/* SINGLE SCROLLABLE BODY (strictly vertical, zero horizontal overflow, no nested scrolls) */}
          <div
            ref={scrollContainerRef}
            className="relative z-0 flex-1 min-h-0 min-w-0 w-full overflow-y-auto overflow-x-hidden overscroll-contain scrollbar-thin px-4 py-4 sm:px-8 sm:py-5 space-y-5"
          >
            {/* 02 / WELCOME HERO + TODAY'S OBJECTIVE CENTERPIECE */}
            <section className="space-y-4 text-center min-w-0">
              <div className="space-y-1.5 min-w-0">
                <motion.div
                  initial={noAnim ? false : { opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: noAnim ? 0 : 0.24,
                    delay: noAnim ? 0 : HUNTER_TIMING.logoDelay,
                    ease: HUNTER_EASE_OUT,
                  }}
                  className="font-mono text-[10px] font-bold uppercase tracking-[0.28em] text-cyan-300/75"
                >
                  {presentation.state === 'daily-briefing' ? 'SYSTEM INITIALIZED' : presentation.eyebrow}
                </motion.div>
                <h2 className="relative inline-block max-w-full overflow-hidden px-1">
                  <HunterWordReveal
                    text={mainTitle}
                    noAnim={noAnim}
                    delay={HUNTER_TIMING.titleDelay}
                    className="bg-gradient-to-b from-white via-sky-100 to-cyan-300 bg-clip-text text-[1.5rem] sm:text-[2.05rem] font-black italic tracking-[0.06em] text-transparent uppercase leading-tight"
                  />
                </h2>
                <motion.div
                  initial={noAnim ? false : { opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: noAnim ? 0 : 0.28,
                    delay: noAnim ? 0 : HUNTER_TIMING.statusDelay,
                    ease: HUNTER_EASE_OUT,
                  }}
                  className="flex items-center justify-center gap-3 text-xs sm:text-sm font-medium text-sky-100/80"
                >
                  <span
                    aria-hidden="true"
                    className="hidden sm:block h-px w-12 bg-gradient-to-r from-transparent to-cyan-300/40"
                  />
                  <span className="italic tracking-wide">{subtitle}</span>
                  <span
                    aria-hidden="true"
                    className="hidden sm:block h-px w-12 bg-gradient-to-l from-transparent to-cyan-300/40"
                  />
                </motion.div>
              </div>

              {/* Single Prominent TODAY'S OBJECTIVE Card */}
              <motion.div
                initial={noAnim ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: noAnim ? 0 : 0.34,
                  delay: noAnim ? 0 : HUNTER_TIMING.statStartDelay,
                  ease: HUNTER_EASE_OUT,
                }}
                className={`system-objective-card relative overflow-hidden rounded-2xl border border-cyan-300/32 bg-gradient-to-r from-[#0A1834]/95 via-[#09142B]/94 to-[#101334]/92 px-4 py-4 sm:px-6 sm:py-5 text-left ${
                  progress.total !== null && progress.total > 0 && progress.completed >= progress.total
                    ? 'is-complete'
                    : ''
                }`}
                style={{
                  boxShadow: `inset 0 1px 0 rgba(186,230,253,0.18), 0 0 24px ${accentHex}14`,
                }}
              >
                <ObjectiveHorizonBackdropSvg
                  accentHex={accentHex}
                  className="absolute inset-y-0 right-0 h-full w-4/5 sm:w-3/4 opacity-80"
                />

                <div className="relative space-y-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3.5 min-w-0 flex-1">
                      <div
                        className="objective-icon mt-0.5 grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-cyan-300/35 bg-slate-950/75"
                        style={{ boxShadow: `0 0 16px ${accentHex}28` }}
                      >
                        <Sparkles
                          className="h-5 w-5"
                          style={{ color: accentHex }}
                          aria-hidden="true"
                        />
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div
                          className="font-mono text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.22em]"
                          style={{ color: accentHex }}
                        >
                          {objective.eyebrow}
                        </div>
                        <h3
                          title={objective.title}
                          className="text-base sm:text-lg font-extrabold leading-snug text-white break-words line-clamp-2"
                        >
                          {tasksLoading && objective.sourceKind === 'empty'
                            ? 'Loading today’s priority…'
                            : objective.title}
                        </h3>
                        <p className="text-xs sm:text-[13px] text-slate-300/85 line-clamp-2">
                          {tasksLoading && objective.sourceKind === 'empty'
                            ? 'Syncing live missions from your workspace.'
                            : objective.description}
                        </p>
                      </div>
                    </div>

                    {/* Show ACTIVE pill strictly when real objective is active */}
                    {objective.isActive && (
                      <span className="shrink-0 inline-flex items-center gap-1.5 rounded-full border border-emerald-400/45 bg-emerald-500/16 px-2.5 py-1 font-mono text-[9px] font-bold uppercase tracking-[0.14em] text-emerald-200">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-300" />
                        ACTIVE
                      </span>
                    )}
                  </div>

                  {/* Single concise DAILY PROGRESS bar */}
                  <div className="flex items-center gap-3 pt-1">
                    <span className="shrink-0 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-300/80">
                      {progress.label}
                    </span>
                    <HunterProgressBar
                      percent={progress.percent}
                      done={progress.total !== null && progress.total > 0 && progress.completed >= progress.total}
                      accentHex={accentHex}
                      noAnim={noAnim}
                      delay={HUNTER_TIMING.statStartDelay + 0.08}
                    />
                    <span className="shrink-0 font-mono text-xs font-bold text-sky-100 tabular-nums">
                      {progress.total !== null ? `${progress.completed} / ${progress.total}` : '—'}
                    </span>
                  </div>
                </div>
              </motion.div>
            </section>

            {/* 03 / COMPACT HUNTER PROGRESS STRIP (LEVEL | TOTAL XP | STREAK) */}
            <motion.section
              initial={noAnim ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                duration: noAnim ? 0 : 0.3,
                delay: noAnim ? 0 : HUNTER_TIMING.statStartDelay + HUNTER_TIMING.statStagger,
                ease: HUNTER_EASE_OUT,
              }}
              aria-label="Hunter Progress Summary"
              className="grid grid-cols-3 divide-x divide-sky-300/14 rounded-xl border border-sky-300/18 bg-[#081228]/88 py-3 sm:py-3.5"
            >
              {/* LEVEL */}
              <div className={`flex items-center justify-center gap-2 sm:gap-3 px-2 sm:px-4 ${statFlash.level ? 'system-stat-highlight' : ''}`}>
                <ChevronsUp
                  className="h-5 w-5 shrink-0 text-cyan-300"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <div className="font-mono text-[9px] sm:text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                    LEVEL
                  </div>
                  <div className="font-mono text-base sm:text-xl font-black leading-tight text-white">
                    <HunterCountUpNumber
                      value={liveStats.level}
                      noAnim={noAnim}
                      accentHex={accentHex}
                      delay={HUNTER_TIMING.statStartDelay + 0.1}
                      padTwoDigits={false}
                    />
                  </div>
                </div>
              </div>

              {/* TOTAL XP */}
              <div className={`flex items-center justify-center gap-2 sm:gap-3 px-2 sm:px-4 ${statFlash.xp ? 'system-stat-highlight' : ''}`}>
                <Gem
                  className="h-5 w-5 shrink-0 text-amber-300"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <div className="font-mono text-[9px] sm:text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                    TOTAL XP
                  </div>
                  <div className="font-mono text-base sm:text-xl font-black leading-tight text-amber-100">
                    <HunterCountUpNumber
                      value={liveStats.totalXP}
                      noAnim={noAnim}
                      accentHex="#FBBF24"
                      delay={HUNTER_TIMING.statStartDelay + 0.15}
                      padTwoDigits={false}
                      formatThousands
                    />
                  </div>
                </div>
              </div>

              {/* STREAK */}
              <div className={`flex items-center justify-center gap-2 sm:gap-3 px-2 sm:px-4 ${statFlash.streak ? 'system-stat-highlight' : ''}`}>
                <Flame
                  className="h-5 w-5 shrink-0 text-amber-400"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <div className="font-mono text-[9px] sm:text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                    STREAK
                  </div>
                  <div className="flex items-baseline gap-1 font-mono text-base sm:text-xl font-black leading-tight text-white">
                    <HunterCountUpNumber
                      value={liveStats.streakDays}
                      noAnim={noAnim}
                      accentHex="#FBBF24"
                      delay={HUNTER_TIMING.statStartDelay + 0.2}
                      padTwoDigits={false}
                    />
                    {liveStats.streakDays !== null && (
                      <span className="text-[9px] sm:text-[10px] font-bold text-slate-300 uppercase tracking-wider">
                        {liveStats.streakDays === 1 ? 'DAY' : 'DAYS'}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </motion.section>

            {/* 04 / PRIORITY MISSION PREVIEW (STRICTLY TOP 2–3 MAX, ZERO NESTED SCROLLING) */}
            <motion.section
              initial={noAnim ? false : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                duration: noAnim ? 0 : HUNTER_TIMING.panelDuration,
                delay: noAnim ? 0 : HUNTER_TIMING.panelDelay,
                ease: HUNTER_EASE_OUT,
              }}
              aria-label="Priority Missions"
              className="space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2 px-0.5">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-mono text-xs font-black text-cyan-300" aria-hidden="true">
                    »
                  </span>
                  <h3 className="font-mono text-[11px] font-extrabold uppercase tracking-[0.18em] text-sky-100 truncate">
                    PRIORITY MISSIONS
                  </h3>
                </div>
                {remainingBadgeText && (
                  <button
                    type="button"
                    onClick={onOpenQuestCenter}
                    className="cursor-pointer font-mono text-[11px] font-semibold text-sky-300/90 hover:text-cyan-200 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 rounded px-1.5 py-0.5"
                  >
                    {remainingBadgeText}
                  </button>
                )}
                {selectedMissionId && (
                  <button
                    type="button"
                    onClick={() => setSelectedMissionId(null)}
                    className="cursor-pointer font-mono text-[10px] text-cyan-300 underline"
                  >
                    Clear Focus
                  </button>
                )}
              </div>

              {tasksLoading && missions.length === 0 ? (
                <div className="space-y-2 animate-pulse" data-testid="briefing-missions-loading">
                  {[1, 2].map((n) => (
                    <div
                      key={n}
                      className="h-15 rounded-xl border border-sky-300/12 bg-slate-900/55"
                    />
                  ))}
                </div>
              ) : tasksError && missions.length === 0 ? (
                <div
                  role="alert"
                  className="rounded-xl border border-amber-400/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-100"
                >
                  {tasksError}
                </div>
              ) : missions.length === 0 ? (
                <div className="flex items-center gap-3 rounded-xl border border-dashed border-emerald-400/30 bg-emerald-500/6 px-4 py-3.5 text-left">
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-xs sm:text-[13px] font-bold text-white">
                      No extra priority missions queued
                    </p>
                    <p className="text-[11px] sm:text-xs text-slate-400">
                      Start a focus session or browse your full mission list below.
                    </p>
                  </div>
                </div>
              ) : (
                <ul className="space-y-2" aria-label="Priority Mission List">
                  {missions.map((item, idx) => {
                    const questId = item.sourceKind === 'quest' ? item.id.slice('quest:'.length) : '';
                    const justCompleted = Boolean(questId && recentlyCompletedIds.has(questId));
                    const justAccepted = Boolean(questId && recentlyAcceptedIds.has(questId));
                    const isAvailableQuest = item.sourceKind === 'quest' && item.status === 'available';

                    return (
                      <motion.li
                        key={item.id}
                        data-system-reveal=""
                        initial={noAnim ? false : { opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={
                          noAnim
                            ? { duration: 0 }
                            : {
                                duration: 0.28,
                                delay: HUNTER_TIMING.panelDelay + 0.05 + idx * HUNTER_TIMING.panelStagger,
                                ease: HUNTER_EASE_OUT,
                              }
                        }
                        className={`relative transition-opacity ${
                          selectedMissionId && selectedMissionId !== item.id ? 'opacity-65' : ''
                        }`}
                      >
                        <button
                          type="button"
                          title={item.title}
                          onClick={() => handleMissionRowActivate(item)}
                          className={`ff-hunter-row system-mission-interactive group flex w-full min-w-0 min-h-[56px] cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2.5 sm:px-4 sm:py-3 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 ${
                            selectedMissionId === item.id ? 'is-selected' : ''
                          } ${
                            justCompleted
                              ? 'border-emerald-400/45 bg-emerald-950/38'
                              : justAccepted
                                ? 'border-cyan-300/50 bg-cyan-950/35'
                                : 'border-sky-300/16 bg-[#0B152C]/88 hover:border-cyan-300/42 hover:bg-[#0E1C38]/92'
                          }`}
                        >
                          {justCompleted && !noAnim && (
                            <span
                              aria-hidden="true"
                              className="ff-hunter-complete-sweep pointer-events-none absolute inset-0 rounded-xl"
                              style={{
                                background: `linear-gradient(90deg, transparent 0%, ${accentHex}40 50%, rgba(52,211,153,0.32) 64%, transparent 100%)`,
                              }}
                            />
                          )}

                          {/* Compact Ordinal + Status Indicator */}
                          <span className="shrink-0 font-mono text-[11px] font-extrabold tracking-[0.12em] text-cyan-300/75 tabular-nums">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <span className="relative grid h-5 w-5 shrink-0 place-items-center text-sky-300/70 group-hover:text-cyan-300 transition-colors">
                            {justCompleted || item.completed ? (
                              <motion.span
                                initial={justCompleted && !noAnim ? { scale: 0.5, opacity: 0 } : false}
                                animate={{ scale: 1, opacity: 1 }}
                                transition={noAnim ? { duration: 0 } : HUNTER_SPRING}
                                className="inline-flex"
                              >
                                <CheckCircle2 className="h-4.5 w-4.5 text-emerald-300" aria-hidden="true" />
                              </motion.span>
                            ) : (
                              <Circle className="h-4.5 w-4.5" aria-hidden="true" />
                            )}
                          </span>

                          {/* Title + Real Metadata (Source Module · Category · Due · Priority · Subtasks) */}
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                              <span className="line-clamp-2 break-words text-[13px] sm:text-sm font-bold leading-snug text-white group-hover:text-sky-50">
                                {item.title}
                              </span>
                              {justCompleted && (
                                <span className="shrink-0 rounded border border-emerald-300/50 bg-emerald-500/20 px-1.5 py-0.25 font-mono text-[9px] font-extrabold uppercase tracking-wider text-emerald-200">
                                  MISSION COMPLETE
                                </span>
                              )}
                              {!justCompleted && justAccepted && (
                                <span className="shrink-0 rounded border border-cyan-300/50 bg-cyan-500/20 px-1.5 py-0.25 font-mono text-[9px] font-extrabold uppercase tracking-wider text-cyan-100">
                                  ACCEPTED
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] sm:text-xs text-slate-400 truncate">
                              {item.typeLabel}
                            </div>
                          </div>

                          {/* Right Real Reward Pill (gold) & Accept Action */}
                          <div className="relative shrink-0 flex items-center gap-1.5">
                            {justCompleted && item.xpReward && item.xpReward > 0 && (
                              <HunterFloatingXpBadge
                                eventKey={`compact-xp-${item.id}`}
                                xp={item.xpReward}
                                noAnim={noAnim}
                                className="absolute -top-6 right-0 z-10"
                              />
                            )}
                            {item.xpReward && item.xpReward > 0 && (
                              <span className="rounded-md border border-amber-300/35 bg-amber-500/12 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-200 tabular-nums">
                                +{item.xpReward} XP
                              </span>
                            )}
                            {isAvailableQuest && !justAccepted && (
                              <span className="rounded-md border border-cyan-300/40 bg-cyan-400/14 px-2 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider text-cyan-100">
                                Accept
                              </span>
                            )}
                            <ChevronRight
                              className="h-4 w-4 text-slate-500 group-hover:text-cyan-300 group-hover:translate-x-0.5 transition-all"
                              aria-hidden="true"
                            />
                          </div>
                        </button>
                      </motion.li>
                    );
                  })}
                </ul>
              )}
            </motion.section>
          </div>

          {/* 05 / PRIMARY ACTION FOOTER (ONE DOMINANT CTA + ONE SECONDARY NAVIGATION ACTION) */}
          <motion.footer
            initial={noAnim ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{
              duration: noAnim ? 0 : 0.28,
              delay: noAnim ? 0 : HUNTER_TIMING.footerDelay,
              ease: HUNTER_EASE_OUT,
            }}
            className="relative z-10 shrink-0 border-t border-sky-300/12 bg-[#060C1C]/92 px-4 pt-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-8 sm:py-4 backdrop-blur-sm"
          >
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-4">
              <HunterEnergyButton
                noAnim={noAnim}
                rippleColor="rgba(255,255,255,0.65)"
                onClick={onStartFocus}
                className="system-start-button relative flex w-full sm:flex-1 min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-xl px-6 py-3 font-mono text-xs sm:text-[13px] font-black uppercase tracking-[0.16em] text-slate-950 transition hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                style={{
                  background: `linear-gradient(90deg, #0EA5E9 0%, ${accentHex} 50%, #38BDF8 100%)`,
                  boxShadow: `0 0 22px ${accentHex}44, inset 0 1px 0 rgba(255,255,255,0.65)`,
                }}
              >
                <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                START FOCUS SESSION
              </HunterEnergyButton>

              <button
                type="button"
                onClick={onOpenQuestCenter}
                className="cursor-pointer inline-flex min-h-[44px] sm:min-h-[48px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-sky-300/18 bg-slate-900/60 px-5 py-2.5 font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-sky-100 transition hover:border-cyan-300/45 hover:bg-slate-800/80 hover:text-cyan-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
              >
                VIEW ALL MISSIONS
                <span aria-hidden="true">→</span>
              </button>
            </div>
          </motion.footer>
        </div>
      </motion.div>
    </motion.div>
  );
};

/* Ensure AnimatePresence import remains available for event-driven transitions */
export { AnimatePresence };
