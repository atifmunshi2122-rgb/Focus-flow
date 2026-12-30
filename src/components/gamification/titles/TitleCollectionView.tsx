import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  Check,
  ChevronLeft,
  ChevronRight,
  Lock,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import {
  equipRewardTitle,
  evaluateAndUnlockRewardTitles,
  loadRewardTitlesCatalog,
  loadUserRewardTitlesState,
  REWARD_TITLE_CATEGORIES,
  REWARD_TITLE_RARITIES,
  REWARD_TITLES_UPDATED_EVENT,
  searchAndFilterRewardTitles,
  unequipRewardTitle,
  type RewardTitleCategory,
  type RewardTitleDefinition,
  type RewardTitleFilterOptions,
  type RewardTitleMetricsSnapshot,
  type RewardTitleRarity,
  type UserRewardTitlesState,
} from '../../../features/gamification/rewardTitlesEngine.ts';
import { RewardTitleRevealModal } from './RewardTitleRevealModal.tsx';
import { ThemeBadge, ThemeButton, ThemeCard } from '../../ui/ThemePrimitives.tsx';

interface TitleCollectionViewProps {
  uid: string;
  metrics?: RewardTitleMetricsSnapshot;
  onNotify?: (msg: string, tone?: 'success' | 'info' | 'error') => void;
}

const RARITY_BADGE_CLASS: Record<RewardTitleRarity, string> = {
  common: 'border-slate-400/30 bg-slate-500/15 text-slate-300',
  uncommon: 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300',
  rare: 'border-sky-400/40 bg-sky-500/15 text-sky-300',
  epic: 'border-violet-400/40 bg-violet-500/15 text-violet-300',
  legendary: 'border-amber-400/45 bg-amber-500/15 text-amber-300',
  mythic: 'border-rose-400/45 bg-rose-500/15 text-rose-300',
  secret: 'border-fuchsia-400/45 bg-fuchsia-500/15 text-fuchsia-300',
  transcendent: 'border-cyan-300/50 bg-cyan-500/15 text-cyan-200',
};

const PAGE_SIZE = 48;

