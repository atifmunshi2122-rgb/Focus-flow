import type { HomeZoneId } from './homeRoutineEngine.ts';
import type { FurnitureShortcutId } from './homeFeaturesEngine.ts';

export type HomeRoomStyle =
  | 'classic'
  | 'anime_studio'
  | 'cozy_villa'
  | 'neon_gaming'
  | 'royal_palace';

export type GlbInteractionTarget =
  | { type: 'zone'; zone: HomeZoneId }
  | { type: 'furniture'; shortcut: FurnitureShortcutId }
  | { type: 'floor' };

export interface RoomZonePlacement {
  anchorPosition: [number, number, number];
  approachPosition: [number, number, number];
  targetRotationY: number;
}

export interface RoomObstacleBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  pushAxis?: 'nearest' | 'z_front';
}

export interface RoomNavigationLayout {
  zones: Record<HomeZoneId, RoomZonePlacement>;
  walkBounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  obstacles: ReadonlyArray<RoomObstacleBox>;
  waypoints: Record<string, [number, number, number]>;
  edges: Record<string, readonly string[]>;
  zoneFinalNode: Record<HomeZoneId, string>;
  zoneApproachNode: Record<HomeZoneId, string>;
}

export interface HomeRoomThemeConfig {
  id: HomeRoomStyle;
  label: string;
  unlockLevel: number;
  kind: 'procedural' | 'glb';
  glbUrl?: string;
  scale?: number;
  offset?: [number, number, number];
  plinth?: {
    position: [number, number, number];
    size: [number, number, number];
    color?: string;
  };
  animateClockAndCanopy?: boolean;
  interactionMap?: Record<string, GlbInteractionTarget>;
  navigation?: RoomNavigationLayout;
  toastMessage: string;
}

/**
 * Central scalable catalog of My Home 3D room themes.
 * Adding a new .glb room only requires adding 1 entry here (with its navigation layout)
 * and dropping the .glb into public/models/.
 */
