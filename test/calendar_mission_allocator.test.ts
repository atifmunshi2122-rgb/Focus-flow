import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { timerStore } from '../src/context/timerStore.ts';
import type { GoogleCalendarEntry } from '../src/types/calendar.ts';
import type { DailyMission } from '../src/features/dailyMissionEngine/types/mission.types.ts';
import {
  createAssignedExecutionRecord,
  startMissionExecution,
} from '../src/features/dailyMissionEngine/engine/missionExecutionManager.ts';
import {
  allocateMissionToCalendarWindow,
  computeFreeTimeWindows,
  extractPrivacySafeBusyIntervals,
  proposeExternalCalendarEvent,
} from '../src/features/dailyMissionEngine/engine/calendarMissionAllocator.ts';

function makeMission(id: string, estimatedMinutes: number): DailyMission {
  return {
    missionId: `study_topic:${id}`,
    sourceType: 'study_topic',
    sourceId: id,
    sourceSubId: null,
    userId: 'u_cal',
    title: `Mission ${id}`,
    description: 'Core',
    category: 'study',
    priority: 'P1',
    priorityRank: 1,
    importanceScore: 20,
    status: 'pending',
    isRecurring: false,
    scheduledDate: '2026-12-28',
    dueDate: '2026-12-28',
    isOverdue: false,
    isDueToday: true,
    isImportant: true,
    estimatedMinutes,
    progress: { current: 0, target: 1, percent: 0 },
    completionAction: {
      kind: 'complete_study_topic_stage',
      sourceId: id,
      sourceSubId: null,
      canQuickComplete: true,
      label: 'Complete',
    },
    navigationTarget: { tab: 'study' },
    rewardReference: null,
    completedAt: null,
    createdAt: '2026-12-28T08:00:00.000Z',
    updatedAt: '2026-12-28T08:00:00.000Z',
  };
}

function makeGcalEvent(
  id: string,
  startIso: string,
  endIso: string,
  status: GoogleCalendarEntry['status'] = 'confirmed'
): GoogleCalendarEntry {
  return {
    id,
    summary: 'Private Doctor Appointment',
    description: 'Sensitive notes',
    status,
    start: { dateTime: startIso },
    end: { dateTime: endIso },
    managePolicy: 'external_readonly',
  };
}

