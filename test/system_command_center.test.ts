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

test('5. Habit bridge, centralized taskLifecycleEvents & silent bulk imports', () => {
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

  const apiSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/api.ts'), 'utf8');
  assert.ok(apiSrc.includes('emitTaskCreatedEvent'), 'api.createTask must emit centralized lifecycle event');
  assert.ok(apiSrc.includes('silentNotification'), 'api.createTask must support silentNotification for bulk imports');

  const taskMgrSrc = fs.readFileSync(path.join(repoRoot, 'src/components/tasks/TaskManager.tsx'), 'utf8');
  assert.equal(
    taskMgrSrc.includes('announceNewTaskArrived'),
    false,
    'TaskManager must not emit duplicate direct announceNewTaskArrived calls'
  );

  const popupSrc = fs.readFileSync(
    path.join(repoRoot, 'src/features/gamification/systemPopup/SystemQuestPopup.tsx'),
    'utf8'
  );
  assert.ok(popupSrc.includes('subscribeTaskCreatedEvents'), 'SystemQuestPopup must consume centralized task events');

  for (const bulkRel of [
    'src/components/common/UniversalSheetImportModal.tsx',
    'src/components/study/SmartSyllabusTaskModal.tsx',
  ]) {
    const bulkSrc = fs.readFileSync(path.join(repoRoot, bulkRel), 'utf8');
    assert.ok(bulkSrc.includes('silentNotification: true'), `${bulkRel} must silence bulk task import notifications`);
  }
});

test('6. taskLifecycleEvents delivers typed events and respects unsubscribe', async () => {
  const {
    clearTaskCreatedListenersForTests,
    emitTaskCreatedEvent,
    subscribeTaskCreatedEvents,
  } = await import('../src/lib/taskLifecycleEvents.ts');

  clearTaskCreatedListenersForTests();
  const seen: Array<{ taskId: string; title: string; userId?: string }> = [];
  const unsub = subscribeTaskCreatedEvents((ev) => {
    seen.push({ taskId: ev.taskId, title: ev.title, userId: ev.userId });
  });

  emitTaskCreatedEvent({
    taskId: 't_1',
    title: 'Read OS Chapter 3',
    userId: 'u_a',
    createdAt: '2026-12-27T06:00:00.000Z',
  });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].taskId, 't_1');
  assert.equal(seen[0].userId, 'u_a');

  unsub();
  emitTaskCreatedEvent({
    taskId: 't_2',
    title: 'Should not arrive',
    userId: 'u_a',
    createdAt: '2026-12-27T06:01:00.000Z',
  });
  assert.equal(seen.length, 1);
  clearTaskCreatedListenersForTests();
});

