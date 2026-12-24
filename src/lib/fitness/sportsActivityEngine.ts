/**
 * Fitness 2.0 — Phase 4: Sports Activity Center Engine (100% Deterministic, Zero AI)
 * Tracks sports & recreational activities separately from guided workouts (no double-counting).
 */

export type SportCategory =
  | 'football'
  | 'cricket'
  | 'badminton'
  | 'basketball'
  | 'volleyball'
  | 'table_tennis'
  | 'cycling'
  | 'running'
  | 'walking'
  | 'swimming'
  | 'dancing'
  | 'custom';

export const SPORT_CATEGORIES: Array<{ id: SportCategory; label: string; emoji: string }> = [
  { id: 'football', label: 'Football', emoji: '⚽' },
  { id: 'cricket', label: 'Cricket', emoji: '🏏' },
  { id: 'badminton', label: 'Badminton', emoji: '🏸' },
  { id: 'basketball', label: 'Basketball', emoji: '🏀' },
  { id: 'volleyball', label: 'Volleyball', emoji: '🏐' },
  { id: 'table_tennis', label: 'Table Tennis', emoji: '🏓' },
  { id: 'cycling', label: 'Cycling', emoji: '🚴' },
  { id: 'running', label: 'Running', emoji: '🏃' },
  { id: 'walking', label: 'Walking', emoji: '🚶' },
  { id: 'swimming', label: 'Swimming', emoji: '🏊' },
  { id: 'dancing', label: 'Dancing', emoji: '💃' },
  { id: 'custom', label: 'Other / Custom', emoji: '🎯' },
];

export interface SportsSessionLog {
  id: string;
  sport: SportCategory;
  activityName: string;
  dateKey: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  durationMinutes: number;
  location?: string;
  participants?: string;
  notes?: string;
  // Optional sport-specific metadata
  sessionType?: 'match' | 'practice';
  teamName?: string;
  doublesOrSingles?: 'singles' | 'doubles';
  cricketFocus?: 'batting' | 'bowling' | 'fielding' | 'all_round';
  route?: string;
  distanceKm?: number;
  createdAt: string;
}

export interface SportsStore {
  sessions: SportsSessionLog[];
  customActivities: string[];
}

const SPORTS_STORAGE_PREFIX = 'ff_fit2_sports_v1_';

export function defaultSportsStore(): SportsStore {
  return { sessions: [], customActivities: [] };
}

export function loadSportsStore(uid?: string | null): SportsStore {
  if (typeof window === 'undefined') return defaultSportsStore();
  try {
    const raw = window.localStorage.getItem(`${SPORTS_STORAGE_PREFIX}${uid || 'guest'}`);
    if (!raw) return defaultSportsStore();
    const parsed = JSON.parse(raw) as Partial<SportsStore>;
    return {
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      customActivities: Array.isArray(parsed.customActivities) ? parsed.customActivities : [],
    };
  } catch {
    return defaultSportsStore();
  }
}

export function saveSportsStore(uid: string | null | undefined, store: SportsStore): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${SPORTS_STORAGE_PREFIX}${uid || 'guest'}`, JSON.stringify(store));
  } catch {
    // ignore
  }
}

export function computeSportsBreakdown(sessions: SportsSessionLog[]): Array<{
  sport: SportCategory;
  label: string;
  count: number;
  totalMinutes: number;
}> {
  const map = new Map<SportCategory, { count: number; totalMinutes: number }>();
  for (const s of sessions) {
    const prev = map.get(s.sport) || { count: 0, totalMinutes: 0 };
    map.set(s.sport, {
      count: prev.count + 1,
      totalMinutes: prev.totalMinutes + Math.max(0, s.durationMinutes || 0),
    });
  }
  return Array.from(map.entries())
    .map(([sport, stats]) => ({
      sport,
      label: SPORT_CATEGORIES.find((c) => c.id === sport)?.label || sport,
      count: stats.count,
      totalMinutes: stats.totalMinutes,
    }))
    .sort((a, b) => b.totalMinutes - a.totalMinutes);
}
