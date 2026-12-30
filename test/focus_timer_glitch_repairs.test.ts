import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { timerStore } from '../src/context/timerStore.ts';
import { binauralBeatsEngine, BINAURAL_PRESETS } from '../src/lib/binauralBeats.ts';
import { loadInitialTimerState, saveTimerState } from '../src/lib/timerEngine.ts';

test('1. timerStore synchronizes running, paused, and mode transitions accurately without stale defaults', () => {
  timerStore.resetForTests();

  timerStore.setState({
    timerEngine: 'countdown',
    timerMode: 'work',
    timeLeft: 735,
    totalDuration: 1500,
    stopwatchElapsed: 0,
    isRunning: true,
  });

  let snap = timerStore.getSnapshot();
  assert.equal(snap.timerEngine, 'countdown');
  assert.equal(snap.timeLeft, 735);
  assert.equal(snap.isRunning, true);

  // Pause and switch to stopwatch
  timerStore.setState({ isRunning: false, timerEngine: 'stopwatch', stopwatchElapsed: 120 });
  snap = timerStore.getSnapshot();
  assert.equal(snap.timerEngine, 'stopwatch');
  assert.equal(snap.stopwatchElapsed, 120);
  assert.equal(snap.isRunning, false);

  timerStore.resetForTests();
  assert.equal(timerStore.getSnapshot().timeLeft, 25 * 60);
});

test('2. App.tsx removes nested scroll container around PomodoroTimer', () => {
  const appSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/App.tsx'),
    'utf8'
  );
  assert.equal(
    appSrc.includes('lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto'),
    false,
    'App.tsx must not wrap PomodoroTimer in a nested scroll container'
  );
  assert.ok(appSrc.includes('<div className="lg:col-span-5 min-w-0">\n                          <PomodoroTimer />'));
});

test('3. PomodoroTimer.tsx mounts timerBody once via portal in fullscreen and scopes data loading by activeUid', () => {
  const timerSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/focus/PomodoroTimer.tsx'),
    'utf8'
  );
  assert.ok(timerSrc.includes("import { createPortal } from 'react-dom';"));
  assert.ok(timerSrc.includes('{!fullScreenFocus && ('));
  assert.ok(timerSrc.includes('createPortal('));
  assert.ok(timerSrc.includes('[activeUid, refreshKey]'));
  assert.ok(timerSrc.includes('[activeUid, activeSessionId]'));
  assert.ok(timerSrc.includes('seq !== sessionsSeqRef.current'));
  assert.ok(timerSrc.includes('seq !== goalsSeqRef.current'));
  assert.ok(timerSrc.includes('seq !== presetsSeqRef.current'));
  assert.equal(
    timerSrc.includes('[activeUid, refreshKey, completedCycleCount]'),
    false,
    'Sessions/Goals/Presets must not re-fetch together on every completedCycleCount'
  );
});

test('4. AppContext.tsx uses useIsomorphicLayoutEffect and restores idle 25:00 timer associations', () => {
  const ctxSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/context/AppContext.tsx'),
    'utf8'
  );
  assert.ok(ctxSrc.includes('useIsomorphicLayoutEffect'));
  assert.ok(ctxSrc.includes('useIsomorphicLayoutEffect(() => {\n    timerStore.setState('));
  assert.ok(ctxSrc.includes('else if (hasSavedAssociations)'));

  const store = new Map<string, string>();
  const mockStorage: Storage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
  };
  saveTimerState(
    {
      timerEngine: 'pomodoro',
      timerMode: 'work',
      timeLeft: 25 * 60,
      totalDuration: 25 * 60,
      stopwatchElapsed: 0,
      isRunning: false,
      targetEndTimeMs: null,
      stopwatchStartMs: null,
      sessionStartTime: null,
      activeTaskId: 'task-42',
      activeStudyTopicId: 'topic-9',
      activePresetId: 'preset-3',
    },
    mockStorage,
    'uid-123'
  );
  const restored = loadInitialTimerState(mockStorage, 2000, 'uid-123');
  assert.equal(restored.timeLeft, 25 * 60);
  assert.equal(restored.activeTaskId, 'task-42');
  assert.equal(restored.activeStudyTopicId, 'topic-9');
  assert.equal(restored.activePresetId, 'preset-3');
});

