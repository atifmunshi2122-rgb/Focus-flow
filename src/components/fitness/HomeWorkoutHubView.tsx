import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Award,
  Calendar,
  Check,
  CheckCircle2,
  Droplets,
  Flame,
  Footprints,
  Medal,
  Moon,
  Play,
  Plus,
  RotateCcw,
  Sliders,
  Trash2,
  TrendingUp,
  Utensils,
  FileSpreadsheet,
  Sparkles,
  BookOpen,
  Wind,
  Trophy,
  Heart,
  CloudOff,
} from 'lucide-react';
import { SmartWorkoutStudioView } from './studio/SmartWorkoutStudioView.tsx';
import { ExerciseAcademyView } from './academy/ExerciseAcademyView.tsx';
import { MobilityPostureStudioView } from './mobility/MobilityPostureStudioView.tsx';
import { SportsActivityCenterView } from './sports/SportsActivityCenterView.tsx';
import { FitnessQuestsView } from './quests/FitnessQuestsView.tsx';
import { RecoveryCenterView } from './recovery/RecoveryCenterView.tsx';
import { OfflineFitnessStudioView } from './offline/OfflineFitnessStudioView.tsx';
import { FitnessPassportView } from './passport/FitnessPassportView.tsx';
import {
  evaluateActivityStampUnlocks,
  getPassportCollection,
  savePassportCollection,
} from '../../lib/fitnessPassportEngine.ts';
import { UniversalSheetImportModal } from '../common/UniversalSheetImportModal.tsx';
import { useApp } from '../../context/AppContext.tsx';
import {
  CALISTHENICS_LADDERS,
  HOME_ROUTINES,
  INDIAN_MEAL_PRESETS,
  MUSCLE_GROUPS,
  THIRTY_DAY_CHALLENGES,
  WEEK_DAYS,
  computeBodyMetrics,
  computeMuscleRecovery,
  computeSleepCycles,
  computeWorkoutStreak,
  creditWorkoutToGamingZone,
  getTodayKey,
  loadHomeWorkoutStore,
  saveHomeWorkoutStore,
  type BodyProfile,
  type HomeWorkoutRoutine,
  type HomeWorkoutStore,
  type MealPreset,
  type MuscleGroup,
} from '../../lib/homeWorkoutEngine.ts';
import ActivityRingsHero from './ActivityRingsHero.tsx';
import MuscleRecoveryBodyMap from './MuscleRecoveryBodyMap.tsx';
import GuidedWorkoutPlayer from './GuidedWorkoutPlayer.tsx';
import { triggerMicroConfetti } from '../../lib/microConfetti.ts';
import {
  BenchmarkAndBreathing,
  CustomRoutineBuilder,
  WeeklySplitAndHeatmap,
} from './HomeWorkoutExtras.tsx';

type FitnessSubTab =
  | 'workouts'
  | 'passport'
  | 'studio'
  | 'academy'
  | 'mobility'
  | 'sports'
  | 'quests'
  | 'recovery'
  | 'offline'
  | 'builder'
  | 'planner'
  | 'ladder'
  | 'challenges'
  | 'benchmark'
  | 'wellness';

