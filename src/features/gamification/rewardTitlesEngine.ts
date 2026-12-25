/**
 * FocusFlow — 10,000 Achievement Reward Titles Engine
 *
 * Firebase Spark Optimized:
 * - Static 10,000-title catalog is lazy-loaded from `/data/reward-titles-10000.json`
 *   (zero Firestore documents, zero JS bundle bloat).
 * - Only earned title records & the single active equipped title ID persist in
 *   UID-scoped localStorage (`ff_reward_titles_v1_<uid>`).
 * - Strictly preserves existing ACHIEVEMENT_CATALOG (110 achievements) and
 *   HunterSystemState.equippedTitle.
 * - Never awards titles without verified metrics; pending-source titles (`activatable: false`)
 *   cannot be falsely unlocked.
 */

export const REWARD_TITLE_CATEGORIES = [
  'Focus Mastery',
  'Study Excellence',
  'Academic Champion',
  'Task Completion',
  'Habit Discipline',
  'Consistency & Streaks',
  'Time Management',
  'Productivity Mastery',
  'Hunter Progression',
  'Combat & RPG Progression',
  'Exploration & Discovery',
  'Personal Growth',
  'Finance Discipline',
  'Long-Term Dedication',
  'Legendary Accomplishments',
  'Special Hidden Achievements',
] as const;

export type RewardTitleCategory = (typeof REWARD_TITLE_CATEGORIES)[number];

export const REWARD_TITLE_RARITIES = [
  'common',
  'uncommon',
  'rare',
  'epic',
  'legendary',
  'mythic',
  'secret',
  'transcendent',
] as const;

export type RewardTitleRarity = (typeof REWARD_TITLE_RARITIES)[number];

export const RARITY_RANK: Record<RewardTitleRarity, number> = {
  common: 0,
  uncommon: 1,
  rare: 2,
  epic: 3,
  legendary: 4,
  mythic: 5,
  secret: 6,
  transcendent: 7,
};

export interface CompactRewardTitleEntry {
  id: string;
  name: string;
  desc: string;
  cat: number;
  rar: number;
  achId: string;
  metric: string;
  rawMetric: string;
  val: number;
  ev: string | null;
  chain: string;
  act: 0 | 1;
  sec?: 1;
}

export interface RewardTitlesCatalogPayload {
  version: number;
  total: number;
  categories: string[];
  rarities: string[];
  items: CompactRewardTitleEntry[];
}

export interface RewardTitleDefinition {
  titleId: string;
  titleName: string;
  shortDescription: string;
  category: RewardTitleCategory;
  rarity: RewardTitleRarity;
  linkedAchievementId: string;
  unlockCondition: string;
  requiredMetric: string;
  requiredValue: number;
  unlockEventType: string | null;
  progressionChainId: string;
  activatable: boolean;
  visibility: 'visible' | 'hidden';
  isSecret: boolean;
  createdVersion: number;
}

export interface EarnedRewardTitleRecord {
  titleId: string;
  unlockedAt: string;
  sourceEvent?: string;
  metricValueAtUnlock?: number;
}

export interface UserRewardTitlesState {
  uid: string;
  version: 1;
  equippedTitleId: string | null;
  equippedTitleName: string | null;
  earned: Record<string, EarnedRewardTitleRecord>;
  updatedAt: string;
}

export interface RewardTitleMetricsSnapshot {
  completed_sessions?: number;
  total_focus_minutes?: number;
  long_focus_sessions?: number;
  study_sessions?: number;
  completed_topics?: number;
  completed_revisions?: number;
  completed_tasks?: number;
  habit_checkins?: number;
  active_days?: number;
  active_weeks?: number;
  streak_days?: number;
  completed_goals?: number;
  hunter_pomodoros?: number;
  completed_quests?: number;
  paid_bills?: number;
  funded_goals?: number;
  [metricKey: string]: number | undefined;
}

export interface RewardTitleFilterOptions {
  query?: string;
  category?: RewardTitleCategory | 'all';
  rarity?: RewardTitleRarity | 'all';
  ownership?: 'all' | 'earned' | 'locked' | 'activatable';
  sort?: 'rarity_desc' | 'rarity_asc' | 'name_asc' | 'unlocked_desc' | 'target_asc';
  page?: number;
  pageSize?: number;
}

