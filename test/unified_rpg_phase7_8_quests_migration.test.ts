import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  buildLegacyHunterAssetsPreview,
  measureUnifiedStateBytes,
} from '../src/features/gamification/unified/unifiedMigrationPreview.ts';
import { createDefaultHunterState } from '../src/features/gamification/hunterSystemEngine.ts';
import {
  CORE_UNIFIED_QUESTS,
  claimUnifiedQuestRewardOnce,
  getQuestPeriodKey,
} from '../src/features/gamification/unified/unifiedSystemsEngine.ts';

test('Phase 7.1: Quest period rollover respects IST midnight (18:29 UTC vs 18:31 UTC) & UI uses Quest Center copy', () => {
  assert.equal(getQuestPeriodKey('daily', '2026-12-26T18:29:00.000Z', 'Asia/Kolkata'), '2026-12-26');
  assert.equal(getQuestPeriodKey('daily', '2026-12-26T18:31:00.000Z', 'Asia/Kolkata'), '2026-12-27');

  const personalDef = CORE_UNIFIED_QUESTS.find((q) => q.verificationSource === 'self_reported')!;
  const claimPersonal = claimUnifiedQuestRewardOnce(
    personalDef,
    {
      questId: personalDef.id,
      progress: 1,
      status: 'completed',
      periodKey: 'lifetime',
      appliedEventIds: ['p1'],
      updatedAt: '2026-12-26T12:00:00.000Z',
    },
    'claim_p1'
  );
  assert.equal(claimPersonal.status, 'self_reported_no_verified_reward');
  assert.equal(claimPersonal.coinsAwarded, 0);
  assert.equal(claimPersonal.xpAwarded, 0);

  const missionSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/gamification/DailyMissionsPanel.tsx'),
    'utf8'
  );
  assert.match(missionSrc, /View in Quest Center/);
  assert.doesNotMatch(missionSrc, /Claim \+\{m\.rewardXP\} XP/);

  const questSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/gamification/SystemQuestsSection.tsx'),
    'utf8'
  );
  assert.match(questSrc, /periodKey/);
  assert.match(questSrc, /TZ:/);

  const srvSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'server/unifiedRpgServerService.ts'),
    'utf8'
  );
  assert.match(srvSrc, /claimRes\.status === 'self_reported_no_verified_reward'/);
});

test('Phase 8.1: legacy Hunter assets preview preserves Soldiers/Boss/Gates, isolates unmapped & XP-multiplier items, writes zero', () => {
  const hunter = createDefaultHunterState('uid_mig_p8', '2026-12-26');
  hunter.soldiers = [
    {
      id: 'sh_1',
      name: 'Igris',
      rank: 'Knight',
      origin: 'Exam',
      bonusStat: 'INT',
      bonusAmount: 1,
      state: 'active',
      summonedAt: '2026-11-01T10:00:00.000Z',
    },
    {
      id: 'sh_2',
      name: 'Igris',
      rank: 'Commander',
      origin: 'Finals',
      bonusStat: 'INT',
      bonusAmount: 1,
      state: 'active',
      summonedAt: '2026-12-01T10:00:00.000Z',
    },
  ];
  hunter.loot.shadow_stone = 2;
  hunter.loot.recovery_potion = 3;
  hunter.loot.mana_crystal = 1;
  hunter.shopInventory.revision_elixir_2x = 1;
  hunter.weekendBoss.status = 'defeated';
  hunter.dungeons.push({
    id: 'dg_cleared_1',
    title: 'Finals Gate',
    grade: 'hard',
    targetPomodoros: 8,
    completedPomodoros: 8,
    status: 'cleared',
    createdAt: '2026-12-01T00:00:00.000Z',
    clearedAt: '2026-12-10T00:00:00.000Z',
  });

  const p1 = buildLegacyHunterAssetsPreview(hunter);
  const p2 = buildLegacyHunterAssetsPreview(hunter);
  assert.equal(p1.writePerformed, false);
  assert.equal(p1.requiresApproval, true);
  assert.deepEqual(p1.soldiers.preservedIds, ['sh_1', 'sh_2']);
  assert.equal(p1.soldiers.sameNameCount, 1);
  assert.ok(p1.items.canonicalExact.some((i) => i.id === 'shadow_stone' && i.count === 2));
  assert.ok(p1.items.unmappedLegacyOnly.some((i) => i.id === 'recovery_potion' && i.count === 3));
  assert.ok(p1.items.xpMultiplierBlocked.some((i) => i.id === 'mana_crystal'));
  assert.ok(p1.items.xpMultiplierBlocked.some((i) => i.id === 'revision_elixir_2x'));
  assert.equal(p1.boss.status, 'defeated');
  assert.equal(p1.dungeons.clearedCount, 1);
  assert.equal(p1.dungeons.activeCount, 1);
  assert.deepEqual(p1.discrepancies, p2.discrepancies); // Idempotent second preview

  // Doc-size estimator detects safe vs warning vs over-limit cleanly
  assert.equal(measureUnifiedStateBytes({ small: true }).status, 'safe');
  assert.equal(measureUnifiedStateBytes({ pad: 'x'.repeat(720_000) }).status, 'warning');
  assert.equal(measureUnifiedStateBytes({ pad: 'x'.repeat(1_060_000) }).status, 'over_limit');
});
