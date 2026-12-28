/**
 * FocusFlow Life OS — College Schedule & Academic Timetable OS Integration
 *
 * Pure, deterministic scheduling constraint layer that integrates with the
 * existing Daily Mission Engine, Sequential Cross-OS Rotation, Calendar
 * Mission Allocator, and Focus Session protection.
 *
 * Key invariants:
 * - Never creates a second mission scheduler; delegates task selection to
 *   SequentialRotation / CalendarMissionAllocator.
 * - Treats `college_class` and `commute` blocks as hard busy constraints.
 * - Never assumes gaps between classes are automatically available unless
 *   explicitly configured (`allowMissions: true` on lunch/free/personal).
 * - Preserves pending tasks and rotation cursors during college hours.
 * - One-day temporary exceptions never overwrite recurring weekly schedules.
 */

import { getZonedDateParts } from '../../../lib/dateTime.ts';
import {
  computeFreeTimeWindows,
  type FreeTimeWindow,
} from './calendarMissionAllocator.ts';
import { resolveSequentialRotation } from './sequentialRotation.ts';
import type {
  RotationResolutionResult,
  RotationSourceDataset,
  SequentialRotationState,
} from '../types/sequentialRotation.types.ts';

/* ─── Types ────────────────────────────────────────────────────────────────── */

export type WeekdayIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type PeriodKind =
  | 'college_class'
  | 'lunch_break'
  | 'free_period'
  | 'commute'
  | 'personal_time';

export type CollegeExceptionType =
  | 'cancelled_class'
  | 'extra_class'
  | 'extended_class'
  | 'finished_early'
  | 'holiday'
  | 'exam_schedule'
  | 'changed_timetable'
  | 'semester_break'
  | 'special_event';

export type ClassType = 'lecture' | 'practical' | 'lab' | 'seminar' | 'tutorial';

export type WeekParity = 'all' | 'week_a' | 'week_b';

export interface CollegeScheduleBlock {
  id: string;
  title: string;
  kind: PeriodKind;
  /** 24-hour HH:mm */
  startTime: string;
  /** 24-hour HH:mm */
  endTime: string;
  /**
   * Only meaningful for `lunch_break`, `free_period`, and `personal_time`.
   * `college_class` and `commute` are always hard-unavailable (`false`).
   */
  allowMissions?: boolean;
  subjectCode?: string;
  location?: string;
  /** Class-Aware Academic fields */
  subjectName?: string;
  teacherName?: string;
  room?: string;
  building?: string;
  campusLocation?: string;
  deliveryMode?: 'online' | 'offline' | 'hybrid';
  replacesBlockId?: string;
  replacesOccurrenceId?: string;
  classType?: ClassType;
  linkedSubjectCode?: string;
  linkedTopicIds?: string[];
  weekParity?: WeekParity;
  originalStartMinute?: number;
  originalEndMinute?: number;
  adjustmentType?: 'extended_class' | 'finished_early' | 'extra_class';
  adjustmentReason?: string;
  adjustmentAppliedAtIso?: string;
}

export interface CollegeWeekdaySchedule {
  enabled: boolean;
  /** Overall college campus start time (HH:mm). */
  startTime: string;
  /** Overall college campus end time (HH:mm). */
  endTime: string;
  /** Pre-college commute buffer in minutes. */
  commuteBeforeMinutes: number;
  /** Post-college commute buffer in minutes. */
  commuteAfterMinutes: number;
  /** Class, break, and free-period blocks inside the day. */
  blocks: CollegeScheduleBlock[];
}

export interface CollegeSemesterConfig {
  id?: string;
  name?: string;
  /** YYYY-MM-DD inclusive */
  startDate?: string;
  /** YYYY-MM-DD inclusive */
  endDate?: string;
  active?: boolean;
}

export type CampusMode = 'full_campus' | 'class_only';

export interface CampusMicroMissionConfig {
  enabled: boolean;
  maxDurationMinutes: number;
  minTimeBeforeNextClassMinutes: number;
  walkingBufferMinutes: number;
  prepBufferMinutes: number;
}
export interface CollegeHolidayEntry {
  id: string;
  /** YYYY-MM-DD */
  date: string;
  reason: string;
  kind: 'holiday' | 'semester_break';
}

export interface CollegeExamDayEntry {
  id: string;
  /** YYYY-MM-DD */
  date: string;
  title: string;
  overrideStartTime?: string;
  overrideEndTime?: string;
  blocks?: CollegeScheduleBlock[];
  suppressFlexibleMissions?: boolean;
}

export interface CollegeScheduleException {
  id: string;
  /** YYYY-MM-DD (one-day exception; never mutates weekly defaults) */
  date: string;
  /** Optional YYYY-MM-DD expiry date after which this override no longer applies */
  expiresAtDate?: string;
  type: CollegeExceptionType;
  targetBlockId?: string;
  extendByMinutes?: number;
  revisedEndTime?: string;
  reason?: string;
  appliedAtIso?: string;
  block?: CollegeScheduleBlock;
  overrideWeekdaySchedule?: Partial<CollegeWeekdaySchedule>;
  note?: string;
  updatedAt: string;
}

export interface CollegeScheduleConfig {
  enabled: boolean;
  collegeName?: string;
  timezone: string;
  campusMode?: CampusMode;
  collegeModePaused?: boolean;
  campusMicroMissionConfig?: CampusMicroMissionConfig;
  activeWeekdays: WeekdayIndex[];
  weekdaySchedules: Record<WeekdayIndex, CollegeWeekdaySchedule>;
  semester?: CollegeSemesterConfig;
  semesters?: CollegeSemesterConfig[];
  weekCycleEnabled?: boolean;
  /** YYYY-MM-DD Monday anchor for Week A */
  weekCycleAnchorDate?: string;
  manualWeekOverride?: 'week_a' | 'week_b' | null;
  beforeClassPrepEnabled?: boolean;
  beforeClassPrepMinutes?: number;
  afterClassRevisionEnabled?: boolean;
  afterClassRevisionMinutes?: number;
  /** Explicit user-confirmed attended class block IDs keyed by YYYY-MM-DD */
  completedClassAttendedIds?: Record<string, string[]>;
  holidays: CollegeHolidayEntry[];
  examDays: CollegeExamDayEntry[];
  exceptions: CollegeScheduleException[];
  changeHistory?: Array<{
    id: string;
    changedOccurrenceId: string;
    sourceBlockId: string;
    scope: 'today_only' | 'selected_future_occurrence' | 'recurring_weekly' | 'remaining_semester';
    changeKind: 'reschedule' | 'replace' | 'venue_change' | 'cancel';
    originalSchedule: {
      dateStr: string;
      startTime: string;
      endTime: string;
      subjectName: string;
      subjectCode?: string;
      classType?: ClassType;
      room?: string;
      building?: string;
      campusLocation?: string;
      deliveryMode?: 'online' | 'offline' | 'hybrid';
    };
    newSchedule: {
      dateStr: string;
      startTime: string;
      endTime: string;
      subjectName: string;
      subjectCode?: string;
      classType?: ClassType;
      room?: string;
      building?: string;
      campusLocation?: string;
      deliveryMode?: 'online' | 'offline' | 'hybrid';
    };
    changedAtIso: string;
    reason?: string;
    initiatedByUid: string;
    version: number;
  }>;
  version: number;
  updatedAt: string;
}

