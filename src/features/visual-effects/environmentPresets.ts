/**
 * FocusFlow 3D Visual Engine — Local Procedural HDRI Lighting Presets
 *
 * Uses Drei `<Environment frames={1}>` + `<Lightformer>` panels to bake a crisp
 * local PMREM cubemap directly on the GPU for every world — 0 KB external network
 * downloads, 100% offline/Spark compatible, and graceful fallback when unavailable.
 */

export type EnvironmentPresetId =
  | 'solo_leveling'
  | 'jujutsu_kaisen'
  | 'soulsborne'
  | 'cyberpunk'
  | 'minimal_rpg'
  | 'neutral_home'
  | 'study_studio'
  | 'ocean_horizon';

export interface LightformerSpec {
  form: 'ring' | 'rect' | 'circle';
  color: string;
  intensity: number;
  position: [number, number, number];
  rotation?: [number, number, number];
  scale: [number, number, number] | number;
}

export interface HdriEnvironmentPreset {
  id: EnvironmentPresetId;
  label: string;
  environmentIntensity: number;
  environmentRotationY: number;
  backgroundColor: string;
  ambientColor: string;
  ambientIntensity: number;
  hemiSkyColor: string;
  hemiGroundColor: string;
  hemiIntensity: number;
  keyLightColor: string;
  keyLightIntensity: number;
  keyLightPosition: [number, number, number];
  rimLightColor: string;
  rimLightIntensity: number;
  rimLightPosition: [number, number, number];
  lightformers: readonly LightformerSpec[];
  /** Optional local .hdr / .exr file placed under public/assets/environments/ */
  optionalHdriFile?: string;
}

