import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  buildStableProgressionEventId,
  dispatchVerifiedProgressionEvent,
  validateProgressionEvent,
  type VerifiedProgressionEvent,
} from '../src/features/gamification/progressionEvents.ts';
import { processStudyRpgProgressionEvent } from '../src/features/gamification/studyRpgConsumer.ts';
import { emitVerifiedProgressionEvent } from '../src/features/gamification/progressionDispatcher.ts';
import {
  crossReferenceStudyRpgAchievements,
  HUNTER_ACADEMIC_REWARDS,
  loadHunterState,
  recordVerifiedFocusCompletion,
  recordVerifiedHunterProgressionEvent,
} from '../src/features/gamification/hunterSystemEngine.ts';
import { computeGamificationFromRealData } from '../src/features/gamification/firestoreGamification.ts';
import { resolveWorldPresentation } from '../src/features/gamification/worlds/worldRegistry.ts';
import { saveGameModeSettings } from '../src/features/gamification/gameMode/gameModeStore.ts';
import { buildPublicPassportProjection } from '../src/features/achievement-passport/publicProjection.ts';
import { DEFAULT_PASSPORT_VISIBILITY } from '../src/features/achievement-passport/types.ts';
import type { AwardXPRequest, AwardXPResponse } from '../src/features/gamification/types.ts';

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