export interface ResolvedCollegeBlock {
  /** Deterministic ID: `college:${uid}:${dateStr}:${blockId}` */
  deterministicId: string;
  sourceBlockId: string;
  dateStr: string;
  title: string;
  kind: PeriodKind;
  startMinute: number;
  endMinute: number;
  /** True only when missions are explicitly permitted in this block. */
  allowMissions: boolean;
  isFromException: boolean;
  subjectCode?: string;
  location?: string;
  subjectName?: string;
  teacherName?: string;
  room?: string;
  building?: string;
  campusLocation?: string;
  deliveryMode?: 'online' | 'offline' | 'hybrid';
  replacesBlockId?: string;
  replacesOccurrenceId?: string;
  classType?: ClassType;
  linkedSubjectCode?: string;
  linkedTopicIds?: string[];
  weekParity?: WeekParity;
  originalStartMinute?: number;
  originalEndMinute?: number;
  adjustmentType?: 'extended_class' | 'finished_early' | 'extra_class';
  adjustmentReason?: string;
  adjustmentAppliedAtIso?: string;
}

export interface ResolvedCollegeDaySchedule {
  dateStr: string;
  weekday: WeekdayIndex;
  timezone: string;
  weekParity: 'week_a' | 'week_b';
  activeSemesterName?: string;
  hasContradiction: boolean;
  contradictionDetails?: string;
  isCollegeDay: boolean;
  isHoliday: boolean;
  isSemesterBreak: boolean;
  isWithinSemester: boolean;
  isExamDay: boolean;
  holidayReason?: string;
  examTitle?: string;
  appliedExceptionTypes: CollegeExceptionType[];
  /** All resolved blocks sorted by startMinute. */
  allBlocks: ResolvedCollegeBlock[];
  /** Hard unavailable blocks (used for mission blocking & CalendarMissionAllocator). */
  hardBusyBlocks: ResolvedCollegeBlock[];
  /** Explicitly mission-enabled free/lunch/personal windows during college hours. */
  configuredFreeWindows: ResolvedCollegeBlock[];
}

export interface CollegeAvailabilityStatus {
  dateStr: string;
  minuteOfDay: number;
  timezone: string;
  collegeScheduleEnabled: boolean;
  campusMode: CampusMode;
  isCollegeModePaused: boolean;
  isCollegeModeActive: boolean;
  canAssignNewMission: boolean;
  canStartFocusSession: boolean;
  suppressNonEssentialNotifications: boolean;
  suppressMissionPopups: boolean;
  activeBlock: ResolvedCollegeBlock | null;
  nextBusyBlock: ResolvedCollegeBlock | null;
  nextClassBlock: ResolvedCollegeBlock | null;
  nextAvailableAtMinute: number | null;
  nextAvailableAtLabel: string | null;
  minutesUntilNextBusyBlock: number | null;
  minutesUntilNextClass: number | null;
  reason: string;
  busyIntervalsForAllocator: Array<{
    id: string;
    startMinute: number;
    endMinute: number;
    kind: PeriodKind;
    title: string;
  }>;
  freeWindowsToday: FreeTimeWindow[];
}

export interface CollegeTaskConflictInput {
  id: string;
  title: string;
  estimatedMinutes: number;
  schedulingMode: 'fixed_time' | 'flexible';
  fixedStartMinute?: number;
  fixedEndMinute?: number;
  supportsPartialExecution?: boolean;
  partialProgressPct?: number;
}

export interface CollegeTaskConflictResult {
  taskId: string;
  status:
    | 'can_start'
    | 'partial_allowed'
    | 'blocked_college_active'
    | 'deferred_conflict'
    | 'fixed_time_conflict';
  canStartNow: boolean;
  preservesPendingTask: boolean;
  preservesPartialProgress: boolean;
  availableMinutesBeforeBusy: number | null;
  suggestedRescheduleWindow: FreeTimeWindow | null;
  requiresUserApprovalToReschedule: boolean;
  reason: string;
}

export interface CollegeAutoResumeResult {
  status:
    | 'resumed_and_selected'
    | 'paused_for_college'
    | 'workload_limit_reached'
    | 'no_eligible_tasks';
  availability: CollegeAvailabilityStatus;
  rotationResult: RotationResolutionResult | null;
  cursorPreserved: boolean;
  tasksExpiredOrSkipped: false;
  reason: string;
}

/* ─── Constants & Defaults ─────────────────────────────────────────────────── */

const WEEKDAYS: readonly WeekdayIndex[] = [0, 1, 2, 3, 4, 5, 6];

export function createDefaultWeekdaySchedule(enabled: boolean): CollegeWeekdaySchedule {
  return {
    enabled,
    startTime: '09:00',
    endTime: '16:30',
    commuteBeforeMinutes: 30,
    commuteAfterMinutes: 30,
    blocks: enabled
      ? [
          {
            id: 'morning-lectures',
            title: 'Morning Lectures',
            kind: 'college_class',
            startTime: '09:00',
            endTime: '12:30',
            allowMissions: false,
          },
          {
            id: 'lunch',
            title: 'Lunch Break',
            kind: 'lunch_break',
            startTime: '12:30',
            endTime: '13:30',
            allowMissions: false,
          },
          {
            id: 'afternoon-labs',
            title: 'Afternoon Classes & Labs',
            kind: 'college_class',
            startTime: '13:30',
            endTime: '16:30',
            allowMissions: false,
          },
        ]
      : [],
  };
}

