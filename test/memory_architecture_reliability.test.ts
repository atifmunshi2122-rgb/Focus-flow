import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CANONICAL_MEMORY_OWNERSHIP_MATRIX,
  MISTAKE_LEGACY_LS_PREFIX,
  UNIFIED_LEGACY_LS_PREFIX,
  archiveEpisodicChunkToIndexedDb,
  collectMemorySystemHealthSnapshot,
  hydrateMistakeMemoryStoreAsync,
  hydrateUnifiedMemoryStoreAsync,
  paginateUnifiedEpisodicEvents,
  readEpisodicArchiveChunkFromIndexedDb,
  readStoreMetadata,
  saveMistakeMemoryStoreAsync,
  saveUnifiedMemoryStoreAsync,
} from '../src/features/unifiedMemory/engine/memoryPersistenceCoordinator.ts';
import {
  MAX_UNIFIED_EPISODIC_WINDOW,
  createUnifiedMemoryStore,
  recordEpisodicEvent,
  observeSemanticPreference,
} from '../src/features/unifiedMemory/engine/memoryCoordinator.ts';
import {
  MAX_MISTAKE_EVENT_IDS,
  MAX_MISTAKE_PROCESSED_EVENT_IDS,
  MAX_MISTAKE_REVIEW_HISTORY,
  applyMistakeReview,
  captureMistakeEvent,
  defaultMistakeMemoryStore,
} from '../src/lib/mistakeMemory/mistakeMemoryEngine.ts';
import {
  recordDetailedMistakeEvent,
  syncMistakeToUnifiedMemory,
} from '../src/lib/mistakeMemory/mistakeIntelligenceEngine.ts';
import { captureStudyQuizMistakesToMemories } from '../src/lib/mistakeMemory/quizMistakeBridge.ts';
import {
  MAX_PROCEDURAL_VERSION_HISTORY,
  MAX_SUCCESSFUL_EXECUTION_REFS,
  recordProcedureExecutionSuccess,
  upsertProceduralMemory,
} from '../src/features/unifiedMemory/engine/extendedMemoryEngine.ts';
import {
  linkCrossMemoryRecords,
  recordDecisionContext,
  updateDecisionStatus,
} from '../src/features/unifiedMemory/engine/contextualIntelligenceEngine.ts';
import {
  createMemoryBudgetGovernor,
  getMemoryResourceDashboard,
  loadPersistentMemoryBudgetGovernor,
} from '../src/features/unifiedMemory/engine/memoryBudgetGovernor.ts';
import {
  applyMasterMemoryRestore,
  exportMasterMemoryBackup,
  verifyMasterMemoryBackup,
} from '../src/features/unifiedMemory/engine/memoryBackupPortabilityEngine.ts';
import { consolidatePeriodSummaryCheckpoint } from '../src/features/unifiedMemory/engine/sparkSafeMemoryStorageEngine.ts';
import {
  correctMemoryWithPropagation,
  deleteMemoryWithPropagation,
} from '../src/features/unifiedMemory/engine/memoryGovernanceEngine.ts';
import {
  addPersonalMemory,
  defaultPersonalMemoryStore,
} from '../src/features/personal-memory/engine/personalMemoryEngine.ts';

/* ─── Deterministic In-Memory localStorage & IndexedDB Harness ─────────────── */

class MemoryStorageMock {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
  }
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
}

interface FakeIdbControl {
  dbs: Map<string, Map<string, Map<string, unknown>>>;
  failNextPutOnStore: string | null;
  failErrorMessage: string;
  install: () => void;
  reset: () => void;
}

