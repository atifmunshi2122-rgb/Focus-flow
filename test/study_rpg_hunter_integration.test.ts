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
import {
  emitVerifiedProgressionEvent,
  getPendingProgressionRetries,
  retryPendingProgressionEvents,
} from '../src/features/gamification/progressionDispatcher.ts';
import {
  crossReferenceStudyRpgAchievements,
  crossReferenceStudySkillNodes,
  HUNTER_ACADEMIC_REWARDS,
  loadHunterState,
  recordVerifiedFocusCompletion,
  recordVerifiedHunterProgressionEvent,
  STUDY_STREAK_MILESTONES,
} from '../src/features/gamification/hunterSystemEngine.ts';
import { awardAuthoritativeXP } from '../server/gamificationService.ts';
import type { DatabaseSchema } from '../server/db.ts';
import { computeGamificationFromRealData } from '../src/features/gamification/firestoreGamification.ts';
import { resolveWorldPresentation } from '../src/features/gamification/worlds/worldRegistry.ts';
import {
  createDefaultGameModeSettings,
  isHunterAcademicEventType,
  resolveOwnerUid,
  saveGameModeSettings,
  shouldAwardGameEvent,
  shouldTrackAcademicEvent,
} from '../src/features/gamification/gameMode/gameModeStore.ts';
import {
  applyHistoricalAcademicImport,
  previewHistoricalAcademicImport,
  type StudyTopicImportCandidate,
} from '../src/features/gamification/hunterAcademicImport.ts';
import { verifyFocusCompletionEvidence } from '../src/features/gamification/hunterSystemEngine.ts';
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

