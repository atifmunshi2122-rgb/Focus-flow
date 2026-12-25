import test from 'node:test';
import assert from 'node:assert/strict';

import {
  acceptQuest,
  buildDefaultQuests,
  createDefaultSystemPopupState,
  createPersonalQuest,
  dismissTopNotification,
  enqueueSystemNotification,
  ensureCurrentPeriodQuests,
  getDateKeyInTimezone,
  getIsoWeekKey,
  loadSystemPopupState,
  queuePendingOfflineActivity,
  reconcileAuthoritativeXP,
  recordQuestProgress,
  recordVerifiedActivityForQuests,
  updateSystemPopupPrefs,
} from '../src/features/gamification/systemPopup/systemPopupStore.ts';

const memStore = new Map<string, string>();
if (typeof globalThis.localStorage === 'undefined') {
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: (k: string) => memStore.get(k) ?? null,
      setItem: (k: string, v: string) => void memStore.set(k, v),
      removeItem: (k: string) => void memStore.delete(k),
      clear: () => memStore.clear(),
    },
    configurable: true,
  });
}

test('SystemPopupState seeds period-scoped Daily & Weekly quests in Asia/Kolkata and queues without duplicates', () => {
  memStore.clear();
  const uid = 'pop_u1';
  const nowIso = '2026-12-25T10:00:00.000Z';
  const dailyKey = getDateKeyInTimezone(nowIso, 'Asia/Kolkata');
  const weeklyKey = getIsoWeekKey(dailyKey);
  const s = createDefaultSystemPopupState(uid, nowIso, 'Asia/Kolkata');
  assert.equal(s.totalXP, 0);
  assert.equal(s.level, 1);
  assert.equal(s.lastDailyKey, dailyKey);
  assert.equal(s.lastWeeklyKey, weeklyKey);
  assert.ok(s.quests.some((q) => q.id === `q_daily_${dailyKey}_tasks_3`));
  assert.ok(s.quests.some((q) => q.id === `q_weekly_${weeklyKey}_tasks_10`));

  const r1 = enqueueSystemNotification(uid, {
    dedupeKey: 'dq_1',
    kind: 'NEW_QUEST_AVAILABLE',
    title: 'Daily Execution Sprint',
    description: 'Complete 3 tasks',
    questId: `q_daily_${dailyKey}_tasks_3`,
    rewardXP: 120,
  });
  assert.equal(r1.enqueued, true);
  assert.equal(r1.state.queue.length, 1);

  const r2 = enqueueSystemNotification(uid, {
    dedupeKey: 'dq_1',
    kind: 'NEW_QUEST_AVAILABLE',
    title: 'Daily Execution Sprint',
    description: 'Complete 3 tasks',
    questId: `q_daily_${dailyKey}_tasks_3`,
    rewardXP: 120,
  });
  assert.equal(r2.enqueued, false);
  assert.equal(r2.state.queue.length, 1);

  const afterDismiss = dismissTopNotification(uid);
  assert.equal(afterDismiss.queue.length, 0);
  assert.equal(afterDismiss.history.length, 1);
  assert.ok(afterDismiss.history[0].dismissedAt);
});

test('System quests reject unverified manual progress; verified progress completes & prevents duplicate sourceId', () => {
  memStore.clear();
  const uid = 'pop_u2';
  const dailyKey = getDateKeyInTimezone(new Date(), 'Asia/Kolkata');
  const questId = `q_daily_${dailyKey}_tasks_3`;

  const acc = acceptQuest(uid, questId);
  assert.equal(acc.accepted, true);
  assert.equal(acceptQuest(uid, questId).accepted, false);

  // Unverified manual call MUST be rejected for system quests
  let s = recordQuestProgress(uid, questId, 1);
  assert.equal(s.quests.find((q) => q.id === questId)?.objectives[0].current, 0);

  // Verified activity advances matching active quests and deduplicates by sourceId
  s = recordVerifiedActivityForQuests(uid, 'task_completion', 'task_1');
  assert.equal(s.quests.find((q) => q.id === questId)?.objectives[0].current, 1);

  s = recordVerifiedActivityForQuests(uid, 'task_completion', 'task_1');
  assert.equal(s.quests.find((q) => q.id === questId)?.objectives[0].current, 1);

  s = recordVerifiedActivityForQuests(uid, 'task_completion', 'task_2');
  s = recordVerifiedActivityForQuests(uid, 'task_completion', 'task_3');
  assert.equal(s.quests.find((q) => q.id === questId)?.status, 'completed');
  assert.equal(s.totalXP, 120);
  assert.ok(s.history.some((h) => h.kind === 'QUEST_COMPLETED'));
});

