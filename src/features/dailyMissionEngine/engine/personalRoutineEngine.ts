/**
 * FocusFlow Life OS — Personal Routine & Protected Time Management
 *
 * Unified Personal Availability System layered cleanly on top of:
 * - CollegeScheduleEngine (college & commute hard blocks)
 * - CalendarMissionAllocator (free time window computation)
 * - SequentialRotation (deterministic task selection; never duplicated)
 *
 * Invariants:
 * - Separates availability calculation from task selection.
 * - Never deletes, reorders, or auto-modifies user-created blocks or sleep schedules.
 * - Supports overnight blocks (e.g. Sleep 23:00 -> 07:00) across midnight safely.
 * - Never generates forced catch-up missions after waking.
 * - One-day exceptions never overwrite recurring routines.
 * - Preserves pending tasks and global OS rotation cursors when unavailable.
 */

import { getZonedDateParts } from '../../../lib/dateTime.ts';
import type {
  RotationResolutionResult,
  RotationSourceDataset,
  SequentialRotationState,
} from '../types/sequentialRotation.types.ts';
import {
  computeFreeTimeWindows,
  type FreeTimeWindow,
} from './calendarMissionAllocator.ts';
import {
  formatMinuteToTime,
  parseTimeToMinute,
  resolveCollegeDaySchedule,
  type CollegeScheduleConfig,
  type WeekdayIndex,
} from './collegeScheduleEngine.ts';
import { resolveSequentialRotation } from './sequentialRotation.ts';

/* ─── Types ────────────────────────────────────────────────────────────────── */

export type RoutineCategory =
  | 'college'
  | 'tuition_coaching'
  | 'sleep'
  | 'meals'
  | 'commute'
  | 'family_time'
  | 'personal_work'
  | 'exercise'
  | 'rest'
  | 'custom';

export type RoutineProtectionType =
  | 'hard_block'
  | 'protected_flexible'
  | 'available_window';

export type RoutineRecurrence = 'daily' | 'weekdays' | 'once';

export type BusyScheduleRepeatType =
  | 'once'
  | 'daily'
  | 'weekdays'
  | 'weekly'
  | 'custom_range';

export interface RoutineBlockConfig {
  id: string;
  title: string;
  category: RoutineCategory;
  customCategoryLabel?: string;
  protectionType: RoutineProtectionType;
  recurrence: RoutineRecurrence;
  /** Optional richer repeat metadata (backward-compatible with recurrence) */
  repeatType?: BusyScheduleRepeatType;
  /** Applicable when recurrence === 'weekdays' */
  weekdays?: WeekdayIndex[];
  /** Applicable when recurrence === 'once' (YYYY-MM-DD) */
  onceDate?: string;
  /** Optional YYYY-MM-DD inclusive start date */
  startDate?: string;
  /** Optional YYYY-MM-DD inclusive end date */
  endDate?: string;
  /** 24h HH:mm */
  startTime: string;
  /** 24h HH:mm (may be <= startTime for overnight blocks like 23:00–07:00) */
  endTime: string;
  /** Optional travel/prep buffer before the block (minutes) */
  bufferBeforeMinutes?: number;
  /** Optional cooldown/travel buffer after the block (minutes) */
  bufferAfterMinutes?: number;
  /** Optional description or venue note */
  description?: string;
  /** Temporary pause flag (keeps schedule intact without deleting) */
  paused?: boolean;
  /** Optional YYYY-MM-DD date after which a paused schedule auto-resumes */
  pausedUntilDate?: string;
  /** Explicit user approval to allow missions inside a protected_flexible block */
  userApprovedException?: boolean;
  enabled: boolean;
}

export type RoutineExceptionType =
  | 'skip_block'
  | 'allow_flexible_block'
  | 'override_block'
  | 'add_block'
  | 'holiday_mode';

export interface RoutineExceptionEntry {
  id: string;
  /** YYYY-MM-DD one-day exception */
  date: string;
  type: RoutineExceptionType;
  targetBlockId?: string;
  overrideBlock?: RoutineBlockConfig;
  note?: string;
  updatedAt: string;
}

export type QuickBusyReason =
  | 'personal_work'
  | 'travel'
  | 'family_time'
  | 'unexpected_event'
  | 'other';

export type QuickBusyDurationPreset =
  | '15m'
  | '30m'
  | '1h'
  | '2h'
  | 'custom'
  | 'rest_of_day'
  | 'until_time';

export interface QuickBusyOverride {
  id: string;
  startedAtIso: string;
  expiresAtIso: string;
  preset: QuickBusyDurationPreset;
  reason?: QuickBusyReason;
  customNote?: string;
  cancelledAtIso?: string | null;
  updatedAt: string;
  version: number;
}

export type RoutineEnergyLevel = 'high' | 'medium' | 'low';

export interface EnergyWindowConfig {
  id: string;
  label: string;
  level: RoutineEnergyLevel;
  /** 24h HH:mm */
  startTime: string;
  /** 24h HH:mm */
  endTime: string;
}

export interface ExamModeConfig {
  enabled: boolean;
  examName?: string;
  /** YYYY-MM-DD */
  examDate?: string;
  prioritySubjects?: string[];
  /** Extra daily study cap minutes while Exam Mode is active */
  dailyStudyBoostMinutes?: number;
  /** When true, marks low-priority non-study optional tasks as deferred during preview */
  suppressNonEssentialTasks?: boolean;
}

export interface PersonalRoutineConfig {
  enabled: boolean;
  timezone: string;
  blocks: RoutineBlockConfig[];
  exceptions: RoutineExceptionEntry[];
  quickBusyOverrides?: QuickBusyOverride[];
  /** Optional typical waking time (24h HH:mm) */
  wakeTime?: string;
  /** Optional typical sleeping time (24h HH:mm) */
  sleepTime?: string;
  /** Optional preferred study/work start time (24h HH:mm) */
  preferredStudyStartTime?: string;
  /** Optional preferred study/work end time (24h HH:mm) */
  preferredStudyEndTime?: string;
  /** Optional weekdays normally available for productive planning */
  availableWeekdays?: WeekdayIndex[];
  /** Optional minimum break between demanding tasks (minutes) */
  minBreakBetweenDemandingMinutes?: number;
  /** Optional user-defined energy windows (no health inference) */
  energyWindows?: EnergyWindowConfig[];
  /** Optional temporary Exam Mode priority overlay */
  examMode?: ExamModeConfig;
  /** Opt-in flag for bounded actual-vs-planned duration adaptation */
  adaptiveDurationEnabled?: boolean;
  /** Daily workload cap in minutes; prevents forced catch-up after sleep */
  dailyWorkloadLimitMinutes: number;
  transitionBufferMinutes: number;
  version: number;
  updatedAt: string;
}

export interface ResolvedRoutineInterval {
  id: string;
  sourceBlockId: string;
  source: 'personal_routine' | 'college_schedule';
  title: string;
  category: RoutineCategory;
  protectionType: RoutineProtectionType;
  startMinute: number;
  endMinute: number;
  crossesMidnightSegment: boolean;
  allowsMissionsNow: boolean;
  suppressNotifications: boolean;
}

export interface RoutineScheduleConflict {
  id: string;
  blockAId: string;
  blockATitle: string;
  blockACategory: RoutineCategory;
  blockBId: string;
  blockBTitle: string;
  blockBCategory: RoutineCategory;
  overlapStartMinute: number;
  overlapEndMinute: number;
  requiresUserResolution: true;
  blocksPreserved: true;
  reason: string;
}

export interface UnifiedAvailabilityDashboard {
  dateStr: string;
  minuteOfDay: number;
  timezone: string;
  isSleepActive: boolean;
  isHardBlocked: boolean;
  isProtectedFlexibleActive: boolean;
  isQuickBusyActive: boolean;
  quickBusyRemainingMinutes: number;
  quickBusyExpiresAtIso: string | null;
  activeQuickBusyOverride: QuickBusyOverride | null;
  canAssignNewMission: boolean;
  canStartFocusSession: boolean;
  suppressNonEssentialNotifications: boolean;
  activeBlock: ResolvedRoutineInterval | null;
  protectedBlocks: ResolvedRoutineInterval[];
  availableWindows: FreeTimeWindow[];
  nextAvailableAtMinute: number | null;
  nextAvailableAtLabel: string | null;
  minutesUntilNextBusyBlock: number | null;
  totalAvailableMinutes: number;
  pendingWorkloadMinutes: number;
  workloadFitsAvailableTime: boolean;
  conflicts: RoutineScheduleConflict[];
  reason: string;
}

export interface UnifiedMissionSelectionResult {
  status:
    | 'selected'
    | 'blocked_hard_block'
    | 'blocked_sleep'
    | 'blocked_protected_flexible'
    | 'insufficient_window_buffer'
    | 'workload_limit_reached'
    | 'no_eligible_tasks';
  availability: UnifiedAvailabilityDashboard;
  rotationResult: RotationResolutionResult | null;
  cursorPreserved: true;
  pendingTasksPreserved: true;
  forcedCatchUpAfterWaking: false;
  reason: string;
}

