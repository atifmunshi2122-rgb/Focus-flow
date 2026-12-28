import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const memStore = new Map<string, string>();
if (typeof globalThis.localStorage === 'undefined') {
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: (k: string) => memStore.get(k) ?? null,
      setItem: (k: string, v: string) => {
        memStore.set(k, String(v));
      },
      removeItem: (k: string) => {
        memStore.delete(k);
      },
      clear: () => {
        memStore.clear();
      },
    },
    configurable: true,
  });
}
import {
  acceptAllEligibleDailyQuests,
  buildBriefingNarrationScript,
  classifyBriefingTasks,
  hasLaunchBriefingRun,
  partitionBriefingQuests,
  resetLaunchBriefingCoordinatorForTests,
  tryAcquireLaunchBriefingSlot,
} from '../src/features/gamification/systemPopup/dailyMissionBriefing.ts';
import {
  createDefaultSystemPopupState,
  getDateKeyInTimezone,
  loadSystemPopupState,
  saveSystemPopupState,
} from '../src/features/gamification/systemPopup/systemPopupStore.ts';
import {
  DEFAULT_SYSTEM_AUDIO_PREFS,
  playBriefingNarration,
  resetSystemAudioEngineForTests,
} from '../src/features/gamification/systemPopup/systemAudioEngine.ts';
import type { Task } from '../src/types/index.ts';

function makeTask(partial: Partial<Task> & { id: string; title: string }): Task {
  return {
    priority: 'low',
    status: 'todo',
    category: 'Study',
    createdAt: '2026-12-20T08:00:00.000Z',
    updatedAt: '2026-12-20T08:00:00.000Z',
    ...partial,
  } as Task;
}

test('1. Launch coordinator: once per UID per document boot; resets cleanly on fresh launch', () => {
  resetLaunchBriefingCoordinatorForTests();
  assert.equal(hasLaunchBriefingRun('uid_a'), false);
  assert.equal(tryAcquireLaunchBriefingSlot('uid_a'), true);
  // StrictMode double-mount, rerenders & tab switches must NOT duplicate
  assert.equal(tryAcquireLaunchBriefingSlot('uid_a'), false);
  assert.equal(tryAcquireLaunchBriefingSlot('uid_a'), false);
  assert.equal(hasLaunchBriefingRun('uid_a'), true);

  // Separate UID gets its own isolated slot
  assert.equal(tryAcquireLaunchBriefingSlot('uid_b'), true);
  assert.equal(tryAcquireLaunchBriefingSlot('uid_b'), false);

  // Simulated fresh document boot (browser reload / new tab / PWA launch)
  resetLaunchBriefingCoordinatorForTests();
  assert.equal(tryAcquireLaunchBriefingSlot('uid_a'), true);
});

test('2. Task classification: overdue, due today, high-priority, upcoming & strict exclusion', () => {
  const todayStr = '2026-12-27';
  const tasks: Task[] = [
    makeTask({ id: 't_done', title: 'Already Done', status: 'completed', completedAt: '2026-12-27T04:00:00.000Z' }),
    makeTask({ id: 't_del', title: 'Deleted Task', deletedAt: '2026-12-26T10:00:00.000Z' }),
    makeTask({ id: 't_other_uid', title: 'Foreign User Task', userId: 'uid_other', priority: 'high' }),
    makeTask({ id: 't_upcoming', title: 'Future Exam Prep', dueDate: '2027-01-05', priority: 'medium' }),
    makeTask({ id: 't_overdue', title: 'Overdue Lab Report', dueDate: '2026-12-25', priority: 'medium', important: true }),
    makeTask({ id: 't_today', title: 'Complete DBMS Revision', dueDate: '2026-12-27', priority: 'high' }),
    makeTask({ id: 't_high', title: 'Finish OS Notes', priority: 'high' }),
    makeTask({ id: 't_imp', title: 'Review Resume', important: true }),
    makeTask({ id: 't_low1', title: 'Low Task 1' }),
    makeTask({ id: 't_low2', title: 'Low Task 2' }),
  ];

  const summary = classifyBriefingTasks({
    tasks,
    ownerUid: 'uid_me',
    todayStr,
    timezone: 'Asia/Kolkata',
  });

  assert.equal(summary.totalUnfinished, 7);
  assert.equal(summary.overdueCount, 1);
  assert.equal(summary.dueTodayCount, 1);
  assert.equal(summary.highPriorityCount, 2);
  assert.equal(summary.completedTodayCount, 1);

  // Strict priority order: overdue -> due_today -> high_priority -> important -> other
  assert.equal(summary.priorityTasks[0].task.id, 't_overdue');
  assert.equal(summary.priorityTasks[1].task.id, 't_today');
  assert.equal(summary.priorityTasks[2].task.id, 't_high');
  assert.equal(summary.priorityTasks[3].task.id, 't_imp');
  assert.equal(summary.priorityTasks.length, 5);
  assert.equal(summary.remainingTasks.length, 1);
  assert.equal(summary.upcomingTasks.length, 1);
  assert.equal(summary.upcomingTasks[0].task.id, 't_upcoming');
});

