import assert from 'node:assert/strict';
import test from 'node:test';
import {
  analyzeTrainingHistory,
  applyDailyRewardCaps,
  buildAdaptiveTrainingRecommendation,
  buildPublicHealthRankingPayload,
  buildWeeklyTrainingReview,
  computeCompoundLiftPercentile,
  computeHealthConsistencyStreak,
  DAILY_GOLD_CAP,
  DAILY_XP_CAP,
  defaultHealthSystemState,
  evaluateDailyHealthQuests,
  evaluateSystemAchievements,
  filterSafeExercises,
  generateTargetedMuscleWorkout,
  generateTrainingSplit,
  getSystemStatCeilings,
  HEALTH_SYSTEM_ACHIEVEMENTS,
  HEALTH_SYSTEM_BOSSES,
  HEALTH_SYSTEM_EXERCISES,
  HEALTH_SYSTEM_STORE_ITEMS,
  isBossUnlockEligible,
  markAwakeningCompleted,
  migrateHealthSystemState,
  previewBusyGapShift,
  purchaseSystemStoreItem,
  shouldTriggerFirstAwakening,
  toggleEquipSystemItem,
  validateHealthSystemBackupPayload,
  validateHexColor,
} from '../src/lib/fitness/healthSystemEngine.ts';
import { loadFitnessStore } from '../src/lib/fitnessEngine.ts';
import { loadHomeWorkoutStore } from '../src/lib/homeWorkoutEngine.ts';

test('Health System: safe migration preserves defaults and existing custom routines', () => {
  const migrated = migrateHealthSystemState(
    {
      profile: {
        codename: 'Atif',
        heightCm: null,
        weightKg: null,
        age: null,
        equipment: ['bodyweight', 'dumbbells'],
        limitations: ['knees'],
        maxPushups: 20,
        maxSquats: 30,
        runningAbility: '5km',
        experienceLevel: 'intermediate',
        goal: 'strength',
        trainingDaysPerWeek: 4,
        role: 'student',
        unitSystem: 'metric',
        soundEffects: true,
        timerTicking: false,
        socialOptIn: false,
        cloudSyncConsent: false,
        customObjectiveTitle: 'Walk 15m',
        onboardingCompleted: true,
      },
      systemCoinsSpent: 15,
    },
    { heightCm: 175, weightKg: 70, age: 22, goal: 'maintain' }
  );

  assert.equal(migrated.schemaVersion, 2);
  assert.equal(migrated.profile.codename, 'Atif');
  assert.equal(migrated.profile.heightCm, null);
  assert.deepEqual(migrated.profile.limitations, ['knees']);
  assert.equal(migrated.systemCoinsSpent, 15);
});

test('Health System: injury & equipment filtering excludes contraindicated exercises', () => {
  const safeKnee = filterSafeExercises(
    HEALTH_SYSTEM_EXERCISES,
    ['bodyweight'],
    ['knees', 'wrists']
  );
  assert.equal(safeKnee.some((e) => e.id === 'ex_jumping_jacks'), false);
  assert.equal(safeKnee.some((e) => e.id === 'ex_bodyweight_squat'), false);
  assert.equal(safeKnee.some((e) => e.id === 'ex_pushup'), false);
  assert.equal(safeKnee.some((e) => e.id === 'ex_incline_pushup'), true);
  assert.equal(safeKnee.some((e) => e.id === 'ex_barbell_squat'), false);

  const state = defaultHealthSystemState();
  state.profile.role = 'student';
  state.profile.limitations = ['knees'];
  const split = generateTrainingSplit(state.profile, [], 'auto', 0);
  assert.ok(split.exercises.length <= 4);
  assert.equal(split.exercises.some((e) => e.isHighImpact), false);
});

