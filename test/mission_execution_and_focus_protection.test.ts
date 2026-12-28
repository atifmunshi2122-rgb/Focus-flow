import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { timerStore } from '../src/context/timerStore.ts';
import type { DailyMission } from '../src/features/dailyMissionEngine/types/mission.types.ts';
import {
  acceptMissionExecution,
  analyzeContextSwitching,
  buildExecutionDurationAnalytics,
  cancelMissionExecution,
  completeMissionExecution,
  createAssignedExecutionRecord,
  evaluateFocusSessionProtection,
  evaluateNoPunishmentPolicy,
  mergeExecutionRecordsMonotonic,
  pauseMissionExecution,
  recoverInterruptedExecution,
  resumeMissionExecution,
  startMissionExecution,
} from '../src/features/dailyMissionEngine/engine/missionExecutionManager.ts';
import {
  collectLifeOSNotificationCandidates,
  isWithinQuietHours,
} from '../src/features/dailyMissionEngine/services/missionSchedulerService.ts';

function makeMission(id: string, overrides: Partial<DailyMission> = {}): DailyMission {
  return {
    missionId: `study_topic:${id}`,
    sourceType: 'study_topic',
    sourceId: id,
    sourceSubId: null,
    userId: 'u_exec',
    title: `Mission ${id}`,
    description: 'Study mission',
    category: 'study',
    sector: 'study',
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
    estimatedMinutes: 30,
    progress: { current: 1, target: 3, percent: 33 },
    completionAction: {
      kind: 'complete_study_topic_stage',
      sourceId: id,
      sourceSubId: null,
      canQuickComplete: true,
      label: 'Complete Stage',
    },
    navigationTarget: { tab: 'study' },
    rewardReference: null,
    completedAt: null,
    tags: ['CS101'],
    createdAt: '2026-12-28T08:00:00.000Z',
    updatedAt: '2026-12-28T08:00:00.000Z',
    ...overrides,
  };
}