/* ─── Defaults ─────────────────────────────────────────────────────────────── */

export function createDefaultPersonalRoutineConfig(
  timezone = 'Asia/Kolkata'
): PersonalRoutineConfig {
  return {
    enabled: true,
    timezone,
    blocks: [
      {
        id: 'default_sleep',
        title: 'Night Sleep',
        category: 'sleep',
        protectionType: 'hard_block',
        recurrence: 'daily',
        startTime: '23:00',
        endTime: '07:00',
        enabled: true,
      },
    ],
    exceptions: [],
    dailyWorkloadLimitMinutes: 240,
    transitionBufferMinutes: 10,
    version: 1,
    updatedAt: new Date(0).toISOString(),
  };
}

/* ─── Date & Overnight Helpers ─────────────────────────────────────────────── */

function formatDateParts(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function getPreviousDateStr(dateStr: string): {
  dateStr: string;
  weekday: WeekdayIndex;
} {
  const ms = Date.parse(`${dateStr}T12:00:00Z`) - 86_400_000;
  const d = new Date(ms);
  return {
    dateStr: d.toISOString().slice(0, 10),
    weekday: d.getUTCDay() as WeekdayIndex,
  };
}

function blockMatchesDate(
  blk: RoutineBlockConfig,
  dateStr: string,
  weekday: WeekdayIndex
): boolean {
  if (!blk.enabled) return false;
  if (blk.paused) {
    if (!blk.pausedUntilDate || dateStr <= blk.pausedUntilDate) {
      return false;
    }
  }
  if (blk.startDate && dateStr < blk.startDate) return false;
  if (blk.endDate && dateStr > blk.endDate) return false;
  if (blk.recurrence === 'daily') return true;
  if (blk.recurrence === 'weekdays') {
    return Array.isArray(blk.weekdays) && blk.weekdays.includes(weekday);
  }
  if (blk.recurrence === 'once') {
    return blk.onceDate === dateStr;
  }
  return false;
}

/* ─── Resolution & Conflict Detection ──────────────────────────────────────── */

export function resolvePersonalRoutineForDate(
  routineConfig: PersonalRoutineConfig,
  collegeConfig: CollegeScheduleConfig | null | undefined,
  now: Date = new Date(),
  uid = 'guest'
): {
  dateStr: string;
  weekday: WeekdayIndex;
  minuteOfDay: number;
  timezone: string;
  intervals: ResolvedRoutineInterval[];
  conflicts: RoutineScheduleConflict[];
} {
  const timezone = routineConfig.timezone || collegeConfig?.timezone || 'Asia/Kolkata';
  const zoned = getZonedDateParts(now, timezone);
  const dateStr = formatDateParts(zoned.year, zoned.month, zoned.day);
  const weekday = zoned.dayOfWeek as WeekdayIndex;
  const minuteOfDay = zoned.hour * 60 + zoned.minute;
  const prev = getPreviousDateStr(dateStr);

  const intervals: ResolvedRoutineInterval[] = [];

  if (routineConfig.enabled) {
    const todayExceptions = routineConfig.exceptions.filter((e) => e.date === dateStr);
    const prevExceptions = routineConfig.exceptions.filter((e) => e.date === prev.dateStr);

    const skippedToday = new Set(
      todayExceptions
        .filter((e) => e.type === 'skip_block' && e.targetBlockId)
        .map((e) => e.targetBlockId as string)
    );
    const allowedFlexibleToday = new Set(
      todayExceptions
        .filter((e) => e.type === 'allow_flexible_block' && e.targetBlockId)
        .map((e) => e.targetBlockId as string)
    );
    const allowedFlexiblePrev = new Set(
      prevExceptions
        .filter((e) => e.type === 'allow_flexible_block' && e.targetBlockId)
        .map((e) => e.targetBlockId as string)
    );
    const overriddenToday = new Map<string, RoutineBlockConfig>();
    for (const ex of todayExceptions) {
      if (ex.type === 'override_block' && ex.targetBlockId && ex.overrideBlock) {
        overriddenToday.set(ex.targetBlockId, ex.overrideBlock);
      }
    }

    const pushBlockForToday = (
      blk: RoutineBlockConfig,
      isFromYesterdaySpillover: boolean
    ) => {
      const startMin = parseTimeToMinute(blk.startTime, 0);
      const endMin = parseTimeToMinute(blk.endTime, 0);
      const crossesMidnight = endMin <= startMin;

      let segStart = startMin;
      let segEnd = endMin;

      if (isFromYesterdaySpillover) {
        if (!crossesMidnight || endMin <= 0) return;
        segStart = 0;
        segEnd = endMin;
      } else if (crossesMidnight) {
        segStart = startMin;
        segEnd = 1440;
      }

      if (segEnd <= segStart) return;

      const isFlexibleAllowed =
        blk.protectionType === 'available_window' ||
        (blk.protectionType === 'protected_flexible' &&
          (Boolean(blk.userApprovedException) ||
            (isFromYesterdaySpillover
              ? allowedFlexiblePrev.has(blk.id)
              : allowedFlexibleToday.has(blk.id))));

      intervals.push({
        id: `routine:${uid}:${dateStr}:${blk.id}${isFromYesterdaySpillover ? ':cont' : ''}`,
        sourceBlockId: blk.id,
        source: 'personal_routine',
        title: blk.title,
        category: blk.category,
        protectionType: blk.protectionType,
        startMinute: segStart,
        endMinute: segEnd,
        crossesMidnightSegment: crossesMidnight,
        allowsMissionsNow: isFlexibleAllowed,
        suppressNotifications: blk.protectionType === 'hard_block',
      });

      // Emit optional before/after travel/transition buffers (skip sleep & spillover segments)
      if (!isFromYesterdaySpillover && blk.category !== 'sleep' && !isFlexibleAllowed) {
        const beforeBuf = Math.max(0, Math.round(blk.bufferBeforeMinutes ?? 0));
        if (beforeBuf > 0 && segStart > 0) {
          const bufStart = Math.max(0, segStart - beforeBuf);
          if (bufStart < segStart) {
            intervals.push({
              id: `routine:${uid}:${dateStr}:${blk.id}:buf_before`,
              sourceBlockId: blk.id,
              source: 'personal_routine',
              title: `${blk.title} (Buffer)`,
              category: 'commute',
              protectionType: 'hard_block',
              startMinute: bufStart,
              endMinute: segStart,
              crossesMidnightSegment: false,
              allowsMissionsNow: false,
              suppressNotifications: true,
            });
          }
        }
        const afterBuf = Math.max(0, Math.round(blk.bufferAfterMinutes ?? 0));
        if (afterBuf > 0 && segEnd < 1440 && !crossesMidnight) {
          const bufEnd = Math.min(1440, segEnd + afterBuf);
          if (bufEnd > segEnd) {
            intervals.push({
              id: `routine:${uid}:${dateStr}:${blk.id}:buf_after`,
              sourceBlockId: blk.id,
              source: 'personal_routine',
              title: `${blk.title} (Buffer)`,
              category: 'commute',
              protectionType: 'hard_block',
              startMinute: segEnd,
              endMinute: bufEnd,
              crossesMidnightSegment: false,
              allowsMissionsNow: false,
              suppressNotifications: true,
            });
          }
        }
      }
    };

    // Today's blocks (applying one-day exceptions without mutating routineConfig.blocks)
    for (const baseBlk of routineConfig.blocks) {
      if (skippedToday.has(baseBlk.id)) continue;
      const effectiveBlk = overriddenToday.get(baseBlk.id) ?? baseBlk;
      if (!blockMatchesDate(effectiveBlk, dateStr, weekday)) continue;
      pushBlockForToday(effectiveBlk, false);
    }

    // One-day added blocks
    for (const ex of todayExceptions) {
      if (ex.type === 'add_block' && ex.overrideBlock) {
        pushBlockForToday(ex.overrideBlock, false);
      }
    }

    // Yesterday's overnight blocks spilling into [00:00, endTime) today
    const skippedPrev = new Set(
      prevExceptions
        .filter((e) => e.type === 'skip_block' && e.targetBlockId)
        .map((e) => e.targetBlockId as string)
    );
    const overriddenPrev = new Map<string, RoutineBlockConfig>();
    for (const ex of prevExceptions) {
      if (ex.type === 'override_block' && ex.targetBlockId && ex.overrideBlock) {
        overriddenPrev.set(ex.targetBlockId, ex.overrideBlock);
      }
    }
    for (const baseBlk of routineConfig.blocks) {
      if (skippedPrev.has(baseBlk.id)) continue;
      const effectivePrevBlk = overriddenPrev.get(baseBlk.id) ?? baseBlk;
      if (!blockMatchesDate(effectivePrevBlk, prev.dateStr, prev.weekday)) continue;
      pushBlockForToday(effectivePrevBlk, true);
    }
    for (const ex of prevExceptions) {
      if (ex.type === 'add_block' && ex.overrideBlock) {
        pushBlockForToday(ex.overrideBlock, true);
      }
    }
  }

  const isHolidayModeToday =
    routineConfig.enabled &&
    routineConfig.exceptions.some(
      (e) => e.date === dateStr && e.type === 'holiday_mode' && !e.targetBlockId
    );

  // Merge College Schedule hard blocks (College & Commute) unless holiday_mode is active for dateStr
  if (collegeConfig?.enabled && !collegeConfig.collegeModePaused && !isHolidayModeToday) {
    const collegeDay = resolveCollegeDaySchedule(collegeConfig, now, uid);
    for (const cBlk of collegeDay.hardBusyBlocks) {
      intervals.push({
        id: cBlk.deterministicId,
        sourceBlockId: cBlk.sourceBlockId,
        source: 'college_schedule',
        title: cBlk.subjectName || cBlk.title,
        category: cBlk.kind === 'commute' ? 'commute' : 'college',
        protectionType: 'hard_block',
        startMinute: cBlk.startMinute,
        endMinute: cBlk.endMinute,
        crossesMidnightSegment: false,
        allowsMissionsNow: false,
        suppressNotifications: true,
      });
    }
  }

  intervals.sort(
    (a, b) =>
      a.startMinute - b.startMinute ||
      a.endMinute - b.endMinute ||
      a.id.localeCompare(b.id)
  );

  // Conflict detection: never silently delete or reorder user-created blocks
  const conflicts: RoutineScheduleConflict[] = [];
  const blockingIntervals = intervals.filter(
    (i) => i.protectionType !== 'available_window' && !i.sourceBlockId.startsWith('campus_gap_')
  );

  for (let i = 0; i < blockingIntervals.length; i++) {
    for (let j = i + 1; j < blockingIntervals.length; j++) {
      const a = blockingIntervals[i];
      const b = blockingIntervals[j];
      if (b.startMinute >= a.endMinute) break;
      if (a.sourceBlockId === b.sourceBlockId && a.source === b.source) continue;
      const overlapStart = Math.max(a.startMinute, b.startMinute);
      const overlapEnd = Math.min(a.endMinute, b.endMinute);
      if (overlapEnd > overlapStart) {
        conflicts.push({
          id: `conflict:${a.id}:${b.id}`,
          blockAId: a.sourceBlockId,
          blockATitle: a.title,
          blockACategory: a.category,
          blockBId: b.sourceBlockId,
          blockBTitle: b.title,
          blockBCategory: b.category,
          overlapStartMinute: overlapStart,
          overlapEndMinute: overlapEnd,
          requiresUserResolution: true,
          blocksPreserved: true,
          reason: `Overlap (${formatMinuteToTime(overlapStart)}–${formatMinuteToTime(overlapEnd)}): "${a.title}" (${a.category}) overlaps "${b.title}" (${b.category}).`,
        });
      }
    }
  }

  return {
    dateStr,
    weekday,
    minuteOfDay,
    timezone,
    intervals,
    conflicts,
  };
}

/* ─── Unified Availability Dashboard ───────────────────────────────────────── */

export function evaluateUnifiedAvailability(input: {
  routineConfig: PersonalRoutineConfig;
  collegeConfig?: CollegeScheduleConfig | null;
  pendingWorkloadMinutes?: number;
  now?: Date;
  uid?: string;
}): UnifiedAvailabilityDashboard {
  const now = input.now ?? new Date();
  const uid = input.uid ?? 'guest';
  const resolved = resolvePersonalRoutineForDate(
    input.routineConfig,
    input.collegeConfig,
    now,
    uid
  );

  const protectedBlocks = resolved.intervals.filter((i) => !i.allowsMissionsNow);

  const activeProtected =
    protectedBlocks.find(
      (b) => resolved.minuteOfDay >= b.startMinute && resolved.minuteOfDay < b.endMinute
    ) ?? null;

  const isSleepActive = activeProtected?.category === 'sleep';
  const isHardBlocked = activeProtected?.protectionType === 'hard_block';
  const isProtectedFlexibleActive =
    activeProtected?.protectionType === 'protected_flexible';

  const availableWindows = computeFreeTimeWindows({
    intervals: protectedBlocks.map((b) => ({
      intervalId: b.id,
      source: 'user_unavailable' as const,
      startMinute: b.startMinute,
      endMinute: b.endMinute,
      kind: 'hard_block' as const,
      label: b.title,
    })),
    workStartMinute: resolved.minuteOfDay,
    workEndMinute: 1440,
  });

  const totalAvailableMinutes = availableWindows.reduce(
    (sum, w) => sum + w.durationMinutes,
    0
  );
  const pendingWorkloadMinutes = Math.max(
    0,
    Math.round(input.pendingWorkloadMinutes ?? 0)
  );

  const nextProtected =
    protectedBlocks.find((b) => b.startMinute > resolved.minuteOfDay) ?? null;
  const minutesUntilNextBusyBlock = activeProtected
    ? 0
    : nextProtected
      ? Math.max(0, nextProtected.startMinute - resolved.minuteOfDay)
      : null;

  let nextAvailableAtMinute: number | null = resolved.minuteOfDay;
  if (activeProtected) {
    let resumeAt = activeProtected.endMinute;
    for (const blk of protectedBlocks) {
      if (blk.startMinute <= resumeAt && blk.endMinute > resumeAt) {
        resumeAt = blk.endMinute;
      }
    }
    nextAvailableAtMinute = resumeAt < 1440 ? resumeAt : null;
  }

  const activeQuickBusy = getActiveQuickBusyOverride(
    input.routineConfig.quickBusyOverrides ?? [],
    now
  );
  const isQuickBusyActive = Boolean(activeQuickBusy);
  const quickBusyRemainingMinutes = activeQuickBusy
    ? Math.max(
        1,
        Math.ceil((Date.parse(activeQuickBusy.expiresAtIso) - now.getTime()) / 60_000)
      )
    : 0;

  // Apply most restrictive applicable condition without overriding permanent College/Sleep blocks
  const canAssignNewMission = !activeProtected && !isQuickBusyActive;
  const canStartFocusSession =
    !isHardBlocked && !isProtectedFlexibleActive && !isQuickBusyActive;
  const suppressNonEssentialNotifications = Boolean(
    activeProtected?.suppressNotifications || isSleepActive || isQuickBusyActive
  );

  if (isQuickBusyActive && activeQuickBusy) {
    const busyEndZoned = getZonedDateParts(
      new Date(activeQuickBusy.expiresAtIso),
      resolved.timezone
    );
    const busyEndMinute = busyEndZoned.hour * 60 + busyEndZoned.minute;
    const busyEndDate = formatDateParts(
      busyEndZoned.year,
      busyEndZoned.month,
      busyEndZoned.day
    );
    if (busyEndDate === resolved.dateStr) {
      nextAvailableAtMinute =
        nextAvailableAtMinute !== null
          ? Math.max(nextAvailableAtMinute, busyEndMinute)
          : busyEndMinute;
    } else {
      // Rest-of-day or crosses midnight
      nextAvailableAtMinute = null;
    }
  }

  const reason = isSleepActive
    ? `Sleep Protection Active (${activeProtected?.title}): notifications suppressed until ${nextAvailableAtMinute !== null ? formatMinuteToTime(nextAvailableAtMinute) : 'wake time'}.`
    : isHardBlocked
      ? `Hard Block Active: ${activeProtected?.title} (${formatMinuteToTime(activeProtected?.startMinute ?? 0)}–${formatMinuteToTime(activeProtected?.endMinute ?? 0)}).`
      : isProtectedFlexibleActive
        ? `Protected Flexible Block: ${activeProtected?.title} (requires explicit user exception).`
        : isQuickBusyActive && activeQuickBusy
          ? `Quick Busy Active (${quickBusyRemainingMinutes}m remaining${activeQuickBusy.reason ? ` · ${activeQuickBusy.reason.replace('_', ' ')}` : ''}).`
          : nextProtected
            ? `Available now (${minutesUntilNextBusyBlock}m until ${nextProtected.title}).`
            : 'Available — no remaining protected blocks today.';

  return {
    dateStr: resolved.dateStr,
    minuteOfDay: resolved.minuteOfDay,
    timezone: resolved.timezone,
    isSleepActive,
    isHardBlocked,
    isProtectedFlexibleActive,
    isQuickBusyActive,
    quickBusyRemainingMinutes,
    quickBusyExpiresAtIso: activeQuickBusy?.expiresAtIso ?? null,
    activeQuickBusyOverride: activeQuickBusy,
    canAssignNewMission,
    canStartFocusSession,
    suppressNonEssentialNotifications,
    activeBlock: activeProtected,
    protectedBlocks,
    availableWindows,
    nextAvailableAtMinute,
    nextAvailableAtLabel:
      nextAvailableAtMinute !== null
        ? formatMinuteToTime(nextAvailableAtMinute)
        : null,
    minutesUntilNextBusyBlock,
    totalAvailableMinutes,
    pendingWorkloadMinutes,
    workloadFitsAvailableTime: pendingWorkloadMinutes <= totalAvailableMinutes,
    conflicts: resolved.conflicts,
    reason,
  };
}

/* ─── 6-Step Mission Engine Integration ────────────────────────────────────── */

export function selectMissionWithUnifiedAvailability(input: {
  uid: string;
  routineConfig: PersonalRoutineConfig;
  collegeConfig?: CollegeScheduleConfig | null;
  rotationState: SequentialRotationState;
  dataset: RotationSourceDataset;
  taskEstimatedMinutes?: number;
  completedMinutesToday?: number;
  pendingWorkloadMinutes?: number;
  now?: Date;
}): UnifiedMissionSelectionResult {
  const now = input.now ?? new Date();

  // Steps 1–4: Check current availability, hard blocks, flexible blocks, and next available window
  const availability = evaluateUnifiedAvailability({
    routineConfig: input.routineConfig,
    collegeConfig: input.collegeConfig,
    pendingWorkloadMinutes: input.pendingWorkloadMinutes,
    now,
    uid: input.uid,
  });

  if (availability.isSleepActive) {
    return {
      status: 'blocked_sleep',
      availability,
      rotationResult: null,
      cursorPreserved: true,
      pendingTasksPreserved: true,
      forcedCatchUpAfterWaking: false,
      reason: availability.reason,
    };
  }

  if (availability.isHardBlocked) {
    return {
      status: 'blocked_hard_block',
      availability,
      rotationResult: null,
      cursorPreserved: true,
      pendingTasksPreserved: true,
      forcedCatchUpAfterWaking: false,
      reason: availability.reason,
    };
  }

  if (availability.isProtectedFlexibleActive) {
    return {
      status: 'blocked_protected_flexible',
      availability,
      rotationResult: null,
      cursorPreserved: true,
      pendingTasksPreserved: true,
      forcedCatchUpAfterWaking: false,
      reason: availability.reason,
    };
  }

  if (availability.isQuickBusyActive) {
    return {
      status: 'blocked_hard_block',
      availability,
      rotationResult: null,
      cursorPreserved: true,
      pendingTasksPreserved: true,
      forcedCatchUpAfterWaking: false,
      reason: availability.reason,
    };
  }

  // Step 5: Match task duration & transition buffers + daily workload limit (no forced catch-up after waking)
  const taskMins = Math.max(5, input.taskEstimatedMinutes ?? 25);
  const bufferMins = Math.max(0, input.routineConfig.transitionBufferMinutes ?? 0);
  if (
    availability.minutesUntilNextBusyBlock !== null &&
    availability.minutesUntilNextBusyBlock < taskMins + bufferMins
  ) {
    return {
      status: 'insufficient_window_buffer',
      availability,
      rotationResult: null,
      cursorPreserved: true,
      pendingTasksPreserved: true,
      forcedCatchUpAfterWaking: false,
      reason: `Only ${availability.minutesUntilNextBusyBlock}m left before next block (need ${taskMins}m + ${bufferMins}m buffer).`,
    };
  }

  const completedMins = input.completedMinutesToday ?? 0;
  const dailyCap = input.routineConfig.dailyWorkloadLimitMinutes ?? 0;
  if (dailyCap > 0 && completedMins >= dailyCap) {
    return {
      status: 'workload_limit_reached',
      availability,
      rotationResult: null,
      cursorPreserved: true,
      pendingTasksPreserved: true,
      forcedCatchUpAfterWaking: false,
      reason: `Daily workload limit reached (${completedMins}/${dailyCap}m). No forced catch-up.`,
    };
  }

  // Step 6: Continue existing deterministic task-selection algorithm
  const rotationResult = resolveSequentialRotation({
    currentState: input.rotationState,
    sources: {
      ...input.dataset,
      userId: input.dataset.userId || input.uid,
      todayStr: input.dataset.todayStr || availability.dateStr,
      timezone: input.dataset.timezone || availability.timezone,
      nowIso: input.dataset.nowIso || now.toISOString(),
    },
  });

  if (!rotationResult.activeMission) {
    return {
      status: 'no_eligible_tasks',
      availability,
      rotationResult,
      cursorPreserved: true,
      pendingTasksPreserved: true,
      forcedCatchUpAfterWaking: false,
      reason: 'Available, but no eligible tasks remain.',
    };
  }

  return {
    status: 'selected',
    availability,
    rotationResult,
    cursorPreserved: true,
    pendingTasksPreserved: true,
    forcedCatchUpAfterWaking: false,
    reason: `Selected ${rotationResult.activeMission.title} (${rotationResult.activeMission.category}) in available window.`,
  };
}

/* ─── Persistence & Multi-Device Merge ─────────────────────────────────────── */

const ROUTINE_STORAGE_PREFIX = 'focusflow:personal_routine:';

export function getPersonalRoutineStorageKey(uid?: string | null): string {
  return `${ROUTINE_STORAGE_PREFIX}${(uid || 'guest').trim() || 'guest'}`;
}

function getRoutineStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window && window.localStorage) {
      return window.localStorage;
    }
    if (typeof localStorage !== 'undefined' && localStorage !== null) {
      return localStorage;
    }
    return null;
  } catch {
    return null;
  }
}

