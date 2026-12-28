import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CalendarClock,
  CheckSquare,
  GraduationCap,
  Plus,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { StudySubject, StudyTopic } from '../../../types/study.ts';
import {
  addUnexpectedExtraClass,
  applyClassDelayOrEarlyFinish,
  formatMinuteToTime,
  resolveCollegeDaySchedule,
  type ClassType,
  type CollegeAvailabilityStatus,
  type CollegeExceptionType,
  type CollegeScheduleBlock,
  type CollegeScheduleConfig,
  type PeriodKind,
  type WeekParity,
  type WeekdayIndex,
} from '../engine/collegeScheduleEngine.ts';
import {
  buildSubjectWiseSchedule,
  suggestAfterClassRevision,
  suggestBeforeClassPreparation,
} from '../engine/classAwareAcademicEngine.ts';
import {
  replaceClassOccurrence,
  rescheduleClassOccurrence,
  type RescheduleScope,
} from '../engine/classReschedulingEngine.ts';
import { ClassOutcomePanel } from './ClassOutcomePanel.tsx';
import { TimetableImporterPanel } from './TimetableImporterPanel.tsx';

interface CollegeSchedulePanelProps {
  uid?: string | null;
  config: CollegeScheduleConfig;
  availability: CollegeAvailabilityStatus;
  studySubjects?: readonly StudySubject[];
  studyTopics?: readonly StudyTopic[];
  onUpdateConfig: (next: CollegeScheduleConfig) => void;
}

const WEEKDAY_LABELS: ReadonlyArray<{ idx: WeekdayIndex; short: string; full: string }> = [
  { idx: 1, short: 'Mon', full: 'Monday' },
  { idx: 2, short: 'Tue', full: 'Tuesday' },
  { idx: 3, short: 'Wed', full: 'Wednesday' },
  { idx: 4, short: 'Thu', full: 'Thursday' },
  { idx: 5, short: 'Fri', full: 'Friday' },
  { idx: 6, short: 'Sat', full: 'Saturday' },
  { idx: 0, short: 'Sun', full: 'Sunday' },
];

const PERIOD_KIND_LABELS: Record<PeriodKind, string> = {
  college_class: 'College Class (Hard Busy)',
  lunch_break: 'Lunch Break',
  free_period: 'Free Period',
  commute: 'Commute (Hard Busy)',
  personal_time: 'Personal Time',
};

const CLASS_TYPE_LABELS: Record<ClassType, string> = {
  lecture: 'Lecture',
  practical: 'Practical',
  lab: 'Lab',
  seminar: 'Seminar',
  tutorial: 'Tutorial',
};

const EXCEPTION_TYPE_LABELS: Record<CollegeExceptionType, string> = {
  cancelled_class: 'Cancelled Class',
  extra_class: 'Extra Class',
  extended_class: 'Extended Class',
  finished_early: 'Finished Early',
  holiday: 'College Holiday',
  exam_schedule: 'Exam Schedule',
  changed_timetable: 'Changed Timetable',
  semester_break: 'Semester Break',
  special_event: 'Special College Event',
};

