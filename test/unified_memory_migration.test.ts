import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  addPersonalMemory,
  defaultPersonalMemoryStore,
  hydratePersonalMemoryStore,
  savePersonalMemoryStore,
} from '../src/features/personal-memory/engine/personalMemoryEngine.ts';
import {
  commitUnifiedMigrationToStore,
  importCloudStudyMistakesWithConsent,
  migrateAllLegacyRecords,
  saveMigrationCheckpoint,
  verifyMigrationSafety,
} from '../src/features/personal-memory/engine/migrationEngine.ts';
import {
  buildUnifiedDisplayRecords,
  filterAndSearchUnifiedRecords,
} from '../src/features/personal-memory/components/UnifiedMemoryLibraryView.tsx';
import {
  captureMistakeEvent,
  defaultMistakeMemoryStore,
  loadMistakeMemoryStore,
  saveMistakeMemoryStore,
} from '../src/lib/mistakeMemory/mistakeMemoryEngine.ts';
import type {
  LegacyDecisionJournalEntry,
  LegacyNightlyJournalEntry,
  LegacyTimeCapsuleLetter,
} from '../src/features/personal-memory/types/personalMemory.ts';
import type { StudyMistake } from '../src/types/study.ts';

const memLs = new Map<string, string>();
if (typeof globalThis.window === 'undefined') {
  Object.defineProperty(globalThis, 'window', {
    value: {
      localStorage: {
        getItem: (k: string) => memLs.get(k) ?? null,
        setItem: (k: string, v: string) => void memLs.set(k, v),
        removeItem: (k: string) => void memLs.delete(k),
        clear: () => memLs.clear(),
      },
      dispatchEvent: () => true,
    },
    configurable: true,
  });
}

test('1-2. Existing Personal Memory hydration & Mistake Memory recovery', async () => {
  memLs.clear();
  const uid = 'mig_u1';

  // Seed Personal Memory OS
  let pmStore = defaultPersonalMemoryStore();
  pmStore = addPersonalMemory(
    pmStore,
    uid,
    { title: 'Existing PM', content: 'Always double-check base cases', category: 'Important Decisions' },
    '2026-12-25'
  ).store;
  savePersonalMemoryStore(uid, pmStore);

  // Seed Mistake Memory
  let mmStore = defaultMistakeMemoryStore();
  mmStore = captureMistakeEvent(
    mmStore,
    {
      eventId: 'ev_mm_1',
      userId: uid,
      sourceModule: 'study_quiz',
      sourceRecordId: 'q_101',
      classification: 'learning_mistake',
      evidenceLevel: 'verified_source_event',
      topicId: 'graphs',
      title: 'BFS vs DFS shortest path',
      userAnswer: 'DFS',
      correctAnswer: 'BFS',
      explanation: 'BFS finds shortest path in unweighted graphs.',
      occurredAt: '2026-12-20T10:00:00.000Z',
    },
    '2026-12-25'
  ).store;
  saveMistakeMemoryStore(uid, mmStore);

  const hydrated = await hydratePersonalMemoryStore(uid);
  assert.equal(hydrated.memories.length, 1);

  const report = await migrateAllLegacyRecords(uid, hydrated.unifiedMemories || []);
  assert.equal(report.imported, 2);
  assert.equal(report.sourceBreakdown.personal_memory_os.newToImport, 1);
  assert.equal(report.sourceBreakdown.mistake_memory.newToImport, 1);

  const committed = commitUnifiedMigrationToStore(hydrated, uid, report);
  assert.equal(committed.committedCount, 2);
  assert.equal(committed.store.unifiedMemories?.length, 2);
});