test('19-22. Streak milestones, Study Skill Tree unlock evidence, durable retry queue recovery, and UI cross-navigation contracts', async () => {
  lsMap.clear();
  const uid = 'uid_int_streak_skill';
  saveGameModeSettings(uid, {
    gameModeEnabled: true,
    hasCompletedSetup: true,
    activeTheme: 'solo_leveling',
    immersionLevel: 'full',
    trackXpWhileOff: true,
    soundEnabled: false,
    updatedAt: new Date().toISOString(),
  });

  // 19. STUDY_STREAK_MILESTONE: < 3d gives 0; 14d avoids invalid RPC calls; 7d syncs cleanly without poisoning retry queue
  const tooShort = await emitVerifiedProgressionEvent({
    ownerUid: uid,
    eventType: 'STUDY_STREAK_MILESTONE',
    sourceModule: 'streak_engine',
    sourceRecordId: '2',
    occurredAt: '2026-12-25T09:00:00Z',
    evidence: { streakDays: 2, verified: true },
    awardXPFn: async () => {
      throw new Error('Should not invoke RPC for < 3d threshold');
    },
  });
  assert.equal(tooShort.hunter.awarded, false);
  assert.equal(tooShort.studyRpg.reason, 'computed_via_real_data_sync');

  let rpcCallsFor14 = 0;
  const streak14 = await emitVerifiedProgressionEvent({
    ownerUid: uid,
    eventType: 'STUDY_STREAK_MILESTONE',
    sourceModule: 'streak_engine',
    sourceRecordId: '14',
    occurredAt: '2026-12-25T09:05:00Z',
    evidence: { streakDays: 14, verified: true },
    awardXPFn: async () => {
      rpcCallsFor14 += 1;
      return null;
    },
  });
  assert.equal(rpcCallsFor14, 0);
  assert.equal(streak14.studyRpg.ok, true);
  assert.equal(streak14.hunter.awarded, true);
  assert.equal(getPendingProgressionRetries(uid).length, 0);
  assert.ok(STUDY_STREAK_MILESTONES.includes(14));

  // Habit-only 7d streak where server focus-only streak rejects with awarded=false still returns ok:true for Study RPG
  const habit7d = await emitVerifiedProgressionEvent({
    ownerUid: uid,
    eventType: 'STUDY_STREAK_MILESTONE',
    sourceModule: 'streak_engine',
    sourceRecordId: '7',
    occurredAt: '2026-12-25T09:10:00Z',
    evidence: { streakDays: 7, verified: true },
    awardXPFn: async () => ({
      awarded: false,
      alreadyAwarded: false,
      xpAdded: 0,
      previousLevel: 1,
      newLevel: 1,
      leveledUp: false,
      profile: {
        userId: uid,
        totalXP: 0,
        level: 1,
        dailyXP: 0,
        weeklyXP: 0,
        monthlyXP: 0,
        longestStreak: 0,
        currentStreak: 0,
      },
      progress: { totalXP: 0, level: 1, currentLevelXP: 0, nextLevelXP: 500, progressPercent: 0 },
      unlockedAchievements: [],
      transactions: [],
    }),
  });
  assert.equal(habit7d.studyRpg.ok, true);
  assert.equal(habit7d.studyRpg.reason, 'streak_tracked_via_real_data_sync');
  assert.equal(habit7d.hunter.awarded, true);
  assert.equal(getPendingProgressionRetries(uid).length, 0);

  // 20. Study Skill Tree completion evidence
  const xpBeforeSkills = loadHunterState(uid, '2026-12-25').academic?.academicXp ?? 0;
  const skillState1 = crossReferenceStudySkillNodes(
    uid,
    [
      {
        id: 'study-cs301-dp-1',
        title: 'Dynamic Programming',
        subjectCode: 'CS301',
        subjectName: 'Algorithms',
        status: 'completed',
        masteredTopics: 4,
        totalTopics: 4,
        unlockedAt: '2026-11-20T14:00:00Z',
      },
      {
        id: 'study-cs301-incomplete',
        title: 'Greedy',
        subjectCode: 'CS301',
        status: 'in_progress',
        masteredTopics: 1,
        totalTopics: 3,
      },
      {
        id: 'study-cs301-no-date',
        title: 'Graphs',
        subjectCode: 'CS301',
        status: 'completed',
        masteredTopics: 2,
        totalTopics: 2,
      },
    ],
    '2026-12-25'
  );
  // Adds zero extra XP (prevents double-counting topics), preserves real date & omits missing date
  assert.equal(skillState1.academic?.academicXp, xpBeforeSkills);
  const dpSkill = skillState1.academic?.unlockedMilestones.find((m) => m.id === 'study_skill_study-cs301-dp-1');
  const graphSkill = skillState1.academic?.unlockedMilestones.find((m) => m.id === 'study_skill_study-cs301-no-date');
  assert.ok(dpSkill);
  assert.equal(dpSkill?.unlockedAt, '2026-11-20T14:00:00.000Z');
  assert.ok(graphSkill);
  assert.equal(graphSkill?.unlockedAt, undefined);
  assert.equal(
    skillState1.academic?.unlockedMilestones.some((m) => m.id === 'study_skill_study-cs301-incomplete'),
    false
  );

  // 21. Transient consumer failure queues retry & retryPendingProgressionEvents recovers cleanly
  const retryUid = 'uid_retry_queue_1';
  saveGameModeSettings(retryUid, {
    gameModeEnabled: true,
    hasCompletedSetup: true,
    activeTheme: 'solo_leveling',
    immersionLevel: 'full',
    trackXpWhileOff: true,
    soundEnabled: false,
    updatedAt: new Date().toISOString(),
  });
  const failReport = await emitVerifiedProgressionEvent({
    ownerUid: retryUid,
    eventType: 'STUDY_TOPIC_COMPLETED',
    sourceModule: 'study_os',
    sourceRecordId: 'topic_net_err',
    occurredAt: '2026-12-25T15:00:00Z',
    evidence: { title: 'Red-Black Trees', verified: true },
    awardXPFn: async () => null, // network down
  });
  assert.equal(failReport.studyRpg.ok, false);
  assert.equal(failReport.hunter.ok, true);
  assert.equal(failReport.hunter.awarded, true);
  assert.equal(getPendingProgressionRetries(retryUid).length, 1);
  // Strict UID isolation: another UID sees 0 queued retries
  assert.equal(getPendingProgressionRetries(uid).length, 0);

  const recoverMock = makeMockAwardXP();
  const retrySummary = await retryPendingProgressionEvents(retryUid, {
    awardXPFn: recoverMock.fn,
  });
  assert.equal(retrySummary.attempted, 1);
  assert.equal(retrySummary.resolved, 1);
  assert.equal(retrySummary.remaining, 0);
  assert.equal(recoverMock.getCalls(), 1);
  // Hunter topic count stays 1 (never double-counted during retry!)
  assert.equal(loadHunterState(retryUid, '2026-12-25').academic?.completedTopicsCount, 1);

  // 22. Server authoritative XP verification + UI cross-navigation static contract check
  const serverDb: DatabaseSchema = {
    users: [{ id: 'u_srv', name: 'Srv', email: 'srv@example.com', avatarUrl: '', createdAt: '2026-12-01T00:00:00Z' }],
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
        id: 't_srv_1',
        userId: 'u_srv',
        subjectCode: 'OS',
        unit: 'Unit 1',
        topic: 'Scheduling',
        subtopic: 'CFS',
        theory: true,
        practice: true,
        pyq: false,
        priority: 'High',
        revisionCount: 0,
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-25T10:00:00Z',
      },
    ],
    studyRevisions: [],
    studyMistakes: [],
    gamificationProfiles: [],
    xpTransactions: [],
  };
  const srvAward = awardAuthoritativeXP(serverDb, 'u_srv', {
    eventId: 'topic_t_srv_1',
    source: 'topic_completion',
    sourceId: 't_srv_1',
  });
  assert.equal(srvAward.awarded, true);

  const repoRoot = path.resolve(import.meta.dirname, '..');
  const hunterViewSrc = fs.readFileSync(path.join(repoRoot, 'src/components/gamification/HunterSystemView.tsx'), 'utf8');
  assert.ok(
    hunterViewSrc.includes("const uid = firebaseUser?.uid || user?.id || 'usr_guest';") ||
      hunterViewSrc.includes('const uid = resolveOwnerUid(firebaseUser?.uid, user?.id);')
  );
  assert.ok(!hunterViewSrc.includes('firebaseUser?.uid ?? null'));
  assert.ok(hunterViewSrc.includes('Open Study OS →'));
  assert.ok(hunterViewSrc.includes("setCurrentTab('gamification')"));
  const modalSrc = fs.readFileSync(path.join(repoRoot, 'src/components/gamification/AchievementDetailModal.tsx'), 'utf8');
  assert.ok(modalSrc.includes('Verified Source:'));
  const questsSrc = fs.readFileSync(path.join(repoRoot, 'src/components/gamification/SystemQuestsSection.tsx'), 'utf8');
  assert.ok(questsSrc.includes("setCurrentTab('study')"));
});