function createFakeIndexedDb(): FakeIdbControl {
  const control: FakeIdbControl = {
    dbs: new Map(),
    failNextPutOnStore: null,
    failErrorMessage: 'QuotaExceededError: Simulated IndexedDB write failure',
    reset() {
      control.dbs.clear();
      control.failNextPutOnStore = null;
    },
    install() {
      const fakeIndexedDb = {
        open(dbName: string, _version?: number) {
          const req: Record<string, any> = {
            result: null,
            error: null,
            onupgradeneeded: null,
            onsuccess: null,
            onerror: null,
            onblocked: null,
          };

          queueMicrotask(() => {
            let dbStores = control.dbs.get(dbName);
            const needsUpgrade = !dbStores;
            if (!dbStores) {
              dbStores = new Map();
              control.dbs.set(dbName, dbStores);
            }

            const dbObj = {
              objectStoreNames: {
                contains(name: string) {
                  return dbStores!.has(name);
                },
              },
              createObjectStore(name: string) {
                if (!dbStores!.has(name)) {
                  dbStores!.set(name, new Map());
                }
                return {};
              },
              close() {
                // no-op
              },
              transaction(storeName: string, _mode: string) {
                const tx: Record<string, any> = {
                  error: null,
                  oncomplete: null,
                  onerror: null,
                  onabort: null,
                  objectStore(name: string) {
                    if (!dbStores!.has(name)) {
                      dbStores!.set(name, new Map());
                    }
                    const storeMap = dbStores!.get(name)!;
                    return {
                      get(key: string) {
                        const getReq: Record<string, any> = {
                          result: undefined,
                          error: null,
                          onsuccess: null,
                          onerror: null,
                        };
                        queueMicrotask(() => {
                          const val = storeMap.get(key);
                          getReq.result = val !== undefined ? structuredClone(val) : undefined;
                          if (getReq.onsuccess) getReq.onsuccess({ target: getReq });
                        });
                        return getReq;
                      },
                      put(value: unknown, key: string) {
                        const putReq: Record<string, any> = {
                          result: key,
                          error: null,
                          onsuccess: null,
                          onerror: null,
                        };
                        queueMicrotask(() => {
                          if (control.failNextPutOnStore === name) {
                            control.failNextPutOnStore = null;
                            const err = new Error(control.failErrorMessage);
                            putReq.error = err;
                            tx.error = err;
                            if (putReq.onerror) putReq.onerror({ target: putReq });
                            if (tx.onerror) tx.onerror({ target: tx });
                            return;
                          }
                          storeMap.set(key, structuredClone(value));
                          if (putReq.onsuccess) putReq.onsuccess({ target: putReq });
                          queueMicrotask(() => {
                            if (tx.oncomplete) tx.oncomplete({ target: tx });
                          });
                        });
                        return putReq;
                      },
                    };
                  },
                };
                return tx;
              },
            };

            req.result = dbObj;
            if (needsUpgrade && req.onupgradeneeded) {
              req.onupgradeneeded({ target: req });
            }
            if (req.onsuccess) {
              req.onsuccess({ target: req });
            }
          });

          return req;
        },
      };

      Object.defineProperty(globalThis, 'indexedDB', {
        value: fakeIndexedDb,
        configurable: true,
        writable: true,
      });
    },
  };

  return control;
}

const lsMock = new MemoryStorageMock();
const idbControl = createFakeIndexedDb();

function resetEnvironment() {
  lsMock.clear();
  Object.defineProperty(globalThis, 'localStorage', {
    value: lsMock,
    configurable: true,
    writable: true,
  });
  idbControl.reset();
  idbControl.install();
}

/* ─── 1. Phase 1: Canonical Ownership Matrix ───────────────────────────────── */

test('1. Canonical Memory Ownership Matrix enforces single-owner rules with no full-record duplication', () => {
  const byDomain = new Map(CANONICAL_MEMORY_OWNERSHIP_MATRIX.map((e) => [e.domain, e]));
  assert.equal(byDomain.get('study_tasks_and_completion')?.authoritativeStore, 'StudyOS');
  assert.equal(byDomain.get('detailed_mistakes')?.authoritativeStore, 'MistakeMemoryStore');
  assert.equal(byDomain.get('personal_memories_and_lessons')?.authoritativeStore, 'PersonalMemoryStore');
  assert.equal(byDomain.get('cross_os_context_and_summaries')?.authoritativeStore, 'UnifiedMemoryStore');
  for (const entry of CANONICAL_MEMORY_OWNERSHIP_MATRIX) {
    assert.equal(entry.duplicatesFullSourceRecords, false);
  }
});

/* ─── 2. Phase 2: Legacy localStorage -> IndexedDB Migration ───────────────── */

