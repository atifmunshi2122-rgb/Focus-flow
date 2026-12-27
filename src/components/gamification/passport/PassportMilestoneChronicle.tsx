import React, { Suspense, lazy, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Clock } from 'lucide-react';
import type {
  AchievementPassportSnapshot,
  PublicMilestone,
} from '../../../features/achievement-passport/types.ts';
import type { WorldPresentationAdapter } from '../../../features/gamification/worlds/worldRegistry.ts';
import { CinematicTimeline } from './CinematicTimeline.tsx';

const LazyPassportMilestoneScene = lazy(() => import('./scene/PassportMilestoneScene.tsx'));

interface PassportMilestoneChronicleProps {
  snapshot: AchievementPassportSnapshot;
  world: WorldPresentationAdapter;
  reducedMotion: boolean;
  compact?: boolean;
  enable3D?: boolean;
}

const INITIAL_VISIBLE_COUNT = 5;

/**
 * Milestone Chronicle showing the latest 5 genuine milestones initially,
 * with a client-side "View All Milestones" toggle (zero extra API calls).
 */
export const PassportMilestoneChronicle: React.FC<PassportMilestoneChronicleProps> = ({
  snapshot,
  world,
  reducedMotion,
  compact = false,
  enable3D = true,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  const combined = useMemo<PublicMilestone[]>(() => {
    const gateItems = (snapshot.timeline ?? []).map((m) => ({
      ...m,
      category: m.category || ('hunter' as const),
    }));
    const acadItems = (snapshot.academicMilestones ?? []).map((m) => ({
      ...m,
      category: m.category || ('academic' as const),
    }));
    const seen = new Set<string>();
    const merged: PublicMilestone[] = [];
    for (const item of [...gateItems, ...acadItems]) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      merged.push(item);
    }
    return merged.sort((a, b) => {
      const ma = a.occurredAtMonth || '';
      const mb = b.occurredAtMonth || '';
      if (ma && mb) return mb.localeCompare(ma);
      if (ma) return -1;
      if (mb) return 1;
      return 0;
    });
  }, [snapshot.timeline, snapshot.academicMilestones]);

  const filtered = useMemo(() => {
    if (categoryFilter === 'all') return combined;
    return combined.filter((m) => m.category === categoryFilter);
  }, [combined, categoryFilter]);

  if (combined.length === 0) return null;

  const visibleItems = expanded ? filtered : filtered.slice(0, INITIAL_VISIBLE_COUNT);
  const hiddenCount = Math.max(0, filtered.length - INITIAL_VISIBLE_COUNT);

  return (
    <section
      aria-label="Milestone Chronicle"
      className={`rounded-3xl border border-white/12 bg-slate-900/50 backdrop-blur-xl ${
        compact ? 'p-4 space-y-3' : 'p-6 sm:p-7 space-y-5'
      }`}
    >
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p
            className="font-mono text-[10px] font-bold uppercase tracking-[0.22em]"
            style={{ color: world.palette.primaryAccent }}
          >
            PROGRESSION CHRONICLE
          </p>
          <h2 className="mt-0.5 flex items-center gap-2 text-lg font-bold tracking-tight text-white">
            <Clock className="h-5 w-5" style={{ color: world.palette.primaryAccent }} />
            Milestone Timeline ({combined.length})
          </h2>
        </div>

        {!compact && (
          <select
            id="passport-milestone-category"
            name="passportMilestoneCategory"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter milestones by category"
            className="rounded-xl border border-white/12 bg-black/30 px-2.5 py-1.5 text-xs text-slate-200 focus:border-sky-400/60 focus:outline-none"
          >
            <option value="all" className="bg-slate-900 text-white">All Categories</option>
            <option value="hunter" className="bg-slate-900 text-white">Hunter</option>
            <option value="academic" className="bg-slate-900 text-white">Academic</option>
            <option value="focus" className="bg-slate-900 text-white">Focus</option>
            <option value="achievement" className="bg-slate-900 text-white">Achievement</option>
            <option value="consistency" className="bg-slate-900 text-white">Consistency</option>
          </select>
        )}
      </div>

      {enable3D && visibleItems.length > 0 && (
        <Suspense
          fallback={
            <div className="grid h-[200px] place-items-center rounded-2xl border border-white/10 bg-slate-950/50 text-xs font-mono text-slate-400">
              Loading 3D Milestone Pathway…
            </div>
          }
        >
          <LazyPassportMilestoneScene
            worldId={world.worldId}
            milestones={visibleItems}
            reducedMotion={reducedMotion}
          />
        </Suspense>
      )}

      <CinematicTimeline
        items={visibleItems}
        world={world}
        reducedMotion={reducedMotion}
        heading="Milestone Chronicle"
        headingId="passport-chronicle-heading"
        compact={compact}
      />

      {filtered.length > INITIAL_VISIBLE_COUNT && (
        <div className="flex justify-center pt-1">
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/10"
          >
            {expanded ? (
              <>
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                Show Latest {INITIAL_VISIBLE_COUNT}
              </>
            ) : (
              <>
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                View All Milestones (+{hiddenCount} more)
              </>
            )}
          </button>
        </div>
      )}
    </section>
  );
};
