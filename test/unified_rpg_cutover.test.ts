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

import { resolveUnlockedSkillEffects } from '../src/features/gamification/unified/unifiedSystemsEngine.ts';
import type { DatabaseSchema } from '../server/db.ts';
import {
  COSMETIC_SHOP_CATALOG,
  buildUnifiedProfileResponse,
  claimServerUnifiedQuest,
  clearMemoryUnifiedStatesForTests,
  completeServerPromotionTrial,
  computeVerifiedLegacyCoinCap,
  equipServerCosmeticItem,
  loadUnifiedServerState,
  migrateServerLegacyHunterCoins,
  spawnNextServerBoss,
  summonServerLegionAlly,
  useServerUnifiedRelic,
  purchaseServerCosmeticItem,
  purchaseServerRelicItem,
  recordServerUnifiedEvent,
  syncLegacyAwardIntoUnifiedState,
  unlockServerSkillNode,
} from '../server/unifiedRpgServerService.ts';
import { awardAuthoritativeXP } from '../server/gamificationService.ts';
import { getUnifiedRpgViewModel } from '../src/features/gamification/unified/unifiedRpgViewModel.ts';
import { createDefaultHunterState } from '../src/features/gamification/hunterSystemEngine.ts';
import { getUnifiedTotalXpForLevel } from '../src/features/gamification/unified/unifiedRpgEngine.ts';

function createEmptyDb(): DatabaseSchema {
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
  } as unknown as DatabaseSchema;
}

function seedMasteredTopic(db: DatabaseSchema, userId: string, id: string) {
  (db.studyTopics as unknown as Array<Record<string, unknown>>).push({
    id,
    userId,
    subjectId: 'subj_1',
    topic: `Topic ${id}`,
    subtopic: `Subtopic ${id}`,
    theory: true,
    practice: true,
    status: 'mastered',
    revisionCount: 0,
    deletedAt: null,
  });
}

function seedCompletedFocusSession(
  db: DatabaseSchema,
  userId: string,
  id: string,
  durationMinutes = 25,
  source = 'timer',
  endedAt = '2026-12-26T10:00:00.000Z'
) {
  (db.focusSessions as unknown as Array<Record<string, unknown>>).push({
    id,
    userId,
    mode: 'work',
    status: 'completed',
    completed: true,
    durationMinutes,
    actualDurationSeconds: durationMinutes * 60,
    source,
    serverVerified: source !== 'manual_log' && source !== 'import',
    endedAt,
    deletedAt: null,
  });
}

