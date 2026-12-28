/**
 * FocusFlow Life OS — College Class Rescheduling & Replacement Engine
 *
 * Extends CollegeScheduleEngine with:
 * - Class rescheduling (move occurrence to another date, time, or weekday)
 * - Class replacement (subject, classType, or substitute session)
 * - Optional room, building, campus, and online/offline venue changes
 * - Explicit scope guard (`today_only`, `selected_future_occurrence`,
 *   `recurring_weekly`, `remaining_semester`) to prevent accidental permanent edits
 * - Pre-save conflict detection against overlapping classes, personal hard blocks,
 *   commute/transition buffers, and alternative subject conflicts
 * - Full change history audit trail
 * - Mission queue, Study OS task, and follow-up history preservation
 */

import { getZonedDateParts } from '../../../lib/dateTime.ts';
import {
  formatMinuteToTime,
  parseTimeToMinute,
  resolveCollegeDaySchedule,
  type ClassType,
  type CollegeScheduleBlock,
  type CollegeScheduleConfig,
  type CollegeScheduleException,
  type WeekdayIndex,
} from './collegeScheduleEngine.ts';
import { buildClassOccurrenceId } from './classOutcomeEngine.ts';
import {
  resolvePersonalRoutineForDate,
  type PersonalRoutineConfig,
} from './personalRoutineEngine.ts';

/* ─── Types ────────────────────────────────────────────────────────────────── */

export type RescheduleScope =
  | 'today_only'
  | 'selected_future_occurrence'
  | 'recurring_weekly'
  | 'remaining_semester';

export interface ClassVenueInfo {
  room?: string;
  building?: string;
  campusLocation?: string;
  deliveryMode?: 'online' | 'offline' | 'hybrid';
}

export type ClassScheduleChangeHistoryEntry = NonNullable<
  CollegeScheduleConfig['changeHistory']
>[number];

export interface RescheduleConflictItem {
  id: string;
  conflictKind:
    | 'overlapping_class'
    | 'personal_hard_block'
    | 'commute_buffer'
    | 'subject_conflict';
  title: string;
  startMinute: number;
  endMinute: number;
  reason: string;
}

export interface RescheduleConflictReport {
  hasConflicts: boolean;
  requiresUserResolution: boolean;
  conflicts: RescheduleConflictItem[];
}

export interface ClassRescheduleMutationResult {
  saved: boolean;
  config: CollegeScheduleConfig;
  conflicts: RescheduleConflictItem[];
  changeRecord: ClassScheduleChangeHistoryEntry | null;
  requiresConfirmation: boolean;
  preservesRecurringTimetable: boolean;
  preservesConnectedStudyTasks: true;
  preservesFollowUpHistory: true;
  reason: string;
}

/* ─── Helpers ──────────────────────────────────────────────────────────────── */

function dateStrToWeekday(dateStr: string, timezone: string): WeekdayIndex {
  const dt = new Date(`${dateStr}T12:00:00Z`);
  const zoned = getZonedDateParts(dt, timezone);
  return zoned.dayOfWeek as WeekdayIndex;
}

function findSourceBlock(
  config: CollegeScheduleConfig,
  sourceBlockId: string,
  dateStr: string
): { block: CollegeScheduleBlock; weekday: WeekdayIndex } | null {
  const wd = dateStrToWeekday(dateStr, config.timezone || 'Asia/Kolkata');
  const dayBlk = config.weekdaySchedules[wd]?.blocks.find(
    (b) => b.id === sourceBlockId
  );
  if (dayBlk) return { block: dayBlk, weekday: wd };

  for (const w of [0, 1, 2, 3, 4, 5, 6] as WeekdayIndex[]) {
    const found = config.weekdaySchedules[w]?.blocks.find(
      (b) => b.id === sourceBlockId
    );
    if (found) return { block: found, weekday: w };
  }
  return null;
}

/* ─── Pre-Save Conflict Detection ──────────────────────────────────────────── */

