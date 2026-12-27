import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { Award, Search, Sparkles, Star, X } from 'lucide-react';
import type {
  AchievementPassportSnapshot,
  PassportRarity,
  PublicAchievement,
} from '../../../features/achievement-passport/types.ts';
import type { WorldPresentationAdapter } from '../../../features/gamification/worlds/worldRegistry.ts';
import { AchievementTrophyCard } from './AchievementTrophyCard.tsx';

const LazyPassportTrophyChamber = lazy(() => import('./scene/PassportTrophyChamber.tsx'));

interface PassportAchievementGalleryProps {
  snapshot: AchievementPassportSnapshot;
  world: WorldPresentationAdapter;
  reducedMotion: boolean;
  compact?: boolean;
  enable3D?: boolean;
}

const RARITY_ORDER: Record<PassportRarity, number> = {
  divine: 7,
  mythic: 6,
  legendary: 5,
  epic: 4,
  rare: 3,
  uncommon: 2,
  common: 1,
};

const RARITY_FILTERS: Array<{ id: 'all' | PassportRarity; label: string }> = [
  { id: 'all', label: 'All Rarities' },
  { id: 'divine', label: 'Divine' },
  { id: 'mythic', label: 'Mythic' },
  { id: 'legendary', label: 'Legendary' },
  { id: 'epic', label: 'Epic' },
  { id: 'rare', label: 'Rare' },
  { id: 'uncommon', label: 'Uncommon' },
  { id: 'common', label: 'Common' },
];

const CATEGORY_FILTERS = [
  { id: 'all', label: 'All Categories' },
  { id: 'focus', label: 'Focus' },
  { id: 'academic', label: 'Academic' },
  { id: 'hunter', label: 'Hunter' },
  { id: 'consistency', label: 'Consistency' },
  { id: 'quest', label: 'Quest' },
  { id: 'milestone', label: 'Milestone' },
];

