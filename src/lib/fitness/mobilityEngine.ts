/**
 * Fitness 2.0 — Phase 3: Mobility & Posture Studio Engine (100% Deterministic, Zero AI)
 * Short guided movement breaks for desk workers & students + configurable quiet-hours reminders.
 */

export type MobilityCategory =
  | 'morning_mobility'
  | 'desk_break'
  | 'neck_shoulder'
  | 'back_hip'
  | 'lower_body'
  | 'full_body_stretch'
  | 'evening_relax';

export interface MobilityStep {
  id: string;
  name: string;
  durationSec: number;
  cue: string;
}

export interface MobilitySessionTemplate {
  id: string;
  category: MobilityCategory;
  title: string;
  description: string;
  steps: MobilityStep[];
}

export interface MobilityHistoryEntry {
  id: string;
  templateId: string;
  category: MobilityCategory;
  title: string;
  durationSec: number;
  notes: string;
  dateKey: string;     // YYYY-MM-DD
  completedAt: string; // ISO
}

export interface DeskBreakSettings {
  enabled: boolean;
  intervalMinutes: number;
  quietStartHour: number; // 0-23
  quietEndHour: number;   // 0-23
  soundEnabled: boolean;
  pauseDuringFocus: boolean;
}

export interface MobilityStore {
  settings: DeskBreakSettings;
  history: MobilityHistoryEntry[];
}

const MOBILITY_STORAGE_PREFIX = 'ff_fit2_mobility_v1_';

export const MOBILITY_CATEGORIES: Array<{ id: MobilityCategory; label: string }> = [
  { id: 'morning_mobility', label: 'Morning Mobility' },
  { id: 'desk_break', label: 'Desk Movement Breaks' },
  { id: 'neck_shoulder', label: 'Neck & Shoulder' },
  { id: 'back_hip', label: 'Back & Hip' },
  { id: 'lower_body', label: 'Lower Body' },
  { id: 'full_body_stretch', label: 'Full Body Stretching' },
  { id: 'evening_relax', label: 'Evening Relaxation' },
];

export const MOBILITY_TEMPLATES: MobilitySessionTemplate[] = [
  {
    id: 'mob_morning',
    category: 'morning_mobility',
    title: '4-Min Morning Unwind',
    description: 'Gentle joint circles and spine waves to ease into the day.',
    steps: [
      { id: 'mm1', name: 'Shoulder Rolls', durationSec: 45, cue: 'Slow circles backward, then forward.' },
      { id: 'mm2', name: 'Cat-Cow Flow', durationSec: 60, cue: 'Match gentle spine arch/round to steady breathing.' },
      { id: 'mm3', name: 'Hip Circles', durationSec: 60, cue: 'Hands on hips, wide comfortable circles both directions.' },
      { id: 'mm4', name: 'Standing Overhead Reach', durationSec: 45, cue: 'Reach tall, gentle side leans left and right.' },
    ],
  },
  {
    id: 'mob_desk',
    category: 'desk_break',
    title: '3-Min Study Desk Reset',
    description: 'Stand up, loosen wrists/shoulders, and give your eyes a break.',
    steps: [
      { id: 'md1', name: '20-20-20 Eye Rest', durationSec: 30, cue: 'Look at something far away and blink slowly.' },
      { id: 'md2', name: 'Wrist Flex & Extend', durationSec: 40, cue: 'Gentle stretch on each forearm without forcing.' },
      { id: 'md3', name: 'Chest Opener', durationSec: 45, cue: 'Interlace fingers behind back or use doorframe gently.' },
      { id: 'md4', name: 'Standing March', durationSec: 45, cue: 'Lift knees comfortably to boost circulation.' },
    ],
  },
  {
    id: 'mob_neck',
    category: 'neck_shoulder',
    title: '4-Min Neck & Shoulder Ease',
    description: 'Gentle movements for stiff shoulders after long desk sessions.',
    steps: [
      { id: 'mn1', name: 'Chin Tucks', durationSec: 45, cue: 'Draw chin straight back gently; keep gaze level.' },
      { id: 'mn2', name: 'Side Neck Tilts', durationSec: 60, cue: 'Ear toward shoulder softly, pause 15s each side.' },
      { id: 'mn3', name: 'Wall Angels', durationSec: 60, cue: 'Slide arms slowly overhead against wall or air.' },
    ],
  },
  {
    id: 'mob_back',
    category: 'back_hip',
    title: '3-Min Back & Hip Openers',
    description: 'Relieve sitting stiffness around hips and lower back.',
    steps: [
      { id: 'mb1', name: 'Seated Torso Twists', durationSec: 60, cue: 'Sit tall, exhale gently into each twist.' },
      { id: 'mb2', name: 'Standing Hip Flexor Step', durationSec: 60, cue: 'Short lunge stance, tuck pelvis gently, 30s per side.' },
      { id: 'mb3', name: 'Child’s Pose Breathe', durationSec: 60, cue: 'Rest comfortably on floor/mat with wide knees.' },
    ],
  },
  {
    id: 'mob_lower',
    category: 'lower_body',
    title: '3-Min Lower Body Mobility',
    description: 'Easy ankle, calf, and hamstring movement.',
    steps: [
      { id: 'ml1', name: 'Ankle Circles', durationSec: 45, cue: 'Slow circles clockwise and counter-clockwise.' },
      { id: 'ml2', name: 'Calf Wall Stretch', durationSec: 60, cue: 'Heel flat on ground, 30s each leg.' },
      { id: 'ml3', name: 'Soft-Knee Forward Fold', durationSec: 60, cue: 'Bend knees generously, let torso relax downward.' },
    ],
  },
  {
    id: 'mob_full',
    category: 'full_body_stretch',
    title: '4-Min Full Body Stretch',
    description: 'Head-to-toe comfortable stretch sequence.',
    steps: [
      { id: 'mf1', name: 'Arm Cross-Body Stretch', durationSec: 60, cue: 'Hold gently 30s per arm.' },
      { id: 'mf2', name: 'Side Reach Stretch', durationSec: 60, cue: 'Lengthen ribs slowly left and right.' },
      { id: 'mf3', name: 'Hamstring Reach', durationSec: 60, cue: 'Hinge softly at hips, no bouncing.' },
      { id: 'mf4', name: 'Deep Nasal Reset', durationSec: 60, cue: '4s inhale, 4s exhale to finish relaxed.' },
    ],
  },
  {
    id: 'mob_evening',
    category: 'evening_relax',
    title: '4-Min Evening Wind-Down',
    description: 'Calm breathing and gentle movement before sleep.',
    steps: [
      { id: 'me1', name: 'Gentle Neck Rolls (Half Circles)', durationSec: 45, cue: 'Ear to shoulder across the front only.' },
      { id: 'me2', name: 'Supine Knee Hug', durationSec: 60, cue: 'Rock lightly side to side on mat/bed.' },
      { id: 'me3', name: 'Box Breathing (4-4-4-4)', durationSec: 90, cue: 'Inhale 4s, hold 4s, exhale 4s, hold 4s.' },
    ],
  },
];