export function createDefaultCollegeScheduleConfig(
  timezone = 'Asia/Kolkata'
): CollegeScheduleConfig {
  return {
    enabled: false,
    collegeName: '',
    timezone,
    campusMode: 'full_campus',
    collegeModePaused: false,
    campusMicroMissionConfig: {
      enabled: false,
      maxDurationMinutes: 15,
      minTimeBeforeNextClassMinutes: 10,
      walkingBufferMinutes: 5,
      prepBufferMinutes: 5,
    },
    activeWeekdays: [1, 2, 3, 4, 5],
    weekdaySchedules: {
      0: createDefaultWeekdaySchedule(false),
      1: createDefaultWeekdaySchedule(true),
      2: createDefaultWeekdaySchedule(true),
      3: createDefaultWeekdaySchedule(true),
      4: createDefaultWeekdaySchedule(true),
      5: createDefaultWeekdaySchedule(true),
      6: createDefaultWeekdaySchedule(false),
    },
    holidays: [],
    examDays: [],
    exceptions: [],
    version: 1,
    updatedAt: new Date(0).toISOString(),
  };
}

/* ─── Time & ID Utilities ──────────────────────────────────────────────────── */

export function parseTimeToMinute(hhmm: string, fallback = 0): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec((hhmm || '').trim());
  if (!match) return fallback;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (
    !Number.isFinite(hours) ||
    !Number.isFinite(minutes) ||
    hours < 0 ||
    hours > 24 ||
    minutes < 0 ||
    minutes > 59
  ) {
    return fallback;
  }
  return Math.min(1440, hours * 60 + minutes);
}

export function formatMinuteToTime(minute: number): string {
  const clamped = Math.max(0, Math.min(1440, Math.round(minute)));
  const h = Math.floor(clamped / 60) % 24;
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function buildCollegeBlockDeterministicId(
  uid: string,
  dateStr: string,
  blockId: string
): string {
  const cleanUid = (uid || 'guest').trim() || 'guest';
  const cleanDate = (dateStr || 'unknown').trim();
  const cleanBlock = (blockId || 'block').trim();
  return `college:${cleanUid}:${cleanDate}:${cleanBlock}`;
}

function isBlockHardBusy(block: { kind: PeriodKind; allowMissions?: boolean }): boolean {
  if (block.kind === 'college_class' || block.kind === 'commute') {
    return true;
  }
  // Never assume lunch/free/personal periods are available unless explicitly opted in.
  return block.allowMissions !== true;
}

function parseIsoDateUtcMs(dateStr?: string): number | null {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const ms = Date.parse(`${dateStr}T00:00:00Z`);
  return Number.isFinite(ms) ? ms : null;
}

export function resolveAcademicWeekParity(
  config: CollegeScheduleConfig,
  dateStr: string
): 'week_a' | 'week_b' {
  if (config.manualWeekOverride === 'week_a' || config.manualWeekOverride === 'week_b') {
    return config.manualWeekOverride;
  }
  const anchor = config.weekCycleAnchorDate || config.semester?.startDate;
  const anchorMs = parseIsoDateUtcMs(anchor);
  const currentMs = parseIsoDateUtcMs(dateStr);
  if (anchorMs === null || currentMs === null) return 'week_a';
  const diffDays = Math.floor((currentMs - anchorMs) / 86_400_000);
  if (diffDays < 0) return 'week_a';
  const weekIndex = Math.floor(diffDays / 7);
  return weekIndex % 2 === 0 ? 'week_a' : 'week_b';
}

export function resolveActiveSemester(
  config: CollegeScheduleConfig,
  dateStr: string
): { isWithinSemester: boolean; activeSemesterName?: string } {
  const multi = config.semesters?.filter((s) => s.startDate || s.endDate) ?? [];
  if (multi.length > 0) {
    const matched = multi.find((s) => isDateWithinSemester(dateStr, s));
    return {
      isWithinSemester: Boolean(matched),
      activeSemesterName: matched?.name,
    };
  }
  return {
    isWithinSemester: isDateWithinSemester(dateStr, config.semester),
    activeSemesterName: config.semester?.name,
  };
}

function isDateWithinSemester(
  dateStr: string,
  semester?: CollegeSemesterConfig
): boolean {
  if (!semester) return true;
  if (semester.startDate && dateStr < semester.startDate) return false;
  if (semester.endDate && dateStr > semester.endDate) return false;
  return true;
}

function weekdayIndexFromDateParts(weekdayShort: string, now: Date, timezone: string): WeekdayIndex {
  const map: Record<string, WeekdayIndex> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  if (weekdayShort in map) return map[weekdayShort];
  try {
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      weekday: 'short',
    }).format(now);
    if (fmt in map) return map[fmt];
  } catch {
    // Fallback below
  }
  return (now.getUTCDay() as WeekdayIndex) ?? 1;
}

/* ─── Day Schedule Resolution ──────────────────────────────────────────────── */

