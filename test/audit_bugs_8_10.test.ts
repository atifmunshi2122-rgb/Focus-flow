import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  compactLifetimeSourceKeys,
  estimateDocumentBytes,
  MAX_INLINE_LIFETIME_KEYS,
} from '../src/features/gamification/unified/unifiedRpgEngine.ts';
import {
  calculateLegionBonuses,
  computeServerBossDamage,
  getLifetimeDedupeShardId,
  MAX_UNIFIED_STATE_DOC_BYTES,
} from '../server/unifiedRpgServerService.ts';

const WORKTREE_ROOT = path.resolve(import.meta.dirname, '..');

describe('Bugs 8–10 Regression Tests', () => {
  it('Bug 8: compactLifetimeSourceKeys bounds inline array without losing overflow keys and deterministic shard IDs stay valid', () => {
    const keys = Array.from({ length: MAX_INLINE_LIFETIME_KEYS + 350 }, (_, i) => `task:tsk_${i}`);
    // Include duplicates to verify dedupe
    keys.push('task:tsk_5', 'task:tsk_100');

    const { inlineKeys, overflowKeys } = compactLifetimeSourceKeys(keys, MAX_INLINE_LIFETIME_KEYS);
    assert.equal(inlineKeys.length, MAX_INLINE_LIFETIME_KEYS);
    assert.equal(overflowKeys.length, 350);
    // Zero keys lost: union equals full unique set
    const union = new Set([...overflowKeys, ...inlineKeys]);
    assert.equal(union.size, MAX_INLINE_LIFETIME_KEYS + 350);
    assert.ok(overflowKeys.includes('task:tsk_0'));
    assert.ok(inlineKeys.includes(`task:tsk_${MAX_INLINE_LIFETIME_KEYS + 349}`));

    // Shard ID is deterministic and bounded in shard_00..shard_15
    const s1 = getLifetimeDedupeShardId('task:tsk_42');
    const s2 = getLifetimeDedupeShardId('task:tsk_42');
    assert.equal(s1, s2);
    assert.match(s1, /^shard_(0[0-9]|1[0-5])$/);

    // Document size estimate is accurate and below Firestore 1 MiB budget
    assert.ok(MAX_UNIFIED_STATE_DOC_BYTES < 1_048_576);
    assert.ok(estimateDocumentBytes({ inlineKeys }) < MAX_UNIFIED_STATE_DOC_BYTES);
  });

  it('Bug 9: calculateLegionBonuses applies passive stats once per ally id and boosts server Boss damage', () => {
    const allies = [
      { id: 'a1', name: 'Igris', origin: 'Focus', rank: 'E', bonusStat: 'STR', bonusAmount: 2, summonedAt: '2026-12-27T00:00:00Z' },
      { id: 'a1', name: 'Igris Dup', origin: 'Focus', rank: 'E', bonusStat: 'STR', bonusAmount: 2, summonedAt: '2026-12-27T00:00:00Z' },
      { id: 'a2', name: 'Iron', origin: 'Focus', rank: 'E', bonusStat: 'STR', bonusAmount: 1, summonedAt: '2026-12-27T00:00:00Z' },
      { id: 'a3', name: 'Tusk', origin: 'Study', rank: 'E', bonusStat: 'INT', bonusAmount: 3, summonedAt: '2026-12-27T00:00:00Z' },
      { id: 'a4', name: 'Invalid', origin: 'X', rank: 'E', bonusStat: 'FAKE', bonusAmount: 9, summonedAt: '2026-12-27T00:00:00Z' },
    ];

    const summary = calculateLegionBonuses(allies);
    assert.equal(summary.activeAllyCount, 3);
    assert.equal(summary.byStat.STR, 3); // duplicate a1 ignored!
    assert.equal(summary.byStat.INT, 3);
    assert.equal(summary.combatBossDamageBonus, 1); // floor(3/3)
    assert.equal(summary.academicBossDamageBonus, 1); // floor(3/3)

    const baseFocusDmg = computeServerBossDamage(
      { type: 'VERIFIED_FOCUS_SESSION_COMPLETED', verified: true },
      [],
      []
    );
    const boostedFocusDmg = computeServerBossDamage(
      { type: 'VERIFIED_FOCUS_SESSION_COMPLETED', verified: true },
      [],
      allies
    );
    assert.equal(baseFocusDmg, 1);
    assert.equal(boostedFocusDmg, 2);

    const baseStudyDmg = computeServerBossDamage(
      { type: 'STUDY_TOPIC_MASTERED', verified: true },
      [],
      []
    );
    const boostedStudyDmg = computeServerBossDamage(
      { type: 'STUDY_TOPIC_MASTERED', verified: true },
      [],
      allies
    );
    assert.equal(baseStudyDmg, 1);
    assert.equal(boostedStudyDmg, 2);

    // Unverified event always deals 0 damage
    assert.equal(
      computeServerBossDamage({ type: 'VERIFIED_FOCUS_SESSION_COMPLETED', verified: false }, [], allies),
      0
    );
  });

  it('Bug 10: firestoreService.updateTask clones Study OS linkage fields and order on recurring task completion', () => {
    const src = fs.readFileSync(path.join(WORKTREE_ROOT, 'src/lib/firestoreService.ts'), 'utf8');
    const cloneStart = src.indexOf('await this.createTask(userId, {');
    assert.ok(cloneStart > 0);
    const cloneBlock = src.slice(cloneStart, cloneStart + 700);

    for (const field of [
      'order: next.order ?? 0',
      'subjectId: next.subjectId ?? null',
      'subjectCode: next.subjectCode ?? null',
      'topicId: next.topicId ?? null',
      'unit: next.unit ?? null',
      'subtopicTitle: next.subtopicTitle ?? null',
    ]) {
      assert.ok(cloneBlock.includes(field), `Missing cloned field: ${field}`);
    }
  });
});