test('23. Academic Tracking policy matrix: independent from Game Mode & trackXpWhileOff, defaults stay OFF', () => {
  const defaults = createDefaultGameModeSettings();
  assert.equal(defaults.gameModeEnabled, false);
  assert.equal(defaults.trackXpWhileOff, false);
  assert.equal(defaults.academicTrackingEnabled, false);

  assert.deepEqual(shouldAwardGameEvent(defaults), { recordState: false, showUiToast: false });
  assert.deepEqual(shouldTrackAcademicEvent(defaults), {
    recordAcademicStats: false,
    awardAcademicXp: false,
    recordCombatProgression: false,
    showUiToast: false,
    reason: 'academic_tracking_disabled',
  });

  // Independent Academic Tracking ON while Game Mode & trackXpWhileOff remain OFF:
  // awards Hunter Academic XP & stats ONLY, combat progression remains OFF, no UI toast.
  const academicOnly = { ...defaults, academicTrackingEnabled: true };
  assert.deepEqual(shouldAwardGameEvent(academicOnly), { recordState: false, showUiToast: false });
  assert.deepEqual(shouldTrackAcademicEvent(academicOnly), {
    recordAcademicStats: true,
    awardAcademicXp: true,
    recordCombatProgression: false,
    showUiToast: false,
    reason: 'academic_tracking_only',
  });

  // trackXpWhileOff unchanged
  const trackOff = { ...defaults, trackXpWhileOff: true };
  assert.deepEqual(shouldAwardGameEvent(trackOff), { recordState: true, showUiToast: false });
  assert.deepEqual(shouldTrackAcademicEvent(trackOff), {
    recordAcademicStats: true,
    awardAcademicXp: true,
    recordCombatProgression: true,
    showUiToast: false,
    reason: 'track_xp_while_off',
  });

  // gameModeEnabled unchanged
  const gmOn = { ...defaults, gameModeEnabled: true };
  assert.deepEqual(shouldAwardGameEvent(gmOn), { recordState: true, showUiToast: true });
  assert.deepEqual(shouldTrackAcademicEvent(gmOn), {
    recordAcademicStats: true,
    awardAcademicXp: true,
    recordCombatProgression: true,
    showUiToast: true,
    reason: 'game_mode_enabled',
  });

  assert.equal(isHunterAcademicEventType('STUDY_TOPIC_COMPLETED'), true);
  assert.equal(isHunterAcademicEventType('STUDY_TOPIC_REOPENED'), true);
  assert.equal(isHunterAcademicEventType('STUDY_REVISION_COMPLETED'), true);
  assert.equal(isHunterAcademicEventType('STUDY_GOAL_COMPLETED'), true);
  assert.equal(isHunterAcademicEventType('STUDY_SESSION_COMPLETED'), true);
  assert.equal(isHunterAcademicEventType('STUDY_STREAK_MILESTONE'), true);
  assert.equal(isHunterAcademicEventType('TASK_COMPLETED'), false);
  assert.equal(isHunterAcademicEventType('FOCUS_SESSION_COMPLETED'), false);
});

