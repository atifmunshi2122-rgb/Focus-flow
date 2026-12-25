import React, { useMemo, useState } from 'react';
import { Award, Search } from 'lucide-react';
import type {
  AchievementPassportSnapshot,
  PassportRarity,
} from '../../../features/achievement-passport/types.ts';
import type { WorldPresentationAdapter } from '../../../features/gamification/worlds/worldRegistry.ts';
import { AchievementTrophyCard } from './AchievementTrophyCard.tsx';

interface PassportAchievementGalleryProps {
  snapshot: AchievementPassportSnapshot;
  world: WorldPresentationAdapter;
  reducedMotion: boolean;
  compact?: boolean;
}

const RARITY_FILTERS: Array<{ id: 'all' | PassportRarity; label: string }> = [
  { id: 'all', label: 'All Rarities' },
  { id: 'legendary', label: 'Legendary' },
  { id: 'epic', label: 'Epic' },
  { id: 'rare', label: 'Rare' },
  { id: 'uncommon', label: 'Uncommon' },
  { id: 'common', label: 'Common' },
];

export const PassportAchievementGallery: React.FC<PassportAchievementGalleryProps> = ({
  snapshot,
  world,
  reducedMotion,
  compact = false,
}) => {
  const achievements = snapshot.achievements;
  const [rarityFilter, setRarityFilter] = useState<'all' | PassportRarity>('all');
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    if (!Array.isArray(achievements)) return [];
    const q = query.trim().toLowerCase();
    return achievements.filter((a) => {
      if (rarityFilter !== 'all' && a.rarity !== rarityFilter) return false;
      if (q) {
        const hay = `${a.title} ${a.description || ''} ${a.category || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [achievements, rarityFilter, query]);

  if (!Array.isArray(achievements)) return null;

  return (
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
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search trophies…"
                aria-label="Search achievements"
                className="w-40 rounded-xl border border-white/12 bg-black/30 py-1.5 pl-8 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
              />
            </label>
            <select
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
        <div className={`grid gap-3 ${compact ? 'grid-cols-1' : 'sm:grid-cols-2 lg:grid-cols-3'}`}>
          {filtered.map((ach, idx) => (
            <AchievementTrophyCard
              key={ach.id}
              achievement={ach}
              world={world}
              index={idx}
              reducedMotion={reducedMotion}
            />
          ))}
        </div>
      )}
    </section>
  );
};
