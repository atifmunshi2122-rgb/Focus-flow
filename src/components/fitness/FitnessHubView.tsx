import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Award,
  BookOpen,
  Camera,
  Droplets,
  Dumbbell,
  Flame,
  Footprints,
  Moon,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Ruler,
  Scale,
  ShieldCheck,
  Timer,
  Trash2,
  Trophy,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { api } from '../../lib/api.ts';
import { formatCurrency } from '../../lib/currency.ts';
import { DEFAULT_TIMEZONE, getTodayDateString } from '../../lib/dateTime.ts';
import { playAlertTone, playClickSound, playTaskCompleteSound } from '../../lib/sound.ts';
import {
  advanceHiitByElapsedSeconds,
  advanceStretchByElapsedSeconds,
} from '../../lib/fitnessTimers.ts';
import type { SavingsGoal } from '../../types/index.ts';
import {
  DESK_STRETCH_STEPS,
  WORKOUT_TEMPLATES,
  awardFitnessGamingBonus,
  computeBodyMetrics,
  computeExercisePrMap,
  computeHydrationStreak,
  computeOneRepMaxAndPlates,
  computeSleepCycles,
  detectNewPrs,
  getForearmRiskWarning,
  getLast7DaysHealthLogs,
  getUnlockedHomeFitnessGear,
  loadFitnessStore,
  saveFitnessStore,
  type ActivityLevel,
  type BiologicalSex,
  type FitnessGoalType,
  type FitnessStore,
  type WorkoutCategory,
  type WorkoutExerciseEntry,
  type WorkoutLog,
} from '../../lib/fitnessEngine.ts';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeSegmentedControl } from '../ui/ThemePrimitives.tsx';
import HomeWorkoutHubView from './HomeWorkoutHubView.tsx';
import { NutritionBudgetTab } from './NutritionBudgetTab.tsx';
import { HealthSystemHub } from './system/HealthSystemHub.tsx';
import { CameraWorkoutFullBodyPreview } from './system/CameraWorkoutFullBodyPreview.tsx';

type FitnessSubTab = 'system' | 'diet' | 'home_workout' | 'workouts' | 'hiit' | 'daily' | 'body';

