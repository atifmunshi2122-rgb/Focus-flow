import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import type { StudyTopic } from '../src/types/study.ts';
import {
  dispatchPersistedTopicTransition,
  getTopicTransition,
  isStudyTopicMastered,
  patchAndDispatchTopicFlag,
  RetryableTopicProgressionError,
} from '../src/features/gamification/topicProgressionBridge.ts';
import { syncStudyProgressFromTask } from '../src/lib/study/studyTaskIntegration.ts';
import {
  emitVerifiedProgressionEvent,
  getPendingProgressionRetries,
  retryPendingProgressionEvents,
} from '../src/features/gamification/progressionDispatcher.ts';
import type { Task } from '../src/types/index.ts';
import type { StudySubject } from '../src/types/study.ts';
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
  assert.ok(ctxCalls >= 6, 'Normal timer, expired recovery & stopwatch topic patches must all use patchAndDispatchTopicFlag');
});

test('4. syncStudyProgressFromTask returns transitions, rejects soft-deleted topicId & deduplicates subtasks', async () => {
  const saved: Array<Partial<StudyTopic>> = [];
  const activeTopic = makeTopic({ id: 't_link_1', theory: true, practice: false, subtopic: 'Knapsack' });
  const deletedTopic = makeTopic({
    id: 't_del_1',
    theory: false,
    practice: false,
    deletedAt: '2026-12-20T00:00:00.000Z',
  });
  const subject: StudySubject = {
    id: 's_1',
    userId: 'uid_bridge_1',
    code: 'CS301',
    name: 'Algorithms',
    tierId: 't1',
    totalSubtopics: 5,
    completedSubtopics: 0,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };

  // Task linked to deleted topic produces zero updates/transitions
  const delTask = {
    id: 'task_del',
    title: 'Deleted topic task',
    status: 'completed',
    topicId: 't_del_1',
  } as unknown as Task;
  const delRes = await syncStudyProgressFromTask(
    delTask,
    [activeTopic, deletedTopic],
    [subject],
    async (t) => {
      saved.push(t);
      return t as StudyTopic;
    }
  );
  assert.equal(delRes.updatedTopicIds.length, 0);
  assert.equal(delRes.transitions.length, 0);
  assert.equal(saved.length, 0);

  // Task with duplicate subtasks targeting same topic updates & emits ONCE
  const dupSubTask = {
    id: 'task_dup_sub',
    title: 'Complete Knapsack',
    status: 'completed',
    subjectCode: 'CS301',
    subtasks: [
      { id: 'st1', title: 'Knapsack (Theory)', done: true },
      { id: 'st2', title: 'Knapsack (Practice)', done: true },
    ],
  } as unknown as Task;
  const dupRes = await syncStudyProgressFromTask(
    dupSubTask,
    [activeTopic],
    [subject],
    async (t) => {
      saved.push(t);
      return t as StudyTopic;
    }
  );
  assert.deepEqual(dupRes.updatedTopicIds, ['t_link_1']);
  assert.equal(dupRes.transitions.length, 1);
  assert.equal(isStudyTopicMastered(dupRes.transitions[0].before), false);
  assert.equal(isStudyTopicMastered(dupRes.transitions[0].after), true);
  assert.equal(saved.length, 1);
});

test('5. patchAndDispatchTopicFlag validates topicId & single-flight retry guard prevents concurrent runs', async () => {
  lsMap.clear();
  const invalid = await patchAndDispatchTopicFlag({
    uid: 'uid_bridge_1',
    topicId: '   ',
    flag: 'practice',
  });
  assert.equal(invalid.status, 'invalid_topic');

  const uid = 'uid_retry_guard';
  saveGameModeSettings(uid, {
    ...createDefaultGameModeSettings(),
    academicTrackingEnabled: true,
  });
  await emitVerifiedProgressionEvent({
    ownerUid: uid,
    eventType: 'STUDY_TOPIC_COMPLETED',
    sourceModule: 'study_os',
    sourceRecordId: 't_retry_1',
    occurredAt: '2026-12-25T10:00:00.000Z',
    evidence: { title: 'Retry Topic', subjectCode: 'CS301', verified: true },
    awardXPFn: async () => null,
  });
  assert.equal(getPendingProgressionRetries(uid).length, 1);

  let awardCalls = 0;
  const mockAward = async () => {
    awardCalls += 1;
    await new Promise((r) => setTimeout(r, 20));
    return {
      awarded: true,
      alreadyAwarded: false,
      xpAdded: 30,
      previousLevel: 1,
      newLevel: 2,
      leveledUp: true,
      profile: {
        userId: uid,
        totalXP: 30,
        level: 2,
        dailyXP: 30,
        weeklyXP: 30,
        monthlyXP: 30,
        longestStreak: 1,
        currentStreak: 1,
      },
      progress: {
        totalXP: 30,
        level: 2,
        currentLevelXP: 5,
        nextLevelXP: 100,
        progressPercent: 5,
      },
      unlockedAchievements: [],
      transactions: [],
    };
  };

  // Trigger two concurrent retries for the same UID; single-flight guard runs award only once
  const [r1, r2] = await Promise.all([
    retryPendingProgressionEvents(uid, { awardXPFn: mockAward }),
    retryPendingProgressionEvents(uid, { awardXPFn: mockAward }),
  ]);
  assert.equal(awardCalls, 1);
  assert.equal(r1.resolved, 1);
  assert.equal(r2.resolved, 1);
  assert.equal(getPendingProgressionRetries(uid).length, 0);
});

