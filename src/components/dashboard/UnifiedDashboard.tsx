import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { useApp } from '../../context/AppContext.tsx';
import { api } from '../../lib/api.ts';
import {
  AuditLogEntry,
  Bill,
  DashboardData,
  DashboardLayoutConfig,
  DashboardLayoutPreset,
  DashboardWidgetId,
  DashboardWidgetSize,
  FocusSession,
  Habit,
  SavingsGoal,
  StudyExam,
  StudyGoal,
  StudyMistake,
  StudyPlanTask,
  StudyRevision,
  StudySubject,
  StudyTopic,
  Task,
  TimeBlock,
} from '../../types/index.ts';
import { formatCurrency, toPaise } from '../../lib/currency.ts';
import { useUidScopedState } from '../../lib/useUidScopedState.ts';
import {
  computePendingSplitSummary,
  loadSplitsFromCloud,
  type SplitEntry,
} from '../../lib/splitLedgerSync.ts';
import { DEFAULT_TIMEZONE, formatDateInTimezone, getTodayDateString } from '../../lib/dateTime.ts';
import {
  computeHabitStreak,
  computeProductivityScore,
  isHabitScheduledOnDate,
} from '../../lib/productivityIntelligence.ts';
import { computeGamificationFromRealData } from '../../features/gamification/firestoreGamification.ts';
import { getClaimedMissionTransactions } from '../../features/gamification/virusRpgEngine.ts';
import { getLevelTitle } from '../../features/gamification/reward-config.ts';
import {
  buildExamPrepSnapshot,
  buildRecentActivityFeed,
  buildTodaysPriorities,
  computeDashboardGridSpans,
  DASHBOARD_LAYOUT_PRESETS,
  DASHBOARD_WIDGET_LABELS,
  normalizeDashboardLayout,
  resolveDashboardLayoutForViewport,
} from '../../lib/dashboardIntelligence.ts';
import { useViewportTier } from '../../hooks/useViewportTier.ts';
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  Clock,
  CreditCard,
  ExternalLink,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Flame,
  GripVertical,
  Loader2,
  Play,
  Plus,
  RotateCcw,
  Scale,
  SlidersHorizontal,
  Sparkles,
  Target,
  Timer,
  TrendingDown,
  TrendingUp,
  Receipt,
  Brain,
  Coins,
  Compass,
  Mail,
  Keyboard,
  Feather,
  Pencil,
  Users,
} from 'lucide-react';
import { haptics } from '../../lib/haptics.ts';
import {
  clearGuestSampleData,
  isGuestSampleDataLoaded,
  loadGuestSampleData,
} from '../../lib/guestSampleData.ts';
import { NextBestActionBar } from './NextBestActionBar.tsx';
import { WORKSPACE_MODE_PRESETS, type WorkspaceModeId } from '../../lib/nextActionEngine.ts';
import { FocusReceiptModal } from './FocusReceiptModal.tsx';
import { MorningBriefingCard } from './MorningBriefingCard.tsx';
import { NightShutdownAndJournalCard } from './NightShutdownAndJournalCard.tsx';
import { NinetyDayGoalRoadmapCard } from './NinetyDayGoalRoadmapCard.tsx';
import { ShortcutCheatSheetModal } from '../common/ShortcutCheatSheetModal.tsx';
import { IllustratedEmptyState, MicroSparkline } from '../common/MicroSparkline.tsx';
import { DecisionJournal } from '../productivity/DecisionJournal.tsx';
import { DoomscrollTaxJar } from '../productivity/DoomscrollTaxJar.tsx';
import { LifeInWeeksGrid } from '../productivity/LifeInWeeksGrid.tsx';
import { TimeCapsuleView } from '../productivity/TimeCapsuleView.tsx';
import { FocusReceiptData } from '../../types/features15.ts';
import { GamificationCard } from './GamificationCard.tsx';
import { TodaysPrioritiesCard } from './TodaysPrioritiesCard.tsx';
import { ExamPrepCard } from './ExamPrepCard.tsx';
import { RecentActivityCard } from './RecentActivityCard.tsx';
import { ProductivityScoreCard } from '../focus/ProductivityScoreCard.tsx';
import { AnalogClockDial } from '../focus/AnalogClockDial.tsx';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput, ThemeModal } from '../ui/ThemePrimitives.tsx';
import {
  AnimatedNumber,
  AnimatedProgressBar,
  MotionStaggerGrid,
  MotionStaggerItem,
  RollingTimerDigits,
  SkeletonCrossfade,
  SkeletonDashboard,
  useMotionPreferences,
} from '../ui/MotionPrimitives.tsx';
import { clientDataCache } from '../../lib/dataCache.ts';

interface UnifiedDashboardProps {
  onOpenQuickAction: () => void;
}

