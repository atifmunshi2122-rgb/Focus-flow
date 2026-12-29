import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { timerStore } from '../src/context/timerStore.ts';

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
  assert.ok(timerSrc.includes('[activeUid, refreshKey, completedCycleCount]'));
  assert.ok(timerSrc.includes('seq !== focusLoadSeqRef.current'));
});

test('4. AppContext.tsx uses useIsomorphicLayoutEffect for pre-paint timerStore synchronization', () => {
  const ctxSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/context/AppContext.tsx'),
    'utf8'
  );
  assert.ok(ctxSrc.includes('useIsomorphicLayoutEffect'));
  assert.ok(ctxSrc.includes('useIsomorphicLayoutEffect(() => {\n    timerStore.setState('));
});
