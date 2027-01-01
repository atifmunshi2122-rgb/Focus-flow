import React, { useEffect, useRef, useState } from 'react';
import {
  CheckSquare,
  NotebookPen,
  Plus,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { api } from '../../lib/api.ts';
import { getTodayDateString, DEFAULT_TIMEZONE } from '../../lib/dateTime.ts';
import { resolveCategoryByKeywordRules } from '../../lib/csvExpenseImporter.ts';
import { triggerMicroConfetti } from '../../lib/microConfetti.ts';
import { parseQuickCommand } from '../../lib/quickCommandParser.ts';

interface ScratchNote {
  id: string;
  text: string;
  createdAt: string;
}

interface QuickCaptureDrawerProps {
  isOpen: boolean;
  onClose: () => void;
}

export const QuickCaptureDrawer: React.FC<QuickCaptureDrawerProps> = ({ isOpen, onClose }) => {
  const { user, firebaseUser, settings, triggerRefresh, showToast } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';
  const storageKey = `ff_quick_scratchpad_v1_${uid}`;

  const [notes, setNotes] = useState<ScratchNote[]>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      return raw ? (JSON.parse(raw) as ScratchNote[]) : [];
    } catch {
      return [];
    }
  });
  const [draft, setDraft] = useState('');
  const [expenseAmt, setExpenseAmt] = useState('');
  const [saving, setSaving] = useState(false);
  const drawerRef = useRef<HTMLElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      requestAnimationFrame(() => {
        const firstFocusable = drawerRef.current?.querySelector<HTMLElement>(
          'input:not([disabled]), textarea:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        firstFocusable?.focus();
      });
    } else if (previousFocusRef.current) {
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev.isConnected) {
        requestAnimationFrame(() => prev.focus());
      }
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'Tab') {
        const container = drawerRef.current;
        if (!container) return;
        const focusable = Array.from(
          container.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        ).filter((el) => el.offsetParent !== null || el === document.activeElement);
        if (focusable.length === 0) {
          e.preventDefault();
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (e.shiftKey) {
          if (!active || active === first || !container.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else if (!active || active === last || !container.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const parsedCommand = React.useMemo(
    () => parseQuickCommand(draft, settings?.timezone || DEFAULT_TIMEZONE),
    [draft, settings?.timezone]
  );

  const handleExecuteParsedCommand = async () => {
    if (!parsedCommand || saving) return;
    setSaving(true);
    try {
      if (parsedCommand.kind === 'expense') {
        const cats = await api.getCategories().catch(() => []);
        const lookup = parsedCommand.categoryHint
          ? `${parsedCommand.categoryHint} ${parsedCommand.description}`
          : parsedCommand.description;
        const resolved = resolveCategoryByKeywordRules(lookup, cats);
        await api.createExpense({
          type: 'variable',
          categoryId: resolved.id,
          amountPaise: parsedCommand.amountPaise,
          date: parsedCommand.date,
          description: parsedCommand.description,
          paymentMethod: parsedCommand.paymentMethod,
          notes: parsedCommand.source === 'upi_sms' ? 'Parsed from UPI SMS' : 'Logged via Quick Shorthand',
        });
        showToast(`Logged ₹${parsedCommand.amountRupees} (${parsedCommand.description})`, 'success');
      } else if (parsedCommand.kind === 'income') {
        await api.createIncome({
          source: parsedCommand.sourceName,
          amountPaise: parsedCommand.amountPaise,
          date: parsedCommand.date,
          notes: parsedCommand.source === 'upi_sms' ? 'Parsed from UPI SMS' : 'Logged via Quick Shorthand',
        });
        showToast(`Logged +₹${parsedCommand.amountRupees} (${parsedCommand.sourceName})`, 'success');
      } else {
        await api.createTask({
          title: parsedCommand.title,
          description: 'Created via Quick Capture shorthand (t:)',
          priority: parsedCommand.priority,
          estimatedPomodoros: 1,
          dueDate: parsedCommand.dueDate,
        });
        triggerMicroConfetti({ particleCount: 22 });
        showToast(`Created Task: "${parsedCommand.title}"`, 'success');
      }
      setDraft('');
      triggerRefresh();
    } catch {
      showToast('Could not save smart entry right now', 'error');
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      setNotes(raw ? (JSON.parse(raw) as ScratchNote[]) : []);
    } catch {
      setNotes([]);
    }
  }, [storageKey]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const persistNotes = (next: ScratchNote[]) => {
    setNotes(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // ignore quota error
    }
  };

  const handleSaveScratch = () => {
    const clean = draft.trim();
    if (!clean) return;
    const item: ScratchNote = {
      id: `sc_${Date.now()}`,
      text: clean,
      createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
    persistNotes([item, ...notes].slice(0, 30));
    setDraft('');
    showToast('Saved to Quick Scratchpad', 'success');
  };

  const handleConvertToTask = async (text: string, removeNoteId?: string) => {
    const clean = text.trim();
    if (!clean || saving) return;
    setSaving(true);
    try {
      await api.createTask({
        title: clean.slice(0, 140),
        description: clean.length > 140 ? clean : 'Captured from Quick Scratchpad (Alt+N)',
        priority: 'medium',
        estimatedPomodoros: 1,
        dueDate: getTodayDateString(settings?.timezone || DEFAULT_TIMEZONE),
      });
      if (removeNoteId) {
        persistNotes(notes.filter((n) => n.id !== removeNoteId));
      } else {
        setDraft('');
      }
      triggerMicroConfetti({ particleCount: 22 });
      triggerRefresh();
      showToast(`Created Task: "${clean.slice(0, 42)}"`, 'success');
    } catch {
      showToast('Could not create task right now', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickExpense = async () => {
    const clean = draft.trim();
    const rupees = Number(expenseAmt);
    if (!clean || !Number.isFinite(rupees) || rupees <= 0 || saving) {
      showToast('Enter both a note and a valid amount to log an expense', 'info');
      return;
    }
    setSaving(true);
    try {
      const cats = await api.getCategories().catch(() => []);
      const resolved = resolveCategoryByKeywordRules(clean, cats);
      await api.createExpense({
        type: 'variable',
        categoryId: resolved.id,
        amountPaise: Math.round(rupees * 100),
        date: getTodayDateString(settings?.timezone || DEFAULT_TIMEZONE),
        description: clean.slice(0, 100),
        paymentMethod: 'upi_bank',
        notes: 'Logged from Quick Scratchpad (Alt+N)',
      });
      setDraft('');
      setExpenseAmt('');
      triggerRefresh();
      showToast(`Logged ₹${rupees} (${clean.slice(0, 30)})`, 'success');
    } catch {
      showToast('Could not log expense right now', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/55 backdrop-blur-xs">
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <aside
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-label="Quick Capture Scratchpad"
        className="relative z-10 w-full max-w-md h-full bg-[var(--ff-surface-elevated)] border-l border-[var(--ff-border-color)] shadow-2xl flex flex-col"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--ff-border-color)]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[var(--ff-accent-soft)] border border-[var(--ff-accent-border)] flex items-center justify-center text-[var(--ff-accent-text)]">
              <NotebookPen className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-extrabold text-[var(--ff-text-primary)]">Quick Capture</h2>
              <p className="text-[11px] text-[var(--ff-text-muted)]">
                Shortcut <kbd className="px-1 py-0.2 rounded border border-[var(--ff-border-color)] font-mono">⌥N</kbd> / <kbd className="px-1 py-0.2 rounded border border-[var(--ff-border-color)] font-mono">Alt+N</kbd> · Scratchpad, Task or Expense
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer p-2 rounded-xl text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)] hover:bg-[var(--ff-surface-hover)]"
            aria-label="Close Quick Capture"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Input Composer */}
        <div className="p-4 border-b border-[var(--ff-border-color)] space-y-3">
          <textarea
            rows={3}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Try: -180 food biryani, +5000 allowance, t: DBMS lab tomorrow 10am !high, or paste a UPI/Bank SMS..."
            className="w-full rounded-xl bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] p-3 text-xs text-[var(--ff-text-primary)] placeholder:text-[var(--ff-text-muted)] focus:outline-none focus:border-[var(--ff-accent)] resize-none"
            autoFocus
          />

          {parsedCommand && (
            <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-2.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-bold text-emerald-300 truncate">
                  {parsedCommand.kind === 'expense'
                    ? `Expense: ₹${parsedCommand.amountRupees} · ${parsedCommand.description}`
                    : parsedCommand.kind === 'income'
                      ? `Income: +₹${parsedCommand.amountRupees} · ${parsedCommand.sourceName}`
                      : `Task: ${parsedCommand.title}`}
                </p>
                <p className="text-[10px] text-emerald-200/80">
                  {parsedCommand.kind === 'task'
                    ? `Due ${parsedCommand.dueDate} · Priority ${parsedCommand.priority.toUpperCase()}`
                    : `${parsedCommand.date} · ${parsedCommand.source === 'upi_sms' ? 'UPI SMS Detected' : 'Shorthand Detected'}`}
                </p>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleExecuteParsedCommand()}
                className="cursor-pointer shrink-0 px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-extrabold"
              >
                Add Now
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!draft.trim() || saving}
              onClick={handleSaveScratch}
              className="cursor-pointer flex-1 py-2 px-3 rounded-xl bg-[var(--ff-accent)] hover:opacity-90 disabled:opacity-40 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" /> Save Note
            </button>
            <button
              type="button"
              disabled={!draft.trim() || saving}
              onClick={() => void handleConvertToTask(draft)}
              className="cursor-pointer py-2 px-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-40 border border-emerald-500/35 text-emerald-400 text-xs font-bold inline-flex items-center gap-1"
            >
              <CheckSquare className="w-3.5 h-3.5" /> As Task
            </button>
          </div>

          <div className="flex items-center gap-2 pt-1">
            <input
              type="number"
              min={1}
              value={expenseAmt}
              onChange={(e) => setExpenseAmt(e.target.value)}
              placeholder="₹ Amount (optional)"
              className="flex-1 px-3 py-1.5 rounded-xl bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-xs font-mono text-[var(--ff-text-primary)]"
            />
            <button
              type="button"
              disabled={!draft.trim() || !expenseAmt || saving}
              onClick={() => void handleQuickExpense()}
              className="cursor-pointer px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 disabled:opacity-40 border border-amber-500/35 text-amber-400 text-xs font-bold inline-flex items-center gap-1"
            >
              <Wallet className="w-3.5 h-3.5" /> Log Expense
            </button>
          </div>
        </div>

        {/* Saved Scratchpad List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5 scrollbar-thin">
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[var(--ff-text-muted)]">
            <span>Scratchpad Notes ({notes.length})</span>
            {notes.length > 0 && (
              <button
                type="button"
                onClick={() => persistNotes([])}
                className="cursor-pointer text-rose-400 hover:underline normal-case font-semibold"
              >
                Clear All
              </button>
            )}
          </div>

          {notes.length === 0 ? (
            <p className="text-xs text-[var(--ff-text-muted)] text-center py-8">
              Your scratchpad is clear. Capture quick thoughts anytime with <kbd className="px-1 rounded border border-[var(--ff-border-color)] font-mono">Alt+N</kbd>.
            </p>
          ) : (
            notes.map((n) => (
              <div
                key={n.id}
                className="p-3 rounded-xl bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] space-y-2 text-xs"
              >
                <p className="text-[var(--ff-text-primary)] whitespace-pre-wrap break-words leading-relaxed">
                  {n.text}
                </p>
                <div className="flex items-center justify-between text-[10px] text-[var(--ff-text-muted)]">
                  <span>{n.createdAt}</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleConvertToTask(n.text, n.id)}
                      className="cursor-pointer text-emerald-400 hover:underline font-bold"
                    >
                      → Move to Tasks
                    </button>
                    <button
                      type="button"
                      onClick={() => persistNotes(notes.filter((item) => item.id !== n.id))}
                      className="cursor-pointer text-rose-400 hover:text-rose-300"
                      aria-label="Delete scratch note"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </aside>
    </div>
  );
};

export default QuickCaptureDrawer;
