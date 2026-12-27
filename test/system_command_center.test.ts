import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  filterAndSortMissions,
  getMissionProgressPercent,
  mapSystemQuestToMissionRow,
  type MissionRow,
} from '../src/features/gamification/systemPopup/missionListModel.ts';
import {
  getHourlyCheckInStorageKey,
  HourlyCheckInScheduler,
} from '../src/features/gamification/systemPopup/hourlyCheckInScheduler.ts';
import {
  announceNewTaskArrived,
  createDefaultSystemPopupState,
  normalizeCanonicalPopupSourceKey,
  saveSystemPopupState,
} from '../src/features/gamification/systemPopup/systemPopupStore.ts';

test('1. getMissionProgressPercent clamps cleanly and handles zero/invalid target', () => {
  assert.equal(getMissionProgressPercent({ progress: 0, target: 3 }), 0);
  assert.equal(getMissionProgressPercent({ progress: 2, target: 3 }), 67);
  assert.equal(getMissionProgressPercent({ progress: 5, target: 3 }), 100);
  assert.equal(getMissionProgressPercent({ progress: 1, target: 0 }), 0);
  assert.equal(getMissionProgressPercent({ progress: -2, target: 4 }), 0);
});

test('2. filterAndSortMissions filters by status & category immutably', () => {
  const state = createDefaultSystemPopupState('uid_cmd_test', '2026-12-27T05:00:00.000Z', 'Asia/Kolkata');
  const rows: MissionRow[] = state.quests.map(mapSystemQuestToMissionRow);
  rows[0] = { ...rows[0], status: 'active' };
  rows[1] = { ...rows[1], status: 'completed', progress: 1, target: 1 };
  const snapshot = structuredClone(rows);

  const active = filterAndSortMissions(rows, 'active');
  assert.equal(active.length, 1);
  assert.equal(active[0].id, rows[0].id);

  const completed = filterAndSortMissions(rows, 'completed');
  assert.equal(completed.length, 1);
  assert.equal(completed[0].id, rows[1].id);

  const newRows = filterAndSortMissions(rows, 'new');
  assert.equal(newRows.length, rows.length - 2);

  const studyOnly = filterAndSortMissions(rows, 'all', 'study');
  assert.ok(studyOnly.every((r) => r.category === 'study'));

  // Source array must never be mutated
  assert.deepEqual(rows, snapshot);
});

test('3. HourlyCheckInScheduler scopes storage key per UID/guest and enforces clamp + acknowledge', () => {
  assert.equal(getHourlyCheckInStorageKey('user_1'), 'ff_system_hourly_v1_user_1');
  assert.equal(getHourlyCheckInStorageKey(''), 'ff_system_hourly_v1_usr_guest');
  assert.equal(getHourlyCheckInStorageKey(null), 'ff_system_hourly_v1_usr_guest');

  // Minimal DOM mock for deterministic foreground ticking
  const origDoc = globalThis.document;
  const origWin = globalThis.window;
  let visibilityState: 'visible' | 'hidden' = 'visible';
  const listeners = new Map<string, Set<() => void>>();
  let fakeNow = 1_000_000;

  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      get visibilityState() {
        return visibilityState;
      },
      addEventListener(name: string, cb: () => void) {
        if (!listeners.has(name)) listeners.set(name, new Set());
        listeners.get(name)!.add(cb);
      },
      removeEventListener(name: string, cb: () => void) {
        listeners.get(name)?.delete(cb);
      },
    },
  });
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      setInterval: () => 1,
      clearInterval: () => {},
    },
  });

  try {
    let dueCount = 0;
    const scheduler = new HourlyCheckInScheduler({
      storageKey: 'ff_system_hourly_v1_test_tick',
      intervalMs: 5000,
      maxTickDeltaMs: 2000,
      now: () => fakeNow,
      onDue: () => {
        dueCount += 1;
      },
    });
    scheduler.start();

    // Sleep jump of 60 seconds must be clamped to 2000ms
    fakeNow += 60_000;
    scheduler.stepTick();
    assert.equal(scheduler.getElapsedMs(), 2000);
    assert.equal(dueCount, 0);

    // Hidden time must not advance
    visibilityState = 'hidden';
    fakeNow += 10_000;
    scheduler.stepTick();
    assert.equal(scheduler.getElapsedMs(), 2000);

    // Resume visible -> advance twice (2000 + 2000 = 6000 >= 5000) -> fires ONCE
    visibilityState = 'visible';
    fakeNow += 2000;
    scheduler.stepTick();
    fakeNow += 2000;
    scheduler.stepTick();
    assert.equal(dueCount, 1);
    assert.equal(scheduler.isWaitingForAcknowledge(), true);

    // Subsequent ticks while waiting for acknowledge must NOT fire again
    fakeNow += 2000;
    scheduler.stepTick();
    assert.equal(dueCount, 1);

    // Acknowledge resets cleanly for next cycle
    scheduler.acknowledge();
    assert.equal(scheduler.isWaitingForAcknowledge(), false);
    assert.equal(scheduler.getElapsedMs(), 0);
    scheduler.stop();
  } finally {
    Object.defineProperty(globalThis, 'document', { configurable: true, value: origDoc });
    Object.defineProperty(globalThis, 'window', { configurable: true, value: origWin });
  }
});