test('Health System: daily quests derive completion from real FitnessStore records', () => {
  const fStore = loadFitnessStore('test_uid');
  fStore.workouts = [
    {
      id: 'w1',
      date: '2026-12-30',
      title: 'Morning Push',
      category: 'push',
      durationMinutes: 30,
      exercises: [],
      prsBroken: [],
      createdAt: '2026-12-30T08:00:00.000Z',
    },
  ];
  fStore.dailyLogs['2026-12-30'] = {
    date: '2026-12-30',
    waterMl: 3200,
    steps: 8500,
    sleepHours: 7.5,
  };
  const hwStore = loadHomeWorkoutStore('test_uid');
  const sysState = defaultHealthSystemState();
  sysState.claimedDailyQuestsByDate['2026-12-30'] = ['hq_workout'];

  const quests = evaluateDailyHealthQuests({
    fitnessStore: fStore,
    homeWorkoutStore: hwStore,
    systemState: sysState,
    todayStr: '2026-12-30',
    mobilityTodayCount: 1,
    recoveryPlannedToday: false,
  });

  const workoutQuest = quests.find((q) => q.id === 'hq_workout');
  const waterQuest = quests.find((q) => q.id === 'hq_hydration');
  const stepsQuest = quests.find((q) => q.id === 'hq_steps');
  assert.equal(workoutQuest?.completed, true);
  assert.equal(workoutQuest?.claimed, true);
  assert.equal(waterQuest?.completed, true);
  assert.equal(waterQuest?.claimed, false);
  assert.equal(stepsQuest?.completed, true);
});

test('Health System: boss unlock, store purchase validation, and duplicate purchase prevention', () => {
  assert.equal(HEALTH_SYSTEM_BOSSES.length, 6);
  assert.equal(HEALTH_SYSTEM_STORE_ITEMS.length, 10);
  assert.equal(HEALTH_SYSTEM_ACHIEVEMENTS.length, 23);

  const bossE = HEALTH_SYSTEM_BOSSES[0];
  const bossD = HEALTH_SYSTEM_BOSSES[1];
  assert.equal(
    isBossUnlockEligible({ boss: bossE, workoutsCount: 0, completedQuestsCount: 2, streakDays: 1, defeatedBossIds: [] }),
    false
  );
  assert.equal(
    isBossUnlockEligible({ boss: bossE, workoutsCount: 1, completedQuestsCount: 2, streakDays: 1, defeatedBossIds: [] }),
    true
  );
  // Boss D is locked until Trial Goblin is defeated
  assert.equal(
    isBossUnlockEligible({ boss: bossD, workoutsCount: 5, completedQuestsCount: 5, streakDays: 5, defeatedBossIds: [] }),
    false
  );
  assert.equal(
    isBossUnlockEligible({ boss: bossD, workoutsCount: 5, completedQuestsCount: 5, streakDays: 5, defeatedBossIds: ['boss_trial_goblin'] }),
    true
  );

  let state = defaultHealthSystemState();
  const tooPoor = purchaseSystemStoreItem(state, 'item_hunters_dagger', 10);
  assert.equal(tooPoor.ok, false);

  const bought = purchaseSystemStoreItem(state, 'item_hunters_dagger', 60);
  assert.equal(bought.ok, true);
  assert.equal(bought.state.systemCoinsSpent, 50);
  assert.equal(bought.state.ownedItemIds.includes('item_hunters_dagger'), true);
  assert.equal(bought.state.equippedItemIds.includes('item_hunters_dagger'), true);

  const duplicate = purchaseSystemStoreItem(bought.state, 'item_hunters_dagger', 100);
  assert.equal(duplicate.ok, false);

  state = toggleEquipSystemItem(bought.state, 'item_hunters_dagger');
  assert.equal(state.equippedItemIds.includes('item_hunters_dagger'), false);
});