export function loadPersonalRoutineConfig(
  uid?: string | null,
  fallbackTimezone = 'Asia/Kolkata'
): PersonalRoutineConfig {
  const storage = getRoutineStorage();
  if (!storage) {
    return createDefaultPersonalRoutineConfig(fallbackTimezone);
  }
  try {
    const raw = storage.getItem(getPersonalRoutineStorageKey(uid));
    if (!raw) return createDefaultPersonalRoutineConfig(fallbackTimezone);
    const parsed = JSON.parse(raw) as Partial<PersonalRoutineConfig>;
    return {
      ...createDefaultPersonalRoutineConfig(parsed.timezone || fallbackTimezone),
      ...parsed,
      blocks: Array.isArray(parsed.blocks)
        ? parsed.blocks
        : createDefaultPersonalRoutineConfig(fallbackTimezone).blocks,
      exceptions: Array.isArray(parsed.exceptions) ? parsed.exceptions : [],
      quickBusyOverrides: Array.isArray(parsed.quickBusyOverrides)
        ? parsed.quickBusyOverrides
        : [],
    };
  } catch {
    return createDefaultPersonalRoutineConfig(fallbackTimezone);
  }
}

export function savePersonalRoutineConfig(
  uid: string | null | undefined,
  config: PersonalRoutineConfig
): PersonalRoutineConfig {
  const normalized: PersonalRoutineConfig = {
    ...config,
    version: Math.max(1, config.version || 1),
    updatedAt: config.updatedAt || new Date().toISOString(),
  };
  const storage = getRoutineStorage();
  if (storage) {
    try {
      storage.setItem(
        getPersonalRoutineStorageKey(uid),
        JSON.stringify(normalized)
      );
    } catch {
      // Ignore quota errors
    }
  }
  return normalized;
}