export function resolveCollegeDaySchedule(
  config: CollegeScheduleConfig,
  now: Date = new Date(),
  uid = 'guest'
): ResolvedCollegeDaySchedule {
  const timezone = config.timezone || 'Asia/Kolkata';
  const zoned = getZonedDateParts(now, timezone);
  const dateStr = `${zoned.year}-${String(zoned.month).padStart(2, '0')}-${String(zoned.day).padStart(2, '0')}`;
  const weekday = (zoned.dayOfWeek as WeekdayIndex) ?? weekdayIndexFromDateParts('', now, timezone);

  const { isWithinSemester, activeSemesterName } = resolveActiveSemester(config, dateStr);
  const weekParity = resolveAcademicWeekParity(config, dateStr);
  const dayExceptions = config.exceptions.filter(
    (ex) =>
      ex.date === dateStr &&
      (!ex.expiresAtDate || dateStr <= ex.expiresAtDate)
  );
  const appliedExceptionTypes = dayExceptions.map((ex) => ex.type);

  const holidayRecord = config.holidays.find((h) => h.date === dateStr);
  const holidayException = dayExceptions.find(
    (ex) => ex.type === 'holiday' || ex.type === 'semester_break'
  );
  const isHoliday =
    holidayRecord?.kind === 'holiday' || holidayException?.type === 'holiday';
  const isSemesterBreak =
    holidayRecord?.kind === 'semester_break' ||
    holidayException?.type === 'semester_break';

  const examRecord = config.examDays.find((e) => e.date === dateStr);
  const examException = dayExceptions.find((ex) => ex.type === 'exam_schedule');
  const isExamDay = Boolean(examRecord || examException);

  const baseSchedule =
    config.weekdaySchedules[weekday] ?? createDefaultWeekdaySchedule(false);
  const changedTimetableEx = dayExceptions.find(
    (ex) => ex.type === 'changed_timetable'
  );

  // Merge one-day overrides without mutating config.weekdaySchedules
  const effectiveSchedule: CollegeWeekdaySchedule = {
    ...baseSchedule,
    ...(changedTimetableEx?.overrideWeekdaySchedule ?? {}),
    ...(examException?.overrideWeekdaySchedule ?? {}),
    blocks: [
      ...(examException?.overrideWeekdaySchedule?.blocks ??
        changedTimetableEx?.overrideWeekdaySchedule?.blocks ??
        examRecord?.blocks ??
        baseSchedule.blocks),
    ],
  };

  if (examRecord?.overrideStartTime) {
    effectiveSchedule.startTime = examRecord.overrideStartTime;
  }
  if (examRecord?.overrideEndTime) {
    effectiveSchedule.endTime = examRecord.overrideEndTime;
  }

  const cancelledBlockIds = new Set(
    dayExceptions
      .filter((ex) => ex.type === 'cancelled_class' && ex.targetBlockId)
      .map((ex) => ex.targetBlockId as string)
  );

  const isActiveWeekday =
    config.activeWeekdays.includes(weekday) && effectiveSchedule.enabled;

  const hasExtraOrSpecialToday = dayExceptions.some(
    (ex) => ex.type === 'extra_class' || ex.type === 'special_event'
  );

  if (
    !config.enabled ||
    !isWithinSemester ||
    isHoliday ||
    isSemesterBreak ||
    (!isActiveWeekday && !isExamDay && !hasExtraOrSpecialToday)
  ) {
    return {
      dateStr,
      weekday,
      timezone,
      weekParity,
      activeSemesterName,
      hasContradiction: false,
      isCollegeDay: false,
      isHoliday,
      isSemesterBreak,
      isWithinSemester,
      isExamDay,
      holidayReason: holidayRecord?.reason ?? holidayException?.note,
      examTitle: examRecord?.title ?? examException?.note,
      appliedExceptionTypes,
      allBlocks: [],
      hardBusyBlocks: [],
      configuredFreeWindows: [],
    };
  }

  const rawBlocks: Array<{ block: CollegeScheduleBlock; fromException: boolean }> = [];

  if (isActiveWeekday || isExamDay || changedTimetableEx) {
    for (const blk of effectiveSchedule.blocks) {
      if (cancelledBlockIds.has(blk.id)) continue;
      if (
        config.weekCycleEnabled &&
        blk.weekParity &&
        blk.weekParity !== 'all' &&
        blk.weekParity !== weekParity
      ) {
        continue;
      }
      rawBlocks.push({
        block: blk,
        fromException: Boolean(changedTimetableEx || examException || examRecord),
      });
    }
  }

  // Add one-day extra_class or special_event blocks
  for (const ex of dayExceptions) {
    if (
      (ex.type === 'extra_class' || ex.type === 'special_event') &&
      ex.block
    ) {
      rawBlocks.push({ block: ex.block, fromException: true });
    }
  }

  // Resolve times and detect if any campus blocks remain
  const resolvedBlocks: ResolvedCollegeBlock[] = [];
  let hasContradiction = false;
  let contradictionDetails: string | undefined;

  const adjustmentByBlockId = new Map<string, CollegeScheduleException>();
  for (const ex of dayExceptions) {
    if (
      (ex.type === 'extended_class' || ex.type === 'finished_early') &&
      ex.targetBlockId
    ) {
      const prevEx = adjustmentByBlockId.get(ex.targetBlockId);
      if (
        !prevEx ||
        (Date.parse(ex.updatedAt) || 0) >= (Date.parse(prevEx.updatedAt) || 0)
      ) {
        adjustmentByBlockId.set(ex.targetBlockId, ex);
      }
    }
  }

  for (const item of rawBlocks) {
    const startMinute = parseTimeToMinute(item.block.startTime, -1);
    let endMinute = parseTimeToMinute(item.block.endTime, -1);
    if (startMinute < 0 || endMinute < 0) {
      hasContradiction = true;
      contradictionDetails = `Invalid time range on "${item.block.title}" (${item.block.startTime}–${item.block.endTime}); treated as hard busy.`;
      resolvedBlocks.push({
        deterministicId: buildCollegeBlockDeterministicId(uid, dateStr, item.block.id),
        sourceBlockId: item.block.id,
        dateStr,
        title: item.block.title,
        kind: 'college_class',
        startMinute: 0,
        endMinute: 1440,
        allowMissions: false,
        isFromException: item.fromException,
      });
      continue;
    }
    if (endMinute <= startMinute) {
      // Midnight / overnight guard: clamp to end of current day
      endMinute = 1440;
    }

    const originalStartMinute = startMinute;
    const originalEndMinute = endMinute;
    let adjustmentType: ResolvedCollegeBlock['adjustmentType'] = item.fromException
      ? 'extra_class'
      : undefined;
    let adjustmentReason: string | undefined;
    let adjustmentAppliedAtIso: string | undefined;

    const adj = adjustmentByBlockId.get(item.block.id);
    if (adj) {
      adjustmentType = adj.type as 'extended_class' | 'finished_early';
      adjustmentReason = adj.reason || adj.note;
      adjustmentAppliedAtIso = adj.appliedAtIso || adj.updatedAt;
      if (adj.type === 'extended_class') {
        if (adj.revisedEndTime) {
          const parsedRev = parseTimeToMinute(adj.revisedEndTime, endMinute);
          endMinute = Math.min(1440, Math.max(startMinute, parsedRev));
        } else if (typeof adj.extendByMinutes === 'number' && adj.extendByMinutes > 0) {
          endMinute = Math.min(1440, endMinute + Math.round(adj.extendByMinutes));
        }
      } else if (adj.type === 'finished_early') {
        const earlyEnd = adj.revisedEndTime
          ? parseTimeToMinute(adj.revisedEndTime, startMinute)
          : startMinute;
        endMinute = Math.max(startMinute, Math.min(endMinute, earlyEnd));
      }
    }

    const campusMode: CampusMode = config.campusMode ?? 'full_campus';
    const allowMissions =
      campusMode === 'class_only' ? !isBlockHardBusy(item.block) : false;
    resolvedBlocks.push({
      deterministicId: buildCollegeBlockDeterministicId(uid, dateStr, item.block.id),
      sourceBlockId: item.block.id,
      dateStr,
      title: item.block.title,
      kind: item.block.kind,
      startMinute,
      endMinute,
      allowMissions,
      isFromException: item.fromException || Boolean(adj),
      subjectCode: item.block.subjectCode,
      location: item.block.location,
      subjectName: item.block.subjectName,
      teacherName: item.block.teacherName,
      room: item.block.room,
      classType: item.block.classType,
      linkedSubjectCode: item.block.linkedSubjectCode,
      linkedTopicIds: item.block.linkedTopicIds,
      weekParity: item.block.weekParity,
      originalStartMinute,
      originalEndMinute,
      adjustmentType,
      adjustmentReason,
      adjustmentAppliedAtIso,
    });
  }

  // If campus window is active and no explicit blocks exist (or to guard unscheduled campus gaps),
  // cover the campus span minus any explicitly allowed free/lunch/personal blocks.
  const campusStart = parseTimeToMinute(effectiveSchedule.startTime, 540);
  const campusEnd = parseTimeToMinute(effectiveSchedule.endTime, 990);
  if (
    (isActiveWeekday || isExamDay || changedTimetableEx) &&
    campusEnd > campusStart &&
    resolvedBlocks.length === 0 &&
    cancelledBlockIds.size === 0
  ) {
    resolvedBlocks.push({
      deterministicId: buildCollegeBlockDeterministicId(uid, dateStr, 'campus_day'),
      sourceBlockId: 'campus_day',
      dateStr,
      title: isExamDay
        ? examRecord?.title ?? 'College Exam Schedule'
        : config.collegeName
          ? `${config.collegeName} Hours`
          : 'College Hours',
      kind: 'college_class',
      startMinute: campusStart,
      endMinute: campusEnd,
      allowMissions: false,
      isFromException: Boolean(examRecord || examException || changedTimetableEx),
    });
  }

  // Compute commute buffers around earliest & latest non-cancelled busy block (or campus bounds)
  const nonCommuteBusy = resolvedBlocks.filter((b) => !b.allowMissions);
  if (nonCommuteBusy.length > 0) {
    const earliestStart = Math.min(...nonCommuteBusy.map((b) => b.startMinute));
    const latestEnd = Math.max(...nonCommuteBusy.map((b) => b.endMinute));

    if (effectiveSchedule.commuteBeforeMinutes > 0 && earliestStart > 0) {
      const commuteStart = Math.max(
        0,
        earliestStart - effectiveSchedule.commuteBeforeMinutes
      );
      if (commuteStart < earliestStart) {
        resolvedBlocks.push({
          deterministicId: buildCollegeBlockDeterministicId(
            uid,
            dateStr,
            'commute_before'
          ),
          sourceBlockId: 'commute_before',
          dateStr,
          title: 'Commute to College',
          kind: 'commute',
          startMinute: commuteStart,
          endMinute: earliestStart,
          allowMissions: false,
          isFromException: false,
        });
      }
    }

    if (effectiveSchedule.commuteAfterMinutes > 0 && latestEnd < 1440) {
      const commuteEnd = Math.min(
        1440,
        latestEnd + effectiveSchedule.commuteAfterMinutes
      );
      if (commuteEnd > latestEnd) {
        resolvedBlocks.push({
          deterministicId: buildCollegeBlockDeterministicId(
            uid,
            dateStr,
            'commute_after'
          ),
          sourceBlockId: 'commute_after',
          dateStr,
          title: 'Commute from College',
          kind: 'commute',
          startMinute: latestEnd,
          endMinute: commuteEnd,
          allowMissions: false,
          isFromException: false,
        });
      }
    }
  }

  // Never assume gaps between classes inside campus hours are free unless explicitly configured
  if ((isActiveWeekday || isExamDay) && nonCommuteBusy.length > 1) {
    const sortedForGaps = [...resolvedBlocks]
      .filter((b) => b.kind !== 'commute')
      .sort((a, b) => a.startMinute - b.startMinute || a.endMinute - b.endMinute);

    for (let i = 0; i < sortedForGaps.length - 1; i++) {
      const curr = sortedForGaps[i];
      const next = sortedForGaps[i + 1];
      if (next.startMinute > curr.endMinute) {
        resolvedBlocks.push({
          deterministicId: buildCollegeBlockDeterministicId(
            uid,
            dateStr,
            `campus_gap_${i}`
          ),
          sourceBlockId: `campus_gap_${i}`,
          dateStr,
          title: 'Between-Class Campus Period',
          kind: 'college_class',
          startMinute: curr.endMinute,
          endMinute: next.startMinute,
          allowMissions: false,
          isFromException: false,
        });
      }
    }
  }

  resolvedBlocks.sort(
    (a, b) =>
      a.startMinute - b.startMinute ||
      a.endMinute - b.endMinute ||
      a.deterministicId.localeCompare(b.deterministicId)
  );

  // Detect overlapping class blocks (contradictory timetable -> keep hard busy, never assume free)
  const classBlocks = resolvedBlocks.filter((b) => b.kind === 'college_class' && !b.sourceBlockId.startsWith('campus_gap_'));
  for (let i = 0; i < classBlocks.length - 1; i++) {
    if (classBlocks[i + 1].startMinute < classBlocks[i].endMinute) {
      hasContradiction = true;
      contradictionDetails = `Overlapping classes: "${classBlocks[i].title}" and "${classBlocks[i + 1].title}". Keeping overlapping period hard-blocked.`;
      break;
    }
  }

  const hardBusyBlocks = resolvedBlocks.filter((b) => !b.allowMissions);
  const configuredFreeWindows = resolvedBlocks.filter((b) => b.allowMissions);

  return {
    dateStr,
    weekday,
    timezone,
    weekParity,
    activeSemesterName,
    hasContradiction,
    contradictionDetails,
    isCollegeDay: hardBusyBlocks.length > 0 || configuredFreeWindows.length > 0,
    isHoliday,
    isSemesterBreak,
    isWithinSemester,
    isExamDay,
    holidayReason: holidayRecord?.reason ?? holidayException?.note,
    examTitle: examRecord?.title ?? examException?.note,
    appliedExceptionTypes,
    allBlocks: resolvedBlocks,
    hardBusyBlocks,
    configuredFreeWindows,
  };
}

