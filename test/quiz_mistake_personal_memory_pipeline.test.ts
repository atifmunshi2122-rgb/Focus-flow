import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// ── Minimal in-memory localStorage + IndexedDB harness for real reload simulation ──
const lsMap = new Map<string, string>();
const idbStores = new Map<string, Map<string, unknown>>();
let forceIdbWriteError: string | null = null;

Object.defineProperty(globalThis, 'window', {
  value: {
    localStorage: {
      getItem: (k: string) => lsMap.get(k) ?? null,
      setItem: (k: string, v: string) => {
        lsMap.set(k, String(v));
      },
      removeItem: (k: string) => {
        lsMap.delete(k);
      },
      clear: () => {
        lsMap.clear();
      },
    },
    dispatchEvent: () => true,
    addEventListener: () => {},
    removeEventListener: () => {},
  },
  configurable: true,
});

function makeFakeIndexedDB() {
  return {
    open: (_name: string, _version?: number) => {
      const req: Record<string, unknown> = {};
      queueMicrotask(() => {
        if (!idbStores.has('memory_stores')) {
          idbStores.set('memory_stores', new Map());
          if (typeof req.onupgradeneeded === 'function') {
            (req.onupgradeneeded as () => void)();
          }
        }
        const db = {
          objectStoreNames: { contains: (s: string) => idbStores.has(s) },
          createObjectStore: (s: string) => {
            if (!idbStores.has(s)) idbStores.set(s, new Map());
          },
          close: () => {},
          transaction: (storeName: string, _mode: string) => {
            const map = idbStores.get(storeName) ?? new Map<string, unknown>();
            idbStores.set(storeName, map);
            const tx: Record<string, unknown> = {};
            const objectStore = {
              get: (key: string) => {
                const gReq: Record<string, unknown> = {};
                queueMicrotask(() => {
                  gReq.result = map.has(key) ? structuredClone(map.get(key)) : undefined;
                  if (typeof gReq.onsuccess === 'function') (gReq.onsuccess as () => void)();
                });
                return gReq;
              },
              put: (val: unknown, key: string) => {
                queueMicrotask(() => {
                  if (forceIdbWriteError) {
                    tx.error = new Error(forceIdbWriteError);
                    if (typeof tx.onerror === 'function') (tx.onerror as () => void)();
                    return;
                  }
                  map.set(key, structuredClone(val));
                  if (typeof tx.oncomplete === 'function') (tx.oncomplete as () => void)();
                });
              },
            };
            return Object.assign(tx, { objectStore: () => objectStore });
          },
        };
        req.result = db;
        if (typeof req.onsuccess === 'function') (req.onsuccess as () => void)();
      });
      return req;
    },
  };
}

Object.defineProperty(globalThis, 'indexedDB', {
  value: makeFakeIndexedDB(),
  configurable: true,
});

import type { StudyQuiz } from '../src/types/study.ts';
import {
  captureMistakeEvent,
  loadMistakeMemoryStore,
  saveMistakeMemoryStore,
} from '../src/lib/mistakeMemory/mistakeMemoryEngine.ts';
import { captureStudyQuizMistakesToMemories } from '../src/lib/mistakeMemory/quizMistakeBridge.ts';
import {
  hydratePersonalMemoryStore,
  savePersonalMemoryStoreAsync,
} from '../src/features/personal-memory/engine/personalMemoryEngine.ts';

function resetStorage() {
  lsMap.clear();
  idbStores.clear();
  forceIdbWriteError = null;
}

function makeQuiz(): StudyQuiz {
  return {
    id: 'quiz_algo_1',
    userId: 'uid_a',
    title: 'Algorithms Check',
    subjectCode: 'CS301',
    topicId: 'topic_dp',
    questions: [
      {
        id: 'q1',
        prompt: 'Time complexity of binary search?',
        options: ['O(n)', 'O(log n)', 'O(n^2)'],
        correctOptionIndex: 1,
        explanation: 'Search space halves each step.',
      },
      {
        id: 'q2',
        prompt: 'Base case of Fibonacci recursion?',
        options: ['n <= 1', 'n == 5', 'n > 10'],
        correctOptionIndex: 0,
      },
      {
        id: 'q3',
        prompt: 'Unanswered question should NOT be captured',
        options: ['A', 'B'],
        correctOptionIndex: 0,
      },
    ],
    createdAt: '2026-12-25T10:00:00.000Z',
    updatedAt: '2026-12-25T10:00:00.000Z',
  } as unknown as StudyQuiz;
}

test('1. VALID_NAV_TABS includes mistake_memory so reload stays on #mistake_memory', () => {
  const appCtx = fs.readFileSync(
    path.resolve(process.cwd(), 'src/context/AppContext.tsx'),
    'utf8'
  );
  const match = appCtx.match(/export const VALID_NAV_TABS[\s\S]*?\];/);
  assert.ok(match, 'VALID_NAV_TABS must exist in AppContext.tsx');
  assert.ok(
    match[0].includes("'mistake_memory'"),
    "VALID_NAV_TABS must include 'mistake_memory'"
  );
  assert.ok(
    match[0].includes("'personal_memory'"),
    "VALID_NAV_TABS must include 'personal_memory'"
  );
});

