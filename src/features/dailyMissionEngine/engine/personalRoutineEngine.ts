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

export interface RoutineBlockConfig {
  id: string;
  title: string;
  category: RoutineCategory;
  customCategoryLabel?: string;
  protectionType: RoutineProtectionType;
  recurrence: RoutineRecurrence;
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

export interface PersonalRoutineConfig {
  enabled: boolean;
  timezone: string;
  blocks: RoutineBlockConfig[];
  exceptions: RoutineExceptionEntry[];
  quickBusyOverrides?: QuickBusyOverride[];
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

  // Merge College Schedule hard blocks (College & Commute)
  if (collegeConfig?.enabled && !collegeConfig.collegeModePaused) {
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

export function loadPersonalRoutineConfig(
  uid?: string | null,
  fallbackTimezone = 'Asia/Kolkata'
): PersonalRoutineConfig {
  if (typeof localStorage === 'undefined') {
    return createDefaultPersonalRoutineConfig(fallbackTimezone);
  }
  try {
    const raw = localStorage.getItem(getPersonalRoutineStorageKey(uid));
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
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(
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