test('3. Legacy Study Mistake cloud import requires explicit user confirmation', async () => {
  memLs.clear();
  const uid = 'mig_u2';
  const store = defaultPersonalMemoryStore();
  let fetchCalled = 0;

  const studyMistakes: StudyMistake[] = [
    {
      id: 'sm_1',
      userId: uid,
      date: '2026-11-10',
      subjectCode: 'CS301',
      subjectName: 'Algorithms',
      topic: 'Dynamic Programming',
      source: 'Mock Test 2',
      severity: 'High',
      trap: 'Forgot memoization base case',
      rootCause: 'Skipped n=0 boundary check',
      goldenRule: 'Always test n=0 and n=1 first',
      resolved: false,
      createdAt: '2026-11-10T09:00:00.000Z',
      updatedAt: '2026-11-10T09:00:00.000Z',
    },
  ];

  // Refuses without explicit user consent
  const denied = await importCloudStudyMistakesWithConsent({
    store,
    uid,
    userConfirmedCloudRead: false,
    fetchStudyMistakes: async () => {
      fetchCalled += 1;
      return studyMistakes;
    },
  });
  assert.equal(denied.ok, false);
  assert.equal(fetchCalled, 0);

  // Executes once with explicit user consent
  const approved = await importCloudStudyMistakesWithConsent({
    store,
    uid,
    userConfirmedCloudRead: true,
    fetchStudyMistakes: async () => {
      fetchCalled += 1;
      return studyMistakes;
    },
  });
  assert.equal(approved.ok, true);
  assert.equal(fetchCalled, 1);
  assert.equal(approved.importedCount, 1);
  assert.equal(approved.store.unifiedMemories?.[0].originalCreatedAt, '2026-11-10T09:00:00.000Z');
  assert.equal(approved.store.unifiedMemories?.[0].sourceModule, 'study_mistakes_firestore');
});

test('4-6. Journal & Time Capsule migration preserves original dates, content, and skips sealed letters', async () => {
  memLs.clear();
  const uid = 'mig_u3';

  const decisions: LegacyDecisionJournalEntry[] = [
    {
      id: 'dec_10',
      userId: uid,
      title: 'Focus on Systems Design',
      category: 'career',
      rationale: 'High leverage for senior interviews',
      expectedOutcome: 'Pass 2 mock rounds',
      confidenceScore: 9,
      expectedReviewDate: '2027-01-15',
      reviewIntervalDays: 30,
      status: 'pending_review',
      createdAt: '2026-10-05T08:30:00.000Z',
    },
  ];
  const nightly: LegacyNightlyJournalEntry[] = [
    {
      date: '2026-12-01',
      win: 'Solved 4 graph problems',
      blocker: 'Context switching in afternoon',
      tomorrowTopGoal: 'Finish DP revision',
      energy: 4,
      shutdownCompleted: true,
    },
  ];
  const capsules: LegacyTimeCapsuleLetter[] = [
    {
      id: 'cap_unlocked',
      userId: uid,
      title: 'Lesson from Fall Semester',
      content: 'Consistency beats intensity every week.',
      unlockDate: '2026-12-01',
      isUnlocked: true,
      isSealed: false,
      sealedAt: '2026-06-01T00:00:00.000Z',
      createdAt: '2026-06-01T00:00:00.000Z',
    },
    {
      id: 'cap_sealed',
      userId: uid,
      title: 'Sealed 2028 letter',
      content: 'Do not read early',
      unlockDate: '2028-01-01',
      isUnlocked: false,
      isSealed: true,
      sealedAt: '2026-12-01T00:00:00.000Z',
      createdAt: '2026-12-01T00:00:00.000Z',
    },
  ];

  window.localStorage.setItem(`focusflow_${uid}_decision_journal_v1`, JSON.stringify(decisions));
  window.localStorage.setItem(`ff_nightly_journal_v1_${uid}`, JSON.stringify(nightly));
  window.localStorage.setItem(`focusflow_${uid}_time_capsules_v1`, JSON.stringify(capsules));

  const report = await migrateAllLegacyRecords(uid, []);
  assert.equal(report.imported, 3);
  assert.equal(report.skipped, 1); // Sealed letter skipped

  const decItem = report.migratedItems.find((i) => i.sourceModule === 'decision_journal');
  assert.equal(decItem?.originalCreatedAt, '2026-10-05T08:30:00.000Z');
  assert.ok(decItem?.originalContent.includes('High leverage for senior interviews'));

  const njItem = report.migratedItems.find((i) => i.sourceModule === 'nightly_journal');
  assert.equal(njItem?.originalCreatedAt, '2026-12-01');
  assert.ok(njItem?.originalContent.includes('Solved 4 graph problems'));

  const capItem = report.migratedItems.find((i) => i.sourceModule === 'time_capsule');
  assert.equal(capItem?.originalCreatedAt, '2026-06-01T00:00:00.000Z');
  assert.equal(capItem?.originalContent, 'Consistency beats intensity every week.');
});

