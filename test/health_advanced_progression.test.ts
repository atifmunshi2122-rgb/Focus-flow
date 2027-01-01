import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateHunterJourney } from '../src/lib/fitness/hunterJourneyEngine.ts';
import {
  evaluateWeeklyDungeon,
  getWeeklyBounds,
  reconcilePastWeeklyDungeons,
  resolveWeeklyDungeonDifficulty,
} from '../src/lib/fitness/weeklyDungeonEngine.ts';
import {
  evaluateDynamicQuests,
  generateDynamicQuestsForDate,
  resolveDynamicQuestDifficulty,
} from '../src/lib/fitness/dynamicQuestEngine.ts';
import { defaultHealthSystemState } from '../src/lib/fitness/healthSystemEngine.ts';
import { loadFitnessStore } from '../src/lib/fitnessEngine.ts';
import { loadHomeWorkoutStore } from '../src/lib/homeWorkoutEngine.ts';
import { loadMobilityStore } from '../src/lib/fitness/mobilityEngine.ts';
import { loadRecoveryStore } from '../src/lib/fitness/recoveryEngine.ts';
import type { FocusSession, Task } from '../src/types/index.ts';

test('Journey Map: derives real milestones, preserves non-regression, and never fabricates dates', () => {
  const state = defaultHealthSystemState();
  state.profile.onboardingCompleted = true;
  state.awakeningCompleted = true;

  const fitnessStore = loadFitnessStore('jm_uid');
  const homeStore = loadHomeWorkoutStore('jm_uid');
  const mobilityStore = loadMobilityStore('jm_uid');
  const recoveryStore = loadRecoveryStore('jm_uid');

  fitnessStore.workouts.push({
    id: 'w1',
    date: '2026-12-28',
    title: 'Push',
    category: 'home',
    durationMinutes: 25,
    exercises: [],
    prsBroken: [],
    createdAt: '2026-12-28T10:00:00.000Z',
  });

  const eval1 = evaluateHunterJourney({
    systemState: state,
    fitnessStore,
    homeWorkoutStore: homeStore,
    mobilityStore,
    recoveryStore,
    focusSessions: [],
    hunterLevel: 5,
    hunterRank: 'D',
    consistencyStreak: 3,
    unlockedAchievementsCount: 2,
  });

  const init = eval1.milestones.find((m) => m.id === 'jm_init');
  const firstWorkout = eval1.milestones.find((m) => m.id === 'jm_first_workout');
  const level5 = eval1.milestones.find((m) => m.id === 'jm_level_5');
  const boss1 = eval1.milestones.find((m) => m.id === 'jm_boss_1');

  assert.equal(init?.completed, true);
  assert.equal(init?.completedAt, null); // onboardingCompletedAt absent -> not fabricated
  assert.equal(firstWorkout?.completed, true);
  assert.equal(firstWorkout?.completedAt, '2026-12-28');
  assert.equal(level5?.completed, true);
  assert.equal(level5?.completedAt, null);
  assert.equal(boss1?.completed, false);

  // Non-regression: persistedDates keeps milestone completed even if transient count drops
  const eval2 = evaluateHunterJourney({
    systemState: state,
    fitnessStore,
    homeWorkoutStore: homeStore,
    mobilityStore,
    recoveryStore,
    focusSessions: [],
    hunterLevel: 1,
    hunterRank: 'E',
    consistencyStreak: 0,
    unlockedAchievementsCount: 0,
    persistedDates: { jm_level_5: null },
  });
  assert.equal(eval2.milestones.find((m) => m.id === 'jm_level_5')?.completed, true);
});