test('1. P0 Event Security: server verifies DB records, ignores forged verified/duration, rejects client achievements', async () => {
  clearMemoryUnifiedStatesForTests();
  const db = createEmptyDb();
  const uid = 'guest_cutover_sec_1';

  // Missing DB record MUST be rejected even when client sends verified: true
  const forgedTopic = await recordServerUnifiedEvent(db, uid, {
    eventId: 'evt_forged_topic',
    sourceKey: 'topic:nonexistent',
    ownerUid: uid,
    type: 'STUDY_TOPIC_MASTERED',
    sourceRecordId: 'nonexistent',
    occurredAt: '2026-12-26T10:00:00.000Z',
    verified: true,
  });
  assert.equal(forgedTopic.status, 'ineligible');
  assert.equal(forgedTopic.reason, 'unverified_source_record');
  assert.equal(forgedTopic.xpAwarded, 0);
  assert.equal(forgedTopic.coinsAwarded, 0);

  // Client-submitted ACHIEVEMENT_UNLOCKED MUST always be rejected
  const forgedAch = await recordServerUnifiedEvent(db, uid, {
    eventId: 'evt_forged_ach',
    sourceKey: 'achievement:fake_1',
    ownerUid: uid,
    type: 'ACHIEVEMENT_UNLOCKED',
    sourceRecordId: 'fake_1',
    occurredAt: '2026-12-26T10:01:00.000Z',
    verified: true,
  });
  assert.equal(forgedAch.status, 'ineligible');
  assert.equal(forgedAch.xpAwarded, 0);

  // Manual-log focus session MUST be rejected
  seedCompletedFocusSession(db, uid, 'fs_manual', 30, 'manual_log');
  const manualFocus = await recordServerUnifiedEvent(db, uid, {
    eventId: 'evt_manual_focus',
    sourceKey: 'focus:fs_manual',
    ownerUid: uid,
    type: 'VERIFIED_FOCUS_SESSION_COMPLETED',
    sourceRecordId: 'fs_manual',
    occurredAt: '2026-12-26T10:02:00.000Z',
    verified: true,
  });
  assert.equal(manualFocus.status, 'ineligible');

  // Load baseline BEFORE seeding new verified records (simulates live user session)
  await loadUnifiedServerState(db, uid);

  // Real DB topic succeeds once and blocks duplicates
  seedMasteredTopic(db, uid, 't_real_1');
  const topicEvent = {
    eventId: 'evt_topic_1',
    sourceKey: 'topic:t_real_1',
    ownerUid: uid,
    type: 'STUDY_TOPIC_MASTERED' as const,
    sourceRecordId: 't_real_1',
    occurredAt: '2026-12-26T10:05:00.000Z',
    verified: false, // Server derives verification from DB, not client flag
  };

  const first = await recordServerUnifiedEvent(db, uid, topicEvent);
  assert.equal(first.status, 'applied');
  assert.equal(first.xpAwarded, 30);
  assert.equal(first.coinsAwarded, 20);
  assert.equal(first.profile.branchStats.academic.topicsMastered, 1);
  assert.equal(first.profile.wallet.balance, 20);

  const dup = await recordServerUnifiedEvent(db, uid, topicEvent);
  assert.equal(dup.status, 'duplicate');
  assert.equal(dup.xpAwarded, 0);
  assert.equal(dup.coinsAwarded, 0);

  // Focus session duration MUST come from DB (clamped <= 240m), ignoring client metadata (999m)
  seedCompletedFocusSession(db, uid, 'fs_real_1', 30, 'timer');
  const focusRes = await recordServerUnifiedEvent(db, uid, {
    eventId: 'evt_focus_real_1',
    sourceKey: 'focus:fs_real_1',
    ownerUid: uid,
    type: 'VERIFIED_FOCUS_SESSION_COMPLETED',
    sourceRecordId: 'fs_real_1',
    occurredAt: '2026-12-26T10:10:00.000Z',
    verified: false,
    metadata: { durationMinutes: 999 },
  });
  assert.equal(focusRes.status, 'applied');
  assert.equal(focusRes.xpAwarded, 30, '30 min * 1 = 30 XP (not forged 999 min)');
  assert.equal(focusRes.profile.branchStats.combat.verifiedFocusMinutes, 30);
});

test('2. P0 Zero Double-Counting: awardAuthoritativeXP + syncLegacyAwardIntoUnifiedState awards exact 1x XP & 1x branch stat', async () => {
  clearMemoryUnifiedStatesForTests();
  const db = createEmptyDb();
  const uid = 'guest_cutover_nodup_1';

  // Seed a mastered topic in DB (matches real production flow: topic saved in DB BEFORE /gamification/award)
  seedMasteredTopic(db, uid, 'topic_real_1');

  // Step 1: Legacy authoritative XP award runs first (as in POST /gamification/award)
  const awardRes = awardAuthoritativeXP(db, uid, {
    eventId: 'award_topic_real_1',
    source: 'topic_completion',
    sourceId: 'topic_real_1',
  });
  assert.equal(awardRes.awarded, true);
  assert.ok(awardRes.xpAdded > 0);
  const authoritativeTotal = awardRes.profile.totalXP;
  assert.equal(authoritativeTotal, awardRes.xpAdded);

  // Step 2: Mirror into Unified Server State on cold cache (baseline already sees topic_real_1 & totalXP)
  await syncLegacyAwardIntoUnifiedState(db, uid, {
    eventId: 'award_topic_real_1',
    source: 'topic_completion',
    sourceId: 'topic_real_1',
    authoritativeTotalXp: authoritativeTotal,
  });

  const state = await loadUnifiedServerState(db, uid);
  const profile = buildUnifiedProfileResponse(state);

  // MUST be exact 1x XP (no +60 double-mint) and exact 1x topicsMastered (NOT 2)
  assert.equal(profile.overallXp, authoritativeTotal, 'Must NOT double-mint XP on legacy mirror');
  assert.equal(profile.branchStats.academic.topicsMastered, 1, 'Must NOT double-count topicsMastered');
  assert.equal(profile.wallet.balance, 20, 'Should award 1x coins for verified topic');

  // Step 3: Replaying the exact same topic via recordServerUnifiedEvent MUST be blocked as duplicate
  const replay = await recordServerUnifiedEvent(db, uid, {
    eventId: 'evt_replay_topic_1',
    sourceKey: 'topic:topic_real_1',
    ownerUid: uid,
    type: 'STUDY_TOPIC_MASTERED',
    sourceRecordId: 'topic_real_1',
    occurredAt: '2026-12-26T12:00:00.000Z',
    verified: true,
  });
  assert.equal(replay.status, 'duplicate');
  assert.equal(replay.xpAwarded, 0);
  assert.equal(replay.profile.overallXp, authoritativeTotal);
  assert.equal(replay.profile.branchStats.academic.topicsMastered, 1);
});

