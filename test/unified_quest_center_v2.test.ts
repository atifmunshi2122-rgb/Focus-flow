import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  advanceUnifiedQuestOnce,
  claimUnifiedQuestRewardOnce,
  CORE_UNIFIED_QUESTS,
  getQuestPeriodKey,
  normalizeQuestEntryForPeriod,
} from '../src/features/gamification/unified/unifiedSystemsEngine.ts';
import type { CoinTransactionReason } from '../src/features/gamification/unified/unifiedCoinWallet.ts';

test('1. CORE_UNIFIED_QUESTS uses exact declarative eventTypes and zero quest XP double-mint', () => {
  const byId = new Map(CORE_UNIFIED_QUESTS.map((q) => [q.id, q]));

  const focus = byId.get('q_daily_focus_1')!;
  assert.equal(focus.category, 'focus');
  assert.deepEqual(focus.eventTypes, ['VERIFIED_FOCUS_SESSION_COMPLETED']);
  assert.equal(focus.rewardCoins, 30);
  assert.equal(focus.rewardXp, 0);

  const topic = byId.get('q_daily_topic_1')!;
  assert.equal(topic.category, 'study');
  assert.deepEqual(topic.eventTypes, ['STUDY_TOPIC_MASTERED']);
  assert.equal(topic.rewardCoins, 25);
  assert.equal(topic.rewardXp, 0);

  const tasks = byId.get('q_daily_tasks_3')!;
  assert.equal(tasks.category, 'tasks');
  assert.equal(tasks.cadence, 'daily');
  assert.equal(tasks.target, 3);
  assert.deepEqual(tasks.eventTypes, ['TASK_COMPLETED']);
  assert.equal(tasks.rewardCoins, 15);
  assert.equal(tasks.rewardXp, 0);

  const habits = byId.get('q_daily_habits_3')!;
  assert.equal(habits.category, 'habits');
  assert.equal(habits.cadence, 'daily');
  assert.equal(habits.target, 3);
  assert.deepEqual(habits.eventTypes, ['HABIT_COMPLETED']);
  assert.equal(habits.rewardCoins, 15);
  assert.equal(habits.rewardXp, 0);

  const weekly = byId.get('q_weekly_consistency_5')!;
  assert.equal(weekly.category, 'weekly');
  assert.deepEqual(weekly.eventTypes, [
    'VERIFIED_FOCUS_SESSION_COMPLETED',
    'VERIFIED_STUDY_SESSION_COMPLETED',
  ]);
  assert.equal(weekly.rewardCoins, 90);
  assert.equal(weekly.rewardXp, 0);

  const personal = byId.get('q_personal_journal')!;
  assert.equal(personal.category, 'personal');
  assert.equal(personal.verificationSource, 'self_reported');
  assert.equal(personal.rewardCoins, 0);
  assert.equal(personal.rewardXp, 0);
});

test('2. Task & Habit daily quests advance idempotently, claim once, and award zero extra XP', () => {
  const tasksDef = CORE_UNIFIED_QUESTS.find((q) => q.id === 'q_daily_tasks_3')!;
  const now = '2026-12-27T08:00:00.000Z';

  let res = advanceUnifiedQuestOnce(tasksDef, undefined, 'evt_t1', 1, now, 'Asia/Kolkata');
  assert.equal(res.status, 'updated');
  assert.equal(res.entry.progress, 1);

  // Duplicate event must NOT advance progress again
  const dup = advanceUnifiedQuestOnce(tasksDef, res.entry, 'evt_t1', 1, now, 'Asia/Kolkata');
  assert.equal(dup.status, 'duplicate');
  assert.equal(dup.entry.progress, 1);

  // Cannot claim early
  const earlyClaim = claimUnifiedQuestRewardOnce(tasksDef, res.entry, 'claim_early', now, 'Asia/Kolkata');
  assert.equal(earlyClaim.status, 'not_ready');
  assert.equal(earlyClaim.coinsAwarded, 0);

  res = advanceUnifiedQuestOnce(tasksDef, res.entry, 'evt_t2', 1, now, 'Asia/Kolkata');
  res = advanceUnifiedQuestOnce(tasksDef, res.entry, 'evt_t3', 1, now, 'Asia/Kolkata');
  assert.equal(res.status, 'completed');
  assert.equal(res.entry.progress, 3);

  const claim = claimUnifiedQuestRewardOnce(tasksDef, res.entry, 'claim_1', now, 'Asia/Kolkata');
  assert.equal(claim.status, 'claimed');
  assert.equal(claim.coinsAwarded, 15);
  assert.equal(claim.xpAwarded, 0);

  // Second claim must award 0 coins
  const secondClaim = claimUnifiedQuestRewardOnce(tasksDef, claim.entry, 'claim_2', now, 'Asia/Kolkata');
  assert.equal(secondClaim.status, 'already_claimed');
  assert.equal(secondClaim.coinsAwarded, 0);
});