test('Weekly Dungeon: computes weekly bounds, difficulty, real progress, and expiration', () => {
  const bounds = getWeeklyBounds('2026-12-30', 'Asia/Kolkata'); // Wednesday
  assert.equal(bounds.weekStart, '2026-12-28'); // Monday
  assert.equal(bounds.weekEnd, '2027-01-03');   // Sunday

  const fitnessStore = loadFitnessStore('wd_uid');
  const homeStore = loadHomeWorkoutStore('wd_uid');
  const recoveryStore = loadRecoveryStore('wd_uid');
  const focusSessions: FocusSession[] = [
    {
      id: 'fs1',
      userId: 'wd_uid',
      taskId: null,
      mode: 'work',
      durationMinutes: 60,
      durationSeconds: 3600,
      completed: true,
      startedAt: '2026-12-29T09:00:00.000Z',
      endedAt: '2026-12-29T10:00:00.000Z',
    },
  ];

  // Prior week empty -> NORMAL difficulty
  const diff = resolveWeeklyDungeonDifficulty({
    fitnessStore,
    homeWorkoutStore: homeStore,
    focusSessions,
    currentWeekStart: bounds.weekStart,
  });
  assert.equal(diff, 'NORMAL');

  // Add 2 workouts + 3 consistent days + 1 recovery day this week -> COMPLETED
  fitnessStore.workouts.push(
    { id: 'w1', date: '2026-12-28', title: 'A', category: 'home', durationMinutes: 20, exercises: [], prsBroken: [], createdAt: '2026-12-28T09:00:00.000Z' },
    { id: 'w2', date: '2026-12-29', title: 'B', category: 'home', durationMinutes: 20, exercises: [], prsBroken: [], createdAt: '2026-12-29T09:00:00.000Z' }
  );
  fitnessStore.dailyLogs['2026-12-30'] = { date: '2026-12-30', waterMl: 3000, steps: 0, sleepHours: 7.5 };

  const completedDungeon = evaluateWeeklyDungeon({
    todayStr: '2026-12-30',
    timezone: 'Asia/Kolkata',
    onboardingCompleted: true,
    fitnessStore,
    homeWorkoutStore: homeStore,
    recoveryStore,
    focusSessions,
  });
  assert.equal(completedDungeon.record.status, 'COMPLETED');
  assert.equal(completedDungeon.completedObjectivesCount, 4);
  assert.equal(completedDungeon.statusBannerCopy, 'DUNGEON CLEARED');

  // Past week incomplete -> EXPIRED (never FAILED for missing target)
  const emptyFitness = loadFitnessStore('wd_uid_empty');
  const expiredDungeon = evaluateWeeklyDungeon({
    todayStr: '2027-01-10',
    timezone: 'Asia/Kolkata',
    onboardingCompleted: true,
    existingRecord: {
      weekStart: '2026-12-28',
      weekEnd: '2027-01-03',
      title: 'Azure Gate Trial',
      difficulty: 'NORMAL',
      status: 'ACTIVE',
      rewardClaimed: false,
      rewardCoins: 25,
      rewardTickets: 2,
    },
    fitnessStore: emptyFitness,
    homeWorkoutStore: homeStore,
    recoveryStore,
    focusSessions: [],
  });
  assert.equal(expiredDungeon.record.status, 'AVAILABLE'); // current week 2027-01-04..2027-01-10

  // Timezone boundary: 2027-01-04 01:30 IST is 2027-01-03T20:00:00.000Z (UTC prev week, IST current week)
  const istMondayMorningSession: FocusSession = {
    id: 'foc_ist_mon',
    userId: 'wd_uid_tz',
    taskId: null,
    mode: 'work',
    durationMinutes: 80,
    durationSeconds: 4800,
    completed: true,
    startedAt: '2027-01-03T20:00:00.000Z',
    endedAt: '2027-01-03T21:20:00.000Z',
  };
  const tzDungeon = evaluateWeeklyDungeon({
    todayStr: '2027-01-04',
    timezone: 'Asia/Kolkata',
    onboardingCompleted: true,
    fitnessStore: emptyFitness,
    homeWorkoutStore: homeStore,
    recoveryStore,
    focusSessions: [istMondayMorningSession],
  });
  const focusObj = tzDungeon.objectives.find((o) => o.id === 'wd_focus');
  assert.equal(focusObj?.progress, 60); // capped at target 60, proved 80m counted in 2027-01-04..2027-01-10

  const nextWeekDiff = resolveWeeklyDungeonDifficulty({
    fitnessStore: emptyFitness,
    homeWorkoutStore: homeStore,
    focusSessions: [istMondayMorningSession],
    currentWeekStart: '2027-01-11',
    timezone: 'Asia/Kolkata',
  });
  assert.equal(nextWeekDiff, 'HARD'); // >=75m in 2027-01-04..2027-01-10

  // Reconcile past unfinished dungeons to EXPIRED while keeping COMPLETED and current-week ACTIVE
  const { reconciled, changed } = reconcilePastWeeklyDungeons(
    {
      '2026-12-28': {
        weekStart: '2026-12-28',
        weekEnd: '2027-01-03',
        title: 'Past Unfinished',
        difficulty: 'NORMAL',
        status: 'ACTIVE',
        rewardClaimed: false,
        rewardCoins: 25,
        rewardTickets: 2,
      },
      '2026-12-21': {
        weekStart: '2026-12-21',
        weekEnd: '2026-12-27',
        title: 'Past Completed',
        difficulty: 'NORMAL',
        status: 'COMPLETED',
        rewardClaimed: true,
        rewardCoins: 25,
        rewardTickets: 2,
      },
      '2027-01-04': {
        weekStart: '2027-01-04',
        weekEnd: '2027-01-10',
        title: 'Current Active',
        difficulty: 'NORMAL',
        status: 'ACTIVE',
        rewardClaimed: false,
        rewardCoins: 25,
        rewardTickets: 2,
      },
    },
    '2027-01-04'
  );
  assert.equal(changed, true);
  assert.equal(reconciled['2026-12-28'].status, 'EXPIRED');
  assert.equal(reconciled['2026-12-21'].status, 'COMPLETED');
  assert.equal(reconciled['2027-01-04'].status, 'ACTIVE');
});