test('24. Authenticated user: academicTrackingEnabled awards Hunter Academic XP & stats without combat XP, coins, pomodoros, notifications, or duplicates', async () => {
  lsMap.clear();
  const authUid = 'uid_acad_auth_1';
  const offUid = 'uid_acad_off_1';

  // Case A: default OFF -> Hunter skips academic stats
  saveGameModeSettings(offUid, createDefaultGameModeSettings());
  const mockOff = makeMockAwardXP();
  const offReport = await emitVerifiedProgressionEvent({
    ownerUid: offUid,
    eventType: 'STUDY_TOPIC_COMPLETED',
    sourceModule: 'study_os',
    sourceRecordId: 'topic_off_1',
    occurredAt: '2026-12-25T10:00:00.000Z',
    evidence: { title: 'Graphs BFS', subjectCode: 'CS201', verified: true },
    awardXPFn: mockOff.fn,
  });
  assert.equal(offReport.studyRpg.awarded, true);
  assert.equal(offReport.hunter.ok, true);
  assert.equal(offReport.hunter.awarded, false);
  assert.equal(offReport.hunter.reason, 'academic_tracking_disabled');
  assert.equal(loadHunterState(offUid, '2026-12-25').academic?.completedTopicsCount ?? 0, 0);

  // Case B: Game Mode OFF, trackXpWhileOff OFF, academicTrackingEnabled ON
  saveGameModeSettings(authUid, {
    ...createDefaultGameModeSettings(),
    academicTrackingEnabled: true,
  });
  const mockOn = makeMockAwardXP();
  const firstReport = await emitVerifiedProgressionEvent({
    ownerUid: authUid,
    eventType: 'STUDY_TOPIC_COMPLETED',
    sourceModule: 'study_os',
    sourceRecordId: 'topic_acad_1',
    occurredAt: '2026-12-25T11:00:00.000Z',
    evidence: { title: 'Dijkstra', subjectCode: 'CS201', verified: true },
    awardXPFn: mockOn.fn,
  });
  assert.equal(firstReport.studyRpg.awarded, true);
  assert.equal(firstReport.hunter.ok, true);
  assert.equal(firstReport.hunter.awarded, true);

  const hunterAfter = loadHunterState(authUid, '2026-12-25');
  assert.equal(hunterAfter.academic?.completedTopicsCount, 1);
  assert.equal(hunterAfter.academic?.academicXp, HUNTER_ACADEMIC_REWARDS.topicCompleted);
  assert.equal(hunterAfter.academic?.academicLevel, 1);
  assert.equal(hunterAfter.academic?.unlockedMilestones.some((m) => m.id === 'acad_topics_1'), true);
  // Combat stats strictly untouched
  assert.equal(hunterAfter.xp, 0);
  assert.equal(hunterAfter.level, 1);
  assert.equal(hunterAfter.coins, 0);
  assert.equal(hunterAfter.totalPomodoros, 0);
  assert.equal(hunterAfter.notifications.length, 0);

  // Turning Academic Tracking OFF preserves previously earned academic progress
  saveGameModeSettings(authUid, {
    ...createDefaultGameModeSettings(),
    academicTrackingEnabled: false,
  });
  const preserved = loadHunterState(authUid, '2026-12-25');
  assert.equal(preserved.academic?.completedTopicsCount, 1);
  assert.equal(preserved.academic?.academicXp, HUNTER_ACADEMIC_REWARDS.topicCompleted);
  // Re-enable for remaining assertions
  saveGameModeSettings(authUid, {
    ...createDefaultGameModeSettings(),
    academicTrackingEnabled: true,
  });

  // Duplicate event must be rejected deterministically
  const dupReport = await emitVerifiedProgressionEvent({
    ownerUid: authUid,
    eventType: 'STUDY_TOPIC_COMPLETED',
    sourceModule: 'study_os',
    sourceRecordId: 'topic_acad_1',
    occurredAt: '2026-12-25T11:05:00.000Z',
    evidence: { title: 'Dijkstra', subjectCode: 'CS201', verified: true },
    awardXPFn: mockOn.fn,
  });
  assert.equal(dupReport.studyRpg.duplicate, true);
  assert.equal(dupReport.hunter.duplicate, true);
  assert.equal(loadHunterState(authUid, '2026-12-25').academic?.completedTopicsCount, 1);
  assert.equal(
    loadHunterState(authUid, '2026-12-25').academic?.academicXp,
    HUNTER_ACADEMIC_REWARDS.topicCompleted
  );

  // Reopening topic never grants negative or duplicate XP
  const reopenReport = await emitVerifiedProgressionEvent({
    ownerUid: authUid,
    eventType: 'STUDY_TOPIC_REOPENED',
    sourceModule: 'study_os',
    sourceRecordId: 'topic_acad_1',
    occurredAt: '2026-12-25T11:10:00.000Z',
    evidence: { title: 'Dijkstra', subjectCode: 'CS201', verified: true },
    awardXPFn: mockOn.fn,
  });
  assert.equal(reopenReport.hunter.awarded, false);
  assert.equal(reopenReport.hunter.reason, 'topic_reopened_no_reward');
  assert.equal(
    loadHunterState(authUid, '2026-12-25').academic?.academicXp,
    HUNTER_ACADEMIC_REWARDS.topicCompleted
  );

  // Non-academic TASK_COMPLETED must NOT bypass Game Mode / trackXpWhileOff gating
  const taskReport = await emitVerifiedProgressionEvent({
    ownerUid: authUid,
    eventType: 'TASK_COMPLETED',
    sourceModule: 'tasks',
    sourceRecordId: 'task_gated_1',
    occurredAt: '2026-12-25T11:15:00.000Z',
    evidence: { title: 'Read chapter', verified: true },
    awardXPFn: mockOn.fn,
  });
  assert.equal(taskReport.hunter.ok, true);
  assert.equal(taskReport.hunter.awarded, false);
  assert.equal(taskReport.hunter.reason, 'game_mode_tracking_disabled');
});

