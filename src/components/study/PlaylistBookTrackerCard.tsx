import React, { useEffect, useState } from 'react';
import { BookOpen, PlaySquare, Plus, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput, ThemeSelect } from '../ui/ThemePrimitives.tsx';

export interface MediaTrackItem {
  id: string;
  kind: 'playlist' | 'book';
  title: string;
  completedUnits: number;
  totalUnits: number;
  /** Mins per video (for playlist) OR mins per page (for book) */
  minsPerUnit: number;
}

export function computeRemainingHours(item: MediaTrackItem, speedMultiplier: number): number {
  const remaining = Math.max(0, item.totalUnits - item.completedUnits);
  const totalMinutes = (remaining * Math.max(1, item.minsPerUnit)) / Math.max(0.5, speedMultiplier);
  return Math.round((totalMinutes / 60) * 10) / 10;
}

export const PlaylistBookTrackerCard: React.FC = () => {
  const { user, firebaseUser, showToast } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';
  const storageKey = `ff_playlist_book_v1_${uid}`;

  const [items, setItems] = useState<MediaTrackItem[]>(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [kind, setKind] = useState<'playlist' | 'book'>('playlist');
  const [title, setTitle] = useState('');
  const [totalUnits, setTotalUnits] = useState('');
  const [minsPerUnit, setMinsPerUnit] = useState('18');

  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(items));
    } catch {
      // ignore
    }
  }, [storageKey, items]);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const total = Number(totalUnits);
    const mpu = Number(minsPerUnit);
    if (!title.trim() || !Number.isFinite(total) || total <= 0) {
      showToast('Enter title and total videos/pages', 'info');
      return;
    }
    setItems((prev) => [
      {
        id: `med_${Date.now()}`,
        kind,
        title: title.trim(),
        completedUnits: 0,
        totalUnits: Math.round(total),
        minsPerUnit: Number.isFinite(mpu) && mpu > 0 ? mpu : kind === 'playlist' ? 18 : 2,
      },
      ...prev,
    ]);
    setTitle('');
    setTotalUnits('');
    showToast('Added to Playlist & Book Tracker', 'success');
  };

  const adjustCompleted = (id: string, delta: number) => {
    setItems((prev) =>
      prev.map((item) =>
        item.id === id
          ? { ...item, completedUnits: Math.max(0, Math.min(item.totalUnits, item.completedUnits + delta)) }
          : item
      )
    );
  };

  return (
    <ThemeCard className="space-y-4">
      <div>
        <h3 className="text-sm font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
          <PlaySquare className="w-4 h-4 text-rose-400" />
          Course / YouTube Playlist &amp; Book Tracker
        </h3>
        <p className="text-xs text-[var(--ff-text-muted)]">
          Track remaining lectures or pages with automatic 1.0x / 1.5x / 2.0x completion ETA
        </p>
      </div>

      <form onSubmit={handleAdd} className="grid grid-cols-1 sm:grid-cols-5 gap-2">
        <ThemeSelect
          value={kind}
          onChange={(e) => {
            const nextKind = e.target.value as 'playlist' | 'book';
            setKind(nextKind);
            setMinsPerUnit(nextKind === 'playlist' ? '18' : '2');
          }}
          className="text-xs"
        >
          <option value="playlist">Course / Playlist</option>
          <option value="book">Book / Textbook</option>
        </ThemeSelect>
        <ThemeInput
          placeholder={kind === 'playlist' ? 'Playlist / Course name' : 'Book title'}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="text-xs sm:col-span-2"
        />
        <ThemeInput
          type="number"
          min="1"
          placeholder={kind === 'playlist' ? 'Total videos' : 'Total pages'}
          value={totalUnits}
          onChange={(e) => setTotalUnits(e.target.value)}
          className="text-xs"
        />
        <div className="flex gap-1.5">
          <ThemeInput
            type="number"
            min="1"
            placeholder={kind === 'playlist' ? 'Min/vid' : 'Min/pg'}
            value={minsPerUnit}
            onChange={(e) => setMinsPerUnit(e.target.value)}
            className="text-xs w-20"
            title={kind === 'playlist' ? 'Average minutes per video' : 'Average minutes per page'}
          />
          <ThemeButton type="submit" variant="primary" size="sm" className="flex-1 justify-center">
            <Plus className="w-3.5 h-3.5" /> Add
          </ThemeButton>
        </div>
      </form>

      {items.length === 0 ? (
        <p className="text-xs text-[var(--ff-text-muted)] text-center py-3">
          Add a YouTube course, Udemy playlist, or textbook to track ETA at 1.5x / 2x speed.
        </p>
      ) : (
        <div className="space-y-2.5">
          {items.map((item) => {
            const pct = Math.round((item.completedUnits / Math.max(1, item.totalUnits)) * 100);
            const h1 = computeRemainingHours(item, 1);
            const h15 = computeRemainingHours(item, 1.5);
            const h2 = computeRemainingHours(item, 2);

            return (
              <div
                key={item.id}
                className="p-3 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    {item.kind === 'playlist' ? (
                      <PlaySquare className="w-4 h-4 text-rose-400 shrink-0" />
                    ) : (
                      <BookOpen className="w-4 h-4 text-sky-400 shrink-0" />
                    )}
                    <span className="text-xs font-bold text-[var(--ff-text-primary)] truncate">
                      {item.title}
                    </span>
                    <ThemeBadge tone="neutral">
                      {item.completedUnits}/{item.totalUnits} ({pct}%)
                    </ThemeBadge>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <ThemeButton variant="secondary" size="xs" onClick={() => adjustCompleted(item.id, -1)}>
                      -1
                    </ThemeButton>
                    <ThemeButton variant="secondary" size="xs" onClick={() => adjustCompleted(item.id, 1)}>
                      +1
                    </ThemeButton>
                    {item.kind === 'book' && (
                      <ThemeButton variant="secondary" size="xs" onClick={() => adjustCompleted(item.id, 10)}>
                        +10p
                      </ThemeButton>
                    )}
                    <button
                      type="button"
                      onClick={() => setItems((prev) => prev.filter((x) => x.id !== item.id))}
                      className="p-1 text-[var(--ff-text-muted)] hover:text-[var(--ff-danger)]"
                      aria-label={`Remove ${item.title}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="h-1.5 w-full rounded-full bg-[var(--ff-surface-elevated)] overflow-hidden">
                  <div className="h-full bg-emerald-400 transition-all" style={{ width: `${pct}%` }} />
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-[var(--ff-text-muted)]">
                  <span>1.0x: <strong className="text-[var(--ff-text-primary)]">{h1}h</strong></span>
                  {item.kind === 'playlist' && (
                    <>
                      <span>· 1.5x: <strong className="text-amber-400">{h15}h</strong></span>
                      <span>· 2.0x: <strong className="text-emerald-400">{h2}h</strong></span>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </ThemeCard>
  );
};