/* ─── Availability & Notification/Focus Suppression ────────────────────────── */

export function evaluateCollegeAvailability(
  config: CollegeScheduleConfig,
  now: Date = new Date(),
  uid = 'guest'
): CollegeAvailabilityStatus {
  const timezone = config.timezone || 'Asia/Kolkata';
  const zoned = getZonedDateParts(now, timezone);
  const minuteOfDay = zoned.hour * 60 + zoned.minute;
  const day = resolveCollegeDaySchedule(config, now, uid);

  const busyIntervalsForAllocator = day.hardBusyBlocks.map((b) => ({
    id: b.deterministicId,
    startMinute: b.startMinute,
    endMinute: b.endMinute,
    kind: b.kind,
    title: b.title,
  }));

  const freeWindowsToday = computeFreeTimeWindows({
    intervals: busyIntervalsForAllocator.map((b) => ({
      intervalId: b.id,
      source: 'user_unavailable' as const,
      startMinute: b.startMinute,
      endMinute: b.endMinute,
      kind: 'hard_block' as const,
      label: b.title,
    })),
    workStartMinute: minuteOfDay,
    workEndMinute: 1440,
  });

  const campusMode: CampusMode = config.campusMode ?? 'full_campus';
  const isCollegeModePaused = Boolean(config.collegeModePaused);
  const nextClassBlock =
    day.allBlocks.find(
      (b) =>
        b.kind === 'college_class' &&
        !b.sourceBlockId.startsWith('campus_gap_') &&
        b.startMinute > minuteOfDay
    ) ?? null;
  const minutesUntilNextClass = nextClassBlock
    ? Math.max(0, nextClassBlock.startMinute - minuteOfDay)
    : null;

  if (!config.enabled || isCollegeModePaused) {
    return {
      dateStr: day.dateStr,
      minuteOfDay,
      timezone,
      collegeScheduleEnabled: config.enabled,
      campusMode,
      isCollegeModePaused,
      isCollegeModeActive: false,
      canAssignNewMission: true,
      canStartFocusSession: true,
      suppressNonEssentialNotifications: false,
      suppressMissionPopups: false,
      activeBlock: null,
      nextBusyBlock: null,
      nextClassBlock,
      nextAvailableAtMinute: minuteOfDay,
      nextAvailableAtLabel: formatMinuteToTime(minuteOfDay),
      minutesUntilNextBusyBlock: null,
      minutesUntilNextClass,
      reason: isCollegeModePaused
        ? 'College Mode is paused by user — normal scheduling active.'
        : 'College schedule integration is disabled.',
      busyIntervalsForAllocator,
      freeWindowsToday,
    };
  }

  const activeHardBlock =
    day.hardBusyBlocks.find(
      (b) => minuteOfDay >= b.startMinute && minuteOfDay < b.endMinute
    ) ?? null;

  const activeAllowedPeriod =
    day.configuredFreeWindows.find(
      (b) => minuteOfDay >= b.startMinute && minuteOfDay < b.endMinute
    ) ?? null;

  const nextBusyBlock =
    day.hardBusyBlocks.find((b) => b.startMinute > minuteOfDay) ?? null;

  if (activeHardBlock) {
    // Compute contiguous end across back-to-back hard busy blocks
    let resumeMinute = activeHardBlock.endMinute;
    for (const blk of day.hardBusyBlocks) {
      if (blk.startMinute <= resumeMinute && blk.endMinute > resumeMinute) {
        resumeMinute = blk.endMinute;
      }
    }

    return {
      dateStr: day.dateStr,
      minuteOfDay,
      timezone,
      collegeScheduleEnabled: true,
      campusMode,
      isCollegeModePaused: false,
      isCollegeModeActive: true,
      canAssignNewMission: false,
      canStartFocusSession: false,
      suppressNonEssentialNotifications: true,
      suppressMissionPopups: true,
      activeBlock: activeHardBlock,
      nextBusyBlock,
      nextClassBlock,
      nextAvailableAtMinute: resumeMinute,
      nextAvailableAtLabel: formatMinuteToTime(resumeMinute),
      minutesUntilNextBusyBlock: 0,
      minutesUntilNextClass,
      reason: `College Mode Active: ${activeHardBlock.title} (${formatMinuteToTime(activeHardBlock.startMinute)}–${formatMinuteToTime(activeHardBlock.endMinute)}).`,
      busyIntervalsForAllocator,
      freeWindowsToday,
    };
  }

  const minutesUntilNextBusyBlock = nextBusyBlock
    ? Math.max(0, nextBusyBlock.startMinute - minuteOfDay)
    : null;

  const reason = activeAllowedPeriod
    ? `Configured ${activeAllowedPeriod.title} allows missions until ${formatMinuteToTime(activeAllowedPeriod.endMinute)}.`
    : day.isHoliday
      ? `College holiday (${day.holidayReason || 'Holiday'}) — full day available.`
      : nextBusyBlock
        ? `Available now (${minutesUntilNextBusyBlock}m until ${nextBusyBlock.title} at ${formatMinuteToTime(nextBusyBlock.startMinute)}).`
        : 'Available — no remaining college blocks today.';

  return {
    dateStr: day.dateStr,
    minuteOfDay,
    timezone,
    collegeScheduleEnabled: true,
    campusMode,
    isCollegeModePaused: false,
    isCollegeModeActive: false,
    canAssignNewMission: true,
    canStartFocusSession: true,
    suppressNonEssentialNotifications: false,
    suppressMissionPopups: false,
    activeBlock: activeAllowedPeriod,
    nextBusyBlock,
    nextClassBlock,
    nextAvailableAtMinute: minuteOfDay,
    nextAvailableAtLabel: formatMinuteToTime(minuteOfDay),
    minutesUntilNextBusyBlock,
    minutesUntilNextClass,
    reason,
    busyIntervalsForAllocator,
    freeWindowsToday,
  };
}