test('2. Manual mistake persists across reload', () => {
  resetStorage();
  const uid = 'uid_manual_1';
  const initial = loadMistakeMemoryStore(uid);
  const cap = captureMistakeEvent(
    initial,
    {
      eventId: 'manual_evt_1',
      userId: uid,
      sourceModule: 'manual',
      sourceRecordId: 'manual_1',
      title: 'Confused DFS with BFS',
      classification: 'user_confirmed',
      evidenceLevel: 'user_confirmed',
      occurredAt: '2026-12-25T10:00:00.000Z',
    },
    '2026-12-25'
  );
  assert.equal(cap.action, 'created');
  saveMistakeMemoryStore(uid, cap.store);

  const reloaded = loadMistakeMemoryStore(uid);
  assert.equal(reloaded.records.length, 1);
  assert.equal(reloaded.records[0].title, 'Confused DFS with BFS');
});

test('3-4. Quiz wrong answer -> Mistake Memory -> Personal Memory (blank & correct ignored, persists reload)', async () => {
  resetStorage();
  const uid = 'uid_quiz_1';
  const quiz = makeQuiz();

  // q1 wrong (0 vs 1), q2 correct (0 vs 0), q3 unanswered (omitted)
  const res = await captureStudyQuizMistakesToMemories({
    uid,
    quiz,
    attemptId: 'att_001',
    selectedAnswers: { 0: 0, 1: 0 },
    occurredAt: '2026-12-25T12:00:00.000Z',
    todayStr: '2026-12-25',
  });

  assert.equal(res.mistakeCreated, 1);
  assert.equal(res.personalMemoryCaptured, 1);
  assert.equal(res.skippedCorrect, 1);
  assert.equal(res.skippedBlank, 1);
  assert.equal(res.personalMemorySaveError, undefined);

  const mistakeReloaded = loadMistakeMemoryStore(uid);
  assert.equal(mistakeReloaded.records.length, 1);
  assert.equal(mistakeReloaded.records[0].questionId, 'q1');
  assert.equal(mistakeReloaded.records[0].userAnswer, 'O(n)');
  assert.equal(mistakeReloaded.records[0].correctAnswer, 'O(log n)');

  const pmReloaded = await hydratePersonalMemoryStore(uid);
  assert.equal(pmReloaded.memories.length, 1);
  assert.equal(pmReloaded.memories[0].category, 'Study Mistakes');
  assert.ok(pmReloaded.memories[0].content.includes('Your answer: O(n)'));
  assert.ok(pmReloaded.memories[0].content.includes('Correct answer: O(log n)'));
});

test('5. Retrying the exact same quiz attemptId does NOT duplicate Mistake or Personal Memory', async () => {
  resetStorage();
  const uid = 'uid_dedup_1';
  const quiz = makeQuiz();

  await captureStudyQuizMistakesToMemories({
    uid,
    quiz,
    attemptId: 'att_same_id',
    selectedAnswers: { 0: 0 },
    occurredAt: '2026-12-25T12:00:00.000Z',
    todayStr: '2026-12-25',
  });

  const retryRes = await captureStudyQuizMistakesToMemories({
    uid,
    quiz,
    attemptId: 'att_same_id',
    selectedAnswers: { 0: 0 },
    occurredAt: '2026-12-25T12:00:05.000Z',
    todayStr: '2026-12-25',
  });

  assert.equal(retryRes.mistakeCreated, 0);
  assert.equal(retryRes.mistakeRepeated, 0);
  assert.equal(retryRes.personalMemoryCaptured, 0);
  assert.ok(retryRes.skippedDuplicate >= 2);
  assert.equal(loadMistakeMemoryStore(uid).records.length, 1);
  assert.equal((await hydratePersonalMemoryStore(uid)).memories.length, 1);
});

test('6. Switching accounts isolates records AND async IDB write failure returns ok:false', async () => {
  resetStorage();
  const quiz = makeQuiz();

  await captureStudyQuizMistakesToMemories({
    uid: 'uid_alice',
    quiz,
    attemptId: 'att_alice',
    selectedAnswers: { 0: 2 },
    occurredAt: '2026-12-25T12:00:00.000Z',
    todayStr: '2026-12-25',
  });

  assert.equal(loadMistakeMemoryStore('uid_alice').records.length, 1);
  assert.equal((await hydratePersonalMemoryStore('uid_alice')).memories.length, 1);

  assert.equal(loadMistakeMemoryStore('uid_bob').records.length, 0);
  assert.equal((await hydratePersonalMemoryStore('uid_bob')).memories.length, 0);

  // Verify savePersonalMemoryStoreAsync never reports success when IDB write fails
  const bobStore = await hydratePersonalMemoryStore('uid_bob');
  forceIdbWriteError = 'QuotaExceededError';
  const failedSave = await savePersonalMemoryStoreAsync('uid_bob', bobStore);
  assert.equal(failedSave.ok, false);
  if (!failedSave.ok) {
    assert.ok(failedSave.error.includes('QuotaExceededError'));
  }

  // Static guard: PersonalMemoryOSView cancels stale hydration on UID change and exposes Retry Save
  const viewSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/features/personal-memory/components/PersonalMemoryOSView.tsx'),
    'utf8'
  );
  assert.ok(viewSrc.includes('let cancelled = false;'));
  assert.ok(viewSrc.includes('savePersonalMemoryStoreAsync('));
  assert.ok(viewSrc.includes('Retry Save'));
});
