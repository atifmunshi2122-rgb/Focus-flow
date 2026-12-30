export type SystemPresentationState =
  | 'first-activation'
  | 'daily-briefing'
  | 'mission-completed'
  | 'workout-completed'
  | 'streak-milestone'
  | 'all-missions-completed'
  | 'loading'
  | 'error';

export interface SystemPresentationInput {
  onboardingCompleted: boolean;
  loading: boolean;
  hasError: boolean;
  hasPendingMissions: boolean;
  hasNewMissionCompletion: boolean;
  hasNewWorkoutCompletion: boolean;
  hasNewStreakMilestone: boolean;
}

export interface SystemPresentationResolution {
  state: SystemPresentationState;
  eyebrow: string;
}

export function resolveSystemPresentation(
  input: SystemPresentationInput
): SystemPresentationResolution {
  if (input.loading) {
    return { state: 'loading', eyebrow: 'SYNCING SYSTEM DATA' };
  }
  if (input.hasError) {
    return { state: 'error', eyebrow: 'SYSTEM CONNECTION NOTICE' };
  }
  if (!input.onboardingCompleted) {
    return { state: 'first-activation', eyebrow: 'SYSTEM INITIALIZED' };
  }
  if (input.hasNewMissionCompletion) {
    return { state: 'mission-completed', eyebrow: 'MISSION SUCCESSFULLY COMPLETED' };
  }
  if (input.hasNewWorkoutCompletion) {
    return { state: 'workout-completed', eyebrow: 'TRAINING SESSION RECORDED' };
  }
  if (input.hasNewStreakMilestone) {
    return { state: 'streak-milestone', eyebrow: 'STREAK MILESTONE REACHED' };
  }
  if (!input.hasPendingMissions) {
    return { state: 'all-missions-completed', eyebrow: 'ALL DAILY OBJECTIVES COMPLETED' };
  }
  return { state: 'daily-briefing', eyebrow: 'YOUR DAILY MISSION IS READY' };
}