describe('Mission Execution, Focus Protection & Interruption Management', () => {
  beforeEach(() => {
    timerStore.resetForTests();
  });

  it('1. separates Assignment from Acceptance and Active Execution', () => {
    const m = makeMission('t1');
    const assigned = createAssignedExecutionRecord({
      userId: 'u_exec',
      mission: m,
      canonicalKey: 'study:topic:t1:once',
      sourceOs: 'study',
      subjectCode: 'CS101',
      nowIso: '2026-12-28T09:00:00.000Z',
    });
    assert.equal(assigned.state, 'assigned');
    assert.equal(assigned.startedAt, null);
    assert.equal(assigned.acceptedAt, null);

    const accepted = acceptMissionExecution(assigned, { nowIso: '2026-12-28T09:01:00.000Z' });
    assert.equal(accepted.state, 'accepted');
    assert.equal(accepted.startedAt, null);

    const active = startMissionExecution(accepted, { nowIso: '2026-12-28T09:02:00.000Z' });
    assert.equal(active.state, 'active');
    assert.equal(active.startedAt, '2026-12-28T09:02:00.000Z');
  });

  it('2. protects active Focus OS session and queues incoming mission without replacing active work', () => {
    const m = makeMission('t_focus');
    const active = startMissionExecution(
      createAssignedExecutionRecord({
        userId: 'u_exec',
        mission: m,
        canonicalKey: 'study:topic:t_focus:once',
        sourceOs: 'study',
        nowIso: '2026-12-28T09:00:00.000Z',
      }),
      { nowIso: '2026-12-28T09:01:00.000Z' }
    );

    timerStore.setState({ isRunning: true, timerMode: 'work', timeLeft: 1200 });

    const protection = evaluateFocusSessionProtection({
      activeExecution: active,
      incomingCandidateCanonicalKey: 'habit:h1:2026-12-28',
    });
    assert.equal(protection.protected, true);
    assert.equal(protection.focusSessionRunning, true);
    assert.equal(protection.activeCanonicalKey, 'study:topic:t_focus:once');
    assert.equal(protection.queuedNextCanonicalKey, 'habit:h1:2026-12-28');
  });

  it('3. recovers safely from browser refresh and app/network interruptions without completing or failing', () => {
    const m = makeMission('t_ref');
    const active = startMissionExecution(
      createAssignedExecutionRecord({
        userId: 'u_exec',
        mission: m,
        canonicalKey: 'study:topic:t_ref:once',
        sourceOs: 'study',
        nowIso: '2026-12-28T09:00:00.000Z',
      }),
      { nowIso: '2026-12-28T09:00:00.000Z' }
    );

    const refreshed = recoverInterruptedExecution({
      record: active,
      cause: 'browser_refresh',
      nowIso: '2026-12-28T09:10:00.000Z',
    });
    assert.ok(refreshed);
    assert.equal(refreshed.state, 'paused');
    assert.equal(refreshed.accumulatedActiveMs, 600_000);
    assert.equal(refreshed.interruptionLog.length, 1);
    assert.equal(refreshed.interruptionLog[0].cause, 'browser_refresh');

    const netDrop = recoverInterruptedExecution({
      record: refreshed,
      cause: 'network_interruption',
      nowIso: '2026-12-28T09:12:00.000Z',
    });
    assert.equal(netDrop?.state, 'paused');
    assert.equal(netDrop?.completedAt, null);
  });

  it('4. preserves partial progress and timestamps across pause and resume without duplicating tasks', () => {
    const m = makeMission('t_pr');
    const active = startMissionExecution(
      createAssignedExecutionRecord({
        userId: 'u_exec',
        mission: m,
        canonicalKey: 'study:topic:t_pr:once',
        sourceOs: 'study',
        nowIso: '2026-12-28T10:00:00.000Z',
      }),
      { nowIso: '2026-12-28T10:00:00.000Z' }
    );

    const paused = pauseMissionExecution(active, {
      sourceProgressCurrent: 2,
      nowIso: '2026-12-28T10:15:00.000Z',
    });
    assert.equal(paused.state, 'paused');
    assert.equal(paused.pauseCount, 1);
    assert.equal(paused.pauseTimestamps[0], '2026-12-28T10:15:00.000Z');
    assert.equal(paused.sourceProgressCurrent, 2);
    assert.equal(paused.accumulatedActiveMs, 900_000);

    const resumed = resumeMissionExecution(paused, {
      sourceProgressCurrent: 2,
      nowIso: '2026-12-28T10:20:00.000Z',
    });
    assert.equal(resumed.state, 'resumed');
    assert.equal(resumed.resumeCount, 1);
    assert.equal(resumed.resumeTimestamps[0], '2026-12-28T10:20:00.000Z');
    assert.equal(resumed.canonicalKey, active.canonicalKey);
  });

  it('5. governs notifications: deduplication, quiet hours, and completed/paused/cancelled suppression', () => {
    const overdue = makeMission('m_over', { priority: 'P0', isOverdue: true, isDueToday: false });
    const done = makeMission('m_done', { status: 'completed', priority: 'P0', isOverdue: true });
    const pausedOrLocked = makeMission('m_locked', {
      priority: 'P0',
      isOverdue: true,
      dependencyStatus: 'locked',
    });
    const cancelledSuppressed = makeMission('m_cancel', { priority: 'P1', isDueToday: true });

    // Quiet hours (overnight 22:00 -> 07:00)
    assert.equal(isWithinQuietHours(23, { startHour: 22, endHour: 7 }), true);
    assert.equal(isWithinQuietHours(10, { startHour: 22, endHour: 7 }), false);

    const duringQuiet = collectLifeOSNotificationCandidates({
      uid: 'u_exec',
      todayStr: '2026-12-28',
      missions: [overdue, done, pausedOrLocked, cancelledSuppressed],
      notificationsEnabled: true,
      quietHours: { startHour: 22, endHour: 7 },
      currentHour: 23,
    });
    assert.equal(duringQuiet.length, 0);

    const activeWindow = collectLifeOSNotificationCandidates({
      uid: 'u_exec',
      todayStr: '2026-12-28',
      missions: [overdue, done, pausedOrLocked, cancelledSuppressed],
      notificationsEnabled: true,
      quietHours: { startHour: 22, endHour: 7 },
      currentHour: 10,
      suppressedMissionIds: new Set([cancelledSuppressed.missionId]),
    });
    assert.equal(activeWindow.length, 1);
    assert.equal(activeWindow[0].missionId, overdue.missionId);

    // Deduplication prevents repeated notifications for the same unchanged task
    const secondPass = collectLifeOSNotificationCandidates({
      uid: 'u_exec',
      todayStr: '2026-12-28',
      missions: [overdue],
      notificationsEnabled: true,
      currentHour: 11,
      seenDedupeKeys: new Set([activeWindow[0].dedupeKey]),
    });
    assert.equal(secondPass.length, 0);
  });

  it('6. detects rapid context switching and prefers continuing active work', () => {
    const m = makeMission('t_ctx');
    const active = startMissionExecution(
      createAssignedExecutionRecord({
        userId: 'u_exec',
        mission: m,
        canonicalKey: 'study:topic:t_ctx:once',
        sourceOs: 'study',
        subjectCode: 'CS101',
      })
    );

    const analysis = analyzeContextSwitching({
      recentSelections: [
        { sourceOs: 'study', subjectCode: 'CS101' },
        { sourceOs: 'habit' },
        { sourceOs: 'study', subjectCode: 'MA101' },
        { sourceOs: 'health' },
      ],
      activeExecution: active,
    });
    assert.equal(analysis.recentSwitchCount, 3);
    assert.equal(analysis.rapidSwitchingDetected, true);
    assert.equal(analysis.preferContinueActive, true);
  });

  it('7. tracks actual duration analytics and generates user-approved estimate suggestions without mutating source', () => {
    const m = makeMission('t_dur', { estimatedMinutes: 25 });
    let rec = startMissionExecution(
      createAssignedExecutionRecord({
        userId: 'u_exec',
        mission: m,
        canonicalKey: 'study:topic:t_dur:once',
        sourceOs: 'study',
        nowIso: '2026-12-28T09:00:00.000Z',
      }),
      { nowIso: '2026-12-28T09:00:00.000Z' }
    );
    rec = pauseMissionExecution(rec, { nowIso: '2026-12-28T09:20:00.000Z' });
    rec = resumeMissionExecution(rec, { nowIso: '2026-12-28T09:25:00.000Z' });
    rec = completeMissionExecution(rec, {
      sourceConfirmed: true,
      nowIso: '2026-12-28T09:45:00.000Z',
    });

    const analytics = buildExecutionDurationAnalytics(rec);
    assert.equal(analytics.estimatedMinutes, 25);
    assert.equal(analytics.actualActiveMinutes, 40);
    assert.equal(analytics.pauseCount, 1);
    assert.equal(analytics.resumeCount, 1);
    assert.equal(analytics.outcome, 'completed');
    assert.equal(analytics.suggestedEstimateMinutes, 40);
    assert.equal(analytics.requiresUserApproval, true);
    // Source mission estimate remains untouched
    assert.equal(m.estimatedMinutes, 25);
  });

  it('8. enforces No-Punishment Policy and monotonic multi-device synchronization', () => {
    const noPenalty = evaluateNoPunishmentPolicy({
      missedCanonicalKeys: ['study:topic:t_missed:once'],
      wasOffline: true,
    });
    assert.equal(noPenalty.xpPenalty, 0);
    assert.equal(noPenalty.coinPenalty, 0);
    assert.equal(noPenalty.rankPenalty, 0);
    assert.equal(noPenalty.offlineProtected, true);
    assert.deepEqual(noPenalty.preservedMissedKeys, ['study:topic:t_missed:once']);

    const m = makeMission('t_sync');
    const devA = startMissionExecution(
      createAssignedExecutionRecord({
        userId: 'u_exec',
        mission: m,
        canonicalKey: 'study:topic:t_sync:once',
        sourceOs: 'study',
        deviceId: 'mac_chrome',
        nowIso: '2026-12-28T09:00:00.000Z',
      }),
      { deviceId: 'mac_chrome', nowIso: '2026-12-28T09:00:00.000Z' }
    );
    const devB = pauseMissionExecution(devA, {
      sourceProgressCurrent: 2,
      deviceId: 'iphone_safari',
      nowIso: '2026-12-28T09:12:00.000Z',
    });

    const merged = mergeExecutionRecordsMonotonic(devA, devB);
    assert.equal(merged?.state, 'paused');
    assert.equal(merged?.sourceProgressCurrent, 2);
    assert.equal(merged?.accumulatedActiveMs, 720_000);
    assert.equal(merged?.lastDeviceId, 'iphone_safari');

    const cancelled = cancelMissionExecution(devA, {
      reason: 'User switched plan',
      nowIso: '2026-12-28T09:05:00.000Z',
    });
    assert.equal(cancelled.state, 'cancelled');
    assert.equal(cancelled.skipReason, 'User switched plan');
  });
});