/* ─── Task Time Conflict Handling ──────────────────────────────────────────── */

export function evaluateTaskAgainstCollegeSchedule(
  task: CollegeTaskConflictInput,
  config: CollegeScheduleConfig,
  now: Date = new Date(),
  uid = 'guest'
): CollegeTaskConflictResult {
  const availability = evaluateCollegeAvailability(config, now, uid);
  const estimated = Math.max(5, Math.round(task.estimatedMinutes || 25));

  const matchingWindow =
    availability.freeWindowsToday.find((w) => w.durationMinutes >= estimated) ??
    availability.freeWindowsToday[0] ??
    null;

  if (task.schedulingMode === 'fixed_time') {
    const fixedStart = task.fixedStartMinute ?? availability.minuteOfDay;
    const fixedEnd = task.fixedEndMinute ?? fixedStart + estimated;
    const conflictingBlock = availability.busyIntervalsForAllocator.find(
      (b) => fixedStart < b.endMinute && fixedEnd > b.startMinute
    );

    if (conflictingBlock) {
      return {
        taskId: task.id,
        status: 'fixed_time_conflict',
        canStartNow: false,
        preservesPendingTask: true,
        preservesPartialProgress: true,
        availableMinutesBeforeBusy: availability.minutesUntilNextBusyBlock,
        suggestedRescheduleWindow: matchingWindow,
        requiresUserApprovalToReschedule: true,
        reason: `Fixed-time task "${task.title}" (${formatMinuteToTime(fixedStart)}–${formatMinuteToTime(fixedEnd)}) conflicts with ${conflictingBlock.title} (${formatMinuteToTime(conflictingBlock.startMinute)}–${formatMinuteToTime(conflictingBlock.endMinute)}).`,
      };
    }
  }

  if (!availability.canAssignNewMission) {
    return {
      taskId: task.id,
      status: 'blocked_college_active',
      canStartNow: false,
      preservesPendingTask: true,
      preservesPartialProgress: true,
      availableMinutesBeforeBusy: 0,
      suggestedRescheduleWindow: matchingWindow,
      requiresUserApprovalToReschedule: true,
      reason: `${availability.reason} "${task.title}" remains pending and will resume at ${availability.nextAvailableAtLabel ?? 'next free slot'}.`,
    };
  }

  if (
    availability.minutesUntilNextBusyBlock !== null &&
    availability.minutesUntilNextBusyBlock < estimated
  ) {
    if (task.supportsPartialExecution) {
      return {
        taskId: task.id,
        status: 'partial_allowed',
        canStartNow: true,
        preservesPendingTask: true,
        preservesPartialProgress: true,
        availableMinutesBeforeBusy: availability.minutesUntilNextBusyBlock,
        suggestedRescheduleWindow: matchingWindow,
        requiresUserApprovalToReschedule: false,
        reason: `Partial execution allowed: ${availability.minutesUntilNextBusyBlock}m available before ${availability.nextBusyBlock?.title ?? 'college'} (full estimate ${estimated}m). Remaining progress will be preserved.`,
      };
    }

    return {
      taskId: task.id,
      status: 'deferred_conflict',
      canStartNow: false,
      preservesPendingTask: true,
      preservesPartialProgress: true,
      availableMinutesBeforeBusy: availability.minutesUntilNextBusyBlock,
      suggestedRescheduleWindow: matchingWindow,
      requiresUserApprovalToReschedule: true,
      reason: `Cannot fit "${task.title}" (${estimated}m) in the ${availability.minutesUntilNextBusyBlock}m window before ${availability.nextBusyBlock?.title ?? 'college block'}. Suggested next slot: ${matchingWindow ? `${formatMinuteToTime(matchingWindow.startMinute)}–${formatMinuteToTime(matchingWindow.endMinute)}` : 'after college'}.`,
    };
  }

  return {
    taskId: task.id,
    status: 'can_start',
    canStartNow: true,
    preservesPendingTask: true,
    preservesPartialProgress: true,
    availableMinutesBeforeBusy: availability.minutesUntilNextBusyBlock,
    suggestedRescheduleWindow: null,
    requiresUserApprovalToReschedule: false,
    reason: 'Sufficient time available outside college & commute blocks.',
  };
}