test('Dynamic Quest Generator: deterministic, rest-day safe, and verifies real completion', () => {
  const state = defaultHealthSystemState();
  state.profile.experienceLevel = 'intermediate';
  const fitnessStore = loadFitnessStore('dq_uid');
  const homeStore = loadHomeWorkoutStore('dq_uid');
  const mobilityStore = loadMobilityStore('dq_uid');
  const recoveryStore = loadRecoveryStore('dq_uid');

  // Rest day forces EASY and swaps training for mobility/recovery
  assert.equal(
    resolveDynamicQuestDifficulty({
      profile: state.profile,
      recentWorkoutsCount: 5,
      recentQuestsClaimed: 8,
      isRestDay: true,
    }),
    'EASY'
  );

  const restQuests = generateDynamicQuestsForDate({
    todayStr: '2026-12-30',
    systemState: state,
    fitnessStore,
    homeWorkoutStore: homeStore,
    recoveryPlannedToday: true,
    consistencyStreak: 2,
  });
  assert.ok(restQuests.some((q) => q.id.endsWith('_recovery')));

  // Normal day generation is deterministic & persisted
  const normalQuests = generateDynamicQuestsForDate({
    todayStr: '2026-12-30',
    systemState: state,
    fitnessStore,
    homeWorkoutStore: homeStore,
    recoveryPlannedToday: false,
    consistencyStreak: 2,
  });
  state.dynamicQuestsByDate = { '2026-12-30': normalQuests };
  const secondCall = generateDynamicQuestsForDate({
    todayStr: '2026-12-30',
    systemState: state,
    fitnessStore,
    homeWorkoutStore: homeStore,
    recoveryPlannedToday: false,
    consistencyStreak: 2,
  });
  assert.deepEqual(secondCall, normalQuests);

  // Verify real completion from workout + focus + water + task
  fitnessStore.workouts.push({
    id: 'w1',
    date: '2026-12-30',
    title: 'Full Body',
    category: 'home',
    durationMinutes: 25,
    exercises: [],
    prsBroken: [],
    createdAt: '2026-12-30T08:00:00.000Z',
  });
  fitnessStore.dailyLogs['2026-12-30'] = { date: '2026-12-30', waterMl: 3000, steps: 0, sleepHours: 7 };
  const tasks: Task[] = [
    {
      id: 't1',
      userId: 'dq_uid',
      title: 'Read chapter',
      description: '',
      priority: 'medium',
      status: 'completed',
      estimatedPomodoros: 1,
      completedPomodoros: 1,
      dueDate: '2026-12-30',
      completedAt: '2026-12-30T09:00:00.000Z',
      createdAt: '2026-12-30T07:00:00.000Z',
      updatedAt: '2026-12-30T09:00:00.000Z',
    },
  ];
  const focusSessions: FocusSession[] = [
    {
      id: 'f1',
      userId: 'dq_uid',
      taskId: null,
      mode: 'work',
      durationMinutes: 30,
      durationSeconds: 1800,
      completed: true,
      startedAt: '2026-12-30T10:00:00.000Z',
      endedAt: '2026-12-30T10:30:00.000Z',
    },
  ];

  const evaluated = evaluateDynamicQuests({
    quests: normalQuests,
    todayStr: '2026-12-30',
    fitnessStore,
    homeWorkoutStore: homeStore,
    mobilityStore,
    recoveryStore,
    focusSessions,
    tasks,
  });
  assert.equal(evaluated.every((q) => q.completed && q.status === 'COMPLETED'), true);

  // Manual log and deleted focus sessions must NOT advance Daily Dynamic Focus Quest or Weekly Dungeon
  const unverifiedSessions: FocusSession[] = [
    {
      id: 'dq_manual_1',
      userId: 'dq_uid',
      taskId: null,
      mode: 'work',
      source: 'manual_log',
      durationMinutes: 90,
      durationSeconds: 5400,
      completed: true,
      startedAt: '2026-12-30T11:00:00.000Z',
      endedAt: '2026-12-30T12:30:00.000Z',
    },
    {
      id: 'dq_deleted_1',
      userId: 'dq_uid',
      taskId: null,
      mode: 'work',
      source: 'live_timer',
      durationMinutes: 60,
      durationSeconds: 3600,
      completed: true,
      deletedAt: '2026-12-30T13:00:00.000Z',
      startedAt: '2026-12-30T12:00:00.000Z',
      endedAt: '2026-12-30T13:00:00.000Z',
    } as FocusSession & { deletedAt?: string },
  ];
  const unverifiedQuestEval = evaluateDynamicQuests({
    quests: normalQuests,
    todayStr: '2026-12-30',
    fitnessStore,
    homeWorkoutStore: homeStore,
    mobilityStore,
    recoveryStore,
    focusSessions: unverifiedSessions,
    tasks: [],
  });
  const focusQuest = unverifiedQuestEval.find((q) => q.category === 'focus');
  assert.equal(focusQuest?.progress, 0);
  assert.equal(focusQuest?.completed, false);

  const unverifiedDungeonEval = evaluateWeeklyDungeon({
    todayStr: '2026-12-30',
    timezone: 'Asia/Kolkata',
    onboardingCompleted: true,
    fitnessStore: loadFitnessStore('dq_uid_empty'),
    homeWorkoutStore: homeStore,
    recoveryStore,
    focusSessions: unverifiedSessions,
  });
  const dungeonFocusObj = unverifiedDungeonEval.objectives.find((o) => o.id === 'wd_focus');
  assert.equal(dungeonFocusObj?.progress, 0);
  assert.equal(dungeonFocusObj?.completed, false);
});