test('7-9. UID isolation, duplicate detection, and repeated idempotent migration', async () => {
  memLs.clear();
  const uidA = 'user_alpha';
  const uidB = 'user_beta';

  window.localStorage.setItem(
    `focusflow_${uidA}_decision_journal_v1`,
    JSON.stringify([
      {
        id: 'dec_shared_1',
        userId: uidA,
        title: 'Alpha Decision',
        category: 'academic',
        rationale: 'Alpha only',
        expectedOutcome: 'Pass',
        confidenceScore: 8,
        expectedReviewDate: '2027-01-01',
        reviewIntervalDays: 30,
        status: 'pending_review',
        createdAt: '2026-12-10T00:00:00.000Z',
      },
      {
        id: 'dec_leak_beta',
        userId: uidB,
        title: 'Beta Private Decision',
        category: 'career',
        rationale: 'Should never mix into Alpha',
        expectedOutcome: 'Offer',
        confidenceScore: 9,
        expectedReviewDate: '2027-01-01',
        reviewIntervalDays: 30,
        status: 'pending_review',
        createdAt: '2026-12-11T00:00:00.000Z',
      },
    ])
  );

  // First run for Alpha: only Alpha's record is imported
  let storeA = defaultPersonalMemoryStore();
  const run1 = await migrateAllLegacyRecords(uidA, storeA.unifiedMemories || []);
  assert.equal(run1.imported, 1);
  assert.equal(run1.migratedItems[0].ownerUid, uidA);
  storeA = commitUnifiedMigrationToStore(storeA, uidA, run1).store;

  // Second run for Alpha: 0 new imports, 1 duplicate skipped (idempotent)
  const run2 = await migrateAllLegacyRecords(uidA, storeA.unifiedMemories || []);
  assert.equal(run2.imported, 0);
  assert.equal(run2.duplicatesSkipped, 1);
  assert.equal(storeA.unifiedMemories?.length, 1);
});

test('10-11. Interrupted migration resume & partial source failure isolation', async () => {
  memLs.clear();
  const uid = 'mig_u4';

  let store = defaultPersonalMemoryStore();
  // Simulate an interrupted migration checkpoint with 1 pending item
  store = saveMigrationCheckpoint(
    store,
    uid,
    {
      ownerUid: uid,
      startedAt: '2026-12-25T10:00:00.000Z',
      completedSources: ['decision_journal'],
      pendingItems: [
        {
          id: 'uni_mig_u4_decision_journal_dec_ckpt',
          ownerUid: uid,
          originalTitle: 'Checkpointed Decision',
          originalContent: 'Recovered after interruption',
          category: 'Decision',
          originalCreatedAt: '2026-12-12T00:00:00.000Z',
          sourceModule: 'decision_journal',
          sourceRecordId: 'dec_ckpt',
          tags: ['decision'],
          importance: 'normal',
          migrationStatus: 'pending',
          originalMetadata: {},
          createdAt: '2026-12-25T10:00:00.000Z',
          updatedAt: '2026-12-25T10:00:00.000Z',
          schemaVersion: 1,
        },
      ],
    },
    false
  );

  // Partial failure: decision_journal loader throws, nightly_journal succeeds
  const report = await migrateAllLegacyRecords(uid, store.unifiedMemories || [], undefined, {
    customSourceLoaders: {
      decision_journal: () => {
        throw new Error('Corrupted decision_journal payload');
      },
      nightly_journal: () => [
        {
          date: '2026-12-24',
          win: 'Survived partial failure',
          blocker: 'None',
          tomorrowTopGoal: 'Verify resume',
          energy: 5,
          shutdownCompleted: true,
        },
      ],
    },
  });

  assert.equal(report.errors.length, 1);
  assert.equal(report.imported, 1);

  const committed = commitUnifiedMigrationToStore(store, uid, report, { persist: false });
  // Both checkpointed item and nightly_journal item are safely committed; checkpoint retained with lastError because 1 source failed
  assert.equal(committed.committedCount, 2);
  assert.equal(committed.store.migrationCheckpoint?.pendingItems.length, 0);
  assert.ok(committed.store.migrationCheckpoint?.lastError?.includes('Corrupted decision_journal payload'));
  assert.equal(committed.store.migrationLog?.[0].resumedFromCheckpoint, true);
});

