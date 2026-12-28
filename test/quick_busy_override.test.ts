import test from 'node:test';
import assert from 'node:assert/strict';
import {
  activateQuickBusyOverride,
  cancelQuickBusyOverride,
  createDefaultCollegeScheduleConfig,
  createDefaultPersonalRoutineConfig,
  createQuickBusyOverride,
  evaluateUnifiedAvailability,
  mergePersonalRoutineConfigs,
  resumeAfterQuickBusyExpiry,
  selectMissionWithUnifiedAvailability,
} from '../src/features/dailyMissionEngine/index.ts';
import { createInitialRotationState } from '../src/features/dailyMissionEngine/engine/sequentialRotation.ts';
import type { RotationSourceDataset } from '../src/features/dailyMissionEngine/types/sequentialRotation.types.ts';

function ist(dateStr: string, hhmm: string): Date {
  return new Date(`${dateStr}T${hhmm}:00+05:30`);
}

test('1. Supports all duration presets (15m, 30m, 1h, 2h, custom, rest_of_day, until_time) and optional reasons', () => {
  const now = ist('2026-10-12', '10:00');
  const p15 = createQuickBusyOverride({ preset: '15m', reason: 'travel', timezone: 'Asia/Kolkata', now });
  assert.equal(Date.parse(p15.expiresAtIso) - now.getTime(), 15 * 60_000);
  assert.equal(p15.reason, 'travel');

  const pCustom = createQuickBusyOverride({ preset: 'custom', customMinutes: 45, reason: 'unexpected_event', timezone: 'Asia/Kolkata', now });
  assert.equal(Date.parse(pCustom.expiresAtIso) - now.getTime(), 45 * 60_000);

  const pRest = createQuickBusyOverride({ preset: 'rest_of_day', reason: 'family_time', timezone: 'Asia/Kolkata', now });
  // 10:00 IST -> 24:00 IST is 14 hours = 840 minutes
  assert.equal(Date.parse(pRest.expiresAtIso) - now.getTime(), 840 * 60_000);

  const pUntil = createQuickBusyOverride({ preset: 'until_time', untilTimeHHmm: '12:30', reason: 'personal_work', timezone: 'Asia/Kolkata', now });
  assert.equal(Date.parse(pUntil.expiresAtIso) - now.getTime(), 150 * 60_000);
});

test('2. Authoritative expiry, refresh recovery, and permanent routine preservation', () => {
  const start = ist('2026-10-12', '10:00');
  let cfg = createDefaultPersonalRoutineConfig('Asia/Kolkata');
  const initialBlocksCount = cfg.blocks.length;

  const ov = createQuickBusyOverride({
    preset: '30m',
    reason: 'other',
    timezone: 'Asia/Kolkata',
    now: start,
  });
  cfg = activateQuickBusyOverride(cfg, ov, start);

  // Simulate page refresh at 10:15 (still active)
  const mid = evaluateUnifiedAvailability({
    routineConfig: cfg,
    now: ist('2026-10-12', '10:15'),
    uid: 'u1',
  });
  assert.equal(mid.isQuickBusyActive, true);
  assert.equal(mid.quickBusyRemainingMinutes, 15);
  assert.equal(mid.canAssignNewMission, false);
  assert.equal(mid.canStartFocusSession, false);
  assert.equal(mid.suppressNonEssentialNotifications, true);
  assert.equal(mid.nextAvailableAtLabel, '10:30');

  // Simulate page refresh after expiry at 10:31 (automatically expired without timers!)
  const expired = evaluateUnifiedAvailability({
    routineConfig: cfg,
    now: ist('2026-10-12', '10:31'),
    uid: 'u1',
  });
  assert.equal(expired.isQuickBusyActive, false);
  assert.equal(expired.canAssignNewMission, true);
  // Permanent routine blocks are completely untouched
  assert.equal(cfg.blocks.length, initialBlocksCount);
});