test('3. P0 Coin Migration Security & Wallet: rejects arbitrary claims, enforces server DB cap, atomic purchase & equip', async () => {
  clearMemoryUnifiedStatesForTests();
  const db = createEmptyDb();
  const uid = 'guest_cutover_wallet_1';

  // Empty DB -> cap is 0 -> arbitrary claim MUST be rejected
  assert.equal(computeVerifiedLegacyCoinCap(db, uid), 0);
  const forgedMig = await migrateServerLegacyHunterCoins(db, uid, 500);
  assert.equal(forgedMig.applied, false);
  assert.equal(forgedMig.reason, 'unverified_legacy_coin_claim');
  assert.equal(forgedMig.wallet.balance, 0);

  // Seed verified DB records: 10 mastered topics (10*20=200) + 4 focus sessions (4*25=100) = 300 cap
  for (let i = 1; i <= 10; i++) seedMasteredTopic(db, uid, `mig_t_${i}`);
  for (let i = 1; i <= 4; i++) seedCompletedFocusSession(db, uid, `mig_f_${i}`, 25, 'timer');
  assert.equal(computeVerifiedLegacyCoinCap(db, uid), 300);

  // Inflated claim above 300 cap MUST still be rejected
  const inflatedMig = await migrateServerLegacyHunterCoins(db, uid, 350);
  assert.equal(inflatedMig.applied, false);
  assert.equal(inflatedMig.reason, 'unverified_legacy_coin_claim');
  assert.equal(inflatedMig.wallet.balance, 0);

  // Valid claim <= 260 succeeds once
  const mig1 = await migrateServerLegacyHunterCoins(db, uid, 200);
  assert.equal(mig1.applied, true);
  assert.equal(mig1.wallet.balance, 200);
  assert.equal(mig1.wallet.legacyCoinsMigrated, true);

  // Second migration attempt is strictly idempotent
  const mig2 = await migrateServerLegacyHunterCoins(db, uid, 200);
  assert.equal(mig2.applied, false);
  assert.equal(mig2.reason, 'already_migrated');
  assert.equal(mig2.wallet.balance, 200);

  // Pick cheapest cosmetic item from catalog
  const cheapest = [...COSMETIC_SHOP_CATALOG].sort((a, b) => a.costCoins - b.costCoins)[0];
  assert.ok(cheapest);
  assert.ok(cheapest.costCoins <= 200, 'Test assumes cheapest cosmetic <= 200 coins');

  const buy1 = await purchaseServerCosmeticItem(db, uid, cheapest.id, 'req_buy_1');
  assert.equal(buy1.status, 'purchased');
  assert.equal(buy1.wallet.balance, 200 - cheapest.costCoins);
  assert.ok(buy1.inventory.ownedItemIds.includes(cheapest.id));

  // Duplicate item purchase blocked
  const buy2 = await purchaseServerCosmeticItem(db, uid, cheapest.id, 'req_buy_2');
  assert.equal(buy2.status, 'already_owned');
  assert.equal(buy2.wallet.balance, 200 - cheapest.costCoins);

  // Equip owned item succeeds, unowned fails
  const eqOk = await equipServerCosmeticItem(db, uid, cheapest.slot, cheapest.id);
  assert.equal(eqOk.status, 'equipped');
  assert.equal(eqOk.inventory.equippedBySlot[cheapest.slot], cheapest.id);

  const eqFail = await equipServerCosmeticItem(db, uid, 'frame', 'nonexistent_cosmetic_id');
  assert.equal(eqFail.status, 'not_owned');

  // Insufficient funds check on a fresh zero-balance user
  const poorUid = 'guest_cutover_poor_1';
  const poorBuy = await purchaseServerCosmeticItem(db, poorUid, cheapest.id, 'req_poor_1');
  assert.equal(poorBuy.status, 'insufficient_funds');
});

