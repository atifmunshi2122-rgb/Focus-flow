import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Clock,
  Compass,
  Flame,
  Headphones,
  Heart,
  ListChecks,
  Play,
  RotateCcw,
  Shield,
  Sparkles,
  Square,
  Target,
  Trophy,
  Volume2,
  VolumeX,
  Wallet,
  X,
} from 'lucide-react';
import type {
  BriefingQuestSummary,
  BriefingTasksSummary,
  ClassifiedBriefingTask,
} from './dailyMissionBriefing.ts';
import {
  filterAndSortMissions,
  getMissionProgressPercent,
  mapSystemQuestToMissionRow,
  type MissionCategory,
  type MissionFilter,
  type MissionRow,
} from './missionListModel.ts';
import type { SystemAudioEngineState } from './systemAudioEngine.ts';
import {
  AwakeningCrestSvg,
  FocusFlowEmblemSvg,
  HunterBriefingHudDecor,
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
  onToggleMute: () => void;
  onToggleVoiceEnabled: () => void;
  onReplayBriefing: () => void;
  onReadAllTasks: () => void;
  onStopVoice: () => void;
  onEnableVoice: () => void;
  onTestVoice?: () => void;
  onAcceptAllDaily: () => void;
  onAcceptSingleQuest: (questId: string) => void;
  onStartFocus: () => void;
  onViewAllTasks: () => void;
  onOpenQuestCenter: () => void;
  onDismiss: () => void;
}

const WAVEFORM_BAR_HEIGHTS = [5, 11, 8, 16, 12, 20, 14, 18, 9, 15, 21, 13, 17, 10, 12, 6];

function formatHeroDate(todayStr: string): string {
  const [y, m, d] = todayStr.split('-').map(Number);
  if (!y || !m || !d) return todayStr;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(date.getTime())) return todayStr;
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
    .format(date)
    .toUpperCase();
}

function formatRankNumber(index: number): string {
  const n = index + 1;
  return n < 10 ? `0${n}` : String(n);
}