export const CollegeSchedulePanel: React.FC<CollegeSchedulePanelProps> = ({
  uid,
  config,
  availability,
  studySubjects = [],
  studyTopics = [],
  onUpdateConfig,
}) => {
  const [selectedWeekday, setSelectedWeekday] = useState<WeekdayIndex>(1);
  const [blockTitle, setBlockTitle] = useState('');
  const [blockKind, setBlockKind] = useState<PeriodKind>('college_class');
  const [blockClassType, setBlockClassType] = useState<ClassType>('lecture');
  const [blockTeacher, setBlockTeacher] = useState('');
  const [blockRoom, setBlockRoom] = useState('');
  const [blockSubjectCode, setBlockSubjectCode] = useState('');
  const [blockWeekParity, setBlockWeekParity] = useState<WeekParity>('all');
  const [blockStart, setBlockStart] = useState('10:00');
  const [blockEnd, setBlockEnd] = useState('11:00');
  const [blockAllowMissions, setBlockAllowMissions] = useState(false);

  const [holidayDate, setHolidayDate] = useState('');
  const [holidayReason, setHolidayReason] = useState('');

  const [examDate, setExamDate] = useState('');
  const [examTitle, setExamTitle] = useState('');
  const [examStart, setExamStart] = useState('10:00');
  const [examEnd, setExamEnd] = useState('13:00');

  const [exceptionDate, setExceptionDate] = useState('');
  const [exceptionType, setExceptionType] = useState<CollegeExceptionType>('cancelled_class');
  const [exceptionTargetBlockId, setExceptionTargetBlockId] = useState('');
  const [exceptionExpiresAt, setExceptionExpiresAt] = useState('');
  const [exceptionStart, setExceptionStart] = useState('14:00');
  const [exceptionEnd, setExceptionEnd] = useState('15:30');
  const [exceptionNote, setExceptionNote] = useState('');
  const [extraClassTitle, setExtraClassTitle] = useState('');
  const [extraClassStart, setExtraClassStart] = useState('16:30');
  const [extraClassEnd, setExtraClassEnd] = useState('17:30');
  const [scheduleNotice, setScheduleNotice] = useState<string | null>(null);
  const [reschedBlockId, setReschedBlockId] = useState('');
  const [reschedScope, setReschedScope] = useState<RescheduleScope>('today_only');
  const [reschedDate, setReschedDate] = useState('');
  const [reschedStart, setReschedStart] = useState('15:00');
  const [reschedEnd, setReschedEnd] = useState('16:00');
  const [reschedReplaceSubject, setReschedReplaceSubject] = useState('');
  const [reschedRoom, setReschedRoom] = useState('');
  const [reschedMode, setReschedMode] = useState<'offline' | 'online' | 'hybrid'>('offline');
  const [reschedConfirmPerm, setReschedConfirmPerm] = useState(false);

  const [now, setNow] = useState<Date>(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const todayResolved = useMemo(
    () => resolveCollegeDaySchedule(config, now, uid || 'guest'),
    [config, now, uid]
  );

  const subjectSchedule = useMemo(
    () => buildSubjectWiseSchedule(config),
    [config]
  );

  const beforePrep = useMemo(
    () =>
      suggestBeforeClassPreparation({
        config,
        studyTopics,
        now,
        uid: uid || 'guest',
      }),
    [config, studyTopics, now, uid]
  );

  const afterRevisions = useMemo(
    () =>
      suggestAfterClassRevision({
        config,
        studyTopics,
        now,
        uid: uid || 'guest',
      }),
    [config, studyTopics, now, uid]
  );

  const daySchedule = config.weekdaySchedules[selectedWeekday];

  const commit = (patch: Partial<CollegeScheduleConfig>) => {
    onUpdateConfig({
      ...config,
      ...patch,
      version: (config.version || 1) + 1,
      updatedAt: new Date().toISOString(),
    });
  };

  const toggleActiveWeekday = (day: WeekdayIndex) => {
    const exists = config.activeWeekdays.includes(day);
    const nextDays = exists
      ? config.activeWeekdays.filter((d) => d !== day)
      : [...config.activeWeekdays, day].sort((a, b) => a - b);
    commit({
      activeWeekdays: nextDays,
      weekdaySchedules: {
        ...config.weekdaySchedules,
        [day]: {
          ...config.weekdaySchedules[day],
          enabled: !exists,
        },
      },
    });
  };

  const updateDayField = (patch: Partial<typeof daySchedule>) => {
    commit({
      weekdaySchedules: {
        ...config.weekdaySchedules,
        [selectedWeekday]: {
          ...daySchedule,
          ...patch,
        },
      },
    });
  };

  const handleAddBlock = (e: React.FormEvent) => {
    e.preventDefault();
    if (!blockTitle.trim()) return;
    const isHard = blockKind === 'college_class' || blockKind === 'commute';
    const nextBlock: CollegeScheduleBlock = {
      id: `blk_${Date.now().toString(36)}`,
      title: blockTitle.trim(),
      subjectName: blockKind === 'college_class' ? blockTitle.trim() : undefined,
      kind: blockKind,
      classType: blockKind === 'college_class' ? blockClassType : undefined,
      teacherName: blockTeacher.trim() || undefined,
      room: blockRoom.trim() || undefined,
      linkedSubjectCode: blockSubjectCode.trim() || undefined,
      weekParity: config.weekCycleEnabled ? blockWeekParity : 'all',
      startTime: blockStart,
      endTime: blockEnd,
      allowMissions: isHard ? false : blockAllowMissions,
    };
    updateDayField({
      blocks: [...daySchedule.blocks, nextBlock].sort((a, b) =>
        a.startTime.localeCompare(b.startTime)
      ),
    });
    setBlockTitle('');
    setBlockTeacher('');
    setBlockRoom('');
  };

  const handleDeleteBlock = (blockId: string) => {
    updateDayField({
      blocks: daySchedule.blocks.filter((b) => b.id !== blockId),
    });
  };

  const handleToggleBlockMissions = (blockId: string) => {
    updateDayField({
      blocks: daySchedule.blocks.map((b) =>
        b.id === blockId && b.kind !== 'college_class' && b.kind !== 'commute'
          ? { ...b, allowMissions: !b.allowMissions }
          : b
      ),
    });
  };

  const handleToggleAttended = (deterministicId: string) => {
    const existing = config.completedClassAttendedIds?.[todayResolved.dateStr] ?? [];
    const nextForDay = existing.includes(deterministicId)
      ? existing.filter((id) => id !== deterministicId)
      : [...existing, deterministicId];
    commit({
      completedClassAttendedIds: {
        ...(config.completedClassAttendedIds ?? {}),
        [todayResolved.dateStr]: nextForDay,
      },
    });
  };

  const handleQuickCancelToday = (sourceBlockId: string, title: string) => {
    commit({
      exceptions: [
        ...config.exceptions,
        {
          id: `exc_${Date.now().toString(36)}`,
          date: todayResolved.dateStr,
          expiresAtDate: todayResolved.dateStr,
          type: 'cancelled_class',
          targetBlockId: sourceBlockId,
          note: `Cancelled ${title}`,
          updatedAt: new Date().toISOString(),
        },
      ],
    });
  };

  const handleAddHoliday = (e: React.FormEvent) => {
    e.preventDefault();
    if (!holidayDate) return;
    commit({
      holidays: [
        ...config.holidays,
        {
          id: `hol_${Date.now().toString(36)}`,
          date: holidayDate,
          reason: holidayReason.trim() || 'College Holiday',
          kind: 'holiday',
        },
      ],
    });
    setHolidayDate('');
    setHolidayReason('');
  };

  const handleAddExamDay = (e: React.FormEvent) => {
    e.preventDefault();
    if (!examDate || !examTitle.trim()) return;
    commit({
      examDays: [
        ...config.examDays,
        {
          id: `exam_${Date.now().toString(36)}`,
          date: examDate,
          title: examTitle.trim(),
          blocks: [
            {
              id: `exam_blk_${Date.now().toString(36)}`,
              title: examTitle.trim(),
              kind: 'college_class',
              startTime: examStart,
              endTime: examEnd,
              allowMissions: false,
            },
          ],
        },
      ],
    });
    setExamDate('');
    setExamTitle('');
  };

  const handleAddException = (e: React.FormEvent) => {
    e.preventDefault();
    if (!exceptionDate) return;
    const needsBlock =
      exceptionType === 'extra_class' || exceptionType === 'special_event';
    commit({
      exceptions: [
        ...config.exceptions,
        {
          id: `exc_${Date.now().toString(36)}`,
          date: exceptionDate,
          expiresAtDate: exceptionExpiresAt || undefined,
          type: exceptionType,
          targetBlockId:
            exceptionType === 'cancelled_class' && exceptionTargetBlockId
              ? exceptionTargetBlockId
              : undefined,
          block: needsBlock
            ? {
                id: `exc_blk_${Date.now().toString(36)}`,
                title: exceptionNote.trim() || EXCEPTION_TYPE_LABELS[exceptionType],
                kind: 'college_class',
                startTime: exceptionStart,
                endTime: exceptionEnd,
                allowMissions: false,
              }
            : undefined,
          note: exceptionNote.trim() || undefined,
          updatedAt: new Date().toISOString(),
        },
      ],
    });
    setExceptionDate('');
    setExceptionExpiresAt('');
    setExceptionNote('');
  };

  const attendedToday = new Set(
    config.completedClassAttendedIds?.[todayResolved.dateStr] ?? []
  );

  return (
    <div className="space-y-5">
      {/* Header & Master Toggle */}
      <section className="rounded-2xl border border-indigo-400/25 bg-slate-950/75 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <GraduationCap className="h-5 w-5 text-indigo-300" />
            <div>
              <h2 className="font-mono text-xs font-extrabold uppercase tracking-[0.18em] text-indigo-100">
                College Schedule &amp; Class-Aware Academic Engine
              </h2>
              <p className="text-xs text-slate-400">
                Subject-based timetable with Week A/B rotation, Study OS topic links, and hard college/commute protection.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {config.enabled && (
              <button
                type="button"
                onClick={() => commit({ collegeModePaused: !config.collegeModePaused })}
                className={`cursor-pointer rounded-xl px-3 py-2 font-mono text-xs font-bold uppercase transition ${
                  config.collegeModePaused
                    ? 'bg-emerald-500 text-slate-950'
                    : 'border border-amber-400/40 bg-amber-500/15 text-amber-100 hover:bg-amber-500/25'
                }`}
              >
                {config.collegeModePaused ? 'Resume College Mode' : 'Pause College Mode'}
              </button>
            )}
            <button
              type="button"
              onClick={() => commit({ enabled: !config.enabled })}
              className={`cursor-pointer rounded-xl px-3.5 py-2 font-mono text-xs font-bold uppercase transition ${
                config.enabled
                  ? 'bg-indigo-500 text-white shadow-sm shadow-indigo-500/30'
                  : 'border border-white/15 bg-slate-900 text-slate-300 hover:border-indigo-300/40'
              }`}
            >
              {config.enabled ? 'College Schedule: Enabled' : 'College Schedule: Disabled'}
            </button>
          </div>
        </div>

        {/* Live Status & Next Available Mission Time */}
        <div
          className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs ${
            availability.isCollegeModeActive
              ? 'border-amber-400/40 bg-amber-500/10 text-amber-100'
              : 'border-emerald-400/30 bg-emerald-500/10 text-emerald-100'
          }`}
        >
          <div className="flex items-center gap-2">
            {availability.isCollegeModeActive ? (
              <ShieldAlert className="h-4 w-4 text-amber-300 shrink-0" />
            ) : (
              <CalendarClock className="h-4 w-4 text-emerald-300 shrink-0" />
            )}
            <span>{availability.reason}</span>
          </div>
          <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] font-bold">
            {availability.nextClassBlock && availability.minutesUntilNextClass !== null && (
              <span className="rounded bg-cyan-500/20 px-2 py-0.5 text-cyan-100">
                Next Class: {availability.nextClassBlock.subjectName || availability.nextClassBlock.title} in {availability.minutesUntilNextClass}m
              </span>
            )}
            {config.weekCycleEnabled && (
              <span className="rounded bg-indigo-500/20 px-2 py-0.5 text-indigo-200">
                {todayResolved.weekParity === 'week_a' ? 'Week A' : 'Week B'}
              </span>
            )}
            {availability.nextAvailableAtLabel && (
              <span>Next mission slot: {availability.nextAvailableAtLabel}</span>
            )}
          </div>
        </div>

        {todayResolved.hasContradiction && todayResolved.contradictionDetails && (
          <div className="rounded-xl border border-rose-400/35 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-100">
            <strong>Timetable Conflict Guard:</strong> {todayResolved.contradictionDetails}
          </div>
        )}

        {/* College Name, Timezone, Semester Dates & Week A/B + Prep/Revision Toggles */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <label className="space-y-1 text-[11px] text-slate-300">
            <span className="font-mono uppercase text-[10px] text-slate-400">College Name (Optional)</span>
            <input
              type="text"
              value={config.collegeName || ''}
              onChange={(e) => commit({ collegeName: e.target.value })}
              placeholder="e.g. Engineering Campus"
              className="w-full rounded-lg border border-white/12 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
            />
          </label>
          <label className="space-y-1 text-[11px] text-slate-300">
            <span className="font-mono uppercase text-[10px] text-slate-400">Timezone</span>
            <input
              type="text"
              value={config.timezone}
              onChange={(e) => commit({ timezone: e.target.value })}
              className="w-full rounded-lg border border-white/12 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
            />
          </label>
          <label className="space-y-1 text-[11px] text-slate-300">
            <span className="font-mono uppercase text-[10px] text-slate-400">Semester Start</span>
            <input
              type="date"
              value={config.semester?.startDate || ''}
              onChange={(e) =>
                commit({
                  semester: { ...config.semester, startDate: e.target.value || undefined },
                })
              }
              className="w-full rounded-lg border border-white/12 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
            />
          </label>
          <label className="space-y-1 text-[11px] text-slate-300">
            <span className="font-mono uppercase text-[10px] text-slate-400">Semester End</span>
            <input
              type="date"
              value={config.semester?.endDate || ''}
              onChange={(e) =>
                commit({
                  semester: { ...config.semester, endDate: e.target.value || undefined },
                })
              }
              className="w-full rounded-lg border border-white/12 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
            />
          </label>
        </div>

        {/* Week A/B Switching & Study Prep/Revision Controls */}
        <div className="flex flex-wrap items-center gap-4 border-t border-white/8 pt-3 text-xs text-slate-300">
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(config.weekCycleEnabled)}
              onChange={(e) => commit({ weekCycleEnabled: e.target.checked })}
            />
            <span>Alternating Week A / Week B</span>
          </label>
          {config.weekCycleEnabled && (
            <select
              aria-label="Active Week Override"
              value={config.manualWeekOverride ?? 'auto'}
              onChange={(e) =>
                commit({
                  manualWeekOverride:
                    e.target.value === 'auto'
                      ? null
                      : (e.target.value as 'week_a' | 'week_b'),
                })
              }
              className="rounded-lg border border-white/12 bg-slate-900 px-2 py-1 text-xs text-white"
            >
              <option value="auto">Auto Week (from anchor)</option>
              <option value="week_a">Force Week A</option>
              <option value="week_b">Force Week B</option>
            </select>
          )}
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(config.beforeClassPrepEnabled)}
              onChange={(e) => commit({ beforeClassPrepEnabled: e.target.checked })}
            />
            <span>Before-Class Prep</span>
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(config.afterClassRevisionEnabled)}
              onChange={(e) => commit({ afterClassRevisionEnabled: e.target.checked })}
            />
            <span>After-Class Revision</span>
          </label>
        </div>

        {/* Campus Mode & Free Period Micro-Mission Configuration */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 border-t border-white/8 pt-3 text-xs">
          <label className="space-y-1 text-[11px] text-slate-300">
            <span className="font-mono uppercase text-[10px] text-slate-400">Campus Mode</span>
            <select
              aria-label="Campus Mode"
              value={config.campusMode ?? 'full_campus'}
              onChange={(e) =>
                commit({ campusMode: e.target.value as 'full_campus' | 'class_only' })
              }
              className="w-full rounded-lg border border-white/12 bg-slate-900 px-2 py-1.5 text-xs text-white"
            >
              <option value="full_campus">Full Campus Mode (Default)</option>
              <option value="class_only">Class-Only Mode (Allow Free Periods)</option>
            </select>
          </label>
          <label className="flex items-center gap-2 pt-4 text-xs text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(config.campusMicroMissionConfig?.enabled)}
              onChange={(e) =>
                commit({
                  campusMicroMissionConfig: {
                    enabled: e.target.checked,
                    maxDurationMinutes: config.campusMicroMissionConfig?.maxDurationMinutes ?? 15,
                    minTimeBeforeNextClassMinutes:
                      config.campusMicroMissionConfig?.minTimeBeforeNextClassMinutes ?? 10,
                    walkingBufferMinutes:
                      config.campusMicroMissionConfig?.walkingBufferMinutes ?? 5,
                    prepBufferMinutes: config.campusMicroMissionConfig?.prepBufferMinutes ?? 5,
                  },
                })
              }
            />
            <span>Allow Micro-Missions</span>
          </label>
          <label className="space-y-1 text-[11px] text-slate-300">
            <span className="font-mono uppercase text-[10px] text-slate-400">Micro Max (min)</span>
            <select
              value={config.campusMicroMissionConfig?.maxDurationMinutes ?? 15}
              onChange={(e) =>
                commit({
                  campusMicroMissionConfig: {
                    ...(config.campusMicroMissionConfig ?? {
                      enabled: false,
                      maxDurationMinutes: 15,
                      minTimeBeforeNextClassMinutes: 10,
                      walkingBufferMinutes: 5,
                      prepBufferMinutes: 5,
                    }),
                    maxDurationMinutes: Number(e.target.value),
                  },
                })
              }
              className="w-full rounded-lg border border-white/12 bg-slate-900 px-2 py-1.5 text-xs text-white"
            >
              <option value={5}>5 min</option>
              <option value={10}>10 min</option>
              <option value={15}>15 min</option>
            </select>
          </label>
          <label className="space-y-1 text-[11px] text-slate-300">
            <span className="font-mono uppercase text-[10px] text-slate-400">Min Before Class (m)</span>
            <input
              type="number"
              min={0}
              max={60}
              value={config.campusMicroMissionConfig?.minTimeBeforeNextClassMinutes ?? 10}
              onChange={(e) =>
                commit({
                  campusMicroMissionConfig: {
                    ...(config.campusMicroMissionConfig ?? {
                      enabled: false,
                      maxDurationMinutes: 15,
                      minTimeBeforeNextClassMinutes: 10,
                      walkingBufferMinutes: 5,
                      prepBufferMinutes: 5,
                    }),
                    minTimeBeforeNextClassMinutes: Math.max(0, Number(e.target.value) || 0),
                  },
                })
              }
              className="w-full rounded-lg border border-white/12 bg-slate-900 px-2 py-1.5 text-xs text-white"
            />
          </label>
          <label className="space-y-1 text-[11px] text-slate-300">
            <span className="font-mono uppercase text-[10px] text-slate-400">Walk+Prep Buffer (m)</span>
            <input
              type="number"
              min={0}
              max={60}
              value={
                (config.campusMicroMissionConfig?.walkingBufferMinutes ?? 5) +
                (config.campusMicroMissionConfig?.prepBufferMinutes ?? 5)
              }
              onChange={(e) => {
                const total = Math.max(0, Number(e.target.value) || 0);
                const walk = Math.ceil(total / 2);
                const prep = total - walk;
                commit({
                  campusMicroMissionConfig: {
                    ...(config.campusMicroMissionConfig ?? {
                      enabled: false,
                      maxDurationMinutes: 15,
                      minTimeBeforeNextClassMinutes: 10,
                      walkingBufferMinutes: 5,
                      prepBufferMinutes: 5,
                    }),
                    walkingBufferMinutes: walk,
                    prepBufferMinutes: prep,
                  },
                });
              }}
              className="w-full rounded-lg border border-white/12 bg-slate-900 px-2 py-1.5 text-xs text-white"
            />
          </label>
        </div>
      </section>

      {/* Before-Class Prep & After-Class Revision Suggestions */}
      {(beforePrep || afterRevisions.length > 0) && (
        <section className="rounded-2xl border border-cyan-400/25 bg-cyan-500/8 p-4 space-y-2.5">
          <div className="flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-cyan-200">
            <Sparkles className="h-4 w-4" />
            <span>Study Preparation &amp; Post-Class Revision Suggestions</span>
          </div>
          {beforePrep && (
            <div className="rounded-xl border border-cyan-300/25 bg-slate-950/65 px-3 py-2 text-xs text-cyan-100">
              <strong>Before Class:</strong> {beforePrep.reason}
            </div>
          )}
          {afterRevisions.map((rev) => (
            <div
              key={rev.id}
              className="rounded-xl border border-emerald-300/25 bg-slate-950/65 px-3 py-2 text-xs text-emerald-100"
            >
              <strong>After Class (Optional):</strong> {rev.reason}
            </div>
          ))}
        </section>
      )}

      {/* Daily Academic Agenda */}
      <section className="rounded-2xl border border-white/10 bg-slate-950/65 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-cyan-200">
            Daily Academic Agenda ({todayResolved.dateStr})
          </h3>
          <span className="font-mono text-[10px] text-slate-400">
            {todayResolved.isHoliday
              ? `Holiday: ${todayResolved.holidayReason || 'College Holiday'}`
              : todayResolved.isExamDay
                ? `Exam Mode: ${todayResolved.examTitle || 'Exam Schedule'}`
                : todayResolved.isCollegeDay
                  ? `${todayResolved.hardBusyBlocks.length} busy block(s) · ${todayResolved.configuredFreeWindows.length} mission-enabled break(s)`
                  : 'No college blocks scheduled today'}
          </span>
        </div>

        {(scheduleNotice ||
          todayResolved.allBlocks.some((b) => Boolean(b.adjustmentType))) && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
            <span>
              <strong>Schedule Adjusted Today:</strong>{' '}
              {scheduleNotice ||
                'Temporary class delay, early finish, or extra class is active without changing your weekly timetable.'}
            </span>
            {availability.nextAvailableAtLabel && (
              <span className="font-mono text-[10px] font-bold">
                Updated next mission time: {availability.nextAvailableAtLabel}
              </span>
            )}
          </div>
        )}

        {todayResolved.allBlocks.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {todayResolved.allBlocks.map((blk) => {
              const isClass =
                blk.kind === 'college_class' &&
                !blk.sourceBlockId.startsWith('campus_gap_');
              const isAttended = attendedToday.has(blk.deterministicId);
              return (
                <div
                  key={blk.deterministicId}
                  className={`rounded-xl border px-3 py-2 text-xs space-y-1 ${
                    blk.allowMissions
                      ? 'border-emerald-400/35 bg-emerald-500/10 text-emerald-100'
                      : 'border-rose-400/30 bg-rose-500/10 text-rose-100'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 font-mono text-[10px] uppercase">
                    <span>
                      {blk.classType ? CLASS_TYPE_LABELS[blk.classType] : blk.kind.replace('_', ' ')}
                    </span>
                    <span>
                      {formatMinuteToTime(blk.startMinute)}–{formatMinuteToTime(blk.endMinute)}
                    </span>
                  </div>
                  <div className="font-semibold truncate">
                    {blk.subjectName || blk.title}
                  </div>
                  {(blk.teacherName || blk.room || blk.linkedSubjectCode) && (
                    <div className="text-[10px] opacity-85 truncate">
                      {[blk.teacherName, blk.room, blk.linkedSubjectCode]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-1 pt-1">
                    <span className="text-[10px] opacity-80">
                      {blk.allowMissions ? 'Missions Allowed' : 'Hard Busy'}
                    </span>
                    {isClass && (
                      <div className="flex flex-wrap items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleToggleAttended(blk.deterministicId)}
                          className={`cursor-pointer inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[9px] font-bold ${
                            isAttended
                              ? 'bg-emerald-400 text-slate-950'
                              : 'bg-slate-900/80 text-slate-200 border border-white/15'
                          }`}
                        >
                          <CheckSquare className="h-2.5 w-2.5" />
                          {isAttended ? 'Attended' : 'Mark Attended'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const next = applyClassDelayOrEarlyFinish(config, {
                              dateStr: todayResolved.dateStr,
                              targetBlockId: blk.sourceBlockId,
                              mode: 'extend',
                              extendByMinutes: 15,
                              reason: 'Extended +15m',
                            });
                            onUpdateConfig(next);
                            setScheduleNotice(
                              `Extended ${blk.subjectName || blk.title} by 15 minutes.`
                            );
                          }}
                          className="cursor-pointer rounded border border-cyan-300/35 bg-cyan-500/15 px-1.5 py-0.5 font-mono text-[9px] text-cyan-100 hover:bg-cyan-500/30"
                        >
                          Extend +15m
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const tz = config.timezone || 'Asia/Kolkata';
                            const parts = new Intl.DateTimeFormat('en-GB', {
                              timeZone: tz,
                              hour: '2-digit',
                              minute: '2-digit',
                              hour12: false,
                            }).formatToParts(new Date());
                            const hh = parts.find((p) => p.type === 'hour')?.value ?? '00';
                            const mm = parts.find((p) => p.type === 'minute')?.value ?? '00';
                            const hhmm = `${hh}:${mm}`;
                            const next = applyClassDelayOrEarlyFinish(config, {
                              dateStr: todayResolved.dateStr,
                              targetBlockId: blk.sourceBlockId,
                              mode: 'finish_early',
                              revisedEndTime: hhmm,
                              reason: 'Finished early',
                            });
                            onUpdateConfig(next);
                            setScheduleNotice(
                              `Marked ${blk.subjectName || blk.title} as finished early at ${hhmm}.`
                            );
                          }}
                          className="cursor-pointer rounded border border-emerald-300/35 bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[9px] text-emerald-100 hover:bg-emerald-500/30"
                        >
                          Finish Early
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleQuickCancelToday(blk.sourceBlockId, blk.subjectName || blk.title)
                          }
                          className="cursor-pointer rounded border border-amber-300/35 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[9px] text-amber-100 hover:bg-amber-500/30"
                        >
                          Cancel Today
                        </button>
                      </div>
                    )}
                  </div>
                  {blk.adjustmentType && blk.originalEndMinute !== undefined && blk.originalEndMinute !== blk.endMinute && (
                    <div className="rounded bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] text-amber-200">
                      Revised End: {formatMinuteToTime(blk.endMinute)} (Orig {formatMinuteToTime(blk.originalEndMinute)})
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-slate-400">
            Full day open for Mission Engine scheduling.
          </p>
        )}

        {/* Quick Add Unexpected Extra Class */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!extraClassTitle.trim()) return;
            const next = addUnexpectedExtraClass(config, {
              dateStr: todayResolved.dateStr,
              title: extraClassTitle.trim(),
              startTime: extraClassStart,
              endTime: extraClassEnd,
              reason: 'Unexpected extra class',
            });
            onUpdateConfig(next);
            setScheduleNotice(
              `Added extra class "${extraClassTitle.trim()}" (${extraClassStart}–${extraClassEnd}) for today.`
            );
            setExtraClassTitle('');
          }}
          className="flex flex-wrap items-center gap-2 border-t border-white/8 pt-3"
        >
          <input
            type="text"
            value={extraClassTitle}
            onChange={(e) => setExtraClassTitle(e.target.value)}
            placeholder="Unexpected extra class title"
            className="min-w-[180px] flex-1 rounded-lg border border-white/12 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
          />
          <input
            type="time"
            value={extraClassStart}
            onChange={(e) => setExtraClassStart(e.target.value)}
            className="rounded-lg border border-white/12 bg-slate-900 px-2 py-1.5 text-xs text-white"
          />
          <input
            type="time"
            value={extraClassEnd}
            onChange={(e) => setExtraClassEnd(e.target.value)}
            className="rounded-lg border border-white/12 bg-slate-900 px-2 py-1.5 text-xs text-white"
          />
          <button
            type="submit"
            className="cursor-pointer inline-flex items-center gap-1 rounded-lg bg-amber-400 px-3 py-1.5 font-mono text-[11px] font-bold uppercase text-slate-950 hover:bg-amber-300"
          >
            <Plus className="h-3.5 w-3.5" /> Add Extra Class
          </button>
        </form>
      </section>

      {/* Class Rescheduling, Replacement, Venue & Change History */}
      <section className="rounded-2xl border border-white/10 bg-slate-950/65 p-4 space-y-3">
        <h3 className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-indigo-200">
          Reschedule, Replace Class &amp; Venue Overrides
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-6 gap-2">
          <select
            aria-label="Class to reschedule"
            value={reschedBlockId}
            onChange={(e) => setReschedBlockId(e.target.value)}
            className="sm:col-span-2 rounded-lg border border-white/12 bg-slate-900 px-2 py-1.5 text-xs text-white"
          >
            <option value="">Select class block</option>
            {daySchedule.blocks
              .filter((b) => b.kind === 'college_class')
              .map((b) => (
                <option key={b.id} value={b.id}>
                  {b.subjectName || b.title} ({b.startTime}–{b.endTime})
                </option>
              ))}
          </select>
          <select
            aria-label="Override scope"
            value={reschedScope}
            onChange={(e) => setReschedScope(e.target.value as RescheduleScope)}
            className="rounded-lg border border-white/12 bg-slate-900 px-2 py-1.5 text-xs text-white"
          >
            <option value="today_only">Only Today</option>
            <option value="selected_future_occurrence">Selected Future Date</option>
            <option value="recurring_weekly">Recurring Weekly</option>
            <option value="remaining_semester">Remaining Semester</option>
          </select>
          <input
            type="date"
            aria-label="Target reschedule date"
            value={reschedDate || todayResolved.dateStr}
            onChange={(e) => setReschedDate(e.target.value)}
            className="rounded-lg border border-white/12 bg-slate-900 px-2 py-1.5 text-xs text-white"
          />
          <input
            type="time"
            aria-label="New start time"
            value={reschedStart}
            onChange={(e) => setReschedStart(e.target.value)}
            className="rounded-lg border border-white/12 bg-slate-900 px-2 py-1.5 text-xs text-white"
          />
          <input
            type="time"
            aria-label="New end time"
            value={reschedEnd}
            onChange={(e) => setReschedEnd(e.target.value)}
            className="rounded-lg border border-white/12 bg-slate-900 px-2 py-1.5 text-xs text-white"
          />
          <input
            type="text"
            value={reschedReplaceSubject}
            onChange={(e) => setReschedReplaceSubject(e.target.value)}
            placeholder="Replacement subject (optional)"
            className="sm:col-span-2 rounded-lg border border-white/12 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
          />
          <input
            type="text"
            value={reschedRoom}
            onChange={(e) => setReschedRoom(e.target.value)}
            placeholder="New room / venue (optional)"
            className="rounded-lg border border-white/12 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
          />
          <select
            aria-label="Delivery mode"
            value={reschedMode}
            onChange={(e) =>
              setReschedMode(e.target.value as 'offline' | 'online' | 'hybrid')
            }
            className="rounded-lg border border-white/12 bg-slate-900 px-2 py-1.5 text-xs text-white"
          >
            <option value="offline">Offline</option>
            <option value="online">Online</option>
            <option value="hybrid">Hybrid</option>
          </select>
          {(reschedScope === 'recurring_weekly' ||
            reschedScope === 'remaining_semester') && (
            <label className="flex items-center gap-1.5 text-[11px] text-amber-200 cursor-pointer">
              <input
                type="checkbox"
                checked={reschedConfirmPerm}
                onChange={(e) => setReschedConfirmPerm(e.target.checked)}
              />
              <span>Confirm permanent</span>
            </label>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                if (!reschedBlockId) return;
                const result = reschedReplaceSubject.trim()
                  ? replaceClassOccurrence({
                      config,
                      uid: uid || 'guest',
                      sourceBlockId: reschedBlockId,
                      dateStr: reschedDate || todayResolved.dateStr,
                      replacementSubjectName: reschedReplaceSubject.trim(),
                      scope: reschedScope,
                      confirmPermanentChange: reschedConfirmPerm,
                      venue: {
                        room: reschedRoom.trim() || undefined,
                        deliveryMode: reschedMode,
                      },
                    })
                  : rescheduleClassOccurrence({
                      config,
                      uid: uid || 'guest',
                      sourceBlockId: reschedBlockId,
                      originalDateStr: todayResolved.dateStr,
                      targetDateStr: reschedDate || todayResolved.dateStr,
                      newStartTime: reschedStart,
                      newEndTime: reschedEnd,
                      scope: reschedScope,
                      confirmPermanentChange: reschedConfirmPerm,
                      venue: {
                        room: reschedRoom.trim() || undefined,
                        deliveryMode: reschedMode,
                      },
                    });
                if (result.saved) {
                  onUpdateConfig(result.config);
                }
                setScheduleNotice(result.reason);
              }}
              className="cursor-pointer rounded-lg bg-indigo-500 px-3 py-1.5 font-mono text-[11px] font-bold uppercase text-white hover:bg-indigo-400"
            >
              Apply Change
            </button>
          </div>
        </div>

        {(config.changeHistory?.length ?? 0) > 0 && (
          <div className="space-y-1.5 border-t border-white/8 pt-2.5">
            <div className="font-mono text-[10px] font-bold uppercase text-slate-400">
              Schedule Change History
            </div>
            {(config.changeHistory ?? []).slice(-6).reverse().map((chg) => (
              <div
                key={chg.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/8 bg-slate-900/70 px-3 py-1.5 text-[11px]"
              >
                <span>
                  <strong className="text-cyan-200">{chg.originalSchedule.subjectName}</strong>:{' '}
                  {chg.originalSchedule.dateStr} {chg.originalSchedule.startTime}–{chg.originalSchedule.endTime} →{' '}
                  <strong className="text-emerald-200">
                    {chg.newSchedule.subjectName} ({chg.newSchedule.dateStr} {chg.newSchedule.startTime}–{chg.newSchedule.endTime})
                  </strong>
                </span>
                <span className="font-mono text-[10px] text-slate-400">
                  {chg.scope.replace(/_/g, ' ')} · {chg.initiatedByUid}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Subject-Wise Schedule */}
      {subjectSchedule.length > 0 && (
        <section className="rounded-2xl border border-white/10 bg-slate-950/65 p-4 space-y-3">
          <div className="flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-indigo-200">
            <BookOpen className="h-4 w-4" />
            <span>Subject-Wise Schedule</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {subjectSchedule.map((sub) => (
              <div
                key={sub.subjectKey}
                className="rounded-xl border border-white/10 bg-slate-900/70 px-3 py-2 text-xs space-y-1"
              >
                <div className="font-semibold text-white">
                  {sub.subjectName}
                  {sub.linkedSubjectCode ? ` (${sub.linkedSubjectCode})` : ''}
                </div>
                <div className="text-[10px] text-slate-400">
                  {[sub.teacherName, sub.room].filter(Boolean).join(' · ') || 'No teacher/room set'}
                </div>
                <div className="space-y-0.5 pt-1">
                  {sub.sessions.map((s) => (
                    <div
                      key={`${s.weekday}-${s.blockId}`}
                      className="flex items-center justify-between font-mono text-[10px] text-cyan-200"
                    >
                      <span>
                        {WEEKDAY_LABELS.find((w) => w.idx === s.weekday)?.short} ·{' '}
                        {CLASS_TYPE_LABELS[s.classType]}
                        {s.weekParity !== 'all' ? ` (${s.weekParity === 'week_a' ? 'Wk A' : 'Wk B'})` : ''}
                      </span>
                      <span>
                        {s.startTime}–{s.endTime}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Class Outcome, Follow-up & Homework Management */}
      <ClassOutcomePanel
        uid={uid}
        collegeConfig={config}
        todayResolved={todayResolved}
        studyTopics={studyTopics}
      />

      {/* Weekly Timetable Editor */}
      <section className="rounded-2xl border border-white/10 bg-slate-950/65 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-slate-200">
            Weekly Timetable &amp; Commute Buffers
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {WEEKDAY_LABELS.map((d) => {
              const active = config.activeWeekdays.includes(d.idx);
              const selected = selectedWeekday === d.idx;
              return (
                <button
                  key={d.idx}
                  type="button"
                  onClick={() => setSelectedWeekday(d.idx)}
                  className={`cursor-pointer rounded-lg px-2.5 py-1 font-mono text-[11px] font-bold transition ${
                    selected
                      ? 'bg-indigo-500 text-white'
                      : active
                        ? 'border border-indigo-400/35 bg-indigo-500/15 text-indigo-100'
                        : 'border border-white/10 bg-slate-900 text-slate-400'
                  }`}
                >
                  {d.short}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/8 bg-slate-900/60 p-3">
          <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={config.activeWeekdays.includes(selectedWeekday) && daySchedule.enabled}
              onChange={() => toggleActiveWeekday(selectedWeekday)}
              className="rounded border-white/20"
            />
            <span>
              Active college day ({WEEKDAY_LABELS.find((w) => w.idx === selectedWeekday)?.full})
            </span>
          </label>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="flex items-center gap-1.5 text-slate-300">
              <span className="font-mono text-[10px] text-slate-400">Start</span>
              <input
                type="time"
                value={daySchedule.startTime}
                onChange={(e) => updateDayField({ startTime: e.target.value })}
                className="rounded border border-white/12 bg-slate-950 px-2 py-1 text-xs text-white"
              />
            </label>
            <label className="flex items-center gap-1.5 text-slate-300">
              <span className="font-mono text-[10px] text-slate-400">End</span>
              <input
                type="time"
                value={daySchedule.endTime}
                onChange={(e) => updateDayField({ endTime: e.target.value })}
                className="rounded border border-white/12 bg-slate-950 px-2 py-1 text-xs text-white"
              />
            </label>
            <label className="flex items-center gap-1.5 text-slate-300">
              <span className="font-mono text-[10px] text-slate-400">Commute Before (m)</span>
              <input
                type="number"
                min={0}
                max={180}
                value={daySchedule.commuteBeforeMinutes}
                onChange={(e) =>
                  updateDayField({ commuteBeforeMinutes: Math.max(0, Number(e.target.value) || 0) })
                }
                className="w-16 rounded border border-white/12 bg-slate-950 px-2 py-1 text-xs text-white"
              />
            </label>
            <label className="flex items-center gap-1.5 text-slate-300">
              <span className="font-mono text-[10px] text-slate-400">Commute After (m)</span>
              <input
                type="number"
                min={0}
                max={180}
                value={daySchedule.commuteAfterMinutes}
                onChange={(e) =>
                  updateDayField({ commuteAfterMinutes: Math.max(0, Number(e.target.value) || 0) })
                }
                className="w-16 rounded border border-white/12 bg-slate-950 px-2 py-1 text-xs text-white"
              />
            </label>
          </div>
        </div>

        {/* Blocks List */}
        <div className="space-y-2">
          {daySchedule.blocks.map((blk) => {
            const isHard = blk.kind === 'college_class' || blk.kind === 'commute';
            return (
              <div
                key={blk.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-900/75 px-3 py-2 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[11px] text-cyan-200">
                    {blk.startTime}–{blk.endTime}
                  </span>
                  <span className="font-semibold text-white">{blk.subjectName || blk.title}</span>
                  <span className="rounded bg-white/8 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                    {blk.classType ? CLASS_TYPE_LABELS[blk.classType] : PERIOD_KIND_LABELS[blk.kind]}
                  </span>
                  {blk.linkedSubjectCode && (
                    <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 font-mono text-[10px] text-indigo-200">
                      {blk.linkedSubjectCode}
                    </span>
                  )}
                  {blk.weekParity && blk.weekParity !== 'all' && (
                    <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] text-amber-200">
                      {blk.weekParity === 'week_a' ? 'Week A' : 'Week B'}
                    </span>
                  )}
                  {(blk.teacherName || blk.room) && (
                    <span className="text-[11px] text-slate-400">
                      {[blk.teacherName, blk.room].filter(Boolean).join(' · ')}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {!isHard && (
                    <button
                      type="button"
                      onClick={() => handleToggleBlockMissions(blk.id)}
                      className={`cursor-pointer rounded-lg px-2 py-1 font-mono text-[10px] font-bold ${
                        blk.allowMissions
                          ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/35'
                          : 'bg-slate-800 text-slate-300 border border-white/10'
                      }`}
                    >
                      {blk.allowMissions ? 'Missions Allowed' : 'Unavailable'}
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={`Delete ${blk.title}`}
                    onClick={() => handleDeleteBlock(blk.id)}
                    className="cursor-pointer rounded-lg p-1 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Add Subject / Block Form */}
        <form onSubmit={handleAddBlock} className="grid grid-cols-1 sm:grid-cols-6 gap-2 pt-2 border-t border-white/8">
          <input
            type="text"
            value={blockTitle}
            onChange={(e) => setBlockTitle(e.target.value)}
            placeholder="Subject / block name"
            className="sm:col-span-2 rounded-lg border border-white/12 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
          />
          <select
            value={blockKind}
            onChange={(e) => setBlockKind(e.target.value as PeriodKind)}
            className="rounded-lg border border-white/12 bg-slate-900 px-2 py-1.5 text-xs text-white"
          >
            {(Object.keys(PERIOD_KIND_LABELS) as PeriodKind[]).map((k) => (
              <option key={k} value={k}>
                {PERIOD_KIND_LABELS[k]}
              </option>
            ))}
          </select>
          {blockKind === 'college_class' && (
            <select
              value={blockClassType}
              onChange={(e) => setBlockClassType(e.target.value as ClassType)}
              className="rounded-lg border border-white/12 bg-slate-900 px-2 py-1.5 text-xs text-white"
            >
              {(Object.keys(CLASS_TYPE_LABELS) as ClassType[]).map((t) => (
                <option key={t} value={t}>
                  {CLASS_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          )}
          <input
            type="time"
            value={blockStart}
            onChange={(e) => setBlockStart(e.target.value)}
            className="rounded-lg border border-white/12 bg-slate-900 px-2 py-1.5 text-xs text-white"
          />
          <input
            type="time"
            value={blockEnd}
            onChange={(e) => setBlockEnd(e.target.value)}
            className="rounded-lg border border-white/12 bg-slate-900 px-2 py-1.5 text-xs text-white"
          />
          {blockKind === 'college_class' && (
            <>
              <input
                type="text"
                value={blockTeacher}
                onChange={(e) => setBlockTeacher(e.target.value)}
                placeholder="Teacher (optional)"
                className="rounded-lg border border-white/12 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
              />
              <input
                type="text"
                value={blockRoom}
                onChange={(e) => setBlockRoom(e.target.value)}
                placeholder="Room (optional)"
                className="rounded-lg border border-white/12 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
              />
              {studySubjects.length > 0 ? (
                <select
                  value={blockSubjectCode}
                  onChange={(e) => setBlockSubjectCode(e.target.value)}
                  className="rounded-lg border border-white/12 bg-slate-900 px-2 py-1.5 text-xs text-white"
                >
                  <option value="">Link Study OS Subject</option>
                  {studySubjects.map((s) => (
                    <option key={s.id} value={s.code}>
                      {s.name} ({s.code})
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={blockSubjectCode}
                  onChange={(e) => setBlockSubjectCode(e.target.value)}
                  placeholder="Study Subject Code"
                  className="rounded-lg border border-white/12 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                />
              )}
            </>
          )}
          {config.weekCycleEnabled && (
            <select
              value={blockWeekParity}
              onChange={(e) => setBlockWeekParity(e.target.value as WeekParity)}
              className="rounded-lg border border-white/12 bg-slate-900 px-2 py-1.5 text-xs text-white"
            >
              <option value="all">Every Week</option>
              <option value="week_a">Week A Only</option>
              <option value="week_b">Week B Only</option>
            </select>
          )}
          {blockKind !== 'college_class' && blockKind !== 'commute' && (
            <label className="flex items-center gap-1.5 text-[11px] text-slate-300 px-1">
              <input
                type="checkbox"
                checked={blockAllowMissions}
                onChange={(e) => setBlockAllowMissions(e.target.checked)}
              />
              Allow missions
            </label>
          )}
          <button
            type="submit"
            className="cursor-pointer inline-flex items-center justify-center gap-1 rounded-lg bg-indigo-500 px-3 py-1.5 font-mono text-[11px] font-bold uppercase text-white hover:bg-indigo-400"
          >
            <Plus className="h-3.5 w-3.5" /> Add Class
          </button>
        </form>
      </section>

      {/* Holidays, Exams & One-Day Exceptions */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <section className="rounded-2xl border border-white/10 bg-slate-950/65 p-4 space-y-3">
          <h3 className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-slate-200">
            Holidays &amp; Breaks
          </h3>
          <form onSubmit={handleAddHoliday} className="space-y-2">
            <input
              type="date"
              value={holidayDate}
              onChange={(e) => setHolidayDate(e.target.value)}
              className="w-full rounded-lg border border-white/12 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
            />
            <div className="flex gap-2">
              <input
                type="text"
                value={holidayReason}
                onChange={(e) => setHolidayReason(e.target.value)}
                placeholder="Holiday reason"
                className="flex-1 rounded-lg border border-white/12 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
              />
              <button
                type="submit"
                className="cursor-pointer rounded-lg bg-emerald-500 px-3 py-1.5 font-mono text-[11px] font-bold uppercase text-slate-950"
              >
                Add
              </button>
            </div>
          </form>
          <div className="space-y-1.5">
            {config.holidays.map((h) => (
              <div
                key={h.id}
                className="flex items-center justify-between rounded-lg border border-white/8 bg-slate-900/70 px-3 py-1.5 text-xs"
              >
                <span>
                  <strong className="font-mono text-emerald-300">{h.date}</strong> · {h.reason}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    commit({ holidays: config.holidays.filter((x) => x.id !== h.id) })
                  }
                  className="cursor-pointer text-slate-400 hover:text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-white/10 bg-slate-950/65 p-4 space-y-3">
          <h3 className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-slate-200">
            Examination Timetable
          </h3>
          <form onSubmit={handleAddExamDay} className="space-y-2">
            <input
              type="date"
              value={examDate}
              onChange={(e) => setExamDate(e.target.value)}
              className="w-full rounded-lg border border-white/12 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
            />
            <input
              type="text"
              value={examTitle}
              onChange={(e) => setExamTitle(e.target.value)}
              placeholder="Exam title (e.g. DBMS Final)"
              className="w-full rounded-lg border border-white/12 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
            />
            <div className="flex gap-2">
              <input
                type="time"
                value={examStart}
                onChange={(e) => setExamStart(e.target.value)}
                className="flex-1 rounded-lg border border-white/12 bg-slate-900 px-2 py-1.5 text-xs text-white"
              />
              <input
                type="time"
                value={examEnd}
                onChange={(e) => setExamEnd(e.target.value)}
                className="flex-1 rounded-lg border border-white/12 bg-slate-900 px-2 py-1.5 text-xs text-white"
              />
              <button
                type="submit"
                className="cursor-pointer rounded-lg bg-indigo-500 px-3 py-1.5 font-mono text-[11px] font-bold uppercase text-white"
              >
                Add
              </button>
            </div>
          </form>
          <div className="space-y-1.5">
            {config.examDays.map((ex) => (
              <div
                key={ex.id}
                className="flex items-center justify-between rounded-lg border border-white/8 bg-slate-900/70 px-3 py-1.5 text-xs"
              >
                <span>
                  <strong className="font-mono text-indigo-300">{ex.date}</strong> · {ex.title}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    commit({ examDays: config.examDays.filter((x) => x.id !== ex.id) })
                  }
                  className="cursor-pointer text-slate-400 hover:text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-white/10 bg-slate-950/65 p-4 space-y-3">
          <h3 className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-slate-200">
            Class Cancellations &amp; Overrides
          </h3>
          <form onSubmit={handleAddException} className="space-y-2">
            <div className="flex flex-wrap gap-2">
              <input
                type="date"
                value={exceptionDate}
                onChange={(e) => setExceptionDate(e.target.value)}
                className="rounded-lg border border-white/12 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
              />
              <select
                value={exceptionType}
                onChange={(e) => setExceptionType(e.target.value as CollegeExceptionType)}
                className="flex-1 rounded-lg border border-white/12 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
              >
                {(Object.keys(EXCEPTION_TYPE_LABELS) as CollegeExceptionType[]).map((t) => (
                  <option key={t} value={t}>
                    {EXCEPTION_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>
            {exceptionType === 'cancelled_class' && (
              <input
                type="text"
                value={exceptionTargetBlockId}
                onChange={(e) => setExceptionTargetBlockId(e.target.value)}
                placeholder="Target block ID"
                className="w-full rounded-lg border border-white/12 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
              />
            )}
            {(exceptionType === 'extra_class' || exceptionType === 'special_event') && (
              <div className="flex gap-2">
                <input
                  type="time"
                  value={exceptionStart}
                  onChange={(e) => setExceptionStart(e.target.value)}
                  className="flex-1 rounded-lg border border-white/12 bg-slate-900 px-2 py-1.5 text-xs text-white"
                />
                <input
                  type="time"
                  value={exceptionEnd}
                  onChange={(e) => setExceptionEnd(e.target.value)}
                  className="flex-1 rounded-lg border border-white/12 bg-slate-900 px-2 py-1.5 text-xs text-white"
                />
              </div>
            )}
            <div className="flex gap-2">
              <input
                type="date"
                aria-label="Override expiry date"
                value={exceptionExpiresAt}
                onChange={(e) => setExceptionExpiresAt(e.target.value)}
                title="Optional expiry date"
                className="rounded-lg border border-white/12 bg-slate-900 px-2 py-1.5 text-xs text-white"
              />
              <input
                type="text"
                value={exceptionNote}
                onChange={(e) => setExceptionNote(e.target.value)}
                placeholder="Note / title"
                className="flex-1 rounded-lg border border-white/12 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
              />
            </div>
            <button
              type="submit"
              className="w-full cursor-pointer rounded-lg bg-amber-400 px-3 py-1.5 font-mono text-[11px] font-bold uppercase text-slate-950"
            >
              Add Override
            </button>
          </form>
          <div className="space-y-1.5">
            {config.exceptions.map((ex) => (
              <div
                key={ex.id}
                className="flex items-center justify-between rounded-lg border border-white/8 bg-slate-900/70 px-3 py-1.5 text-xs"
              >
                <span>
                  <strong className="font-mono text-amber-300">{ex.date}</strong> ·{' '}
                  {EXCEPTION_TYPE_LABELS[ex.type]}
                  {ex.note ? ` (${ex.note})` : ''}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    commit({ exceptions: config.exceptions.filter((x) => x.id !== ex.id) })
                  }
                  className="cursor-pointer text-slate-400 hover:text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Smart College Timetable Importer */}
      <TimetableImporterPanel
        config={config}
        studySubjects={studySubjects}
        onApplyConfig={onUpdateConfig}
      />
    </div>
  );
};

export default CollegeSchedulePanel;
