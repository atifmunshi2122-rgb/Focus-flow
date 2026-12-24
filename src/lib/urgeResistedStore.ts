/**
 * Deterministic Urge-Resisted Focus Counter (Zero AI)
 * Tracks daily distraction urges resisted during Deep Work and computes
 * a 7-day rolling self-control score (0-100).
 */

export interface UrgeResistedState {
  /** Map of YYYY-MM-DD -> count of resisted urges */
  countsByDate: Record<string, number>;
  /** Total urges resisted all-time */
  totalAllTime: number;
  lastUpdatedAt: number;
}

export interface UrgeResistedStats {
  todayCount: number;
  weekCount: number;
  activeDaysThisWeek: number;
  selfControlScore: number; // 0-100 deterministic score
  totalAllTime: number;
}

const STORAGE_PREFIX = 'ff_urge_resisted_v1_';

export function emptyUrgeState(): UrgeResistedState {
  return {
    countsByDate: {},
    totalAllTime: 0,
    lastUpdatedAt: Date.now(),
  };
}

export function loadUrgeResistedState(uid: string): UrgeResistedState {
  if (typeof window === 'undefined') return emptyUrgeState();
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${uid}`);
    if (!raw) return emptyUrgeState();
    const parsed = JSON.parse(raw) as Partial<UrgeResistedState>;
    const countsByDate: Record<string, number> = {};
    if (parsed.countsByDate && typeof parsed.countsByDate === 'object') {
      for (const [k, v] of Object.entries(parsed.countsByDate)) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(k) && typeof v === 'number' && Number.isFinite(v) && v >= 0) {
          countsByDate[k] = Math.floor(v);
        }
      }
    }
    const totalAllTime =
      typeof parsed.totalAllTime === 'number' && Number.isFinite(parsed.totalAllTime)
        ? Math.max(0, Math.floor(parsed.totalAllTime))
        : Object.values(countsByDate).reduce((s, n) => s + n, 0);
    return {
      countsByDate,
      totalAllTime,
      lastUpdatedAt: typeof parsed.lastUpdatedAt === 'number' ? parsed.lastUpdatedAt : Date.now(),
    };
  } catch {
    return emptyUrgeState();
  }
}

export function saveUrgeResistedState(uid: string, state: UrgeResistedState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${uid}`, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

export function incrementUrgeResisted(
  state: UrgeResistedState,
  todayStr: string
): UrgeResistedState {
  const nextCount = (state.countsByDate[todayStr] || 0) + 1;
  return {
    countsByDate: {
      ...state.countsByDate,
      [todayStr]: nextCount,
    },
    totalAllTime: state.totalAllTime + 1,
    lastUpdatedAt: Date.now(),
  };
}

export function computeUrgeResistedStats(
  state: UrgeResistedState,
  todayStr: string,
  distractionCountToday = 0
): UrgeResistedStats {
  const todayCount = state.countsByDate[todayStr] || 0;
  const todayMs = new Date(`${todayStr}T12:00:00Z`).getTime();
  let weekCount = 0;
  let activeDaysThisWeek = 0;

  if (Number.isFinite(todayMs)) {
    for (let i = 0; i < 7; i++) {
      const d = new Date(todayMs - i * 86400000).toISOString().slice(0, 10);
      const c = state.countsByDate[d] || 0;
      weekCount += c;
      if (c > 0) activeDaysThisWeek += 1;
    }
  } else {
    weekCount = todayCount;
    activeDaysThisWeek = todayCount > 0 ? 1 : 0;
  }

  const totalDecisions = todayCount + Math.max(0, distractionCountToday);
  const ratioScore =
    totalDecisions === 0
      ? Math.min(100, 60 + activeDaysThisWeek * 5)
      : Math.round((todayCount / totalDecisions) * 100);

  return {
    todayCount,
    weekCount,
    activeDaysThisWeek,
    selfControlScore: Math.max(0, Math.min(100, ratioScore)),
    totalAllTime: state.totalAllTime,
  };
}
