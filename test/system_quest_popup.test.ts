import test from 'node:test';
import assert from 'node:assert/strict';

import {
  acceptQuest,
  createDefaultSystemPopupState,
  createPersonalQuest,
  dismissTopNotification,
  enqueueSystemNotification,
  loadSystemPopupState,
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

test('SystemPopupState seeds Daily & Weekly quests and queues notifications without duplicates', () => {
  memStore.clear();
  const uid = 'pop_u1';
  const init = createDefaultSystemPopupState(uid);
  assert.ok(init.quests.some((q) => q.cadence === 'daily' && q.title.includes('Daily Execution')));
  assert.ok(init.quests.some((q) => q.cadence === 'weekly' && q.title.includes('Weekly Task')));

  const r1 = enqueueSystemNotification(uid, {
    dedupeKey: 'daily_open_1',
    kind: 'NEW_QUEST_AVAILABLE',
    title: 'Daily Execution Sprint',
    description: 'Complete 3 tasks',
    questId: 'q_daily_tasks_3',
    rewardXP: 120,
  });
  assert.equal(r1.enqueued, true);
  assert.equal(r1.state.queue.length, 1);

  // Duplicate dedupeKey is rejected
  const r2 = enqueueSystemNotification(uid, {
    dedupeKey: 'daily_open_1',
    kind: 'NEW_QUEST_AVAILABLE',
    title: 'Daily Execution Sprint',
    description: 'Complete 3 tasks',
    questId: 'q_daily_tasks_3',
    rewardXP: 120,
  });
  assert.equal(r2.enqueued, false);
  assert.equal(r2.state.queue.length, 1);

  // Second distinct notification queues behind the first
  const r3 = enqueueSystemNotification(uid, {
    dedupeKey: 'weekly_avail_1',
    kind: 'WEEKLY_MISSION_AVAILABLE',
    title: 'Weekly Task Mastery',
    description: 'Complete 10 tasks',
    rewardXP: 350,
  });
  assert.equal(r3.enqueued, true);
  assert.equal(r3.state.queue.length, 2);

  const afterDismiss = dismissTopNotification(uid);
  assert.equal(afterDismiss.queue.length, 1);
  assert.equal(afterDismiss.queue[0].kind, 'WEEKLY_MISSION_AVAILABLE');
});

test('Accepting quest prevents duplicates, tracks progress, awards verified XP, and triggers LEVEL_UP', () => {
  memStore.clear();
  const uid = 'pop_u2';

  const acc = acceptQuest(uid, 'q_daily_tasks_3');
  assert.equal(acc.accepted, true);
  assert.equal(acc.state.quests.find((q) => q.id === 'q_daily_tasks_3')?.status, 'active');

  // Cannot accept the same quest twice
  const dupAcc = acceptQuest(uid, 'q_daily_tasks_3');
  assert.equal(dupAcc.accepted, false);

  // Progress 1/3 -> QUEST_IN_PROGRESS
  let s = recordQuestProgress(uid, 'q_daily_tasks_3', 1);
  assert.equal(s.quests.find((q) => q.id === 'q_daily_tasks_3')?.objectives[0].current, 1);
  assert.ok(s.history.some((h) => h.kind === 'QUEST_IN_PROGRESS'));

  // Progress 3/3 -> QUEST_COMPLETED + verified XP
  s = recordQuestProgress(uid, 'q_daily_tasks_3', 2);
  assert.equal(s.quests.find((q) => q.id === 'q_daily_tasks_3')?.status, 'completed');
  assert.equal(s.totalXP, 120);
  assert.ok(s.history.some((h) => h.kind === 'QUEST_COMPLETED'));

  // Personal quest with 500 XP triggers verified LEVEL_UP (Lv.1 -> Lv.2 at 500 totalXP)
  const pq = createPersonalQuest(uid, {
    title: 'Master Algorithms',
    description: 'Solve 5 DP problems',
    objectiveLabel: 'Solve DP',
    target: 1,
    rewardXP: 500,
  });
  assert.equal(pq.created, true);
  // Duplicate title blocked
  const dupPq = createPersonalQuest(uid, {
    title: 'Master Algorithms',
    description: 'Duplicate',
    objectiveLabel: 'Dup',
    target: 1,
    rewardXP: 100,
  });
  assert.equal(dupPq.created, false);

  acceptQuest(uid, pq.quest!.id);
  const leveled = recordQuestProgress(uid, pq.quest!.id, 1);
  assert.equal(leveled.level, 2);
  assert.ok(leveled.history.some((h) => h.kind === 'LEVEL_UP'));
});

test('Offline persistence & mute/animation preferences work per UID', () => {
  memStore.clear();
  updateSystemPopupPrefs('pop_u3', { soundMuted: true, animationsDisabled: true });
  const loaded = loadSystemPopupState('pop_u3');
  assert.equal(loaded.prefs.soundMuted, true);
  assert.equal(loaded.prefs.animationsDisabled, true);

  // Separate UID has independent defaults
  const other = loadSystemPopupState('pop_u4');
  assert.equal(other.prefs.soundMuted, false);
  assert.equal(other.prefs.animationsDisabled, false);
});

test('Verified activity hook advances matching active quests and deduplicates by sourceId', () => {
  memStore.clear();
  const uid = 'pop_u5';
  acceptQuest(uid, 'q_daily_tasks_3');
  acceptQuest(uid, 'q_weekly_tasks_10');

  let state = recordVerifiedActivityForQuests(uid, 'task_completion', 'task_1');
  assert.equal(state.quests.find((q) => q.id === 'q_daily_tasks_3')?.objectives[0].current, 1);
  assert.equal(state.quests.find((q) => q.id === 'q_weekly_tasks_10')?.objectives[0].current, 1);

  // Duplicate sourceId must be ignored
  state = recordVerifiedActivityForQuests(uid, 'task_completion', 'task_1');
  assert.equal(state.quests.find((q) => q.id === 'q_daily_tasks_3')?.objectives[0].current, 1);
  assert.equal(state.quests.find((q) => q.id === 'q_weekly_tasks_10')?.objectives[0].current, 1);

  // Distinct sourceId advances again
  state = recordVerifiedActivityForQuests(uid, 'task_completion', 'task_2');
  assert.equal(state.quests.find((q) => q.id === 'q_daily_tasks_3')?.objectives[0].current, 2);
});
