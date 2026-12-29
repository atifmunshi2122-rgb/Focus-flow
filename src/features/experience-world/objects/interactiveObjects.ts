import type {
  ExperienceActionCallbacks,
  ExperienceAchievementSummary,
} from '../adapters/experienceAdapters.ts';

export interface InteractiveObjectViewState {
  selectedId: string | null;
  rotationY: number;
  zoom: number;
}

export interface InteractiveCollectibleDescriptor {
  readonly id: string;
  readonly title: string;
  readonly category: string;
  readonly rarity: string;
  readonly unlocked: boolean;
  readonly inspectLabel: string;
}

export function createInitialInteractiveObjectState(): InteractiveObjectViewState {
  return {
    selectedId: null,
    rotationY: 0,
    zoom: 1,
  };
}

export function mapAchievementToCollectible(
  summary: ExperienceAchievementSummary
): InteractiveCollectibleDescriptor {
  return Object.freeze({
    id: summary.id,
    title: summary.title,
    category: summary.category,
    rarity: summary.rarity,
    unlocked: summary.unlocked,
    inspectLabel: summary.unlocked ? 'View achievement' : 'Locked preview',
  });
}

export function rotateCollectibleState(
  state: InteractiveObjectViewState,
  deltaRadians: number
): InteractiveObjectViewState {
  return {
    ...state,
    rotationY: state.rotationY + deltaRadians,
  };
}

export function zoomCollectibleState(
  state: InteractiveObjectViewState,
  deltaZoom: number
): InteractiveObjectViewState {
  return {
    ...state,
    zoom: Math.max(0.75, Math.min(2.0, state.zoom + deltaZoom)),
  };
}

/**
 * Forwards user intent ("View achievement") to the authoritative FocusFlow handler.
 * Never mutates XP, coins, titles, or inventory from the 3D presentation layer.
 */
export function activateCollectibleAction(
  collectibleId: string,
  callbacks: Pick<ExperienceActionCallbacks, 'onInspectAchievement'>
): void {
  callbacks.onInspectAchievement?.(collectibleId);
}
