import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  buildCompactBriefingViewModel,
  buildCompactDailyObjective,
  buildCompactDailyProgress,
  buildCompactPriorityMissions,
  MAX_COMPACT_PRIORITY_MISSIONS,
} from '../src/features/gamification/systemPopup/compactBriefingModel.ts';
import {
  acceptAllEligibleDailyQuests,
  classifyBriefingTasks,
} from '../src/features/gamification/systemPopup/dailyMissionBriefing.ts';
import {
  acceptQuest,
  createDefaultSystemPopupState,
  saveSystemPopupState,
  type SystemQuest,
} from '../src/features/gamification/systemPopup/systemPopupStore.ts';
import type { Task } from '../src/types/index.ts';

const ROOT = path.resolve(import.meta.dirname, '..');

function makeTask(partial: Partial<Task> & { id: string; title: string }): Task {
  return {
    priority: 'medium',
    status: 'todo',
    category: 'Study',
    createdAt: '2026-12-20T08:00:00.000Z',
    updatedAt: '2026-12-20T08:00:00.000Z',
    ...partial,
  } as Task;
}

function makeQuest(partial: Partial<SystemQuest> & { id: string; title: string }): SystemQuest {
  return {
    cadence: 'daily',
    description: 'Real daily quest',
    objectives: [{ id: 'obj_1', label: 'Complete objective', current: 0, target: 2 }],
    rewardXP: 40,
    status: 'active',
    createdAt: '2026-12-27T00:00:00.000Z',
    periodKey: '2026-12-27',
    ...partial,
  };
}

