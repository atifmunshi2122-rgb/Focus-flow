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

export interface InteractiveRoomObjectDescriptor {
  readonly id: string;
  readonly label: string;
  readonly roomLabel: string;
  readonly description: string;
  readonly targetRouteTab: string;
}

export const LIVING_WORLD_INTERACTIVE_OBJECTS: readonly InteractiveRoomObjectDescriptor[] = Object.freeze([
  {
    id: 'study_desk',
    label: 'Study Desk',
    roomLabel: 'Study Chamber',
    description: 'Open Study OS & Focus session workspace',
    targetRouteTab: 'study',
  },
  {
    id: 'study_board',
    label: 'Study Board',
    roomLabel: 'Study Chamber',
    description: 'Inspect weekly study plans & revisions',
    targetRouteTab: 'planner',
  },
  {
    id: 'calendar_wall',
    label: 'Calendar Wall',
    roomLabel: 'Command Center',
    description: 'View Productivity Calendar & schedule',
    targetRouteTab: 'calendar',
  },
  {
    id: 'trophy_shelf',
    label: 'Trophy Shelf',
    roomLabel: 'Achievement Gallery',
    description: 'Inspect verified Achievement Passport & badges',
    targetRouteTab: 'achievement_passport',
  },
  {
    id: 'hunter_mission_board',
    label: 'Hunter Mission Board',
    roomLabel: 'Hunter Headquarters',
    description: 'Open Hunter System quests & rank standing',
    targetRouteTab: 'hunter_system',
  },
  {
    id: 'fitness_board',
    label: 'Fitness Board',
    roomLabel: 'Fitness & Wellness Area',
    description: 'View Fitness & Health logs',
    targetRouteTab: 'fitness',
  },
  {
    id: 'personal_computer',
    label: 'Personal Computer',
    roomLabel: 'Personal Living Room',
    description: 'Manage Tasks & daily execution',
    targetRouteTab: 'tasks',
  },
  {
    id: 'relaxation_lounge',
    label: 'Atmosphere Console',
    roomLabel: 'Relaxation Lounge',
    description: 'Customize ambient soundscapes & Environment Studio',
    targetRouteTab: 'environment_studio',
  },
]);

/**
 * Opens the authoritative FocusFlow route for an interactive 3D/2D object
 * without mutating any underlying application state.
 */
export function activateInteractiveObject(
  objectId: string,
  callbacks: Pick<ExperienceActionCallbacks, 'onOpenRoute'>
): boolean {
  const target = LIVING_WORLD_INTERACTIVE_OBJECTS.find((obj) => obj.id === objectId);
  if (!target) return false;
  callbacks.onOpenRoute(target.targetRouteTab);
  return true;
}