test('4. P1 Recurring Quest Reset & 0 XP Double-Mint: daily resets next UTC day, weekly resets next ISO week', async () => {
  clearMemoryUnifiedStatesForTests();
  const db = createEmptyDb();
  const uid = 'guest_cutover_quest_1';
  db.userSettings.push({ userId: uid, timezone: 'UTC' } as never);

  // Compute dynamic UTC timestamps so tests remain deterministic on any calendar date
  const now = new Date();
  const todayUtcMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const utcIso = (dayOffset: number, hour: number, minute = 0) =>
    new Date(todayUtcMs + dayOffset * 86_400_000 + hour * 3_600_000 + minute * 60_000).toISOString();
  const todayDow = now.getUTCDay(); // 0=Sun..6=Sat
  const daysToNextMonday = todayDow === 0 ? 1 : 8 - todayDow;
  // Pick a same-week day offset (if today is Sunday, next day is already next week, so compare against today's ISO week)
  const sameWeekNextDayOffset = todayDow === 0 ? 0 : 1;

  // Hydrate empty baseline before seeding today's sessions
  await loadUnifiedServerState(db, uid);

  // Claiming before completion is not_ready
  const early = await claimServerUnifiedQuest(
    db,
    uid,
    'q_daily_focus_1',
    'claim_early',
    utcIso(0, 10)
  );
  assert.equal(early.status, 'not_ready');
  assert.equal(early.coinsAwarded, 0);
  assert.equal(early.xpAwarded, 0);

  // Seed & record 2 verified focus sessions today (UTC)
  seedCompletedFocusSession(db, uid, 'q1', 25, 'timer', utcIso(0, 11, 0));
  seedCompletedFocusSession(db, uid, 'q2', 25, 'timer', utcIso(0, 11, 30));

  const r1 = await recordServerUnifiedEvent(db, uid, {
    eventId: 'evt_focus_q1',
    sourceKey: 'focus:q1',
    ownerUid: uid,
    type: 'VERIFIED_FOCUS_SESSION_COMPLETED',
    sourceRecordId: 'q1',
    occurredAt: utcIso(0, 11, 0),
    verified: false,
  });
  const r2 = await recordServerUnifiedEvent(db, uid, {
    eventId: 'evt_focus_q2',
    sourceKey: 'focus:q2',
    ownerUid: uid,
    type: 'VERIFIED_FOCUS_SESSION_COMPLETED',
    sourceRecordId: 'q2',
    occurredAt: utcIso(0, 11, 30),
    verified: false,
  });
  assert.equal(r1.status, 'applied');
  assert.equal(r2.status, 'applied');

  const beforeState = await loadUnifiedServerState(db, uid);
  const xpBeforeClaim = beforeState.character.overallXp;
  const coinsBeforeClaim = beforeState.wallet.balance;

  const claim1 = await claimServerUnifiedQuest(
    db,
    uid,
    'q_daily_focus_1',
    'claim_1',
    utcIso(0, 12)
  );
  assert.equal(claim1.status, 'claimed');
  assert.ok(claim1.coinsAwarded > 0);
  assert.equal(claim1.xpAwarded, 0, 'Quest claim must NOT double-mint XP');
  assert.equal(claim1.wallet.balance, coinsBeforeClaim + claim1.coinsAwarded);

  const afterState = await loadUnifiedServerState(db, uid);
  assert.equal(afterState.character.overallXp, xpBeforeClaim, 'Overall XP unchanged on quest claim');

  // Re-claiming on same day is blocked
  const claim2 = await claimServerUnifiedQuest(
    db,
    uid,
    'q_daily_focus_1',
    'claim_2',
    utcIso(0, 14)
  );
  assert.equal(claim2.status, 'already_claimed');
  assert.equal(claim2.coinsAwarded, 0);

  // Next UTC day: daily resets; weekly preserves progress (2) when still in the same ISO week
  const nextDayProfile = buildUnifiedProfileResponse(afterState, utcIso(1, 8));
  assert.equal(nextDayProfile.quests['q_daily_focus_1']?.progress, 0);
  assert.equal(nextDayProfile.quests['q_daily_focus_1']?.status, 'active');
  if (sameWeekNextDayOffset === 1) {
    assert.equal(nextDayProfile.quests['q_weekly_consistency_5']?.progress, 2);
  } else {
    // On Sunday, today + 1 day crosses into next ISO week so weekly also resets
    assert.equal(nextDayProfile.quests['q_weekly_consistency_5']?.progress, 0);
  }

  // Next ISO week (next Monday UTC): weekly also resets to 0
  const nextWeekProfile = buildUnifiedProfileResponse(afterState, utcIso(daysToNextMonday, 8));
  assert.equal(nextWeekProfile.quests['q_weekly_consistency_5']?.progress, 0);
  assert.equal(nextWeekProfile.quests['q_weekly_consistency_5']?.status, 'active');
});

