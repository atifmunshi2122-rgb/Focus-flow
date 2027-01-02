/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState, Suspense, lazy } from 'react';
import { AppProvider, NavTab, useApp } from './context/AppContext.tsx';
import { Sidebar } from './components/layout/Sidebar.tsx';
import { Header } from './components/layout/Header.tsx';
import { ToastContainer } from './components/layout/ToastContainer.tsx';
import { FloatingMiniChat } from './components/social/FloatingMiniChat.tsx';
import { QuickActionModal, type QuickActionType } from './components/common/QuickActionModal.tsx';
import { QuickCaptureDrawer } from './components/common/QuickCaptureDrawer.tsx';
import { DynamicIslandPill } from './components/common/DynamicIslandPill.tsx';
import { DocumentPipMiniTimerHost } from './components/focus/DocumentPipMiniTimer.tsx';
import { CinemaZenOverlay } from './components/focus/CinemaZenOverlay.tsx';
import { FocusWellbeingMonitor } from './components/focus/FocusWellbeingMonitor.tsx';
import { CommandCenter } from './components/common/CommandCenter.tsx';
import { TrashRestoreModal } from './components/common/TrashRestoreModal.tsx';
import { ConfirmDialogModal } from './components/common/ConfirmDialogModal.tsx';
import { AuthRecoveryModal } from './components/common/AuthRecoveryModal.tsx';
import { KeyboardShortcutsModal } from './components/common/KeyboardShortcutsModal.tsx';
import { TabLoadingFallback } from './components/common/TabLoadingFallback.tsx';
import { LazyChunkErrorBoundary } from './components/common/LazyChunkErrorBoundary.tsx';
import { StagingConfigurationFallback } from './components/common/StagingConfigurationFallback.tsx';
import { configurationError } from './lib/firebase.ts';
import { UnifiedDashboard } from './components/dashboard/UnifiedDashboard.tsx';
import { PomodoroTimer } from './components/focus/PomodoroTimer.tsx';
import { getStyleDefinition } from './theme/stylesRegistry.ts';
import { ThemeButton } from './components/ui/ThemePrimitives.tsx';
import { FocusFlowLoader } from './components/ui/FocusFlowLoader.tsx';
import {
  markRouteSwitchComplete,
  markRouteSwitchStart,
  prefetchCoreRoutesOnIdle,
  prefetchRouteChunk,
} from './lib/routePrefetcher.ts';
import { loadWorkspaceMode } from './lib/workspaceModes.ts';
import { applyAccessibilityPrefsToDom, loadAccessibilityPrefs } from './lib/accessibilityPreferences.ts';
import { MotionPage } from './components/ui/MotionPrimitives.tsx';
import { MOTION_EASING, MOTION_DURATION, getIntensityFactor, getThemeMotionProfile } from './theme/motionTokens.ts';
import { haptics } from './lib/haptics.ts';
import { syncLiveTabTimerChrome } from './lib/tabTitleFavicon.ts';
import { acquireScreenWakeLock, releaseScreenWakeLock } from './lib/wakeLock.ts';
import { api } from './lib/api.ts';
import { getTodayDateString } from './lib/dateTime.ts';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { FocusFlowLoginPage, FocusFlowIdReadyScreen } from './components/auth/FocusFlowLoginPage.tsx';
import { LegalPagesView, type LegalPageSlug } from './components/legal/LegalPagesView.tsx';
import { ParentConsentApprovalView } from './components/legal/ParentConsentApprovalView.tsx';
import { CookieConsentBanner } from './components/legal/CookieConsentBanner.tsx';
import { PublicLegalFooter } from './components/legal/PublicLegalFooter.tsx';
import { CameraWorkoutFullBodyPreview } from './components/fitness/system/CameraWorkoutFullBodyPreview.tsx';
import {
  GAME_MODE_EVENT,
  loadGameModeSettings,
  type GameModeSettings,
} from './features/gamification/gameMode/gameModeStore.ts';
import { retryPendingProgressionEvents } from './features/gamification/progressionDispatcher.ts';

// Resilient lazy loader: retries once after a short backoff on transient chunk/module fetch errors
function lazyWithRetry<T extends React.ComponentType<any>>(
  loader: () => Promise<{ default: T }>
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    try {
      return await loader();
    } catch (err) {
      await new Promise((resolve) => setTimeout(resolve, 400));
      return await loader();
    }
  });
}

// Lazy-loaded tab components (loaded on-demand to optimize initial bundle size)
const RealClock = lazyWithRetry(() => import('./components/focus/RealClock.tsx').then((m) => ({ default: m.RealClock })));
const FocusAnalytics = lazyWithRetry(() => import('./components/focus/FocusAnalytics.tsx').then((m) => ({ default: m.FocusAnalytics })));
const DailyMissionBoard = lazyWithRetry(() => import('./features/dailyMissionEngine/components/DailyMissionBoard.tsx').then((m) => ({ default: m.DailyMissionBoard })));
const TaskManager = lazyWithRetry(() => import('./components/tasks/TaskManager.tsx').then((m) => ({ default: m.TaskManager })));
const HabitTrackerView = lazyWithRetry(() => import('./components/focus/HabitTrackerView.tsx').then((m) => ({ default: m.HabitTrackerView })));
const FitnessHubView = lazyWithRetry(() => import('./components/fitness/FitnessHubView.tsx').then((m) => ({ default: m.FitnessHubView })));
const PersonalDiaryView = lazyWithRetry(() => import('./components/diary/PersonalDiaryView.tsx').then((m) => ({ default: m.PersonalDiaryView })));
const PersonalEnvironmentStudio = lazyWithRetry(() => import('./components/environment-studio/PersonalEnvironmentStudio.tsx').then((m) => ({ default: m.PersonalEnvironmentStudio })));
const OpportunityOSView = lazyWithRetry(() => import('./components/opportunity/OpportunityOSView.tsx').then((m) => ({ default: m.OpportunityOSView })));
const MistakeMemoryView = lazyWithRetry(() => import('./components/mistake-memory/MistakeMemoryView.tsx').then((m) => ({ default: m.MistakeMemoryView })));
const PersonalMemoryOSView = lazyWithRetry(() => import('./features/personal-memory/components/PersonalMemoryOSView.tsx').then((m) => ({ default: m.PersonalMemoryOSView })));
import { AI_FEATURES_ENABLED } from './config/aiFeatureFlag.ts';
import { AiTemporarilyLockedScreen } from './components/intelligence/AiTemporarilyLockedScreen.tsx';
const SonGeminiDashboard = lazyWithRetry(() => import('./features/son-gemini/components/SonGeminiDashboard.tsx').then((m) => ({ default: m.SonGeminiDashboard })));
const AiCommandCenter = lazyWithRetry(() => import('./components/intelligence/AiCommandCenter.tsx').then((m) => ({ default: m.AiCommandCenter })));
const FinanceOverview = lazyWithRetry(() => import('./components/finance/FinanceOverview.tsx').then((m) => ({ default: m.FinanceOverview })));
const MonthlyAllowanceView = lazyWithRetry(() => import('./components/finance/MonthlyAllowanceView.tsx').then((m) => ({ default: m.MonthlyAllowanceView })));
const BillsTracker = lazyWithRetry(() => import('./components/finance/BillsTracker.tsx').then((m) => ({ default: m.BillsTracker })));
const TransactionsLedger = lazyWithRetry(() => import('./components/finance/TransactionsLedger.tsx').then((m) => ({ default: m.TransactionsLedger })));
const EnvelopeBudgetManager = lazyWithRetry(() => import('./components/finance/EnvelopeBudgetManager.tsx').then((m) => ({ default: m.EnvelopeBudgetManager })));
const SubscriptionManager = lazyWithRetry(() => import('./components/finance/SubscriptionManager.tsx').then((m) => ({ default: m.SubscriptionManager })));
const JointVaultsView = lazyWithRetry(() => import('./components/finance/JointVaultsView.tsx').then((m) => ({ default: m.JointVaultsView })));
const StudyView = lazyWithRetry(() => import('./components/study/StudyView.tsx').then((m) => ({ default: m.StudyView })));
const StudyLeaderboardView = lazyWithRetry(() => import('./components/study/StudyLeaderboardView.tsx').then((m) => ({ default: m.StudyLeaderboardView })));
const GamificationHubView = lazyWithRetry(() => import('./components/gamification/GamificationHubView.tsx').then((m) => ({ default: m.GamificationHubView })));
const HunterSystemView = lazyWithRetry(() => import('./components/gamification/HunterSystemView.tsx').then((m) => ({ default: m.HunterSystemView })));
const AchievementPassportModuleView = lazyWithRetry(() => import('./components/gamification/AchievementPassportModuleView.tsx').then((m) => ({ default: m.AchievementPassportModuleView })));
const PublicAchievementPassportView = lazyWithRetry(() => import('./components/gamification/PublicAchievementPassportView.tsx').then((m) => ({ default: m.PublicAchievementPassportView })));
const SystemToastHost = lazyWithRetry(() => import('./features/gamification/gameMode/SystemToastHost.tsx').then((m) => ({ default: m.SystemToastHost })));
const FocusAuraOverlay = lazyWithRetry(() => import('./features/gamification/gameMode/FocusAuraOverlay.tsx').then((m) => ({ default: m.FocusAuraOverlay })));
const SystemQuestPopup = lazyWithRetry(() => import('./features/gamification/systemPopup/SystemQuestPopup.tsx').then((m) => ({ default: m.SystemQuestPopup })));
const SocialHubView = lazyWithRetry(() => import('./components/social/SocialHubView.tsx').then((m) => ({ default: m.SocialHubView })));
const SmartPlannerHubView = lazyWithRetry(() => import('./components/planner/SmartPlannerHubView.tsx').then((m) => ({ default: m.SmartPlannerHubView })));
const MyHomeView = lazyWithRetry(() => import('./components/home/MyHomeView.tsx').then((m) => ({ default: m.MyHomeView })));
const AvatarStudioView = lazyWithRetry(() => import('./components/avatar/AvatarStudioView.tsx').then((m) => ({ default: m.AvatarStudioView })));
const AvatarQAView = import.meta.env.DEV
  ? lazyWithRetry(() => import('./components/avatar/AvatarQAView.tsx').then((m) => ({ default: m.AvatarQAView })))
  : null;