test('7. HourlyCheckInScheduler recovers pending check-in on reload, guards multi-tab, and handles storage errors', () => {
  const origDoc = globalThis.document;
  const origWin = globalThis.window;
  const origLs = globalThis.localStorage;
  const origBc = (globalThis as { BroadcastChannel?: unknown }).BroadcastChannel;
  const mem = new Map<string, string>();
  let fakeNow = 5_000_000;

  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      visibilityState: 'visible',
      addEventListener: () => {},
      removeEventListener: () => {},
    },
  });
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { setInterval: () => 1, clearInterval: () => {} },
  });
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => mem.set(k, String(v)),
      removeItem: (k: string) => mem.delete(k),
      clear: () => mem.clear(),
    },
  });
  Object.defineProperty(globalThis, 'BroadcastChannel', { configurable: true, value: undefined });

  try {
    const key = getHourlyCheckInStorageKey('uid_reload_test');
    const dueEvents: Array<{ recovered?: boolean; dueAt: number }> = [];

    // Tab 1 reaches interval -> enters pending_acknowledgement
    const tab1 = new HourlyCheckInScheduler({
      storageKey: key,
      intervalMs: 4000,
      maxTickDeltaMs: 2500,
      now: () => fakeNow,
      onDue: (ev) => dueEvents.push({ recovered: ev.recovered, dueAt: ev.dueAt }),
    });
    tab1.start();
    fakeNow += 2000;
    tab1.stepTick();
    fakeNow += 2000;
    tab1.stepTick();
    assert.equal(dueEvents.length, 1);
    assert.equal(dueEvents[0].recovered, false);
    assert.equal(tab1.getStatus(), 'pending_acknowledgement');
    tab1.stop();

    // Reload before acknowledgement -> immediately recovers pending check-in
    const reloaded = new HourlyCheckInScheduler({
      storageKey: key,
      intervalMs: 4000,
      maxTickDeltaMs: 2500,
      now: () => fakeNow + 500,
      onDue: (ev) => dueEvents.push({ recovered: ev.recovered, dueAt: ev.dueAt }),
    });
    reloaded.start();
    assert.equal(dueEvents.length, 2);
    assert.equal(dueEvents[1].recovered, true);
    assert.equal(reloaded.getStatus(), 'pending_acknowledgement');

    // Duplicate acknowledge is idempotent
    reloaded.acknowledge();
    reloaded.acknowledge();
    assert.equal(reloaded.getStatus(), 'counting');
    assert.equal(reloaded.getElapsedMs(), 0);
    reloaded.stop();

    // Reload after acknowledge -> stays counting, does NOT re-emit onDue
    const afterAck = new HourlyCheckInScheduler({
      storageKey: key,
      intervalMs: 4000,
      maxTickDeltaMs: 2500,
      now: () => fakeNow + 1000,
      onDue: (ev) => dueEvents.push({ recovered: ev.recovered, dueAt: ev.dueAt }),
    });
    afterAck.start();
    assert.equal(dueEvents.length, 2);
    assert.equal(afterAck.getStatus(), 'counting');
    afterAck.stop();

    // Throwing localStorage must never crash scheduler
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: () => {
          throw new Error('SecurityError');
        },
        setItem: () => {
          throw new Error('QuotaExceededError');
        },
      },
    });
    const safe = new HourlyCheckInScheduler({
      storageKey: 'ff_hourly_throw_test',
      intervalMs: 2000,
      maxTickDeltaMs: 2500,
      now: () => fakeNow,
      onDue: () => {},
    });
    safe.start();
    safe.stepTick();
    safe.stop();
  } finally {
    Object.defineProperty(globalThis, 'document', { configurable: true, value: origDoc });
    Object.defineProperty(globalThis, 'window', { configurable: true, value: origWin });
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: origLs });
    Object.defineProperty(globalThis, 'BroadcastChannel', { configurable: true, value: origBc });
  }
});

test('8. System Voice reports truthful playback state & CI runs Firestore rules emulator', () => {
  const repoRoot = path.resolve(import.meta.dirname, '..');
  const audioSrc = fs.readFileSync(
    path.join(repoRoot, 'src/features/gamification/systemPopup/systemAudioEngine.ts'),
    'utf8'
  );
  assert.ok(audioSrc.includes('lastPlaybackError'), 'audio engine must track real playback errors');
  assert.ok(audioSrc.includes('voiceschanged'), 'audio engine must preload voices via voiceschanged');
  assert.ok(
    audioSrc.includes('Do NOT clear autoplayBlocked optimistically'),
    'user-gesture speech must wait for onstart before clearing autoplayBlocked'
  );

  const modalSrc = fs.readFileSync(
    path.join(repoRoot, 'src/features/gamification/systemPopup/DailyMissionBriefingModal.tsx'),
    'utf8'
  );
  assert.ok(modalSrc.includes('Voice playback failed'), 'modal must surface real playback failure');
  assert.ok(modalSrc.includes('Voice ready — playback verified.'), 'modal must only claim verified ready state');

  const ciSrc = fs.readFileSync(path.join(repoRoot, '.github/workflows/ci.yml'), 'utf8');
  assert.ok(ciSrc.includes('firestore_emulator_rules.test.ts'), 'CI must explicitly execute Firestore rules emulator tests');
  assert.ok(ciSrc.includes('wellbeing_rules_emulator.test.ts'), 'CI must execute Wellbeing rules emulator tests');
});
