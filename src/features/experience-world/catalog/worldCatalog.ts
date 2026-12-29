export type LivingWorldRoomId =
  | 'command_center'
  | 'study_chamber'
  | 'hunter_headquarters'
  | 'achievement_gallery'
  | 'secret_room';

export interface LivingWorldRoomDefinition {
  readonly id: LivingWorldRoomId;
  readonly label: string;
  readonly description: string;
  /** Existing FocusFlow route tab opened when user selects this destination */
  readonly targetRouteTab: string;
  readonly accentHex: string;
  readonly sceneId: 'hunter_portal' | 'achievement_passport' | 'avatar_showcase' | 'study_room';
}

export const LIVING_WORLD_CATALOG: readonly LivingWorldRoomDefinition[] = Object.freeze([
  {
    id: 'command_center',
    label: 'Command Center',
    description: 'Daily missions, focus overview, and system status.',
    targetRouteTab: 'dashboard',
    accentHex: '#38bdf8',
    sceneId: 'hunter_portal',
  },
  {
    id: 'study_chamber',
    label: 'Study Chamber',
    description: 'Syllabus progress, focus sessions, and Learning Hub.',
    targetRouteTab: 'study',
    accentHex: '#a78bfa',
    sceneId: 'study_room',
  },
  {
    id: 'hunter_headquarters',
    label: 'Hunter Headquarters',
    description: 'Authoritative rank progression, quests, and avatar.',
    targetRouteTab: 'gamification',
    accentHex: '#f59e0b',
    sceneId: 'avatar_showcase',
  },
  {
    id: 'achievement_gallery',
    label: 'Achievement Gallery',
    description: 'Inspect unlocked trophies and verified milestones.',
    targetRouteTab: 'passport',
    accentHex: '#10b981',
    sceneId: 'achievement_passport',
  },
  {
    id: 'secret_room',
    label: 'Secret Room',
    description: 'Personal living space, study atmosphere, and keepsakes.',
    targetRouteTab: 'my_home',
    accentHex: '#ec4899',
    sceneId: 'study_room',
  },
]);

export function resolveLivingWorldRoom(id: LivingWorldRoomId): LivingWorldRoomDefinition {
  return LIVING_WORLD_CATALOG.find((r) => r.id === id) ?? LIVING_WORLD_CATALOG[0];
}