test('12-13. Firebase Spark isolation: zero Firestore imports, reads, writes, or listeners', () => {
  const root = path.join(process.cwd(), 'src/features/personal-memory');
  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      return entry.isDirectory() ? walk(full) : [full];
    });

  const files = walk(root);
  assert.ok(files.length >= 10);
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    assert.equal(
      /from\s+['"][^'"]*firestore|getFirestore|collection\(|onSnapshot\(/i.test(src),
      false,
      `Forbidden Firestore reference found in ${f}`
    );
  }
});

test('14-15. Backward compatibility with existing pages & unified search/filtering', async () => {
  memLs.clear();
  const uid = 'mig_u5';

  let pmStore = defaultPersonalMemoryStore();
  pmStore = addPersonalMemory(
    pmStore,
    uid,
    { title: 'Native Memory', content: 'Keep native Personal Memory OS working', category: 'Personal Rules' },
    '2026-12-25'
  ).store;

  const mmStore = defaultMistakeMemoryStore();
  const safety = verifyMigrationSafety(pmStore, mmStore);
  assert.equal(safety.safe, true);
  assert.equal(safety.issues.length, 0);

  window.localStorage.setItem(
    `ff_nightly_journal_v1_${uid}`,
    JSON.stringify([
      {
        date: '2026-12-22',
        win: 'Graph traversal mastery',
        blocker: 'Sleep',
        tomorrowTopGoal: 'Rest',
        energy: 4,
        shutdownCompleted: true,
      },
    ])
  );

  const report = await migrateAllLegacyRecords(uid, []);
  pmStore = commitUnifiedMigrationToStore(pmStore, uid, report, { persist: false }).store;

  const allDisplay = buildUnifiedDisplayRecords(pmStore);
  assert.equal(allDisplay.length, 2);

  const journalsOnly = filterAndSearchUnifiedRecords(allDisplay, 'journals', '');
  assert.equal(journalsOnly.length, 1);
  assert.equal(journalsOnly[0].sourceLabel, 'nightly journal');

  const searchHits = filterAndSearchUnifiedRecords(allDisplay, 'all', 'Graph traversal');
  assert.equal(searchHits.length, 1);
  assert.equal(searchHits[0].isImported, true);
});

import {
  executeChunkedMigrationWithCheckpoint,
  importCloudDecisionJournalWithConsent,
  importCloudTimeCapsuleWithConsent,
} from '../src/features/personal-memory/engine/migrationEngine.ts';
import type { DiaryEntry } from '../src/types/diary.ts';
import type { DecisionEntry, TimeCapsuleLetter } from '../src/types/features15.ts';