test('2. Migrates legacy localStorage Unified & Mistake stores to IndexedDB with verified checkpoint while preserving legacy keys', async () => {
  resetEnvironment();
  const uid = 'usr_migrate_01';

  let legacyUnified = createUnifiedMemoryStore(uid);
  legacyUnified = observeSemanticPreference(legacyUnified, uid, {
    key: 'study_pace',
    label: 'Study Pace',
    value: 'Pomodoro 50/10',
    confirmedByUser: true,
  }).store;
  localStorage.setItem(`${UNIFIED_LEGACY_LS_PREFIX}${uid}`, JSON.stringify(legacyUnified));

  const legacyMistake = defaultMistakeMemoryStore();
  const withMistake = captureMistakeEvent(legacyMistake, {
    eventId: 'ev_legacy_1',
    userId: uid,
    sourceModule: 'study_quiz',
    sourceRecordId: 'q_legacy_1',
    topicId: 'top_trees',
    title: 'AVL Trees',
    userAnswer: 'h(R) - h(L)',
    correctAnswer: 'h(L) - h(R)',
    classification: 'learning_mistake',
    evidenceLevel: 'verified_source_event',
    occurredAt: '2026-01-10T10:00:00.000Z',
  }).store;
  localStorage.setItem(`${MISTAKE_LEGACY_LS_PREFIX}${uid}`, JSON.stringify(withMistake));

  const uRes = await hydrateUnifiedMemoryStoreAsync(uid);
  const mRes = await hydrateMistakeMemoryStoreAsync(uid);

  assert.equal(uRes.ok, true);
  assert.equal(uRes.storageBackend, 'indexeddb');
  assert.equal(uRes.migratedFromLegacy, true);
  assert.equal(uRes.migrationCheckpoint?.status, 'migrated_verified');
  assert.equal(uRes.migrationCheckpoint?.legacyPreserved, true);
  assert.ok(localStorage.getItem(`${UNIFIED_LEGACY_LS_PREFIX}${uid}`), 'Legacy unified key must be preserved');

  assert.equal(mRes.ok, true);
  assert.equal(mRes.storageBackend, 'indexeddb');
  assert.equal(mRes.migratedFromLegacy, true);
  assert.equal(mRes.migrationCheckpoint?.status, 'migrated_verified');
  assert.equal(mRes.store.records.length, 1);
  assert.ok(localStorage.getItem(`${MISTAKE_LEGACY_LS_PREFIX}${uid}`), 'Legacy mistake key must be preserved');
});

/* ─── 3. Phase 2: IndexedDB Persistence Failure Handling ───────────────────── */

test('3. IndexedDB write failure returns explicit error without silently claiming saved', async () => {
  resetEnvironment();
  const uid = 'usr_idb_fail';
  let store = createUnifiedMemoryStore(uid);
  store = observeSemanticPreference(store, uid, {
    key: 'focus_window',
    label: 'Focus Window',
    value: 'Morning',
    confirmedByUser: true,
  }).store;

  idbControl.failNextPutOnStore = 'unified_memory';
  const res = await saveUnifiedMemoryStoreAsync(uid, store);

  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.recoverable, true);
    assert.match(res.error, /QuotaExceededError/i);
  }

  const meta = await readStoreMetadata('unified', uid);
  assert.ok(meta?.lastError, 'Failure must be surfaced in persisted store metadata');
  assert.ok((meta?.pendingLocalUpdates ?? 0) >= 1);
});

/* ─── 4. Phase 2: Browser Restart Recovery ─────────────────────────────────── */

test('4. Recovers persisted Unified and Mistake stores cleanly from IndexedDB after browser restart', async () => {
  resetEnvironment();
  const uid = 'usr_restart_01';

  let uStore = createUnifiedMemoryStore(uid);
  uStore = observeSemanticPreference(uStore, uid, {
    key: 'theme_pref',
    label: 'Theme',
    value: 'Dark Hunter',
    confirmedByUser: true,
  }).store;
  const uSave = await saveUnifiedMemoryStoreAsync(uid, uStore);
  assert.equal(uSave.ok, true);

  const mStore = captureMistakeEvent(defaultMistakeMemoryStore(), {
    eventId: 'ev_restart_1',
    userId: uid,
    sourceModule: 'study_quiz',
    sourceRecordId: 'q_restart_1',
    topicId: 'top_bplus',
    title: 'B+ Trees',
    userAnswer: 'Internal nodes',
    correctAnswer: 'Leaf nodes only',
    classification: 'learning_mistake',
    evidenceLevel: 'verified_source_event',
    occurredAt: '2026-02-01T08:00:00.000Z',
  }).store;
  const mSave = await saveMistakeMemoryStoreAsync(uid, mStore);
  assert.equal(mSave.ok, true);

  // Simulate full browser restart: wipe localStorage cache, rely purely on IndexedDB
  localStorage.clear();

  const uRecovered = await hydrateUnifiedMemoryStoreAsync(uid);
  const mRecovered = await hydrateMistakeMemoryStoreAsync(uid);

  assert.equal(uRecovered.ok, true);
  assert.equal(uRecovered.storageBackend, 'indexeddb');
  assert.equal(Object.values(uRecovered.store.semantic)[0]?.value, 'Dark Hunter');

  assert.equal(mRecovered.ok, true);
  assert.equal(mRecovered.storageBackend, 'indexeddb');
  assert.equal(mRecovered.store.records.length, 1);
  assert.equal(mRecovered.store.records[0].title, 'B+ Trees');
});

/* ─── 5. Phase 2: Multi-Tab Stale-Write Conflict Prevention ────────────────── */