import { ExtensionGoogleAuthView } from './components/focus/ExtensionGoogleAuthView.tsx';
const DigitalWellbeingModuleView = lazyWithRetry(() => import('./components/focus/DigitalWellbeingModuleView.tsx').then((m) => ({ default: m.DigitalWellbeingModuleView })));
const AnalyticsReportsView = lazyWithRetry(() => import('./components/analytics/AnalyticsReportsView.tsx').then((m) => ({ default: m.AnalyticsReportsView })));
const ExportCenterView = lazyWithRetry(() => import('./components/export/ExportCenterView.tsx').then((m) => ({ default: m.ExportCenterView })));
const ProductivityCalendar = lazyWithRetry(() => import('./components/calendar/ProductivityCalendar.tsx').then((m) => ({ default: m.ProductivityCalendar })));
const DailyTimeBlockPlanner = lazyWithRetry(() => import('./components/focus/DailyTimeBlockPlanner.tsx').then((m) => ({ default: m.DailyTimeBlockPlanner })));
const SettingsView = lazyWithRetry(() => import('./components/settings/SettingsView.tsx').then((m) => ({ default: m.SettingsView })));
const DataRecoveryCenter = lazyWithRetry(() => import('./components/settings/DataRecoveryCenter.tsx').then((m) => ({ default: m.DataRecoveryCenter })));
const SheetHubView = lazyWithRetry(() => import('./components/sheets-hub/SheetHubView.tsx').then((m) => ({ default: m.SheetHubView })));
const CareerOsView = lazyWithRetry(() => import('./components/career/CareerOsView.tsx').then((m) => ({ default: m.CareerOsView })));
import {
  Banknote,
  Briefcase,
  Check,
  Eye,
  X,
  LayoutDashboard,
  Timer,
  CheckSquare,
  Wallet,
  Settings,
  MoreHorizontal,
  GraduationCap,
  Trophy,
  Flame,
  Calendar,
  Clock,
  ReceiptText,
  CreditCard,
  Layers,
  Brain,
  BookmarkCheck,
  Compass,
  Repeat,
  Heart,
  BarChart3,
  Download,
  FileSpreadsheet,
  ShieldAlert,
  ShieldCheck,
  QrCode,
  LogOut,
  Users,
  Sparkles,
  Home,
  Dumbbell,
  BookOpen,
} from 'lucide-react';

import {
  PRIMARY_MOBILE_TABS,
  getMobileMoreSections,
  getNavigationItem,
  getVisibleNavigationItems,
} from './config/navigationConfig.ts';
import { NAV_ICON_MAP } from './config/navigationIcons.ts';

const MOBILE_MORE_SECTIONS = getMobileMoreSections();

const MOBILE_ACTIVE_TAB_META: Record<string, { label: string; icon: React.ComponentType<{ className?: string }> }> =
  Object.fromEntries(
    getVisibleNavigationItems().map((item) => [
      item.id,
      { label: item.shortLabel, icon: NAV_ICON_MAP[item.iconKey] },
    ])
  );

