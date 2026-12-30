export interface HiitAdvanceInput {
  phase: 'work' | 'rest';
  round: number;
  leftSec: number;
  workSec: number;
  restSec: number;
  totalRounds: number;
  elapsedSec: number;
}

export interface HiitAdvanceResult {
  nextPhase: 'work' | 'rest';
  nextRound: number;
  nextLeftSec: number;
  completed: boolean;
  phaseTransitions: number;
}

/**
 * Deterministically advances a HIIT timer by elapsedSec, correctly stepping
 * across multiple missed work/rest phases when the browser or screen sleeps.
 */
export function advanceHiitByElapsedSeconds(
  input: HiitAdvanceInput
): HiitAdvanceResult {
  let phase = input.phase;
  let round = Math.max(1, input.round);
  let left = Math.max(0, input.leftSec);
  let remainingElapsed = Math.max(0, Math.floor(input.elapsedSec));
  const workSec = Math.max(1, input.workSec);
  const restSec = Math.max(1, input.restSec);
  const totalRounds = Math.max(1, input.totalRounds);
  let phaseTransitions = 0;

  while (remainingElapsed > 0) {
    if (remainingElapsed < left) {
      left -= remainingElapsed;
      remainingElapsed = 0;
      break;
    }

    remainingElapsed -= left;
    if (phase === 'work') {
      if (round >= totalRounds) {
        return {
          nextPhase: 'work',
          nextRound: totalRounds,
          nextLeftSec: 0,
          completed: true,
          phaseTransitions,
        };
      }
      phase = 'rest';
      left = restSec;
      phaseTransitions += 1;
    } else {
      phase = 'work';
      round += 1;
      left = workSec;
      phaseTransitions += 1;
    }
  }

  return {
    nextPhase: phase,
    nextRound: round,
    nextLeftSec: left,
    completed: false,
    phaseTransitions,
  };
}

export interface StretchAdvanceInput {
  stepIdx: number;
  leftSec: number;
  stepDurations: number[];
  elapsedSec: number;
}

export interface StretchAdvanceResult {
  nextIdx: number;
  nextLeftSec: number;
  completed: boolean;
  stepTransitions: number;
}

/**
 * Deterministically advances a guided stretch timer across one or more missed
 * steps when returning from background/sleep.
 */
export function advanceStretchByElapsedSeconds(
  input: StretchAdvanceInput
): StretchAdvanceResult {
  const durations = input.stepDurations.length > 0 ? input.stepDurations : [30];
  let idx = Math.max(0, Math.min(durations.length - 1, input.stepIdx));
  let left = Math.max(0, input.leftSec);
  let remainingElapsed = Math.max(0, Math.floor(input.elapsedSec));
  let stepTransitions = 0;

  while (remainingElapsed > 0) {
    if (remainingElapsed < left) {
      left -= remainingElapsed;
      remainingElapsed = 0;
      break;
    }

    remainingElapsed -= left;
    if (idx + 1 >= durations.length) {
      return {
        nextIdx: durations.length - 1,
        nextLeftSec: 0,
        completed: true,
        stepTransitions,
      };
    }
    idx += 1;
    left = Math.max(1, durations[idx]);
    stepTransitions += 1;
  }

  return {
    nextIdx: idx,
    nextLeftSec: left,
    completed: false,
    stepTransitions,
  };
}
