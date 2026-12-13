import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, BatteryCharging, CheckCircle2, Moon, Sparkles } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { api } from '../../lib/api.ts';
import { formatCurrency } from '../../lib/currency.ts';
import { DEFAULT_TIMEZONE, formatDateInTimezone, getTodayDateString } from '../../lib/dateTime.ts';
import { useUidScopedState } from '../../lib/useUidScopedState.ts';
import type { ExpenseTransaction, FocusSession, Task } from '../../types/index.ts';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput } from '../ui/ThemePrimitives.tsx';

export interface NightlyJournalEntry {
  date: string;
  win: string;
  blocker: string;
  tomorrowTopGoal: string;
  energy: 1 | 2 | 3 | 4 | 5;
  shutdownCompleted: boolean;
}

export function computeEnergyFocusCorrelation(
  entries: NightlyJournalEntry[],
  sessions: FocusSession[],
  timeZone: string
): Array<{ energy: 1 | 2 | 3 | 4 | 5; avgFocusMinutes: number; days: number }> {
  const focusByDate = new Map<string, number>();
  for (const s of sessions) {
    if (s.mode !== 'work') continue;
    const d = s.startedAt ? formatDateInTimezone(new Date(s.startedAt), timeZone) : null;
    if (!d) continue;
    const mins =
      s.actualDurationSeconds && s.actualDurationSeconds > 0
        ? Math.round(s.actualDurationSeconds / 60)
        : s.durationMinutes || 0;
    focusByDate.set(d, (focusByDate.get(d) || 0) + mins);
  }

  return ([1, 2, 3, 4, 5] as const).map((lvl) => {
    const matching = entries.filter((e) => e.energy === lvl);
    const totalFocus = matching.reduce((sum, e) => sum + (focusByDate.get(e.date) || 0), 0);
    return {
      energy: lvl,
      days: matching.length,
      avgFocusMinutes: matching.length > 0 ? Math.round(totalFocus / matching.length) : 0,
    };
  });
}

