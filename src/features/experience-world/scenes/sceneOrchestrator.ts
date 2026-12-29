import {
  evaluateRewardCinematic,
  type RewardCinematicKind,
  type RewardCinematicState,
} from '../../rendering/camera/cinematicCamera.ts';

export type OrchestratorLifecycleStatus =
  | 'idle'
  | 'running'
  | 'completed'
  | 'skipped'
  | 'cancelled'
  | 'error';

export interface SceneOrchestratorState {
  status: OrchestratorLifecycleStatus;
  kind: RewardCinematicKind | null;
  cinematic: RewardCinematicState | null;
  errorMessage: string | null;
}

export function createIdleOrchestratorState(): SceneOrchestratorState {
  return {
    status: 'idle',
    kind: null,
    cinematic: null,
    errorMessage: null,
  };
}

export function startSceneSequence(
  kind: RewardCinematicKind,
  reducedMotion: boolean
): SceneOrchestratorState {
  if (reducedMotion) {
    return {
      status: 'completed',
      kind,
      cinematic: evaluateRewardCinematic({ kind, elapsedMs: 0, reducedMotion: true }),
      errorMessage: null,
    };
  }
  return {
    status: 'running',
    kind,
    cinematic: evaluateRewardCinematic({ kind, elapsedMs: 0, reducedMotion: false }),
    errorMessage: null,
  };
}

export function stepSceneSequence(
  state: SceneOrchestratorState,
  elapsedMs: number,
  reducedMotion: boolean
): SceneOrchestratorState {
  if (state.status !== 'running' || !state.kind) return state;
  const cinematic = evaluateRewardCinematic({
    kind: state.kind,
    elapsedMs,
    reducedMotion,
  });
  return {
    status: cinematic.phase === 'settled' ? 'completed' : 'running',
    kind: state.kind,
    cinematic,
    errorMessage: null,
  };
}

export function skipSceneSequence(state: SceneOrchestratorState): SceneOrchestratorState {
  if (!state.kind) return state;
  return {
    status: 'skipped',
    kind: state.kind,
    cinematic: evaluateRewardCinematic({
      kind: state.kind,
      elapsedMs: 0,
      reducedMotion: false,
      skipped: true,
    }),
    errorMessage: null,
  };
}

export function cancelSceneSequence(state: SceneOrchestratorState): SceneOrchestratorState {
  if (state.status === 'idle') return state;
  return {
    status: 'cancelled',
    kind: state.kind,
    cinematic: null,
    errorMessage: null,
  };
}

export function failSceneSequence(
  state: SceneOrchestratorState,
  message: string
): SceneOrchestratorState {
  return {
    status: 'error',
    kind: state.kind,
    cinematic: null,
    errorMessage: message,
  };
}