test('25. Guest user isolation, Game Mode ON / trackXpWhileOff preservation, and unified owner UID contract', async () => {
  lsMap.clear();
  const guestUid = 'usr_guest';
  const authUid = 'uid_separate_auth';
  saveGameModeSettings(guestUid, {
    ...createDefaultGameModeSettings(),
    academicTrackingEnabled: true,
  });
  saveGameModeSettings(authUid, {
    ...createDefaultGameModeSettings(),
    trackXpWhileOff: true,
  });

  const guestMock = makeMockAwardXP();
  const guestReport = await emitVerifiedProgressionEvent({
    ownerUid: guestUid,
    eventType: 'STUDY_TOPIC_COMPLETED',
    sourceModule: 'study_os',
    sourceRecordId: 'topic_guest_1',
    occurredAt: '2026-12-25T12:00:00.000Z',
    evidence: { title: 'Guest Topic', subjectCode: 'GEN101', verified: true },
    awardXPFn: guestMock.fn,
  });
  assert.equal(guestReport.hunter.awarded, true);
  assert.equal(loadHunterState(guestUid, '2026-12-25').academic?.completedTopicsCount, 1);
  assert.equal(
    loadHunterState(guestUid, '2026-12-25').academic?.academicXp,
    HUNTER_ACADEMIC_REWARDS.topicCompleted
  );
  // Authenticated user unaffected by guest event
  assert.equal(loadHunterState(authUid, '2026-12-25').academic?.completedTopicsCount ?? 0, 0);

  // trackXpWhileOff still awards Hunter Academic XP silently
  const authMock = makeMockAwardXP();
  const trackOffReport = await emitVerifiedProgressionEvent({
    ownerUid: authUid,
    eventType: 'STUDY_TOPIC_COMPLETED',
    sourceModule: 'study_os',
    sourceRecordId: 'topic_auth_trackoff',
    occurredAt: '2026-12-25T12:10:00.000Z',
    evidence: { title: 'Track Off Topic', subjectCode: 'CS401', verified: true },
    awardXPFn: authMock.fn,
  });
  assert.equal(trackOffReport.hunter.awarded, true);
  assert.equal(
    loadHunterState(authUid, '2026-12-25').academic?.academicXp,
    HUNTER_ACADEMIC_REWARDS.topicCompleted
  );
  assert.equal(loadHunterState(authUid, '2026-12-25').notifications.length, 0);

  // Central resolveOwnerUid precedence check
  assert.equal(resolveOwnerUid('fb_123', 'usr_999'), 'fb_123');
  assert.equal(resolveOwnerUid(null, 'usr_999'), 'usr_999');
  assert.equal(resolveOwnerUid('', '  '), 'usr_guest');
  assert.equal(resolveOwnerUid(undefined, undefined), 'usr_guest');

  // Static contract check: all emitters & views preserve consistent owner UID resolution
  const repoRoot = path.resolve(import.meta.dirname, '..');
  const unifiedUidFiles = [
    'src/components/gamification/HunterSystemView.tsx',
    'src/components/gamification/GamificationHubView.tsx',
    'src/components/tasks/TaskManager.tsx',
    'src/components/study/StudyView.tsx',
    'src/components/common/CommandCenter.tsx',
    'src/features/gamification/gameMode/GameModeToggle.tsx',
    'src/features/gamification/gameMode/FocusAuraOverlay.tsx',
    'src/components/gamification/SystemQuestsSection.tsx',
    'src/features/gamification/systemPopup/SystemQuestPopup.tsx',
  ];
  for (const rel of unifiedUidFiles) {
    const content = fs.readFileSync(path.join(repoRoot, rel), 'utf8');
    assert.ok(
      content.includes("firebaseUser?.uid || user?.id || 'usr_guest'") ||
        content.includes('resolveOwnerUid(firebaseUser?.uid, user?.id)'),
      `${rel} must use consistent owner UID resolution`
    );
    assert.ok(
      !content.includes('firebaseUser?.uid ?? null'),
      `${rel} must not fall back to bare firebaseUser?.uid ?? null`
    );
  }

  // Static check: UI controls & Game Mode OFF academic panel exist
  const toggleSrc = fs.readFileSync(
    path.join(repoRoot, 'src/features/gamification/gameMode/GameModeToggle.tsx'),
    'utf8'
  );
  assert.ok(toggleSrc.includes('ACADEMIC TRACKING'));
  assert.ok(toggleSrc.includes('academicTrackingEnabled'));
  const hunterViewSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/gamification/HunterSystemView.tsx'),
    'utf8'
  );
  assert.ok(hunterViewSrc.includes('HunterAcademicProgressPanel'));
  assert.ok(hunterViewSrc.includes('Enable Academic Tracking'));
});

