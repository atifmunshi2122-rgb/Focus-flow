import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ListChecks,
  Play,
  RotateCcw,
  Shield,
  Sparkles,
  Square,
  Target,
  Volume2,
  VolumeX,
  X,
  Zap,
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
  type MissionFilter,
  type MissionRow,
} from './missionListModel.ts';
import type { SystemAudioEngineState } from './systemAudioEngine.ts';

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
      className="flex flex-col gap-1.5 px-3 py-2.5 border-b border-white/8 last:border-b-0 hover:bg-white/[0.03] transition-colors"
    >
      <div className="flex items-center justify-between gap-2 min-w-0">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className="rounded px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider"
              style={{
                backgroundColor:
                  row.cadence === 'weekly'
                    ? 'rgba(168,85,247,0.18)'
                    : `${accentHex}22`,
                color: row.cadence === 'weekly' ? '#E9D5FF' : '#E0F2FE',
              }}
            >
              {row.cadence}
            </span>
            <span className="rounded border border-white/10 bg-white/5 px-1.5 py-0.5 font-mono text-[9px] uppercase text-slate-300">
              {row.category}
            </span>
            <span
              className={`rounded-full px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase ${
                done
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : row.status === 'active'
                    ? 'bg-sky-500/20 text-sky-200'
                    : 'bg-white/10 text-slate-300'
              }`}
            >
              {row.status === 'new' ? 'new' : row.status}
            </span>
            {row.deadlineAt && (
              <span className="font-mono text-[9px] text-slate-400">
                {row.deadlineAt}
              </span>
            )}
          </div>
          <h4 className="text-xs sm:text-sm font-bold text-white truncate">{row.title}</h4>
        </div>

        <div className="shrink-0 flex items-center gap-2">
          {row.xpReward !== undefined && (
            <span className="font-mono text-[10px] font-bold text-amber-300 tabular-nums">
              +{row.xpReward} XP
            </span>
          )}
          {row.coinReward !== undefined && (
            <span className="font-mono text-[10px] font-bold text-yellow-200 tabular-nums">
              +{row.coinReward}c
            </span>
          )}
          {row.status === 'new' && (
            <button
              type="button"
              onClick={() => onAccept(row.id)}
              className="cursor-pointer rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold text-slate-950 transition hover:opacity-90"
              style={{ backgroundColor: accentHex, borderColor: accentHex }}
            >
              Accept
            </button>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
          <div
            className="h-full rounded-full transition-all duration-300"
            style={{
              width: `${pct}%`,
              backgroundColor: done ? '#34D399' : accentHex,
            }}
          />
        </div>
        <span className="shrink-0 font-mono text-[10px] text-slate-300 tabular-nums">
          {row.progress}/{row.target} ({pct}%)
        </span>
      </div>
    </li>
  );
}

