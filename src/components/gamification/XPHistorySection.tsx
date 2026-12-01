import React, { useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Flame,
  History,
  Search,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { XPSource, XPTransaction } from '../../features/gamification/types.ts';
import { DEFAULT_TIMEZONE, formatDateInTimezone } from '../../lib/dateTime.ts';
import { VirusBadge, VirusModal } from './VirusPrimitives.tsx';
import { VIRUS_UI } from './virusTheme.ts';

interface XPHistorySectionProps {
  transactions: XPTransaction[];
  timezone?: string;
}

const SOURCE_META: Record<
  XPSource,
  { label: string; badgeClass: string; icon: React.ComponentType<{ className?: string }> }
> = {
  focus_session: {
    label: 'Focus',
    badgeClass: 'bg-[#9878FF]/15 text-[#B8A0FF] border-[#9878FF]/30',
    icon: Clock,
  },
  task_completion: {
    label: 'Tasks',
    badgeClass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
    icon: CheckCircle2,
  },
  topic_completion: {
    label: 'Academics',
    badgeClass: 'bg-[#9878FF]/15 text-[#B8A0FF] border-[#9878FF]/25',
    icon: BookOpen,
  },
  daily_goal: {
    label: 'Missions & Goals',
    badgeClass: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25',
    icon: Sparkles,
  },
  streak: {
    label: 'Streaks',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-400/30',
    icon: Flame,
  },
  achievement: {
    label: 'Achievements',
    badgeClass: 'bg-[#9878FF]/20 text-[#F4F5FA] border-[#B8A0FF]/35',
    icon: Award,
  },
};

const PAGE_SIZE = 20;

export const XPHistorySection: React.FC<XPHistorySectionProps> = ({
  transactions,
  timezone = DEFAULT_TIMEZONE,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | XPSource>('all');
  const [flowFilter, setFlowFilter] = useState<'all' | 'earned' | 'spent'>('all');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [selectedTx, setSelectedTx] = useState<XPTransaction | null>(null);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (sourceFilter !== 'all' && tx.source !== sourceFilter) return false;
      if (flowFilter === 'earned' && tx.amount < 0) return false;
      if (flowFilter === 'spent' && tx.amount >= 0) return false;
      if (q && !tx.description.toLowerCase().includes(q) && !tx.source.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [transactions, searchQuery, sourceFilter, flowFilter]);

  const visibleItems = useMemo(() => filtered.slice(0, visibleCount), [filtered, visibleCount]);

  const groupedDays = useMemo(() => {
    const groups: Array<{
      dateKey: string;
      label: string;
      totalXP: number;
      items: XPTransaction[];
    }> = [];
    const indexByKey = new Map<string, number>();

    for (const tx of visibleItems) {
      const dateKey = formatDateInTimezone(tx.createdAt, timezone);
      let idx = indexByKey.get(dateKey);
      if (idx === undefined) {
        idx = groups.length;
        indexByKey.set(dateKey, idx);
        const parsed = new Date(`${dateKey}T12:00:00Z`);
        const label = Number.isNaN(parsed.getTime())
          ? dateKey
          : parsed.toLocaleDateString(undefined, {
              weekday: 'short',
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            });
        groups.push({ dateKey, label, totalXP: 0, items: [] });
      }
      groups[idx].items.push(tx);
      groups[idx].totalXP += tx.amount;
    }
    return groups;
  }, [visibleItems, timezone]);

  const { earnedTotal, spentTotal } = useMemo(() => {
    let earned = 0;
    let spent = 0;
    for (const tx of filtered) {
      if (tx.amount >= 0) earned += tx.amount;
      else spent += Math.abs(tx.amount);
    }
    return { earnedTotal: earned, spentTotal: spent };
  }, [filtered]);

  return (
    <section
      aria-label="XP Activity History"
      className={`${VIRUS_UI.card} p-4 sm:p-5 space-y-4`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[#F4F5FA] flex items-center gap-2">
            <History className="w-4 h-4 text-[var(--virus-accent-soft,#B8A0FF)]" />
            XP Activity Timeline
          </h2>
          <p className="text-xs text-[#929CB1] flex flex-wrap items-center gap-2 mt-0.5">
            <span>{filtered.length.toLocaleString()} entries</span>
            <span>·</span>
            <span className="font-mono text-emerald-400 font-semibold tabular-nums">
              +{earnedTotal.toLocaleString()} earned
            </span>
            {spentTotal > 0 && (
              <>
                <span>·</span>
                <span className="font-mono text-amber-400 font-semibold tabular-nums">
                  -{spentTotal.toLocaleString()} spent
                </span>
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg bg-[#182238] p-0.5 border border-[#24324F] text-[11px]">
            {(['all', 'earned', 'spent'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => {
                  setFlowFilter(f);
                  setVisibleCount(PAGE_SIZE);
                }}
                className={`cursor-pointer px-2.5 py-1 rounded-md font-semibold capitalize transition-colors ${
                  flowFilter === f
                    ? 'bg-[var(--virus-accent,#9878FF)] text-[#0B1020]'
                    : 'text-[#929CB1] hover:text-[#F4F5FA]'
                }`}
              >
                {f}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-56">
            <Search className="w-3.5 h-3.5 text-[#929CB1] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setVisibleCount(PAGE_SIZE);
              }}
              placeholder="Search activity..."
              aria-label="Search XP history"
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-xl bg-[#182238] border border-[#24324F] text-[#F4F5FA] placeholder:text-[#929CB1]/60 focus:outline-none focus:border-[var(--virus-accent,#9878FF)]"
            />
          </div>
        </div>
      </div>

      {/* Category Filter Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
        <button
          type="button"
          onClick={() => {
            setSourceFilter('all');
            setVisibleCount(PAGE_SIZE);
          }}
          className={`cursor-pointer px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap border transition-colors ${
            sourceFilter === 'all'
              ? 'bg-[var(--virus-accent,#9878FF)] text-[#0B1020] border-[var(--virus-accent,#9878FF)]'
              : 'bg-[#182238] text-[#929CB1] border-[#24324F] hover:text-[#F4F5FA]'
          }`}
        >
          All ({transactions.length})
        </button>
        {(Object.keys(SOURCE_META) as XPSource[]).map((src) => {
          const meta = SOURCE_META[src];
          const active = sourceFilter === src;
          return (
            <button
              key={src}
              type="button"
              onClick={() => {
                setSourceFilter(src);
                setVisibleCount(PAGE_SIZE);
              }}
              className={`cursor-pointer px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap border transition-colors ${
                active
                  ? 'bg-[var(--virus-accent,#9878FF)] text-[#0B1020] border-[var(--virus-accent,#9878FF)]'
                  : 'bg-[#182238] text-[#929CB1] border-[#24324F] hover:text-[#F4F5FA]'
              }`}
            >
              {meta.label}
            </button>
          );
        })}
      </div>

      {/* Date-Grouped Timeline */}
      {groupedDays.length === 0 ? (
        <div className="py-12 text-center space-y-1.5">
          <History className="w-7 h-7 text-[#929CB1]/60 mx-auto" />
          <p className="text-sm font-semibold text-[#F4F5FA]">No XP entries found</p>
          <p className="text-xs text-[#929CB1]">
            Complete tasks, verified focus sessions, or syllabus topics to record XP activity.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {groupedDays.map((group) => (
            <div key={group.dateKey} className="space-y-2">
              <div className="flex items-center justify-between gap-2 px-1">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F4F5FA]">
                  <Calendar className="w-3.5 h-3.5 text-[var(--virus-accent,#9878FF)]" />
                  <span>{group.label}</span>
                  <span className="text-[11px] font-normal text-[#929CB1]">
                    ({group.items.length})
                  </span>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold border tabular-nums ${
                    group.totalXP >= 0
                      ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                      : 'bg-amber-500/10 text-amber-300 border-amber-400/20'
                  }`}
                >
                  {group.totalXP >= 0 ? '+' : ''}
                  {group.totalXP.toLocaleString()} XP
                </span>
              </div>

              <div className="relative pl-4 border-l border-[#1E2942] space-y-2 ml-2">
                {group.items.map((tx) => {
                  const meta = SOURCE_META[tx.source] || SOURCE_META.daily_goal;
                  const Icon = meta.icon;
                  const isGain = tx.amount >= 0;
                  const timeStr = new Date(tx.createdAt).toLocaleTimeString(undefined, {
                    hour: '2-digit',
                    minute: '2-digit',
                  });

                  return (
                    <button
                      key={tx.id}
                      type="button"
                      onClick={() => setSelectedTx(tx)}
                      className={`cursor-pointer w-full text-left relative ${VIRUS_UI.elevated} hover:border-[#2F4166] px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors`}
                    >
                      <span
                        aria-hidden="true"
                        className="absolute -left-[21px] top-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full bg-[#0B1020] border-2 border-[var(--virus-accent,#9878FF)]"
                      />
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${meta.badgeClass}`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#F4F5FA] truncate">
                            {tx.description}
                          </div>
                          <div className="flex items-center gap-2 text-[10px] text-[#929CB1] mt-0.5">
                            <span>{timeStr}</span>
                            <span>·</span>
                            <span>{meta.label}</span>
                          </div>
                        </div>
                      </div>

                      <div
                        className={`inline-flex items-center gap-1 font-mono text-xs font-bold shrink-0 tabular-nums ${
                          isGain ? 'text-emerald-400' : 'text-amber-400'
                        }`}
                      >
                        {isGain ? (
                          <TrendingUp className="w-3.5 h-3.5" />
                        ) : (
                          <TrendingDown className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {isGain ? '+' : ''}
                          {tx.amount} XP
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {filtered.length > visibleCount && (
        <div className="pt-2 flex items-center justify-between gap-2 border-t border-[#1E2942] text-xs text-[#929CB1]">
          <span>
            Showing {visibleItems.length} of {filtered.length} entries
          </span>
          <button
            type="button"
            onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
            className={`px-4 py-1.5 rounded-xl text-xs ${VIRUS_UI.subtleButton}`}
          >
            Load {Math.min(PAGE_SIZE, filtered.length - visibleCount)} More
          </button>
        </div>
      )}

      {/* Transaction Detail Modal */}
      <VirusModal
        open={Boolean(selectedTx)}
        onClose={() => setSelectedTx(null)}
        title="XP Transaction Details"
        subtitle={
          selectedTx
            ? new Date(selectedTx.createdAt).toLocaleString(undefined, {
                weekday: 'short',
                month: 'short',
                day: 'numeric',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              })
            : undefined
        }
        maxWidthClass="max-w-md"
      >
        {selectedTx && (
          <div className="space-y-4">
            <div className={`${VIRUS_UI.elevated} p-4 space-y-1.5`}>
              <div className="text-[11px] uppercase tracking-wider text-[#929CB1]">Activity</div>
              <div className="text-sm font-semibold text-[#F4F5FA]">{selectedTx.description}</div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className={`${VIRUS_UI.elevated} p-3`}>
                <div className="text-[#929CB1]">XP Impact</div>
                <div
                  className={`mt-1 text-base font-bold font-mono tabular-nums ${
                    selectedTx.amount >= 0 ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {selectedTx.amount >= 0 ? '+' : ''}
                  {selectedTx.amount.toLocaleString()} XP
                </div>
              </div>
              <div className={`${VIRUS_UI.elevated} p-3`}>
                <div className="text-[#929CB1]">Category</div>
                <div className="mt-1">
                  <VirusBadge tone="accent">
                    {(SOURCE_META[selectedTx.source] || SOURCE_META.daily_goal).label}
                  </VirusBadge>
                </div>
              </div>
            </div>
          </div>
        )}
      </VirusModal>
    </section>
  );
};

export default XPHistorySection;
