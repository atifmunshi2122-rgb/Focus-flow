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
import { classifyBriefingTasks } from '../src/features/gamification/systemPopup/dailyMissionBriefing.ts';
import type { Task } from '../src/types/index.ts';
import type { SystemQuest } from '../src/features/gamification/systemPopup/systemPopupStore.ts';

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

  it('compact modal removes dashboard clutter, preserves a11y/motion hygiene, and ships zero mockup numbers', () => {
    const modalSrc = fs.readFileSync(
      path.join(ROOT, 'src/features/gamification/systemPopup/DailyMissionBriefingModal.tsx'),
      'utf8'
    );
    const popupSrc = fs.readFileSync(
      path.join(ROOT, 'src/features/gamification/systemPopup/SystemQuestPopup.tsx'),
      'utf8'
    );

    // Clutter removed from popup (preserved elsewhere)
    assert.equal(modalSrc.includes('SYSTEM VOICE CONSOLE'), false);
    assert.equal(modalSrc.includes('Accept All Daily'), false);
    assert.equal(modalSrc.includes('briefing-mission-category'), false);
    assert.equal(modalSrc.includes('ACTIVE QUESTS'), false);
    assert.equal(modalSrc.includes('max-w-[1280px]'), false);

    // Core compact structure present
    assert.ok(modalSrc.includes('WELCOME BACK, HUNTER.'));
    assert.ok(modalSrc.includes('PRIORITY MISSIONS'));
    assert.ok(modalSrc.includes('START FOCUS SESSION'));
    assert.ok(modalSrc.includes('VIEW ALL MISSIONS'));
    assert.ok(modalSrc.includes('ObjectiveHorizonBackdropSvg'));

    // Zero hardcoded mockup values from the PDF illustration
    assert.equal(modalSrc.includes('2,450'), false);
    assert.equal(modalSrc.includes('Complete Math Module 1'), false);
    assert.equal(modalSrc.includes("Revise today's notes"), false);
    assert.equal(modalSrc.includes('7 DAYS'), false);

    // Preserved live data wiring & mute consent in SystemQuestPopup
    assert.ok(popupSrc.includes('loadUnifiedServerSnapshot'));
    assert.ok(popupSrc.includes('getGamificationProfile'));
    assert.ok(popupSrc.includes('stats={briefingStats}'));
    assert.ok(popupSrc.includes('onToggleMute={handleToggleMute}'));

    // 5 scrolling/overflow/layout regressions fixed:
    // 1. Pinned non-scrolling header above scroll body (emblem + close button never overlap/scroll away)
    assert.ok(modalSrc.includes('shrink-0 flex items-center justify-between gap-3 border-b'));
    // 2. Single scroll body strictly disables horizontal overflow
    assert.ok(modalSrc.includes('overflow-y-auto overflow-x-hidden overscroll-contain'));
    // 3. Background scroll locked and restored cleanly on unmount
    assert.ok(modalSrc.includes("bodyEl.style.position = 'fixed'"));
    assert.ok(modalSrc.includes('window.scrollTo(0, scrollY)'));
    // 4. Decor/glow clipped outside scroll container (no negative inset inside scroll area)
    assert.equal(modalSrc.includes('-inset-1 rounded-2xl blur-md'), false);
    // 5. Mission titles wrap up to 2 lines with full-title hover tooltip
    assert.ok(modalSrc.includes('title={item.title}'));
    assert.ok(modalSrc.includes('line-clamp-2 break-words text-[13px] font-bold leading-snug'));

    // 6. Compact voice recovery controls (PLAY VOICE / REPLAY / STOP / TEST VOICE + truthful status)
    assert.ok(modalSrc.includes('PLAY VOICE'));
    assert.ok(modalSrc.includes('REPLAY'));
    assert.ok(modalSrc.includes('STOP'));
    assert.ok(modalSrc.includes('TEST VOICE'));
    assert.ok(modalSrc.includes('describeSystemVoiceFailure'));
    assert.ok(modalSrc.includes('Speech unsupported in this browser'));
    assert.ok(modalSrc.includes('Voice disabled in settings'));
    assert.ok(modalSrc.includes('Voice muted'));

    // 7. Truthful online/cached status gating, date/timezone header, SYSTEM INITIALIZED, and 01/02/03 ordinals
    assert.ok(modalSrc.includes("const showOnlineBadge = tasksSourceLabel === 'live' && !tasksError;"));
    assert.ok(modalSrc.includes("const showCachedBadge = tasksSourceLabel === 'cached' && !tasksError;"));
    assert.ok(modalSrc.includes('SYSTEM INITIALIZED'));
    assert.ok(modalSrc.includes("String(idx + 1).padStart(2, '0')"));
    assert.ok(modalSrc.includes('{todayStr}'));
    assert.ok(modalSrc.includes('{timezone}'));
  });

  it('attributes Study OS, Habit OS, Health OS, and Quest Center source modules plus real subtask progress', () => {
    const todayStr = '2026-12-27';
    const tasksSummary = classifyBriefingTasks({
      tasks: [
        makeTask({ id: 't_obj', title: 'Primary Objective', dueDate: '2026-12-26', priority: 'high' }),
        makeTask({
          id: 't_study',
          title: 'Revise B-Trees',
          category: 'Study',
          dueDate: todayStr,
          subtasks: [
            { id: 's1', title: 'Read notes', done: true },
            { id: 's2', title: 'Solve 5 problems', done: false },
            { id: 's3', title: 'Flashcards', done: false },
          ],
        }),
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
    assert.equal(vm.missions[0].subtaskProgressLabel, '1/3 subtasks');
    assert.ok(vm.missions[0].typeLabel.includes('Study OS'));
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