function addOneDay(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

export const NightShutdownAndJournalCard: React.FC = () => {
  const { user, firebaseUser, settings, currency, refreshKey, triggerRefresh, showToast } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';
  const tz = settings?.timezone || DEFAULT_TIMEZONE;
  const todayStr = getTodayDateString(tz);
  const tomorrowStr = addOneDay(todayStr);

  const [entries, setEntries] = useUidScopedState<NightlyJournalEntry[]>(
    'ff_nightly_journal_v1_',
    uid,
    () => []
  );
  const [tasks, setTasks] = useState<Task[]>([]);
  const [expenses, setExpenses] = useState<ExpenseTransaction[]>([]);
  const [sessions, setSessions] = useState<FocusSession[]>([]);
  const [rollingOver, setRollingOver] = useState(false);

  const todayEntry = entries.find((e) => e.date === todayStr);
  const [win, setWin] = useState(todayEntry?.win || '');
  const [blocker, setBlocker] = useState(todayEntry?.blocker || '');
  const [tomorrowTopGoal, setTomorrowTopGoal] = useState(todayEntry?.tomorrowTopGoal || '');
  const [energy, setEnergy] = useState<1 | 2 | 3 | 4 | 5>(todayEntry?.energy || 4);
  const [checkedExpenses, setCheckedExpenses] = useState(false);
  const [sleepAck, setSleepAck] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      api.getTasks().catch(() => [] as Task[]),
      api.getExpenses().catch(() => [] as ExpenseTransaction[]),
      api.getFocusSessions().catch(() => [] as FocusSession[]),
    ]).then(([t, e, s]) => {
      if (cancelled) return;
      setTasks((t || []).filter((x) => !x.deletedAt));
      setExpenses((e || []).filter((x) => !x.deletedAt));
      setSessions(s || []);
    });
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  useEffect(() => {
    setWin(todayEntry?.win || '');
    setBlocker(todayEntry?.blocker || '');
    setTomorrowTopGoal(todayEntry?.tomorrowTopGoal || '');
    setEnergy(todayEntry?.energy || 4);
  }, [uid, todayStr, todayEntry?.win, todayEntry?.blocker, todayEntry?.tomorrowTopGoal, todayEntry?.energy]);

  const incompleteTodayTasks = useMemo(
    () => tasks.filter((t) => t.status !== 'completed' && t.dueDate === todayStr),
    [tasks, todayStr]
  );

  const todayExpensePaise = useMemo(
    () =>
      expenses
        .filter((e) => e.date === todayStr)
        .reduce((sum, e) => sum + Math.max(0, e.amountPaise || 0), 0),
    [expenses, todayStr]
  );

  const correlation = useMemo(
    () => computeEnergyFocusCorrelation(entries, sessions, tz),
    [entries, sessions, tz]
  );
  const maxCorrFocus = Math.max(1, ...correlation.map((c) => c.avgFocusMinutes));

  const handleRolloverTasks = async () => {
    if (incompleteTodayTasks.length === 0 || rollingOver) return;
    setRollingOver(true);
    try {
      await Promise.all(
        incompleteTodayTasks.map((t) => api.updateTask(t.id, { dueDate: tomorrowStr }))
      );
      triggerRefresh();
      showToast(`Rolled over ${incompleteTodayTasks.length} task(s) to tomorrow (${tomorrowStr})`, 'success');
    } catch {
      showToast('Failed to roll over tasks', 'error');
    } finally {
      setRollingOver(false);
    }
  };

  const handleSaveJournal = (e: React.FormEvent) => {
    e.preventDefault();
    const nextEntry: NightlyJournalEntry = {
      date: todayStr,
      win: win.trim(),
      blocker: blocker.trim(),
      tomorrowTopGoal: tomorrowTopGoal.trim(),
      energy,
      shutdownCompleted: Boolean(tomorrowTopGoal.trim()),
    };
    setEntries((prev) => {
      const filtered = prev.filter((item) => item.date !== todayStr);
      return [nextEntry, ...filtered].slice(0, 120);
    });
    showToast('Nightly 3-line journal & shutdown saved!', 'success');
  };

  return (
    <ThemeCard className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
            <Moon className="w-4 h-4 text-indigo-400" />
            60-Second Night Shutdown &amp; 3-Line Journal
          </h3>
          <p className="text-xs text-[var(--ff-text-muted)]">
            Close the day cleanly, roll over unfinished tasks, and correlate Energy (1–5) with Focus output
          </p>
        </div>
        <ThemeBadge tone={todayEntry?.shutdownCompleted ? 'success' : 'neutral'}>
          {todayEntry?.shutdownCompleted ? 'Shutdown Complete' : 'Evening Check-In'}
        </ThemeBadge>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Left: 60s Night Shutdown Ritual + Energy Correlation */}
        <div className="space-y-3">
          <div className="p-3 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] space-y-2 text-xs">
            <div className="font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-400" /> Night Shutdown Checklist
            </div>

            <div className="flex items-center justify-between gap-2 py-1 border-b border-[var(--ff-border-color)]/60">
              <span className="text-[var(--ff-text-secondary)]">
                1. Incomplete today tasks: <strong>{incompleteTodayTasks.length}</strong>
              </span>
              <ThemeButton
                variant="secondary"
                size="xs"
                disabled={incompleteTodayTasks.length === 0 || rollingOver}
                onClick={() => void handleRolloverTasks()}
              >
                <ArrowRight className="w-3 h-3" /> Rollover to Tomorrow
              </ThemeButton>
            </div>

            <label className="flex items-center justify-between gap-2 py-1 border-b border-[var(--ff-border-color)]/60 cursor-pointer">
              <span className="text-[var(--ff-text-secondary)]">
                2. Today&apos;s spend checked:{' '}
                <strong className="font-mono ff-sensitive">{formatCurrency(todayExpensePaise, currency)}</strong>
              </span>
              <input
                type="checkbox"
                checked={checkedExpenses}
                onChange={(e) => setCheckedExpenses(e.target.checked)}
                className="rounded accent-[var(--ff-accent)]"
              />
            </label>

            <label className="flex items-center justify-between gap-2 py-1 cursor-pointer">
              <span className="text-[var(--ff-text-secondary)]">
                3. Wind down for 7–8h sleep cycle (screens off)
              </span>
              <input
                type="checkbox"
                checked={sleepAck}
                onChange={(e) => setSleepAck(e.target.checked)}
                className="rounded accent-[var(--ff-accent)]"
              />
            </label>
          </div>

          {/* Energy vs Focus Correlation */}
          <div className="p-3 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] space-y-2">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--ff-text-muted)] flex items-center gap-1.5">
              <BatteryCharging className="w-3.5 h-3.5 text-emerald-400" /> Energy vs Avg Focus Correlation
            </div>
            <div className="grid grid-cols-5 gap-2 items-end h-16 pt-2">
              {correlation.map((c) => {
                const heightPct = c.avgFocusMinutes > 0 ? Math.max(18, Math.round((c.avgFocusMinutes / maxCorrFocus) * 100)) : 8;
                return (
                  <div key={c.energy} className="flex flex-col items-center gap-1 h-full justify-end">
                    <div
                      className="w-full rounded-t bg-indigo-400/75 transition-all"
                      style={{ height: `${heightPct}%` }}
                      title={`Energy ${c.energy}/5: ${c.avgFocusMinutes}m avg focus (${c.days}d)`}
                    />
                    <span className="text-[10px] font-mono text-[var(--ff-text-muted)]">E{c.energy}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: 30s 3-Line Journal */}
        <form onSubmit={handleSaveJournal} className="space-y-2.5 ff-sensitive">
          <div>
            <label htmlFor="night-journal-win" className="sr-only">
              Today&apos;s Win
            </label>
            <ThemeInput
              id="night-journal-win"
              aria-label="Today's Win"
              placeholder="1. Today's Win (e.g., Finished 3 Graph problems)"
              value={win}
              onChange={(e) => setWin(e.target.value)}
              className="text-xs"
            />
          </div>
          <div>
            <label htmlFor="night-journal-blocker" className="sr-only">
              Main Blocker
            </label>
            <ThemeInput
              id="night-journal-blocker"
              aria-label="Main Blocker"
              placeholder="2. Main Blocker (e.g., Phone distractions after lunch)"
              value={blocker}
              onChange={(e) => setBlocker(e.target.value)}
              className="text-xs"
            />
          </div>
          <div>
            <label htmlFor="night-journal-priority" className="sr-only">
              Tomorrow&apos;s #1 Locked Priority
            </label>
            <ThemeInput
              id="night-journal-priority"
              aria-label="Tomorrow's #1 Locked Priority"
              placeholder="3. Tomorrow's #1 Locked Priority"
              value={tomorrowTopGoal}
              onChange={(e) => setTomorrowTopGoal(e.target.value)}
              className="text-xs"
            />
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-1.5 text-xs">
              <span className="text-[var(--ff-text-muted)]">Energy:</span>
              {([1, 2, 3, 4, 5] as const).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setEnergy(lvl)}
                  className={`w-6 h-6 rounded-lg font-mono text-xs font-bold border transition cursor-pointer ${
                    energy === lvl
                      ? 'bg-[var(--ff-accent)] text-white border-[var(--ff-accent)]'
                      : 'bg-[var(--ff-surface-subtle)] border-[var(--ff-border-color)] text-[var(--ff-text-secondary)]'
                  }`}
                >
                  {lvl}
                </button>
              ))}
            </div>

            <ThemeButton type="submit" variant="primary" size="xs">
              <CheckCircle2 className="w-3.5 h-3.5" /> Save Shutdown
            </ThemeButton>
          </div>
        </form>
      </div>
    </ThemeCard>
  );
};