test('5. P1 Promotion Trial Completion: server validates eligibility and advances E_PLUS -> D_MINUS', async () => {
  clearMemoryUnifiedStatesForTests();
  const db = createEmptyDb();
  const uid = 'guest_cutover_trial_1';

  // Seed user at Level 12+ with 10 mastered topics and 10 verified focus sessions (meets D_MINUS requirements)
  (db.gamificationProfiles as unknown as Array<Record<string, unknown>>).push({
    userId: uid,
    totalXP: getUnifiedTotalXpForLevel(12) + 50,
    level: 12,
    currentStreak: 3,
    longestStreak: 3,
  });
  for (let i = 1; i <= 10; i++) seedMasteredTopic(db, uid, `tr_t_${i}`);
  for (let i = 1; i <= 10; i++) seedCompletedFocusSession(db, uid, `tr_f_${i}`, 25, 'timer');

  const initialState = await loadUnifiedServerState(db, uid);
  const initialProfile = buildUnifiedProfileResponse(initialState);
  assert.equal(initialProfile.rankStageId, 'E_PLUS', 'Trial-gated at E_PLUS before completing trial');
  assert.equal(initialProfile.eligibleForNextTrial, true);

  // Completing server promotion trial advances to D_MINUS
  const trialRes = await completeServerPromotionTrial(db, uid);
  assert.equal(trialRes.status, 'completed');
  assert.equal(trialRes.promotedToStageId, 'D_MINUS');
  assert.equal(trialRes.profile.rankStageId, 'D_MINUS');
  assert.equal(trialRes.profile.eligibleForNextTrial, false);

  // Calling again when not eligible returns not_eligible (no free promotion)
  const again = await completeServerPromotionTrial(db, uid);
  assert.equal(again.status, 'not_eligible');
  assert.equal(again.promotedToStageId, 'D_MINUS');
});

test('6. P1 Server Rank Authority, True rankPromotionPercent & UI Guardrails', async () => {
  lsMap.clear();
  clearMemoryUnifiedStatesForTests();
  const db = createEmptyDb();
  const uid = 'guest_cutover_vm_1';

  // Seed 20 topics (cap = 400) so migrating 333 coins is verified
  for (let i = 1; i <= 20; i++) seedMasteredTopic(db, uid, `vm_t_${i}`);
  const mig = await migrateServerLegacyHunterCoins(db, uid, 333);
  assert.equal(mig.applied, true);

  await syncLegacyAwardIntoUnifiedState(db, uid, {
    eventId: 'vm_sync_1',
    source: 'topic_completion',
    sourceId: 'vm_t_1',
    authoritativeTotalXp: 14_103,
  });
  const serverState = await loadUnifiedServerState(db, uid);
  const serverSnap = buildUnifiedProfileResponse(serverState);

  // Local hunter state has stale higher coins (9999) and fake focus sessions — server MUST win
  const hunter = {
    ...createDefaultHunterState(uid, '2026-12-26'),
    coins: 9999,
    totalPomodoros: 500,
  };

  const vm = getUnifiedRpgViewModel({
    uid,
    worldId: 'solo_leveling',
    authoritativeStudyXp: serverSnap.overallXp,
    authoritativeHydrated: true,
    hunterState: hunter,
    serverSnapshot: serverSnap,
  });

  assert.equal(vm.sourceAuthority, 'server_unified_rpg');
  assert.equal(vm.overallXp, 14_103);
  assert.equal(vm.overallLevel, 30);
  assert.equal(vm.coins, 353, 'Server wallet (333 + 20) must strictly override stale local 9999 coins');
  assert.equal(vm.combat.verifiedFocusSessions, 0, 'Must NOT merge unverified local 500 pomodoros');
  assert.ok(vm.nextStage !== null);
  assert.ok(vm.rankPromotionPercent >= 0 && vm.rankPromotionPercent <= 100);
  assert.notEqual(
    vm.rankPromotionPercent,
    vm.progressPercent,
    'Multi-axis rankPromotionPercent should reflect rank milestones, not just raw level XP percent'
  );
  assert.ok(!vm.nextStage.shortBadgeText.toLowerCase().includes('pomodoro'));

  // Static UI cutover guardrails
  const heroSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/gamification/worlds/WorldHeroBanner.tsx'),
    'utf8'
  );
  const academicPanelSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/gamification/HunterAcademicProgressPanel.tsx'),
    'utf8'
  );
  const hubSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/gamification/GamificationHubView.tsx'),
    'utf8'
  );
  const overviewSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/gamification/UnifiedRpgOverviewPanel.tsx'),
    'utf8'
  );
  const hunterViewSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/gamification/HunterSystemView.tsx'),
    'utf8'
  );

  assert.ok(!heroSrc.includes('minPomodoros'), 'WorldHeroBanner must not depend on legacy minPomodoros');
  assert.ok(heroSrc.includes('unifiedNextStage'), 'WorldHeroBanner must consume canonical unifiedNextStage');
  assert.ok(!academicPanelSrc.includes('Separate XP Pool'), 'Legacy Separate XP Pool label must be retired');
  assert.ok(academicPanelSrc.includes('Historical Archive'), 'Legacy AXP panel must be labeled Historical Archive');
  assert.ok(hubSrc.includes('unifiedRankLabel={unifiedVm.rankLabel}'), 'Hub must pass canonical Unified rank to RankEvolutionSection');
  assert.ok(!overviewSrc.includes('legacyCoins > vm.coins'), 'Overview must not override server wallet with stale local coins');
  assert.ok(overviewSrc.includes('completeUnifiedPromotionTrial'), 'Overview must expose Promotion Trial completion UI');
  assert.ok(hunterViewSrc.includes('unifiedVm.rankPromotionPercent'), 'Hero banner must receive true multi-axis rankPromotionPercent');
  assert.ok(!hunterViewSrc.includes('migrateLegacyHunterCoins'), 'HunterSystemView must not silently auto-migrate legacy coins on mount');
  assert.ok(overviewSrc.includes('Review &amp; Import Legacy Coins'), 'Overview must expose user-reviewed legacy coin import panel');
  assert.ok(hunterViewSrc.includes('purchaseUnifiedRelic'), 'Relic Exchange must spend from Universal Coin Wallet when hydrated');
});