/* ─── Automatic Resume After College Ends ──────────────────────────────────── */

export function resumeAfterCollegeBlock(input: {
  uid: string;
  collegeConfig: CollegeScheduleConfig;
  rotationState: SequentialRotationState;
  dataset: RotationSourceDataset;
  requestId?: string | null;
  deviceId?: string | null;
  slotId?: string;
  dailyWorkloadLimit?: number;
  completedTodayCount?: number;
  now?: Date;
}): CollegeAutoResumeResult {
  const now = input.now ?? new Date();
  const availability = evaluateCollegeAvailability(
    input.collegeConfig,
    now,
    input.uid
  );

  if (!availability.canAssignNewMission) {
    return {
      status: 'paused_for_college',
      availability,
      rotationResult: null,
      cursorPreserved: true,
      tasksExpiredOrSkipped: false,
      reason: availability.reason,
    };
  }

  const limit = input.dailyWorkloadLimit ?? 0;
  const completedToday = input.completedTodayCount ?? 0;
  if (limit > 0 && completedToday >= limit) {
    return {
      status: 'workload_limit_reached',
      availability,
      rotationResult: null,
      cursorPreserved: true,
      tasksExpiredOrSkipped: false,
      reason: `Daily workload limit reached (${completedToday}/${limit}). Cursor preserved.`,
    };
  }

  const rotationResult = resolveSequentialRotation({
    currentState: input.rotationState,
    sources: {
      ...input.dataset,
      userId: input.dataset.userId || input.uid,
      todayStr: input.dataset.todayStr || availability.dateStr,
      timezone: input.dataset.timezone || availability.timezone,
      nowIso: input.dataset.nowIso || now.toISOString(),
    },
    requestId: input.requestId,
    deviceId: input.deviceId,
    slotId: input.slotId,
  });

  if (!rotationResult.activeMission) {
    return {
      status: 'no_eligible_tasks',
      availability,
      rotationResult,
      cursorPreserved: true,
      tasksExpiredOrSkipped: false,
      reason: 'College block ended, but no eligible tasks remain in Study, Habit, or Health queues.',
    };
  }

  return {
    status: 'resumed_and_selected',
    availability,
    rotationResult,
    cursorPreserved: true,
    tasksExpiredOrSkipped: false,
    reason: `Resumed after college: selected ${rotationResult.activeMission.title} (${rotationResult.activeMission.category}).`,
  };
}

/* ─── Persistence & Multi-Device Merge ─────────────────────────────────────── */

const STORAGE_PREFIX = 'focusflow:college_schedule:';

export function getCollegeScheduleStorageKey(uid?: string | null): string {
  return `${STORAGE_PREFIX}${(uid || 'guest').trim() || 'guest'}`;
}

export function normalizeCollegeScheduleConfig(
  raw: Partial<CollegeScheduleConfig> | null | undefined,
  fallbackTimezone = 'Asia/Kolkata'
): CollegeScheduleConfig {
  const base = createDefaultCollegeScheduleConfig(
    raw?.timezone || fallbackTimezone
  );
  if (!raw || typeof raw !== 'object') return base;

  const weekdaySchedules = { ...base.weekdaySchedules };
  for (const day of WEEKDAYS) {
    const incomingDay = raw.weekdaySchedules?.[day];
    if (incomingDay && typeof incomingDay === 'object') {
      weekdaySchedules[day] = {
        ...base.weekdaySchedules[day],
        ...incomingDay,
        blocks: Array.isArray(incomingDay.blocks)
          ? incomingDay.blocks.map((b) => ({ ...b }))
          : base.weekdaySchedules[day].blocks,
      };
    }
  }

  return {
    ...base,
    ...raw,
    timezone: raw.timezone || base.timezone,
    activeWeekdays: Array.isArray(raw.activeWeekdays)
      ? raw.activeWeekdays.filter((d): d is WeekdayIndex =>
          WEEKDAYS.includes(d as WeekdayIndex)
        )
      : base.activeWeekdays,
    weekdaySchedules,
    holidays: Array.isArray(raw.holidays) ? raw.holidays : [],
    examDays: Array.isArray(raw.examDays) ? raw.examDays : [],
    exceptions: Array.isArray(raw.exceptions) ? raw.exceptions : [],
    version: typeof raw.version === 'number' && raw.version > 0 ? raw.version : 1,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : base.updatedAt,
  };
}

