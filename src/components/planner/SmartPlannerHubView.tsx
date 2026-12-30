import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Bell,
  CalendarDays,
  GitBranch,
  GraduationCap,
  RefreshCw,
  Settings2,
  Sparkles,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { api } from '../../lib/api.ts';
import type { FocusSession, Task, TimeBlock } from '../../types/index.ts';
import type { StudyExam, StudyRevision, StudySubject, StudyTopic } from '../../types/study.ts';
import { DEFAULT_TIMEZONE, formatDateInTimezone, getZonedDateParts } from '../../lib/dateTime.ts';
import { detectScheduleConflicts } from '../../lib/calendarConflict.ts';
import {
  defaultStudyPlannerSettings,
  sanitizeStudyPlannerSettings,
  type AvailableStudyWindow,
  type PlannedStudySession,
  type ScheduleChangeRecord,
  type StudyPlannerSettings,
  type StudyPriority,
  type StudyTask,
} from '../../features/planner/types.ts';
import { generateStudyPlan } from '../../features/planner/generate-study-plan.ts';
import { suggestReschedule, type RescheduleSuggestion } from '../../features/planner/rescheduling.ts';
import { calculateDaysRemaining, isExamOverdue } from '../../features/planner/exam-types.ts';
import WeeklyStudyPlanner from './WeeklyStudyPlanner.tsx';
import PlannerSettingsPanel from './PlannerSettingsPanel.tsx';
import { FlowAutomationStudioPanel } from './FlowAutomationStudioPanel.tsx';

type PlannerSubTab = 'planner' | 'automations' | 'exams' | 'revision' | 'analytics' | 'reminders' | 'settings';

