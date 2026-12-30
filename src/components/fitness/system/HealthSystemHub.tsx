import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Award,
  BarChart3,
  CheckCircle2,
  Clock,
  Dumbbell,
  Flame,
  HeartPulse,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Shield,
  ShoppingBag,
  Sparkles,
  Swords,
  Target,
  Trash2,
  Trophy,
  User,
  Users,
} from 'lucide-react';
import { useApp } from '../../../context/AppContext.tsx';
import { api } from '../../../lib/api.ts';
import { DEFAULT_TIMEZONE, getTodayDateString } from '../../../lib/dateTime.ts';
import { playClickSound, playTaskCompleteSound } from '../../../lib/sound.ts';
import {
  awardFitnessGamingBonus,
  computeExercisePrMap,
  computeHydrationStreak,
  detectNewPrs,
  getLast7DaysHealthLogs,
  type FitnessStore,
  type WorkoutCategory,
  type WorkoutLog,
} from '../../../lib/fitnessEngine.ts';
import { loadHomeWorkoutStore } from '../../../lib/homeWorkoutEngine.ts';
import { loadMobilityStore } from '../../../lib/fitness/mobilityEngine.ts';
import { loadRecoveryStore } from '../../../lib/fitness/recoveryEngine.ts';
import {
  loadHunterState,
  resolveHunterRank,
  xpNeededForLevel,
} from '../../../features/gamification/hunterSystemEngine.ts';
import {
  analyzeTrainingHistory,
  applyDailyRewardCaps,
  buildAdaptiveTrainingRecommendation,
  buildPublicHealthRankingPayload,
  buildWeeklyTrainingReview,
  computeCompoundLiftPercentile,
  computeHealthConsistencyStreak,
  CUSTOM_SESSION_ACTIVITIES,
  DAILY_GOLD_CAP,
  DAILY_XP_CAP,
  DEFAULT_HEALTH_ACCENT_HEX,
  defaultHealthSystemState,
  evaluateDailyHealthQuests,
  evaluateSystemAchievements,
  filterSafeExercises,
  generateTargetedMuscleWorkout,
  generateTrainingSplit,
  getSystemStatCeilings,
  HEALTH_SYSTEM_ACHIEVEMENTS,
  HEALTH_SYSTEM_BOSSES,
  HEALTH_SYSTEM_EXERCISES,
  HEALTH_SYSTEM_STORE_ITEMS,
  isBossUnlockEligible,
  isTrainingDayToday,
  loadHealthSystemState,
  previewBusyGapShift,
  purchaseSystemStoreItem,
  saveHealthSystemState,
  suggestActivityForSlot,
  TARGET_MUSCLE_GROUPS,
  toggleEquipSystemItem,
  validateHealthSystemBackupPayload,
  validateHexColor,
  type CustomHealthRoutine,
  type HealthLimitationId,
  type HealthSystemExercise,
  type HealthSystemProfile,
  type HealthSystemRole,
  type HealthSystemState,
  type HealthThemePresetId,
  type StrengthBenchmarkRecord,
  type UnitSystem,
  type WorkoutFeedbackEntry,
} from '../../../lib/fitness/healthSystemEngine.ts';
import { joinStudySquadByCode } from '../../../lib/leaderboardService.ts';
import type { FocusSession, Task, TimeBlock } from '../../../types/index.ts';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput } from '../../ui/ThemePrimitives.tsx';
import { HealthSystemOnboarding } from './HealthSystemOnboarding.tsx';

type SystemTab =
  | 'dashboard'
  | 'training'
  | 'boss'
  | 'store'
  | 'focus'
  | 'social'
  | 'analytics'
  | 'profile';

interface HealthSystemHubProps {
  uid: string;
  fitnessStore: FitnessStore;
  persistFitnessStore: (updater: (prev: FitnessStore) => FitnessStore) => void;
  onNavigateFitnessTab?: (tab: 'diet' | 'home_workout' | 'workouts' | 'hiit' | 'daily' | 'body') => void;
}

