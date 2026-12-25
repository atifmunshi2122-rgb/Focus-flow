import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { computeGamificationFromRealData } from '../src/features/gamification/firestoreGamification.ts';
import { applyHistoricalAcademicImport } from '../src/features/gamification/hunterAcademicImport.ts';
import {
  HUNTER_ACADEMIC_REWARDS,
  loadHunterState,
  recordVerifiedHunterProgressionEvent,
} from '../src/features/gamification/hunterSystemEngine.ts';
import {
  emitVerifiedProgressionEvent,
  getPendingProgressionRetries,
  retryPendingProgressionEvents,
} from '../src/features/gamification/progressionDispatcher.ts';
import {
  createDefaultGameModeSettings,
  saveGameModeSettings,
} from '../src/features/gamification/gameMode/gameModeStore.ts';
import { awardAuthoritativeXP } from '../server/gamificationService.ts';
import type { DatabaseSchema } from '../server/db.ts';
import type { StudyGoal } from '../src/types/study.ts';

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

test('1. Critical: Completed Study Goals award deterministic Study RPG XP (deleted & incomplete excluded)', () => {
  const studyGoals = [
    {
      id: 'g_done',
      userId: 'u1',
      title: 'Finish DBMS Unit 1',
      targetValue: 5,
      currentValue: 5,
      status: 'completed',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-25T10:00:00Z',
    },
    {
      id: 'g_incomplete',
      userId: 'u1',
      title: 'Finish OS Unit 2',
      targetValue: 10,
      currentValue: 3,
      status: 'active',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-25T10:00:00Z',
    },
    {
      id: 'g_deleted',
      userId: 'u1',
      title: 'Old goal',
      targetValue: 1,
      currentValue: 1,
      status: 'completed',
      deletedAt: '2026-12-10T00:00:00Z',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-05T00:00:00Z',
    },
  ] as unknown as StudyGoal[];

  const computed = computeGamificationFromRealData({
    userId: 'u1',
    tasks: [],
    focusSessions: [],
    subjects: [],
    habits: [],
    studyGoals,
  });

  const goalTxs = computed.transactions.filter((t) => t.id.startsWith('xp_study_goal_'));
  assert.equal(goalTxs.length, 1);
  assert.equal(goalTxs[0].id, 'xp_study_goal_g_done');
  assert.equal(goalTxs[0].amount, 25);
});

test('2. Critical: Lifetime completedTopicIds prevents duplicate Hunter AXP after Historical Import + reopen + live complete', () => {
  lsMap.clear();
  const uid = 'uid_lifetime_dup';
  saveGameModeSettings(uid, {
    ...createDefaultGameModeSettings(),
    academicTrackingEnabled: true,
  });

  // Historical import awards 1 topic (+25 AXP)
  const imp = applyHistoricalAcademicImport(
    uid,
    [
      {
        id: 't_reopen_dup',
        subjectCode: 'CS101',
        topic: 'Sorting',
        subtopic: 'QuickSort',
        theory: true,
        practice: true,
        createdAt: '2026-10-01T00:00:00Z',
        updatedAt: '2026-10-02T00:00:00Z',
      },
    ],
    { timezone: 'UTC' }
  );
  assert.equal(imp.importedCount, 1);
  assert.equal(loadHunterState(uid, '2026-12-25').academic?.academicXp, HUNTER_ACADEMIC_REWARDS.topicCompleted);
  assert.ok(loadHunterState(uid, '2026-12-25').academic?.completedTopicIds?.includes('t_reopen_dup'));

  // Live completion of the same topic (even with a completely different eventId) MUST be blocked
  const liveDup = recordVerifiedHunterProgressionEvent({
    eventId: 'study_topic_completed_uid_lifetime_dup_t_reopen_dup',
    ownerUid: uid,
    eventType: 'STUDY_TOPIC_COMPLETED',
    sourceModule: 'study_os',
    sourceRecordId: 't_reopen_dup',
    occurredAt: '2026-12-25T12:00:00.000Z',
    evidence: { title: 'QuickSort', subjectCode: 'CS101', verified: true },
    schemaVersion: 1,
  });
  assert.equal(liveDup.ok, true);
  assert.equal(liveDup.awarded, false);
  assert.equal(liveDup.duplicate, true);
  assert.equal(liveDup.reason, 'already_completed_topic_lifetime');
  assert.equal(loadHunterState(uid, '2026-12-25').academic?.academicXp, HUNTER_ACADEMIC_REWARDS.topicCompleted);
  assert.equal(loadHunterState(uid, '2026-12-25').academic?.completedTopicsCount, 1);
});