test('7. Phase 1 P0 Security: Habit date verification & Streak milestone allowlist block XP farming', async () => {
  clearMemoryUnifiedStatesForTests();
  const db = createEmptyDb();
  const uid = 'guest_phase1_sec';

  // Seed a habit completed ONLY on 2026-12-26
  (db as unknown as { habits: Array<Record<string, unknown>> }).habits = [
    {
      id: 'hab_1',
      userId: uid,
      title: 'Read 20 pages',
      completedDates: ['2026-12-26'],
      deletedAt: null,
    },
  ];

  // Forged date NOT in completedDates MUST be rejected
  const forgedHabit = await recordServerUnifiedEvent(db, uid, {
    eventId: 'evt_hab_forged',
    sourceKey: 'habit:hab_1:2026-12-20',
    ownerUid: uid,
    type: 'HABIT_COMPLETED',
    sourceRecordId: 'hab_1',
    occurredAt: '2026-12-20T10:00:00.000Z',
    verified: true,
    metadata: { habitDate: '2026-12-20' },
  });
  assert.equal(forgedHabit.status, 'ineligible');
  assert.equal(forgedHabit.reason, 'unverified_habit_date');
  assert.equal(forgedHabit.xpAwarded, 0);

  // Valid date IN completedDates succeeds once, then deduplicates
  const validHabit = await recordServerUnifiedEvent(db, uid, {
    eventId: 'evt_hab_valid_1',
    sourceKey: 'habit:hab_1:2026-12-26',
    ownerUid: uid,
    type: 'HABIT_COMPLETED',
    sourceRecordId: 'hab_1',
    occurredAt: '2026-12-26T10:00:00.000Z',
    verified: false,
    metadata: { habitDate: '2026-12-26' },
  });
  assert.equal(validHabit.status, 'applied');
  assert.equal(validHabit.xpAwarded, 5);

  const replayHabit = await recordServerUnifiedEvent(db, uid, {
    eventId: 'evt_hab_valid_2',
    sourceKey: 'habit:hab_1:2026-12-26',
    ownerUid: uid,
    type: 'HABIT_COMPLETED',
    sourceRecordId: 'hab_1',
    occurredAt: '2026-12-26T11:00:00.000Z',
    verified: false,
    metadata: { habitDate: '2026-12-26' },
  });
  assert.equal(replayHabit.status, 'duplicate');
  assert.equal(replayHabit.xpAwarded, 0);

  // Seed 10-day streak profile: arbitrary milestones (1, 5, 15) MUST be rejected
  (db.gamificationProfiles as unknown as Array<Record<string, unknown>>).push({
    userId: uid,
    totalXP: 100,
    level: 2,
    currentStreak: 10,
    longestStreak: 10,
  });
  for (const invalidMilestone of ['1', '5', '15']) {
    const badStreak = await recordServerUnifiedEvent(db, uid, {
      eventId: `evt_streak_bad_${invalidMilestone}`,
      sourceKey: `streak:${invalidMilestone}`,
      ownerUid: uid,
      type: 'STREAK_MILESTONE_REACHED',
      sourceRecordId: invalidMilestone,
      occurredAt: '2026-12-26T12:00:00.000Z',
      verified: true,
    });
    assert.equal(badStreak.status, 'ineligible');
    assert.equal(badStreak.reason, 'invalid_streak_milestone');
  }

  // Allowlisted milestone (7) succeeds with exact STREAK_REWARDS[7] = 75 XP
  const streak7 = await recordServerUnifiedEvent(db, uid, {
    eventId: 'evt_streak_7',
    sourceKey: 'streak:7',
    ownerUid: uid,
    type: 'STREAK_MILESTONE_REACHED',
    sourceRecordId: '7',
    occurredAt: '2026-12-26T12:01:00.000Z',
    verified: false,
  });
  assert.equal(streak7.status, 'applied');
  assert.equal(streak7.xpAwarded, 75);
});

