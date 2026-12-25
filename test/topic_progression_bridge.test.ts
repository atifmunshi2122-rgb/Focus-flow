import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import type { StudyTopic } from '../src/types/study.ts';
import {
  dispatchPersistedTopicTransition,
  getTopicTransition,
  isStudyTopicMastered,
} from '../src/features/gamification/topicProgressionBridge.ts';
import { loadHunterState } from '../src/features/gamification/hunterSystemEngine.ts';
import {
  createDefaultGameModeSettings,
  saveGameModeSettings,
} from '../src/features/gamification/gameMode/gameModeStore.ts';

const lsMap = new Map<string, string>();
if (typeof globalThis.window === 'undefined') {
  Object.defineProperty(globalThis, 'window', {
    value: {
      localStorage: {
        getItem: (k: string) => lsMap.get(k) ?? null,
        setItem: (k: string, v: string) => void lsMap.set(k, v),
        removeItem: (k: string) => void lsMap.delete(k),
        clear: () => lsMap.clear(),
      },
      dispatchEvent: () => true,
    },
    configurable: true,
  });
}
if (typeof globalThis.localStorage === 'undefined') {
  Object.defineProperty(globalThis, 'localStorage', {
    value: globalThis.window.localStorage,
    configurable: true,
  });
}

function makeTopic(overrides: Partial<StudyTopic> = {}): StudyTopic {
  return {
    id: 'topic_bridge_1',
    userId: 'uid_bridge_1',
    subjectCode: 'CS301',
    unit: 'Unit 1',
    topic: 'Dynamic Programming',
    subtopic: 'LCS',
    theory: false,
    practice: false,
    pyq: false,
    priority: 'High',
    revisionCount: 0,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-25T10:00:00.000Z',
    ...overrides,
  };
}

test('1. isStudyTopicMastered & getTopicTransition detect incomplete -> mastered, reopened, unchanged & soft-deleted', () => {
  const empty = makeTopic();
  const theoryOnly = makeTopic({ theory: true, practice: false });
  const mastered = makeTopic({ theory: true, practice: true });
  const deleted = makeTopic({ theory: true, practice: true, deletedAt: '2026-12-25T12:00:00.000Z' });

  assert.equal(isStudyTopicMastered(empty), false);
  assert.equal(isStudyTopicMastered(theoryOnly), false);
  assert.equal(isStudyTopicMastered(mastered), true);
  assert.equal(isStudyTopicMastered(deleted), false);

  assert.equal(getTopicTransition(empty, theoryOnly), 'unchanged');
  assert.equal(getTopicTransition(theoryOnly, mastered), 'completed');
  assert.equal(getTopicTransition(mastered, mastered), 'unchanged');
  assert.equal(getTopicTransition(mastered, theoryOnly), 'reopened');
  assert.equal(getTopicTransition(empty, deleted), 'unchanged');
});

test('2. dispatchPersistedTopicTransition emits once on completion, skips unchanged & invalid timestamp, and updates Hunter Academic', async () => {
  lsMap.clear();
  const uid = 'uid_bridge_1';
  saveGameModeSettings(uid, {
    ...createDefaultGameModeSettings(),
    academicTrackingEnabled: true,
  });

  const before = makeTopic({ theory: true, practice: false });
  const after = makeTopic({ theory: true, practice: true, updatedAt: '2026-12-25T10:00:00.000Z' });

  // Unchanged transition does not emit
  const unchanged = await dispatchPersistedTopicTransition({
    uid,
    before,
    after: before,
    sourceModule: 'study_os',
  });
  assert.equal(unchanged.emitted, false);

  // Invalid timestamp refuses to emit
  const invalidTs = await dispatchPersistedTopicTransition({
    uid,
    before,
    after: { ...after, updatedAt: 'not-a-date' },
    sourceModule: 'study_os',
  });
  assert.equal(invalidTs.emitted, false);
  assert.equal(invalidTs.reason, 'missing_or_invalid_source_timestamp');

  // Genuine transition emits & updates Hunter Academic without touching Combat XP
  const emitted = await dispatchPersistedTopicTransition({
    uid,
    before,
    after,
    sourceModule: 'study_os',
  });
  assert.equal(emitted.emitted, true);
  assert.equal(emitted.transition, 'completed');
  assert.equal(emitted.report?.hunter.awarded, true);

  const hunter = loadHunterState(uid, '2026-12-25');
  assert.equal(hunter.academic?.completedTopicsCount, 1);
  assert.equal(hunter.xp, 0);
  assert.equal(hunter.coins, 0);

  // Replay is strictly idempotent
  const replay = await dispatchPersistedTopicTransition({
    uid,
    before,
    after,
    sourceModule: 'study_os',
  });
  assert.equal(replay.report?.hunter.duplicate, true);
  assert.equal(loadHunterState(uid, '2026-12-25').academic?.completedTopicsCount, 1);
});

test('3. Static producer coverage audit: all 5 fixed bug paths wire into canonical bridge or trackXpWhileOff guard', () => {
  const repoRoot = path.resolve(import.meta.dirname, '..');

  const sheetsSrc = fs.readFileSync(
    path.join(repoRoot, 'src/lib/sheetHub/sheetStudySyncService.ts'),
    'utf8'
  );
  const sheetCalls = sheetsSrc.split('dispatchPersistedTopicTransition(').length - 1;
  assert.ok(sheetCalls >= 2, 'Both Sheets polling and row checkbox must call dispatchPersistedTopicTransition');

  const taskSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/tasks/TaskManager.tsx'),
    'utf8'
  );
  assert.ok(taskSrc.includes('const newlyCompleted = targets.filter'));
  assert.ok(taskSrc.includes('Failed to sync study progress from bulk complete:'));

  const toggleSrc = fs.readFileSync(
    path.join(repoRoot, 'src/features/gamification/gameMode/GameModeToggle.tsx'),
    'utf8'
  );
  assert.ok(toggleSrc.includes('settings.trackXpWhileOff'));

  const pomoSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/focus/PomodoroTimer.tsx'),
    'utf8'
  );
  assert.ok(pomoSrc.includes('patchAndDispatchTopicFlag('));

  const appCtxSrc = fs.readFileSync(
    path.join(repoRoot, 'src/context/AppContext.tsx'),
    'utf8'
  );
  const ctxCalls = appCtxSrc.split('patchAndDispatchTopicFlag(').length - 1;
  assert.ok(ctxCalls >= 4, 'Both AppContext timer topic flag paths (practice & theory) must call patchAndDispatchTopicFlag');
});