export const FitnessHubView: React.FC = () => {
  const { user, firebaseUser, settings, currency, showToast, triggerRefresh } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';
  const tz = settings?.timezone || DEFAULT_TIMEZONE;
  const todayStr = useMemo(() => getTodayDateString(tz), [tz]);
  const soundEnabled = settings?.soundEnabled ?? true;
  const soundVolume = settings?.soundVolume ?? 70;

  const [store, setStore] = useState<FitnessStore>(() => loadFitnessStore(uid));
  const [cameraPreviewOpen, setCameraPreviewOpen] = useState(false);
  const [subTab, setSubTab] = useState<FitnessSubTab>(() =>
    loadFitnessStore(uid).phaseMode === 'exam_control' ? 'diet' : 'home_workout'
  );
  const [waistInput, setWaistInput] = useState<string>(() => {
    const loaded = loadFitnessStore(uid);
    const last = loaded.waistHistory[loaded.waistHistory.length - 1];
    return last ? String(last.waistCm) : '';
  });
  const [savingsGoals, setSavingsGoals] = useState<SavingsGoal[]>([]);
  const [calcWeightKg, setCalcWeightKg] = useState(80);
  const [calcReps, setCalcReps] = useState(5);
  const [calcBarKg, setCalcBarKg] = useState(20);
  const [sleepMode, setSleepMode] = useState<'wake_from_sleep' | 'bedtime_for_wake'>('wake_from_sleep');
  const [sleepTimeInput, setSleepTimeInput] = useState('23:00');

  useEffect(() => {
    void api.getSavingsGoals().then((gs) => setSavingsGoals(Array.isArray(gs) ? gs.filter((g) => !(g as { deletedAt?: string | null }).deletedAt) : [])).catch(() => {});
  }, [uid]);

  // Reload user-scoped fitness & custom budget store whenever account changes
  useEffect(() => {
    const nextStore = loadFitnessStore(uid);
    setStore(nextStore);
    const lastWaist = nextStore.waistHistory[nextStore.waistHistory.length - 1];
    setWaistInput(lastWaist ? String(lastWaist.waistCm) : '');
  }, [uid]);

  const persistStore = (updater: (prev: FitnessStore) => FitnessStore) => {
    setStore((prev) => {
      const next = updater(prev);
      saveFitnessStore(uid, next);
      return next;
    });
  };

  // --- Workout Logger State ---
  const [workoutTitle, setWorkoutTitle] = useState(WORKOUT_TEMPLATES[0].title);
  const [workoutCategory, setWorkoutCategory] = useState<WorkoutCategory>(WORKOUT_TEMPLATES[0].category);
  const [workoutMinutes, setWorkoutMinutes] = useState<number>(WORKOUT_TEMPLATES[0].estimatedMinutes);
  const [exercises, setExercises] = useState<WorkoutExerciseEntry[]>(() =>
    WORKOUT_TEMPLATES[0].exercises.map((ex, i) => ({ id: `ex_${i}`, ...ex }))
  );

  // --- Rest Timer State ---
  const [restDuration, setRestDuration] = useState(90);
  const [restLeft, setRestLeft] = useState(90);
  const [restRunning, setRestRunning] = useState(false);

  useEffect(() => {
    if (!restRunning) return;
    const targetMs = Date.now() + restLeft * 1000;
    const id = window.setInterval(() => {
      const next = Math.max(0, Math.ceil((targetMs - Date.now()) / 1000));
      setRestLeft(next);
    }, 250);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restRunning]);

  useEffect(() => {
    if (!restRunning || restLeft > 0) return;
    setRestRunning(false);
    playAlertTone('chime', soundEnabled, soundVolume);
    showToast('Rest timer complete! Ready for your next set.', 'success');
  }, [restRunning, restLeft, soundEnabled, soundVolume, showToast]);

  // --- HIIT / Tabata Timer State ---
  const [hiitWorkSec, setHiitWorkSec] = useState(40);
  const [hiitRestSec, setHiitRestSec] = useState(20);
  const [hiitRounds, setHiitRounds] = useState(6);
  const [hiitPhase, setHiitPhase] = useState<'work' | 'rest'>('work');
  const [hiitRound, setHiitRound] = useState(1);
  const [hiitLeft, setHiitLeft] = useState(40);
  const [hiitRunning, setHiitRunning] = useState(false);
  const hiitStateRef = useRef({
    phase: hiitPhase,
    round: hiitRound,
    left: hiitLeft,
    workSec: hiitWorkSec,
    restSec: hiitRestSec,
    rounds: hiitRounds,
  });
  hiitStateRef.current = {
    phase: hiitPhase,
    round: hiitRound,
    left: hiitLeft,
    workSec: hiitWorkSec,
    restSec: hiitRestSec,
    rounds: hiitRounds,
  };
  const hiitLastTickMsRef = useRef<number | null>(null);
  const hiitCompletedAwardedRef = useRef(false);

  useEffect(() => {
    if (!hiitRunning) {
      hiitLastTickMsRef.current = null;
      return;
    }
    hiitLastTickMsRef.current = Date.now();
    hiitCompletedAwardedRef.current = false;

    const tick = () => {
      const lastMs = hiitLastTickMsRef.current ?? Date.now();
      const elapsedSec = Math.floor((Date.now() - lastMs) / 1000);
      if (elapsedSec <= 0) return;
      hiitLastTickMsRef.current = lastMs + elapsedSec * 1000;

      const cur = hiitStateRef.current;
      const res = advanceHiitByElapsedSeconds({
        phase: cur.phase,
        round: cur.round,
        leftSec: cur.left,
        workSec: cur.workSec,
        restSec: cur.restSec,
        totalRounds: cur.rounds,
        elapsedSec,
      });

      setHiitPhase(res.nextPhase);
      setHiitRound(res.nextRound);
      setHiitLeft(res.nextLeftSec);

      if (res.completed) {
        setHiitRunning(false);
        if (!hiitCompletedAwardedRef.current) {
          hiitCompletedAwardedRef.current = true;
          playTaskCompleteSound(soundEnabled, soundVolume);
          awardFitnessGamingBonus(uid, 2, 15);
          persistStore((s) => ({
            ...s,
            totalFitnessTokensEarned: s.totalFitnessTokensEarned + 2,
            totalBossDamageBoosted: s.totalBossDamageBoosted + 15,
          }));
          showToast('HIIT Session complete! +2 Arcade Tokens & +15 Boss Boost!', 'success');
        }
      } else if (res.phaseTransitions > 0) {
        playAlertTone(res.nextPhase === 'rest' ? 'bell' : 'chime', soundEnabled, soundVolume);
      }
    };

    const id = window.setInterval(tick, 250);
    const onVis = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [hiitRunning, soundEnabled, soundVolume, uid, showToast]);

  // --- Desk Stretch Guide State ---
  const [stretchIdx, setStretchIdx] = useState(0);
  const [stretchLeft, setStretchLeft] = useState(DESK_STRETCH_STEPS[0].durationSeconds);
  const [stretchRunning, setStretchRunning] = useState(false);
  const stretchStateRef = useRef({ idx: stretchIdx, left: stretchLeft });
  stretchStateRef.current = { idx: stretchIdx, left: stretchLeft };
  const stretchLastTickMsRef = useRef<number | null>(null);
  const stretchCompletedRef = useRef(false);

  useEffect(() => {
    if (!stretchRunning) {
      stretchLastTickMsRef.current = null;
      return;
    }
    stretchLastTickMsRef.current = Date.now();
    stretchCompletedRef.current = false;

    const tick = () => {
      const lastMs = stretchLastTickMsRef.current ?? Date.now();
      const elapsedSec = Math.floor((Date.now() - lastMs) / 1000);
      if (elapsedSec <= 0) return;
      stretchLastTickMsRef.current = lastMs + elapsedSec * 1000;

      const cur = stretchStateRef.current;
      const res = advanceStretchByElapsedSeconds({
        stepIdx: cur.idx,
        leftSec: cur.left,
        stepDurations: DESK_STRETCH_STEPS.map((s) => s.durationSeconds),
        elapsedSec,
      });

      setStretchIdx(res.nextIdx);
      setStretchLeft(res.nextLeftSec);

      if (res.completed) {
        setStretchRunning(false);
        if (!stretchCompletedRef.current) {
          stretchCompletedRef.current = true;
          playTaskCompleteSound(soundEnabled, soundVolume);
          showToast('Desk-stretch break complete! Posture & eyes refreshed.', 'success');
        }
      } else if (res.stepTransitions > 0) {
        playClickSound(soundEnabled, soundVolume);
      }
    };

    const id = window.setInterval(tick, 250);
    const onVis = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [stretchRunning, soundEnabled, soundVolume, showToast]);

  // --- Derived Metrics ---
  const todayLog = store.dailyLogs[todayStr] || {
    date: todayStr,
    waterMl: 0,
    steps: 0,
    sleepHours: 0,
  };
  const prMap = useMemo(() => computeExercisePrMap(store.workouts), [store.workouts]);
  const hydrationStreak = useMemo(
    () => computeHydrationStreak(store.dailyLogs, todayStr, store.profile.waterTargetMl),
    [store.dailyLogs, todayStr, store.profile.waterTargetMl]
  );
  const last7Days = useMemo(
    () => getLast7DaysHealthLogs(store.dailyLogs, todayStr),
    [store.dailyLogs, todayStr]
  );
  const bodyMetrics = useMemo(() => computeBodyMetrics(store.profile), [store.profile]);
  const plateCalc = useMemo(
    () => computeOneRepMaxAndPlates({ weightKg: calcWeightKg, reps: calcReps, barKg: calcBarKg }),
    [calcWeightKg, calcReps, calcBarKg]
  );
  const sleepCycles = useMemo(
    () => computeSleepCycles({ mode: sleepMode, timeHHMM: sleepTimeInput }),
    [sleepMode, sleepTimeInput]
  );
  const homeGear = useMemo(() => getUnlockedHomeFitnessGear(store), [store]);

  const [stepsInput, setStepsInput] = useState<string>(() => String(todayLog.steps || ''));
  const [sleepInput, setSleepInput] = useState<string>(() => String(todayLog.sleepHours || ''));
  const [heightDraft, setHeightDraft] = useState<string>(() => String(store.profile.heightCm || 170));
  const [weightDraft, setWeightDraft] = useState<string>(() => String(store.profile.weightKg || 65));
  const [ageDraft, setAgeDraft] = useState<string>(() => String(store.profile.age || 22));

  useEffect(() => {
    setStepsInput(todayLog.steps ? String(todayLog.steps) : '');
    setSleepInput(todayLog.sleepHours ? String(todayLog.sleepHours) : '');
  }, [todayStr, todayLog.steps, todayLog.sleepHours]);

  useEffect(() => {
    setHeightDraft(String(store.profile.heightCm || 170));
    setWeightDraft(String(store.profile.weightKg || 65));
    setAgeDraft(String(store.profile.age || 22));
  }, [store.profile.heightCm, store.profile.weightKg, store.profile.age]);

  const handleApplyTemplate = (tplId: string) => {
    const tpl = WORKOUT_TEMPLATES.find((t) => t.id === tplId);
    if (!tpl) return;
    setWorkoutTitle(tpl.title);
    setWorkoutCategory(tpl.category);
    setWorkoutMinutes(tpl.estimatedMinutes);
    setExercises(tpl.exercises.map((ex, idx) => ({ id: `ex_${Date.now()}_${idx}`, ...ex })));
  };

  const handleLogWorkout = (e: React.FormEvent) => {
    e.preventDefault();
    const validExercises = exercises.filter((ex) => ex.name.trim() && ex.sets > 0 && ex.reps > 0);
    if (!workoutTitle.trim() || validExercises.length === 0) {
      showToast('Add a workout title and at least one valid exercise.', 'error');
      return;
    }

    const prsBroken = detectNewPrs(store.workouts, validExercises);
    const newLog: WorkoutLog = {
      id: `wk_${Date.now().toString(36)}`,
      date: todayStr,
      title: workoutTitle.trim(),
      category: workoutCategory,
      durationMinutes: Math.max(5, Number(workoutMinutes) || 30),
      exercises: validExercises,
      prsBroken,
      createdAt: new Date().toISOString(),
    };

    const tokenReward = prsBroken.length > 0 ? 5 : 3;
    const bossBoost = prsBroken.length > 0 ? 30 : 20;
    awardFitnessGamingBonus(uid, tokenReward, bossBoost);

    persistStore((prev) => ({
      ...prev,
      workouts: [newLog, ...prev.workouts],
      totalFitnessTokensEarned: prev.totalFitnessTokensEarned + tokenReward,
      totalBossDamageBoosted: prev.totalBossDamageBoosted + bossBoost,
    }));

    playTaskCompleteSound(soundEnabled, soundVolume);
    if (store.sweatEquity.enabled && store.sweatEquity.targetGoalId) {
      const targetGoal = savingsGoals.find((g) => g.id === store.sweatEquity.targetGoalId);
      if (targetGoal) {
        const reward = Math.max(100, store.sweatEquity.rewardPaise || 5000);
        void api
          .updateSavingsGoal(targetGoal.id, { savedPaise: targetGoal.savedPaise + reward })
          .then((updated) => {
            setSavingsGoals((prev) => prev.map((g) => (g.id === updated.id ? updated : g)));
            showToast(
              `💪 Sweat Equity: +${formatCurrency(reward, currency)} added to "${targetGoal.title}"!`,
              'success'
            );
          })
          .catch(() => {});
      }
    }
    if (prsBroken.length > 0) {
      showToast(
        `🔥 New PR on ${prsBroken.join(', ')}! +${tokenReward} Arcade Tokens & +${bossBoost} Boss Boost!`,
        'success'
      );
    } else {
      showToast(
        `Workout logged! +${tokenReward} Arcade Tokens & +${bossBoost} Boss Boost!`,
        'success'
      );
    }
  };

  const handleAddWater = (deltaMl: number) => {
    playClickSound(soundEnabled, soundVolume);
    let newlyHitTarget = false;
    persistStore((prev) => {
      const curr = prev.dailyLogs[todayStr] || { date: todayStr, waterMl: 0, steps: 0, sleepHours: 0 };
      const nextWater = Math.max(0, curr.waterMl + deltaMl);
      const hitTarget = nextWater >= prev.profile.waterTargetMl && !curr.waterRewarded;
      if (hitTarget) newlyHitTarget = true;
      return {
        ...prev,
        dailyLogs: {
          ...prev.dailyLogs,
          [todayStr]: {
            ...curr,
            waterMl: nextWater,
            waterRewarded: curr.waterRewarded || hitTarget,
          },
        },
        totalFitnessTokensEarned: prev.totalFitnessTokensEarned + (hitTarget ? 2 : 0),
        totalBossDamageBoosted: prev.totalBossDamageBoosted + (hitTarget ? 10 : 0),
      };
    });

    if (newlyHitTarget) {
      awardFitnessGamingBonus(uid, 2, 10);
      playTaskCompleteSound(soundEnabled, soundVolume);
      showToast('💧 Daily hydration goal reached! +2 Arcade Tokens & +10 Boss Boost!', 'success');
    }
  };

  const handleSaveStepsAndSleep = (e: React.FormEvent) => {
    e.preventDefault();
    const steps = Math.max(0, Math.round(Number(stepsInput) || 0));
    const sleepHours = Math.max(0, Math.min(24, Number(sleepInput) || 0));
    let newlyHitSteps = false;

    persistStore((prev) => {
      const curr = prev.dailyLogs[todayStr] || { date: todayStr, waterMl: 0, steps: 0, sleepHours: 0 };
      const hitSteps = steps >= prev.profile.stepsTarget && !curr.stepsRewarded;
      if (hitSteps) newlyHitSteps = true;
      return {
        ...prev,
        dailyLogs: {
          ...prev.dailyLogs,
          [todayStr]: {
            ...curr,
            steps,
            sleepHours,
            stepsRewarded: curr.stepsRewarded || hitSteps,
          },
        },
        totalFitnessTokensEarned: prev.totalFitnessTokensEarned + (hitSteps ? 2 : 0),
        totalBossDamageBoosted: prev.totalBossDamageBoosted + (hitSteps ? 10 : 0),
      };
    });

    if (newlyHitSteps) {
      awardFitnessGamingBonus(uid, 2, 10);
      playTaskCompleteSound(soundEnabled, soundVolume);
      showToast('👟 Daily steps target hit! +2 Arcade Tokens & +10 Boss Boost!', 'success');
    } else {
      showToast('Daily steps & sleep updated!', 'success');
    }
  };

  const handleLogWeight = () => {
    const w = Math.max(20, Number(store.profile.weightKg) || 68);
    const parsedWaist = Number(waistInput);
    const hasValidWaist = Number.isFinite(parsedWaist) && parsedWaist >= 45 && parsedWaist <= 200;
    persistStore((prev) => {
      const filteredWeight = prev.weightHistory.filter((item) => item.date !== todayStr);
      const nextWeight = [...filteredWeight, { date: todayStr, weightKg: w }].sort((a, b) =>
        a.date.localeCompare(b.date)
      );
      let nextWaist = prev.waistHistory;
      if (hasValidWaist) {
        const filteredWaist = prev.waistHistory.filter((item) => item.date !== todayStr);
        nextWaist = [...filteredWaist, { date: todayStr, waistCm: Math.round(parsedWaist * 10) / 10 }].sort((a, b) =>
          a.date.localeCompare(b.date)
        );
      }
      return { ...prev, weightHistory: nextWeight, waistHistory: nextWaist };
    });
    showToast(
      hasValidWaist
        ? `Weekly check-in saved: ${w} kg • Waist ${Math.round(parsedWaist * 10) / 10} cm`
        : `Weekly check-in saved: ${w} kg`,
      'success'
    );
  };

  const waterPct = Math.min(100, Math.round((todayLog.waterMl / Math.max(500, store.profile.waterTargetMl)) * 100));
  const stepsPct = Math.min(100, Math.round((todayLog.steps / Math.max(1000, store.profile.stepsTarget)) * 100));
  const visibleWorkoutTemplates = useMemo(
    () => (store.forearmSafeMode ? WORKOUT_TEMPLATES.filter((t) => t.forearmSafe) : WORKOUT_TEMPLATES),
    [store.forearmSafeMode]
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <ThemeCard className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0">
              <Dumbbell className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl font-bold text-[var(--ff-text-primary)]">Fitness &amp; Health Hub</h1>
                <ThemeBadge tone="success">Zero-AI Deterministic</ThemeBadge>
              </div>
              <p className="text-xs text-[var(--ff-text-muted)]">
                Indian Budget Diet, Forearm-Safe Workouts, PRs, Hydration, Waist &amp; Weekly Check-ins
              </p>
            </div>
          </div>

          <ThemeSegmentedControl<FitnessSubTab>
            ariaLabel="Fitness Hub Sections"
            value={subTab}
            onChange={setSubTab}
            wrap
            options={[
              { id: 'system', label: 'THE SYSTEM' },
              { id: 'diet', label: 'Diet & ₹ Budget' },
              { id: 'home_workout', label: 'Home (No Gear)' },
              { id: 'workouts', label: 'Gym & PRs' },
              { id: 'hiit', label: 'HIIT & Stretch' },
              { id: 'daily', label: 'Water & Steps' },
              { id: 'body', label: 'Body & Macros' },
            ]}
          />
        </div>

        {/* Phase Mode & Forearm-Safe Injury Filter Strip */}
        <div className="pt-3 border-t border-[var(--ff-border-color)] flex flex-wrap items-center justify-between gap-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                persistStore((s) => ({ ...s, phaseMode: 'exam_control' }));
                setSubTab('diet');
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-semibold border transition-colors ${
                store.phaseMode === 'exam_control'
                  ? 'bg-indigo-500/15 border-indigo-400/50 text-indigo-300'
                  : 'bg-[var(--ff-surface-muted)] border-[var(--ff-border-color)] text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)]'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Exam Mode (Food Control)</span>
            </button>
            <button
              type="button"
              onClick={() => persistStore((s) => ({ ...s, phaseMode: 'transformation' }))}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-semibold border transition-colors ${
                store.phaseMode === 'transformation'
                  ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-300'
                  : 'bg-[var(--ff-surface-muted)] border-[var(--ff-border-color)] text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)]'
              }`}
            >
              <Flame className="w-3.5 h-3.5" />
              <span>Transformation Mode (Jan+)</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setCameraPreviewOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-semibold border bg-sky-500/15 border-sky-400/40 text-sky-300 hover:bg-sky-500/25 transition-colors cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>Full-Body Camera Workout</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const nextSafe = !store.forearmSafeMode;
                persistStore((s) => ({ ...s, forearmSafeMode: nextSafe }));
                showToast(
                  nextSafe
                    ? 'Forearm-Safe Filter ON — neutral-grip templates & wrist warnings active.'
                    : 'Forearm-Safe Filter OFF — all standard gym templates visible.',
                  'info'
                );
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-semibold border transition-colors ${
                store.forearmSafeMode
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
                  : 'bg-[var(--ff-surface-muted)] border-[var(--ff-border-color)] text-[var(--ff-text-muted)]'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Forearm-Safe Filter: {store.forearmSafeMode ? 'ON' : 'OFF'}</span>
            </button>
          </div>
        </div>

        {store.phaseMode === 'exam_control' && (
          <div className="px-3 py-2 rounded-xl bg-indigo-500/10 border border-indigo-500/25 text-[11px] text-indigo-200 flex flex-wrap items-center justify-between gap-2">
            <span>
              <strong>Exam Mode Active:</strong> Zero mandatory gym pressure. Focus on ₹{store.dailyFoodBudgetInr}/day food control, hydration &amp; 2-min desk stretches between study blocks.
            </span>
            <button
              type="button"
              onClick={() => setSubTab('hiit')}
              className="font-bold underline hover:opacity-80 shrink-0"
            >
              2-min Desk Stretch →
            </button>
          </div>
        )}
      </ThemeCard>

      {/* TAB: DIET & ₹ BUDGET */}
      {subTab === 'system' && (
        <HealthSystemHub
          uid={uid}
          fitnessStore={store}
          persistFitnessStore={persistStore}
          onNavigateFitnessTab={(tab) => setSubTab(tab)}
        />
      )}

      {subTab === 'diet' && (
        <NutritionBudgetTab
          store={store}
          todayStr={todayStr}
          userLabel={firebaseUser?.displayName || user?.name || 'Guest'}
          targetCalories={bodyMetrics.targetCalories}
          targetProteinGrams={bodyMetrics.proteinGrams}
          onUpdateStore={persistStore}
          onShowToast={showToast}
          onFinanceSynced={triggerRefresh}
        />
      )}

      {/* TAB 0: ZERO-EQUIPMENT HOME WORKOUT HUB */}
      {subTab === 'home_workout' && <HomeWorkoutHubView />}

      {/* Top KPI Strip (shown on Gym / HIIT / Water / Body tabs; Diet & Home tabs have their own Hero KPIs) */}
      {subTab !== 'home_workout' && subTab !== 'diet' && (
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <ThemeCard className="p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-[var(--ff-text-muted)]">
            <span>Hydration Today</span>
            <Droplets className="w-4 h-4 text-sky-400" />
          </div>
          <div className="text-xl font-bold font-mono text-[var(--ff-text-primary)]">
            {(todayLog.waterMl / 1000).toFixed(2)}L / {(store.profile.waterTargetMl / 1000).toFixed(1)}L
          </div>
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-sky-400 font-semibold">{waterPct}% • {hydrationStreak}d streak</span>
            <button
              type="button"
              onClick={() => handleAddWater(250)}
              className="px-2 py-0.5 rounded-md bg-sky-500/20 text-sky-300 font-semibold hover:bg-sky-500/30"
            >
              +250ml
            </button>
          </div>
        </ThemeCard>

        <ThemeCard className="p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-[var(--ff-text-muted)]">
            <span>Daily Steps</span>
            <Footprints className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-xl font-bold font-mono text-[var(--ff-text-primary)]">
            {todayLog.steps.toLocaleString()}
          </div>
          <div className="text-[11px] text-[var(--ff-text-muted)]">
            {stepsPct}% of {store.profile.stepsTarget.toLocaleString()} goal
          </div>
        </ThemeCard>

        <ThemeCard className="p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-[var(--ff-text-muted)]">
            <span>Sleep &amp; Recovery</span>
            <Moon className="w-4 h-4 text-indigo-400" />
          </div>
          <div className="text-xl font-bold font-mono text-[var(--ff-text-primary)]">
            {todayLog.sleepHours ? `${todayLog.sleepHours} hrs` : '—'}
          </div>
          <div className="text-[11px] text-[var(--ff-text-muted)]">
            BMI {bodyMetrics.bmi} ({bodyMetrics.bmiCategory})
          </div>
        </ThemeCard>

        <ThemeCard className="p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-[var(--ff-text-muted)]">
            <span>Gaming Boost</span>
            <Trophy className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-xl font-bold font-mono text-amber-400">
            🪙 +{store.totalFitnessTokensEarned}
          </div>
          <div className="text-[11px] text-[var(--ff-text-muted)]">
            {store.workouts.length} workouts • +{store.totalBossDamageBoosted} Boss pts
          </div>
        </ThemeCard>
      </div>
      )}

      {/* TAB 1: WORKOUTS & PR LOGGER + REST TIMER */}
      {subTab === 'workouts' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <ThemeCard className="lg:col-span-2 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[var(--ff-text-primary)] flex items-center gap-2">
                <Dumbbell className="w-4 h-4 text-emerald-400" />
                Workout &amp; PR Logger
              </h2>
              <div className="flex flex-wrap gap-1.5">
                {visibleWorkoutTemplates.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => handleApplyTemplate(tpl.id)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                      tpl.forearmSafe
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400 hover:border-emerald-400'
                        : 'bg-[var(--ff-surface-muted)] border-[var(--ff-border-color)] text-[var(--ff-text-secondary)] hover:text-[var(--ff-text-primary)] hover:border-[var(--ff-accent)]'
                    }`}
                  >
                    {tpl.forearmSafe && <ShieldCheck className="w-3 h-3" />}
                    <span>{tpl.shortLabel || tpl.category.toUpperCase()}</span>
                  </button>
                ))}
              </div>
            </div>

            <form onSubmit={handleLogWorkout} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={workoutTitle}
                  onChange={(e) => setWorkoutTitle(e.target.value)}
                  placeholder="Workout title..."
                  className="sm:col-span-2 px-3 py-2 text-xs rounded-xl bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)] focus:outline-none"
                />
                <input
                  type="number"
                  min={5}
                  max={240}
                  value={workoutMinutes}
                  onChange={(e) => setWorkoutMinutes(Number(e.target.value))}
                  className="px-3 py-2 text-xs rounded-xl bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)] focus:outline-none"
                  aria-label="Duration in minutes"
                />
              </div>

              <div className="space-y-2.5">
                {exercises.map((ex, idx) => {
                  const risk = store.forearmSafeMode ? getForearmRiskWarning(ex.name) : null;
                  return (
                    <div key={ex.id} className="space-y-1">
                      <div className="grid grid-cols-6 sm:grid-cols-12 gap-2 items-center">
                        <input
                          type="text"
                          value={ex.name}
                          onChange={(e) =>
                            setExercises((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item))
                            )
                          }
                          placeholder="Exercise"
                          className="col-span-5 sm:col-span-5 px-2.5 py-1.5 text-xs rounded-lg bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                        />
                        <button
                          type="button"
                          onClick={() => setExercises((prev) => prev.filter((_, i) => i !== idx))}
                          className="col-span-1 sm:order-last text-[var(--ff-text-muted)] hover:text-rose-400 flex justify-center p-1"
                          aria-label="Remove exercise"
                        >
                          <Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                        </button>
                        <input
                          type="number"
                          min={1}
                          value={ex.sets}
                          onChange={(e) =>
                            setExercises((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, sets: Number(e.target.value) } : item))
                            )
                          }
                          placeholder="Sets"
                          className="col-span-2 px-2.5 py-1.5 text-xs rounded-lg bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                          aria-label="Sets"
                        />
                        <input
                          type="number"
                          min={1}
                          value={ex.reps}
                          onChange={(e) =>
                            setExercises((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, reps: Number(e.target.value) } : item))
                            )
                          }
                          placeholder="Reps"
                          className="col-span-2 px-2.5 py-1.5 text-xs rounded-lg bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                          aria-label="Reps"
                        />
                        <input
                          type="number"
                          min={0}
                          step={0.5}
                          value={ex.weightKg}
                          onChange={(e) =>
                            setExercises((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, weightKg: Number(e.target.value) } : item))
                            )
                          }
                          placeholder="kg"
                          className="col-span-2 px-2.5 py-1.5 text-xs rounded-lg bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                          aria-label="Weight in kg"
                        />
                      </div>
                      {risk && (
                        <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-300">
                          <span className="inline-flex items-center gap-1">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            <span>{risk.warning}</span>
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setExercises((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, name: risk.safeAlternative } : item
                                )
                              )
                            }
                            className="font-bold underline text-emerald-300 hover:text-emerald-200"
                          >
                            Swap → {risk.safeAlternative}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <ThemeButton
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="whitespace-nowrap shrink-0"
                  onClick={() =>
                    setExercises((prev) => [
                      ...prev,
                      { id: `ex_${Date.now()}`, name: '', sets: 3, reps: 10, weightKg: 0 },
                    ])
                  }
                >
                  <Plus className="w-3.5 h-3.5 mr-1 shrink-0" /> Add Exercise
                </ThemeButton>

                <ThemeButton type="submit" variant="primary" size="sm" className="whitespace-nowrap shrink-0">
                  Log Workout (+3 🪙)
                </ThemeButton>
              </div>
            </form>
          </ThemeCard>

          <div className="space-y-4">
            {/* Rest Timer */}
            <ThemeCard className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
                  <Timer className="w-4 h-4 text-sky-400" /> Set Rest Timer
                </h3>
                <div className="flex gap-1">
                  {[60, 90, 120].map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => {
                        setRestDuration(sec);
                        setRestLeft(sec);
                        setRestRunning(false);
                      }}
                      className={`px-2 py-0.5 text-[11px] font-mono rounded-md border ${
                        restDuration === sec
                          ? 'bg-[var(--ff-accent-soft)] border-[var(--ff-accent-border)] text-[var(--ff-accent-text)]'
                          : 'border-[var(--ff-border-color)] text-[var(--ff-text-muted)]'
                      }`}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>
              </div>
              <div className="text-3xl font-bold font-mono text-center py-2 text-[var(--ff-text-primary)]">
                {String(Math.floor(restLeft / 60)).padStart(2, '0')}:{String(restLeft % 60).padStart(2, '0')}
              </div>
              <div className="flex justify-center gap-2">
                <ThemeButton
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    if (restLeft === 0) setRestLeft(restDuration);
                    setRestRunning((v) => !v);
                  }}
                >
                  {restRunning ? <Pause className="w-3.5 h-3.5 mr-1" /> : <Play className="w-3.5 h-3.5 mr-1" />}
                  {restRunning ? 'Pause' : 'Start Rest'}
                </ThemeButton>
                <ThemeButton
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setRestRunning(false);
                    setRestLeft(restDuration);
                  }}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </ThemeButton>
              </div>
            </ThemeCard>

            {/* Personal Records & Recent Logs */}
            <ThemeCard className="space-y-3">
              <h3 className="text-sm font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
                <Award className="w-4 h-4 text-amber-400" /> All-Time PRs
              </h3>
              {Object.keys(prMap).length === 0 ? (
                <p className="text-xs text-[var(--ff-text-muted)]">Log your first workout to track Personal Records.</p>
              ) : (
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {Object.entries(prMap).slice(0, 8).map(([name, pr]) => (
                    <div
                      key={name}
                      className="flex items-center justify-between text-xs px-2.5 py-1.5 rounded-lg bg-[var(--ff-surface-muted)]"
                    >
                      <span className="capitalize font-medium text-[var(--ff-text-primary)] truncate">{name}</span>
                      <span className="font-mono text-amber-400 font-bold shrink-0">
                        {pr.bestHoldSeconds && pr.bestHoldSeconds > 0 && pr.bestWeightKg === 0 && pr.bestReps === 0
                          ? `${pr.bestHoldSeconds} sec`
                          : pr.bestWeightKg > 0
                          ? `${pr.bestWeightKg}kg × ${pr.bestReps}`
                          : `${pr.bestReps} reps`}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </ThemeCard>

            {/* 1RM & Visual Barbell Plate Calculator */}
            <ThemeCard className="space-y-3">
              <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">1RM &amp; Barbell Plate Calc</h3>
              <div className="grid grid-cols-3 gap-2 text-xs">
                <label className="space-y-1">
                  <span className="text-[10px] text-[var(--ff-text-muted)]">Weight (kg)</span>
                  <input
                    type="number"
                    min={0}
                    step={2.5}
                    value={calcWeightKg}
                    onChange={(e) => setCalcWeightKg(Number(e.target.value) || 0)}
                    className="w-full px-2 py-1.5 rounded-lg bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10px] text-[var(--ff-text-muted)]">Reps</span>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={calcReps}
                    onChange={(e) => setCalcReps(Number(e.target.value) || 1)}
                    className="w-full px-2 py-1.5 rounded-lg bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10px] text-[var(--ff-text-muted)]">Bar (kg)</span>
                  <input
                    type="number"
                    min={0}
                    value={calcBarKg}
                    onChange={(e) => setCalcBarKg(Number(e.target.value) || 0)}
                    className="w-full px-2 py-1.5 rounded-lg bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                  />
                </label>
              </div>
              <div className="flex items-center justify-between text-xs px-2.5 py-2 rounded-lg bg-[var(--ff-surface-muted)]">
                <span>Est. 1RM (Epley): <strong className="text-emerald-400 font-mono">{plateCalc.epley1Rm} kg</strong></span>
                <span className="text-[11px] text-[var(--ff-text-muted)]">Per side: {plateCalc.perSideKg} kg</span>
              </div>
              {/* Visual Barbell */}
              <div className="flex items-center justify-center gap-1 py-2">
                {[...plateCalc.platesPerSide].reverse().map((p, i) => (
                  <div
                    key={`l-${i}`}
                    className="px-1.5 py-2 rounded bg-sky-500/30 border border-sky-400/50 text-[9px] font-mono font-bold text-sky-200"
                    style={{ height: `${Math.min(44, 18 + p * 1.1)}px` }}
                    title={`${p} kg`}
                  >
                    {p}
                  </div>
                ))}
                <div className="h-2 w-16 bg-slate-400 rounded-full" title={`${calcBarKg} kg bar`} />
                {plateCalc.platesPerSide.map((p, i) => (
                  <div
                    key={`r-${i}`}
                    className="px-1.5 py-2 rounded bg-sky-500/30 border border-sky-400/50 text-[9px] font-mono font-bold text-sky-200"
                    style={{ height: `${Math.min(44, 18 + p * 1.1)}px` }}
                    title={`${p} kg`}
                  >
                    {p}
                  </div>
                ))}
              </div>
            </ThemeCard>

            {/* Sweat Equity & 3D Home Gear */}
            <ThemeCard className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">Sweat Equity &amp; 3D Gear</h3>
                <label className="flex items-center gap-1.5 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={store.sweatEquity.enabled}
                    onChange={(e) =>
                      persistStore((s) => ({
                        ...s,
                        sweatEquity: { ...s.sweatEquity, enabled: e.target.checked },
                      }))
                    }
                  />
                  <span>Auto-Save {formatCurrency(store.sweatEquity.rewardPaise, currency)}</span>
                </label>
              </div>
              {store.sweatEquity.enabled && (
                <select
                  value={store.sweatEquity.targetGoalId || ''}
                  onChange={(e) =>
                    persistStore((s) => ({
                      ...s,
                      sweatEquity: { ...s.sweatEquity, targetGoalId: e.target.value || null },
                    }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                >
                  <option value="">Select target Savings Goal...</option>
                  {savingsGoals.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.title} ({formatCurrency(g.savedPaise, currency)} / {formatCurrency(g.targetPaise, currency)})
                    </option>
                  ))}
                </select>
              )}
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                <ThemeBadge tone={homeGear.yogaMat ? 'success' : 'neutral'}>
                  {homeGear.yogaMat ? '✓' : '🔒'} 3D Yoga Mat (1 wk)
                </ThemeBadge>
                <ThemeBadge tone={homeGear.proteinShaker ? 'success' : 'neutral'}>
                  {homeGear.proteinShaker ? '✓' : '🔒'} 3D Shaker (Water Goal)
                </ThemeBadge>
                <ThemeBadge tone={homeGear.dumbbellRack ? 'success' : 'neutral'}>
                  {homeGear.dumbbellRack ? '✓' : '🔒'} 3D Dumbbells (3 wks)
                </ThemeBadge>
              </div>
            </ThemeCard>
          </div>
        </div>
      )}

      {/* TAB 2: HIIT / TABATA & DESK STRETCH */}
      {subTab === 'hiit' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <ThemeCard className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[var(--ff-text-primary)] flex items-center gap-2">
                <Flame className="w-4 h-4 text-rose-400" /> HIIT / Tabata Interval Timer
              </h2>
              <div className="flex gap-1.5">
                {[
                  { label: 'Tabata 20/10', w: 20, r: 10, n: 8 },
                  { label: 'HIIT 40/20', w: 40, r: 20, n: 6 },
                  { label: 'Cardio 30/15', w: 30, r: 15, n: 8 },
                ].map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => {
                      setHiitRunning(false);
                      setHiitWorkSec(p.w);
                      setHiitRestSec(p.r);
                      setHiitRounds(p.n);
                      setHiitPhase('work');
                      setHiitRound(1);
                      setHiitLeft(p.w);
                    }}
                    className="px-2 py-1 rounded-lg text-[10px] font-semibold bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-[var(--ff-text-secondary)]"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 text-xs">
              <label className="space-y-1">
                <span className="text-[11px] text-[var(--ff-text-muted)]">Work (s)</span>
                <input
                  type="number"
                  min={5}
                  value={hiitWorkSec}
                  onChange={(e) => setHiitWorkSec(Math.max(5, Number(e.target.value)))}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-[var(--ff-text-muted)]">Rest (s)</span>
                <input
                  type="number"
                  min={5}
                  value={hiitRestSec}
                  onChange={(e) => setHiitRestSec(Math.max(5, Number(e.target.value)))}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-[var(--ff-text-muted)]">Rounds</span>
                <input
                  type="number"
                  min={1}
                  value={hiitRounds}
                  onChange={(e) => setHiitRounds(Math.max(1, Number(e.target.value)))}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                />
              </label>
            </div>

            <div className="p-5 rounded-2xl bg-[var(--ff-surface-muted)] text-center space-y-1">
              <ThemeBadge tone={hiitPhase === 'work' ? 'danger' : 'success'}>
                {hiitPhase === 'work' ? 'WORK INTERVAL' : 'REST INTERVAL'} • Round {hiitRound}/{hiitRounds}
              </ThemeBadge>
              <div className="text-4xl font-bold font-mono text-[var(--ff-text-primary)] pt-1">
                {String(hiitLeft).padStart(2, '0')}s
              </div>
            </div>

            <div className="flex justify-center gap-2">
              <ThemeButton
                variant="primary"
                size="sm"
                onClick={() => {
                  if (hiitLeft === 0) {
                    setHiitPhase('work');
                    setHiitRound(1);
                    setHiitLeft(hiitWorkSec);
                  }
                  setHiitRunning((v) => !v);
                }}
              >
                {hiitRunning ? 'Pause' : 'Start HIIT'}
              </ThemeButton>
              <ThemeButton
                variant="secondary"
                size="sm"
                onClick={() => {
                  setHiitRunning(false);
                  setHiitPhase('work');
                  setHiitRound(1);
                  setHiitLeft(hiitWorkSec);
                }}
              >
                Reset
              </ThemeButton>
            </div>
          </ThemeCard>

          <ThemeCard className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[var(--ff-text-primary)] flex items-center gap-2">
                <Activity className="w-4 h-4 text-emerald-400" /> Pomodoro Desk-Stretch Break (2 min)
              </h2>
              <span className="text-xs font-mono text-emerald-400 font-bold">{stretchLeft}s</span>
            </div>

            <div className="space-y-2">
              {DESK_STRETCH_STEPS.map((step, i) => {
                const active = i === stretchIdx;
                return (
                  <button
                    key={step.id}
                    type="button"
                    onClick={() => {
                      setStretchRunning(false);
                      setStretchIdx(i);
                      setStretchLeft(step.durationSeconds);
                    }}
                    className={`w-full text-left p-3 rounded-xl border transition-colors ${
                      active
                        ? 'bg-emerald-500/10 border-emerald-500/40'
                        : 'bg-[var(--ff-surface-muted)] border-[var(--ff-border-color)]'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs font-bold text-[var(--ff-text-primary)]">
                      <span>{i + 1}. {step.title}</span>
                      <span className="font-mono text-[11px] text-[var(--ff-text-muted)]">{step.durationSeconds}s</span>
                    </div>
                    <p className="text-[11px] text-[var(--ff-text-muted)] mt-1">{step.instruction}</p>
                  </button>
                );
              })}
            </div>

            <div className="flex justify-center gap-2">
              <ThemeButton
                variant="primary"
                size="sm"
                onClick={() => setStretchRunning((v) => !v)}
              >
                {stretchRunning ? 'Pause Break' : 'Start Guided Stretch'}
              </ThemeButton>
              <ThemeButton
                variant="secondary"
                size="sm"
                onClick={() => {
                  setStretchRunning(false);
                  setStretchIdx(0);
                  setStretchLeft(DESK_STRETCH_STEPS[0].durationSeconds);
                }}
              >
                Reset
              </ThemeButton>
            </div>
          </ThemeCard>
        </div>
      )}

      {/* TAB 3: WATER, STEPS & SLEEP */}
      {subTab === 'daily' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <ThemeCard className="space-y-4">
            <h2 className="text-sm font-bold text-[var(--ff-text-primary)] flex items-center gap-2">
              <Droplets className="w-4 h-4 text-sky-400" /> Hydration &amp; Daily Health Log
            </h2>
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--ff-text-muted)]">Water Intake</span>
                <span className="font-mono font-bold text-sky-400">
                  {todayLog.waterMl} ml / {store.profile.waterTargetMl} ml
                </span>
              </div>
              <div className="w-full h-3 rounded-full bg-[var(--ff-surface-muted)] overflow-hidden">
                <div
                  className="h-full bg-sky-500 transition-all"
                  style={{ width: `${waterPct}%` }}
                />
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <ThemeButton size="sm" variant="primary" onClick={() => handleAddWater(250)}>
                  +250 ml
                </ThemeButton>
                <ThemeButton size="sm" variant="secondary" onClick={() => handleAddWater(500)}>
                  +500 ml
                </ThemeButton>
                <ThemeButton size="sm" variant="secondary" onClick={() => handleAddWater(-250)}>
                  -250 ml
                </ThemeButton>
              </div>
            </div>

            <form onSubmit={handleSaveStepsAndSleep} className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-[var(--ff-border-color)]">
              <label className="space-y-1 text-xs">
                <span className="text-[var(--ff-text-muted)]">Steps Today</span>
                <input
                  type="number"
                  min={0}
                  value={stepsInput}
                  onChange={(e) => setStepsInput(e.target.value)}
                  placeholder="e.g. 8500"
                  className="w-full px-3 py-2 rounded-xl bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="text-[var(--ff-text-muted)]">Sleep (hours)</span>
                <input
                  type="number"
                  min={0}
                  max={24}
                  step={0.5}
                  value={sleepInput}
                  onChange={(e) => setSleepInput(e.target.value)}
                  placeholder="e.g. 7.5"
                  className="w-full px-3 py-2 rounded-xl bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                />
              </label>
              <div className="sm:col-span-2 flex justify-end">
                <ThemeButton type="submit" size="sm" variant="primary">
                  Save Steps &amp; Sleep
                </ThemeButton>
              </div>
            </form>
          </ThemeCard>

          <ThemeCard className="space-y-3">
            <h2 className="text-sm font-bold text-[var(--ff-text-primary)]">7-Day Consistency Trend</h2>
            <div className="space-y-2">
              {last7Days.map((d) => (
                <div
                  key={d.date}
                  className="flex items-center justify-between text-xs px-3 py-2 rounded-xl bg-[var(--ff-surface-muted)]"
                >
                  <span className="font-mono text-[var(--ff-text-muted)]">{d.date.slice(5)}</span>
                  <span className="text-sky-400 font-mono">{(d.waterMl / 1000).toFixed(2)}L</span>
                  <span className="text-emerald-400 font-mono">{d.steps.toLocaleString()} steps</span>
                  <span className="text-indigo-400 font-mono">{d.sleepHours}h sleep</span>
                </div>
              ))}
            </div>

            {/* 90-Minute Sleep Cycle Calculator */}
            <div className="pt-3 border-t border-[var(--ff-border-color)] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
                  <Moon className="w-3.5 h-3.5 text-indigo-400" /> 90-Min Sleep Cycle Planner
                </h3>
                <div className="flex items-center gap-1.5 text-[11px]">
                  <select
                    value={sleepMode}
                    onChange={(e) => setSleepMode(e.target.value as 'wake_from_sleep' | 'bedtime_for_wake')}
                    className="px-2 py-1 rounded-lg bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                  >
                    <option value="wake_from_sleep">Sleep at → Wake</option>
                    <option value="bedtime_for_wake">Wake at → Sleep</option>
                  </select>
                  <input
                    type="time"
                    value={sleepTimeInput}
                    onChange={(e) => setSleepTimeInput(e.target.value)}
                    className="px-2 py-1 rounded-lg bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {sleepCycles.map((c) => (
                  <div
                    key={c.cycles}
                    className={`p-2 rounded-xl border text-center ${
                      c.recommended
                        ? 'bg-indigo-500/15 border-indigo-400/50'
                        : 'bg-[var(--ff-surface-muted)] border-[var(--ff-border-color)]'
                    }`}
                  >
                    <div className="text-xs font-bold font-mono text-[var(--ff-text-primary)]">{c.timeLabel}</div>
                    <div className="text-[10px] text-[var(--ff-text-muted)]">
                      {c.cycles} cycles ({c.hours}h){c.recommended ? ' ★' : ''}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </ThemeCard>
        </div>
      )}

      {/* TAB 4: BODY METRICS, BMI, TDEE & WEIGHT CHART */}
      {subTab === 'body' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <ThemeCard className="space-y-4">
            <h2 className="text-sm font-bold text-[var(--ff-text-primary)] flex items-center gap-2">
              <Scale className="w-4 h-4 text-indigo-400" /> Body Metrics &amp; Macro Calculator
            </h2>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-[var(--ff-text-muted)]">Height (cm)</span>
                <input
                  type="number"
                  min={80}
                  max={250}
                  value={heightDraft}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setHeightDraft(raw);
                    const n = Number(raw);
                    if (Number.isFinite(n) && n >= 80 && n <= 250) {
                      persistStore((s) => ({
                        ...s,
                        profile: { ...s.profile, heightCm: n },
                      }));
                    }
                  }}
                  onBlur={() => {
                    const n = Number(heightDraft);
                    if (!Number.isFinite(n) || n < 80 || n > 250) {
                      setHeightDraft(String(store.profile.heightCm || 170));
                    }
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[var(--ff-text-muted)]">Weight (kg)</span>
                <input
                  type="number"
                  step={0.1}
                  min={25}
                  max={300}
                  value={weightDraft}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setWeightDraft(raw);
                    const n = Number(raw);
                    if (Number.isFinite(n) && n >= 25 && n <= 300) {
                      persistStore((s) => ({
                        ...s,
                        profile: { ...s.profile, weightKg: n },
                      }));
                    }
                  }}
                  onBlur={() => {
                    const n = Number(weightDraft);
                    if (!Number.isFinite(n) || n < 25 || n > 300) {
                      setWeightDraft(String(store.profile.weightKg || 65));
                    }
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[var(--ff-text-muted)]">Age</span>
                <input
                  type="number"
                  min={13}
                  max={110}
                  value={ageDraft}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setAgeDraft(raw);
                    const n = Number(raw);
                    if (Number.isFinite(n) && n >= 13 && n <= 110) {
                      persistStore((s) => ({
                        ...s,
                        profile: { ...s.profile, age: n },
                      }));
                    }
                  }}
                  onBlur={() => {
                    const n = Number(ageDraft);
                    if (!Number.isFinite(n) || n < 13 || n > 110) {
                      setAgeDraft(String(store.profile.age || 22));
                    }
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[var(--ff-text-muted)]">Sex</span>
                <select
                  value={store.profile.sex}
                  onChange={(e) =>
                    persistStore((s) => ({
                      ...s,
                      profile: { ...s.profile, sex: e.target.value as BiologicalSex },
                    }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                >
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[var(--ff-text-muted)]">Activity</span>
                <select
                  value={store.profile.activityLevel}
                  onChange={(e) =>
                    persistStore((s) => ({
                      ...s,
                      profile: { ...s.profile, activityLevel: e.target.value as ActivityLevel },
                    }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                >
                  <option value="sedentary">Sedentary</option>
                  <option value="light">Light (1-3d)</option>
                  <option value="moderate">Moderate (3-5d)</option>
                  <option value="active">Active (6-7d)</option>
                  <option value="athlete">Athlete</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[var(--ff-text-muted)]">Goal</span>
                <select
                  value={store.profile.goal}
                  onChange={(e) =>
                    persistStore((s) => ({
                      ...s,
                      profile: { ...s.profile, goal: e.target.value as FitnessGoalType },
                    }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                >
                  <option value="cut">Cut (-450 kcal)</option>
                  <option value="maintain">Maintain</option>
                  <option value="bulk">Bulk (+350 kcal)</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2">
              <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]">
                <div className="text-[10px] text-[var(--ff-text-muted)]">BMI</div>
                <div className="text-base font-bold font-mono text-[var(--ff-text-primary)]">{bodyMetrics.bmi}</div>
                <div className="text-[10px] text-emerald-400">{bodyMetrics.bmiCategory}</div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]">
                <div className="text-[10px] text-[var(--ff-text-muted)]">BMR / TDEE</div>
                <div className="text-base font-bold font-mono text-[var(--ff-text-primary)]">{bodyMetrics.tdee}</div>
                <div className="text-[10px] text-[var(--ff-text-muted)]">BMR {bodyMetrics.bmr}</div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]">
                <div className="text-[10px] text-[var(--ff-text-muted)]">Daily Calories</div>
                <div className="text-base font-bold font-mono text-amber-400">{bodyMetrics.targetCalories}</div>
                <div className="text-[10px] text-[var(--ff-text-muted)]">kcal/day</div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]">
                <div className="text-[10px] text-[var(--ff-text-muted)]">Macro Split</div>
                <div className="text-sm font-bold font-mono text-sky-400">
                  P {bodyMetrics.proteinGrams}g · C {bodyMetrics.carbsGrams}g · F {bodyMetrics.fatGrams}g
                </div>
                <div className="text-[10px] text-[var(--ff-text-muted)]">per day</div>
              </div>
            </div>

            <p className="text-[11px] text-[var(--ff-text-muted)] leading-relaxed">
              Informational estimates only (Mifflin-St Jeor BMR × activity multiplier; standard BMI ratio). Not a medical measurement, diagnosis, or prescription.
            </p>

            {/* Weekly Check-in (Weight + Waist) */}
            <div className="pt-3 border-t border-[var(--ff-border-color)] flex flex-wrap items-end justify-between gap-3">
              <label className="space-y-1 text-xs flex-1 min-w-[140px]">
                <span className="text-[var(--ff-text-muted)] flex items-center gap-1">
                  <Ruler className="w-3.5 h-3.5 text-emerald-400" /> Waist at Navel (cm, optional)
                </span>
                <input
                  type="number"
                  step={0.5}
                  min={45}
                  max={200}
                  value={waistInput}
                  onChange={(e) => setWaistInput(e.target.value)}
                  placeholder="e.g. 94"
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                />
              </label>
              <ThemeButton size="sm" variant="primary" onClick={handleLogWeight}>
                Log Weekly Check-in ({store.profile.weightKg} kg)
              </ThemeButton>
            </div>
            <p className="text-[11px] text-[var(--ff-text-muted)]">
              Tip: Weigh once a week (Sunday morning, empty stomach) and measure waist every 2 weeks — skip daily scale stress.
            </p>
          </ThemeCard>

          <ThemeCard className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[var(--ff-text-primary)]">Weekly Weight &amp; Waist Trend</h2>
              <ThemeBadge tone="accent">Weekly Check-in</ThemeBadge>
            </div>
            {store.weightHistory.length === 0 ? (
              <div className="h-48 flex items-center justify-center text-xs text-[var(--ff-text-muted)]">
                Click &ldquo;Log Weekly Check-in&rdquo; to start your weight &amp; waist trend.
              </div>
            ) : (
              (() => {
                const pts = store.weightHistory.slice(-12);
                const weights = pts.map((p) => p.weightKg);
                const minW = Math.min(...weights) - 1;
                const maxW = Math.max(...weights) + 1;
                const spanW = Math.max(1, maxW - minW);
                const w = 480;
                const h = 180;
                const padX = 28;
                const padY = 20;
                const coords = pts.map((p, idx) => {
                  const x =
                    pts.length === 1
                      ? w / 2
                      : padX + (idx / (pts.length - 1)) * (w - padX * 2);
                  const y =
                    h - padY - ((p.weightKg - minW) / spanW) * (h - padY * 2);
                  return { x, y, ...p };
                });
                const polylinePoints = coords.map((c) => `${c.x},${c.y}`).join(' ');
                return (
                  <div className="space-y-2">
                    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-48 overflow-visible">
                      <line x1={padX} y1={padY} x2={w - padX} y2={padY} stroke="rgba(148,163,184,0.18)" strokeDasharray="3 3" />
                      <line x1={padX} y1={h / 2} x2={w - padX} y2={h / 2} stroke="rgba(148,163,184,0.18)" strokeDasharray="3 3" />
                      <line x1={padX} y1={h - padY} x2={w - padX} y2={h - padY} stroke="rgba(148,163,184,0.25)" />
                      {coords.length > 1 && (
                        <polyline
                          fill="none"
                          stroke="#38bdf8"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          points={polylinePoints}
                        />
                      )}
                      {coords.map((c) => (
                        <g key={c.date}>
                          <circle cx={c.x} cy={c.y} r="4.5" fill="#38bdf8" />
                          <text x={c.x} y={c.y - 10} textAnchor="middle" fontSize="10" fill="#94a3b8">
                            {c.weightKg}kg
                          </text>
                          <text x={c.x} y={h - 4} textAnchor="middle" fontSize="9" fill="#64748b">
                            {c.date.slice(5)}
                          </text>
                        </g>
                      ))}
                    </svg>
                  </div>
                );
              })()
            )}

            {/* Waist Measurement History */}
            <div className="pt-3 border-t border-[var(--ff-border-color)] space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
                  <Ruler className="w-3.5 h-3.5 text-emerald-400" /> Waist Measurements
                </span>
                {store.waistHistory.length >= 2 && (() => {
                  const first = store.waistHistory[0].waistCm;
                  const last = store.waistHistory[store.waistHistory.length - 1].waistCm;
                  const diff = Math.round((last - first) * 10) / 10;
                  return (
                    <span className={`font-mono font-bold ${diff <= 0 ? 'text-emerald-400' : 'text-amber-400'}`}>
                      {diff > 0 ? `+${diff}` : diff} cm total
                    </span>
                  );
                })()}
              </div>
              {store.waistHistory.length === 0 ? (
                <p className="text-[11px] text-[var(--ff-text-muted)]">
                  Enter your waist (cm) on the left and click Log Weekly Check-in to track inch loss.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {store.waistHistory.slice(-6).map((wItem) => (
                    <div
                      key={wItem.date}
                      className="px-2.5 py-1.5 rounded-lg bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-xs font-mono"
                    >
                      <span className="text-[var(--ff-text-muted)] mr-1.5">{wItem.date.slice(5)}:</span>
                      <strong className="text-emerald-400">{wItem.waistCm} cm</strong>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </ThemeCard>
        </div>
      )}

      <CameraWorkoutFullBodyPreview
        open={cameraPreviewOpen}
        onClose={() => setCameraPreviewOpen(false)}
        onFallbackManual={() => {
          setCameraPreviewOpen(false);
          setSubTab('home_workout');
        }}
      />
    </div>
  );
};