test('Health System Parity: daily caps, stat ceilings, percentiles, targeted split & 23 achievements', () => {
  let state = defaultHealthSystemState();
  state.ownedItemIds.push('item_iron_will_band');
  state.equippedItemIds.push('item_iron_will_band');
  const ceilings = getSystemStatCeilings(state.equippedItemIds);
  assert.equal(ceilings.strength, 66);

  const capRes = applyDailyRewardCaps(state, '2026-12-30', 500, 300);
  assert.equal(capRes.xpGranted, DAILY_XP_CAP);
  assert.equal(capRes.coinsGranted, DAILY_GOLD_CAP);

  const pct = computeCompoundLiftPercentile('bench_kg', 60, 70);
  assert.ok(pct > 0 && pct < 100);

  state.profile.limitations = ['knees'];
  const targeted = generateTargetedMuscleWorkout(state.profile, ['chest', 'arms'], 0);
  assert.ok(targeted.exercises.length > 0);
  assert.equal(targeted.exercises.some((e) => e.contraindications.includes('knees')), false);

  const achs = evaluateSystemAchievements({
    state,
    workoutsCount: 1,
    streakDays: 3,
    questsClaimedCount: 1,
    focusSessionsCount: 1,
    weightEntriesCount: 1,
    prCount: 1,
  });
  assert.equal(achs.includes('ach_first_blood'), true);
  assert.equal(achs.includes('ach_streak_3'), true);
  assert.equal(achs.includes('ach_pr_1'), true);
});

test('Health System: public social ranking strictly strips weight, height, age, and limitations', () => {
  const state = defaultHealthSystemState();
  state.profile.codename = 'Shadow';
  state.profile.weightKg = 74;
  state.profile.heightCm = 178;
  state.profile.age = 24;
  state.profile.limitations = ['knees', 'lower_back'];
  state.profile.bioNote = 'Private injury note';
  state.profile.socialOptIn = false;

  assert.equal(
    buildPublicHealthRankingPayload({
      profile: state.profile,
      rank: 'D',
      level: 4,
      weeklyXp: 120,
      lifetimeXp: 420,
      bestStreak: 5,
      completedQuests: 9,
    }),
    null
  );

  state.profile.socialOptIn = true;
  const payload = buildPublicHealthRankingPayload({
    profile: state.profile,
    rank: 'D',
    level: 4,
    weeklyXp: 120,
    lifetimeXp: 420,
    bestStreak: 5,
    completedQuests: 9,
  }) as unknown as Record<string, unknown>;

  assert.equal(payload.codename, 'Shadow');
  assert.equal('weightKg' in payload, false);
  assert.equal('heightCm' in payload, false);
  assert.equal('age' in payload, false);
  assert.equal('limitations' in payload, false);
  assert.equal('bioNote' in payload, false);
});

test('Health System Security: backup validation rejects malformed/oversized payloads and deduplicates IDs', () => {
  assert.equal(validateHealthSystemBackupPayload('').ok, false);
  assert.equal(validateHealthSystemBackupPayload('{bad json').ok, false);
  assert.equal(validateHealthSystemBackupPayload('[]').ok, false);
  assert.equal(validateHealthSystemBackupPayload('{"profile":{},"systemCoinsSpent":-5}').ok, false);
  assert.equal(validateHealthSystemBackupPayload('x'.repeat(520_000)).ok, false);

  const dupPayload = JSON.stringify({
    schemaVersion: 2,
    profile: defaultHealthSystemState().profile,
    customRoutines: [
      { id: 'r1', name: 'A', targetMuscles: [], exercises: [], createdAt: '2026-12-01', updatedAt: '2026-12-01' },
      { id: 'r1', name: 'A dup', targetMuscles: [], exercises: [], createdAt: '2026-12-01', updatedAt: '2026-12-01' },
    ],
    ownedItemIds: ['item_shadow_wraps', 'item_shadow_wraps'],
  });
  const valid = validateHealthSystemBackupPayload(dupPayload);
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.state.customRoutines.length, 1);
    assert.equal(valid.state.ownedItemIds.length, 1);
  }
});