test('3. Self-reported personal quest never mints verified coins or XP', () => {
  const personalDef = CORE_UNIFIED_QUESTS.find((q) => q.id === 'q_personal_journal')!;
  const now = '2026-12-27T08:00:00.000Z';
  const progressed = advanceUnifiedQuestOnce(personalDef, undefined, 'evt_p1', 1, now, 'Asia/Kolkata');
  assert.equal(progressed.status, 'completed');

  const claim = claimUnifiedQuestRewardOnce(personalDef, progressed.entry, 'claim_p1', now, 'Asia/Kolkata');
  assert.equal(claim.status, 'self_reported_no_verified_reward');
  assert.equal(claim.coinsAwarded, 0);
  assert.equal(claim.xpAwarded, 0);
});

test('4. Asia/Kolkata midnight daily rollover resets Task & Habit quests cleanly', () => {
  const habitsDef = CORE_UNIFIED_QUESTS.find((q) => q.id === 'q_daily_habits_3')!;
  // 2026-12-27T18:29:00Z = 2026-12-27 23:59 IST
  const beforeMidnightIst = '2026-12-27T18:29:00.000Z';
  // 2026-12-27T18:31:00Z = 2026-12-28 00:01 IST
  const afterMidnightIst = '2026-12-27T18:31:00.000Z';

  assert.equal(getQuestPeriodKey('daily', beforeMidnightIst, 'Asia/Kolkata'), '2026-12-27');
  assert.equal(getQuestPeriodKey('daily', afterMidnightIst, 'Asia/Kolkata'), '2026-12-28');

  const progressed = advanceUnifiedQuestOnce(
    habitsDef,
    undefined,
    'evt_h1',
    1,
    beforeMidnightIst,
    'Asia/Kolkata'
  );
  assert.equal(progressed.entry.progress, 1);

  const rolled = normalizeQuestEntryForPeriod(
    habitsDef,
    progressed.entry,
    afterMidnightIst,
    'Asia/Kolkata'
  )!;
  assert.equal(rolled.progress, 0);
  assert.equal(rolled.status, 'active');
  assert.equal(rolled.periodKey, '2026-12-28');
});

test('5. Server uses declarative eventTypes mapping and task_completion coin reason', () => {
  const repoRoot = path.resolve(import.meta.dirname, '..');
  const serverSrc = fs.readFileSync(path.join(repoRoot, 'server/unifiedRpgServerService.ts'), 'utf8');
  assert.ok(serverSrc.includes('def.eventTypes.includes(event.type)'));
  assert.equal(
    serverSrc.includes("def.id === 'q_weekly_consistency_5'"),
    false,
    'Hardcoded q_weekly_consistency_5 branch must be replaced by declarative def.eventTypes'
  );
  assert.ok(serverSrc.includes("reason: 'task_completion'"));

  const validReason: CoinTransactionReason = 'task_completion';
  assert.equal(validReason, 'task_completion');
});