export function loadCollegeScheduleConfig(
  uid?: string | null,
  fallbackTimezone = 'Asia/Kolkata'
): CollegeScheduleConfig {
  if (typeof localStorage === 'undefined') {
    return createDefaultCollegeScheduleConfig(fallbackTimezone);
  }
  try {
    const raw = localStorage.getItem(getCollegeScheduleStorageKey(uid));
    if (!raw) return createDefaultCollegeScheduleConfig(fallbackTimezone);
    return normalizeCollegeScheduleConfig(JSON.parse(raw), fallbackTimezone);
  } catch {
    return createDefaultCollegeScheduleConfig(fallbackTimezone);
  }
}

export function saveCollegeScheduleConfig(
  uid: string | null | undefined,
  config: CollegeScheduleConfig
): CollegeScheduleConfig {
  const normalized = normalizeCollegeScheduleConfig({
    ...config,
    version: Math.max(1, config.version || 1),
    updatedAt: config.updatedAt || new Date().toISOString(),
  });
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(
        getCollegeScheduleStorageKey(uid),
        JSON.stringify(normalized)
      );
    } catch {
      // Ignore quota / private-browsing storage errors
    }
  }
  return normalized;
}

export function mergeCollegeScheduleConfigs(
  local: CollegeScheduleConfig,
  incoming: CollegeScheduleConfig
): CollegeScheduleConfig {
  const localTime = Date.parse(local.updatedAt || '') || 0;
  const incomingTime = Date.parse(incoming.updatedAt || '') || 0;
  const primary =
    incoming.version > local.version ||
    (incoming.version === local.version && incomingTime >= localTime)
      ? incoming
      : local;
  const secondary = primary === incoming ? local : incoming;

  const exceptionMap = new Map<string, CollegeScheduleException>();
  for (const ex of secondary.exceptions) exceptionMap.set(ex.id, ex);
  for (const ex of primary.exceptions) exceptionMap.set(ex.id, ex);

  const holidayMap = new Map<string, CollegeHolidayEntry>();
  for (const h of secondary.holidays) holidayMap.set(h.id, h);
  for (const h of primary.holidays) holidayMap.set(h.id, h);

  const historyMap = new Map<
    string,
    NonNullable<CollegeScheduleConfig['changeHistory']>[number]
  >();
  for (const item of secondary.changeHistory ?? []) historyMap.set(item.id, item);
  for (const item of primary.changeHistory ?? []) historyMap.set(item.id, item);

  return normalizeCollegeScheduleConfig({
    ...primary,
    version: Math.max(local.version, incoming.version),
    updatedAt:
      incomingTime >= localTime ? incoming.updatedAt : local.updatedAt,
    exceptions: Array.from(exceptionMap.values()),
    holidays: Array.from(holidayMap.values()),
    changeHistory: Array.from(historyMap.values()),
  });
}

/* ─── Class Delay, Early Finish & Unexpected Extra Class Helpers ───────────── */

export function applyClassDelayOrEarlyFinish(
  config: CollegeScheduleConfig,
  input: {
    dateStr: string;
    targetBlockId: string;
    mode: 'extend' | 'custom_end' | 'finish_early';
    extendByMinutes?: number;
    revisedEndTime?: string;
    reason?: string;
    now?: Date;
  }
): CollegeScheduleConfig {
  const nowIso = (input.now ?? new Date()).toISOString();
  const type: CollegeExceptionType =
    input.mode === 'finish_early' ? 'finished_early' : 'extended_class';
  const id = `adj_${input.dateStr}_${input.targetBlockId}`;

  const nextException: CollegeScheduleException = {
    id,
    date: input.dateStr,
    expiresAtDate: input.dateStr,
    type,
    targetBlockId: input.targetBlockId,
    extendByMinutes: input.mode === 'extend' ? input.extendByMinutes : undefined,
    revisedEndTime:
      input.mode === 'custom_end' || input.mode === 'finish_early'
        ? input.revisedEndTime
        : undefined,
    reason: input.reason?.trim() || undefined,
    note: input.reason?.trim() || undefined,
    appliedAtIso: nowIso,
    updatedAt: nowIso,
  };

  const filtered = config.exceptions.filter((ex) => ex.id !== id);
  return {
    ...config,
    exceptions: [...filtered, nextException],
    version: (config.version || 1) + 1,
    updatedAt: nowIso,
  };
}

export function addUnexpectedExtraClass(
  config: CollegeScheduleConfig,
  input: {
    dateStr: string;
    title: string;
    startTime: string;
    endTime: string;
    linkedSubjectCode?: string;
    reason?: string;
    now?: Date;
  }
): CollegeScheduleConfig {
  const nowIso = (input.now ?? new Date()).toISOString();
  const slug = input.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
  const blockId = `extra_${input.dateStr}_${slug}_${input.startTime.replace(':', '')}`;
  const id = `exc_${blockId}`;

  const nextException: CollegeScheduleException = {
    id,
    date: input.dateStr,
    expiresAtDate: input.dateStr,
    type: 'extra_class',
    reason: input.reason?.trim() || undefined,
    note: input.reason?.trim() || input.title,
    appliedAtIso: nowIso,
    updatedAt: nowIso,
    block: {
      id: blockId,
      title: input.title.trim(),
      subjectName: input.title.trim(),
      kind: 'college_class',
      classType: 'lecture',
      linkedSubjectCode: input.linkedSubjectCode,
      startTime: input.startTime,
      endTime: input.endTime,
      allowMissions: false,
    },
  };

  const filtered = config.exceptions.filter((ex) => ex.id !== id);
  return {
    ...config,
    exceptions: [...filtered, nextException],
    version: (config.version || 1) + 1,
    updatedAt: nowIso,
  };
}