test('Adaptive Training: analyzes 120+ workouts, adjusts for recovery/RPE, and requires user approval', () => {
  const state = defaultHealthSystemState();
  state.profile.trainingDaysPerWeek = 4;

  // Empty history -> insufficient_data, gentle resume
  const emptyAnalysis = analyzeTrainingHistory({
    workouts: [],
    homeSessions: [],
    feedback: [],
    plannedDaysPerWeek: 4,
    todayStr: '2026-12-30',
  });
  assert.equal(emptyAnalysis.consistencyTrend, 'insufficient_data');
  const emptyRec = buildAdaptiveTrainingRecommendation({
    profile: state.profile,
    recentWorkouts: [],
    analysis: emptyAnalysis,
  });
  assert.equal(emptyRec.requiresUserApproval, true);
  assert.equal(emptyRec.progressionAction, 'maintain');

  // 120 historical workouts stress check + high RPE -> reduce_workload
  const manyWorkouts = Array.from({ length: 120 }, (_, i) => ({
    id: `w_${i}`,
    date: i < 4 ? '2026-12-29' : '2026-11-01',
    title: `Session ${i}`,
    category: 'home' as const,
    durationMinutes: 30,
    exercises: [{ id: 'e1', name: 'Push-Up', sets: 3, reps: 12, weightKg: 10 }],
    prsBroken: i === 0 ? ['Push-Up'] : [],
    createdAt: '2026-12-29T10:00:00.000Z',
  }));

  const highRpeAnalysis = analyzeTrainingHistory({
    workouts: manyWorkouts,
    homeSessions: [],
    feedback: [
      {
        id: 'fb1',
        date: '2026-12-29',
        rpe: 9,
        perceivedRecovery: 'low',
        effortRating: 'too_difficult',
        recordedAt: '2026-12-29T11:00:00.000Z',
      },
    ],
    plannedDaysPerWeek: 4,
    todayStr: '2026-12-30',
  });
  assert.equal(highRpeAnalysis.workoutsLast7Days, 4);
  assert.equal(highRpeAnalysis.prCount, 1);

  const highRpeRec = buildAdaptiveTrainingRecommendation({
    profile: state.profile,
    recentWorkouts: manyWorkouts,
    analysis: highRpeAnalysis,
  });
  assert.equal(highRpeRec.progressionAction, 'schedule_recovery');
  assert.equal(highRpeRec.requiresUserApproval, true);

  const review = buildWeeklyTrainingReview(highRpeAnalysis);
  assert.equal(review.completedSessions, 4);
  assert.ok(review.whatImproved.length > 0);
  assert.ok(review.needsAttention.length > 0);
});

