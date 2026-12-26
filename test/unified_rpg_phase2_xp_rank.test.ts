import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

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

import type { DatabaseSchema } from '../server/db.ts';
import { awardAuthoritativeXP } from '../server/gamificationService.ts';
import {
  clearMemoryUnifiedStatesForTests,
  loadUnifiedServerState,
  recordServerUnifiedEvent,
  syncLegacyAwardIntoUnifiedState,
} from '../server/unifiedRpgServerService.ts';
import {
  STREAK_REWARDS,
  UNIFIED_EXTRA_XP_REWARDS,
  XP_REWARDS,
} from '../src/features/gamification/reward-config.ts';
import { calculateFocusSessionXP } from '../src/features/gamification/xp-calculator.ts';
import {
  UNIFIED_RANK_STAGES,
  resolveUnifiedActivityPolicy,
} from '../src/features/gamification/unified/unifiedRpgEngine.ts';
import {
  UNIFIED_THEME_PRESENTATION,
  resolveUnifiedStageArtwork,
} from '../src/features/gamification/unified/unifiedSystemsEngine.ts';
import {
  getUnifiedRpgViewModel,
  loadCachedAuthoritativeStudyXp,
  saveCachedAuthoritativeStudyXp,
} from '../src/features/gamification/unified/unifiedRpgViewModel.ts';
import { createDefaultHunterState } from '../src/features/gamification/hunterSystemEngine.ts';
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

test('Phase 2.1: all XP reward values resolve strictly from shared reward-config & xp-calculator (zero inline drift)', () => {
  const base = {
    eventId: 'evt_policy',
    sourceKey: 'k',
    ownerUid: 'u1',
    sourceRecordId: 's1',
    occurredAt: '2026-12-26T10:00:00.000Z',
    verified: true,
  };

  assert.equal(
    resolveUnifiedActivityPolicy({ ...base, type: 'STUDY_TOPIC_MASTERED' })?.overallXp,
    XP_REWARDS.topic_completion
  );
  assert.equal(
    resolveUnifiedActivityPolicy({ ...base, type: 'STUDY_GOAL_COMPLETED' })?.overallXp,
    XP_REWARDS.daily_goal
  );
  assert.equal(
    resolveUnifiedActivityPolicy({ ...base, type: 'TASK_COMPLETED' })?.overallXp,
    XP_REWARDS.task_completion
  );
  assert.equal(
    resolveUnifiedActivityPolicy({ ...base, type: 'ACHIEVEMENT_UNLOCKED' })?.overallXp,
    XP_REWARDS.achievement
  );
  assert.equal(
    resolveUnifiedActivityPolicy({ ...base, type: 'STUDY_REVISION_COMPLETED' })?.overallXp,
    UNIFIED_EXTRA_XP_REWARDS.study_revision
  );
  assert.equal(
    resolveUnifiedActivityPolicy({ ...base, type: 'HABIT_COMPLETED' })?.overallXp,
    UNIFIED_EXTRA_XP_REWARDS.habit_completion
  );
  assert.equal(
    resolveUnifiedActivityPolicy({
      ...base,
      type: 'VERIFIED_FOCUS_SESSION_COMPLETED',
      metadata: { durationMinutes: 30 },
    })?.overallXp,
    calculateFocusSessionXP(30)
  );
  for (const days of [3, 7, 30]) {
    assert.equal(
      resolveUnifiedActivityPolicy({
        ...base,
        type: 'STREAK_MILESTONE_REACHED',
        metadata: { streakDays: days },
      })?.overallXp,
      STREAK_REWARDS[days]
    );
  }
});

test('Phase 2.2: concurrent legacy award + mirror + unified-event with distinct eventIds awards exact 1x XP & 1x branch stat', async () => {
  clearMemoryUnifiedStatesForTests();
  const db = makeEmptyDb();
  const uid = 'guest_p2_zero_double';

  (db.studyTopics as unknown as Array<Record<string, unknown>>).push({
    id: 'top_p2_1',
    userId: uid,
    subjectId: 's1',
    topic: 'Trees',
    subtopic: 'AVL',
    theory: true,
    practice: true,
    status: 'mastered',
    revisionCount: 0,
    deletedAt: null,
  });

  // Prime empty baseline BEFORE topic completion so baseline doesn't swallow the new topic
  const dbBefore = makeEmptyDb();
  await loadUnifiedServerState(dbBefore, uid);

  const awardRes = awardAuthoritativeXP(db, uid, {
    eventId: 'topic_top_p2_1',
    source: 'topic_completion',
    sourceId: 'top_p2_1',
  });
  assert.equal(awardRes.awarded, true);
  assert.ok(awardRes.xpAdded >= 30);
  const authoritativeTotal = awardRes.profile.totalXP;

  await syncLegacyAwardIntoUnifiedState(db, uid, {
    eventId: 'topic_top_p2_1',
    source: 'topic_completion',
    sourceId: 'top_p2_1',
    authoritativeTotalXp: authoritativeTotal,
  });

  // Racing /gamification/unified-event with DIFFERENT eventId for same topic MUST deduplicate
  const racingRes = await recordServerUnifiedEvent(db, uid, {
    eventId: 'study_topic_completed_alt_evt',
    sourceKey: 'topic:top_p2_1',
    ownerUid: uid,
    type: 'STUDY_TOPIC_MASTERED',
    sourceRecordId: 'top_p2_1',
    occurredAt: '2026-12-26T10:00:00.000Z',
    verified: false,
  });
  assert.equal(racingRes.status, 'duplicate');
  assert.equal(racingRes.xpAwarded, 0);
  assert.equal(racingRes.profile.overallXp, authoritativeTotal);
  assert.equal(racingRes.profile.branchStats.academic.topicsMastered, 1);
});