/* ─── Quick Busy Mode & Authoritative Expiry ───────────────────────────────── */

export function createQuickBusyOverride(input: {
  preset: QuickBusyDurationPreset;
  customMinutes?: number;
  untilTimeHHmm?: string;
  reason?: QuickBusyReason;
  customNote?: string;
  timezone?: string;
  now?: Date;
}): QuickBusyOverride {
  const now = input.now ?? new Date();
  const timezone = input.timezone || 'Asia/Kolkata';
  const startedAtIso = now.toISOString();
  let expiresMs = now.getTime();

  switch (input.preset) {
    case '15m':
      expiresMs += 15 * 60_000;
      break;
    case '30m':
      expiresMs += 30 * 60_000;
      break;
    case '1h':
      expiresMs += 60 * 60_000;
      break;
    case '2h':
      expiresMs += 120 * 60_000;
      break;
    case 'custom': {
      const mins = Math.max(1, Math.round(input.customMinutes ?? 20));
      expiresMs += mins * 60_000;
      break;
    }
    case 'rest_of_day': {
      const zoned = getZonedDateParts(now, timezone);
      const currentMin = zoned.hour * 60 + zoned.minute;
      const remainingMins = Math.max(1, 1440 - currentMin);
      expiresMs += remainingMins * 60_000;
      break;
    }
    case 'until_time': {
      const zoned = getZonedDateParts(now, timezone);
      const currentMin = zoned.hour * 60 + zoned.minute;
      const targetMin = parseTimeToMinute(input.untilTimeHHmm || '', currentMin + 30);
      const diffMins =
        targetMin > currentMin
          ? targetMin - currentMin
          : 1440 - currentMin + targetMin;
      expiresMs += Math.max(1, diffMins) * 60_000;
      break;
    }
  }

  return {
    id: `qb_${now.getTime().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    startedAtIso,
    expiresAtIso: new Date(expiresMs).toISOString(),
    preset: input.preset,
    reason: input.reason,
    customNote: input.customNote?.trim() || undefined,
    cancelledAtIso: null,
    updatedAt: startedAtIso,
    version: 1,
  };
}

export function getActiveQuickBusyOverride(
  overrides: readonly QuickBusyOverride[],
  now: Date = new Date()
): QuickBusyOverride | null {
  const nowMs = now.getTime();
  const active = overrides.filter((o) => {
    if (o.cancelledAtIso) return false;
    const startMs = Date.parse(o.startedAtIso);
    const expMs = Date.parse(o.expiresAtIso);
    if (!Number.isFinite(expMs)) return false;
    if (Number.isFinite(startMs) && nowMs < startMs) return false;
    return nowMs < expMs;
  });

  if (active.length === 0) return null;

  // Most restrictive: longest remaining expiry wins across overlapping overrides
  return [...active].sort(
    (a, b) => Date.parse(b.expiresAtIso) - Date.parse(a.expiresAtIso)
  )[0];
}

export function activateQuickBusyOverride(
  config: PersonalRoutineConfig,
  override: QuickBusyOverride,
  now: Date = new Date()
): PersonalRoutineConfig {
  const nowMs = now.getTime();
  // Prune already-expired overrides so stale overrides never accumulate
  const retained = (config.quickBusyOverrides ?? []).filter(
    (o) => !o.cancelledAtIso && Date.parse(o.expiresAtIso) > nowMs
  );
  return {
    ...config,
    quickBusyOverrides: [...retained, override],
    version: (config.version || 1) + 1,
    updatedAt: now.toISOString(),
  };
}

export function cancelQuickBusyOverride(
  config: PersonalRoutineConfig,
  overrideId?: string,
  now: Date = new Date()
): PersonalRoutineConfig {
  const nowIso = now.toISOString();
  const nextOverrides = (config.quickBusyOverrides ?? []).map((o) => {
    if (o.cancelledAtIso) return o;
    if (!overrideId || o.id === overrideId) {
      return {
        ...o,
        cancelledAtIso: nowIso,
        updatedAt: nowIso,
        version: (o.version || 1) + 1,
      };
    }
    return o;
  });
  return {
    ...config,
    quickBusyOverrides: nextOverrides,
    version: (config.version || 1) + 1,
    updatedAt: nowIso,
  };
}

export function resumeAfterQuickBusyExpiry(input: {
  uid: string;
  routineConfig: PersonalRoutineConfig;
  collegeConfig?: CollegeScheduleConfig | null;
  rotationState: SequentialRotationState;
  dataset: RotationSourceDataset;
  taskEstimatedMinutes?: number;
  completedMinutesToday?: number;
  pendingWorkloadMinutes?: number;
  now?: Date;
}): UnifiedMissionSelectionResult & { autoStartFocusSession: false } {
  const result = selectMissionWithUnifiedAvailability(input);
  return {
    ...result,
    // Never automatically begin a Focus Session without explicit user action
    autoStartFocusSession: false,
  };
}

export function mergePersonalRoutineConfigs(
  local: PersonalRoutineConfig,
  incoming: PersonalRoutineConfig
): PersonalRoutineConfig {
  const localMs = Date.parse(local.updatedAt || '') || 0;
  const incomingMs = Date.parse(incoming.updatedAt || '') || 0;
  const primary =
    incoming.version > local.version ||
    (incoming.version === local.version && incomingMs >= localMs)
      ? incoming
      : local;

  const overrideMap = new Map<string, QuickBusyOverride>();
  for (const o of local.quickBusyOverrides ?? []) overrideMap.set(o.id, o);
  for (const inc of incoming.quickBusyOverrides ?? []) {
    const cur = overrideMap.get(inc.id);
    if (
      !cur ||
      inc.version > cur.version ||
      (inc.version === cur.version &&
        (Date.parse(inc.updatedAt) || 0) >= (Date.parse(cur.updatedAt) || 0))
    ) {
      overrideMap.set(inc.id, inc);
    }
  }

  return {
    ...primary,
    quickBusyOverrides: Array.from(overrideMap.values()),
    version: Math.max(local.version, incoming.version),
    updatedAt: incomingMs >= localMs ? incoming.updatedAt : local.updatedAt,
  };
}

/* ─── Dynamic Class Adjustment Recalculation ───────────────────────────────── */

export function recalculateAvailabilityAfterClassAdjustment(input: {
  uid: string;
  collegeConfig: CollegeScheduleConfig;
  routineConfig: PersonalRoutineConfig;
  rotationState: SequentialRotationState;
  dataset: RotationSourceDataset;
  taskEstimatedMinutes?: number;
  completedMinutesToday?: number;
  pendingWorkloadMinutes?: number;
  now?: Date;
}): UnifiedMissionSelectionResult & {
  autoStartFocusSession: false;
  fixedEventsPreserved: true;
} {
  const result = selectMissionWithUnifiedAvailability({
    uid: input.uid,
    routineConfig: input.routineConfig,
    collegeConfig: input.collegeConfig,
    rotationState: input.rotationState,
    dataset: input.dataset,
    taskEstimatedMinutes: input.taskEstimatedMinutes,
    completedMinutesToday: input.completedMinutesToday,
    pendingWorkloadMinutes: input.pendingWorkloadMinutes,
    now: input.now,
  });

  return {
    ...result,
    autoStartFocusSession: false,
    fixedEventsPreserved: true,
  };
}

/* ─── Recurring Edit Scopes, Pause/Resume & One-Time Cancellation ─────────── */

export type RecurringEditScope = 'this_only' | 'this_and_future' | 'entire_series';

function addDaysIso(dateStr: string, days: number): string {
  const ms = Date.parse(`${dateStr}T12:00:00Z`) + days * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * Edits a recurring or one-time busy block safely without unnecessarily overwriting history.
 * - `this_only`: adds a one-day `override_block` exception for `dateStr`.
 * - `this_and_future`: ends the original series the day before `dateStr` and starts a new series at `dateStr`.
 * - `entire_series`: updates the block definition in place.
 */
export function editRoutineBlockOccurrence(
  config: PersonalRoutineConfig,
  input: {
    blockId: string;
    dateStr: string;
    patch: Partial<Omit<RoutineBlockConfig, 'id'>>;
    scope: RecurringEditScope;
    note?: string;
    now?: Date;
  }
): PersonalRoutineConfig {
  const nowIso = (input.now ?? new Date()).toISOString();
  const target = config.blocks.find((b) => b.id === input.blockId);
  if (!target) return config;

  if (input.scope === 'this_only') {
    const excId = `rtexc_ovr_${input.dateStr}_${input.blockId}`;
    const overrideBlock: RoutineBlockConfig = {
      ...target,
      ...input.patch,
      id: target.id,
      recurrence: 'once',
      onceDate: input.dateStr,
      startDate: undefined,
      endDate: undefined,
    };
    const nextExc: RoutineExceptionEntry = {
      id: excId,
      date: input.dateStr,
      type: 'override_block',
      targetBlockId: target.id,
      overrideBlock,
      note: input.note?.trim() || `Modified occurrence on ${input.dateStr}`,
      updatedAt: nowIso,
    };
    return {
      ...config,
      exceptions: [...config.exceptions.filter((e) => e.id !== excId), nextExc],
      version: (config.version || 1) + 1,
      updatedAt: nowIso,
    };
  }

  if (input.scope === 'this_and_future' && target.recurrence !== 'once') {
    const previousDay = addDaysIso(input.dateStr, -1);
    const keepOriginal = !target.startDate || target.startDate <= previousDay;
    const splitId = `${target.id}_from_${input.dateStr.replace(/-/g, '')}`;
    const updatedOriginal: RoutineBlockConfig = {
      ...target,
      endDate: previousDay,
    };
    const futureSeries: RoutineBlockConfig = {
      ...target,
      ...input.patch,
      id: splitId,
      startDate: input.dateStr,
      endDate: input.patch.endDate ?? target.endDate,
    };
    const nextBlocks = keepOriginal
      ? config.blocks.flatMap((b) =>
          b.id === target.id ? [updatedOriginal, futureSeries] : [b]
        )
      : config.blocks.map((b) =>
          b.id === target.id ? { ...target, ...input.patch, startDate: input.dateStr } : b
        );
    return {
      ...config,
      blocks: nextBlocks,
      version: (config.version || 1) + 1,
      updatedAt: nowIso,
    };
  }

  return {
    ...config,
    blocks: config.blocks.map((b) =>
      b.id === target.id ? { ...b, ...input.patch, id: target.id } : b
    ),
    version: (config.version || 1) + 1,
    updatedAt: nowIso,
  };
}

/**
 * Cancels a single occurrence (e.g., holiday or cancelled coaching class) on `dateStr`
 * without altering the recurring schedule definition.
 */
export function cancelRoutineOccurrenceForDate(
  config: PersonalRoutineConfig,
  input: { blockId: string; dateStr: string; note?: string; now?: Date }
): PersonalRoutineConfig {
  const nowIso = (input.now ?? new Date()).toISOString();
  const excId = `rtexc_skip_${input.dateStr}_${input.blockId}`;
  const entry: RoutineExceptionEntry = {
    id: excId,
    date: input.dateStr,
    type: 'skip_block',
    targetBlockId: input.blockId,
    note: input.note?.trim() || 'Cancelled / Holiday',
    updatedAt: nowIso,
  };
  return {
    ...config,
    exceptions: [...config.exceptions.filter((e) => e.id !== excId), entry],
    version: (config.version || 1) + 1,
    updatedAt: nowIso,
  };
}

export function pauseRoutineBlock(
  config: PersonalRoutineConfig,
  blockId: string,
  pausedUntilDate?: string,
  now: Date = new Date()
): PersonalRoutineConfig {
  return {
    ...config,
    blocks: config.blocks.map((b) =>
      b.id === blockId ? { ...b, paused: true, pausedUntilDate: pausedUntilDate || undefined } : b
    ),
    version: (config.version || 1) + 1,
    updatedAt: now.toISOString(),
  };
}

export function resumeRoutineBlock(
  config: PersonalRoutineConfig,
  blockId: string,
  now: Date = new Date()
): PersonalRoutineConfig {
  return {
    ...config,
    blocks: config.blocks.map((b) =>
      b.id === blockId ? { ...b, paused: false, pausedUntilDate: undefined } : b
    ),
    version: (config.version || 1) + 1,
    updatedAt: now.toISOString(),
  };
}

/* ─── Existing Task Conflict Detection & Feasibility Analysis ─────────────── */

export interface BusyTimeTaskConflict {
  id: string;
  taskId: string | null;
  timeBlockId: string;
  title: string;
  dateStr: string;
  startMinute: number;
  endMinute: number;
  conflictingBusyId: string;
  conflictingBusyTitle: string;
  conflictingBusyStartMinute: number;
  conflictingBusyEndMinute: number;
  recommendedSlot: { startMinute: number; endMinute: number } | null;
  isManual: boolean;
  requiresUserApproval: true;
  preservesCompletionHistory: true;
  reason: string;
}

/**
 * Detects existing scheduled TimeBlocks/tasks that overlap active busy intervals on `dateStr`.
 * Never modifies or deletes tasks; completed items are always ignored.
 */
export function detectTaskConflictsWithBusySchedule(input: {
  dateStr: string;
  timeBlocks: ReadonlyArray<{
    id: string;
    taskId?: string | null;
    title: string;
    date: string;
    startMinute: number;
    endMinute: number;
    completed?: boolean;
    deletedAt?: string | null;
    notes?: string | null;
  }>;
  routineConfig: PersonalRoutineConfig;
  collegeConfig?: CollegeScheduleConfig | null;
  uid?: string;
}): BusyTimeTaskConflict[] {
  const noon = new Date(`${input.dateStr}T12:00:00Z`);
  const resolved = resolvePersonalRoutineForDate(
    input.routineConfig,
    input.collegeConfig,
    noon,
    input.uid ?? 'guest'
  );
  const busy = resolved.intervals.filter((i) => !i.allowsMissionsNow);
  if (busy.length === 0) return [];

  const prefStart = parseTimeToMinute(
    input.routineConfig.preferredStudyStartTime || '07:00',
    7 * 60
  );
  const prefEnd = parseTimeToMinute(
    input.routineConfig.preferredStudyEndTime || '22:00',
    22 * 60
  );
  const freeWindows = computeFreeTimeWindows({
    intervals: busy.map((b) => ({
      intervalId: b.id,
      startMinute: b.startMinute,
      endMinute: b.endMinute,
      kind: 'hard_block' as const,
    })),
    workStartMinute: prefStart,
    workEndMinute: prefEnd > prefStart ? prefEnd : 1320,
  });

  const fallbackWindows =
    freeWindows.length > 0
      ? freeWindows
      : computeFreeTimeWindows({
          intervals: busy.map((b) => ({
            intervalId: b.id,
            startMinute: b.startMinute,
            endMinute: b.endMinute,
            kind: 'hard_block' as const,
          })),
          workStartMinute: 360,
          workEndMinute: 1380,
        });

  const conflicts: BusyTimeTaskConflict[] = [];
  for (const tb of input.timeBlocks) {
    if (!tb || tb.deletedAt || tb.completed || tb.date !== input.dateStr) continue;
    if (tb.endMinute <= tb.startMinute) continue;

    const hit = busy.find(
      (b) => tb.startMinute < b.endMinute && b.startMinute < tb.endMinute
    );
    if (!hit) continue;

    const duration = Math.max(10, tb.endMinute - tb.startMinute);
    const rec =
      fallbackWindows.find((w) => w.durationMinutes >= duration) ?? null;

    conflicts.push({
      id: `tb_conflict_${tb.id}_${hit.id}`,
      taskId: tb.taskId ?? null,
      timeBlockId: tb.id,
      title: tb.title,
      dateStr: input.dateStr,
      startMinute: tb.startMinute,
      endMinute: tb.endMinute,
      conflictingBusyId: hit.id,
      conflictingBusyTitle: hit.title,
      conflictingBusyStartMinute: hit.startMinute,
      conflictingBusyEndMinute: hit.endMinute,
      recommendedSlot: rec
        ? { startMinute: rec.startMinute, endMinute: rec.startMinute + duration }
        : null,
      isManual: !(tb.notes || '').includes('[Auto]'),
      requiresUserApproval: true,
      preservesCompletionHistory: true,
      reason: `"${tb.title}" (${formatMinuteToTime(tb.startMinute)}–${formatMinuteToTime(tb.endMinute)}) overlaps busy block "${hit.title}" (${formatMinuteToTime(hit.startMinute)}–${formatMinuteToTime(hit.endMinute)}).`,
    });
  }

  return conflicts;
}

export interface ScheduleFeasibilityReport {
  feasible: boolean;
  requiredMinutes: number;
  availableMinutes: number;
  shortfallMinutes: number;
  explanation: string;
  suggestions: string[];
}

/**
 * Explains truthfully when available time is insufficient to fit requested workload
 * instead of silently squeezing tasks into busy periods.
 */
export function analyzeScheduleFeasibility(input: {
  requiredMinutes: number;
  availableMinutes: number;
  daysRemaining?: number;
  dailyCapMinutes?: number;
}): ScheduleFeasibilityReport {
  const required = Math.max(0, Math.round(input.requiredMinutes));
  const available = Math.max(0, Math.round(input.availableMinutes));
  const days = Math.max(1, Math.round(input.daysRemaining ?? 1));
  const effectiveAvailable =
    typeof input.dailyCapMinutes === 'number' && input.dailyCapMinutes > 0
      ? Math.min(available, Math.round(input.dailyCapMinutes) * days)
      : available;

  if (required <= effectiveAvailable) {
    return {
      feasible: true,
      requiredMinutes: required,
      availableMinutes: effectiveAvailable,
      shortfallMinutes: 0,
      explanation: `Plan fits within available time (${required}m required / ${effectiveAvailable}m available).`,
      suggestions: [],
    };
  }

  const shortfall = required - effectiveAvailable;
  return {
    feasible: false,
    requiredMinutes: required,
    availableMinutes: effectiveAvailable,
    shortfallMinutes: shortfall,
    explanation: `Cannot fit ${required}m of tasks into ${effectiveAvailable}m of available time (short by ${shortfall}m). Busy blocks were strictly preserved.`,
    suggestions: [
      `Extend the goal deadline to spread the extra ${shortfall}m across more days.`,
      'Increase your preferred study/work window or daily maximum productive hours.',
      'Reduce optional activities or lower-priority tasks for today.',
      'Enable an additional working day (e.g., Sunday) or rebalance workload.',
    ],
  };
}

export interface BusyTimeNotificationCandidate {
  dedupeKey: string;
  kind: 'upcoming_busy' | 'task_conflict';
  title: string;
  description: string;
  scheduledAtMinute: number;
}

/**
 * Builds duplicate-safe notification candidates for upcoming busy blocks and active conflicts.
 * Respects user notification consent and suppresses duplicates via caller-provided seen keys.
 */
export function collectBusyTimeNotificationCandidates(input: {
  dateStr: string;
  minuteOfDay: number;
  routineConfig: PersonalRoutineConfig;
  collegeConfig?: CollegeScheduleConfig | null;
  notificationsEnabled: boolean;
  leadMinutes?: number;
  conflicts?: readonly BusyTimeTaskConflict[];
  seenDedupeKeys?: ReadonlySet<string>;
  uid?: string;
}): BusyTimeNotificationCandidate[] {
  if (!input.notificationsEnabled) return [];
  const lead = Math.max(5, Math.min(60, Math.round(input.leadMinutes ?? 15)));
  const seen = input.seenDedupeKeys;
  const noon = new Date(`${input.dateStr}T12:00:00Z`);
  const resolved = resolvePersonalRoutineForDate(
    input.routineConfig,
    input.collegeConfig,
    noon,
    input.uid ?? 'guest'
  );

  const out: BusyTimeNotificationCandidate[] = [];
  for (const blk of resolved.intervals) {
    if (blk.allowsMissionsNow || blk.category === 'sleep') continue;
    const minsUntil = blk.startMinute - input.minuteOfDay;
    if (minsUntil > 0 && minsUntil <= lead) {
      const dedupeKey = `busy:${input.dateStr}:${blk.sourceBlockId}:${blk.startMinute}`;
      if (seen?.has(dedupeKey)) continue;
      out.push({
        dedupeKey,
        kind: 'upcoming_busy',
        title: `Upcoming: ${blk.title}`,
        description: `Starts in ${minsUntil}m (${formatMinuteToTime(blk.startMinute)}–${formatMinuteToTime(blk.endMinute)})`,
        scheduledAtMinute: blk.startMinute,
      });
    }
  }

  for (const c of input.conflicts ?? []) {
    const dedupeKey = `busy_conflict:${input.dateStr}:${c.timeBlockId}:${c.conflictingBusyId}`;
    if (seen?.has(dedupeKey)) continue;
    out.push({
      dedupeKey,
      kind: 'task_conflict',
      title: `Schedule Conflict: ${c.title}`,
      description: c.reason,
      scheduledAtMinute: c.startMinute,
    });
  }

  return out;
}

/* ─── Energy-Aware Slot Matching (Optional, User-Configured Only) ──────────── */

export interface EnergyMatchResult {
  score: number;
  matchedLevel: RoutineEnergyLevel | null;
  matchedLabel: string | null;
}

/**
 * Scores a candidate minute-of-day slot against optional user-defined energy windows.
 * Never infers health or personal state; returns neutral score 0 when no windows exist.
 */
export function matchTaskToEnergyWindow(input: {
  slotStartMinute: number;
  taskDemand: RoutineEnergyLevel;
  energyWindows?: readonly EnergyWindowConfig[];
}): EnergyMatchResult {
  const windows = input.energyWindows ?? [];
  if (windows.length === 0) {
    return { score: 0, matchedLevel: null, matchedLabel: null };
  }
  const hit = windows.find((w) => {
    const start = parseTimeToMinute(w.startTime, -1);
    const end = parseTimeToMinute(w.endTime, -1);
    if (start < 0 || end <= start) return false;
    return input.slotStartMinute >= start && input.slotStartMinute < end;
  });
  if (!hit) {
    return { score: 0, matchedLevel: null, matchedLabel: null };
  }
  const rank: Record<RoutineEnergyLevel, number> = { low: 1, medium: 2, high: 3 };
  const diff = Math.abs(rank[hit.level] - rank[input.taskDemand]);
  const score = diff === 0 ? 10 : diff === 1 ? 4 : -4;
  return { score, matchedLevel: hit.level, matchedLabel: hit.label };
}

/* ─── Explicit Task Splitting vs Non-Splittable Enforcement ────────────────── */

export interface SplitTaskSessionInput {
  taskId: string;
  title: string;
  totalMinutes: number;
  splittable: boolean;
  minSessionMinutes?: number;
  maxSessionMinutes?: number;
}

export interface PlannedTaskSession {
  sessionId: string;
  taskId: string;
  title: string;
  partIndex: number;
  totalParts: number;
  durationMinutes: number;
}

/**
 * Splits a task into ordered focus sessions only when `splittable === true`.
 * Non-splittable tasks are returned as a single intact session.
 */
export function planTaskSessionsWithSplitting(
  input: SplitTaskSessionInput
): PlannedTaskSession[] {
  const total = Math.max(5, Math.round(input.totalMinutes));
  if (!input.splittable) {
    return [
      {
        sessionId: `${input.taskId}:part_1`,
        taskId: input.taskId,
        title: input.title,
        partIndex: 1,
        totalParts: 1,
        durationMinutes: total,
      },
    ];
  }

  const maxChunk = Math.max(15, Math.round(input.maxSessionMinutes ?? 60));
  const minChunk = Math.max(10, Math.min(maxChunk, Math.round(input.minSessionMinutes ?? 20)));
  if (total <= maxChunk) {
    return [
      {
        sessionId: `${input.taskId}:part_1`,
        taskId: input.taskId,
        title: input.title,
        partIndex: 1,
        totalParts: 1,
        durationMinutes: total,
      },
    ];
  }

  const chunks: number[] = [];
  let remaining = total;
  while (remaining > 0) {
    if (remaining <= maxChunk) {
      if (chunks.length > 0 && remaining < minChunk) {
        chunks[chunks.length - 1] += remaining;
      } else {
        chunks.push(remaining);
      }
      break;
    }
    chunks.push(maxChunk);
    remaining -= maxChunk;
  }

  return chunks.map((durationMinutes, idx) => ({
    sessionId: `${input.taskId}:part_${idx + 1}`,
    taskId: input.taskId,
    title: chunks.length > 1 ? `${input.title} (Part ${idx + 1}/${chunks.length})` : input.title,
    partIndex: idx + 1,
    totalParts: chunks.length,
    durationMinutes,
  }));
}

/* ─── Bounded Actual vs Planned Duration Adaptation ────────────────────────── */

export interface DurationAdaptationResult {
  plannedMinutes: number;
  adaptedEstimateMinutes: number;
  sampleCount: number;
  adjustmentApplied: boolean;
  reason: string;
}

/**
 * Computes a separate, bounded duration estimate from historical actual session lengths.
 * Never overwrites the user's planned duration and caps shift within ±35%.
 */
export function computeBoundedDurationEstimate(input: {
  plannedMinutes: number;
  actualSamplesMinutes: readonly number[];
  enabled: boolean;
}): DurationAdaptationResult {
  const planned = Math.max(5, Math.round(input.plannedMinutes));
  if (!input.enabled) {
    return {
      plannedMinutes: planned,
      adaptedEstimateMinutes: planned,
      sampleCount: 0,
      adjustmentApplied: false,
      reason: 'Adaptive duration disabled — using planned duration.',
    };
  }
  const valid = input.actualSamplesMinutes.filter(
    (n) => Number.isFinite(n) && n >= 5 && n <= 480
  );
  if (valid.length < 2) {
    return {
      plannedMinutes: planned,
      adaptedEstimateMinutes: planned,
      sampleCount: valid.length,
      adjustmentApplied: false,
      reason: 'Need at least 2 completed sessions before adapting estimate.',
    };
  }
  const avg = valid.reduce((sum, n) => sum + n, 0) / valid.length;
  const blended = planned * 0.6 + avg * 0.4;
  const minAllowed = Math.max(5, Math.round(planned * 0.65));
  const maxAllowed = Math.round(planned * 1.35);
  const clamped = Math.max(minAllowed, Math.min(maxAllowed, Math.round(blended)));
  return {
    plannedMinutes: planned,
    adaptedEstimateMinutes: clamped,
    sampleCount: valid.length,
    adjustmentApplied: clamped !== planned,
    reason: `Bounded estimate (${clamped}m vs ${planned}m planned) from ${valid.length} completed sessions.`,
  };
}

/* ─── Weekly Schedule Preview (Read-Only, Before Approval) ─────────────────── */

export interface WeeklySchedulePreviewDay {
  dateStr: string;
  weekday: WeekdayIndex;
  busyMinutes: number;
  availableMinutes: number;
  effectiveDailyCapMinutes: number;
  busyBlockCount: number;
  conflictCount: number;
  freeWindows: FreeTimeWindow[];
  examModeActive: boolean;
}

export interface WeeklySchedulePreviewReport {
  startDateStr: string;
  days: WeeklySchedulePreviewDay[];
  totalBusyMinutes: number;
  totalAvailableMinutes: number;
  totalCapacityMinutes: number;
  feasibility: ScheduleFeasibilityReport;
}

/**
 * Generates a read-only 7-day availability & capacity preview without mutating live tasks or blocks.
 */
export function buildWeeklySchedulePreview(input: {
  startDateStr: string;
  routineConfig: PersonalRoutineConfig;
  collegeConfig?: CollegeScheduleConfig | null;
  pendingWorkloadMinutes?: number;
  uid?: string;
}): WeeklySchedulePreviewReport {
  const uid = input.uid ?? 'guest';
  const days: WeeklySchedulePreviewDay[] = [];
  const examActive = Boolean(input.routineConfig.examMode?.enabled);
  const examBoost = examActive
    ? Math.max(0, Math.round(input.routineConfig.examMode?.dailyStudyBoostMinutes ?? 0))
    : 0;
  const baseCap = Math.max(
    30,
    Math.round(input.routineConfig.dailyWorkloadLimitMinutes || 240)
  );
  const prefStart = parseTimeToMinute(
    input.routineConfig.preferredStudyStartTime || '07:00',
    7 * 60
  );
  const prefEnd = parseTimeToMinute(
    input.routineConfig.preferredStudyEndTime || '22:00',
    22 * 60
  );
  const windowEnd = prefEnd > prefStart ? prefEnd : 1320;

  let totalBusyMinutes = 0;
  let totalAvailableMinutes = 0;
  let totalCapacityMinutes = 0;

  for (let i = 0; i < 7; i++) {
    const dateStr = addDaysIso(input.startDateStr, i);
    const noon = new Date(`${dateStr}T12:00:00Z`);
    const resolved = resolvePersonalRoutineForDate(
      input.routineConfig,
      input.collegeConfig,
      noon,
      uid
    );
    const allowedDays = input.routineConfig.availableWeekdays;
    const isWorkingDay =
      !Array.isArray(allowedDays) ||
      allowedDays.length === 0 ||
      allowedDays.includes(resolved.weekday);

    const hardBusy = resolved.intervals.filter((x) => !x.allowsMissionsNow);
    const busyMinutes = hardBusy.reduce(
      (sum, b) => sum + Math.max(0, b.endMinute - b.startMinute),
      0
    );
    const freeWindows = isWorkingDay
      ? computeFreeTimeWindows({
          intervals: hardBusy.map((b) => ({
            intervalId: b.id,
            startMinute: b.startMinute,
            endMinute: b.endMinute,
            kind: 'hard_block' as const,
          })),
          workStartMinute: prefStart,
          workEndMinute: windowEnd,
        })
      : [];
    const availableMinutes = freeWindows.reduce((sum, w) => sum + w.durationMinutes, 0);
    const effectiveCap = isWorkingDay ? Math.min(availableMinutes, baseCap + examBoost) : 0;

    totalBusyMinutes += busyMinutes;
    totalAvailableMinutes += availableMinutes;
    totalCapacityMinutes += effectiveCap;

    days.push({
      dateStr,
      weekday: resolved.weekday,
      busyMinutes,
      availableMinutes,
      effectiveDailyCapMinutes: effectiveCap,
      busyBlockCount: hardBusy.length,
      conflictCount: resolved.conflicts.length,
      freeWindows,
      examModeActive: examActive,
    });
  }

  return {
    startDateStr: input.startDateStr,
    days,
    totalBusyMinutes,
    totalAvailableMinutes,
    totalCapacityMinutes,
    feasibility: analyzeScheduleFeasibility({
      requiredMinutes: input.pendingWorkloadMinutes ?? 0,
      availableMinutes: totalCapacityMinutes,
      daysRemaining: 7,
    }),
  };
}

/* ─── Future-Only Idempotent Rescheduling ──────────────────────────────────── */

export interface ReschedulableSlotTask {
  id: string;
  title: string;
  date: string;
  startMinute: number;
  endMinute: number;
  completed?: boolean;
  isManual?: boolean;
}

export interface FutureRescheduleResult {
  preservedPastOrCompleted: ReschedulableSlotTask[];
  preservedManual: ReschedulableSlotTask[];
  rescheduledFuture: Array<{
    taskId: string;
    title: string;
    previousDate: string;
    previousStartMinute: number;
    newDate: string;
    newStartMinute: number;
    newEndMinute: number;
  }>;
  unplacedTaskIds: string[];
}

/**
 * Recalculates only future/missed non-manual, non-completed tasks idempotently.
 * Past/completed items and manual tasks are strictly preserved untouched.
 */
export function recalculateFutureSchedule(input: {
  nowDateStr: string;
  nowMinuteOfDay: number;
  items: readonly ReschedulableSlotTask[];
  routineConfig: PersonalRoutineConfig;
  collegeConfig?: CollegeScheduleConfig | null;
  maxLookaheadDays?: number;
  uid?: string;
}): FutureRescheduleResult {
  const uid = input.uid ?? 'guest';
  const lookahead = Math.max(1, Math.min(14, Math.round(input.maxLookaheadDays ?? 7)));
  const preservedPastOrCompleted: ReschedulableSlotTask[] = [];
  const preservedManual: ReschedulableSlotTask[] = [];
  const toMove: ReschedulableSlotTask[] = [];

  for (const item of input.items) {
    if (item.completed || item.date < input.nowDateStr) {
      // Past completed kept; past incomplete only eligible if non-manual
      if (item.completed || item.isManual) {
        preservedPastOrCompleted.push(item);
      } else {
        toMove.push(item);
      }
      continue;
    }
    if (item.isManual) {
      preservedManual.push(item);
      continue;
    }
    const isFutureToday =
      item.date === input.nowDateStr && item.startMinute >= input.nowMinuteOfDay;
    const isFutureDay = item.date > input.nowDateStr;
    if (isFutureToday || isFutureDay) {
      toMove.push(item);
    } else {
      toMove.push(item);
    }
  }

  // Deterministic ordering by original date, start minute, then ID
  toMove.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.startMinute - b.startMinute ||
      a.id.localeCompare(b.id)
  );

  const rescheduledFuture: FutureRescheduleResult['rescheduledFuture'] = [];
  const unplacedTaskIds: string[] = [];
  const occupiedByDay = new Map<string, Array<{ startMinute: number; endMinute: number }>>();

  for (const m of preservedManual) {
    const arr = occupiedByDay.get(m.date) ?? [];
    arr.push({ startMinute: m.startMinute, endMinute: m.endMinute });
    occupiedByDay.set(m.date, arr);
  }

  const breakMins = Math.max(
    0,
    Math.round(
      input.routineConfig.minBreakBetweenDemandingMinutes ??
        input.routineConfig.transitionBufferMinutes ??
        0
    )
  );

  for (const task of toMove) {
    const duration = Math.max(15, task.endMinute - task.startMinute);
    let placed = false;

    for (let d = 0; d < lookahead && !placed; d++) {
      const candidateDate = addDaysIso(input.nowDateStr, d);
      const noon = new Date(`${candidateDate}T12:00:00Z`);
      const resolved = resolvePersonalRoutineForDate(
        input.routineConfig,
        input.collegeConfig,
        noon,
        uid
      );
      const hardBusy = resolved.intervals
        .filter((x) => !x.allowsMissionsNow)
        .map((b) => ({ startMinute: b.startMinute, endMinute: b.endMinute }));
      const extraBusy = occupiedByDay.get(candidateDate) ?? [];
      const workStart =
        d === 0
          ? Math.max(
              input.nowMinuteOfDay,
              parseTimeToMinute(input.routineConfig.preferredStudyStartTime || '07:00', 420)
            )
          : parseTimeToMinute(input.routineConfig.preferredStudyStartTime || '07:00', 420);
      const workEnd = parseTimeToMinute(
        input.routineConfig.preferredStudyEndTime || '22:00',
        1320
      );

      const freeWindows = computeFreeTimeWindows({
        intervals: [...hardBusy, ...extraBusy].map((b, idx) => ({
          intervalId: `busy_${candidateDate}_${idx}`,
          startMinute: b.startMinute,
          endMinute: b.endMinute,
          kind: 'hard_block' as const,
        })),
        workStartMinute: workStart,
        workEndMinute: workEnd > workStart ? workEnd : 1320,
      });

      const fit = freeWindows.find((w) => w.durationMinutes >= duration);
      if (fit) {
        const newStart = fit.startMinute;
        const newEnd = newStart + duration;
        const arr = occupiedByDay.get(candidateDate) ?? [];
        arr.push({ startMinute: newStart, endMinute: Math.min(1440, newEnd + breakMins) });
        occupiedByDay.set(candidateDate, arr);
        rescheduledFuture.push({
          taskId: task.id,
          title: task.title,
          previousDate: task.date,
          previousStartMinute: task.startMinute,
          newDate: candidateDate,
          newStartMinute: newStart,
          newEndMinute: newEnd,
        });
        placed = true;
      }
    }

    if (!placed) {
      unplacedTaskIds.push(task.id);
    }
  }

  return {
    preservedPastOrCompleted,
    preservedManual,
    rescheduledFuture,
    unplacedTaskIds,
  };
}