test('5. Rejects stale multi-tab writes without overwriting newer version', async () => {
  resetEnvironment();
  const uid = 'usr_multitab';

  const base = createUnifiedMemoryStore(uid);
  base.version = 1;
  await saveUnifiedMemoryStoreAsync(uid, base);

  // Tab A saves version 2
  let tabA = structuredClone(base);
  tabA = observeSemanticPreference(tabA, uid, {
    key: 'daily_goal',
    label: 'Daily Goal',
    value: '4 hours (Tab A)',
    confirmedByUser: true,
  }).store;
  tabA.version = 2;
  const saveA = await saveUnifiedMemoryStoreAsync(uid, tabA, { expectedBaseVersion: 1 });
  assert.equal(saveA.ok, true);

  // Tab B still has expectedBaseVersion 1 and tries to overwrite
  let tabB = structuredClone(base);
  tabB = observeSemanticPreference(tabB, uid, {
    key: 'daily_goal',
    label: 'Daily Goal',
    value: '1 hour (Stale Tab B)',
    confirmedByUser: true,
  }).store;
  tabB.version = 2;
  const saveB = await saveUnifiedMemoryStoreAsync(uid, tabB, { expectedBaseVersion: 1 });

  assert.equal(saveB.ok, false);
  if (!saveB.ok) {
    assert.equal(saveB.staleConflict, true);
    assert.equal(saveB.currentVersion, 2);
  }

  // Verify Tab A's value survived intact
  const after = await hydrateUnifiedMemoryStoreAsync(uid);
  assert.equal(Object.values(after.store.semantic)[0]?.value, '4 hours (Tab A)');
});

/* ─── 6. Phase 2: Strict UID Isolation & Account Switching ─────────────────── */

test('6. Enforces strict UID isolation and rejects cross-user writes on account switch', async () => {
  resetEnvironment();
  let alice = createUnifiedMemoryStore('usr_alice');
  alice = observeSemanticPreference(alice, 'usr_alice', {
    key: 'note',
    label: 'Note',
    value: 'Alice private pref',
    confirmedByUser: true,
  }).store;
  assert.equal((await saveUnifiedMemoryStoreAsync('usr_alice', alice)).ok, true);

  // Attempting to save Alice's store under Bob's UID must be rejected
  const crossRes = await saveUnifiedMemoryStoreAsync('usr_bob', alice);
  assert.equal(crossRes.ok, false);
  if (!crossRes.ok) {
    assert.match(crossRes.error, /Cross-user write rejected/i);
  }

  // Hydrating Bob must not leak any of Alice's data
  const bobHydrated = await hydrateUnifiedMemoryStoreAsync('usr_bob');
  assert.equal(Object.keys(bobHydrated.store.semantic).length, 0);
  assert.equal(bobHydrated.store.userId, 'usr_bob');
});

/* ─── 7. Phase 3: Episodic Growth Control & IndexedDB Pagination ───────────── */

test('7. Bounds active episodic window, archives overflow to IndexedDB, paginates, and preserves idempotency', async () => {
  resetEnvironment();
  const uid = 'usr_growth';
  let store = createUnifiedMemoryStore(uid);
  const overflowBatch = [];

  for (let i = 0; i < MAX_UNIFIED_EPISODIC_WINDOW + 30; i += 1) {
    const res = recordEpisodicEvent(store, uid, {
      eventId: `ep_growth_${i}`,
      sourceOs: 'study',
      sourceRecordId: `study_rec_${i}`,
      sourceVersion: 1,
      eventType: 'study_session_completed',
      idempotencyKey: `idem_ep_${i}`,
      occurredAtIso: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
    });
    store = res.store;
    if (res.archivedOverflowEvents && res.archivedOverflowEvents.length > 0) {
      overflowBatch.push(...res.archivedOverflowEvents);
    }
  }

  assert.equal(store.episodic.length, MAX_UNIFIED_EPISODIC_WINDOW);
  assert.equal(store.episodicArchiveSummary?.archivedCount, 30);
  assert.equal(overflowBatch.length, 30);

  // Archive overflow chunk to IndexedDB & read it back
  const archWrite = await archiveEpisodicChunkToIndexedDb(uid, 'chunk_01', overflowBatch);
  assert.equal(archWrite.ok, true);
  const archRead = await readEpisodicArchiveChunkFromIndexedDb(uid, 'chunk_01');
  assert.equal(archRead.ok, true);
  if (archRead.ok) {
    assert.equal(archRead.chunk?.events.length, 30);
  }

  // Pagination check
  const page1 = paginateUnifiedEpisodicEvents(store, { page: 1, pageSize: 25 });
  assert.equal(page1.items.length, 25);
  assert.equal(page1.totalActive, MAX_UNIFIED_EPISODIC_WINDOW);
  assert.equal(page1.totalArchived, 30);
  assert.equal(page1.hasMore, true);

  // Re-recording an already archived event's idempotencyKey must still be deduplicated
  const dupRes = recordEpisodicEvent(store, uid, {
    eventId: 'ep_growth_0',
    sourceOs: 'study',
    sourceRecordId: 'study_rec_0',
    sourceVersion: 1,
    eventType: 'study_session_completed',
    idempotencyKey: 'idem_ep_0',
    occurredAtIso: new Date(Date.UTC(2026, 0, 1, 0, 0)).toISOString(),
  });
  assert.equal(dupRes.duplicate, true);
});