export function detectRescheduleConflicts(input: {
  collegeConfig: CollegeScheduleConfig;
  routineConfig?: PersonalRoutineConfig | null;
  targetDateStr: string;
  startTime: string;
  endTime: string;
  ignoreBlockId?: string;
  subjectCode?: string;
  subjectName?: string;
  commuteBufferMinutes?: number;
  uid?: string;
}): RescheduleConflictReport {
  const startMin = parseTimeToMinute(input.startTime, 0);
  const endMin = parseTimeToMinute(input.endTime, 0);
  const buffer = Math.max(0, input.commuteBufferMinutes ?? 0);
  const checkStart = Math.max(0, startMin - buffer);
  const checkEnd = Math.min(1440, endMin + buffer);

  const conflicts: RescheduleConflictItem[] = [];
  const targetNoon = new Date(`${input.targetDateStr}T12:00:00Z`);
  const uid = input.uid ?? 'guest';

  const collegeDay = resolveCollegeDaySchedule(
    input.collegeConfig,
    targetNoon,
    uid
  );

  for (const blk of collegeDay.allBlocks) {
    if (blk.sourceBlockId === input.ignoreBlockId) continue;
    if (blk.sourceBlockId.startsWith('campus_gap_')) continue;

    if (blk.kind === 'commute') {
      if (startMin < blk.endMinute && endMin > blk.startMinute) {
        conflicts.push({
          id: `c_commute_${blk.deterministicId}`,
          conflictKind: 'commute_buffer',
          title: blk.title,
          startMinute: blk.startMinute,
          endMinute: blk.endMinute,
          reason: `Overlaps commute buffer (${formatMinuteToTime(blk.startMinute)}–${formatMinuteToTime(blk.endMinute)}).`,
        });
      }
      continue;
    }

    if (blk.kind === 'college_class') {
      const overlapsDirect = startMin < blk.endMinute && endMin > blk.startMinute;
      const overlapsWithBuffer =
        checkStart < blk.endMinute && checkEnd > blk.startMinute;

      if (overlapsDirect) {
        const sameSubject =
          (input.subjectCode &&
            (blk.linkedSubjectCode === input.subjectCode ||
              blk.subjectCode === input.subjectCode)) ||
          (input.subjectName &&
            (blk.subjectName || blk.title).toLowerCase() ===
              input.subjectName.toLowerCase());

        conflicts.push({
          id: `c_cls_${blk.deterministicId}`,
          conflictKind: sameSubject ? 'subject_conflict' : 'overlapping_class',
          title: blk.subjectName || blk.title,
          startMinute: blk.startMinute,
          endMinute: blk.endMinute,
          reason: sameSubject
            ? `Subject conflict: "${blk.subjectName || blk.title}" is already scheduled ${formatMinuteToTime(blk.startMinute)}–${formatMinuteToTime(blk.endMinute)}.`
            : `Overlaps class "${blk.subjectName || blk.title}" (${formatMinuteToTime(blk.startMinute)}–${formatMinuteToTime(blk.endMinute)}).`,
        });
      } else if (buffer > 0 && overlapsWithBuffer) {
        conflicts.push({
          id: `c_buf_${blk.deterministicId}`,
          conflictKind: 'commute_buffer',
          title: blk.subjectName || blk.title,
          startMinute: blk.startMinute,
          endMinute: blk.endMinute,
          reason: `Insufficient ${buffer}m transition buffer before/after "${blk.subjectName || blk.title}".`,
        });
      }
    }
  }

  if (input.routineConfig) {
    const routineDay = resolvePersonalRoutineForDate(
      input.routineConfig,
      null,
      targetNoon,
      uid
    );
    for (const rBlk of routineDay.intervals) {
      if (rBlk.protectionType === 'available_window' || rBlk.allowsMissionsNow) {
        continue;
      }
      if (startMin < rBlk.endMinute && endMin > rBlk.startMinute) {
        conflicts.push({
          id: `c_personal_${rBlk.id}`,
          conflictKind: 'personal_hard_block',
          title: rBlk.title,
          startMinute: rBlk.startMinute,
          endMinute: rBlk.endMinute,
          reason: `Overlaps personal protected block "${rBlk.title}" (${formatMinuteToTime(rBlk.startMinute)}–${formatMinuteToTime(rBlk.endMinute)}).`,
        });
      }
    }
  }

  return {
    hasConflicts: conflicts.length > 0,
    requiresUserResolution: conflicts.length > 0,
    conflicts,
  };
}

