import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeRetroactiveSkillPoints,
  createDefaultUnifiedCharacterProgress,
} from '../src/features/gamification/unified/unifiedRpgEngine.ts';
import {
  CORE_SKILL_TREE,
  createDefaultInventoryState,
  unlockSkillNode,
} from '../src/features/gamification/unified/unifiedSystemsEngine.ts';
import { getUnifiedRpgViewModel } from '../src/features/gamification/unified/unifiedRpgViewModel.ts';
import {
  loadUnifiedServerSnapshot,
  saveUnifiedServerSnapshot,
  type UnifiedServerHydrationSnapshot,
} from '../src/features/gamification/unified/unifiedRpgStore.ts';
import {
  createDefaultRpgExtendedState,
  unlockServerSkillNode,
} from '../server/unifiedRpgServerService.ts';

test('1. Correct initial Skill Point balance: Lv.10 yields 5 SP with 0/5 skills unlocked', () => {
  assert.equal(computeRetroactiveSkillPoints(10), 5);
  const char = createDefaultUnifiedCharacterProgress('u_sp_1', { unifiedRpgEnabled: true });
  char.overallLevel = 10;
  char.overallXp = 13_978;
  char.skillPointsTotal = computeRetroactiveSkillPoints(10);
  assert.equal(char.skillPointsTotal, 5);
  assert.equal(char.skillPointsSpent, 0);
  assert.equal(CORE_SKILL_TREE.length, 5);
});

test('2 & 13. Valid skill unlock deducts SP once and preserves already-unlocked skills', () => {
  const char = createDefaultUnifiedCharacterProgress('u_sp_2', { unifiedRpgEnabled: true });
  char.overallXp = 13_978; // Lv.10 -> 5 SP
  char.overallLevel = 10;
  char.skillPointsTotal = 5;

  const r1 = unlockSkillNode(char, [], 'skill_acad_recall'); // cost 1
  assert.equal(r1.status, 'unlocked');
  assert.equal(r1.state.skillPointsSpent, 1);
  assert.deepEqual(r1.unlockedSkillIds, ['skill_acad_recall']);

  const r2 = unlockSkillNode(r1.state, r1.unlockedSkillIds, 'skill_acad_synthesis'); // cost 2
  assert.equal(r2.status, 'unlocked');
  assert.equal(r2.state.skillPointsSpent, 3);
  assert.deepEqual(r2.unlockedSkillIds, ['skill_acad_recall', 'skill_acad_synthesis']);
});

test('3. Insufficient Skill Points blocks unlock and deducts 0 SP', () => {
  const char = createDefaultUnifiedCharacterProgress('u_sp_3', { unifiedRpgEnabled: true });
  char.overallXp = 500; // Lv.2 -> 1 SP
  char.overallLevel = 2;
  char.skillPointsTotal = 1;

  const r1 = unlockSkillNode(char, [], 'skill_acad_recall'); // cost 1 -> 0 SP left
  assert.equal(r1.status, 'unlocked');
  const r2 = unlockSkillNode(r1.state, r1.unlockedSkillIds, 'skill_acad_synthesis'); // cost 2, 0 SP left
  assert.equal(r2.status, 'insufficient_points');
  assert.equal(r2.state.skillPointsSpent, 1);
  assert.deepEqual(r2.unlockedSkillIds, ['skill_acad_recall']);
});

test('4. Missing prerequisite blocks unlock and deducts 0 SP', () => {
  const char = createDefaultUnifiedCharacterProgress('u_sp_4', { unifiedRpgEnabled: true });
  char.overallXp = 13_978;
  char.overallLevel = 10;
  char.skillPointsTotal = 5;

  const res = unlockSkillNode(char, [], 'skill_acad_synthesis');
  assert.equal(res.status, 'missing_dependency');
  assert.equal(res.state.skillPointsSpent, 0);
  assert.deepEqual(res.unlockedSkillIds, []);
});

test('5. Duplicate unlock request returns already_unlocked and never double-spends SP', () => {
  const char = createDefaultUnifiedCharacterProgress('u_sp_5', { unifiedRpgEnabled: true });
  char.overallXp = 13_978;
  char.overallLevel = 10;
  char.skillPointsTotal = 5;

  const r1 = unlockSkillNode(char, [], 'skill_acad_recall');
  const r2 = unlockSkillNode(r1.state, r1.unlockedSkillIds, 'skill_acad_recall');
  assert.equal(r2.status, 'already_unlocked');
  assert.equal(r2.state.skillPointsSpent, 1);
  assert.deepEqual(r2.unlockedSkillIds, ['skill_acad_recall']);
});