test('Personal quests are SELF-REPORTED and never mint verified XP', () => {
  memStore.clear();
  const uid = 'pop_u_personal';
  const pq = createPersonalQuest(uid, {
    title: 'Master Algorithms',
    description: 'Solve 1 DP problem',
    objectiveLabel: 'Solve DP',
    target: 1,
    rewardXP: 500,
  });
  assert.equal(pq.created, true);
  assert.equal(pq.quest?.selfReported, true);

  // Duplicate title blocked
  assert.equal(
    createPersonalQuest(uid, {
      title: 'Master Algorithms',
      description: 'Dup',
      objectiveLabel: 'Dup',
      target: 1,
      rewardXP: 100,
    }).created,
    false
  );

  acceptQuest(uid, pq.quest!.id);
  const done = recordQuestProgress(uid, pq.quest!.id, 1, { selfReported: true });
  assert.equal(done.quests.find((q) => q.id === pq.quest!.id)?.status, 'completed');
  assert.equal(done.totalXP, 0);
});

test('Authoritative XP reconciliation prevents stale overwrite and queues LEVEL_UP on server level increase', () => {
  memStore.clear();
  const uid = 'pop_u_auth';
  let s = reconcileAuthoritativeXP(uid, 450, 1);
  assert.equal(s.isAuthoritativeXP, true);
  assert.equal(s.totalXP, 450);
  assert.equal(s.level, 1);

  // Stale lower server XP must not overwrite higher authoritative total
  s = reconcileAuthoritativeXP(uid, 200, 1);
  assert.equal(s.totalXP, 450);

  // Higher server XP triggers LEVEL_UP notification
  s = reconcileAuthoritativeXP(uid, 600, 2);
  assert.equal(s.totalXP, 600);
  assert.equal(s.level, 2);
  assert.ok(s.history.some((h) => h.kind === 'LEVEL_UP' && h.newLevel === 2));
});

test('Offline failed XP events queue as pending without advancing quest progress', () => {
  memStore.clear();
  const uid = 'pop_u_offline';
  const dailyKey = getDateKeyInTimezone(new Date(), 'Asia/Kolkata');
  const questId = `q_daily_${dailyKey}_tasks_3`;
  acceptQuest(uid, questId);

  const s = queuePendingOfflineActivity(uid, 'task_completion', 'task_off_1');
  assert.ok(s.pendingOfflineSources?.includes('task_completion:task_off_1'));
  assert.equal(s.quests.find((q) => q.id === questId)?.objectives[0].current, 0);
});

test('Daily/weekly rollover archives expired quests, preserves completed & personal quests, and emits new quests once', () => {
  const uid = 'pop_u_roll';
  const day1 = '2026-12-25T10:00:00.000Z';
  const day2 = '2026-12-26T10:00:00.000Z';
  const base = createDefaultSystemPopupState(uid, day1, 'Asia/Kolkata');
  const d1Tasks = base.quests.find((q) => q.id.endsWith('_tasks_3'))!;
  d1Tasks.status = 'completed';
  base.quests.unshift({
    id: 'q_personal_keep',
    cadence: 'personal',
    title: 'Keep Me',
    description: 'Stay active',
    objectives: [{ id: 'o1', label: 'Keep', current: 0, target: 1 }],
    rewardXP: 100,
    status: 'active',
    selfReported: true,
    createdAt: day1,
  });

  const rolled = ensureCurrentPeriodQuests(base, day2, 'Asia/Kolkata');
  assert.equal(rolled.rolledOver, true);
  assert.equal(rolled.state.quests.find((q) => q.id === 'q_personal_keep')?.status, 'active');
  assert.equal(rolled.state.quests.find((q) => q.id === d1Tasks.id)?.status, 'completed');
  assert.ok(rolled.state.quests.some((q) => q.id === 'q_daily_2026-12-26_tasks_3'));
  assert.ok(rolled.state.history.some((h) => h.kind === 'NEW_QUEST_AVAILABLE'));

  // Calling again on same day must NOT duplicate notifications
  const histLen = rolled.state.history.length;
  const second = ensureCurrentPeriodQuests(rolled.state, day2, 'Asia/Kolkata');
  assert.equal(second.rolledOver, false);
  assert.equal(second.state.history.length, histLen);
});

test('Offline persistence & mute/animation preferences work per UID', () => {
  memStore.clear();
  updateSystemPopupPrefs('pop_u3', { soundMuted: true, animationsDisabled: true });
  const loaded = loadSystemPopupState('pop_u3');
  assert.equal(loaded.prefs.soundMuted, true);
  assert.equal(loaded.prefs.animationsDisabled, true);

  const other = loadSystemPopupState('pop_u4');
  assert.equal(other.prefs.soundMuted, false);
  assert.equal(other.prefs.animationsDisabled, false);
});

test('buildDefaultQuests produces unique period-scoped IDs', () => {
  const qs = buildDefaultQuests('2026-12-25T10:00:00.000Z', 'Asia/Kolkata');
  const ids = new Set(qs.map((q) => q.id));
  assert.equal(ids.size, qs.length);
});