test('16-18. Lesson Memory, Memory Inbox (deduped against classified PM), and Personal Diary (no base64/location leak)', async () => {
  memLs.clear();
  const uid = 'mig_u6';

  let store = defaultPersonalMemoryStore();
  store = addPersonalMemory(
    store,
    uid,
    { title: 'Classified Note', content: 'Already promoted to Personal Memory', category: 'Lessons Learned' },
    '2026-12-25'
  ).store;
  store = {
    ...store,
    lessons: [
      {
        id: 'les_1',
        ownerUid: uid,
        linkedMistakeId: 'mm_1',
        topicId: 'dp',
        title: 'Memoize overlapping subproblems',
        whatHappened: 'Exponential recursion timed out',
        whatIWasTryingToDo: 'Solve knapsack',
        whatIShouldRemember: 'Cache (idx, cap) pairs',
        nextAction: 'Write bottom-up table',
        tags: ['algorithms'],
        important: true,
        archived: false,
        createdAt: '2026-11-15T10:00:00Z',
        updatedAt: '2026-11-15T10:00:00Z',
      },
    ],
    inbox: [
      {
        id: 'inb_classified_dup',
        ownerUid: uid,
        title: 'Classified Note',
        content: 'Already promoted to Personal Memory',
        fingerprint: 'classified note|already promoted to personal memory',
        archived: true,
        createdAt: '2026-12-01T10:00:00Z',
      },
      {
        id: 'inb_unclassified',
        ownerUid: uid,
        title: 'Unclassified Idea',
        content: 'Review system design caching patterns',
        fingerprint: 'unclassified idea|review system design caching patterns',
        tag: 'architecture',
        sourceRef: 'manual',
        archived: false,
        createdAt: '2026-12-05T10:00:00Z',
      },
    ],
  };
  savePersonalMemoryStore(uid, store);

  // Seed Personal Diary entry with attachment & locationLabel + an unsaved draft
  const diaryEntries: DiaryEntry[] = [
    {
      id: 'diary_1',
      userId: uid,
      title: 'Winter Library Session',
      content: 'Studied distributed consensus for 3 hours.',
      entryDate: '2026-12-18',
      timezone: 'Asia/Kolkata',
      tags: ['study', 'focus'],
      category: 'College Life',
      templateId: null,
      attachments: [
        {
          attachmentId: 'att_1',
          entryId: 'diary_1',
          fileName: 'whiteboard.png',
          mimeType: 'image/png',
          sizeBytes: 2048,
          dataUrl: 'data:image/png;base64,SUPER_LARGE_BASE64_DATA_SHOULD_NOT_DUPLICATE',
          uploadedAt: '2026-12-18T18:00:00Z',
          caption: 'Raft diagram',
        },
      ],
      isPinned: false,
      isArchived: false,
      moodLabel: 'Focused',
      energyLabel: 'High',
      locationLabel: 'Private Home Address 123',
      createdAt: '2026-12-18T18:00:00Z',
      updatedAt: '2026-12-18T18:30:00Z',
      deletedAt: null,
      schemaVersion: 1,
    },
  ];
  window.localStorage.setItem(
    `ff_personal_diary_v1_${uid}`,
    JSON.stringify({ entries: diaryEntries, customCategories: [], savedPrompts: [], schemaVersion: 1 })
  );
  window.localStorage.setItem(
    `ff_personal_diary_draft_v1_${uid}`,
    JSON.stringify({ editingId: null, title: 'Unsaved Draft', content: 'Should never migrate' })
  );

  const report = await migrateAllLegacyRecords(uid, store.unifiedMemories || [], undefined, {
    existingPersonalMemories: store.memories,
  });

  // 1 PM + 1 Lesson + 1 Inbox (classified dup skipped!) + 1 Diary (draft ignored!) = 4 imported
  assert.equal(report.imported, 4);
  assert.equal(report.duplicatesSkipped, 1);

  const diaryItem = report.migratedItems.find((i) => i.sourceModule === 'personal_diary');
  assert.ok(diaryItem);
  assert.equal(diaryItem?.originalCreatedAt, '2026-12-18T18:00:00Z');
  assert.equal(diaryItem?.originalMetadata.attachmentRefs?.[0]?.attachmentId, 'att_1');
  const serializedDiary = JSON.stringify(diaryItem);
  assert.equal(serializedDiary.includes('SUPER_LARGE_BASE64_DATA'), false);
  assert.equal(serializedDiary.includes('Private Home Address 123'), false);

  const committed = executeChunkedMigrationWithCheckpoint({
    store,
    uid,
    report,
    batchSize: 2,
    persist: false,
  });
  assert.equal(committed.completed, true);
  assert.equal(committed.committedCount, 4);

  const display = buildUnifiedDisplayRecords(committed.store);
  assert.equal(filterAndSearchUnifiedRecords(display, 'lessons', '').length, 2); // 1 PM lesson + 1 LessonMemory
  assert.equal(filterAndSearchUnifiedRecords(display, 'inbox', '').length, 1);
  assert.equal(filterAndSearchUnifiedRecords(display, 'diary', '').length, 1);
});

