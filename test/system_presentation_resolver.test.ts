import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveSystemPresentation } from '../src/features/gamification/systemPopup/systemPresentationResolver.ts';

test('resolveSystemPresentation: resolves all 8 context states deterministically', () => {
  assert.equal(
    resolveSystemPresentation({
      onboardingCompleted: true,
      loading: true,
      hasError: false,
      hasPendingMissions: true,
      hasNewMissionCompletion: true,
      hasNewWorkoutCompletion: false,
      hasNewStreakMilestone: false,
    }).state,
    'loading'
  );

  assert.equal(
    resolveSystemPresentation({
      onboardingCompleted: true,
      loading: false,
      hasError: true,
      hasPendingMissions: true,
      hasNewMissionCompletion: false,
      hasNewWorkoutCompletion: false,
      hasNewStreakMilestone: false,
    }).state,
    'error'
  );

  assert.equal(
    resolveSystemPresentation({
      onboardingCompleted: false,
      loading: false,
      hasError: false,
      hasPendingMissions: true,
      hasNewMissionCompletion: false,
      hasNewWorkoutCompletion: false,
      hasNewStreakMilestone: false,
    }).state,
    'first-activation'
  );

  assert.equal(
    resolveSystemPresentation({
      onboardingCompleted: true,
      loading: false,
      hasError: false,
      hasPendingMissions: true,
      hasNewMissionCompletion: true,
      hasNewWorkoutCompletion: true,
      hasNewStreakMilestone: true,
    }).state,
    'mission-completed'
  );

  assert.equal(
    resolveSystemPresentation({
      onboardingCompleted: true,
      loading: false,
      hasError: false,
      hasPendingMissions: true,
      hasNewMissionCompletion: false,
      hasNewWorkoutCompletion: true,
      hasNewStreakMilestone: false,
    }).state,
    'workout-completed'
  );

  assert.equal(
    resolveSystemPresentation({
      onboardingCompleted: true,
      loading: false,
      hasError: false,
      hasPendingMissions: true,
      hasNewMissionCompletion: false,
      hasNewWorkoutCompletion: false,
      hasNewStreakMilestone: true,
    }).state,
    'streak-milestone'
  );

  assert.equal(
    resolveSystemPresentation({
      onboardingCompleted: true,
      loading: false,
      hasError: false,
      hasPendingMissions: false,
      hasNewMissionCompletion: false,
      hasNewWorkoutCompletion: false,
      hasNewStreakMilestone: false,
    }).state,
    'all-missions-completed'
  );

  assert.equal(
    resolveSystemPresentation({
      onboardingCompleted: true,
      loading: false,
      hasError: false,
      hasPendingMissions: true,
      hasNewMissionCompletion: false,
      hasNewWorkoutCompletion: false,
      hasNewStreakMilestone: false,
    }).state,
    'daily-briefing'
  );
});