describe('Compact Hunter System Daily Briefing Redesign', () => {
  it('promotes real priority task as TODAY\'S OBJECTIVE and caps priority missions at 3 without duplication', () => {
    const todayStr = '2026-12-27';
    const tasksSummary = classifyBriefingTasks({
      tasks: [
        makeTask({ id: 't1', title: 'Complete DBMS Revision', dueDate: '2026-12-26', priority: 'high' }),
        makeTask({ id: 't2', title: 'Revise OS Notes', dueDate: todayStr, priority: 'medium' }),
        makeTask({ id: 't3', title: 'Solve Graphs Set', priority: 'high' }),
        makeTask({ id: 't4', title: 'Clean Inbox', priority: 'low' }),
      ],
      ownerUid: 'uid_compact',
      todayStr,
    });
    const quests = {
      activeDaily: [makeQuest({ id: 'q1', title: 'Focus Sprint', rewardXP: 50 })],
      availableDaily: [makeQuest({ id: 'q2', title: 'Habit Streak Check', status: 'available', rewardXP: 30 })],
      completedDaily: [makeQuest({ id: 'q3', title: 'Morning Plan', status: 'completed', rewardXP: 20 })],
      weeklyQuests: [],
    };

    const vm = buildCompactBriefingViewModel({
      quests,
      tasksSummary,
      todayStr,
      stats: { level: 8, totalXP: 1940, streakDays: 5 },
    });

    // Objective is top overdue task (with genuine ACTIVE badge)
    assert.equal(vm.objective.title, 'Complete DBMS Revision');
    assert.equal(vm.objective.isActive, true);
    assert.equal(vm.objective.sourceKind, 'task');

    // Progress comes from real daily quests (1 completed / 3 total)
    assert.equal(vm.progress.completed, 1);
    assert.equal(vm.progress.total, 3);
    assert.equal(vm.progress.percent, 33);

    // Strictly capped at 3 non-duplicate rows with exact remaining count
    assert.equal(vm.missions.length, MAX_COMPACT_PRIORITY_MISSIONS);
    assert.equal(vm.missions.some((m) => m.id === 'task:t1'), false);
    assert.equal(vm.totalEligibleMissions, 5); // t2, t3, t4, q1, q2
    assert.equal(vm.remainingMissionCount, 2);

    // Tasks never fabricate XP rewards
    assert.equal(vm.missions[0].xpReward, undefined);

    // Live stats preserved accurately
    assert.deepEqual(vm.stats, { level: 8, totalXP: 1940, streakDays: 5 });
  });

  it('handles 0, 1, 2, and >3 priority missions plus long titles and hourly_checkin mode cleanly', () => {
    const todayStr = '2026-12-27';
    const emptyQuests = { activeDaily: [], availableDaily: [], completedDaily: [], weeklyQuests: [] };

    // 1 mission total -> promoted to objective, still shown once cleanly when it is the sole candidate
    const oneTaskSummary = classifyBriefingTasks({
      tasks: [
        makeTask({
          id: 't_long',
          title: 'Complete Distributed Systems Consensus Protocol Paper Reading & Verification Notes for Seminar',
          dueDate: todayStr,
          priority: 'high',
        }),
      ],
      ownerUid: 'uid_counts',
      todayStr,
    });
    const oneVm = buildCompactBriefingViewModel({
      quests: emptyQuests,
      tasksSummary: oneTaskSummary,
      todayStr,
      mode: 'hourly_checkin',
      stats: { level: 3, totalXP: 420, streakDays: 1 },
    });
    assert.equal(oneVm.objective.eyebrow, 'CURRENT FOCUS CHECK');
    assert.equal(oneVm.missions.length, 1);
    assert.equal(oneVm.remainingMissionCount, 0);
    assert.equal(oneVm.missions[0].dueLabel, 'Due Today');
    assert.equal(oneVm.missions[0].priorityLabel, 'High Priority');
    assert.ok(oneVm.missions[0].typeLabel.includes('Due Today'));
    assert.ok(oneVm.missions[0].typeLabel.includes('High Priority'));

    // 2 additional missions beyond objective -> shows 2 rows, 0 remaining
    const threeTasksSummary = classifyBriefingTasks({
      tasks: [
        makeTask({ id: 't_main', title: 'Main Objective', dueDate: '2026-12-26', priority: 'high' }),
        makeTask({ id: 't_a', title: 'Second Task', dueDate: todayStr }),
        makeTask({ id: 't_b', title: 'Third Task', priority: 'high' }),
      ],
      ownerUid: 'uid_counts',
      todayStr,
    });
    const twoVm = buildCompactBriefingViewModel({
      quests: emptyQuests,
      tasksSummary: threeTasksSummary,
      todayStr,
      stats: { level: 3, totalXP: 420, streakDays: 2 },
    });
    assert.equal(twoVm.missions.length, 2);
    assert.equal(twoVm.remainingMissionCount, 0);
  });

  it('keeps real rewardXP on daily quests and handles empty/unavailable states honestly without mock values', () => {
    const todayStr = '2026-12-27';
    const emptyTasks = classifyBriefingTasks({
      tasks: [],
      ownerUid: 'uid_empty',
      todayStr,
    });
    const emptyQuests = { activeDaily: [], availableDaily: [], completedDaily: [], weeklyQuests: [] };

    const emptyVm = buildCompactBriefingViewModel({
      quests: emptyQuests,
      tasksSummary: emptyTasks,
      todayStr,
      stats: { level: null, totalXP: Number.NaN, streakDays: -1 },
    });

    assert.equal(emptyVm.objective.sourceKind, 'empty');
    assert.equal(emptyVm.objective.isActive, false);
    assert.equal(emptyVm.progress.total, null);
    assert.equal(emptyVm.missions.length, 0);
    assert.equal(emptyVm.remainingMissionCount, 0);
    assert.deepEqual(emptyVm.stats, { level: null, totalXP: null, streakDays: null });

    // Only available daily quest -> objective is NOT falsely flagged active
    const availObjective = buildCompactDailyObjective({
      quests: {
        activeDaily: [],
        availableDaily: [makeQuest({ id: 'qa', title: 'Read 1 Chapter', status: 'available', rewardXP: 45 })],
        completedDaily: [],
        weeklyQuests: [],
      },
      tasksSummary: emptyTasks,
    });
    assert.equal(availObjective.isActive, false);

    // Quest item surfaces real rewardXP while keeping 0-XP quests undefined
    const missionBundle = buildCompactPriorityMissions({
      quests: {
        activeDaily: [
          makeQuest({ id: 'q_pos', title: 'Verified Study Block', rewardXP: 60 }),
          makeQuest({ id: 'q_zero', title: 'Free Practice', rewardXP: 0 }),
        ],
        availableDaily: [],
        completedDaily: [],
        weeklyQuests: [],
      },
      tasksSummary: emptyTasks,
      todayStr,
    });
    assert.equal(missionBundle.items[0].xpReward, 60);
    assert.equal(missionBundle.items[1].xpReward, undefined);

    // Task completion timestamp fallback works when zero daily quests exist
    const tsTasks = classifyBriefingTasks({
      tasks: [
        makeTask({ id: 'done1', title: 'Done 1', status: 'completed', completedAt: `${todayStr}T04:00:00.000Z` }),
        makeTask({ id: 'todo1', title: 'Todo 1' }),
      ],
      ownerUid: 'uid_empty',
      todayStr,
    });
    const tsProgress = buildCompactDailyProgress({ quests: emptyQuests, tasksSummary: tsTasks });
    assert.equal(tsProgress.completed, 1);
    assert.equal(tsProgress.total, 2);
    assert.equal(tsProgress.percent, 50);
  });

  it('accepting a single quest or accepting all daily quests never awards XP or Coins', () => {
    const mem = new Map<string, string>();
    const origLs = globalThis.localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => mem.get(k) ?? null,
        setItem: (k: string, v: string) => mem.set(k, String(v)),
        removeItem: (k: string) => mem.delete(k),
        clear: () => mem.clear(),
      },
    });

    try {
      const uid = 'uid_accept_zero_xp';
      const initial = createDefaultSystemPopupState(uid, new Date().toISOString(), 'Asia/Kolkata');
      saveSystemPopupState(initial);

      const firstDaily = initial.quests.find((q) => q.cadence === 'daily' && q.status === 'available');
      assert.ok(firstDaily, 'expected an available daily quest');

      const single = acceptQuest(uid, firstDaily.id);
      assert.equal(single.state.totalXP, initial.totalXP);
      assert.equal(single.state.level, initial.level);
      assert.equal(
        single.state.quests.find((q) => q.id === firstDaily.id)?.status,
        'active'
      );

      const all = acceptAllEligibleDailyQuests(uid, firstDaily.periodKey ?? '');
      assert.equal(all.state.totalXP, initial.totalXP);
      assert.equal(all.state.level, initial.level);
    } finally {
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: origLs });
    }
  });

  it('compact modal enforces 5-section hierarchy, removes voice console & dashboard clutter, and preserves a11y/motion hygiene', () => {
    const modalSrc = fs.readFileSync(
      path.join(ROOT, 'src/features/gamification/systemPopup/DailyMissionBriefingModal.tsx'),
      'utf8'
    );
    const decorSrc = fs.readFileSync(
      path.join(ROOT, 'src/features/gamification/systemPopup/HunterBriefingHudDecor.tsx'),
      'utf8'
    );
    const popupSrc = fs.readFileSync(
      path.join(ROOT, 'src/features/gamification/systemPopup/SystemQuestPopup.tsx'),
      'utf8'
    );

    // Clutter removed from popup (preserved in dedicated destinations)
    assert.equal(modalSrc.includes('SYSTEM VOICE CONSOLE'), false);
    assert.equal(modalSrc.includes('TEST VOICE'), false);
    assert.equal(modalSrc.includes('Accept All Daily'), false);
    assert.equal(modalSrc.includes('briefing-mission-category'), false);
    assert.equal(modalSrc.includes('ACTIVE QUESTS'), false);
    assert.equal(modalSrc.includes('max-w-[1280px]'), false);

    // No constant ambient particle loops in briefing HUD decor
    assert.equal(decorSrc.includes('AMBIENT_DUST'), false);
    assert.equal(decorSrc.includes('ff-hunter-dust'), false);

    // Core 5-section compact structure & balanced desktop width (900px) present
    assert.ok(modalSrc.includes('lg:max-w-[900px]'));
    assert.ok(modalSrc.includes('WELCOME BACK, HUNTER.'));
    assert.ok(modalSrc.includes('PRIORITY MISSIONS'));
    assert.ok(modalSrc.includes('START FOCUS SESSION'));
    assert.ok(modalSrc.includes('VIEW ALL MISSIONS'));
    assert.ok(modalSrc.includes('ObjectiveHorizonBackdropSvg'));
    assert.ok(modalSrc.includes('ACCEPTED'));

    // Zero hardcoded mockup values from the visual concept
    assert.equal(modalSrc.includes('2,450'), false);
    assert.equal(modalSrc.includes('Complete Math Module 1'), false);
    assert.equal(modalSrc.includes("Revise today's notes"), false);
    assert.equal(modalSrc.includes('7 DAYS'), false);

    // Preserved live data wiring & mute consent in SystemQuestPopup
    assert.ok(popupSrc.includes('loadUnifiedServerSnapshot'));
    assert.ok(popupSrc.includes('getGamificationProfile'));
    assert.ok(popupSrc.includes('stats={briefingStats}'));
    assert.ok(popupSrc.includes('onToggleMute={handleToggleMute}'));

    // Scrolling/overflow/layout invariants preserved
    assert.ok(modalSrc.includes('shrink-0 flex items-center justify-between gap-3 border-b'));
    assert.ok(modalSrc.includes('overflow-y-auto overflow-x-hidden overscroll-contain'));
    assert.ok(modalSrc.includes("bodyEl.style.position = 'fixed'"));
    assert.ok(modalSrc.includes('window.scrollTo(0, scrollY)'));
    assert.ok(modalSrc.includes('title={item.title}'));
    assert.ok(modalSrc.includes('line-clamp-2 break-words'));

    // Truthful online/cached status gating, date/timezone header, SYSTEM INITIALIZED, and 01/02/03 ordinals
    assert.ok(modalSrc.includes("const showOnlineBadge = tasksSourceLabel === 'live' && !tasksError;"));
    assert.ok(modalSrc.includes("const showCachedBadge = tasksSourceLabel === 'cached' && !tasksError;"));
    assert.ok(modalSrc.includes('SYSTEM INITIALIZED'));
    assert.ok(modalSrc.includes("String(idx + 1).padStart(2, '0')"));
    assert.ok(modalSrc.includes('{todayStr}'));
    assert.ok(modalSrc.includes('{timezone}'));

    // Conditional autoplay recovery preserved in header without cluttering footer
    assert.ok(modalSrc.includes('PLAY VOICE'));
    assert.ok(modalSrc.includes('describeSystemVoiceFailure'));
  });

  it('attributes Study OS, Habit OS, Health OS, and Quest Center source modules plus distinct category & subtask progress', () => {
    const todayStr = '2026-12-27';
    const tasksSummary = classifyBriefingTasks({
      tasks: [
        makeTask({ id: 't_obj', title: 'Primary Objective', dueDate: '2026-12-26', priority: 'high' }),
        makeTask({
          id: 't_study',
          title: 'Revise B-Trees',
          category: 'Revision',
          subjectCode: 'DBMS',
          dueDate: todayStr,
          priority: 'high',
          subtasks: [
            { id: 's1', title: 'Read notes', done: true },
            { id: 's2', title: 'Solve 5 problems', done: false },
            { id: 's3', title: 'Flashcards', done: false },
          ],
        } as Partial<Task> & { id: string; title: string }),
        makeTask({ id: 't_habit', title: 'Evening Reading Habit', category: 'Habit', priority: 'high' }),
        makeTask({ id: 't_health', title: '30m Mobility Session', category: 'Health', priority: 'medium' }),
      ],
      ownerUid: 'uid_modules',
      todayStr,
    });
    const quests = {
      activeDaily: [makeQuest({ id: 'q_center', title: 'Complete 2 Focus Blocks', rewardXP: 40 })],
      availableDaily: [],
      completedDaily: [],
      weeklyQuests: [],
    };

    const vm = buildCompactBriefingViewModel({
      quests,
      tasksSummary,
      todayStr,
      stats: { level: 4, totalXP: 620, streakDays: 3 },
    });

    assert.equal(vm.missions.length, 3);
    assert.equal(vm.missions[0].sourceModuleLabel, 'Study OS');
    assert.equal(vm.missions[0].categoryLabel, 'Revision');
    assert.equal(vm.missions[0].priorityLabel, 'High Priority');
    assert.equal(vm.missions[0].dueLabel, 'Due Today');
    assert.equal(vm.missions[0].subtaskProgressLabel, '1/3 subtasks');
    assert.ok(vm.missions[0].typeLabel.includes('Study OS'));
    assert.ok(vm.missions[0].typeLabel.includes('Revision'));
    assert.ok(vm.missions[0].typeLabel.includes('Due Today'));
    assert.ok(vm.missions[0].typeLabel.includes('High Priority'));
    assert.ok(vm.missions[0].typeLabel.includes('1/3 subtasks'));

    assert.equal(vm.missions[1].sourceModuleLabel, 'Habit OS');
    assert.equal(vm.missions[2].sourceModuleLabel, 'Health OS');

    // Quest Center attribution when quest is included
    const questOnlyBundle = buildCompactPriorityMissions({
      quests,
      tasksSummary: classifyBriefingTasks({ tasks: [], ownerUid: 'uid_modules', todayStr }),
      todayStr,
    });
    assert.equal(questOnlyBundle.items[0].sourceModuleLabel, 'Quest Center');
    assert.ok(questOnlyBundle.items[0].typeLabel.includes('Quest Center'));
  });
});
