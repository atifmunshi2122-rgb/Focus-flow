/**
 * FocusFlow — Calendar-Aware Mission Scheduling & Time Allocation
 *
 * Determines WHEN the next sequentially selected eligible mission can be
 * performed, respecting hard calendar blocks, soft OS preferences, buffers,
 * partial-execution rules, active Focus Session protection, and strict privacy.
 */

import type { GoogleCalendarEntry } from '../../../types/calendar.ts';
import type { TimeBlock } from '../../../types/index.ts';
import type { TimerStoreSnapshot } from '../../../context/timerStore.ts';
import type { DailyMission } from '../types/mission.types.ts';
import type { RotationOsId } from '../types/sequentialRotation.types.ts';
import type { MissionExecutionRecord } from './missionExecutionManager.ts';
import { evaluateFocusSessionProtection } from './missionExecutionManager.ts';
import { normalizeGoogleCalendarEventsForDate } from './calendarInterop.ts';

export type CalendarDataStatus = 'available' | 'missing' | 'fetch_failed';

export interface PrivacySafeBusyInterval {
  intervalId: string;
  startMinute: number;
  endMinute: number;
  kind: 'hard_block' | 'tentative_block';
}

export interface FreeTimeWindow {
  startMinute: number;
  endMinute: number;
  durationMinutes: number;
  hasTentativeOverlap: boolean;
}

export interface SoftTimePreference {
  sourceOs: RotationOsId;
  preferredStartMinute: number;
  preferredEndMinute: number;
}

export interface MissionTimeAllocationResult {
  status:
    | 'allocated'
    | 'allocated_partial'
    | 'deferred_insufficient_window'
    | 'blocked_by_active_focus'
    | 'calendar_unavailable';
  missionId: string;
  canonicalKey: string;
  sequentialOrderPreserved: true;
  allocatedStartMinute: number | null;
  allocatedEndMinute: number | null;
  allocatedTaskMinutes: number;
  remainingTaskMinutes: number;
  prepBufferMinutes: number;
  transitionBufferMinutes: number;
  calendarStatus: CalendarDataStatus;
  conflictsDetected: string[];
  reason: string;
}

export interface ExternalCalendarProposal {
  requiresUserApproval: true;
  approved: false;
  dateStr: string;
  startMinute: number;
  endMinute: number;
  missionId: string;
  canonicalKey: string;
}

/**
 * 1 & 7. Privacy-safe extraction of busy intervals (strips titles, descriptions, attendees).
 * Never assumes missing/failed calendar data means the entire day is free.
 */
export function extractPrivacySafeBusyIntervals(params: {
  calendarEvents?: readonly GoogleCalendarEntry[] | null;
  calendarFetchFailed?: boolean;
  existingTimeBlocks?: readonly TimeBlock[];
  userUnavailableBlocks?: readonly { id: string; startMinute: number; endMinute: number }[];
  dateStr: string;
  timezone: string;
}): {
  calendarStatus: CalendarDataStatus;
  intervals: PrivacySafeBusyInterval[];
} {
  if (params.calendarFetchFailed) {
    return { calendarStatus: 'fetch_failed', intervals: [] };
  }
  if (params.calendarEvents === null || params.calendarEvents === undefined) {
    return { calendarStatus: 'missing', intervals: [] };
  }

  const normalizedGcal = normalizeGoogleCalendarEventsForDate({
    events: params.calendarEvents,
    existingTimeBlocks: params.existingTimeBlocks,
    dateStr: params.dateStr,
    timezone: params.timezone,
  });

  const tentativeIds = new Set(
    params.calendarEvents
      .filter((e) => e && e.status === 'tentative' && e.id)
      .map((e) => `gcal:${e.id}`)
  );

  const intervals: PrivacySafeBusyInterval[] = [];
  const seenIds = new Set<string>();

  for (const b of normalizedGcal) {
    if (seenIds.has(b.id)) continue;
    seenIds.add(b.id);
    intervals.push({
      intervalId: b.id,
      startMinute: b.startMinute,
      endMinute: b.endMinute,
      kind: tentativeIds.has(b.id) ? 'tentative_block' : 'hard_block',
    });
  }

  for (const tb of params.existingTimeBlocks ?? []) {
    if (!tb || tb.deletedAt || tb.date !== params.dateStr) continue;
    if (seenIds.has(tb.id) || tb.endMinute <= tb.startMinute) continue;
    seenIds.add(tb.id);
    intervals.push({
      intervalId: tb.id,
      startMinute: Math.max(0, tb.startMinute),
      endMinute: Math.min(1440, tb.endMinute),
      kind: 'hard_block',
    });
  }

  for (const ub of params.userUnavailableBlocks ?? []) {
    if (!ub || ub.endMinute <= ub.startMinute) continue;
    if (seenIds.has(ub.id)) continue;
    seenIds.add(ub.id);
    intervals.push({
      intervalId: ub.id,
      startMinute: Math.max(0, ub.startMinute),
      endMinute: Math.min(1440, ub.endMinute),
      kind: 'hard_block',
    });
  }

  intervals.sort((a, b) => a.startMinute - b.startMinute || a.intervalId.localeCompare(b.intervalId));
  return { calendarStatus: 'available', intervals };
}

