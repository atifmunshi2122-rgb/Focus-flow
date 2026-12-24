import React, { useMemo, useState } from 'react';
import { Bookmark, BookmarkCheck, Pause, Play, Plus, Search } from 'lucide-react';
import { useApp } from '../../../context/AppContext.tsx';
import { MUSCLE_GROUPS, type MuscleGroup, type RoutineStep } from '../../../lib/homeWorkoutEngine.ts';
import {
  ACADEMY_CATEGORIES,
  ACADEMY_EXERCISES,
  filterAcademyExercises,
  loadAcademyStore,
  saveAcademyStore,
  type AcademyCategory,
  type AcademyExerciseDetail,
  type AcademyStore,
} from '../../../lib/fitness/exerciseAcademyEngine.ts';
import ExerciseVisualSvg from '../ExerciseVisualSvg.tsx';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput } from '../../ui/ThemePrimitives.tsx';

interface ExerciseAcademyViewProps {
  uid: string;
  onAddExerciseToCustom?: (step: RoutineStep) => void;
}

export const ExerciseAcademyView: React.FC<ExerciseAcademyViewProps> = ({
  uid,
  onAddExerciseToCustom,
}) => {
  const { showToast } = useApp();
  const [store, setStore] = useState<AcademyStore>(() => loadAcademyStore(uid));
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<AcademyCategory | 'all'>('all');
  const [muscle, setMuscle] = useState<MuscleGroup | 'all'>('all');
  const [onlyBookmarked, setOnlyBookmarked] = useState(false);
  const [selectedId, setSelectedId] = useState<string>(ACADEMY_EXERCISES[0]?.id || '');
  const [demoPlaying, setDemoPlaying] = useState(true);

  const persist = (next: AcademyStore) => {
    setStore(next);
    saveAcademyStore(uid, next);
  };

  const filtered = useMemo(
    () =>
      filterAcademyExercises(ACADEMY_EXERCISES, {
        query,
        category,
        muscle,
        onlyBookmarked,
        bookmarkedIds: store.bookmarkedIds,
      }),
    [query, category, muscle, onlyBookmarked, store.bookmarkedIds]
  );

  const active: AcademyExerciseDetail | null =
    filtered.find((e) => e.id === selectedId) || filtered[0] || null;

  const handleSelect = (id: string) => {
    setSelectedId(id);
    const nextRecent = [id, ...store.recentlyViewedIds.filter((x) => x !== id)].slice(0, 8);
    persist({ ...store, recentlyViewedIds: nextRecent });
  };

  const toggleBookmark = (id: string) => {
    const exists = store.bookmarkedIds.includes(id);
    persist({
      ...store,
      bookmarkedIds: exists
        ? store.bookmarkedIds.filter((x) => x !== id)
        : [...store.bookmarkedIds, id],
    });
    showToast(exists ? 'Removed from bookmarks' : 'Exercise bookmarked', 'success');
  };

  const updateNote = (id: string, note: string) => {
    persist({
      ...store,
      notesByExerciseId: { ...store.notesByExerciseId, [id]: note },
    });
  };

  return (
    <div className="space-y-4">
      <ThemeCard className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">
              Exercise Academy ({ACADEMY_EXERCISES.length} Verified Movements)
            </h3>
            <p className="text-[11px] text-[var(--ff-text-muted)]">
              Learn starting positions, breathing cues, common mistakes, and safety guidance.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setOnlyBookmarked((v) => !v)}
            className={`px-3 py-1 rounded-full text-xs font-semibold border inline-flex items-center gap-1.5 ${
              onlyBookmarked
                ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-500/40'
                : 'text-[var(--ff-text-secondary)] border-[var(--ff-border-color)]'
            }`}
          >
            <Bookmark className="w-3.5 h-3.5" />
            Saved ({store.bookmarkedIds.length})
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ff-text-muted)]" />
            <ThemeInput
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search exercise..."
              className="pl-8 text-xs"
            />
          </div>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as AcademyCategory | 'all')}
            className="h-10 rounded-xl px-3 text-xs ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
            aria-label="Filter by category"
          >
            <option value="all">All Categories</option>
            {ACADEMY_CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
          <select
            value={muscle}
            onChange={(e) => setMuscle(e.target.value as MuscleGroup | 'all')}
            className="h-10 rounded-xl px-3 text-xs ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
            aria-label="Filter by muscle group"
          >
            <option value="all">All Muscle Groups</option>
            {MUSCLE_GROUPS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </div>
      </ThemeCard>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* List */}
        <div className="lg:col-span-5 space-y-2 max-h-[520px] overflow-y-auto pr-1">
          {filtered.map((ex) => {
            const isSelected = active?.id === ex.id;
            const saved = store.bookmarkedIds.includes(ex.id);
            return (
              <button
                key={ex.id}
                type="button"
                onClick={() => handleSelect(ex.id)}
                className={`w-full text-left p-3 rounded-xl border transition flex items-center justify-between gap-2 ${
                  isSelected
                    ? 'bg-[var(--ff-accent-soft)] border-[var(--ff-accent-border)]'
                    : 'bg-[var(--ff-surface-card)] border-[var(--ff-border-color)]'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[var(--ff-text-primary)] truncate">{ex.name}</div>
                  <div className="text-[10px] text-[var(--ff-text-muted)]">{ex.equipment}</div>
                </div>
                {saved && <BookmarkCheck className="w-4 h-4 text-amber-700 dark:text-amber-300 shrink-0" />}
              </button>
            );
          })}
          {filtered.length === 0 && (
            <ThemeCard className="p-6 text-center text-xs text-[var(--ff-text-muted)]">
              No exercises match your search/filters.
            </ThemeCard>
          )}
        </div>

        {/* Detail View */}
        <div className="lg:col-span-7">
          {active && (
            <ThemeCard className="p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h4 className="text-base font-extrabold text-[var(--ff-text-primary)]">{active.name}</h4>
                  <div className="flex flex-wrap gap-1.5 mt-1.5">
                    <ThemeBadge tone="accent">{active.category.replace('_', ' ')}</ThemeBadge>
                    <ThemeBadge tone="info">{active.equipment}</ThemeBadge>
                    {active.muscles.map((m) => (
                      <ThemeBadge key={m} tone="neutral">
                        {MUSCLE_GROUPS.find((x) => x.id === m)?.label || m}
                      </ThemeBadge>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <ThemeButton variant="secondary" size="sm" onClick={() => toggleBookmark(active.id)}>
                    {store.bookmarkedIds.includes(active.id) ? (
                      <BookmarkCheck className="w-4 h-4 text-amber-700 dark:text-amber-300" />
                    ) : (
                      <Bookmark className="w-4 h-4" />
                    )}
                    <span>{store.bookmarkedIds.includes(active.id) ? 'Saved' : 'Save'}</span>
                  </ThemeButton>
                  {onAddExerciseToCustom && (
                    <ThemeButton
                      variant="primary"
                      size="sm"
                      onClick={() =>
                        onAddExerciseToCustom({
                          id: `${active.id}_${Date.now()}`,
                          name: active.name,
                          workSec: active.defaultWorkSec,
                          restSec: active.defaultRestSec,
                          cue: active.description,
                          muscles: active.muscles,
                        })
                      }
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add to Routine</span>
                    </ThemeButton>
                  )}
                </div>
              </div>

              <div className="flex flex-col items-center gap-2 p-3 rounded-xl bg-[var(--ff-surface-muted)]/40">
                <ExerciseVisualSvg kind={active.anim} active={demoPlaying} />
                <button
                  type="button"
                  onClick={() => setDemoPlaying((v) => !v)}
                  className="text-[11px] font-semibold inline-flex items-center gap-1 text-[var(--ff-text-secondary)] hover:text-[var(--ff-text-primary)]"
                >
                  {demoPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                  {demoPlaying ? 'Pause Demo' : 'Play Demo'}
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div className="space-y-1">
                  <h5 className="font-bold text-[var(--ff-text-primary)]">Starting Position</h5>
                  <p className="text-[var(--ff-text-secondary)]">{active.startingPosition}</p>
                </div>
                <div className="space-y-1">
                  <h5 className="font-bold text-[var(--ff-text-primary)]">Breathing Guidance</h5>
                  <p className="text-[var(--ff-text-secondary)]">{active.breathingGuidance}</p>
                </div>
              </div>

              <div className="text-xs space-y-1">
                <h5 className="font-bold text-[var(--ff-text-primary)]">Movement Sequence</h5>
                <ol className="list-decimal list-inside space-y-1 text-[var(--ff-text-secondary)]">
                  {active.movementSequence.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>
              </div>

              <div className="text-xs space-y-1">
                <h5 className="font-bold text-amber-700 dark:text-amber-300">Common Form Mistakes</h5>
                <ul className="list-disc list-inside space-y-0.5 text-[var(--ff-text-secondary)]">
                  {active.commonMistakes.map((m, i) => (
                    <li key={i}>{m}</li>
                  ))}
                </ul>
              </div>

              <p className="text-[11px] p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/25 text-amber-200">
                {active.safetyNotes}
              </p>

              <div className="text-xs space-y-1">
                <label className="font-bold text-[var(--ff-text-primary)]">Personal Notes</label>
                <textarea
                  rows={2}
                  value={store.notesByExerciseId[active.id] || ''}
                  onChange={(e) => updateNote(active.id, e.target.value)}
                  placeholder="Add personal cue or modification notes..."
                  className="w-full rounded-xl p-2.5 text-xs ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                />
              </div>
            </ThemeCard>
          )}
        </div>
      </div>
    </div>
  );
};
