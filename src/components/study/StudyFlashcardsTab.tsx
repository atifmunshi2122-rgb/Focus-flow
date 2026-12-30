import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '../../context/AppContext.tsx';
import { api } from '../../lib/api.ts';
import { getTodayDateString } from '../../lib/dateTime.ts';
import { StudyFlashcard, StudySubject } from '../../types/study.ts';
import { ThemeCard, ThemeButton } from '../ui/ThemePrimitives.tsx';
import { BUILT_IN_STUDY_FORMULAS, formatLatexMathText } from '../../lib/mathFormulaRenderer.ts';
import {
  Sparkles,
  Plus,
  Trash2,
  Bookmark,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  Upload,
  Download,
} from 'lucide-react';

interface StudyFlashcardsTabProps {
  flashcards: StudyFlashcard[];
  subjects: StudySubject[];
  onOpenAddFlashcard: () => void;
  onReviewFlashcard: (cardId: string, difficulty: 'easy' | 'medium' | 'hard') => Promise<void>;
  onToggleBookmark: (card: StudyFlashcard) => Promise<void>;
  onDeleteFlashcard: (cardId: string) => Promise<void>;
}

export const StudyFlashcardsTab: React.FC<StudyFlashcardsTabProps> = ({
  flashcards,
  subjects,
  onOpenAddFlashcard,
  onReviewFlashcard,
  onToggleBookmark,
  onDeleteFlashcard,
}) => {
  const { showToast, confirmAction, triggerRefresh } = useApp();
  const [activeIdx, setActiveIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [selectedSubject, setSelectedSubject] = useState('all');
  const [dueOnly, setDueOnly] = useState(false);
  const [starredOnly, setStarredOnly] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [reviewError, setReviewError] = useState<{
    cardId: string;
    difficulty: 'easy' | 'medium' | 'hard';
    message: string;
  } | null>(null);
  const [importingCsv, setImportingCsv] = useState(false);
  const [showFormulaSheet, setShowFormulaSheet] = useState(false);
  const csvInputRef = useRef<HTMLInputElement | null>(null);
  const reviewInFlightRef = useRef(false);

  const nowIso = new Date().toISOString();
  const activeCards = flashcards.filter((c) => {
    if (c.deletedAt) return false;
    if (selectedSubject !== 'all' && c.subjectId !== selectedSubject) return false;
    if (dueOnly && c.nextReviewAt && c.nextReviewAt > nowIso) return false;
    if (starredOnly && !c.isBookmarked) return false;
    return true;
  });

  useEffect(() => {
    if (activeCards.length === 0) {
      if (activeIdx !== 0) setActiveIdx(0);
    } else if (activeIdx >= activeCards.length) {
      setActiveIdx(activeCards.length - 1);
      setFlipped(false);
    }
  }, [activeCards.length, activeIdx]);

  const safeIdx = activeCards.length > 0 ? Math.min(activeIdx, activeCards.length - 1) : 0;
  const currentCard = activeCards[safeIdx] || null;

  const handleNext = () => {
    setFlipped(false);
    setActiveIdx((prev) => (prev + 1) % Math.max(1, activeCards.length));
  };

  const handlePrev = () => {
    setFlipped(false);
    setActiveIdx((prev) => (prev - 1 + activeCards.length) % Math.max(1, activeCards.length));
  };

  const handleDifficultyReview = async (difficulty: 'easy' | 'medium' | 'hard') => {
    if (!currentCard || reviewInFlightRef.current) return;
    reviewInFlightRef.current = true;
    setReviewing(true);
    setReviewError(null);
    const wasDueOnly = dueOnly;
    const countBefore = activeCards.length;
    try {
      await onReviewFlashcard(currentCard.id, difficulty);
      setFlipped(false);
      if (wasDueOnly) {
        // Reviewed due card drops out of dueOnly list, so the next due card shifts into safeIdx
        setActiveIdx((prev) => (countBefore <= 1 ? 0 : Math.min(prev, countBefore - 2)));
      } else {
        handleNext();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save flashcard review';
      setReviewError({ cardId: currentCard.id, difficulty, message: msg });
      showToast?.(msg, 'error');
    } finally {
      reviewInFlightRef.current = false;
      setReviewing(false);
    }
  };

  const parseDelimitedRow = (line: string, delimiter: string): string[] => {
    const cols: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delimiter && !inQuotes) {
        cols.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    cols.push(cur.trim());
    return cols;
  };

  const handleExportCsv = () => {
    if (activeCards.length === 0) {
      showToast('No flashcards to export', 'info');
      return;
    }
    const escapeCell = (v: string) => '"' + String(v || '').replace(/"/g, '""') + '"';
    const header = 'Question,Answer,SubjectCode';
    const lines = activeCards.map((c) =>
      [escapeCell(c.question), escapeCell(c.answer), escapeCell(c.subjectId || 'General')].join(',')
    );
    const blob = new Blob(['\uFEFF' + [header, ...lines].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `focusflow-flashcards-${getTodayDateString()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Exported ${activeCards.length} flashcards to CSV`, 'success');
  };

  const handleImportCsvFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportingCsv(true);
    try {
      const text = await file.text();
      const rawLines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (rawLines.length === 0) {
        showToast('CSV file is empty', 'error');
        return;
      }
      const delimiter = rawLines[0].includes('\t') ? '\t' : ',';
      let startIdx = 0;
      const firstCols = parseDelimitedRow(rawLines[0], delimiter).map((c) => c.toLowerCase());
      if (firstCols[0]?.includes('question') || firstCols[0]?.includes('front')) {
        startIdx = 1;
      }
      let imported = 0;
      const defaultSub = selectedSubject !== 'all' ? selectedSubject : subjects[0]?.code || 'General';
      for (let i = startIdx; i < Math.min(rawLines.length, startIdx + 200); i++) {
        const cols = parseDelimitedRow(rawLines[i], delimiter);
        const question = cols[0]?.trim();
        const answer = cols[1]?.trim();
        const subjectId = cols[2]?.trim() || defaultSub;
        if (!question || !answer) continue;
        await api.saveStudyFlashcard({
          question,
          answer,
          subjectId,
          difficulty: 'medium',
        });
        imported++;
      }
      if (imported > 0) {
        triggerRefresh();
        showToast(`Imported ${imported} flashcard${imported === 1 ? '' : 's'} from CSV!`, 'success');
      } else {
        showToast('No valid Question,Answer rows found in file', 'error');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to import flashcards CSV', 'error');
    } finally {
      setImportingCsv(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 p-5 rounded-2xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)]">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-[var(--ff-text-primary)] flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-indigo-400" />
            Active Recall Flashcard Decks
          </h2>
          <p className="text-xs text-[var(--ff-text-muted)] mt-0.5">
            Test immediate retrieval, rate difficulty, and cement concepts with spaced review
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setDueOnly((v) => !v);
              setActiveIdx(0);
              setFlipped(false);
            }}
            className={`px-3 py-1.5 text-xs font-semibold rounded-xl border transition-colors ${
              dueOnly
                ? 'bg-indigo-500/20 border-indigo-400 text-indigo-300'
                : 'bg-[var(--ff-surface-muted)] border-[var(--ff-border-color)] text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)]'
            }`}
            title="Filter to cards due for spaced-repetition review"
          >
            {dueOnly ? 'Due Only ✓' : 'All Cards'}
          </button>
          <button
            type="button"
            onClick={() => {
              setStarredOnly((v) => !v);
              setActiveIdx(0);
              setFlipped(false);
            }}
            className={`px-3 py-1.5 text-xs font-semibold rounded-xl border transition-colors ${
              starredOnly
                ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                : 'bg-[var(--ff-surface-muted)] border-[var(--ff-border-color)] text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)]'
            }`}
            title="Show only Important / Starred flashcards"
          >
            {starredOnly ? '⭐ Important Only' : '⭐ Important'}
          </button>
          <select
            value={selectedSubject}
            onChange={(e) => {
              setSelectedSubject(e.target.value);
              setActiveIdx(0);
              setFlipped(false);
            }}
            className="px-3 py-1.5 text-xs rounded-xl bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)] focus:outline-none"
          >
            <option value="all">All Subjects</option>
            {subjects.map((s) => (
              <option key={s.code} value={s.code}>
                {s.code} - {s.name}
              </option>
            ))}
          </select>

          <input
            ref={csvInputRef}
            type="file"
            accept=".csv,.tsv,.txt"
            onChange={(e) => void handleImportCsvFile(e)}
            className="hidden"
          />
          <ThemeButton
            variant="secondary"
            size="sm"
            disabled={importingCsv}
            onClick={() => csvInputRef.current?.click()}
            title="Import Question,Answer,SubjectCode CSV or Anki TSV"
          >
            <Upload className="w-3.5 h-3.5 mr-1" />
            {importingCsv ? 'Importing...' : 'Import CSV'}
          </ThemeButton>
          <ThemeButton
            variant="secondary"
            size="sm"
            onClick={handleExportCsv}
            title="Export visible flashcards to CSV"
          >
            <Download className="w-3.5 h-3.5 mr-1" />
            Export
          </ThemeButton>
          <ThemeButton
            variant="secondary"
            size="sm"
            onClick={() => setShowFormulaSheet((v) => !v)}
            title="Toggle built-in Math / COA / DSA Formula Sheet"
          >
            fx Formulas
          </ThemeButton>
          <ThemeButton variant="primary" size="sm" onClick={onOpenAddFlashcard}>
            <Plus className="w-4 h-4 mr-1.5" />
            Add Flashcard
          </ThemeButton>
        </div>
      </div>

      {showFormulaSheet && (
        <ThemeCard className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--ff-accent-text)]">
              Formula Reference Sheet (LaTeX Rendered)
            </h3>
            <button
              type="button"
              onClick={() => setShowFormulaSheet(false)}
              className="text-xs text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)] cursor-pointer"
            >
              Hide
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {BUILT_IN_STUDY_FORMULAS.map((f) => (
              <div
                key={f.title}
                className="p-3 rounded-xl bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] space-y-1"
              >
                <div className="flex items-center justify-between text-[10px]">
                  <span className="font-bold text-[var(--ff-text-secondary)]">{f.title}</span>
                  <span className="px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300 font-semibold">{f.topic}</span>
                </div>
                <p className="text-xs font-mono text-[var(--ff-text-primary)] break-words">
                  {formatLatexMathText(f.latex)}
                </p>
              </div>
            ))}
          </div>
        </ThemeCard>
      )}

      {/* Main Flashcard Studio */}
      {activeCards.length === 0 ? (
        <ThemeCard className="p-12 text-center text-xs text-[var(--ff-text-muted)] space-y-3">
          <Sparkles className="w-10 h-10 mx-auto text-indigo-400/50" />
          <p className="text-sm font-semibold text-[var(--ff-text-primary)]">No flashcards found.</p>
          <p>Create active recall question & answer cards for your formulas, theorems, and definitions.</p>
          <ThemeButton variant="secondary" size="sm" onClick={onOpenAddFlashcard}>
            Create Flashcard
          </ThemeButton>
        </ThemeCard>
      ) : (
        <div className="max-w-2xl mx-auto space-y-4">
          {/* Deck Counter & Controls */}
          <div className="flex items-center justify-between text-xs text-[var(--ff-text-muted)] px-2">
            <span>
              Card <strong className="text-[var(--ff-text-primary)]">{safeIdx + 1}</strong> of {activeCards.length}
            </span>
            <div className="flex items-center gap-2">
              {currentCard && (
                <>
                  <button
                    type="button"
                    onClick={() => onToggleBookmark(currentCard)}
                    className={`p-1.5 transition-colors ${
                      currentCard.isBookmarked ? 'text-amber-400' : 'text-[var(--ff-text-muted)] hover:text-amber-400'
                    }`}
                    title={currentCard.isBookmarked ? 'Bookmarked' : 'Add bookmark'}
                  >
                    <Bookmark className="w-4 h-4" fill={currentCard.isBookmarked ? 'currentColor' : 'none'} />
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      const confirmed = await confirmAction({
                        title: 'Delete Flashcard?',
                        message: 'Remove this flashcard from your active recall deck?',
                        confirmLabel: 'Delete',
                        tone: 'danger',
                      });
                      if (confirmed) void onDeleteFlashcard(currentCard.id);
                    }}
                    className="p-1.5 text-[var(--ff-text-muted)] hover:text-rose-400 transition-colors"
                    title="Delete flashcard"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Interactive Flip Card Container */}
          {currentCard && (
            <div
              role="button"
              tabIndex={0}
              aria-label={flipped ? 'Show question side of flashcard' : 'Flip flashcard to reveal answer'}
              onClick={() => setFlipped(!flipped)}
              onKeyDown={(e) => {
                if (e.key === ' ' || e.key === 'Enter') {
                  e.preventDefault();
                  setFlipped((f) => !f);
                } else if (e.key === 'ArrowRight') {
                  e.preventDefault();
                  handleNext();
                } else if (e.key === 'ArrowLeft') {
                  e.preventDefault();
                  handlePrev();
                } else if (flipped && !reviewing && e.key === '1') {
                  e.preventDefault();
                  void handleDifficultyReview('hard');
                } else if (flipped && !reviewing && e.key === '2') {
                  e.preventDefault();
                  void handleDifficultyReview('medium');
                } else if (flipped && !reviewing && e.key === '3') {
                  e.preventDefault();
                  void handleDifficultyReview('easy');
                }
              }}
              className="cursor-pointer min-h-[280px] p-8 rounded-3xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] shadow-lg hover:shadow-xl transition-all duration-300 flex flex-col justify-between select-none relative group focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ff-accent)]"
            >
              <div>
                <div className="flex items-center justify-between mb-4">
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded font-bold bg-[var(--ff-surface-muted)] text-[var(--ff-accent-text)]">
                    {currentCard.subjectId || 'General'}
                  </span>
                  <span className="text-[10px] uppercase font-bold text-[var(--ff-text-muted)]">
                    {flipped ? 'Answer' : 'Question'} (Click to Flip)
                  </span>
                </div>

                {!flipped ? (
                  <div className="space-y-3 py-6">
                    <h3 className="text-lg sm:text-xl font-bold text-[var(--ff-text-primary)] text-center leading-snug">
                      {formatLatexMathText(currentCard.question)}
                    </h3>
                  </div>
                ) : (
                  <div className="space-y-4 py-4">
                    <div className="p-4 rounded-2xl bg-[var(--ff-surface-muted)] text-sm sm:text-base font-medium text-[var(--ff-text-primary)] text-center leading-relaxed">
                      {formatLatexMathText(currentCard.answer)}
                    </div>
                  </div>
                )}
              </div>

              <div className="text-center pt-4 border-t border-[var(--ff-border-color)] text-[11px] text-[var(--ff-text-muted)] flex items-center justify-center gap-1.5">
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{flipped ? 'Click anywhere to return to question' : 'Click card to reveal answer'}</span>
              </div>
            </div>
          )}

          {reviewError && currentCard && reviewError.cardId === currentCard.id && (
            <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border border-rose-500/35 bg-rose-500/10 text-xs">
              <span className="text-rose-300 font-medium">{reviewError.message}</span>
              <ThemeButton
                variant="secondary"
                size="xs"
                disabled={reviewing}
                onClick={() => void handleDifficultyReview(reviewError.difficulty)}
              >
                Retry ({reviewError.difficulty})
              </ThemeButton>
            </div>
          )}

          {/* Spaced Repetition Recall Buttons (shown when flipped) */}
          {flipped && currentCard && (
            <div className="flex items-center justify-center gap-3 p-4 rounded-2xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] animate-in fade-in slide-in-from-bottom-2">
              <span className="text-xs text-[var(--ff-text-muted)] font-medium mr-2">Rate Recall:</span>
              <button
                type="button"
                disabled={reviewing}
                onClick={() => handleDifficultyReview('hard')}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-rose-500/10 text-rose-400 border border-rose-500/30 hover:bg-rose-500 hover:text-white transition-all"
              >
                🔴 Hard (Repeat Soon)
              </button>
              <button
                type="button"
                disabled={reviewing}
                onClick={() => handleDifficultyReview('medium')}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-amber-500/10 text-amber-400 border border-amber-500/30 hover:bg-amber-500 hover:text-white transition-all"
              >
                🟡 Medium (Good)
              </button>
              <button
                type="button"
                disabled={reviewing}
                onClick={() => handleDifficultyReview('easy')}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 hover:bg-emerald-500 hover:text-white transition-all"
              >
                🟢 Easy (Mastered)
              </button>
            </div>
          )}

          {/* Navigation Prev / Next */}
          <div className="flex items-center justify-between pt-2">
            <ThemeButton variant="ghost" size="sm" onClick={handlePrev}>
              <ChevronLeft className="w-4 h-4 mr-1" />
              Previous Card
            </ThemeButton>
            <ThemeButton variant="ghost" size="sm" onClick={handleNext}>
              Next Card
              <ChevronRight className="w-4 h-4 ml-1" />
            </ThemeButton>
          </div>
        </div>
      )}
    </div>
  );
};