function makeMockAwardXP(awardedIds = new Set<string>()) {
  let calls = 0;
  const fn = async (req: AwardXPRequest): Promise<AwardXPResponse> => {
    calls += 1;
    const key = `${req.source}:${req.sourceId}`;
    const already = awardedIds.has(req.eventId) || awardedIds.has(key);
    if (!already) {
      awardedIds.add(req.eventId);
      awardedIds.add(key);
    }
    return {
      awarded: !already,
      alreadyAwarded: already,
      xpAdded: already ? 0 : 30,
      previousLevel: 1,
      newLevel: 2,
      leveledUp: !already,
      profile: {
        userId: 'u_test',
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
  return { fn, getCalls: () => calls };
}

test('1-3 & 6-7. Study Topic Completion awards Study RPG XP + Hunter Academic XP once, stays separate from Combat XP, and blocks duplicates', async () => {
  lsMap.clear();
  const uid = 'uid_int_1';
  saveGameModeSettings(uid, {
    gameModeEnabled: true,
    hasCompletedSetup: true,
    activeTheme: 'solo_leveling',
    immersionLevel: 'full',
    trackXpWhileOff: true,
    soundEnabled: false,
    updatedAt: new Date().toISOString(),
  });

  const mock = makeMockAwardXP();
  const report1 = await emitVerifiedProgressionEvent({
    ownerUid: uid,
    eventType: 'STUDY_TOPIC_COMPLETED',
    sourceModule: 'study_os',
    sourceRecordId: 'topic_dp_1',
    occurredAt: '2026-12-25T10:00:00.000Z',
    evidence: { title: '0/1 Knapsack', subjectCode: 'CS301', verified: true },
    awardXPFn: mock.fn,
  });

  assert.equal(report1.valid, true);
  assert.equal(report1.studyRpg.ok, true);
  assert.equal(report1.studyRpg.awarded, true);
  assert.equal(report1.hunter.ok, true);
  assert.equal(report1.hunter.awarded, true);

  const hunterState = loadHunterState(uid, '2026-12-25');
  // Hunter Combat/Focus XP remains 0; Academic XP & Topics increment separately!
  assert.equal(hunterState.xp, 0);
  assert.equal(hunterState.academic?.academicXp, HUNTER_ACADEMIC_REWARDS.topicCompleted);
  assert.equal(hunterState.academic?.completedTopicsCount, 1);
  assert.equal(hunterState.academic?.unlockedMilestones.length, 1);

  // Repeated completion of the exact same topic must be rejected by BOTH consumers independently
  const report2 = await emitVerifiedProgressionEvent({
    ownerUid: uid,
    eventType: 'STUDY_TOPIC_COMPLETED',
    sourceModule: 'study_os',
    sourceRecordId: 'topic_dp_1',
    occurredAt: '2026-12-25T10:01:00.000Z',
    evidence: { title: '0/1 Knapsack', subjectCode: 'CS301', verified: true },
    awardXPFn: mock.fn,
  });
  assert.equal(report2.studyRpg.duplicate, true);
  assert.equal(report2.studyRpg.awarded, false);
  assert.equal(report2.hunter.duplicate, true);
  assert.equal(report2.hunter.awarded, false);
  assert.equal(mock.getCalls(), 1); // local ledger stopped duplicate before extra network call
  assert.equal(loadHunterState(uid, '2026-12-25').academic?.academicXp, HUNTER_ACADEMIC_REWARDS.topicCompleted);
});

test('4-5. Reopening a topic & failed persistence / invalid evidence give zero rewards', async () => {
  lsMap.clear();
  const uid = 'uid_int_2';
  saveGameModeSettings(uid, {
    gameModeEnabled: true,
    hasCompletedSetup: true,
    activeTheme: 'solo_leveling',
    immersionLevel: 'full',
    trackXpWhileOff: true,
    soundEnabled: false,
    updatedAt: new Date().toISOString(),
  });

  const mock = makeMockAwardXP();
  // First complete topic
  await emitVerifiedProgressionEvent({
    ownerUid: uid,
    eventType: 'STUDY_TOPIC_COMPLETED',
    sourceModule: 'study_os',
    sourceRecordId: 'topic_t2',
    occurredAt: '2026-12-25T10:00:00.000Z',
    evidence: { title: 'Dijkstra', verified: true },
    awardXPFn: mock.fn,
  });
  const xpBeforeReopen = loadHunterState(uid, '2026-12-25').academic?.academicXp;

  // Reopen topic -> must NOT subtract XP or grant duplicate XP
  const reopen = await emitVerifiedProgressionEvent({
    ownerUid: uid,
    eventType: 'STUDY_TOPIC_REOPENED',
    sourceModule: 'study_os',
    sourceRecordId: 'topic_t2',
    occurredAt: '2026-12-25T10:05:00.000Z',
    evidence: { title: 'Dijkstra', verified: true },
    awardXPFn: mock.fn,
  });
  assert.equal(reopen.studyRpg.awarded, false);
  assert.equal(reopen.hunter.awarded, false);
  assert.equal(loadHunterState(uid, '2026-12-25').academic?.academicXp, xpBeforeReopen);

  // Invalid / unverified persistence event rejected at validator
  const invalid = await emitVerifiedProgressionEvent({
    ownerUid: uid,
    eventType: 'STUDY_TOPIC_COMPLETED',
    sourceModule: 'study_os',
    sourceRecordId: '',
    occurredAt: '2026-12-25T10:10:00.000Z',
    evidence: { verified: false },
    awardXPFn: mock.fn,
  });
  assert.equal(invalid.valid, false);
  assert.equal(invalid.studyRpg.awarded, false);
  assert.equal(invalid.hunter.awarded, false);
});

test('8-9. Focus completion integrates with Study Academic & interrupted/break sessions yield zero rewards', () => {
  lsMap.clear();
  const uid = 'uid_int_3';

  // Interrupted focus rejected
  const interrupted = recordVerifiedFocusCompletion({
    uid,
    sessionId: 'sess_int_bad',
    mode: 'work',
    status: 'interrupted',
    endReason: 'reset',
    source: 'live_timer',
    startedAt: '2026-12-25T10:00:00Z',
    endedAt: '2026-12-25T10:10:00Z',
    durationMinutes: 10,
    actualDurationSeconds: 600,
  });
  assert.equal(interrupted.awarded, false);

  // Verified focus session succeeds
  const verifiedFocus = recordVerifiedFocusCompletion({
    uid,
    sessionId: 'sess_good_1',
    mode: 'work',
    status: 'completed',
    endReason: 'completed',
    source: 'live_timer',
    startedAt: '2026-12-25T11:00:00Z',
    endedAt: '2026-12-25T11:25:00Z',
    durationMinutes: 25,
    actualDurationSeconds: 1500,
  });
  assert.equal(verifiedFocus.awarded, true);
  assert.equal(verifiedFocus.state.totalPomodoros, 1);

  // Subject-tagged study session updates Academic progression without adding combat XP
  const xpAfterFocus = verifiedFocus.state.xp;
  const studySessRes = recordVerifiedHunterProgressionEvent({
    eventId: buildStableProgressionEventId('STUDY_SESSION_COMPLETED', uid, 'sess_good_1'),
    ownerUid: uid,
    eventType: 'STUDY_SESSION_COMPLETED',
    sourceModule: 'focus_lab',
    sourceRecordId: 'sess_good_1',
    occurredAt: '2026-12-25T11:25:00Z',
    evidence: { subjectCode: 'CS301', durationMinutes: 25, verified: true },
    schemaVersion: 1,
  });
  assert.equal(studySessRes.awarded, true);
  assert.equal(studySessRes.data?.xp, xpAfterFocus);
  assert.equal(studySessRes.data?.academic?.studySessionsCount, 1);
});

test('10-11. Revision completion & Study goal completion enforce real evidence', () => {
  lsMap.clear();
  const uid = 'uid_int_4';

  // Revision with repetition=0 and status != mastered rejected
  const unverifiedRev = recordVerifiedHunterProgressionEvent({
    eventId: 'rev_fake_1',
    ownerUid: uid,
    eventType: 'STUDY_REVISION_COMPLETED',
    sourceModule: 'study_os',
    sourceRecordId: 'rev_1',
    occurredAt: '2026-12-25T12:00:00Z',
    evidence: { repetition: 0, status: 'due', verified: true },
    schemaVersion: 1,
  });
  assert.equal(unverifiedRev.ok, false);
  assert.equal(unverifiedRev.reason, 'missing_revision_evidence');

  // Verified revision succeeds
  const okRev = recordVerifiedHunterProgressionEvent({
    eventId: 'rev_ok_1',
    ownerUid: uid,
    eventType: 'STUDY_REVISION_COMPLETED',
    sourceModule: 'study_os',
    sourceRecordId: 'rev_1',
    occurredAt: '2026-12-25T12:05:00Z',
    evidence: { repetition: 2, status: 'scheduled', verified: true },
    schemaVersion: 1,
  });
  assert.equal(okRev.awarded, true);
  assert.equal(okRev.data?.academic?.completedRevisionsCount, 1);

  // Study Goal completed awards milestone & XP
  const okGoal = recordVerifiedHunterProgressionEvent({
    eventId: 'goal_ok_1',
    ownerUid: uid,
    eventType: 'STUDY_GOAL_COMPLETED',
    sourceModule: 'study_os',
    sourceRecordId: 'goal_1',
    occurredAt: '2026-12-25T12:10:00Z',
    evidence: { title: 'Finish Graph Algorithms', goalTarget: 10, verified: true },
    schemaVersion: 1,
  });
  assert.equal(okGoal.awarded, true);
  assert.equal(okGoal.data?.academic?.completedGoalsCount, 1);
  assert.ok(okGoal.data?.academic?.unlockedMilestones.some((m) => m.title.includes('Finish Graph Algorithms')));
});

test('12-14. UID isolation, Guest mode isolation, and partial failure safe retry without double reward', async () => {
  lsMap.clear();
  const uidA = 'user_alpha';
  const uidB = 'user_beta';

  const mockA = makeMockAwardXP();
  await emitVerifiedProgressionEvent({
    ownerUid: uidA,
    eventType: 'STUDY_TOPIC_COMPLETED',
    sourceModule: 'study_os',
    sourceRecordId: 't_iso',
    occurredAt: '2026-12-25T12:00:00Z',
    evidence: { title: 'Alpha Only', verified: true },
    awardXPFn: mockA.fn,
  });
  // User B remains completely untouched
  assert.equal(loadHunterState(uidB, '2026-12-25').academic?.completedTopicsCount, 0);

  // Guest mode (with Game Mode enabled) never invokes backend awardXP RPC while tracking local Hunter academic state
  saveGameModeSettings('usr_guest', {
    gameModeEnabled: true,
    hasCompletedSetup: true,
    activeTheme: 'solo_leveling',
    immersionLevel: 'full',
    trackXpWhileOff: true,
    soundEnabled: false,
    updatedAt: new Date().toISOString(),
  });
  let guestNetworkCalls = 0;
  const guestReport = await emitVerifiedProgressionEvent({
    ownerUid: 'usr_guest',
    eventType: 'STUDY_TOPIC_COMPLETED',
    sourceModule: 'study_os',
    sourceRecordId: 't_guest',
    occurredAt: '2026-12-25T12:05:00Z',
    evidence: { title: 'Guest Topic', verified: true },
    awardXPFn: async () => {
      guestNetworkCalls += 1;
      return null;
    },
  });
  assert.equal(guestNetworkCalls, 0);
  assert.equal(guestReport.studyRpg.reason, 'guest_local_only');
  assert.equal(guestReport.hunter.awarded, true);

  // Partial consumer failure: Study RPG fails on attempt 1 while Hunter succeeds;
  // Retry attempt 2 lets Study RPG succeed without duplicating Hunter rewards!
  const uidRetry = 'uid_retry_1';
  const retryEvent: VerifiedProgressionEvent = {
    eventId: buildStableProgressionEventId('STUDY_TOPIC_COMPLETED', uidRetry, 'topic_retry'),
    ownerUid: uidRetry,
    eventType: 'STUDY_TOPIC_COMPLETED',
    sourceModule: 'study_os',
    sourceRecordId: 'topic_retry',
    occurredAt: '2026-12-25T13:00:00Z',
    evidence: { title: 'Retry Resilience', verified: true },
    schemaVersion: 1,
  };
  let failStudy = true;
  const retryAwardMock = makeMockAwardXP();

  const attempt1 = await dispatchVerifiedProgressionEvent(retryEvent, {
    studyRpgConsumer: (ev) =>
      processStudyRpgProgressionEvent(ev, async (req) => (failStudy ? null : retryAwardMock.fn(req))),
    hunterConsumer: (ev) => recordVerifiedHunterProgressionEvent(ev),
  });
  assert.equal(attempt1.studyRpg.ok, false);
  assert.equal(attempt1.hunter.ok, true);
  assert.equal(attempt1.hunter.awarded, true);

  failStudy = false;
  const attempt2 = await dispatchVerifiedProgressionEvent(retryEvent, {
    studyRpgConsumer: (ev) => processStudyRpgProgressionEvent(ev, retryAwardMock.fn),
    hunterConsumer: (ev) => recordVerifiedHunterProgressionEvent(ev),
  });
  assert.equal(attempt2.studyRpg.ok, true);
  assert.equal(attempt2.studyRpg.awarded, true);
  assert.equal(attempt2.hunter.duplicate, true);
  assert.equal(attempt2.hunter.awarded, false);
  assert.equal(loadHunterState(uidRetry, '2026-12-25').academic?.completedTopicsCount, 1);
});

test('15-18. Cross-referenced achievements have no circular loops/missing-date fabrication, all 5 Hunter worlds & Study RPG work, Passport hides private data & 0 Firestore', () => {
  lsMap.clear();
  const uid = 'uid_int_5';
  const originalTs = Date.parse('2026-10-12T15:00:00Z');

  // Cross-reference Study RPG achievements -> idempotent, preserves timestamp or omits missing date
  const afterCross1 = crossReferenceStudyRpgAchievements(
    uid,
    [
      { id: 'scholar_1', title: 'Syllabus Starter', category: 'academics', unlocked: true, unlockedAt: originalTs },
      { id: 'legacy_no_date', title: 'Old Scholar Badge', category: 'academics', unlocked: true },
      { id: 'locked_badge', title: 'Locked Badge', category: 'academics', unlocked: false },
    ],
    '2026-12-25'
  );
  assert.equal(afterCross1.academic?.unlockedMilestones.length, 2);
  const dated = afterCross1.academic?.unlockedMilestones.find((m) => m.studyAchievementId === 'scholar_1');
  const undated = afterCross1.academic?.unlockedMilestones.find((m) => m.studyAchievementId === 'legacy_no_date');
  assert.equal(dated?.unlockedAt, '2026-10-12T15:00:00.000Z');
  assert.equal(undated?.unlockedAt, undefined); // Never fabricated!

  // Second run is a strict no-op (no circular reward / duplicate)
  const afterCross2 = crossReferenceStudyRpgAchievements(
    uid,
    [{ id: 'scholar_1', title: 'Syllabus Starter', category: 'academics', unlocked: true, unlockedAt: originalTs }],
    '2026-12-25'
  );
  assert.equal(afterCross2.academic?.unlockedMilestones.length, 2);

  // All 5 Hunter worlds resolve cleanly
  for (const worldId of ['solo_leveling', 'jujutsu_kaisen', 'soulsborne', 'cyberpunk', 'minimal_rpg'] as const) {
    assert.equal(resolveWorldPresentation(worldId).worldId, worldId);
  }

  // Existing Study RPG compute still works
  const computed = computeGamificationFromRealData({
    userId: uid,
    tasks: [],
    focusSessions: [],
    subjects: [],
    topics: [],
    habits: [],
    timezone: 'Asia/Kolkata',
  });
  assert.ok(computed.achievements.length > 0);

  // Passport respects studyAggregate toggle & strips private topic notes, mistakes, UID, finance, diary
  const hiddenStudy = buildPublicPassportProjection(
    {
      displayName: 'Safe Hunter',
      completedStudyTopicsCount: 15,
      academicLevel: 3,
      academicMilestones: [{ id: 'm1', title: 'First Goal', occurredAtMonth: '2026-10', publishable: true }],
      privateNotes: 'Secret exam formula note',
      studyMistakes: [{ trap: 'Secret mistake' }],
      diary: 'Private entry',
    } as Record<string, unknown>,
    { ...DEFAULT_PASSPORT_VISIBILITY, studyAggregate: false },
    '2026-12-25T00:00:00Z',
    'owner-published'
  );
  assert.equal(hiddenStudy.completedStudyTopicsCount, undefined);
  assert.equal(hiddenStudy.academicLevel, undefined);
  assert.equal(hiddenStudy.academicMilestones, undefined);
  const serialized = JSON.stringify(hiddenStudy);
  assert.equal(serialized.includes('Secret exam formula note'), false);
  assert.equal(serialized.includes('Secret mistake'), false);
  assert.equal(serialized.includes('Private entry'), false);

  // Verify zero Firestore imports in progressionEvents, studyRpgConsumer, progressionDispatcher, hunterSystemEngine
  const repoRoot = path.resolve(import.meta.dirname, '..');
  for (const rel of [
    'src/features/gamification/progressionEvents.ts',
    'src/features/gamification/studyRpgConsumer.ts',
    'src/features/gamification/progressionDispatcher.ts',
    'src/features/gamification/hunterSystemEngine.ts',
  ]) {
    const src = fs.readFileSync(path.join(repoRoot, rel), 'utf8');
    assert.equal(
      /from\s+['"][^'"]*firestore|getFirestore|collection\(|onSnapshot\(/i.test(src),
      false,
      `Forbidden Firestore reference in ${rel}`
    );
  }

  // Validator accepts valid events cleanly
  assert.equal(
    validateProgressionEvent({
      eventId: 'ev_ok',
      ownerUid: uid,
      eventType: 'STUDY_GOAL_COMPLETED',
      sourceModule: 'study_os',
      sourceRecordId: 'g1',
      occurredAt: '2026-12-25T10:00:00Z',
      evidence: { verified: true },
      schemaVersion: 1,
    }).valid,
    true
  );
});