/* ─── 8. Phase 3: Mistake, Procedural & Contextual Growth Bounds ───────────── */

test('8. Enforces hard growth caps on Mistake history, Procedural versions/refs, and Contextual arrays', () => {
  // Mistake eventIds & reviewHistory bounds
  let mStore = defaultMistakeMemoryStore();
  for (let i = 0; i < MAX_MISTAKE_EVENT_IDS + 20; i += 1) {
    mStore = captureMistakeEvent(mStore, {
      eventId: `m_ev_${i}`,
      userId: 'usr_bounds',
      sourceModule: 'study_quiz',
      sourceRecordId: `q_${i}`,
      topicId: 'top_hash',
      title: 'Hashing',
      userAnswer: 'Prime table size',
      correctAnswer: 'Primary clustering',
      classification: 'learning_mistake',
      evidenceLevel: 'verified_source_event',
      occurredAt: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
    }).store;
  }
  assert.equal(mStore.records.length, 1);
  assert.equal(mStore.records[0].eventIds.length, MAX_MISTAKE_EVENT_IDS);
  assert.equal(mStore.records[0].archivedEventIdsCount, 20);
  assert.ok(mStore.processedEventIds.length <= MAX_MISTAKE_PROCESSED_EVENT_IDS);

  const mistakeId = mStore.records[0].id;
  for (let r = 0; r < MAX_MISTAKE_REVIEW_HISTORY + 15; r += 1) {
    mStore = applyMistakeReview(
      mStore,
      mistakeId,
      r % 2 === 0 ? 'recalled_correctly' : 'partially_understood',
      new Date(Date.UTC(2026, 1, 1, 0, r)).toISOString()
    );
  }
  assert.equal(mStore.records[0].reviewHistory.length, MAX_MISTAKE_REVIEW_HISTORY);
  assert.equal(mStore.records[0].archivedReviewCount, 15);

  // Procedural versionHistory & successfulExecutionRefs bounds
  const uStore = createUnifiedMemoryStore('usr_bounds');
  const proc = upsertProceduralMemory(uStore, {
    procedureId: 'proc_exam_rev',
    title: 'Exam Revision Routine',
    category: 'learning_process',
    steps: ['Review weak topics'],
    origin: 'user_defined',
    provenance: 'User study routine',
  });
  for (let v = 0; v < MAX_PROCEDURAL_VERSION_HISTORY + 10; v += 1) {
    upsertProceduralMemory(uStore, {
      procedureId: proc.procedureId,
      title: 'Exam Revision Routine',
      category: 'learning_process',
      steps: [`Step v${v}`],
      origin: 'user_defined',
      provenance: `Update ${v}`,
    });
  }
  for (let e = 0; e < MAX_SUCCESSFUL_EXECUTION_REFS + 20; e += 1) {
    recordProcedureExecutionSuccess(uStore, proc.procedureId, `exec_${e}`);
  }
  const savedProc = uStore.proceduralMemories![proc.procedureId];
  assert.equal(savedProc.versionHistory.length, MAX_PROCEDURAL_VERSION_HISTORY);
  assert.equal(savedProc.successfulExecutionRefs.length, MAX_SUCCESSFUL_EXECUTION_REFS);

  // Contextual decision.changes & crossMemoryLinks bounds
  const dec = recordDecisionContext(uStore, {
    decision: 'Focus on DBMS first',
    userRationale: 'Upcoming exam',
  });
  for (let c = 0; c < 65; c += 1) {
    updateDecisionStatus(uStore, dec.decisionId, c % 2 === 0 ? 'paused' : 'active', `Reason ${c}`);
  }
  assert.ok(uStore.decisionMemories![dec.decisionId].changes.length <= 50);

  for (let l = 0; l < 540; l += 1) {
    linkCrossMemoryRecords(uStore, {
      fromKind: 'learning',
      fromId: `src_${l}`,
      toKind: 'mistake',
      toId: `dst_${l}`,
      relationship: 'mitigates',
      provenanceNote: 'Bounded link test',
    });
  }
  assert.ok((uStore.crossMemoryLinks?.length ?? 0) <= 500);
});

/* ─── 9 & 10. Phase 4: Mistake Pipeline, Duplicate Quiz & Compact Sync ─────── */