test('3. Critical: Consumer-specific retry does NOT accidentally reward Hunter if tracking was OFF at emit time', async () => {
  lsMap.clear();
  const uid = 'uid_consumer_retry';
  // Tracking is strictly OFF when event is first emitted
  saveGameModeSettings(uid, createDefaultGameModeSettings());

  const failReport = await emitVerifiedProgressionEvent({
    ownerUid: uid,
    eventType: 'STUDY_TOPIC_COMPLETED',
    sourceModule: 'study_os',
    sourceRecordId: 't_skip_then_retry',
    occurredAt: '2026-12-25T10:00:00.000Z',
    evidence: { title: 'Heaps', subjectCode: 'CS201', verified: true },
    awardXPFn: async () => null, // Study RPG fails
  });
  assert.equal(failReport.studyRpg.ok, false);
  assert.equal(failReport.hunter.ok, true);
  assert.equal(failReport.hunter.reason, 'academic_tracking_disabled');

  const queued = getPendingProgressionRetries(uid);
  assert.equal(queued.length, 1);
  assert.equal(queued[0].failedStudyRpg, true);
  assert.equal(queued[0].failedHunter, false);
  assert.equal(queued[0].hunterEligibleAtEmit, false);

  // User later turns Academic Tracking ON before retry runs
  saveGameModeSettings(uid, {
    ...createDefaultGameModeSettings(),
    academicTrackingEnabled: true,
  });

  let awardCalls = 0;
  const retryRes = await retryPendingProgressionEvents(uid, {
    awardXPFn: async () => {
      awardCalls += 1;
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
    },
  });

  assert.equal(awardCalls, 1);
  assert.equal(retryRes.resolved, 1);
  assert.equal(retryRes.remaining, 0);
  // Hunter MUST still have 0 topics / 0 AXP because it was OFF when the event originally fired!
  assert.equal(loadHunterState(uid, '2026-12-25').academic?.completedTopicsCount ?? 0, 0);
  assert.equal(loadHunterState(uid, '2026-12-25').academic?.academicXp ?? 0, 0);
});

test('4-5. High: Server rejects soft-deleted topic completion & accepts canonical status=mastered', () => {
  const db: DatabaseSchema = {
    users: [{ id: 'u_srv2', name: 'S2', email: 's2@example.com', avatarUrl: '', createdAt: '2026-12-01T00:00:00Z' }],
    userSettings: [],
    tasks: [],
    focusSessions: [],
    categories: [],
    recurringExpenses: [],
    bills: [],
    incomeTransactions: [],
    expenseTransactions: [],
    paymentHistory: [],
    timeBlocks: [],
    savingsGoals: [],
    subscriptions: [],
    envelopes: [],
    auditLogs: [],
    syncQueue: [],
    studyTiers: [],
    studySubjects: [],
    studyTopics: [
      {
        id: 't_deleted_srv',
        userId: 'u_srv2',
        subjectCode: 'OS',
        unit: 'U1',
        topic: 'Dead',
        subtopic: 'Deleted',
        theory: true,
        practice: true,
        pyq: false,
        priority: 'Low',
        revisionCount: 0,
        deletedAt: '2026-12-10T00:00:00Z',
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-10T00:00:00Z',
      } as any,
      {
        id: 't_mastered_status',
        userId: 'u_srv2',
        subjectCode: 'OS',
        unit: 'U1',
        topic: 'Status',
        subtopic: 'Mastered',
        theory: false,
        practice: false,
        status: 'mastered',
        pyq: false,
        priority: 'High',
        revisionCount: 0,
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-10T00:00:00Z',
      } as any,
    ],
    studyRevisions: [],
    studyMistakes: [],
    gamificationProfiles: [],
    xpTransactions: [],
  };

  const delRes = awardAuthoritativeXP(db, 'u_srv2', {
    eventId: 'ev_del',
    source: 'topic_completion',
    sourceId: 't_deleted_srv',
  });
  assert.equal(delRes.awarded, false);

  const statusRes = awardAuthoritativeXP(db, 'u_srv2', {
    eventId: 'ev_status',
    source: 'topic_completion',
    sourceId: 't_mastered_status',
  });
  assert.equal(statusRes.awarded, true);
});

test('6 & 8. UI parity: HunterSystemView respects trackXpWhileOff & TaskManager subtask sync runs unconditionally', () => {
  const repoRoot = path.resolve(import.meta.dirname, '..');
  const hunterViewSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/gamification/HunterSystemView.tsx'),
    'utf8'
  );
  assert.ok(hunterViewSrc.includes('gameMode.academicTrackingEnabled || gameMode.trackXpWhileOff'));

  const taskSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/tasks/TaskManager.tsx'),
    'utf8'
  );
  assert.equal(taskSrc.includes('if (!isTargetDone && (task.subjectCode || task.topicId))'), false);
});