test('Health System P0 integrity: consistency streak, gap shift preview, student focus quest, and hex validation', () => {
  const fitnessStore = loadFitnessStore('test_p0_uid');
  const homeStore = loadHomeWorkoutStore('test_p0_uid');
  const state = defaultHealthSystemState();

  // 1. Health consistency streak requires workout OR meeting hydration/steps target (not 1ml/100 steps)
  fitnessStore.workouts.push({
    id: 'w1',
    date: '2026-12-28',
    title: 'Upper',
    category: 'home',
    durationMinutes: 25,
    exercises: [],
    prsBroken: [],
    createdAt: '2026-12-28T10:00:00.000Z',
  });
  fitnessStore.dailyLogs['2026-12-29'] = { date: '2026-12-29', waterMl: 3000, steps: 0, sleepHours: 0 };
  fitnessStore.dailyLogs['2026-12-30'] = { date: '2026-12-30', waterMl: 0, steps: 8000, sleepHours: 0 };
  assert.equal(computeHealthConsistencyStreak(fitnessStore, homeStore, '2026-12-30'), 3);

  // Sub-target day breaks streak unless a workout was logged
  fitnessStore.dailyLogs['2026-12-29'] = { date: '2026-12-29', waterMl: 250, steps: 100, sleepHours: 0 };
  assert.equal(computeHealthConsistencyStreak(fitnessStore, homeStore, '2026-12-30'), 1);

  // 2. previewBusyGapShift shifts colliding and cascading blocks without mutating input
  const blocks = [
    { id: 'b1', title: 'Morning', startMinute: 540, endMinute: 600 },
    { id: 'b2', title: 'Deep Work', startMinute: 630, endMinute: 690 },
    { id: 'b3', title: 'Review', startMinute: 695, endMinute: 725 },
    { id: 'b4', title: 'Evening', startMinute: 900, endMinute: 960 },
  ];
  const preview = previewBusyGapShift(blocks, 645, 60); // 10:45 - 11:45 (645..705)
  assert.equal(preview.shiftedBlocks.length, 2);
  assert.equal(preview.unchangedBlocks.length, 2);
  assert.equal(preview.shiftedBlocks[0].block.id, 'b2');
  assert.equal(preview.shiftedBlocks[0].newStartMinute, 705);
  assert.equal(preview.shiftedBlocks[0].newEndMinute, 765);
  assert.equal(preview.shiftedBlocks[1].block.id, 'b3');
  assert.equal(preview.shiftedBlocks[1].newStartMinute, 765);
  assert.equal(preview.overflowCount, 0);
  assert.equal(blocks[1].startMinute, 630); // original untouched

  const lateBlocks = [
    { id: 'l1', title: 'Late 1', startMinute: 1380, endMinute: 1420 },
    { id: 'l2', title: 'Late 2', startMinute: 1425, endMinute: 1440 },
  ];
  const latePreview = previewBusyGapShift(lateBlocks, 1380, 50);
  assert.equal(latePreview.overflowCount, 2);
  assert.equal(latePreview.shiftedBlocks[0].overflow, true);

  // 3. Student mode hq_steps checks real todayFocusMinutes >= 30 instead of step count
  state.profile.role = 'student';
  const lowFocusQuests = evaluateDailyHealthQuests({
    fitnessStore,
    homeWorkoutStore: homeStore,
    systemState: state,
    todayStr: '2026-12-30',
    todayFocusMinutes: 20,
  });
  const studentQuestLow = lowFocusQuests.find((q) => q.id === 'hq_steps');
  assert.ok(studentQuestLow);
  assert.equal(studentQuestLow.completed, false);
  assert.equal(studentQuestLow.progress, 20);
  assert.equal(studentQuestLow.target, 30);

  const highFocusQuests = evaluateDailyHealthQuests({
    fitnessStore,
    homeWorkoutStore: homeStore,
    systemState: state,
    todayStr: '2026-12-30',
    todayFocusMinutes: 45,
  });
  const studentQuestHigh = highFocusQuests.find((q) => q.id === 'hq_steps');
  assert.ok(studentQuestHigh);
  assert.equal(studentQuestHigh.completed, true);
  assert.equal(studentQuestHigh.progress, 30);

  // 4. HEX color validation
  assert.equal(validateHexColor('#6988F2'), '#6988f2');
  assert.equal(validateHexColor('00d4ff'), '#00d4ff');
  assert.equal(validateHexColor('#xyz'), null);
  assert.equal(validateHexColor('12345'), null);

  // 5. Awakening first-time trigger & persistence helpers
  const freshState = defaultHealthSystemState();
  assert.equal(freshState.awakeningCompleted, false);
  assert.equal(shouldTriggerFirstAwakening(freshState, false), true);
  assert.equal(shouldTriggerFirstAwakening(freshState, true), false);

  const awakened = markAwakeningCompleted(freshState, '2026-12-30T12:00:00.000Z');
  assert.equal(awakened.awakeningCompleted, true);
  assert.equal(awakened.awakeningCompletedAt, '2026-12-30T12:00:00.000Z');
  assert.equal(shouldTriggerFirstAwakening(awakened, false), false);
  assert.equal(markAwakeningCompleted(awakened, '2026-12-31T00:00:00.000Z'), awakened);
});