test('8. Phase 1 P1 Timezone Rollover: Asia/Kolkata resets daily quest at IST midnight (18:30 UTC)', async () => {
  clearMemoryUnifiedStatesForTests();
  const db = createEmptyDb();
  const uid = 'guest_phase1_tz';
  (db.userSettings as unknown as Array<Record<string, unknown>>).push({
    userId: uid,
    timezone: 'Asia/Kolkata',
  });
  await loadUnifiedServerState(db, uid);

  // Compute today's IST date dynamically so server event periodKey matches the test's before-midnight check
  const now = new Date();
  const istDateStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const [y, m, d] = istDateStr.split('-').map(Number);
  const beforeMidnightIstIso = new Date(Date.UTC(y, m - 1, d, 18, 29, 0)).toISOString(); // 23:59 IST
  const afterMidnightIstIso = new Date(Date.UTC(y, m - 1, d, 18, 31, 0)).toISOString(); // 00:01 IST next day
  const completedIstIso = new Date(Date.UTC(y, m - 1, d, 18, 20, 0)).toISOString(); // 23:50 IST

  seedCompletedFocusSession(db, uid, 'tz_f1', 25, 'timer', completedIstIso);
  await recordServerUnifiedEvent(db, uid, {
    eventId: 'evt_tz_f1',
    sourceKey: 'focus:tz_f1',
    ownerUid: uid,
    type: 'VERIFIED_FOCUS_SESSION_COMPLETED',
    sourceRecordId: 'tz_f1',
    occurredAt: '2020-01-01T00:00:00.000Z', // Forged client timestamp MUST be ignored
    verified: false,
  });

  const state = await loadUnifiedServerState(db, uid);
  // 18:29 UTC is still 23:59 IST -> progress preserved (1)
  const beforeMidnightIst = buildUnifiedProfileResponse(state, beforeMidnightIstIso, 'Asia/Kolkata');
  assert.equal(beforeMidnightIst.quests['q_daily_focus_1']?.progress, 1);

  // 18:31 UTC is 00:01 IST next day -> daily quest resets to 0
  const afterMidnightIst = buildUnifiedProfileResponse(state, afterMidnightIstIso, 'Asia/Kolkata');
  assert.equal(afterMidnightIst.quests['q_daily_focus_1']?.progress, 0);
});

test('9. Phase 3 & 4 Server Relic Exchange, Skill Tree, Boss/Dungeon & Legion Ally Sync', async () => {
  clearMemoryUnifiedStatesForTests();
  const db = createEmptyDb();
  const uid = 'guest_phase34_rpg';

  // Seed Level 6 profile (3 retroactive SP) and 5 focus sessions (cap = 125 coins)
  (db.gamificationProfiles as unknown as Array<Record<string, unknown>>).push({
    userId: uid,
    totalXP: getUnifiedTotalXpForLevel(6) + 10,
    level: 6,
    currentStreak: 3,
    longestStreak: 3,
  });
  for (let i = 1; i <= 5; i++) seedCompletedFocusSession(db, uid, `p34_f_${i}`, 25, 'timer');
  await loadUnifiedServerState(db, uid);

  // Import 125 verified legacy coins
  const mig = await migrateServerLegacyHunterCoins(db, uid, 125);
  assert.equal(mig.applied, true);
  assert.equal(mig.wallet.balance, 125);

  // Purchase shadow_stone (100 coins) from Universal Wallet via Relic Exchange
  const relicBuy = await purchaseServerRelicItem(db, uid, 'shadow_stone', 'req_relic_1');
  assert.equal(relicBuy.status, 'purchased');
  assert.equal(relicBuy.wallet.balance, 25);
  assert.equal(relicBuy.rpgState.relicInventory.shadow_stone, 1);

  // Summon server-synced Legion Ally consuming 1 shadow_stone
  const summonRes = await summonServerLegionAlly(db, uid, {
    name: 'Igris',
    origin: 'Algorithm Marathon',
    bonusStat: 'INT',
    requestId: 'req_summon_igris_cutover',
  });
  assert.equal(summonRes.status, 'summoned');
  assert.equal(summonRes.rpgState.relicInventory.shadow_stone, 0);
  assert.equal(summonRes.rpgState.legionSoldiers.length, 1);
  assert.equal(summonRes.rpgState.legionSoldiers[0].name, 'Igris');

  // Unlock skill node enforcing prerequisite dependency
  const depFail = await unlockServerSkillNode(db, uid, 'skill_acad_synthesis');
  assert.equal(depFail.status, 'missing_dependency');

  const skill1 = await unlockServerSkillNode(db, uid, 'skill_acad_recall');
  assert.equal(skill1.status, 'unlocked');
  assert.ok(skill1.profile.rpgState.unlockedSkillIds.includes('skill_acad_recall'));
  assert.equal(skill1.profile.skillPointsSpent, 1);

  // Verified live focus session auto-advances server Boss & Dungeon state
  seedCompletedFocusSession(db, uid, 'p34_live_focus', 30, 'timer', '2026-12-26T15:00:00.000Z');
  const liveRes = await recordServerUnifiedEvent(db, uid, {
    eventId: 'evt_p34_live_focus',
    sourceKey: 'focus:p34_live_focus',
    ownerUid: uid,
    type: 'VERIFIED_FOCUS_SESSION_COMPLETED',
    sourceRecordId: 'p34_live_focus',
    occurredAt: '2026-12-26T15:00:00.000Z',
    verified: false,
  });
  assert.equal(liveRes.status, 'applied');
  assert.equal(liveRes.profile.rpgState.activeBoss.currentHp, 9);
  assert.equal(liveRes.profile.rpgState.activeDungeon.maxClearedFloor, 1);
});