test('9-10. Quiz mistake pipeline ignores blank/correct answers, deduplicates repeats, and syncs compact refs to Unified & Personal', async () => {
  resetEnvironment();
  const uid = 'usr_quiz_pipe';

  const input = {
    uid,
    attemptId: 'quiz_sess_001',
    quiz: {
      id: 'quiz_coa_1',
      subjectId: 'CS303',
      topicId: 'top_pipeline',
      title: 'CPU Pipelining',
      createdAt: '2026-02-10T10:00:00.000Z',
      questions: [
        {
          id: 'q1',
          prompt: 'Which hazard occurs when two instructions need the same ALU?',
          options: ['Data hazard', 'Structural hazard', 'Control hazard', 'None'],
          correctOptionIndex: 1,
          explanation: 'Structural hazards arise from hardware resource conflicts.',
        },
        {
          id: 'q2',
          prompt: 'Blank unanswered question',
          options: ['Branch prediction', 'Stalling'],
          correctOptionIndex: 0,
          explanation: 'Branch prediction reduces control hazards.',
        },
        {
          id: 'q3',
          prompt: 'Correct question',
          options: ['Forwarding', 'Flush'],
          correctOptionIndex: 0,
          explanation: 'Forwarding resolves RAW hazards.',
        },
      ],
    } as any,
    selectedAnswers: {
      0: 0, // wrong answer on q1
      // index 1 omitted (blank/unanswered)
      2: 0, // correct answer on q3
    },
  };

  const first = await captureStudyQuizMistakesToMemories(input);
  assert.equal(first.mistakeCreated, 1);
  assert.equal(first.skippedBlank, 1);
  assert.equal(first.skippedCorrect, 1);
  assert.equal(first.unifiedMemorySynced, 1);
  assert.equal(first.mistakeSaveError, undefined);
  assert.equal(first.unifiedMemorySaveError, undefined);

  // Repeat exact same quiz submission -> strictly idempotent
  const second = await captureStudyQuizMistakesToMemories(input);
  assert.equal(second.mistakeCreated, 0);
  assert.ok(second.skippedDuplicate >= 1);
  assert.equal(second.unifiedMemorySynced, 0);

  // Verify Unified Memory has compact reference (no full verbose answer/explanation) and single recall attempt
  const uHydrated = await hydrateUnifiedMemoryStoreAsync(uid);
  const mistakeEvents = uHydrated.store.episodic.filter(
    (e) => e.eventType === 'learning_mistake_recorded'
  );
  assert.equal(mistakeEvents.length, 1);
  assert.equal(mistakeEvents[0].metadata?.explanation, undefined);
  assert.equal(mistakeEvents[0].metadata?.userAnswer, undefined);

  const learningRecs = Object.values(uHydrated.store.learning);
  assert.equal(learningRecs.length, 1);
  assert.equal(learningRecs[0].recallAttempts, 1);

  // Direct idempotency check on syncMistakeToUnifiedMemory
  const mHydrated = await hydrateMistakeMemoryStoreAsync(uid);
  const afterDirect = syncMistakeToUnifiedMemory(
    mHydrated.store.records[0],
    uHydrated.store,
    uid,
    { canonicalEventId: mHydrated.store.records[0].eventIds[0] }
  );
  assert.equal(afterDirect.version, uHydrated.store.version);
  assert.equal(
    Object.values(afterDirect.learning)[0].recallAttempts,
    1,
    'Duplicate sync must not double-count recallAttempts'
  );
});

/* ─── 11 & 12. Phase 5: Spark Budget Governor Persistence & Channel Metrics ── */

test('11-12. Spark Budget Governor persists across remounts, stops optional write storms, and separates local ops from 0 Firestore ops', async () => {
  resetEnvironment();
  const uid = 'usr_gov_01';

  const uStore = createUnifiedMemoryStore(uid);
  const saveRes = await saveUnifiedMemoryStoreAsync(uid, uStore, { priorityClass: 'essential' });
  assert.equal(saveRes.ok, true);

  // Simulate component remount by loading persistent governor fresh from storage
  const reloadedGov = loadPersistentMemoryBudgetGovernor(uid);
  const dash = getMemoryResourceDashboard(reloadedGov);

  assert.equal(dash.isLocalEstimate, true);
  assert.equal(dash.actualFirebaseUsageAvailable, false);
  assert.equal(dash.localIndexedDbOps?.writes, 1);
  assert.equal(dash.firestoreOps?.reads, 0);
  assert.equal(dash.firestoreOps?.writes, 0);
  assert.equal(dash.firestoreOps?.deletes, 0);

  // Write storm protection on optional writes
  const stormGov = createMemoryBudgetGovernor({ maxEventsPerModuleWindow: 2 });
  let blocked = false;
  for (let i = 0; i < 5; i += 1) {
    uStore.version = i + 2;
    const r = await saveUnifiedMemoryStoreAsync(uid, uStore, {
      governor: stormGov,
      priorityClass: 'optional',
      moduleId: 'noisy_analytics',
    });
    if (!r.ok && /Write storm/i.test(r.error)) {
      blocked = true;
      break;
    }
  }
  assert.equal(blocked, true, 'Optional write storm must be blocked by Spark Budget Governor');
});

