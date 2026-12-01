import React, { useMemo, useState } from 'react';
import { CalendarDays, CheckCircle2, Flame, Gift, Shield, Trophy } from 'lucide-react';
import { addDays, DEFAULT_TIMEZONE, getTodayDateString } from '../../lib/dateTime.ts';
import { LEVEL_MILESTONES, STREAK_REWARDS } from '../../features/gamification/reward-config.ts';
import { VIRUS_UI } from './virusTheme.ts';

interface StudyStreaksSectionProps {
  currentStreak: number;
  longestStreak: number;
  currentLevel: number;
  dailyActivityMap: Record<string, { xp: number; count: number }>;
  timezone?: string;
}

export const StudyStreaksSection: React.FC<StudyStreaksSectionProps> = ({
  currentStreak,
  longestStreak,
  currentLevel,
  dailyActivityMap,
  timezone = DEFAULT_TIMEZONE,
}) => {
  const todayStr = useMemo(() => getTodayDateString(timezone), [timezone]);
  const [hoveredDay, setHoveredDay] = useState<{ date: string; xp: number; count: number } | null>(
    null
  );

  const { weeks, activeDays365, monthlyConsistencyPct, activeDaysThisMonth, daysElapsedInMonth } =
    useMemo(() => {
      const startDate = addDays(todayStr, -364);
      const startObj = new Date(`${startDate}T12:00:00Z`);
      const padStart = Number.isNaN(startObj.getTime()) ? 0 : startObj.getUTCDay();

      const cells: Array<{ date: string | null; xp: number; count: number }> = [];
      for (let p = 0; p < padStart; p++) {
        cells.push({ date: null, xp: 0, count: 0 });
      }

      let active365 = 0;
      const monthPrefix = todayStr.slice(0, 7);
      let activeMonth = 0;
      const dayOfMonth = Math.max(1, Number(todayStr.slice(8, 10)) || 1);

      for (let i = 0; i < 365; i++) {
        const d = addDays(startDate, i);
        const rec = dailyActivityMap[d] || { xp: 0, count: 0 };
        if (rec.xp > 0 || rec.count > 0) {
          active365 += 1;
          if (d.startsWith(monthPrefix)) activeMonth += 1;
        }
        cells.push({ date: d, xp: rec.xp, count: rec.count });
      }

      const weekCols: Array<Array<{ date: string | null; xp: number; count: number }>> = [];
      for (let i = 0; i < cells.length; i += 7) {
        weekCols.push(cells.slice(i, i + 7));
      }

      const consistencyPct = Math.min(100, Math.round((activeMonth / dayOfMonth) * 100));
      return {
        weeks: weekCols,
        activeDays365: active365,
        monthlyConsistencyPct: consistencyPct,
        activeDaysThisMonth: activeMonth,
        daysElapsedInMonth: dayOfMonth,
      };
    }, [dailyActivityMap, todayStr]);

  const getHeatClass = (xp: number) => {
    if (xp <= 0) return 'bg-[#182238] border-[#1E2942]';
    if (xp < 35) return 'bg-[var(--virus-accent,#9878FF)]/25 border-[var(--virus-accent,#9878FF)]/30';
    if (xp < 90) return 'bg-[var(--virus-accent,#9878FF)]/55 border-[var(--virus-accent,#9878FF)]/50';
    if (xp < 180) return 'bg-[var(--virus-accent,#9878FF)] border-[var(--virus-accent-soft,#B8A0FF)]/60';
    return 'bg-emerald-400 border-emerald-300/60';
  };

  return (
    <div className="space-y-4">
      {/* Top 3 Streak KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className={`${VIRUS_UI.card} p-4 flex items-center justify-between`}>
          <div>
            <div className="text-xs text-[#929CB1]">Current Study Streak</div>
            <div className="mt-1 text-2xl font-bold font-mono text-amber-400 tabular-nums">
              {currentStreak}{' '}
              <span className="text-xs font-sans font-normal text-[#929CB1]">days</span>
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-center text-amber-400">
            <Flame className="w-5 h-5" />
          </div>
        </div>

        <div className={`${VIRUS_UI.card} p-4 flex items-center justify-between`}>
          <div>
            <div className="text-xs text-[#929CB1]">Longest Streak Record</div>
            <div className="mt-1 text-2xl font-bold font-mono text-[#F4F5FA] tabular-nums">
              {longestStreak}{' '}
              <span className="text-xs font-sans font-normal text-[#929CB1]">days</span>
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-[var(--virus-accent,#9878FF)]/15 border border-[var(--virus-accent,#9878FF)]/30 flex items-center justify-center text-[var(--virus-accent-soft,#B8A0FF)]">
            <Trophy className="w-5 h-5" />
          </div>
        </div>

        <div className={`${VIRUS_UI.card} p-4 flex items-center justify-between`}>
          <div>
            <div className="text-xs text-[#929CB1]">Monthly Consistency</div>
            <div className="mt-1 text-2xl font-bold font-mono text-emerald-400 tabular-nums">
              {monthlyConsistencyPct}%
            </div>
            <div className="text-[11px] text-[#929CB1]">
              {activeDaysThisMonth} / {daysElapsedInMonth} days this month
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
            <CalendarDays className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* GitHub-Style 365-Day Activity Heatmap */}
      <section
        aria-label="365-Day Study Activity Heatmap"
        className={`${VIRUS_UI.card} p-4 sm:p-5 space-y-3`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#F4F5FA]">365-Day Activity Heatmap</h2>
            <p className="text-xs text-[#929CB1]">
              {activeDays365} active days recorded over the past year
            </p>
          </div>

          <div className="flex items-center gap-3 text-[11px] text-[#929CB1]">
            {hoveredDay ? (
              <span className={`font-mono px-2.5 py-0.5 rounded-md ${VIRUS_UI.accentPill}`}>
                {hoveredDay.date}: +{hoveredDay.xp} XP ({hoveredDay.count}{' '}
                {hoveredDay.count === 1 ? 'activity' : 'activities'})
              </span>
            ) : (
              <div className="flex items-center gap-1.5">
                <span>Less</span>
                {[0, 20, 60, 120, 220].map((v) => (
                  <span
                    key={v}
                    className={`w-3 h-3 rounded-[3px] border ${getHeatClass(v)}`}
                  />
                ))}
                <span>More</span>
              </div>
            )}
          </div>
        </div>

        <div className="overflow-x-auto pb-1">
          <div className="inline-flex gap-[3px] min-w-max">
            {weeks.map((week, wIdx) => (
              <div key={wIdx} className="flex flex-col gap-[3px]">
                {week.map((cell, dIdx) =>
                  cell.date ? (
                    <button
                      key={cell.date}
                      type="button"
                      onMouseEnter={() =>
                        setHoveredDay({ date: cell.date!, xp: cell.xp, count: cell.count })
                      }
                      onFocus={() =>
                        setHoveredDay({ date: cell.date!, xp: cell.xp, count: cell.count })
                      }
                      onMouseLeave={() => setHoveredDay(null)}
                      onBlur={() => setHoveredDay(null)}
                      title={`${cell.date}: +${cell.xp} XP (${cell.count} activities)`}
                      aria-label={`${cell.date}: ${cell.xp} XP`}
                      className={`w-[11px] h-[11px] rounded-[2.5px] border transition-transform hover:scale-125 focus:scale-125 focus:outline-none ${getHeatClass(
                        cell.xp
                      )}`}
                    />
                  ) : (
                    <span key={`pad-${wIdx}-${dIdx}`} className="w-[11px] h-[11px]" />
                  )
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Streak Milestones & Level Reward Ladder */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className={`${VIRUS_UI.card} p-4 sm:p-5 space-y-3`}>
          <h3 className="text-sm font-semibold text-[#F4F5FA] flex items-center gap-2">
            <Flame className="w-4 h-4 text-amber-400" />
            Streak Milestones
          </h3>
          <div className="space-y-2.5">
            {Object.entries(STREAK_REWARDS).map(([daysStr, xp]) => {
              const target = Number(daysStr);
              const best = Math.max(currentStreak, longestStreak);
              const reached = best >= target;
              const pct = Math.min(100, Math.round((best / target) * 100));

              return (
                <div key={daysStr} className={`${VIRUS_UI.elevated} p-3 space-y-2`}>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#F4F5FA]">
                      {target}-Day Study Streak
                    </span>
                    <span
                      className={`font-mono font-bold inline-flex items-center gap-1 ${
                        reached ? 'text-emerald-400' : 'text-[#B8A0FF]'
                      }`}
                    >
                      {reached && <CheckCircle2 className="w-3.5 h-3.5" />}
                      +{xp} XP
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[#121A2B] overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        reached ? 'bg-emerald-400' : 'bg-amber-400'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="text-[10px] font-mono text-[#929CB1]">
                    {Math.min(best, target)} / {target} days ({pct}%)
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className={`${VIRUS_UI.card} p-4 sm:p-5 space-y-3`}>
          <h3 className="text-sm font-semibold text-[#F4F5FA] flex items-center gap-2">
            <Gift className="w-4 h-4 text-[#B8A0FF]" />
            Milestone Rewards &amp; Rank Ladder
          </h3>
          <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
            {LEVEL_MILESTONES.map((m) => {
              const unlocked = currentLevel >= m.level;
              return (
                <div
                  key={m.level}
                  className={`flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border text-xs ${
                    unlocked
                      ? 'bg-emerald-500/[0.07] border-emerald-500/25'
                      : 'bg-[#182238] border-[#24324F]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-7 h-7 rounded-lg flex items-center justify-center font-mono text-[11px] font-bold shrink-0 ${
                        unlocked
                          ? 'bg-emerald-500/20 text-emerald-400'
                          : 'bg-[#121A2B] text-[#929CB1]'
                      }`}
                    >
                      {m.level}
                    </span>
                    <div className="min-w-0">
                      <div className="font-semibold text-[#F4F5FA] truncate">{m.title}</div>
                      <div className="text-[11px] text-[#929CB1] truncate">{m.reward}</div>
                    </div>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 text-[11px] font-semibold shrink-0 ${
                      unlocked ? 'text-emerald-400' : 'text-[#929CB1]'
                    }`}
                  >
                    {unlocked ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" /> Unlocked
                      </>
                    ) : (
                      <>
                        <Shield className="w-3 h-3" /> Lv.{m.level}
                      </>
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

export default StudyStreaksSection;