export interface RewardTitleFilterResult {
  items: RewardTitleDefinition[];
  totalMatched: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

const STORAGE_PREFIX = 'ff_reward_titles_v1_';
export const REWARD_TITLES_UPDATED_EVENT = 'ff-reward-titles-updated';

let cachedCatalog: RewardTitleDefinition[] | null = null;
let loadingPromise: Promise<RewardTitleDefinition[]> | null = null;

function safeUid(uid: string | null | undefined): string {
  return uid?.trim() || 'usr_guest';
}

function storageKey(uid: string): string {
  return `${STORAGE_PREFIX}${uid}`;
}

export function hydrateCompactTitleEntry(
  entry: CompactRewardTitleEntry,
  version = 1
): RewardTitleDefinition {
  const category =
    REWARD_TITLE_CATEGORIES[entry.cat] ?? 'Focus Mastery';
  const rarity =
    REWARD_TITLE_RARITIES[entry.rar] ?? 'common';
  const isSecret = entry.sec === 1 || rarity === 'secret';
  return {
    titleId: entry.id,
    titleName: entry.name,
    shortDescription: entry.desc,
    category,
    rarity,
    linkedAchievementId: entry.achId,
    unlockCondition: entry.desc,
    requiredMetric: entry.metric,
    requiredValue: entry.val,
    unlockEventType: entry.ev,
    progressionChainId: entry.chain,
    activatable: entry.act === 1,
    visibility: isSecret ? 'hidden' : 'visible',
    isSecret,
    createdVersion: version,
  };
}

export function parseRewardTitlesCatalogPayload(
  payload: RewardTitlesCatalogPayload
): RewardTitleDefinition[] {
  if (!payload || !Array.isArray(payload.items)) {
    throw new Error('Invalid reward titles catalog payload.');
  }
  const version = typeof payload.version === 'number' ? payload.version : 1;
  return payload.items.map((item) => hydrateCompactTitleEntry(item, version));
}

/**
 * Lazy-loads the static 10,000-title catalog from `/data/reward-titles-10000.json`.
 * Cached in memory for the session; never hits Firestore.
 */
export async function loadRewardTitlesCatalog(): Promise<RewardTitleDefinition[]> {
  if (cachedCatalog) return cachedCatalog;
  if (loadingPromise) return loadingPromise;

  loadingPromise = fetch('/data/reward-titles-10000.json', {
    method: 'GET',
    headers: { Accept: 'application/json' },
  })
    .then(async (res) => {
      if (!res.ok) {
        throw new Error(`Failed to load reward titles catalog (${res.status})`);
      }
      const payload = (await res.json()) as RewardTitlesCatalogPayload;
      cachedCatalog = parseRewardTitlesCatalogPayload(payload);
      return cachedCatalog;
    })
    .finally(() => {
      loadingPromise = null;
    });

  return loadingPromise;
}

export function loadUserRewardTitlesState(
  rawUid: string | null | undefined
): UserRewardTitlesState {
  const uid = safeUid(rawUid);
  const empty: UserRewardTitlesState = {
    uid,
    version: 1,
    equippedTitleId: null,
    equippedTitleName: null,
    earned: {},
    updatedAt: new Date(0).toISOString(),
  };

  if (typeof localStorage === 'undefined') return empty;
  try {
    const raw = localStorage.getItem(storageKey(uid));
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<UserRewardTitlesState>;
    if (!parsed || typeof parsed !== 'object' || parsed.uid !== uid) return empty;
    return {
      uid,
      version: 1,
      equippedTitleId:
        typeof parsed.equippedTitleId === 'string' && parsed.equippedTitleId
          ? parsed.equippedTitleId
          : null,
      equippedTitleName:
        typeof parsed.equippedTitleName === 'string' && parsed.equippedTitleName
          ? parsed.equippedTitleName
          : null,
      earned: parsed.earned && typeof parsed.earned === 'object' ? parsed.earned : {},
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : empty.updatedAt,
    };
  } catch {
    return empty;
  }
}

export function saveUserRewardTitlesState(state: UserRewardTitlesState): void {
  const next: UserRewardTitlesState = {
    ...state,
    updatedAt: new Date().toISOString(),
  };
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(storageKey(next.uid), JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent(REWARD_TITLES_UPDATED_EVENT, { detail: next }));
    } catch {
      // ignore CustomEvent errors
    }
  }
}

/**
 * Evaluates verified metrics against activatable reward titles.
 * - Strictly idempotent: never re-awards already-earned titles.
 * - Strictly ignores pending-source (`activatable: false`) definitions.
 */
export function evaluateAndUnlockRewardTitles(
  rawUid: string | null | undefined,
  catalog: ReadonlyArray<RewardTitleDefinition>,
  metrics: RewardTitleMetricsSnapshot,
  occurredAt: string = new Date().toISOString()
): {
  state: UserRewardTitlesState;
  newlyUnlocked: RewardTitleDefinition[];
} {
  const state = loadUserRewardTitlesState(rawUid);
  const earned = { ...state.earned };
  const newlyUnlocked: RewardTitleDefinition[] = [];

  for (const def of catalog) {
    if (!def.activatable) continue;
    if (earned[def.titleId]) continue;
    const currentValue = metrics[def.requiredMetric];
    if (typeof currentValue !== 'number' || !Number.isFinite(currentValue)) continue;
    if (currentValue >= def.requiredValue) {
      earned[def.titleId] = {
        titleId: def.titleId,
        unlockedAt: occurredAt,
        sourceEvent: def.unlockEventType || undefined,
        metricValueAtUnlock: currentValue,
      };
      newlyUnlocked.push(def);
    }
  }

  if (newlyUnlocked.length === 0) {
    return { state, newlyUnlocked };
  }

  const nextState: UserRewardTitlesState = {
    ...state,
    earned,
    updatedAt: occurredAt,
  };
  saveUserRewardTitlesState(nextState);
  return { state: nextState, newlyUnlocked };
}