export const HOME_ROOM_CATALOG: ReadonlyArray<HomeRoomThemeConfig> = [
  {
    id: 'classic',
    label: 'Classic',
    unlockLevel: 1,
    kind: 'procedural',
    toastMessage: '🏠 Switched to Classic Apartment!',
  },
  {
    id: 'anime_studio',
    label: 'Anime Studio',
    unlockLevel: 3,
    kind: 'glb',
    glbUrl: '/models/anime-studio-room.glb',
    scale: 0.78,
    offset: [-2.41, -0.047, -3.46],
    plinth: {
      position: [0, -0.34, 0],
      size: [6.4, 0.36, 10.1],
      color: '#162040',
    },
    interactionMap: {
      Floor: { type: 'floor' },
      Window: { type: 'furniture', shortcut: 'window_speaker' },
      Laptop: { type: 'furniture', shortcut: 'laptop' },
      CorkboardHeadphones: { type: 'furniture', shortcut: 'wall_schedule' },
      StudyShelves: { type: 'furniture', shortcut: 'bookshelf' },
      Desk: { type: 'zone', zone: 'study' },
      OfficeChair: { type: 'zone', zone: 'study' },
      DeskItems: { type: 'zone', zone: 'study' },
      Bed: { type: 'zone', zone: 'bedroom' },
      Nightstand: { type: 'zone', zone: 'bedroom' },
      Kitchen: { type: 'zone', zone: 'kitchen' },
      DiningTable: { type: 'zone', zone: 'dining' },
      DiningChair: { type: 'zone', zone: 'dining' },
      Bathroom: { type: 'zone', zone: 'washroom' },
    },
    navigation: {
      zones: {
        study: {
          anchorPosition: [-0.82, 0, 2.92],
          approachPosition: [0.08, 0, 2.92],
          targetRotationY: -Math.PI / 2,
        },
        bedroom: {
          anchorPosition: [-1.64, 0.52, -0.57],
          approachPosition: [0.05, 0, -0.57],
          targetRotationY: -Math.PI / 2,
        },
        kitchen: {
          anchorPosition: [-0.45, 0, -2.75],
          approachPosition: [-0.45, 0, -2.05],
          targetRotationY: Math.PI,
        },
        dining: {
          anchorPosition: [0.55, 0, 0.19],
          approachPosition: [0.12, 0, 0.19],
          targetRotationY: Math.PI / 2,
        },
        washroom: {
          anchorPosition: [1.85, 0, -3.65],
          approachPosition: [1.45, 0, -2.55],
          targetRotationY: Math.PI,
        },
      },
      walkBounds: { minX: -2.35, maxX: 2.45, minZ: -4.25, maxZ: 3.55 },
      obstacles: [
        { minX: -2.8, maxX: -0.45, minZ: -1.5, maxZ: 0.35 }, // Bed
        { minX: -2.8, maxX: -0.92, minZ: 1.72, maxZ: 4.4 }, // Desk
        { minX: 0.88, maxX: 2.25, minZ: -0.68, maxZ: 1.05 }, // DiningTable
        { minX: 0.72, maxX: 0.96, minZ: -4.85, maxZ: -3.05 }, // Bathroom partition wall
      ],
      waypoints: {
        study_seat: [-0.82, 0, 2.92],
        study_approach: [0.08, 0, 2.92],
        hall_south: [0.12, 0, 1.45],
        dining_approach: [0.12, 0, 0.19],
        dining_seat: [0.55, 0, 0.19],
        bed_approach: [0.05, 0, -0.57],
        bed_sleep: [-1.64, 0.52, -0.57],
        hall_north: [0.12, 0, -2.05],
        kitchen_approach: [-0.45, 0, -2.05],
        kitchen_stand: [-0.45, 0, -2.75],
        washroom_door: [1.45, 0, -2.55],
        washroom_stand: [1.85, 0, -3.65],
      },
      edges: {
        study_seat: ['study_approach'],
        study_approach: ['study_seat', 'hall_south'],
        hall_south: ['study_approach', 'dining_approach'],
        dining_approach: ['hall_south', 'dining_seat', 'bed_approach'],
        dining_seat: ['dining_approach'],
        bed_approach: ['dining_approach', 'bed_sleep', 'hall_north'],
        bed_sleep: ['bed_approach'],
        hall_north: ['bed_approach', 'kitchen_approach', 'washroom_door'],
        kitchen_approach: ['hall_north', 'kitchen_stand'],
        kitchen_stand: ['kitchen_approach'],
        washroom_door: ['hall_north', 'washroom_stand'],
        washroom_stand: ['washroom_door'],
      },
      zoneFinalNode: {
        study: 'study_seat',
        bedroom: 'bed_sleep',
        kitchen: 'kitchen_stand',
        dining: 'dining_seat',
        washroom: 'washroom_stand',
      },
      zoneApproachNode: {
        study: 'study_approach',
        bedroom: 'bed_approach',
        kitchen: 'kitchen_approach',
        dining: 'dining_approach',
        washroom: 'washroom_stand',
      },
    },
    toastMessage: '🎨 Switched to Anime Studio 3D room!',
  },
  {
    id: 'cozy_villa',
    label: 'Cozy Villa',
    unlockLevel: 5,
    kind: 'glb',
    glbUrl: '/models/cozy-home-cutaway.glb',
    scale: 0.85,
    offset: [0.2, 0, 0],
    animateClockAndCanopy: true,
    interactionMap: {
      StudyFurniture: { type: 'zone', zone: 'study' },
      BedroomFurniture: { type: 'zone', zone: 'bedroom' },
      LivingFurniture: { type: 'zone', zone: 'dining' },
      KitchenFurniture: { type: 'zone', zone: 'kitchen' },
      BathroomFurniture: { type: 'zone', zone: 'washroom' },
      HouseStructure: { type: 'floor' },
    },
    navigation: {
      zones: {
        study: {
          anchorPosition: [-3.15, 0, 0.78],
          approachPosition: [-1.75, 0, 1.73],
          targetRotationY: -Math.PI / 2,
        },
        bedroom: {
          anchorPosition: [-2.65, 0.5, -1.85],
          approachPosition: [-1.65, 0, -0.99],
          targetRotationY: 0,
        },
        kitchen: {
          anchorPosition: [3.35, 0, -1.45],
          approachPosition: [2.45, 0, -1.73],
          targetRotationY: Math.PI,
        },
        dining: {
          anchorPosition: [0.55, 0, -0.45],
          approachPosition: [0.55, 0, 0.45],
          targetRotationY: Math.PI,
        },
        washroom: {
          anchorPosition: [3.55, 0, 0.95],
          approachPosition: [2.68, 0, 1.07],
          targetRotationY: Math.PI / 2,
        },
      },
      walkBounds: { minX: -4.45, maxX: 4.55, minZ: -2.85, maxZ: 2.55 },
      obstacles: [
        // Left interior partition wall (x ≈ -1.03) with gaps at BedroomDoor (z=-0.99) & StudyDoor (z=1.73)
        { minX: -1.22, maxX: -0.84, minZ: -3.2, maxZ: -1.45 },
        { minX: -1.22, maxX: -0.84, minZ: -0.52, maxZ: 1.24 },
        { minX: -1.22, maxX: -0.84, minZ: 2.22, maxZ: 3.1 },
        // Right interior partition wall (x ≈ 1.88) with gaps at KitchenDoor (z=-1.73) & BathroomDoor (z=1.07)
        { minX: 1.66, maxX: 2.08, minZ: -3.2, maxZ: -2.22 },
        { minX: 1.66, maxX: 2.08, minZ: -1.24, maxZ: 0.58 },
        { minX: 1.66, maxX: 2.08, minZ: 1.56, maxZ: 3.1 },
        // Horizontal wall between Bedroom (top-left) & Study (bottom-left)
        { minX: -4.9, maxX: -1.03, minZ: -0.38, maxZ: -0.05 },
        // Horizontal wall between Kitchen (top-right) & Bathroom (bottom-right)
        { minX: 1.88, maxX: 4.9, minZ: -0.22, maxZ: 0.12 },
      ],
      waypoints: {
        living_north: [0.45, 0, -1.35],
        living_center: [0.45, 0, 0.45],
        living_south: [0.45, 0, 1.65],
        dining_seat: [0.55, 0, -0.45],
        bed_door_out: [-0.45, 0, -0.99],
        bed_door_in: [-1.65, 0, -0.99],
        bed_sleep: [-2.65, 0.5, -1.85],
        study_door_out: [-0.45, 0, 1.73],
        study_door_in: [-1.75, 0, 1.73],
        study_seat: [-3.15, 0, 0.78],
        kitchen_door_out: [1.25, 0, -1.73],
        kitchen_door_in: [2.45, 0, -1.73],
        kitchen_stand: [3.35, 0, -1.45],
        bath_door_out: [1.45, 0, 1.07],
        bath_door_in: [2.68, 0, 1.07],
        bath_stand: [3.55, 0, 0.95],
      },
      edges: {
        living_north: ['living_center', 'dining_seat', 'bed_door_out', 'kitchen_door_out'],
        living_center: ['living_north', 'living_south', 'dining_seat', 'bath_door_out'],
        living_south: ['living_center', 'study_door_out', 'bath_door_out'],
        dining_seat: ['living_north', 'living_center'],
        bed_door_out: ['living_north', 'bed_door_in'],
        bed_door_in: ['bed_door_out', 'bed_sleep'],
        bed_sleep: ['bed_door_in'],
        study_door_out: ['living_south', 'study_door_in'],
        study_door_in: ['study_door_out', 'study_seat'],
        study_seat: ['study_door_in'],
        kitchen_door_out: ['living_north', 'kitchen_door_in'],
        kitchen_door_in: ['kitchen_door_out', 'kitchen_stand'],
        kitchen_stand: ['kitchen_door_in'],
        bath_door_out: ['living_center', 'living_south', 'bath_door_in'],
        bath_door_in: ['bath_door_out', 'bath_stand'],
        bath_stand: ['bath_door_in'],
      },
      zoneFinalNode: {
        study: 'study_seat',
        bedroom: 'bed_sleep',
        kitchen: 'kitchen_stand',
        dining: 'dining_seat',
        washroom: 'bath_stand',
      },
      zoneApproachNode: {
        study: 'study_door_in',
        bedroom: 'bed_door_in',
        kitchen: 'kitchen_door_in',
        dining: 'living_center',
        washroom: 'bath_stand',
      },
    },
    toastMessage: '🏡 Switched to Cozy Villa 3D room!',
  },
  {
    id: 'neon_gaming',
    label: 'Neon Gaming',
    unlockLevel: 7,
    kind: 'glb',
    glbUrl: '/models/neon-gaming-apartment.glb',
    scale: 0.9,
    offset: [0, 0, 0],
    interactionMap: {
      Bedroom_Gaming_Desk: { type: 'zone', zone: 'study' },
      Bedroom_Gaming_Chair: { type: 'zone', zone: 'study' },
      Bedroom_GameOn_NeonSign: { type: 'furniture', shortcut: 'laptop' },
      Bedroom_King_Bed: { type: 'zone', zone: 'bedroom' },
      Bedroom_Wardrobe: { type: 'zone', zone: 'bedroom' },
      Neon_Room_Bedroom: { type: 'zone', zone: 'bedroom' },
      Bathroom_Glass_Shower: { type: 'zone', zone: 'washroom' },
      Bathroom_Toilet: { type: 'zone', zone: 'washroom' },
      Bathroom_Vanity: { type: 'zone', zone: 'washroom' },
      Neon_Room_Bathroom: { type: 'zone', zone: 'washroom' },
      Living_TV_Wall: { type: 'furniture', shortcut: 'smart_tv' },
      Kitchen_Dining_Area: { type: 'zone', zone: 'dining' },
      Living_Sectional_Sofa: { type: 'zone', zone: 'dining' },
      Living_Coffee_Table: { type: 'zone', zone: 'dining' },
      Neon_Room_Living: { type: 'zone', zone: 'dining' },
      Kitchen_Modular_Area: { type: 'zone', zone: 'kitchen' },
      Kitchen_Refrigerator: { type: 'zone', zone: 'kitchen' },
      Neon_Room_KitchenDining: { type: 'zone', zone: 'kitchen' },
      Neon_Architecture: { type: 'floor' },
    },
    navigation: {
      zones: {
        study: {
          anchorPosition: [-3.91, 0, 0.38],
          approachPosition: [-3.15, 0, 1.35],
          targetRotationY: -Math.PI / 2,
        },
        bedroom: {
          anchorPosition: [-2.75, 0.52, -0.48],
          approachPosition: [-1.55, 0, 1.45],
          targetRotationY: 0,
        },
        kitchen: {
          anchorPosition: [3.25, 0, -2.35],
          approachPosition: [2.45, 0, -1.65],
          targetRotationY: Math.PI,
        },
        dining: {
          anchorPosition: [0.85, 0, -1.55],
          approachPosition: [0.85, 0, -0.65],
          targetRotationY: Math.PI,
        },
        washroom: {
          anchorPosition: [-1.15, 0, -2.45],
          approachPosition: [-0.88, 0, -1.95],
          targetRotationY: Math.PI,
        },
      },
      walkBounds: { minX: -4.65, maxX: 4.75, minZ: -3.25, maxZ: 3.1 },
      obstacles: [
        // Main vertical divider (x ≈ -0.32) with gaps at BathroomDoor (z=-1.95) & BedroomDoor (z=2.37)
        { minX: -0.52, maxX: -0.12, minZ: -3.55, maxZ: -2.42 },
        { minX: -0.52, maxX: -0.12, minZ: -1.48, maxZ: 1.88 },
        { minX: -0.52, maxX: -0.12, minZ: 2.86, maxZ: 3.55 },
        // Horizontal wall between Bathroom & Bedroom
        { minX: -5.0, maxX: -0.32, minZ: -1.92, maxZ: -1.62 },
        // King Bed, Living Sofa & Coffee Table
        { minX: -3.55, maxX: -1.9, minZ: -1.55, maxZ: 0.52 },
        { minX: 1.25, maxX: 2.45, minZ: 0.45, maxZ: 2.1 },
        { minX: 2.75, maxX: 3.85, minZ: 0.72, maxZ: 1.85 },
      ],
      waypoints: {
        hall_north: [0.55, 0, -1.95],
        hall_mid: [0.65, 0, 0.25],
        hall_south: [0.65, 0, 2.37],
        dining_approach: [0.85, 0, -0.65],
        dining_seat: [0.85, 0, -1.55],
        kitchen_approach: [2.45, 0, -1.65],
        kitchen_stand: [3.25, 0, -2.35],
        bath_door_in: [-0.88, 0, -1.95],
        bath_stand: [-1.15, 0, -2.45],
        bed_door_in: [-1.05, 0, 2.37],
        bed_approach: [-1.55, 0, 1.45],
        bed_sleep: [-2.75, 0.52, -0.48],
        study_approach: [-3.15, 0, 1.35],
        study_seat: [-3.91, 0, 0.38],
      },
      edges: {
        hall_north: ['hall_mid', 'dining_approach', 'dining_seat', 'bath_door_in'],
        hall_mid: ['hall_north', 'hall_south', 'dining_approach'],
        hall_south: ['hall_mid', 'bed_door_in'],
        dining_approach: ['hall_north', 'hall_mid', 'dining_seat', 'kitchen_approach'],
        dining_seat: ['dining_approach', 'hall_north'],
        kitchen_approach: ['dining_approach', 'kitchen_stand'],
        kitchen_stand: ['kitchen_approach'],
        bath_door_in: ['hall_north', 'bath_stand'],
        bath_stand: ['bath_door_in'],
        bed_door_in: ['hall_south', 'bed_approach'],
        bed_approach: ['bed_door_in', 'bed_sleep', 'study_approach'],
        bed_sleep: ['bed_approach'],
        study_approach: ['bed_approach', 'study_seat'],
        study_seat: ['study_approach'],
      },
      zoneFinalNode: {
        study: 'study_seat',
        bedroom: 'bed_sleep',
        kitchen: 'kitchen_stand',
        dining: 'dining_seat',
        washroom: 'bath_stand',
      },
      zoneApproachNode: {
        study: 'study_approach',
        bedroom: 'bed_approach',
        kitchen: 'kitchen_approach',
        dining: 'dining_approach',
        washroom: 'bath_stand',
      },
    },
    toastMessage: '🎮 Switched to Neon Gaming Apartment!',
  },
  {
    id: 'royal_palace',
    label: 'Royal Palace',
    unlockLevel: 10,
    kind: 'glb',
    glbUrl: '/models/royal-palace-suite.glb',
    scale: 0.65,
    offset: [0, 0, 0],
    interactionMap: {
      PlinthAndFloors: { type: 'floor' },
      PalaceFurnitureAndProps: { type: 'zone', zone: 'study' },
      CrystalChandelier: { type: 'furniture', shortcut: 'observatory' },
    },
    navigation: {
      zones: {
        study: {
          anchorPosition: [-3.25, 0, 1.2],
          approachPosition: [-2.25, 0, 1.2],
          targetRotationY: -Math.PI / 2,
        },
        bedroom: {
          anchorPosition: [-2.35, 0.52, -1.55],
          approachPosition: [-1.45, 0, -0.65],
          targetRotationY: 0,
        },
        kitchen: {
          anchorPosition: [2.75, 0, -1.75],
          approachPosition: [1.95, 0, -1.05],
          targetRotationY: Math.PI,
        },
        dining: {
          anchorPosition: [0, 0, 1.7],
          approachPosition: [0, 0, 0.95],
          targetRotationY: 0,
        },
        washroom: {
          anchorPosition: [3.55, 0, 0.9],
          approachPosition: [2.65, 0, 0.9],
          targetRotationY: Math.PI / 2,
        },
      },
      walkBounds: { minX: -4.45, maxX: 4.45, minZ: -2.65, maxZ: 2.65 },
      obstacles: [
        { minX: -1.1, maxX: 1.1, minZ: -0.85, maxZ: 0.65 }, // Central palace table/props
      ],
      waypoints: {
        west_corridor: [-2.1, 0, 0.25],
        study_approach: [-2.25, 0, 1.2],
        study_seat: [-3.25, 0, 1.2],
        bed_approach: [-1.45, 0, -0.65],
        bed_sleep: [-2.35, 0.52, -1.55],
        north_corridor: [0.25, 0, -1.35],
        south_corridor: [0, 0, 1.15],
        dining_seat: [0, 0, 1.7],
        east_corridor: [2.1, 0, 0.1],
        kitchen_approach: [1.95, 0, -1.05],
        kitchen_stand: [2.75, 0, -1.75],
        washroom_approach: [2.65, 0, 0.9],
        washroom_stand: [3.55, 0, 0.9],
      },
      edges: {
        west_corridor: ['study_approach', 'bed_approach', 'south_corridor'],
        study_approach: ['west_corridor', 'study_seat'],
        study_seat: ['study_approach'],
        bed_approach: ['west_corridor', 'bed_sleep', 'north_corridor'],
        bed_sleep: ['bed_approach'],
        north_corridor: ['bed_approach', 'kitchen_approach'],
        south_corridor: ['west_corridor', 'dining_seat', 'east_corridor'],
        dining_seat: ['south_corridor'],
        east_corridor: ['south_corridor', 'kitchen_approach', 'washroom_approach'],
        kitchen_approach: ['north_corridor', 'east_corridor', 'kitchen_stand'],
        kitchen_stand: ['kitchen_approach'],
        washroom_approach: ['east_corridor', 'washroom_stand'],
        washroom_stand: ['washroom_approach'],
      },
      zoneFinalNode: {
        study: 'study_seat',
        bedroom: 'bed_sleep',
        kitchen: 'kitchen_stand',
        dining: 'dining_seat',
        washroom: 'washroom_stand',
      },
      zoneApproachNode: {
        study: 'study_approach',
        bedroom: 'bed_approach',
        kitchen: 'kitchen_approach',
        dining: 'south_corridor',
        washroom: 'washroom_stand',
      },
    },
    toastMessage: '👑 Switched to Royal Palace Suite!',
  },
];

export function isKnownHomeRoomStyle(value: unknown): value is HomeRoomStyle {
  return typeof value === 'string' && HOME_ROOM_CATALOG.some((item) => item.id === value);
}

export function getHomeRoomTheme(id: string | undefined): HomeRoomThemeConfig {
  return HOME_ROOM_CATALOG.find((item) => item.id === id) || HOME_ROOM_CATALOG[0];
}