test('3. Overlapping overrides use most restrictive expiry; permanent College & Sleep protections are never bypassed', () => {
  const t0 = ist('2026-10-12', '10:00');
  let cfg = createDefaultPersonalRoutineConfig('Asia/Kolkata');
  const ov1 = createQuickBusyOverride({ preset: '15m', timezone: 'Asia/Kolkata', now: t0 });
  const ov2 = createQuickBusyOverride({ preset: '1h', timezone: 'Asia/Kolkata', now: t0 });
  cfg = activateQuickBusyOverride(cfg, ov1, t0);
  cfg = activateQuickBusyOverride(cfg, ov2, t0);

  const avail = evaluateUnifiedAvailability({
    routineConfig: cfg,
    now: ist('2026-10-12', '10:20'),
    uid: 'u1',
  });
  assert.equal(avail.quickBusyRemainingMinutes, 40);
  assert.equal(avail.nextAvailableAtLabel, '11:00');

  // Cancelling Quick Busy during College hours NEVER unlocks College or Sleep protection
  const collegeCfg = createDefaultCollegeScheduleConfig('Asia/Kolkata');
  collegeCfg.enabled = true;
  cfg = cancelQuickBusyOverride(cfg, undefined, ist('2026-10-12', '10:25'));
  const stillCollege = evaluateUnifiedAvailability({
    routineConfig: cfg,
    collegeConfig: collegeCfg,
    now: ist('2026-10-12', '10:25'),
    uid: 'u1',
  });
  assert.equal(stillCollege.isQuickBusyActive, false);
  assert.equal(stillCollege.isHardBlocked, true);
  assert.equal(stillCollege.canAssignNewMission, false);
});

test('4. Multi-device synchronization propagates overrides and cancellations monotonically', () => {
  const t0 = ist('2026-10-12', '10:00');
  const base = createDefaultPersonalRoutineConfig('Asia/Kolkata');
  const ov = createQuickBusyOverride({ preset: '1h', timezone: 'Asia/Kolkata', now: t0 });
  const deviceA = activateQuickBusyOverride(base, ov, t0);

  // Device B receives Device A's override, then cancels it at 10:10
  const deviceB = cancelQuickBusyOverride(deviceA, ov.id, ist('2026-10-12', '10:10'));

  // Merging stale Device A with newer Device B preserves the cancellation
  const merged = mergePersonalRoutineConfigs(deviceA, deviceB);
  const avail = evaluateUnifiedAvailability({
    routineConfig: merged,
    now: ist('2026-10-12', '10:15'),
    uid: 'u1',
  });
  assert.equal(avail.isQuickBusyActive, false);
  assert.equal(avail.canAssignNewMission, true);
});

test('5. Queue preservation during Quick Busy and 7-step Safe Mission Resumption after expiry', () => {
  const t0 = ist('2026-10-12', '10:00');
  let cfg = createDefaultPersonalRoutineConfig('Asia/Kolkata');
  cfg = activateQuickBusyOverride(
    cfg,
    createQuickBusyOverride({ preset: '30m', timezone: 'Asia/Kolkata', now: t0 }),
    t0
  );

  const rotationState = createInitialRotationState('u1', '2026-10-12');
  rotationState.nextOsIndex = 1; // Habit OS cursor

  const dataset: RotationSourceDataset = {
    userId: 'u1',
    todayStr: '2026-10-12',
    timezone: 'Asia/Kolkata',
    nowIso: ist('2026-10-12', '10:15').toISOString(),
    habits: [
      { id: 'h1', userId: 'u1', title: 'Hydrate & Stretch', frequency: 'daily', completedDates: [] } as any,
    ],
  };

  // During Quick Busy -> blocked, cursor untouched, tasks preserved
  const during = selectMissionWithUnifiedAvailability({
    uid: 'u1',
    routineConfig: cfg,
    rotationState,
    dataset,
    now: ist('2026-10-12', '10:15'),
  });
  assert.equal(during.status, 'blocked_hard_block');
  assert.equal(during.cursorPreserved, true);
  assert.equal(during.pendingTasksPreserved, true);
  assert.equal(rotationState.nextOsIndex, 1);

  // After Quick Busy expires at 10:35 -> safely resumes, preserves cursor, NEVER auto-starts Focus Session
  const resumed = resumeAfterQuickBusyExpiry({
    uid: 'u1',
    routineConfig: cfg,
    rotationState,
    dataset: { ...dataset, nowIso: ist('2026-10-12', '10:35').toISOString() },
    now: ist('2026-10-12', '10:35'),
  });
  assert.equal(resumed.status, 'selected');
  assert.equal(resumed.rotationResult?.activeMission?.category, 'habits');
  assert.equal(resumed.autoStartFocusSession, false);
});