function getTomorrowDateKey(todayStr: string): string {
  const [y, m, d] = todayStr.split('-').map(Number);
  if (!y || !m || !d) return '';
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

function QuestCategoryIcon({ category, accentHex }: { category: MissionCategory; accentHex: string }) {
  const cls = 'h-4 w-4';
  switch (category) {
    case 'study':
      return <BookOpen className={cls} style={{ color: accentHex }} aria-hidden="true" />;
    case 'focus':
      return <Target className={cls} style={{ color: '#38BDF8' }} aria-hidden="true" />;
    case 'tasks':
      return <CheckSquare className={cls} style={{ color: '#60A5FA' }} aria-hidden="true" />;
    case 'habits':
      return <Flame className={cls} style={{ color: '#F59E0B' }} aria-hidden="true" />;
    case 'finance':
      return <Wallet className={cls} style={{ color: '#34D399' }} aria-hidden="true" />;
    case 'health':
      return <Heart className={cls} style={{ color: '#FB7185' }} aria-hidden="true" />;
    default:
      return <Compass className={cls} style={{ color: '#A78BFA' }} aria-hidden="true" />;
  }
}

function renderMissionListRow(
  row: MissionRow,
  index: number,
  accentHex: string,
  noAnim: boolean,
  onAccept: (id: string) => void,
  justCompleted = false
) {
  const pct = getMissionProgressPercent(row);
  const done = row.status === 'completed' || row.status === 'claimed' || row.progress >= row.target;
  const rowDelay = Math.min(index, 6) * 0.055;

  return (
    <motion.li
      key={row.id}
      initial={noAnim ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={
        noAnim
          ? { duration: 0 }
          : {
              duration: 0.34,
              delay: HUNTER_TIMING.panelDelay + 0.1 + rowDelay,
              ease: HUNTER_EASE_OUT,
            }
      }
      className={`ff-hunter-row group relative flex items-start gap-3 rounded-xl border px-3.5 py-3 transition-colors duration-300 ${
        done
          ? 'border-emerald-400/32 bg-gradient-to-r from-emerald-950/42 via-[#0A1728]/90 to-[#081020]/90 hover:border-emerald-300/50'
          : 'border-sky-300/12 bg-gradient-to-r from-[#0B152B]/90 via-[#0A1326]/85 to-[#081020]/90 hover:border-cyan-300/35 hover:bg-[#0D1A34]/95'
      }`}
    >
      {/* Section 3: Brief cyan energy sweep when mission genuinely transitions to completed */}
      {justCompleted && !noAnim && (
        <span
          aria-hidden="true"
          className="ff-hunter-complete-sweep pointer-events-none absolute inset-0 rounded-xl"
          style={{
            background: `linear-gradient(90deg, transparent 0%, ${accentHex}40 48%, rgba(52,211,153,0.35) 60%, transparent 100%)`,
          }}
        />
      )}

      {/* Category HUD Medallion / Animated Completion Checkbox */}
      <div
        className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-sky-300/20 bg-slate-950/75 shadow-inner transition-colors duration-300"
        style={{
          borderColor: done ? 'rgba(52,211,153,0.5)' : undefined,
          boxShadow: `inset 0 0 12px ${done ? 'rgba(52,211,153,0.28)' : `${accentHex}18`}`,
        }}
      >
        {done ? (
          <motion.span
            initial={justCompleted && !noAnim ? { scale: 0.5, rotate: -18, opacity: 0 } : false}
            animate={{ scale: 1, rotate: 0, opacity: 1 }}
            transition={noAnim ? { duration: 0 } : HUNTER_SPRING}
            className="inline-flex"
          >
            <CheckCircle2 className="h-4 w-4 text-emerald-300" aria-hidden="true" />
          </motion.span>
        ) : (
          <QuestCategoryIcon category={row.category} accentHex={accentHex} />
        )}
      </div>

      {/* Main Quest Content */}
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex items-start justify-between gap-2.5 min-w-0">
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className="rounded px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider"
                style={{
                  backgroundColor:
                    row.cadence === 'weekly'
                      ? 'rgba(139,92,246,0.22)'
                      : `${accentHex}22`,
                  color: row.cadence === 'weekly' ? '#DDD6FE' : '#BAE6FD',
                }}
              >
                {row.cadence}
              </span>
              <span
                className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider transition-colors duration-300 ${
                  done
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/25'
                    : row.status === 'active'
                      ? 'bg-cyan-500/15 text-cyan-200 border border-cyan-400/25'
                      : 'bg-white/8 text-slate-300 border border-white/10'
                }`}
              >
                {row.status === 'new' ? 'available' : row.status}
              </span>
              {justCompleted && (
                <motion.span
                  initial={noAnim ? false : { opacity: 0, scale: 0.85 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: noAnim ? 0 : 0.24, ease: HUNTER_EASE_OUT }}
                  className="rounded border border-emerald-300/50 bg-emerald-500/22 px-1.5 py-0.5 font-mono text-[9px] font-extrabold uppercase tracking-[0.14em] text-emerald-200"
                >
                  MISSION COMPLETE
                </motion.span>
              )}
              {row.deadlineAt && (
                <span className="font-mono text-[9px] text-slate-400">{row.deadlineAt}</span>
              )}
            </div>
            <h4
              className={`text-sm font-bold leading-snug break-words transition-colors duration-300 ${
                done ? 'text-emerald-100/90 line-through decoration-emerald-400/55' : 'text-white'
              }`}
            >
              {row.title}
            </h4>
            {row.objectiveLabel && (
              <p className="text-[11px] text-slate-400 leading-snug line-clamp-1">
                {row.objectiveLabel}
              </p>
            )}
          </div>

          <div className="relative shrink-0 flex flex-col items-end gap-1.5">
            {justCompleted && row.xpReward !== undefined && row.xpReward > 0 && (
              <HunterFloatingXpBadge
                eventKey={`mission-complete-${row.id}`}
                xp={row.xpReward}
                noAnim={noAnim}
                className="absolute -top-5 right-0 z-10"
              />
            )}
            <div className="flex items-center gap-1.5">
              {row.xpReward !== undefined && (
                <span
                  className="inline-flex items-center gap-1 rounded-md border border-amber-400/35 bg-amber-500/14 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-300 tabular-nums transition-shadow duration-300"
                  style={{
                    boxShadow: justCompleted
                      ? '0 0 22px rgba(251,191,36,0.55)'
                      : '0 0 12px rgba(251,191,36,0.18)',
                  }}
                >
                  <Sparkles className="h-2.5 w-2.5 text-amber-300" aria-hidden="true" />+{row.xpReward} XP
                </span>
              )}
              {row.coinReward !== undefined && (
                <span
                  className="rounded-md border border-yellow-400/35 bg-yellow-500/14 px-1.5 py-0.5 font-mono text-[10px] font-bold text-yellow-200 tabular-nums transition-shadow duration-300"
                  style={{
                    boxShadow: justCompleted
                      ? '0 0 20px rgba(250,204,21,0.48)'
                      : '0 0 12px rgba(250,204,21,0.16)',
                  }}
                >
                  +{row.coinReward}c
                </span>
              )}
            </div>

            {row.status === 'new' && (
              <HunterEnergyButton
                noAnim={noAnim}
                onClick={() => onAccept(row.id)}
                className="cursor-pointer rounded-md border border-cyan-300/50 bg-cyan-400/15 px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-wider text-cyan-100 transition hover:bg-cyan-400 hover:text-slate-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
              >
                Accept
              </HunterEnergyButton>
            )}
          </div>
        </div>

        {/* Animated Quest Progress Bar */}
        <div className="flex items-center gap-2.5">
          <HunterProgressBar
            percent={pct}
            done={done}
            accentHex={accentHex}
            noAnim={noAnim}
            delay={0.18 + rowDelay}
          />
          <span className="shrink-0 font-mono text-[10px] font-semibold text-slate-300 tabular-nums">
            {row.progress}/{row.target}
          </span>
        </div>
      </div>
    </motion.li>
  );
}

function renderTaskRow(
  item: ClassifiedBriefingTask,
  rankIndex: number,
  accentHex: string,
  noAnim: boolean,
  tomorrowStr?: string,
  skipInitialStagger = false
) {
  const { task, isOverdue, isDueToday, isImportant, isUpcoming, subtaskDone, subtaskTotal } = item;
  const dueKey = typeof task.dueDate === 'string' ? task.dueDate.slice(0, 10) : '';
  const isTomorrow = Boolean(isUpcoming && tomorrowStr && dueKey === tomorrowStr);
  const subtaskPct =
    subtaskTotal > 0 ? Math.max(0, Math.min(100, Math.round((subtaskDone / subtaskTotal) * 100))) : null;

  const priorityMeta =
    task.priority === 'high'
      ? {
          label: 'HIGH',
          cls: 'border-rose-400/45 bg-rose-500/20 text-rose-200',
        }
      : task.priority === 'medium'
        ? {
            label: 'MEDIUM',
            cls: 'border-sky-400/40 bg-sky-500/18 text-sky-200',
          }
        : {
            label: 'LOW',
            cls: 'border-amber-400/35 bg-amber-500/15 text-amber-200',
          };

  const rankBorderColor = isOverdue ? '#FB7185' : isUpcoming ? '#818CF8' : '#FBBF24';
  const rowDelay = skipInitialStagger ? 0 : Math.min(rankIndex, 5) * 0.055;

  return (
    <motion.div
      key={task.id}
      initial={noAnim ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={
        noAnim
          ? { duration: 0 }
          : {
              duration: 0.34,
              delay: skipInitialStagger ? 0 : HUNTER_TIMING.panelDelay + 0.08 + rowDelay,
              ease: HUNTER_EASE_OUT,
            }
      }
      className="ff-hunter-row group flex items-start gap-3 rounded-xl border border-sky-300/12 bg-gradient-to-r from-[#0B152B]/90 via-[#0A1326]/85 to-[#081020]/90 px-3.5 py-3 hover:border-cyan-300/35 hover:bg-[#0D1A34]/95"
    >
      {/* Ranked HUD Badge (01, 02, 03...) */}
      <div
        className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-lg border bg-slate-950/85 font-mono text-xs font-black tracking-tight tabular-nums"
        style={{
          borderColor: `${rankBorderColor}70`,
          color: rankBorderColor,
          boxShadow: `inset 0 0 12px ${rankBorderColor}20`,
        }}
      >
        {formatRankNumber(rankIndex)}
      </div>

      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex items-start justify-between gap-2.5">
          <div className="min-w-0 flex-1 space-y-1">
            <h4 className="text-sm font-bold text-white leading-snug break-words">
              {task.title}
            </h4>
            <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-slate-400">
              {task.category && (
                <span className="rounded bg-white/6 px-1.5 py-0.5 text-slate-300">
                  {task.category}
                </span>
              )}
              {isImportant && (
                <span className="rounded border border-amber-400/35 bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-200">
                  Important
                </span>
              )}
              {subtaskTotal > 0 && (
                <span className="inline-flex items-center gap-1 text-slate-300">
                  <ListChecks className="h-3 w-3 text-cyan-300" aria-hidden="true" />
                  {subtaskDone}/{subtaskTotal} subtasks
                </span>
              )}
            </div>
          </div>

          {/* Right Priority + Deadline Column */}
          <div className="shrink-0 flex flex-col items-end gap-1">
            <span
              className={`rounded border px-2 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider ${priorityMeta.cls}`}
            >
              {priorityMeta.label}
            </span>
            {isOverdue ? (
              <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-rose-300">
                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                Overdue
              </span>
            ) : isDueToday ? (
              <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-cyan-200">
                <Clock className="h-3 w-3" aria-hidden="true" />
                Today
              </span>
            ) : isTomorrow ? (
              <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-indigo-200">
                <Clock className="h-3 w-3" aria-hidden="true" />
                Tomorrow
              </span>
            ) : task.dueDate ? (
              <span className="inline-flex items-center gap-1 font-mono text-[10px] text-slate-400">
                <Calendar className="h-3 w-3" aria-hidden="true" />
                {task.dueDate.slice(0, 10)}
              </span>
            ) : null}
          </div>
        </div>

        {/* Real Subtask Progress Bar — rendered ONLY when real subtasks exist */}
        {subtaskPct !== null && (
          <div className="flex items-center gap-2.5 pt-0.5">
            <HunterProgressBar
              percent={subtaskPct}
              done={subtaskPct === 100}
              accentHex={accentHex}
              noAnim={noAnim}
              delay={skipInitialStagger ? 0.05 : 0.22 + rowDelay}
            />
            <span className="shrink-0 font-mono text-[10px] font-semibold text-slate-300 tabular-nums">
              {subtaskPct}%
            </span>
          </div>
        )}
      </div>
    </motion.div>
  );
}

/**
 * FocusFlow Hunter System — Ultra-Premium Animated Daily Mission Briefing modal
 * rendered inside SystemQuestPopup's AnimatePresence coordinator.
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
  onToggleMute,
  onToggleVoiceEnabled,
  onReplayBriefing,
  onReadAllTasks,
  onStopVoice,
  onEnableVoice,
  onTestVoice,
  onAcceptAllDaily,
  onAcceptSingleQuest,
  onStartFocus,
  onViewAllTasks,
  onOpenQuestCenter,
  onDismiss,
}) => {
  const [showMoreTasks, setShowMoreTasks] = useState(false);
  const [missionFilter, setMissionFilter] = useState<MissionFilter>('all');
  const [missionCategory, setMissionCategory] = useState<string>('all');
  const [recentlyCompletedIds, setRecentlyCompletedIds] = useState<Set<string>>(() => new Set());
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const parallaxRafRef = useRef<number | null>(null);
  const parallaxPendingRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const prevMissionDoneRef = useRef<Map<string, boolean> | null>(null);
  const completionTimersRef = useRef<Set<number>>(new Set());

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
  const isTouchDevice = useIsTouchDevice();

  // Escape dismissal, Tab/Shift+Tab focus trap, inert background, and focus restoration
  useEffect(() => {
    const previouslyFocused =
      typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const dialogEl = dialogRef.current;
    dialogEl?.focus();

    // Mark background siblings along the ancestor chain as inert while the modal is open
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
        (el) => !el.hasAttribute('disabled') && el.getAttribute('aria-hidden') !== 'true' && el.offsetParent !== null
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
      previouslyFocused?.focus?.();
    };
  }, [onDismiss]);

  const tomorrowStr = useMemo(() => getTomorrowDateKey(todayStr), [todayStr]);
  const heroDateLabel = useMemo(() => formatHeroDate(todayStr), [todayStr]);
  const allExtraTasks = tasksSummary.remainingTasks;

  const allMissionRows = useMemo(
    () =>
      [
        ...quests.activeDaily,
        ...quests.availableDaily,
        ...quests.completedDaily,
        ...quests.weeklyQuests,
      ].map(mapSystemQuestToMissionRow),
    [quests]
  );

  // Track genuine incomplete -> completed mission transitions without delaying completion
  // or replaying animations on unrelated rerenders.
  useEffect(() => {
    const nextMap = new Map<string, boolean>();
    for (const row of allMissionRows) {
      const done =
        row.status === 'completed' || row.status === 'claimed' || row.progress >= row.target;
      nextMap.set(row.id, done);
    }

    if (prevMissionDoneRef.current === null) {
      prevMissionDoneRef.current = nextMap;
      return;
    }

    const newlyCompleted = detectNewlyCompletedMissionIds(prevMissionDoneRef.current, allMissionRows);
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
  }, [allMissionRows]);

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
    scheduleParallaxCssVars(computeParallaxOffset(normX, normY, { isTouchDevice, noAnim, maxPx: 7 }));
  };

  const handlePointerLeave = () => {
    scheduleParallaxCssVars({ x: 0, y: 0 });
  };

  const filterCounts = useMemo(
    () => ({
      all: allMissionRows.length,
      active: allMissionRows.filter((r) => r.status === 'active').length,
      new: allMissionRows.filter((r) => r.status === 'new').length,
      completed: allMissionRows.filter((r) => r.status === 'completed' || r.status === 'claimed').length,
    }),
    [allMissionRows]
  );

  const filteredMissionRows = useMemo(
    () => filterAndSortMissions(allMissionRows, missionFilter, missionCategory),
    [allMissionRows, missionFilter, missionCategory]
  );

  const eligibleDailyCount = quests.availableDaily.length;
  const speaking = audioState.isSpeaking && !muted && voiceEnabled;
  const voiceNeedsUnlock =
    (audioState.speechAutoplayBlocked ||
      audioState.speechStatus === 'blocked' ||
      (audioState.speechStatus === 'failed' &&
        audioState.lastPlaybackError === 'speech_start_timeout')) &&
    !muted &&
    voiceEnabled;

  const voiceStatusMessage = !audioState.speechSupported
    ? 'Speech synthesis is not supported in this browser.'
    : muted
      ? 'System muted — zero sound & zero voice.'
      : !voiceEnabled
        ? 'Voice narration is disabled in preferences.'
        : audioState.speechAutoplayBlocked || audioState.speechStatus === 'blocked'
          ? 'Autoplay blocked by browser. Tap Enable Voice to start.'
          : audioState.speechStatus === 'failed'
            ? `Voice playback failed (${audioState.lastPlaybackError || 'speech_error'}). Try Test Voice.`
            : audioState.speechStatus === 'queued'
              ? 'Waiting for browser voice confirmation…'
              : speaking
                ? 'Narrating today’s mission briefing…'
                : audioState.speechStatus === 'completed' || audioState.lastPlaybackSource === 'tts'
                  ? 'Voice ready — playback verified.'
                  : audioState.speechStatus === 'cancelled'
                    ? 'Voice playback stopped. Tap Replay or Test Voice.'
                    : 'Optional • Voice ready — tap Test Voice or Replay.';

  const metrics = [
    {
      label: 'ACTIVE QUESTS',
      value: quests.activeDaily.length as number | null,
      accent: accentHex,
      ringClass: 'border-cyan-400/35 bg-cyan-500/12 text-cyan-300',
      icon: CheckCircle2,
    },
    {
      label: 'AVAILABLE QUESTS',
      value: quests.availableDaily.length as number | null,
      accent: '#C084FC',
      ringClass: 'border-violet-400/35 bg-violet-500/12 text-violet-300',
      icon: Sparkles,
    },
    {
      label: 'PENDING TASKS',
      value: tasksSummary.totalUnfinished as number | null,
      accent: '#FBBF24',
      ringClass: 'border-amber-400/35 bg-amber-500/12 text-amber-300',
      icon: Clock,
    },
    {
      label: 'COMPLETED TODAY',
      value: tasksSummary.completedTodayCount,
      accent: '#34D399',
      ringClass: 'border-emerald-400/35 bg-emerald-500/12 text-emerald-300',
      icon: Trophy,
    },
  ];

  const mainTitleText =
    mode === 'hourly_checkin' ? 'Hourly Progress Check-In' : 'DAILY MISSION BRIEFING';

  return (
    /* Step 1: Smooth cinematic backdrop darken (420ms) & reverse fade exit (290ms) */
    <motion.div
      key="daily-mission-briefing-backdrop"
      initial={noAnim ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: noAnim ? 0 : HUNTER_TIMING.backdrop, ease: HUNTER_EASE_OUT }}
      className="fixed inset-0 z-[92] flex items-center justify-center bg-[#02050D]/86 p-2 sm:p-4 lg:p-6 backdrop-blur-md overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Daily Mission Briefing"
      data-testid="daily-mission-briefing-modal"
    >
      {/* Step 3: System frame materialization (scale + opacity + clip-path + border-light, 640ms)
          and reverse collapse exit (290ms) */}
      <motion.div
        ref={dialogRef}
        tabIndex={-1}
        initial={
          noAnim
            ? false
            : {
                opacity: 0,
                scale: 0.94,
                y: 18,
                clipPath: 'inset(6% 2% 6% 2% round 1.5rem)',
              }
        }
        animate={{
          opacity: 1,
          scale: 1,
          y: 0,
          clipPath: 'inset(0% 0% 0% 0% round 1.5rem)',
        }}
        exit={
          noAnim
            ? { opacity: 0 }
            : {
                opacity: 0,
                scale: 0.94,
                y: 12,
                clipPath: 'inset(4% 1% 4% 1% round 1.5rem)',
                transition: { duration: HUNTER_TIMING.exit, ease: HUNTER_EASE_OUT },
              }
        }
        transition={{
          duration: noAnim ? 0 : HUNTER_TIMING.frame,
          delay: noAnim ? 0 : 0.06,
          ease: HUNTER_EASE_OUT,
        }}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        className="relative flex w-full max-w-[1280px] max-h-[calc(100dvh-1rem)] sm:max-h-[calc(100dvh-2rem)] lg:h-[min(90dvh,860px)] flex-col overflow-y-auto lg:overflow-hidden rounded-[1.5rem] border bg-[#060C1B]/96 text-slate-100 shadow-2xl focus:outline-none will-change-transform"
        style={{
          borderColor: `${accentHex}88`,
          boxShadow: `0 0 0 1px rgba(186,230,253,0.14), 0 0 68px ${accentHex}2E, 0 24px 64px rgba(0,0,0,0.74), inset 0 1px 0 rgba(224,242,254,0.2)`,
        }}
      >
        {/* Steps 2 & 4 + Section 2 Energy & Section 6 Background Depth / Parallax */}
        <HunterBriefingHudDecor
          accentHex={accentHex}
          noAnim={noAnim}
          isTouchDevice={isTouchDevice}
        />

        {/* A. System Hero (Fixed Top Region) */}
        <header className="relative shrink-0 px-4 pt-4 pb-3 sm:px-6 sm:pt-5 sm:pb-3.5 border-b border-sky-300/15">
          {/* Top Bar: Step 5 Identity Left | Step 7 Status + Controls Right */}
          <div className="flex items-start justify-between gap-3">
            {/* Step 5: System logo & FOCUSFLOW SYSTEM label reveal */}
            <motion.div
              initial={noAnim ? false : { opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{
                duration: noAnim ? 0 : 0.36,
                delay: noAnim ? 0 : HUNTER_TIMING.logoDelay,
                ease: HUNTER_EASE_OUT,
              }}
              className="flex items-center gap-2.5 min-w-0"
            >
              <FocusFlowEmblemSvg accentHex={accentHex} className="h-8 w-8 shrink-0" />
              <div className="min-w-0">
                <div className="font-mono text-xs font-extrabold tracking-[0.22em] text-white truncate">
                  FOCUSFLOW SYSTEM
                </div>
                <div className="flex items-center gap-1.5 font-mono text-[9px] font-semibold uppercase tracking-[0.26em] text-sky-300/80">
                  <span>HUNTER INTERFACE</span>
                  {themeLabel && (
                    <span className="hidden sm:inline rounded border border-white/12 bg-white/5 px-1.5 py-0.25 text-[8px] tracking-widest text-slate-300">
                      {themeLabel}
                    </span>
                  )}
                </div>
              </div>
            </motion.div>

            {/* Step 7: Status indicator activates with soft cyan/emerald pulse + Audio + Close */}
            <motion.div
              initial={noAnim ? false : { opacity: 0, x: 10 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{
                duration: noAnim ? 0 : 0.34,
                delay: noAnim ? 0 : HUNTER_TIMING.statusDelay,
                ease: HUNTER_EASE_OUT,
              }}
              className="flex items-center gap-1.5 sm:gap-2 shrink-0"
            >
              <span className="hidden sm:inline-flex items-center gap-2 rounded-full border border-cyan-300/35 bg-cyan-500/12 px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-cyan-200">
                <span className="relative flex h-2 w-2 items-center justify-center">
                  {!noAnim && (
                    <span
                      className="ff-hunter-status-ring absolute inset-0 rounded-full"
                      style={{ backgroundColor: accentHex }}
                    />
                  )}
                  <span
                    className="relative h-1.5 w-1.5 rounded-full"
                    style={{
                      backgroundColor: '#34D399',
                      boxShadow: `0 0 8px ${accentHex}`,
                    }}
                  />
                </span>
                SYSTEM ONLINE
              </span>
              <HunterEnergyButton
                noAnim={noAnim}
                onClick={onToggleMute}
                aria-label={muted ? 'Unmute System' : 'Mute System'}
                title={muted ? 'Unmute System' : 'Mute System'}
                className="cursor-pointer grid h-9 w-9 place-items-center rounded-lg border border-sky-300/20 bg-slate-900/70 text-slate-200 transition hover:border-cyan-300/45 hover:bg-slate-800/80 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
              >
                {muted ? (
                  <VolumeX className="h-4 w-4 text-rose-300" />
                ) : (
                  <Volume2 className="h-4 w-4 text-cyan-200" />
                )}
              </HunterEnergyButton>
              <HunterEnergyButton
                noAnim={noAnim}
                onClick={onDismiss}
                aria-label="Close Daily Mission Briefing"
                className="cursor-pointer grid h-9 w-9 place-items-center rounded-lg border border-sky-300/20 bg-slate-900/70 text-slate-200 transition hover:border-rose-300/45 hover:bg-slate-800/80 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
              >
                <X className="h-4 w-4" />
              </HunterEnergyButton>
            </motion.div>
          </div>

          {/* Step 6: Main Title Reveal with Crest, Word-by-Word Reveal & Holographic Shimmer */}
          <div className="mt-2 sm:-mt-5 flex flex-col items-center text-center">
            <motion.div
              initial={noAnim ? false : { opacity: 0, scale: 0.72 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{
                duration: noAnim ? 0 : 0.42,
                delay: noAnim ? 0 : HUNTER_TIMING.logoDelay,
                ease: HUNTER_EASE_OUT,
              }}
              className="mb-1.5 flex items-center justify-center"
            >
              <AwakeningCrestSvg accentHex={accentHex} className="h-9 w-9 sm:h-10 sm:w-10" />
            </motion.div>
            <motion.div
              initial={noAnim ? false : { opacity: 0, letterSpacing: '0.42em' }}
              animate={{ opacity: 1, letterSpacing: '0.32em' }}
              transition={{
                duration: noAnim ? 0 : 0.4,
                delay: noAnim ? 0 : HUNTER_TIMING.logoDelay + 0.04,
                ease: HUNTER_EASE_OUT,
              }}
              className="font-mono text-[10px] font-bold uppercase"
              style={{ color: accentHex }}
            >
              {mode === 'hourly_checkin' ? 'SYSTEM CHECK-IN INITIALIZED' : 'DAILY DIRECTIVE • SYSTEM INITIALIZED'}
            </motion.div>
            <h2 className="relative mt-0.5 overflow-hidden px-2">
              <HunterWordReveal
                text={mainTitleText}
                noAnim={noAnim}
                delay={HUNTER_TIMING.titleDelay}
                className="bg-gradient-to-b from-white via-sky-100 to-sky-300/90 bg-clip-text text-xl sm:text-3xl font-black italic tracking-[0.11em] text-transparent uppercase"
              />
              {!noAnim && (
                <span
                  aria-hidden="true"
                  className="ff-hunter-shimmer pointer-events-none absolute inset-y-0 w-1/4 bg-gradient-to-r from-transparent via-cyan-200/35 to-transparent"
                />
              )}
            </h2>
            <motion.p
              initial={noAnim ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                duration: noAnim ? 0 : 0.34,
                delay: noAnim ? 0 : HUNTER_TIMING.statusDelay,
                ease: HUNTER_EASE_OUT,
              }}
              className="mt-1 flex flex-wrap items-center justify-center gap-2 font-mono text-[10px] sm:text-[11px] tracking-[0.16em] text-slate-300/85 uppercase"
            >
              <span className="inline-flex items-center gap-1">
                <Calendar className="h-3 w-3 text-cyan-300" aria-hidden="true" />
                {heroDateLabel}
              </span>
              <span className="text-cyan-400/60">•</span>
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3 w-3 text-cyan-300" aria-hidden="true" />
                {timezone}
              </span>
            </motion.p>
          </div>
        </header>

        {/* Step 8: Stat Cards Reveal Sequentially (90ms stagger, count-up + completion glow + hover lift) */}
        <section
          aria-label="Daily Mission Overview"
          className="relative shrink-0 grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3 px-4 pt-3.5 sm:px-6"
        >
          {metrics.map((stat, idx) => {
            const Icon = stat.icon;
            const cardDelay = HUNTER_TIMING.statStartDelay + idx * HUNTER_TIMING.statStagger;
            return (
              <motion.div
                key={stat.label}
                initial={noAnim ? false : { opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                whileHover={
                  noAnim
                    ? undefined
                    : {
                        y: -2.5,
                        transition: { duration: HUNTER_TIMING.hover, ease: HUNTER_EASE_OUT },
                      }
                }
                transition={{
                  duration: noAnim ? 0 : 0.38,
                  delay: noAnim ? 0 : cardDelay,
                  ease: HUNTER_EASE_OUT,
                }}
                className="group relative overflow-hidden rounded-xl border border-sky-300/18 bg-gradient-to-b from-[#0C1730]/92 to-[#070E20]/95 px-3.5 py-2.5 shadow-inner transition-colors duration-200 hover:border-cyan-300/45"
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-3 top-0 h-px opacity-80"
                  style={{
                    background: `linear-gradient(90deg, transparent, ${stat.accent}, transparent)`,
                  }}
                />
                {!noAnim && (
                  <span
                    aria-hidden="true"
                    className="ff-hunter-shimmer pointer-events-none absolute inset-y-0 w-1/3 opacity-40"
                    style={{
                      animationDelay: `${1.8 + idx * 0.7}s`,
                      background: `linear-gradient(90deg, transparent, ${stat.accent}22, transparent)`,
                    }}
                  />
                )}
                <div className="relative flex items-center gap-3">
                  <div
                    className={`grid h-9 w-9 shrink-0 place-items-center rounded-full border ${stat.ringClass}`}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <div
                      className="text-2xl sm:text-[1.65rem] font-black leading-none tracking-tight"
                      style={{ color: stat.accent }}
                    >
                      <HunterCountUpNumber
                        value={stat.value}
                        noAnim={noAnim}
                        accentHex={stat.accent}
                        delay={cardDelay + 0.06}
                      />
                    </div>
                    <div className="mt-1 font-mono text-[9px] sm:text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-300/80 truncate">
                      {stat.label}
                    </div>
                  </div>
                </div>
              </motion.div>
            );
          })}
        </section>

        {/* Step 9: Balanced Two-Column Mission & Quest Panels (Staggered Reveal + Bounded Scroll) */}
        <div className="relative grid grid-cols-1 lg:grid-cols-2 gap-3.5 sm:gap-4 px-4 py-3.5 sm:px-6 lg:min-h-0 lg:flex-1">
          {/* C. Priority Mission Board (Left Column) */}
          <motion.section
            initial={noAnim ? false : { opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{
              duration: noAnim ? 0 : HUNTER_TIMING.panelDuration,
              delay: noAnim ? 0 : HUNTER_TIMING.panelDelay,
              ease: HUNTER_EASE_OUT,
            }}
            aria-label="Priority Task Board"
            className="flex flex-col rounded-2xl border border-sky-300/18 bg-[#070F22]/90 shadow-inner lg:min-h-0 lg:h-full overflow-hidden"
          >
            {/* Fixed Panel Header */}
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-sky-300/12 bg-[#0A152C]/85 px-4 py-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-mono text-xs font-black text-amber-400" aria-hidden="true">
                  »
                </span>
                <h3 className="font-mono text-xs font-extrabold uppercase tracking-[0.18em] text-amber-200 truncate">
                  PRIORITY MISSIONS
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                <span className="rounded-md border border-sky-300/20 bg-sky-400/10 px-2 py-0.5 font-semibold text-sky-200 tabular-nums">
                  {tasksSummary.totalUnfinished}{' '}
                  {tasksSummary.totalUnfinished === 1 ? 'Mission' : 'Missions'}
                </span>
                {tasksSummary.overdueCount > 0 && (
                  <span className="rounded-md border border-rose-400/35 bg-rose-500/15 px-2 py-0.5 font-semibold text-rose-200 tabular-nums">
                    {tasksSummary.overdueCount} overdue
                  </span>
                )}
                {tasksSummary.dueTodayCount > 0 && (
                  <span className="rounded-md border border-cyan-400/35 bg-cyan-500/15 px-2 py-0.5 font-semibold text-cyan-200 tabular-nums">
                    {tasksSummary.dueTodayCount} today
                  </span>
                )}
                {tasksSourceLabel === 'cached' && (
                  <span className="rounded-md border border-amber-400/35 bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-200">
                    Cached
                  </span>
                )}
              </div>
            </div>

            {/* Bounded Scrollable Body on Desktop */}
            <div className="p-3 sm:p-3.5 space-y-2.5 lg:flex-1 lg:min-h-0 lg:overflow-y-auto scrollbar-thin">
              {tasksLoading ? (
                <div className="space-y-2.5 animate-pulse">
                  {[1, 2, 3].map((i) => (
                    <div
                      key={i}
                      className="h-16 rounded-xl border border-sky-300/12 bg-slate-900/60"
                    />
                  ))}
                </div>
              ) : tasksError ? (
                <div
                  role="alert"
                  className="rounded-xl border border-amber-400/35 bg-amber-500/10 p-4 text-xs text-amber-100"
                >
                  {tasksError}
                </div>
              ) : tasksSummary.totalUnfinished === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-emerald-400/30 bg-emerald-500/5 px-5 py-8 text-center space-y-1.5">
                  <CheckCircle2 className="h-7 w-7 text-emerald-400" aria-hidden="true" />
                  <p className="text-sm font-bold text-white">All Caught Up</p>
                  <p className="text-xs text-slate-400">
                    No unfinished tasks are pending in your Tasks module.
                  </p>
                </div>
              ) : (
                <>
                  <div className="space-y-2">
                    {tasksSummary.priorityTasks.map((item, idx) =>
                      renderTaskRow(item, idx, accentHex, noAnim, tomorrowStr)
                    )}
                  </div>

                  {allExtraTasks.length > 0 && (
                    <div className="space-y-2">
                      <HunterEnergyButton
                        noAnim={noAnim}
                        onClick={() => setShowMoreTasks((v) => !v)}
                        className="cursor-pointer inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-sky-300/18 bg-slate-900/70 px-3 py-2 text-xs font-semibold text-sky-100 transition hover:border-cyan-300/40 hover:bg-slate-800/80 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
                      >
                        {showMoreTasks ? (
                          <>
                            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                            Hide Additional Tasks
                          </>
                        ) : (
                          <>
                            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                            Show {allExtraTasks.length} More Active Tasks
                          </>
                        )}
                      </HunterEnergyButton>
                      <AnimatePresence initial={false}>
                        {showMoreTasks && (
                          <motion.div
                            key="extra-tasks-collapse"
                            initial={noAnim ? false : { opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: 'auto' }}
                            exit={noAnim ? { opacity: 0 } : { opacity: 0, height: 0 }}
                            transition={{ duration: noAnim ? 0 : 0.28, ease: HUNTER_EASE_OUT }}
                            className="overflow-hidden"
                          >
                            <div className="space-y-2 pt-0.5">
                              {allExtraTasks.map((item, idx) =>
                                renderTaskRow(
                                  item,
                                  idx + tasksSummary.priorityTasks.length,
                                  accentHex,
                                  noAnim,
                                  tomorrowStr,
                                  true
                                )
                              )}
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  )}

                  {/* Always-visible Tomorrow & Future tasks section */}
                  {tasksSummary.upcomingTasks.length > 0 && (
                    <div
                      className="pt-2.5 space-y-2 border-t border-sky-300/12"
                      data-testid="briefing-upcoming-tasks"
                    >
                      <h4 className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-indigo-300">
                        Upcoming — Tomorrow &amp; Future ({tasksSummary.upcomingTasks.length})
                      </h4>
                      <div className="space-y-2">
                        {tasksSummary.upcomingTasks.map((item, idx) =>
                          renderTaskRow(item, idx, accentHex, noAnim, tomorrowStr, true)
                        )}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </motion.section>

          {/* D. Daily & Weekly Quest Board (Right Column) */}
          <motion.section
            initial={noAnim ? false : { opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{
              duration: noAnim ? 0 : HUNTER_TIMING.panelDuration,
              delay: noAnim ? 0 : HUNTER_TIMING.panelDelay + HUNTER_TIMING.panelStagger,
              ease: HUNTER_EASE_OUT,
            }}
            aria-label="Mission Quest Board"
            className="flex flex-col rounded-2xl border border-sky-300/18 bg-[#070F22]/90 shadow-inner lg:min-h-0 lg:h-full overflow-hidden"
          >
            {/* Fixed Panel Header + Animated Active Tab Indicator */}
            <div className="shrink-0 space-y-2 border-b border-sky-300/12 bg-[#0A152C]/85 px-4 py-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="font-mono text-xs font-black"
                    style={{ color: accentHex }}
                    aria-hidden="true"
                  >
                    »
                  </span>
                  <h3 className="font-mono text-xs font-extrabold uppercase tracking-[0.18em] text-cyan-200 truncate">
                    DAILY &amp; WEEKLY QUESTS
                  </h3>
                </div>
                {eligibleDailyCount > 0 && (
                  <HunterEnergyButton
                    noAnim={noAnim}
                    onClick={onAcceptAllDaily}
                    className="cursor-pointer rounded-md px-2.5 py-1 font-mono text-[10px] font-extrabold uppercase tracking-wider text-slate-950 transition hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
                    style={{ backgroundColor: accentHex }}
                  >
                    Accept All Daily ({eligibleDailyCount})
                  </HunterEnergyButton>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  role="tablist"
                  aria-label="Filter missions by status"
                  className="inline-flex rounded-lg border border-sky-300/15 bg-slate-950/70 p-0.5 text-[10px] font-mono"
                >
                  {(['all', 'active', 'new', 'completed'] as MissionFilter[]).map((f) => {
                    const selected = missionFilter === f;
                    return (
                      <button
                        key={f}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        onClick={() => setMissionFilter(f)}
                        className={`relative cursor-pointer rounded-md px-2 py-1 uppercase transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 ${
                          selected ? 'font-bold text-cyan-100' : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {selected && (
                          <motion.span
                            layoutId={noAnim ? undefined : 'hunter-quest-filter-pill'}
                            transition={noAnim ? { duration: 0 } : HUNTER_SPRING}
                            className="absolute inset-0 rounded-md bg-cyan-400/20 ring-1 ring-cyan-300/45"
                            aria-hidden="true"
                          />
                        )}
                        <span className="relative z-10">
                          {f} ({filterCounts[f]})
                        </span>
                      </button>
                    );
                  })}
                </div>

                <select
                  id="briefing-mission-category"
                  name="briefingMissionCategory"
                  value={missionCategory}
                  onChange={(e) => setMissionCategory(e.target.value)}
                  aria-label="Filter missions by category"
                  className="cursor-pointer rounded-lg border border-sky-300/18 bg-slate-950/75 px-2.5 py-1 font-mono text-[10px] text-slate-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
                >
                  <option value="all" className="bg-slate-950 text-white">All Categories</option>
                  <option value="tasks" className="bg-slate-950 text-white">Tasks</option>
                  <option value="study" className="bg-slate-950 text-white">Study</option>
                  <option value="focus" className="bg-slate-950 text-white">Focus</option>
                  <option value="habits" className="bg-slate-950 text-white">Habits</option>
                  <option value="finance" className="bg-slate-950 text-white">Finance</option>
                  <option value="health" className="bg-slate-950 text-white">Health / Fitness</option>
                  <option value="general" className="bg-slate-950 text-white">General</option>
                </select>
              </div>
            </div>

            {/* Bounded Scrollable Quest List on Desktop */}
            <div className="p-3 sm:p-3.5 lg:flex-1 lg:min-h-0 lg:overflow-y-auto scrollbar-thin">
              {filteredMissionRows.length === 0 ? (
                <div className="rounded-xl border border-dashed border-sky-300/18 bg-slate-950/40 px-4 py-8 text-center text-xs text-slate-400">
                  No missions match the selected filter.
                </div>
              ) : (
                <ul aria-label="Mission Board List" className="space-y-2">
                  {filteredMissionRows.map((row, idx) =>
                    renderMissionListRow(
                      row,
                      idx,
                      accentHex,
                      noAnim,
                      onAcceptSingleQuest,
                      recentlyCompletedIds.has(row.id)
                    )
                  )}
                </ul>
              )}
            </div>

            {/* Integrity Footer Note */}
            <div className="shrink-0 border-t border-sky-300/10 bg-[#050B18]/75 px-4 py-2">
              <p className="flex items-center gap-1.5 text-[10px] text-slate-400">
                <Shield className="h-3 w-3 text-emerald-400 shrink-0" aria-hidden="true" />
                Accepting activates quests only. XP &amp; Coins are awarded strictly from verified events.
              </p>
            </div>
          </motion.section>
        </div>

        {/* E. Compact System Voice Console (Secondary Region) */}
        <motion.section
          initial={noAnim ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{
            duration: noAnim ? 0 : 0.34,
            delay: noAnim ? 0 : HUNTER_TIMING.voiceDelay,
            ease: HUNTER_EASE_OUT,
          }}
          aria-label="System Voice Console"
          className="relative shrink-0 mx-4 sm:mx-6 rounded-xl border border-sky-300/16 bg-[#081227]/90 px-3.5 py-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            {/* Left: Voice Console Identity + Truthful Live Status */}
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-sky-300/20 bg-slate-950/75 text-cyan-300">
                <Headphones className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-slate-200">
                  <span>SYSTEM VOICE CONSOLE</span>
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      speaking
                        ? 'bg-cyan-400 shadow-[0_0_8px_#22D3EE]'
                        : muted || !voiceEnabled
                          ? 'bg-slate-500'
                          : audioState.speechStatus === 'failed' || audioState.speechAutoplayBlocked
                            ? 'bg-amber-400'
                            : 'bg-emerald-400'
                    }`}
                  />
                </div>
                <p
                  role="status"
                  aria-live="polite"
                  className="text-[11px] text-slate-400 truncate"
                >
                  {voiceStatusMessage}
                </p>
              </div>
            </div>

            {/* Center: Restrained 16-Bar Holographic Waveform */}
            <div aria-hidden="true" className="hidden xl:flex h-7 items-center gap-[3px] px-2">
              {WAVEFORM_BAR_HEIGHTS.map((h, idx) => (
                <motion.span
                  key={idx}
                  className="w-[2.5px] rounded-full"
                  style={{
                    backgroundColor: speaking ? accentHex : 'rgba(125,211,252,0.38)',
                  }}
                  animate={
                    speaking && !noAnim
                      ? { height: ['4px', `${h}px`, '5px'] }
                      : { height: `${Math.max(4, Math.round(h * 0.45))}px` }
                  }
                  transition={{
                    duration: 0.48 + (idx % 4) * 0.1,
                    repeat: speaking && !noAnim ? Infinity : 0,
                    ease: 'easeInOut',
                  }}
                />
              ))}
            </div>

            {/* Right: Secondary Voice Controls */}
            <div className="flex flex-wrap items-center gap-1.5">
              {voiceNeedsUnlock && (
                <HunterEnergyButton
                  noAnim={noAnim}
                  onClick={onEnableVoice}
                  className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-amber-300/55 bg-amber-400/20 px-2.5 py-1.5 font-mono text-[10px] font-bold uppercase text-amber-100 transition hover:bg-amber-400/30 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
                >
                  <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Enable System Voice &amp; Start Briefing
                </HunterEnergyButton>
              )}
              {onTestVoice && (
                <HunterEnergyButton
                  noAnim={noAnim}
                  disabled={muted || !voiceEnabled || !audioState.speechSupported}
                  onClick={onTestVoice}
                  className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-sky-300/18 bg-slate-950/65 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:border-cyan-300/40 hover:bg-slate-800/80 disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
                >
                  <Play className="h-3 w-3 text-cyan-300" aria-hidden="true" />
                  Test Voice
                </HunterEnergyButton>
              )}
              <HunterEnergyButton
                noAnim={noAnim}
                disabled={muted || !voiceEnabled || !audioState.speechSupported}
                onClick={onReplayBriefing}
                className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-sky-300/18 bg-slate-950/65 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:border-cyan-300/40 hover:bg-slate-800/80 disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
              >
                <RotateCcw className="h-3 w-3 text-sky-300" aria-hidden="true" />
                Replay
              </HunterEnergyButton>
              <HunterEnergyButton
                noAnim={noAnim}
                disabled={
                  muted ||
                  !voiceEnabled ||
                  !audioState.speechSupported ||
                  tasksSummary.totalUnfinished === 0
                }
                onClick={onReadAllTasks}
                className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-sky-300/18 bg-slate-950/65 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:border-cyan-300/40 hover:bg-slate-800/80 disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
              >
                <Volume2 className="h-3 w-3 text-sky-300" aria-hidden="true" />
                Read All Tasks
              </HunterEnergyButton>
              <HunterEnergyButton
                noAnim={noAnim}
                onClick={onStopVoice}
                className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-sky-300/18 bg-slate-950/65 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:border-cyan-300/40 hover:bg-slate-800/80 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
              >
                <Square className="h-3 w-3" aria-hidden="true" />
                Stop
              </HunterEnergyButton>
              <HunterEnergyButton
                noAnim={noAnim}
                onClick={onToggleVoiceEnabled}
                className="cursor-pointer rounded-lg border border-sky-300/18 bg-slate-950/65 px-2.5 py-1.5 text-[11px] font-semibold text-slate-300 transition hover:border-cyan-300/40 hover:bg-slate-800/80 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
              >
                Voice: {voiceEnabled ? 'ON' : 'OFF'}
              </HunterEnergyButton>
              <HunterEnergyButton
                noAnim={noAnim}
                onClick={onToggleMute}
                className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-sky-300/18 bg-slate-950/65 px-2.5 py-1.5 text-[11px] font-semibold text-slate-300 transition hover:border-cyan-300/40 hover:bg-slate-800/80 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
              >
                {muted ? (
                  <>
                    <VolumeX className="h-3 w-3 text-rose-300" aria-hidden="true" />
                    Unmute
                  </>
                ) : (
                  <>
                    <VolumeX className="h-3 w-3" aria-hidden="true" />
                    Mute
                  </>
                )}
              </HunterEnergyButton>
            </div>
          </div>
        </motion.section>

        {/* Step 10: Footer Actions Appear Last (Dominant START FOCUS + Secondary Controls) */}
        <motion.footer
          initial={noAnim ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{
            duration: noAnim ? 0 : 0.34,
            delay: noAnim ? 0 : HUNTER_TIMING.footerDelay,
            ease: HUNTER_EASE_OUT,
          }}
          className="relative shrink-0 mt-3 flex flex-wrap items-center justify-between gap-2.5 border-t border-sky-300/15 bg-[#050A17]/90 px-4 py-3 sm:px-6 pb-[max(0.875rem,env(safe-area-inset-bottom))]"
        >
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            <HunterEnergyButton
              noAnim={noAnim}
              rippleColor="rgba(255,255,255,0.6)"
              onClick={onStartFocus}
              className="cursor-pointer inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl px-5 py-2.5 font-mono text-xs font-black uppercase tracking-[0.16em] text-slate-950 transition hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
              style={{
                background: `linear-gradient(90deg, ${accentHex} 0%, #7DD3FC 52%, ${accentHex} 100%)`,
                boxShadow: `0 0 28px ${accentHex}55, inset 0 1px 0 rgba(255,255,255,0.65)`,
              }}
            >
              <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              START FOCUS
            </HunterEnergyButton>
            <HunterEnergyButton
              noAnim={noAnim}
              onClick={onViewAllTasks}
              className="cursor-pointer inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-sky-300/22 bg-slate-900/75 px-4 py-2 font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-slate-100 transition hover:border-cyan-300/45 hover:bg-slate-800/85 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
            >
              <ListChecks className="h-3.5 w-3.5 text-cyan-300" aria-hidden="true" />
              VIEW ALL TASKS
            </HunterEnergyButton>
            <HunterEnergyButton
              noAnim={noAnim}
              onClick={onOpenQuestCenter}
              className="cursor-pointer inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-sky-300/22 bg-slate-900/75 px-4 py-2 font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-slate-100 transition hover:border-cyan-300/45 hover:bg-slate-800/85 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
            >
              <Compass className="h-3.5 w-3.5 text-sky-300" aria-hidden="true" />
              OPEN QUEST CENTER
            </HunterEnergyButton>
          </div>

          <HunterEnergyButton
            noAnim={noAnim}
            onClick={onDismiss}
            className="cursor-pointer inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-white/18 bg-white/[0.04] px-4 py-2 font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-slate-200 transition hover:border-white/35 hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            DISMISS
          </HunterEnergyButton>
        </motion.footer>
      </motion.div>
    </motion.div>
  );
};