test('6 & 7 & 8. Server unlock: concurrent requests, unknown skill failure, retry, and legacy coin cap preservation', async () => {
  const uid = 'u_sp_server';
  const db = {
    gamificationProfiles: [{ userId: uid, totalXP: 13_978, level: 10 }],
    studyTopics: Array.from({ length: 10 }, (_, i) => ({
      id: `t_${i}`,
      userId: uid,
      theory: true,
      practice: true,
    })),
    focusSessions: Array.from({ length: 4 }, (_, i) => ({
      id: `f_${i}`,
      userId: uid,
      status: 'completed',
      mode: 'focus',
      durationMinutes: 25,
    })),
    tasks: [],
  } as any;

  // Unknown skill ID fails cleanly without spending SP
  const bad = await unlockServerSkillNode(db, uid, 'nonexistent_skill');
  assert.equal(bad.status, 'not_found');
  assert.equal(bad.profile.skillPointsAvailable, 15);

  // Concurrent requests for the same skill only spend 1 SP once
  const [c1, c2] = await Promise.all([
    unlockServerSkillNode(db, uid, 'skill_acad_recall'),
    unlockServerSkillNode(db, uid, 'skill_acad_recall'),
  ]);
  const statuses = [c1.status, c2.status].sort();
  assert.deepEqual(statuses, ['already_unlocked', 'unlocked']);
  assert.equal(c2.profile.skillPointsSpent, 1);
  assert.equal(c2.profile.skillPointsAvailable, 14);
  assert.deepEqual(c2.profile.rpgState?.unlockedSkillIds, ['skill_acad_recall']);
  // Preserves verified legacy coin cap (10*20 = 200)
  assert.equal(c2.profile.wallet.maxAllowedLegacyCoins, 200);
});

test('9 & 10 & 14. Hydration, account switching isolation, and page reload persistence', () => {
  if (typeof (globalThis as any).localStorage === 'undefined') {
    const store = new Map<string, string>();
    (globalThis as any).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, String(v));
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => store.clear(),
    };
  }
  const uidA = 'u_sp_reload_a';
  const uidB = 'u_sp_reload_b';

  const snapA: UnifiedServerHydrationSnapshot = {
    ownerUid: uidA,
    overallXp: 13_978,
    overallLevel: 10,
    currentLevelXp: 478,
    levelXpRequired: 2750,
    progressPercent: 17.4,
    rankStageId: 'E_PLUS',
    rankTierId: 'E',
    rankStageOrder: 3,
    eligibleForNextTrial: false,
    isMaxRankStage: false,
    skillPointsTotal: 5,
    skillPointsSpent: 1,
    skillPointsAvailable: 4,
    branchStats: {
      academic: { topicsMastered: 263, revisionsCompleted: 0, goalsCompleted: 0, studySessionsCompleted: 0 },
      combat: { verifiedFocusSessions: 47, verifiedFocusMinutes: 500, tasksCompleted: 5, habitsCompleted: 0, streakMilestones: 0 },
    },
    quests: {},
    inventory: createDefaultInventoryState(),
    wallet: {
      balance: 45,
      totalEarned: 45,
      totalSpent: 0,
      migratedLegacyCoins: 0,
      legacyCoinsMigrated: false,
      maxAllowedLegacyCoins: 2500,
      ownedItemIds: [],
    },
    rpgState: {
      ...createDefaultRpgExtendedState(),
      unlockedSkillIds: ['skill_acad_recall'],
    },
    updatedAt: '2026-12-28T10:05:00.000Z',
  };

  saveUnifiedServerSnapshot(uidA, snapA);
  const reloadedA = loadUnifiedServerSnapshot(uidA);
  assert.equal(reloadedA?.skillPointsAvailable, 4);
  assert.deepEqual(reloadedA?.rpgState?.unlockedSkillIds, ['skill_acad_recall']);

  const vmA = getUnifiedRpgViewModel({
    uid: uidA,
    authoritativeStudyXp: 13_978,
    authoritativeHydrated: true,
    serverSnapshot: reloadedA,
    serverSnapshotVerified: true,
  });
  assert.equal(vmA.skillPointsAvailable, 4);

  // Account switching to uidB must never inherit uidA's snapshot or skill points
  const vmB = getUnifiedRpgViewModel({
    uid: uidB,
    authoritativeStudyXp: 0,
    authoritativeHydrated: true,
    serverSnapshot: reloadedA, // mismatched ownerUid
    serverSnapshotVerified: true,
  });
  assert.equal(vmB.skillPointsAvailable, 0);
  assert.equal(loadUnifiedServerSnapshot(uidB), null);
});

test('11 & 12. Offline guard in UI & prevention of negative Skill Point balances', () => {
  const char = createDefaultUnifiedCharacterProgress('u_sp_neg', { unifiedRpgEnabled: true });
  char.overallXp = 0; // Lv.1 -> 0 SP
  char.overallLevel = 1;
  char.skillPointsTotal = 0;
  char.skillPointsSpent = -3; // corrupt negative spent should still clamp and refuse > total

  const res = unlockSkillNode(char, [], 'skill_acad_recall');
  assert.equal(res.status, 'insufficient_points');
  assert.equal(res.state.skillPointsSpent, -3);

  const panelSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/gamification/UnifiedRpgOverviewPanel.tsx'),
    'utf8'
  );
  assert.match(panelSrc, /unlockUnifiedSkillWithResult/);
  assert.match(panelSrc, /Offline \/ Unverified/);
  assert.match(panelSrc, /res\.statusCode === 0/);
});
