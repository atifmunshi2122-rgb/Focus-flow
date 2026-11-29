import React, { useEffect, useMemo, useState } from 'react';
import { Eye, EyeOff, RotateCcw, Sparkles } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { ThemeBadge, ThemeButton, ThemeCard } from '../ui/ThemePrimitives.tsx';

export interface ClozeSegment {
  type: 'text' | 'blank';
  content: string;
  index?: number;
}

export function parseClozeText(raw: string): ClozeSegment[] {
  const regex = /(\{\{[^}]+\}\}|\*\*[^*]+\*\*)/g;
  const segments: ClozeSegment[] = [];
  let lastIndex = 0;
  let blankIdx = 0;

  for (const match of raw.matchAll(regex)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      segments.push({ type: 'text', content: raw.slice(lastIndex, idx) });
    }
    const token = match[0];
    const clean = token.startsWith('{{') ? token.slice(2, -2) : token.slice(2, -2);
    segments.push({ type: 'blank', content: clean, index: blankIdx++ });
    lastIndex = idx + token.length;
  }

  if (lastIndex < raw.length) {
    segments.push({ type: 'text', content: raw.slice(lastIndex) });
  }
  return segments;
}

const DEFAULT_CLOZE_NOTE = `In COA, {{AMAT = Hit Time + (Miss Rate × Miss Penalty)}} measures average memory access latency.
In DBMS, {{BCNF}} removes every transitive and partial dependency where the determinant is not a {{superkey}}.
In OS, {{Belady's Anomaly}} can occur in {{FIFO}} page replacement when adding more frames increases page faults.`;

export const ClozeRecallCard: React.FC = () => {
  const { user, firebaseUser } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';
  const storageKey = `ff_cloze_note_v1_${uid}`;

  const [noteText, setNoteText] = useState<string>(() => {
    try {
      return window.localStorage.getItem(storageKey) || DEFAULT_CLOZE_NOTE;
    } catch {
      return DEFAULT_CLOZE_NOTE;
    }
  });
  const [practiceMode, setPracticeMode] = useState(true);
  const [revealedIndices, setRevealedIndices] = useState<number[]>([]);

  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, noteText);
    } catch {
      // ignore
    }
  }, [storageKey, noteText]);

  const segments = useMemo(() => parseClozeText(noteText), [noteText]);
  const totalBlanks = useMemo(
    () => segments.filter((s) => s.type === 'blank').length,
    [segments]
  );

  // Spacebar reveals next hidden term when in practice mode and not typing in textarea
  useEffect(() => {
    if (!practiceMode) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (document.activeElement?.tagName || '').toLowerCase();
      if (tag === 'textarea' || tag === 'input') return;
      if (e.code === 'Space') {
        e.preventDefault();
        setRevealedIndices((prev) => {
          for (let i = 0; i < totalBlanks; i++) {
            if (!prev.includes(i)) return [...prev, i];
          }
          return prev;
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [practiceMode, totalBlanks]);

  const toggleBlank = (idx: number) => {
    setRevealedIndices((prev) =>
      prev.includes(idx) ? prev.filter((x) => x !== idx) : [...prev, idx]
    );
  };

  return (
    <ThemeCard className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-amber-400" />
            Notes &ldquo;Blur-to-Recall&rdquo; (Cloze) Mode
          </h3>
          <p className="text-xs text-[var(--ff-text-muted)]">
            Wrap key terms in <code className="px-1 rounded bg-[var(--ff-surface-subtle)]">{'{{term}}'}</code> or{' '}
            <code className="px-1 rounded bg-[var(--ff-surface-subtle)]">{'**term**'}</code> — tap or press{' '}
            <kbd className="px-1 rounded border border-[var(--ff-border-color)]">Space</kbd> to reveal
          </p>
        </div>
        <div className="flex items-center gap-2">
          <ThemeBadge tone="accent">
            Revealed: {revealedIndices.length}/{totalBlanks}
          </ThemeBadge>
          <ThemeButton
            variant="secondary"
            size="xs"
            onClick={() => setRevealedIndices([])}
          >
            <RotateCcw className="w-3 h-3" /> Blur All
          </ThemeButton>
          <ThemeButton
            variant={practiceMode ? 'primary' : 'secondary'}
            size="xs"
            onClick={() => setPracticeMode((prev) => !prev)}
          >
            {practiceMode ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
            {practiceMode ? 'Edit Note' : 'Practice Recall'}
          </ThemeButton>
        </div>
      </div>

      {practiceMode ? (
        <div className="p-4 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] text-sm leading-relaxed whitespace-pre-wrap text-[var(--ff-text-primary)]">
          {segments.map((seg, i) => {
            if (seg.type === 'text') return <span key={i}>{seg.content}</span>;
            const idx = seg.index ?? 0;
            const revealed = revealedIndices.includes(idx);
            return (
              <button
                key={i}
                type="button"
                onClick={() => toggleBlank(idx)}
                className={`inline-flex items-center mx-0.5 px-2 py-0.5 rounded-lg border font-semibold text-xs transition cursor-pointer ${
                  revealed
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : 'bg-indigo-500/20 border-indigo-400/40 text-transparent select-none blur-[4px] hover:blur-[2px]'
                }`}
                title={revealed ? 'Click to hide again' : 'Click or press Space to reveal'}
              >
                {seg.content}
              </button>
            );
          })}
        </div>
      ) : (
        <textarea
          rows={5}
          value={noteText}
          onChange={(e) => {
            setNoteText(e.target.value);
            setRevealedIndices([]);
          }}
          placeholder="Write study notes with {{key terms}} or **formulas**..."
          className="w-full p-3 rounded-xl bg-[var(--ff-surface-elevated)] border border-[var(--ff-border-color)] text-xs font-mono text-[var(--ff-text-primary)] focus:outline-none focus:border-[var(--ff-accent)]"
        />
      )}
    </ThemeCard>
  );
};