export const HealthSystemHub: React.FC<HealthSystemHubProps> = ({
  uid,
  fitnessStore,
  persistFitnessStore,
  onNavigateFitnessTab,
}) => {
  const {
    firebaseUser,
    settings,
    showToast,
    confirmAction,
    isRunning,
    timerMode,
    timeLeft,
    totalDuration,
    startTimer,
    pauseTimer,
    resetTimer,
    switchTimerMode,
    setCustomDuration,
  } = useApp();

  const tz = settings?.timezone || DEFAULT_TIMEZONE;
  const todayStr = useMemo(() => getTodayDateString(tz), [tz]);
  const soundEnabled = (settings?.soundEnabled ?? true);
  const soundVolume = settings?.soundVolume ?? 70;

  const [systemState, setSystemState] = useState<HealthSystemState>(() =>
    loadHealthSystemState(uid, fitnessStore.profile)
  );
  const [activeTab, setActiveTab] = useState<SystemTab>('dashboard');
  const [editingOnboarding, setEditingOnboarding] = useState(false);

  // Account switching isolation
  useEffect(() => {
    setSystemState(loadHealthSystemState(uid, fitnessStore.profile));
    setEditingOnboarding(false);
  }, [uid]);

  const persistSystem = (updater: (prev: HealthSystemState) => HealthSystemState) => {
    setSystemState((prev) => {
      const next = updater(prev);
      saveHealthSystemState(uid, next);
      return next;
    });
  };

  // Canonical Hunter progression
  const hunterState = useMemo(() => loadHunterState(uid, todayStr), [uid, todayStr, systemState]);
  const hunterRankInfo = useMemo(
    () => resolveHunterRank(hunterState.totalPomodoros || 0),
    [hunterState.totalPomodoros]
  );
  const homeWorkoutStore = useMemo(() => loadHomeWorkoutStore(uid), [uid, systemState]);
  const mobilityStore = useMemo(() => loadMobilityStore(uid), [uid, systemState]);
  const recoveryStore = useMemo(() => loadRecoveryStore(uid), [uid, systemState]);
  const hydrationStreak = useMemo(
    () => computeHydrationStreak(fitnessStore.dailyLogs, todayStr, fitnessStore.profile.waterTargetMl || 3000),
    [fitnessStore.dailyLogs, fitnessStore.profile.waterTargetMl, todayStr]
  );
  const healthConsistencyStreak = useMemo(
    () => computeHealthConsistencyStreak(fitnessStore, homeWorkoutStore, todayStr),
    [fitnessStore, homeWorkoutStore, todayStr]
  );

  // Canonical Tasks, Time Blocks, Focus Sessions, Social
  const [tasks, setTasks] = useState<Task[]>([]);
  const [timeBlocks, setTimeBlocks] = useState<TimeBlock[]>([]);
  const [focusSessions, setFocusSessions] = useState<FocusSession[]>([]);
  const [socialOverview, setSocialOverview] = useState<Awaited<ReturnType<typeof api.getSocialOverview>> | null>(null);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskPriority, setNewTaskPriority] = useState<'low' | 'medium' | 'high'>('medium');
  const [newBlockTitle, setNewBlockTitle] = useState('');
  const [newBlockStart, setNewBlockStart] = useState('17:00');
  const [newBlockDuration, setNewBlockDuration] = useState(45);
  const [slotSuggestion, setSlotSuggestion] = useState<string | null>(null);
  const [showGapModal, setShowGapModal] = useState(false);
  const [gapStart, setGapStart] = useState('10:45');
  const [gapDuration, setGapDuration] = useState(60);
  const [gapLabel, setGapLabel] = useState('Busy');
  const [gapPreviewPending, setGapPreviewPending] = useState(false);
  const [gapApplying, setGapApplying] = useState(false);
  const [customAccentDraft, setCustomAccentDraft] = useState<string>(
    () => systemState.profile.themePreference?.accentColor || DEFAULT_HEALTH_ACCENT_HEX
  );
  const [showMuscleModal, setShowMuscleModal] = useState(false);
  const [selectedTargetMuscles, setSelectedTargetMuscles] = useState<string[]>(['chest', 'arms']);
  const [targetedWorkoutPlan, setTargetedWorkoutPlan] = useState<ReturnType<typeof generateTargetedMuscleWorkout> | null>(null);
  const [overrideRestDay, setOverrideRestDay] = useState(false);
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [guideStep, setGuideStep] = useState(1);
  const [questCountdown, setQuestCountdown] = useState('00:00:00');
  const [customSessionActivityId, setCustomSessionActivityId] = useState<string>('pushups');
  const [customSessionReps, setCustomSessionReps] = useState<number>(20);
  const [customSessionSets, setCustomSessionSets] = useState<number>(2);
  const [weightLogInput, setWeightLogInput] = useState<string>('');

  // Training Split & Exercise Library state
  const [targetMuscle, setTargetMuscle] = useState<HealthSystemExercise['muscleGroup'] | 'auto'>('auto');
  const [splitSeed, setSplitSeed] = useState(0);
  const [pendingSplitSeed, setPendingSplitSeed] = useState<number | null>(null);
  const [skippedExerciseIds, setSkippedExerciseIds] = useState<string[]>([]);
  const [exerciseSearch, setExerciseSearch] = useState('');
  const [exerciseMuscleFilter, setExerciseMuscleFilter] = useState<string>('all');

  // Optional subjective post-workout feedback state
  const [fbRpe, setFbRpe] = useState<string>('');
  const [fbEnergy, setFbEnergy] = useState<string>('');
  const [fbSoreness, setFbSoreness] = useState<string>('');
  const [fbRecovery, setFbRecovery] = useState<'' | 'low' | 'moderate' | 'good'>('');
  const [fbEffort, setFbEffort] = useState<'' | 'too_easy' | 'appropriate' | 'too_difficult'>('');

  // Custom Routine Builder state
  const [routineName, setRoutineName] = useState('');
  const [routineExerciseIds, setRoutineExerciseIds] = useState<string[]>([]);
  const [editingRoutineId, setEditingRoutineId] = useState<string | null>(null);

  // Workout Logger state
  const [logTitle, setLogTitle] = useState('');
  const [logCategory, setLogCategory] = useState<WorkoutCategory>('home');
  const [logExercise, setLogExercise] = useState('Push-Ups');
  const [logSets, setLogSets] = useState(3);
  const [logReps, setLogReps] = useState(12);
  const [logWeight, setLogWeight] = useState(0);
  const [logDurationMin, setLogDurationMin] = useState(30);
  const [logNotes, setLogNotes] = useState('');

  // Benchmark input state
  const [benchKey, setBenchKey] = useState<StrengthBenchmarkRecord['exerciseKey']>('pushups');
  const [benchValue, setBenchValue] = useState('');

  // Focus custom minutes
  const [customFocusMin, setCustomFocusMin] = useState(35);

  // Social create/join guild
  const [guildName, setGuildName] = useState('');
  const [inviteCodeInput, setInviteCodeInput] = useState('');

  // Analytics date range
  const [analyticsRangeDays, setAnalyticsRangeDays] = useState<7 | 14 | 30>(7);

  // Profile import ref
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const loadCanonicalIntegrations = async () => {
    const [tskRes, blkRes, sessRes, socRes] = await Promise.allSettled([
      api.getTasks(),
      api.getTimeBlocks(todayStr),
      api.getFocusSessions(),
      api.getSocialOverview(),
    ]);
    if (tskRes.status === 'fulfilled') setTasks(tskRes.value.filter((t) => !t.deletedAt));
    if (blkRes.status === 'fulfilled') setTimeBlocks(blkRes.value.filter((b) => !b.deletedAt));
    if (sessRes.status === 'fulfilled') setFocusSessions(sessRes.value);
    if (socRes.status === 'fulfilled') setSocialOverview(socRes.value);
  };

  useEffect(() => {
    void loadCanonicalIntegrations();
  }, [uid, todayStr]);

  // Live System Notice countdown to midnight
  useEffect(() => {
    const updateCountdown = () => {
      const now = new Date();
      const end = new Date(now);
      end.setHours(24, 0, 0, 0);
      const diffSec = Math.max(0, Math.floor((end.getTime() - now.getTime()) / 1000));
      const h = Math.floor(diffSec / 3600);
      const m = Math.floor((diffSec % 3600) / 60);
      const s = diffSec % 60;
      setQuestCountdown(
        `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
      );
    };
    updateCountdown();
    const id = window.setInterval(updateCountdown, 1000);
    return () => window.clearInterval(id);
  }, []);

  const mobilityTodayCount = useMemo(
    () => mobilityStore.history.filter((h) => h.completedAt.slice(0, 10) === todayStr).length,
    [mobilityStore.history, todayStr]
  );
  const recoveryPlannedToday = useMemo(
    () => recoveryStore.restDays.some((r) => r.dateKey === todayStr),
    [recoveryStore.restDays, todayStr]
  );

  const todayFocusMinutes = useMemo(() => {
    return Math.round(
      focusSessions
        .filter((s) => s.completed && s.mode === 'work' && s.startedAt.slice(0, 10) === todayStr)
        .reduce((sum, s) => sum + (s.durationSeconds || 0), 0) / 60
    );
  }, [focusSessions, todayStr]);

  const dailyQuests = useMemo(
    () =>
      evaluateDailyHealthQuests({
        fitnessStore,
        homeWorkoutStore,
        systemState,
        todayStr,
        mobilityTodayCount,
        recoveryPlannedToday,
        todayFocusMinutes,
      }),
    [fitnessStore, homeWorkoutStore, systemState, todayStr, mobilityTodayCount, recoveryPlannedToday, todayFocusMinutes]
  );

  const totalQuestsCompletedEver = useMemo(
    () =>
      Object.values(systemState.claimedDailyQuestsByDate).reduce(
        (sum, arr) => sum + arr.length,
        0
      ),
    [systemState.claimedDailyQuestsByDate]
  );

  const availableCoins = Math.max(
    0,
    (fitnessStore.totalFitnessTokensEarned || 0) - (systemState.systemCoinsSpent || 0)
  );

  const generatedSplit = useMemo(
    () => generateTrainingSplit(systemState.profile, fitnessStore.workouts, targetMuscle, splitSeed),
    [systemState.profile, fitnessStore.workouts, targetMuscle, splitSeed]
  );

  const trainingAnalysis = useMemo(
    () =>
      analyzeTrainingHistory({
        workouts: fitnessStore.workouts,
        homeSessions: homeWorkoutStore.sessions,
        feedback: systemState.workoutFeedback || [],
        plannedDaysPerWeek: systemState.profile.trainingDaysPerWeek,
        todayStr,
      }),
    [
      fitnessStore.workouts,
      homeWorkoutStore.sessions,
      systemState.workoutFeedback,
      systemState.profile.trainingDaysPerWeek,
      todayStr,
    ]
  );

  const adaptiveRecommendation = useMemo(
    () =>
      buildAdaptiveTrainingRecommendation({
        profile: systemState.profile,
        recentWorkouts: fitnessStore.workouts,
        analysis: trainingAnalysis,
        targetMuscleFilter: targetMuscle,
        variationSeed: pendingSplitSeed ?? splitSeed,
      }),
    [systemState.profile, fitnessStore.workouts, trainingAnalysis, targetMuscle, pendingSplitSeed, splitSeed]
  );

  const weeklyReview = useMemo(() => buildWeeklyTrainingReview(trainingAnalysis), [trainingAnalysis]);

  const safeExercises = useMemo(
    () =>
      filterSafeExercises(
        HEALTH_SYSTEM_EXERCISES,
        systemState.profile.equipment,
        systemState.profile.limitations
      ),
    [systemState.profile.equipment, systemState.profile.limitations]
  );

  const filteredLibrary = useMemo(() => {
    const q = exerciseSearch.trim().toLowerCase();
    return HEALTH_SYSTEM_EXERCISES.filter((ex) => {
      if (exerciseMuscleFilter !== 'all' && ex.muscleGroup !== exerciseMuscleFilter) return false;
      if (q && !ex.name.toLowerCase().includes(q) && !ex.muscleGroup.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [exerciseSearch, exerciseMuscleFilter]);

  const existingPrMap = useMemo(() => computeExercisePrMap(fitnessStore.workouts), [fitnessStore.workouts]);

  const totalFocusMinutes = useMemo(() => {
    return Math.round(
      focusSessions
        .filter((s) => s.completed && s.mode === 'work')
        .reduce((sum, s) => sum + (s.durationSeconds || 0), 0) / 60
    );
  }, [focusSessions]);

  // --- Handlers ---
  const handleClaimDailyQuest = (questId: string) => {
    const q = dailyQuests.find((item) => item.id === questId);
    if (!q || !q.completed || q.claimed) return;
    persistSystem((prev) => ({
      ...prev,
      claimedDailyQuestsByDate: {
        ...prev.claimedDailyQuestsByDate,
        [todayStr]: Array.from(new Set([...(prev.claimedDailyQuestsByDate[todayStr] || []), questId])),
      },
    }));
    persistFitnessStore((prev) => ({
      ...prev,
      totalFitnessTokensEarned: (prev.totalFitnessTokensEarned || 0) + q.rewardCoins,
    }));
    awardFitnessGamingBonus(uid, q.rewardCoins, 1);
    if (soundEnabled && systemState.profile.soundEffects) {
      playTaskCompleteSound(true, soundVolume);
    }
    showToast(`Quest claimed! +${q.rewardCoins} Gaming Tokens (+1 Boss Ticket)`, 'success');
  };

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskTitle.trim()) return;
    try {
      const created = await api.createTask({
        title: newTaskTitle.trim(),
        priority: newTaskPriority,
        dueDate: todayStr,
      });
      setTasks((prev) => [created, ...prev]);
      setNewTaskTitle('');
      showToast('Task added to FocusFlow Tasks', 'success');
    } catch {
      showToast('Could not create task', 'error');
    }
  };

  const gapPreview = useMemo(() => {
    const [hh, mm] = gapStart.split(':').map(Number);
    const startMinute = Math.max(0, (hh || 10) * 60 + (mm || 0));
    return previewBusyGapShift(timeBlocks, startMinute, gapDuration || 60);
  }, [timeBlocks, gapStart, gapDuration]);

  const formatMinuteLabel = (min: number) => {
    const h = Math.floor(min / 60);
    const m = min % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  };

  const handleInsertBusyGap = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gapPreviewPending) {
      setGapPreviewPending(true);
      return;
    }
    setGapApplying(true);
    try {
      const created = await api.createTimeBlock({
        title: `⚠ ${gapLabel.trim() || 'Busy'}`,
        date: todayStr,
        startMinute: gapPreview.busyStartMinute,
        endMinute: gapPreview.busyEndMinute,
        category: 'admin',
      });
      const shiftResults = await Promise.allSettled(
        gapPreview.shiftedBlocks.map((item) =>
          api.updateTimeBlock(item.block.id, {
            startMinute: item.newStartMinute,
            endMinute: item.newEndMinute,
          })
        )
      );
      const updatedMap = new Map<string, TimeBlock>();
      for (const res of shiftResults) {
        if (res.status === 'fulfilled') {
          updatedMap.set(res.value.id, res.value);
        }
      }
      const shiftedOk = updatedMap.size;
      const shiftFailed = gapPreview.shiftedBlocks.length - shiftedOk;
      if (shiftFailed > 0) {
        await Promise.allSettled([
          api.deleteTimeBlock(created.id),
          ...Array.from(updatedMap.keys()).map((id) => {
            const orig = gapPreview.shiftedBlocks.find((s) => s.block.id === id);
            return orig
              ? api.updateTimeBlock(id, {
                  startMinute: orig.originalStartMinute,
                  endMinute: orig.originalEndMinute,
                })
              : Promise.resolve(null);
          }),
        ]);
        showToast('Could not shift all colliding blocks; busy gap rolled back', 'error');
        return;
      }
      setTimeBlocks((prev) => [
        ...prev.map((b) => updatedMap.get(b.id) || b),
        created,
      ]);
      setGapPreviewPending(false);
      setShowGapModal(false);
      showToast(
        shiftedOk > 0
          ? `Busy gap inserted & ${shiftedOk} colliding block(s) shifted`
          : 'Busy gap inserted into Time Blocks',
        'success'
      );
    } catch {
      showToast('Could not insert busy gap', 'error');
    } finally {
      setGapApplying(false);
    }
  };

  const handleLogCustomActivitySession = (e: React.FormEvent) => {
    e.preventDefault();
    const act = CUSTOM_SESSION_ACTIVITIES.find((a) => a.id === customSessionActivityId) || CUSTOM_SESSION_ACTIVITIES[0];
    const sets = Math.max(1, customSessionSets || 1);
    const reps = Math.max(1, customSessionReps || 1);
    const rawXp = act.xpPerSet * sets;
    const rawGold = act.goldPerSet * sets;

    const cappedSnapshot = applyDailyRewardCaps(systemState, todayStr, rawXp, rawGold);
    const grantedGold = cappedSnapshot.coinsGranted;
    persistSystem((prev) => {
      const capped = applyDailyRewardCaps(prev, todayStr, rawXp, rawGold);
      const ceilings = getSystemStatCeilings(prev.equippedItemIds);
      const curStats = prev.hunterStats || { strength: 13, agility: 12, vitality: 14, sense: 10 };
      const statKey = act.stat;
      const nextStatVal = Math.min(ceilings[statKey], curStats[statKey] + 1);
      return {
        ...capped.state,
        hunterStats: { ...curStats, [statKey]: nextStatVal },
      };
    });

    const newLog: WorkoutLog = {
      id: `wk_act_${Date.now()}`,
      date: todayStr,
      title: `${act.label} (${sets}x${reps})`,
      category: act.stat === 'agility' ? 'cardio' : 'home',
      durationMinutes: Math.max(10, sets * 8),
      exercises: [{ id: `ex_${Date.now()}`, name: act.label, sets, reps, weightKg: 0 }],
      prsBroken: [],
      createdAt: new Date().toISOString(),
    };
    persistFitnessStore((prev) => ({
      ...prev,
      workouts: [newLog, ...prev.workouts],
      totalFitnessTokensEarned: (prev.totalFitnessTokensEarned || 0) + grantedGold,
    }));
    awardFitnessGamingBonus(uid, grantedGold, 1);
    showToast(
      `Logged ${act.label}: +${grantedGold} Gaming Tokens (local daily cap ${dailyGoldUsed + grantedGold}/${DAILY_GOLD_CAP})`,
      'success'
    );
  };

  const handleToggleTask = async (taskId: string) => {
    const existing = tasks.find((t) => t.id === taskId);
    if (!existing) return;
    const nextDone = existing.status !== 'completed';
    try {
      const updated = await api.updateTask(taskId, {
        status: nextDone ? 'completed' : 'todo',
        completedAt: nextDone ? new Date().toISOString() : null,
      });
      setTasks((prev) => prev.map((t) => (t.id === taskId ? updated : t)));
    } catch {
      showToast('Could not update task', 'error');
    }
  };

  const handleAddTimeBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBlockTitle.trim()) return;
    const [hh, mm] = newBlockStart.split(':').map(Number);
    const startMinute = Math.max(0, (hh || 17) * 60 + (mm || 0));
    const endMinute = Math.min(24 * 60, startMinute + Math.max(15, newBlockDuration));
    try {
      const created = await api.createTimeBlock({
        title: newBlockTitle.trim(),
        date: todayStr,
        startMinute,
        endMinute,
        category: 'deep_work',
      });
      setTimeBlocks((prev) => [...prev, created]);
      setNewBlockTitle('');
      showToast('Time block added to Calendar', 'success');
    } catch {
      showToast('Could not add time block', 'error');
    }
  };

  const handleToggleTimeBlock = async (blockId: string) => {
    const existing = timeBlocks.find((b) => b.id === blockId);
    if (!existing) return;
    try {
      const updated = await api.updateTimeBlock(blockId, { completed: !existing.completed });
      setTimeBlocks((prev) => prev.map((b) => (b.id === blockId ? updated : b)));
    } catch {
      showToast('Could not toggle time block', 'error');
    }
  };

  const handleLogSplitAsWorkout = () => {
    const newLog: WorkoutLog = {
      id: `wk_sys_${Date.now()}`,
      date: todayStr,
      title: generatedSplit.splitTitle,
      category: systemState.profile.goal === 'endurance' ? 'cardio' : 'home',
      durationMinutes: generatedSplit.estimatedMinutes,
      exercises: generatedSplit.exercises.map((ex, idx) => ({
        id: `ex_${idx}_${Date.now()}`,
        name: ex.name,
        sets: ex.defaultSets,
        reps: parseInt(ex.defaultReps, 10) || 10,
        weightKg: 0,
      })),
      prsBroken: [],
      createdAt: new Date().toISOString(),
    };
    persistFitnessStore((prev) => ({
      ...prev,
      workouts: [newLog, ...prev.workouts],
      totalFitnessTokensEarned: (prev.totalFitnessTokensEarned || 0) + 10,
    }));
    awardFitnessGamingBonus(uid, 10, 1);
    if (soundEnabled && systemState.profile.soundEffects) {
      playTaskCompleteSound(true, soundVolume);
    }
    showToast('Workout logged! +10 Gaming Tokens (+1 Boss Ticket)', 'success');
  };

  const handleLogManualWorkout = (e: React.FormEvent) => {
    e.preventDefault();
    const title = logTitle.trim() || `${logExercise} Session`;
    const newLog: WorkoutLog = {
      id: `wk_man_${Date.now()}`,
      date: todayStr,
      title,
      category: logCategory,
      durationMinutes: Math.max(5, logDurationMin),
      exercises: [
        {
          id: `ex_${Date.now()}`,
          name: logExercise.trim() || 'Exercise',
          sets: Math.max(1, logSets),
          reps: Math.max(1, logReps),
          weightKg: Math.max(0, logWeight),
        },
      ],
      prsBroken: [],
      createdAt: new Date().toISOString(),
    };
    const newPrs = detectNewPrs(fitnessStore.workouts, newLog.exercises);
    persistFitnessStore((prev) => ({
      ...prev,
      workouts: [newLog, ...prev.workouts],
      totalFitnessTokensEarned: (prev.totalFitnessTokensEarned || 0) + 10,
    }));
    awardFitnessGamingBonus(uid, 10, 1);
    setLogTitle('');
    setLogNotes('');
    showToast(
      newPrs.length > 0
        ? `Workout logged with ${newPrs.length} new PR(s)! +10 Gaming Tokens`
        : 'Workout logged! +10 Gaming Tokens',
      'success'
    );
  };

  const handleSaveCustomRoutine = () => {
    if (!routineName.trim() || routineExerciseIds.length === 0) {
      showToast('Enter a routine name and select at least one exercise', 'error');
      return;
    }
    const chosen = routineExerciseIds
      .map((id) => HEALTH_SYSTEM_EXERCISES.find((e) => e.id === id))
      .filter((e): e is HealthSystemExercise => Boolean(e));
    const nowIso = new Date().toISOString();

    if (editingRoutineId) {
      persistSystem((prev) => ({
        ...prev,
        customRoutines: prev.customRoutines.map((r) =>
          r.id === editingRoutineId
            ? {
                ...r,
                name: routineName.trim(),
                targetMuscles: Array.from(new Set(chosen.map((c) => c.muscleGroup))),
                exercises: chosen.map((c) => ({
                  exerciseId: c.id,
                  name: c.name,
                  sets: c.defaultSets,
                  reps: c.defaultReps,
                  restSeconds: c.restSeconds,
                })),
                updatedAt: nowIso,
              }
            : r
        ),
      }));
      setEditingRoutineId(null);
      showToast('Custom routine updated', 'success');
    } else {
      const created: CustomHealthRoutine = {
        id: `cr_${Date.now()}`,
        name: routineName.trim(),
        targetMuscles: Array.from(new Set(chosen.map((c) => c.muscleGroup))),
        exercises: chosen.map((c) => ({
          exerciseId: c.id,
          name: c.name,
          sets: c.defaultSets,
          reps: c.defaultReps,
          restSeconds: c.restSeconds,
        })),
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      persistSystem((prev) => ({
        ...prev,
        customRoutines: [created, ...prev.customRoutines],
      }));
      showToast('Custom routine saved', 'success');
    }
    setRoutineName('');
    setRoutineExerciseIds([]);
  };

  const handleStartCustomRoutine = (routine: CustomHealthRoutine) => {
    const alreadyLoggedToday = (systemState.loggedRoutineIdsByDate?.[todayStr] || []).includes(routine.id);
    const grantedGold = alreadyLoggedToday
      ? 0
      : applyDailyRewardCaps(systemState, todayStr, 48, 16).coinsGranted;
    if (!alreadyLoggedToday) {
      persistSystem((prev) => {
        const capped = applyDailyRewardCaps(prev, todayStr, 48, 16);
        return {
          ...capped.state,
          loggedRoutineIdsByDate: {
            ...(prev.loggedRoutineIdsByDate || {}),
            [todayStr]: [...(prev.loggedRoutineIdsByDate?.[todayStr] || []), routine.id],
          },
        };
      });
    }
    const newLog: WorkoutLog = {
      id: `wk_cr_${Date.now()}`,
      date: todayStr,
      title: routine.name,
      category: 'custom',
      durationMinutes: Math.max(15, routine.exercises.length * 8),
      exercises: routine.exercises.map((ex, i) => ({
        id: `ex_${i}_${Date.now()}`,
        name: ex.name,
        sets: ex.sets,
        reps: parseInt(ex.reps, 10) || 10,
        weightKg: 0,
      })),
      prsBroken: [],
      createdAt: new Date().toISOString(),
    };
    persistFitnessStore((prev) => ({
      ...prev,
      workouts: [newLog, ...prev.workouts],
      totalFitnessTokensEarned: (prev.totalFitnessTokensEarned || 0) + grantedGold,
    }));
    if (grantedGold > 0) {
      awardFitnessGamingBonus(uid, grantedGold, 1);
    }
    showToast(
      alreadyLoggedToday
        ? `Logged "${routine.name}" (same-day repeat: no duplicate Tokens)`
        : `Workout Logged: "${routine.name}" (+${grantedGold} Gaming Tokens)`,
      alreadyLoggedToday ? 'info' : 'success'
    );
  };

  const handleChallengeBoss = (bossId: string) => {
    const boss = HEALTH_SYSTEM_BOSSES.find((b) => b.id === bossId);
    if (!boss) return;
    if (systemState.defeatedBossIds.includes(bossId)) {
      showToast('Boss already cleared', 'info');
      return;
    }
    const eligible = isBossUnlockEligible({
      boss,
      workoutsCount: fitnessStore.workouts.length + homeWorkoutStore.sessions.length,
      completedQuestsCount: totalQuestsCompletedEver + dailyQuests.filter((q) => q.completed).length,
      streakDays: healthConsistencyStreak,
    });
    if (!eligible) {
      showToast('Boss unlock requirements not yet met', 'error');
      return;
    }
    persistSystem((prev) => ({
      ...prev,
      defeatedBossIds: [...prev.defeatedBossIds, boss.id],
      bossHistory: [
        {
          bossId: boss.id,
          bossName: boss.name,
          completedAt: new Date().toISOString(),
          rewardXp: boss.rewardXp,
          rewardCoins: boss.rewardCoins,
        },
        ...prev.bossHistory,
      ],
    }));
    persistFitnessStore((prev) => ({
      ...prev,
      totalFitnessTokensEarned: (prev.totalFitnessTokensEarned || 0) + boss.rewardCoins,
    }));
    awardFitnessGamingBonus(uid, boss.rewardCoins, 2);
    if (soundEnabled && systemState.profile.soundEffects) {
      playTaskCompleteSound(true, soundVolume);
    }
    showToast(`Boss Defeated: ${boss.name}! +${boss.rewardCoins} Gaming Tokens (+2 Boss Tickets)`, 'success');
  };

  const handleBuyStoreItem = (itemId: string) => {
    const res = purchaseSystemStoreItem(systemState, itemId, availableCoins);
    if (!res.ok) {
      showToast(res.reason || 'Purchase failed', 'error');
      return;
    }
    setSystemState(res.state);
    saveHealthSystemState(uid, res.state);
    if (soundEnabled && systemState.profile.soundEffects) {
      playClickSound(true, soundVolume);
    }
    showToast(`Purchased & equipped ${res.item?.name}!`, 'success');
  };

  const handleResetHealthSystem = async () => {
    const confirmed = await confirmAction({
      title: 'Reset Health System Data?',
      message: 'This resets your local Health System profile, custom routines, benchmarks, and boss history for this account only.',
      confirmLabel: 'Reset Health System',
      tone: 'danger',
    });
    if (!confirmed) return;
    const fresh = defaultHealthSystemState(fitnessStore.profile);
    setSystemState(fresh);
    saveHealthSystemState(uid, fresh);
    showToast('Health System reset for current account', 'info');
  };

  const levelXpTarget = xpNeededForLevel(hunterState.level || 1);
  const levelProgressPct = Math.min(100, Math.round(((hunterState.xp || 0) / Math.max(1, levelXpTarget)) * 100));
  const publicRankingPreview = buildPublicHealthRankingPayload({
    profile: systemState.profile,
    rank: hunterRankInfo.current.rank,
    level: hunterState.level || 1,
    weeklyXp: hunterState.xp || 0,
    lifetimeXp: (hunterState.level || 1) * 100 + (hunterState.xp || 0),
    bestStreak: healthConsistencyStreak,
    completedQuests: totalQuestsCompletedEver,
  });

  const statCeilings = useMemo(
    () => getSystemStatCeilings(systemState.equippedItemIds),
    [systemState.equippedItemIds]
  );
  const hunterBodyStats = systemState.hunterStats || { strength: 13, agility: 12, vitality: 14, sense: 10 };
  const dailyXpUsed = systemState.dailyXpEarnedByDate?.[todayStr] || 0;
  const dailyGoldUsed = systemState.dailyGoldEarnedByDate?.[todayStr] || 0;
  const isTrainingToday = useMemo(
    () => isTrainingDayToday(systemState.profile, todayStr),
    [systemState.profile, todayStr]
  );
  const unlockedAchievementIds = useMemo(
    () =>
      evaluateSystemAchievements({
        state: systemState,
        workoutsCount: fitnessStore.workouts.length + homeWorkoutStore.sessions.length,
        streakDays: healthConsistencyStreak,
        questsClaimedCount: totalQuestsCompletedEver,
        focusSessionsCount: focusSessions.filter((s) => s.completed).length,
        weightEntriesCount: fitnessStore.weightHistory.length,
        prCount: trainingAnalysis.prCount,
      }),
    [
      systemState,
      fitnessStore.workouts.length,
      homeWorkoutStore.sessions.length,
      hydrationStreak,
      healthConsistencyStreak,
      totalQuestsCompletedEver,
      focusSessions,
      fitnessStore.weightHistory.length,
      trainingAnalysis.prCount,
    ]
  );

  const lastNDaysLogs = useMemo(
    () => getLast7DaysHealthLogs(fitnessStore.dailyLogs, todayStr),
    [fitnessStore.dailyLogs, todayStr]
  );

  // --- Onboarding Gate (placed after all hooks to satisfy Rules of Hooks) ---
  if (!systemState.profile.onboardingCompleted || editingOnboarding) {
    return (
      <HealthSystemOnboarding
        initialProfile={systemState.profile}
        onCancel={systemState.profile.onboardingCompleted ? () => setEditingOnboarding(false) : undefined}
        onComplete={(completedProfile) => {
          persistSystem((prev) => ({ ...prev, profile: completedProfile }));
          persistFitnessStore((prev) => ({
            ...prev,
            profile: {
              ...prev.profile,
              heightCm: completedProfile.heightCm ?? prev.profile.heightCm,
              weightKg: completedProfile.weightKg ?? prev.profile.weightKg,
              age: completedProfile.age ?? prev.profile.age,
              goal:
                completedProfile.goal === 'strength'
                  ? 'bulk'
                  : completedProfile.goal === 'fat_loss'
                  ? 'cut'
                  : 'maintain',
            },
          }));
          setEditingOnboarding(false);
          if (soundEnabled && systemState.profile.soundEffects) {
            playTaskCompleteSound(true, soundVolume);
          }
          showToast('THE SYSTEM calibrated to your Hunter profile!', 'success');
        }}
      />
    );
  }

  const navItems: Array<{ id: SystemTab; label: string; icon: React.FC<{ className?: string }> }> = [
    { id: 'dashboard', label: 'Dashboard', icon: Shield },
    { id: 'training', label: 'Training', icon: Dumbbell },
    { id: 'boss', label: 'Boss Arena', icon: Swords },
    { id: 'store', label: 'Store', icon: ShoppingBag },
    { id: 'focus', label: 'Focus', icon: Clock },
    { id: 'social', label: 'Social', icon: Users },
    { id: 'analytics', label: 'Analytics', icon: BarChart3 },
    { id: 'profile', label: 'Profile', icon: User },
  ];

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const themePref = systemState.profile.themePreference || {
    presetId: 'system-blue' as HealthThemePresetId,
    accentColor: DEFAULT_HEALTH_ACCENT_HEX,
  };
  const resolvedHealthAccent =
    validateHexColor(themePref.accentColor || '') || DEFAULT_HEALTH_ACCENT_HEX;
  const scopedThemeStyle: React.CSSProperties | undefined =
    themePref.presetId === 'inherit'
      ? undefined
      : ({
          '--ff-health-bg': '#0b0e15',
          '--ff-health-card': '#0f1523',
          '--ff-health-border': '#1e293f',
          '--ff-health-accent': resolvedHealthAccent,
          '--ff-accent': resolvedHealthAccent,
          '--ff-accent-text': resolvedHealthAccent,
          '--ff-accent-border': `${resolvedHealthAccent}55`,
          '--ff-accent-soft': `${resolvedHealthAccent}1a`,
          '--ff-surface-muted': '#0f1523',
          '--ff-border-color': '#1e293f',
          backgroundColor: 'var(--ff-health-bg)',
          border: '1px solid var(--ff-health-border)',
        } as React.CSSProperties);

  return (
    <div
      className={themePref.presetId === 'inherit' ? 'space-y-4' : 'space-y-4 rounded-2xl p-3 sm:p-4'}
      style={scopedThemeStyle}
    >
      {/* Sub-navigation inside THE SYSTEM */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <ThemeButton
                key={item.id}
                variant={active ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setActiveTab(item.id)}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </ThemeButton>
            );
          })}
        </div>
        <div className="flex items-center gap-2">
          <ThemeButton
            variant="secondary"
            size="sm"
            onClick={() => {
              setGuideStep(1);
              setShowGuideModal(true);
            }}
          >
            ? Guide
          </ThemeButton>
          <ThemeBadge tone="info">
            {availableCoins} Tokens · Rank {hunterRankInfo.current.rank}
          </ThemeBadge>
        </div>
      </div>

      {showGuideModal && (
        <ThemeCard className="p-5 border-[var(--ff-accent-border)] space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--ff-accent-text)]">
              THE SYSTEM Guided Tour · Step {guideStep} of 7
            </span>
            <button type="button" onClick={() => setShowGuideModal(false)} className="text-[var(--ff-text-muted)] underline">
              Close
            </button>
          </div>
          <p className="text-[var(--ff-text-primary)]">
            {guideStep === 1 && 'Dashboard: View your canonical Hunter Rank, Daily Health Quests (with midnight reset timer), Hunter Stats (STR/AGI/VIT/SEN), and Plan Your Day.'}
            {guideStep === 2 && 'Training: Follow your limitation-safe Training Split, target specific muscles, track compound lift percentiles, or log custom routines.'}
            {guideStep === 3 && 'Boss Arena: Clear the 6 sequential Gatekeepers from Trial Goblin (E) to The Architect (S) using verified workouts and streaks.'}
            {guideStep === 4 && 'Store: Spend Fitness Tokens on passive equipment & stat ceiling upgrades.'}
            {guideStep === 5 && 'Focus: Run synchronized FocusFlow sessions (25m / 45m / 60m / Custom) directly inside Health.'}
            {guideStep === 6 && 'Social & Stats: Opt-in to privacy-safe rankings, view 23 achievements, and log body weight trends.'}
            {guideStep === 7 && 'Profile: Toggle General vs Student mode, manage sound/sync consent, and export/restore backups.'}
          </p>
          <div className="flex justify-between">
            <ThemeButton variant="secondary" size="sm" disabled={guideStep === 1} onClick={() => setGuideStep((s) => Math.max(1, s - 1))}>
              Back
            </ThemeButton>
            <ThemeButton
              variant="primary"
              size="sm"
              onClick={() => (guideStep < 7 ? setGuideStep((s) => s + 1) : setShowGuideModal(false))}
            >
              {guideStep < 7 ? 'Next →' : 'Finish Tour'}
            </ThemeButton>
          </div>
        </ThemeCard>
      )}

      {/* 1. DASHBOARD */}
      {activeTab === 'dashboard' && (
        <div className="space-y-4">
          <ThemeCard className="p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[10px] font-mono uppercase tracking-widest text-[var(--ff-accent-text)]">
                  Hunter Health Identity · Canonical Progression
                </div>
                <h3 className="text-lg font-extrabold text-[var(--ff-text-primary)]">
                  {systemState.profile.codename} · Rank {hunterRankInfo.current.rank} (Lv.{hunterState.level || 1})
                </h3>
              </div>
              <div className="flex flex-wrap gap-2 text-xs">
                <ThemeBadge tone="success">🔥 {healthConsistencyStreak}d Streak</ThemeBadge>
                <ThemeBadge tone="neutral">
                  {dailyQuests.filter((q) => q.completed).length}/{dailyQuests.length} Quests Today
                </ThemeBadge>
              </div>
            </div>
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] font-mono text-[var(--ff-text-muted)]">
                <span>XP: {hunterState.xp || 0}</span>
                <span>Next Level: {levelXpTarget} XP ({levelProgressPct}%)</span>
              </div>
              <div className="h-2.5 rounded-full bg-[var(--ff-surface-muted)] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[var(--ff-accent)] transition-all"
                  style={{ width: `${levelProgressPct}%` }}
                />
              </div>
            </div>
          </ThemeCard>

          <ThemeCard className="p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-[var(--ff-text-primary)]">
                Adaptive Training Insights · Phase: {adaptiveRecommendation.phaseLabel}
              </div>
              <ThemeBadge tone="info">{adaptiveRecommendation.actionLabel}</ThemeBadge>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/40">
                <div className="text-[10px] text-[var(--ff-text-muted)]">Next Session</div>
                <div className="font-semibold truncate">{generatedSplit.splitTitle}</div>
              </div>
              <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/40">
                <div className="text-[10px] text-[var(--ff-text-muted)]">Weekly Consistency</div>
                <div className="font-mono font-bold">{trainingAnalysis.workoutsLast7Days}/{trainingAnalysis.plannedWorkoutsPerWeek} ({trainingAnalysis.adherencePct}%)</div>
              </div>
              <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/40">
                <div className="text-[10px] text-[var(--ff-text-muted)]">Reported Recovery</div>
                <div className="font-semibold capitalize">{trainingAnalysis.latestRecovery || 'Not logged'}</div>
              </div>
              <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/40">
                <div className="text-[10px] text-[var(--ff-text-muted)]">Upcoming Rest Day</div>
                <div className="font-semibold">{recoveryStore.restDays[0]?.dateKey || 'Flexible'}</div>
              </div>
            </div>
            <p className="text-[11px] text-[var(--ff-text-muted)]">
              Why: {adaptiveRecommendation.reasons[0]}
            </p>
          </ThemeCard>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Daily Health Quests */}
            <ThemeCard className="p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold text-[var(--ff-text-primary)] flex items-center gap-2">
                    <Target className="w-4 h-4 text-[var(--ff-accent-text)]" />
                    <span>Daily Quest · System Notice</span>
                  </h4>
                  <div className="text-[10px] font-mono text-[var(--ff-text-muted)]">
                    Resets in {questCountdown} · Daily XP: {dailyXpUsed}/{DAILY_XP_CAP} · Daily Gold: {dailyGoldUsed}/{DAILY_GOLD_CAP}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    persistSystem((prev) => ({
                      ...prev,
                      customObjectiveDoneByDate: {
                        ...prev.customObjectiveDoneByDate,
                        [todayStr]: !prev.customObjectiveDoneByDate[todayStr],
                      },
                    }))
                  }
                  className="text-[11px] font-semibold text-[var(--ff-accent-text)] underline"
                >
                  {systemState.customObjectiveDoneByDate[todayStr] ? 'Unmark Custom Goal' : 'Complete Custom Goal'}
                </button>
              </div>
              <div className="space-y-2">
                {dailyQuests.map((q) => (
                  <div
                    key={q.id}
                    className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)] flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[var(--ff-text-primary)]">{q.title}</div>
                      <div className="text-[11px] text-[var(--ff-text-muted)]">{q.requirementLabel}</div>
                    </div>
                    {q.claimed ? (
                      <ThemeBadge tone="success">Claimed</ThemeBadge>
                    ) : q.completed ? (
                      <ThemeButton variant="primary" size="sm" onClick={() => handleClaimDailyQuest(q.id)}>
                        Claim +{q.rewardXp} XP
                      </ThemeButton>
                    ) : (
                      <ThemeBadge tone="neutral">In Progress</ThemeBadge>
                    )}
                  </div>
                ))}
              </div>
            </ThemeCard>

            {/* Plan Your Day (Canonical Tasks + Time Blocks) */}
            <ThemeCard className="p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-bold text-[var(--ff-text-primary)] flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[var(--ff-accent-text)]" />
                  <span>Plan Your Day (FocusFlow Tasks &amp; Blocks)</span>
                </h4>
                <div className="flex flex-wrap gap-1.5">
                  <ThemeButton variant="secondary" size="sm" onClick={() => setShowGapModal((v) => !v)}>
                    + Insert Gap
                  </ThemeButton>
                  <ThemeButton
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      setSlotSuggestion(suggestActivityForSlot(systemState.profile, 30))
                    }
                  >
                    Get a Suggestion
                  </ThemeButton>
                </div>
              </div>
              {showGapModal && (
                <form
                  onSubmit={handleInsertBusyGap}
                  className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/50 border border-[var(--ff-border-color)] space-y-2.5 text-xs"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                    <ThemeInput
                      value={gapLabel}
                      onChange={(e) => {
                        setGapLabel(e.target.value);
                        setGapPreviewPending(false);
                      }}
                      placeholder="Busy label"
                    />
                    <ThemeInput
                      type="time"
                      value={gapStart}
                      onChange={(e) => {
                        setGapStart(e.target.value);
                        setGapPreviewPending(false);
                      }}
                    />
                    <ThemeInput
                      type="number"
                      min={5}
                      max={720}
                      value={gapDuration}
                      onChange={(e) => {
                        setGapDuration(Number(e.target.value));
                        setGapPreviewPending(false);
                      }}
                      placeholder="Min"
                    />
                    <ThemeButton type="submit" variant="primary" size="sm" disabled={gapApplying}>
                      {gapPreviewPending ? (gapApplying ? 'Applying...' : 'Confirm & Apply Gap') : 'Preview Shift'}
                    </ThemeButton>
                  </div>
                  {gapPreviewPending && (
                    <div className="p-2.5 rounded-lg bg-[var(--ff-accent-soft)] border border-[var(--ff-accent-border)] space-y-1.5">
                      <div className="font-semibold text-[var(--ff-accent-text)]">
                        Busy Slot: {formatMinuteLabel(gapPreview.busyStartMinute)}–{formatMinuteLabel(gapPreview.busyEndMinute)} ({gapPreview.shiftedBlocks.length} colliding block{gapPreview.shiftedBlocks.length === 1 ? '' : 's'} will shift)
                      </div>
                      {gapPreview.overflowCount > 0 && (
                        <div className="text-[11px] font-medium text-amber-400">
                          ⚠ {gapPreview.overflowCount} shifted block{gapPreview.overflowCount === 1 ? '' : 's'} reach 24:00 (end-of-day limit).
                        </div>
                      )}
                      {gapPreview.shiftedBlocks.length > 0 ? (
                        <ul className="space-y-1 text-[11px] text-[var(--ff-text-primary)]">
                          {gapPreview.shiftedBlocks.map((item) => (
                            <li key={item.block.id} className="flex justify-between gap-2">
                              <span className="truncate">{item.block.title}</span>
                              <span className="font-mono">
                                {formatMinuteLabel(item.originalStartMinute)}–{formatMinuteLabel(item.originalEndMinute)} → {formatMinuteLabel(item.newStartMinute)}–{formatMinuteLabel(item.newEndMinute)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <div className="text-[11px] text-[var(--ff-text-muted)]">
                          No existing blocks collide with this gap.
                        </div>
                      )}
                      <div className="flex gap-2 pt-1">
                        <ThemeButton
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => setGapPreviewPending(false)}
                        >
                          Edit Gap
                        </ThemeButton>
                      </div>
                    </div>
                  )}
                </form>
              )}
              {slotSuggestion && (
                <div className="p-2.5 rounded-xl bg-[var(--ff-accent-soft)] border border-[var(--ff-accent-border)] text-xs text-[var(--ff-accent-text)] flex flex-wrap items-center justify-between gap-2">
                  <span>Suggested: <strong>{slotSuggestion}</strong></span>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => setSlotSuggestion(suggestActivityForSlot(systemState.profile, 15))} className="underline text-[11px]">
                      Give Another
                    </button>
                    <button type="button" onClick={() => setSlotSuggestion(null)} className="underline text-[11px]">
                      Got It
                    </button>
                  </div>
                </div>
              )}

              <form onSubmit={handleAddTask} className="flex gap-2">
                <ThemeInput
                  value={newTaskTitle}
                  onChange={(e) => setNewTaskTitle(e.target.value)}
                  placeholder="Add task to FocusFlow Tasks..."
                />
                <select
                  value={newTaskPriority}
                  onChange={(e) => setNewTaskPriority(e.target.value as 'low' | 'medium' | 'high')}
                  className="h-10 rounded-xl px-2 text-xs ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                </select>
                <ThemeButton type="submit" variant="primary" size="sm">
                  <Plus className="w-4 h-4" />
                </ThemeButton>
              </form>

              <form onSubmit={handleAddTimeBlock} className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs">
                <div className="sm:col-span-2">
                  <ThemeInput
                    value={newBlockTitle}
                    onChange={(e) => setNewBlockTitle(e.target.value)}
                    placeholder="Add time block..."
                  />
                </div>
                <ThemeInput
                  type="time"
                  value={newBlockStart}
                  onChange={(e) => setNewBlockStart(e.target.value)}
                />
                <ThemeButton type="submit" variant="secondary" size="sm">
                  Add Block
                </ThemeButton>
              </form>

              <div className="space-y-1.5 max-h-56 overflow-y-auto text-xs">
                {tasks.slice(0, 5).map((t) => {
                  const isDone = t.status === 'completed';
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => handleToggleTask(t.id)}
                      className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[var(--ff-surface-muted)]/40 hover:bg-[var(--ff-surface-muted)] text-left"
                    >
                      <span className={isDone ? 'line-through text-[var(--ff-text-muted)]' : 'text-[var(--ff-text-primary)]'}>
                        {t.title}
                      </span>
                      <ThemeBadge tone={isDone ? 'success' : 'neutral'}>
                        {isDone ? 'Done' : 'Task'}
                      </ThemeBadge>
                    </button>
                  );
                })}
                {timeBlocks.slice(0, 4).map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => handleToggleTimeBlock(b.id)}
                    className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[var(--ff-surface-muted)]/40 hover:bg-[var(--ff-surface-muted)] text-left"
                  >
                    <span className={b.completed ? 'line-through text-[var(--ff-text-muted)]' : 'text-[var(--ff-text-primary)]'}>
                      {b.title}
                    </span>
                    <ThemeBadge tone={b.completed ? 'success' : 'info'}>Block</ThemeBadge>
                  </button>
                ))}
                {tasks.length === 0 && timeBlocks.length === 0 && (
                  <p className="text-[11px] text-[var(--ff-text-muted)] py-2">
                    No tasks or time blocks for today yet. Add one above to sync directly with FocusFlow Tasks &amp; Planner.
                  </p>
                )}
              </div>
            </ThemeCard>
          </div>

          {/* Hunter Stats (STR / AGI / VIT / SEN) + Rest Day / Target Specific Muscles */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <ThemeCard className="p-5 space-y-3 text-xs">
              <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">Hunter Stats</h4>
              {(
                [
                  { label: 'STRENGTH', val: hunterBodyStats.strength, max: statCeilings.strength },
                  { label: 'AGILITY', val: hunterBodyStats.agility, max: statCeilings.agility },
                  { label: 'VITALITY', val: hunterBodyStats.vitality, max: statCeilings.vitality },
                  { label: 'SENSE', val: hunterBodyStats.sense, max: statCeilings.sense },
                ] as const
              ).map((st) => (
                <div key={st.label} className="space-y-1">
                  <div className="flex justify-between font-mono text-[11px]">
                    <span>{st.label}</span>
                    <span>{st.val} / {st.max}</span>
                  </div>
                  <div className="h-2 rounded-full bg-[var(--ff-surface-muted)] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[var(--ff-accent)]"
                      style={{ width: `${Math.min(100, Math.round((st.val / st.max) * 100))}%` }}
                    />
                  </div>
                </div>
              ))}
            </ThemeCard>

            <ThemeCard className="p-5 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
                  {!isTrainingToday && !overrideRestDay ? 'Rest Day' : "Today's Training Split"}
                </h4>
                <div className="flex gap-1.5">
                  {!isTrainingToday && !overrideRestDay && (
                    <ThemeButton variant="secondary" size="sm" onClick={() => setOverrideRestDay(true)}>
                      Train Anyway
                    </ThemeButton>
                  )}
                  <ThemeButton variant="primary" size="sm" onClick={() => setShowMuscleModal((v) => !v)}>
                    Target Specific Muscles
                  </ThemeButton>
                </div>
              </div>
              {!isTrainingToday && !overrideRestDay ? (
                <p className="text-[var(--ff-text-muted)]">
                  Scheduled rest day based on your training days. Use Target Specific Muscles to generate an optional targeted session anytime.
                </p>
              ) : (
                <p className="text-[var(--ff-text-muted)]">
                  Active split: <strong>{(targetedWorkoutPlan || generatedSplit).splitTitle}</strong> · {(targetedWorkoutPlan || generatedSplit).exercises.length} exercises.
                </p>
              )}
              {showMuscleModal && (
                <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/50 border border-[var(--ff-border-color)] space-y-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    {TARGET_MUSCLE_GROUPS.map((m) => {
                      const active = selectedTargetMuscles.includes(m.id);
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() =>
                            setSelectedTargetMuscles((prev) =>
                              active ? prev.filter((x) => x !== m.id) : [...prev, m.id]
                            )
                          }
                          className={`px-2.5 py-1 rounded-lg border text-[11px] ${
                            active
                              ? 'bg-[var(--ff-accent-soft)] border-[var(--ff-accent)] text-[var(--ff-accent-text)] font-semibold'
                              : 'border-[var(--ff-border-color)] text-[var(--ff-text-secondary)]'
                          }`}
                        >
                          {m.label}
                        </button>
                      );
                    })}
                  </div>
                  <ThemeButton
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      setTargetedWorkoutPlan(generateTargetedMuscleWorkout(systemState.profile, selectedTargetMuscles, splitSeed));
                      setShowMuscleModal(false);
                      setActiveTab('training');
                    }}
                  >
                    Generate Workout
                  </ThemeButton>
                </div>
              )}
            </ThemeCard>
          </div>
        </div>
      )}

      {/* 2. TRAINING SYSTEM */}
      {activeTab === 'training' && (
        <div className="space-y-4">
          {/* Today's Personalized Training Split */}
          <ThemeCard className="p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
                  Today&apos;s Training Split — {generatedSplit.splitTitle}
                </h4>
                <p className="text-[11px] text-[var(--ff-text-muted)]">
                  {generatedSplit.estimatedMinutes} min · {generatedSplit.safetyNotice}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={targetMuscle}
                  onChange={(e) => setTargetMuscle(e.target.value as HealthSystemExercise['muscleGroup'] | 'auto')}
                  className="h-9 rounded-xl px-2.5 text-xs ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                >
                  <option value="auto">Auto Target</option>
                  <option value="chest">Chest</option>
                  <option value="back">Back</option>
                  <option value="legs">Legs</option>
                  <option value="shoulders">Shoulders</option>
                  <option value="arms">Arms</option>
                  <option value="core">Core</option>
                  <option value="cardio">Cardio</option>
                  <option value="mobility">Mobility</option>
                </select>
                <ThemeButton variant="secondary" size="sm" onClick={() => setPendingSplitSeed(splitSeed + 1)}>
                  <RefreshCw className="w-3.5 h-3.5 mr-1" /> Regenerate
                </ThemeButton>
                <ThemeButton variant="primary" size="sm" onClick={handleLogSplitAsWorkout}>
                  <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> Log as Today&apos;s Workout
                </ThemeButton>
              </div>
            </div>
            {pendingSplitSeed !== null && (
              <div className="p-3 rounded-xl border border-[var(--ff-accent-border)] bg-[var(--ff-accent-soft)]/30 space-y-2 text-xs">
                <div className="font-bold text-[var(--ff-text-primary)]">
                  Preview Regenerated Split ({adaptiveRecommendation.actionLabel})
                </div>
                <p className="text-[11px] text-[var(--ff-text-secondary)]">
                  {adaptiveRecommendation.reasons.join(' ')} New exercises: {adaptiveRecommendation.recommendedPlan.exercises.map((e) => e.name).join(', ')}.
                </p>
                <div className="flex gap-2">
                  <ThemeButton
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      setSplitSeed(pendingSplitSeed);
                      setPendingSplitSeed(null);
                      setSkippedExerciseIds([]);
                      showToast('Approved & applied regenerated training split', 'success');
                    }}
                  >
                    Approve &amp; Apply
                  </ThemeButton>
                  <ThemeButton variant="secondary" size="sm" onClick={() => setPendingSplitSeed(null)}>
                    Cancel
                  </ThemeButton>
                </div>
              </div>
            )}
            <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-200">
              {adaptiveRecommendation.nonMedicalNotice}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
              {generatedSplit.exercises.map((ex) => {
                const isSkipped = skippedExerciseIds.includes(ex.id);
                return (
                  <div
                    key={ex.id}
                    className={`p-3 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)] space-y-1 ${isSkipped ? 'opacity-50' : ''}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`font-bold text-[var(--ff-text-primary)] ${isSkipped ? 'line-through' : ''}`}>{ex.name}</span>
                      <div className="flex items-center gap-1.5">
                        <ThemeBadge tone="info">{ex.muscleGroup}</ThemeBadge>
                        <button
                          type="button"
                          onClick={() =>
                            setSkippedExerciseIds((prev) =>
                              isSkipped ? prev.filter((id) => id !== ex.id) : [...prev, ex.id]
                            )
                          }
                          className="text-[10px] font-semibold px-2 py-0.5 rounded border border-[var(--ff-border-color)] text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)]"
                        >
                          {isSkipped ? 'Restore' : 'Skip'}
                        </button>
                      </div>
                    </div>
                    <div className="font-mono text-[11px] text-[var(--ff-accent-text)]">
                      {ex.defaultSets} sets × {ex.defaultReps} · Rest {ex.restSeconds}s
                    </div>
                    <p className="text-[11px] text-[var(--ff-text-muted)]">{ex.instructions}</p>
                  </div>
                );
              })}
            </div>
          </ThemeCard>

          {/* Optional Post-Workout Feedback & Weekly Training Review */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <ThemeCard className="p-5 space-y-3 text-xs">
              <div>
                <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
                  Optional Workout Feedback (Subjective)
                </h4>
                <p className="text-[11px] text-[var(--ff-text-muted)]">
                  All fields optional · self-reported ratings only, not medical measurements.
                </p>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                <ThemeInput
                  type="number"
                  min={1}
                  max={10}
                  placeholder="RPE (1-10)"
                  value={fbRpe}
                  onChange={(e) => setFbRpe(e.target.value)}
                />
                <ThemeInput
                  type="number"
                  min={1}
                  max={5}
                  placeholder="Energy (1-5)"
                  value={fbEnergy}
                  onChange={(e) => setFbEnergy(e.target.value)}
                />
                <ThemeInput
                  type="number"
                  min={1}
                  max={5}
                  placeholder="Soreness (1-5)"
                  value={fbSoreness}
                  onChange={(e) => setFbSoreness(e.target.value)}
                />
                <select
                  value={fbRecovery}
                  onChange={(e) => setFbRecovery(e.target.value as '' | 'low' | 'moderate' | 'good')}
                  className="h-10 rounded-xl px-2 ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                >
                  <option value="">Recovery (optional)</option>
                  <option value="low">Low Recovery</option>
                  <option value="moderate">Moderate Recovery</option>
                  <option value="good">Good Recovery</option>
                </select>
                <select
                  value={fbEffort}
                  onChange={(e) => setFbEffort(e.target.value as '' | 'too_easy' | 'appropriate' | 'too_difficult')}
                  className="h-10 rounded-xl px-2 ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                >
                  <option value="">Difficulty (optional)</option>
                  <option value="too_easy">Too Easy</option>
                  <option value="appropriate">Appropriate</option>
                  <option value="too_difficult">Too Difficult</option>
                </select>
                <ThemeButton
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    const entry: WorkoutFeedbackEntry = {
                      id: `fb_${Date.now()}`,
                      date: todayStr,
                      rpe: fbRpe ? Math.max(1, Math.min(10, Number(fbRpe))) : undefined,
                      energyLevel: fbEnergy ? Math.max(1, Math.min(5, Number(fbEnergy))) : undefined,
                      soreness: fbSoreness ? Math.max(1, Math.min(5, Number(fbSoreness))) : undefined,
                      perceivedRecovery: fbRecovery || undefined,
                      effortRating: fbEffort || undefined,
                      recordedAt: new Date().toISOString(),
                    };
                    persistSystem((prev) => ({
                      ...prev,
                      workoutFeedback: [entry, ...(prev.workoutFeedback || [])].slice(0, 50),
                    }));
                    setFbRpe('');
                    setFbEnergy('');
                    setFbSoreness('');
                    setFbRecovery('');
                    setFbEffort('');
                    showToast('Feedback saved for adaptive planning', 'success');
                  }}
                >
                  Save Feedback
                </ThemeButton>
              </div>
            </ThemeCard>

            <ThemeCard className="p-5 space-y-2.5 text-xs">
              <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">Weekly Training Review</h4>
              <div className="grid grid-cols-3 gap-2">
                <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/40">
                  <div className="text-[10px] text-[var(--ff-text-muted)]">Sessions</div>
                  <div className="font-mono font-bold">{weeklyReview.completedSessions}/{weeklyReview.plannedSessions}</div>
                </div>
                <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/40">
                  <div className="text-[10px] text-[var(--ff-text-muted)]">Duration</div>
                  <div className="font-mono font-bold">{weeklyReview.totalMinutes}m</div>
                </div>
                <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/40">
                  <div className="text-[10px] text-[var(--ff-text-muted)]">Volume / PRs</div>
                  <div className="font-mono font-bold">{weeklyReview.totalVolumeKg}kg · {weeklyReview.prCount} PR</div>
                </div>
              </div>
              {weeklyReview.whatImproved.map((msg, i) => (
                <div key={i} className="text-[11px] text-emerald-300">• {msg}</div>
              ))}
              {weeklyReview.needsAttention.map((msg, i) => (
                <div key={i} className="text-[11px] text-amber-300">• {msg}</div>
              ))}
            </ThemeCard>
          </div>

          {/* Workout Logger & Strength Benchmarks */}
          <ThemeCard className="p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-[var(--ff-text-primary)]">
                Adaptive Training Insights · Phase: {adaptiveRecommendation.phaseLabel}
              </div>
              <ThemeBadge tone="info">{adaptiveRecommendation.actionLabel}</ThemeBadge>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/40">
                <div className="text-[10px] text-[var(--ff-text-muted)]">Next Session</div>
                <div className="font-semibold truncate">{generatedSplit.splitTitle}</div>
              </div>
              <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/40">
                <div className="text-[10px] text-[var(--ff-text-muted)]">Weekly Consistency</div>
                <div className="font-mono font-bold">{trainingAnalysis.workoutsLast7Days}/{trainingAnalysis.plannedWorkoutsPerWeek} ({trainingAnalysis.adherencePct}%)</div>
              </div>
              <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/40">
                <div className="text-[10px] text-[var(--ff-text-muted)]">Reported Recovery</div>
                <div className="font-semibold capitalize">{trainingAnalysis.latestRecovery || 'Not logged'}</div>
              </div>
              <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/40">
                <div className="text-[10px] text-[var(--ff-text-muted)]">Upcoming Rest Day</div>
                <div className="font-semibold">{recoveryStore.restDays[0]?.dateKey || 'Flexible'}</div>
              </div>
            </div>
            <p className="text-[11px] text-[var(--ff-text-muted)]">
              Why: {adaptiveRecommendation.reasons[0]}
            </p>
          </ThemeCard>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <ThemeCard className="p-5 space-y-3">
              <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
                Log Custom Activity Session (11 Activities)
              </h4>
              <form onSubmit={handleLogCustomActivitySession} className="grid grid-cols-3 gap-2 text-xs">
                <select
                  value={customSessionActivityId}
                  onChange={(e) => setCustomSessionActivityId(e.target.value)}
                  className="col-span-3 h-10 rounded-xl px-2.5 ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                >
                  {CUSTOM_SESSION_ACTIVITIES.map((a) => (
                    <option key={a.id} value={a.id}>{a.label}</option>
                  ))}
                </select>
                <ThemeInput type="number" min={1} value={customSessionReps} onChange={(e) => setCustomSessionReps(Number(e.target.value))} placeholder="Reps" />
                <ThemeInput type="number" min={1} value={customSessionSets} onChange={(e) => setCustomSessionSets(Number(e.target.value))} placeholder="Sets" />
                <ThemeButton type="submit" variant="primary" size="sm">Log XP</ThemeButton>
              </form>

              <h4 className="text-sm font-bold text-[var(--ff-text-primary)] pt-2 border-t border-[var(--ff-border-color)]">
                Workout Logger
              </h4>
              <form onSubmit={handleLogManualWorkout} className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="col-span-2">
                  <ThemeInput
                    placeholder="Workout Title (optional)"
                    value={logTitle}
                    onChange={(e) => setLogTitle(e.target.value)}
                  />
                </div>
                <ThemeInput
                  placeholder="Exercise"
                  value={logExercise}
                  onChange={(e) => setLogExercise(e.target.value)}
                />
                <select
                  value={logCategory}
                  onChange={(e) => setLogCategory(e.target.value as WorkoutCategory)}
                  className="h-10 rounded-xl px-2.5 ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                >
                  <option value="home">Home</option>
                  <option value="push">Push</option>
                  <option value="pull">Pull</option>
                  <option value="legs">Legs</option>
                  <option value="cardio">Cardio</option>
                  <option value="custom">Custom</option>
                </select>
                <ThemeInput type="number" min={1} value={logSets} onChange={(e) => setLogSets(Number(e.target.value))} placeholder="Sets" />
                <ThemeInput type="number" min={1} value={logReps} onChange={(e) => setLogReps(Number(e.target.value))} placeholder="Reps" />
                <ThemeInput type="number" min={0} value={logWeight} onChange={(e) => setLogWeight(Number(e.target.value))} placeholder="Weight (kg)" />
                <ThemeInput type="number" min={5} value={logDurationMin} onChange={(e) => setLogDurationMin(Number(e.target.value))} placeholder="Minutes" />
                <div className="col-span-2">
                  <ThemeInput placeholder="Private notes (never shared)" value={logNotes} onChange={(e) => setLogNotes(e.target.value)} />
                </div>
                <div className="col-span-2">
                  <ThemeButton type="submit" variant="primary" size="sm">Log Workout</ThemeButton>
                </div>
              </form>
              {fitnessStore.workouts.slice(0, 3).map((w) => (
                <div key={w.id} className="text-[11px] flex justify-between px-2.5 py-1.5 rounded-lg bg-[var(--ff-surface-muted)]/30">
                  <span className="font-semibold text-[var(--ff-text-primary)]">{w.title}</span>
                  <span className="text-[var(--ff-text-muted)]">{w.date} · {w.durationMinutes}m</span>
                </div>
              ))}
            </ThemeCard>

            <ThemeCard className="p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">Strength Benchmarks &amp; Recovery</h4>
                {onNavigateFitnessTab && (
                  <ThemeButton variant="secondary" size="sm" onClick={() => onNavigateFitnessTab('home_workout')}>
                    Open Recovery &amp; Mobility
                  </ThemeButton>
                )}
              </div>
              <div className="flex gap-2 text-xs">
                <select
                  value={benchKey}
                  onChange={(e) => setBenchKey(e.target.value as StrengthBenchmarkRecord['exerciseKey'])}
                  className="h-10 rounded-xl px-2.5 ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                >
                  <option value="pushups">Push-ups (reps)</option>
                  <option value="squats">Squats (reps)</option>
                  <option value="pullups">Pull-ups (reps)</option>
                  <option value="run_5k_min">5K Run (min)</option>
                  <option value="bench_kg">Bench Press (kg)</option>
                  <option value="squat_kg">Barbell Squat (kg)</option>
                  <option value="deadlift_kg">Deadlift (kg)</option>
                </select>
                <ThemeInput
                  type="number"
                  placeholder="Value"
                  value={benchValue}
                  onChange={(e) => setBenchValue(e.target.value)}
                />
                <ThemeButton
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    const num = Number(benchValue);
                    if (!Number.isFinite(num) || num <= 0) return;
                    const unit = benchKey === 'run_5k_min' ? 'min' : benchKey.endsWith('_kg') ? 'kg' : 'reps';
                    persistSystem((prev) => ({
                      ...prev,
                      benchmarks: [
                        {
                          id: `bm_${Date.now()}`,
                          exerciseKey: benchKey,
                          label: benchKey.replace(/_/g, ' '),
                          value: num,
                          unit,
                          recordedAt: todayStr,
                        },
                        ...prev.benchmarks,
                      ],
                    }));
                    setBenchValue('');
                    showToast('Benchmark recorded', 'success');
                  }}
                >
                  Save
                </ThemeButton>
              </div>
              <div className="space-y-1.5 text-xs max-h-40 overflow-y-auto">
                {systemState.benchmarks.slice(0, 6).map((b) => {
                  const pct =
                    b.exerciseKey === 'bench_kg' || b.exerciseKey === 'squat_kg' || b.exerciseKey === 'deadlift_kg' || b.exerciseKey === 'pullups'
                      ? computeCompoundLiftPercentile(b.exerciseKey, b.value, systemState.profile.weightKg)
                      : null;
                  return (
                    <div key={b.id} className="flex justify-between px-2.5 py-1.5 rounded-lg bg-[var(--ff-surface-muted)]/40">
                      <span className="capitalize font-semibold">{b.label}</span>
                      <span className="font-mono text-[var(--ff-accent-text)]">
                        {b.value} {b.unit} {pct ? `(${pct}/99 est. ratio)` : ''} · {b.recordedAt}
                      </span>
                    </div>
                  );
                })}
                {systemState.benchmarks.length === 0 && (
                  <p className="text-[11px] text-[var(--ff-text-muted)]">
                    Baseline: {systemState.profile.maxPushups} push-ups · {systemState.profile.maxSquats} squats · Running: {systemState.profile.runningAbility}
                  </p>
                )}
              </div>
            </ThemeCard>
          </div>

          {/* Custom Routines */}
          <ThemeCard className="p-5 space-y-3">
            <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">Custom Routines</h4>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <ThemeInput
                placeholder="Routine Name (e.g. Quick Desk Pump)"
                value={routineName}
                onChange={(e) => setRoutineName(e.target.value)}
              />
              <div className="md:col-span-2 flex flex-wrap gap-1.5">
                {safeExercises.slice(0, 8).map((ex) => {
                  const picked = routineExerciseIds.includes(ex.id);
                  return (
                    <button
                      key={ex.id}
                      type="button"
                      onClick={() =>
                        setRoutineExerciseIds((prev) =>
                          picked ? prev.filter((id) => id !== ex.id) : [...prev, ex.id]
                        )
                      }
                      className={`px-2.5 py-1.5 rounded-lg border text-[11px] ${
                        picked
                          ? 'bg-[var(--ff-accent-soft)] border-[var(--ff-accent)] text-[var(--ff-accent-text)] font-semibold'
                          : 'bg-[var(--ff-surface-muted)]/40 border-[var(--ff-border-color)] text-[var(--ff-text-secondary)]'
                      }`}
                    >
                      {ex.name}
                    </button>
                  );
                })}
              </div>
            </div>
            <ThemeButton variant="primary" size="sm" onClick={handleSaveCustomRoutine}>
              {editingRoutineId ? 'Update Custom Routine' : 'Save Custom Routine'}
            </ThemeButton>
            {systemState.customRoutines.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
                {systemState.customRoutines.map((r) => (
                  <div key={r.id} className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)] flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-bold truncate">{r.name}</div>
                      <div className="text-[11px] text-[var(--ff-text-muted)]">{r.exercises.length} exercises</div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <ThemeButton variant="primary" size="sm" onClick={() => handleStartCustomRoutine(r)}>
                        Start
                      </ThemeButton>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingRoutineId(r.id);
                          setRoutineName(r.name);
                          setRoutineExerciseIds(r.exercises.map((e) => e.exerciseId));
                        }}
                        className="px-2 py-1 rounded text-[11px] bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)]"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          persistSystem((prev) => ({
                            ...prev,
                            customRoutines: prev.customRoutines.filter((item) => item.id !== r.id),
                          }))
                        }
                        className="p-1.5 rounded text-rose-400 hover:bg-rose-500/10"
                        aria-label={`Delete ${r.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </ThemeCard>

          {/* Searchable Exercise Library */}
          <ThemeCard className="p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
                Searchable Exercise Library ({filteredLibrary.length})
              </h4>
              <div className="flex flex-wrap gap-2">
                <ThemeInput
                  placeholder="Search exercise or muscle..."
                  value={exerciseSearch}
                  onChange={(e) => setExerciseSearch(e.target.value)}
                />
                <select
                  value={exerciseMuscleFilter}
                  onChange={(e) => setExerciseMuscleFilter(e.target.value)}
                  className="h-10 rounded-xl px-2.5 text-xs ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                >
                  <option value="all">All Muscles</option>
                  <option value="chest">Chest</option>
                  <option value="back">Back</option>
                  <option value="legs">Legs</option>
                  <option value="shoulders">Shoulders</option>
                  <option value="arms">Arms</option>
                  <option value="core">Core</option>
                  <option value="cardio">Cardio</option>
                  <option value="mobility">Mobility</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs max-h-80 overflow-y-auto">
              {filteredLibrary.map((ex) => {
                const isSafe = safeExercises.some((s) => s.id === ex.id);
                return (
                  <div
                    key={ex.id}
                    className={`p-3 rounded-xl border space-y-1 ${
                      isSafe
                        ? 'bg-[var(--ff-surface-muted)]/40 border-[var(--ff-border-color)]'
                        : 'bg-rose-500/5 border-rose-500/25 opacity-75'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-bold text-[var(--ff-text-primary)]">{ex.name}</span>
                      <ThemeBadge tone={isSafe ? 'success' : 'warning'}>
                        {isSafe ? ex.difficulty : 'Filtered'}
                      </ThemeBadge>
                    </div>
                    <div className="text-[11px] text-[var(--ff-text-muted)]">
                      {ex.muscleGroup} · {ex.equipmentRequired.replace('_', ' ')} · {ex.defaultSets}×{ex.defaultReps}
                    </div>
                    <p className="text-[11px] text-[var(--ff-text-secondary)]">{ex.instructions}</p>
                  </div>
                );
              })}
            </div>
          </ThemeCard>
        </div>
      )}

      {/* 3. BOSS ARENA */}
      {activeTab === 'boss' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {HEALTH_SYSTEM_BOSSES.map((boss) => {
              const defeated = systemState.defeatedBossIds.includes(boss.id);
              const workoutsCount = fitnessStore.workouts.length + homeWorkoutStore.sessions.length;
              const questsCount = totalQuestsCompletedEver + dailyQuests.filter((q) => q.completed).length;
              const streakCount = healthConsistencyStreak;
              const eligible = isBossUnlockEligible({
                boss,
                workoutsCount,
                completedQuestsCount: questsCount,
                streakDays: streakCount,
                defeatedBossIds: systemState.defeatedBossIds,
              });
              const hpPct = Math.min(
                100,
                Math.round(
                  ((Math.min(1, workoutsCount / boss.requiredWorkouts) +
                    Math.min(1, questsCount / boss.requiredQuests) +
                    Math.min(1, streakCount / boss.requiredStreak)) /
                    3) *
                    100
                )
              );

              return (
                <ThemeCard key={boss.id} className="p-5 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--ff-accent-text)]">
                        Rank {boss.rank} · {boss.cadence.toUpperCase()} GATE
                      </div>
                      <h4 className="text-base font-extrabold text-[var(--ff-text-primary)]">{boss.name}</h4>
                      <p className="text-xs text-[var(--ff-text-muted)]">{boss.description}</p>
                    </div>
                    <ThemeBadge tone={defeated ? 'success' : eligible ? 'info' : 'neutral'}>
                      {defeated ? 'Defeated' : eligible ? 'Ready' : 'Locked'}
                    </ThemeBadge>
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] font-mono text-[var(--ff-text-muted)]">
                      <span>Gate Readiness</span>
                      <span>{defeated ? '100%' : `${hpPct}%`}</span>
                    </div>
                    <div className="h-2 rounded-full bg-[var(--ff-surface-muted)] overflow-hidden">
                      <div
                        className={`h-full rounded-full ${defeated ? 'bg-emerald-500' : 'bg-[var(--ff-accent)]'}`}
                        style={{ width: `${defeated ? 100 : hpPct}%` }}
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-xs pt-1">
                    <span className="font-mono text-[var(--ff-text-secondary)]">
                      Reward: +{boss.rewardXp} XP · +{boss.rewardCoins} Tokens
                    </span>
                    {!defeated && (
                      <ThemeButton
                        variant={eligible ? 'primary' : 'secondary'}
                        size="sm"
                        disabled={!eligible}
                        onClick={() => handleChallengeBoss(boss.id)}
                      >
                        Clear Boss
                      </ThemeButton>
                    )}
                  </div>
                </ThemeCard>
              );
            })}
          </div>

          {systemState.bossHistory.length > 0 && (
            <ThemeCard className="p-4 space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--ff-text-muted)]">
                Boss Challenge History
              </h4>
              <div className="space-y-1.5 text-xs">
                {systemState.bossHistory.map((h) => (
                  <div key={`${h.bossId}_${h.completedAt}`} className="flex justify-between px-3 py-1.5 rounded-lg bg-[var(--ff-surface-muted)]/40">
                    <span className="font-semibold">{h.bossName}</span>
                    <span className="text-[var(--ff-text-muted)]">{h.completedAt.slice(0, 10)} · +{h.rewardCoins} Tokens</span>
                  </div>
                ))}
              </div>
            </ThemeCard>
          )}
        </div>
      )}

      {/* 4. SYSTEM STORE */}
      {activeTab === 'store' && (
        <div className="space-y-4">
          <ThemeCard className="p-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">System Store</h4>
              <p className="text-[11px] text-[var(--ff-text-muted)]">
                Uses your earned FocusFlow Fitness Tokens. Duplicate purchases are blocked.
              </p>
            </div>
            <ThemeBadge tone="info">Available Balance: {availableCoins} Tokens</ThemeBadge>
          </ThemeCard>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {HEALTH_SYSTEM_STORE_ITEMS.map((item) => {
              const owned = systemState.ownedItemIds.includes(item.id);
              const equipped = systemState.equippedItemIds.includes(item.id);
              return (
                <ThemeCard key={item.id} className="p-4 space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-bold text-sm text-[var(--ff-text-primary)]">{item.name}</div>
                      <div className="text-[11px] text-[var(--ff-accent-text)]">{item.bonusLabel}</div>
                    </div>
                    <ThemeBadge tone={equipped ? 'success' : owned ? 'info' : 'neutral'}>
                      {equipped ? 'Equipped' : owned ? 'Owned' : `${item.costCoins} Tokens`}
                    </ThemeBadge>
                  </div>
                  <p className="text-[var(--ff-text-muted)]">{item.description}</p>
                  <div className="flex gap-2">
                    {!owned ? (
                      <ThemeButton
                        variant="primary"
                        size="sm"
                        disabled={availableCoins < item.costCoins}
                        onClick={() => handleBuyStoreItem(item.id)}
                      >
                        Purchase ({item.costCoins})
                      </ThemeButton>
                    ) : item.equippable ? (
                      <ThemeButton
                        variant="secondary"
                        size="sm"
                        onClick={() => persistSystem((prev) => toggleEquipSystemItem(prev, item.id))}
                      >
                        {equipped ? 'Unequip' : 'Equip'}
                      </ThemeButton>
                    ) : null}
                  </div>
                </ThemeCard>
              );
            })}
          </div>

          {systemState.purchaseHistory.length > 0 && (
            <ThemeCard className="p-4 space-y-2 text-xs">
              <h4 className="font-bold text-[var(--ff-text-muted)] uppercase">Purchase History</h4>
              {systemState.purchaseHistory.map((p) => (
                <div key={p.id} className="flex justify-between px-3 py-1.5 rounded-lg bg-[var(--ff-surface-muted)]/40">
                  <span>{p.itemName}</span>
                  <span className="font-mono text-[var(--ff-text-muted)]">-{p.costCoins} Tokens · {p.purchasedAt.slice(0, 10)}</span>
                </div>
              ))}
            </ThemeCard>
          )}
        </div>
      )}

      {/* 5. FOCUS SYSTEM INTEGRATION (Canonical FocusFlow Timer) */}
      {activeTab === 'focus' && (
        <ThemeCard className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
                Focus Session — Synchronized with Global FocusFlow Timer
              </h4>
              <p className="text-[11px] text-[var(--ff-text-muted)]">
                Mode: <strong className="uppercase">{timerMode}</strong> · Today: {todayFocusMinutes}m · All-Time: {totalFocusMinutes}m
              </p>
            </div>
            <ThemeBadge tone={isRunning ? 'success' : 'neutral'}>
              {isRunning ? 'Running' : 'Paused / Ready'}
            </ThemeBadge>
          </div>

          <div className="text-center py-4">
            <div className="text-5xl font-mono font-extrabold text-[var(--ff-text-primary)]">
              {formatTimer(timeLeft)}
            </div>
            <div className="text-[11px] text-[var(--ff-text-muted)] mt-1">
              Target: {Math.round(totalDuration / 60)} min
            </div>
          </div>

          <div className="flex flex-wrap justify-center gap-2">
            {[25, 45, 60].map((min) => (
              <ThemeButton
                key={min}
                variant="secondary"
                size="sm"
                onClick={() => {
                  switchTimerMode('work', min);
                  showToast(`Timer preset set to ${min} minutes`, 'info');
                }}
              >
                {min}m
              </ThemeButton>
            ))}
            <div className="flex items-center gap-1.5">
              <ThemeInput
                type="number"
                min={1}
                max={180}
                value={customFocusMin}
                onChange={(e) => setCustomFocusMin(Number(e.target.value))}
              />
              <ThemeButton
                variant="secondary"
                size="sm"
                onClick={() => setCustomDuration(Math.max(1, Math.min(180, customFocusMin)))}
              >
                Set Custom
              </ThemeButton>
            </div>
          </div>

          <div className="flex flex-wrap justify-center gap-2 pt-2">
            <ThemeButton variant="primary" size="md" onClick={isRunning ? pauseTimer : startTimer}>
              {isRunning ? <Pause className="w-4 h-4 mr-1" /> : <Play className="w-4 h-4 mr-1" />}
              {isRunning ? 'Pause' : timeLeft < totalDuration ? 'Resume' : 'Start Focus'}
            </ThemeButton>
            <ThemeButton variant="secondary" size="md" onClick={resetTimer}>
              <RotateCcw className="w-4 h-4 mr-1" /> Reset
            </ThemeButton>
            <ThemeButton
              variant="secondary"
              size="md"
              onClick={() => switchTimerMode(timerMode === 'work' ? 'short_break' : 'work')}
            >
              {timerMode === 'work' ? 'Switch to Break' : 'Switch to Work'}
            </ThemeButton>
          </div>
        </ThemeCard>
      )}

      {/* 6. SOCIAL, RANKINGS & GUILDS */}
      {activeTab === 'social' && (
        <div className="space-y-4">
          <ThemeCard className="p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
                  Health Rankings &amp; Guild Privacy Control
                </h4>
                <p className="text-[11px] text-[var(--ff-text-muted)]">
                  Body weight, height, physical limitations, and private notes are never shared.
                </p>
              </div>
              <ThemeButton
                variant={systemState.profile.socialOptIn ? 'primary' : 'secondary'}
                size="sm"
                onClick={() =>
                  persistSystem((prev) => ({
                    ...prev,
                    profile: { ...prev.profile, socialOptIn: !prev.profile.socialOptIn },
                  }))
                }
              >
                {systemState.profile.socialOptIn ? 'Social Opt-In: ON' : 'Social Opt-In: OFF'}
              </ThemeButton>
            </div>
            {publicRankingPreview ? (
              <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40 text-xs flex flex-wrap gap-4">
                <span>Codename: <strong>{publicRankingPreview.codename}</strong></span>
                <span>Rank: <strong>{publicRankingPreview.rank}</strong></span>
                <span>Level: <strong>{publicRankingPreview.level}</strong></span>
                <span>Weekly XP: <strong>{publicRankingPreview.weeklyXp}</strong></span>
                <span>Best Streak: <strong>{publicRankingPreview.bestStreak}d</strong></span>
              </div>
            ) : (
              <p className="text-xs text-[var(--ff-text-muted)]">
                Social rankings sharing is currently disabled. Opt in above to appear in guild/friend rankings.
              </p>
            )}
          </ThemeCard>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <ThemeCard className="p-5 space-y-3 text-xs">
              <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">Guilds &amp; Squads</h4>
              <div className="flex gap-2">
                <ThemeInput
                  placeholder="New guild name..."
                  value={guildName}
                  onChange={(e) => setGuildName(e.target.value)}
                />
                <ThemeButton
                  variant="primary"
                  size="sm"
                  onClick={async () => {
                    if (!guildName.trim()) return;
                    try {
                      await api.createSocialSquad({
                        name: guildName.trim(),
                        description: 'FocusFlow Health System Squad',
                        privacy: 'private',
                      });
                      setGuildName('');
                      await loadCanonicalIntegrations();
                      showToast('Guild created in FocusFlow Social!', 'success');
                    } catch {
                      showToast('Sign in required to create cloud guilds', 'error');
                    }
                  }}
                >
                  Create
                </ThemeButton>
              </div>
              <div className="flex gap-2">
                <ThemeInput
                  placeholder="Join by invite code..."
                  value={inviteCodeInput}
                  onChange={(e) => setInviteCodeInput(e.target.value)}
                />
                <ThemeButton
                  variant="secondary"
                  size="sm"
                  onClick={async () => {
                    if (!inviteCodeInput.trim() || !firebaseUser?.uid) {
                      showToast('Sign in and enter a valid invite code', 'error');
                      return;
                    }
                    try {
                      await joinStudySquadByCode({
                        uid: firebaseUser.uid,
                        inviteCode: inviteCodeInput.trim().toUpperCase(),
                        displayName: firebaseUser.displayName || undefined,
                        sessions: focusSessions,
                        timezone: settings?.timezone,
                      });
                      setInviteCodeInput('');
                      await loadCanonicalIntegrations();
                      showToast('Joined guild!', 'success');
                    } catch {
                      showToast('Could not join guild with that code', 'error');
                    }
                  }}
                >
                  Join
                </ThemeButton>
              </div>
              <div className="space-y-1.5">
                {(socialOverview?.squads || []).map((s: { id: string; name: string; memberCount: number }) => (
                  <div key={s.id} className="flex justify-between px-3 py-2 rounded-lg bg-[var(--ff-surface-muted)]/40">
                    <span className="font-semibold">{s.name}</span>
                    <span className="text-[var(--ff-text-muted)]">{s.memberCount} members</span>
                  </div>
                ))}
                {(!socialOverview || socialOverview.squads.length === 0) && (
                  <p className="text-[11px] text-[var(--ff-text-muted)]">No guilds joined yet.</p>
                )}
              </div>
            </ThemeCard>

            <ThemeCard className="p-5 space-y-2.5 text-xs">
              <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">Friend Rankings</h4>
              {(socialOverview?.friends || []).map((f: { id: string; friendName: string; weeklyFocusMinutes: number; streakDays: number }) => (
                <div key={f.id} className="flex justify-between px-3 py-2 rounded-lg bg-[var(--ff-surface-muted)]/40">
                  <span className="font-semibold">{f.friendName}</span>
                  <span className="font-mono text-[var(--ff-text-muted)]">
                    {f.weeklyFocusMinutes}m/wk · 🔥{f.streakDays}d
                  </span>
                </div>
              ))}
              {(!socialOverview || socialOverview.friends.length === 0) && (
                <p className="text-[11px] text-[var(--ff-text-muted)]">
                  Connect friends in FocusFlow Social &amp; Squads to compare weekly XP and streaks.
                </p>
              )}
            </ThemeCard>
          </div>
        </div>
      )}

      {/* 7. ANALYTICS & ACHIEVEMENTS */}
      {activeTab === 'analytics' && (
        <div className="space-y-4">
          <ThemeCard className="p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
                Health Statistics &amp; Real Records
              </h4>
              <div className="flex gap-1.5">
                {([7, 14, 30] as const).map((days) => (
                  <ThemeButton
                    key={days}
                    variant={analyticsRangeDays === days ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => setAnalyticsRangeDays(days)}
                  >
                    {days}d
                  </ThemeButton>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40">
                <div className="text-[10px] uppercase text-[var(--ff-text-muted)]">Workouts Logged</div>
                <div className="text-lg font-mono font-bold">{fitnessStore.workouts.length + homeWorkoutStore.sessions.length}</div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40">
                <div className="text-[10px] uppercase text-[var(--ff-text-muted)]">Consistency Streak</div>
                <div className="text-lg font-mono font-bold">{healthConsistencyStreak}d</div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40">
                <div className="text-[10px] uppercase text-[var(--ff-text-muted)]">Weight Entries</div>
                <div className="text-lg font-mono font-bold">{fitnessStore.weightHistory.length}</div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40">
                <div className="text-[10px] uppercase text-[var(--ff-text-muted)]">Bosses Defeated</div>
                <div className="text-lg font-mono font-bold">{systemState.defeatedBossIds.length}</div>
              </div>
            </div>
            <div className="space-y-1.5 text-xs">
              <div className="font-semibold text-[var(--ff-text-secondary)]">
                Recent Daily Logs (Hydration / Steps / Sleep)
              </div>
              {lastNDaysLogs.map((log) => (
                <div key={log.date} className="flex flex-wrap justify-between px-3 py-1.5 rounded-lg bg-[var(--ff-surface-muted)]/30 font-mono text-[11px]">
                  <span>{log.date}</span>
                  <span>
                    {log.waterMl ? `${log.waterMl}ml` : '—'} · {log.steps ? `${log.steps} steps` : '—'} · {log.sleepHours ? `${log.sleepHours}h sleep` : '—'}
                  </span>
                </div>
              ))}
            </div>
          </ThemeCard>

          {/* Body Weight Log & 23 Achievements */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <ThemeCard className="p-5 space-y-3 text-xs">
              <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">Body Weight Log</h4>
              <div className="flex gap-2">
                <ThemeInput
                  type="number"
                  step="0.1"
                  placeholder="Weight (kg)"
                  value={weightLogInput}
                  onChange={(e) => setWeightLogInput(e.target.value)}
                />
                <ThemeButton
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    const w = Number(weightLogInput);
                    if (!Number.isFinite(w) || w < 25 || w > 300) {
                      showToast('Enter a valid weight between 25 and 300 kg', 'error');
                      return;
                    }
                    persistFitnessStore((prev) => ({
                      ...prev,
                      profile: { ...prev.profile, weightKg: w },
                      weightHistory: [{ date: todayStr, weightKg: w }, ...prev.weightHistory.filter((x) => x.date !== todayStr)].slice(0, 60),
                    }));
                    persistSystem((prev) => ({
                      ...prev,
                      profile: { ...prev.profile, weightKg: w },
                    }));
                    setWeightLogInput('');
                    showToast('Weight logged & synced with Profile', 'success');
                  }}
                >
                  Log Weight
                </ThemeButton>
              </div>
              <div className="space-y-1 max-h-36 overflow-y-auto">
                {fitnessStore.weightHistory.slice(0, 6).map((w) => (
                  <div key={w.date} className="flex justify-between px-2.5 py-1 rounded bg-[var(--ff-surface-muted)]/30 font-mono text-[11px]">
                    <span>{w.date}</span>
                    <span>{w.weightKg} kg</span>
                  </div>
                ))}
                {fitnessStore.weightHistory.length === 0 && (
                  <p className="text-[var(--ff-text-muted)]">Log weight to track your trend.</p>
                )}
              </div>
            </ThemeCard>

            <ThemeCard className="p-5 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">Achievements</h4>
                <ThemeBadge tone="success">{unlockedAchievementIds.length} / {HEALTH_SYSTEM_ACHIEVEMENTS.length} unlocked</ThemeBadge>
              </div>
              <div className="grid grid-cols-2 gap-1.5 max-h-48 overflow-y-auto">
                {HEALTH_SYSTEM_ACHIEVEMENTS.map((ach) => {
                  const unlocked = unlockedAchievementIds.includes(ach.id);
                  return (
                    <div
                      key={ach.id}
                      className={`p-2 rounded-lg border ${
                        unlocked
                          ? 'bg-[var(--ff-accent-soft)]/30 border-[var(--ff-accent-border)]'
                          : 'bg-[var(--ff-surface-muted)]/20 border-[var(--ff-border-color)] opacity-60'
                      }`}
                    >
                      <div className="font-bold truncate">{unlocked ? ach.title : '???'}</div>
                      <div className="text-[10px] text-[var(--ff-text-muted)] truncate">
                        {unlocked ? ach.description : 'Locked achievement'}
                      </div>
                    </div>
                  );
                })}
              </div>
            </ThemeCard>
          </div>
        </div>
      )}

      {/* 8. PROFILE, SETTINGS & BACKUP */}
      {activeTab === 'profile' && (
        <div className="space-y-4">
          <ThemeCard className="p-5 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
                  Health System Profile &amp; Settings
                </h4>
                <p className="text-[11px] text-[var(--ff-text-muted)]">
                  {systemState.profile.codename} · Rank {hunterRankInfo.current.rank} · {totalQuestsCompletedEver} Quests · {systemState.defeatedBossIds.length} Bosses
                </p>
              </div>
              <ThemeButton variant="secondary" size="sm" onClick={() => setEditingOnboarding(true)}>
                Edit Identity &amp; Limitations
              </ThemeButton>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="font-semibold text-[var(--ff-text-secondary)]">Schedule Role</label>
                <select
                  value={systemState.profile.role}
                  onChange={(e) =>
                    persistSystem((prev) => ({
                      ...prev,
                      profile: { ...prev.profile, role: e.target.value as HealthSystemRole },
                    }))
                  }
                  className="w-full h-10 rounded-xl px-3 ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                >
                  <option value="general">General</option>
                  <option value="student">Student (Study-Friendly Schedules)</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="font-semibold text-[var(--ff-text-secondary)]">Unit System</label>
                <select
                  value={systemState.profile.unitSystem}
                  onChange={(e) =>
                    persistSystem((prev) => ({
                      ...prev,
                      profile: { ...prev.profile, unitSystem: e.target.value as UnitSystem },
                    }))
                  }
                  className="w-full h-10 rounded-xl px-3 ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                >
                  <option value="metric">Metric (kg / cm)</option>
                  <option value="imperial">Imperial (lb / ft)</option>
                </select>
              </div>
              <div className="sm:col-span-2 space-y-1">
                <label className="font-semibold text-[var(--ff-text-secondary)]">Custom Daily Objective</label>
                <ThemeInput
                  value={systemState.profile.customObjectiveTitle}
                  onChange={(e) =>
                    persistSystem((prev) => ({
                      ...prev,
                      profile: { ...prev.profile, customObjectiveTitle: e.target.value },
                    }))
                  }
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <ThemeButton
                variant={systemState.profile.soundEffects ? 'primary' : 'secondary'}
                size="sm"
                onClick={() =>
                  persistSystem((prev) => ({
                    ...prev,
                    profile: { ...prev.profile, soundEffects: !prev.profile.soundEffects },
                  }))
                }
              >
                Sound FX: {systemState.profile.soundEffects ? 'ON' : 'OFF'}
              </ThemeButton>
              <ThemeButton
                variant={systemState.profile.timerTicking ? 'primary' : 'secondary'}
                size="sm"
                onClick={() =>
                  persistSystem((prev) => ({
                    ...prev,
                    profile: { ...prev.profile, timerTicking: !prev.profile.timerTicking },
                  }))
                }
              >
                Timer Ticking: {systemState.profile.timerTicking ? 'ON' : 'OFF'}
              </ThemeButton>
              <ThemeButton
                variant={systemState.profile.cloudSyncConsent ? 'primary' : 'secondary'}
                size="sm"
                onClick={() =>
                  persistSystem((prev) => ({
                    ...prev,
                    profile: { ...prev.profile, cloudSyncConsent: !prev.profile.cloudSyncConsent },
                  }))
                }
              >
                {systemState.profile.cloudSyncConsent
                  ? 'Local Only · Consent Saved (No Cloud Upload)'
                  : 'Local Only · No Cloud Upload'}
              </ThemeButton>
            </div>

            <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)] space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-[var(--ff-text-primary)]">Health System Appearance</div>
                  <div className="text-[11px] text-[var(--ff-text-muted)]">
                    Scoped to Health System only — preserves FocusFlow global light/dark theme.
                  </div>
                </div>
                <ThemeBadge tone="info">
                  {themePref.presetId === 'inherit'
                    ? 'Inherit App Theme'
                    : themePref.presetId === 'custom'
                    ? `Custom (${resolvedHealthAccent})`
                    : 'System Blue'}
                </ThemeBadge>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <ThemeButton
                  variant={themePref.presetId === 'system-blue' ? 'primary' : 'secondary'}
                  size="sm"
                  onClick={() => {
                    setCustomAccentDraft(DEFAULT_HEALTH_ACCENT_HEX);
                    persistSystem((prev) => ({
                      ...prev,
                      profile: {
                        ...prev.profile,
                        themePreference: { presetId: 'system-blue', accentColor: DEFAULT_HEALTH_ACCENT_HEX },
                      },
                    }));
                    showToast('Reset to System Blue', 'success');
                  }}
                >
                  System Blue (Default)
                </ThemeButton>
                <ThemeButton
                  variant={themePref.presetId === 'inherit' ? 'primary' : 'secondary'}
                  size="sm"
                  onClick={() => {
                    persistSystem((prev) => ({
                      ...prev,
                      profile: {
                        ...prev.profile,
                        themePreference: { presetId: 'inherit', accentColor: resolvedHealthAccent },
                      },
                    }));
                    showToast('Health System now inherits FocusFlow app theme', 'success');
                  }}
                >
                  Inherit App Theme
                </ThemeButton>
                <div className="flex items-center gap-1.5">
                  <input
                    type="color"
                    aria-label="Health System accent color picker"
                    value={validateHexColor(customAccentDraft) || resolvedHealthAccent}
                    onChange={(e) => setCustomAccentDraft(e.target.value)}
                    className="h-8 w-8 rounded border border-[var(--ff-border-color)] bg-transparent cursor-pointer"
                  />
                  <ThemeInput
                    value={customAccentDraft}
                    onChange={(e) => setCustomAccentDraft(e.target.value)}
                    placeholder="#6988f2"
                    className="w-28 font-mono text-xs"
                  />
                  <ThemeButton
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      const valid = validateHexColor(customAccentDraft);
                      if (!valid) {
                        showToast('Enter a valid 6-digit HEX color (e.g. #6988f2)', 'error');
                        return;
                      }
                      setCustomAccentDraft(valid);
                      persistSystem((prev) => ({
                        ...prev,
                        profile: {
                          ...prev.profile,
                          themePreference: { presetId: 'custom', accentColor: valid },
                        },
                      }));
                      showToast(`Custom Health accent applied (${valid})`, 'success');
                    }}
                  >
                    Apply Accent
                  </ThemeButton>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--ff-border-color)]">
              <div className="flex flex-wrap gap-2">
                <ThemeButton
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    const blob = new Blob([JSON.stringify(systemState, null, 2)], { type: 'application/json' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `focusflow-health-system-${todayStr}.json`;
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                >
                  Export Health Backup
                </ThemeButton>
                <ThemeButton variant="secondary" size="sm" onClick={() => importInputRef.current?.click()}>
                  Restore Backup
                </ThemeButton>
                <input
                  ref={importInputRef}
                  type="file"
                  accept="application/json"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const res = validateHealthSystemBackupPayload(await file.text(), fitnessStore.profile);
                    if (!res.ok) {
                      showToast(res.error, 'error');
                    } else {
                      setSystemState(res.state);
                      saveHealthSystemState(uid, res.state);
                      showToast('Health System backup validated & restored', 'success');
                    }
                    e.target.value = '';
                  }}
                />
              </div>
              <ThemeButton variant="danger" size="sm" onClick={handleResetHealthSystem}>
                Reset Health System
              </ThemeButton>
            </div>
          </ThemeCard>
        </div>
      )}
    </div>
  );
};
