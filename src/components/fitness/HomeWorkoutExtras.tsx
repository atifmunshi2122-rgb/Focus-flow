import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Medal,
  Pause,
  Play,
  Plus,
  Sparkles,
  Trash2,
  Wind,
} from 'lucide-react';
import {
  NO_GEAR_EXERCISE_LIBRARY,
  WEEK_DAYS,
  computeFitnessBenchmarkScore,
  computeWorkoutHeatmap,
  getTodayKey,
  playWorkoutBeep,
  type DayOfWeek,
  type FitnessBenchmarkEntry,
  type HomeWorkoutRoutine,
  type RoutineStep,
  type WorkoutSessionLog,
} from '../../lib/homeWorkoutEngine.ts';

/* ================================================================== *
 * 1. CUSTOM ZERO-EQUIPMENT ROUTINE BUILDER
 * ================================================================== */
export const CustomRoutineBuilder: React.FC<{
  customRoutines: HomeWorkoutRoutine[];
  onSaveRoutine: (routine: HomeWorkoutRoutine) => void;
  onDeleteRoutine: (routineId: string) => void;
  onStartRoutine: (routine: HomeWorkoutRoutine) => void;
}> = ({ customRoutines, onSaveRoutine, onDeleteRoutine, onStartRoutine }) => {
  const [title, setTitle] = useState('');
  const [selectedSteps, setSelectedSteps] = useState<RoutineStep[]>([]);
  const [filterMuscle, setFilterMuscle] = useState<string>('all');

  const filteredLib = useMemo(
    () =>
      filterMuscle === 'all'
        ? NO_GEAR_EXERCISE_LIBRARY
        : NO_GEAR_EXERCISE_LIBRARY.filter((ex) => ex.muscles.includes(filterMuscle as never)),
    [filterMuscle]
  );

  const handleAddExercise = (ex: (typeof NO_GEAR_EXERCISE_LIBRARY)[number]) => {
    setSelectedSteps((prev) => [
      ...prev,
      {
        id: `${ex.id}_${Date.now()}_${prev.length}`,
        name: ex.name,
        workSec: ex.defaultWorkSec,
        restSec: ex.defaultRestSec,
        cue: ex.cue,
        muscles: ex.muscles,
      },
    ]);
  };

  const handleCreate = () => {
    if (!title.trim() || selectedSteps.length === 0) return;
    const totalSec = selectedSteps.reduce((acc, s) => acc + s.workSec + s.restSec, 0);
    const durationMin = Math.max(1, Math.round(totalSec / 60));
    const newRoutine: HomeWorkoutRoutine = {
      id: `custom_${Date.now()}`,
      title: title.trim(),
      emoji: '⚡',
      durationMin,
      intensity: durationMin >= 12 ? 'HIIT' : 'Moderate',
      tagline: `Custom bodyweight routine · ${selectedSteps.length} moves`,
      estCalories: Math.max(30, durationMin * 9),
      tokenReward: durationMin >= 10 ? 2 : 1,
      bossDmgTickets: Math.min(50, Math.max(15, durationMin * 3)),
      steps: selectedSteps,
    };
    onSaveRoutine(newRoutine);
    setTitle('');
    setSelectedSteps([]);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      {/* Left: 24-Exercise No-Gear Library */}
      <div className="lg:col-span-6 p-4 rounded-2xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-[var(--ff-text-primary)]">
            No-Gear Exercise Library (24 Moves)
          </h3>
          <select
            value={filterMuscle}
            onChange={(e) => setFilterMuscle(e.target.value)}
            className="px-2.5 py-1 rounded-lg bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-xs text-[var(--ff-text-primary)]"
          >
            <option value="all">All Muscles</option>
            <option value="chest_triceps">Chest &amp; Triceps</option>
            <option value="legs_glutes">Legs &amp; Glutes</option>
            <option value="core">Core &amp; Abs</option>
            <option value="shoulders">Shoulders</option>
            <option value="back_posture">Back &amp; Posture</option>
          </select>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-80 overflow-y-auto pr-1">
          {filteredLib.map((ex) => (
            <button
              key={ex.id}
              type="button"
              onClick={() => handleAddExercise(ex)}
              className="text-left p-2.5 rounded-xl bg-[var(--ff-surface-muted)] hover:border-emerald-400/50 border border-transparent transition flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <div className="text-xs font-bold text-[var(--ff-text-primary)] truncate">{ex.name}</div>
                <div className="text-[10px] text-[var(--ff-text-muted)]">
                  {ex.defaultWorkSec}s work / {ex.defaultRestSec}s rest
                </div>
              </div>
              <Plus className="w-4 h-4 text-emerald-400 shrink-0" />
            </button>
          ))}
        </div>
      </div>

      {/* Right: Routine Queue + Saved Custom Routines */}
      <div className="lg:col-span-6 space-y-4">
        <div className="p-4 rounded-2xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] space-y-3">
          <h3 className="text-sm font-extrabold text-[var(--ff-text-primary)]">Build Your Custom Routine</h3>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Routine name (e.g. Hostel Night Pump)"
            className="w-full px-3 py-2 rounded-xl bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-xs text-[var(--ff-text-primary)] focus:outline-none"
          />

          {selectedSteps.length === 0 ? (
            <p className="text-xs text-[var(--ff-text-muted)] py-3 text-center">
              Click exercises on the left to add them to your custom timer sequence.
            </p>
          ) : (
            <div className="space-y-1.5 max-h-48 overflow-y-auto">
              {selectedSteps.map((step, idx) => (
                <div
                  key={step.id}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-[var(--ff-surface-muted)] text-xs"
                >
                  <span className="font-semibold text-[var(--ff-text-primary)] truncate flex-1">
                    {idx + 1}. {step.name}
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    <input
                      type="number"
                      min={10}
                      max={180}
                      value={step.workSec}
                      onChange={(e) =>
                        setSelectedSteps((prev) =>
                          prev.map((s, i) => (i === idx ? { ...s, workSec: Number(e.target.value) || 30 } : s))
                        )
                      }
                      className="w-12 px-1.5 py-0.5 rounded bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] font-mono text-[11px] text-right"
                      title="Work seconds"
                    />
                    <span className="text-[10px] text-[var(--ff-text-muted)]">s</span>
                    <button
                      type="button"
                      onClick={() => setSelectedSteps((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-rose-400 hover:text-rose-300 ml-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <button
            type="button"
            disabled={!title.trim() || selectedSteps.length === 0}
            onClick={handleCreate}
            className="w-full py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 text-xs font-extrabold"
          >
            Save Custom Routine ({selectedSteps.length} moves)
          </button>
        </div>

        {customRoutines.length > 0 && (
          <div className="p-4 rounded-2xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] space-y-2.5">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--ff-text-muted)]">
              Your Saved Custom Routines ({customRoutines.length})
            </h4>
            {customRoutines.map((r) => (
              <div
                key={r.id}
                className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[var(--ff-surface-muted)] text-xs"
              >
                <div className="min-w-0">
                  <div className="font-bold text-[var(--ff-text-primary)] truncate">
                    {r.emoji} {r.title}
                  </div>
                  <div className="text-[10px] text-[var(--ff-text-muted)]">
                    {r.durationMin} min · {r.steps.length} moves
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onStartRoutine(r)}
                    className="px-2.5 py-1 rounded-lg bg-emerald-500 text-slate-950 font-bold inline-flex items-center gap-1"
                  >
                    <Play className="w-3 h-3" /> Start
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteRoutine(r.id)}
                    className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/15"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

/* ================================================================== *
 * 2. WEEKLY SPLIT PLANNER (MON–SUN) + 12-WEEK HEATMAP
 * ================================================================== */
export const WeeklySplitAndHeatmap: React.FC<{
  allRoutines: HomeWorkoutRoutine[];
  weeklyPlan: Record<DayOfWeek, string>;
  sessions: WorkoutSessionLog[];
  onChangeDayPlan: (day: DayOfWeek, routineId: string) => void;
  onStartRoutine: (routine: HomeWorkoutRoutine) => void;
}> = ({ allRoutines, weeklyPlan, sessions, onChangeDayPlan, onStartRoutine }) => {
  const heatmap = useMemo(() => computeWorkoutHeatmap(sessions, 12), [sessions]);
  const todayIdx = (new Date().getDay() + 6) % 7; // Mon=0..Sun=6
  const todayDayId = WEEK_DAYS[todayIdx].id;

  return (
    <div className="space-y-4">
      <div className="p-4 rounded-2xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-[var(--ff-text-primary)] flex items-center gap-1.5">
            <Calendar className="w-4 h-4 text-emerald-400" /> Weekly Home Workout Split (Mon–Sun)
          </h3>
          <span className="text-[11px] text-[var(--ff-text-muted)]">Today: {WEEK_DAYS[todayIdx].label}</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2">
          {WEEK_DAYS.map((d) => {
            const assignedId = weeklyPlan[d.id] || 'rest';
            const assignedRoutine = allRoutines.find((r) => r.id === assignedId);
            const isToday = d.id === todayDayId;
            return (
              <div
                key={d.id}
                className={`p-2.5 rounded-xl border space-y-2 ${
                  isToday
                    ? 'bg-emerald-500/10 border-emerald-400/50'
                    : 'bg-[var(--ff-surface-muted)] border-[var(--ff-border-color)]'
                }`}
              >
                <div className="flex items-center justify-between text-xs font-extrabold">
                  <span className={isToday ? 'text-emerald-400' : 'text-[var(--ff-text-primary)]'}>
                    {d.label}
                  </span>
                  {isToday && (
                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                      TODAY
                    </span>
                  )}
                </div>
                <select
                  value={assignedId}
                  onChange={(e) => onChangeDayPlan(d.id, e.target.value)}
                  className="w-full px-1.5 py-1 rounded-lg bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] text-[11px] text-[var(--ff-text-primary)]"
                >
                  <option value="rest">🛌 Rest / Walk</option>
                  {allRoutines.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.emoji} {r.title}
                    </option>
                  ))}
                </select>
                {isToday && assignedRoutine && (
                  <button
                    type="button"
                    onClick={() => onStartRoutine(assignedRoutine)}
                    className="w-full py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[10px] font-extrabold"
                  >
                    Start Today&apos;s
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* 12-Week GitHub-Style Consistency Heatmap */}
      <div className="p-4 rounded-2xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-[var(--ff-text-primary)]">
            12-Week Workout Consistency Heatmap
          </h3>
          <span className="text-xs text-[var(--ff-text-muted)]">
            Total: {sessions.length} sessions · {sessions.reduce((a, s) => a + s.durationMin, 0)} min
          </span>
        </div>

        <div className="grid grid-cols-12 gap-1.5 overflow-x-auto pb-1">
          {Array.from({ length: 12 }).map((_, weekIdx) => (
            <div key={weekIdx} className="grid grid-rows-7 gap-1.5">
              {heatmap.slice(weekIdx * 7, weekIdx * 7 + 7).map((cell) => {
                const bg =
                  cell.count >= 2
                    ? 'bg-emerald-400'
                    : cell.count === 1
                      ? 'bg-emerald-500/60'
                      : 'bg-[var(--ff-surface-muted)]';
                return (
                  <div
                    key={cell.dateKey}
                    title={`${cell.dateKey}: ${cell.count} workout(s), ${cell.minutes} min`}
                    className={`w-full aspect-square min-w-[14px] rounded-[4px] border border-white/5 ${bg}`}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

/* ================================================================== *
 * 3. FITNESS BENCHMARK TEST + 4-4-4-4 BOX BREATHING COOLDOWN
 * ================================================================== */
export const BenchmarkAndBreathing: React.FC<{
  benchmarks: FitnessBenchmarkEntry[];
  soundMuted: boolean;
  onSaveBenchmark: (entry: FitnessBenchmarkEntry) => void;
}> = ({ benchmarks, soundMuted, onSaveBenchmark }) => {
  const [pushups, setPushups] = useState(20);
  const [squats, setSquats] = useState(30);
  const [plankSec, setPlankSec] = useState(60);

  // Box Breathing 4-4-4-4 state
  const [breathing, setBreathing] = useState(false);
  const [breathTick, setBreathTick] = useState(0);

  useEffect(() => {
    if (!breathing) return;
    const id = window.setInterval(() => {
      setBreathTick((t) => t + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [breathing]);

  useEffect(() => {
    if (breathing && breathTick > 0 && breathTick % 4 === 0) {
      playWorkoutBeep('tick', soundMuted);
    }
  }, [breathing, breathTick, soundMuted]);

  const phaseIdx = Math.floor((breathTick % 16) / 4);
  const phaseSec = 4 - (breathTick % 4);
  const breathPhases = ['Inhale Deeply', 'Hold Breath', 'Exhale Slowly', 'Hold Empty'];
  const breathScale =
    !breathing ? 'scale-100' : phaseIdx === 0 || phaseIdx === 1 ? 'scale-115' : 'scale-90';

  const preview = computeFitnessBenchmarkScore({ pushups1Min: pushups, squats1Min: squats, plankSec });

  const handleLogBenchmark = () => {
    const entry: FitnessBenchmarkEntry = {
      id: `bm_${Date.now()}`,
      dateKey: getTodayKey(),
      pushups1Min: pushups,
      squats1Min: squats,
      plankSec,
      score: preview.score,
      tier: preview.tier,
    };
    onSaveBenchmark(entry);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      {/* Monthly Bodyweight Fitness Benchmark */}
      <div className="lg:col-span-7 p-4 rounded-2xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-[var(--ff-text-primary)] flex items-center gap-1.5">
            <Medal className="w-4 h-4 text-amber-400" /> Bodyweight Fitness Benchmark Test
          </h3>
          <span className="px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-400 text-xs font-extrabold">
            {preview.score}/100 · {preview.tier}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2.5 text-xs">
          <label className="space-y-1">
            <span className="text-[10px] text-[var(--ff-text-muted)]">Max Pushups (1m)</span>
            <input
              type="number"
              min={0}
              value={pushups}
              onChange={(e) => setPushups(Math.max(0, Number(e.target.value) || 0))}
              className="w-full px-2.5 py-1.5 rounded-xl bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] font-mono"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[10px] text-[var(--ff-text-muted)]">Max Squats (1m)</span>
            <input
              type="number"
              min={0}
              value={squats}
              onChange={(e) => setSquats(Math.max(0, Number(e.target.value) || 0))}
              className="w-full px-2.5 py-1.5 rounded-xl bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] font-mono"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[10px] text-[var(--ff-text-muted)]">Max Plank (sec)</span>
            <input
              type="number"
              min={0}
              value={plankSec}
              onChange={(e) => setPlankSec(Math.max(0, Number(e.target.value) || 0))}
              className="w-full px-2.5 py-1.5 rounded-xl bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] font-mono"
            />
          </label>
        </div>

        <button
          type="button"
          onClick={handleLogBenchmark}
          className="w-full py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
        >
          <Sparkles className="w-3.5 h-3.5" /> Save Monthly Benchmark Result
        </button>

        {benchmarks.length > 0 && (
          <div className="space-y-1.5 pt-2 border-t border-[var(--ff-border-color)] max-h-36 overflow-y-auto">
            {benchmarks.slice(0, 6).map((b) => (
              <div
                key={b.id}
                className="flex items-center justify-between px-3 py-1.5 rounded-xl bg-[var(--ff-surface-muted)] text-xs"
              >
                <span className="font-mono text-[var(--ff-text-muted)]">{b.dateKey}</span>
                <span>
                  💪 {b.pushups1Min} · 🦵 {b.squats1Min} · ⏱️ {b.plankSec}s
                </span>
                <span className="font-extrabold text-emerald-400">
                  {b.score}/100 ({b.tier})
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 4-4-4-4 Box Breathing Cooldown Pacer */}
      <div className="lg:col-span-5 p-4 rounded-2xl bg-[#091224] text-slate-100 border border-sky-400/35 flex flex-col items-center justify-between gap-4 text-center">
        <div>
          <h3 className="text-sm font-extrabold text-white flex items-center justify-center gap-1.5">
            <Wind className="w-4 h-4 text-sky-300" /> 4-4-4-4 Box Breathing Cooldown
          </h3>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Lower heart rate after HIIT or reset focus before studying.
          </p>
        </div>

        <div
          className={`w-28 h-28 rounded-full border-2 border-sky-400/60 bg-sky-500/15 flex flex-col items-center justify-center transition-transform duration-1000 ${breathScale}`}
        >
          <div className="text-2xl font-mono font-black text-sky-200">{breathing ? `${phaseSec}s` : '4s'}</div>
          <div className="text-[11px] font-bold text-sky-300">
            {breathing ? breathPhases[phaseIdx] : 'Ready'}
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setBreathing((b) => !b);
            setBreathTick(0);
          }}
          className="px-5 py-2 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 text-xs font-extrabold inline-flex items-center gap-1.5"
        >
          {breathing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          {breathing ? 'Stop Pacer' : 'Start Box Breathing'}
        </button>
      </div>
    </div>
  );
};
