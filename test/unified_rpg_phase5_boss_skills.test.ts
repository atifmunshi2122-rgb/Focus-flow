import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import type { DatabaseSchema } from '../server/db.ts';
import {
  clearMemoryUnifiedStatesForTests,
  computeServerBossDamage,
  loadUnifiedServerState,
  recordServerUnifiedEvent,
  spawnNextServerBoss,
  unlockServerSkillNode,
} from '../server/unifiedRpgServerService.ts';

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

test('Phase 5.1: unlocking Skill Tree nodes measurably increases server Boss damage & tracks defeatedBossIds once', async () => {
  clearMemoryUnifiedStatesForTests();
  const db = makeEmptyDb();
  const uid = 'guest_p5_boss';

  // Seed enough baseline XP (Lv 4 => 2 SP) so user can unlock skill_acad_recall (1 SP) + skill_combat_tempo (1 SP)
  (db.gamificationProfiles as unknown as Array<Record<string, unknown>>).push({
    userId: uid,
    totalXP: 2500,
    level: 4,
    dailyXP: 0,
    weeklyXP: 0,
    monthlyXP: 0,
    longestStreak: 0,
    currentStreak: 0,
  });

  // Prime baseline state before adding test topics/sessions
  await loadUnifiedServerState(db, uid);

  // Before skill unlock: damage is strictly base 1
  assert.equal(
    computeServerBossDamage({ type: 'STUDY_TOPIC_MASTERED', verified: true }, []),
    1
  );
  assert.equal(
    computeServerBossDamage({ type: 'VERIFIED_FOCUS_SESSION_COMPLETED', verified: true }, []),
    1
  );

  // Unverified events ALWAYS deal 0 damage
  assert.equal(
    computeServerBossDamage({ type: 'STUDY_TOPIC_MASTERED', verified: false }, ['skill_acad_recall']),
    0
  );

  // Unlock skill_acad_recall (+2 academic Boss damage) & skill_combat_tempo (+2 combat Boss damage)
  const u1 = await unlockServerSkillNode(db, uid, 'skill_acad_recall');
  assert.equal(u1.status, 'unlocked');
  const u2 = await unlockServerSkillNode(db, uid, 'skill_combat_tempo');
  assert.equal(u2.status, 'unlocked');

  // Seed 2 topics + 2 focus sessions -> 3 + 3 + 3 + 3 = 12 >= 10 HP (defeats Boss!)
  for (let i = 1; i <= 2; i++) {
    (db.studyTopics as unknown as Array<Record<string, unknown>>).push({
      id: `p5_t_${i}`,
      userId: uid,
      subjectId: 's1',
      topic: `T${i}`,
      subtopic: `S${i}`,
      theory: true,
      practice: true,
      status: 'mastered',
      revisionCount: 0,
      deletedAt: null,
    });
    (db.focusSessions as unknown as Array<Record<string, unknown>>).push({
      id: `p5_f_${i}`,
      userId: uid,
      mode: 'work',
      status: 'completed',
      source: 'live_timer',
      serverVerified: true,
      durationMinutes: 30,
      deletedAt: null,
    });
  }

  const r1 = await recordServerUnifiedEvent(db, uid, {
    eventId: 'evt_p5_t1',
    sourceKey: 'topic:p5_t_1',
    ownerUid: uid,
    type: 'STUDY_TOPIC_MASTERED',
    sourceRecordId: 'p5_t_1',
    occurredAt: '2026-12-26T10:00:00.000Z',
    verified: false,
  });
  assert.equal(r1.profile.rpgState.activeBoss.currentHp, 7); // 10 - (1 + 2)

  const r2 = await recordServerUnifiedEvent(db, uid, {
    eventId: 'evt_p5_f1',
    sourceKey: 'focus:p5_f_1',
    ownerUid: uid,
    type: 'VERIFIED_FOCUS_SESSION_COMPLETED',
    sourceRecordId: 'p5_f_1',
    occurredAt: '2026-12-26T10:30:00.000Z',
    verified: false,
  });
  assert.equal(r2.profile.rpgState.activeBoss.currentHp, 4); // 7 - (1 + 2)

  const r3 = await recordServerUnifiedEvent(db, uid, {
    eventId: 'evt_p5_t2',
    sourceKey: 'topic:p5_t_2',
    ownerUid: uid,
    type: 'STUDY_TOPIC_MASTERED',
    sourceRecordId: 'p5_t_2',
    occurredAt: '2026-12-26T11:00:00.000Z',
    verified: false,
  });
  assert.equal(r3.profile.rpgState.activeBoss.currentHp, 1); // 4 - 3

  const r4 = await recordServerUnifiedEvent(db, uid, {
    eventId: 'evt_p5_f2',
    sourceKey: 'focus:p5_f_2',
    ownerUid: uid,
    type: 'VERIFIED_FOCUS_SESSION_COMPLETED',
    sourceRecordId: 'p5_f_2',
    occurredAt: '2026-12-26T11:30:00.000Z',
    verified: false,
  });
  assert.equal(r4.profile.rpgState.activeBoss.currentHp, 0);
  assert.equal(r4.profile.rpgState.activeBoss.defeated, true);
  assert.deepEqual(r4.profile.rpgState.defeatedBossIds, ['boss_weekly_deadline']);

  // Idempotent spawn-next-boss using previousBossId
  const s1 = await spawnNextServerBoss(db, uid, 'boss_weekly_deadline');
  assert.equal(s1.status, 'spawned');
  assert.equal(s1.rpgState.activeBoss.maxHp, 14); // round(10 * 1.35) = 14
  const sDup = await spawnNextServerBoss(db, uid, 'boss_weekly_deadline');
  assert.equal(sDup.status, 'already_spawned');
});

test('Phase 5.2: HunterSystemView obeys Rules of Hooks (no hooks after Game Mode early return)', () => {
  const src = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/gamification/HunterSystemView.tsx'),
    'utf8'
  );
  const earlyReturnIdx = src.indexOf('if (!gameMode.gameModeEnabled) {');
  assert.ok(earlyReturnIdx > 0, 'Expected Game Mode OFF early return');
  const afterReturn = src.slice(earlyReturnIdx);
  assert.doesNotMatch(
    afterReturn,
    /\b(useState|useEffect|useMemo|useCallback|useRef)\s*(<[^>]*>)?\s*\(/,
    'No React hooks may be called after if (!gameMode.gameModeEnabled)'
  );
});