test('26. Focus session verification & academic-only STUDY_SESSION_COMPLETED isolation', async () => {
  lsMap.clear();
  const uid = 'uid_focus_acad';
  saveGameModeSettings(uid, {
    ...createDefaultGameModeSettings(),
    academicTrackingEnabled: true,
  });

  // Canonical verifier accepts valid live/stopwatch/recovery work sessions only
  assert.equal(
    verifyFocusCompletionEvidence({
      sessionId: 'fs_ok_1',
      mode: 'work',
      status: 'completed',
      endReason: 'completed',
      source: 'live_timer',
    }).valid,
    true
  );
  assert.equal(
    verifyFocusCompletionEvidence({
      sessionId: 'fs_brk',
      mode: 'break',
      status: 'completed',
      endReason: 'completed',
      source: 'live_timer',
    }).valid,
    false
  );
  assert.equal(
    verifyFocusCompletionEvidence({
      sessionId: 'fs_int',
      mode: 'work',
      status: 'interrupted',
      endReason: 'cancelled',
      source: 'live_timer',
    }).valid,
    false
  );
  assert.equal(
    verifyFocusCompletionEvidence({
      sessionId: 'fs_man',
      mode: 'work',
      status: 'completed',
      endReason: 'completed',
      source: 'manual',
    }).valid,
    false
  );

  // Valid Study session increments academic session count & awards Hunter Academic XP (zero combat XP/coins/pomodoros)
  const studySessReport = await emitVerifiedProgressionEvent({
    ownerUid: uid,
    eventType: 'STUDY_SESSION_COMPLETED',
    sourceModule: 'focus_lab',
    sourceRecordId: 'fs_study_1',
    occurredAt: '2026-12-25T13:00:00.000Z',
    evidence: {
      title: 'DSA Deep Study',
      subjectCode: 'CS301',
      durationMinutes: 25,
      verified: true,
    },
    awardXPFn: makeMockAwardXP().fn,
  });
  assert.equal(studySessReport.hunter.awarded, true);
  const afterStudySess = loadHunterState(uid, '2026-12-25');
  assert.equal(afterStudySess.academic?.studySessionsCount, 1);
  assert.equal(afterStudySess.academic?.academicXp, HUNTER_ACADEMIC_REWARDS.studySessionCompleted);
  assert.equal(afterStudySess.xp, 0);
  assert.equal(afterStudySess.coins, 0);
  assert.equal(afterStudySess.totalPomodoros, 0);

  // Duplicate session rejected
  const dupSess = await emitVerifiedProgressionEvent({
    ownerUid: uid,
    eventType: 'STUDY_SESSION_COMPLETED',
    sourceModule: 'focus_lab',
    sourceRecordId: 'fs_study_1',
    occurredAt: '2026-12-25T13:00:00.000Z',
    evidence: {
      title: 'DSA Deep Study',
      subjectCode: 'CS301',
      durationMinutes: 25,
      verified: true,
    },
    awardXPFn: makeMockAwardXP().fn,
  });
  assert.equal(dupSess.hunter.duplicate, true);
  assert.equal(loadHunterState(uid, '2026-12-25').academic?.studySessionsCount, 1);

  // General non-study work session without subjectCode/topicId/studyActivityType excluded
  const generalSess = await emitVerifiedProgressionEvent({
    ownerUid: uid,
    eventType: 'STUDY_SESSION_COMPLETED',
    sourceModule: 'focus_lab',
    sourceRecordId: 'fs_general_1',
    occurredAt: '2026-12-25T13:30:00.000Z',
    evidence: {
      title: 'Inbox cleanup',
      durationMinutes: 25,
      verified: true,
    },
    awardXPFn: makeMockAwardXP().fn,
  });
  assert.equal(generalSess.hunter.awarded, false);
  assert.equal(generalSess.hunter.reason, 'insufficient_study_session_evidence');
  assert.equal(loadHunterState(uid, '2026-12-25').academic?.studySessionsCount, 1);
});