export const PassportAchievementGallery: React.FC<PassportAchievementGalleryProps> = ({
  snapshot,
  world,
  reducedMotion,
  compact = false,
  enable3D = true,
}) => {
  const achievements = snapshot.achievements;
  const [rarityFilter, setRarityFilter] = useState<'all' | PassportRarity>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<PublicAchievement | null>(null);
  const [pinnedIds, setPinnedIds] = useState<string[]>([]);

  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelected(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected]);

  const toggleFeaturedPin = (id: string) => {
    setPinnedIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 5) return [...prev.slice(1), id];
      return [...prev, id];
    });
  };

  const featured = useMemo(() => {
    if (!Array.isArray(achievements) || achievements.length === 0) return [];
    const byId = new Map(achievements.map((a) => [a.id, a]));
    const pinned = pinnedIds
      .map((id) => byId.get(id))
      .filter((a): a is PublicAchievement => Boolean(a));
    if (pinned.length > 0) return pinned;
    return [...achievements]
      .sort((a, b) => (RARITY_ORDER[b.rarity] || 0) - (RARITY_ORDER[a.rarity] || 0))
      .slice(0, 3);
  }, [achievements, pinnedIds]);

  const filtered = useMemo(() => {
    if (!Array.isArray(achievements)) return [];
    const q = query.trim().toLowerCase();
    return achievements.filter((a) => {
      if (rarityFilter !== 'all' && a.rarity !== rarityFilter) return false;
      if (categoryFilter !== 'all' && (a.category || 'milestone') !== categoryFilter) return false;
      if (q) {
        const hay = `${a.title} ${a.description || ''} ${a.category || ''} ${a.source || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [achievements, rarityFilter, categoryFilter, query]);

  if (!Array.isArray(achievements)) return null;

  return (
    <div className={compact ? 'space-y-4' : 'space-y-6'}>
      {/* 05. Featured Achievements */}
      {featured.length > 0 && !compact && (
        <section
          aria-label="Featured Achievements"
          className="rounded-3xl border border-amber-400/20 bg-slate-900/55 p-6 backdrop-blur-xl space-y-4"
        >
          <div>
            <p
              className="font-mono text-[10px] font-bold uppercase tracking-[0.22em]"
              style={{ color: world.palette.goldAccent }}
            >
              FEATURED HONORS
            </p>
            <h2 className="mt-0.5 flex items-center gap-2 text-lg font-bold tracking-tight text-white">
              <Sparkles className="h-5 w-5" style={{ color: world.palette.goldAccent }} />
              Top Unlocked Achievements ({featured.length}/5)
            </h2>
          </div>
          <Suspense fallback={null}>
            <LazyPassportTrophyChamber
              worldId={world.worldId}
              achievements={featured}
              selectedId={selected?.id ?? null}
              onSelect={setSelected}
              reducedMotion={reducedMotion}
              featuredMode
            />
          </Suspense>
          <div className="grid gap-3 sm:grid-cols-3">
            {featured.map((ach, idx) => (
              <button
                key={`feat_${ach.id}`}
                type="button"
                aria-label={`Inspect featured achievement: ${ach.title}`}
                onClick={() => setSelected(ach)}
                className="cursor-pointer text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-300 rounded-2xl"
              >
                <AchievementTrophyCard
                  achievement={ach}
                  world={world}
                  index={idx}
                  reducedMotion={reducedMotion}
                />
              </button>
            ))}
          </div>
        </section>
      )}

      {/* 06. Complete Achievement Trophy Chamber */}
      <section
        aria-label="Achievement Trophy Chamber"
        className={`rounded-3xl border border-white/12 bg-slate-900/50 backdrop-blur-xl ${
          compact ? 'p-4 space-y-3' : 'p-6 sm:p-7 space-y-5'
        }`}
      >
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p
              className="font-mono text-[10px] font-bold uppercase tracking-[0.22em]"
              style={{ color: world.palette.primaryAccent }}
            >
              TROPHY CHAMBER
            </p>
            <h2 className="mt-0.5 flex items-center gap-2 text-lg font-bold tracking-tight text-white">
              <Award className="h-5 w-5" style={{ color: world.palette.primaryAccent }} />
              Achievements ({achievements.length})
            </h2>
          </div>

          {!compact && achievements.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <label className="relative flex items-center">
                <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  id="passport-achievement-search"
                  name="passportAchievementSearch"
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search trophies…"
                  aria-label="Search achievements"
                  className="w-40 rounded-xl border border-white/12 bg-black/30 py-1.5 pl-8 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
                />
              </label>
              <select
                id="passport-achievement-category"
                name="passportAchievementCategory"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                aria-label="Filter achievements by category"
                className="rounded-xl border border-white/12 bg-black/30 px-2.5 py-1.5 text-xs text-slate-200 focus:border-sky-400/60 focus:outline-none"
              >
                {CATEGORY_FILTERS.map((f) => (
                  <option key={f.id} value={f.id} className="bg-slate-900 text-white">
                    {f.label}
                  </option>
                ))}
              </select>
              <select
                id="passport-achievement-rarity"
                name="passportAchievementRarity"
                value={rarityFilter}
                onChange={(e) => setRarityFilter(e.target.value as 'all' | PassportRarity)}
                aria-label="Filter achievements by rarity"
                className="rounded-xl border border-white/12 bg-black/30 px-2.5 py-1.5 text-xs text-slate-200 focus:border-sky-400/60 focus:outline-none"
              >
                {RARITY_FILTERS.map((f) => (
                  <option key={f.id} value={f.id} className="bg-slate-900 text-white">
                    {f.label}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {achievements.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/12 bg-black/20 p-6 text-center text-xs text-slate-400">
            No unlocked achievements published yet.
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/12 bg-black/20 p-5 text-center text-xs text-slate-400">
            No achievements match the current filter.
          </div>
        ) : (
          <div className="space-y-4">
            {enable3D && (
              <Suspense
                fallback={
                  <div className="grid h-[260px] place-items-center rounded-2xl border border-white/10 bg-slate-950/50 text-xs font-mono text-slate-400">
                    Loading 3D Trophy Chamber…
                  </div>
                }
              >
                <LazyPassportTrophyChamber
                  worldId={world.worldId}
                  achievements={filtered}
                  selectedId={selected?.id ?? null}
                  onSelect={setSelected}
                  reducedMotion={reducedMotion}
                />
              </Suspense>
            )}
            <div className={`grid gap-3 ${compact ? 'grid-cols-1' : 'sm:grid-cols-2 lg:grid-cols-3'}`}>
              {filtered.map((ach, idx) => (
                <button
                  key={ach.id}
                  type="button"
                  aria-label={`Inspect achievement: ${ach.title}`}
                  onClick={() => setSelected(ach)}
                  className="cursor-pointer text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-300 rounded-2xl"
                >
                  <AchievementTrophyCard
                    achievement={ach}
                    world={world}
                    index={idx}
                    reducedMotion={reducedMotion}
                  />
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Achievement Detail Modal */}
      {selected && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={selected.title}
          onClick={() => setSelected(null)}
          className="fixed inset-0 z-[95] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl border border-white/20 bg-slate-950/95 p-6 text-white shadow-2xl space-y-4"
            style={{ borderColor: world.palette.borderActive }}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400">
                  {selected.rarity} · {selected.category || 'milestone'}
                </span>
                <h3 className="mt-1 text-xl font-black text-white">{selected.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                aria-label="Close achievement detail"
                className="cursor-pointer rounded-lg p-1.5 text-slate-300 hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {selected.description && (
              <p className="text-sm leading-relaxed text-slate-300">{selected.description}</p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-mono text-slate-300">
              <span>Unlocked: {selected.unlockedAtMonth || 'Date not recorded'}</span>
              {selected.source && <span>Source: {selected.source}</span>}
            </div>
            {!compact && (
              <button
                type="button"
                onClick={() => toggleFeaturedPin(selected.id)}
                className="cursor-pointer inline-flex w-full items-center justify-center gap-2 rounded-xl border border-amber-400/35 bg-amber-500/12 px-4 py-2 text-xs font-bold text-amber-100 hover:bg-amber-500/22 transition-colors"
              >
                <Star
                  className={`h-3.5 w-3.5 ${pinnedIds.includes(selected.id) ? 'fill-amber-300 text-amber-300' : ''}`}
                  aria-hidden="true"
                />
                {pinnedIds.includes(selected.id)
                  ? 'Remove from Featured Pedestal'
                  : 'Pin to Featured Pedestal (up to 5)'}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