export const TitleCollectionView: React.FC<TitleCollectionViewProps> = ({
  uid,
  metrics,
  onNotify,
}) => {
  const [catalog, setCatalog] = useState<RewardTitleDefinition[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [userState, setUserState] = useState<UserRewardTitlesState>(() =>
    loadUserRewardTitlesState(uid)
  );
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<RewardTitleCategory | 'all'>('all');
  const [rarity, setRarity] = useState<RewardTitleRarity | 'all'>('all');
  const [ownership, setOwnership] = useState<RewardTitleFilterOptions['ownership']>('activatable');
  const [sort, setSort] = useState<RewardTitleFilterOptions['sort']>('rarity_desc');
  const [page, setPage] = useState(1);
  const [previewTitle, setPreviewTitle] = useState<RewardTitleDefinition | null>(null);
  const [revealTitle, setRevealTitle] = useState<RewardTitleDefinition | null>(null);

  useEffect(() => {
    setUserState(loadUserRewardTitlesState(uid));
    const onUpdate = (e: Event) => {
      const detail = (e as CustomEvent<UserRewardTitlesState>).detail;
      if (detail && detail.uid === uid) setUserState(detail);
    };
    window.addEventListener(REWARD_TITLES_UPDATED_EVENT, onUpdate);
    return () => window.removeEventListener(REWARD_TITLES_UPDATED_EVENT, onUpdate);
  }, [uid]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);
    loadRewardTitlesCatalog()
      .then((defs) => {
        if (!active) return;
        setCatalog(defs);
        if (metrics) {
          const res = evaluateAndUnlockRewardTitles(uid, defs, metrics);
          setUserState(res.state);
          if (res.newlyUnlocked.length > 0) {
            setRevealTitle(res.newlyUnlocked[0]);
          }
        }
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : 'Unable to load title catalog.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [uid, metrics]);

  const earnedCount = Object.keys(userState.earned).length;
  const activatableCount = useMemo(
    () => catalog.reduce((acc, item) => acc + (item.activatable ? 1 : 0), 0),
    [catalog]
  );

  const filtered = useMemo(
    () =>
      searchAndFilterRewardTitles(catalog, userState.earned, {
        query,
        category,
        rarity,
        ownership,
        sort,
        page,
        pageSize: PAGE_SIZE,
      }),
    [catalog, userState.earned, query, category, rarity, ownership, sort, page]
  );

  const handleEquip = (titleId: string) => {
    const res = equipRewardTitle(uid, catalog, titleId);
    if (!res.ok) {
      onNotify?.(res.error, 'error');
      return;
    }
    setUserState(res.state);
    onNotify?.(`Equipped title: ${res.title.titleName}`, 'success');
  };

  const handleUnequip = () => {
    const next = unequipRewardTitle(uid);
    setUserState(next);
    onNotify?.('Active title unequipped.', 'info');
  };

  return (
    <div className="space-y-5">
      {/* Header & Stats */}
      <ThemeCard className="p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Award className="h-5 w-5 text-amber-400" aria-hidden="true" />
              <h2 className="text-lg font-bold tracking-tight">Reward Title Collection</h2>
              <ThemeBadge tone="info">{catalog.length ? catalog.length.toLocaleString() : '10,000'} Titles</ThemeBadge>
            </div>
            <p className="mt-1 text-xs opacity-75">
              Static local-first catalog (zero Firestore documents). Only earned titles can be equipped.
            </p>
          </div>

          {userState.equippedTitleName && (
            <div className="flex items-center gap-2 rounded-xl border border-sky-500/35 bg-sky-500/10 px-3 py-2 text-xs">
              <Sparkles className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
              <span className="opacity-75">Active:</span>
              <span className="font-bold">{userState.equippedTitleName}</span>
              <button
                type="button"
                onClick={handleUnequip}
                className="cursor-pointer ml-1 rounded px-1.5 py-0.5 text-[10px] font-semibold opacity-75 hover:opacity-100 hover:bg-white/10"
              >
                Unequip
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-[var(--ff-border-color)] p-3">
            <div className="text-[11px] opacity-65">Earned Titles</div>
            <div className="mt-0.5 text-lg font-bold">{earnedCount.toLocaleString()}</div>
          </div>
          <div className="rounded-xl border border-[var(--ff-border-color)] p-3">
            <div className="text-[11px] opacity-65">Total Catalog</div>
            <div className="mt-0.5 text-lg font-bold">{catalog.length.toLocaleString()}</div>
          </div>
          <div className="rounded-xl border border-[var(--ff-border-color)] p-3">
            <div className="text-[11px] opacity-65">Verified Metrics Bound</div>
            <div className="mt-0.5 text-lg font-bold">{activatableCount.toLocaleString()}</div>
          </div>
          <div className="rounded-xl border border-[var(--ff-border-color)] p-3">
            <div className="text-[11px] opacity-65">Pending Event Source</div>
            <div className="mt-0.5 text-lg font-bold">
              {Math.max(0, catalog.length - activatableCount).toLocaleString()}
            </div>
          </div>
        </div>
      </ThemeCard>

      {/* Filters */}
      <ThemeCard className="p-4">
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          <label className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 opacity-60" />
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Search titles…"
              aria-label="Search reward titles"
              className="w-full rounded-lg border border-[var(--ff-border-color)] bg-transparent py-1.5 pl-8 pr-3 text-xs focus:outline-none"
            />
          </label>

          <select
            value={category}
            onChange={(e) => {
              setCategory(e.target.value as RewardTitleCategory | 'all');
              setPage(1);
            }}
            aria-label="Filter by category"
            className="rounded-lg border border-[var(--ff-border-color)] bg-[var(--ff-surface-color)] px-2.5 py-1.5 text-xs"
          >
            <option value="all">All 16 Categories</option>
            {REWARD_TITLE_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>{cat}</option>
            ))}
          </select>

          <select
            value={rarity}
            onChange={(e) => {
              setRarity(e.target.value as RewardTitleRarity | 'all');
              setPage(1);
            }}
            aria-label="Filter by rarity"
            className="rounded-lg border border-[var(--ff-border-color)] bg-[var(--ff-surface-color)] px-2.5 py-1.5 text-xs"
          >
            <option value="all">All Rarities</option>
            {REWARD_TITLE_RARITIES.map((r) => (
              <option key={r} value={r}>{r.charAt(0).toUpperCase() + r.slice(1)}</option>
            ))}
          </select>

          <select
            value={ownership}
            onChange={(e) => {
              setOwnership(e.target.value as RewardTitleFilterOptions['ownership']);
              setPage(1);
            }}
            aria-label="Filter by unlock status"
            className="rounded-lg border border-[var(--ff-border-color)] bg-[var(--ff-surface-color)] px-2.5 py-1.5 text-xs"
          >
            <option value="all">All Status</option>
            <option value="earned">Earned Only</option>
            <option value="locked">Locked Only</option>
            <option value="activatable">Activatable Now</option>
          </select>

          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as RewardTitleFilterOptions['sort'])}
            aria-label="Sort reward titles"
            className="rounded-lg border border-[var(--ff-border-color)] bg-[var(--ff-surface-color)] px-2.5 py-1.5 text-xs"
          >
            <option value="rarity_desc">Rarity: Highest First</option>
            <option value="rarity_asc">Rarity: Lowest First</option>
            <option value="unlocked_desc">Recently Earned</option>
            <option value="name_asc">Name (A–Z)</option>
            <option value="target_asc">Lowest Target First</option>
          </select>
        </div>
      </ThemeCard>

      {/* Loading / Error / Grid */}
      {loading ? (
        <ThemeCard className="p-8 text-center text-xs opacity-75">
          Loading static 10,000-title catalog…
        </ThemeCard>
      ) : loadError ? (
        <ThemeCard className="p-6 text-center text-xs text-rose-400">
          {loadError}
        </ThemeCard>
      ) : (
        <>
          <div className="flex items-center justify-between text-xs opacity-75 px-1">
            <span>
              Showing {filtered.items.length} of {filtered.totalMatched.toLocaleString()} matching titles
            </span>
            <span>
              Page {filtered.page} / {filtered.totalPages}
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.items.map((def) => {
              const earned = userState.earned[def.titleId];
              const isEquipped = userState.equippedTitleId === def.titleId;
              const isHiddenSecret = def.isSecret && !earned;
              const currentMetricVal = metrics?.[def.requiredMetric] ?? 0;

              return (
                <ThemeCard key={def.titleId} className="p-4 flex flex-col justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${RARITY_BADGE_CLASS[def.rarity]}`}
                      >
                        {def.rarity}
                      </span>
                      <span className="font-mono text-[10px] opacity-55">{def.titleId}</span>
                    </div>

                    <h3 className="text-sm font-bold leading-snug">
                      {isHiddenSecret ? 'Hidden Secret Title' : def.titleName}
                    </h3>
                    <div className="text-[11px] opacity-65">{def.category}</div>
                    <p className="text-[11px] opacity-75 line-clamp-2">
                      {isHiddenSecret ? 'Complete a hidden verified trigger to reveal this title.' : def.shortDescription}
                    </p>

                    {!earned && !isHiddenSecret && (
                      <div className="pt-1 text-[10px] opacity-65 font-mono">
                        {def.activatable
                          ? `Progress: ${Math.min(currentMetricVal, def.requiredValue)} / ${def.requiredValue}`
                          : 'Pending event source'}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--ff-border-color)]">
                    <button
                      type="button"
                      onClick={() => setPreviewTitle(def)}
                      className="cursor-pointer text-[11px] font-semibold opacity-75 hover:opacity-100"
                    >
                      Preview
                    </button>

                    {earned ? (
                      isEquipped ? (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold text-emerald-400">
                          <Check className="h-3 w-3" /> Equipped
                        </span>
                      ) : (
                        <ThemeButton variant="primary" onClick={() => handleEquip(def.titleId)}>
                          Equip
                        </ThemeButton>
                      )
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] opacity-60">
                        <Lock className="h-3 w-3" /> Locked
                      </span>
                    )}
                  </div>
                </ThemeCard>
              );
            })}
          </div>

          {/* Pagination */}
          {filtered.totalPages > 1 && (
            <div className="flex items-center justify-center gap-3 pt-2">
              <ThemeButton
                variant="secondary"
                disabled={filtered.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft className="h-3.5 w-3.5" /> Prev
              </ThemeButton>
              <span className="text-xs font-mono opacity-80">
                {filtered.page} / {filtered.totalPages}
              </span>
              <ThemeButton
                variant="secondary"
                disabled={filtered.page >= filtered.totalPages}
                onClick={() => setPage((p) => Math.min(filtered.totalPages, p + 1))}
              >
                Next <ChevronRight className="h-3.5 w-3.5" />
              </ThemeButton>
            </div>
          )}
        </>
      )}

      {/* Preview Modal */}
      {previewTitle && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Title Preview"
        >
          <div className="w-full max-w-md rounded-2xl border border-white/15 bg-slate-900 p-5 text-white space-y-3 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${RARITY_BADGE_CLASS[previewTitle.rarity]}`}>
                  {previewTitle.rarity}
                </span>
                <h3 className="mt-2 text-lg font-black">
                  {previewTitle.isSecret && !userState.earned[previewTitle.titleId]
                    ? 'Hidden Secret Title'
                    : previewTitle.titleName}
                </h3>
                <p className="text-xs text-slate-400">{previewTitle.category} · {previewTitle.titleId}</p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewTitle(null)}
                aria-label="Close preview"
                className="cursor-pointer rounded-lg p-1 text-slate-400 hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-300">
              {previewTitle.isSecret && !userState.earned[previewTitle.titleId]
                ? 'Hidden until unlocked.'
                : previewTitle.shortDescription}
            </p>
            <div className="rounded-xl border border-white/10 bg-white/5 p-3 text-[11px] space-y-1 font-mono text-slate-300">
              <div>Achievement ID: {previewTitle.linkedAchievementId}</div>
              <div>Metric: {previewTitle.requiredMetric} ≥ {previewTitle.requiredValue}</div>
              <div>Event Source: {previewTitle.unlockEventType || 'Pending implementation'}</div>
              <div>Status: {previewTitle.activatable ? 'Verified & Activatable' : 'Pending Event Source'}</div>
            </div>
          </div>
        </div>
      )}

      <RewardTitleRevealModal
        title={revealTitle}
        onEquip={handleEquip}
        onClose={() => setRevealTitle(null)}
      />
    </div>
  );
};