const MainContent: React.FC = () => {
  const {
    currentTab,
    setCurrentTab,
    settings,
    setCommandCenterOpen,
    effectiveThemeConfig,
    isFullAppPreview,
    previewThemeConfig,
    applyThemeConfig,
    stopFullAppPreview,
    resolvedThemeMode,
    privacyBlur,
    togglePrivacyBlur,
    confirmDialogState,
    resolveConfirmDialog,
    authStatus,
    authError,
    clearAuthError,
    isAuthenticated,
    pendingFocusFlowIdOnboarding,
    dismissFocusFlowIdOnboarding,
    guestModeEntered,
    exitGuestModeToLogin,
    firebaseUser,
    user,
    isSigningIn,
    signInWithGoogle,
    signOutGoogle,
    authorizeGoogleSheets,
    authorizeSheetHubReadOnly,
    isRunning,
    timeLeft,
    totalDuration,
    stopwatchElapsed,
    timerEngine,
    timerMode,
    startTimer,
    pauseTimer,
    triggerRefresh,
    showToast,
    keyboardShortcutsGuideOpen,
    setKeyboardShortcutsGuideOpen,
    quickActionInitialType,
    setQuickActionInitialType,
  } = useApp();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [quickActionOpen, setQuickActionOpen] = useState(false);
  const [quickCaptureOpen, setQuickCaptureOpen] = useState(false);
  const [quickActionInitialDate, setQuickActionInitialDate] = useState<string | undefined>(undefined);
  const [quickActionContext, setQuickActionContext] = useState<'global' | 'finance' | 'calendar'>('global');
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const mobileMoreDrawerRef = useRef<HTMLDivElement | null>(null);
  const mobileMorePreviousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (mobileMoreOpen) {
      mobileMorePreviousFocusRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const rafId = window.requestAnimationFrame(() => {
        const container = mobileMoreDrawerRef.current;
        if (!container) return;
        const focusable = container.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (focusable.length > 0) {
          focusable[0].focus();
        } else {
          container.focus();
        }
      });

      const handleTrapKeyDown = (e: KeyboardEvent) => {
        if (e.key !== 'Tab') return;
        const container = mobileMoreDrawerRef.current;
        if (!container) return;
        const focusable = Array.from(
          container.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        ).filter((el) => el.offsetParent !== null);
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey) {
          if (document.activeElement === first || !container.contains(document.activeElement)) {
            e.preventDefault();
            last.focus();
          }
        } else if (document.activeElement === last || !container.contains(document.activeElement)) {
          e.preventDefault();
          first.focus();
        }
      };

      document.addEventListener('keydown', handleTrapKeyDown);
      return () => {
        window.cancelAnimationFrame(rafId);
        document.removeEventListener('keydown', handleTrapKeyDown);
      };
    }

    const prev = mobileMorePreviousFocusRef.current;
    if (prev && prev.isConnected) {
      prev.focus();
    }
    mobileMorePreviousFocusRef.current = null;
  }, [mobileMoreOpen]);
  const [guestBannerDismissed, setGuestBannerDismissed] = useState(false);
  const gameModeUid = firebaseUser?.uid || user?.id || 'usr_guest';
  const [gameModeEnabled, setGameModeEnabled] = useState(() =>
    loadGameModeSettings(gameModeUid).gameModeEnabled
  );

  useEffect(() => {
    setGameModeEnabled(loadGameModeSettings(gameModeUid).gameModeEnabled);
    const onGm = (e: Event) => {
      const detail = (e as CustomEvent<GameModeSettings>).detail;
      if (detail) setGameModeEnabled(detail.gameModeEnabled);
    };
    window.addEventListener(GAME_MODE_EVENT, onGm);
    return () => window.removeEventListener(GAME_MODE_EVENT, onGm);
  }, [gameModeUid]);

  // Flush queued Study RPG / Hunter progression retries on app boot & network reconnect
  useEffect(() => {
    const activeUid = firebaseUser?.uid || user?.id;
    if (!activeUid) return;
    void retryPendingProgressionEvents(activeUid);
    const onOnline = () => {
      void retryPendingProgressionEvents(activeUid);
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [firebaseUser?.uid, user?.id]);

  const handleOpenQuickAction = (
    initialType?: QuickActionType | string,
    initialDate?: string,
    context: 'global' | 'finance' | 'calendar' = 'global'
  ) => {
    setQuickActionContext(context);
    if (
      initialType === 'expense' ||
      initialType === 'income' ||
      initialType === 'task' ||
      initialType === 'bill' ||
      initialType === 'habit' ||
      initialType === 'envelope' ||
      initialType === 'goal'
    ) {
      setQuickActionInitialType(initialType);
    } else {
      setQuickActionInitialType(context === 'finance' ? 'expense' : 'task');
    }
    setQuickActionInitialDate(initialDate);
    setQuickActionOpen(true);
  };

  // Handle PWA Home-Screen Shortcuts (?shortcut=...), Push Notification Deep Links (?tab=...&nid=...), & Share Target
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const sc = params.get('shortcut');
    const pushTab = params.get('tab');
    const pushNid = params.get('nid');
    const pushAction = params.get('action');
    const shareTitle = params.get('share_title');
    const shareText = params.get('share_text');
    const shareUrl = params.get('share_url');

    let dirty = false;
    if (pushTab) {
      dirty = true;
      setCurrentTab(pushTab as Parameters<typeof setCurrentTab>[0]);
      params.delete('tab');
      params.delete('ref');
    }
    if (pushNid) {
      dirty = true;
      params.delete('nid');
      params.delete('action');
      void import('./lib/firebase.ts')
        .then(({ getFirebaseIdToken }) => getFirebaseIdToken())
        .then((idToken) => {
          if (!idToken) return;
          if (pushAction === 'snooze_30m') {
            return fetch(`/api/notifications/${encodeURIComponent(pushNid)}/snooze`, {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${idToken}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({ option: '30m' }),
            });
          }
          return fetch(`/api/notifications/${encodeURIComponent(pushNid)}/open`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${idToken}` },
          });
        })
        .catch(() => {});
    }
    if (sc) {
      dirty = true;
      if (sc === 'focus') {
        setCurrentTab('focus');
        if (!isRunning) startTimer();
      } else if (sc === 'expense') {
        setCurrentTab('finance');
        handleOpenQuickAction('expense', undefined, 'finance');
      } else if (sc === 'task') {
        setCurrentTab('tasks');
        handleOpenQuickAction('task', undefined, 'global');
      } else if (sc === 'study') {
        setCurrentTab('study');
      }
      params.delete('shortcut');
    }

    if (shareTitle || shareText || shareUrl) {
      dirty = true;
      const combinedTitle = (shareTitle || shareText || shareUrl || 'Shared Item').trim().slice(0, 140);
      const combinedDesc = [shareText, shareUrl].filter(Boolean).join(' — ').trim();
      setCurrentTab('tasks');
      void api
        .createTask({
          title: combinedTitle,
          description: combinedDesc || 'Captured via PWA Share Sheet',
          priority: 'medium',
          estimatedPomodoros: 1,
          dueDate: getTodayDateString(),
        })
        .then(() => {
          triggerRefresh();
          showToast(`Saved shared item: "${combinedTitle}"`, 'success');
        })
        .catch(() => showToast('Could not save shared item', 'error'));
      params.delete('share_title');
      params.delete('share_text');
      params.delete('share_url');
    }

    if (dirty) {
      const cleanUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', cleanUrl);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Live Browser Tab Title & Dynamic SVG Progress-Ring Favicon while timer is active/paused
  useEffect(() => {
    const isPaused =
      !isRunning &&
      (timerEngine === 'stopwatch'
        ? stopwatchElapsed > 0
        : timeLeft < totalDuration && timeLeft > 0);
    const secondsDisplay = timerEngine === 'stopwatch' ? stopwatchElapsed : timeLeft;
    const modeLabel =
      timerEngine === 'stopwatch'
        ? 'Stopwatch'
        : timerEngine === 'countdown'
          ? 'Countdown'
          : timerMode === 'work'
            ? 'Focus'
            : 'Break';
    syncLiveTabTimerChrome({
      isRunning,
      isPaused,
      secondsDisplay,
      totalDuration,
      modeLabel,
      isBreak: timerEngine === 'pomodoro' && timerMode !== 'work',
      isStopwatch: timerEngine === 'stopwatch',
    });
  }, [isRunning, timeLeft, totalDuration, stopwatchElapsed, timerEngine, timerMode]);

  // Screen Wake Lock during active focus sessions (prevents phone/laptop sleep)
  useEffect(() => {
    if (!isRunning) {
      void releaseScreenWakeLock();
      return;
    }
    void acquireScreenWakeLock();
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && isRunning) {
        void acquireScreenWakeLock();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      void releaseScreenWakeLock();
    };
  }, [isRunning]);

  // Linear / Stripe Live Cursor Spotlight Glow on .ff-card (desktop fine-pointer only)
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
      return;
    }
    let rafId = 0;
    let lastEvent: PointerEvent | null = null;
    const updateSpot = () => {
      rafId = 0;
      if (!lastEvent) return;
      const target = lastEvent.target as HTMLElement | null;
      const card = target?.closest?.('.ff-card') as HTMLElement | null;
      if (!card) return;
      const rect = card.getBoundingClientRect();
      card.style.setProperty('--ff-spot-x', `${Math.round(lastEvent.clientX - rect.left)}px`);
      card.style.setProperty('--ff-spot-y', `${Math.round(lastEvent.clientY - rect.top)}px`);
    };
    const onPointerMove = (e: PointerEvent) => {
      lastEvent = e;
      if (!rafId) rafId = window.requestAnimationFrame(updateSpot);
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  // 5-Minute Idle Privacy Auto-Blur when viewing Finance tabs
  useEffect(() => {
    const isFinanceTab = ['finance', 'allowance', 'transactions', 'bills', 'envelopes', 'subscriptions', 'vaults'].includes(
      currentTab
    );
    if (!isFinanceTab || privacyBlur) return;
    let idleTimer: ReturnType<typeof setTimeout> | null = null;
    const resetTimer = () => {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        togglePrivacyBlur();
        showToast('Privacy Blur auto-enabled after 5m idle on Finance', 'info');
      }, 5 * 60 * 1000);
    };
    resetTimer();
    const events: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'scroll'];
    events.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }));
    return () => {
      if (idleTimer) clearTimeout(idleTimer);
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
    };
  }, [currentTab, privacyBlur, togglePrivacyBlur, showToast]);

  // Global keyboard shortcuts (Cmd/Ctrl + K, Alt + 1..8, Quick Actions N, E, I, F, ?)
  useEffect(() => {
    const enabled = settings?.keyboardShortcutsEnabled ?? true;
    const isFormElement = (element: Element | null): boolean => {
      if (!element) return false;
      const tag = element.tagName.toLowerCase();
      return (
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        (element as HTMLElement).isContentEditable
      );
    };

    let gChordActive = false;
    let gChordTimer: ReturnType<typeof setTimeout> | null = null;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (mobileMoreOpen) {
          setMobileMoreOpen(false);
          return;
        }
        if (mobileOpen) {
          setMobileOpen(false);
          return;
        }
      }

      if (!enabled) return;

      // Cmd/Ctrl + K opens command palette from anywhere
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandCenterOpen(true);
        return;
      }

      // Option/Alt + N (uses e.code so macOS Option+N dead-key '˜' still triggers cleanly)
      if (e.altKey && !e.metaKey && !e.ctrlKey && (e.code === 'KeyN' || e.key.toLowerCase() === 'n')) {
        e.preventDefault();
        setQuickCaptureOpen((prev) => !prev);
        return;
      }

      // Alt + 1..9/0, Alt+O, Alt+L, Alt+H, Alt+C, Alt+B, Alt+E, Alt+S, Alt+R
      // Check e.code first so macOS Option+key special characters (¡, ç, ˚, etc.) still match.
      if (e.altKey && !e.metaKey && !e.ctrlKey) {
        const codeMap: Record<string, NavTab> = {
          Digit1: 'dashboard',
          Digit2: 'focus',
          Digit3: 'tasks',
          Digit4: 'finance',
          Digit5: 'transactions',
          Digit6: 'bills',
          Digit7: 'analytics',
          Digit8: 'settings',
          Digit9: 'study',
          Digit0: 'clock',
          KeyO: 'study',
          KeyL: 'leaderboard',
          KeyH: 'habits',
          KeyC: 'calendar',
          KeyB: 'timeblocks',
          KeyE: 'envelopes',
          KeyS: 'subscriptions',
          KeyR: 'recovery',
        };
        const keyMap: Record<string, NavTab> = {
          '1': 'dashboard',
          '2': 'focus',
          '3': 'tasks',
          '4': 'finance',
          '5': 'transactions',
          '6': 'bills',
          '7': 'analytics',
          '8': 'settings',
          '9': 'study',
          '0': 'clock',
          o: 'study',
          l: 'leaderboard',
          h: 'habits',
          c: 'calendar',
          b: 'timeblocks',
          e: 'envelopes',
          s: 'subscriptions',
          r: 'recovery',
        };
        const target = codeMap[e.code] ?? keyMap[e.key.toLowerCase()];
        if (target) {
          e.preventDefault();
          setCurrentTab(target);
          return;
        }
      }

      // If user is currently typing in an input field or an overlay modal/drawer is open, do not trigger single-key shortcuts
      if (
        isFormElement(document.activeElement) ||
        quickActionOpen ||
        quickCaptureOpen ||
        keyboardShortcutsGuideOpen ||
        confirmDialogState?.isOpen ||
        mobileMoreOpen ||
        mobileOpen
      ) {
        return;
      }

      // Linear-Style 'G' + Key Chord Navigation (G then D/F/T/S/W/C/H/A/E)
      if (!e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        const lowerKey = e.key.toLowerCase();
        if (gChordActive) {
          gChordActive = false;
          if (gChordTimer) clearTimeout(gChordTimer);
          const chordMap: Record<string, NavTab> = {
            d: 'dashboard',
            f: 'focus',
            t: 'tasks',
            s: 'study',
            w: 'finance',
            c: 'calendar',
            h: 'habits',
            a: 'analytics',
            e: 'exports',
          };
          const dest = chordMap[lowerKey];
          if (dest) {
            e.preventDefault();
            setCurrentTab(dest);
            return;
          }
        } else if (lowerKey === 'g') {
          gChordActive = true;
          if (gChordTimer) clearTimeout(gChordTimer);
          gChordTimer = setTimeout(() => {
            gChordActive = false;
          }, 1100);
          return;
        }
      }

      // Standalone single-key shortcuts
      if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        if (e.key === '?' || (e.shiftKey && e.key === '/')) {
          e.preventDefault();
          setKeyboardShortcutsGuideOpen(true);
        } else if (e.shiftKey && (e.code === 'KeyH' || e.key.toLowerCase() === 'h')) {
          e.preventDefault();
          togglePrivacyBlur();
          showToast(privacyBlur ? 'Privacy Blur OFF' : 'Privacy Blur ON (Shift+H)', 'info');
        } else if (!e.shiftKey && e.key.toLowerCase() === 'n') {
          e.preventDefault();
          setQuickActionInitialType('task');
          setQuickActionOpen(true);
        } else if (!e.shiftKey && e.key.toLowerCase() === 'e') {
          e.preventDefault();
          setQuickActionInitialType('expense');
          setQuickActionOpen(true);
        } else if (!e.shiftKey && e.key.toLowerCase() === 'i') {
          e.preventDefault();
          setQuickActionInitialType('income');
          setQuickActionOpen(true);
        } else if (!e.shiftKey && e.key.toLowerCase() === 'f') {
          e.preventDefault();
          if (isRunning) {
            pauseTimer();
            showToast('Focus timer paused', 'info');
          } else {
            startTimer();
            showToast('Focus timer started', 'info');
          }
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      if (gChordTimer) clearTimeout(gChordTimer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [
    settings?.keyboardShortcutsEnabled,
    setCommandCenterOpen,
    setCurrentTab,
    isRunning,
    startTimer,
    pauseTimer,
    showToast,
    setKeyboardShortcutsGuideOpen,
    setQuickActionInitialType,
    mobileMoreOpen,
    mobileOpen,
    privacyBlur,
    togglePrivacyBlur,
    quickActionOpen,
    quickCaptureOpen,
    keyboardShortcutsGuideOpen,
    confirmDialogState?.isOpen,
  ]);

  // Lock background page scroll while any mobile navigation drawer is open
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (!mobileMoreOpen && !mobileOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [mobileMoreOpen, mobileOpen]);

  const mainRef = React.useRef<HTMLElement | null>(null);

  // Reset scroll position when switching views/tabs
  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
    if (mainRef.current) {
      mainRef.current.scrollTop = 0;
    }
  }, [currentTab]);

  // Apply persisted accessibility preferences & idle-prefetch core route chunks
  const [a11yPrefs, setA11yPrefs] = useState(() => loadAccessibilityPrefs());
  useEffect(() => {
    const initial = loadAccessibilityPrefs();
    setA11yPrefs(initial);
    applyAccessibilityPrefsToDom(initial);
    const onA11yChange = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      setA11yPrefs(detail || loadAccessibilityPrefs());
    };
    window.addEventListener('ff:a11y-changed', onA11yChange);
    const activeMode = loadWorkspaceMode(firebaseUser?.uid || user?.id || 'usr_guest');
    const cleanupPrefetch = prefetchCoreRoutesOnIdle([], activeMode);
    return () => {
      window.removeEventListener('ff:a11y-changed', onA11yChange);
      cleanupPrefetch();
    };
  }, [firebaseUser?.uid, user?.id]);

  // Lightweight route-switch timing instrumentation
  useEffect(() => {
    markRouteSwitchStart(currentTab);
    const rafId = window.requestAnimationFrame(() => {
      markRouteSwitchComplete(currentTab);
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [currentTab]);

  // PWA Service Worker Update Banner detection
  const [waitingSw, setWaitingSw] = useState<ServiceWorker | null>(null);
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
    let refreshing = false;
    const onControllerChange = () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);

    let cleanupReg: (() => void) | undefined;
    void navigator.serviceWorker.getRegistration().then((reg) => {
      if (!reg) return;
      if (reg.waiting) {
        setWaitingSw(reg.waiting);
      }
      const onUpdateFound = () => {
        const installing = reg.installing;
        if (!installing) return;
        const onStateChange = () => {
          if (installing.state === 'installed' && navigator.serviceWorker.controller) {
            setWaitingSw(installing);
          }
        };
        installing.addEventListener('statechange', onStateChange);
      };
      reg.addEventListener('updatefound', onUpdateFound);
      cleanupReg = () => reg.removeEventListener('updatefound', onUpdateFound);
    });

    return () => {
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      cleanupReg?.();
    };
  }, []);

  // Authenticated welcome pill (shown briefly ONLY after verified sign-in transition)
  const prevAuthStatusRef = useRef(authStatus);
  const [showAuthWelcome, setShowAuthWelcome] = useState(false);
  useEffect(() => {
    const prev = prevAuthStatusRef.current;
    prevAuthStatusRef.current = authStatus;
    if (prev === 'guest' && authStatus === 'authenticated' && isAuthenticated) {
      setShowAuthWelcome(true);
      const t = window.setTimeout(() => setShowAuthWelcome(false), 3200);
      return () => window.clearTimeout(t);
    }
    if (authStatus !== 'authenticated') {
      setShowAuthWelcome(false);
    }
  }, [authStatus, isAuthenticated]);

  const previewStyleName = previewThemeConfig
    ? getStyleDefinition(previewThemeConfig.styleId).name
    : '';
  const motionFactor = getIntensityFactor(effectiveThemeConfig.animationIntensity);
  const motionProfile = getThemeMotionProfile(
    effectiveThemeConfig.styleId,
    effectiveThemeConfig.animationIntensity,
    motionFactor === 0
  );

  if (authStatus === 'loading') {
    return <FocusFlowLoader />;
  }

  if (authStatus === 'guest' && !guestModeEntered) {
    return (
      <>
        <FocusFlowLoginPage />
        <ToastContainer />
        <AuthRecoveryModal
          diagnostic={authError}
          isRetrying={isSigningIn}
          onRetry={() => void signInWithGoogle()}
          onClose={clearAuthError}
        />
      </>
    );
  }

  if (isAuthenticated && pendingFocusFlowIdOnboarding) {
    return (
      <>
        <FocusFlowIdReadyScreen
          focusFlowId={pendingFocusFlowIdOnboarding}
          onContinue={dismissFocusFlowIdOnboarding}
        />
        <ToastContainer />
      </>
    );
  }

  return (
    <MotionConfig
      reducedMotion={
        effectiveThemeConfig.animationIntensity === 'none' || a11yPrefs.reducedMotionOverride
          ? 'always'
          : 'user'
      }
    >
      <a
        href="#ff-main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[200] focus:px-3 focus:py-2 focus:rounded-lg focus:bg-[var(--ff-accent)] focus:text-slate-950 focus:font-semibold"
      >
        Skip to main content
      </a>
      <div className="ff-app-shell flex flex-col lg:flex-row">
      {/* Ambient / Atmospheric Layer for Glassmorphism, Cyberpunk & Aurora */}
      <div className="ff-ambient-layer" aria-hidden="true" />
      {/* Ultra-Fine Matte Film Grain Overlay */}
      <div className="ff-grain-overlay" aria-hidden="true" />

      {showAuthWelcome && isAuthenticated && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-[120] flex items-center gap-3 rounded-2xl border border-[#22D3EE]/30 bg-[#0B1020]/90 px-4 py-2.5 text-xs text-[#F8FAFC] shadow-[0_18px_48px_-14px_rgba(0,0,0,0.85)] backdrop-blur-xl"
        >
          {(firebaseUser?.photoURL || user?.avatarUrl) ? (
            <img
              src={firebaseUser?.photoURL || user?.avatarUrl || ''}
              alt=""
              className="h-7 w-7 rounded-full object-cover ring-1 ring-[#22D3EE]/50"
            />
          ) : (
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-[#8B5CF6] to-[#22D3EE] text-[11px] font-bold text-white">
              {(firebaseUser?.displayName || user?.name || 'F').slice(0, 1).toUpperCase()}
            </span>
          )}
          <div>
            <div className="font-semibold">
              Welcome back, {firebaseUser?.displayName || user?.name || 'FocusFlow Member'}
            </div>
            <div className="text-[11px] text-[#94A3B8]">Your workspace is synced and ready.</div>
          </div>
          <button
            type="button"
            onClick={() => setShowAuthWelcome(false)}
            aria-label="Dismiss welcome message"
            className="ml-1 rounded-lg px-1.5 py-0.5 text-[#94A3B8] hover:text-white"
          >
            ×
          </button>
        </div>
      )}

      {/* Sidebar */}
      <Sidebar
        collapsed={collapsed}
        setCollapsed={setCollapsed}
        mobileOpen={mobileOpen}
        setMobileOpen={setMobileOpen}
      />

      {/* Main Viewport */}
      <div className="relative z-10 flex-1 flex flex-col min-w-0 min-h-screen overflow-x-hidden">
        {/* Top Header */}
        <Header
          onOpenMobileMenu={() => {
            setMobileMoreOpen(false);
            setMobileOpen(true);
          }}
          onOpenQuickAction={(type) => handleOpenQuickAction(type, undefined, 'global')}
          onOpenQuickCapture={() => setQuickCaptureOpen(true)}
        />

        {/* Viewport Content Area (scales back cleanly without breaking fixed mobile nav/sheets) */}
        <main
          ref={mainRef}
          data-privacy-finance={
            ['finance', 'allowance', 'transactions', 'bills', 'envelopes', 'subscriptions', 'vaults'].includes(currentTab)
              ? 'true'
              : undefined
          }
          className={`ff-viewport-shell flex-1 px-3 py-3.5 sm:p-6 lg:p-8 w-full max-w-[1920px] mx-auto min-w-0 pb-[calc(8.5rem+env(safe-area-inset-bottom))] lg:pb-24 ${mobileMoreOpen ? 'ff-depth-scaled' : ''}`}
          style={{ paddingBottom: isFullAppPreview ? '8.5rem' : undefined }}
        >
          {!isAuthenticated && Boolean(user) && !guestBannerDismissed && (
            <div
              className="mb-4 px-4 py-2.5 rounded-xl border flex flex-wrap items-center justify-between gap-3 text-xs"
              style={{
                background: 'var(--ff-surface-card)',
                borderColor: 'var(--ff-accent-border)',
              }}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ background: 'var(--ff-accent)' }}
                />
                <span className="text-[var(--ff-text-primary)] font-medium">
                  Viewing local Guest Mode.{' '}
                  <span className="text-[var(--ff-text-muted)]">
                    Sign in with Google to load and sync your cloud FocusFlow &amp; Finance data.
                  </span>
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={isSigningIn}
                  onClick={() => void signInWithGoogle()}
                  className="px-3 py-1 rounded-lg font-bold text-xs transition-opacity disabled:opacity-60"
                  style={{
                    background: 'var(--ff-accent)',
                    color: 'var(--ff-accent-contrast)',
                  }}
                >
                  {isSigningIn ? 'Signing in...' : 'Sign in with Google'}
                </button>
                <button
                  type="button"
                  onClick={exitGuestModeToLogin}
                  className="px-2.5 py-1 rounded-lg font-semibold text-xs border border-[var(--ff-border-color)] text-[var(--ff-text-secondary)] hover:text-[var(--ff-text-primary)]"
                >
                  Back to Login
                </button>
                <button
                  type="button"
                  onClick={() => setGuestBannerDismissed(true)}
                  className="px-2 py-1 text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)]"
                  aria-label="Dismiss guest mode notice"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}
          <LazyChunkErrorBoundary key={`${user?.id || 'guest'}:${currentTab}`} onReset={() => setCurrentTab('dashboard')}>
            <Suspense fallback={<TabLoadingFallback tab={currentTab} />}>
              <AnimatePresence initial={false}>
                <MotionPage key={`${user?.id || 'guest'}:${currentTab}`} routeKey={`${user?.id || 'guest'}:${currentTab}`}>
                  {currentTab === 'dashboard' && (
                    <UnifiedDashboard onOpenQuickAction={() => handleOpenQuickAction('expense', undefined, 'finance')} />
                  )}

                  {currentTab === 'calendar' && (
                    <ProductivityCalendar
                      onOpenQuickAction={(initialType, initialDate) =>
                        handleOpenQuickAction(initialType, initialDate, 'calendar')
                      }
                    />
                  )}

                  {currentTab === 'focus' && (
                    <div className="space-y-6 lg:space-y-8">
                      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
                        <div className="lg:col-span-5 min-w-0">
                          <PomodoroTimer />
                        </div>
                        <div className="lg:col-span-7 min-w-0">
                          <Suspense
                            fallback={
                              <div className="p-6 rounded-2xl border border-slate-200/70 dark:border-slate-800/70 bg-white/50 dark:bg-slate-900/50 backdrop-blur-sm animate-pulse space-y-4">
                                <div className="h-6 w-48 bg-slate-200 dark:bg-slate-800 rounded-lg" />
                                <div className="h-64 bg-slate-100 dark:bg-slate-800/50 rounded-xl" />
                              </div>
                            }
                          >
                            <FocusAnalytics />
                          </Suspense>
                        </div>
                      </div>
                    </div>
                  )}

                  {currentTab === 'clock' && <RealClock />}

                  {currentTab === 'wellbeing' && <DigitalWellbeingModuleView />}

                  {currentTab === 'timeblocks' && <DailyTimeBlockPlanner />}

                  {currentTab === 'daily_missions' && <DailyMissionBoard />}

                  {currentTab === 'tasks' && <TaskManager />}

                  {currentTab === 'habits' && <HabitTrackerView />}
                  {currentTab === 'fitness' && <FitnessHubView />}
                  {currentTab === 'diary' && <PersonalDiaryView />}
                  {currentTab === 'environment_studio' && <PersonalEnvironmentStudio />}
                  {currentTab === 'opportunity_os' && <OpportunityOSView />}
                  {currentTab === 'mistake_memory' && <MistakeMemoryView />}
                  {currentTab === 'personal_memory' && <PersonalMemoryOSView />}
                  {currentTab === 'ai_command' &&
                    (AI_FEATURES_ENABLED ? <AiCommandCenter /> : <AiTemporarilyLockedScreen />)}
                  {currentTab === 'son_gemini' &&
                    (AI_FEATURES_ENABLED ? <SonGeminiDashboard /> : <AiTemporarilyLockedScreen />)}

                  {currentTab === 'finance' && (
                    <FinanceOverview onOpenQuickAction={(type, date) => handleOpenQuickAction(type, date, 'finance')} />
                  )}

                  {currentTab === 'allowance' && (
                    <MonthlyAllowanceView onOpenQuickAction={(type, date) => handleOpenQuickAction(type, date, 'finance')} />
                  )}

                  {currentTab === 'transactions' && <TransactionsLedger />}

                  {currentTab === 'bills' && <BillsTracker />}

                  {currentTab === 'envelopes' && <EnvelopeBudgetManager />}

                  {currentTab === 'subscriptions' && <SubscriptionManager />}

                  {currentTab === 'vaults' && <JointVaultsView />}

                  {currentTab === 'study' && <StudyView />}

                  {currentTab === 'leaderboard' && <StudyLeaderboardView />}

                  {currentTab === 'gamification' && <GamificationHubView />}
                  {currentTab === 'hunter_system' && <HunterSystemView />}
                  {currentTab === 'achievement_passport' && <AchievementPassportModuleView />}

                  {currentTab === 'social' && <SocialHubView />}

                  {currentTab === 'planner' && <SmartPlannerHubView />}
                  {currentTab === 'my_home' && <MyHomeView />}
                  {currentTab === 'avatar_studio' && <AvatarStudioView />}
                  {import.meta.env.DEV && AvatarQAView && currentTab === 'avatar_qa' && <AvatarQAView />}

                  {currentTab === 'analytics' && <AnalyticsReportsView />}

                  {currentTab === 'exports' && <ExportCenterView />}

                  {currentTab === 'recovery' && <DataRecoveryCenter />}

                  {currentTab === 'settings' && <SettingsView />}

                  {currentTab === 'sheet_hub' && <SheetHubView />}

                  {currentTab === 'career' && <CareerOsView />}
                </MotionPage>
              </AnimatePresence>
            </Suspense>
          </LazyChunkErrorBoundary>
        </main>

        {/* Sticky Frosted Glass Mobile Bottom Navigation Bar (lg:hidden) */}
        <nav
          aria-label="Mobile Bottom Navigation"
          className="ff-mobile-nav lg:hidden fixed bottom-0 inset-x-0 z-40 px-2 py-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
        >
          <div className="flex items-center justify-around max-w-lg mx-auto">
            {/* Primary 4 Tabs: HOME • PLAN • FOCUS • STUDY */}
            {PRIMARY_MOBILE_TABS.map((tabId) => {
              const def = getNavigationItem(tabId);
              if (!def) return null;
              const Icon = NAV_ICON_MAP[def.iconKey];
              const isActive = currentTab === def.id;
              return (
                <button
                  key={def.id}
                  type="button"
                  data-tab={def.id}
                  data-bottom-nav={def.id}
                  onClick={() => {
                    haptics.tap();
                    setCurrentTab(def.id);
                    setMobileMoreOpen(false);
                  }}
                  onPointerEnter={() => prefetchRouteChunk(def.id)}
                  onTouchStart={() => prefetchRouteChunk(def.id)}
                  onFocus={() => prefetchRouteChunk(def.id)}
                  className="relative flex flex-col items-center justify-center flex-1 py-1.5 px-1 min-h-[48px] rounded-xl transition-all"
                  style={{
                    color: isActive ? 'var(--ff-accent-text)' : 'var(--ff-text-muted)',
                  }}
                  aria-label={def.shortLabel}
                  aria-current={isActive ? 'page' : undefined}
                >
                  {isActive && (
                    <motion.div
                      layoutId="mobile-bottom-nav-active"
                      className="absolute inset-0 rounded-xl pointer-events-none"
                      style={{
                        background: 'var(--ff-accent-soft)',
                        border: '1px solid var(--ff-accent-border)',
                      }}
                      transition={{ type: 'spring', stiffness: 400, damping: 30 }}
                    />
                  )}
                  <div className="relative z-10 flex flex-col items-center gap-0.5">
                    <Icon className="w-5 h-5" />
                    <span
                      className="text-[10px] font-medium tracking-tight"
                      style={{
                        fontWeight: isActive ? 700 : 500,
                      }}
                    >
                      {def.shortLabel}
                    </span>
                  </div>
                </button>
              );
            })}

            {/* 5th Tab: Intuitive More Overflow Tab */}
            {(() => {
              const isMoreActive = !PRIMARY_MOBILE_TABS.includes(currentTab);
              const activeMeta = isMoreActive ? MOBILE_ACTIVE_TAB_META[currentTab] : null;
              const Icon = activeMeta?.icon || MoreHorizontal;
              const moreLabel = activeMeta?.label || 'More';
              return (
                <button
                  type="button"
                  data-tab="more"
                  data-bottom-nav="more"
                  onClick={() => {
                    setMobileOpen(false);
                    setMobileMoreOpen((prev) => !prev);
                  }}
                  className="relative flex flex-col items-center justify-center flex-1 py-1.5 px-1 min-h-[48px] rounded-xl transition-all"
                  style={{
                    color: isMoreActive || mobileMoreOpen ? 'var(--ff-accent-text)' : 'var(--ff-text-muted)',
                  }}
                  aria-label="More Workspaces"
                  aria-expanded={mobileMoreOpen}
                  aria-current={isMoreActive ? 'page' : undefined}
                >
                  {(isMoreActive || mobileMoreOpen) && (
                    <motion.div
                      layoutId="mobile-bottom-nav-active"
                      className="absolute inset-0 rounded-xl pointer-events-none"
                      style={{
                        background: 'var(--ff-accent-soft)',
                        border: '1px solid var(--ff-accent-border)',
                      }}
                      transition={{ type: 'spring', stiffness: 400, damping: 30 }}
                    />
                  )}
                  <div className="relative z-10 flex flex-col items-center gap-0.5">
                    <Icon className="w-5 h-5" />
                    <span
                      className="text-[10px] font-medium tracking-tight"
                      style={{
                        fontWeight: isMoreActive || mobileMoreOpen ? 700 : 500,
                      }}
                    >
                      {moreLabel}
                    </span>
                  </div>
                </button>
              );
            })()}
          </div>
        </nav>

        {/* Mobile Navigation "More" Overflow Sheet */}
        <AnimatePresence>
          {mobileMoreOpen && (
            <motion.div
              key="mobile-more-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: motionFactor === 0 ? 0.01 : 0.18 }}
              className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs z-50 lg:hidden"
              onClick={() => setMobileMoreOpen(false)}
              aria-hidden="true"
            />
          )}
          {mobileMoreOpen && (
            <motion.div
              ref={mobileMoreDrawerRef}
              tabIndex={-1}
              key="mobile-more-drawer"
              role="dialog"
              aria-modal="true"
              aria-label="All Workspaces and Tools"
              initial={motionFactor === 0 ? false : { y: '100%' }}
              animate={{ y: 0 }}
              exit={motionFactor === 0 ? { opacity: 0 } : { y: '100%' }}
              transition={motionProfile.modal}
              className="fixed inset-x-0 bottom-0 z-[60] bg-[var(--ff-surface-elevated)] border-t border-[var(--ff-border-color)] rounded-t-3xl shadow-2xl p-4 sm:p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] max-h-[85dvh] overflow-y-auto overscroll-contain lg:hidden text-[var(--ff-text-primary)]"
              style={{
                boxShadow: '0 -8px 32px rgba(0, 0, 0, 0.28)',
              }}
            >
              {/* Mobile Grab Handle */}
              <div className="w-12 h-1 bg-[var(--ff-border-strong)] rounded-full mx-auto mb-3.5 opacity-50 shrink-0" />

              {/* Header */}
              <div className="flex items-center justify-between pb-3 mb-4 border-b border-[var(--ff-border-color)]">
                <div>
                  <h3 className="text-base font-bold text-[var(--ff-text-primary)]">All Workspaces & Tools</h3>
                  <p className="text-xs text-[var(--ff-text-muted)]">Switch to any FocusFlow workspace</p>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMoreOpen(false)}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center p-2 rounded-xl text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)] hover:bg-[var(--ff-surface-muted)] transition-colors shrink-0"
                  aria-label="Close menu"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Quick Planning & Daily Execution Shortcuts */}
              <div className="mb-4">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ff-text-muted)] mb-2 px-1">
                  Quick Execution Shortcuts
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'tasks' as NavTab, title: 'Tasks', sub: 'Priorities', tone: 'bg-indigo-500/15 text-indigo-400' },
                      { id: 'timeblocks' as NavTab, title: 'Time Blocks', sub: 'Timeline', tone: 'bg-emerald-500/15 text-emerald-400' },
                      { id: 'daily_missions' as NavTab, title: 'Missions', sub: 'HUD', tone: 'bg-amber-500/15 text-amber-400' },
                    ] as const
                  ).map((shortcut) => {
                    const def = getNavigationItem(shortcut.id);
                    const ShortcutIcon = def ? NAV_ICON_MAP[def.iconKey] : NAV_ICON_MAP.Target;
                    return (
                      <button
                        key={`mobile-shortcut-${shortcut.id}`}
                        type="button"
                        onClick={() => {
                          setCurrentTab(shortcut.id);
                          setMobileMoreOpen(false);
                        }}
                        onPointerEnter={() => prefetchRouteChunk(shortcut.id)}
                        onTouchStart={() => prefetchRouteChunk(shortcut.id)}
                        onFocus={() => prefetchRouteChunk(shortcut.id)}
                        className={`flex flex-col items-start gap-2 p-3 rounded-2xl border text-left transition-all min-h-[76px] ${
                          currentTab === shortcut.id
                            ? 'bg-[var(--ff-accent-soft)] border-[var(--ff-accent)] text-[var(--ff-accent-text)] shadow-sm ring-1 ring-[var(--ff-accent)]'
                            : 'bg-[var(--ff-surface-muted)] border-[var(--ff-border-color)] text-[var(--ff-text-primary)] hover:border-[var(--ff-accent)]'
                        }`}
                      >
                        <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${shortcut.tone}`}>
                          <ShortcutIcon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0 w-full">
                          <div className="text-xs font-bold truncate">{shortcut.title}</div>
                          <div className="text-[10px] text-[var(--ff-text-muted)] truncate">{shortcut.sub}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Categorized Full Directory (100% parity with Desktop Sidebar) */}
              <div className="space-y-4">
                {MOBILE_MORE_SECTIONS.map((section) => (
                  <div key={section.area.id}>
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ff-text-muted)] mb-2 px-1">
                      {section.area.label}
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {section.items.map((item) => {
                        const Icon = NAV_ICON_MAP[item.iconKey];
                        const isActive = currentTab === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setCurrentTab(item.id);
                              setMobileMoreOpen(false);
                            }}
                            onPointerEnter={() => prefetchRouteChunk(item.id)}
                            onTouchStart={() => prefetchRouteChunk(item.id)}
                            onFocus={() => prefetchRouteChunk(item.id)}
                            className={`flex items-center justify-between gap-2 p-3 rounded-xl border text-left transition-all min-h-[48px] ${
                              isActive
                                ? 'bg-[var(--ff-accent-soft)] border-[var(--ff-accent)] text-[var(--ff-accent-text)] font-semibold'
                                : 'bg-[var(--ff-surface-muted)] border-[var(--ff-border-color)] text-[var(--ff-text-secondary)] hover:text-[var(--ff-text-primary)] hover:border-[var(--ff-border-strong)]'
                            }`}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <Icon className="w-4 h-4 shrink-0" />
                              <span className="text-xs truncate">{item.label}</span>
                            </span>
                            {item.tag && (
                              <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-[var(--ff-accent-soft)] text-[var(--ff-accent-text)] shrink-0">
                                {item.tag}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>

              {/* Mobile Account Footer */}
              {isAuthenticated && (
                <div className="mt-5 pt-3 border-t border-[var(--ff-border-color)] flex items-center justify-between gap-3">
                  <div className="text-xs text-[var(--ff-text-muted)] truncate">
                    Signed in as <strong className="text-[var(--ff-text-primary)]">{user?.name || user?.email}</strong>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMoreOpen(false);
                      void signOutGoogle();
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-rose-400 bg-rose-500/10 border border-rose-500/20 hover:bg-rose-500/15 shrink-0"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign Out</span>
                  </button>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Full-App Live Preview Floating Banner */}
      <AnimatePresence>
        {isFullAppPreview && previewThemeConfig && (
          <div className="fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] lg:bottom-5 inset-x-0 z-50 flex justify-center px-4 pointer-events-none">
            <motion.div
              key="full-app-preview-banner"
              role="region"
              aria-label="Live theme preview controls"
              initial={motionFactor === 0 ? false : { opacity: 0, y: 18, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={motionFactor === 0 ? { opacity: 0 } : { opacity: 0, y: 14, scale: 0.96 }}
              transition={{
                duration: MOTION_DURATION.card * Math.max(0.6, motionFactor || 0.01),
                ease: MOTION_EASING.decelerate,
              }}
              className="ff-card-elevated pointer-events-auto px-4 py-2.5 flex flex-wrap items-center gap-3 max-w-full"
            >
              <div className="flex items-center gap-2 text-xs">
                <Eye className="w-4 h-4 shrink-0" style={{ color: 'var(--ff-accent-text)' }} />
                <span className="font-semibold text-[var(--ff-text-primary)]">
                  Previewing <strong>{previewStyleName}</strong> ({resolvedThemeMode})
                </span>
              </div>
              <div className="flex items-center gap-2">
                <ThemeButton
                  variant="primary"
                  size="xs"
                  onClick={() => void applyThemeConfig(previewThemeConfig, null)}
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Apply Theme</span>
                </ThemeButton>
                <ThemeButton variant="secondary" size="xs" onClick={stopFullAppPreview}>
                  <X className="w-3.5 h-3.5" />
                  <span>Exit Preview</span>
                </ThemeButton>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Quick Action Global Modal */}
      <QuickActionModal
        isOpen={quickActionOpen}
        onClose={() => setQuickActionOpen(false)}
        initialType={quickActionInitialType}
        initialDate={quickActionInitialDate}
        context={quickActionContext}
      />

      {/* Global Alt+N Quick Capture Scratchpad Drawer */}
      <QuickCaptureDrawer
        isOpen={quickCaptureOpen}
        onClose={() => setQuickCaptureOpen(false)}
      />

      {/* Apple Dynamic Island–style Floating Live Activity Pill */}
      <DynamicIslandPill />

      {/* Digital Wellbeing Page Visibility Tracker & Chrome Extension Bridge */}
      <FocusWellbeingMonitor />

      {/* Always-on-Top Document Picture-in-Picture Floating Mini Timer */}
      <DocumentPipMiniTimerHost />

      {/* Full-Screen Cinema Zen Focus Overlay (Flip Clock + Radial Ring) */}
      <CinemaZenOverlay />

      {/* Keyboard Shortcuts Cheat-Sheet Modal */}
      <KeyboardShortcutsModal
        isOpen={keyboardShortcutsGuideOpen}
        onClose={() => setKeyboardShortcutsGuideOpen(false)}
      />

      {/* Global Command Center, Trash Restore & In-App Confirmation Modal */}
      <CommandCenter
        onOpenQuickAction={(type) => handleOpenQuickAction(type, undefined, 'global')}
      />
      <TrashRestoreModal />
      {confirmDialogState && (
        <ConfirmDialogModal
          isOpen={confirmDialogState.isOpen}
          title={confirmDialogState.title}
          message={confirmDialogState.message}
          itemLabel={confirmDialogState.itemLabel}
          confirmLabel={confirmDialogState.confirmLabel}
          cancelLabel={confirmDialogState.cancelLabel}
          tone={confirmDialogState.tone}
          onConfirm={() => resolveConfirmDialog(true)}
          onCancel={() => resolveConfirmDialog(false)}
        />
      )}
      <AuthRecoveryModal
        diagnostic={authError}
        isRetrying={isSigningIn}
        onRetry={() => {
          if (authError?.scopeMode === 'sheet_hub_readonly') {
            void authorizeSheetHubReadOnly();
          } else if (authError?.scopeMode === 'sheets') {
            void authorizeGoogleSheets();
          } else {
            void signInWithGoogle();
          }
        }}
        onClose={clearAuthError}
      />

      {/* Global Floating Squad & DM Mini-Chat Drawer */}
      <FloatingMiniChat />

      {/* Notification Toast Container */}
      <ToastContainer />
      <Suspense fallback={null}>
        <SystemQuestPopup />
      </Suspense>
      {gameModeEnabled && (
        <Suspense fallback={null}>
          <SystemToastHost />
          <FocusAuraOverlay />
        </Suspense>
      )}

      {/* PWA Update Available Banner */}
      {waitingSw && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] lg:bottom-20 left-3 sm:left-auto right-3 sm:right-5 z-[60] flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl border border-[var(--ff-accent-border)] bg-[var(--ff-surface-elevated)] shadow-2xl text-xs"
        >
          <span className="font-semibold text-[var(--ff-text-primary)]">
            New version available
          </span>
          <ThemeButton
            variant="primary"
            size="xs"
            onClick={() => {
              waitingSw.postMessage({ type: 'SKIP_WAITING' });
            }}
          >
            Refresh
          </ThemeButton>
          <button
            type="button"
            onClick={() => setWaitingSw(null)}
            aria-label="Dismiss update banner"
            className="p-1 text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
    </MotionConfig>
  );
};

function extractPublicPassportToken(pathname: string): string | null {
  const match = pathname.match(/^\/passport\/([^/?#]+)\/?$/);
  if (!match?.[1]) return null;
  let raw = match[1];
  try {
    raw = decodeURIComponent(raw);
  } catch {
    // keep raw token segment if malformed percent-encoding
  }
  const cleaned = raw.trim().replace(/[.,!?;:)\]]+$/, '');
  return cleaned || null;
}

function extractLegalPageSlug(pathname: string): LegalPageSlug | null {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/privacy') return 'privacy';
  if (clean === '/terms') return 'terms';
  if (clean === '/contact') return 'contact';
  if (clean === '/third-party-services') return 'third-party-services';
  if (clean === '/data-retention') return 'data-retention';
  return null;
}

function extractParentConsentToken(pathname: string): string | null {
  const match = pathname.match(/^\/parent-consent\/([^/?#]+)\/?$/);
  if (!match?.[1]) return null;
  try {
    return decodeURIComponent(match[1]).trim() || null;
  } catch {
    return match[1].trim() || null;
  }
}

export default function App() {
  const [pathname, setPathname] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );
  const [forceOpenCookies, setForceOpenCookies] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPop = () => setPathname(window.location.pathname);
    const onOpenCookies = () => setForceOpenCookies(true);
    window.addEventListener('popstate', onPop);
    window.addEventListener('ff:open-cookie-settings', onOpenCookies);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('ff:open-cookie-settings', onOpenCookies);
    };
  }, []);

  const navigateTo = (nextPath: string) => {
    if (typeof window !== 'undefined') {
      window.history.pushState({}, '', nextPath);
      setPathname(nextPath);
    }
  };

  const legalSlug = extractLegalPageSlug(pathname);
  if (legalSlug) {
    return (
      <>
        <LegalPagesView slug={legalSlug} onNavigate={navigateTo} />
        <PublicLegalFooter onOpenCookieSettings={() => setForceOpenCookies(true)} />
        <CookieConsentBanner
          forceOpen={forceOpenCookies}
          onCloseForceOpen={() => setForceOpenCookies(false)}
        />
      </>
    );
  }

  const parentConsentToken = extractParentConsentToken(pathname);
  if (parentConsentToken) {
    return (
      <>
        <ParentConsentApprovalView token={parentConsentToken} onBackHome={() => navigateTo('/')} />
        <CookieConsentBanner
          forceOpen={forceOpenCookies}
          onCloseForceOpen={() => setForceOpenCookies(false)}
        />
      </>
    );
  }

  if (pathname.replace(/\/+$/, '') === '/camera-workout-preview') {
    const demoMode =
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('demo') === '1';
    return (
      <CameraWorkoutFullBodyPreview
        open={true}
        demoSimulationMode={demoMode}
        onClose={() => navigateTo('/')}
        onFallbackManual={() => navigateTo('/')}
      />
    );
  }

  const publicPassportToken = extractPublicPassportToken(pathname);

  if (publicPassportToken) {
    return (
      <LazyChunkErrorBoundary onReset={() => window.location.reload()}>
        <Suspense
          fallback={
            <div className="min-h-screen bg-[#070B16] text-white grid place-items-center px-4 text-sm">
              Loading Achievement Passport…
            </div>
          }
        >
          <PublicAchievementPassportView token={publicPassportToken} />
        </Suspense>
      </LazyChunkErrorBoundary>
    );
  }

  if (configurationError) {
    return <StagingConfigurationFallback error={configurationError} />;
  }

  const isExtensionGoogleAuth =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('wellbeing_auth') === '1';

  if (isExtensionGoogleAuth) {
    return <ExtensionGoogleAuthView />;
  }

  return (
    <AppProvider>
      <MainContent />
      <CookieConsentBanner
        forceOpen={forceOpenCookies}
        onCloseForceOpen={() => setForceOpenCookies(false)}
      />
    </AppProvider>
  );
}