function getTomorrowDateKey(todayStr: string): string {
  const [y, m, d] = todayStr.split('-').map(Number);
  if (!y || !m || !d) return '';
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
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
  const prioClass =
    task.priority === 'high'
      ? 'border-rose-400/40 bg-rose-500/15 text-rose-200'
      : task.priority === 'medium'
        ? 'border-amber-400/35 bg-amber-500/12 text-amber-200'
        : 'border-white/15 bg-white/5 text-slate-300';

  return (
    <div
      key={task.id}
      className="flex items-start gap-2.5 rounded-xl border border-white/10 bg-slate-900/60 px-3 py-2.5 text-xs backdrop-blur-md"
    >
      <span
        className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-md font-mono text-[10px] font-black text-slate-950"
        style={{ backgroundColor: isOverdue ? '#FB7185' : isUpcoming ? '#818CF8' : accentHex }}
      >
        {rankIndex + 1}
      </span>

      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-bold text-white break-words">{task.title}</span>
          {isOverdue && (
            <span className="inline-flex items-center gap-0.5 rounded-full border border-rose-400/40 bg-rose-500/20 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-rose-200">
              <AlertTriangle className="h-2.5 w-2.5" aria-hidden="true" />
              Overdue
            </span>
          )}
          {isDueToday && !isOverdue && (
            <span className="rounded-full border border-sky-400/40 bg-sky-500/20 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-sky-200">
              Due Today
            </span>
          )}
          {isTomorrow && (
            <span className="rounded-full border border-indigo-400/40 bg-indigo-500/20 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-indigo-200">
              Tomorrow
            </span>
          )}
          {isUpcoming && !isTomorrow && (
            <span className="rounded-full border border-violet-400/35 bg-violet-500/15 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-violet-200">
              Upcoming
            </span>
          )}
          {isImportant && (
            <span className="rounded-full border border-amber-400/40 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-amber-200">
              Important
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] text-slate-400">
          <span className={`rounded border px-1.5 py-0.25 uppercase ${prioClass}`}>
            {task.priority || 'low'}
          </span>
          {task.category && <span className="truncate">{task.category}</span>}
          {task.dueDate && (
            <span className="inline-flex items-center gap-1">
              <Calendar className="h-2.5 w-2.5" aria-hidden="true" />
              {task.dueDate.slice(0, 10)}
            </span>
          )}
          {subtaskTotal > 0 && (
            <span className="inline-flex items-center gap-1 text-slate-300">
              <ListChecks className="h-2.5 w-2.5" aria-hidden="true" />
              {subtaskDone}/{subtaskTotal} subtasks
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Full cinematic RPG Daily Mission Briefing modal rendered inside the existing
 * SystemQuestPopup coordinator (single modal slot, zero overlapping dialogs).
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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDismiss();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onDismiss]);

  const tomorrowStr = useMemo(() => getTomorrowDateKey(todayStr), [todayStr]);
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
  const filteredMissionRows = useMemo(
    () => filterAndSortMissions(allMissionRows, missionFilter, missionCategory),
    [allMissionRows, missionFilter, missionCategory]
  );
  const eligibleDailyCount = quests.availableDaily.length;
  const speaking = audioState.isSpeaking && !muted && voiceEnabled;

  return (
    <div
      className="fixed inset-0 z-[92] flex items-center justify-center bg-slate-950/78 p-3 sm:p-5 backdrop-blur-md overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Daily Mission Briefing"
      data-testid="daily-mission-briefing-modal"
    >
      <motion.div
        initial={noAnim ? false : { opacity: 0, scale: 0.94, y: 18 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={noAnim ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -12 }}
        transition={{ duration: noAnim ? 0 : 0.32, ease: [0.16, 1, 0.3, 1] }}
        className="relative my-auto w-full max-w-4xl max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2.5rem)] overflow-y-auto rounded-[1.75rem] border bg-[#050B18]/95 p-4 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-slate-100 shadow-2xl space-y-5"
        style={{
          borderColor: `${accentHex}BB`,
          boxShadow: `0 0 56px ${accentHex}33, inset 0 1px 0 rgba(255,255,255,0.12)`,
        }}
      >
        {/* Subtle scanline texture */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[1.75rem] opacity-12"
          style={{
            backgroundImage:
              'repeating-linear-gradient(0deg, transparent, transparent 3px, rgba(255,255,255,0.06) 3px, rgba(255,255,255,0.06) 4px)',
          }}
        />

        {/* A. System Header */}
        <header className="relative flex flex-wrap items-start justify-between gap-3 border-b border-white/12 pb-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.24em]"
                style={{ color: accentHex }}
              >
                <Zap className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                FOCUSFLOW SYSTEM
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-2 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider text-emerald-300">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                System Online
              </span>
              {themeLabel && (
                <span className="rounded-full border border-white/12 bg-white/5 px-2 py-0.5 font-mono text-[9px] uppercase tracking-wider text-slate-300">
                  {themeLabel}
                </span>
              )}
            </div>
            <h2 className="text-xl sm:text-2xl font-black tracking-tight text-white">
              {mode === 'hourly_checkin'
                ? 'Hourly Progress Check-In'
                : 'Daily Mission Briefing'}
            </h2>
            <p className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-400">
              <span className="inline-flex items-center gap-1">
                <Calendar className="h-3 w-3" aria-hidden="true" />
                {todayStr}
              </span>
              <span>•</span>
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3 w-3" aria-hidden="true" />
                {timezone}
              </span>
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={muted ? 'Unmute System' : 'Mute System'}
              title={muted ? 'Unmute System' : 'Mute System'}
              className="cursor-pointer rounded-xl border border-white/15 bg-white/5 p-2 text-slate-200 hover:bg-white/12 transition-colors"
            >
              {muted ? <VolumeX className="h-4 w-4 text-rose-300" /> : <Volume2 className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Close Daily Mission Briefing"
              className="cursor-pointer rounded-xl border border-white/15 bg-white/5 p-2 text-slate-200 hover:bg-white/12 transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* B. Daily Mission Overview Metrics */}
        <section
          aria-label="Daily Mission Overview"
          className="relative grid grid-cols-2 gap-2.5 sm:grid-cols-4"
        >
          {[
            { label: 'Active Quests', value: quests.activeDaily.length, color: accentHex },
            { label: 'Available Quests', value: quests.availableDaily.length, color: '#FBBF24' },
            { label: 'Pending Tasks', value: tasksSummary.totalUnfinished, color: '#38BDF8' },
            {
              label: 'Completed Today',
              value:
                tasksSummary.completedTodayCount !== null
                  ? tasksSummary.completedTodayCount
                  : '—',
              color: '#34D399',
            },
          ].map((stat) => (
            <div
              key={stat.label}
              className="rounded-2xl border border-white/10 bg-slate-900/65 px-3.5 py-2.5 backdrop-blur-md"
            >
              <div className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
                {stat.label}
              </div>
              <div
                className="mt-0.5 text-xl sm:text-2xl font-black tabular-nums"
                style={{ color: stat.color }}
              >
                {stat.value}
              </div>
            </div>
          ))}
        </section>

        {/* Main Split Grid: Priority Tasks + Quest Board */}
        <div className="relative grid grid-cols-1 gap-4 lg:grid-cols-2 items-start">
          {/* C. Priority Task Board */}
          <section aria-label="Priority Task Board" className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Target className="h-4 w-4" style={{ color: accentHex }} aria-hidden="true" />
                <h3 className="font-mono text-xs font-bold uppercase tracking-[0.18em] text-white">
                  Priority Tasks ({tasksSummary.totalUnfinished})
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                {tasksSummary.overdueCount > 0 && (
                  <span className="rounded-full border border-rose-400/35 bg-rose-500/15 px-2 py-0.5 text-rose-200">
                    {tasksSummary.overdueCount} overdue
                  </span>
                )}
                {tasksSummary.dueTodayCount > 0 && (
                  <span className="rounded-full border border-sky-400/35 bg-sky-500/15 px-2 py-0.5 text-sky-200">
                    {tasksSummary.dueTodayCount} today
                  </span>
                )}
                {tasksSourceLabel === 'cached' && (
                  <span className="rounded-full border border-amber-400/35 bg-amber-500/15 px-2 py-0.5 text-amber-200">
                    Cached
                  </span>
                )}
              </div>
            </div>

            {tasksLoading ? (
              <div className="space-y-2 animate-pulse">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-14 rounded-xl border border-white/10 bg-white/5" />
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
              <div className="rounded-2xl border border-dashed border-emerald-400/30 bg-emerald-500/5 p-5 text-center space-y-1">
                <CheckCircle2 className="mx-auto h-6 w-6 text-emerald-400" aria-hidden="true" />
                <p className="text-sm font-bold text-white">All Caught Up</p>
                <p className="text-xs text-slate-400">
                  No unfinished tasks are pending in your Tasks module.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {tasksSummary.priorityTasks.map((item, idx) =>
                  renderTaskRow(item, idx, accentHex, tomorrowStr)
                )}

                {allExtraTasks.length > 0 && (
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() => setShowMoreTasks((v) => !v)}
                      className="cursor-pointer inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/10 transition-colors"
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
                    {showMoreTasks &&
                      allExtraTasks.map((item, idx) =>
                        renderTaskRow(
                          item,
                          idx + tasksSummary.priorityTasks.length,
                          accentHex,
                          tomorrowStr
                        )
                      )}
                  </div>
                )}

                {/* Always-visible Tomorrow & Future tasks section */}
                {tasksSummary.upcomingTasks.length > 0 && (
                  <div className="pt-2 space-y-2 border-t border-white/10" data-testid="briefing-upcoming-tasks">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-indigo-300">
                        Upcoming — Tomorrow &amp; Future ({tasksSummary.upcomingTasks.length})
                      </h4>
                    </div>
                    <div className="space-y-2">
                      {tasksSummary.upcomingTasks.map((item, idx) =>
                        renderTaskRow(item, idx, accentHex, tomorrowStr)
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* D. Quest Board */}
          <section aria-label="Mission Quest Board" className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-amber-300" aria-hidden="true" />
                <h3 className="font-mono text-xs font-bold uppercase tracking-[0.18em] text-white">
                  Daily &amp; Weekly Quests
                </h3>
              </div>
              {eligibleDailyCount > 0 && (
                <button
                  type="button"
                  onClick={onAcceptAllDaily}
                  className="cursor-pointer rounded-lg px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider text-slate-950 transition hover:opacity-90"
                  style={{ backgroundColor: accentHex }}
                >
                  Accept All Daily Quests ({eligibleDailyCount})
                </button>
              )}
            </div>

            {/* Filter Tabs + Category Dropdown (Mission Command Center List View) */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                role="tablist"
                aria-label="Filter missions by status"
                className="inline-flex rounded-lg border border-white/10 bg-black/30 p-0.5 text-[10px] font-mono"
              >
                {(['all', 'active', 'new', 'completed'] as MissionFilter[]).map((f) => (
                  <button
                    key={f}
                    type="button"
                    role="tab"
                    aria-selected={missionFilter === f}
                    onClick={() => setMissionFilter(f)}
                    className={`cursor-pointer rounded-md px-2 py-1 uppercase transition-colors ${
                      missionFilter === f
                        ? 'bg-white/15 font-bold text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
              <select
                id="briefing-mission-category"
                name="briefingMissionCategory"
                value={missionCategory}
                onChange={(e) => setMissionCategory(e.target.value)}
                aria-label="Filter missions by category"
                className="cursor-pointer rounded-lg border border-white/12 bg-black/35 px-2 py-1 font-mono text-[10px] text-slate-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70"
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

            {filteredMissionRows.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/15 bg-black/20 p-4 text-center text-xs text-slate-400">
                No missions match the selected filter.
              </div>
            ) : (
              <ul
                aria-label="Mission Board List"
                className="max-h-[320px] overflow-y-auto rounded-2xl border border-white/10 bg-slate-900/65 backdrop-blur-md divide-y divide-white/5"
              >
                {filteredMissionRows.map((row) =>
                  renderMissionListRow(row, accentHex, onAcceptSingleQuest)
                )}
              </ul>
            )}

            <p className="flex items-center gap-1.5 text-[10px] text-slate-400">
              <Shield className="h-3 w-3 text-emerald-400 shrink-0" aria-hidden="true" />
              Accepting activates quests only. XP &amp; Coins are awarded strictly from verified events.
            </p>
          </section>
        </div>

        {/* E. Voice Console */}
        <section
          aria-label="System Voice Console"
          className="relative rounded-2xl border border-white/12 bg-slate-900/70 p-3.5 sm:p-4 backdrop-blur-md space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {/* Animated Waveform */}
              <div
                aria-hidden="true"
                className="flex h-7 items-center gap-0.5 rounded-lg border border-white/10 bg-black/40 px-2"
              >
                {[0, 1, 2, 3, 4].map((bar) => (
                  <motion.span
                    key={bar}
                    className="w-1 rounded-full"
                    style={{ backgroundColor: speaking ? accentHex : '#475569' }}
                    animate={
                      speaking && !noAnim
                        ? { height: ['6px', `${14 + (bar % 3) * 5}px`, '6px'] }
                        : { height: '6px' }
                    }
                    transition={{
                      duration: 0.55 + bar * 0.08,
                      repeat: speaking && !noAnim ? Infinity : 0,
                      ease: 'easeInOut',
                    }}
                  />
                ))}
              </div>
              <div className="min-w-0">
                <div className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-slate-300">
                  System Voice Narration
                </div>
                <p
                  role="status"
                  aria-live="polite"
                  className="text-xs text-slate-400 truncate"
                >
                  {!audioState.speechSupported
                    ? 'Speech synthesis is not supported in this browser.'
                    : muted
                      ? 'System muted — zero sound & zero voice.'
                      : !voiceEnabled
                        ? 'Voice narration is disabled in preferences.'
                        : audioState.speechAutoplayBlocked || audioState.speechStatus === 'blocked'
                          ? 'Autoplay blocked by browser. Tap below to enable voice.'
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
                                    : 'Waiting for voice playback — tap Test Voice or Replay.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(audioState.speechAutoplayBlocked ||
                audioState.speechStatus === 'blocked' ||
                (audioState.speechStatus === 'failed' &&
                  audioState.lastPlaybackError === 'speech_start_timeout')) &&
                !muted &&
                voiceEnabled && (
                <button
                  type="button"
                  onClick={onEnableVoice}
                  className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-amber-300/60 bg-amber-400/20 px-3 py-1.5 font-mono text-[10px] font-bold uppercase text-amber-100 hover:bg-amber-400/30"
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
                  className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-white/12 disabled:opacity-40"
                >
                  <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Test Voice
                </button>
              )}
              <button
                type="button"
                disabled={muted || !voiceEnabled || !audioState.speechSupported}
                onClick={onReplayBriefing}
                className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-white/12 disabled:opacity-40"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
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
                className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-white/12 disabled:opacity-40"
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                Read All Tasks
              </button>
              <button
                type="button"
                onClick={onStopVoice}
                className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-white/12"
              >
                <Square className="h-3 w-3" aria-hidden="true" />
                Stop
              </button>
              <button
                type="button"
                onClick={onToggleVoiceEnabled}
                className="cursor-pointer rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-semibold text-slate-300 hover:bg-white/12"
              >
                Voice: {voiceEnabled ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>
        </section>

        {/* F. Action Footer */}
        <footer className="relative flex flex-wrap items-center justify-between gap-2.5 border-t border-white/12 pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onStartFocus}
              className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold text-slate-950 shadow-lg transition hover:opacity-95"
              style={{ backgroundColor: accentHex }}
            >
              <Zap className="h-3.5 w-3.5" aria-hidden="true" />
              START FOCUS
            </button>
            <button
              type="button"
              onClick={onViewAllTasks}
              className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/8 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/15 transition-colors"
            >
              VIEW ALL TASKS
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onOpenQuestCenter}
              className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/8 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/15 transition-colors"
            >
              OPEN QUEST CENTER
            </button>
          </div>

          <button
            type="button"
            onClick={onDismiss}
            className="cursor-pointer rounded-xl border border-white/20 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10 transition-colors"
          >
            DISMISS
          </button>
        </footer>
      </motion.div>
    </div>
  );
};
