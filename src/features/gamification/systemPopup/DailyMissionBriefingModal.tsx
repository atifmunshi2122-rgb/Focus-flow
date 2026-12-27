import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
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

function formatMetricValue(val: number | null): string {
  if (val === null) return '—';
  return val >= 0 && val < 10 ? `0${val}` : String(val);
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
  accentHex: string,
  onAccept: (id: string) => void
) {
  const pct = getMissionProgressPercent(row);
  const done = row.status === 'completed' || row.status === 'claimed' || row.progress >= row.target;

  return (
    <li
      key={row.id}
      className="group flex items-start gap-3 rounded-xl border border-sky-300/12 bg-gradient-to-r from-[#0B152B]/90 via-[#0A1326]/85 to-[#081020]/90 px-3.5 py-3 transition-colors hover:border-cyan-300/30 hover:bg-[#0D1A34]/95"
    >
      {/* Category HUD Medallion */}
      <div
        className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-sky-300/20 bg-slate-950/75 shadow-inner"
        style={{
          boxShadow: `inset 0 0 12px ${accentHex}18`,
        }}
      >
        <QuestCategoryIcon category={row.category} accentHex={accentHex} />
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
                className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider ${
                  done
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/25'
                    : row.status === 'active'
                      ? 'bg-cyan-500/15 text-cyan-200 border border-cyan-400/25'
                      : 'bg-white/8 text-slate-300 border border-white/10'
                }`}
              >
                {row.status === 'new' ? 'available' : row.status}
              </span>
              {row.deadlineAt && (
                <span className="font-mono text-[9px] text-slate-400">{row.deadlineAt}</span>
              )}
            </div>
            <h4 className="text-sm font-bold text-white leading-snug break-words">{row.title}</h4>
            {row.objectiveLabel && (
              <p className="text-[11px] text-slate-400 leading-snug line-clamp-1">
                {row.objectiveLabel}
              </p>
            )}
          </div>

          <div className="shrink-0 flex flex-col items-end gap-1.5">
            <div className="flex items-center gap-1.5">
              {row.xpReward !== undefined && (
                <span className="inline-flex items-center gap-1 rounded-md border border-amber-400/30 bg-amber-500/12 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-300 tabular-nums">
                  <Sparkles className="h-2.5 w-2.5 text-amber-300" aria-hidden="true" />+{row.xpReward} XP
                </span>
              )}
              {row.coinReward !== undefined && (
                <span className="rounded-md border border-yellow-400/30 bg-yellow-500/12 px-1.5 py-0.5 font-mono text-[10px] font-bold text-yellow-200 tabular-nums">
                  +{row.coinReward}c
                </span>
              )}
            </div>

            {row.status === 'new' && (
              <button
                type="button"
                onClick={() => onAccept(row.id)}
                className="cursor-pointer rounded-md border border-cyan-300/50 bg-cyan-400/15 px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-wider text-cyan-100 transition hover:bg-cyan-400 hover:text-slate-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
              >
                Accept
              </button>
            )}
          </div>
        </div>

        {/* Quest Progress Bar */}
        <div className="flex items-center gap-2.5">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-800/90 ring-1 ring-white/5">
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: `${pct}%`,
                background: done
                  ? 'linear-gradient(90deg, #10B981, #34D399)'
                  : `linear-gradient(90deg, #38BDF8, ${accentHex})`,
              }}
            />
          </div>
          <span className="shrink-0 font-mono text-[10px] font-semibold text-slate-300 tabular-nums">
            {row.progress}/{row.target}
          </span>
        </div>
      </div>
    </li>
  );
}