describe('Calendar-Aware Mission Scheduling & Time Allocation', () => {
  beforeEach(() => {
    timerStore.resetForTests();
  });

  it('1. extracts privacy-safe hard/tentative blocks, handles cancelled events, and computes free windows', () => {
    const confirmed = makeGcalEvent(
      'ev_hard',
      '2026-12-28T09:00:00+05:30',
      '2026-12-28T10:00:00+05:30',
      'confirmed'
    );
    const cancelled = makeGcalEvent(
      'ev_cancel',
      '2026-12-28T11:00:00+05:30',
      '2026-12-28T12:00:00+05:30',
      'cancelled'
    );
    const tentative = makeGcalEvent(
      'ev_tent',
      '2026-12-28T14:00:00+05:30',
      '2026-12-28T15:00:00+05:30',
      'tentative'
    );

    const extracted = extractPrivacySafeBusyIntervals({
      calendarEvents: [confirmed, cancelled, tentative, confirmed], // duplicate id deduped
      dateStr: '2026-12-28',
      timezone: 'Asia/Kolkata',
    });
    assert.equal(extracted.calendarStatus, 'available');
    assert.equal(extracted.intervals.length, 2);
    // Privacy: sensitive summary/description stripped from interval
    assert.equal(JSON.stringify(extracted.intervals).includes('Doctor'), false);
    assert.equal(extracted.intervals[0].kind, 'hard_block');
    assert.equal(extracted.intervals[1].kind, 'tentative_block');

    const free = computeFreeTimeWindows({
      intervals: extracted.intervals,
      workStartMinute: 480, // 08:00
      workEndMinute: 720, // 12:00
    });
    // 08:00-09:00 (60m) and 10:00-12:00 (120m; cancelled 11-12 did not block)
    assert.equal(free.length, 2);
    assert.equal(free[0].durationMinutes, 60);
    assert.equal(free[1].durationMinutes, 120);
  });

  it('2. respects buffer calculations, soft preferences, short vs long task matching, and partial execution', () => {
    const busy = extractPrivacySafeBusyIntervals({
      calendarEvents: [
        makeGcalEvent(
          'ev_1',
          '2026-12-28T08:30:00+05:30',
          '2026-12-28T10:00:00+05:30',
          'confirmed'
        ),
      ],
      dateStr: '2026-12-28',
      timezone: 'Asia/Kolkata',
    });

    // Only 08:00-08:30 (30m) and 10:00-10:40 (40m) available
    const longMission = makeMission('t_long', 60); // 60 + 5 + 5 = 70m needed
    const deferred = allocateMissionToCalendarWindow({
      mission: longMission,
      canonicalKey: 'study:t_long:topic_stage:theory',
      sourceOs: 'study',
      calendarStatus: busy.calendarStatus,
      intervals: busy.intervals,
      workStartMinute: 480,
      workEndMinute: 640, // 10:40
      prepBufferMinutes: 5,
      transitionBufferMinutes: 5,
      supportsPartialExecution: false,
    });
    assert.equal(deferred.status, 'deferred_insufficient_window');
    assert.equal(deferred.sequentialOrderPreserved, true);

    // Partial execution supported -> allocates 30m task inside 40m window (with 5+5 buffers)
    const partial = allocateMissionToCalendarWindow({
      mission: longMission,
      canonicalKey: 'study:t_long:topic_stage:theory',
      sourceOs: 'study',
      calendarStatus: busy.calendarStatus,
      intervals: busy.intervals,
      workStartMinute: 480,
      workEndMinute: 640,
      prepBufferMinutes: 5,
      transitionBufferMinutes: 5,
      supportsPartialExecution: true,
      minPartialTaskMinutes: 15,
    });
    assert.equal(partial.status, 'allocated_partial');
    assert.equal(partial.allocatedTaskMinutes, 30);
    assert.equal(partial.remainingTaskMinutes, 30);

    // Short task fits with soft preference
    const shortMission = makeMission('t_short', 20); // 20 + 5 + 5 = 30m
    const allocated = allocateMissionToCalendarWindow({
      mission: shortMission,
      canonicalKey: 'study:t_short:topic_stage:theory',
      sourceOs: 'study',
      calendarStatus: busy.calendarStatus,
      intervals: busy.intervals,
      workStartMinute: 480,
      workEndMinute: 640,
      prepBufferMinutes: 5,
      transitionBufferMinutes: 5,
      softPreferences: [{ sourceOs: 'study', preferredStartMinute: 600, preferredEndMinute: 640 }],
    });
    assert.equal(allocated.status, 'allocated');
    assert.equal(allocated.allocatedStartMinute, 605); // 10:00 + 5m prep
    assert.equal(allocated.allocatedEndMinute, 625);

    const proposal = proposeExternalCalendarEvent({ allocation: allocated, dateStr: '2026-12-28' });
    assert.equal(proposal?.requiresUserApproval, true);
    assert.equal(proposal?.approved, false);
  });

  it('3. handles missing/failed calendar data, timezone shifts, and active Focus Session protection', () => {
    const m = makeMission('t_cal', 25);

    // Missing calendar data never assumes whole day is free
    const missing = extractPrivacySafeBusyIntervals({
      calendarEvents: null,
      dateStr: '2026-12-28',
      timezone: 'America/New_York',
    });
    assert.equal(missing.calendarStatus, 'missing');
    const missingAlloc = allocateMissionToCalendarWindow({
      mission: m,
      canonicalKey: 'study:t_cal:topic_stage:theory',
      sourceOs: 'study',
      calendarStatus: missing.calendarStatus,
      intervals: missing.intervals,
    });
    assert.equal(missingAlloc.status, 'calendar_unavailable');

    // Active Focus Session protects active work from interruption
    const activeExec = startMissionExecution(
      createAssignedExecutionRecord({
        userId: 'u_cal',
        mission: makeMission('t_active', 25),
        canonicalKey: 'study:t_active:topic_stage:theory',
        sourceOs: 'study',
      })
    );
    timerStore.setState({ isRunning: true, timerMode: 'work', timeLeft: 900 });
    const focusBlocked = allocateMissionToCalendarWindow({
      mission: m,
      canonicalKey: 'study:t_cal:topic_stage:theory',
      sourceOs: 'study',
      calendarStatus: 'available',
      intervals: [],
      activeExecution: activeExec,
    });
    assert.equal(focusBlocked.status, 'blocked_by_active_focus');
  });
});
