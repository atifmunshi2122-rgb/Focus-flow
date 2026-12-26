import test from 'node:test';
import assert from 'node:assert/strict';

import {
  getTotalXPForLevel,
  getXPForLevelGap,
} from '../src/features/gamification/xp-calculator.ts';
import {
  applyUnifiedActivityOnce,
  calculateUnifiedLevelProgress,
  createDefaultUnifiedCharacterProgress,
  getUnifiedTotalXpForLevel,
  getUnifiedXpForLevelGap,
  recordPromotionTrialCompletion,
  resolveUnifiedRankStage,
  UNIFIED_RANK_STAGES,
} from '../src/features/gamification/unified/unifiedRpgEngine.ts';
import { buildUnifiedMigrationPreview } from '../src/features/gamification/unified/unifiedMigrationPreview.ts';
import {
  loadUnifiedCharacterProgress,
  mapVerifiedEventToUnifiedEvent,
  recordUnifiedShadowEvent,
  setUnifiedRpgEnabled,
} from '../src/features/gamification/unified/unifiedRpgStore.ts';
import { emitVerifiedProgressionEvent } from '../src/features/gamification/progressionDispatcher.ts';

const lsMap = new Map<string, string>();
if (typeof globalThis.localStorage === 'undefined') {
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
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
    configurable: true,
  });
}

test('1. Option A XP curve matches legacy Study RPG Lv 1..10 verbatim & scales monotonically to infinite levels', () => {
  for (let lv = 1; lv <= 10; lv++) {
    assert.equal(getUnifiedTotalXpForLevel(lv), getTotalXPForLevel(lv));
    assert.equal(getUnifiedXpForLevelGap(lv), getXPForLevelGap(lv));
  }
  assert.equal(getUnifiedTotalXpForLevel(10), 13_500);
  assert.equal(getUnifiedXpForLevelGap(10), 2_750);
  assert.equal(getUnifiedTotalXpForLevel(11), 16_250);

  // Much gentler than legacy quadratic curve at high levels (achievable multi-year curve)
  assert.ok(getUnifiedTotalXpForLevel(251) < getTotalXPForLevel(251));

  // Monotonically increasing up to Level 400 with no overflow
  let prevGap = 0;
  for (let lv = 1; lv <= 400; lv++) {
    const gap = getUnifiedXpForLevelGap(lv);
    assert.ok(gap > prevGap, `Gap must strictly increase at level ${lv}`);
    assert.ok(Number.isSafeInteger(getUnifiedTotalXpForLevel(lv)));
    prevGap = gap;
  }

  // Round-trip boundary check
  const atLv10 = calculateUnifiedLevelProgress(13_500);
  assert.equal(atLv10.overallLevel, 10);
  assert.equal(atLv10.currentLevelXp, 0);
  const atLv251 = calculateUnifiedLevelProgress(getUnifiedTotalXpForLevel(251));
  assert.equal(atLv251.overallLevel, 251);
});

test('2. Canonical 21-stage Rank ladder enforces Level + Academic + Combat + Promotion Trial gates', () => {
  assert.equal(UNIFIED_RANK_STAGES.length, 21);
  assert.equal(UNIFIED_RANK_STAGES[0].id, 'E_MINUS');
  assert.equal(UNIFIED_RANK_STAGES[20].id, 'MONARCH_III');

  // High Level alone cannot bypass branch milestones or E+ -> D- Promotion Trial
  const highLevelNoBranch = {
    ...createDefaultUnifiedCharacterProgress('uid_1'),
    overallXp: getUnifiedTotalXpForLevel(20),
    overallLevel: 20,
  };
  assert.equal(resolveUnifiedRankStage(highLevelNoBranch).stage.id, 'E_MINUS');

  // Meeting E+ stats stops at E_PLUS until trial is completed
  const readyForTrial = {
    ...highLevelNoBranch,
    branchStats: {
      academic: { topicsMastered: 15, revisionsCompleted: 0, goalsCompleted: 0, studySessionsCompleted: 0 },
      combat: { verifiedFocusSessions: 15, verifiedFocusMinutes: 375, tasksCompleted: 0, habitsCompleted: 0, streakMilestones: 0 },
    },
  };
  const beforeTrial = resolveUnifiedRankStage(readyForTrial);
  assert.equal(beforeTrial.stage.id, 'E_PLUS');
  assert.equal(beforeTrial.eligibleForNextTrial, true);

  const afterTrial = recordPromotionTrialCompletion(readyForTrial, 'E_PLUS');
  assert.equal(afterTrial.currentStageId, 'D_MINUS');
  assert.equal(afterTrial.overallXp, readyForTrial.overallXp);
});