export const HDRI_ENVIRONMENT_PRESETS: Record<EnvironmentPresetId, HdriEnvironmentPreset> = {
  solo_leveling: {
    id: 'solo_leveling',
    label: 'Shadow Monarch Studio',
    environmentIntensity: 0.92,
    environmentRotationY: 0.35,
    backgroundColor: '#060917',
    ambientColor: '#60a5fa',
    ambientIntensity: 0.28,
    hemiSkyColor: '#38bdf8',
    hemiGroundColor: '#0b0e1f',
    hemiIntensity: 0.45,
    keyLightColor: '#dbeafe',
    keyLightIntensity: 2.1,
    keyLightPosition: [4, 7, 5],
    rimLightColor: '#8b5cf6',
    rimLightIntensity: 1.65,
    rimLightPosition: [-5, 4, -4],
    lightformers: [
      { form: 'ring', color: '#38bdf8', intensity: 2.4, position: [0, 5, -6], scale: 8 },
      { form: 'rect', color: '#8b5cf6', intensity: 1.9, position: [-7, 2, 1], rotation: [0, Math.PI / 2, 0], scale: [10, 4, 1] },
      { form: 'circle', color: '#e0f2fe', intensity: 2.6, position: [6, 6, 4], scale: 3.5 },
      { form: 'rect', color: '#0f172a', intensity: 0.6, position: [0, -4, 0], rotation: [-Math.PI / 2, 0, 0], scale: [16, 16, 1] },
    ],
  },
  jujutsu_kaisen: {
    id: 'jujutsu_kaisen',
    label: 'Cursed Domain Twilight',
    environmentIntensity: 0.95,
    environmentRotationY: -0.25,
    backgroundColor: '#0b0614',
    ambientColor: '#c084fc',
    ambientIntensity: 0.3,
    hemiSkyColor: '#a855f7',
    hemiGroundColor: '#19061f',
    hemiIntensity: 0.48,
    keyLightColor: '#f3e8ff',
    keyLightIntensity: 1.95,
    keyLightPosition: [-4, 6, 5],
    rimLightColor: '#f43f5e',
    rimLightIntensity: 1.7,
    rimLightPosition: [5, 3, -5],
    lightformers: [
      { form: 'ring', color: '#a855f7', intensity: 2.5, position: [0, 4, -6], scale: 7.5 },
      { form: 'rect', color: '#f43f5e', intensity: 2.0, position: [7, 2, -1], rotation: [0, -Math.PI / 2, 0], scale: [9, 3.5, 1] },
      { form: 'circle', color: '#fde68a', intensity: 1.8, position: [-5, 6, 4], scale: 3 },
      { form: 'rect', color: '#140822', intensity: 0.55, position: [0, -4, 0], rotation: [-Math.PI / 2, 0, 0], scale: [16, 16, 1] },
    ],
  },
  soulsborne: {
    id: 'soulsborne',
    label: 'Sanctuary Cathedral Grace',
    environmentIntensity: 0.88,
    environmentRotationY: 0.15,
    backgroundColor: '#0e0b09',
    ambientColor: '#fbbf24',
    ambientIntensity: 0.24,
    hemiSkyColor: '#fcd34d',
    hemiGroundColor: '#1f140d',
    hemiIntensity: 0.42,
    keyLightColor: '#ffedd5',
    keyLightIntensity: 2.3,
    keyLightPosition: [3, 8, 4],
    rimLightColor: '#f59e0b',
    rimLightIntensity: 1.45,
    rimLightPosition: [-4, 3, -5],
    lightformers: [
      { form: 'circle', color: '#fde68a', intensity: 3.1, position: [0, 7, -4], scale: 4.5 },
      { form: 'rect', color: '#f59e0b', intensity: 1.8, position: [-6, 3, 2], rotation: [0, Math.PI / 2, 0], scale: [8, 3, 1] },
      { form: 'rect', color: '#92400e', intensity: 0.9, position: [6, 2, -2], rotation: [0, -Math.PI / 2, 0], scale: [8, 3, 1] },
      { form: 'rect', color: '#1c140e', intensity: 0.5, position: [0, -4, 0], rotation: [-Math.PI / 2, 0, 0], scale: [16, 16, 1] },
    ],
  },
  cyberpunk: {
    id: 'cyberpunk',
    label: 'Netrunner Neon Grid',
    environmentIntensity: 1.05,
    environmentRotationY: 0.5,
    backgroundColor: '#070815',
    ambientColor: '#22d3ee',
    ambientIntensity: 0.28,
    hemiSkyColor: '#ec4899',
    hemiGroundColor: '#0b0c22',
    hemiIntensity: 0.5,
    keyLightColor: '#a5f3fc',
    keyLightIntensity: 2.0,
    keyLightPosition: [5, 5, 4],
    rimLightColor: '#ec4899',
    rimLightIntensity: 1.95,
    rimLightPosition: [-5, 4, -4],
    lightformers: [
      { form: 'rect', color: '#ec4899', intensity: 2.8, position: [-6, 3, -3], rotation: [0, Math.PI / 3, 0], scale: [9, 2.2, 1] },
      { form: 'rect', color: '#22d3ee', intensity: 2.8, position: [6, 4, -2], rotation: [0, -Math.PI / 3, 0], scale: [9, 2.2, 1] },
      { form: 'ring', color: '#facc15', intensity: 1.5, position: [0, 6, 3], rotation: [Math.PI / 2, 0, 0], scale: 5 },
      { form: 'rect', color: '#0b1024', intensity: 0.6, position: [0, -4, 0], rotation: [-Math.PI / 2, 0, 0], scale: [16, 16, 1] },
    ],
  },
  minimal_rpg: {
    id: 'minimal_rpg',
    label: 'Quiet Observatory',
    environmentIntensity: 0.85,
    environmentRotationY: 0,
    backgroundColor: '#061414',
    ambientColor: '#6ee7b7',
    ambientIntensity: 0.34,
    hemiSkyColor: '#a7f3d0',
    hemiGroundColor: '#0a1f1c',
    hemiIntensity: 0.52,
    keyLightColor: '#f0fdfa',
    keyLightIntensity: 1.8,
    keyLightPosition: [4, 7, 5],
    rimLightColor: '#10b981',
    rimLightIntensity: 1.1,
    rimLightPosition: [-4, 4, -4],
    lightformers: [
      { form: 'circle', color: '#ecfdf5', intensity: 2.1, position: [2, 7, 3], scale: 5 },
      { form: 'ring', color: '#14b8a6', intensity: 1.4, position: [0, 4, -6], scale: 7 },
      { form: 'rect', color: '#0c2623', intensity: 0.55, position: [0, -4, 0], rotation: [-Math.PI / 2, 0, 0], scale: [16, 16, 1] },
    ],
  },
  neutral_home: {
    id: 'neutral_home',
    label: 'Neutral Living Residence',
    environmentIntensity: 0.68,
    environmentRotationY: 0.2,
    backgroundColor: '#071026',
    ambientColor: '#dbeafe',
    ambientIntensity: 0.22,
    hemiSkyColor: '#e2e8f0',
    hemiGroundColor: '#29221d',
    hemiIntensity: 0.38,
    keyLightColor: '#fff7ed',
    keyLightIntensity: 1.35,
    keyLightPosition: [5, 9, 4],
    rimLightColor: '#93c5fd',
    rimLightIntensity: 0.72,
    rimLightPosition: [-6, 5, -2],
    lightformers: [
      { form: 'rect', color: '#fff7ed', intensity: 1.65, position: [-8, 3, 0], rotation: [0, Math.PI / 2, 0], scale: [10, 5, 1] },
      { form: 'circle', color: '#dbeafe', intensity: 1.35, position: [6, 7, 4], scale: 5 },
      { form: 'rect', color: '#785a40', intensity: 0.55, position: [0, -4, 0], rotation: [-Math.PI / 2, 0, 0], scale: [18, 18, 1] },
    ],
  },
  study_studio: {
    id: 'study_studio',
    label: 'Calm Study Studio',
    environmentIntensity: 0.62,
    environmentRotationY: 0,
    backgroundColor: '#13162b',
    ambientColor: '#e0e7ff',
    ambientIntensity: 0.22,
    hemiSkyColor: '#e0f2fe',
    hemiGroundColor: '#2b2434',
    hemiIntensity: 0.36,
    keyLightColor: '#fef9c3',
    keyLightIntensity: 1.15,
    keyLightPosition: [2, 8, -4],
    rimLightColor: '#818cf8',
    rimLightIntensity: 0.6,
    rimLightPosition: [0, 4, 6],
    lightformers: [
      { form: 'rect', color: '#fef3c7', intensity: 1.8, position: [0, 4, -8], scale: [8, 4, 1] },
      { form: 'circle', color: '#e0e7ff', intensity: 1.15, position: [5, 7, 3], scale: 4.5 },
      { form: 'rect', color: '#312e81', intensity: 0.35, position: [0, -4, 0], rotation: [-Math.PI / 2, 0, 0], scale: [18, 18, 1] },
    ],
  },
  ocean_horizon: {
    id: 'ocean_horizon',
    label: 'Ocean Horizon Daylight',
    environmentIntensity: 0.95,
    environmentRotationY: 0.4,
    backgroundColor: '#061a2e',
    ambientColor: '#bae6fd',
    ambientIntensity: 0.35,
    hemiSkyColor: '#7dd3fc',
    hemiGroundColor: '#082f49',
    hemiIntensity: 0.62,
    keyLightColor: '#fffbeb',
    keyLightIntensity: 2.35,
    keyLightPosition: [-6, 8, -9],
    rimLightColor: '#38bdf8',
    rimLightIntensity: 1.25,
    rimLightPosition: [5, 4, 6],
    lightformers: [
      { form: 'circle', color: '#fef3c7', intensity: 3.4, position: [-8, 7, -12], scale: 5 },
      { form: 'rect', color: '#38bdf8', intensity: 1.5, position: [0, 6, 0], rotation: [Math.PI / 2, 0, 0], scale: [20, 20, 1] },
      { form: 'rect', color: '#0c4a6e', intensity: 0.85, position: [0, -4, 0], rotation: [-Math.PI / 2, 0, 0], scale: [20, 20, 1] },
    ],
  },
};

export function resolveEnvironmentPreset(id: EnvironmentPresetId): HdriEnvironmentPreset {
  return HDRI_ENVIRONMENT_PRESETS[id] ?? HDRI_ENVIRONMENT_PRESETS.solo_leveling;
}