test('3. Empty task list yields truthful empty state and null completedTodayCount without timestamps', () => {
  const summary = classifyBriefingTasks({
    tasks: [],
    ownerUid: 'uid_empty',
    todayStr: '2026-12-27',
  });
  assert.equal(summary.totalUnfinished, 0);
  assert.equal(summary.priorityTasks.length, 0);
  assert.equal(summary.completedTodayCount, null);
});

test('4. acceptAllEligibleDailyQuests activates available daily quests only with 0 XP mutation', () => {
  const uid = 'uid_accept_all_test';
  const nowIso = new Date().toISOString();
  const todayStr = getDateKeyInTimezone(nowIso, 'Asia/Kolkata');
  const base = createDefaultSystemPopupState(uid, nowIso, 'Asia/Kolkata');
  saveSystemPopupState(base);

  const beforeXp = loadSystemPopupState(uid).totalXP;
  const partitionedBefore = partitionBriefingQuests(base.quests, todayStr);
  assert.ok(partitionedBefore.availableDaily.length > 0);
  assert.equal(partitionedBefore.activeDaily.length, 0);

  const res = acceptAllEligibleDailyQuests(uid, todayStr);
  assert.equal(res.acceptedCount, partitionedBefore.availableDaily.length);
  assert.equal(res.state.totalXP, beforeXp, 'Accepting quests must never mint XP');

  const partitionedAfter = partitionBriefingQuests(res.state.quests, todayStr);
  assert.equal(partitionedAfter.availableDaily.length, 0);
  assert.equal(partitionedAfter.activeDaily.length, partitionedBefore.availableDaily.length);
  // Weekly quests remain untouched (not prematurely accepted by Accept All Daily)
  assert.ok(partitionedAfter.weeklyQuests.every((q) => q.status === 'available'));
});

test('5. Dynamic narration script speaks real task titles, qualifiers, and respects skipIntro', () => {
  const todayStr = '2026-12-27';
  const state = createDefaultSystemPopupState('uid_voice', `${todayStr}T05:00:00.000Z`, 'Asia/Kolkata');
  const quests = partitionBriefingQuests(state.quests, todayStr);
  const tasksSummary = classifyBriefingTasks({
    tasks: [
      makeTask({ id: '1', title: 'Complete DBMS Revision', priority: 'high', dueDate: todayStr }),
      makeTask({ id: '2', title: 'Finish Operating Systems Notes', priority: 'medium' }),
    ],
    ownerUid: 'uid_voice',
    todayStr,
  });

  const script = buildBriefingNarrationScript({ quests, tasksSummary, mode: 'priority' });
  assert.ok(script.includes('System online'));
  assert.ok(script.includes('Complete DBMS Revision'));
  assert.ok(script.includes('Finish Operating Systems Notes'));
  assert.ok(script.includes('high priority'));
  assert.ok(script.includes('Study OS objective'));

  const resumed = buildBriefingNarrationScript({
    quests,
    tasksSummary,
    mode: 'priority',
    skipIntro: true,
  });
  assert.equal(resumed.includes('System online'), false, 'Unlock resume must not repeat introduction');
  assert.ok(resumed.includes('Complete DBMS Revision'));
});

test('6. Audio engine respects muted & voiceEnabled=false during briefing narration', async () => {
  resetSystemAudioEngineForTests();
  const mutedRes = await playBriefingNarration('Test dynamic script', {
    ...DEFAULT_SYSTEM_AUDIO_PREFS,
    muted: true,
  });
  assert.equal(mutedRes.voicePlayed, false);
  assert.equal(mutedRes.sfxPlayed, false);
  assert.equal(mutedRes.reason, 'muted');

  const disabledRes = await playBriefingNarration('Test dynamic script', {
    ...DEFAULT_SYSTEM_AUDIO_PREFS,
    soundEnabled: false,
    voiceEnabled: false,
  });
  assert.equal(disabledRes.voicePlayed, false);
  assert.equal(disabledRes.reason, 'voice_disabled');
});

test('7. Architecture hygiene: global mount, api.getTasks reuse, forceTts & zero permanent daily dedupe', () => {
  const repoRoot = path.resolve(import.meta.dirname, '..');
  const popupSrc = fs.readFileSync(
    path.join(repoRoot, 'src/features/gamification/systemPopup/SystemQuestPopup.tsx'),
    'utf8'
  );
  assert.ok(popupSrc.includes('tryAcquireLaunchBriefingSlot'));
  assert.ok(/api\s*\.getTasks\(\)/.test(popupSrc));
  assert.ok(popupSrc.includes('clientDataCache.getTasks()'));
  assert.ok(popupSrc.includes('playBriefingNarration'));
  assert.equal(popupSrc.includes('onSnapshot'), false);

  const audioSrc = fs.readFileSync(
    path.join(repoRoot, 'src/features/gamification/systemPopup/systemAudioEngine.ts'),
    'utf8'
  );
  assert.ok(audioSrc.includes('forceTts'));

  const briefingSrc = fs.readFileSync(
    path.join(repoRoot, 'src/features/gamification/systemPopup/dailyMissionBriefing.ts'),
    'utf8'
  );
  assert.equal(briefingSrc.includes('localStorage.setItem'), false, 'Launch coordinator must stay in-memory per boot');
});