/* ─── Rescheduling, Replacement & Venue Operations ─────────────────────────── */

export function rescheduleClassOccurrence(input: {
  config: CollegeScheduleConfig;
  routineConfig?: PersonalRoutineConfig | null;
  uid: string;
  sourceBlockId: string;
  originalDateStr: string;
  targetDateStr: string;
  newStartTime: string;
  newEndTime: string;
  scope: RescheduleScope;
  confirmPermanentChange?: boolean;
  allowWithConflictResolution?: boolean;
  venue?: ClassVenueInfo;
  reason?: string;
  now?: Date;
}): ClassRescheduleMutationResult {
  const now = input.now ?? new Date();
  const nowIso = now.toISOString();
  const found = findSourceBlock(
    input.config,
    input.sourceBlockId,
    input.originalDateStr
  );

  if (!found) {
    return {
      saved: false,
      config: input.config,
      conflicts: [],
      changeRecord: null,
      requiresConfirmation: false,
      preservesRecurringTimetable: true,
      preservesConnectedStudyTasks: true,
      preservesFollowUpHistory: true,
      reason: `Source class "${input.sourceBlockId}" not found.`,
    };
  }

  const isPermanentScope =
    input.scope === 'recurring_weekly' || input.scope === 'remaining_semester';
  if (isPermanentScope && !input.confirmPermanentChange) {
    return {
      saved: false,
      config: input.config,
      conflicts: [],
      changeRecord: null,
      requiresConfirmation: true,
      preservesRecurringTimetable: true,
      preservesConnectedStudyTasks: true,
      preservesFollowUpHistory: true,
      reason:
        'Explicit confirmation required before modifying the recurring weekly or remaining semester timetable.',
    };
  }

  const conflictReport = detectRescheduleConflicts({
    collegeConfig: input.config,
    routineConfig: input.routineConfig,
    targetDateStr: input.targetDateStr,
    startTime: input.newStartTime,
    endTime: input.newEndTime,
    ignoreBlockId:
      input.targetDateStr === input.originalDateStr ? found.block.id : undefined,
    subjectCode: found.block.linkedSubjectCode || found.block.subjectCode,
    subjectName: found.block.subjectName || found.block.title,
    uid: input.uid,
  });

  if (conflictReport.hasConflicts && !input.allowWithConflictResolution) {
    return {
      saved: false,
      config: input.config,
      conflicts: conflictReport.conflicts,
      changeRecord: null,
      requiresConfirmation: false,
      preservesRecurringTimetable: true,
      preservesConnectedStudyTasks: true,
      preservesFollowUpHistory: true,
      reason: conflictReport.conflicts[0].reason,
    };
  }

  const occurrenceId = buildClassOccurrenceId(
    input.uid,
    input.originalDateStr,
    found.block.id
  );
  const nextVenue: ClassVenueInfo = {
    room: input.venue?.room ?? found.block.room,
    building: input.venue?.building ?? found.block.building,
    campusLocation: input.venue?.campusLocation ?? found.block.campusLocation,
    deliveryMode: input.venue?.deliveryMode ?? found.block.deliveryMode,
  };

  const changeRecord: ClassScheduleChangeHistoryEntry = {
    id: `chg_${now.getTime().toString(36)}_${found.block.id}`,
    changedOccurrenceId: occurrenceId,
    sourceBlockId: found.block.id,
    scope: input.scope,
    changeKind: 'reschedule',
    originalSchedule: {
      dateStr: input.originalDateStr,
      startTime: found.block.startTime,
      endTime: found.block.endTime,
      subjectName: found.block.subjectName || found.block.title,
      subjectCode: found.block.linkedSubjectCode || found.block.subjectCode,
      classType: found.block.classType,
      room: found.block.room,
      building: found.block.building,
      campusLocation: found.block.campusLocation,
      deliveryMode: found.block.deliveryMode,
    },
    newSchedule: {
      dateStr: input.targetDateStr,
      startTime: input.newStartTime,
      endTime: input.newEndTime,
      subjectName: found.block.subjectName || found.block.title,
      subjectCode: found.block.linkedSubjectCode || found.block.subjectCode,
      classType: found.block.classType,
      ...nextVenue,
    },
    changedAtIso: nowIso,
    reason: input.reason?.trim() || undefined,
    initiatedByUid: input.uid,
    version: (input.config.version || 1) + 1,
  };

  let nextConfig: CollegeScheduleConfig;

  if (!isPermanentScope) {
    // One-time override: cancel original date occurrence + add moved occurrence on target date
    const cancelEx: CollegeScheduleException = {
      id: `resched_out_${input.originalDateStr}_${found.block.id}`,
      date: input.originalDateStr,
      expiresAtDate: input.originalDateStr,
      type: 'cancelled_class',
      targetBlockId: found.block.id,
      reason: input.reason?.trim() || `Rescheduled to ${input.targetDateStr} ${input.newStartTime}`,
      appliedAtIso: nowIso,
      updatedAt: nowIso,
    };

    const movedBlock: CollegeScheduleBlock = {
      ...found.block,
      id: `resched_${input.targetDateStr}_${found.block.id}`,
      startTime: input.newStartTime,
      endTime: input.newEndTime,
      replacesBlockId: found.block.id,
      replacesOccurrenceId: occurrenceId,
      ...nextVenue,
    };

    const addEx: CollegeScheduleException = {
      id: `resched_in_${input.targetDateStr}_${found.block.id}`,
      date: input.targetDateStr,
      expiresAtDate: input.targetDateStr,
      type: 'extra_class',
      block: movedBlock,
      reason: input.reason?.trim() || `Rescheduled from ${input.originalDateStr}`,
      appliedAtIso: nowIso,
      updatedAt: nowIso,
    };

    const filtered = input.config.exceptions.filter(
      (e) => e.id !== cancelEx.id && e.id !== addEx.id
    );
    nextConfig = {
      ...input.config,
      exceptions: [...filtered, cancelEx, addEx],
      changeHistory: [...(input.config.changeHistory ?? []), changeRecord],
      version: (input.config.version || 1) + 1,
      updatedAt: nowIso,
    };
  } else {
    // Recurring weekly / remaining semester update
    const targetWd = dateStrToWeekday(
      input.targetDateStr,
      input.config.timezone || 'Asia/Kolkata'
    );
    const updatedBlock: CollegeScheduleBlock = {
      ...found.block,
      startTime: input.newStartTime,
      endTime: input.newEndTime,
      ...nextVenue,
    };

    const nextWeekdays = { ...input.config.weekdaySchedules };
    nextWeekdays[found.weekday] = {
      ...nextWeekdays[found.weekday],
      blocks: nextWeekdays[found.weekday].blocks.filter(
        (b) => b.id !== found.block.id
      ),
    };
    nextWeekdays[targetWd] = {
      ...nextWeekdays[targetWd],
      enabled: true,
      blocks: [...nextWeekdays[targetWd].blocks, updatedBlock].sort((a, b) =>
        a.startTime.localeCompare(b.startTime)
      ),
    };

    const nextActiveWeekdays = input.config.activeWeekdays.includes(targetWd)
      ? input.config.activeWeekdays
      : [...input.config.activeWeekdays, targetWd].sort((a, b) => a - b);

    nextConfig = {
      ...input.config,
      activeWeekdays: nextActiveWeekdays,
      weekdaySchedules: nextWeekdays,
      changeHistory: [...(input.config.changeHistory ?? []), changeRecord],
      version: (input.config.version || 1) + 1,
      updatedAt: nowIso,
    };
  }

  return {
    saved: true,
    config: nextConfig,
    conflicts: conflictReport.conflicts,
    changeRecord,
    requiresConfirmation: false,
    preservesRecurringTimetable: !isPermanentScope,
    preservesConnectedStudyTasks: true,
    preservesFollowUpHistory: true,
    reason: `Rescheduled "${found.block.subjectName || found.block.title}" to ${input.targetDateStr} ${input.newStartTime}–${input.newEndTime}.`,
  };
}