/* ─── 13 & 14. Phase 6: Master Backup Completeness, Verification & Restore ─── */

test('13-14. Master Backup flags incomplete backups, detects corruption, preserves newer local records, and reports partial restore failures', async () => {
  resetEnvironment();
  const uid = 'usr_backup_01';

  const personal = addPersonalMemory(
    defaultPersonalMemoryStore(),
    uid,
    {
      title: 'Exam Strategy',
      content: 'Solve past papers first',
      category: 'Study',
      tags: ['exam'],
      importance: 'high',
    },
    '2026-01-01'
  ).store;
  personal.memories[0].createdAt = '2026-01-01T10:00:00.000Z';
  personal.memories[0].updatedAt = '2026-01-01T10:00:00.000Z';
  const mistake = captureMistakeEvent(defaultMistakeMemoryStore(), {
    eventId: 'bk_m_1',
    userId: uid,
    sourceModule: 'study_quiz',
    sourceRecordId: 'q_bk_1',
    topicId: 'top_dp',
    title: 'Dynamic Programming',
    userAnswer: '1',
    correctAnswer: '0',
    classification: 'learning_mistake',
    evidenceLevel: 'verified_source_event',
    occurredAt: '2026-01-02T10:00:00.000Z',
  }).store;
  let unified = createUnifiedMemoryStore(uid);
  unified = observeSemanticPreference(unified, uid, {
    key: 'review_style',
    label: 'Review Style',
    value: 'Active Recall',
    confirmedByUser: true,
  }).store;

  // Incomplete backup (missing mistake store) must NEVER report isCompleteBackup: true
  const partialBackup = exportMasterMemoryBackup(
    { personalMemory: personal, unifiedMemory: unified },
    uid
  );
  assert.equal(partialBackup.manifest.isCompleteBackup, false);
  assert.deepEqual(partialBackup.manifest.missingStores, ['mistake']);
  assert.ok(partialBackup.manifest.completenessWarning);

  // Complete backup passes verification
  const completeBackup = exportMasterMemoryBackup(
    { personalMemory: personal, mistakeMemory: mistake, unifiedMemory: unified },
    uid
  );
  assert.equal(completeBackup.manifest.isCompleteBackup, true);
  assert.deepEqual(completeBackup.manifest.missingStores, []);
  const verifyOk = verifyMasterMemoryBackup(completeBackup, uid);
  assert.equal(verifyOk.valid, true);
  assert.equal(verifyOk.isCompleteBackup, true);

  // Tampering fails verification
  const tampered = structuredClone(completeBackup);
  tampered.personalMemory!.memories[0].content = 'Tampered content';
  const verifyBad = verifyMasterMemoryBackup(tampered, uid);
  assert.equal(verifyBad.valid, false);
  assert.ok(verifyBad.corruptedStores.includes('personal'));

  // Newer local record must NOT be overwritten + partial persistence failure reported honestly
  const newerPersonal = structuredClone(personal);
  newerPersonal.memories[0].content = 'Newer local strategy';
  newerPersonal.memories[0].updatedAt = '2026-03-01T10:00:00.000Z';

  const restoreRes = await applyMasterMemoryRestore(
    {
      personalMemory: newerPersonal,
      mistakeMemory: defaultMistakeMemoryStore(),
      unifiedMemory: createUnifiedMemoryStore(uid),
    },
    uid,
    completeBackup,
    {
      confirmed: true,
      persistStore: async (kind) =>
        kind === 'mistake'
          ? { ok: false, error: 'Simulated mistake IDB write failure during restore' }
          : { ok: true },
    }
  );

  assert.equal(restoreRes.partialFailure, true);
  assert.equal(restoreRes.storeOutcomes.personal.status, 'restored');
  assert.equal(restoreRes.storeOutcomes.personal.skippedNewerLocalConflictCount, 1);
  assert.equal(restoreRes.personalMemory?.memories[0].content, 'Newer local strategy');
  assert.equal(restoreRes.storeOutcomes.mistake.status, 'failed');
  assert.equal(restoreRes.storeOutcomes.unified.status, 'restored');
});

/* ─── 15. Phase 7: Reflection & Date/ISO-Week/Timezone Correctness ─────────── */

