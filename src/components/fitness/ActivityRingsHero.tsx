import React from 'react';
import {
  Activity,
  Droplets,
  Flame,
  Footprints,
  Play,
  Plus,
  Sparkles,
  Zap,
} from 'lucide-react';
import type { HomeWorkoutRoutine } from '../../lib/homeWorkoutEngine.ts';

interface ActivityRingsHeroProps {
  todayWorkoutMin: number;
  workoutGoalMin?: number;
  waterMl: number;
  waterGoalMl: number;
  steps: number;
  stepsGoal: number;
  readinessScore: number;
  streakDays: number;
  todayScheduledRoutine: HomeWorkoutRoutine | null;
  todayDayLabel: string;
  onStartRoutine: (routine: HomeWorkoutRoutine) => void;
  onQuickAddWater: (ml: number) => void;
  onQuickAddSteps: (inc: number) => void;
}

const RingArc: React.FC<{
  radius: number;
  pct: number;
  stroke: string;
  track: string;
  strokeWidth?: number;
}> = ({ radius, pct, stroke, track, strokeWidth = 10 }) => {
  const c = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, pct));
  const offset = c - (clamped / 100) * c;
  return (
    <>
      <circle
        cx="72"
        cy="72"
        r={radius}
        fill="none"
        stroke={track}
        strokeWidth={strokeWidth}
      />
      <circle
        cx="72"
        cy="72"
        r={radius}
        fill="none"
        stroke={stroke}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={offset}
        transform="rotate(-90 72 72)"
        className="transition-all duration-700 ease-out motion-reduce:transition-none"
      />
    </>
  );
};