export function replaceClassOccurrence(input: {
  config: CollegeScheduleConfig;
  uid: string;
  sourceBlockId: string;
  dateStr: string;
  replacementSubjectName: string;
  replacementSubjectCode?: string;
  replacementClassType?: ClassType;
  isSubstituteSession?: boolean;
  scope: RescheduleScope;
  confirmPermanentChange?: boolean;
  venue?: ClassVenueInfo;
  reason?: string;
  now?: Date;
}): ClassRescheduleMutationResult {
  const now = input.now ?? new Date();
  const nowIso = now.toISOString();
  const found = findSourceBlock(input.config, input.sourceBlockId, input.dateStr);

  if (!found) {
    return {
      saved: false,
      config: input.config,
      conflicts: [],
      changeRecord: null,
      requiresConfirmation: false,
      preservesRecurringTimetable: true,
      preservesConnectedStudyTasks: true,
      preservesFollowUpHistory: true,
      reason: `Source class "${input.sourceBlockId}" not found.`,
    };
  }

  const isPermanentScope =
    input.scope === 'recurring_weekly' || input.scope === 'remaining_semester';
  if (isPermanentScope && !input.confirmPermanentChange) {
    return {
      saved: false,
      config: input.config,
      conflicts: [],
      changeRecord: null,
      requiresConfirmation: true,
      preservesRecurringTimetable: true,
      preservesConnectedStudyTasks: true,
      preservesFollowUpHistory: true,
      reason: 'Explicit confirmation required for permanent replacement.',
    };
  }

  const occurrenceId = buildClassOccurrenceId(
    input.uid,
    input.dateStr,
    found.block.id
  );
  const replacedBlock: CollegeScheduleBlock = {
    ...found.block,
    title: input.replacementSubjectName.trim(),
    subjectName: input.replacementSubjectName.trim(),
    linkedSubjectCode:
      input.replacementSubjectCode ?? found.block.linkedSubjectCode,
    subjectCode: input.replacementSubjectCode ?? found.block.subjectCode,
    classType: input.replacementClassType ?? found.block.classType,
    replacesBlockId: found.block.id,
    replacesOccurrenceId: occurrenceId,
    room: input.venue?.room ?? found.block.room,
    building: input.venue?.building ?? found.block.building,
    campusLocation: input.venue?.campusLocation ?? found.block.campusLocation,
    deliveryMode: input.venue?.deliveryMode ?? found.block.deliveryMode,
  };

  const changeRecord: ClassScheduleChangeHistoryEntry = {
    id: `chg_${now.getTime().toString(36)}_rep_${found.block.id}`,
    changedOccurrenceId: occurrenceId,
    sourceBlockId: found.block.id,
    scope: input.scope,
    changeKind: 'replace',
    originalSchedule: {
      dateStr: input.dateStr,
      startTime: found.block.startTime,
      endTime: found.block.endTime,
      subjectName: found.block.subjectName || found.block.title,
      subjectCode: found.block.linkedSubjectCode || found.block.subjectCode,
      classType: found.block.classType,
    },
    newSchedule: {
      dateStr: input.dateStr,
      startTime: found.block.startTime,
      endTime: found.block.endTime,
      subjectName: replacedBlock.subjectName || replacedBlock.title,
      subjectCode: replacedBlock.linkedSubjectCode,
      classType: replacedBlock.classType,
      room: replacedBlock.room,
      building: replacedBlock.building,
      campusLocation: replacedBlock.campusLocation,
      deliveryMode: replacedBlock.deliveryMode,
    },
    changedAtIso: nowIso,
    reason:
      input.reason?.trim() ||
      (input.isSubstituteSession ? 'Substitute session' : 'Class replaced'),
    initiatedByUid: input.uid,
    version: (input.config.version || 1) + 1,
  };

  let nextConfig: CollegeScheduleConfig;
  if (!isPermanentScope) {
    const cancelEx: CollegeScheduleException = {
      id: `rep_out_${input.dateStr}_${found.block.id}`,
      date: input.dateStr,
      expiresAtDate: input.dateStr,
      type: 'cancelled_class',
      targetBlockId: found.block.id,
      updatedAt: nowIso,
    };
    const addEx: CollegeScheduleException = {
      id: `rep_in_${input.dateStr}_${found.block.id}`,
      date: input.dateStr,
      expiresAtDate: input.dateStr,
      type: 'extra_class',
      block: {
        ...replacedBlock,
        id: `rep_${input.dateStr}_${found.block.id}`,
      },
      reason: changeRecord.reason,
      appliedAtIso: nowIso,
      updatedAt: nowIso,
    };
    const filtered = input.config.exceptions.filter(
      (e) => e.id !== cancelEx.id && e.id !== addEx.id
    );
    nextConfig = {
      ...input.config,
      exceptions: [...filtered, cancelEx, addEx],
      changeHistory: [...(input.config.changeHistory ?? []), changeRecord],
      version: (input.config.version || 1) + 1,
      updatedAt: nowIso,
    };
  } else {
    const nextWeekdays = { ...input.config.weekdaySchedules };
    nextWeekdays[found.weekday] = {
      ...nextWeekdays[found.weekday],
      blocks: nextWeekdays[found.weekday].blocks.map((b) =>
        b.id === found.block.id ? replacedBlock : b
      ),
    };
    nextConfig = {
      ...input.config,
      weekdaySchedules: nextWeekdays,
      changeHistory: [...(input.config.changeHistory ?? []), changeRecord],
      version: (input.config.version || 1) + 1,
      updatedAt: nowIso,
    };
  }

  return {
    saved: true,
    config: nextConfig,
    conflicts: [],
    changeRecord,
    requiresConfirmation: false,
    preservesRecurringTimetable: !isPermanentScope,
    preservesConnectedStudyTasks: true,
    preservesFollowUpHistory: true,
    reason: `Replaced "${found.block.subjectName || found.block.title}" with "${replacedBlock.title}".`,
  };
}

