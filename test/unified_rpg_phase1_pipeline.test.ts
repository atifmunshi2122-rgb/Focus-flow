import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const lsMap = new Map<string, string>();
if (typeof globalThis.window === 'undefined') {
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

import type { DatabaseSchema } from '../server/db.ts';
import {
  clearMemoryUnifiedStatesForTests,
  recordServerUnifiedEvent,
} from '../server/unifiedRpgServerService.ts';
import { mapVerifiedEventToUnifiedEvent } from '../src/features/gamification/unified/unifiedRpgStore.ts';
import {
  emitVerifiedProgressionEvent,
  getPendingProgressionRetries,
  retryPendingProgressionEvents,
} from '../src/features/gamification/progressionDispatcher.ts';
import type { AwardXPRequest, AwardXPResponse } from '../src/features/gamification/types.ts';
import type { UnifiedActivityEvent } from '../src/features/gamification/unified/unifiedRpgTypes.ts';
import type { UnifiedServerHydrationSnapshot } from '../src/features/gamification/unified/unifiedRpgStore.ts';

function makeEmptyDb(): DatabaseSchema {
  return {
    users: [],
    userSettings: [],
    gamificationProfiles: [],
    xpTransactions: [],
    xpLedger: [],
    studyTopics: [],
    studyRevisions: [],
    studyGoals: [],
    focusSessions: [],
    tasks: [],
    bills: [],
    savingsGoals: [],
    habits: [],
  } as unknown as DatabaseSchema;
}

function makeFakeProfile(uid: string, overallXp = 5): UnifiedServerHydrationSnapshot {
  return {
    ownerUid: uid,
    timezone: 'Asia/Kolkata',
    overallXp,
    overallLevel: 1,
    rankStageId: 'E_MINUS',
    rankTierId: 'E',
    rankStageOrder: 1,
    skillPointsTotal: 0,
    skillPointsSpent: 0,
    skillPointsAvailable: 0,
    eligibleForNextTrial: false,
    isMaxRankStage: false,
    branchStats: {
      academic: { topicsMastered: 0, revisionsCompleted: 0, goalsCompleted: 0, studySessionsCompleted: 0 },
      combat: { verifiedFocusSessions: 0, verifiedFocusMinutes: 0, tasksCompleted: 0, habitsCompleted: 1, streakMilestones: 0 },
    },
    wallet: {
      balance: 0,
      totalEarned: 0,
      totalSpent: 0,
      migratedLegacyCoins: 0,
      legacyCoinsMigrated: false,
      ownedItemIds: [],
    },
    quests: {},
    inventory: { ownedItemIds: [], equippedBySlot: {} },
    updatedAt: '2026-12-26T12:00:00.000Z',
  };
}

test('Phase 1.1: mapVerifiedEventToUnifiedEvent preserves explicit historical habitDate & rejects malformed dates', () => {
  // IST user completing 2026-12-25 at 00:15 IST -> UTC occurredAt is 2026-12-24T18:45:00Z.
  // Mapper MUST use evidence.dateStr ('2026-12-25'), NOT UTC occurredAt.slice(0, 10).
  const mapped = mapVerifiedEventToUnifiedEvent({
    eventId: 'habit_completed_u1_hab1_2026-12-25',
    ownerUid: 'u1',
    eventType: 'HABIT_COMPLETED',
    sourceModule: 'habits',
    sourceRecordId: 'hab1',
    occurredAt: '2026-12-24T18:45:00.000Z',
    evidence: { title: 'Morning Run', dateStr: '2026-12-25', verified: true },
    schemaVersion: 1,
  });
  assert.ok(mapped);
  assert.equal(mapped.type, 'HABIT_COMPLETED');
  assert.equal(mapped.sourceKey, 'habit:hab1:2026-12-25');
  assert.equal(mapped.metadata?.habitDate, '2026-12-25');

  // Malformed evidence.dateStr must return null rather than falling back silently
  const malformed = mapVerifiedEventToUnifiedEvent({
    eventId: 'habit_completed_u1_hab1_bad',
    ownerUid: 'u1',
    eventType: 'HABIT_COMPLETED',
    sourceModule: 'habits',
    sourceRecordId: 'hab1',
    occurredAt: '2026-12-25T12:00:00.000Z',
    evidence: { title: 'Morning Run', dateStr: '25-12-2026', verified: true },
    schemaVersion: 1,
  });
  assert.equal(malformed, null);
});

test('Phase 1.2: server strictly requires explicit habitDate, rejects forged/missing dates, verifies historical date & deduplicates replays', async () => {
  clearMemoryUnifiedStatesForTests();
  const db = makeEmptyDb();
  const uid = 'guest_p1_habit_uid';

  (db as unknown as { habits: Array<Record<string, unknown>> }).habits = [
    {
      id: 'hab_hist',
      userId: uid,
      title: 'Evening Walk',
      completedDates: ['2026-12-10'],
      deletedAt: null,
    },
  ];

  // Missing metadata.habitDate must NOT silently fall back to server today
  const missingDate = await recordServerUnifiedEvent(db, uid, {
    eventId: 'evt_hab_missing',
    sourceKey: 'habit:hab_hist:missing',
    ownerUid: uid,
    type: 'HABIT_COMPLETED',
    sourceRecordId: 'hab_hist',
    occurredAt: '2026-12-26T10:00:00.000Z',
    verified: true,
  });
  assert.equal(missingDate.status, 'ineligible');
  assert.equal(missingDate.reason, 'invalid_or_missing_habit_date');
  assert.equal(missingDate.xpAwarded, 0);

  // Forged date absent from completedDates rejected
  const forgedDate = await recordServerUnifiedEvent(db, uid, {
    eventId: 'evt_hab_forged_p1',
    sourceKey: 'habit:hab_hist:2026-12-11',
    ownerUid: uid,
    type: 'HABIT_COMPLETED',
    sourceRecordId: 'hab_hist',
    occurredAt: '2026-12-11T10:00:00.000Z',
    verified: true,
    metadata: { habitDate: '2026-12-11' },
  });
  assert.equal(forgedDate.status, 'ineligible');
  assert.equal(forgedDate.reason, 'unverified_habit_date');
  assert.equal(forgedDate.xpAwarded, 0);

  // Wrong owner rejected even with valid date
  const wrongOwner = await recordServerUnifiedEvent(db, 'guest_other_user', {
    eventId: 'evt_hab_wrong_owner',
    sourceKey: 'habit:hab_hist:2026-12-10',
    ownerUid: 'guest_other_user',
    type: 'HABIT_COMPLETED',
    sourceRecordId: 'hab_hist',
    occurredAt: '2026-12-10T10:00:00.000Z',
    verified: true,
    metadata: { habitDate: '2026-12-10' },
  });
  assert.equal(wrongOwner.status, 'ineligible');
  assert.equal(wrongOwner.xpAwarded, 0);

  // Valid historical date succeeds once, then deduplicates even with a NEW eventId
  const valid = await recordServerUnifiedEvent(db, uid, {
    eventId: 'evt_hab_hist_1',
    sourceKey: 'habit:hab_hist:2026-12-10',
    ownerUid: uid,
    type: 'HABIT_COMPLETED',
    sourceRecordId: 'hab_hist',
    occurredAt: '2026-12-26T18:00:00.000Z', // client spoofed timestamp ignored
    verified: false, // client verified ignored
    metadata: { habitDate: '2026-12-10' },
  });
  assert.equal(valid.status, 'applied');
  assert.equal(valid.xpAwarded, 5);

  const replayDiffId = await recordServerUnifiedEvent(db, uid, {
    eventId: 'evt_hab_hist_2',
    sourceKey: 'habit:hab_hist:2026-12-10',
    ownerUid: uid,
    type: 'HABIT_COMPLETED',
    sourceRecordId: 'hab_hist',
    occurredAt: '2026-12-26T19:00:00.000Z',
    verified: false,
    metadata: { habitDate: '2026-12-10' },
  });
  assert.equal(replayDiffId.status, 'duplicate');
  assert.equal(replayDiffId.xpAwarded, 0);
});

test('Phase 1.3: Unified outbox retries transient 503 with exact eventId & historical habitDate, isolates UIDs, and drops permanent 403/400', async () => {
  lsMap.clear();
  const uidA = 'uid_outbox_alpha';
  const uidB = 'uid_outbox_beta';
  const seenEvents: UnifiedActivityEvent[] = [];

  const mockAward = async (_req: AwardXPRequest): Promise<AwardXPResponse> => {
    throw new Error('should not call /award for HABIT_COMPLETED');
  };

  // First attempt fails transiently with HTTP 503
  await emitVerifiedProgressionEvent({
    ownerUid: uidA,
    eventType: 'HABIT_COMPLETED',
    sourceModule: 'habits',
    sourceRecordId: 'hab_99',
    occurredAt: '2026-12-20T01:00:00.000Z',
    evidence: { title: 'Stretch', dateStr: '2026-12-19', verified: true },
    awardXPFn: mockAward,
    unifiedEventFn: async (ev) => {
      seenEvents.push(ev);
      return { ok: false, statusCode: 503, retryable: true, error: 'Service unavailable', data: null };
    },
  });

  const pendingA = getPendingProgressionRetries(uidA);
  assert.equal(pendingA.length, 1);
  assert.equal(pendingA[0].failedUnifiedServer, true);
  assert.equal(pendingA[0].unifiedStatus, 'retryable_failure');
  assert.equal(pendingA[0].unifiedEvent?.metadata?.habitDate, '2026-12-19');
  assert.equal(pendingA[0].unifiedEvent?.sourceKey, 'habit:hab_99:2026-12-19');

  // Strict UID isolation: User B retrying does NOT touch User A's outbox item
  const retryB = await retryPendingProgressionEvents(uidB, {
    awardXPFn: mockAward,
    unifiedEventFn: async () => {
      throw new Error('User B must not send User A outbox item');
    },
  });
  assert.equal(retryB.attempted, 0);
  assert.equal(getPendingProgressionRetries(uidA).length, 1);

  // Retry succeeds with EXACT same eventId and historical metadata.habitDate
  const retryA = await retryPendingProgressionEvents(uidA, {
    awardXPFn: mockAward,
    unifiedEventFn: async (ev) => {
      seenEvents.push(ev);
      return {
        ok: true,
        statusCode: 200,
        retryable: false,
        data: {
          status: 'applied',
          xpAwarded: 5,
          coinsAwarded: 0,
          profile: makeFakeProfile(uidA, 5),
        },
      };
    },
  });
  assert.equal(retryA.attempted, 1);
  assert.equal(retryA.resolved, 1);
  assert.equal(retryA.remaining, 0);
  assert.equal(seenEvents.length, 2);
  assert.equal(seenEvents[0].eventId, seenEvents[1].eventId);
  assert.equal(seenEvents[1].metadata?.habitDate, '2026-12-19');

  // Permanent 403 rejection MUST NOT stay queued for retry
  await emitVerifiedProgressionEvent({
    ownerUid: uidA,
    eventType: 'HABIT_COMPLETED',
    sourceModule: 'habits',
    sourceRecordId: 'hab_forged',
    occurredAt: '2026-12-20T12:00:00.000Z',
    evidence: { title: 'Forged', dateStr: '2026-12-20', verified: true },
    awardXPFn: mockAward,
    unifiedEventFn: async () => ({
      ok: false,
      statusCode: 403,
      retryable: false,
      error: 'unverified_habit_date',
      data: null,
    }),
  });
  assert.equal(getPendingProgressionRetries(uidA).length, 0);
});

test('Phase 1.4: avoids redundant /unified-event when /gamification/award already mirrored, and skips STUDY_TOPIC_REOPENED', async () => {
  lsMap.clear();
  const uid = 'uid_no_race_1';
  let unifiedCalls = 0;
  let profileRefreshes = 0;

  await emitVerifiedProgressionEvent({
    ownerUid: uid,
    eventType: 'STUDY_TOPIC_COMPLETED',
    sourceModule: 'study_os',
    sourceRecordId: 'top_123',
    occurredAt: '2026-12-26T10:00:00.000Z',
    evidence: { title: 'Graphs', verified: true },
    awardXPFn: async () => ({
      awarded: true,
      alreadyAwarded: false,
      xpAdded: 30,
      previousLevel: 1,
      newLevel: 1,
      leveledUp: false,
      profile: {
        userId: uid,
        totalXP: 30,
        level: 1,
        dailyXP: 30,
        weeklyXP: 30,
        monthlyXP: 30,
        longestStreak: 1,
        currentStreak: 1,
      },
      progress: {
        totalXP: 30,
        level: 1,
        currentLevelXP: 30,
        nextLevelXP: 500,
        progressPercent: 6,
      },
      unlockedAchievements: [],
      transactions: [],
    }),
    unifiedEventFn: async () => {
      unifiedCalls += 1;
      return { ok: false, statusCode: 500, retryable: true, data: null };
    },
    refreshProfileFn: async () => {
      profileRefreshes += 1;
      return makeFakeProfile(uid, 30);
    },
  });

  assert.equal(unifiedCalls, 0);
  assert.equal(profileRefreshes, 1);

  // Reopening a topic must never hit /unified-event
  await emitVerifiedProgressionEvent({
    ownerUid: uid,
    eventType: 'STUDY_TOPIC_REOPENED',
    sourceModule: 'study_os',
    sourceRecordId: 'top_123',
    occurredAt: '2026-12-26T11:00:00.000Z',
    evidence: { title: 'Graphs', verified: true },
    unifiedEventFn: async () => {
      unifiedCalls += 1;
      return { ok: false, statusCode: 500, retryable: true, data: null };
    },
  });
  assert.equal(unifiedCalls, 0);
});

test('Phase 1.5: static verification of cold-start Firestore hydration & route-level habitDate validation', () => {
  const storeCode = fs.readFileSync(
    path.resolve(process.cwd(), 'server/gamificationFirestoreStore.ts'),
    'utf8'
  );
  assert.match(storeCode, /hydrateUnifiedSourceFromFirestore/);
  assert.match(storeCode, /collection\(['"]habits['"]\)/);
  assert.match(storeCode, /collection\(['"]study_revisions['"]\)/);
  assert.match(storeCode, /collection\(['"]study_goals['"]\)/);

  const serverCode = fs.readFileSync(
    path.resolve(process.cwd(), 'server/unifiedRpgServerService.ts'),
    'utf8'
  );
  assert.match(serverCode, /hydrateUnifiedSourceFromFirestore\(db, userId, 'habit', sourceId\)/);
  assert.match(serverCode, /hydrateUnifiedSourceFromFirestore\(db, userId, 'study_revision', sourceId\)/);
  assert.match(serverCode, /hydrateUnifiedSourceFromFirestore\(db, userId, 'study_goal', sourceId\)/);
  assert.match(serverCode, /invalid_or_missing_habit_date/);

  const routeCode = fs.readFileSync(
    path.resolve(process.cwd(), 'server/routes/gamification.routes.ts'),
    'utf8'
  );
  assert.match(routeCode, /invalid_or_missing_habit_date/);
});

test('Phase 1.6: server rejects manual focus logs & sub-5-minute focus sessions even when client claims verified:true', async () => {
  clearMemoryUnifiedStatesForTests();
  const db = makeEmptyDb();
  const uid = 'guest_p1_focus_uid';

  (db.focusSessions as unknown as Array<Record<string, unknown>>).push(
    {
      id: 'ses_manual',
      userId: uid,
      mode: 'work',
      status: 'completed',
      source: 'manual_log',
      durationMinutes: 30,
      deletedAt: null,
    },
    {
      id: 'ses_short',
      userId: uid,
      mode: 'work',
      status: 'completed',
      source: 'live_timer',
      serverVerified: true,
      durationMinutes: 3,
      deletedAt: null,
    }
  );

  const manualRes = await recordServerUnifiedEvent(db, uid, {
    eventId: 'evt_manual',
    sourceKey: 'focus:ses_manual',
    ownerUid: uid,
    type: 'VERIFIED_FOCUS_SESSION_COMPLETED',
    sourceRecordId: 'ses_manual',
    occurredAt: '2026-12-26T10:00:00.000Z',
    verified: true,
    metadata: { durationMinutes: 60 },
  });
  assert.equal(manualRes.status, 'ineligible');
  assert.equal(manualRes.xpAwarded, 0);

  const shortRes = await recordServerUnifiedEvent(db, uid, {
    eventId: 'evt_short',
    sourceKey: 'focus:ses_short',
    ownerUid: uid,
    type: 'VERIFIED_FOCUS_SESSION_COMPLETED',
    sourceRecordId: 'ses_short',
    occurredAt: '2026-12-26T10:00:00.000Z',
    verified: true,
    metadata: { durationMinutes: 60 },
  });
  assert.equal(shortRes.status, 'ineligible');
  assert.equal(shortRes.reason, 'unverified_focus_duration');
  assert.equal(shortRes.xpAwarded, 0);
});