test('10. Skill Tree Effects, Legion Ally Idempotency/Allowlist, Relic Consume & Boss Respawn Guard', async () => {
  clearMemoryUnifiedStatesForTests();
  const uid = 'uid_phase1_hardening';
  const db = createEmptyDb();

  // Skill Tree effects never multiply XP or Coins
  const effects = resolveUnlockedSkillEffects(['skill_acad_recall', 'skill_combat_tempo', 'skill_ult_sovereign']);
  assert.equal(effects.xpMultiplier, 0);
  assert.equal(effects.academicBossDamageBonus, 7);
  assert.equal(effects.combatBossDamageBonus, 7);
  assert.equal(effects.hasSovereignAura, true);

  // Summon rejects invalid bonusStat allowlist
  const badStat = await summonServerLegionAlly(db, uid, {
    name: 'Shadow Test',
    origin: 'Focus',
    bonusStat: 'FORGED_999',
  });
  assert.equal(badStat.status, 'invalid');

  // Seed 1 shadow_stone + 1 health_potion via server state mutation
  const state = await loadUnifiedServerState(db, uid);
  state.rpgState.relicInventory.shadow_stone = 1;
  state.rpgState.relicInventory.health_potion = 1;

  // Idempotent summon consumes stone ONCE across duplicate requestId
  const sum1 = await summonServerLegionAlly(db, uid, {
    name: 'Igris',
    origin: 'Focus',
    bonusStat: 'STR',
    requestId: 'req_sum_1',
  });
  assert.equal(sum1.status, 'summoned');
  assert.equal(sum1.rpgState.relicInventory.shadow_stone, 0);
  const sumDup = await summonServerLegionAlly(db, uid, {
    name: 'Igris',
    origin: 'Focus',
    bonusStat: 'STR',
    requestId: 'req_sum_1',
  });
  assert.equal(sumDup.status, 'duplicate');
  assert.equal(sumDup.rpgState.legionSoldiers.length, 1);

  // Relic consume deals bonus boss strike & blocks duplicate requestId
  const use1 = await useServerUnifiedRelic(db, uid, {
    relicId: 'health_potion',
    requestId: 'req_pot_1',
  });
  assert.equal(use1.status, 'used');
  assert.equal(use1.rpgState.relicInventory.health_potion, 0);
  assert.equal(use1.rpgState.activeBoss.defeated, true);

  const useDup = await useServerUnifiedRelic(db, uid, {
    relicId: 'health_potion',
    requestId: 'req_pot_1',
  });
  assert.equal(useDup.status, 'duplicate');

  // Spawn next boss succeeds after defeat, then blocks while new boss is active
  const nextBoss = await spawnNextServerBoss(db, uid);
  assert.equal(nextBoss.status, 'spawned');
  assert.equal(nextBoss.rpgState.activeBoss.defeated, false);
  const blockedSpawn = await spawnNextServerBoss(db, uid);
  assert.equal(blockedSpawn.status, 'boss_still_active');
});