export const ERGONOMIC_GUIDES = [
  {
    title: 'Screen Positioning',
    detail: 'Keep the top third of your screen near eye level, roughly an arm’s length away, to avoid hunching downward.',
  },
  {
    title: 'Comfortable Sitting',
    detail: 'Rest feet flat on the floor or a footrest with knees relaxed around 90 degrees and shoulders dropped.',
  },
  {
    title: 'Regular Movement Breaks',
    detail: 'The best posture is your next posture — stand, walk, or stretch briefly every 45–60 minutes.',
  },
  {
    title: 'Workstation Note',
    detail: 'These tips are general ergonomic awareness, not medical advice. Seek qualified help for persistent discomfort.',
  },
];

export function isWithinQuietHours(
  hour: number,
  quietStartHour: number,
  quietEndHour: number
): boolean {
  if (quietStartHour === quietEndHour) return false;
  if (quietStartHour < quietEndHour) {
    return hour >= quietStartHour && hour < quietEndHour;
  }
  return hour >= quietStartHour || hour < quietEndHour;
}

export function shouldTriggerDeskBreak(
  settings: DeskBreakSettings,
  currentHour: number,
  isInFocusSession: boolean
): boolean {
  if (!settings.enabled) return false;
  if (settings.pauseDuringFocus && isInFocusSession) return false;
  if (isWithinQuietHours(currentHour, settings.quietStartHour, settings.quietEndHour)) return false;
  return true;
}

export function defaultMobilityStore(): MobilityStore {
  return {
    settings: {
      enabled: false,
      intervalMinutes: 50,
      quietStartHour: 22,
      quietEndHour: 7,
      soundEnabled: false,
      pauseDuringFocus: true,
    },
    history: [],
  };
}

export function loadMobilityStore(uid?: string | null): MobilityStore {
  if (typeof window === 'undefined') return defaultMobilityStore();
  try {
    const raw = window.localStorage.getItem(`${MOBILITY_STORAGE_PREFIX}${uid || 'guest'}`);
    if (!raw) return defaultMobilityStore();
    const parsed = JSON.parse(raw) as Partial<MobilityStore>;
    const defaults = defaultMobilityStore();
    return {
      settings: { ...defaults.settings, ...(parsed.settings || {}) },
      history: Array.isArray(parsed.history) ? parsed.history : [],
    };
  } catch {
    return defaultMobilityStore();
  }
}

export function saveMobilityStore(uid: string | null | undefined, store: MobilityStore): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${MOBILITY_STORAGE_PREFIX}${uid || 'guest'}`, JSON.stringify(store));
  } catch {
    // ignore
  }
}