test('3. applyUnifiedActivityOnce awards Overall XP once, isolates branches, blocks reopen/duplicate/mismatch', () => {
  let state = createDefaultUnifiedCharacterProgress('uid_hero');

  // Unverified & owner mismatch rejected
  const unverified = applyUnifiedActivityOnce(state, {
    eventId: 'evt_bad_1',
    sourceKey: 'topic:t1',
    ownerUid: 'uid_hero',
    type: 'STUDY_TOPIC_MASTERED',
    sourceRecordId: 't1',
    occurredAt: '2026-12-25T10:00:00.000Z',
    verified: false,
  });
  assert.equal(unverified.status, 'ineligible');

  const wrongOwner = applyUnifiedActivityOnce(state, {
    eventId: 'evt_bad_2',
    sourceKey: 'topic:t1',
    ownerUid: 'uid_other',
    type: 'STUDY_TOPIC_MASTERED',
    sourceRecordId: 't1',
    occurredAt: '2026-12-25T10:00:00.000Z',
    verified: true,
  });
  assert.equal(wrongOwner.status, 'ineligible');

  // Topic mastery updates Academic ONLY (never Combat)
  const topic1 = applyUnifiedActivityOnce(state, {
    eventId: 'evt_topic_1',
    sourceKey: 'topic:t1',
    ownerUid: 'uid_hero',
    type: 'STUDY_TOPIC_MASTERED',
    sourceRecordId: 't1',
    occurredAt: '2026-12-25T10:00:00.000Z',
    verified: true,
  });
  assert.equal(topic1.status, 'applied');
  assert.equal(topic1.xpAwarded, 60);
  state = topic1.state;
  assert.equal(state.branchStats.academic.topicsMastered, 1);
  assert.equal(state.branchStats.combat.verifiedFocusSessions, 0);

  // Reopen awards 0 XP and never demotes
  const reopen = applyUnifiedActivityOnce(state, {
    eventId: 'evt_reopen_1',
    sourceKey: 'topic_reopen:t1',
    ownerUid: 'uid_hero',
    type: 'STUDY_TOPIC_REOPENED',
    sourceRecordId: 't1',
    occurredAt: '2026-12-25T10:05:00.000Z',
    verified: true,
  });
  assert.equal(reopen.status, 'applied');
  assert.equal(reopen.xpAwarded, 0);
  assert.equal(reopen.state.overallXp, 60);

  // Different eventId (e.g. reopen + recomplete or import vs live) with SAME sourceKey is blocked
  const dupSource = applyUnifiedActivityOnce(reopen.state, {
    eventId: 'evt_topic_recomplete_different_id',
    sourceKey: 'topic:t1',
    ownerUid: 'uid_hero',
    type: 'STUDY_TOPIC_MASTERED',
    sourceRecordId: 't1',
    occurredAt: '2026-12-25T10:10:00.000Z',
    verified: true,
  });
  assert.equal(dupSource.status, 'duplicate');
  assert.equal(dupSource.reason, 'duplicate_lifetime_source_key');
  assert.equal(dupSource.state.overallXp, 60);

  // Focus session updates Combat ONLY (never Academic)
  const focus = applyUnifiedActivityOnce(state, {
    eventId: 'evt_focus_1',
    sourceKey: 'focus:f1',
    ownerUid: 'uid_hero',
    type: 'VERIFIED_FOCUS_SESSION_COMPLETED',
    sourceRecordId: 'f1',
    occurredAt: '2026-12-25T11:00:00.000Z',
    verified: true,
    metadata: { durationMinutes: 25 },
  });
  assert.equal(focus.status, 'applied');
  assert.equal(focus.xpAwarded, 20);
  assert.equal(focus.state.branchStats.combat.verifiedFocusSessions, 1);
  assert.equal(focus.state.branchStats.combat.verifiedFocusMinutes, 25);
  assert.equal(focus.state.branchStats.academic.topicsMastered, 1);
});