function renderTaskRow(
  item: ClassifiedBriefingTask,
  rankIndex: number,
  accentHex: string,
  tomorrowStr?: string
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

  return (
    <div
      key={task.id}
      className="group flex items-start gap-3 rounded-xl border border-sky-300/12 bg-gradient-to-r from-[#0B152B]/90 via-[#0A1326]/85 to-[#081020]/90 px-3.5 py-3 transition-colors hover:border-cyan-300/30 hover:bg-[#0D1A34]/95"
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
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-800/90 ring-1 ring-white/5">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${subtaskPct}%`,
                  background: `linear-gradient(90deg, #38BDF8, ${accentHex})`,
                }}
              />
            </div>
            <span className="shrink-0 font-mono text-[10px] font-semibold text-slate-300 tabular-nums">
              {subtaskPct}%
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * FocusFlow Hunter System — Cinematic Daily Mission Briefing modal rendered inside
 * the existing SystemQuestPopup coordinator (single modal slot, zero overlapping dialogs).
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
  const dialogRef = useRef<HTMLDivElement | null>(null);

  // Escape dismissal + focus management (move focus into dialog & restore on unmount)
  useEffect(() => {
    const previouslyFocused =
      typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    dialogRef.current?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDismiss();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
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
      value: formatMetricValue(quests.activeDaily.length),
      accent: accentHex,
      ringClass: 'border-cyan-400/35 bg-cyan-500/12 text-cyan-300',
      icon: CheckCircle2,
    },
    {
      label: 'AVAILABLE QUESTS',
      value: formatMetricValue(quests.availableDaily.length),
      accent: '#C084FC',
      ringClass: 'border-violet-400/35 bg-violet-500/12 text-violet-300',
      icon: Sparkles,
    },
    {
      label: 'PENDING TASKS',
      value: formatMetricValue(tasksSummary.totalUnfinished),
      accent: '#FBBF24',
      ringClass: 'border-amber-400/35 bg-amber-500/12 text-amber-300',
      icon: Clock,
    },
    {
      label: 'COMPLETED TODAY',
      value: formatMetricValue(tasksSummary.completedTodayCount),
      accent: '#34D399',
      ringClass: 'border-emerald-400/35 bg-emerald-500/12 text-emerald-300',
      icon: Trophy,
    },
  ];

  return (
    <motion.div
      initial={noAnim ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: noAnim ? 0 : 0.22 }}
      className="fixed inset-0 z-[92] flex items-center justify-center bg-[#02050D]/86 p-2 sm:p-4 lg:p-6 backdrop-blur-md overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Daily Mission Briefing"
      data-testid="daily-mission-briefing-modal"
    >
      <motion.div
        ref={dialogRef}
        tabIndex={-1}
        initial={noAnim ? false : { opacity: 0, scale: 0.96, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={noAnim ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: -10 }}
        transition={{ duration: noAnim ? 0 : 0.42, ease: [0.16, 1, 0.3, 1] }}
        className="relative flex w-full max-w-[1280px] max-h-[calc(100dvh-1rem)] sm:max-h-[calc(100dvh-2rem)] lg:h-[min(90dvh,860px)] flex-col overflow-y-auto lg:overflow-hidden rounded-[1.5rem] border bg-[#060C1B]/96 text-slate-100 shadow-2xl focus:outline-none"
        style={{
          borderColor: `${accentHex}88`,
          boxShadow: `0 0 0 1px rgba(186,230,253,0.12), 0 0 64px ${accentHex}2B, 0 24px 64px rgba(0,0,0,0.72), inset 0 1px 0 rgba(224,242,254,0.18)`,
        }}
      >
        <HunterBriefingHudDecor accentHex={accentHex} noAnim={noAnim} />

        {/* A. System Hero (Fixed Top Region) */}
        <header className="relative shrink-0 px-4 pt-4 pb-3 sm:px-6 sm:pt-5 sm:pb-3.5 border-b border-sky-300/15">
          {/* Top Bar: Identity Left | Crest Center | Status + Controls Right */}
          <div className="flex items-start justify-between gap-3">
            {/* Left: FocusFlow Hunter System Identity */}
            <div className="flex items-center gap-2.5 min-w-0">
              <FocusFlowEmblemSvg accentHex={accentHex} className="h-8 w-8 shrink-0" />
              <div className="min-w-0">
                <div className="font-mono text-xs font-extrabold tracking-[0.22em] text-white truncate">
                  FOCUSFLOW
                </div>
                <div className="flex items-center gap-1.5 font-mono text-[9px] font-semibold uppercase tracking-[0.26em] text-sky-300/80">
                  <span>HUNTER SYSTEM</span>
                  {themeLabel && (
                    <span className="hidden sm:inline rounded border border-white/12 bg-white/5 px-1.5 py-0.25 text-[8px] tracking-widest text-slate-300">
                      {themeLabel}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Right: System Online Telemetry + Audio + Close */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-emerald-400/35 bg-emerald-500/12 px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-300">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_#34D399]" />
                SYSTEM ONLINE
              </span>
              <button
                type="button"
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
              </button>
              <button
                type="button"
                onClick={onDismiss}
                aria-label="Close Daily Mission Briefing"
                className="cursor-pointer grid h-9 w-9 place-items-center rounded-lg border border-sky-300/20 bg-slate-900/70 text-slate-200 transition hover:border-rose-300/45 hover:bg-slate-800/80 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Centered Awakening Hero Title */}
          <motion.div
            initial={noAnim ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: noAnim ? 0 : 0.36, delay: noAnim ? 0 : 0.14 }}
            className="mt-2 sm:-mt-5 flex flex-col items-center text-center"
          >
            <div className="mb-1.5 flex items-center justify-center">
              <AwakeningCrestSvg accentHex={accentHex} className="h-9 w-9 sm:h-10 sm:w-10" />
            </div>
            <div
              className="font-mono text-[10px] font-bold uppercase tracking-[0.32em]"
              style={{ color: accentHex }}
            >
              {mode === 'hourly_checkin' ? 'SYSTEM CHECK-IN INITIALIZED' : 'SYSTEM INITIALIZED'}
            </div>
            <h2 className="mt-0.5 bg-gradient-to-b from-white via-sky-100 to-sky-300/90 bg-clip-text text-2xl sm:text-3xl font-black italic tracking-[0.12em] text-transparent uppercase">
              {mode === 'hourly_checkin' ? 'Hourly Progress Check-In' : 'DAILY DIRECTIVE'}
            </h2>
            <p className="mt-1 flex flex-wrap items-center justify-center gap-2 font-mono text-[10px] sm:text-[11px] tracking-[0.16em] text-slate-300/85 uppercase">
              <span className="inline-flex items-center gap-1">
                <Calendar className="h-3 w-3 text-cyan-300" aria-hidden="true" />
                {heroDateLabel}
              </span>
              <span className="text-cyan-400/60">•</span>
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3 w-3 text-cyan-300" aria-hidden="true" />
                {timezone}
              </span>
            </p>
          </motion.div>
        </header>

        {/* B. Four Real-Data Metrics (Fixed Strip) */}
        <motion.section
          initial={noAnim ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: noAnim ? 0 : 0.34, delay: noAnim ? 0 : 0.24 }}
          aria-label="Daily Mission Overview"
          className="relative shrink-0 grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3 px-4 pt-3.5 sm:px-6"
        >
          {metrics.map((stat) => {
            const Icon = stat.icon;
            return (
              <div
                key={stat.label}
                className="relative overflow-hidden rounded-xl border border-sky-300/18 bg-gradient-to-b from-[#0C1730]/92 to-[#070E20]/95 px-3.5 py-2.5 shadow-inner"
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-3 top-0 h-px opacity-75"
                  style={{
                    background: `linear-gradient(90deg, transparent, ${stat.accent}, transparent)`,
                  }}
                />
                <div className="flex items-center gap-3">
                  <div
                    className={`grid h-9 w-9 shrink-0 place-items-center rounded-full border ${stat.ringClass}`}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <div
                      className="text-2xl sm:text-[1.65rem] font-black leading-none tracking-tight tabular-nums"
                      style={{ color: stat.accent }}
                    >
                      {stat.value}
                    </div>
                    <div className="mt-1 font-mono text-[9px] sm:text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-300/80 truncate">
                      {stat.label}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </motion.section>

        {/* C & D. Balanced Two-Column Mission & Quest Boards (Bounded Scroll on Desktop) */}
        <motion.div
          initial={noAnim ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: noAnim ? 0 : 0.36, delay: noAnim ? 0 : 0.34 }}
          className="relative grid grid-cols-1 lg:grid-cols-2 gap-3.5 sm:gap-4 px-4 py-3.5 sm:px-6 lg:min-h-0 lg:flex-1"
        >
          {/* C. Priority Mission Board (Left Column) */}
          <section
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
            <div className="p-3 sm:p-3.5 space-y-2.5 lg:flex-1 lg:min-h-0 lg:overflow-y-auto">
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
                      renderTaskRow(item, idx, accentHex, tomorrowStr)
                    )}
                  </div>

                  {allExtraTasks.length > 0 && (
                    <div className="space-y-2">
                      <button
                        type="button"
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
                      </button>
                      {showMoreTasks && (
                        <div className="space-y-2">
                          {allExtraTasks.map((item, idx) =>
                            renderTaskRow(
                              item,
                              idx + tasksSummary.priorityTasks.length,
                              accentHex,
                              tomorrowStr
                            )
                          )}
                        </div>
                      )}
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
                          renderTaskRow(item, idx, accentHex, tomorrowStr)
                        )}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </section>

          {/* D. Daily & Weekly Quest Board (Right Column) */}
          <section
            aria-label="Mission Quest Board"
            className="flex flex-col rounded-2xl border border-sky-300/18 bg-[#070F22]/90 shadow-inner lg:min-h-0 lg:h-full overflow-hidden"
          >
            {/* Fixed Panel Header + Compact Filters */}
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
                  <button
                    type="button"
                    onClick={onAcceptAllDaily}
                    className="cursor-pointer rounded-md px-2.5 py-1 font-mono text-[10px] font-extrabold uppercase tracking-wider text-slate-950 transition hover:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
                    style={{ backgroundColor: accentHex }}
                  >
                    Accept All Daily ({eligibleDailyCount})
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  role="tablist"
                  aria-label="Filter missions by status"
                  className="inline-flex rounded-lg border border-sky-300/15 bg-slate-950/70 p-0.5 text-[10px] font-mono"
                >
                  {(['all', 'active', 'new', 'completed'] as MissionFilter[]).map((f) => (
                    <button
                      key={f}
                      type="button"
                      role="tab"
                      aria-selected={missionFilter === f}
                      onClick={() => setMissionFilter(f)}
                      className={`cursor-pointer rounded-md px-2 py-1 uppercase transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 ${
                        missionFilter === f
                          ? 'bg-cyan-400/20 font-bold text-cyan-100 ring-1 ring-cyan-300/40'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {f} ({filterCounts[f]})
                    </button>
                  ))}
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
            <div className="p-3 sm:p-3.5 lg:flex-1 lg:min-h-0 lg:overflow-y-auto">
              {filteredMissionRows.length === 0 ? (
                <div className="rounded-xl border border-dashed border-sky-300/18 bg-slate-950/40 px-4 py-8 text-center text-xs text-slate-400">
                  No missions match the selected filter.
                </div>
              ) : (
                <ul aria-label="Mission Board List" className="space-y-2">
                  {filteredMissionRows.map((row) =>
                    renderMissionListRow(row, accentHex, onAcceptSingleQuest)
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
          </section>
        </motion.div>

        {/* E. Compact System Voice Console (Secondary Region) */}
        <section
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

            {/* Center: Restrained 16-Bar Holographic Waveform (hidden on very small widths) */}
            <div
              aria-hidden="true"
              className="hidden xl:flex h-7 items-center gap-[3px] px-2"
            >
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
                <button
                  type="button"
                  onClick={onEnableVoice}
                  className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-amber-300/55 bg-amber-400/20 px-2.5 py-1.5 font-mono text-[10px] font-bold uppercase text-amber-100 transition hover:bg-amber-400/30 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
                >
                  <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Enable System Voice &amp; Start Briefing
                </button>
              )}
              {onTestVoice && (
                <button
                  type="button"
                  disabled={muted || !voiceEnabled || !audioState.speechSupported}
                  onClick={onTestVoice}
                  className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-sky-300/18 bg-slate-950/65 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:border-cyan-300/40 hover:bg-slate-800/80 disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
                >
                  <Play className="h-3 w-3 text-cyan-300" aria-hidden="true" />
                  Test Voice
                </button>
              )}
              <button
                type="button"
                disabled={muted || !voiceEnabled || !audioState.speechSupported}
                onClick={onReplayBriefing}
                className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-sky-300/18 bg-slate-950/65 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:border-cyan-300/40 hover:bg-slate-800/80 disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
              >
                <RotateCcw className="h-3 w-3 text-sky-300" aria-hidden="true" />
                Replay
              </button>
              <button
                type="button"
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
              </button>
              <button
                type="button"
                onClick={onStopVoice}
                className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-sky-300/18 bg-slate-950/65 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:border-cyan-300/40 hover:bg-slate-800/80 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
              >
                <Square className="h-3 w-3" aria-hidden="true" />
                Stop
              </button>
              <button
                type="button"
                onClick={onToggleVoiceEnabled}
                className="cursor-pointer rounded-lg border border-sky-300/18 bg-slate-950/65 px-2.5 py-1.5 text-[11px] font-semibold text-slate-300 transition hover:border-cyan-300/40 hover:bg-slate-800/80 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
              >
                Voice: {voiceEnabled ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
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
              </button>
            </div>
          </div>
        </section>

        {/* F. Dominant Action Footer (Fixed Bottom + Safe-Area Aware) */}
        <footer className="relative shrink-0 mt-3 flex flex-wrap items-center justify-between gap-2.5 border-t border-sky-300/15 bg-[#050A17]/90 px-4 py-3 sm:px-6 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            <button
              type="button"
              onClick={onStartFocus}
              className="cursor-pointer inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl px-5 py-2.5 font-mono text-xs font-black uppercase tracking-[0.16em] text-slate-950 transition hover:brightness-110 active:scale-[0.99] focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
              style={{
                background: `linear-gradient(90deg, ${accentHex} 0%, #7DD3FC 52%, ${accentHex} 100%)`,
                boxShadow: `0 0 28px ${accentHex}55, inset 0 1px 0 rgba(255,255,255,0.65)`,
              }}
            >
              <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              START FOCUS
            </button>
            <button
              type="button"
              onClick={onViewAllTasks}
              className="cursor-pointer inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-sky-300/22 bg-slate-900/75 px-4 py-2 font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-slate-100 transition hover:border-cyan-300/45 hover:bg-slate-800/85 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
            >
              <ListChecks className="h-3.5 w-3.5 text-cyan-300" aria-hidden="true" />
              VIEW ALL TASKS
            </button>
            <button
              type="button"
              onClick={onOpenQuestCenter}
              className="cursor-pointer inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-sky-300/22 bg-slate-900/75 px-4 py-2 font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-slate-100 transition hover:border-cyan-300/45 hover:bg-slate-800/85 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
            >
              <Compass className="h-3.5 w-3.5 text-sky-300" aria-hidden="true" />
              OPEN QUEST CENTER
            </button>
          </div>

          <button
            type="button"
            onClick={onDismiss}
            className="cursor-pointer inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-white/18 bg-white/[0.04] px-4 py-2 font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-slate-200 transition hover:border-white/35 hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            DISMISS
          </button>
        </footer>
      </motion.div>
    </motion.div>
  );
};
