/**
 * Fitness 2.0 — Phase 6: Recovery & Relaxation Center Engine (Zero AI)
 * Non-medical personal recovery check-ins, planned rest days (zero penalty),
 * and guided breathing/relaxation presets.
 */

export type EnergyFeeling = 'low' | 'steady' | 'high';
export type MuscleComfort = 'sore' | 'mild' | 'comfortable';

export interface RecoveryCheckIn {
  id: string;
  dateKey: string; // YYYY-MM-DD
  energy: EnergyFeeling;
  feelingRested: boolean;
  muscleComfort: MuscleComfort;
  notes: string;
  createdAt: string;
}

export interface PlannedRestDay {
  dateKey: string; // YYYY-MM-DD
  note: string;
}

export interface RecoveryStore {
  restDays: PlannedRestDay[];
  checkIns: RecoveryCheckIn[];
}

export interface RelaxationPreset {
  id: string;
  title: string;
  durationSec: number;
  pattern: string;
  description: string;
}

export const RELAXATION_PRESETS: RelaxationPreset[] = [
  {
    id: 'relax_box',
    title: 'Box Breathing Reset',
    durationSec: 120,
    pattern: '4s In · 4s Hold · 4s Out · 4s Hold',
    description: 'Steady rhythmic breathing to unwind after study or exercise.',
  },
  {
    id: 'relax_478',
    title: '4-7-8 Evening Calm',
    durationSec: 180,
    pattern: '4s In · 7s Hold · 8s Out',
    description: 'Slow exhale cadence to help relax before rest.',
  },
  {
    id: 'relax_cooldown',
    title: '5-Min Quiet Cool-Down',
    durationSec: 300,
    pattern: 'Slow nasal breathing + soft posture',
    description: 'Sit or lie comfortably, drop shoulders, and let heart rate settle.',
  },
];

const RECOVERY_STORAGE_PREFIX = 'ff_fit2_recovery_v1_';

export function defaultRecoveryStore(): RecoveryStore {
  return { restDays: [], checkIns: [] };
}

export function loadRecoveryStore(uid?: string | null): RecoveryStore {
  if (typeof window === 'undefined') return defaultRecoveryStore();
  try {
    const raw = window.localStorage.getItem(`${RECOVERY_STORAGE_PREFIX}${uid || 'guest'}`);
    if (!raw) return defaultRecoveryStore();
    const parsed = JSON.parse(raw) as Partial<RecoveryStore>;
    return {
      restDays: Array.isArray(parsed.restDays) ? parsed.restDays : [],
      checkIns: Array.isArray(parsed.checkIns) ? parsed.checkIns : [],
    };
  } catch {
    return defaultRecoveryStore();
  }
}

export function saveRecoveryStore(uid: string | null | undefined, store: RecoveryStore): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${RECOVERY_STORAGE_PREFIX}${uid || 'guest'}`, JSON.stringify(store));
  } catch {
    // ignore
  }
}

export function togglePlannedRestDay(
  store: RecoveryStore,
  dateKey: string,
  note = 'Planned recovery & recharge'
): RecoveryStore {
  const exists = store.restDays.some((r) => r.dateKey === dateKey);
  return {
    ...store,
    restDays: exists
      ? store.restDays.filter((r) => r.dateKey !== dateKey)
      : [...store.restDays, { dateKey, note }].sort((a, b) => a.dateKey.localeCompare(b.dateKey)),
  };
}
