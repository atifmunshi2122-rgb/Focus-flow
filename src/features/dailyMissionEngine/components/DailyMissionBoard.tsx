import React, { useEffect, useMemo, useState } from 'react';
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
import { DailyLifecyclePanel } from './DailyLifecyclePanel.tsx';
import { TemplatesAndHistoryPanel } from './TemplatesAndHistoryPanel.tsx';
import { ContextAndRolloutPanel } from './ContextAndRolloutPanel.tsx';
import { HunterEconomyPanel } from '../../../components/gamification/unified/HunterEconomyPanel.tsx';
import { SequentialRotationCard } from './SequentialRotationCard.tsx';
import { CollegeSchedulePanel } from './CollegeSchedulePanel.tsx';
import { PersonalRoutinePanel, QuickBusyControlBar } from './PersonalRoutinePanel.tsx';
import {
  evaluateCollegeAvailability,
  loadCollegeScheduleConfig,
  saveCollegeScheduleConfig,
  type CollegeScheduleConfig,
} from '../engine/collegeScheduleEngine.ts';
import {
  evaluateUnifiedAvailability,
  loadPersonalRoutineConfig,
  savePersonalRoutineConfig,
  type PersonalRoutineConfig,
} from '../engine/personalRoutineEngine.ts';

type BoardViewTab = 'board' | 'lifecycle' | 'schedule' | 'college' | 'routine' | 'context' | 'economy' | 'templates' | 'weekly' | 'settings';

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
    rotation,
    preferences,
    contextPrefs,
    rolloutFlags,
    categorySync,
    isOffline,
    failedActions,
    templates,
    auditLog,
    loading,
    source,
    errors,
    busyMissionId,
    refresh,
    completeMission,
    completeRotationMission,
    releaseRotationLock,
    updatePartialProgress,
    rescheduleMission,
    applyOverride,
    resetOverride,
    updatePreferences,
    updateContextPrefs,
    updateRolloutFlags,
    rollbackToShadow,
    createObjective,
    removeObjective,
    createTemplate,
    removeTemplate,
    applyTemplateAsObjective,
    logAuditEvent,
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
  const [objTarget, setObjTarget] = useState('');
  const [objUnit, setObjUnit] = useState('min');
  const [showDeferred, setShowDeferred] = useState(false);
  const [showSuppressed, setShowSuppressed] = useState(false);
  const [now, setNow] = useState<Date>(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const [collegeConfig, setCollegeConfig] = useState<CollegeScheduleConfig>(() =>
    loadCollegeScheduleConfig(uid)
  );
  const [routineConfig, setRoutineConfig] = useState<PersonalRoutineConfig>(() =>
    loadPersonalRoutineConfig(uid)
  );
  useEffect(() => {
    setCollegeConfig(loadCollegeScheduleConfig(uid));
    setRoutineConfig(loadPersonalRoutineConfig(uid));
  }, [uid]);

  const collegeAvailability = useMemo(
    () => evaluateCollegeAvailability(collegeConfig, now, uid || 'guest'),
    [collegeConfig, now, uid]
  );
  const handleUpdateCollegeConfig = (next: CollegeScheduleConfig) => {
    const saved = saveCollegeScheduleConfig(uid, next);
    setCollegeConfig(saved);
  };
  const unifiedAvailability = useMemo(
    () =>
      evaluateUnifiedAvailability({
        routineConfig,
        collegeConfig,
        pendingWorkloadMinutes: board?.workloadBalance?.totalEstimatedMinutes ?? 0,
        now,
        uid: uid || 'guest',
      }),
    [routineConfig, collegeConfig, board?.workloadBalance?.totalEstimatedMinutes, now, uid]
  );
  const handleUpdateRoutineConfig = (next: PersonalRoutineConfig) => {
    const saved = savePersonalRoutineConfig(uid, next);
    setRoutineConfig(saved);
  };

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

  const handleOpenDetails = (mission: DailyMission) => {
    logAuditEvent('mission_viewed', `Viewed "${mission.title}"`, mission);
    setSelectedMission(mission);
  };

  const handleTogglePin = (mission: DailyMission) => {
    void applyOverride(mission, { pinned: !mission.isPinned });
  };

  const handleStartFocus = (mission: DailyMission) => {
    if (!unifiedAvailability.canStartFocusSession) {
      showToast(
        `${unifiedAvailability.reason} Next available: ${unifiedAvailability.nextAvailableAtLabel ?? 'later today'}.`,
        'info'
      );
      return;
    }
    if (collegeAvailability.isCollegeModeActive) {
      showToast(
        `${collegeAvailability.reason} Next mission slot: ${collegeAvailability.nextAvailableAtLabel ?? 'after college'}.`,
        'info'
      );
      return;
    }
    logAuditEvent('mission_started', `Started Focus for "${mission.title}"`, mission);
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
    speakBriefingOnUserGesture(
      buildEngineVoiceSummary(board, audioPrefs.voiceLanguage),
      audioPrefs
    );
  };

  const handleTestVoice = () => {
    if (voiceDisabled) return;
    const msg =
      audioPrefs.voiceLanguage === 'hi'
        ? 'लाइफ ओएस सिस्टम वॉइस जांच पूरी हुई। आपकी ब्रीफिंग वॉइस तैयार है।'
        : audioPrefs.voiceLanguage === 'bn'
          ? 'লাইফ ওএস সিস্টেম ভয়েস পরীক্ষা সম্পূর্ণ। আপনার ব্রিফিং ভয়েস প্রস্তুত।'
          : 'Life OS system voice check complete. Your briefing voice is ready.';
    speakSystemVoiceFromUserGesture(msg, audioPrefs);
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
        targetProgress: objTarget && Number(objTarget) > 1 ? Number(objTarget) : undefined,
        progressUnit: objTarget && Number(objTarget) > 1 ? objUnit.trim() || 'min' : undefined,
      });
      setObjTitle('');
      setObjTarget('');
      setShowComposer(false);
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Unable to save objective.', 'error');
    }
  };

  return (
    <div className="mx-auto max-w-6xl overflow-x-hidden space-y-5 pb-14 text-slate-100">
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
              { id: 'lifecycle', label: 'Lifecycle' },
              { id: 'schedule', label: 'Schedule & Recovery' },
              { id: 'college', label: 'College Timetable' },
              { id: 'routine', label: 'Routine & Availability' },
              { id: 'context', label: 'Context & Rollout' },
              { id: 'economy', label: 'Economy' },
              { id: 'templates', label: 'Templates & Log' },
              { id: 'weekly', label: 'Weekly Report' },
              { id: 'settings', label: 'Preferences' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              aria-current={viewTab === t.id ? 'page' : undefined}
              onClick={() => setViewTab(t.id)}
              className={`cursor-pointer min-h-[34px] rounded-lg px-3 py-1.5 font-mono text-[11px] font-bold uppercase tracking-wider transition focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 ${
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

      {/* Safe Rollout / Shadow Preview Banner + Context Strip */}
      {rolloutFlags.shadowMode && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/35 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-100">
          <span>
            <strong>Shadow Preview Mode (Read-Only):</strong> No source records modified, no XP awarded, and zero duplicate tasks created.
          </span>
          <button
            type="button"
            onClick={() => setViewTab('context')}
            className="cursor-pointer rounded-lg border border-amber-300/45 bg-slate-950/60 px-2.5 py-1 font-mono text-[10px] font-bold uppercase text-amber-100 hover:bg-amber-400 hover:text-slate-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
          >
            Rollout Controls
          </button>
        </div>
      )}

      {board && (
        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
          {collegeAvailability.isCollegeModeActive && (
            <button
              type="button"
              onClick={() => setViewTab('college')}
              className="cursor-pointer rounded-lg border border-amber-400/45 bg-amber-500/15 px-2.5 py-1 text-amber-100 hover:bg-amber-500/25"
            >
              College Mode Active · Next slot {collegeAvailability.nextAvailableAtLabel ?? 'after college'}
            </button>
          )}
          <span className="rounded-lg border border-cyan-300/25 bg-cyan-500/10 px-2.5 py-1 text-cyan-100">
            Profile: {board.dayProfile.label}
          </span>
          <span className="rounded-lg border border-emerald-300/25 bg-emerald-500/10 px-2.5 py-1 capitalize text-emerald-100">
            Energy: {board.energyAdaptation.energyLevel}
          </span>
          {board.examMode.active && board.examMode.nextExam && (
            <span className="rounded-lg border border-indigo-300/35 bg-indigo-500/15 px-2.5 py-1 text-indigo-100">
              Exam: {board.examMode.nextExam.title} ({board.examMode.nextExam.daysRemaining}d)
            </span>
          )}
          {board.restProtection.isRestDay && (
            <span className="rounded-lg border border-emerald-300/40 bg-emerald-500/15 px-2.5 py-1 text-emerald-100">
              Rest Day Protected
            </span>
          )}
        </div>
      )}

      {(errors.length > 0 || isOffline || failedActions.length > 0) && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-100">
          <span>
            {isOffline
              ? 'Offline mode active — displaying last saved snapshot for this device.'
              : errors.length > 0
                ? `Partial sync: ${errors.join(', ')} unavailable. Healthy categories remain usable.`
                : `${failedActions.length} completion action(s) failed to save — open Templates & Log to inspect or retry.`}
          </span>
          <button
            type="button"
            onClick={() => void refresh(true)}
            className="cursor-pointer rounded-lg border border-amber-300/45 bg-slate-950/60 px-2.5 py-1 font-mono text-[10px] font-bold uppercase text-amber-100 hover:bg-amber-400 hover:text-slate-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
          >
            Retry
          </button>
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
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
              <label className="flex items-center gap-2">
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
              <label className="flex items-center gap-2">
                Optional target:
                <input
                  type="number"
                  min={2}
                  max={10000}
                  value={objTarget}
                  onChange={(e) => setObjTarget(e.target.value)}
                  placeholder="e.g. 30"
                  className="w-20 rounded-lg border border-white/15 bg-slate-950 px-2 py-1 text-xs text-white placeholder:text-slate-500"
                />
              </label>
              <input
                type="text"
                aria-label="Target unit"
                value={objUnit}
                onChange={(e) => setObjUnit(e.target.value)}
                placeholder="min / pages"
                className="w-24 rounded-lg border border-white/15 bg-slate-950 px-2 py-1 text-xs text-white placeholder:text-slate-500"
              />
            </div>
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
          <QuickBusyControlBar
            config={routineConfig}
            dashboard={unifiedAvailability}
            onUpdateConfig={handleUpdateRoutineConfig}
          />

          {/* Deterministic Sequential Cross-OS Rotation Queue (Study -> Habit -> Health) */}
          <SequentialRotationCard
            rotation={rotation}
            busy={Boolean(rotation?.activeMission && busyMissionId === rotation.activeMission.missionId)}
            collegeAvailability={collegeAvailability}
            onComplete={(mission, canonicalKey) => void completeRotationMission(mission, canonicalKey)}
            onSkip={() => void releaseRotationLock('skip')}
            onStartFocus={handleStartFocus}
            onOpenSource={handleOpenSource}
            onRefresh={() => void refresh(true)}
          />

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
                    onOpenDetails={handleOpenDetails}
                    onStartFocus={handleStartFocus}
                    onOpenSource={handleOpenSource}
                    onTogglePin={handleTogglePin}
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
                    aria-expanded={!isCollapsed}
                    onClick={() =>
                      setCollapsedSectors((prev) => ({ ...prev, [sector]: !prev[sector] }))
                    }
                    className="cursor-pointer w-full flex flex-wrap items-center justify-between gap-2 text-left rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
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
                            onOpenDetails={handleOpenDetails}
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

          {/* Hidden / Skipped / Postponed Derived View Items (original sources untouched) */}
          {board && board.suppressedMissions.length > 0 && (
            <div className="rounded-xl border border-white/10 bg-slate-950/55 p-3.5 space-y-2">
              <button
                type="button"
                aria-expanded={showSuppressed}
                onClick={() => setShowSuppressed((v) => !v)}
                className="cursor-pointer w-full flex items-center justify-between text-xs font-mono text-slate-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 rounded"
              >
                <span>
                  {board.suppressedMissions.length} hidden/skipped/postponed item(s) — original sources untouched
                </span>
                <span className="text-cyan-300">{showSuppressed ? 'Hide' : 'Manage'}</span>
              </button>
              {showSuppressed && (
                <div className="space-y-1.5 pt-1">
                  {board.suppressedMissions.map((s) => (
                    <div key={`sup-${s.missionId}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/8 bg-slate-900/60 px-3 py-2 text-xs">
                      <span className="text-slate-200 truncate">{s.title}</span>
                      <button
                        type="button"
                        onClick={() => void resetOverride(s.missionId)}
                        className="cursor-pointer rounded border border-cyan-300/35 px-2 py-0.5 font-mono text-[10px] uppercase text-cyan-200 hover:bg-cyan-500/20"
                      >
                        Restore
                      </button>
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
                    onOpenDetails={handleOpenDetails}
                    onStartFocus={handleStartFocus}
                    onOpenSource={handleOpenSource}
                    onTogglePin={handleTogglePin}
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

      {/* TAB: DAILY LIFECYCLE (MORNING / MIDDAY / EVENING + SMART CARRY-FORWARD) */}
      {viewTab === 'lifecycle' && board && (
        <DailyLifecyclePanel
          lifecycle={board.lifecycle}
          carryForward={board.carryForwardPlan}
          missions={board.missions}
          busyMissionId={busyMissionId}
          onReschedule={(m, date) => void rescheduleMission(m, date)}
        />
      )}

      {/* TAB 2: WORKLOAD BALANCER, SCHEDULE & RECOVERY */}
      {viewTab === 'schedule' && board && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-300/18 bg-sky-500/8 px-4 py-2.5 text-xs text-sky-100">
            <span>
              Google Calendar (read-only):{' '}
              <strong>
                {board.calendarStatus.status === 'synced'
                  ? `Connected (${board.calendarStatus.eventsCount} external event(s) checked)`
                  : board.calendarStatus.status === 'error'
                    ? 'Read unavailable'
                    : 'Not connected'}
              </strong>
            </span>
            <span className="font-mono text-[10px] text-sky-200/80">
              Calendar events remain distinct from tasks and are never modified
            </span>
          </div>
          <WorkloadSummary
            workload={board.workloadBalance}
            schedulePlan={board.schedulePlan}
            recoveryItems={board.recoveryItems}
            missions={board.missions}
            busyMissionId={busyMissionId}
            onReschedule={(m, date) => void rescheduleMission(m, date)}
          />
        </div>
      )}

      {/* TAB: COLLEGE SCHEDULE & ACADEMIC TIMETABLE OS */}
      {viewTab === 'college' && (
        <CollegeSchedulePanel
          uid={uid}
          config={collegeConfig}
          availability={collegeAvailability}
          onUpdateConfig={handleUpdateCollegeConfig}
        />
      )}

      {/* TAB: PERSONAL ROUTINE & PROTECTED AVAILABILITY */}
      {viewTab === 'routine' && (
        <PersonalRoutinePanel
          config={routineConfig}
          dashboard={unifiedAvailability}
          onUpdateConfig={handleUpdateRoutineConfig}
        />
      )}

      {/* TAB: CONTEXT-AWARE INTELLIGENCE & SAFE ROLLOUT */}
      {viewTab === 'context' && board && (
        <ContextAndRolloutPanel
          examMode={board.examMode}
          contextPrefs={contextPrefs}
          energyAdaptation={board.energyAdaptation}
          restProtection={board.restProtection}
          rolloutFlags={rolloutFlags}
          shadowDiagnostics={board.shadowDiagnostics}
          onUpdateContext={(patch) => void updateContextPrefs(patch)}
          onUpdateRollout={(patch) => void updateRolloutFlags(patch)}
          onRollbackToShadow={() => void rollbackToShadow()}
        />
      )}

      {/* TAB: AUTHORITATIVE HUNTER ECONOMY & COIN LEDGER */}
      {viewTab === 'economy' && (
        <HunterEconomyPanel uid={uid} todayStr={board?.dateStr || ''} />
      )}

      {/* TAB: REUSABLE TEMPLATES, SYNC HEALTH & AUDIT LOG */}
      {viewTab === 'templates' && (
        <TemplatesAndHistoryPanel
          templates={templates}
          auditLog={auditLog}
          categorySync={categorySync}
          failedActions={failedActions}
          isOffline={isOffline}
          onCreateTemplate={createTemplate}
          onDeleteTemplate={removeTemplate}
          onApplyTemplate={(tpl) => void applyTemplateAsObjective(tpl)}
          onRetrySync={() => void refresh(true)}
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
        todayStr={board?.dateStr || ''}
        busy={Boolean(selectedMission && busyMissionId === selectedMission.missionId)}
        onClose={() => setSelectedMission(null)}
        onComplete={(m, opts) => void handleComplete(m, opts)}
        onUpdatePartialProgress={(m, val) => void updatePartialProgress(m, val)}
        onApplyOverride={(m, patch, auditHint) => void applyOverride(m, patch, auditHint)}
        onResetOverride={(id) => void resetOverride(id)}
        onReschedule={(m, date) => void rescheduleMission(m, date)}
        onStartFocus={handleStartFocus}
        onOpenSource={handleOpenSource}
      />
    </div>
  );
};

export default DailyMissionBoard;