test('Phase 2.3: server rank authority overrides higher local Hunter counters & stale cache guard permits only server correction', () => {
  lsMap.clear();
  const uid = 'uid_p2_auth_rank';

  // Local non-authoritative lower write blocked; explicit server correction allowed
  saveCachedAuthoritativeStudyXp(uid, 5000);
  saveCachedAuthoritativeStudyXp(uid, 1200);
  assert.equal(loadCachedAuthoritativeStudyXp(uid), 5000);
  saveCachedAuthoritativeStudyXp(uid, 1200, { allowLowerServerCorrection: true });
  assert.equal(loadCachedAuthoritativeStudyXp(uid), 1200);

  const inflatedLocalHunter = createDefaultHunterState(uid);
  inflatedLocalHunter.totalPomodoros = 999;
  inflatedLocalHunter.coins = 9999;
  if (inflatedLocalHunter.academic) {
    inflatedLocalHunter.academic.completedTopicsCount = 500;
  }

  const serverSnapshot: UnifiedServerHydrationSnapshot = {
    ownerUid: uid,
    timezone: 'Asia/Kolkata',
    overallXp: 1200,
    overallLevel: 2,
    currentLevelXp: 700,
    levelXpRequired: 750,
    progressPercent: 93.3,
    rankStageId: 'E_MINUS',
    rankTierId: 'E',
    rankStageOrder: 1,
    skillPointsTotal: 1,
    skillPointsSpent: 0,
    skillPointsAvailable: 1,
    eligibleForNextTrial: false,
    isMaxRankStage: false,
    nextStageRequirements: {
      stageId: 'E',
      tierId: 'E',
      stageOrder: 2,
      defaultLabel: 'E',
      minLevel: 4,
      levelsRemaining: 2,
      minAcademicCount: 2,
      academicCurrent: 1,
      academicRemaining: 1,
      minCombatCount: 2,
      combatCurrent: 0,
      combatRemaining: 2,
      trialRequired: false,
      eligibleForTrial: false,
    },
    branchStats: {
      academic: { topicsMastered: 1, revisionsCompleted: 0, goalsCompleted: 0, studySessionsCompleted: 0 },
      combat: { verifiedFocusSessions: 0, verifiedFocusMinutes: 0, tasksCompleted: 0, habitsCompleted: 0, streakMilestones: 0 },
    },
    wallet: {
      balance: 40,
      totalEarned: 40,
      totalSpent: 0,
      migratedLegacyCoins: 0,
      legacyCoinsMigrated: false,
      ownedItemIds: [],
    },
    quests: {},
    inventory: { ownedItemIds: [], equippedBySlot: {} },
    updatedAt: '2026-12-26T10:00:00.000Z',
  };

  const vm = getUnifiedRpgViewModel({
    uid,
    worldId: 'solo_leveling',
    hunterState: inflatedLocalHunter,
    serverSnapshot,
  });

  assert.equal(vm.sourceAuthority, 'server_unified_rpg');
  assert.equal(vm.overallXp, 1200);
  assert.equal(vm.overallLevel, 2);
  assert.equal(vm.rankStageId, 'E_MINUS');
  assert.equal(vm.coins, 40);
  assert.equal(vm.academic.topicsMastered, 1);
  // Level XP % and Rank promotion % remain distinct metrics
  assert.notEqual(vm.progressPercent, vm.rankPromotionPercent);
});

test('Phase 2.4: all 21 rank stages × 5 worlds map explicitly to tier_0..tier_6 & Passport/Hunter drop legacy Pomodoro rank calls', () => {
  const worlds = Object.keys(UNIFIED_THEME_PRESENTATION);
  assert.equal(worlds.length, 5);
  assert.equal(UNIFIED_RANK_STAGES.length, 21);

  for (const worldId of worlds) {
    for (const stage of UNIFIED_RANK_STAGES) {
      const art = resolveUnifiedStageArtwork(worldId, stage.id);
      assert.match(art.artworkRankId, /^tier_[0-6]$/);
      assert.ok(art.displayLabel.length > 0);
    }
  }

  const passportCode = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/gamification/AchievementPassportModuleView.tsx'),
    'utf8'
  );
  assert.match(passportCode, /getUnifiedRpgViewModel/);
  assert.match(passportCode, /resolveUnifiedStageArtwork/);
  assert.doesNotMatch(passportCode, /resolveThemeRank\(/);
  assert.doesNotMatch(passportCode, /xpNeededForLevel\(/);

  const hunterCode = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/gamification/HunterSystemView.tsx'),
    'utf8'
  );
  assert.doesNotMatch(hunterCode, /resolveThemeRank\(/);
  assert.doesNotMatch(hunterCode, /resolveWorldRankProgression\(/);
  assert.doesNotMatch(hunterCode, /xpNeededForLevel\(hunter\.level\)/);
});
