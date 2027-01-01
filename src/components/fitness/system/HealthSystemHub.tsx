import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Award,
  BarChart3,
  CheckCircle2,
  Clock,
  Compass,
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
} from '../../../features/gamification/hunterSystemEngine.ts';
import {
  loadUnifiedServerSnapshot,
  UNIFIED_RPG_UPDATED_EVENT,
} from '../../../features/gamification/unified/unifiedRpgStore.ts';
import { getUnifiedRpgViewModel } from '../../../features/gamification/unified/unifiedRpgViewModel.ts';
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
  markAwakeningCompleted,
  previewBusyGapShift,
  purchaseSystemStoreItem,
  saveHealthSystemState,
  shouldTriggerFirstAwakening,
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
import { DynamicQuestBoard } from './DynamicQuestBoard.tsx';
import { HunterStatusHud } from './HunterStatusHud.tsx';
import { SystemOctagonCheck, SystemWindow, resolveRankAccentColor } from './SystemWindow.tsx';
import { SystemRadarChart } from './SystemRadarChart.tsx';
import {
  buildBossRadarDataset,
  buildFocusRadarDataset,
  buildMuscleBalanceMetrics,
  buildTrainRadarDataset,
  computeBenchmarkStrengthScorePct,
  type RadarTimeframe,
} from '../../../lib/fitness/systemRadarMetrics.ts';
import { SystemPrimaryNav, type PrimarySystemTab } from './SystemPrimaryNav.tsx';
import {
  CameraWorkoutModal,
  type CameraWorkoutCompletionPayload,
} from './CameraWorkoutModal.tsx';
import { CustomExerciseLibraryPanel } from './CustomExerciseLibraryPanel.tsx';
import { CameraAnalyticsPanel } from './CameraAnalyticsPanel.tsx';
import type { WorkoutCameraAnalyticsSummary } from '../../../lib/fitness/camera/movementQualityEngine.ts';
import {
  deleteCustomExerciseProfileAsync,
  loadCustomExerciseProfilesAsync,
  upsertCustomExerciseProfileAsync,
} from '../../../lib/fitness/camera/customExerciseStore.ts';
import type { CustomExerciseProfile } from '../../../lib/fitness/camera/customMovementRecognizer.ts';
import { buildValidatedWorkoutExercises } from '../../../lib/fitness/camera/cameraSessionManager.ts';
import { SystemAnimationLayer } from './SystemAnimationLayer.tsx';
import { SystemPreferencesPanel } from './SystemPreferencesPanel.tsx';
import { HunterProfileSettingsPanel } from './HunterProfileSettingsPanel.tsx';
import {
  DEFAULT_HEALTH_ANIMATION_PREFERENCES,
} from '../../../lib/fitness/healthSystemEngine.ts';
import {
  createSystemSoundEngine,
  DEFAULT_SYSTEM_SOUND_SETTINGS,
  type SystemSoundSettings,
} from '../../../lib/fitness/systemSoundEngine.ts';
import { evaluateHunterJourney } from '../../../lib/fitness/hunterJourneyEngine.ts';
import {
  buildMissionHistoryTimeline,
  computePersonalRecords,
  evaluateEnvironmentEvolution,
  evaluateHunterEvolution,
  evaluateTrainingAcademy,
} from '../../../lib/fitness/hunterEvolutionEngine.ts';
import {
  loadUserRewardTitlesState,
} from '../../../features/gamification/rewardTitlesEngine.ts';
import {
  evaluateWeeklyDungeon,
  getWeeklyBounds,
  reconcilePastWeeklyDungeons,
} from '../../../lib/fitness/weeklyDungeonEngine.ts';
import {
  evaluateDynamicQuests,
  generateDynamicQuestsForDate,
} from '../../../lib/fitness/dynamicQuestEngine.ts';

const HunterJourneyMapView = lazy(() => import('./HunterJourneyMapView.tsx'));
const WeeklyDungeonView = lazy(() => import('./WeeklyDungeonView.tsx'));
const HunterProgressionHubView = lazy(() => import('./HunterProgressionHubView.tsx'));
const SystemIntelligencePanel = lazy(() =>
  import('./SystemIntelligencePanel.tsx').then((m) => ({ default: m.SystemIntelligencePanel }))
);
import {
  advanceSystemAnimationQueue,
  clearSystemAnimationQueue,
  createSystemAnimationQueueState,
  enqueueSystemAnimation,
  resolveEffectiveAnimationIntensity,
  type SystemAnimationEvent,
  type SystemAnimationIntensity,
} from '../../../lib/fitness/systemAnimationEngine.ts';

