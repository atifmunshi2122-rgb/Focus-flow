import { getTodayDateString } from './dateTime.ts';

export type ApplicationStage = 'wishlist' | 'applied' | 'oa' | 'interview' | 'offer' | 'rejected';

export interface JobApplication {
  id: string;
  company: string;
  role: string;
  location: string;
  stipendOrCtc: string;
  stage: ApplicationStage;
  deadline: string;
  notes: string;
  updatedAt: string;
}

export type DsaDifficulty = 'Easy' | 'Medium' | 'Hard';

export interface DsaProblemItem {
  id: string;
  topic: string;
  title: string;
  difficulty: DsaDifficulty;
  pattern: string;
  solved: boolean;
  revisionNeeded: boolean;
  notes: string;
  solvedDate?: string | null;
}

export interface CareerOsStore {
  applications: JobApplication[];
  dsaProblems: DsaProblemItem[];
}

export const APPLICATION_STAGES: Array<{ id: ApplicationStage; label: string; tone: string }> = [
  { id: 'wishlist', label: 'Wishlist', tone: 'text-slate-300 border-slate-500/30 bg-slate-500/10' },
  { id: 'applied', label: 'Applied', tone: 'text-sky-300 border-sky-500/30 bg-sky-500/10' },
  { id: 'oa', label: 'OA / Test', tone: 'text-amber-300 border-amber-500/30 bg-amber-500/10' },
  { id: 'interview', label: 'Interview', tone: 'text-indigo-300 border-indigo-500/30 bg-indigo-500/10' },
  { id: 'offer', label: 'Offer', tone: 'text-emerald-300 border-emerald-500/30 bg-emerald-500/10' },
  { id: 'rejected', label: 'Rejected', tone: 'text-rose-300 border-rose-500/30 bg-rose-500/10' },
];

export const DEFAULT_STARTER_DSA_PROBLEMS: DsaProblemItem[] = [
  { id: 'dsa_1', topic: 'Arrays & Hashing', title: 'Two Sum / Subarray Sum Equals K', difficulty: 'Easy', pattern: 'Prefix Sum + HashMap', solved: false, revisionNeeded: false, notes: '' },
  { id: 'dsa_2', topic: 'Two Pointers', title: '3Sum & Container With Most Water', difficulty: 'Medium', pattern: 'Sorted Two Pointers', solved: false, revisionNeeded: false, notes: '' },
  { id: 'dsa_3', topic: 'Sliding Window', title: 'Longest Substring Without Repeating Chars', difficulty: 'Medium', pattern: 'Variable Window + Map', solved: false, revisionNeeded: false, notes: '' },
  { id: 'dsa_4', topic: 'Binary Search', title: 'Search in Rotated Sorted Array / Koko Bananas', difficulty: 'Medium', pattern: 'Binary Search on Answer', solved: false, revisionNeeded: false, notes: '' },
  { id: 'dsa_5', topic: 'Linked List', title: 'Reverse K-Group & Detect Cycle II', difficulty: 'Medium', pattern: 'Fast/Slow + In-place Reversal', solved: false, revisionNeeded: false, notes: '' },
  { id: 'dsa_6', topic: 'Trees', title: 'Lowest Common Ancestor & Level Order', difficulty: 'Medium', pattern: 'DFS Post-order / BFS', solved: false, revisionNeeded: false, notes: '' },
  { id: 'dsa_7', topic: 'Graphs', title: 'Course Schedule (Topo Sort) & Dijkstra', difficulty: 'Medium', pattern: 'Kahn BFS + Min-Heap', solved: false, revisionNeeded: false, notes: '' },
  { id: 'dsa_8', topic: 'Dynamic Programming', title: '0/1 Knapsack & Longest Increasing Subseq', difficulty: 'Medium', pattern: '1D/2D Tabulation + BS', solved: false, revisionNeeded: false, notes: '' },
  { id: 'dsa_9', topic: 'Dynamic Programming', title: 'Edit Distance', difficulty: 'Hard', pattern: '2D DP String Matching', solved: false, revisionNeeded: false, notes: '' },
  { id: 'dsa_10', topic: 'Heaps & Intervals', title: 'Merge Intervals & Top K Frequent', difficulty: 'Medium', pattern: 'Sort + Priority Queue', solved: false, revisionNeeded: false, notes: '' },
  { id: 'dsa_11', topic: 'Backtracking', title: 'N-Queens & Combination Sum', difficulty: 'Hard', pattern: 'Choose / Explore / Unchoose', solved: false, revisionNeeded: false, notes: '' },
  { id: 'dsa_12', topic: 'System Design / Core', title: 'LRU Cache', difficulty: 'Medium', pattern: 'Doubly Linked List + HashMap', solved: false, revisionNeeded: false, notes: '' },
];

const CAREER_STORAGE_PREFIX = 'ff_career_os_v1_';

export function loadCareerOsStore(uid?: string | null): CareerOsStore {
  const key = `${CAREER_STORAGE_PREFIX}${uid || 'usr_guest'}`;
  if (typeof window === 'undefined') {
    return { applications: [], dsaProblems: DEFAULT_STARTER_DSA_PROBLEMS };
  }
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) {
      return { applications: [], dsaProblems: DEFAULT_STARTER_DSA_PROBLEMS };
    }
    const parsed = JSON.parse(raw) as Partial<CareerOsStore>;
    return {
      applications: Array.isArray(parsed.applications) ? parsed.applications : [],
      dsaProblems: Array.isArray(parsed.dsaProblems) && parsed.dsaProblems.length > 0
        ? parsed.dsaProblems
        : DEFAULT_STARTER_DSA_PROBLEMS,
    };
  } catch {
    return { applications: [], dsaProblems: DEFAULT_STARTER_DSA_PROBLEMS };
  }
}

export function saveCareerOsStore(store: CareerOsStore, uid?: string | null): void {
  if (typeof window === 'undefined') return;
  const key = `${CAREER_STORAGE_PREFIX}${uid || 'usr_guest'}`;
  try {
    window.localStorage.setItem(key, JSON.stringify(store));
  } catch {
    // ignore quota errors
  }
}

export function computeCareerStats(store: CareerOsStore, timeZone?: string) {
  const activeApps = store.applications.filter((a) => a.stage !== 'rejected');
  const interviews = store.applications.filter((a) => a.stage === 'interview').length;
  const offers = store.applications.filter((a) => a.stage === 'offer').length;
  const solvedCount = store.dsaProblems.filter((p) => p.solved).length;
  const totalDsa = store.dsaProblems.length;
  const today = getTodayDateString(timeZone);
  const solvedToday = store.dsaProblems.filter((p) => p.solved && p.solvedDate === today).length;
  const revisionCount = store.dsaProblems.filter((p) => p.revisionNeeded).length;

  return {
    totalApps: store.applications.length,
    activePipeline: activeApps.length,
    interviews,
    offers,
    solvedCount,
    totalDsa,
    dsaPct: totalDsa > 0 ? Math.round((solvedCount / totalDsa) * 100) : 0,
    solvedToday,
    revisionCount,
  };
}

