/**
 * Deterministic "Low-Energy / Minimum Viable Day" Mode Store (Zero AI)
 * Protects streaks on sick/tired days by collapsing heavy targets down to 3 tiny goals.
 */

export interface MinimumViableDayState {
  enabled: boolean;
  date: string; // YYYY-MM-DD
  donePomodoro: boolean;
  doneRevision10m: boolean;
  doneExpenseLog: boolean;
}

const STORAGE_PREFIX = 'ff_mvd_mode_v1_';

export function defaultMvdState(todayStr: string): MinimumViableDayState {
  return {
    enabled: false,
    date: todayStr,
    donePomodoro: false,
    doneRevision10m: false,
    doneExpenseLog: false,
  };
}

export function loadMvdState(uid: string, todayStr: string): MinimumViableDayState {
  if (typeof window === 'undefined') return defaultMvdState(todayStr);
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${uid}`);
    if (!raw) return defaultMvdState(todayStr);
    const parsed = JSON.parse(raw) as Partial<MinimumViableDayState>;
    // Reset checkboxes automatically on a new day while preserving toggle preference only if same day
    if (parsed.date !== todayStr) {
      return defaultMvdState(todayStr);
    }
    return {
      enabled: Boolean(parsed.enabled),
      date: todayStr,
      donePomodoro: Boolean(parsed.donePomodoro),
      doneRevision10m: Boolean(parsed.doneRevision10m),
      doneExpenseLog: Boolean(parsed.doneExpenseLog),
    };
  } catch {
    return defaultMvdState(todayStr);
  }
}

export function saveMvdState(uid: string, state: MinimumViableDayState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${uid}`, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

export function getMvdProgress(state: MinimumViableDayState): {
  completed: number;
  total: number;
  allDone: boolean;
} {
  const completed =
    (state.donePomodoro ? 1 : 0) +
    (state.doneRevision10m ? 1 : 0) +
    (state.doneExpenseLog ? 1 : 0);
  return { completed, total: 3, allDone: completed === 3 };
}