test('6. P0 Save Order: missing before state in cache and API throws retryable error WITHOUT saving', async () => {
  let saveCalls = 0;
  let fetchCalls = 0;
  let dispatchCalls = 0;

  await assert.rejects(
    () =>
      patchAndDispatchTopicFlag({
        uid: 'uid_missing_before',
        topicId: 't_missing_1',
        flag: 'practice',
        deps: {
          getCachedStudyTopics: () => [],
          getStudyTopics: async () => {
            fetchCalls += 1;
            return [];
          },
          saveStudyTopic: async () => {
            saveCalls += 1;
          },
          dispatchTransition: async () => {
            dispatchCalls += 1;
            return { emitted: true as const, transition: 'completed' as const, report: null as never };
          },
        },
      }),
    (err: unknown) =>
      err instanceof RetryableTopicProgressionError &&
      err.retryable === true &&
      err.code === 'MISSING_BEFORE_STATE'
  );

  assert.equal(fetchCalls, 1);
  assert.equal(saveCalls, 0, 'saveStudyTopic MUST NOT run when before state is missing');
  assert.equal(dispatchCalls, 0);
});

test('7. P0 Save Order: already soft-deleted topic is NOT saved and emits NO event', async () => {
  let saveCalls = 0;
  let dispatchCalls = 0;
  const deletedTopic = makeTopic({
    id: 't_already_deleted',
    theory: true,
    practice: false,
    deletedAt: '2026-12-20T00:00:00.000Z',
  });

  const res = await patchAndDispatchTopicFlag({
    uid: 'uid_deleted_topic',
    topicId: deletedTopic.id,
    flag: 'practice',
    before: deletedTopic,
    deps: {
      saveStudyTopic: async () => {
        saveCalls += 1;
      },
      dispatchTransition: async () => {
        dispatchCalls += 1;
        return { emitted: true as const, transition: 'completed' as const, report: null as never };
      },
    },
  });

  assert.equal(res.status, 'unchanged');
  assert.equal(saveCalls, 0, 'saveStudyTopic MUST NOT run on a deleted topic');
  assert.equal(dispatchCalls, 0);
});

test('8. P0 Save Order: repeating the same completion action emits progression event ONCE', async () => {
  let currentTopic = makeTopic({ id: 't_repeat_once', theory: true, practice: false });
  let saveCalls = 0;
  let emittedCount = 0;

  const deps = {
    getCachedStudyTopics: () => [currentTopic],
    getStudyTopics: async () => [currentTopic],
    saveStudyTopic: async (patch: Partial<StudyTopic> & { id: string }) => {
      saveCalls += 1;
      currentTopic = { ...currentTopic, ...patch };
    },
    dispatchTransition: async (p: Parameters<typeof dispatchPersistedTopicTransition>[0]) => {
      const transition = getTopicTransition(p.before, p.after);
      if (transition === 'unchanged') {
        return { emitted: false as const, transition, report: null };
      }
      emittedCount += 1;
      return { emitted: true as const, transition, report: null as never };
    },
  };

  const first = await patchAndDispatchTopicFlag({
    uid: 'uid_repeat_once',
    topicId: currentTopic.id,
    flag: 'practice',
    deps,
  });
  const second = await patchAndDispatchTopicFlag({
    uid: 'uid_repeat_once',
    topicId: currentTopic.id,
    flag: 'practice',
    deps,
  });

  assert.equal(first.status, 'dispatched');
  assert.equal(first.transition, 'completed');
  assert.equal(second.status, 'unchanged');
  assert.equal(saveCalls, 2);
  assert.equal(emittedCount, 1, 'Completion event must be sent exactly once');
});

test('9. P0 Save Order: event dispatch failure after successful save propagates after re-fetch', async () => {
  const beforeTopic = makeTopic({ id: 't_dispatch_fail', theory: true, practice: false });
  const events: string[] = [];
  let persistedTopic = { ...beforeTopic };

  await assert.rejects(
    () =>
      patchAndDispatchTopicFlag({
        uid: 'uid_dispatch_fail',
        topicId: beforeTopic.id,
        flag: 'practice',
        deps: {
          getCachedStudyTopics: () => [beforeTopic],
          saveStudyTopic: async (patch) => {
            events.push('save');
            persistedTopic = { ...persistedTopic, ...patch };
          },
          getStudyTopics: async () => {
            events.push('refetch');
            return [persistedTopic];
          },
          dispatchTransition: async (p) => {
            events.push(`dispatch:${isStudyTopicMastered(p.after)}`);
            throw new Error('Progression endpoint unavailable');
          },
        },
      }),
    /Progression endpoint unavailable/
  );

  assert.deepEqual(events, ['save', 'refetch', 'dispatch:true']);
});