test('5. BinauralBeatsEngine generation cleanup never stops newer nodes after rapid Start -> Stop -> Start within 350ms', async () => {
  const createdOscs: Array<{ stopped: boolean; disconnected: boolean }> = [];
  class MockAudioContext {
    state = 'running';
    currentTime = 0;
    destination = {};
    resume() {
      return Promise.resolve();
    }
    createChannelMerger() {
      return { connect() {}, disconnect() {} };
    }
    createGain() {
      return {
        gain: {
          setValueAtTime() {},
          linearRampToValueAtTime() {},
          cancelScheduledValues() {},
        },
        connect() {},
        disconnect() {},
      };
    }
    createOscillator() {
      const osc = {
        stopped: false,
        disconnected: false,
        type: 'sine',
        frequency: { setValueAtTime() {} },
        connect() {},
        start() {},
        stop() {
          osc.stopped = true;
        },
        disconnect() {
          osc.disconnected = true;
        },
      };
      createdOscs.push(osc);
      return osc;
    }
  }
  (globalThis as unknown as { window: Record<string, unknown> }).window = {
    AudioContext: MockAudioContext,
  };

  let notifications = 0;
  const unsub = binauralBeatsEngine.subscribe(() => {
    notifications += 1;
  });

  // Start gen 1, stop, immediately start gen 2 within 350ms
  binauralBeatsEngine.start(BINAURAL_PRESETS[0], 0.55);
  binauralBeatsEngine.stop();
  binauralBeatsEngine.start(BINAURAL_PRESETS[1], 0.65);

  assert.equal(binauralBeatsEngine.getStatus().isPlaying, true);
  assert.equal(binauralBeatsEngine.getStatus().volume, 0.65);
  assert.equal(binauralBeatsEngine.getStatus().preset.id, BINAURAL_PRESETS[1].id);
  assert.ok(notifications >= 3);

  // Wait > 350ms so the old stop() timer fires
  await new Promise((r) => setTimeout(r, 420));

  // Gen 1 oscillators (indices 0, 1) must be stopped/disconnected,
  // while Gen 2 oscillators (indices 2, 3) MUST remain active and playing!
  assert.equal(createdOscs[0].stopped, true);
  assert.equal(createdOscs[1].stopped, true);
  assert.equal(createdOscs[2].stopped, false);
  assert.equal(createdOscs[3].stopped, false);
  assert.equal(binauralBeatsEngine.getStatus().isPlaying, true);

  binauralBeatsEngine.setVolume(0.2);
  assert.equal(binauralBeatsEngine.getStatus().volume, 0.2);

  unsub();
  binauralBeatsEngine.stop();
  await new Promise((r) => setTimeout(r, 400));
});

test('6. Sound volume 0 preservation and MultiStageRoutineCard deletion & UID reset checks', () => {
  const timerSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/focus/PomodoroTimer.tsx'),
    'utf8'
  );
  assert.equal(
    timerSrc.includes('Number(prefVolume) || 70'),
    false,
    'PomodoroTimer must preserve soundVolume === 0 instead of falling back to 70'
  );
  assert.ok(timerSrc.includes('Number.isFinite(parsedVolume)'));

  const routineSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/focus/MultiStageRoutineCard.tsx'),
    'utf8'
  );
  assert.ok(routineSrc.includes('handleDeleteRoutine'));
  assert.ok(routineSrc.includes('prevUidRef.current !== uid'));

  const controllerSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/focus/BinauralBeatsController.tsx'),
    'utf8'
  );
  assert.ok(controllerSrc.includes('binauralBeatsEngine.getStatus().volume'));
  assert.ok(controllerSrc.includes('binauralBeatsEngine.subscribe('));
});

