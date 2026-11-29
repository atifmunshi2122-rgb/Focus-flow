import React, { useMemo, useState } from 'react';
import { CheckSquare, Clock, Download, Dumbbell, Flame, PiggyBank, Sparkles } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { formatCurrency } from '../../lib/currency.ts';
import { DEFAULT_TIMEZONE, getTodayDateString } from '../../lib/dateTime.ts';
import { loadHomeWorkoutStore } from '../../lib/homeWorkoutEngine.ts';
import { playTactileSfx } from '../../lib/tactileAudio.ts';
import { triggerMicroConfetti } from '../../lib/microConfetti.ts';
import { ThemeButton } from '../ui/ThemePrimitives.tsx';

interface MonthlyWrappedCardProps {
  monthLabel: string;
  focusMinutes: number;
  completedTasks: number;
  incomePaise: number;
  expensePaise: number;
  streakDays?: number;
}

export const MonthlyWrappedCard: React.FC<MonthlyWrappedCardProps> = ({
  monthLabel,
  focusMinutes,
  completedTasks,
  incomePaise,
  expensePaise,
  streakDays = 0,
}) => {
  const { user, firebaseUser, currency, settings, showToast } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';
  const todayStr = getTodayDateString(settings?.timezone || DEFAULT_TIMEZONE);
  const [downloading, setDownloading] = useState(false);

  const workoutCount = useMemo(() => {
    const hw = loadHomeWorkoutStore(uid);
    const monthPrefix = todayStr.slice(0, 7);
    return hw.sessions.filter((s) => s.dateKey.startsWith(monthPrefix)).length;
  }, [uid, todayStr]);

  const focusHours = Math.round((focusMinutes / 60) * 10) / 10;
  const savingsRate =
    incomePaise > 0 ? Math.max(0, Math.round(((incomePaise - expensePaise) / incomePaise) * 100)) : 0;
  const netSavedPaise = Math.max(0, incomePaise - expensePaise);

  const handleDownloadPng = () => {
    setDownloading(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 1080;
      canvas.height = 1350;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');

      // Deep luxury dark aurora gradient background
      const bg = ctx.createLinearGradient(0, 0, 1080, 1350);
      bg.addColorStop(0, '#090d1a');
      bg.addColorStop(0.5, '#131936');
      bg.addColorStop(1, '#0b1724');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, 1080, 1350);

      // Soft ambient glows
      const glow1 = ctx.createRadialGradient(220, 260, 20, 220, 260, 420);
      glow1.addColorStop(0, 'rgba(99, 102, 241, 0.35)');
      glow1.addColorStop(1, 'rgba(99, 102, 241, 0)');
      ctx.fillStyle = glow1;
      ctx.fillRect(0, 0, 1080, 1350);

      const glow2 = ctx.createRadialGradient(860, 1020, 20, 860, 1020, 440);
      glow2.addColorStop(0, 'rgba(16, 185, 129, 0.28)');
      glow2.addColorStop(1, 'rgba(16, 185, 129, 0)');
      ctx.fillStyle = glow2;
      ctx.fillRect(0, 0, 1080, 1350);

      // Header pill
      ctx.fillStyle = 'rgba(99, 102, 241, 0.22)';
      ctx.strokeStyle = 'rgba(129, 140, 248, 0.5)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(76, 86, 390, 56, 28);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#c7d2fe';
      ctx.font = '700 22px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillText('FOCUSFLOW & FINANCE WRAPPED', 102, 122);

      // Title
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 64px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillText(monthLabel, 76, 232);

      ctx.fillStyle = '#94a3b8';
      ctx.font = '500 28px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillText(`${user?.name || 'FocusFlow Member'} • 100% Verified Local & Cloud Data`, 76, 282);

      // 4 Stat Cards
      const cards = [
        { label: 'DEEP FOCUS TIME', value: `${focusHours} hrs`, sub: `${focusMinutes} verified minutes`, accent: '#818cf8' },
        { label: 'TASKS CRUSHED', value: String(completedTasks), sub: 'Completed this period', accent: '#34d399' },
        { label: 'SAVINGS RATE', value: `${savingsRate}%`, sub: `Net saved: ${formatCurrency(netSavedPaise, currency)}`, accent: '#fbbf24' },
        { label: 'HOME WORKOUTS', value: `${workoutCount}`, sub: `Active streak: ${streakDays} days`, accent: '#38bdf8' },
      ];

      cards.forEach((card, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const x = 76 + col * 482;
        const y = 360 + row * 340;

        ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(x, y, 446, 300, 32);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = card.accent;
        ctx.font = '700 20px -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.fillText(card.label, x + 36, y + 66);

        ctx.fillStyle = '#ffffff';
        ctx.font = '800 76px -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.fillText(card.value, x + 36, y + 178);

        ctx.fillStyle = '#94a3b8';
        ctx.font = '500 24px -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.fillText(card.sub, x + 36, y + 242);
      });

      // Footer
      ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.beginPath();
      ctx.roundRect(76, 1080, 928, 150, 28);
      ctx.fill();

      ctx.fillStyle = '#e2e8f0';
      ctx.font = '700 30px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillText('Consistency compounds. Keep shipping every day.', 120, 1148);

      ctx.fillStyle = '#64748b';
      ctx.font = '600 22px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillText(`Generated on ${todayStr} • FocusFlow & Finance`, 120, 1196);

      const url = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `focusflow-wrapped-${todayStr.slice(0, 7)}.png`;
      a.click();
      playTactileSfx('chime');
      triggerMicroConfetti({ particleCount: 28 });
      showToast('Downloaded Monthly Wrapped PNG card!', 'success');
    } catch {
      showToast('Could not generate Wrapped PNG', 'error');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="relative overflow-hidden rounded-3xl p-5 sm:p-6 border border-indigo-500/30 bg-gradient-to-br from-slate-950 via-indigo-950/90 to-slate-900 text-white shadow-xl">
      <div className="absolute -top-16 -right-16 w-56 h-56 rounded-full bg-indigo-500/20 blur-3xl pointer-events-none" />
      <div className="absolute -bottom-16 -left-16 w-56 h-56 rounded-full bg-emerald-500/15 blur-3xl pointer-events-none" />

      <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
        <div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-indigo-500/20 border border-indigo-400/35 text-indigo-200 text-[10px] font-bold uppercase tracking-wider mb-1.5">
            <Sparkles className="w-3 h-3" />
            <span>Monthly Wrapped</span>
          </div>
          <h3 className="text-lg sm:text-xl font-extrabold tracking-tight">
            {monthLabel} Snapshot
          </h3>
          <p className="text-xs text-slate-300">
            Your focus, task velocity, savings discipline &amp; bodyweight workouts in one shareable card.
          </p>
        </div>

        <ThemeButton
          variant="primary"
          size="sm"
          onClick={handleDownloadPng}
          loading={downloading}
          className="shrink-0"
        >
          <Download className="w-4 h-4" />
          <span>Download PNG Card</span>
        </ThemeButton>
      </div>

      <div className="relative z-10 grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10">
          <div className="flex items-center justify-between text-[11px] text-indigo-300 font-semibold">
            <span>Focus Hours</span>
            <Clock className="w-3.5 h-3.5" />
          </div>
          <div className="text-2xl font-extrabold font-mono mt-1">{focusHours}h</div>
          <div className="text-[10px] text-slate-400">{focusMinutes} min logged</div>
        </div>

        <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10">
          <div className="flex items-center justify-between text-[11px] text-emerald-300 font-semibold">
            <span>Tasks Done</span>
            <CheckSquare className="w-3.5 h-3.5" />
          </div>
          <div className="text-2xl font-extrabold font-mono mt-1">{completedTasks}</div>
          <div className="text-[10px] text-slate-400">Completed tasks</div>
        </div>

        <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10">
          <div className="flex items-center justify-between text-[11px] text-amber-300 font-semibold">
            <span>Savings Rate</span>
            <PiggyBank className="w-3.5 h-3.5" />
          </div>
          <div className="text-2xl font-extrabold font-mono mt-1">{savingsRate}%</div>
          <div className="text-[10px] text-slate-400">
            Saved {formatCurrency(netSavedPaise, currency)}
          </div>
        </div>

        <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10">
          <div className="flex items-center justify-between text-[11px] text-sky-300 font-semibold">
            <span>Workouts &amp; Streak</span>
            <Dumbbell className="w-3.5 h-3.5" />
          </div>
          <div className="text-2xl font-extrabold font-mono mt-1">{workoutCount}</div>
          <div className="text-[10px] text-slate-400 inline-flex items-center gap-1">
            <Flame className="w-3 h-3 text-amber-400" /> {streakDays}d streak
          </div>
        </div>
      </div>
    </div>
  );
};