/**
 * Equips a reward title ONLY if it has been legitimately earned by this UID.
 */
export function equipRewardTitle(
  rawUid: string | null | undefined,
  catalog: ReadonlyArray<RewardTitleDefinition>,
  titleId: string
): { ok: true; state: UserRewardTitlesState; title: RewardTitleDefinition } | { ok: false; error: string } {
  const state = loadUserRewardTitlesState(rawUid);
  const def = catalog.find((t) => t.titleId === titleId);
  if (!def) {
    return { ok: false, error: 'Reward title not found.' };
  }
  if (!state.earned[titleId]) {
    return { ok: false, error: 'Locked titles cannot be equipped.' };
  }
  const nextState: UserRewardTitlesState = {
    ...state,
    equippedTitleId: def.titleId,
    equippedTitleName: def.titleName,
    updatedAt: new Date().toISOString(),
  };
  saveUserRewardTitlesState(nextState);
  return { ok: true, state: nextState, title: def };
}

export function unequipRewardTitle(
  rawUid: string | null | undefined
): UserRewardTitlesState {
  const state = loadUserRewardTitlesState(rawUid);
  const nextState: UserRewardTitlesState = {
    ...state,
    equippedTitleId: null,
    equippedTitleName: null,
    updatedAt: new Date().toISOString(),
  };
  saveUserRewardTitlesState(nextState);
  return nextState;
}

/**
 * Fast paginated search & filter across all 10,000 titles.
 */
export function searchAndFilterRewardTitles(
  catalog: ReadonlyArray<RewardTitleDefinition>,
  earnedMap: Record<string, EarnedRewardTitleRecord>,
  options: RewardTitleFilterOptions = {}
): RewardTitleFilterResult {
  const query = (options.query || '').trim().toLowerCase();
  const category = options.category || 'all';
  const rarity = options.rarity || 'all';
  const ownership = options.ownership || 'all';
  const sort = options.sort || 'rarity_desc';
  const pageSize = Math.max(1, Math.min(120, options.pageSize || 48));

  const matched: RewardTitleDefinition[] = [];
  for (let i = 0; i < catalog.length; i += 1) {
    const def = catalog[i];
    if (category !== 'all' && def.category !== category) continue;
    if (rarity !== 'all' && def.rarity !== rarity) continue;

    const isEarned = Boolean(earnedMap[def.titleId]);
    if (ownership === 'earned' && !isEarned) continue;
    if (ownership === 'locked' && isEarned) continue;
    if (ownership === 'activatable' && !def.activatable) continue;

    if (query) {
      // Never leak hidden secret title names through search while locked
      const searchable =
        def.isSecret && !isEarned
          ? `${def.titleId} secret ${def.category}`.toLowerCase()
          : `${def.titleName} ${def.titleId} ${def.category} ${def.shortDescription}`.toLowerCase();
      if (!searchable.includes(query)) continue;
    }

    matched.push(def);
  }

  matched.sort((a, b) => {
    switch (sort) {
      case 'rarity_asc':
        return RARITY_RANK[a.rarity] - RARITY_RANK[b.rarity] || a.titleName.localeCompare(b.titleName);
      case 'name_asc':
        return a.titleName.localeCompare(b.titleName);
      case 'unlocked_desc': {
        const ua = earnedMap[a.titleId]?.unlockedAt || '';
        const ub = earnedMap[b.titleId]?.unlockedAt || '';
        if (ua && ub) return ub.localeCompare(ua);
        if (ua) return -1;
        if (ub) return 1;
        return RARITY_RANK[b.rarity] - RARITY_RANK[a.rarity];
      }
      case 'target_asc':
        return a.requiredValue - b.requiredValue;
      case 'rarity_desc':
      default:
        return RARITY_RANK[b.rarity] - RARITY_RANK[a.rarity] || a.requiredValue - b.requiredValue;
    }
  });

  const totalMatched = matched.length;
  const totalPages = Math.max(1, Math.ceil(totalMatched / pageSize));
  const safePage = Math.max(1, Math.min(totalPages, options.page || 1));
  const start = (safePage - 1) * pageSize;

  return {
    items: matched.slice(start, start + pageSize),
    totalMatched,
    page: safePage,
    pageSize,
    totalPages,
  };
}

export function getEquippedRewardTitleForPassport(
  rawUid: string | null | undefined,
  catalog: ReadonlyArray<RewardTitleDefinition>
): {
  titleId: string;
  titleName: string;
  rarity: RewardTitleRarity;
  achievementDescription: string;
} | null {
  const state = loadUserRewardTitlesState(rawUid);
  if (!state.equippedTitleId) return null;
  if (!state.earned[state.equippedTitleId]) return null;
  const def = catalog.find((t) => t.titleId === state.equippedTitleId);
  if (!def) return null;
  return {
    titleId: def.titleId,
    titleName: def.titleName,
    rarity: def.rarity,
    achievementDescription: def.shortDescription,
  };
}