export function updateClassVenue(input: {
  config: CollegeScheduleConfig;
  uid: string;
  sourceBlockId: string;
  dateStr: string;
  venue: ClassVenueInfo;
  scope: RescheduleScope;
  confirmPermanentChange?: boolean;
  reason?: string;
  now?: Date;
}): ClassRescheduleMutationResult {
  const found = findSourceBlock(input.config, input.sourceBlockId, input.dateStr);
  if (!found) {
    return {
      saved: false,
      config: input.config,
      conflicts: [],
      changeRecord: null,
      requiresConfirmation: false,
      preservesRecurringTimetable: true,
      preservesConnectedStudyTasks: true,
      preservesFollowUpHistory: true,
      reason: `Source class "${input.sourceBlockId}" not found.`,
    };
  }
  const res = rescheduleClassOccurrence({
    config: input.config,
    uid: input.uid,
    sourceBlockId: input.sourceBlockId,
    originalDateStr: input.dateStr,
    targetDateStr: input.dateStr,
    newStartTime: found.block.startTime,
    newEndTime: found.block.endTime,
    scope: input.scope,
    confirmPermanentChange: input.confirmPermanentChange,
    allowWithConflictResolution: true,
    venue: input.venue,
    reason: input.reason || 'Venue / delivery mode updated',
    now: input.now,
  });
  if (res.changeRecord) {
    res.changeRecord.changeKind = 'venue_change';
  }
  return res;
}
