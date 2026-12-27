import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Shield,
  Sparkles,
} from 'lucide-react';
import { useApp } from '../../../context/AppContext.tsx';
import { useMotionPreferences } from '../../../components/ui/MotionPrimitives.tsx';
import { loadUnifiedServerSnapshot } from '../../gamification/unified/unifiedRpgStore.ts';
import {
  loadSystemAudioPrefs,
  speakBriefingOnUserGesture,
  speakSystemVoiceFromUserGesture,
  stopAllSystemVoice,
} from '../../gamification/systemPopup/systemAudioEngine.ts';
import {
  LIFE_OS_SECTOR_META,
  LIFE_OS_SECTOR_ORDER,
  MISSION_CATEGORY_META,
  MISSION_CATEGORY_ORDER,
  type DailyMission,
  type MissionCategoryId,
  type MissionFilterMode,
  type MissionSectorId,
} from '../types/mission.types.ts';
import type { UserObjectiveSchedule } from '../types/missionSource.types.ts';
import { filterMissions, groupMissionsBySector } from '../engine/missionClassifier.ts';
import { buildEngineVoiceSummary } from '../engine/missionGenerator.ts';
import { useDailyMissionEngine } from '../hooks/useDailyMissionEngine.ts';
import { useMissionProgress } from '../hooks/useMissionProgress.ts';
import { DailyBriefing } from './DailyBriefing.tsx';
import { MissionProgress } from './MissionProgress.tsx';
import { MissionCard } from './MissionCard.tsx';
import { MissionDetails } from './MissionDetails.tsx';
import { WorkloadSummary } from './WorkloadSummary.tsx';
import { WeeklyPerformanceReport } from './WeeklyPerformanceReport.tsx';

type BoardViewTab = 'board' | 'schedule' | 'weekly' | 'settings';

/**
 * FocusFlow Life OS — Daily Mission Control (Full Three-Sector Mission Board)
 *
 * Orchestrates Tasks, Study OS, and Life OS (Habit OS, private Health, Maintenance)
 * with Hunter System acting as the global gamification layer. Zero duplicated records.
 */