test('4. Read-only migration preview preserves Lv 10 baseline, rejects naive sum & deduplicates overlaps', () => {
  const preview = buildUnifiedMigrationPreview({
    ownerUid: 'uid_migrate_1',
    studyRpg: {
      totalXp: 13_500,
      level: 10,
      completedTopicIds: ['t1', 't2', 't3'],
      completedGoalIds: ['g1'],
      completedTaskIds: ['k1', 'k2'],
      completedFocusSessionIds: ['f1', 'f2'],
      revisionCount: 4,
    },
    hunterCombat: {
      exp: 4_000,
      level: 7,
      coins: 250,
      totalPomodoros: 12,
      verifiedFocusMinutes: 300,
      completedFocusSessionIds: ['f2', 'f3'],
    },
    hunterAcademic: {
      academicXp: 1_200,
      academicLevel: 4,
      completedTopicIds: ['t2', 't3', 't4'],
      completedGoalIds: ['g1'],
      revisionsCompleted: 2,
    },
  });

  assert.equal(preview.writePerformed, false);
  assert.equal(preview.requiresApproval, true);
  assert.equal(preview.authoritativeBaselineXp, 13_500);
  assert.equal(preview.authoritativeBaselineLevel, 10);
  assert.equal(preview.naiveSumXpWarning, 18_700);
  assert.equal(preview.overlappingTopicCount, 2); // t2, t3
  assert.equal(preview.overlappingFocusSessionCount, 1); // f2
  assert.equal(preview.retroactiveSkillPoints, 5); // floor(10 / 2)
  assert.equal(preview.proposedBranchStats.academic.topicsMastered, 4); // t1..t4 deduplicated
  assert.equal(preview.proposedBranchStats.combat.verifiedFocusSessions, 3); // f1..f3 only (unverified totalPomodoros=12 excluded)
  assert.ok(preview.discrepancies.length >= 3);
});

test('5. Phase 2B shadow bridge: no-op when flag OFF, awards once & isolates UIDs when flag ON', async () => {
  lsMap.clear();
  const uidA = 'uid_shadow_a';
  const uidB = 'uid_shadow_b';

  // Default feature flag is FALSE -> shadow event is strict no-op
  assert.equal(loadUnifiedCharacterProgress(uidA).unifiedRpgEnabled, false);
  const noopRes = recordUnifiedShadowEvent({
    eventId: 'study_topic_completed_uid_shadow_a_t1',
    ownerUid: uidA,
    eventType: 'STUDY_TOPIC_COMPLETED',
    sourceModule: 'study_os',
    sourceRecordId: 't1',
    occurredAt: '2026-12-25T12:00:00.000Z',
    evidence: { title: 'Graphs', verified: true },
    schemaVersion: 1,
  });
  assert.equal(noopRes, null);
  assert.equal(loadUnifiedCharacterProgress(uidA).overallXp, 0);

  // Enable flag for uidA only
  setUnifiedRpgEnabled(uidA, true);

  // Canonical sourceKey mapping check
  const mapped = mapVerifiedEventToUnifiedEvent({
    eventId: 'study_topic_completed_uid_shadow_a_t_dp',
    ownerUid: uidA,
    eventType: 'STUDY_TOPIC_COMPLETED',
    sourceModule: 'study_os',
    sourceRecordId: 't_dp',
    occurredAt: '2026-12-25T12:00:00.000Z',
    evidence: { title: 'DP', verified: true },
    schemaVersion: 1,
  });
  assert.equal(mapped?.sourceKey, 'topic:t_dp');

  // Emit through real progressionDispatcher twice -> Unified shadow store awards ONCE
  await emitVerifiedProgressionEvent({
    ownerUid: uidA,
    eventType: 'STUDY_TOPIC_COMPLETED',
    sourceModule: 'study_os',
    sourceRecordId: 't_dp',
    occurredAt: '2026-12-25T12:00:00.000Z',
    evidence: { title: 'DP', verified: true },
    awardXPFn: async () => null,
  });
  await emitVerifiedProgressionEvent({
    ownerUid: uidA,
    eventType: 'STUDY_TOPIC_COMPLETED',
    sourceModule: 'study_os',
    sourceRecordId: 't_dp',
    occurredAt: '2026-12-25T12:05:00.000Z',
    evidence: { title: 'DP', verified: true },
    awardXPFn: async () => null,
  });

  const stateA = loadUnifiedCharacterProgress(uidA);
  assert.equal(stateA.overallXp, 60);
  assert.equal(stateA.branchStats.academic.topicsMastered, 1);

  // UID isolation: uidB remains untouched
  const stateB = loadUnifiedCharacterProgress(uidB);
  assert.equal(stateB.unifiedRpgEnabled, false);
  assert.equal(stateB.overallXp, 0);
});