test('27. Historical Academic Progress Import: preview, missing-date honesty, idempotency, resume & UID isolation', () => {
  lsMap.clear();
  const uidA = 'uid_hist_a';
  const uidB = 'uid_hist_b';

  const sampleTopics: StudyTopicImportCandidate[] = [
    {
      id: 't_done_dated',
      subjectCode: 'CS101',
      topic: 'Arrays',
      subtopic: 'Two Pointers',
      theory: true,
      practice: true,
      createdAt: '2026-10-01T00:00:00.000Z',
      updatedAt: '2026-10-05T00:00:00.000Z',
      completedAt: '2026-10-05T10:00:00.000Z',
    },
    {
      id: 't_done_undated',
      subjectCode: 'CS101',
      topic: 'Sorting',
      subtopic: 'Merge Sort',
      theory: true,
      practice: true,
      createdAt: '2026-10-02T00:00:00.000Z',
      updatedAt: '2026-10-06T00:00:00.000Z',
    },
    {
      id: 't_incomplete',
      subjectCode: 'CS101',
      topic: 'Trees',
      subtopic: 'AVL',
      theory: true,
      practice: false,
      createdAt: '2026-10-03T00:00:00.000Z',
      updatedAt: '2026-10-07T00:00:00.000Z',
    },
    {
      id: 't_deleted',
      subjectCode: 'CS101',
      topic: 'Old',
      subtopic: 'Deleted',
      theory: true,
      practice: true,
      createdAt: '2026-09-01T00:00:00.000Z',
      updatedAt: '2026-09-02T00:00:00.000Z',
      deletedAt: '2026-09-10T00:00:00.000Z',
    },
  ];

  const preview = previewHistoricalAcademicImport(uidA, sampleTopics, 'UTC');
  assert.equal(preview.totalTopicsReviewed, 4);
  assert.equal(preview.completedTopicsCount, 2);
  assert.equal(preview.eligibleCount, 2);
  assert.equal(preview.skippedIncompleteCount, 2);
  assert.equal(preview.withTrustworthyDatesCount, 1);
  assert.equal(preview.withMissingDatesCount, 1);
  assert.equal(preview.expectedHunterAcademicXp, 2 * HUNTER_ACADEMIC_REWARDS.topicCompleted);

  // Resumable import: first batch imports 1 topic
  const batch1 = applyHistoricalAcademicImport(uidA, sampleTopics, {
    timezone: 'UTC',
    maxBatchSize: 1,
    importedAt: '2026-12-25T14:00:00.000Z',
  });
  assert.equal(batch1.importedCount, 1);
  assert.equal(batch1.remainingCount, 1);
  assert.equal(batch1.completed, false);
  assert.equal(batch1.withTrustworthyDatesCount, 1);
  assert.equal(batch1.state.academic?.completedTopicsCount, 1);
  assert.equal(batch1.state.academic?.unlockedMilestones[0]?.unlockedAt, '2026-10-05T10:00:00.000Z');
  // Combat stats untouched
  assert.equal(batch1.state.xp, 0);
  assert.equal(batch1.state.coins, 0);
  assert.equal(batch1.state.totalPomodoros, 0);

  // Resume second batch imports remaining undated topic without fabricating unlockedAt
  const batch2 = applyHistoricalAcademicImport(uidA, sampleTopics, {
    timezone: 'UTC',
    maxBatchSize: 5,
    importedAt: '2026-12-25T14:05:00.000Z',
  });
  assert.equal(batch2.importedCount, 1);
  assert.equal(batch2.remainingCount, 0);
  assert.equal(batch2.completed, true);
  assert.equal(batch2.withMissingDatesCount, 1);
  assert.equal(batch2.state.academic?.completedTopicsCount, 2);
  assert.equal(
    batch2.state.academic?.academicXp,
    2 * HUNTER_ACADEMIC_REWARDS.topicCompleted
  );

  // Repeating import is a strict no-op (zero duplicate XP)
  const repeat = applyHistoricalAcademicImport(uidA, sampleTopics, { timezone: 'UTC' });
  assert.equal(repeat.importedCount, 0);
  assert.equal(repeat.awardedAcademicXp, 0);
  assert.equal(repeat.skippedAlreadyImportedCount, 2);

  // Strict UID isolation: User B sees 0 imported topics
  assert.equal(loadHunterState(uidB, '2026-12-25').academic?.completedTopicsCount ?? 0, 0);
  assert.equal(previewHistoricalAcademicImport(uidB, sampleTopics, 'UTC').eligibleCount, 2);
});