test('15. Consolidates weekly (ISO week) and monthly summaries accurately across year & timezone boundaries and skips unchanged reruns', () => {
  const uid = 'usr_dates';
  let store = createUnifiedMemoryStore(uid);

  // Event 1: 2025-12-31T23:30:00Z -> UTC: 2025-12 (2026-W01); Asia/Kolkata (+5:30): 2026-01-01 05:00 -> 2026-01 (2026-W01)
  store = recordEpisodicEvent(store, uid, {
    eventId: 'ep_ny_1',
    sourceOs: 'study',
    sourceRecordId: 'rec_ny_eve',
    sourceVersion: 1,
    eventType: 'study_session_completed',
    idempotencyKey: 'ny_1',
    occurredAtIso: '2025-12-31T23:30:00.000Z',
  }).store;
  // Event 2: 2026-01-31T19:30:00Z -> UTC: 2026-01; Asia/Kolkata (+5:30): 2026-02-01 01:00 -> 2026-02
  store = recordEpisodicEvent(store, uid, {
    eventId: 'ep_jan_end_1',
    sourceOs: 'study',
    sourceRecordId: 'rec_jan_end',
    sourceVersion: 1,
    eventType: 'study_session_completed',
    idempotencyKey: 'jan_end_1',
    occurredAtIso: '2026-01-31T19:30:00.000Z',
  }).store;

  // In Asia/Kolkata, 2026-01 should contain ONLY rec_ny_eve (not rec_jan_end, which is Feb 1 IST)
  const janIst = consolidatePeriodSummaryCheckpoint(
    store,
    'monthly',
    '2026-01',
    '2026-02-02T00:00:00.000Z',
    { timeZone: 'Asia/Kolkata' }
  );
  assert.equal(janIst.createdOrUpdated, true);
  assert.equal(janIst.matchedEventCount, 1);
  assert.equal(store.longTerm[janIst.summaryId]?.sourceEventIds.length, 1);

  // Re-running with no new events must skip unchanged write
  const janIstRepeat = consolidatePeriodSummaryCheckpoint(
    store,
    'monthly',
    '2026-01',
    '2026-02-02T01:00:00.000Z',
    { timeZone: 'Asia/Kolkata' }
  );
  assert.equal(janIstRepeat.createdOrUpdated, false);

  // In UTC, 2026-01 should contain ONLY rec_jan_end (rec_ny_eve was 2025-12 in UTC)
  const janUtcStore = structuredClone(store);
  janUtcStore.longTerm = {};
  const janUtc = consolidatePeriodSummaryCheckpoint(
    janUtcStore,
    'monthly',
    '2026-01',
    '2026-02-02T00:00:00.000Z',
    { timeZone: 'UTC' }
  );
  assert.equal(janUtc.createdOrUpdated, true);
  assert.equal(janUtc.matchedEventCount, 1);

  // ISO week 2026-W01 includes 2025-12-31T23:30:00Z (Wednesday of ISO week 2026-W01)
  const isoWeek = consolidatePeriodSummaryCheckpoint(
    store,
    'weekly',
    '2026-W01',
    '2026-01-05T00:00:00.000Z',
    { timeZone: 'UTC' }
  );
  assert.equal(isoWeek.createdOrUpdated, true);
  assert.equal(isoWeek.matchedEventCount, 1);
});

/* ─── 16. Phase 8-9: Deletion/Correction Propagation & Health Snapshot ─────── */

test('16. Propagates corrections/deletions cleanly and reports multi-store health snapshot without touching Study OS tasks', async () => {
  resetEnvironment();
  const uid = 'usr_prop_01';
  let store = createUnifiedMemoryStore(uid);
  store = observeSemanticPreference(store, uid, {
    key: 'study_slot',
    label: 'Preferred Slot',
    value: 'Night',
    confirmedByUser: true,
  }).store;
  const pref = Object.values(store.semantic)[0];

  const corr = correctMemoryWithPropagation(store, uid, {
    memoryId: pref.id,
    correctedValue: 'Early Morning',
    reason: 'User updated schedule',
  });
  assert.equal(corr.ok, true);
  assert.equal(corr.store.semantic[pref.id].value, 'Early Morning');

  const del = deleteMemoryWithPropagation(corr.store, uid, 'semantic', pref.id);
  assert.equal(del.store.semantic[pref.id], undefined);
  assert.ok(del.store.deletedTombstones?.[pref.id]);

  await saveUnifiedMemoryStoreAsync(uid, del.store);
  const health = await collectMemorySystemHealthSnapshot(uid, del.store);
  assert.equal(health.stores.length, 3);
  assert.deepEqual(health.backupCoverageStores, ['personal', 'mistake', 'unified']);
});