export const ActivityRingsHero: React.FC<ActivityRingsHeroProps> = ({
  todayWorkoutMin,
  workoutGoalMin = 20,
  waterMl,
  waterGoalMl,
  steps,
  stepsGoal,
  readinessScore,
  streakDays,
  todayScheduledRoutine,
  todayDayLabel,
  onStartRoutine,
  onQuickAddWater,
  onQuickAddSteps,
}) => {
  const movePct = Math.min(100, Math.round((todayWorkoutMin / Math.max(5, workoutGoalMin)) * 100));
  const waterPct = Math.min(100, Math.round((waterMl / Math.max(500, waterGoalMl)) * 100));
  const stepsPct = Math.min(100, Math.round((steps / Math.max(1000, stepsGoal)) * 100));

  const readinessMeta =
    readinessScore >= 80
      ? { label: 'Peak Ready', color: 'text-emerald-300', bg: 'bg-emerald-500/15 border-emerald-400/40' }
      : readinessScore >= 55
        ? { label: 'Good to Train', color: 'text-sky-300', bg: 'bg-sky-500/15 border-sky-400/40' }
        : { label: 'Active Recovery', color: 'text-amber-300', bg: 'bg-amber-500/15 border-amber-400/40' };

  return (
    <div className="relative overflow-hidden rounded-3xl border border-emerald-400/25 bg-gradient-to-br from-[#071122] via-[#0a192f] to-[#081526] text-slate-100 p-5 sm:p-6 shadow-2xl">
      {/* Subtle radial glow accents */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-20 -right-16 w-64 h-64 rounded-full bg-emerald-500/15 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 -left-12 w-60 h-60 rounded-full bg-sky-500/15 blur-3xl"
      />

      <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
        {/* Left: 3 Concentric Activity Rings */}
        <div className="lg:col-span-5 flex flex-col sm:flex-row items-center gap-5">
          <div className="relative w-36 h-36 shrink-0">
            <svg viewBox="0 0 144 144" className="w-full h-full drop-shadow-[0_0_16px_rgba(16,185,129,0.22)]">
              <defs>
                <linearGradient id="ffRingMove" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#34d399" />
                  <stop offset="100%" stopColor="#2dd4bf" />
                </linearGradient>
                <linearGradient id="ffRingWater" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#38bdf8" />
                  <stop offset="100%" stopColor="#818cf8" />
                </linearGradient>
                <linearGradient id="ffRingSteps" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#fbbf24" />
                  <stop offset="100%" stopColor="#fb7185" />
                </linearGradient>
              </defs>
              <RingArc radius={60} pct={movePct} stroke="url(#ffRingMove)" track="rgba(52,211,153,0.16)" strokeWidth={11} />
              <RingArc radius={46} pct={waterPct} stroke="url(#ffRingWater)" track="rgba(56,189,248,0.16)" strokeWidth={11} />
              <RingArc radius={32} pct={stepsPct} stroke="url(#ffRingSteps)" track="rgba(251,191,36,0.16)" strokeWidth={11} />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Ready</span>
              <span className="text-2xl font-black font-mono text-white leading-none">{readinessScore}</span>
            </div>
          </div>

          <div className="space-y-2.5 flex-1 min-w-0 w-full">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${readinessMeta.bg} ${readinessMeta.color}`}>
                <Zap className="w-3 h-3" />
                {readinessMeta.label}
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/35 text-amber-300 text-[11px] font-bold">
                <Flame className="w-3 h-3" />
                {streakDays}d Streak
              </span>
            </div>

            <div className="space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-emerald-300 font-semibold">
                  <Activity className="w-3.5 h-3.5" /> Move
                </span>
                <span className="font-mono text-slate-200">
                  <strong>{todayWorkoutMin}</strong> / {workoutGoalMin} min ({movePct}%)
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-sky-300 font-semibold">
                  <Droplets className="w-3.5 h-3.5" /> Water
                </span>
                <span className="font-mono text-slate-200">
                  <strong>{(waterMl / 1000).toFixed(2)}L</strong> / {(waterGoalMl / 1000).toFixed(1)}L ({waterPct}%)
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-amber-300 font-semibold">
                  <Footprints className="w-3.5 h-3.5" /> Steps
                </span>
                <span className="font-mono text-slate-200">
                  <strong>{steps.toLocaleString()}</strong> / {stepsGoal.toLocaleString()} ({stepsPct}%)
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Right: Today's Action Card + Instant Check-in Pills */}
        <div className="lg:col-span-7 flex flex-col justify-between gap-4 lg:border-l lg:border-white/10 lg:pl-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                {todayDayLabel} Scheduled Split · Zero Equipment
              </div>
              <h2 className="text-lg sm:text-xl font-extrabold text-white mt-1">
                {todayScheduledRoutine ? todayScheduledRoutine.title : 'Active Recovery & Mobility Day'}
              </h2>
              <p className="text-xs text-slate-300 mt-0.5">
                {todayScheduledRoutine
                  ? `${todayScheduledRoutine.durationMin} min · ${todayScheduledRoutine.steps.length} moves · ~${todayScheduledRoutine.estCalories} kcal · +${todayScheduledRoutine.tokenReward} Arcade Token`
                  : 'Light walking, hydration, and 5-minute desk stretch keep your streak strong.'}
              </p>
            </div>

            {todayScheduledRoutine && (
              <button
                type="button"
                onClick={() => onStartRoutine(todayScheduledRoutine)}
                className="cursor-pointer shrink-0 inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-2xl bg-gradient-to-r from-emerald-400 to-teal-300 hover:brightness-110 text-slate-950 text-xs font-extrabold shadow-lg shadow-emerald-500/20 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
              >
                <Play className="w-4 h-4 fill-slate-950" />
                Start Today&apos;s Workout
              </button>
            )}
          </div>

          {/* Instant 1-Tap Check-in Strip */}
          <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-white/10">
            <span className="text-[11px] font-semibold text-slate-400 mr-1">Quick Log:</span>
            <button
              type="button"
              onClick={() => onQuickAddWater(250)}
              className="cursor-pointer inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-sky-200 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
            >
              <Plus className="w-3.5 h-3.5" /> 250ml Water
            </button>
            <button
              type="button"
              onClick={() => onQuickAddWater(500)}
              className="cursor-pointer inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-sky-200 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
            >
              <Plus className="w-3.5 h-3.5" /> 500ml Bottle
            </button>
            <button
              type="button"
              onClick={() => onQuickAddSteps(500)}
              className="cursor-pointer inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/35 text-amber-200 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
            >
              <Plus className="w-3.5 h-3.5" /> 500 Steps
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ActivityRingsHero;