function getMondayOfWeek(d: Date): Date {
  const copy = new Date(d);
  const day = copy.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  copy.setDate(copy.getDate() + diff);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

export const SmartPlannerHubView: React.FC = () => {
  const { user, firebaseUser, settings, updateSettings, showToast } = useApp();
  const activeUid = firebaseUser?.uid || user?.id || 'usr_guest';
  const plannerStorageKey = `ff_study_planner_settings_${activeUid}`;
  const timezone = settings?.timezone || DEFAULT_TIMEZONE;

  const [subTab, setSubTab] = useState<PlannerSubTab>('planner');
  const [loading, setLoading] = useState(true);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [sessions, setSessions] = useState<FocusSession[]>([]);
  const [revisions, setRevisions] = useState<StudyRevision[]>([]);
  const [exams, setExams] = useState<StudyExam[]>([]);
  const [subjects, setSubjects] = useState<StudySubject[]>([]);
  const [topics, setTopics] = useState<StudyTopic[]>([]);
  const [timeBlocks, setTimeBlocks] = useState<TimeBlock[]>([]);
  const [, setSyncingTimeBlocks] = useState(false);
  const [failedSyncSessions, setFailedSyncSessions] = useState<PlannedStudySession[]>([]);
  const [lastSyncStats, setLastSyncStats] = useState<{
    synced: number;
    skipped: number;
    failed: number;
    conflicts: number;
  } | null>(null);

  const readPlannerSettings = (storageKey: string): StudyPlannerSettings => {
    if (settings?.studyPlannerSettings) {
      return sanitizeStudyPlannerSettings(settings.studyPlannerSettings);
    }
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) return sanitizeStudyPlannerSettings(JSON.parse(saved));
    } catch {
      // ignore storage errors
    }
    return { ...defaultStudyPlannerSettings };
  };

  const [plannerSettings, setPlannerSettings] = useState<StudyPlannerSettings>(() =>
    readPlannerSettings(plannerStorageKey)
  );

  useEffect(() => {
    setPlannerSettings(readPlannerSettings(plannerStorageKey));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plannerStorageKey, settings?.studyPlannerSettings]);

  const [weekStart, setWeekStart] = useState<Date>(() => getMondayOfWeek(new Date()));
  const [plannedSessions, setPlannedSessions] = useState<PlannedStudySession[]>([]);
  const [unscheduled, setUnscheduled] = useState<Array<{ taskId: string; reason: string }>>([]);
  const [changeHistory, setChangeHistory] = useState<ScheduleChangeRecord[]>([]);
  const [analyticsRangeDays, setAnalyticsRangeDays] = useState<7 | 30 | 90>(30);
  const [dismissedReminders, setDismissedReminders] = useState<Record<string, boolean>>({});

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [tRes, sRes, rRes, eRes, subRes, topRes, tbRes] = await Promise.all([
        api.getTasks().catch(() => []),
        api.getFocusSessions().catch(() => []),
        api.getStudyRevisions().catch(() => []),
        api.getStudyExams().catch(() => []),
        api.getStudySubjects().catch(() => []),
        api.getStudyTopics().catch(() => []),
        api.getTimeBlocks().catch(() => []),
      ]);
      setTasks(tRes || []);
      setSessions(sRes || []);
      setRevisions(rRes || []);
      setExams(eRes || []);
      setSubjects(subRes || []);
      setTopics(topRes || []);
      const blocks = Array.isArray(tbRes) ? tbRes : [];
      setTimeBlocks(blocks);

      // Hydrate previously persisted Smart Planner sessions from Firestore time_blocks
      const hydrated = blocks
        .filter((b) => typeof b.notes === 'string' && b.notes.includes('[smart-planner:'))
        .map((b): PlannedStudySession | null => {
          const match = b.notes?.match(/\[smart-planner:([^\]]+)\]/);
          const sessionId = match?.[1] || b.id;
          const baseDayMs = Date.parse(`${b.date}T00:00:00`);
          if (!Number.isFinite(baseDayMs)) return null;
          return {
            id: sessionId,
            taskId: b.taskId || sessionId,
            startAt: baseDayMs + b.startMinute * 60_000,
            endAt: baseDayMs + b.endMinute * 60_000,
            durationMinutes: Math.max(15, b.endMinute - b.startMinute),
            reason: 'Synced from Time Blocks',
            generated: true,
          };
        })
        .filter((s): s is PlannedStudySession => Boolean(s));

      if (hydrated.length > 0) {
        setPlannedSessions(hydrated);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const studyTasks: StudyTask[] = useMemo(() => {
    return tasks.map((t) => {
      const priority: StudyPriority =
        t.priority === 'high' ? 'high' : t.priority === 'low' ? 'low' : 'medium';
      const deadlineMs = t.dueDate ? Date.parse(`${t.dueDate}T23:59:59`) : undefined;
      return {
        id: t.id,
        title: t.title,
        subjectId: t.subjectCode || t.category,
        priority,
        estimatedMinutes: Math.max(15, (t.estimatedPomodoros || 1) * 25),
        deadline: deadlineMs && Number.isFinite(deadlineMs) ? deadlineMs : undefined,
        completed: t.status === 'completed',
        createdAt: Date.parse(t.createdAt) || Date.now(),
      };
    });
  }, [tasks]);

  const weekWindows: AvailableStudyWindow[] = useMemo(() => {
    return Array.from({ length: 7 }).map((_, idx) => {
      const day = new Date(weekStart.getTime() + idx * 86400000);
      const start = new Date(day);
      start.setHours(plannerSettings.preferredStartHour, 0, 0, 0);
      const end = new Date(day);
      end.setHours(Math.max(plannerSettings.preferredStartHour + 1, plannerSettings.preferredEndHour), 0, 0, 0);
      return { start: start.getTime(), end: end.getTime() };
    });
  }, [weekStart, plannerSettings.preferredStartHour, plannerSettings.preferredEndHour]);

  const syncPlannedSessionsToTimeBlocks = useCallback(
    async (sessionsToSync: PlannedStudySession[]) => {
      if (sessionsToSync.length === 0) {
        return { synced: 0, skipped: 0, failed: 0, conflicts: 0 };
      }
      setSyncingTimeBlocks(true);
      try {
        const existingMarkers = new Set(
          timeBlocks
            .map((b) => b.notes?.match(/\[smart-planner:([^\]]+)\]/)?.[1])
            .filter(Boolean)
        );
        const createdBlocks: TimeBlock[] = [];
        const failedList: PlannedStudySession[] = [];
        let skipped = 0;
        let conflicts = 0;

        for (const sess of sessionsToSync) {
          if (existingMarkers.has(sess.id)) {
            skipped += 1;
            continue;
          }
          const startD = new Date(sess.startAt);
          const endD = new Date(sess.endAt);
          const dateStr = formatDateInTimezone(startD, timezone);
          const startParts = getZonedDateParts(startD, timezone);
          const endParts = getZonedDateParts(endD, timezone);
          const startMinute = startParts.hour * 60 + startParts.minute;
          const endMinute = Math.max(startMinute + 15, endParts.hour * 60 + endParts.minute);

          const foundConflicts = detectScheduleConflicts({
            dateStr,
            startMinute,
            endMinute,
            timeBlocks: [...timeBlocks, ...createdBlocks],
            tasks,
          });
          if (foundConflicts.some((c) => c.kind === 'time_block_overlap')) {
            conflicts += 1;
          }

          const matchedTask = tasks.find((t) => t.id === sess.taskId);
          try {
            const created = await api.createTimeBlock({
              date: dateStr,
              title: matchedTask?.title || 'Planned Study Session',
              startMinute,
              endMinute,
              category: 'study',
              taskId: sess.taskId || null,
              completed: matchedTask?.status === 'completed',
              notes: `[smart-planner:${sess.id}]`,
            });
            createdBlocks.push(created);
          } catch {
            failedList.push(sess);
          }
        }
        if (createdBlocks.length > 0) {
          setTimeBlocks((prev) => [...prev, ...createdBlocks]);
        }
        setFailedSyncSessions(failedList);
        const stats = {
          synced: createdBlocks.length,
          skipped,
          failed: failedList.length,
          conflicts,
        };
        setLastSyncStats(stats);
        return stats;
      } finally {
        setSyncingTimeBlocks(false);
      }
    },
    [timeBlocks, tasks, timezone]
  );

  const runAutoPlan = useCallback(async () => {
    const locked = plannedSessions.filter((s) => s.locked);
    const result = generateStudyPlan({
      tasks: studyTasks,
      windows: weekWindows,
      settings: plannerSettings,
      now: Date.now(),
      lockedSessions: locked,
      timezone,
    });
    setPlannedSessions(result.sessions);
    setUnscheduled(result.unscheduled);
    const stats = await syncPlannedSessionsToTimeBlocks(result.sessions);
    if (stats.failed > 0) {
      showToast(
        `Generated ${result.sessions.length} session(s): ${stats.synced} synced, ${stats.failed} failed (use Retry Sync).`,
        'error'
      );
    } else if (stats.conflicts > 0) {
      showToast(
        `Synced ${stats.synced} session(s) (${stats.skipped} already synced, ${stats.conflicts} time conflict(s) detected).`,
        'info'
      );
    } else {
      showToast(
        `Generated ${result.sessions.length} session(s) · ${stats.synced} synced, ${stats.skipped} skipped`,
        'success'
      );
    }
  }, [plannedSessions, studyTasks, weekWindows, plannerSettings, timezone, showToast, syncPlannedSessionsToTimeBlocks]);

  useEffect(() => {
    if (!loading && plannerSettings.autoSchedule && plannedSessions.length === 0 && studyTasks.length > 0) {
      const result = generateStudyPlan({
        tasks: studyTasks,
        windows: weekWindows,
        settings: plannerSettings,
        now: Date.now(),
        timezone,
      });
      setPlannedSessions(result.sessions);
      setUnscheduled(result.unscheduled);
    }
  }, [loading, plannerSettings, plannedSessions.length, studyTasks, weekWindows, timezone]);

  const handleUpdateSettings = (next: StudyPlannerSettings) => {
    const clean = sanitizeStudyPlannerSettings(next);
    setPlannerSettings(clean);
    try {
      localStorage.setItem(plannerStorageKey, JSON.stringify(clean));
    } catch {
      // ignore storage write errors
    }
    void updateSettings({ studyPlannerSettings: clean }, { silent: true }).catch(() => { });
    showToast('Planner settings saved', 'success');
  };

  const handleToggleLockSession = (sessionId: string) => {
    setPlannedSessions((prev) =>
      prev.map((s) => (s.id === sessionId ? { ...s, locked: !s.locked } : s))
    );
  };

  const handleMoveSessionNextDay = (sessionId: string) => {
    const target = plannedSessions.find((s) => s.id === sessionId && !s.locked);
    if (!target) return;
    const newStart = target.startAt + 86400000;
    const newEnd = target.endAt + 86400000;
    setPlannedSessions((prev) =>
      prev.map((s) =>
        s.id === sessionId ? { ...s, startAt: newStart, endAt: newEnd, generated: false } : s
      )
    );
    setChangeHistory((h) => [
      {
        id: `chg_${Date.now().toString(36)}`,
        taskId: target.taskId,
        originalStartAt: target.startAt,
        newStartAt: newStart,
        reason: 'Manual +1 day reschedule',
        source: 'manual_edit',
        timestamp: Date.now(),
      },
      ...h.slice(0, 29),
    ]);
    showToast('Session moved +1 day', 'success');
  };

  const handleMoveSessionToDay = (sessionId: string, targetDayKey: string) => {
    const [ty, tm, td] = targetDayKey.split('-').map(Number);
    if (!ty || !tm || !td) return;
    const target = plannedSessions.find((s) => s.id === sessionId && !s.locked);
    if (!target) return;
    const oldStart = new Date(target.startAt);
    const nextStartDate = new Date(oldStart);
    nextStartDate.setFullYear(ty, tm - 1, td);
    const deltaMs = nextStartDate.getTime() - target.startAt;
    if (deltaMs === 0) return;
    const newStart = nextStartDate.getTime();
    const newEnd = target.endAt + deltaMs;
    setPlannedSessions((prev) =>
      prev.map((s) =>
        s.id === sessionId ? { ...s, startAt: newStart, endAt: newEnd, generated: false } : s
      )
    );
    setChangeHistory((h) => [
      {
        id: `chg_${Date.now().toString(36)}`,
        taskId: target.taskId,
        originalStartAt: target.startAt,
        newStartAt: newStart,
        reason: `Dragged to ${targetDayKey}`,
        source: 'manual_edit',
        timestamp: Date.now(),
      },
      ...h.slice(0, 29),
    ]);
    showToast(`Session rescheduled to ${targetDayKey}`, 'success');
  };

  // Missed session assisted reschedule suggestions
  const rescheduleSuggestions: RescheduleSuggestion[] = useMemo(() => {
    const now = Date.now();
    const taskMap = new Map(studyTasks.map((t) => [t.id, t]));
    const out: RescheduleSuggestion[] = [];
    for (const s of plannedSessions) {
      if (s.endAt >= now || s.locked) continue;
      const task = taskMap.get(s.taskId);
      if (!task || task.completed) continue;
      const sug = suggestReschedule(task, s, weekWindows, plannedSessions, now, true);
      if (sug) out.push(sug);
    }
    return out;
  }, [plannedSessions, studyTasks, weekWindows]);

  const handleAcceptReschedule = (sug: RescheduleSuggestion) => {
    setPlannedSessions((prev) =>
      prev.map((s) =>
        s.taskId === sug.taskId && s.startAt === sug.previousStartAt
          ? { ...s, startAt: sug.suggestedStartAt, endAt: sug.suggestedEndAt, generated: false }
          : s
      )
    );
    setChangeHistory((h) => [
      {
        id: `chg_${Date.now().toString(36)}`,
        taskId: sug.taskId,
        originalStartAt: sug.previousStartAt,
        newStartAt: sug.suggestedStartAt,
        reason: sug.reason,
        source: 'assisted_reschedule',
        timestamp: Date.now(),
      },
      ...h.slice(0, 29),
    ]);
    showToast('Accepted reschedule suggestion', 'success');
  };

  // Analytics calculations (excluding incomplete/cancelled sessions)
  const analyticsData = useMemo(() => {
    const cutoff = Date.now() - analyticsRangeDays * 86400000;
    const validSessions = sessions.filter(
      (s) => s.completed && Date.parse(s.startedAt) >= cutoff
    );
    const totalMinutes = validSessions.reduce((acc, s) => acc + Math.max(0, s.durationMinutes || 0), 0);
    const bySubject = new Map<string, number>();
    for (const s of validSessions) {
      const code = s.subjectCode || 'General';
      bySubject.set(code, (bySubject.get(code) || 0) + (s.durationMinutes || 0));
    }
    const completedTasks = tasks.filter((t) => t.status === 'completed').length;
    const pendingTasks = tasks.filter((t) => t.status !== 'completed').length;
    const masteredTopics = topics.filter((t) => t.theory && t.practice).length;

    return {
      totalHours: Math.round((totalMinutes / 60) * 10) / 10,
      sessionCount: validSessions.length,
      completedTasks,
      pendingTasks,
      masteredTopics,
      subjectRows: Array.from(bySubject.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6),
    };
  }, [sessions, tasks, topics, analyticsRangeDays]);

  const todayKey = formatDateInTimezone(new Date(), timezone);
  const dueRevisions = useMemo(
    () => revisions.filter((r) => r.status !== 'mastered' && r.nextRevisionAt <= todayKey),
    [revisions, todayKey]
  );

  // Rule-based reminders (never duplicates completed tasks)
  const smartReminders = useMemo(() => {
    const list: Array<{ id: string; title: string; detail: string; kind: string }> = [];
    for (const t of tasks) {
      if (t.status === 'completed' || !t.dueDate) continue;
      if (t.dueDate <= todayKey) {
        list.push({
          id: `rem_task_${t.id}`,
          title: `Task Due: ${t.title}`,
          detail: `Due ${t.dueDate} · Priority ${t.priority}`,
          kind: 'deadline',
        });
      }
    }
    for (const r of dueRevisions.slice(0, 5)) {
      list.push({
        id: `rem_rev_${r.id}`,
        title: `Revision Due: ${r.topicTitle}`,
        detail: `${r.subjectCode} · Scheduled ${r.nextRevisionAt}`,
        kind: 'revision',
      });
    }
    for (const ex of exams) {
      const examMs = Date.parse(ex.examDate);
      if (Number.isFinite(examMs) && !isExamOverdue(examMs, Date.now(), timezone)) {
        const days = calculateDaysRemaining(examMs, Date.now(), timezone);
        if (days <= 14) {
          list.push({
            id: `rem_exam_${ex.id}`,
            title: `Upcoming Exam: ${ex.title}`,
            detail: `${days} day(s) remaining`,
            kind: 'exam',
          });
        }
      }
    }
    return list.filter((item) => !dismissedReminders[item.id]);
  }, [tasks, dueRevisions, exams, todayKey, timezone, dismissedReminders]);

  return (
    <div className="space-y-5">
      {/* Header & Sub-Navigation */}
      <div className="p-4 rounded-2xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-indigo-400" />
            <h2 className="text-lg font-bold text-[var(--ff-text-primary)]">
              Smart Study Planner &amp; Automation
            </h2>
          </div>
          <p className="text-xs text-[var(--ff-text-muted)] mt-0.5">
            100% deterministic, AI-free rule-based planning, spaced repetition, exam countdowns &amp; analytics.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 bg-[var(--ff-surface-muted)] p-1 rounded-xl border border-[var(--ff-border-color)]">
          {(
            [
              { id: 'planner', label: 'Weekly Planner', icon: CalendarDays },
              { id: 'automations', label: 'Flow Studio', icon: GitBranch },
              { id: 'exams', label: `Exams (${exams.length})`, icon: GraduationCap },
              { id: 'revision', label: `Revision (${dueRevisions.length})`, icon: RefreshCw },
              { id: 'analytics', label: 'Analytics', icon: BarChart3 },
              { id: 'reminders', label: `Reminders (${smartReminders.length})`, icon: Bell },
              { id: 'settings', label: 'Settings', icon: Settings2 },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${active
                    ? 'bg-[var(--ff-accent)] text-white shadow-xs'
                    : 'text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)]'
                  }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Sub-tab 1: Weekly Planner + Assisted Rescheduling */}
      {subTab === 'planner' && (
        <div className="space-y-4">
          <WeeklyStudyPlanner
            weekStartDate={weekStart}
            onPrevWeek={() => setWeekStart((d) => new Date(d.getTime() - 7 * 86400000))}
            onNextWeek={() => setWeekStart((d) => new Date(d.getTime() + 7 * 86400000))}
            onGeneratePlan={runAutoPlan}
            sessions={plannedSessions}
            tasks={studyTasks}
            unscheduled={unscheduled}
            onToggleLockSession={handleToggleLockSession}
            onMoveSessionNextDay={handleMoveSessionNextDay}
            onMoveSessionToDay={handleMoveSessionToDay}
            timezone={timezone}
          />

          {rescheduleSuggestions.length > 0 && (
            <div className="p-4 rounded-2xl bg-[var(--ff-surface-card)] border border-amber-500/30 space-y-2.5">
              <h3 className="text-xs font-bold text-amber-400">
                Assisted Reschedule Suggestions ({rescheduleSuggestions.length})
              </h3>
              {rescheduleSuggestions.map((sug) => {
                const task = studyTasks.find((t) => t.id === sug.taskId);
                return (
                  <div
                    key={`${sug.taskId}-${sug.previousStartAt}`}
                    className="p-3 rounded-xl bg-[var(--ff-surface-muted)] flex items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-[var(--ff-text-primary)]">
                        {task?.title || sug.taskId}
                      </div>
                      <div className="text-[11px] text-[var(--ff-text-muted)]">
                        Move to {new Date(sug.suggestedStartAt).toLocaleString()} · {sug.reason}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleAcceptReschedule(sug)}
                      className="px-3 py-1.5 rounded-xl bg-[var(--ff-accent)] text-white font-semibold shrink-0"
                    >
                      Approve
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {changeHistory.length > 0 && (
            <div className="p-4 rounded-2xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] space-y-2">
              <h3 className="text-xs font-bold text-[var(--ff-text-primary)]">Schedule Change History</h3>
              {changeHistory.slice(0, 5).map((ch) => (
                <div key={ch.id} className="text-[11px] text-[var(--ff-text-muted)]">
                  • {ch.source}: {new Date(ch.originalStartAt).toLocaleDateString()} →{' '}
                  {new Date(ch.newStartAt).toLocaleDateString()} ({ch.reason})
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Sub-tab 2: Exams Countdown */}
      {subTab === 'exams' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {exams.length === 0 ? (
            <div className="col-span-full p-8 rounded-2xl border border-dashed border-[var(--ff-border-color)] text-center text-xs text-[var(--ff-text-muted)]">
              No exams scheduled yet. Add exams in Study OS to track syllabus countdowns here.
            </div>
          ) : (
            exams.map((ex) => {
              const examMs = Date.parse(ex.examDate);
              const overdue = Number.isFinite(examMs) && isExamOverdue(examMs, Date.now(), timezone);
              const daysLeft = Number.isFinite(examMs) ? calculateDaysRemaining(examMs, Date.now(), timezone) : 0;
              const examCodes = Array.isArray(ex.subjectIds) ? ex.subjectIds : [];
              const subTopics = topics.filter((t) => examCodes.includes(t.subjectCode));
              const doneCount = subTopics.filter((t) => t.theory && t.practice).length;
              const pct = subTopics.length > 0 ? Math.round((doneCount / subTopics.length) * 100) : 0;
              return (
                <div
                  key={ex.id}
                  className="p-4 rounded-2xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-[var(--ff-text-primary)]">{ex.title}</span>
                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${overdue
                          ? 'bg-rose-500/15 text-rose-400'
                          : 'bg-indigo-500/15 text-indigo-300'
                        }`}
                    >
                      {overdue ? 'Completed / Past' : `${daysLeft}d left`}
                    </span>
                  </div>
                  <div className="text-xs text-[var(--ff-text-muted)]">
                    {examCodes.join(', ') || 'General'} · {ex.examDate}
                  </div>
                  <div className="h-2 rounded-full bg-[var(--ff-surface-muted)] overflow-hidden">
                    <div className="h-full bg-[var(--ff-accent)]" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="text-[11px] text-[var(--ff-text-muted)]">
                    Syllabus: {doneCount}/{subTopics.length} topics ({pct}%)
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Sub-tab 3: Spaced Repetition Revision Dashboard */}
      {subTab === 'revision' && (
        <div className="p-4 rounded-2xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] space-y-3">
          <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">
            Spaced Repetition Queue ({dueRevisions.length} due)
          </h3>
          {dueRevisions.length === 0 ? (
            <div className="text-xs text-[var(--ff-text-muted)] py-6 text-center">
              All caught up! No revisions due today.
            </div>
          ) : (
            <div className="space-y-2.5">
              {dueRevisions.map((rev) => (
                <div
                  key={rev.id}
                  className="p-3 rounded-xl bg-[var(--ff-surface-muted)] flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div>
                    <div className="text-xs font-bold text-[var(--ff-text-primary)]">
                      {rev.topicTitle}
                    </div>
                    <div className="text-[11px] text-[var(--ff-text-muted)]">
                      {rev.subjectCode} · Due {rev.nextRevisionAt} · Rep #{rev.repetition}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {(['hard', 'medium', 'easy'] as const).map((rating) => (
                      <button
                        key={rating}
                        type="button"
                        onClick={async () => {
                          await api.recordStudyRecall(rev.id, rating);
                          showToast(`Recorded "${rating}" recall for ${rev.topicTitle}`, 'success');
                          void loadAll();
                        }}
                        className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] hover:border-[var(--ff-accent)] capitalize"
                      >
                        {rating}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Sub-tab 4: Deterministic Study Analytics */}
      {subTab === 'analytics' && (
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            {([7, 30, 90] as const).map((days) => (
              <button
                key={days}
                type="button"
                onClick={() => setAnalyticsRangeDays(days)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border ${analyticsRangeDays === days
                    ? 'bg-[var(--ff-accent)] text-white border-[var(--ff-accent)]'
                    : 'bg-[var(--ff-surface-card)] text-[var(--ff-text-muted)] border-[var(--ff-border-color)]'
                  }`}
              >
                Last {days} days
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-4 rounded-2xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)]">
              <div className="text-xs text-[var(--ff-text-muted)]">Verified Study Hours</div>
              <div className="text-2xl font-extrabold text-[var(--ff-text-primary)] mt-1">
                {analyticsData.totalHours}h
              </div>
            </div>
            <div className="p-4 rounded-2xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)]">
              <div className="text-xs text-[var(--ff-text-muted)]">Focus Sessions</div>
              <div className="text-2xl font-extrabold text-[var(--ff-text-primary)] mt-1">
                {analyticsData.sessionCount}
              </div>
            </div>
            <div className="p-4 rounded-2xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)]">
              <div className="text-xs text-[var(--ff-text-muted)]">Tasks Completed</div>
              <div className="text-2xl font-extrabold text-emerald-400 mt-1">
                {analyticsData.completedTasks}
              </div>
            </div>
            <div className="p-4 rounded-2xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)]">
              <div className="text-xs text-[var(--ff-text-muted)]">Topics Mastered</div>
              <div className="text-2xl font-extrabold text-indigo-400 mt-1">
                {analyticsData.masteredTopics}
              </div>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] space-y-2.5">
            <h3 className="text-xs font-bold text-[var(--ff-text-primary)]">
              Subject-Wise Verified Time Distribution
            </h3>
            {analyticsData.subjectRows.length === 0 ? (
              <div className="text-xs text-[var(--ff-text-muted)]">
                No completed focus sessions in the last {analyticsRangeDays} days.
              </div>
            ) : (
              analyticsData.subjectRows.map(([code, mins]) => {
                const sub = subjects.find((s) => s.code === code);
                return (
                  <div key={code} className="flex items-center justify-between text-xs">
                    <span>{sub?.name || code}</span>
                    <span className="font-mono font-bold">
                      {Math.round((mins / 60) * 10) / 10}h ({mins}m)
                    </span>
                  </div>
                );
              })
            )}
            <p className="text-[10px] text-[var(--ff-text-muted)] pt-2 border-t border-[var(--ff-border-color)]">
              Accuracy note: Cancelled and incomplete focus sessions are excluded. Only verified session durations are counted.
            </p>
          </div>
        </div>
      )}

      {/* Sub-tab 5: Rule-Based Smart Reminders */}
      {subTab === 'reminders' && (
        <div className="p-4 rounded-2xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] space-y-2.5">
          <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">
            Rule-Based Study Reminders
          </h3>
          {smartReminders.length === 0 ? (
            <div className="text-xs text-[var(--ff-text-muted)] py-6 text-center">
              No active reminders right now.
            </div>
          ) : (
            smartReminders.map((rem) => (
              <div
                key={rem.id}
                className="p-3 rounded-xl bg-[var(--ff-surface-muted)] flex items-center justify-between gap-2 text-xs"
              >
                <div>
                  <div className="font-semibold text-[var(--ff-text-primary)]">{rem.title}</div>
                  <div className="text-[11px] text-[var(--ff-text-muted)]">{rem.detail}</div>
                </div>
                <button
                  type="button"
                  onClick={() => setDismissedReminders((prev) => ({ ...prev, [rem.id]: true }))}
                  className="px-2.5 py-1 rounded-lg bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] text-[11px]"
                >
                  Dismiss
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {/* Sub-tab 6: Planner Settings */}
      {subTab === 'settings' && (
        <PlannerSettingsPanel value={plannerSettings} onChange={handleUpdateSettings} />
      )}

      {/* Sub-tab 7: Flow Automation Studio */}
      {subTab === 'automations' && <FlowAutomationStudioPanel />}
    </div>
  );
};

export default SmartPlannerHubView;