/**
 * 2. Computes free time windows around hard blocks (never schedules inside hard blocks).
 */
export function computeFreeTimeWindows(params: {
  intervals: readonly PrivacySafeBusyInterval[];
  workStartMinute?: number;
  workEndMinute?: number;
}): FreeTimeWindow[] {
  const dayStart = Math.max(0, params.workStartMinute ?? 480); // 08:00
  const dayEnd = Math.min(1440, params.workEndMinute ?? 1320); // 22:00
  if (dayEnd <= dayStart) return [];

  const hardBlocks = params.intervals
    .filter((i) => i.kind === 'hard_block' && i.endMinute > dayStart && i.startMinute < dayEnd)
    .map((i) => ({
      start: Math.max(dayStart, i.startMinute),
      end: Math.min(dayEnd, i.endMinute),
    }))
    .sort((a, b) => a.start - b.start);

  // Merge overlapping hard blocks
  const merged: Array<{ start: number; end: number }> = [];
  for (const blk of hardBlocks) {
    const last = merged[merged.length - 1];
    if (last && blk.start <= last.end) {
      last.end = Math.max(last.end, blk.end);
    } else {
      merged.push({ ...blk });
    }
  }

  const tentative = params.intervals.filter((i) => i.kind === 'tentative_block');
  const free: FreeTimeWindow[] = [];
  let cursor = dayStart;

  const pushWindow = (start: number, end: number) => {
    if (end <= start) return;
    const hasTentativeOverlap = tentative.some(
      (t) => t.startMinute < end && t.endMinute > start
    );
    free.push({
      startMinute: start,
      endMinute: end,
      durationMinutes: end - start,
      hasTentativeOverlap,
    });
  };

  for (const blk of merged) {
    if (blk.start > cursor) {
      pushWindow(cursor, blk.start);
    }
    cursor = Math.max(cursor, blk.end);
  }
  if (cursor < dayEnd) {
    pushWindow(cursor, dayEnd);
  }

  return free;
}

/**
 * 3 & 4. Deterministic Calendar-Aware Time Allocation:
 * Preserves sequential mission selection; never randomly reorders tasks.
 */