export const DailyMissionBoard: React.FC = () => {
  const { setCurrentTab, setActiveTaskId, setActiveStudySubjectCode, setActiveStudyTopicId, showToast } =
    useApp();
  const { isDisabled: globalReducedMotion } = useMotionPreferences();
  const {
    uid,
    board,
    weeklyReport,
    preferences,
    loading,
    source,
    errors,
    busyMissionId,
    refresh,
    completeMission,
    rescheduleMission,
    updatePreferences,
    createObjective,
    removeObjective,
  } = useDailyMissionEngine();
  const progress = useMissionProgress(board);
  const reducedMotion = globalReducedMotion || preferences.reducedMotionOverride;

  const [viewTab, setViewTab] = useState<BoardViewTab>('board');
  const [filterMode, setFilterMode] = useState<MissionFilterMode>('all');
  const [selectedSector, setSelectedSector] = useState<MissionSectorId | 'all'>('all');
  const [selectedCategory, setSelectedCategory] = useState<MissionCategoryId | 'all'>('all');
  const [search, setSearch] = useState('');
  const [selectedMission, setSelectedMission] = useState<DailyMission | null>(null);
  const [recentlyCompletedId, setRecentlyCompletedId] = useState<string | null>(null);
  const [collapsedSectors, setCollapsedSectors] = useState<Record<MissionSectorId, boolean>>({
    tasks: false,
    study: false,
    life_os: false,
  });

  // Private Health / Maintenance composer (zero fabricated goals)
  const [showComposer, setShowComposer] = useState(false);
  const [objKind, setObjKind] = useState<'health' | 'maintenance'>('health');
  const [objTitle, setObjTitle] = useState('');
  const [objSchedule, setObjSchedule] = useState<UserObjectiveSchedule>('daily');
  const [objMinutes, setObjMinutes] = useState('15');
  const [showDeferred, setShowDeferred] = useState(false);

  const unifiedSnap = useMemo(() => loadUnifiedServerSnapshot(uid), [uid]);
  const rankLabel = unifiedSnap?.rankStageId ? unifiedSnap.rankStageId.replace(/_/g, ' ') : '—';
  const audioPrefs = loadSystemAudioPrefs(uid);
  const voiceDisabled = audioPrefs.muted || !audioPrefs.voiceEnabled;

  const filteredMissions = useMemo(
    () =>
      filterMissions(board?.missions ?? [], {
        mode: filterMode,
        sector: selectedSector,
        category: selectedCategory,
        search,
        todayStr: board?.dateStr,
      }),
    [board?.missions, board?.dateStr, filterMode, selectedSector, selectedCategory, search]
  );

  const groupedBySector = useMemo(
    () => groupMissionsBySector(filteredMissions),
    [filteredMissions]
  );

  const handleComplete = async (
    mission: DailyMission,
    opts?: { difficulty?: 'easy' | 'medium' | 'hard' }
  ) => {
    const res = await completeMission(mission, opts);
    if (res.status === 'completed') {
      setRecentlyCompletedId(mission.missionId);
      setSelectedMission(null);
      window.setTimeout(() => {
        setRecentlyCompletedId((cur) => (cur === mission.missionId ? null : cur));
      }, 1100);
    }
  };

  const handleStartFocus = (mission: DailyMission) => {
    if (mission.navigationTarget.taskId) setActiveTaskId(mission.navigationTarget.taskId);
    if (mission.navigationTarget.subjectCode) setActiveStudySubjectCode(mission.navigationTarget.subjectCode);
    if (mission.navigationTarget.topicId) setActiveStudyTopicId(mission.navigationTarget.topicId);
    setSelectedMission(null);
    setCurrentTab('focus');
  };

  const handleOpenSource = (mission: DailyMission) => {
    setSelectedMission(null);
    if (mission.navigationTarget.tab === 'daily_missions') {
      setSelectedCategory(mission.category);
      setViewTab('board');
      return;
    }
    setCurrentTab(mission.navigationTarget.tab);
  };

  const handlePlayVoice = () => {
    if (!board || voiceDisabled) return;
    speakBriefingOnUserGesture(buildEngineVoiceSummary(board), audioPrefs);
  };

  const handleTestVoice = () => {
    if (voiceDisabled) return;
    speakSystemVoiceFromUserGesture(
      'Life OS system voice check complete. Your briefing voice is ready.',
      audioPrefs
    );
  };

  const handleSubmitObjective = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!objTitle.trim()) return;
    try {
      await createObjective({
        kind: objKind,
        title: objTitle.trim(),
        schedule: objSchedule,
        scheduledDate: objSchedule === 'once' ? board?.dateStr : undefined,
        estimatedMinutes: Number(objMinutes) || 15,
      });
      setObjTitle('');
      setShowComposer(false);
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Unable to save objective.', 'error');
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5 pb-14 text-slate-100">
      {/* HEADER: FOCUSFLOW LIFE OS / DAILY MISSION CONTROL */}
      <header className="rounded-2xl border border-cyan-300/20 bg-gradient-to-br from-[#071329] via-[#060C1C] to-[#0E1128] p-5 sm:p-6 shadow-xl space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="font-mono text-[10px] font-bold uppercase tracking-[0.26em] text-cyan-300">
              FOCUSFLOW LIFE OS
            </div>
            <h1 className="text-xl sm:text-2xl font-black tracking-tight text-white">
              DAILY MISSION CONTROL
            </h1>
            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-300">
              <span>{board?.dateStr || '—'}</span>
              <span className="text-slate-600">•</span>
              <span>Rank: {rankLabel}</span>
              <span className="text-slate-600">•</span>
              <span>Est. {progress.remainingWorkloadMinutes}m left</span>
              <span className="text-slate-600">•</span>
              <span className="capitalize">{source}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowComposer((v) => !v)}
              className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/14 px-3 py-2 font-mono text-[11px] font-bold uppercase text-emerald-100 hover:bg-emerald-500/25"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Goal
            </button>
            <button
              type="button"
              onClick={() => void refresh(true)}
              className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-slate-900/70 px-3 py-2 font-mono text-[11px] font-bold uppercase text-slate-200 hover:border-cyan-300/40"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        {/* KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {[
            { label: 'Completion', value: `${progress.completionRate}%`, tone: 'text-cyan-300' },
            { label: 'Total Missions', value: String(progress.totalEligible), tone: 'text-white' },
            { label: 'Completed', value: String(progress.completed), tone: 'text-emerald-300' },
            {
              label: 'Remaining',
              value: String(progress.remaining),
              tone: progress.overdue > 0 ? 'text-rose-300' : 'text-amber-200',
            },
          ].map((stat) => (
            <div key={stat.label} className="rounded-xl border border-white/8 bg-slate-950/55 px-3.5 py-2.5">
              <div className="font-mono text-[9px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                {stat.label}
              </div>
              <div className={`mt-0.5 font-mono text-xl font-black tabular-nums ${stat.tone}`}>
                {stat.value}
              </div>
            </div>
          ))}
        </div>

        {/* Primary View Tabs */}
        <nav className="flex flex-wrap gap-1.5 border-t border-white/8 pt-3" aria-label="Life OS views">
          {(
            [
              { id: 'board', label: 'Mission Board' },
              { id: 'schedule', label: 'Schedule & Recovery' },
              { id: 'weekly', label: 'Weekly Report' },
              { id: 'settings', label: 'Preferences' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setViewTab(t.id)}
              className={`cursor-pointer rounded-lg px-3 py-1.5 font-mono text-[11px] font-bold uppercase tracking-wider transition ${
                viewTab === t.id
                  ? 'bg-cyan-400/20 text-cyan-100 ring-1 ring-cyan-300/45'
                  : 'text-slate-400 hover:bg-white/5 hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </header>

      {errors.length > 0 && (
        <div role="alert" className="rounded-xl border border-amber-400/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-100">
          Some modules could not refresh right now: {errors.join(', ')}. Showing available cached data.
        </div>
      )}

      {/* Executive Briefing + Voice Controls */}
      {board && (
        <DailyBriefing
          board={board}
          voiceDisabled={voiceDisabled}
          onPlayVoice={handlePlayVoice}
          onStopVoice={stopAllSystemVoice}
          onTestVoice={handleTestVoice}
        />
      )}

      {/* User-Configured Health & Maintenance Composer */}
      {showComposer && (
        <form
          onSubmit={(e) => void handleSubmitObjective(e)}
          className="rounded-2xl border border-emerald-400/25 bg-[#071626]/90 p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-mono text-xs font-extrabold uppercase tracking-[0.18em] text-emerald-200">
              Add Personal Health or Maintenance Objective
            </h2>
            <span className="inline-flex items-center gap-1 text-[10px] text-slate-400">
              <Shield className="h-3 w-3 text-emerald-300" />
              Private local storage · Non-medical
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
            <select
              value={objKind}
              onChange={(e) => setObjKind(e.target.value as 'health' | 'maintenance')}
              className="rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-xs text-white"
            >
              <option value="health">Health / Wellness</option>
              <option value="maintenance">Maintenance</option>
            </select>
            <input
              type="text"
              required
              value={objTitle}
              onChange={(e) => setObjTitle(e.target.value)}
              placeholder={objKind === 'health' ? 'e.g. Evening 20m walk' : 'e.g. Organize study desk'}
              className="sm:col-span-2 rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-xs text-white placeholder:text-slate-500"
            />
            <select
              value={objSchedule}
              onChange={(e) => setObjSchedule(e.target.value as UserObjectiveSchedule)}
              className="rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-xs text-white"
            >
              <option value="daily">Daily</option>
              <option value="weekdays">Weekdays</option>
              <option value="weekends">Weekends</option>
              <option value="weekly">Weekly</option>
              <option value="once">Today Only</option>
            </select>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-xs text-slate-300">
              Est. minutes:
              <input
                type="number"
                min={1}
                max={240}
                value={objMinutes}
                onChange={(e) => setObjMinutes(e.target.value)}
                className="w-20 rounded-lg border border-white/15 bg-slate-950 px-2 py-1 text-xs text-white"
              />
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowComposer(false)}
                className="cursor-pointer rounded-lg border border-white/15 px-3 py-1.5 text-xs text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="cursor-pointer rounded-lg bg-emerald-400 px-4 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-300"
              >
                Save Goal
              </button>
            </div>
          </div>
        </form>
      )}

      {/* TAB 1: THREE-SECTOR MISSION BOARD */}
      {viewTab === 'board' && (
        <div className="space-y-6">
          {/* Critical Directives */}
          <section aria-label="Critical Directives" className="space-y-2.5">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-amber-300" />
              <h2 className="font-mono text-xs font-extrabold uppercase tracking-[0.2em] text-amber-200">
                Critical Directives
              </h2>
            </div>
            {board && board.criticalDirectives.length > 0 ? (
              <div className="space-y-2">
                {board.criticalDirectives.map((m) => (
                  <MissionCard
                    key={`crit-${m.missionId}`}
                    mission={m}
                    busy={busyMissionId === m.missionId}
                    justCompleted={recentlyCompletedId === m.missionId}
                    reducedMotion={reducedMotion}
                    onComplete={(item) => void handleComplete(item)}
                    onOpenDetails={setSelectedMission}
                    onStartFocus={handleStartFocus}
                    onOpenSource={handleOpenSource}
                    onDeleteConfigured={(id) => void removeObjective(id)}
                  />
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-emerald-400/30 bg-emerald-500/8 px-4 py-6 text-center text-xs text-emerald-100">
                {loading ? 'Collecting live missions across Tasks, Study OS, and Life OS…' : 'Zero critical directives pending.'}
              </div>
            )}
          </section>

          {/* Filters */}
          <div className="space-y-2.5 rounded-xl border border-white/10 bg-[#071022]/85 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1">
                {(['all', 'today', 'pending', 'overdue', 'upcoming', 'completed'] as MissionFilterMode[]).map(
                  (mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setFilterMode(mode)}
                      className={`cursor-pointer rounded-lg px-2.5 py-1 font-mono text-[10px] font-bold uppercase ${
                        filterMode === mode
                          ? 'bg-cyan-400/20 text-cyan-100 ring-1 ring-cyan-300/40'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {mode}
                    </button>
                  )
                )}
              </div>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search missions…"
                  className="rounded-lg border border-white/12 bg-slate-950/75 pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-500"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 border-t border-white/8 pt-2">
              <button
                type="button"
                onClick={() => {
                  setSelectedSector('all');
                  setSelectedCategory('all');
                }}
                className={`cursor-pointer rounded-md px-2 py-1 font-mono text-[10px] uppercase ${
                  selectedSector === 'all' && selectedCategory === 'all'
                    ? 'bg-white/15 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                All Sectors
              </button>
              {LIFE_OS_SECTOR_ORDER.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => {
                    setSelectedSector(sec);
                    setSelectedCategory('all');
                  }}
                  className={`cursor-pointer rounded-md px-2 py-1 font-mono text-[10px] uppercase ${
                    selectedSector === sec
                      ? 'bg-cyan-400/20 text-cyan-100 ring-1 ring-cyan-300/35'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {LIFE_OS_SECTOR_META[sec].label}
                </button>
              ))}
              <span className="mx-1 text-slate-700">|</span>
              {MISSION_CATEGORY_ORDER.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => {
                    setSelectedCategory(cat);
                    setSelectedSector('all');
                  }}
                  className={`cursor-pointer rounded-md px-2 py-1 font-mono text-[10px] uppercase ${
                    selectedCategory === cat
                      ? 'bg-indigo-400/20 text-indigo-100'
                      : 'text-slate-500 hover:text-slate-200'
                  }`}
                >
                  {MISSION_CATEGORY_META[cat].shortLabel}
                </button>
              ))}
            </div>
          </div>

          {/* Three Primary Sectors (Expandable) */}
          <div className="space-y-4">
            {LIFE_OS_SECTOR_ORDER.map((sector) => {
              const items = groupedBySector[sector];
              const meta = LIFE_OS_SECTOR_META[sector];
              const secSummary = board?.sectorProgress.find((s) => s.sector === sector);
              const isCollapsed = collapsedSectors[sector];
              if (items.length === 0 && (selectedSector !== 'all' || selectedCategory !== 'all')) return null;

              return (
                <section
                  key={sector}
                  className="rounded-2xl border border-white/10 bg-[#071022]/75 p-4 space-y-3"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsedSectors((prev) => ({ ...prev, [sector]: !prev[sector] }))
                    }
                    className="cursor-pointer w-full flex flex-wrap items-center justify-between gap-2 text-left"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: meta.accentHex }}
                        />
                        <h3 className="font-mono text-xs font-extrabold uppercase tracking-[0.2em] text-white">
                          {meta.label}
                        </h3>
                        <span className="font-mono text-[10px] text-slate-400">
                          {secSummary ? `${secSummary.completed}/${secSummary.total} (${secSummary.percent}%)` : items.length}
                        </span>
                        {secSummary && secSummary.overdue > 0 && (
                          <span className="rounded bg-rose-500/20 px-1.5 py-0.5 font-mono text-[9px] font-bold text-rose-200">
                            {secSummary.overdue} overdue
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-400">{meta.subtitle}</p>
                    </div>
                    <span className="font-mono text-[10px] uppercase text-cyan-300">
                      {isCollapsed ? 'Expand' : 'Collapse'}
                    </span>
                  </button>

                  {!isCollapsed && (
                    <div className="space-y-2 pt-1">
                      {items.length === 0 ? (
                        <p className="text-xs text-slate-500">No matching objectives in this sector.</p>
                      ) : (
                        items.map((mission) => (
                          <MissionCard
                            key={mission.missionId}
                            mission={mission}
                            busy={busyMissionId === mission.missionId}
                            justCompleted={recentlyCompletedId === mission.missionId}
                            reducedMotion={reducedMotion}
                            onComplete={(item) => void handleComplete(item)}
                            onOpenDetails={setSelectedMission}
                            onStartFocus={handleStartFocus}
                            onOpenSource={handleOpenSource}
                            onDeleteConfigured={(id) => void removeObjective(id)}
                          />
                        ))
                      )}
                    </div>
                  )}
                </section>
              );
            })}
          </div>

          {/* Transparent Deferred / Workload Overflow List */}
          {board && board.workloadBalance.deferredMissions.length > 0 && (
            <div className="rounded-xl border border-white/10 bg-slate-950/55 p-3.5 space-y-2">
              <button
                type="button"
                onClick={() => setShowDeferred((v) => !v)}
                className="cursor-pointer w-full flex items-center justify-between text-xs font-mono text-slate-300"
              >
                <span>
                  {board.workloadBalance.deferredMissions.length} mission(s) deferred past capacity — nothing deleted
                </span>
                <span className="text-cyan-300">{showDeferred ? 'Hide' : 'Show'}</span>
              </button>
              {showDeferred && (
                <div className="space-y-2 pt-1">
                  {board.workloadBalance.deferredMissions.map((d) => (
                    <div key={`def-${d.mission.missionId}`} className="text-[11px] text-slate-300 border-l-2 border-slate-600 pl-3 py-1">
                      <span className="font-bold text-white">{d.mission.title}</span> — {d.reason} (suggested: {d.suggestedDate})
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Category Progress Rollup */}
          <MissionProgress {...progress} />

          {/* Completed Today */}
          <section className="space-y-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-300" />
              <h2 className="font-mono text-xs font-extrabold uppercase tracking-[0.2em] text-emerald-200">
                Completed Today ({board?.completedMissions.length ?? 0})
              </h2>
            </div>
            {board && board.completedMissions.length > 0 ? (
              <div className="space-y-2">
                {board.completedMissions.map((m) => (
                  <MissionCard
                    key={`done-${m.missionId}`}
                    mission={m}
                    onComplete={(item) => void handleComplete(item)}
                    onOpenDetails={setSelectedMission}
                    onStartFocus={handleStartFocus}
                    onOpenSource={handleOpenSource}
                    onDeleteConfigured={(id) => void removeObjective(id)}
                  />
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500">Confirmed completions will appear here.</p>
            )}
          </section>
        </div>
      )}

      {/* TAB 2: WORKLOAD BALANCER, SCHEDULE & RECOVERY */}
      {viewTab === 'schedule' && board && (
        <WorkloadSummary
          workload={board.workloadBalance}
          schedulePlan={board.schedulePlan}
          recoveryItems={board.recoveryItems}
          missions={board.missions}
          busyMissionId={busyMissionId}
          onReschedule={(m, date) => void rescheduleMission(m, date)}
        />
      )}

      {/* TAB 3: WEEKLY PERFORMANCE REPORT */}
      {viewTab === 'weekly' && <WeeklyPerformanceReport report={weeklyReport} />}

      {/* TAB 4: LIFE OS CUSTOMIZATION PREFERENCES */}
      {viewTab === 'settings' && (
        <section className="rounded-2xl border border-sky-300/16 bg-[#071022]/90 p-5 space-y-5">
          <div className="flex items-center gap-2">
            <Settings2 className="h-4 w-4 text-cyan-300" />
            <h2 className="font-mono text-xs font-extrabold uppercase tracking-[0.2em] text-cyan-200">
              Life OS Customization
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-slate-400">Daily Capacity (minutes)</span>
              <input
                type="number"
                min={30}
                max={960}
                step={15}
                value={preferences.dailyCapacityMinutes}
                onChange={(e) =>
                  void updatePreferences({ dailyCapacityMinutes: Number(e.target.value) || 240 })
                }
                className="w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Soft Workload Limit (count)</span>
              <input
                type="number"
                min={3}
                max={50}
                value={preferences.dailyWorkloadLimit}
                onChange={(e) =>
                  void updatePreferences({ dailyWorkloadLimit: Number(e.target.value) || 12 })
                }
                className="w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Preferred Start Hour</span>
              <input
                type="number"
                min={0}
                max={22}
                value={preferences.preferredStudyStartHour}
                onChange={(e) =>
                  void updatePreferences({ preferredStudyStartHour: Number(e.target.value) || 8 })
                }
                className="w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Preferred End Hour</span>
              <input
                type="number"
                min={1}
                max={24}
                value={preferences.preferredStudyEndHour}
                onChange={(e) =>
                  void updatePreferences({ preferredStudyEndHour: Number(e.target.value) || 22 })
                }
                className="w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-white"
              />
            </label>
          </div>

          <div className="space-y-2">
            <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Enable / Disable Categories &amp; Priority Boost
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {MISSION_CATEGORY_ORDER.map((cat) => (
                <div
                  key={cat}
                  className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-xs"
                >
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={preferences.enabledCategories[cat]}
                      onChange={(e) =>
                        void updatePreferences({
                          enabledCategories: {
                            ...preferences.enabledCategories,
                            [cat]: e.target.checked,
                          },
                        })
                      }
                    />
                    <span>{MISSION_CATEGORY_META[cat].label}</span>
                  </label>
                  <select
                    aria-label={`${MISSION_CATEGORY_META[cat].label} priority boost`}
                    value={preferences.categoryPriorityBoost[cat]}
                    onChange={(e) =>
                      void updatePreferences({
                        categoryPriorityBoost: {
                          ...preferences.categoryPriorityBoost,
                          [cat]: Number(e.target.value) as -1 | 0 | 1,
                        },
                      })
                    }
                    className="rounded border border-white/15 bg-slate-900 px-1.5 py-0.5 text-[10px] text-white"
                  >
                    <option value={-1}>Higher</option>
                    <option value={0}>Normal</option>
                    <option value={1}>Lower</option>
                  </select>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-4 text-xs">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={preferences.notificationsEnabled}
                onChange={(e) =>
                  void updatePreferences({ notificationsEnabled: e.target.checked })
                }
              />
              Enable smart deadline/overdue notifications (consent-based, max 3/day)
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={preferences.reducedMotionOverride}
                onChange={(e) =>
                  void updatePreferences({ reducedMotionOverride: e.target.checked })
                }
              />
              Reduced motion in Life OS views
            </label>
          </div>
        </section>
      )}

      <MissionDetails
        mission={selectedMission}
        busy={Boolean(selectedMission && busyMissionId === selectedMission.missionId)}
        onClose={() => setSelectedMission(null)}
        onComplete={(m, opts) => void handleComplete(m, opts)}
        onStartFocus={handleStartFocus}
        onOpenSource={handleOpenSource}
      />
    </div>
  );
};

export default DailyMissionBoard;
