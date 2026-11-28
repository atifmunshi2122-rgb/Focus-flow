import type { Habit } from '../types/index.ts';

export interface HabitUpgradeStore {
  /** habitId -> list of YYYY-MM-DD dates protected by a Streak Freeze token */
  frozenDatesByHabit: Record<string, string[]>;
  /** habitId -> cue text or parent habit title ("After Morning Run") */
  stackCueByHabit: Record<string, string>;
}

const STORAGE_PREFIX = 'ff_habit_upgrades_v1_';

function getKey(uid?: string | null): string {
  return `${STORAGE_PREFIX}${uid || 'guest'}`;
}

export function loadHabitUpgrades(uid?: string | null): HabitUpgradeStore {
  if (typeof window === 'undefined') {
    return { frozenDatesByHabit: {}, stackCueByHabit: {} };
  }
  try {
    const raw = window.localStorage.getItem(getKey(uid));
    if (!raw) return { frozenDatesByHabit: {}, stackCueByHabit: {} };
    const parsed = JSON.parse(raw);
    return {
      frozenDatesByHabit:
        parsed && typeof parsed.frozenDatesByHabit === 'object' && parsed.frozenDatesByHabit
          ? parsed.frozenDatesByHabit
          : {},
      stackCueByHabit:
        parsed && typeof parsed.stackCueByHabit === 'object' && parsed.stackCueByHabit
          ? parsed.stackCueByHabit
          : {},
    };
  } catch {
    return { frozenDatesByHabit: {}, stackCueByHabit: {} };
  }
}

export function saveHabitUpgrades(uid: string | null | undefined, store: HabitUpgradeStore): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getKey(uid), JSON.stringify(store));
  } catch {
    // ignore
  }
}

/**
 * Deterministic Streak Freeze Token economy:
 * - Earn 1 token for every 7 total completed habit check-ins (minimum 1 starter token so users can test/use it).
 * - Subtract total used freeze dates across all habits.
 */
export function computeFreezeTokenBalance(habits: Habit[], store: HabitUpgradeStore) {
  const totalCheckins = habits
    .filter((h) => !h.deletedAt && !h.archived)
    .reduce((acc, h) => acc + (h.completedDates?.length || 0), 0);
  const earned = 1 + Math.floor(totalCheckins / 7);
  const used = Object.values(store.frozenDatesByHabit).reduce(
    (acc, dates) => acc + (Array.isArray(dates) ? dates.length : 0),
    0
  );
  const available = Math.max(0, earned - used);
  const nextTokenIn = 7 - (totalCheckins % 7);
  return { earned, used, available, nextTokenIn };
}