export function allocateMissionToCalendarWindow(params: {
  mission: DailyMission;
  canonicalKey: string;
  sourceOs: RotationOsId;
  calendarStatus: CalendarDataStatus;
  intervals: readonly PrivacySafeBusyInterval[];
  workStartMinute?: number;
  workEndMinute?: number;
  prepBufferMinutes?: number;
  transitionBufferMinutes?: number;
  supportsPartialExecution?: boolean;
  minPartialTaskMinutes?: number;
  softPreferences?: readonly SoftTimePreference[];
  activeExecution?: MissionExecutionRecord | null;
  focusSnapshot?: TimerStoreSnapshot;
}): MissionTimeAllocationResult {
  const prep = Math.max(0, params.prepBufferMinutes ?? 5);
  const transition = Math.max(0, params.transitionBufferMinutes ?? 5);
  const est = Math.max(5, params.mission.estimatedMinutes ?? 25);
  const totalNeeded = est + prep + transition;
  const conflictsDetected: string[] = [];

  // Active Focus Session protection
  const focusCheck = evaluateFocusSessionProtection({
    activeExecution: params.activeExecution ?? null,
    incomingCandidateCanonicalKey: params.canonicalKey,
    focusSnapshot: params.focusSnapshot,
  });
  if (focusCheck.protected && focusCheck.queuedNextCanonicalKey === params.canonicalKey) {
    return {
      status: 'blocked_by_active_focus',
      missionId: params.mission.missionId,
      canonicalKey: params.canonicalKey,
      sequentialOrderPreserved: true,
      allocatedStartMinute: null,
      allocatedEndMinute: null,
      allocatedTaskMinutes: 0,
      remainingTaskMinutes: est,
      prepBufferMinutes: prep,
      transitionBufferMinutes: transition,
      calendarStatus: params.calendarStatus,
      conflictsDetected: ['active_focus_session'],
      reason: focusCheck.reason || 'Active Focus Session in progress.',
    };
  }

  // Never assume missing/failed calendar data means the day is free
  if (params.calendarStatus !== 'available') {
    return {
      status: 'calendar_unavailable',
      missionId: params.mission.missionId,
      canonicalKey: params.canonicalKey,
      sequentialOrderPreserved: true,
      allocatedStartMinute: null,
      allocatedEndMinute: null,
      allocatedTaskMinutes: 0,
      remainingTaskMinutes: est,
      prepBufferMinutes: prep,
      transitionBufferMinutes: transition,
      calendarStatus: params.calendarStatus,
      conflictsDetected: [
        params.calendarStatus === 'fetch_failed'
          ? 'calendar_fetch_failed'
          : 'calendar_data_missing',
      ],
      reason:
        params.calendarStatus === 'fetch_failed'
          ? 'Calendar fetch failed; refusing to assume full day is free.'
          : 'Calendar availability missing; sync calendar before scheduling.',
    };
  }

  const freeWindows = computeFreeTimeWindows({
    intervals: params.intervals,
    workStartMinute: params.workStartMinute,
    workEndMinute: params.workEndMinute,
  });

  const pref = params.softPreferences?.find((p) => p.sourceOs === params.sourceOs);
  const rankWindow = (w: FreeTimeWindow): number => {
    let score = 0;
    if (!w.hasTentativeOverlap) score += 100;
    if (
      pref &&
      w.startMinute < pref.preferredEndMinute &&
      w.endMinute > pref.preferredStartMinute
    ) {
      score += 50;
    }
    return score;
  };

  // Full-duration fit first (breaking ties deterministically by earliest startMinute)
  const fullCandidates = freeWindows
    .filter((w) => w.durationMinutes >= totalNeeded)
    .sort((a, b) => rankWindow(b) - rankWindow(a) || a.startMinute - b.startMinute);

  if (fullCandidates.length > 0) {
    const win = fullCandidates[0];
    const startMin =
      pref &&
      pref.preferredStartMinute >= win.startMinute &&
      pref.preferredStartMinute + totalNeeded <= win.endMinute
        ? pref.preferredStartMinute
        : win.startMinute;
    return {
      status: 'allocated',
      missionId: params.mission.missionId,
      canonicalKey: params.canonicalKey,
      sequentialOrderPreserved: true,
      allocatedStartMinute: startMin + prep,
      allocatedEndMinute: startMin + prep + est,
      allocatedTaskMinutes: est,
      remainingTaskMinutes: 0,
      prepBufferMinutes: prep,
      transitionBufferMinutes: transition,
      calendarStatus: 'available',
      conflictsDetected: win.hasTentativeOverlap ? ['tentative_event_overlap'] : [],
      reason: 'Allocated into non-conflicting free window respecting buffers and soft preferences.',
    };
  }

  // Partial execution fallback ONLY when explicitly supported by source OS
  const minPartial = Math.max(5, params.minPartialTaskMinutes ?? 10);
  if (params.supportsPartialExecution) {
    const partialWin = freeWindows
      .filter((w) => w.durationMinutes >= minPartial + prep + transition)
      .sort((a, b) => b.durationMinutes - a.durationMinutes || a.startMinute - b.startMinute)[0];
    if (partialWin) {
      const taskMins = partialWin.durationMinutes - prep - transition;
      return {
        status: 'allocated_partial',
        missionId: params.mission.missionId,
        canonicalKey: params.canonicalKey,
        sequentialOrderPreserved: true,
        allocatedStartMinute: partialWin.startMinute + prep,
        allocatedEndMinute: partialWin.startMinute + prep + taskMins,
        allocatedTaskMinutes: taskMins,
        remainingTaskMinutes: Math.max(0, est - taskMins),
        prepBufferMinutes: prep,
        transitionBufferMinutes: transition,
        calendarStatus: 'available',
        conflictsDetected: ['insufficient_full_window'],
        reason: `Allocated partial ${taskMins}m session (${est - taskMins}m remaining preserved).`,
      };
    }
  }

  conflictsDetected.push('insufficient_duration');
  return {
    status: 'deferred_insufficient_window',
    missionId: params.mission.missionId,
    canonicalKey: params.canonicalKey,
    sequentialOrderPreserved: true,
    allocatedStartMinute: null,
    allocatedEndMinute: null,
    allocatedTaskMinutes: 0,
    remainingTaskMinutes: est,
    prepBufferMinutes: prep,
    transitionBufferMinutes: transition,
    calendarStatus: 'available',
    conflictsDetected,
    reason:
      'No free window fits task duration + buffers; sequential task retained for next valid window.',
  };
}

/**
 * 5. External Calendar Change Proposal (requires user approval before external write).
 */
export function proposeExternalCalendarEvent(params: {
  allocation: MissionTimeAllocationResult;
  dateStr: string;
}): ExternalCalendarProposal | null {
  if (
    (params.allocation.status !== 'allocated' &&
      params.allocation.status !== 'allocated_partial') ||
    params.allocation.allocatedStartMinute === null ||
    params.allocation.allocatedEndMinute === null
  ) {
    return null;
  }
  return {
    requiresUserApproval: true,
    approved: false,
    dateStr: params.dateStr,
    startMinute: params.allocation.allocatedStartMinute,
    endMinute: params.allocation.allocatedEndMinute,
    missionId: params.allocation.missionId,
    canonicalKey: params.allocation.canonicalKey,
  };
}