test('4. Architecture hygiene: List View, filters, zero Firestore in scheduler/model', () => {
  const repoRoot = path.resolve(import.meta.dirname, '..');
  const modalSrc = fs.readFileSync(
    path.join(repoRoot, 'src/features/gamification/systemPopup/DailyMissionBriefingModal.tsx'),
    'utf8'
  );
  assert.ok(modalSrc.includes('role="tablist"'));
  assert.ok(modalSrc.includes('aria-label="Mission Board List"'));
  assert.ok(modalSrc.includes('Hourly Progress Check-In'));

  for (const rel of [
    'src/features/gamification/systemPopup/missionListModel.ts',
    'src/features/gamification/systemPopup/hourlyCheckInScheduler.ts',
  ]) {
    const src = fs.readFileSync(path.join(repoRoot, rel), 'utf8');
    assert.equal(src.includes('firestoreService'), false);
    assert.equal(src.includes('onSnapshot'), false);
  }
});

test('5. Habit bridge & NEW_TASK_ARRIVED emit deduplicated verified events', () => {
  assert.equal(normalizeCanonicalPopupSourceKey('habit_completion', 'h_42'), 'habit:h_42');

  const uid = 'uid_new_task_test';
  const mem = new Map<string, string>();
  const origLs = globalThis.localStorage;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => mem.set(k, String(v)),
      removeItem: (k: string) => mem.delete(k),
      clear: () => mem.clear(),
    },
  });

  try {
    saveSystemPopupState(createDefaultSystemPopupState(uid, '2026-12-27T05:00:00.000Z', 'Asia/Kolkata'));
    const first = announceNewTaskArrived(uid, 'task_99', 'Complete OS Assignment');
    assert.equal(first.enqueued, true);
    assert.equal(first.state.queue[0].kind, 'NEW_TASK_ARRIVED');
    assert.equal(first.state.queue[0].title, 'Complete OS Assignment');

    const dup = announceNewTaskArrived(uid, 'task_99', 'Complete OS Assignment');
    assert.equal(dup.enqueued, false, 'Repeated task ID must not announce twice');
  } finally {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: origLs });
  }

  const repoRoot = path.resolve(import.meta.dirname, '..');
  const storeSrc = fs.readFileSync(
    path.join(repoRoot, 'src/features/gamification/systemPopup/systemPopupStore.ts'),
    'utf8'
  );
  assert.ok(storeSrc.includes("habit_completion: ['_habits_1']"));
  assert.ok(fs.readFileSync(path.join(repoRoot, 'src/components/tasks/TaskManager.tsx'), 'utf8').includes('announceNewTaskArrived'));
});