export const UnifiedDashboard: React.FC<UnifiedDashboardProps> = ({ onOpenQuickAction }) => {
  const {
    user,
    firebaseUser,
    settings,
    updateSettings,
    currency,
    refreshKey,
    triggerRefresh,
    setCurrentTab,
    startTimer,
    switchTimerMode,
    isRunning,
    timeLeft,
    totalDuration,
    stopwatchElapsed,
    timerEngine,
    googleSpreadsheetId,
    createOrConnectSpreadsheet,
    syncStatus,
    showToast,
  } = useApp();

  const { profile } = useMotionPreferences();
  const cachedDash = clientDataCache.getDashboardData();
  const [data, setData] = useState<DashboardData | null>(cachedDash);

  const isPaused =
    !isRunning &&
    (timerEngine === 'stopwatch'
      ? stopwatchElapsed > 0
      : timeLeft < totalDuration && timeLeft > 0);

  const todayStr = useMemo(
    () => getTodayDateString(settings?.timezone || DEFAULT_TIMEZONE),
    [settings?.timezone]
  );

  const [sessions, setSessions] = useState<FocusSession[]>(
    () => clientDataCache.getFocusSessions() || []
  );
  const [tasks, setTasks] = useState<Task[]>(() => clientDataCache.getTasks() || []);
  const [habits, setHabits] = useState<Habit[]>(() => clientDataCache.getHabits() || []);
  const [bills, setBills] = useState<Bill[]>(() => clientDataCache.getBills() || []);
  const [savingsGoals, setSavingsGoals] = useState<SavingsGoal[]>(
    () => clientDataCache.getSavingsGoals() || []
  );
  const [timeBlocks, setTimeBlocks] = useState<TimeBlock[]>(
    () => clientDataCache.getTimeBlocks(todayStr) || []
  );
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>(
    () => clientDataCache.getAuditLogs() || []
  );
  const [studyTopics, setStudyTopics] = useState<StudyTopic[]>(
    () => clientDataCache.getStudyTopics() || []
  );
  const [studyTopicsForXp, setStudyTopicsForXp] = useState<StudyTopic[]>(
    () => clientDataCache.get<StudyTopic[]>('study_topics_xp') || clientDataCache.getStudyTopics() || []
  );
  const [studyGoals, setStudyGoals] = useState<StudyGoal[]>(
    () => clientDataCache.get<StudyGoal[]>('study_goals') || []
  );
  const [studyRevisions, setStudyRevisions] = useState<StudyRevision[]>(
    () => clientDataCache.getStudyRevisions() || []
  );
  const [studyMistakes, setStudyMistakes] = useState<StudyMistake[]>(
    () => clientDataCache.getStudyMistakes() || []
  );
  const [studySubjects, setStudySubjects] = useState<StudySubject[]>(
    () => clientDataCache.getStudySubjects() || []
  );
  const [studyPlanTasks, setStudyPlanTasks] = useState<StudyPlanTask[]>(
    () => clientDataCache.getStudyPlanTasks() || []
  );
  const [studyExams, setStudyExams] = useState<StudyExam[]>(
    () => clientDataCache.getStudyExams() || []
  );

  const [loading, setLoading] = useState(!cachedDash);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isStale, setIsStale] = useState<boolean>(false);
  const [completingTaskId, setCompletingTaskId] = useState<string | null>(null);
  const [togglingBlockId, setTogglingBlockId] = useState<string | null>(null);
  const [initializingSheets, setInitializingSheets] = useState(false);

  const [nowClock, setNowClock] = useState<Date>(() => new Date());
  const [timeframe, setTimeframe] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [customizeMode, setCustomizeMode] = useState(false);
  const [draggedWidget, setDraggedWidget] = useState<DashboardWidgetId | null>(null);
  const [activeProductivitySubTab, setActiveProductivitySubTab] = useState<
    'overview' | 'decisions' | 'doomscroll' | 'lifegrid' | 'timecapsule'
  >(() => {
    try {
      const requested = sessionStorage.getItem('focusflow_dashboard_initial_subtab');
      if (requested === 'decisions' || requested === 'doomscroll' || requested === 'lifegrid' || requested === 'timecapsule') {
        sessionStorage.removeItem('focusflow_dashboard_initial_subtab');
        return requested;
      }
    } catch {
      // ignore storage errors
    }
    return 'overview';
  });
  const [isReceiptModalOpen, setIsReceiptModalOpen] = useState(false);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [dailyLimitModalOpen, setDailyLimitModalOpen] = useState(false);
  const [dailyLimitDraft, setDailyLimitDraft] = useState('');
  const [dailyOverspendModeDraft, setDailyOverspendModeDraft] = useState<'next_day' | 'monthly_pool' | 'none'>('next_day');
  const [savingDailyLimit, setSavingDailyLimit] = useState(false);

  const uid = firebaseUser?.uid || user?.id || 'usr_guest';
  const activeUidRef = useRef(uid);
  activeUidRef.current = uid;
  const requestSeqRef = useRef(0);
  const [failedResources, setFailedResources] = useState<string[]>([]);
  const secondaryFetchedRef = useRef<{
    habits?: string;
    bills?: string;
    savingsGoals?: string;
    auditLogs?: string;
  }>({});
  const [splitEntries, setSplitEntries] = useUidScopedState<SplitEntry[]>(
    'ff_split_ledger_v1_',
    uid,
    () => []
  );
  useEffect(() => {
    if (!firebaseUser?.uid) return;
    let cancelled = false;
    void loadSplitsFromCloud(uid, true).then((merged) => {
      if (!cancelled) setSplitEntries(merged);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, firebaseUser?.uid]);

  const pendingSplitSummary = useMemo(
    () => computePendingSplitSummary(splitEntries, todayStr),
    [splitEntries, todayStr]
  );

  const handleOpenSplitLedger = useCallback(() => {
    try {
      sessionStorage.setItem('focusflow_finance_initial_subtab', 'debt_splits');
    } catch {
      // ignore storage errors
    }
    setCurrentTab('finance');
  }, [setCurrentTab]);

  const handleOpenDailyLimitModal = useCallback(() => {
    const currentPaise = settings?.dailySpendingLimitPaise || 0;
    setDailyLimitDraft(currentPaise > 0 ? String(Math.round(currentPaise / 100)) : '');
    const resolvedMode:
      | 'next_day'
      | 'monthly_pool'
      | 'none' =
      settings?.dailyLimitOverspendMode ??
      ((settings?.dailyLimitRolloverEnabled ?? true) ? 'next_day' : 'none');
    setDailyOverspendModeDraft(resolvedMode);
    setDailyLimitModalOpen(true);
  }, [
    settings?.dailySpendingLimitPaise,
    settings?.dailyLimitOverspendMode,
    settings?.dailyLimitRolloverEnabled,
  ]);

  const handleSaveDailyLimit = async (overrideRupees?: number) => {
    setSavingDailyLimit(true);
    try {
      const raw = overrideRupees !== undefined ? overrideRupees : Number(dailyLimitDraft || 0);
      const paise = Number.isFinite(raw) && raw > 0 ? toPaise(String(raw)) : 0;
      await updateSettings({
        dailySpendingLimitPaise: paise,
        dailyLimitOverspendMode: dailyOverspendModeDraft,
        dailyLimitRolloverEnabled: dailyOverspendModeDraft === 'next_day',
      });
      setDailyLimitModalOpen(false);
    } finally {
      setSavingDailyLimit(false);
    }
  };
  const [dashboardToolsOpen, setDashboardToolsOpen] = useState(false);
  const [calmMode, setCalmMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('ff_dashboard_calm_mode_v1') === '1';
    } catch {
      return false;
    }
  });
  const studyFetchedForRefreshRef = useRef<number>(-1);

  const toggleCalmMode = useCallback(() => {
    haptics.tap();
    setCalmMode((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('ff_dashboard_calm_mode_v1', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const onToggleCalm = () => toggleCalmMode();
    const onOpenReceipt = () => setIsReceiptModalOpen(true);
    window.addEventListener('ff:toggle-calm-mode', onToggleCalm);
    window.addEventListener('ff:open-receipt-modal', onOpenReceipt);
    return () => {
      window.removeEventListener('ff:toggle-calm-mode', onToggleCalm);
      window.removeEventListener('ff:open-receipt-modal', onOpenReceipt);
    };
  }, [toggleCalmMode]);

  const viewportTier = useViewportTier();
  const layoutConfig = useMemo<DashboardLayoutConfig>(
    () =>
      resolveDashboardLayoutForViewport({
        tier: viewportTier,
        layoutsByViewport: settings?.dashboardLayoutsByViewport ?? null,
        legacyLayout: settings?.dashboardLayout ?? null,
      }),
    [viewportTier, settings?.dashboardLayoutsByViewport, settings?.dashboardLayout]
  );

  const needsStudyData = useMemo(
    () =>
      !layoutConfig.hiddenWidgets.includes('study_pulse') ||
      !layoutConfig.hiddenWidgets.includes('todays_priorities') ||
      !layoutConfig.hiddenWidgets.includes('productivity_goals') ||
      !layoutConfig.hiddenWidgets.includes('gamification'),
    [layoutConfig.hiddenWidgets]
  );

  const visibleWidgets = useMemo<DashboardWidgetId[]>(() => {
    if (calmMode) {
      return ['clock_greeting', 'focus_kpis', 'todays_priorities'];
    }
    return layoutConfig.widgetOrder.filter((id) => !layoutConfig.hiddenWidgets.includes(id));
  }, [calmMode, layoutConfig.widgetOrder, layoutConfig.hiddenWidgets]);

  const needsHabits = useMemo(
    () =>
      !calmMode ||
      visibleWidgets.some((id) => ['productivity_goals', 'gamification'].includes(id)),
    [calmMode, visibleWidgets]
  );

  const needsBills = useMemo(
    () =>
      visibleWidgets.some((id) =>
        ['upcoming_bills', 'finance_kpis', 'recent_transactions', 'productivity_goals'].includes(id)
      ),
    [visibleWidgets]
  );

  const needsSavingsGoals = useMemo(
    () =>
      visibleWidgets.some((id) =>
        ['finance_kpis', 'upcoming_bills', 'productivity_goals'].includes(id)
      ),
    [visibleWidgets]
  );

  const needsAuditLogs = useMemo(
    () => visibleWidgets.includes('gamification'),
    [visibleWidgets]
  );

  const gridSpans = useMemo(
    () => computeDashboardGridSpans(visibleWidgets, layoutConfig.widgetSizes),
    [visibleWidgets, layoutConfig.widgetSizes]
  );

  const daysInMonth = useMemo(() => {
    return new Date(nowClock.getFullYear(), nowClock.getMonth() + 1, 0).getDate();
  }, [nowClock]);

  const currentDay = nowClock.getDate();
  const daysRemaining = Math.max(1, daysInMonth - currentDay + 1);
  const monthlyCapPaise = settings?.monthlyBudgetPaise || 0;
  const configuredDailyLimitPaise = settings?.dailySpendingLimitPaise || 0;
  const spentMonthPaise = data?.monthlyExpensesPaise || 0;
  const todaySpentPaise = data?.todayExpensesPaise || 0;
  const todayVariableSpentPaise = data?.todayVariableExpensesPaise ?? todaySpentPaise;
  // Compare today's daily variable spending against today's daily allowance:
  // prefer explicit Daily Spending Limit if set, otherwise today's start-of-day monthly allowance
  // (fixed/bill payments like House Rent reduce remaining monthly pool without triggering daily Over Limit)
  const startOfDayRemainingPaise = Math.max(
    0,
    monthlyCapPaise - Math.max(0, spentMonthPaise - todayVariableSpentPaise)
  );
  const dailyAllowanceTodayPaise =
    monthlyCapPaise > 0 ? Math.round(startOfDayRemainingPaise / daysRemaining) : 0;
  const dailyOverspendMode: 'next_day' | 'monthly_pool' | 'none' =
    settings?.dailyLimitOverspendMode ??
    ((settings?.dailyLimitRolloverEnabled ?? true) ? 'next_day' : 'none');
  const priorDaysThisMonth = Math.max(0, currentDay - 1);
  const priorVariableSpentPaise = Math.max(
    0,
    (data?.variableExpensesPaise || 0) - todayVariableSpentPaise
  );
  const monthlyPoolStartOfDayPaise =
    monthlyCapPaise > 0
      ? startOfDayRemainingPaise
      : Math.max(0, configuredDailyLimitPaise * daysInMonth - priorVariableSpentPaise);
  const monthlyPoolDailyPaise =
    monthlyCapPaise > 0 || configuredDailyLimitPaise > 0
      ? Math.round(monthlyPoolStartOfDayPaise / daysRemaining)
      : 0;
  const dailyRolloverPaise =
    dailyOverspendMode === 'next_day' && configuredDailyLimitPaise > 0 && priorDaysThisMonth > 0
      ? configuredDailyLimitPaise * priorDaysThisMonth - priorVariableSpentPaise
      : dailyOverspendMode === 'monthly_pool' && configuredDailyLimitPaise > 0 && priorDaysThisMonth > 0
        ? monthlyPoolDailyPaise - configuredDailyLimitPaise
        : 0;
  const rawEffectiveDailyLimitPaise =
    dailyOverspendMode === 'monthly_pool' && (monthlyCapPaise > 0 || configuredDailyLimitPaise > 0)
      ? monthlyPoolDailyPaise
      : configuredDailyLimitPaise > 0
        ? configuredDailyLimitPaise + (dailyOverspendMode === 'next_day' ? dailyRolloverPaise : 0)
        : dailyAllowanceTodayPaise;
  const effectiveDailyLimitPaise = Math.max(0, rawEffectiveDailyLimitPaise);
  const hasDailyBudget =
    configuredDailyLimitPaise > 0 || effectiveDailyLimitPaise > 0 || monthlyCapPaise > 0;
  const dailySafeRemainingPaise = Math.max(
    0,
    rawEffectiveDailyLimitPaise - todayVariableSpentPaise
  );
  const dailyOverspendPaise = Math.max(
    0,
    todayVariableSpentPaise - rawEffectiveDailyLimitPaise
  );
  const isOverDailyLimit =
    configuredDailyLimitPaise > 0
      ? todayVariableSpentPaise > rawEffectiveDailyLimitPaise
      : effectiveDailyLimitPaise > 0 && todayVariableSpentPaise > effectiveDailyLimitPaise;

  useEffect(() => {
    const id = setInterval(() => setNowClock(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const fetchStudyBundle = useCallback(async (expectedUid?: string, expectedSeq?: number) => {
    const reqUid = expectedUid ?? activeUidRef.current;
    const reqSeq = expectedSeq ?? requestSeqRef.current;
    const results = await Promise.allSettled([
      api.getStudyTopics(),
      api.getStudyTopicsForXp(),
      api.getStudyRevisions(),
      api.getStudyMistakes(),
      api.getStudySubjects(),
      api.getStudyPlanTasks(),
      api.getStudyExams(),
      api.getStudyGoals(),
    ]);
    if (activeUidRef.current !== reqUid || requestSeqRef.current !== reqSeq) return;
    if (results[0].status === 'fulfilled') {
      clientDataCache.setStudyTopics(results[0].value);
      setStudyTopics(results[0].value);
    }
    if (results[1].status === 'fulfilled' && results[1].value !== null) {
      setStudyTopicsForXp(results[1].value);
    }
    if (results[2].status === 'fulfilled') {
      clientDataCache.setStudyRevisions(results[2].value);
      setStudyRevisions(results[2].value);
    }
    if (results[3].status === 'fulfilled') {
      clientDataCache.setStudyMistakes(results[3].value);
      setStudyMistakes(results[3].value);
    }
    if (results[4].status === 'fulfilled') {
      clientDataCache.setStudySubjects(results[4].value);
      setStudySubjects(results[4].value);
    }
    if (results[5].status === 'fulfilled') {
      clientDataCache.setStudyPlanTasks(results[5].value);
      setStudyPlanTasks(results[5].value);
    }
    if (results[6].status === 'fulfilled') {
      clientDataCache.setStudyExams(results[6].value);
      setStudyExams(results[6].value);
    }
    if (results[7].status === 'fulfilled' && results[7].value !== null) {
      setStudyGoals(results[7].value);
    }
  }, []);

  const loadDashboardData = useCallback(() => {
    const reqUid = uid;
    const reqSeq = ++requestSeqRef.current;
    const fetchToken = `${reqUid}:${refreshKey}`;

    if (!clientDataCache.getDashboardData()) {
      setLoading(true);
    }
    setLoadError(null);
    setFailedResources([]);
    let cancelled = false;
    const isStaleRequest = () =>
      cancelled || activeUidRef.current !== reqUid || requestSeqRef.current !== reqSeq;

    const staleCheck = clientDataCache.getWithStale<DashboardData>('dashboard');
    if (staleCheck.data) {
      setIsStale(staleCheck.isStale);
    }

    // Priority 1 — Initial visible content with resource-level isolation
    Promise.allSettled([
      api.getDashboard(),
      api.getTasks(),
      api.getTimeBlocks(todayStr),
      api.getFocusSessions(),
    ])
      .then((results) => {
        if (isStaleRequest()) return;

        const [dashRes, tskRes, blocksRes, sessRes] = results;
        const failed: string[] = [];

        if (dashRes.status === 'fulfilled') {
          clientDataCache.setDashboardData(dashRes.value);
          setData(dashRes.value);
        } else {
          failed.push('Summary');
        }

        if (tskRes.status === 'fulfilled') {
          clientDataCache.setTasks(tskRes.value);
          setTasks(tskRes.value);
        } else {
          failed.push('Tasks');
        }

        if (blocksRes.status === 'fulfilled') {
          clientDataCache.setTimeBlocks(blocksRes.value, todayStr);
          setTimeBlocks(blocksRes.value);
        } else {
          failed.push('Time Blocks');
        }

        if (sessRes.status === 'fulfilled') {
          clientDataCache.setFocusSessions(sessRes.value);
          setSessions(sessRes.value);
        } else {
          failed.push('Focus Sessions');
        }

        if (failed.length === 0) {
          setIsStale(false);
        } else if (failed.length === 4 && !clientDataCache.getDashboardData()) {
          setLoadError('Failed to load dashboard metrics. Please check your network connection.');
        } else {
          setFailedResources(failed);
          setIsStale(true);
        }
      })
      .finally(() => {
        if (!isStaleRequest()) setLoading(false);
      });

    // Priority 2 — Secondary summaries (Habits, Bills, Savings Goals) — non-blocking & conditional
    if (needsHabits) {
      secondaryFetchedRef.current.habits = fetchToken;
      api.getHabits()
        .then((hab) => {
          if (isStaleRequest()) return;
          clientDataCache.setHabits(hab);
          setHabits(hab);
        })
        .catch(() => {
          if (!isStaleRequest()) {
            setFailedResources((prev) => (prev.includes('Habits') ? prev : [...prev, 'Habits']));
          }
        });
    }

    if (needsBills) {
      secondaryFetchedRef.current.bills = fetchToken;
      api.getBills()
        .then((b) => {
          if (isStaleRequest()) return;
          clientDataCache.setBills(b);
          setBills(b);
        })
        .catch(() => {
          if (!isStaleRequest()) {
            setFailedResources((prev) => (prev.includes('Bills') ? prev : [...prev, 'Bills']));
          }
        });
    }

    if (needsSavingsGoals) {
      secondaryFetchedRef.current.savingsGoals = fetchToken;
      api.getSavingsGoals()
        .then((sg) => {
          if (isStaleRequest()) return;
          clientDataCache.setSavingsGoals(sg);
          setSavingsGoals(sg);
        })
        .catch(() => {
          if (!isStaleRequest()) {
            setFailedResources((prev) => (prev.includes('Savings Goals') ? prev : [...prev, 'Savings Goals']));
          }
        });
    }

    // Priority 3 — Study progress & optional audit logs — non-blocking & conditional
    if (needsStudyData) {
      studyFetchedForRefreshRef.current = refreshKey;
      void fetchStudyBundle(reqUid, reqSeq).catch(() => undefined);
    }

    if (needsAuditLogs) {
      secondaryFetchedRef.current.auditLogs = fetchToken;
      api.getAuditLogs(15)
        .then((logs) => {
          if (isStaleRequest()) return;
          clientDataCache.setAuditLogs(logs);
          setAuditLogs(logs);
        })
        .catch(() => {
          if (!isStaleRequest()) {
            setFailedResources((prev) => (prev.includes('Recent Activity') ? prev : [...prev, 'Recent Activity']));
          }
        });
    }

    return () => {
      cancelled = true;
    };
  }, [uid, needsStudyData, needsHabits, needsBills, needsSavingsGoals, needsAuditLogs, refreshKey, todayStr, fetchStudyBundle]);

  useEffect(() => {
    return loadDashboardData();
  }, [uid, refreshKey, todayStr, loadDashboardData]);

  // Fetch conditional secondary resources on-demand if user un-hides a widget or exits calm mode
  useEffect(() => {
    const fetchToken = `${uid}:${refreshKey}`;
    const reqUid = uid;
    const reqSeq = requestSeqRef.current;

    if (needsHabits && secondaryFetchedRef.current.habits !== fetchToken) {
      secondaryFetchedRef.current.habits = fetchToken;
      void api.getHabits().then((hab) => {
        if (activeUidRef.current !== reqUid || requestSeqRef.current !== reqSeq) return;
        clientDataCache.setHabits(hab);
        setHabits(hab);
      }).catch(() => undefined);
    }
    if (needsBills && secondaryFetchedRef.current.bills !== fetchToken) {
      secondaryFetchedRef.current.bills = fetchToken;
      void api.getBills().then((b) => {
        if (activeUidRef.current !== reqUid || requestSeqRef.current !== reqSeq) return;
        clientDataCache.setBills(b);
        setBills(b);
      }).catch(() => undefined);
    }
    if (needsSavingsGoals && secondaryFetchedRef.current.savingsGoals !== fetchToken) {
      secondaryFetchedRef.current.savingsGoals = fetchToken;
      void api.getSavingsGoals().then((sg) => {
        if (activeUidRef.current !== reqUid || requestSeqRef.current !== reqSeq) return;
        clientDataCache.setSavingsGoals(sg);
        setSavingsGoals(sg);
      }).catch(() => undefined);
    }
    if (needsAuditLogs && secondaryFetchedRef.current.auditLogs !== fetchToken) {
      secondaryFetchedRef.current.auditLogs = fetchToken;
      void api.getAuditLogs(15).then((logs) => {
        if (activeUidRef.current !== reqUid || requestSeqRef.current !== reqSeq) return;
        clientDataCache.setAuditLogs(logs);
        setAuditLogs(logs);
      }).catch(() => undefined);
    }
  }, [uid, refreshKey, needsHabits, needsBills, needsSavingsGoals, needsAuditLogs]);

  // If the user switches presets or un-hides study_pulse after initial load skipped study, fetch it immediately.
  useEffect(() => {
    if (needsStudyData && studyFetchedForRefreshRef.current !== refreshKey) {
      studyFetchedForRefreshRef.current = refreshKey;
      void fetchStudyBundle(uid, requestSeqRef.current);
    }
  }, [needsStudyData, refreshKey, fetchStudyBundle]);

  // Exact existing productivity score formula (unchanged)
  const productivityScore = useMemo(() => {
    return computeProductivityScore({
      tasks,
      sessions,
      habits,
      settings,
      studySubjects,
      studyRevisions,
      studyPlanTasks,
      referenceDateStr: todayStr,
      timezone: settings?.timezone || DEFAULT_TIMEZONE,
    });
  }, [tasks, sessions, habits, settings, studySubjects, studyRevisions, studyPlanTasks, todayStr]);

  const focusReceiptData: FocusReceiptData = useMemo(() => {
    const tz = settings?.timezone || DEFAULT_TIMEZONE;
    const completedTasksToday = tasks.filter(
      (t) =>
        !t.deletedAt &&
        t.status === 'completed' &&
        Boolean(t.completedAt) &&
        formatDateInTimezone(t.completedAt!, tz) === todayStr
    );
    const completedHabitsToday = habits.filter(
      (h) => !h.deletedAt && !h.archived && (h.completedDates || []).includes(todayStr)
    );
    const focusMins = data?.todayFocusMinutes ?? 0;
    const streak = data?.focusStreakDays ?? 0;

    return {
      date: todayStr,
      userName: user?.name || 'Student',
      totalStudyMinutes:
        studyTopics.filter((t) => t.theory && t.practice).length * 30 + focusMins,
      completedTasksCount: completedTasksToday.length,
      completedTaskTitles: completedTasksToday.map((t) => t.title),
      pomodoroSessionsCount: data?.completedPomodoroSessions || 0,
      totalPomodoroMinutes: focusMins,
      completedHabitsCount: completedHabitsToday.length,
      currentStreak: streak,
      productivityScore: productivityScore.totalScore,
      currency: settings?.currency || '₹',
      hideFinancials: settings?.hideFinancialInReceipt ?? false,
      dailyExpensePaise: data?.todayExpensesPaise || 0,
      moneySavedPaise: data?.remainingBalancePaise || 0,
    };
  }, [tasks, studyTopics, data, habits, settings, user, todayStr, productivityScore.totalScore]);

  const prioritiesSnapshot = useMemo(
    () =>
      buildTodaysPriorities({
        tasks,
        timeBlocks,
        bills,
        exams: studyExams,
        revisions: studyRevisions,
        todayStr,
      }),
    [tasks, timeBlocks, bills, studyExams, studyRevisions, todayStr]
  );

  const examPrepSnapshot = useMemo(
    () =>
      buildExamPrepSnapshot({
        exams: studyExams,
        subjects: studySubjects,
        topics: studyTopics,
        revisions: studyRevisions,
        mistakes: studyMistakes,
        focusSessions: sessions,
        todayStr,
        timezone: settings?.timezone || DEFAULT_TIMEZONE,
      }),
    [studyExams, studySubjects, studyTopics, studyRevisions, studyMistakes, sessions, todayStr, settings?.timezone]
  );

  const recentActivity = useMemo(
    () =>
      buildRecentActivityFeed({
        auditLogs,
        focusSessions: sessions,
        tasks,
        limit: 5,
      }),
    [auditLogs, sessions, tasks]
  );

  const handleToggleHabitFromDashboard = async (habitId: string) => {
    const previousHabits = habits;
    setHabits((prev) =>
      prev.map((h) => {
        if (h.id !== habitId) return h;
        const set = new Set(h.completedDates || []);
        if (set.has(todayStr)) {
          set.delete(todayStr);
        } else {
          set.add(todayStr);
        }
        return { ...h, completedDates: Array.from(set).sort() };
      })
    );
    try {
      await api.toggleHabit(habitId, todayStr);
      triggerRefresh();
    } catch (err) {
      console.error('Failed to toggle habit from dashboard:', err);
      setHabits(previousHabits);
    }
  };

  const handleQuickCompleteTask = async (task: Task) => {
    if (completingTaskId) return;
    setCompletingTaskId(task.id);
    // Optimistic update
    setTasks((prev) =>
      prev.map((t) =>
        t.id === task.id
          ? { ...t, status: 'completed', updatedAt: new Date().toISOString() }
          : t
      )
    );
    try {
      await api.updateTask(task.id, { status: 'completed' });
      triggerRefresh();
    } catch (err) {
      console.error('Failed to complete task from dashboard:', err);
      // Rollback on failure
      setTasks((prev) => prev.map((t) => (t.id === task.id ? task : t)));
    } finally {
      setCompletingTaskId(null);
    }
  };

  const handleToggleTimeBlockFromDashboard = async (block: TimeBlock) => {
    if (togglingBlockId) return;
    setTogglingBlockId(block.id);
    const nextCompleted = !block.completed;
    setTimeBlocks((prev) =>
      prev.map((tb) => (tb.id === block.id ? { ...tb, completed: nextCompleted } : tb))
    );
    try {
      await api.updateTimeBlock(block.id, { completed: nextCompleted });
      triggerRefresh();
    } catch (err) {
      console.error('Failed to toggle time block from dashboard:', err);
      setTimeBlocks((prev) => prev.map((tb) => (tb.id === block.id ? block : tb)));
    } finally {
      setTogglingBlockId(null);
    }
  };

  const handleInitSheets = async () => {
    if (initializingSheets || syncStatus === 'syncing') return;
    setInitializingSheets(true);
    try {
      await createOrConnectSpreadsheet();
    } catch (err) {
      console.error('Failed to initialize master sheets from dashboard:', err);
    } finally {
      setInitializingSheets(false);
    }
  };

  const persistLayout = (next: DashboardLayoutConfig) => {
    void updateSettings({ dashboardLayout: next });
  };

  const toggleWidgetVisibility = (id: DashboardWidgetId) => {
    const hidden = layoutConfig.hiddenWidgets.includes(id)
      ? layoutConfig.hiddenWidgets.filter((w) => w !== id)
      : [...layoutConfig.hiddenWidgets, id];
    persistLayout({ ...layoutConfig, hiddenWidgets: hidden });
  };

  const setWidgetSize = (id: DashboardWidgetId, size: DashboardWidgetSize) => {
    persistLayout({
      ...layoutConfig,
      widgetSizes: { ...layoutConfig.widgetSizes, [id]: size },
    });
  };

  const moveWidget = (
    fromId: DashboardWidgetId,
    directionOrTarget: 'up' | 'down' | DashboardWidgetId
  ) => {
    const nextOrder = [...layoutConfig.widgetOrder];
    const fromIdx = nextOrder.indexOf(fromId);
    if (fromIdx === -1) return;

    let toIdx = fromIdx;
    if (directionOrTarget === 'up') toIdx = Math.max(0, fromIdx - 1);
    else if (directionOrTarget === 'down') toIdx = Math.min(nextOrder.length - 1, fromIdx + 1);
    else toIdx = nextOrder.indexOf(directionOrTarget);

    if (toIdx === -1 || toIdx === fromIdx) return;
    const [moved] = nextOrder.splice(fromIdx, 1);
    nextOrder.splice(toIdx, 0, moved);
    persistLayout({ ...layoutConfig, widgetOrder: nextOrder });
  };

  const handleStartQuickFocus = () => {
    if (isRunning) {
      setCurrentTab('focus');
      return;
    }
    if (isPaused) {
      startTimer();
      setCurrentTab('focus');
      return;
    }
    switchTimerMode('work');
    startTimer();
    setCurrentTab('focus');
  };

  const hour = nowClock.getHours();
  const greetingText =
    hour < 12 ? 'Good Morning' : hour < 17 ? 'Good Afternoon' : 'Good Evening';
  const timeOfDayGlow =
    hour < 12
      ? 'radial-gradient(520px circle at 0% 0%, rgba(251,191,36,0.14), transparent 65%)'
      : hour < 17
        ? 'radial-gradient(520px circle at 0% 0%, rgba(56,189,248,0.14), transparent 65%)'
        : 'radial-gradient(520px circle at 0% 0%, rgba(139,92,246,0.16), transparent 65%)';

  // 7-day deterministic micro-sparkline series (Focus minutes & Completed tasks)
  const { focus7Spark, task7Spark } = useMemo(() => {
    const tz = settings?.timezone || DEFAULT_TIMEZONE;
    const days: string[] = [];
    const cursor = new Date();
    cursor.setDate(cursor.getDate() - 6);
    for (let i = 0; i < 7; i++) {
      days.push(formatDateInTimezone(cursor.toISOString(), tz));
      cursor.setDate(cursor.getDate() + 1);
    }
    const focusMap = new Map<string, number>();
    for (const s of sessions) {
      if (s.completed === false || s.mode !== 'work') continue;
      const d = formatDateInTimezone(s.endedAt || s.startedAt, tz);
      focusMap.set(d, (focusMap.get(d) || 0) + (s.durationMinutes || 0));
    }
    const taskMap = new Map<string, number>();
    for (const t of tasks) {
      if (t.deletedAt || t.status !== 'completed' || !t.completedAt) continue;
      const d = formatDateInTimezone(t.completedAt, tz);
      taskMap.set(d, (taskMap.get(d) || 0) + 1);
    }
    return {
      focus7Spark: days.map((d) => focusMap.get(d) || 0),
      task7Spark: days.map((d) => taskMap.get(d) || 0),
    };
  }, [sessions, tasks, settings?.timezone]);
  const dailyGoalMin = Math.max(15, settings?.dailyFocusGoalMinutes || 100);
  const weeklyGoalMin = Math.max(30, settings?.weeklyFocusGoalMinutes || 500);
  const dailyGoalPct = Math.min(
    100,
    Math.round(((data?.todayFocusMinutes || 0) / dailyGoalMin) * 100)
  );
  const weeklyGoalPct = Math.min(
    100,
    Math.round(((data?.weeklyFocusMinutes || 0) / weeklyGoalMin) * 100)
  );

  const totalTasksCount = (data?.completedTasksCount || 0) + (data?.pendingTasksCount || 0);
  const taskCompletionPct =
    totalTasksCount > 0
      ? Math.min(100, Math.round(((data?.completedTasksCount || 0) / totalTasksCount) * 100))
      : 0;

  const periodNetCashflowPaise =
    timeframe === 'daily'
      ? (data?.todayIncomePaise || 0) - (data?.todayExpensesPaise || 0)
      : timeframe === 'weekly'
      ? Math.round(((data?.monthlyIncomePaise || 0) - (data?.monthlyExpensesPaise || 0)) / 4.33)
      : data?.remainingBalancePaise || 0;

  const periodFocusMinutes =
    timeframe === 'daily'
      ? data?.todayFocusMinutes || 0
      : timeframe === 'weekly'
      ? data?.weeklyFocusMinutes || 0
      : Math.round((data?.weeklyFocusMinutes || 0) * 4.33);

  const todaysScheduledHabits = useMemo(
    () => habits.filter((h) => !h.deletedAt && isHabitScheduledOnDate(h, todayStr)),
    [habits, todayStr]
  );

  const isInitialLoading = loading && !data;

  const rpgOverride = useMemo(() => {
    const computed = computeGamificationFromRealData({
      userId: uid,
      tasks,
      focusSessions: sessions,
      subjects: studySubjects,
      topics: studyTopicsForXp.length > 0 ? studyTopicsForXp : studyTopics,
      studyPlanTasks,
      studyRevisions,
      studyGoals,
      habits,
      bills,
      savingsGoals,
      extraTransactions: getClaimedMissionTransactions(uid),
      timezone: settings?.timezone,
    });
    return {
      level: computed.progress.level,
      rankTitle: getLevelTitle(computed.progress.level),
      totalXP: computed.progress.totalXP,
      currentLevelXP: computed.progress.currentLevelXP,
      nextLevelXP: computed.progress.levelXPRequired ?? computed.progress.nextLevelXP,
      progressPercent: computed.progress.progressPercent,
    };
  }, [
    uid,
    tasks,
    sessions,
    studySubjects,
    studyTopics,
    studyTopicsForXp,
    studyPlanTasks,
    studyRevisions,
    studyGoals,
    habits,
    bills,
    savingsGoals,
    settings?.timezone,
  ]);

  const renderWidgetBody = (id: DashboardWidgetId) => {
    const resolvedSpan = gridSpans[id] || 'lg:col-span-12';
    const isWide = resolvedSpan === 'lg:col-span-12';

    switch (id) {
      /* ================================================================
       * A. COMPACT COMMAND HEADER
       * ================================================================ */
      case 'clock_greeting':
        return (
          <ThemeCard
            className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 py-4"
            style={{ backgroundImage: timeOfDayGlow }}
          >
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--ff-accent-text)]">
                  {nowClock.toLocaleDateString(undefined, {
                    weekday: 'long',
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                  })}
                </span>
                {isRunning && (
                  <ThemeBadge tone="success">Focus Active</ThemeBadge>
                )}
              </div>
              <h1 className="ff-heading text-xl sm:text-2xl font-extrabold text-[var(--ff-text-primary)] tracking-tight leading-tight break-words">
                {greetingText}
                {firebaseUser?.displayName
                  ? `, ${firebaseUser.displayName}`
                  : user?.name && user.name !== 'Guest Workspace'
                  ? `, ${user.name}`
                  : ''}
              </h1>
              <p className="text-xs text-[var(--ff-text-muted)]">
                {data?.pendingTasksCount || 0} open tasks ·{' '}
                {data?.todayFocusMinutes || 0}m focused today ·{' '}
                {prioritiesSnapshot.overdueItems.length > 0
                  ? `${prioritiesSnapshot.overdueItems.length} overdue ${prioritiesSnapshot.overdueItems.length === 1 ? 'item' : 'items'}`
                  : 'All deadlines on track'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <div
                className="flex items-center gap-2 px-3 py-1.5 border font-mono text-base font-extrabold tabular-nums text-[var(--ff-text-primary)]"
                style={{
                  borderRadius: 'var(--ff-radius-button)',
                  borderColor: 'var(--ff-border-color)',
                  background: 'var(--ff-surface-subtle)',
                }}
              >
                <AnalogClockDial
                  hour={nowClock.getHours()}
                  minute={nowClock.getMinutes()}
                  second={nowClock.getSeconds()}
                  sweep={false}
                  showNumerals={false}
                  showDateWindow={false}
                  sizeClassName="w-6 h-6 shrink-0"
                />
                <RollingTimerDigits
                  value={nowClock.toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })}
                />
              </div>

              <ThemeButton variant="secondary" size="sm" onClick={() => setCurrentTab('clock')}>
                <Clock className="w-3.5 h-3.5" />
                <span>Real Clock</span>
              </ThemeButton>

              <ThemeButton variant="primary" size="sm" onClick={handleStartQuickFocus}>
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>
                  {isRunning ? 'Active Timer' : isPaused ? 'Resume Focus' : 'Start Focus'}
                </span>
              </ThemeButton>

              <ThemeButton variant="secondary" size="sm" onClick={onOpenQuickAction}>
                <Plus className="w-3.5 h-3.5" />
                <span>Quick Add</span>
              </ThemeButton>
            </div>
          </ThemeCard>
        );

      /* ================================================================
       * COMPACT WORKSPACE ACTION & SYNC STRIP (Replaces oversized hero)
       * ================================================================ */
      case 'hero':
        return (
          <ThemeCard
            className="py-3.5 px-4 sm:px-5 border-l-2"
            style={{
              borderLeftColor: 'var(--ff-accent)',
            }}
          >
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex items-start sm:items-center gap-3 min-w-0">
                <div
                  className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border"
                  style={{
                    background: 'var(--ff-accent-soft)',
                    borderColor: 'var(--ff-accent-border)',
                    color: 'var(--ff-accent-text)',
                  }}
                >
                  <Sparkles className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-sm font-bold text-[var(--ff-text-primary)]">
                      Focus Deeply. Manage Wealth Intelligently.
                    </h2>
                    <ThemeBadge tone="accent">Command Center</ThemeBadge>
                  </div>
                  <p className="text-xs text-[var(--ff-text-muted)] whitespace-normal break-words leading-relaxed">
                    Personal productivity engine, exam prep, and financial ledger synced in real time.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {googleSpreadsheetId ? (
                  <a
                    href={`https://docs.google.com/spreadsheets/d/${googleSpreadsheetId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="ff-btn px-3 py-1.5 text-xs font-semibold border transition-colors"
                    style={{
                      borderRadius: 'var(--ff-radius-button)',
                      background: 'var(--ff-success-soft)',
                      borderColor: 'color-mix(in oklab, var(--ff-success) 35%, transparent)',
                      color: 'var(--ff-success)',
                    }}
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span>Open Master Sheets</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                ) : (
                  <ThemeButton
                    variant="secondary"
                    size="sm"
                    disabled={initializingSheets || syncStatus === 'syncing'}
                    onClick={() => void handleInitSheets()}
                  >
                    {initializingSheets || syncStatus === 'syncing' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--ff-accent-text)]" />
                    ) : (
                      <FileSpreadsheet className="w-3.5 h-3.5 text-[var(--ff-success)]" />
                    )}
                    <span>
                      {initializingSheets || syncStatus === 'syncing'
                        ? 'Initializing Sheets...'
                        : 'Initialize 23 Master Sheets'}
                    </span>
                  </ThemeButton>
                )}
              </div>
            </div>
          </ThemeCard>
        );

      /* ================================================================
       * B. DAILY SNAPSHOT (4 Uniform Command KPIs)
       * ================================================================ */
      case 'focus_kpis':
        return (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--ff-text-muted)]">
                  Daily Snapshot · {timeframe === 'daily' ? 'Today' : timeframe === 'weekly' ? 'Weekly Pace' : 'Monthly View'}
                </h2>
                {pendingSplitSummary.openFriendsCount > 0 && (
                  <button
                    type="button"
                    onClick={handleOpenSplitLedger}
                    title="Open Friend Split-Bill Ledger"
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ${
                      pendingSplitSummary.friendsOwePaise > 0
                        ? 'bg-emerald-500/12 border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/20'
                        : 'bg-rose-500/12 border-rose-500/30 text-rose-400 hover:bg-rose-500/20'
                    }`}
                  >
                    <Users className="w-3 h-3 shrink-0" />
                    <span>
                      {pendingSplitSummary.friendsOwePaise > 0
                        ? `Friends owe ${formatCurrency(pendingSplitSummary.friendsOwePaise, currency, { compact: true })}`
                        : `You owe ${formatCurrency(pendingSplitSummary.iOwePaise, currency, { compact: true })}`}
                      {pendingSplitSummary.overdueFriendsCount > 0
                        ? ` · ${pendingSplitSummary.overdueFriendsCount} overdue`
                        : ''}
                    </span>
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setCurrentTab('focus')}
                className="flex items-center gap-1 text-xs font-semibold hover:underline"
                style={{ color: 'var(--ff-accent-text)' }}
              >
                <span>Open Focus Lab</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <MotionStaggerGrid
              className={`grid grid-cols-1 ${
                !isWide ? 'sm:grid-cols-2' : 'sm:grid-cols-2 xl:grid-cols-4'
              } gap-4 items-stretch`}
            >
              {/* 1. Focus Time */}
              <MotionStaggerItem className="min-w-0 h-full">
                <ThemeCard className="h-full min-h-[138px] p-4 sm:p-5 flex flex-col justify-between gap-3.5 min-w-0">
                  <div className="flex items-start justify-between gap-2.5 min-w-0">
                    <div className="min-w-0 flex-1">
                      <span className="text-xs font-medium text-[var(--ff-text-muted)] block leading-snug break-words">
                        {timeframe === 'daily'
                          ? 'Focus Time Today'
                          : timeframe === 'weekly'
                          ? 'Weekly Focus Time'
                          : 'Monthly Focus Pace'}
                      </span>
                      <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-[var(--ff-text-primary)] mt-1.5 leading-tight break-words">
                        <AnimatedNumber
                          value={periodFocusMinutes}
                          format={(mins) => `${Math.floor(mins / 60)}h ${Math.round(mins) % 60}m`}
                        />
                      </div>
                    </div>
                    <div
                      className="w-9 h-9 flex items-center justify-center shrink-0 border"
                      style={{
                        borderRadius: 'var(--ff-radius-button)',
                        background: 'var(--ff-accent-soft)',
                        borderColor: 'var(--ff-accent-border)',
                        color: 'var(--ff-accent-text)',
                      }}
                    >
                      <Timer className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex items-start justify-between gap-2 text-[11px] leading-snug text-[var(--ff-text-muted)] min-w-0">
                      <span className="min-w-0 whitespace-normal break-words">
                        {timeframe === 'daily'
                          ? `${data?.todayFocusMinutes || 0} / ${dailyGoalMin}m goal`
                          : timeframe === 'weekly'
                          ? `${data?.weeklyFocusMinutes || 0} / ${weeklyGoalMin}m goal`
                          : `${data?.completedPomodoroSessions || 0} sessions today`}
                      </span>
                      <span className="font-mono font-semibold text-[var(--ff-accent-text)] shrink-0 whitespace-nowrap">
                        {timeframe === 'weekly' ? `${weeklyGoalPct}%` : `${dailyGoalPct}%`}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex-1">
                        <AnimatedProgressBar
                          value={timeframe === 'weekly' ? weeklyGoalPct : dailyGoalPct}
                          max={100}
                          heightClass="h-1.5"
                          tone={(timeframe === 'weekly' ? weeklyGoalPct : dailyGoalPct) >= 100 ? 'success' : 'accent'}
                          ariaLabel="Focus goal completion"
                        />
                      </div>
                      <MicroSparkline values={focus7Spark} stroke="#818cf8" width={58} height={20} />
                    </div>
                  </div>
                </ThemeCard>
              </MotionStaggerItem>

              {/* 2. Task Completion */}
              <MotionStaggerItem className="min-w-0 h-full">
                <ThemeCard className="h-full min-h-[138px] p-4 sm:p-5 flex flex-col justify-between gap-3.5 min-w-0">
                  <div className="flex items-start justify-between gap-2.5 min-w-0">
                    <div className="min-w-0 flex-1">
                      <span className="text-xs font-medium text-[var(--ff-text-muted)] block leading-snug break-words">
                        Task Completion
                      </span>
                      <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-[var(--ff-text-primary)] mt-1.5 leading-tight break-words">
                        <AnimatedNumber value={data?.completedTasksCount || 0} />
                        <span className="text-sm font-normal text-[var(--ff-text-muted)]">
                          {' '}/ {totalTasksCount}
                        </span>
                      </div>
                    </div>
                    <div
                      className="w-9 h-9 flex items-center justify-center shrink-0 border"
                      style={{
                        borderRadius: 'var(--ff-radius-button)',
                        background: 'var(--ff-success-soft)',
                        borderColor: 'color-mix(in oklab, var(--ff-success) 30%, transparent)',
                        color: 'var(--ff-success)',
                      }}
                    >
                      <CheckSquare className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex items-start justify-between gap-2 text-[11px] leading-snug text-[var(--ff-text-muted)] min-w-0">
                      <span className="min-w-0 whitespace-normal break-words">
                        {data?.pendingTasksCount || 0} pending
                      </span>
                      <span className="font-mono font-semibold text-[var(--ff-success)] shrink-0 whitespace-nowrap">
                        {taskCompletionPct}%
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex-1">
                        <AnimatedProgressBar
                          value={taskCompletionPct}
                          max={100}
                          heightClass="h-1.5"
                          tone="success"
                          ariaLabel="Task completion percentage"
                        />
                      </div>
                      <MicroSparkline values={task7Spark} stroke="#34d399" width={58} height={20} />
                    </div>
                  </div>
                </ThemeCard>
              </MotionStaggerItem>

              {/* 3. Net Cashflow */}
              <MotionStaggerItem className="min-w-0 h-full">
                <ThemeCard className="h-full min-h-[138px] p-4 sm:p-5 flex flex-col justify-between gap-3.5 min-w-0">
                  <div className="flex items-start justify-between gap-2.5 min-w-0">
                    <div className="min-w-0 flex-1">
                      <span className="text-xs font-medium text-[var(--ff-text-muted)] block leading-snug break-words">
                        {timeframe === 'daily'
                          ? "Today's Net Cashflow"
                          : timeframe === 'weekly'
                          ? 'Weekly Net Cashflow'
                          : 'Remaining Balance'}
                      </span>
                      <div
                        className="text-xl sm:text-2xl font-bold font-mono tabular-nums mt-1.5 leading-tight break-words"
                        style={{
                          color:
                            periodNetCashflowPaise >= 0
                              ? 'var(--ff-text-primary)'
                              : 'var(--ff-danger)',
                        }}
                      >
                        <AnimatedNumber
                          value={periodNetCashflowPaise}
                          format={(paise) => formatCurrency(Math.round(paise), currency)}
                        />
                      </div>
                    </div>
                    <div
                      className="w-9 h-9 flex items-center justify-center shrink-0 border"
                      style={{
                        borderRadius: 'var(--ff-radius-button)',
                        background:
                          periodNetCashflowPaise >= 0
                            ? 'var(--ff-accent-soft)'
                            : 'var(--ff-danger-soft)',
                        borderColor:
                          periodNetCashflowPaise >= 0
                            ? 'var(--ff-accent-border)'
                            : 'color-mix(in oklab, var(--ff-danger) 30%, transparent)',
                        color:
                          periodNetCashflowPaise >= 0
                            ? 'var(--ff-accent-text)'
                            : 'var(--ff-danger)',
                      }}
                    >
                      <Scale className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] leading-relaxed text-[var(--ff-text-muted)] min-w-0">
                    <span className="min-w-0 whitespace-normal break-words line-clamp-2">
                      +{formatCurrency(data?.todayIncomePaise || 0, currency, { compact: true })} / -
                      {formatCurrency(data?.todayExpensesPaise || 0, currency, { compact: true })} today
                    </span>
                    <button
                      type="button"
                      onClick={() => setCurrentTab('finance')}
                      className="font-semibold text-[var(--ff-accent-text)] hover:underline shrink-0"
                    >
                      Ledger
                    </button>
                  </div>
                </ThemeCard>
              </MotionStaggerItem>

              {/* 4. Daily Safe-to-Spend */}
              <MotionStaggerItem className="min-w-0 h-full">
                <ThemeCard className="h-full min-h-[138px] p-4 sm:p-5 flex flex-col justify-between gap-3.5 min-w-0">
                  <div className="flex items-start justify-between gap-2.5 min-w-0">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-medium text-[var(--ff-text-muted)] whitespace-nowrap leading-snug">
                          {hasDailyBudget ? 'Daily Safe-to-Spend' : 'Bills Pending'}
                        </span>
                        <button
                          type="button"
                          onClick={handleOpenDailyLimitModal}
                          title="Edit Daily Spending Limit"
                          aria-label="Edit Daily Spending Limit"
                          className="p-0.5 rounded shrink-0 text-[var(--ff-text-muted)] hover:text-[var(--ff-accent-text)] hover:bg-[var(--ff-surface-subtle)] transition-colors cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                      </div>
                      <div
                        className="text-xl sm:text-2xl font-bold font-mono tabular-nums mt-1.5 leading-tight break-words"
                        style={{
                          color:
                            hasDailyBudget && isOverDailyLimit
                              ? 'var(--ff-danger)'
                              : 'var(--ff-text-primary)',
                        }}
                      >
                        <AnimatedNumber
                          value={
                            hasDailyBudget
                              ? dailySafeRemainingPaise
                              : data?.totalUnpaidAmountPaise || 0
                          }
                          format={(paise) => formatCurrency(Math.round(paise), currency)}
                        />
                      </div>
                    </div>
                    <div
                      className="w-9 h-9 flex items-center justify-center shrink-0 border"
                      style={{
                        borderRadius: 'var(--ff-radius-button)',
                        background:
                          hasDailyBudget && isOverDailyLimit
                            ? 'var(--ff-danger-soft)'
                            : 'var(--ff-warning-soft)',
                        borderColor:
                          hasDailyBudget && isOverDailyLimit
                            ? 'color-mix(in oklab, var(--ff-danger) 30%, transparent)'
                            : 'color-mix(in oklab, var(--ff-warning) 30%, transparent)',
                        color:
                          hasDailyBudget && isOverDailyLimit
                            ? 'var(--ff-danger)'
                            : 'var(--ff-warning)',
                      }}
                    >
                      {hasDailyBudget ? (
                        <Target className="w-4 h-4" />
                      ) : (
                        <CreditCard className="w-4 h-4" />
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] leading-relaxed min-w-0">
                    {hasDailyBudget ? (
                      <>
                        <span
                          className="font-semibold whitespace-normal break-words"
                          style={{
                            color: isOverDailyLimit ? 'var(--ff-danger)' : 'var(--ff-success)',
                          }}
                        >
                          {isOverDailyLimit
                            ? `Over by ${formatCurrency(dailyOverspendPaise, currency, { compact: true })}`
                            : 'Left for today'}
                        </span>
                        <span className="text-[var(--ff-text-muted)] font-mono shrink-0 flex items-center gap-1">
                          <span>
                            {formatCurrency(todayVariableSpentPaise, currency, { compact: true })} /
                            {formatCurrency(effectiveDailyLimitPaise, currency, { compact: true })}
                          </span>
                          {dailyRolloverPaise !== 0 && (
                            <span
                              title={
                                dailyOverspendMode === 'monthly_pool'
                                  ? `Spread evenly across ${daysRemaining} remaining days this month`
                                  : 'Carry-over from earlier days this month'
                              }
                              className={`text-[10px] font-semibold ${
                                dailyRolloverPaise < 0 ? 'text-rose-400' : 'text-emerald-400'
                              }`}
                            >
                              ({dailyRolloverPaise > 0 ? '+' : '-'}
                              {formatCurrency(Math.abs(dailyRolloverPaise), currency, { compact: true })}
                              {dailyOverspendMode === 'monthly_pool' ? '/d' : ''})
                            </span>
                          )}
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="font-semibold text-[var(--ff-warning)] whitespace-normal">
                          {data?.unpaidBillsCount || 0} unpaid
                        </span>
                        <button
                          type="button"
                          onClick={() => setCurrentTab('finance')}
                          className="font-semibold text-[var(--ff-accent-text)] hover:underline shrink-0"
                        >
                          Set budget
                        </button>
                      </>
                    )}
                  </div>
                </ThemeCard>
              </MotionStaggerItem>
            </MotionStaggerGrid>
          </div>
        );

      /* ================================================================
       * C. TODAY'S PRIORITIES
       * ================================================================ */
      case 'todays_priorities':
        return (
          <TodaysPrioritiesCard
            snapshot={prioritiesSnapshot}
            todayStr={todayStr}
            completingTaskId={completingTaskId}
            togglingBlockId={togglingBlockId}
            onQuickCompleteTask={(task) => void handleQuickCompleteTask(task)}
            onToggleTimeBlock={(block) => void handleToggleTimeBlockFromDashboard(block)}
            onNavigate={(tab) => setCurrentTab(tab)}
            isWide={isWide}
          />
        );

      /* ================================================================
       * D. EXAM PREPARATION & SYLLABUS
       * ================================================================ */
      case 'study_pulse':
        return (
          <ExamPrepCard
            snapshot={examPrepSnapshot}
            onOpenStudyOS={() => setCurrentTab('study')}
            isWide={isWide}
          />
        );

      /* ================================================================
       * E. FOCUS & PRODUCTIVITY (Balanced 12-Col Split: Score + Goals/Habits)
       * ================================================================ */
      case 'productivity_goals':
        return (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--ff-text-muted)]">
                Focus &amp; Productivity
              </h2>
              <button
                type="button"
                onClick={() => setCurrentTab('settings')}
                className="text-xs font-semibold text-[var(--ff-accent-text)] hover:underline"
              >
                Adjust Targets
              </button>
            </div>

            <div
              className={`grid grid-cols-1 ${
                isWide ? 'lg:grid-cols-12' : ''
              } gap-4 items-stretch`}
            >
              {/* Left: Deterministic Daily Productivity Score */}
              <div className={isWide ? 'lg:col-span-5' : ''}>
                <ProductivityScoreCard scoreData={productivityScore} className="h-full" />
              </div>

              {/* Right: Focus Goals, Weekly Metrics & Habits/Streaks */}
              <div className={isWide ? 'lg:col-span-7' : ''}>
                <ThemeCard className="h-full flex flex-col justify-between gap-4">
                  {/* Top Metric Pills */}
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--ff-border-color)]">
                      <div className="flex items-center gap-2">
                        <Target className="w-4 h-4 text-[var(--ff-accent-text)]" />
                        <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">
                          Focus Goals &amp; Consistency
                        </h3>
                      </div>
                      <ThemeBadge tone="accent">
                        {data?.focusStreakDays || 0}d streak
                      </ThemeBadge>
                    </div>

                    {/* 3 Compact KPI Chips */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div className="ff-surface-subtle px-3 py-2.5">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--ff-text-muted)]">
                          Weekly Focus
                        </span>
                        <p className="text-base font-black font-mono text-[var(--ff-text-primary)] mt-0.5">
                          {Math.floor((data?.weeklyFocusMinutes || 0) / 60)}h{' '}
                          {(data?.weeklyFocusMinutes || 0) % 60}m
                        </p>
                      </div>

                      <div className="ff-surface-subtle px-3 py-2.5">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--ff-text-muted)]">
                          Pomodoros Done
                        </span>
                        <p className="text-base font-black font-mono text-[var(--ff-success)] mt-0.5">
                          {data?.completedPomodoroSessions || 0}
                          <span className="text-[11px] font-normal text-[var(--ff-text-muted)] ml-1">
                            today
                          </span>
                        </p>
                      </div>

                      <div className="ff-surface-subtle px-3 py-2.5">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--ff-text-muted)]">
                          Best Streak
                        </span>
                        <p className="text-base font-black font-mono text-[var(--ff-warning)] mt-0.5">
                          {data?.bestStreakDays || 0} days
                        </p>
                      </div>
                    </div>

                    {/* Daily & Weekly Goal Progress Bars */}
                    <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                      <div className="min-w-0">
                        <div className="flex items-start justify-between gap-2 text-xs mb-1.5 min-w-0">
                          <span className="font-semibold text-[var(--ff-text-secondary)] leading-snug break-words min-w-0">
                            Daily Focus Goal
                          </span>
                          <span className="font-mono font-bold text-[var(--ff-text-primary)] shrink-0 whitespace-nowrap tabular-nums">
                            {data?.todayFocusMinutes || 0}/{dailyGoalMin}m ({dailyGoalPct}%)
                          </span>
                        </div>
                        <AnimatedProgressBar
                          value={dailyGoalPct}
                          showShimmer={true}
                          tone={dailyGoalPct >= 100 ? 'success' : 'accent'}
                          heightClass="h-2"
                          ariaLabel="Daily Focus Goal"
                        />
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-start justify-between gap-2 text-xs mb-1.5 min-w-0">
                          <span className="font-semibold text-[var(--ff-text-secondary)] leading-snug break-words min-w-0">
                            Weekly Deep Work Goal
                          </span>
                          <span className="font-mono font-bold text-[var(--ff-text-primary)] shrink-0 whitespace-nowrap tabular-nums">
                            {data?.weeklyFocusMinutes || 0}/{weeklyGoalMin}m ({weeklyGoalPct}%)
                          </span>
                        </div>
                        <AnimatedProgressBar
                          value={weeklyGoalPct}
                          showShimmer={true}
                          tone={weeklyGoalPct >= 100 ? 'success' : 'accent'}
                          heightClass="h-2"
                          ariaLabel="Weekly Deep Work Goal"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Today's Habits & Quick Check-off */}
                  <div className="pt-3 border-t border-[var(--ff-border-color)]">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--ff-text-muted)] flex items-center gap-1.5">
                        <Flame className="w-3.5 h-3.5 text-[var(--ff-warning)]" /> Today&apos;s Habits &amp; Streaks
                      </span>
                      <button
                        type="button"
                        onClick={() => setCurrentTab('habits')}
                        className="text-xs font-semibold text-[var(--ff-accent-text)] hover:underline"
                      >
                        Manage Habits
                      </button>
                    </div>

                    {todaysScheduledHabits.length === 0 ? (
                      <div className="ff-surface-subtle px-3 py-2 flex items-center justify-between gap-2 text-xs text-[var(--ff-text-muted)]">
                        <span>No habits scheduled for today.</span>
                        <button
                          type="button"
                          onClick={() => setCurrentTab('habits')}
                          className="text-[11px] font-bold text-[var(--ff-accent-text)] hover:underline shrink-0"
                        >
                          + Add Habit
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {todaysScheduledHabits.map((h) => {
                          const isDone = (h.completedDates || []).includes(todayStr);
                          const streak = computeHabitStreak(h, todayStr).currentStreak;
                          return (
                            <button
                              key={h.id}
                              type="button"
                              onClick={() => void handleToggleHabitFromDashboard(h.id)}
                              className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                                isDone
                                  ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-500 dark:text-emerald-400'
                                  : 'bg-[var(--ff-surface-subtle)] border-[var(--ff-border-color)] text-[var(--ff-text-secondary)] hover:border-[var(--ff-accent-border)]'
                              }`}
                            >
                              <span
                                className={`w-3.5 h-3.5 rounded-sm border flex items-center justify-center shrink-0 ${
                                  isDone
                                    ? 'bg-emerald-500 border-emerald-500 text-white'
                                    : 'border-current opacity-45'
                                }`}
                              >
                                {isDone && <CheckCircle2 className="w-3 h-3" />}
                              </span>
                              <span className={isDone ? 'line-through opacity-80' : ''}>
                                {h.title}
                              </span>
                              {streak > 0 && (
                                <span
                                  className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-[var(--ff-warning-soft)] text-[var(--ff-warning)]"
                                  title={`${streak}-day habit streak`}
                                >
                                  {streak}d
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </ThemeCard>
              </div>
            </div>
          </div>
        );

      /* ================================================================
       * F1. FINANCE OVERVIEW KPIs
       * ================================================================ */
      case 'finance_kpis':
        return (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--ff-text-muted)]">
                Finance Overview ·{' '}
                {timeframe === 'daily'
                  ? 'Today & Guardrail'
                  : timeframe === 'weekly'
                  ? 'Weekly Normalized Pace'
                  : 'Monthly Standing'}
              </h2>
              <div className="flex items-center gap-3 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setCurrentTab('transactions')}
                  className="text-[var(--ff-text-secondary)] hover:text-[var(--ff-accent-text)] transition-colors"
                >
                  Transactions
                </button>
                <button
                  type="button"
                  onClick={() => setCurrentTab('bills')}
                  className="text-[var(--ff-text-secondary)] hover:text-[var(--ff-accent-text)] transition-colors"
                >
                  Bills
                </button>
                <button
                  type="button"
                  onClick={() => setCurrentTab('finance')}
                  className="flex items-center gap-1 hover:underline"
                  style={{ color: 'var(--ff-accent-text)' }}
                >
                  <span>Finance Command</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <MotionStaggerGrid
              className={`grid grid-cols-1 ${
                !isWide ? 'sm:grid-cols-2' : 'sm:grid-cols-2 xl:grid-cols-4'
              } gap-4 items-stretch`}
            >
              {/* 1. Today's Inflow */}
              <MotionStaggerItem className="min-w-0 h-full">
                <ThemeCard className="h-full min-h-[138px] p-4 sm:p-5 flex flex-col justify-between gap-3 min-w-0">
                  <div className="flex items-start justify-between gap-2 text-[var(--ff-text-muted)] min-w-0">
                    <span className="text-xs font-medium leading-snug break-words min-w-0">
                      {timeframe === 'daily'
                        ? "Today's Inflow"
                        : timeframe === 'weekly'
                        ? 'Weekly Inflow Pace'
                        : 'Monthly Inflow'}
                    </span>
                    <TrendingUp className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--ff-success)' }} />
                  </div>
                  <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-[var(--ff-text-primary)] leading-tight break-words">
                    <AnimatedNumber
                      value={
                        timeframe === 'daily'
                          ? data?.todayIncomePaise || 0
                          : timeframe === 'weekly'
                          ? Math.round((data?.monthlyIncomePaise || 0) / 4.33)
                          : data?.monthlyIncomePaise || 0
                      }
                      format={(paise) => formatCurrency(Math.round(paise), currency)}
                    />
                  </div>
                  <p className="text-[11px] leading-relaxed text-[var(--ff-text-muted)] whitespace-normal break-words line-clamp-2">
                    {timeframe === 'daily'
                      ? `Direct revenue today · Month: ${formatCurrency(data?.monthlyIncomePaise || 0, currency, { compact: true })}`
                      : timeframe === 'weekly'
                      ? '7-day normalized revenue pace'
                      : `Today: +${formatCurrency(data?.todayIncomePaise || 0, currency, { compact: true })}`}
                  </p>
                </ThemeCard>
              </MotionStaggerItem>

              {/* 2. Today's Outflow */}
              <MotionStaggerItem className="min-w-0 h-full">
                <ThemeCard className="h-full min-h-[138px] p-4 sm:p-5 flex flex-col justify-between gap-3 min-w-0">
                  <div className="flex items-start justify-between gap-2 text-[var(--ff-text-muted)] min-w-0">
                    <span className="text-xs font-medium leading-snug break-words min-w-0">
                      {timeframe === 'daily'
                        ? "Today's Outflow"
                        : timeframe === 'weekly'
                        ? 'Weekly Outflow Pace'
                        : 'Monthly Outflow'}
                    </span>
                    <TrendingDown className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--ff-danger)' }} />
                  </div>
                  <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-[var(--ff-text-primary)] leading-tight break-words">
                    <AnimatedNumber
                      value={
                        timeframe === 'daily'
                          ? data?.todayExpensesPaise || 0
                          : timeframe === 'weekly'
                          ? Math.round((data?.monthlyExpensesPaise || 0) / 4.33)
                          : data?.monthlyExpensesPaise || 0
                      }
                      format={(paise) => formatCurrency(Math.round(paise), currency)}
                    />
                  </div>
                  <p className="text-[11px] leading-relaxed text-[var(--ff-text-muted)] whitespace-normal break-words line-clamp-2">
                    {timeframe === 'daily'
                      ? `Expenses recorded today · Month: ${formatCurrency(data?.monthlyExpensesPaise || 0, currency, { compact: true })}`
                      : timeframe === 'weekly'
                      ? '7-day normalized expenditure burn'
                      : `Fixed: ${formatCurrency(data?.fixedExpensesPaise || 0, currency, { compact: true })} · Var: ${formatCurrency(data?.variableExpensesPaise || 0, currency, { compact: true })}`}
                  </p>
                </ThemeCard>
              </MotionStaggerItem>

              {/* 3. Today's Net Cashflow */}
              <MotionStaggerItem className="min-w-0 h-full">
                <ThemeCard className="h-full min-h-[138px] p-4 sm:p-5 flex flex-col justify-between gap-3 min-w-0">
                  <div className="flex items-start justify-between gap-2 text-[var(--ff-text-muted)] min-w-0">
                    <span className="text-xs font-medium leading-snug break-words min-w-0">
                      {timeframe === 'daily'
                        ? "Today's Net Cashflow"
                        : timeframe === 'weekly'
                        ? 'Weekly Net Balance'
                        : 'Remaining Balance'}
                    </span>
                    <Scale className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--ff-accent-text)' }} />
                  </div>
                  <div
                    className="text-xl sm:text-2xl font-bold font-mono tabular-nums leading-tight break-words"
                    style={{
                      color:
                        periodNetCashflowPaise >= 0
                          ? 'var(--ff-text-primary)'
                          : 'var(--ff-danger)',
                    }}
                  >
                    <AnimatedNumber
                      value={periodNetCashflowPaise}
                      format={(paise) => formatCurrency(Math.round(paise), currency)}
                    />
                  </div>
                  <p className="text-[11px] leading-relaxed text-[var(--ff-text-muted)] whitespace-normal break-words line-clamp-2">
                    {timeframe === 'daily'
                      ? 'Net position after today’s spend'
                      : timeframe === 'weekly'
                      ? '7-day retained capital pace'
                      : 'Net accumulated savings balance'}
                  </p>
                </ThemeCard>
              </MotionStaggerItem>

              {/* 4. Daily Safe-to-Spend / Bills Pending */}
              <MotionStaggerItem className="min-w-0 h-full">
                <ThemeCard className="h-full min-h-[138px] p-4 sm:p-5 flex flex-col justify-between gap-3 min-w-0">
                  <div className="flex items-start justify-between gap-2 text-[var(--ff-text-muted)] min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-xs font-medium leading-snug break-words min-w-0">
                        {hasDailyBudget ? 'Daily Safe-to-Spend' : 'Bills Pending'}
                      </span>
                      <button
                        type="button"
                        onClick={handleOpenDailyLimitModal}
                        title="Edit Daily Spending Limit"
                        aria-label="Edit Daily Spending Limit"
                        className="p-0.5 rounded text-[var(--ff-text-muted)] hover:text-[var(--ff-accent-text)] hover:bg-[var(--ff-surface-subtle)] transition-colors cursor-pointer shrink-0"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                    </div>
                    {hasDailyBudget ? (
                      <Target
                        className="w-4 h-4 shrink-0 mt-0.5"
                        style={{
                          color: isOverDailyLimit ? 'var(--ff-danger)' : 'var(--ff-success)',
                        }}
                      />
                    ) : (
                      <CreditCard className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--ff-warning)' }} />
                    )}
                  </div>
                  <div
                    className="text-xl sm:text-2xl font-bold font-mono tabular-nums leading-tight break-words"
                    style={{
                      color:
                        hasDailyBudget && isOverDailyLimit
                          ? 'var(--ff-danger)'
                          : 'var(--ff-text-primary)',
                    }}
                  >
                    <AnimatedNumber
                      value={
                        hasDailyBudget
                          ? dailySafeRemainingPaise
                          : data?.totalUnpaidAmountPaise || 0
                      }
                      format={(paise) => formatCurrency(Math.round(paise), currency)}
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] leading-relaxed">
                    {hasDailyBudget ? (
                      <>
                        <span
                          className="font-semibold"
                          style={{
                            color: isOverDailyLimit ? 'var(--ff-danger)' : 'var(--ff-success)',
                          }}
                        >
                          {isOverDailyLimit
                            ? `Over by ${formatCurrency(dailyOverspendPaise, currency, { compact: true })}`
                            : 'Left for today'}
                        </span>
                        <span aria-hidden="true" className="text-[var(--ff-text-muted)]">·</span>
                        <span className="text-[var(--ff-text-muted)] font-mono">
                          {formatCurrency(todayVariableSpentPaise, currency, { compact: true })} /
                          {formatCurrency(effectiveDailyLimitPaise, currency, { compact: true })}
                        </span>
                        {dailyRolloverPaise !== 0 && (
                          <span
                            title={
                              dailyOverspendMode === 'monthly_pool'
                                ? `Spread evenly across ${daysRemaining} remaining days this month`
                                : 'Carry-over from earlier days this month'
                            }
                            className={`text-[10px] font-mono font-semibold ${
                              dailyRolloverPaise < 0 ? 'text-rose-400' : 'text-emerald-400'
                            }`}
                          >
                            ({dailyRolloverPaise > 0 ? '+' : '-'}
                            {formatCurrency(Math.abs(dailyRolloverPaise), currency, { compact: true })}{' '}
                            {dailyOverspendMode === 'monthly_pool' ? `spread · ${daysRemaining}d` : 'carry-over'})
                          </span>
                        )}
                      </>
                    ) : (
                      <>
                        <span className="font-semibold" style={{ color: 'var(--ff-warning)' }}>
                          {data?.unpaidBillsCount || 0} Unpaid
                        </span>
                        <span aria-hidden="true" className="text-[var(--ff-text-muted)]">·</span>
                        <span className="font-semibold" style={{ color: 'var(--ff-success)' }}>
                          {data?.paidBillsCount || 0} Paid
                        </span>
                      </>
                    )}
                  </div>
                </ThemeCard>
              </MotionStaggerItem>
            </MotionStaggerGrid>
          </div>
        );

      /* ================================================================
       * F2. UPCOMING BILLS (Compact Empty State + Equal Height)
       * ================================================================ */
      case 'upcoming_bills':
        return (
          <ThemeCard className="flex flex-col justify-between h-full">
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between pb-3 border-b border-[var(--ff-border-color)]">
                <div className="flex items-center gap-2 min-w-0">
                  <CreditCard className="w-4 h-4 shrink-0" style={{ color: 'var(--ff-accent-text)' }} />
                  <h3 className="text-sm font-bold text-[var(--ff-text-primary)] truncate">
                    Upcoming Bills
                  </h3>
                  {(data?.unpaidBillsCount || 0) > 0 && (
                    <ThemeBadge tone="warning">{data?.unpaidBillsCount} due</ThemeBadge>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setCurrentTab('bills')}
                  className="text-xs font-semibold hover:underline shrink-0"
                  style={{ color: 'var(--ff-accent-text)' }}
                >
                  Manage Bills
                </button>
              </div>

              {!data?.upcomingPayments || data.upcomingPayments.length === 0 ? (
                <IllustratedEmptyState
                  title="All bills settled"
                  description="No unpaid obligations scheduled for this cycle."
                  actionLabel="Add Bill"
                  onAction={() => setCurrentTab('bills')}
                />
              ) : (
                <div className="divide-y ff-divider">
                  {data.upcomingPayments.slice(0, 5).map((bill) => (
                    <div
                      key={bill.id}
                      className="py-2.5 flex items-start justify-between gap-3 text-xs min-w-0"
                    >
                      <div className="min-w-0 flex-1">
                        <p
                          title={bill.name}
                          className="font-semibold text-[var(--ff-text-primary)] whitespace-normal break-words leading-snug line-clamp-2"
                        >
                          {bill.name}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 text-[var(--ff-text-muted)] text-[11px] mt-0.5">
                          <span className="font-mono">Due {bill.dueDate}</span>
                          {bill.status === 'OVERDUE' && (
                            <ThemeBadge tone="danger">Overdue</ThemeBadge>
                          )}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="font-mono tabular-nums font-bold text-[var(--ff-text-primary)] block whitespace-nowrap">
                          {formatCurrency(bill.amountPaise, currency)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setCurrentTab('bills')}
                          className="text-[11px] font-semibold hover:underline"
                          style={{ color: 'var(--ff-accent-text)' }}
                        >
                          Pay Now
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </ThemeCard>
        );

      /* ================================================================
       * F3. RECENT TRANSACTIONS (Compact Empty State + Equal Height)
       * ================================================================ */
      case 'recent_transactions':
        return (
          <ThemeCard className="flex flex-col justify-between h-full">
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between pb-3 border-b border-[var(--ff-border-color)]">
                <div className="flex items-center gap-2 min-w-0">
                  <Scale className="w-4 h-4 shrink-0" style={{ color: 'var(--ff-success)' }} />
                  <h3 className="text-sm font-bold text-[var(--ff-text-primary)] truncate">
                    Recent Transactions
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setCurrentTab('transactions')}
                  className="text-xs font-semibold hover:underline shrink-0"
                  style={{ color: 'var(--ff-accent-text)' }}
                >
                  View Ledger
                </button>
              </div>

              {!data?.recentTransactions || data.recentTransactions.length === 0 ? (
                <IllustratedEmptyState
                  title="No recent transactions"
                  description="Log an expense or income entry to track live cashflow."
                  actionLabel="Log Entry"
                  onAction={onOpenQuickAction}
                />
              ) : (
                <div className="divide-y divide-[var(--ff-border-color)]">
                  {data.recentTransactions.slice(0, 5).map((tx) => {
                    const isIncome = tx.type === 'income';
                    return (
                      <div
                        key={tx.id}
                        className="py-2.5 flex items-start justify-between gap-3 text-xs last:border-b-0 min-w-0"
                      >
                        <div className="min-w-0 flex-1">
                          <p
                            title={tx.name}
                            className="font-semibold text-[var(--ff-text-primary)] whitespace-normal break-words leading-snug line-clamp-2"
                          >
                            {tx.name}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5 text-[var(--ff-text-muted)] text-[11px] mt-0.5">
                            <span className="break-words">{tx.category}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono shrink-0">{tx.date}</span>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <span
                            className="font-mono tabular-nums font-bold whitespace-nowrap"
                            style={{
                              color: isIncome ? 'var(--ff-success)' : 'var(--ff-text-primary)',
                            }}
                          >
                            {isIncome ? '+' : '-'}
                            {formatCurrency(tx.amountPaise, currency)}
                          </span>
                          <span className="block text-[10px] text-[var(--ff-text-muted)] uppercase font-medium">
                            {tx.type}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </ThemeCard>
        );

      /* ================================================================
       * G. ACTIVITY & PROGRESS (Level/Achievements + Real Activity Feed)
       * ================================================================ */
      case 'gamification':
        if (!isWide) {
          return (
            <GamificationCard
              sessions={sessions}
              tasks={tasks}
              bills={bills}
              savingsGoals={savingsGoals}
              focusStreakDays={data?.focusStreakDays || 0}
              bestStreakDays={data?.bestStreakDays}
              dailyFocusGoalMinutes={settings?.dailyFocusGoalMinutes}
              rpgOverride={rpgOverride}
              compact={true}
            />
          );
        }
        return (
          <div className="space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--ff-text-muted)]">
              Activity &amp; Progress
            </h2>
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
              <div className="lg:col-span-7">
                <GamificationCard
                  sessions={sessions}
                  tasks={tasks}
                  bills={bills}
                  savingsGoals={savingsGoals}
                  focusStreakDays={data?.focusStreakDays || 0}
                  bestStreakDays={data?.bestStreakDays}
                  dailyFocusGoalMinutes={settings?.dailyFocusGoalMinutes}
                  rpgOverride={rpgOverride}
                />
              </div>
              <div className="lg:col-span-5">
                <RecentActivityCard
                  items={recentActivity}
                  weeklyFocusMinutes={data?.weeklyFocusMinutes || 0}
                  weeklyGoalMinutes={weeklyGoalMin}
                  completedPomodorosCount={data?.completedPomodoroSessions || 0}
                />
              </div>
            </div>
          </div>
        );
    }
  };

  if (loadError && !data) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[320px] p-8 text-center space-y-4 rounded-2xl border border-red-500/30 bg-red-500/10">
        <AlertTriangle className="w-10 h-10 text-red-400" />
        <div className="space-y-1">
          <h3 className="text-base font-semibold text-[var(--ff-text-primary)]">
            Unable to Load Dashboard
          </h3>
          <p className="text-xs text-[var(--ff-text-muted)] max-w-sm">{loadError}</p>
        </div>
        <ThemeButton variant="primary" size="sm" onClick={loadDashboardData}>
          <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
          Retry Connection
        </ThemeButton>
      </div>
    );
  }

  return (
    <SkeletonCrossfade
      loading={isInitialLoading}
      skeleton={<SkeletonDashboard />}
      contentKey="dashboard-ready"
    >
      <div className="flex flex-col gap-5">
        {(isStale || failedResources.length > 0) && (
          <div className="flex items-center justify-between p-3 rounded-xl border border-amber-500/30 bg-amber-500/10 text-xs text-amber-300">
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="truncate">
                {failedResources.length > 0
                  ? `Partial refresh: ${failedResources.join(', ')} could not be updated. Showing available/cached records.`
                  : 'Cached metrics: Displaying previously saved records while network reconnects.'}
              </span>
            </div>
            <button
              type="button"
              onClick={loadDashboardData}
              className="text-xs font-semibold underline hover:text-amber-200 shrink-0 ml-2"
            >
              Retry
            </button>
          </div>
        )}

        {/* Top-Down Hierarchy: Primary Greeting & Command Bar first (H1) */}
        {renderWidgetBody('clock_greeting')}

        {/* Guest Mode Sample Data Bar (100% local, never merged into Firestore) */}
        {!firebaseUser && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border border-[var(--ff-accent-border)] bg-[var(--ff-accent-soft)]/35 text-xs">
            <span className="text-[var(--ff-text-secondary)]">
              <strong className="text-[var(--ff-text-primary)]">Guest (Local) Workspace:</strong>{' '}
              Explore charts and workflows with local sample data, or sign in with Google to sync.
            </span>
            <ThemeButton
              variant={isGuestSampleDataLoaded() ? 'secondary' : 'primary'}
              size="xs"
              onClick={() => {
                if (isGuestSampleDataLoaded()) {
                  clearGuestSampleData();
                  showToast('Sample data cleared', 'info');
                } else {
                  loadGuestSampleData(settings?.timezone);
                  showToast('Sample data loaded across Dashboard, Tasks, Habits & Finance', 'success');
                }
                triggerRefresh();
              }}
            >
              {isGuestSampleDataLoaded() ? 'Clear Sample Data' : 'Load Sample Data'}
            </ThemeButton>
          </div>
        )}

        {/* Compact Command Center Bar + Dashboard Tools Overflow Menu */}
        <div className="relative flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            {activeProductivitySubTab !== 'overview' ? (
              <button
                type="button"
                onClick={() => setActiveProductivitySubTab('overview')}
                className="cursor-pointer inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)] text-[var(--ff-text-primary)] hover:border-[var(--ff-accent)] transition"
              >
                <span>← Command Center</span>
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--ff-text-muted)]">
                <Sparkles className="w-3.5 h-3.5 text-[var(--ff-accent)]" />
                <span>Command Center</span>
              </span>
            )}
            {activeProductivitySubTab !== 'overview' && (
              <span className="text-xs font-bold text-[var(--ff-accent-text)] truncate">
                {activeProductivitySubTab === 'decisions'
                  ? 'Decision Journal'
                  : activeProductivitySubTab === 'doomscroll'
                  ? 'Self-Tax Jar'
                  : activeProductivitySubTab === 'lifegrid'
                  ? 'Life in Weeks'
                  : 'Time Capsule'}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {calmMode && (
              <ThemeButton
                variant="primary"
                size="sm"
                onClick={toggleCalmMode}
                title="Exit Calm Mode to show all widgets"
              >
                <Feather className="w-3.5 h-3.5 shrink-0" />
                <span>Calm: ON</span>
              </ThemeButton>
            )}

            <div className="relative">
              <ThemeButton
                variant="secondary"
                size="sm"
                aria-expanded={dashboardToolsOpen}
                aria-haspopup="menu"
                onClick={() => setDashboardToolsOpen((prev) => !prev)}
                className="whitespace-nowrap"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                <span>Dashboard Tools</span>
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${dashboardToolsOpen ? 'rotate-180' : ''}`} />
              </ThemeButton>

              {dashboardToolsOpen && (
                <>
                  <div
                    className="fixed inset-0 z-30"
                    onClick={() => setDashboardToolsOpen(false)}
                    aria-hidden="true"
                  />
                  <div
                    role="menu"
                    aria-label="Dashboard Tools"
                    className="absolute right-0 mt-2 w-60 rounded-2xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-elevated)] shadow-2xl p-2 z-40 space-y-1"
                  >
                    <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--ff-text-muted)]">
                      Secondary Views
                    </div>
                    {[
                      { id: 'overview', label: 'Command Center', icon: Sparkles },
                      { id: 'decisions', label: 'Decision Journal', icon: Brain },
                      { id: 'doomscroll', label: 'Self-Tax Jar', icon: Coins },
                      { id: 'lifegrid', label: 'Life in Weeks', icon: Compass },
                      { id: 'timecapsule', label: 'Time Capsule', icon: Mail },
                    ].map((tool) => {
                      const ToolIcon = tool.icon;
                      const active = activeProductivitySubTab === tool.id;
                      return (
                        <button
                          key={tool.id}
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setActiveProductivitySubTab(tool.id as typeof activeProductivitySubTab);
                            setDashboardToolsOpen(false);
                          }}
                          className={`cursor-pointer w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-semibold transition text-left ${
                            active
                              ? 'bg-[var(--ff-accent-soft)] text-[var(--ff-accent-text)]'
                              : 'text-[var(--ff-text-secondary)] hover:bg-[var(--ff-surface-muted)] hover:text-[var(--ff-text-primary)]'
                          }`}
                        >
                          <ToolIcon className="w-3.5 h-3.5 shrink-0" />
                          <span>{tool.label}</span>
                        </button>
                      );
                    })}

                    <div className="my-1 border-t border-[var(--ff-border-color)]/60" />
                    <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--ff-text-muted)]">
                      Utilities
                    </div>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        toggleCalmMode();
                        setDashboardToolsOpen(false);
                      }}
                      className="cursor-pointer w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-semibold text-[var(--ff-text-secondary)] hover:bg-[var(--ff-surface-muted)] hover:text-[var(--ff-text-primary)] transition"
                    >
                      <span className="flex items-center gap-2.5">
                        <Feather className="w-3.5 h-3.5 shrink-0" />
                        <span>Calm Mode</span>
                      </span>
                      <span className="text-[10px] font-bold text-[var(--ff-accent-text)]">
                        {calmMode ? 'ON' : 'OFF'}
                      </span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setDashboardToolsOpen(false);
                        setIsShortcutsOpen(true);
                      }}
                      className="cursor-pointer w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-semibold text-[var(--ff-text-secondary)] hover:bg-[var(--ff-surface-muted)] hover:text-[var(--ff-text-primary)] transition"
                    >
                      <Keyboard className="w-3.5 h-3.5 shrink-0" />
                      <span>Keyboard Shortcuts (?)</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setDashboardToolsOpen(false);
                        setIsReceiptModalOpen(true);
                      }}
                      className="cursor-pointer w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-semibold text-emerald-400 hover:bg-[var(--ff-surface-muted)] transition"
                    >
                      <Receipt className="w-3.5 h-3.5 shrink-0" />
                      <span>Story Card / Receipt</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Deterministic 'What Should I Do Now?' 1-Tap Recommender + 1-Click Workspace Modes */}
        {activeProductivitySubTab === 'overview' && (
          <NextBestActionBar
            tasks={tasks}
            exams={studyExams}
            revisions={studyRevisions}
            sessions={sessions}
            todayStr={todayStr}
            onLaunchFocus={handleStartQuickFocus}
            onNavigate={(tab) => setCurrentTab(tab)}
            onApplyWorkspaceMode={(mode: WorkspaceModeId) => {
              const preset = WORKSPACE_MODE_PRESETS[mode];
              setCalmMode(preset.enableCalmMode);
              try {
                localStorage.setItem('ff_dashboard_calm_mode_v1', preset.enableCalmMode ? '1' : '0');
              } catch {
                // ignore
              }
              void updateSettings({ dailyFocusGoalMinutes: preset.dailyFocusMinutes });
            }}
          />
        )}

        {/* Morning Briefing (hidden in Calm Mode) */}
        {activeProductivitySubTab === 'overview' && !calmMode && <MorningBriefingCard />}

        {/* SUBTAB VIEWS */}
        {activeProductivitySubTab === 'decisions' && <DecisionJournal />}
        {activeProductivitySubTab === 'doomscroll' && <DoomscrollTaxJar />}
        {activeProductivitySubTab === 'lifegrid' && <LifeInWeeksGrid />}
        {activeProductivitySubTab === 'timecapsule' && <TimeCapsuleView />}

        {activeProductivitySubTab === 'overview' && (
          <>
            {/* Customize, Horizon & Layout Presets Toolbar (hidden in Calm Mode) */}
        {!calmMode && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 p-2.5 rounded-2xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)]">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            {/* Timeframe Filter Pills */}
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--ff-text-muted)] select-none hidden sm:inline">
                Horizon
              </span>
              <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)]">
                {(['daily', 'weekly', 'monthly'] as const).map((tf) => {
                  const active = timeframe === tf;
                  return (
                    <button
                      key={tf}
                      type="button"
                      onClick={() => setTimeframe(tf)}
                      className="relative px-2.5 py-1 text-xs font-semibold rounded-lg capitalize transition-colors"
                      style={{
                        color: active ? 'var(--ff-accent-contrast)' : 'var(--ff-text-secondary)',
                      }}
                    >
                      {active && (
                        <motion.div
                          layoutId="dashboard-timeframe-pill"
                          className="absolute inset-0 rounded-lg pointer-events-none"
                          style={{ background: 'var(--ff-accent)' }}
                          transition={profile.spring}
                        />
                      )}
                      <span className="relative z-10">{tf}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="h-4 w-px bg-[var(--ff-border-color)] hidden md:block" />

            {/* Preset Layout Buttons */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--ff-text-muted)] select-none hidden sm:inline">
                Layout
              </span>
              <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)]">
                {(Object.keys(DASHBOARD_LAYOUT_PRESETS) as DashboardLayoutPreset[]).map(
                  (presetKey) => {
                    const active = layoutConfig.preset === presetKey;
                    return (
                      <button
                        key={presetKey}
                        type="button"
                        onClick={() => persistLayout(DASHBOARD_LAYOUT_PRESETS[presetKey].config)}
                        title={DASHBOARD_LAYOUT_PRESETS[presetKey].description}
                        className={`relative px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors ${
                          active
                            ? 'bg-[var(--ff-accent)] text-[var(--ff-accent-contrast)] font-bold'
                            : 'text-[var(--ff-text-secondary)] hover:text-[var(--ff-text-primary)]'
                        }`}
                      >
                        {DASHBOARD_LAYOUT_PRESETS[presetKey].label}
                      </button>
                    );
                  }
                )}
              </div>
            </div>
          </div>

          <ThemeButton
            variant={customizeMode ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setCustomizeMode((v) => !v)}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>{customizeMode ? 'Done Customizing' : 'Customize Widgets'}</span>
          </ThemeButton>
        </div>
        )}

        {/* Customize Drawer */}
        {!calmMode && customizeMode && (
          <ThemeCard className="space-y-3 border-[var(--ff-accent-border)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">
                  Customize Dashboard Layout
                </h3>
                <p className="text-xs text-[var(--ff-text-muted)]">
                  Drag cards below, reorder, toggle visibility, or adjust card width. Changes save automatically.
                </p>
              </div>
              <ThemeButton
                variant="ghost"
                size="sm"
                onClick={() => persistLayout(DASHBOARD_LAYOUT_PRESETS.executive.config)}
              >
                Reset Default
              </ThemeButton>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {layoutConfig.widgetOrder.map((id, index) => {
                const hidden = layoutConfig.hiddenWidgets.includes(id);
                const size = layoutConfig.widgetSizes[id] || 'standard';
                return (
                  <div
                    key={id}
                    draggable
                    onDragStart={() => setDraggedWidget(id)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (draggedWidget && draggedWidget !== id) {
                        moveWidget(draggedWidget, id);
                      }
                      setDraggedWidget(null);
                    }}
                    className="ff-surface-subtle p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs cursor-grab active:cursor-grabbing"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <GripVertical className="w-3.5 h-3.5 text-[var(--ff-text-muted)] shrink-0" />
                      <span
                        className={`font-semibold truncate ${
                          hidden
                            ? 'line-through text-[var(--ff-text-muted)]'
                            : 'text-[var(--ff-text-primary)]'
                        }`}
                      >
                        {DASHBOARD_WIDGET_LABELS[id]}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <select
                        value={size}
                        onChange={(e) => setWidgetSize(id, e.target.value as DashboardWidgetSize)}
                        className="ff-input px-1.5 py-1 text-[11px]"
                        aria-label={`Width for ${DASHBOARD_WIDGET_LABELS[id]}`}
                      >
                        <option value="compact">Half</option>
                        <option value="standard">Auto</option>
                        <option value="wide">Full</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => moveWidget(id, 'up')}
                        disabled={index === 0}
                        className="p-1 rounded hover:bg-[var(--ff-surface-hover)] disabled:opacity-30"
                        title="Move up"
                        aria-label={`Move ${DASHBOARD_WIDGET_LABELS[id]} up`}
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveWidget(id, 'down')}
                        disabled={index === layoutConfig.widgetOrder.length - 1}
                        className="p-1 rounded hover:bg-[var(--ff-surface-hover)] disabled:opacity-30"
                        title="Move down"
                        aria-label={`Move ${DASHBOARD_WIDGET_LABELS[id]} down`}
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleWidgetVisibility(id)}
                        className="p-1 rounded hover:bg-[var(--ff-surface-hover)]"
                        title={hidden ? 'Show widget' : 'Hide widget'}
                        aria-label={
                          hidden
                            ? `Show ${DASHBOARD_WIDGET_LABELS[id]}`
                            : `Hide ${DASHBOARD_WIDGET_LABELS[id]}`
                        }
                      >
                        {hidden ? (
                          <EyeOff className="w-3.5 h-3.5 text-[var(--ff-text-muted)]" />
                        ) : (
                          <Eye className="w-3.5 h-3.5 text-[var(--ff-accent-text)]" />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </ThemeCard>
        )}

        {/* Balanced 12-Column Responsive Widget Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {visibleWidgets.filter((id) => id !== 'clock_greeting').map((id) => (
            <div
              key={id}
              draggable={customizeMode}
              onDragStart={() => setDraggedWidget(id)}
              onDragOver={(e) => {
                if (customizeMode) e.preventDefault();
              }}
              onDrop={() => {
                if (customizeMode && draggedWidget && draggedWidget !== id) {
                  moveWidget(draggedWidget, id);
                }
                setDraggedWidget(null);
              }}
              className={`${gridSpans[id] || 'lg:col-span-12'} min-w-0 ${
                customizeMode
                  ? 'ring-1 ring-dashed ring-[var(--ff-accent-border)] rounded-2xl p-1 cursor-grab'
                  : ''
              }`}
            >
              {renderWidgetBody(id)}
            </div>
          ))}
        </div>
        {!calmMode && (
          <div className="space-y-4 pt-2">
            <NightShutdownAndJournalCard />
            <NinetyDayGoalRoadmapCard />
          </div>
        )}
          </>
        )}

        {/* Today's Focus Receipt Modal */}
        <FocusReceiptModal
          isOpen={isReceiptModalOpen}
          onClose={() => setIsReceiptModalOpen(false)}
          data={focusReceiptData}
        />

        {/* Global Keyboard Shortcuts Cheat-Sheet Modal */}
        <ShortcutCheatSheetModal
          isOpen={isShortcutsOpen}
          onClose={() => setIsShortcutsOpen(false)}
          onOpen={() => setIsShortcutsOpen(true)}
        />

        {/* Quick Daily Safe-to-Spend Limit Modal */}
        <ThemeModal
          isOpen={dailyLimitModalOpen}
          onClose={() => setDailyLimitModalOpen(false)}
          title="Daily Safe-to-Spend Limit"
          maxWidthClass="max-w-sm"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSaveDailyLimit();
            }}
            className="space-y-4"
          >
            <p className="text-xs text-[var(--ff-text-muted)] leading-relaxed">
              Set a fixed daily limit (e.g. 200) or leave blank / 0 to auto-calculate from your monthly budget.
            </p>

            <div className="space-y-1.5">
              <label
                htmlFor="quick-daily-limit-input"
                className="block text-xs font-semibold text-[var(--ff-text-secondary)]"
              >
                Daily Limit ({currency})
              </label>
              <ThemeInput
                id="quick-daily-limit-input"
                type="number"
                min="0"
                step="1"
                placeholder={dailyAllowanceTodayPaise > 0 ? `Auto (${Math.round(dailyAllowanceTodayPaise / 100)})` : 'e.g. 200'}
                value={dailyLimitDraft}
                onChange={(e) => setDailyLimitDraft(e.target.value)}
                className="text-sm font-mono font-bold"
                autoFocus
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {[150, 200, 300, 500].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setDailyLimitDraft(String(preset))}
                  className="px-2.5 py-1 rounded-lg text-xs font-mono font-semibold bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] text-[var(--ff-text-secondary)] hover:text-[var(--ff-accent-text)] hover:border-[var(--ff-accent-border)] transition-colors cursor-pointer"
                >
                  {formatCurrency(preset * 100, currency, { compact: true })}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setDailyLimitDraft('')}
                className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)] transition-colors cursor-pointer"
              >
                Auto (Monthly)
              </button>
            </div>

            <div className="space-y-2">
              <span className="block text-xs font-semibold text-[var(--ff-text-secondary)]">
                When daily limit is exceeded or unspent
              </span>
              {([
                {
                  id: 'next_day' as const,
                  title: 'Cut from Next Day (Two-way rollover)',
                  desc: 'Overspending deducts directly from tomorrow’s limit; unspent adds to tomorrow.',
                },
                {
                  id: 'monthly_pool' as const,
                  title: 'Cut from Monthly Total (Spread evenly)',
                  desc: 'Deducts from total remaining monthly money and spreads evenly across remaining days.',
                },
                {
                  id: 'none' as const,
                  title: 'Fixed Daily Only (No carry-over)',
                  desc: 'Resets to the exact same daily limit every morning.',
                },
              ]).map((opt) => {
                const active = dailyOverspendModeDraft === opt.id;
                return (
                  <label
                    key={opt.id}
                    className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition-colors ${
                      active
                        ? 'bg-[var(--ff-accent-soft)] border-[var(--ff-accent-border)]'
                        : 'bg-[var(--ff-surface-subtle)] border-[var(--ff-border-color)] hover:border-[var(--ff-accent-border)]'
                    }`}
                  >
                    <input
                      type="radio"
                      name="daily-overspend-mode"
                      checked={active}
                      onChange={() => setDailyOverspendModeDraft(opt.id)}
                      className="mt-0.5 text-[var(--ff-accent)]"
                    />
                    <span className="text-xs text-[var(--ff-text-secondary)] leading-snug">
                      <strong className="block text-[var(--ff-text-primary)]">{opt.title}</strong>
                      {opt.desc}
                    </span>
                  </label>
                );
              })}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--ff-border-color)]">
              <ThemeButton
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setDailyLimitModalOpen(false)}
                disabled={savingDailyLimit}
              >
                Cancel
              </ThemeButton>
              <ThemeButton
                type="submit"
                variant="primary"
                size="sm"
                loading={savingDailyLimit}
                loadingText="Saving..."
              >
                Save Limit
              </ThemeButton>
            </div>
          </form>
        </ThemeModal>
      </div>
    </SkeletonCrossfade>
  );
};