test('28. Unified Academic Panel visibility (Game Mode ON & OFF), no duplicate card, and distinct top-bar badges', () => {
  const repoRoot = path.resolve(import.meta.dirname, '..');
  const hunterViewSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/gamification/HunterSystemView.tsx'),
    'utf8'
  );
  // Both Game Mode OFF (academic tracking ON) and Game Mode ON render HunterAcademicProgressPanel
  const panelOccurrences = hunterViewSrc.split('<HunterAcademicProgressPanel').length - 1;
  assert.equal(panelOccurrences, 2, 'Expected HunterAcademicProgressPanel in both OFF and ON branches');
  // Old duplicate inline card must be gone
  assert.equal(
    hunterViewSrc.includes('Academic Progression Layer (Separate XP Pool)'),
    false,
    'Old duplicate inline academic card must be removed'
  );

  // Top bar shows distinct Combat & Academic indicators and reacts to PROGRESSION_UPDATED_EVENT
  const toggleSrc = fs.readFileSync(
    path.join(repoRoot, 'src/features/gamification/gameMode/GameModeToggle.tsx'),
    'utf8'
  );
  assert.ok(toggleSrc.includes('Acad Lv.'));
  assert.ok(toggleSrc.includes('PROGRESSION_UPDATED_EVENT'));

  // Panel contains topic-level preview, import summary, and all-imported state
  const panelSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/gamification/HunterAcademicProgressPanel.tsx'),
    'utf8'
  );
  assert.ok(panelSrc.includes('Topic Preview'));
  assert.ok(panelSrc.includes('All Eligible Imported'));
  assert.ok(panelSrc.includes('Skipped duplicates:'));
});