type SystemTab =
  | 'dashboard'
  | 'journey'
  | 'dungeon'
  | 'hall'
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
  const [radarTimeframe, setRadarTimeframe] = useState<RadarTimeframe>('30d');
  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const [lastCameraAnalytics, setLastCameraAnalytics] = useState<WorkoutCameraAnalyticsSummary | null>(null);
  const [customProfiles, setCustomProfiles] = useState<CustomExerciseProfile[]>([]);
  const [selectedCustomExerciseId, setSelectedCustomExerciseId] = useState<string | null>(null);
  const [editingOnboarding, setEditingOnboarding] = useState(false);

  useEffect(() => {
    let active = true;
    void loadCustomExerciseProfilesAsync(uid).then((list) => {
      if (active) setCustomProfiles(list);
    });
    return () => {
      active = false;
    };
  }, [uid]);
  const primaryTab: PrimarySystemTab = useMemo(() => {
    if (activeTab === 'training') return 'train';
    if (activeTab === 'boss' || activeTab === 'dungeon' || activeTab === 'journey' || activeTab === 'hall') return 'boss';
    if (activeTab === 'focus') return 'focus';
    if (activeTab === 'store') return 'store';
    if (activeTab === 'analytics' || activeTab === 'social') return 'stats';
    if (activeTab === 'profile') return 'profile';
    return 'home';
  }, [activeTab]);
  const handleSelectPrimaryTab = (tab: PrimarySystemTab) => {
    void soundEngineRef.current?.unlock();
    soundEngineRef.current?.play('click');
    if (tab === 'home') setActiveTab('dashboard');
    else if (tab === 'train') setActiveTab('training');
    else if (tab === 'boss') setActiveTab('boss');
    else if (tab === 'focus') setActiveTab('focus');
    else if (tab === 'store') setActiveTab('store');
    else if (tab === 'stats') setActiveTab('analytics');
    else if (tab === 'profile') setActiveTab('profile');
  };
  const [animQueue, setAnimQueue] = useState(createSystemAnimationQueueState);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() =>
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
  const prevLevelRef = useRef<number | null>(null);
  const prevRankRef = useRef<string | null>(null);
  const bootEmittedUidRef = useRef<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setPrefersReducedMotion(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  const effectiveSoundSettings: SystemSoundSettings = useMemo(
    () => ({
      ...DEFAULT_SYSTEM_SOUND_SETTINGS,
      ...(systemState.profile.soundSettings || {}),
      enabled:
        systemState.profile.soundSettings?.enabled ?? systemState.profile.soundEffects ?? true,
      timerTicking:
        systemState.profile.soundSettings?.timerTicking ?? systemState.profile.timerTicking ?? false,
    }),
    [systemState.profile.soundSettings, systemState.profile.soundEffects, systemState.profile.timerTicking]
  );

  const effectiveAnimPrefs = useMemo(
    () => ({
      ...DEFAULT_HEALTH_ANIMATION_PREFERENCES,
      ...(systemState.profile.animationPreferences || {}),
      mode:
        systemState.profile.animationPreferences?.mode ??
        systemState.profile.animationIntensity ??
        'full',
    }),
    [systemState.profile.animationPreferences, systemState.profile.animationIntensity]
  );

  const soundEngineRef = useRef<ReturnType<typeof createSystemSoundEngine> | null>(null);
  if (!soundEngineRef.current) {
    soundEngineRef.current = createSystemSoundEngine(effectiveSoundSettings);
  }
  useEffect(() => {
    soundEngineRef.current?.updateSettings(effectiveSoundSettings);
  }, [effectiveSoundSettings]);

  useEffect(() => {
    return () => {
      soundEngineRef.current?.dispose();
    };
  }, []);

  const effectiveAnimIntensity = resolveEffectiveAnimationIntensity(
    effectiveAnimPrefs.mode,
    prefersReducedMotion
  );

  const dispatchSystemAnimation = (
    input: Omit<SystemAnimationEvent, 'id' | 'createdAt'> & { bypassDedupe?: boolean }
  ) => {
    setAnimQueue((prev) => enqueueSystemAnimation(prev, input, effectiveAnimIntensity));
  };

  // Account switching isolation
  useEffect(() => {
    setSystemState(loadHealthSystemState(uid, fitnessStore.profile));
    setEditingOnboarding(false);
    setAnimQueue(createSystemAnimationQueueState());
    prevLevelRef.current = null;
    prevRankRef.current = null;
    bootEmittedUidRef.current = null;
  }, [uid]);

  const persistSystem = (updater: (prev: HealthSystemState) => HealthSystemState) => {
    setSystemState((prev) => {
      const next = updater(prev);
      saveHealthSystemState(uid, next);
      return next;
    });
  };

  const handleCompleteCameraWorkout = (payload: CameraWorkoutCompletionPayload) => {
    const exercises = buildValidatedWorkoutExercises(payload, Date.now());
    if (exercises.length === 0) {
      showToast('No completed repetitions or hold duration recorded — workout not saved.', 'info');
      return;
    }
    const newLog: WorkoutLog = {
      id: `wk_cam_${Date.now()}`,
      date: todayStr,
      title:
        exercises.length > 1
          ? `Multi-Exercise Camera Session (${exercises.length})`
          : `${payload.exerciseName} (Camera-Assisted)`,
      category:
        payload.exerciseId === 'jumping_jack'
          ? 'cardio'
          : payload.exerciseId === 'squat' || payload.exerciseId === 'lunge'
          ? 'legs'
          : payload.exerciseId === 'pushup' || payload.exerciseId === 'shoulder_press'
          ? 'push'
          : payload.exerciseId === 'situp' || payload.exerciseId === 'plank'
          ? 'home'
          : 'pull',
      durationMinutes: Math.max(1, payload.durationMinutes),
      exercises,
      prsBroken: [],
      createdAt: new Date().toISOString(),
      cameraAnalytics: payload.cameraAnalytics,
    };
    persistFitnessStore((prev) => ({
      ...prev,
      workouts: [newLog, ...prev.workouts],
      totalFitnessTokensEarned: (prev.totalFitnessTokensEarned || 0) + 10,
    }));
    awardFitnessGamingBonus(uid, 10, 1);
    if (payload.cameraAnalytics) {
      setLastCameraAnalytics(payload.cameraAnalytics);
    }
    soundEngineRef.current?.play('workout-completed', `wk_cam_${newLog.id}`);
    dispatchSystemAnimation({
      type: 'WORKOUT_COMPLETE',
      dedupeKey: `wk_cam_${newLog.id}`,
      badge: 'CAMERA WORKOUT LOGGED',
      title: newLog.title,
      subtitle: `${
        exercises.length > 1
          ? `${exercises.length} exercises`
          : `${exercises[0].sets} sets · ${
              typeof exercises[0].holdSeconds === 'number' && exercises[0].holdSeconds > 0
                ? `${exercises[0].holdSeconds}s hold`
                : `${exercises[0].reps} reps`
            }`
      } · ${newLog.durationMinutes} min`,
      detail: '+10 Gaming Tokens · +1 Boss Ticket',
    });
    setCameraModalOpen(false);
    showToast(`Camera workout saved (${payload.totalReps} reps)! +10 Gaming Tokens`, 'success');
  };

  // Canonical Hunter progression
  const hunterState = useMemo(() => loadHunterState(uid, todayStr), [uid, todayStr, systemState]);
  const [unifiedServerSnap, setUnifiedServerSnap] = useState(() => loadUnifiedServerSnapshot(uid));
  useEffect(() => {
    setUnifiedServerSnap(loadUnifiedServerSnapshot(uid));
    const onUnifiedUpdate = () => setUnifiedServerSnap(loadUnifiedServerSnapshot(uid));
    window.addEventListener(UNIFIED_RPG_UPDATED_EVENT, onUnifiedUpdate);
    return () => window.removeEventListener(UNIFIED_RPG_UPDATED_EVENT, onUnifiedUpdate);
  }, [uid]);
  const unifiedVm = useMemo(
    () =>
      getUnifiedRpgViewModel({
        uid,
        hunterState,
        serverSnapshot: unifiedServerSnap,
      }),
    [uid, hunterState, unifiedServerSnap]
  );
  const canonicalLevel = Math.max(1, unifiedVm.overallLevel || 1);
  const canonicalXp = Math.max(0, unifiedVm.currentLevelXp || 0);
  const hunterRankInfo = useMemo(
    () => resolveHunterRank(hunterState.totalPomodoros || 0),
    [hunterState.totalPomodoros]
  );
  const canonicalRank = useMemo(() => {
    const label = unifiedVm.rankLabel || '';
    const prefix = label.split('-')[0]?.trim();
    return prefix || hunterRankInfo.current.rank;
  }, [unifiedVm.rankLabel, hunterRankInfo.current.rank]);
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
  const [completedSplitExIds, setCompletedSplitExIds] = useState<string[]>([]);
  const [sysRestDuration, setSysRestDuration] = useState(60);
  const [sysRestLeft, setSysRestLeft] = useState(60);
  const [sysRestRunning, setSysRestRunning] = useState(false);
  const seenAchUidRef = useRef<string | null>(null);
  const prevUnlockedAchSetRef = useRef<Set<string>>(new Set());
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
    void soundEngineRef.current?.unlock();
    soundEngineRef.current?.play('quest-completed', `quest_${todayStr}_${questId}`);
    dispatchSystemAnimation({
      type: 'DAILY_QUEST',
      dedupeKey: `quest_${todayStr}_${questId}`,
      badge: 'DAILY QUEST COMPLETED',
      title: q.title,
      subtitle: `+${q.rewardCoins} Gaming Tokens · +1 Boss Ticket`,
    });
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
    const prevCeilings = getSystemStatCeilings(systemState.equippedItemIds);
    const prevStats = systemState.hunterStats || { strength: 13, agility: 12, vitality: 14, sense: 10 };
    const prevStatVal = prevStats[act.stat];
    const nextStatVal = Math.min(prevCeilings[act.stat], prevStatVal + 1);
    persistSystem((prev) => {
      const capped = applyDailyRewardCaps(prev, todayStr, rawXp, rawGold);
      const ceilings = getSystemStatCeilings(prev.equippedItemIds);
      const curStats = prev.hunterStats || { strength: 13, agility: 12, vitality: 14, sense: 10 };
      const statKey = act.stat;
      const computedNext = Math.min(ceilings[statKey], curStats[statKey] + 1);
      return {
        ...capped.state,
        hunterStats: { ...curStats, [statKey]: computedNext },
      };
    });
    if (nextStatVal > prevStatVal) {
      dispatchSystemAnimation({
        type: 'STAT_INCREASE',
        dedupeKey: `stat_${todayStr}_${act.stat}_${nextStatVal}`,
        badge: 'STAT INCREASE',
        title: `${act.stat.toUpperCase()} +1`,
        subtitle: `${act.stat.toUpperCase()} increased from ${prevStatVal} to ${nextStatVal}`,
      });
    }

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
    void soundEngineRef.current?.unlock();
    soundEngineRef.current?.play('workout-completed', `wk_split_${newLog.id}`);
    dispatchSystemAnimation({
      type: 'WORKOUT_COMPLETE',
      dedupeKey: `wk_split_${newLog.id}`,
      badge: 'TRAINING COMPLETE',
      title: generatedSplit.splitTitle,
      subtitle: `${generatedSplit.estimatedMinutes} min · ${generatedSplit.exercises.length} exercises`,
      detail: '+10 Gaming Tokens · +1 Boss Ticket',
    });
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
    if (newPrs.length > 0) {
      dispatchSystemAnimation({
        type: 'PERSONAL_RECORD',
        dedupeKey: `pr_man_${newLog.id}`,
        badge: 'NEW PERSONAL RECORD',
        title: `${newPrs[0]}`,
        subtitle: `${logWeight} kg × ${logReps} reps`,
        detail: `${newPrs.length} PR(s) broken in ${title}`,
      });
    } else {
      dispatchSystemAnimation({
        type: 'WORKOUT_COMPLETE',
        dedupeKey: `wk_man_${newLog.id}`,
        badge: 'WORKOUT LOGGED',
        title,
        subtitle: `${Math.max(5, logDurationMin)} min · ${logSets}×${logReps}`,
        detail: '+10 Gaming Tokens · +1 Boss Ticket',
      });
    }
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
    dispatchSystemAnimation({
      type: 'WORKOUT_COMPLETE',
      dedupeKey: `wk_cr_${newLog.id}`,
      badge: 'ROUTINE COMPLETE',
      title: routine.name,
      subtitle: `${routine.exercises.length} exercises logged`,
      detail: alreadyLoggedToday ? 'Same-day repeat (no duplicate tokens)' : `+${grantedGold} Gaming Tokens · +1 Boss Ticket`,
    });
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
    void soundEngineRef.current?.unlock();
    soundEngineRef.current?.play('boss-defeat', `boss_${boss.id}`);
    dispatchSystemAnimation({
      type: 'BOSS_DEFEATED',
      dedupeKey: `boss_${boss.id}`,
      badge: `RANK ${boss.rank} GATE CLEARED`,
      title: 'BOSS DEFEATED',
      subtitle: boss.name,
      detail: `+${boss.rewardCoins} Gaming Tokens · +2 Boss Tickets`,
    });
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
    void soundEngineRef.current?.unlock();
    soundEngineRef.current?.play('purchase', `store_${itemId}_${res.state.purchaseHistory.length}`);
    dispatchSystemAnimation({
      type: 'SYSTEM_NOTIFICATION',
      dedupeKey: `store_${itemId}_${res.state.purchaseHistory.length}`,
      badge: 'SYSTEM REWARD ACQUIRED',
      title: res.item?.name || 'System Item Equipped',
      subtitle: 'Passive stat ceiling upgraded',
    });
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

  const levelXpTarget = Math.max(1, unifiedVm.levelXpRequired || 100);
  const levelProgressPct = Math.min(100, Math.round((canonicalXp / levelXpTarget) * 100));
  const publicRankingPreview = buildPublicHealthRankingPayload({
    profile: systemState.profile,
    rank: canonicalRank,
    level: canonicalLevel,
    weeklyXp: canonicalXp,
    lifetimeXp: Math.max(0, unifiedVm.overallXp || 0),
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

  // Real canonical Level Up, Rank Awakening, and System Boot triggers
  useEffect(() => {
    const currentLevel = hunterState.level || 1;
    const currentRank = hunterRankInfo.current.rank;
    if (prevLevelRef.current === null) {
      prevLevelRef.current = currentLevel;
    } else if (currentLevel > prevLevelRef.current) {
      dispatchSystemAnimation({
        type: 'LEVEL_UP',
        dedupeKey: `level_${uid || 'guest'}_${currentLevel}`,
        badge: 'SYSTEM PROGRESSION',
        title: 'LEVEL UP',
        subtitle: `Level ${prevLevelRef.current} → Level ${currentLevel}`,
        detail: `${systemState.profile.codename || 'Hunter'} · Rank ${currentRank}`,
      });
      prevLevelRef.current = currentLevel;
    }
    if (prevRankRef.current === null) {
      prevRankRef.current = currentRank;
    } else if (currentRank !== prevRankRef.current) {
      dispatchSystemAnimation({
        type: 'RANK_AWAKENING',
        dedupeKey: `rank_${uid || 'guest'}_${currentRank}`,
        badge: 'AUTHORITY ELEVATED',
        title: 'RANK AWAKENING',
        subtitle: `Rank ${prevRankRef.current} → Rank ${currentRank}`,
        detail: hunterRankInfo.current.title,
      });
      prevRankRef.current = currentRank;
    }
  }, [hunterState.level, hunterRankInfo.current.rank, uid]);

  useEffect(() => {
    const accountKey = uid || 'usr_guest';
    if (
      systemState.profile.onboardingCompleted &&
      !editingOnboarding &&
      systemState.awakeningCompleted &&
      bootEmittedUidRef.current !== accountKey
    ) {
      bootEmittedUidRef.current = accountKey;
      dispatchSystemAnimation({
        type: 'SYSTEM_BOOT',
        dedupeKey: `boot_${accountKey}`,
        badge: 'THE SYSTEM ONLINE',
        title: `WELCOME BACK, ${(systemState.profile.codename || 'HUNTER').toUpperCase()}`,
        subtitle: `Rank ${hunterRankInfo.current.rank} · Lv.${hunterState.level || 1}`,
      });
    }
  }, [
    uid,
    systemState.profile.onboardingCompleted,
    systemState.awakeningCompleted,
    editingOnboarding,
  ]);

  const journeyEvaluation = useMemo(
    () =>
      evaluateHunterJourney({
        systemState,
        fitnessStore,
        homeWorkoutStore,
        mobilityStore,
        recoveryStore,
        focusSessions,
        hunterLevel: hunterState.level || 1,
        hunterRank: hunterRankInfo.current.rank,
        consistencyStreak: healthConsistencyStreak,
        unlockedAchievementsCount: unlockedAchievementIds.length,
        persistedDates: systemState.persistedMilestoneDates,
      }),
    [
      systemState,
      fitnessStore,
      homeWorkoutStore,
      mobilityStore,
      recoveryStore,
      focusSessions,
      hunterState.level,
      hunterRankInfo.current.rank,
      healthConsistencyStreak,
      unlockedAchievementIds.length,
    ]
  );

  // Persist newly completed Journey milestones without fabricating dates
  useEffect(() => {
    if (journeyEvaluation.newlyCompletedIds.length === 0) return;
    persistSystem((prev) => {
      const nextDates = { ...(prev.persistedMilestoneDates || {}) };
      for (const id of journeyEvaluation.newlyCompletedIds) {
        const m = journeyEvaluation.milestones.find((item) => item.id === id);
        if (m && !(id in nextDates)) {
          nextDates[id] = m.completedAt;
        }
      }
      return { ...prev, persistedMilestoneDates: nextDates };
    });
    if (systemState.awakeningCompleted) {
      const firstNew = journeyEvaluation.milestones.find(
        (m) => m.id === journeyEvaluation.newlyCompletedIds[0]
      );
      if (firstNew) {
        dispatchSystemAnimation({
          type: 'SYSTEM_NOTIFICATION',
          dedupeKey: `milestone_${uid || 'guest'}_${firstNew.id}`,
          badge: 'MILESTONE COMPLETED',
          title: firstNew.title,
          subtitle: firstNew.stageTitle,
        });
      }
    }
  }, [journeyEvaluation.newlyCompletedIds.join(',')]);

  const currentWeekBounds = useMemo(() => getWeeklyBounds(todayStr, tz), [todayStr, tz]);
  const weeklyDungeonEval = useMemo(
    () =>
      evaluateWeeklyDungeon({
        todayStr,
        timezone: tz,
        onboardingCompleted: systemState.profile.onboardingCompleted,
        existingRecord: systemState.weeklyDungeonsByWeek?.[currentWeekBounds.weekStart] || null,
        fitnessStore,
        homeWorkoutStore,
        recoveryStore,
        focusSessions,
      }),
    [
      todayStr,
      tz,
      systemState.profile.onboardingCompleted,
      systemState.weeklyDungeonsByWeek,
      currentWeekBounds.weekStart,
      fitnessStore,
      homeWorkoutStore,
      recoveryStore,
      focusSessions,
    ]
  );
  const weeklyDungeonHistory = useMemo(() => {
    const { reconciled } = reconcilePastWeeklyDungeons(
      systemState.weeklyDungeonsByWeek,
      currentWeekBounds.weekStart
    );
    return Object.values(reconciled)
      .filter((d) => d.weekStart !== currentWeekBounds.weekStart)
      .sort((a, b) => b.weekStart.localeCompare(a.weekStart));
  }, [systemState.weeklyDungeonsByWeek, currentWeekBounds.weekStart]);

  useEffect(() => {
    const { reconciled, changed } = reconcilePastWeeklyDungeons(
      systemState.weeklyDungeonsByWeek,
      currentWeekBounds.weekStart
    );
    if (!changed) return;
    persistSystem((prev) => ({
      ...prev,
      weeklyDungeonsByWeek: reconciled,
    }));
  }, [systemState.weeklyDungeonsByWeek, currentWeekBounds.weekStart]);

  // Persist Dynamic Quests once per day
  useEffect(() => {
    if (!systemState.profile.onboardingCompleted) return;
    const existing = systemState.dynamicQuestsByDate?.[todayStr];
    if (existing && existing.length > 0) return;
    const generated = generateDynamicQuestsForDate({
      todayStr,
      systemState,
      fitnessStore,
      homeWorkoutStore,
      recoveryPlannedToday,
      consistencyStreak: healthConsistencyStreak,
    });
    persistSystem((prev) => ({
      ...prev,
      dynamicQuestsByDate: {
        ...(prev.dynamicQuestsByDate || {}),
        [todayStr]: generated,
      },
    }));
  }, [todayStr, systemState.profile.onboardingCompleted, uid]);

  const evaluatedDynamicQuests = useMemo(
    () =>
      evaluateDynamicQuests({
        quests: systemState.dynamicQuestsByDate?.[todayStr] || [],
        todayStr,
        fitnessStore,
        homeWorkoutStore,
        mobilityStore,
        recoveryStore,
        focusSessions,
        tasks,
      }),
    [
      systemState.dynamicQuestsByDate,
      todayStr,
      fitnessStore,
      homeWorkoutStore,
      mobilityStore,
      recoveryStore,
      focusSessions,
      tasks,
    ]
  );

  const handleAcceptDynamicQuest = (questId: string) => {
    const target = evaluatedDynamicQuests.find((q) => q.id === questId);
    if (!target || target.status !== 'AVAILABLE') return;
    persistSystem((prev) => ({
      ...prev,
      dynamicQuestsByDate: {
        ...(prev.dynamicQuestsByDate || {}),
        [todayStr]: (prev.dynamicQuestsByDate?.[todayStr] || []).map((q) =>
          q.id === questId ? { ...q, status: 'ACCEPTED' } : q
        ),
      },
    }));
    dispatchSystemAnimation({
      type: 'DAILY_QUEST',
      dedupeKey: `dq_accept_${todayStr}_${questId}`,
      badge: 'QUEST ACCEPTED',
      title: target.title,
      subtitle: target.conditionText,
    });
  };

  const handleDismissDynamicQuest = (questId: string) => {
    persistSystem((prev) => ({
      ...prev,
      dynamicQuestsByDate: {
        ...(prev.dynamicQuestsByDate || {}),
        [todayStr]: (prev.dynamicQuestsByDate?.[todayStr] || []).map((q) =>
          q.id === questId && q.status === 'AVAILABLE' ? { ...q, status: 'DISMISSED' } : q
        ),
      },
    }));
  };

  const handleClaimDynamicQuest = (questId: string) => {
    const target = evaluatedDynamicQuests.find((q) => q.id === questId);
    if (!target || !target.completed || target.status === 'CLAIMED') return;
    persistSystem((prev) => ({
      ...prev,
      dynamicQuestsByDate: {
        ...(prev.dynamicQuestsByDate || {}),
        [todayStr]: (prev.dynamicQuestsByDate?.[todayStr] || []).map((q) =>
          q.id === questId ? { ...q, status: 'CLAIMED' } : q
        ),
      },
    }));
    persistFitnessStore((prev) => ({
      ...prev,
      totalFitnessTokensEarned: (prev.totalFitnessTokensEarned || 0) + target.rewardCoins,
    }));
    awardFitnessGamingBonus(uid, target.rewardCoins, 1);
    dispatchSystemAnimation({
      type: 'DAILY_QUEST',
      dedupeKey: `dq_claim_${todayStr}_${questId}`,
      badge: 'DIRECTIVE COMPLETED',
      title: target.title,
      subtitle: `+${target.rewardCoins} Gaming Tokens · +1 Boss Ticket`,
    });
    showToast(`Directive claimed! +${target.rewardCoins} Gaming Tokens (+1 Boss Ticket)`, 'success');
  };

  const handleEnterWeeklyDungeon = () => {
    if (weeklyDungeonEval.record.status !== 'AVAILABLE') return;
    const enteredRecord = {
      ...weeklyDungeonEval.record,
      status: 'ACTIVE' as const,
      acceptedAt: new Date().toISOString(),
    };
    persistSystem((prev) => ({
      ...prev,
      weeklyDungeonsByWeek: {
        ...(prev.weeklyDungeonsByWeek || {}),
        [enteredRecord.weekStart]: enteredRecord,
      },
    }));
    dispatchSystemAnimation({
      type: 'DUNGEON_ENTRY',
      dedupeKey: `dungeon_enter_${enteredRecord.weekStart}`,
      badge: 'WEEKLY DUNGEON OPEN',
      title: 'ENTERING DUNGEON',
      subtitle: enteredRecord.title,
      detail: `${enteredRecord.difficulty} · ${enteredRecord.weekStart} → ${enteredRecord.weekEnd}`,
    });
  };

  const handleClaimWeeklyDungeonReward = () => {
    const rec = weeklyDungeonEval.record;
    if (rec.status !== 'COMPLETED' || rec.rewardClaimed) return;
    const claimedRecord = {
      ...rec,
      rewardClaimed: true,
      completedAt: rec.completedAt || new Date().toISOString(),
    };
    persistSystem((prev) => ({
      ...prev,
      weeklyDungeonsByWeek: {
        ...(prev.weeklyDungeonsByWeek || {}),
        [rec.weekStart]: claimedRecord,
      },
    }));
    persistFitnessStore((prev) => ({
      ...prev,
      totalFitnessTokensEarned: (prev.totalFitnessTokensEarned || 0) + rec.rewardCoins,
    }));
    awardFitnessGamingBonus(uid, rec.rewardCoins, rec.rewardTickets);
    dispatchSystemAnimation({
      type: 'BOSS_DEFEATED',
      dedupeKey: `dungeon_clear_${rec.weekStart}`,
      badge: 'DUNGEON CLEARED',
      title: rec.title,
      subtitle: `+${rec.rewardCoins} Gaming Tokens · +${rec.rewardTickets} Boss Tickets`,
    });
    showToast(
      `Weekly Dungeon cleared! +${rec.rewardCoins} Gaming Tokens · +${rec.rewardTickets} Boss Tickets`,
      'success'
    );
  };

  const personalRecords = useMemo(
    () =>
      computePersonalRecords({
        systemState,
        fitnessStore,
        homeWorkoutStore,
        focusSessions,
        consistencyStreak: healthConsistencyStreak,
        timezone: tz,
      }),
    [systemState, fitnessStore, homeWorkoutStore, focusSessions, healthConsistencyStreak, tz]
  );

  const missionHistory = useMemo(
    () => buildMissionHistoryTimeline({ systemState, todayStr }),
    [systemState.dynamicQuestsByDate, systemState.claimedDailyQuestsByDate, todayStr]
  );

  const academyPathways = useMemo(
    () =>
      evaluateTrainingAcademy({
        workoutsCount: fitnessStore.workouts.length + homeWorkoutStore.sessions.length,
        benchmarksCount: systemState.benchmarks.length,
        defeatedBossesCount: systemState.defeatedBossIds.length,
      }),
    [fitnessStore.workouts.length, homeWorkoutStore.sessions.length, systemState.benchmarks.length, systemState.defeatedBossIds.length]
  );

  const evolutionStages = useMemo(
    () =>
      evaluateHunterEvolution({
        onboardingCompleted: systemState.profile.onboardingCompleted,
        workoutsCount: fitnessStore.workouts.length + homeWorkoutStore.sessions.length,
        defeatedBossesCount: systemState.defeatedBossIds.length,
        hunterLevel: hunterState.level || 1,
        hunterRank: hunterRankInfo.current.rank,
        previouslyUnlockedIds: systemState.unlockedEvolutionIds,
      }),
    [
      systemState.profile.onboardingCompleted,
      fitnessStore.workouts.length,
      homeWorkoutStore.sessions.length,
      systemState.defeatedBossIds.length,
      hunterState.level,
      hunterRankInfo.current.rank,
      systemState.unlockedEvolutionIds,
    ]
  );

  const environments = useMemo(
    () =>
      evaluateEnvironmentEvolution({
        onboardingCompleted: systemState.profile.onboardingCompleted,
        workoutsCount: fitnessStore.workouts.length + homeWorkoutStore.sessions.length,
        defeatedBossesCount: systemState.defeatedBossIds.length,
        hunterLevel: hunterState.level || 1,
        hunterRank: hunterRankInfo.current.rank,
        previouslyUnlockedIds: systemState.unlockedEnvironmentIds,
      }),
    [
      systemState.profile.onboardingCompleted,
      fitnessStore.workouts.length,
      homeWorkoutStore.sessions.length,
      systemState.defeatedBossIds.length,
      hunterState.level,
      hunterRankInfo.current.rank,
      systemState.unlockedEnvironmentIds,
    ]
  );

  // Preserve newly unlocked evolution stages & environments
  useEffect(() => {
    const unlockedEvo = evolutionStages.filter((s) => s.unlocked).map((s) => s.id);
    const unlockedEnv = environments.filter((e) => e.unlocked).map((e) => e.id);
    const prevEvo = new Set(systemState.unlockedEvolutionIds || []);
    const prevEnv = new Set(systemState.unlockedEnvironmentIds || []);
    const hasNewEvo = unlockedEvo.some((id) => !prevEvo.has(id));
    const hasNewEnv = unlockedEnv.some((id) => !prevEnv.has(id));
    if (!hasNewEvo && !hasNewEnv) return;
    persistSystem((prev) => ({
      ...prev,
      unlockedEvolutionIds: Array.from(new Set([...(prev.unlockedEvolutionIds || []), ...unlockedEvo])),
      unlockedEnvironmentIds: Array.from(new Set([...(prev.unlockedEnvironmentIds || []), ...unlockedEnv])),
    }));
  }, [evolutionStages, environments]);

  const activeEvolution = useMemo(
    () =>
      evolutionStages.find((s) => s.id === systemState.selectedEvolutionId && s.unlocked) ||
      evolutionStages[0],
    [evolutionStages, systemState.selectedEvolutionId]
  );

  const activeEnvironment = useMemo(
    () =>
      environments.find((e) => e.id === systemState.selectedEnvironmentId && e.unlocked) ||
      environments[0],
    [environments, systemState.selectedEnvironmentId]
  );

  const equippedTitleLabel = useMemo(() => {
    const titleState = loadUserRewardTitlesState(uid);
    if (titleState.equippedTitleId && titleState.earned[titleState.equippedTitleId]) {
      return titleState.equippedTitleId.replace(/_/g, ' ');
    }
    return hunterRankInfo.current.title;
  }, [uid, hunterRankInfo.current.title]);

  // Rest timer countdown synchronized to wall-clock target + optional tick / 5s countdown beeps
  const prevRestSecRef = useRef<number>(sysRestLeft);
  useEffect(() => {
    if (!sysRestRunning) {
      prevRestSecRef.current = sysRestLeft;
      return;
    }
    if (sysRestLeft < prevRestSecRef.current) {
      if (sysRestLeft > 0 && sysRestLeft <= 5) {
        soundEngineRef.current?.play('countdown-beep');
      } else if (sysRestLeft > 5) {
        soundEngineRef.current?.play('timer-tick');
      }
      prevRestSecRef.current = sysRestLeft;
    }
  }, [sysRestRunning, sysRestLeft]);

  useEffect(() => {
    if (!sysRestRunning) return;
    const targetMs = Date.now() + sysRestLeft * 1000;
    const id = window.setInterval(() => {
      const next = Math.max(0, Math.ceil((targetMs - Date.now()) / 1000));
      setSysRestLeft(next);
    }, 250);
    return () => window.clearInterval(id);
  }, [sysRestRunning]);

  useEffect(() => {
    if (!sysRestRunning || sysRestLeft > 0) return;
    setSysRestRunning(false);
    soundEngineRef.current?.play('timer-completed');
    dispatchSystemAnimation({
      type: 'REST_COMPLETE',
      dedupeKey: `rest_done_${Date.now()}`,
      bypassDedupe: true,
      badge: 'REST COMPLETE',
      title: 'READY FOR NEXT SET',
      subtitle: `${sysRestDuration}s recovery interval complete`,
    });
  }, [sysRestRunning, sysRestLeft, sysRestDuration]);

  // Seed & detect genuinely new achievement unlocks without replaying on mount/refresh
  useEffect(() => {
    const accountKey = uid || 'usr_guest';
    if (seenAchUidRef.current !== accountKey) {
      seenAchUidRef.current = accountKey;
      prevUnlockedAchSetRef.current = new Set(unlockedAchievementIds);
      return;
    }
    const newlyUnlocked = unlockedAchievementIds.filter(
      (id) => !prevUnlockedAchSetRef.current.has(id)
    );
    for (const id of newlyUnlocked) {
      prevUnlockedAchSetRef.current.add(id);
    }
    if (newlyUnlocked.length > 0 && systemState.awakeningCompleted) {
      const ach = HEALTH_SYSTEM_ACHIEVEMENTS.find((a) => a.id === newlyUnlocked[0]);
      if (ach) {
        dispatchSystemAnimation({
          type: 'ACHIEVEMENT_UNLOCKED',
          dedupeKey: `ach_${accountKey}_${ach.id}`,
          badge: 'ACHIEVEMENT UNLOCKED',
          title: ach.title,
          subtitle: ach.description,
        });
      }
    }
  }, [uid, unlockedAchievementIds.join(','), systemState.awakeningCompleted]);

  // --- Onboarding Gate (placed after all hooks to satisfy Rules of Hooks) ---
  if (!systemState.profile.onboardingCompleted || editingOnboarding) {
    return (
      <HealthSystemOnboarding
        initialProfile={systemState.profile}
        onCancel={systemState.profile.onboardingCompleted ? () => setEditingOnboarding(false) : undefined}
        onComplete={(completedProfile) => {
          const wasEditing = editingOnboarding;
          persistSystem((prev) => ({ ...prev, profile: completedProfile }));
          if (shouldTriggerFirstAwakening(systemState, wasEditing)) {
            dispatchSystemAnimation({
              type: 'AWAKENING',
              dedupeKey: `awakening_${uid || 'usr_guest'}`,
              badge: 'SYSTEM NOTIFICATION',
              title: 'AWAKEN',
            });
          }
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
          backgroundColor:
            themePref.presetId === 'system-blue'
              ? activeEnvironment?.bgTint || 'var(--ff-health-bg)'
              : 'var(--ff-health-bg)',
          border: '1px solid var(--ff-health-border)',
        } as React.CSSProperties);

  return (
    <div
      data-motion={effectiveAnimIntensity}
      data-holographic={effectiveAnimPrefs.holographicEffects === false ? 'off' : 'on'}
      data-ambient={effectiveAnimPrefs.ambientEffects === false ? 'off' : 'on'}
      data-micro={effectiveAnimPrefs.microInteractions === false ? 'off' : 'on'}
      className={
        themePref.presetId === 'inherit'
          ? 'health-system space-y-4'
          : 'health-system space-y-4 rounded-2xl p-3 sm:p-4'
      }
      style={{
        ...(scopedThemeStyle || {}),
        '--ff-health-anim-intensity': String((effectiveAnimPrefs.intensityPct ?? 100) / 100),
      } as React.CSSProperties}
    >
      <SystemAnimationLayer
        activeEvent={
          effectiveAnimPrefs.popupAnimations === false && animQueue.active?.type !== 'AWAKENING'
            ? null
            : animQueue.active
        }
        pendingCount={animQueue.pending.length}
        effectiveIntensity={effectiveAnimIntensity}
        allowCinematicVideo={effectiveAnimPrefs.cinematicVideos}
        codename={systemState.profile.codename || 'Hunter'}
        accentColor={resolvedHealthAccent}
        soundEnabled={Boolean(systemState.profile.animationSoundEnabled)}
        onDismiss={() => {
          const finishedType = animQueue.active?.type;
          setAnimQueue((prev) => advanceSystemAnimationQueue(prev));
          if (finishedType === 'AWAKENING') {
            persistSystem((prev) => markAwakeningCompleted(prev));
          }
        }}
        onSkipAll={() => {
          const hasAwakening =
            animQueue.active?.type === 'AWAKENING' ||
            animQueue.pending.some((p) => p.type === 'AWAKENING');
          setAnimQueue((prev) => clearSystemAnimationQueue(prev));
          if (hasAwakening) {
            persistSystem((prev) => markAwakeningCompleted(prev));
          }
        }}
      />
      {/* Hunter Status HUD */}
      <HunterStatusHud
        codename={systemState.profile.codename || 'Hunter'}
        rank={canonicalRank}
        level={canonicalLevel}
        xp={canonicalXp}
        levelXpTarget={levelXpTarget}
        selectedTitle={equippedTitleLabel}
        dailyCompletedCount={dailyQuests.filter((q) => q.completed).length}
        dailyTotalCount={dailyQuests.length}
        dungeonStatus={weeklyDungeonEval.record.status}
        consistencyStreak={healthConsistencyStreak}
        evolutionName={activeEvolution.name}
        evolutionAuraColor={activeEvolution.auraColor}
        evolutionBorderStyle={activeEvolution.borderStyle}
        environmentName={activeEnvironment.name}
        equippedBonuses={HEALTH_SYSTEM_STORE_ITEMS.filter((item) =>
          systemState.equippedItemIds.includes(item.id)
        ).map((item) => `${item.name} (${item.bonusLabel})`)}
        availableCoins={availableCoins}
      />

      {/* Compact utility header + 7-tab horizontal primary navigation */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-2">
            <span className="font-mono text-[10px] font-bold uppercase tracking-[0.22em] text-[var(--ff-accent-text)]">
              THE SYSTEM // HUNTER
            </span>
            <ThemeBadge tone="info">
              Rank {canonicalRank} · {availableCoins} Tokens
            </ThemeBadge>
          </div>
          <div className="flex items-center gap-1.5">
            <ThemeButton
              variant="secondary"
              size="sm"
              aria-label={effectiveSoundSettings.enabled ? 'Mute system sound' : 'Unmute system sound'}
              onClick={() => {
                void soundEngineRef.current?.unlock();
                const nextEnabled = !effectiveSoundSettings.enabled;
                const nextSettings = { ...effectiveSoundSettings, enabled: nextEnabled };
                soundEngineRef.current?.updateSettings(nextSettings);
                persistSystem((prev) => ({
                  ...prev,
                  profile: {
                    ...prev.profile,
                    soundEffects: nextEnabled,
                    soundSettings: nextSettings,
                  },
                }));
              }}
            >
              {effectiveSoundSettings.enabled ? 'Sound ON' : 'Muted'}
            </ThemeButton>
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
          </div>
        </div>

        <SystemPrimaryNav
          activeTab={primaryTab}
          accentColor={resolvedHealthAccent}
          onSelect={handleSelectPrimaryTab}
          reducedMotion={effectiveAnimIntensity !== 'full'}
        />

        {/* Contextual secondary segmented navigation for BOSS */}
        {primaryTab === 'boss' && (
          <div
            role="tablist"
            aria-label="Boss and Progression sub-sections"
            className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[#1e293f] bg-[#0b0e15]/80 p-1.5"
          >
            {(
              [
                { id: 'boss', label: 'Boss Arena', icon: Swords },
                { id: 'dungeon', label: 'Weekly Dungeon', icon: Flame },
                { id: 'journey', label: 'Journey Map', icon: Compass },
                { id: 'hall', label: 'Hall & Academy', icon: Trophy },
              ] as const
            ).map((sub) => {
              const Icon = sub.icon;
              const active = activeTab === sub.id;
              return (
                <button
                  key={sub.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    void soundEngineRef.current?.unlock();
                    soundEngineRef.current?.play('click');
                    setActiveTab(sub.id);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-semibold transition-all ${
                    active
                      ? 'bg-[var(--ff-accent-soft)] text-[var(--ff-accent-text)] border border-[var(--ff-accent-border)]'
                      : 'text-[var(--ff-text-muted)] border border-transparent hover:text-[var(--ff-text-primary)] hover:bg-white/[0.04]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{sub.label}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Contextual secondary segmented navigation for STATS */}
        {primaryTab === 'stats' && (
          <div
            role="tablist"
            aria-label="Stats and Community sub-sections"
            className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[#1e293f] bg-[#0b0e15]/80 p-1.5"
          >
            {(
              [
                { id: 'analytics', label: 'Analytics & Achievements', icon: BarChart3 },
                { id: 'social', label: 'Community & Rankings', icon: Users },
              ] as const
            ).map((sub) => {
              const Icon = sub.icon;
              const active = activeTab === sub.id;
              return (
                <button
                  key={sub.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    void soundEngineRef.current?.unlock();
                    soundEngineRef.current?.play('click');
                    setActiveTab(sub.id);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-semibold transition-all ${
                    active
                      ? 'bg-[var(--ff-accent-soft)] text-[var(--ff-accent-text)] border border-[var(--ff-accent-border)]'
                      : 'text-[var(--ff-text-muted)] border border-transparent hover:text-[var(--ff-text-primary)] hover:bg-white/[0.04]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{sub.label}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {showGuideModal && (
        <SystemWindow
          className="p-5 space-y-3 text-xs"
          label={`THE SYSTEM Guided Tour · Step ${guideStep} of 7`}
          rightSlot={
            <button type="button" onClick={() => setShowGuideModal(false)} className="text-[var(--ff-text-muted)] underline">
              Close
            </button>
          }
        >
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
        </SystemWindow>
      )}

      {/* 1. DASHBOARD */}
      {activeTab === 'dashboard' && (
        <div className="space-y-4 health-section-reveal relative">
          <div className="sys-bg-grid pointer-events-none absolute inset-0 -z-10 rounded-2xl" aria-hidden="true" />
          <SystemWindow
            className="p-5 space-y-3"
            label="Hunter Health Identity · Canonical Progression"
            rightSlot={
              <div className="flex flex-wrap gap-2 text-xs">
                <ThemeBadge tone="success">🔥 {healthConsistencyStreak}d Streak</ThemeBadge>
                <ThemeBadge tone="neutral">
                  {dailyQuests.filter((q) => q.completed).length}/{dailyQuests.length} Quests Today
                </ThemeBadge>
              </div>
            }
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className="sys-rank-badge flex h-11 w-11 shrink-0 items-center justify-center font-mono text-base font-black"
                  style={{
                    color: resolveRankAccentColor(canonicalRank),
                    backgroundColor: 'rgba(7, 10, 18, 0.75)',
                    border: `2px solid ${resolveRankAccentColor(canonicalRank)}`,
                  }}
                >
                  {canonicalRank}
                </div>
                <h3 className="text-lg font-extrabold text-[var(--ff-text-primary)] truncate">
                  {systemState.profile.codename} · Rank {canonicalRank} (Lv.{canonicalLevel})
                </h3>
              </div>
            </div>
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] font-mono text-[var(--ff-text-muted)]">
                <span>XP: {canonicalXp}</span>
                <span>Next Level: {levelXpTarget} XP ({levelProgressPct}%)</span>
              </div>
              <div className="h-2.5 rounded-full bg-[var(--ff-surface-muted)] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[var(--ff-accent)] transition-all"
                  style={{ width: `${levelProgressPct}%` }}
                />
              </div>
            </div>
          </SystemWindow>

          <SystemWindow
            className="p-4 space-y-2"
            label={`Adaptive Training Insights · Phase: ${adaptiveRecommendation.phaseLabel}`}
            rightSlot={<ThemeBadge tone="info">{adaptiveRecommendation.actionLabel}</ThemeBadge>}
          >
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
          </SystemWindow>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Daily Health Quests */}
            <SystemWindow
              className="p-5 space-y-3"
              label="System Notice · Daily Quest"
              rightSlot={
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
              }
            >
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
              </div>
              <div className="space-y-2">
                {dailyQuests.map((q) => (
                  <div
                    key={q.id}
                    className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs transition-colors ${
                      q.completed
                        ? 'border-emerald-500/40 bg-emerald-500/10'
                        : 'bg-[var(--ff-surface-muted)]/40 border-[var(--ff-border-color)]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <SystemOctagonCheck checked={q.completed} ariaLabel={`${q.title} ${q.completed ? 'completed' : 'pending'}`} />
                      <div className="min-w-0">
                        <div className="font-semibold text-[var(--ff-text-primary)]">{q.title}</div>
                        <div className="text-[11px] text-[var(--ff-text-muted)]">{q.requirementLabel}</div>
                      </div>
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
            </SystemWindow>

            <DynamicQuestBoard
              quests={evaluatedDynamicQuests}
              onAccept={handleAcceptDynamicQuest}
              onDismiss={handleDismissDynamicQuest}
              onClaim={handleClaimDynamicQuest}
              onNavigateTab={(tab) => setActiveTab(tab)}
            />

            {/* Plan Your Day (Canonical Tasks + Time Blocks) */}
            <SystemWindow
              className="p-5 space-y-3"
              label="Plan Your Day · Timeline & Tasks"
              rightSlot={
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
              }
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-bold text-[var(--ff-text-primary)] flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[var(--ff-accent-text)]" />
                  <span>Plan Your Day (FocusFlow Tasks &amp; Blocks)</span>
                </h4>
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
            </SystemWindow>
          </div>

          {/* Hunter Stats (STR / AGI / VIT / SEN) + Rest Day / Target Specific Muscles */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <SystemWindow className="p-5 space-y-3 text-xs" label="Hunter Stats">
              <div className="sys-stat-grid">
                {(
                  [
                    { label: 'STRENGTH', val: hunterBodyStats.strength, max: statCeilings.strength },
                    { label: 'AGILITY', val: hunterBodyStats.agility, max: statCeilings.agility },
                    { label: 'VITALITY', val: hunterBodyStats.vitality, max: statCeilings.vitality },
                    { label: 'SENSE', val: hunterBodyStats.sense, max: statCeilings.sense },
                  ] as const
                ).map((st) => (
                  <div key={st.label} className="sys-stat-box">
                    <div className="font-mono text-[10px] tracking-[0.12em] text-[var(--ff-text-muted)] uppercase">
                      {st.label}
                    </div>
                    <div className="font-mono text-2xl font-bold text-[var(--ff-text-primary)] mt-1">
                      {st.val}{' '}
                      <span className="text-[11px] font-normal text-[var(--ff-text-muted)]">/ {st.max}</span>
                    </div>
                    <div className="h-1 bg-[var(--ff-surface-muted)] mt-2 overflow-hidden rounded-full">
                      <div
                        className="h-full bg-[var(--ff-accent)] transition-all"
                        style={{ width: `${Math.min(100, Math.round((st.val / st.max) * 100))}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </SystemWindow>

            <SystemWindow
              className="p-5 space-y-3 text-xs"
              label={!isTrainingToday && !overrideRestDay ? 'Recovery Protocol · Rest Day' : "Daily Split · Training"}
              rightSlot={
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
              }
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
                  {!isTrainingToday && !overrideRestDay ? 'Rest Day' : "Today's Training Split"}
                </h4>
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
            </SystemWindow>
          </div>

          {/* HOME Overall Hunter Performance Radar (Measured Activity) */}
          <SystemRadarChart
            title="Hunter Health Overview"
            label="Hunter Telemetry · Measured Activity Radar"
            accentColor={resolvedHealthAccent}
            reducedMotion={effectiveAnimIntensity === 'off'}
            dataset={buildTrainRadarDataset({
              todayStr,
              timeframe: '30d',
              workouts: fitnessStore.workouts.map((w) => ({
                id: w.id,
                date: w.date,
                durationMin: w.durationMinutes,
                category: w.category,
              })),
              homeSessions: homeWorkoutStore.sessions.map((s) => ({
                id: s.id,
                dateKey: s.dateKey,
                durationMin: s.durationMin,
                muscles: s.muscles,
              })),
              plannedPerWeek: trainingAnalysis.plannedWorkoutsPerWeek,
              recoveryLogs: recoveryStore.restDays.map((r) => ({
                dateKey: r.dateKey,
                rating: r.note,
              })),
              strengthScorePct: computeBenchmarkStrengthScorePct(
                systemState.benchmarks,
                systemState.profile.weightKg
              ),
              benchmarkCount: systemState.benchmarks.length,
            })}
          />

          {/* HOME Quick Summary Strip (Focus, Benchmarks, Routines, Boss/Dungeon) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <button
              type="button"
              onClick={() => handleSelectPrimaryTab('focus')}
              className="text-left p-4 rounded-2xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/40 hover:border-[var(--ff-accent-border)] transition-colors space-y-1"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--ff-accent-text)]">
                  Focus Summary
                </span>
                <ThemeBadge tone={isRunning ? 'success' : 'neutral'}>
                  {isRunning ? 'Live' : 'Ready'}
                </ThemeBadge>
              </div>
              <div className="text-base font-mono font-bold text-[var(--ff-text-primary)]">
                {todayFocusMinutes}m today
              </div>
              <div className="text-[11px] text-[var(--ff-text-muted)]">
                {totalFocusMinutes}m all-time · {formatTimer(timeLeft)} timer
              </div>
            </button>

            <button
              type="button"
              onClick={() => handleSelectPrimaryTab('train')}
              className="text-left p-4 rounded-2xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/40 hover:border-[var(--ff-accent-border)] transition-colors space-y-1"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--ff-accent-text)]">
                  Benchmarks
                </span>
                <ThemeBadge tone="info">{systemState.benchmarks.length}</ThemeBadge>
              </div>
              <div className="text-base font-mono font-bold text-[var(--ff-text-primary)] truncate">
                {systemState.benchmarks[0]
                  ? `${systemState.benchmarks[0].value} ${systemState.benchmarks[0].unit}`
                  : `${systemState.profile.maxPushups} push-ups`}
              </div>
              <div className="text-[11px] text-[var(--ff-text-muted)] truncate">
                {systemState.benchmarks[0]
                  ? systemState.benchmarks[0].label
                  : 'Baseline profile record · Open Train'}
              </div>
            </button>

            <button
              type="button"
              onClick={() => handleSelectPrimaryTab('train')}
              className="text-left p-4 rounded-2xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/40 hover:border-[var(--ff-accent-border)] transition-colors space-y-1"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--ff-accent-text)]">
                  Custom Routines
                </span>
                <ThemeBadge tone="neutral">{systemState.customRoutines.length}</ThemeBadge>
              </div>
              <div className="text-base font-mono font-bold text-[var(--ff-text-primary)] truncate">
                {systemState.customRoutines[0]?.name || 'Create Routine'}
              </div>
              <div className="text-[11px] text-[var(--ff-text-muted)]">
                {systemState.customRoutines[0]
                  ? `${systemState.customRoutines[0].exercises.length} exercises · Jump to Train`
                  : 'Build your reusable workout split'}
              </div>
            </button>

            <button
              type="button"
              onClick={() => handleSelectPrimaryTab('boss')}
              className="text-left p-4 rounded-2xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/40 hover:border-[var(--ff-accent-border)] transition-colors space-y-1"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--ff-accent-text)]">
                  Boss &amp; Dungeon
                </span>
                <ThemeBadge tone={weeklyDungeonEval.record.status === 'COMPLETED' ? 'success' : 'info'}>
                  {weeklyDungeonEval.record.status}
                </ThemeBadge>
              </div>
              <div className="text-base font-mono font-bold text-[var(--ff-text-primary)]">
                {systemState.defeatedBossIds.length} / {HEALTH_SYSTEM_BOSSES.length} cleared
              </div>
              <div className="text-[11px] text-[var(--ff-text-muted)]">
                Open Boss Arena, Dungeon &amp; Journey
              </div>
            </button>
          </div>
        </div>
      )}

      {/* 1B. HUNTER JOURNEY MAP (LAZY) */}
      {activeTab === 'journey' && (
        <Suspense
          fallback={
            <SystemWindow className="p-6 text-xs text-[var(--ff-text-muted)]" label="Loading Module">
              Loading Hunter Journey Map...
            </SystemWindow>
          }
        >
          <HunterJourneyMapView
            evaluation={journeyEvaluation}
            accentColor={resolvedHealthAccent}
            onNavigateTab={(tab) => setActiveTab(tab)}
          />
        </Suspense>
      )}

      {/* 1C. WEEKLY DUNGEON CHALLENGE (LAZY) */}
      {activeTab === 'dungeon' && (
        <Suspense
          fallback={
            <SystemWindow className="p-6 text-xs text-[var(--ff-text-muted)]" label="Loading Module">
              Loading Weekly Dungeon...
            </SystemWindow>
          }
        >
          <WeeklyDungeonView
            dungeon={weeklyDungeonEval}
            history={weeklyDungeonHistory}
            accentColor={resolvedHealthAccent}
            onEnterDungeon={handleEnterWeeklyDungeon}
            onClaimReward={handleClaimWeeklyDungeonReward}
          />
        </Suspense>
      )}

      {/* 1D. HALL, ACADEMY, RECORDS, EVOLUTION & ENVIRONMENT (LAZY) */}
      {activeTab === 'hall' && (
        <Suspense
          fallback={
            <SystemWindow className="p-6 text-xs text-[var(--ff-text-muted)]" label="Loading Module">
              Loading Hall &amp; Academy...
            </SystemWindow>
          }
        >
          <HunterProgressionHubView
            personalRecords={personalRecords}
            missionHistory={missionHistory}
            academyPathways={academyPathways}
            evolutionStages={evolutionStages}
            selectedEvolutionId={activeEvolution.id}
            onSelectEvolution={(id) =>
              persistSystem((prev) => ({ ...prev, selectedEvolutionId: id }))
            }
            environments={environments}
            selectedEnvironmentId={activeEnvironment.id}
            onSelectEnvironment={(id) =>
              persistSystem((prev) => ({ ...prev, selectedEnvironmentId: id }))
            }
            hunterRank={canonicalRank}
            hunterLevel={canonicalLevel}
            bossHistory={systemState.bossHistory}
            unlockedAchievementIds={unlockedAchievementIds}
            featuredAchievementIds={systemState.featuredAchievementIds || []}
            onToggleFeaturedAchievement={(id) =>
              persistSystem((prev) => {
                const cur = prev.featuredAchievementIds || [];
                const next = cur.includes(id)
                  ? cur.filter((x) => x !== id)
                  : cur.length < 3
                  ? [...cur, id]
                  : [...cur.slice(1), id];
                return { ...prev, featuredAchievementIds: next };
              })
            }
            completedMilestonesCount={journeyEvaluation.completedCount}
            equippedTitleLabel={equippedTitleLabel}
            onNavigateTab={(tab) => setActiveTab(tab)}
          />
        </Suspense>
      )}

      {/* 2. TRAINING SYSTEM */}
      {activeTab === 'training' && (
        <div className="space-y-4 health-section-reveal">
          {/* Camera-Based Workout Intelligence Launcher */}
          <SystemWindow
            className="p-4 sm:p-5 space-y-2.5"
            label="Hunter Training Room · On-Device Computer Vision"
            rightSlot={
              systemState.profile.cameraWorkoutEnabled !== false ? (
                <ThemeButton variant="primary" size="sm" onClick={() => setCameraModalOpen(true)}>
                  Start Camera Workout
                </ThemeButton>
              ) : (
                <ThemeButton
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    persistSystem((prev) => ({
                      ...prev,
                      profile: { ...prev.profile, cameraWorkoutEnabled: true },
                    }));
                    showToast('Camera workout tracking enabled.', 'success');
                  }}
                >
                  Enable Camera Tracking
                </ThemeButton>
              )
            }
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
                  Camera-Based Workout Intelligence (Free · On-Device)
                </h4>
                <p className="text-[11px] text-[var(--ff-text-muted)]">
                  {systemState.profile.cameraWorkoutEnabled !== false
                    ? 'MediaPipe Pose Landmarker Lite runs locally in your browser for Squats, Push-ups, Sit-ups, Planks, Lunges, Jumping Jacks, Bicep Curls & Shoulder Presses. Zero video upload.'
                    : 'Camera workout tracking is turned OFF in Profile Settings. Manual logging below remains available, or re-enable Camera Tracking anytime.'}
                </p>
              </div>
            </div>
          </SystemWindow>

          {lastCameraAnalytics && (
            <CameraAnalyticsPanel
              workouts={fitnessStore.workouts}
              todayStr={todayStr}
              latestSession={lastCameraAnalytics}
              compact
              onDismissLatest={() => setLastCameraAnalytics(null)}
            />
          )}

          <CustomExerciseLibraryPanel
            profiles={customProfiles}
            onTestRecognition={(p) => {
              setSelectedCustomExerciseId(p.id);
              setCameraModalOpen(true);
            }}
            onRecalibrate={(p) => {
              setSelectedCustomExerciseId(p.id);
              setCameraModalOpen(true);
            }}
            onToggleEnabled={(p) => {
              const nextStatus = p.status === 'Disabled' ? 'Validated' : 'Disabled';
              const updated: CustomExerciseProfile = { ...p, status: nextStatus };
              void upsertCustomExerciseProfileAsync(uid, updated).then(setCustomProfiles);
              showToast(`${p.name} ${nextStatus === 'Disabled' ? 'disabled' : 'enabled'}.`, 'info');
            }}
            onRename={(p, newName) => {
              const updated: CustomExerciseProfile = { ...p, name: newName };
              void upsertCustomExerciseProfileAsync(uid, updated).then(setCustomProfiles);
              showToast(`Renamed custom exercise to "${newName}".`, 'success');
            }}
            onDelete={(id) => {
              void deleteCustomExerciseProfileAsync(uid, id).then(setCustomProfiles);
              showToast('Deleted custom exercise and its local templates.', 'info');
            }}
          />

          {/* Training Performance Radar */}
          <SystemRadarChart
            title="Training Attribute Radar"
            label="Training Telemetry · 5-Axis Analysis"
            accentColor={resolvedHealthAccent}
            timeframe={radarTimeframe}
            onTimeframeChange={setRadarTimeframe}
            reducedMotion={effectiveAnimIntensity === 'off'}
            dataset={buildTrainRadarDataset({
              todayStr,
              timeframe: radarTimeframe,
              workouts: fitnessStore.workouts.map((w) => ({
                id: w.id,
                date: w.date,
                durationMin: w.durationMinutes,
                category: w.category,
              })),
              homeSessions: homeWorkoutStore.sessions.map((s) => ({
                id: s.id,
                dateKey: s.dateKey,
                durationMin: s.durationMin,
                muscles: s.muscles,
              })),
              plannedPerWeek: trainingAnalysis.plannedWorkoutsPerWeek,
              recoveryLogs: recoveryStore.restDays.map((r) => ({
                dateKey: r.dateKey,
                rating: r.note,
              })),
              strengthScorePct: computeBenchmarkStrengthScorePct(
                systemState.benchmarks,
                systemState.profile.weightKg
              ),
              benchmarkCount: systemState.benchmarks.length,
            })}
          />

          {/* Muscle-Group Balance Visualization */}
          {(() => {
            const muscleBalance = buildMuscleBalanceMetrics(fitnessStore.workouts, homeWorkoutStore.sessions);
            return (
              <SystemWindow
                className="p-4 sm:p-5 space-y-2.5 text-xs"
                label="Muscle Balance · Session Distribution"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
                    Muscle-Group Exposure Balance
                  </h4>
                  <span className="font-mono text-[10px] text-[var(--ff-text-muted)]">
                    Based on logged sessions (not physiological muscle size)
                  </span>
                </div>
                {muscleBalance.length === 0 ? (
                  <p className="text-[11px] text-[var(--ff-text-muted)]">
                    No workout sessions logged yet. Log a split or custom session to inspect muscle distribution.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {muscleBalance.slice(0, 6).map((item) => (
                      <div key={item.muscle} className="space-y-1">
                        <div className="flex justify-between font-mono text-[11px]">
                          <span className="capitalize text-[var(--ff-text-primary)]">{item.muscle}</span>
                          <span className="text-[var(--ff-text-muted)]">
                            {item.sessions} sessions ({item.sharePct}%)
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-[var(--ff-surface-muted)] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[var(--ff-accent)]"
                            style={{ width: `${item.sharePct}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </SystemWindow>
            );
          })()}

          {/* Today's Personalized Training Split */}
          <SystemWindow className="p-5 space-y-3" label="Daily Protocol · Training Split">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                {(() => {
                  const totalEx = Math.max(1, generatedSplit.exercises.length);
                  const doneEx = completedSplitExIds.filter((id) =>
                    generatedSplit.exercises.some((e) => e.id === id)
                  ).length;
                  const pct = Math.round((doneEx / totalEx) * 100);
                  const r = 16;
                  const c = 2 * Math.PI * r;
                  const offset = c - (pct / 100) * c;
                  return (
                    <svg width="40" height="40" viewBox="0 0 40 40" className="shrink-0" aria-label={`Split progress ${pct}%`}>
                      <circle cx="20" cy="20" r={r} fill="none" stroke="rgba(148,163,184,0.2)" strokeWidth="4" />
                      <circle
                        cx="20"
                        cy="20"
                        r={r}
                        fill="none"
                        stroke={resolvedHealthAccent}
                        strokeWidth="4"
                        strokeDasharray={c}
                        strokeDashoffset={offset}
                        strokeLinecap="round"
                        transform="rotate(-90 20 20)"
                        style={{ transition: effectiveAnimIntensity === 'off' ? undefined : 'stroke-dashoffset 300ms ease' }}
                      />
                      <text x="20" y="23" textAnchor="middle" fontSize="9" fill="currentColor" fontFamily="monospace">
                        {pct}%
                      </text>
                    </svg>
                  );
                })()}
                <div>
                  <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
                    Today&apos;s Training Split — {generatedSplit.splitTitle}
                  </h4>
                  <p className="text-[11px] text-[var(--ff-text-muted)]">
                    {generatedSplit.estimatedMinutes} min · {generatedSplit.safetyNotice}
                  </p>
                </div>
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
                const isDone = completedSplitExIds.includes(ex.id);
                return (
                  <div
                    key={ex.id}
                    className={`p-3 rounded-xl border space-y-1 transition-colors ${
                      isDone
                        ? 'border-emerald-500/40 bg-emerald-500/10'
                        : 'bg-[var(--ff-surface-muted)]/40 border-[var(--ff-border-color)]'
                    } ${isSkipped ? 'opacity-50' : ''}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setCompletedSplitExIds((prev) =>
                            prev.includes(ex.id) ? prev.filter((id) => id !== ex.id) : [...prev, ex.id]
                          )
                        }
                        className="flex items-center gap-1.5 text-left"
                      >
                        <CheckCircle2
                          className={`w-3.5 h-3.5 shrink-0 ${
                            isDone ? 'text-emerald-400' : 'text-[var(--ff-text-muted)]'
                          }`}
                        />
                        <span className={`font-bold text-[var(--ff-text-primary)] ${isSkipped ? 'line-through' : ''}`}>{ex.name}</span>
                      </button>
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
          </SystemWindow>

          {/* Optional Post-Workout Feedback & Weekly Training Review */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <SystemWindow className="p-5 space-y-3 text-xs" label="Post-Workout Feedback">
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
            </SystemWindow>

            <SystemWindow className="p-5 space-y-2.5 text-xs" label="Weekly Training Review">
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
            </SystemWindow>
          </div>

          {/* Workout Logger & Strength Benchmarks */}
          <SystemWindow
            className="p-4 space-y-2"
            label={`Adaptive Training Insights · Phase: ${adaptiveRecommendation.phaseLabel}`}
            rightSlot={<ThemeBadge tone="info">{adaptiveRecommendation.actionLabel}</ThemeBadge>}
          >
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
          </SystemWindow>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <SystemWindow className="p-5 space-y-3" label="Activity Logger">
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
            </SystemWindow>

            <SystemWindow className="p-5 space-y-3" label="Strength Benchmarks & Recovery">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">Strength Benchmarks &amp; Recovery</h4>
                {onNavigateFitnessTab && (
                  <ThemeButton variant="secondary" size="sm" onClick={() => onNavigateFitnessTab('home_workout')}>
                    Open Recovery &amp; Mobility
                  </ThemeButton>
                )}
              </div>
              {/* Set Rest Timer with synchronized circular ring */}
              <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)] flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-3">
                  {(() => {
                    const pct = Math.round((sysRestLeft / Math.max(1, sysRestDuration)) * 100);
                    const r = 18;
                    const c = 2 * Math.PI * r;
                    const offset = c - (pct / 100) * c;
                    const urgent = sysRestRunning && sysRestLeft > 0 && sysRestLeft <= 5;
                    return (
                      <svg
                        width="46"
                        height="46"
                        viewBox="0 0 46 46"
                        className={urgent && effectiveAnimIntensity === 'full' ? 'animate-pulse' : undefined}
                        aria-label={`Rest timer ${sysRestLeft} seconds`}
                      >
                        <circle cx="23" cy="23" r={r} fill="none" stroke="rgba(148,163,184,0.2)" strokeWidth="4" />
                        <circle
                          cx="23"
                          cy="23"
                          r={r}
                          fill="none"
                          stroke={urgent ? '#f59e0b' : resolvedHealthAccent}
                          strokeWidth="4"
                          strokeDasharray={c}
                          strokeDashoffset={offset}
                          strokeLinecap="round"
                          transform="rotate(-90 23 23)"
                        />
                        <text x="23" y="26" textAnchor="middle" fontSize="10" fill="currentColor" fontFamily="monospace">
                          {sysRestLeft}s
                        </text>
                      </svg>
                    );
                  })()}
                  <div>
                    <div className="font-bold text-[var(--ff-text-primary)]">Set Rest Timer</div>
                    <div className="text-[11px] text-[var(--ff-text-muted)]">
                      {sysRestRunning && sysRestLeft <= 5 ? 'Final 5 seconds — prepare next set' : `${sysRestDuration}s interval`}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {[45, 60, 90].map((sec) => (
                    <ThemeButton
                      key={sec}
                      variant={sysRestDuration === sec ? 'primary' : 'secondary'}
                      size="sm"
                      onClick={() => {
                        setSysRestRunning(false);
                        setSysRestDuration(sec);
                        setSysRestLeft(sec);
                      }}
                    >
                      {sec}s
                    </ThemeButton>
                  ))}
                  <ThemeButton
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      if (sysRestLeft === 0) setSysRestLeft(sysRestDuration);
                      setSysRestRunning((v) => !v);
                    }}
                  >
                    {sysRestRunning ? 'Pause' : 'Start'}
                  </ThemeButton>
                </div>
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
                    const prevBest = systemState.benchmarks
                      .filter((b) => b.exerciseKey === benchKey)
                      .reduce((max, b) => Math.max(max, b.value), 0);
                    const isNewRecord =
                      benchKey === 'run_5k_min'
                        ? prevBest === 0 || num < prevBest
                        : num > prevBest;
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
                    if (isNewRecord) {
                      dispatchSystemAnimation({
                        type: 'PERSONAL_RECORD',
                        dedupeKey: `pr_bm_${benchKey}_${num}`,
                        badge: 'NEW PERSONAL RECORD',
                        title: benchKey.replace(/_/g, ' ').toUpperCase(),
                        subtitle: prevBest > 0 ? `${prevBest} ${unit} → ${num} ${unit}` : `${num} ${unit}`,
                      });
                    }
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
            </SystemWindow>
          </div>

          {/* Custom Routines */}
          <SystemWindow className="p-5 space-y-3" label="Custom Routines">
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
          </SystemWindow>

          {/* Searchable Exercise Library */}
          <SystemWindow className="p-5 space-y-3" label="Exercise Database">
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
          </SystemWindow>
        </div>
      )}

      {/* 3. BOSS ARENA */}
      {activeTab === 'boss' && (
        <div className="space-y-4 health-section-reveal">
          <SystemRadarChart
            title="Boss Gate Readiness Radar"
            label="Combat Attributes · Boss Readiness"
            accentColor={resolvedHealthAccent}
            reducedMotion={effectiveAnimIntensity === 'off'}
            dataset={buildBossRadarDataset({
              strength: hunterBodyStats.strength,
              agility: hunterBodyStats.agility,
              vitality: hunterBodyStats.vitality,
              sense: hunterBodyStats.sense,
              ceilings: statCeilings,
              consistencyStreak: healthConsistencyStreak,
            })}
          />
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

              const bossColor = resolveRankAccentColor(boss.rank);
              return (
                <SystemWindow
                  key={boss.id}
                  className="p-5 space-y-3"
                  label={`Rank ${boss.rank} Gatekeeper · ${boss.cadence.toUpperCase()}`}
                  rightSlot={
                    <ThemeBadge tone={defeated ? 'success' : eligible ? 'info' : 'neutral'}>
                      {defeated ? 'Defeated' : eligible ? 'Ready' : 'Locked'}
                    </ThemeBadge>
                  }
                >
                  <div className="sys-boss-banner" style={{ '--bc': bossColor } as React.CSSProperties}>
                    <h4 className="text-base font-extrabold text-[var(--ff-text-primary)]">{boss.name}</h4>
                    <p className="text-xs italic text-[var(--ff-text-muted)] mt-0.5">{boss.description}</p>
                  </div>
                  <div className="space-y-1 text-xs">
                    <div className="flex justify-between py-1 border-b border-[var(--ff-border-color)]/60">
                      <span className="text-[var(--ff-text-muted)]">Workouts ({workoutsCount}/{boss.requiredWorkouts})</span>
                      <span className={`font-mono ${workoutsCount >= boss.requiredWorkouts ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {workoutsCount >= boss.requiredWorkouts ? '✓' : '✗'}
                      </span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-[var(--ff-border-color)]/60">
                      <span className="text-[var(--ff-text-muted)]">Quests ({questsCount}/{boss.requiredQuests})</span>
                      <span className={`font-mono ${questsCount >= boss.requiredQuests ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {questsCount >= boss.requiredQuests ? '✓' : '✗'}
                      </span>
                    </div>
                    <div className="flex justify-between py-1">
                      <span className="text-[var(--ff-text-muted)]">Streak ({streakCount}/{boss.requiredStreak}d)</span>
                      <span className={`font-mono ${streakCount >= boss.requiredStreak ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {streakCount >= boss.requiredStreak ? '✓' : '✗'}
                      </span>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] font-mono text-[var(--ff-text-muted)]">
                      <span>Gate Readiness</span>
                      <span>{defeated ? '100%' : `${hpPct}%`}</span>
                    </div>
                    <div className="h-2 rounded-full bg-[var(--ff-surface-muted)] overflow-hidden">
                      <div
                        className={`health-boss-hp-bar h-full rounded-full ${defeated ? 'bg-emerald-500' : 'bg-[var(--ff-accent)]'}`}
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
                </SystemWindow>
              );
            })}
          </div>

          {systemState.bossHistory.length > 0 && (
            <SystemWindow className="p-4 space-y-2" label="Boss Challenge History">
              <div className="space-y-1.5 text-xs">
                {systemState.bossHistory.map((h) => (
                  <div key={`${h.bossId}_${h.completedAt}`} className="flex justify-between px-3 py-1.5 rounded-lg bg-[var(--ff-surface-muted)]/40">
                    <span className="font-semibold">{h.bossName}</span>
                    <span className="text-[var(--ff-text-muted)]">{h.completedAt.slice(0, 10)} · +{h.rewardCoins} Tokens</span>
                  </div>
                ))}
              </div>
            </SystemWindow>
          )}
        </div>
      )}

      {/* 4. SYSTEM STORE */}
      {activeTab === 'store' && (
        <div className="space-y-4 health-section-reveal">
          <SystemWindow
            className="p-4"
            label="System Store · Gear & Passives"
            rightSlot={<ThemeBadge tone="info">Available Balance: {availableCoins} Tokens</ThemeBadge>}
          >
            <div>
              <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">System Store</h4>
              <p className="text-[11px] text-[var(--ff-text-muted)]">
                Uses your earned FocusFlow Fitness Tokens. Duplicate purchases are blocked.
              </p>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
              <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)]">
                <div className="text-[10px] font-mono text-[var(--ff-text-muted)]">Collection</div>
                <div className="font-mono font-bold text-[var(--ff-text-primary)]">
                  {systemState.ownedItemIds.length} / {HEALTH_SYSTEM_STORE_ITEMS.length}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)]">
                <div className="text-[10px] font-mono text-[var(--ff-text-muted)]">Equipped Gear</div>
                <div className="font-mono font-bold text-emerald-300">
                  {systemState.equippedItemIds.length} Active
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)]">
                <div className="text-[10px] font-mono text-[var(--ff-text-muted)]">Total Spent</div>
                <div className="font-mono font-bold text-amber-300">
                  {systemState.purchaseHistory.reduce((s, p) => s + p.costCoins, 0)} Tokens
                </div>
              </div>
            </div>
          </SystemWindow>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {HEALTH_SYSTEM_STORE_ITEMS.map((item) => {
              const owned = systemState.ownedItemIds.includes(item.id);
              const equipped = systemState.equippedItemIds.includes(item.id);
              return (
                <SystemWindow key={item.id} className="p-4 space-y-2.5 text-xs">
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
                </SystemWindow>
              );
            })}
          </div>

          {systemState.purchaseHistory.length > 0 && (
            <SystemWindow className="p-4 space-y-2 text-xs" label="Purchase History">
              {systemState.purchaseHistory.map((p) => (
                <div key={p.id} className="flex justify-between px-3 py-1.5 rounded-lg bg-[var(--ff-surface-muted)]/40">
                  <span>{p.itemName}</span>
                  <span className="font-mono text-[var(--ff-text-muted)]">-{p.costCoins} Tokens · {p.purchasedAt.slice(0, 10)}</span>
                </div>
              ))}
            </SystemWindow>
          )}
        </div>
      )}

      {/* 5. FOCUS SYSTEM INTEGRATION (Canonical FocusFlow Timer) */}
      {activeTab === 'focus' && (
        <div className="space-y-4 health-section-reveal">
        <SystemWindow
          className="p-5 space-y-4"
          label="Focus Chamber · Synchronized Timer"
          rightSlot={
            <ThemeBadge tone={isRunning ? 'success' : 'neutral'}>
              {isRunning ? 'Running' : 'Paused / Ready'}
            </ThemeBadge>
          }
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
                Focus Session — Synchronized with Global FocusFlow Timer
              </h4>
              <p className="text-[11px] text-[var(--ff-text-muted)]">
                Mode: <strong className="uppercase">{timerMode}</strong> · Today: {todayFocusMinutes}m · All-Time: {totalFocusMinutes}m
              </p>
            </div>
          </div>

          <div className="flex flex-col items-center justify-center py-4">
            {(() => {
              const safeTotal = Math.max(1, totalDuration);
              const progress = Math.max(0, Math.min(1, timeLeft / safeTotal));
              const radius = 84;
              const circumference = 2 * Math.PI * radius;
              const dashOffset = circumference * (1 - progress);
              const isBreak = timerMode !== 'work';
              const ringColor = isBreak ? '#22d3ee' : resolvedHealthAccent;
              return (
                <div className="relative flex items-center justify-center">
                  <svg
                    width="204"
                    height="204"
                    viewBox="0 0 204 204"
                    className="-rotate-90 drop-shadow-[0_0_18px_rgba(34,211,238,0.18)]"
                    aria-label={`Focus timer ${formatTimer(timeLeft)} remaining`}
                  >
                    <circle
                      cx="102"
                      cy="102"
                      r={radius}
                      fill="none"
                      stroke="rgba(148,163,184,0.14)"
                      strokeWidth="10"
                    />
                    <circle
                      cx="102"
                      cy="102"
                      r={radius}
                      fill="none"
                      stroke={ringColor}
                      strokeWidth="10"
                      strokeLinecap="round"
                      strokeDasharray={circumference}
                      strokeDashoffset={dashOffset}
                      style={{
                        transition:
                          effectiveAnimIntensity === 'off'
                            ? undefined
                            : 'stroke-dashoffset 400ms cubic-bezier(0.22, 1, 0.36, 1)',
                      }}
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-[var(--ff-text-muted)]">
                      {timerMode === 'work' ? 'Deep Focus' : 'Recovery Break'}
                    </span>
                    <div className="text-4xl font-mono font-extrabold tracking-tight text-[var(--ff-text-primary)] mt-1">
                      {formatTimer(timeLeft)}
                    </div>
                    <div className="text-[11px] font-mono text-[var(--ff-text-muted)] mt-1">
                      {Math.round(progress * 100)}% left · {Math.round(safeTotal / 60)}m
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>

          <div className="flex flex-wrap justify-center gap-2">
            {[25, 45, 60].map((min) => (
              <ThemeButton
                key={min}
                variant={Math.round(totalDuration / 60) === min && timerMode === 'work' ? 'primary' : 'secondary'}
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

          {/* Today's Focus Sessions list */}
          <div className="pt-3 border-t border-[var(--ff-border-color)] space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[var(--ff-text-primary)]">
                Today&apos;s Focus Sessions
              </span>
              <span className="font-mono text-[11px] text-[var(--ff-text-muted)]">
                {focusSessions.filter((s) => s.completed && s.mode === 'work' && s.startedAt.slice(0, 10) === todayStr).length} completed · {todayFocusMinutes}m
              </span>
            </div>
            {(() => {
              const todaySessions = focusSessions
                .filter((s) => s.startedAt.slice(0, 10) === todayStr)
                .slice(0, 5);
              if (todaySessions.length === 0) {
                return (
                  <p className="text-[11px] text-[var(--ff-text-muted)]">
                    No focus sessions logged today yet. Start the synchronized timer above to record your first session.
                  </p>
                );
              }
              return (
                <div className="space-y-1.5 text-xs">
                  {todaySessions.map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)]"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <ThemeBadge tone={s.completed ? 'success' : 'neutral'}>
                          {s.mode === 'work' ? 'Work' : 'Break'}
                        </ThemeBadge>
                        <span className="font-mono text-[11px] text-[var(--ff-text-primary)] truncate">
                          {Math.round((s.durationSeconds || 0) / 60)} min
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-[var(--ff-text-muted)]">
                        {s.completed ? 'Completed' : 'Partial'} · {s.startedAt.slice(11, 16)}
                      </span>
                    </div>
                  ))}
                </div>
              );
            })()}
          </div>
        </SystemWindow>

          <SystemRadarChart
            title="Focus Telemetry Radar"
            label="Focus Chamber · Consistency & Deep Work"
            accentColor={resolvedHealthAccent}
            timeframe={radarTimeframe}
            onTimeframeChange={setRadarTimeframe}
            reducedMotion={effectiveAnimIntensity === 'off'}
            dataset={buildFocusRadarDataset({
              todayStr,
              timeframe: radarTimeframe,
              sessions: focusSessions,
              consistencyStreak: healthConsistencyStreak,
            })}
          />
        </div>
      )}

      {/* 6. SOCIAL, RANKINGS & GUILDS */}
      {activeTab === 'social' && (
        <div className="space-y-4 health-section-reveal">
          <SystemWindow
            className="p-5 space-y-3"
            label="Community & Rankings · Privacy Control"
            rightSlot={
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
            }
          >
            <div>
              <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
                Health Rankings &amp; Guild Privacy Control
              </h4>
              <p className="text-[11px] text-[var(--ff-text-muted)]">
                Body weight, height, physical limitations, and private notes are never shared.
              </p>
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
          </SystemWindow>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <SystemWindow className="p-5 space-y-3 text-xs" label="Guilds & Squads">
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
            </SystemWindow>

            <SystemWindow className="p-5 space-y-2.5 text-xs" label="Friend Rankings">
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
            </SystemWindow>
          </div>
        </div>
      )}

      {/* 7. ANALYTICS & ACHIEVEMENTS */}
      {activeTab === 'analytics' && (
        <div className="space-y-4 health-section-reveal">
          <Suspense
            fallback={
              <ThemeCard className="p-5 text-xs text-[var(--ff-text-muted)]">
                Loading Hunter Intelligence Report...
              </ThemeCard>
            }
          >
            <SystemIntelligencePanel
              todayStr={todayStr}
              fitnessStore={fitnessStore}
              homeSessions={homeWorkoutStore.sessions}
              systemState={systemState}
              consistencyStreak={healthConsistencyStreak}
              totalQuestsCompletedEver={totalQuestsCompletedEver}
              prCount={trainingAnalysis.prCount}
            />
          </Suspense>
          <CameraAnalyticsPanel
            workouts={fitnessStore.workouts}
            todayStr={todayStr}
            latestSession={lastCameraAnalytics}
          />
          <SystemWindow
            className="p-5 space-y-3"
            label="System Analytics · Real Records"
            rightSlot={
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
            }
          >
            <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
              Health Statistics &amp; Real Records
            </h4>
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
            <div className="space-y-2 text-xs">
              <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--ff-text-muted)]">
                7-Day Consistency Strip
              </div>
              <div className="sys-streak-row">
                {lastNDaysLogs.slice(0, 7).map((log) => {
                  const hasActivity = Boolean(log.waterMl || log.steps || log.sleepHours);
                  return (
                    <div
                      key={`streak_${log.date}`}
                      className={`sys-streak-day ${hasActivity ? 'hit' : ''}`}
                      title={log.date}
                    >
                      {log.date.slice(5)}
                    </div>
                  );
                })}
              </div>
              <div className="font-semibold text-[var(--ff-text-secondary)] pt-1">
                Recent Daily Logs (Hydration / Steps / Sleep)
              </div>
              {lastNDaysLogs.map((log) => (
                <div key={log.date} className="flex flex-wrap justify-between px-3 py-1.5 rounded-lg bg-[var(--ff-surface-muted)]/30 font-mono text-[11px]">
                  <span>{log.date}</span>
                  <span>
                    {log.waterMl ? `${log.waterMl}ml` : 'Water: Not logged'} ·{' '}
                    {log.steps ? `${log.steps} steps` : 'Steps: Not logged'} ·{' '}
                    {log.sleepHours ? `${log.sleepHours}h sleep` : 'Sleep: Not logged'}
                  </span>
                </div>
              ))}
            </div>
          </SystemWindow>

          {/* STATS Overall Performance Radar */}
          <SystemRadarChart
            title="Overall Performance & Historical Comparison"
            label="System Analytics · Performance Radar"
            accentColor={resolvedHealthAccent}
            timeframe={radarTimeframe}
            onTimeframeChange={setRadarTimeframe}
            reducedMotion={effectiveAnimIntensity === 'off'}
            dataset={buildTrainRadarDataset({
              todayStr,
              timeframe: radarTimeframe,
              workouts: fitnessStore.workouts.map((w) => ({
                id: w.id,
                date: w.date,
                durationMin: w.durationMinutes,
                category: w.category,
              })),
              homeSessions: homeWorkoutStore.sessions.map((s) => ({
                id: s.id,
                dateKey: s.dateKey,
                durationMin: s.durationMin,
                muscles: s.muscles,
              })),
              plannedPerWeek: trainingAnalysis.plannedWorkoutsPerWeek,
              recoveryLogs: recoveryStore.restDays.map((r) => ({
                dateKey: r.dateKey,
                rating: r.note,
              })),
              strengthScorePct: computeBenchmarkStrengthScorePct(
                systemState.benchmarks,
                systemState.profile.weightKg
              ),
              benchmarkCount: systemState.benchmarks.length,
            })}
          />

          {/* Body Weight Log & 23 Achievements */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <SystemWindow className="p-5 space-y-3 text-xs" label="Body Weight Log">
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
            </SystemWindow>

            <SystemWindow
              className="p-5 space-y-3 text-xs"
              label="Achievements"
              rightSlot={<ThemeBadge tone="success">{unlockedAchievementIds.length} / {HEALTH_SYSTEM_ACHIEVEMENTS.length} unlocked</ThemeBadge>}
            >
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
            </SystemWindow>
          </div>
        </div>
      )}

      {/* 8. PROFILE, SETTINGS & BACKUP */}
      {activeTab === 'profile' && (
        <div className="space-y-4 health-section-reveal">
          <SystemRadarChart
            title="Personal Attribute Growth"
            label="Hunter Profile · Attribute Radar"
            accentColor={resolvedHealthAccent}
            reducedMotion={effectiveAnimIntensity === 'off'}
            dataset={buildBossRadarDataset({
              strength: hunterBodyStats.strength,
              agility: hunterBodyStats.agility,
              vitality: hunterBodyStats.vitality,
              sense: hunterBodyStats.sense,
              ceilings: statCeilings,
              consistencyStreak: healthConsistencyStreak,
            })}
          />
          <HunterProfileSettingsPanel
            profile={systemState.profile}
            hunterLevel={canonicalLevel}
            hunterRank={canonicalRank}
            totalQuestsCompleted={totalQuestsCompletedEver}
            defeatedBossCount={systemState.defeatedBossIds.length}
            onUpdateProfile={(updates) => {
              persistSystem((prev) => ({
                ...prev,
                profile: { ...prev.profile, ...updates },
              }));
              if (typeof updates.weightKg === 'number') {
                persistFitnessStore((prev) => ({
                  ...prev,
                  profile: { ...prev.profile, weightKg: updates.weightKg ?? prev.profile.weightKg },
                }));
              }
            }}
            onConfirmLimitationChange={async (nextLimitations) => {
              const summary = nextLimitations.includes('none')
                ? 'No known limitations'
                : nextLimitations.map((l) => l.replace(/_/g, ' ')).join(', ');
              return confirmAction({
                title: 'Update Training Limitations?',
                message: `Future workout suggestions will filter exercises for: ${summary}. Your historical workout records will not be changed.`,
              });
            }}
            onJumpToSection={(sectionId) => {
              const targetId =
                sectionId === 'sound' || sectionId === 'animation'
                  ? 'health-settings-sound-anim'
                  : sectionId === 'backup'
                  ? 'health-settings-backup'
                  : 'health-settings-cloud';
              document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
            onUiClick={() => {
              void soundEngineRef.current?.unlock();
              soundEngineRef.current?.play('click');
            }}
            showToast={showToast}
          />

          <SystemWindow
            id="health-settings-cloud"
            className="p-5 space-y-4 text-xs"
            label="System Controls · Cloud Sync, Audio & Backup"
            rightSlot={
              <ThemeButton variant="secondary" size="sm" onClick={() => setEditingOnboarding(true)}>
                Full Setup Wizard
              </ThemeButton>
            }
          >
            <div>
              <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
                Cloud Sync, Audio, Theme &amp; Data Management
              </h4>
              <p className="text-[11px] text-[var(--ff-text-muted)]">
                Account-scoped storage ({uid ? 'Authenticated user' : 'Guest mode'}) · No audio/video binaries stored in Firestore
              </p>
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
                variant={systemState.profile.cameraWorkoutEnabled !== false ? 'primary' : 'secondary'}
                size="sm"
                onClick={() =>
                  persistSystem((prev) => ({
                    ...prev,
                    profile: {
                      ...prev.profile,
                      cameraWorkoutEnabled: !(prev.profile.cameraWorkoutEnabled !== false),
                    },
                  }))
                }
              >
                Camera Tracking: {systemState.profile.cameraWorkoutEnabled !== false ? 'ON' : 'OFF'}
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

            <div id="health-settings-sound-anim">
              <SystemPreferencesPanel
              soundSettings={effectiveSoundSettings}
              animationPrefs={effectiveAnimPrefs}
              osReducedMotion={prefersReducedMotion}
              onChangeSound={(updates) => {
                void soundEngineRef.current?.unlock();
                const next = { ...effectiveSoundSettings, ...updates };
                soundEngineRef.current?.updateSettings(next);
                persistSystem((prev) => ({
                  ...prev,
                  profile: {
                    ...prev.profile,
                    soundEffects: next.enabled,
                    timerTicking: next.timerTicking,
                    soundSettings: next,
                  },
                }));
              }}
              onTestSound={() => {
                void soundEngineRef.current?.unlock();
                soundEngineRef.current?.preview();
              }}
              onResetSound={async () => {
                const ok = await confirmAction({
                  title: 'Reset Sound Settings?',
                  message: 'Restore default System sound effects, volume (65%), and countdown beeps.',
                  confirmLabel: 'Reset Sound',
                });
                if (!ok) return;
                soundEngineRef.current?.updateSettings(DEFAULT_SYSTEM_SOUND_SETTINGS);
                persistSystem((prev) => ({
                  ...prev,
                  profile: {
                    ...prev.profile,
                    soundEffects: DEFAULT_SYSTEM_SOUND_SETTINGS.enabled,
                    timerTicking: DEFAULT_SYSTEM_SOUND_SETTINGS.timerTicking,
                    soundSettings: { ...DEFAULT_SYSTEM_SOUND_SETTINGS },
                  },
                }));
                showToast('Sound settings reset to defaults', 'info');
              }}
              onChangeAnimation={(updates) => {
                const next = { ...effectiveAnimPrefs, ...updates };
                persistSystem((prev) => ({
                  ...prev,
                  profile: {
                    ...prev.profile,
                    animationIntensity: next.mode,
                    animationPreferences: next,
                  },
                }));
              }}
              onPreviewAnimation={() =>
                dispatchSystemAnimation({
                  type: 'SYSTEM_NOTIFICATION',
                  dedupeKey: `anim_preview_${Date.now()}`,
                  bypassDedupe: true,
                  badge: 'SYSTEM PREVIEW',
                  title: 'HOLOGRAPHIC SYSTEM ACTIVE',
                  subtitle: `Mode: ${effectiveAnimIntensity.toUpperCase()}`,
                })
              }
              onResetAnimation={() => {
                persistSystem((prev) => ({
                  ...prev,
                  profile: {
                    ...prev.profile,
                    animationIntensity: DEFAULT_HEALTH_ANIMATION_PREFERENCES.mode,
                    animationPreferences: { ...DEFAULT_HEALTH_ANIMATION_PREFERENCES },
                  },
                }));
                showToast('Animation settings reset to defaults', 'info');
              }}
            />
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

            <div
              id="health-settings-backup"
              className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--ff-border-color)]"
            >
              <div className="flex flex-wrap items-center gap-2">
                <ThemeButton
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    const exportedAt = new Date().toISOString();
                    const payload = { ...systemState, lastBackupExportAt: exportedAt };
                    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `focusflow-health-system-${todayStr}.json`;
                    a.click();
                    URL.revokeObjectURL(url);
                    persistSystem((prev) => ({
                      ...prev,
                      lastBackupExportAt: exportedAt,
                    }));
                    showToast('Health System backup exported', 'success');
                  }}
                >
                  Export Health Backup
                </ThemeButton>
                <ThemeButton variant="secondary" size="sm" onClick={() => importInputRef.current?.click()}>
                  Restore Backup
                </ThemeButton>
                {systemState.lastBackupExportAt && (
                  <span className="text-[11px] text-[var(--ff-text-muted)]">
                    Last export: {new Date(systemState.lastBackupExportAt).toLocaleString()}
                  </span>
                )}
                <ThemeButton
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    setAnimQueue((prev) =>
                      enqueueSystemAnimation(
                        clearSystemAnimationQueue(prev),
                        {
                          type: 'AWAKENING',
                          dedupeKey: `awakening_replay_${Date.now()}`,
                          bypassDedupe: true,
                          badge: 'SYSTEM NOTIFICATION',
                          title: 'AWAKEN',
                        },
                        effectiveAnimIntensity
                      )
                    )
                  }
                >
                  Replay Awakening
                </ThemeButton>
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="text-[11px] text-[var(--ff-text-muted)] mr-1">Animations:</span>
                  {(['full', 'reduced', 'off'] as SystemAnimationIntensity[]).map((mode) => (
                    <ThemeButton
                      key={mode}
                      variant={effectiveAnimPrefs.mode === mode ? 'primary' : 'secondary'}
                      size="sm"
                      onClick={() =>
                        persistSystem((prev) => ({
                          ...prev,
                          profile: {
                            ...prev.profile,
                            animationIntensity: mode,
                            animationPreferences: { ...effectiveAnimPrefs, mode },
                          },
                        }))
                      }
                    >
                      {mode === 'full' ? 'Full' : mode === 'reduced' ? 'Reduced' : 'Off'}
                    </ThemeButton>
                  ))}
                  <ThemeButton
                    variant={systemState.profile.animationSoundEnabled ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() =>
                      persistSystem((prev) => ({
                        ...prev,
                        profile: {
                          ...prev.profile,
                          animationSoundEnabled: !prev.profile.animationSoundEnabled,
                        },
                      }))
                    }
                  >
                    Anim Sound: {systemState.profile.animationSoundEnabled ? 'ON' : 'OFF'}
                  </ThemeButton>
                </div>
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
                      const confirmed = await confirmAction({
                        title: 'Restore Health System Backup?',
                        message:
                          'This replaces your Health System profile, custom routines, benchmarks, and boss history for the current account only. Other FocusFlow modules are not affected.',
                      });
                      if (confirmed) {
                        setSystemState(res.state);
                        saveHealthSystemState(uid, res.state);
                        showToast('Health System backup validated & restored', 'success');
                      }
                    }
                    e.target.value = '';
                  }}
                />
              </div>
              <ThemeButton variant="danger" size="sm" onClick={handleResetHealthSystem}>
                Reset Health System
              </ThemeButton>
            </div>
          </SystemWindow>
        </div>
      )}

      <CameraWorkoutModal
        open={cameraModalOpen && activeTab === 'training'}
        accentColor={resolvedHealthAccent}
        reducedMotion={effectiveAnimIntensity !== 'full'}
        onClose={() => {
          setCameraModalOpen(false);
          setSelectedCustomExerciseId(null);
        }}
        onCompleteWorkout={handleCompleteCameraWorkout}
        customProfiles={customProfiles}
        initialCustomExerciseId={selectedCustomExerciseId}
        onSaveCustomProfile={(profile) => {
          void upsertCustomExerciseProfileAsync(uid, profile).then(setCustomProfiles);
          showToast(`Saved "${profile.name}" (${profile.status}) locally.`, 'success');
        }}
        onSaveCustomExerciseCandidate={(candidate) => {
          persistSystem((prev) => ({
            ...prev,
            customCameraExercises: [
              {
                id: `cam_custom_${Date.now()}`,
                name: candidate.name,
                createdAt: new Date().toISOString(),
                sampleCount: candidate.sampleCount,
                mode: candidate.mode,
                normalizedSequence: candidate.normalizedSequence,
              },
              ...(prev.customCameraExercises || []),
            ],
          }));
          showToast(`Saved custom camera sample "${candidate.name}" locally.`, 'success');
        }}
        savedCustomExercises={systemState.customCameraExercises || []}
        onDeleteCustomExerciseCandidate={(id) => {
          persistSystem((prev) => ({
            ...prev,
            customCameraExercises: (prev.customCameraExercises || []).filter((item) => item.id !== id),
          }));
          showToast('Deleted local custom camera sample.', 'info');
        }}
        savedCalibrations={systemState.cameraCalibrations || {}}
        onSaveCalibration={(profile) => {
          persistSystem((prev) => ({
            ...prev,
            cameraCalibrations: {
              ...(prev.cameraCalibrations || {}),
              [profile.exerciseId]: profile,
            },
          }));
        }}
        onResetCalibration={(exerciseId) => {
          persistSystem((prev) => {
            const next = { ...(prev.cameraCalibrations || {}) };
            delete next[exerciseId];
            return { ...prev, cameraCalibrations: next };
          });
          showToast('Camera exercise calibration reset.', 'info');
        }}
        onFallbackManual={() => {
          setCameraModalOpen(false);
          setActiveTab('training');
          showToast('Use Activity Logger or Custom Routines below for manual tracking.', 'info');
        }}
        onPlayRepSound={() => soundEngineRef.current?.play('click')}
        onPlaySetSound={() => soundEngineRef.current?.play('workout-completed')}
      />
    </div>
  );
};