export const HomeWorkoutHubView: React.FC = () => {
  const { user, firebaseUser, showToast } = useApp();
  const activeUid = firebaseUser?.uid || user?.id || 'usr_guest';
  const todayKey = getTodayKey();

  const [store, setStore] = useState<HomeWorkoutStore>(() => loadHomeWorkoutStore(activeUid));
  const loadedUidRef = React.useRef<string>(activeUid);
  useEffect(() => {
    if (loadedUidRef.current === activeUid) return;
    loadedUidRef.current = activeUid;
    setStore(loadHomeWorkoutStore(activeUid));
  }, [activeUid]);
  const [subTab, setSubTab] = useState<FitnessSubTab>('workouts');
  const [activeRoutine, setActiveRoutine] = useState<HomeWorkoutRoutine | null>(null);
  const [selectedMuscle, setSelectedMuscle] = useState<MuscleGroup | null>(null);
  const [activeChallengeId, setActiveChallengeId] = useState<'pushup30' | 'plank30' | 'squat30'>('pushup30');
  const [bedtimeInput, setBedtimeInput] = useState('23:30');
  const [sheetImportOpen, setSheetImportOpen] = useState(false);

  const persist = useCallback(
    (updater: (prev: HomeWorkoutStore) => HomeWorkoutStore) => {
      setStore((prev) => {
        const next = updater(prev);
        saveHomeWorkoutStore(activeUid, next);
        return next;
      });
    },
    [activeUid]
  );

  const todayLog = store.dailyLogs[todayKey] || {
    waterMl: 0,
    steps: 0,
    sleepHours: 0,
    meals: [],
  };

  const streakDays = useMemo(() => computeWorkoutStreak(store.sessions), [store.sessions]);
  const recoveryMap = useMemo(() => computeMuscleRecovery(store.sessions), [store.sessions]);
  const bodyMetrics = useMemo(() => computeBodyMetrics(store.bodyProfile), [store.bodyProfile]);
  const sleepCycles = useMemo(() => computeSleepCycles(bedtimeInput), [bedtimeInput]);

  const allRoutines = useMemo(
    () => [...store.customRoutines, ...HOME_ROUTINES],
    [store.customRoutines]
  );

  const filteredRoutines = useMemo(() => {
    if (!selectedMuscle) return allRoutines;
    return allRoutines.filter((r) =>
      r.steps.some((st) => st.muscles.includes(selectedMuscle))
    );
  }, [allRoutines, selectedMuscle]);

  const todayWorkoutMin = useMemo(
    () =>
      store.sessions
        .filter((s) => s.dateKey === todayKey)
        .reduce((acc, s) => acc + s.durationMin, 0),
    [store.sessions, todayKey]
  );

  const todayDayIdx = (new Date().getDay() + 6) % 7;
  const todayWeekDay = WEEK_DAYS[todayDayIdx];
  const todayScheduledRoutine = useMemo(() => {
    const id = store.weeklyPlan[todayWeekDay.id];
    if (!id || id === 'rest') return null;
    return allRoutines.find((r) => r.id === id) || null;
  }, [store.weeklyPlan, todayWeekDay.id, allRoutines]);

  const readinessScore = useMemo(() => {
    const freshCount = MUSCLE_GROUPS.filter((m) => recoveryMap[m.id].status === 'fresh').length;
    const musclePts = Math.round((freshCount / MUSCLE_GROUPS.length) * 45);
    const waterPts = Math.min(25, Math.round((todayLog.waterMl / Math.max(500, store.waterGoalMl)) * 25));
    const sleepPts = todayLog.sleepHours > 0 ? Math.min(20, Math.round((todayLog.sleepHours / 8) * 20)) : 14;
    const streakPts = Math.min(10, streakDays * 2);
    return Math.min(100, Math.max(30, musclePts + waterPts + sleepPts + streakPts));
  }, [recoveryMap, todayLog.waterMl, todayLog.sleepHours, store.waterGoalMl, streakDays]);

  const totalProteinToday = todayLog.meals.reduce((acc, m) => acc + m.proteinG, 0);
  const totalCaloriesToday = todayLog.meals.reduce((acc, m) => acc + m.calories, 0);
  const waterPct = Math.min(100, Math.round((todayLog.waterMl / Math.max(500, store.waterGoalMl)) * 100));
  const stepsPct = Math.min(100, Math.round((todayLog.steps / Math.max(1000, store.stepsGoal)) * 100));
  const proteinPct = Math.min(100, Math.round((totalProteinToday / Math.max(40, bodyMetrics.proteinTargetG)) * 100));
  const caloriePct = Math.min(100, Math.round((totalCaloriesToday / Math.max(1000, bodyMetrics.targetCalories)) * 100));

  const logCompletedRoutine = useCallback(
    (routine: HomeWorkoutRoutine) => {
      const muscles = Array.from(new Set(routine.steps.flatMap((s) => s.muscles)));
      const entry = {
        id: `hw_${Date.now()}`,
        routineId: routine.id,
        title: routine.title,
        durationMin: routine.durationMin,
        estCalories: routine.estCalories,
        muscles,
        completedAt: new Date().toISOString(),
        dateKey: getTodayKey(),
      };
      persist((prev) => ({
        ...prev,
        sessions: [entry, ...prev.sessions].slice(0, 120),
      }));
      creditWorkoutToGamingZone(activeUid, routine.tokenReward, routine.bossDmgTickets);
      const passportRes = evaluateActivityStampUnlocks(
        getPassportCollection(activeUid),
        [
          {
            id: `hw_${entry.id}`,
            title: routine.title,
            category: 'home_workout',
            dateKey: entry.dateKey,
            durationMinutes: routine.durationMin,
            source: 'home_workout',
            recordedAt: entry.completedAt,
          },
        ],
        store.customRoutines.length
      );
      savePassportCollection(activeUid, passportRes.collection);
      triggerMicroConfetti({ particleCount: 42 });
      showToast?.(
        passportRes.newlyUnlocked.length > 0
          ? `${routine.title} logged! Stamp unlocked: ${passportRes.newlyUnlocked[0].title}`
          : `${routine.title} logged! +${routine.tokenReward} Arcade Token & +${routine.bossDmgTickets} Boss Tickets`,
        'success'
      );
    },
    [activeUid, persist, showToast]
  );

  const updateTodayLog = (patch: Partial<typeof todayLog>) => {
    persist((prev) => {
      const curr = prev.dailyLogs[todayKey] || { waterMl: 0, steps: 0, sleepHours: 0, meals: [] };
      return {
        ...prev,
        dailyLogs: {
          ...prev.dailyLogs,
          [todayKey]: { ...curr, ...patch },
        },
      };
    });
  };

  const handleAddMeal = (preset: MealPreset) => {
    const item = {
      id: `meal_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      label: preset.label,
      proteinG: preset.proteinG,
      calories: preset.calories,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
    updateTodayLog({ meals: [item, ...todayLog.meals] });
    showToast?.(`Logged ${preset.label} (+${preset.proteinG}g protein)`, 'success');
  };

  const handleRemoveMeal = (mealId: string) => {
    updateTodayLog({ meals: todayLog.meals.filter((m) => m.id !== mealId) });
  };

  const handleToggleChallengeDay = (challengeId: string, dayIdx: number) => {
    persist((prev) => {
      const curr = prev.challengeProgress[challengeId] || [];
      const exists = curr.includes(dayIdx);
      const nextDays = exists ? curr.filter((d) => d !== dayIdx) : [...curr, dayIdx].sort((a, b) => a - b);
      return {
        ...prev,
        challengeProgress: { ...prev.challengeProgress, [challengeId]: nextDays },
      };
    });
  };

  const handleUpdatePR = (stepId: string, val: number) => {
    persist((prev) => ({
      ...prev,
      calisthenicsPRs: { ...prev.calisthenicsPRs, [stepId]: Math.max(0, val) },
    }));
  };

  const updateBodyProfile = (patch: Partial<BodyProfile>) => {
    persist((prev) => ({
      ...prev,
      bodyProfile: { ...prev.bodyProfile, ...patch },
    }));
  };

  const activeChallenge =
    THIRTY_DAY_CHALLENGES.find((c) => c.id === activeChallengeId) || THIRTY_DAY_CHALLENGES[0];
  const challengeDoneDays = store.challengeProgress[activeChallenge.id] || [];

  return (
    <div className="space-y-5">
      {/* Apple Fitness+ 3-Ring Activity Hero & Readiness Score */}
      <ActivityRingsHero
        todayWorkoutMin={todayWorkoutMin}
        workoutGoalMin={20}
        waterMl={todayLog.waterMl}
        waterGoalMl={store.waterGoalMl}
        steps={todayLog.steps}
        stepsGoal={store.stepsGoal}
        readinessScore={readinessScore}
        streakDays={streakDays}
        todayScheduledRoutine={todayScheduledRoutine}
        todayDayLabel={todayWeekDay.label}
        onStartRoutine={(r) => setActiveRoutine(r)}
        onQuickAddWater={(ml) => {
          updateTodayLog({ waterMl: todayLog.waterMl + ml });
          showToast?.(`+${ml} ml water logged`, 'success');
        }}
        onQuickAddSteps={(inc) => {
          updateTodayLog({ steps: todayLog.steps + inc });
          showToast?.(`+${inc} steps logged`, 'success');
        }}
      />

      {/* Sleek Pill Navigation */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            { id: 'workouts', label: 'Guided Workouts', icon: Activity },
            { id: 'passport', label: 'Fitness Passport', icon: Award },
            { id: 'studio', label: 'Workout Studio', icon: Sparkles },
            { id: 'academy', label: 'Exercise Academy', icon: BookOpen },
            { id: 'mobility', label: 'Mobility Studio', icon: Wind },
            { id: 'sports', label: 'Sports Center', icon: Trophy },
            { id: 'quests', label: 'Fitness Quests', icon: Award },
            { id: 'recovery', label: 'Recovery Center', icon: Heart },
            { id: 'offline', label: 'Offline Studio', icon: CloudOff },
            { id: 'builder', label: 'Custom Builder', icon: Sliders },
            { id: 'planner', label: 'Weekly Split & Heatmap', icon: Calendar },
            { id: 'ladder', label: 'Calisthenics Ladder', icon: TrendingUp },
            { id: 'challenges', label: '30-Day Challenges', icon: Award },
            { id: 'benchmark', label: 'Benchmark & Breathing', icon: Medal },
            { id: 'wellness', label: 'Nutrition & Sleep', icon: Utensils },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`cursor-pointer px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ff-accent)] ${
                active
                  ? 'bg-[var(--ff-accent)] text-white border-[var(--ff-accent)] shadow-sm'
                  : 'bg-[var(--ff-surface-card)] text-[var(--ff-text-muted)] border-[var(--ff-border-color)] hover:text-[var(--ff-text-primary)] hover:border-[var(--ff-border-strong)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setSheetImportOpen(true)}
          className="cursor-pointer px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 border border-emerald-500/35 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 transition"
          title="Import body weight, calories & protein logs from Google Sheet or CSV"
        >
          <FileSpreadsheet className="w-3.5 h-3.5" />
          <span>Import Log Sheet</span>
        </button>
      </div>

      {/* TAB 1: GUIDED ZERO-EQUIPMENT WORKOUTS + INTERACTIVE BODY RECOVERY MAP */}
      {subTab === 'workouts' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-8 space-y-3">
            {selectedMuscle && (
              <div className="flex items-center justify-between px-3.5 py-2 rounded-xl bg-emerald-500/10 border border-emerald-400/35 text-xs">
                <span className="font-semibold text-emerald-400">
                  Filtering routines targeting:{' '}
                  <strong>{MUSCLE_GROUPS.find((m) => m.id === selectedMuscle)?.label}</strong> ({filteredRoutines.length})
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedMuscle(null)}
                  className="cursor-pointer font-bold text-[var(--ff-text-primary)] hover:underline"
                >
                  Clear Filter
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {filteredRoutines.map((r) => {
                const intensityStyle =
                  r.intensity === 'HIIT'
                    ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                    : r.intensity === 'Moderate'
                      ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                      : r.intensity === 'Mobility'
                        ? 'bg-sky-500/15 text-sky-400 border-sky-500/30'
                        : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30';
                return (
                  <div
                    key={r.id}
                    className="group p-4 rounded-2xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] hover:border-emerald-400/50 transition-all flex flex-col justify-between gap-3.5 shadow-sm"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider border ${intensityStyle}`}>
                          {r.durationMin} min · {r.intensity}
                        </span>
                        <span className="text-[11px] font-mono font-bold text-amber-400">
                          +{r.tokenReward} Token
                        </span>
                      </div>
                      <h3 className="text-sm font-extrabold text-[var(--ff-text-primary)]">{r.title}</h3>
                      <p className="text-xs text-[var(--ff-text-muted)] leading-relaxed">{r.tagline}</p>
                      <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] text-[var(--ff-text-muted)]">
                        <span className="inline-flex items-center gap-1">
                          <Flame className="w-3 h-3 text-amber-400" /> ~{r.estCalories} kcal
                        </span>
                        <span>•</span>
                        <span>{r.steps.length} moves</span>
                        <span>•</span>
                        <span className="text-emerald-400 font-semibold">No gear</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setActiveRoutine(r)}
                        className="cursor-pointer flex-1 py-2.5 min-h-[40px] rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 hover:brightness-110 text-slate-950 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition"
                      >
                        <Play className="w-3.5 h-3.5 fill-slate-950" />
                        Start Guided Timer
                      </button>
                      <button
                        type="button"
                        onClick={() => logCompletedRoutine(r)}
                        className="cursor-pointer px-3 py-2.5 min-h-[40px] rounded-xl bg-[var(--ff-surface-muted)] hover:bg-[var(--ff-border-color)] text-xs font-bold text-[var(--ff-text-primary)] transition"
                        title="Quick log completed without timer"
                        aria-label={`Quick log ${r.title}`}
                      >
                        <Check className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right Column: Interactive SVG Muscle Recovery Map + Recent Sessions */}
          <div className="lg:col-span-4 space-y-4">
            <MuscleRecoveryBodyMap
              recoveryMap={recoveryMap}
              selectedMuscle={selectedMuscle}
              onSelectMuscle={setSelectedMuscle}
            />

            <div className="p-4 rounded-2xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] space-y-2.5">
              <h3 className="text-sm font-extrabold text-[var(--ff-text-primary)]">Recent Sessions</h3>
              {store.sessions.length === 0 ? (
                <p className="text-xs text-[var(--ff-text-muted)]">
                  Start any 5–15 min bodyweight routine to build your streak and earn Arcade Tokens.
                </p>
              ) : (
                <div className="space-y-2 max-h-52 overflow-y-auto">
                  {store.sessions.slice(0, 8).map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between px-3 py-2 rounded-xl bg-[var(--ff-surface-muted)] text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-[var(--ff-text-primary)] truncate">{s.title}</div>
                        <div className="text-[10px] text-[var(--ff-text-muted)]">
                          {s.dateKey} · {s.durationMin}m
                        </div>
                      </div>
                      <span className="text-emerald-400 font-mono font-bold shrink-0">~{s.estCalories} kcal</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB: CUSTOM ROUTINE BUILDER */}
      {subTab === 'builder' && (
        <CustomRoutineBuilder
          customRoutines={store.customRoutines}
          onSaveRoutine={(routine) => {
            persist((prev) => ({ ...prev, customRoutines: [routine, ...prev.customRoutines] }));
            showToast?.(`Saved custom routine: ${routine.title}`, 'success');
          }}
          onDeleteRoutine={(routineId) => {
            persist((prev) => ({
              ...prev,
              customRoutines: prev.customRoutines.filter((r) => r.id !== routineId),
            }));
          }}
          onStartRoutine={(r) => setActiveRoutine(r)}
        />
      )}

      {/* TAB: WEEKLY SPLIT & 12-WEEK HEATMAP */}
      {subTab === 'planner' && (
        <WeeklySplitAndHeatmap
          allRoutines={allRoutines}
          weeklyPlan={store.weeklyPlan}
          sessions={store.sessions}
          onChangeDayPlan={(day, routineId) =>
            persist((prev) => ({
              ...prev,
              weeklyPlan: { ...prev.weeklyPlan, [day]: routineId },
            }))
          }
          onStartRoutine={(r) => setActiveRoutine(r)}
        />
      )}

      {/* TAB: CALISTHENICS PROGRESSION LADDER */}
      {subTab === 'ladder' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {CALISTHENICS_LADDERS.map((ladder) => {
            const masteredCount = ladder.steps.filter(
              (st) => (store.calisthenicsPRs[st.id] || 0) >= st.target
            ).length;
            return (
              <div
                key={ladder.id}
                className="p-4 rounded-2xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] space-y-3"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-extrabold text-[var(--ff-text-primary)]">
                    {ladder.title}
                  </h3>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 text-[10px] font-bold">
                    {masteredCount}/{ladder.steps.length} Mastered
                  </span>
                </div>

                <div className="space-y-2">
                  {ladder.steps.map((step, idx) => {
                    const best = store.calisthenicsPRs[step.id] || 0;
                    const mastered = best >= step.target;
                    return (
                      <div
                        key={step.id}
                        className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border text-xs ${
                          mastered
                            ? 'bg-emerald-500/10 border-emerald-400/35'
                            : 'bg-[var(--ff-surface-muted)] border-transparent'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-[var(--ff-text-primary)] flex items-center gap-1.5">
                            <span className="text-[10px] font-mono text-[var(--ff-text-muted)]">Lv.{idx + 1}</span>
                            <span className="truncate">{step.name}</span>
                            {mastered && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                          </div>
                          <div className="text-[10px] text-[var(--ff-text-muted)]">
                            Target: {step.target} {step.unit}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <input
                            type="number"
                            min={0}
                            value={best || ''}
                            placeholder="0"
                            onChange={(e) => handleUpdatePR(step.id, Number(e.target.value) || 0)}
                            aria-label={`Personal best for ${step.name}`}
                            className="w-16 px-2 py-1 rounded-lg bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] text-right font-mono text-xs text-[var(--ff-text-primary)]"
                          />
                          <span className="text-[10px] text-[var(--ff-text-muted)] w-7">{step.unit}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* TAB: 30-DAY HOME CHALLENGES */}
      {subTab === 'challenges' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {THIRTY_DAY_CHALLENGES.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setActiveChallengeId(c.id)}
                className={`cursor-pointer px-3.5 py-2 rounded-xl text-xs font-bold border transition ${
                  activeChallengeId === c.id
                    ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                    : 'bg-[var(--ff-surface-card)] text-[var(--ff-text-muted)] border-[var(--ff-border-color)]'
                }`}
              >
                {c.title} ({(store.challengeProgress[c.id] || []).length}/30)
              </button>
            ))}
          </div>

          <div className="p-4 rounded-2xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-[var(--ff-text-primary)]">
                {activeChallenge.title}
              </h3>
              <span className="text-xs font-bold text-emerald-400">
                {challengeDoneDays.length} / 30 Days Done
              </span>
            </div>

            <div className="grid grid-cols-5 sm:grid-cols-6 md:grid-cols-10 gap-2">
              {activeChallenge.dailyTargets.map((target, idx) => {
                const done = challengeDoneDays.includes(idx);
                const isRest = target === 0;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleToggleChallengeDay(activeChallenge.id, idx)}
                    className={`cursor-pointer p-2 rounded-xl border text-center transition ${
                      done
                        ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                        : isRest
                          ? 'bg-sky-500/10 border-sky-400/25 text-sky-300'
                          : 'bg-[var(--ff-surface-muted)] border-[var(--ff-border-color)] text-[var(--ff-text-primary)] hover:border-emerald-400/50'
                    }`}
                  >
                    <div className="text-[10px] opacity-70">Day {idx + 1}</div>
                    <div className="text-xs font-extrabold mt-0.5">
                      {done ? 'Done' : isRest ? 'Rest' : `${target}${activeChallenge.unit === 'sec' ? 's' : ''}`}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB: BENCHMARK TEST & BOX BREATHING */}
      {subTab === 'benchmark' && (
        <BenchmarkAndBreathing
          benchmarks={store.benchmarks}
          soundMuted={store.soundMuted}
          onSaveBenchmark={(entry) => {
            persist((prev) => ({ ...prev, benchmarks: [entry, ...prev.benchmarks] }));
            showToast?.(`Benchmark logged: ${entry.score}/100 (${entry.tier})!`, 'success');
          }}
        />
      )}

      {/* TAB: NUTRITION, HYDRATION, STEPS, BMI/TDEE & SLEEP CYCLES */}
      {subTab === 'wellness' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left: Water, Steps & Sleep */}
          <div className="lg:col-span-5 space-y-4">
            <div className="p-4 rounded-2xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
                  <Droplets className="w-4 h-4 text-sky-400" /> Daily Hydration
                </h3>
                <span className="text-xs font-mono font-bold text-sky-400">
                  {todayLog.waterMl} / {store.waterGoalMl} ml ({waterPct}%)
                </span>
              </div>
              <div className="h-2.5 rounded-full bg-[var(--ff-surface-muted)] overflow-hidden">
                <div className="h-full bg-gradient-to-r from-sky-400 to-indigo-400 transition-all" style={{ width: `${waterPct}%` }} />
              </div>
              <div className="flex flex-wrap gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => updateTodayLog({ waterMl: todayLog.waterMl + 250 })}
                  className="cursor-pointer px-3 py-1.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 font-bold inline-flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> 250 ml
                </button>
                <button
                  type="button"
                  onClick={() => updateTodayLog({ waterMl: todayLog.waterMl + 500 })}
                  className="cursor-pointer px-3 py-1.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 font-bold inline-flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> 500 ml
                </button>
                <button
                  type="button"
                  onClick={() => updateTodayLog({ waterMl: 0 })}
                  className="cursor-pointer px-2.5 py-1.5 rounded-xl bg-[var(--ff-surface-muted)] text-[var(--ff-text-muted)]"
                  title="Reset today's water"
                  aria-label="Reset today's water"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
                  <Footprints className="w-4 h-4 text-emerald-400" /> Daily Steps
                </h3>
                <span className="text-xs font-mono font-bold text-emerald-400">
                  {todayLog.steps.toLocaleString()} / {store.stepsGoal.toLocaleString()}
                </span>
              </div>
              <div className="h-2.5 rounded-full bg-[var(--ff-surface-muted)] overflow-hidden">
                <div className="h-full bg-gradient-to-r from-emerald-400 to-teal-300 transition-all" style={{ width: `${stepsPct}%` }} />
              </div>
              <div className="flex flex-wrap gap-2 text-xs">
                {[500, 1000, 2500].map((inc) => (
                  <button
                    key={inc}
                    type="button"
                    onClick={() => updateTodayLog({ steps: todayLog.steps + inc })}
                    className="cursor-pointer px-3 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 font-bold"
                  >
                    +{inc}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
                  <Moon className="w-4 h-4 text-indigo-400" /> Sleep Cycle Wake-Up Planner
                </h3>
                <input
                  type="time"
                  value={bedtimeInput}
                  onChange={(e) => setBedtimeInput(e.target.value)}
                  aria-label="Planned bedtime"
                  className="px-2 py-1 rounded-lg bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-xs font-mono text-[var(--ff-text-primary)]"
                />
              </div>
              <div className="grid grid-cols-3 gap-2 text-center text-xs">
                {sleepCycles.map((c) => (
                  <div
                    key={c.cycles}
                    className={`p-2.5 rounded-xl border ${
                      c.cycles === 5
                        ? 'bg-indigo-500/15 border-indigo-400/45'
                        : 'bg-[var(--ff-surface-muted)] border-transparent'
                    }`}
                  >
                    <div className="text-sm font-extrabold text-[var(--ff-text-primary)]">{c.wakeTime}</div>
                    <div className="text-[10px] text-[var(--ff-text-muted)]">{c.hours} · {c.cycles} cyc</div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Right: 1-Tap Home / Hostel Meal Macro Logger + BMI/TDEE */}
          <div className="lg:col-span-7 space-y-4">
            <div className="p-4 rounded-2xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-extrabold text-[var(--ff-text-primary)]">
                  1-Tap Home / Hostel Meal Logger
                </h3>
                <div className="flex items-center gap-3 text-xs font-mono">
                  <span className="text-emerald-400 font-bold">
                    Protein: {totalProteinToday}g / {bodyMetrics.proteinTargetG}g
                  </span>
                  <span className="text-amber-400 font-bold">
                    {totalCaloriesToday} / {bodyMetrics.targetCalories} kcal
                  </span>
                </div>
              </div>

              {/* Dual Progress Bars */}
              <div className="grid grid-cols-2 gap-3 text-[10px]">
                <div className="space-y-1">
                  <div className="flex justify-between text-[var(--ff-text-muted)]">
                    <span>Protein Goal</span>
                    <span className="font-mono text-emerald-400">{proteinPct}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-[var(--ff-surface-muted)] overflow-hidden">
                    <div className="h-full bg-emerald-400 transition-all" style={{ width: `${proteinPct}%` }} />
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-[var(--ff-text-muted)]">
                    <span>Calorie Budget</span>
                    <span className="font-mono text-amber-400">{caloriePct}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-[var(--ff-surface-muted)] overflow-hidden">
                    <div className="h-full bg-amber-400 transition-all" style={{ width: `${caloriePct}%` }} />
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {INDIAN_MEAL_PRESETS.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => handleAddMeal(m)}
                    className="cursor-pointer px-2.5 py-1.5 rounded-xl bg-[var(--ff-surface-muted)] hover:border-emerald-400/50 border border-[var(--ff-border-color)] text-xs font-semibold text-[var(--ff-text-primary)] transition"
                  >
                    {m.label} <span className="text-[10px] text-emerald-400 font-mono">+{m.proteinG}g</span>
                  </button>
                ))}
              </div>

              {todayLog.meals.length > 0 && (
                <div className="pt-2 border-t border-[var(--ff-border-color)] space-y-1.5 max-h-36 overflow-y-auto">
                  {todayLog.meals.map((meal) => (
                    <div
                      key={meal.id}
                      className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[var(--ff-surface-muted)] text-xs"
                    >
                      <span>
                        {meal.label} <span className="text-[10px] text-[var(--ff-text-muted)]">({meal.time})</span>
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-emerald-400">{meal.proteinG}g P</span>
                        <span className="font-mono text-amber-400">{meal.calories} kcal</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveMeal(meal.id)}
                          className="cursor-pointer text-rose-400 hover:text-rose-300"
                          aria-label={`Remove ${meal.label}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* BMI / TDEE / Protein Target Calculator */}
            <div className="p-4 rounded-2xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] space-y-3">
              <h3 className="text-sm font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
                <Flame className="w-4 h-4 text-orange-400" /> BMI, Calorie &amp; Protein Calculator
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <label className="space-y-1">
                  <span className="text-[10px] text-[var(--ff-text-muted)]">Height (cm)</span>
                  <input
                    type="number"
                    value={store.bodyProfile.heightCm}
                    onChange={(e) => updateBodyProfile({ heightCm: Number(e.target.value) || 170 })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10px] text-[var(--ff-text-muted)]">Weight (kg)</span>
                  <input
                    type="number"
                    value={store.bodyProfile.weightKg}
                    onChange={(e) => updateBodyProfile({ weightKg: Number(e.target.value) || 65 })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10px] text-[var(--ff-text-muted)]">Age</span>
                  <input
                    type="number"
                    value={store.bodyProfile.age}
                    onChange={(e) => updateBodyProfile({ age: Number(e.target.value) || 20 })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10px] text-[var(--ff-text-muted)]">Goal</span>
                  <select
                    value={store.bodyProfile.goal}
                    onChange={(e) => updateBodyProfile({ goal: e.target.value as BodyProfile['goal'] })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)]"
                  >
                    <option value="cut">Fat Loss (Cut)</option>
                    <option value="maintain">Maintain</option>
                    <option value="bulk">Lean Bulk</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-3 gap-2.5 text-center text-xs pt-1">
                <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]">
                  <div className="text-[10px] text-[var(--ff-text-muted)]">BMI</div>
                  <div className="text-base font-extrabold text-[var(--ff-text-primary)]">{bodyMetrics.bmi}</div>
                  <div className="text-[10px] text-emerald-400">{bodyMetrics.bmiCategory}</div>
                </div>
                <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]">
                  <div className="text-[10px] text-[var(--ff-text-muted)]">Daily Calories</div>
                  <div className="text-base font-extrabold text-amber-400">{bodyMetrics.targetCalories}</div>
                  <div className="text-[10px] text-[var(--ff-text-muted)]">kcal / day</div>
                </div>
                <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]">
                  <div className="text-[10px] text-[var(--ff-text-muted)]">Protein Target</div>
                  <div className="text-base font-extrabold text-emerald-400">{bodyMetrics.proteinTargetG}g</div>
                  <div className="text-[10px] text-[var(--ff-text-muted)]">per day</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {subTab === 'passport' && (
        <FitnessPassportView
          uid={activeUid}
          ownerName={user?.name || firebaseUser?.displayName || 'FocusFlow Explorer'}
          workoutStore={store}
        />
      )}

      {subTab === 'studio' && (
        <SmartWorkoutStudioView
          uid={activeUid}
          allRoutines={allRoutines}
          onStartRoutine={(r) => setActiveRoutine(r)}
        />
      )}

      {subTab === 'academy' && (
        <ExerciseAcademyView
          uid={activeUid}
          onAddExerciseToCustom={(step) => {
            const routine: HomeWorkoutRoutine = {
              id: `custom_ac_${Date.now()}`,
              title: `${step.name} Mini-Set`,
              emoji: '📚',
              durationMin: Math.max(1, Math.round((step.workSec + step.restSec) / 60)),
              intensity: 'Beginner',
              tagline: `Added from Exercise Academy`,
              estCalories: 20,
              tokenReward: 1,
              bossDmgTickets: 10,
              steps: [step],
            };
            persist((prev) => ({
              ...prev,
              customRoutines: [routine, ...prev.customRoutines],
            }));
            showToast?.(`Added "${step.name}" as a custom routine!`, 'success');
          }}
        />
      )}

      {subTab === 'mobility' && <MobilityPostureStudioView uid={activeUid} />}
      {subTab === 'sports' && <SportsActivityCenterView uid={activeUid} />}
      {subTab === 'quests' && (
        <FitnessQuestsView uid={activeUid} workoutStore={store} streakDays={streakDays} />
      )}
      {subTab === 'recovery' && <RecoveryCenterView uid={activeUid} />}
      {subTab === 'offline' && <OfflineFitnessStudioView uid={activeUid} />}

      {activeRoutine && (
        <GuidedWorkoutPlayer
          routine={activeRoutine}
          soundMuted={store.soundMuted}
          voiceCoachEnabled={store.voiceCoachEnabled}
          onToggleMute={() => persist((prev) => ({ ...prev, soundMuted: !prev.soundMuted }))}
          onToggleVoice={() =>
            persist((prev) => ({ ...prev, voiceCoachEnabled: !prev.voiceCoachEnabled }))
          }
          onComplete={logCompletedRoutine}
          onClose={() => setActiveRoutine(null)}
        />
      )}

      <UniversalSheetImportModal
        isOpen={sheetImportOpen}
        onClose={() => setSheetImportOpen(false)}
        target="fitness_logs"
        onImported={() => setStore(loadHomeWorkoutStore(activeUid))}
      />
    </div>
  );
};

export default HomeWorkoutHubView;