test('19-20. Cloud Decision Journal & Time Capsule require explicit consent and protect sealed letters', async () => {
  memLs.clear();
  const uid = 'mig_u7';
  let store = defaultPersonalMemoryStore();
  let djCalls = 0;
  let tcCalls = 0;

  const cloudDecisions: DecisionEntry[] = [
    {
      id: 'dec_cloud_1',
      userId: uid,
      title: 'Cloud Architecture Decision',
      category: 'career',
      rationale: 'Keep Spark reads near zero',
      expectedOutcome: 'Zero billing surprises',
      confidenceScore: 9,
      expectedReviewDate: '2027-02-01',
      reviewIntervalDays: 30,
      status: 'pending_review',
      createdAt: '2026-12-01T00:00:00Z',
    },
  ];
  const cloudCapsules: TimeCapsuleLetter[] = [
    {
      id: 'cap_cloud_unlocked',
      userId: uid,
      title: 'Unlocked Reflection',
      content: 'We shipped cleanly.',
      unlockDate: '2026-12-01',
      isUnlocked: true,
      isSealed: false,
      sealedAt: '2026-06-01T00:00:00Z',
      createdAt: '2026-06-01T00:00:00Z',
    },
    {
      id: 'cap_cloud_sealed',
      userId: uid,
      title: 'Future 2030 Letter',
      content: 'TOP SECRET SEALED CONTENT',
      unlockDate: '2030-01-01',
      isUnlocked: false,
      isSealed: true,
      sealedAt: '2026-12-01T00:00:00Z',
      createdAt: '2026-12-01T00:00:00Z',
    },
  ];

  // Denied without explicit consent
  const djDenied = await importCloudDecisionJournalWithConsent({
    store,
    uid,
    userConfirmedCloudRead: false,
    fetchDecisionEntries: async () => {
      djCalls += 1;
      return cloudDecisions;
    },
  });
  assert.equal(djDenied.ok, false);
  assert.equal(djCalls, 0);

  const tcDenied = await importCloudTimeCapsuleWithConsent({
    store,
    uid,
    userConfirmedCloudRead: false,
    fetchTimeCapsules: async () => {
      tcCalls += 1;
      return cloudCapsules;
    },
  });
  assert.equal(tcDenied.ok, false);
  assert.equal(tcCalls, 0);

  // Approved
  const djOk = await importCloudDecisionJournalWithConsent({
    store,
    uid,
    userConfirmedCloudRead: true,
    fetchDecisionEntries: async () => {
      djCalls += 1;
      return cloudDecisions;
    },
    persist: false,
  });
  assert.equal(djOk.ok, true);
  assert.equal(djOk.importedCount, 1);
  store = djOk.store;

  const tcOk = await importCloudTimeCapsuleWithConsent({
    store,
    uid,
    userConfirmedCloudRead: true,
    fetchTimeCapsules: async () => {
      tcCalls += 1;
      return cloudCapsules;
    },
    persist: false,
  });
  assert.equal(tcOk.ok, true);
  assert.equal(tcOk.importedCount, 1);
  assert.equal(tcOk.skippedSealed, 1);
  assert.equal(JSON.stringify(tcOk.store).includes('TOP SECRET SEALED CONTENT'), false);
});

test('21. Real chunked batch interruption persists checkpoint and resumes without duplicates', async () => {
  memLs.clear();
  const uid = 'mig_u8';
  const decisions = Array.from({ length: 5 }, (_, idx) => ({
    id: `dec_batch_${idx}`,
    userId: uid,
    title: `Decision ${idx}`,
    category: 'academic' as const,
    rationale: `Rationale ${idx}`,
    expectedOutcome: `Outcome ${idx}`,
    confidenceScore: 8,
    expectedReviewDate: '2027-01-01',
    reviewIntervalDays: 30,
    status: 'pending_review' as const,
    createdAt: `2026-12-0${idx + 1}T00:00:00Z`,
  }));
  window.localStorage.setItem(`focusflow_${uid}_decision_journal_v1`, JSON.stringify(decisions));

  const store = defaultPersonalMemoryStore();
  const report = await migrateAllLegacyRecords(uid, []);
  assert.equal(report.imported, 5);

  // Fail at batch index 1 (batchSize = 2 -> batch 0 commits 2, batch 1 fails leaving 3 pending)
  const interrupted = executeChunkedMigrationWithCheckpoint({
    store,
    uid,
    report,
    batchSize: 2,
    persist: false,
    simulateBatchFailureAt: 1,
  });
  assert.equal(interrupted.completed, false);
  assert.equal(interrupted.committedCount, 2);
  assert.equal(interrupted.remainingPendingCount, 3);
  assert.equal(interrupted.store.migrationCheckpoint?.pendingItems.length, 3);

  // Resume from checkpoint
  const resumed = executeChunkedMigrationWithCheckpoint({
    store: interrupted.store,
    uid,
    report: { ...report, migratedItems: [] },
    batchSize: 2,
    persist: false,
  });
  assert.equal(resumed.completed, true);
  assert.equal(resumed.committedCount, 3);
  assert.equal(resumed.remainingPendingCount, 0);
  assert.equal(resumed.store.unifiedMemories?.length, 5);
  assert.equal(resumed.store.migrationCheckpoint, null);
  assert.equal(resumed.store.migrationLog?.[0]?.resumedFromCheckpoint, true);
});
