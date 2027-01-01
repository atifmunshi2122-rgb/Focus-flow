import React, { createContext, useContext, useState, useEffect, useLayoutEffect, useCallback, useMemo, useRef } from 'react';

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;
import {
  User,
  UserSettings,
  Task,
  Habit,
  FocusSession,
  CurrencyCode,
  ThemeConfig,
  SavedCustomTheme,
} from '../types/index.ts';
import { api } from '../lib/api.ts';
import {
  syncUserLeaderboardStats,
  updateLiveStudyPresence,
  updateStudyRoomActivity,
} from '../lib/leaderboardService.ts';
import {
  playFocusCompleteSound,
  playBreakEndSound,
  playClickSound,
  playTimerStartSound,
  playTimerPauseSound,
  playAlertTone,
  startPomodoroRing,
  stopPomodoroRing,
  playErrorSound,
  unlockAudioContext,
} from '../lib/sound.ts';
import { sendPomodoroNotification } from '../lib/desktopNotifications.ts';
import type {
  PomodoroSettings,
  FocusStreakSummary,
  PomodoroPreset,
  PomodoroGoal,
  PomodoroInterruption,
} from '../types/pomodoro.ts';
import {
  auth,
  signInWithGoogle as fbSignInWithGoogle,
  signInWithEmail as fbSignInWithEmail,
  signUpWithEmail as fbSignUpWithEmail,
  signInWithFocusFlowToken as fbSignInWithFocusFlowToken,
  authorizeGoogleSheets as fbAuthorizeGoogleSheets,
  authorizeSheetHubReadOnly as fbAuthorizeSheetHubReadOnly,
  authorizeSheetHubWrite as fbAuthorizeSheetHubWrite,
  signOut as fbSignOut,
  initAuthListener,
  getAccessToken,
  setAccessToken as fbSetAccessToken,
  getSheetHubAccessToken,
  setSheetHubAccessToken as fbSetSheetHubAccessToken,
  setSheetHubWriteAccessToken,
  testConnection,
} from '../lib/firebase.ts';
import { formatDateInTimezone } from '../lib/dateTime.ts';
import { User as FirebaseUser } from 'firebase/auth';
import { requestGoogleDriveToken } from '../lib/googleAuthGis.ts';
import { AuthDiagnostic, classifyFirebaseAuthError } from '../lib/authDiagnostics.ts';
import { googleSheetsService } from '../lib/googleSheetsService.ts';
import { syncCoordinator } from '../lib/syncCoordinator.ts';
import { firestoreService } from '../lib/firestoreService.ts';
import { offlineOutbox } from '../lib/offlineOutbox.ts';
import { clientDataCache } from '../lib/dataCache.ts';
import type { ConfirmDialogOptions } from '../components/common/ConfirmDialogModal.tsx';
import {
  AmbientPreset,
  startSoundscape,
  stopSoundscape,
  setSoundscapeVolume,
} from '../lib/ambientAudio.ts';
import {
  AppNotificationItem,
  evaluateDeterministicNotifications,
} from '../lib/notificationsEngine.ts';
import { DEFAULT_THEME_CONFIG } from '../theme/stylesRegistry.ts';
import {
  THEME_CACHE_KEY,
  applyThemeToDocument,
  getSystemColorMode,
  resolveColorMode,
  sanitizeThemeConfig,
} from '../theme/themeEngine.ts';
import {
  recordVerifiedFocusCompletion,
  verifyFocusCompletionEvidence,
} from '../features/gamification/hunterSystemEngine.ts';
import { patchAndDispatchTopicFlag } from '../features/gamification/topicProgressionBridge.ts';
import {
  emitVerifiedProgressionEvent,
  notifyProgressionUpdated,
} from '../features/gamification/progressionDispatcher.ts';
import {
  emitSystemToast,
  loadGameModeSettings,
  resolveOwnerUid,
  shouldAwardGameEvent,
  shouldTrackAcademicEvent,
} from '../features/gamification/gameMode/gameModeStore.ts';

function isVerifiedStudyFocusSession(session: FocusSession): boolean {
  return Boolean(
    (typeof session.subjectCode === 'string' && session.subjectCode.trim()) ||
    (typeof session.topicId === 'string' && session.topicId.trim()) ||
    Boolean(session.activityType)
  );
}

function notifyHunterVerifiedFocusCompletion(params: {
  uid: string | null | undefined;
  session: FocusSession;
  source: 'live_timer' | 'expired_recovery' | 'stopwatch';
  label: string;
  timezone?: string;
}): void {
  const ownerUid = resolveOwnerUid(params.uid, params.session.userId);
  const gmSettings = loadGameModeSettings(ownerUid);
  const gmDecision = shouldAwardGameEvent(gmSettings);
  const academicDecision = shouldTrackAcademicEvent(gmSettings);

  // Fast exit when neither Game Mode tracking nor independent Academic Tracking is enabled
  if (!gmDecision.recordState && !academicDecision.recordAcademicStats) return;

  const isStudySession = isVerifiedStudyFocusSession(params.session);
  const completionMode = params.session.mode || 'work';
  const completionStatus =
    params.session.status || (params.session.completed ? 'completed' : 'interrupted');
  const completionEndReason = params.session.endReason || 'completed';

  // Academic-only mode (Game Mode OFF, trackXpWhileOff OFF, academicTrackingEnabled ON):
  // Verify via the single canonical verifier, emit STUDY_SESSION_COMPLETED only for genuine
  // Study sessions, and NEVER invoke recordVerifiedFocusCompletion (zero combat XP/coins/pomodoros).
  if (!gmDecision.recordState && academicDecision.recordAcademicStats) {
    if (!isStudySession) return;
    const verification = verifyFocusCompletionEvidence({
      sessionId: params.session.id,
      mode: completionMode,
      status: completionStatus,
      endReason: completionEndReason,
      source: params.source,
    });
    if (!verification.valid) return;
    if (Number(params.session.durationMinutes || 0) < 5) return;

    void emitVerifiedProgressionEvent({
      ownerUid,
      eventType: 'STUDY_SESSION_COMPLETED',
      sourceModule: 'focus_lab',
      sourceRecordId: verification.sessionId,
      occurredAt: params.session.endedAt || params.session.startedAt || new Date().toISOString(),
      evidence: {
        title: params.label,
        subjectCode: params.session.subjectCode || undefined,
        topicId: params.session.topicId || undefined,
        studyActivityType: params.session.activityType || undefined,
        durationMinutes: params.session.durationMinutes,
        actualDurationSeconds: params.session.actualDurationSeconds,
        timezone: params.timezone,
        verified: true,
      },
    });
    return;
  }

  // Full Game Mode / trackXpWhileOff path (unchanged combat + pomodoro + loot behavior)
  const res = recordVerifiedFocusCompletion({
    uid: ownerUid,
    sessionId: params.session.id,
    mode: completionMode,
    status: completionStatus,
    endReason: completionEndReason,
    source: params.source,
    startedAt: params.session.startedAt,
    endedAt: params.session.endedAt || undefined,
    durationMinutes: params.session.durationMinutes,
    actualDurationSeconds: params.session.actualDurationSeconds,
    label: params.label,
    timezone: params.timezone,
  });
  if (res.awarded && isStudySession && Number(params.session.durationMinutes || 0) >= 5) {
    void emitVerifiedProgressionEvent({
      ownerUid,
      eventType: 'STUDY_SESSION_COMPLETED',
      sourceModule: 'focus_lab',
      sourceRecordId: params.session.id,
      occurredAt: params.session.endedAt || params.session.startedAt || new Date().toISOString(),
      evidence: {
        title: params.label,
        subjectCode: params.session.subjectCode || undefined,
        topicId: params.session.topicId || undefined,
        studyActivityType: params.session.activityType || undefined,
        durationMinutes: params.session.durationMinutes,
        actualDurationSeconds: params.session.actualDurationSeconds,
        timezone: params.timezone,
        verified: true,
      },
    });
  } else if (res.awarded) {
    notifyProgressionUpdated({
      uid: ownerUid,
      eventType: 'FOCUS_SESSION_COMPLETED',
      eventId: `focus_${params.session.id}`,
    });
  }
  if (
    res.awarded &&
    gmDecision.showUiToast &&
    res.state.systemAlertsEnabled &&
    res.latestNotification
  ) {
    emitSystemToast({
      themeId: gmSettings.activeTheme,
      headline: res.latestNotification.title.replace(/^\[System\]\s*/i, ''),
      rewards: res.latestNotification.lines.slice(1),
    });
  }
}

export type NavTab =
  | 'dashboard'
  | 'daily_missions'
  | 'calendar'
  | 'focus'
  | 'wellbeing'
  | 'clock'
  | 'timeblocks'
  | 'tasks'
  | 'habits'
  | 'fitness'
  | 'diary'
  | 'environment_studio'
  | 'opportunity_os'
  | 'mistake_memory'
  | 'personal_memory'
  | 'ai_command'
  | 'son_gemini'
  | 'study'
  | 'career'
  | 'leaderboard'
  | 'gamification'
  | 'hunter_system'
  | 'achievement_passport'
  | 'social'
  | 'planner'
  | 'my_home'
  | 'avatar_studio'
  | 'avatar_qa'
  | 'finance'
  | 'allowance'
  | 'transactions'
  | 'bills'
  | 'envelopes'
  | 'subscriptions'
  | 'vaults'
  | 'analytics'
  | 'exports'
  | 'recovery'
  | 'settings'
  | 'sheet_hub';

export const VALID_NAV_TABS: readonly NavTab[] = [
  'dashboard',
  'daily_missions',
  'calendar',
  'focus',
  'wellbeing',
  'clock',
  'timeblocks',
  'tasks',
  'habits',
  'fitness',
  'study',
  'career',
  'leaderboard',
  'gamification',
  'hunter_system',
  'achievement_passport',
  'social',
  'planner',
  'my_home',
  'mistake_memory',
  'personal_memory',
  'son_gemini',
  'avatar_studio',
  ...(import.meta.env?.DEV ? (['avatar_qa'] as const) : []),
  'finance',
  'allowance',
  'transactions',
  'bills',
  'envelopes',
  'subscriptions',
  'vaults',
  'analytics',
  'exports',
  'recovery',
  'settings',
  'sheet_hub',
] as const;

export function resolveNavTabFromLocation(search: string, hash: string): NavTab | null {
  const rawHash = (hash || '').replace(/^#\/?/, '').trim();
  if (VALID_NAV_TABS.includes(rawHash as NavTab)) {
    return rawHash as NavTab;
  }
  if (search) {
    const tabParam = new URLSearchParams(search).get('tab')?.trim();
    if (tabParam && VALID_NAV_TABS.includes(tabParam as NavTab)) {
      return tabParam as NavTab;
    }
  }
  return null;
}

function readInitialTabFromHash(): NavTab {
  if (typeof window !== 'undefined') {
    return resolveNavTabFromLocation(window.location.search, window.location.hash) || 'dashboard';
  }
  return 'dashboard';
}

import {
  TimerEngineMode,
  TimerMode,
  InitialTimerStateResult,
  loadInitialTimerState,
  saveTimerState,
  clearTimerState,
  broadcastTimerEvent,
  acquireCompletionLock,
  TimerBroadcastMessage,
  TIMER_BROADCAST_CHANNEL,
  TIMER_CLIENT_ID,
} from '../lib/timerEngine.ts';
export type { TimerEngineMode, TimerMode };
import { timerStore, useTimerStore } from './timerStore.ts';
export { timerStore, useTimerStore };

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'pending' | 'auth_required' | 'permission_denied' | 'error';

export type ThemeSyncState = 'local' | 'syncing' | 'cloud-synced' | 'offline';

export interface ToastItem {
  id: string;
  message: string;
  type: 'success' | 'error' | 'info';
}

function readCachedThemeConfig(): ThemeConfig {
  try {
    const raw = localStorage.getItem(THEME_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.config) {
        return sanitizeThemeConfig(parsed.config);
      }
    }
  } catch {
    // ignore storage parse failures
  }
  return { ...DEFAULT_THEME_CONFIG };
}

interface AppContextType {
  currentTab: NavTab;
  setCurrentTab: (tab: NavTab) => void;
  user: User | null;
  settings: UserSettings | null;
  currency: CurrencyCode;
  updateSettings: (
    newSettings: Partial<UserSettings>,
    options?: { silent?: boolean; skipRefresh?: boolean }
  ) => Promise<void>;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  reseedData: () => Promise<void>;
  clearAllData: () => Promise<void>;

  // Advanced Design System & Theme Studio
  themeConfig: ThemeConfig;
  effectiveThemeConfig: ThemeConfig;
  previewThemeConfig: ThemeConfig | null;
  isFullAppPreview: boolean;
  resolvedThemeMode: 'light' | 'dark';
  systemColorMode: 'light' | 'dark';
  savedThemes: SavedCustomTheme[];
  activeSavedThemeId: string | null;
  themeSyncState: ThemeSyncState;
  applyThemeConfig: (
    nextConfig: ThemeConfig,
    savedThemeId?: string | null,
    silentToast?: boolean
  ) => Promise<void>;
  startFullAppPreview: (config: ThemeConfig) => void;
  stopFullAppPreview: () => void;
  saveCustomTheme: (
    name: string,
    config: ThemeConfig,
    description?: string
  ) => Promise<SavedCustomTheme>;
  applySavedTheme: (themeId: string) => Promise<void>;
  duplicateSavedTheme: (themeId: string) => Promise<SavedCustomTheme | null>;
  renameCustomTheme: (themeId: string, newName: string) => Promise<void>;
  deleteSavedTheme: (themeId: string) => Promise<void>;
  resetThemeToDefault: () => Promise<void>;
  toggleFavoriteStyle: (styleId: string) => Promise<void>;
  toggleFavoriteTheme: (themeId: string) => Promise<void>;

  // Workspace UX & Focus Extras
  commandCenterOpen: boolean;
  setCommandCenterOpen: (open: boolean) => void;
  fullScreenFocus: boolean;
  setFullScreenFocus: (open: boolean) => void;
  privacyBlur: boolean;
  togglePrivacyBlur: () => void;
  trashModalOpen: boolean;
  setTrashModalOpen: (open: boolean) => void;
  ambientPreset: AmbientPreset;
  ambientVolume: number;
  setAmbientSound: (preset: AmbientPreset, volume?: number) => Promise<void>;
  isOnline: boolean;
  offlineOutboxCount: number;
  isSyncingOutbox: boolean;
  reconcileOutboxNow: () => Promise<{ reconciled: number; failed: number }>;
  syncLastError: string | null;
  notifications: AppNotificationItem[];
  activeNotifications: AppNotificationItem[];
  readNotificationIds: string[];
  unreadNotificationCount: number;
  markNotificationAsRead: (id: string) => void;
  markAllNotificationsAsRead: () => void;
  snoozeNotification: (id: string, minutes?: number) => void;
  clearNotifications: () => void;

  // Smart Navigation & Shortcuts
  recentTabs: NavTab[];
  favoriteTabs: NavTab[];
  toggleFavoriteTab: (tab: NavTab) => void;
  keyboardShortcutsGuideOpen: boolean;
  setKeyboardShortcutsGuideOpen: (open: boolean) => void;
  quickActionInitialType: 'task' | 'expense' | 'income' | 'bill' | 'habit' | 'envelope' | 'goal';
  setQuickActionInitialType: (type: 'task' | 'expense' | 'income' | 'bill' | 'habit' | 'envelope' | 'goal') => void;

  // In-app Confirmation Modal
  confirmAction: (options: ConfirmDialogOptions) => Promise<boolean>;
  confirmDialogState: (ConfirmDialogOptions & { isOpen: boolean }) | null;
  resolveConfirmDialog: (confirmed: boolean) => void;

  // Firebase Auth
  firebaseUser: FirebaseUser | null;
  authStatus: 'loading' | 'guest' | 'authenticated';
  isAuthenticated: boolean;
  isSigningIn: boolean;
  authError: AuthDiagnostic | null;
  clearAuthError: () => void;
  googleAccessToken: string | null;
  focusFlowId: string | null;
  focusFlowIdStatus: 'active' | 'revoked' | null;
  isProvisioningFocusFlowId: boolean;
  pendingFocusFlowIdOnboarding: string | null;
  dismissFocusFlowIdOnboarding: () => void;
  signInWithGoogle: () => Promise<void>;
  signInWithFocusFlowId: (focusFlowId: string) => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (email: string, password: string) => Promise<void>;
  guestModeEntered: boolean;
  enterGuestMode: () => void;
  exitGuestModeToLogin: () => void;
  authorizeGoogleSheets: () => Promise<string | null>;
  authorizeSheetHubReadOnly: () => Promise<string | null>;
  authorizeSheetHubWrite: () => Promise<string | null>;
  authorizeSheetHubDualCopy: () => Promise<string | null>;
  signOutGoogle: () => Promise<void>;

  // Google Sheets Integration
  googleSpreadsheetId: string | null;
  syncStatus: SyncStatus;
  lastSyncedAt: string | null;
  syncQueueCount: number;
  createOrConnectSpreadsheet: () => Promise<string>;
  syncNowToGoogleSheets: () => Promise<void>;
  historicalResyncToGoogleSheets: () => Promise<void>;
  reapplySheetFormatting: () => Promise<void>;

  // Timer State
  timerEngine: TimerEngineMode;
  setTimerEngine: (engine: TimerEngineMode) => void;
  timerMode: TimerMode;
  timeLeft: number;
  totalDuration: number;
  stopwatchElapsed: number;
  isRunning: boolean;
  completedCycleCount: number;
  activeTaskId: string | null;
  activeTask: Task | null;
  startTimer: () => void;
  pauseTimer: () => void;
  resetTimer: () => void;
  skipInterval: () => void;
  saveStopwatchSession: () => Promise<void>;
  switchTimerMode: (mode: TimerMode, durationMinutes?: number) => void;
  setActiveTaskId: (id: string | null) => void;
  setCustomDuration: (minutes: number) => void;
  pomodoroSettings: PomodoroSettings;
  updatePomodoroSettings: (settings: Partial<PomodoroSettings>) => Promise<void>;
  activePresetId: string | null;
  applyPomodoroPreset: (preset: PomodoroPreset) => void;
  activeSessionId: string | null;

  // Study Topic Linkage for Pomodoro
  activeStudySubjectCode: string | null;
  setActiveStudySubjectCode: (code: string | null) => void;
  activeStudyTopicId: string | null;
  setActiveStudyTopicId: (id: string | null) => void;
  activeStudyActivityType: 'study' | 'practice' | 'theory' | 'revision' | null;
  setActiveStudyActivityType: (type: 'study' | 'practice' | 'theory' | 'revision' | null) => void;

  // Refresh
  refreshKey: number;
  triggerRefresh: () => void;

  // Habits Cache
  habits: Habit[];

  // Toasts
  toasts: ToastItem[];
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
  removeToast: (id: string) => void;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

const DEFAULT_APP_POMODORO_SETTINGS: PomodoroSettings = {
  id: 'default',
  userId: '',
  focusDuration: 25,
  shortBreakDuration: 5,
  longBreakDuration: 15,
  longBreakInterval: 4,
  autoStartBreaks: false,
  autoStartFocus: false,
  alertTone: 'chime',
  soundVolume: 70,
  ambientPreset: 'off',
  ambientVolume: 0.35,
  desktopNotifications: false,
  tickingSoundEnabled: false,
  updatedAt: new Date().toISOString(),
};

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentTab, setCurrentTabState] = useState<NavTab>(() => readInitialTabFromHash());
  const [recentTabs, setRecentTabs] = useState<NavTab[]>(() => {
    try {
      const stored = localStorage.getItem('focusflow_recent_tabs');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) return parsed.filter((t: any) => VALID_NAV_TABS.includes(t));
      }
    } catch {}
    return ['dashboard', 'focus', 'tasks', 'finance'];
  });
  const [favoriteTabs, setFavoriteTabs] = useState<NavTab[]>(() => {
    try {
      const stored = localStorage.getItem('focusflow_favorite_tabs');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) return parsed.filter((t: any) => VALID_NAV_TABS.includes(t));
      }
    } catch {}
    return ['dashboard', 'tasks', 'finance'];
  });
  const [keyboardShortcutsGuideOpen, setKeyboardShortcutsGuideOpen] = useState(false);
  const [quickActionInitialType, setQuickActionInitialType] = useState<
    'task' | 'expense' | 'income' | 'bill' | 'habit' | 'envelope' | 'goal'
  >('task');

  const toggleFavoriteTab = useCallback((tab: NavTab) => {
    setFavoriteTabs((prev) => {
      const next = prev.includes(tab) ? prev.filter((t) => t !== tab) : [...prev, tab];
      try {
        localStorage.setItem('focusflow_favorite_tabs', JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  const setCurrentTab = useCallback((tab: NavTab) => {
    setCurrentTabState(tab);
    setRecentTabs((prev) => {
      const filtered = prev.filter((t) => t !== tab);
      const next = [tab, ...filtered].slice(0, 8);
      try {
        localStorage.setItem('focusflow_recent_tabs', JSON.stringify(next));
      } catch {}
      return next;
    });
    if (typeof window !== 'undefined') {
      const nextHash = `#${tab}`;
      const url = new URL(window.location.href);
      const hadTabQuery = url.searchParams.has('tab');
      if (hadTabQuery) {
        url.searchParams.delete('tab');
      }
      if (url.hash !== nextHash || hadTabQuery) {
        url.hash = nextHash;
        window.history.pushState(null, '', `${url.pathname}${url.search}${url.hash}`);
      }
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onLocationChange = () => {
      const resolved = resolveNavTabFromLocation(window.location.search, window.location.hash);
      if (resolved) {
        setCurrentTabState(resolved);
      }
    };
    window.addEventListener('hashchange', onLocationChange);
    window.addEventListener('popstate', onLocationChange);
    return () => {
      window.removeEventListener('hashchange', onLocationChange);
      window.removeEventListener('popstate', onLocationChange);
    };
  }, []);
  const [user, setUser] = useState<User | null>(null);
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const settingsRef = useRef<UserSettings | null>(settings);
  settingsRef.current = settings;
  const [refreshKey, setRefreshKey] = useState<number>(0);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  // Theme Engine state
  const [themeConfig, setThemeConfig] = useState<ThemeConfig>(() => readCachedThemeConfig());
  const [previewThemeConfig, setPreviewThemeConfig] = useState<ThemeConfig | null>(null);
  const [savedThemes, setSavedThemes] = useState<SavedCustomTheme[]>([]);
  const [activeSavedThemeId, setActiveSavedThemeId] = useState<string | null>(null);
  const [systemColorMode, setSystemColorMode] = useState<'light' | 'dark'>(() =>
    getSystemColorMode()
  );
  const [themeSyncState, setThemeSyncState] = useState<ThemeSyncState>('local');

  // Track hydration so refreshes don't clobber active theme changes
  const initialThemeLoadedRef = useRef(false);
  const restoredFirebaseUidRef = useRef<string | null>(null);
  const themePersistSeqRef = useRef(0);
  const authGenerationRef = useRef<number>(0);
  const lastTimerMsgTimestampRef = useRef<number>(0);
  const finalizeExpiredSessionRef = useRef<((timer: typeof initialTimer, uid: string | null) => void) | null>(null);
  const isRunningRef = useRef<boolean>(false);
  const timerModeRef = useRef<TimerMode>('work');

  // Firebase Auth state
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [authStatus, setAuthStatus] = useState<'loading' | 'guest' | 'authenticated'>('loading');
  const [googleAccessToken, setGoogleAccessToken] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState<boolean>(false);
  const [authError, setAuthError] = useState<AuthDiagnostic | null>(null);
  const clearAuthError = useCallback(() => setAuthError(null), []);
  const [focusFlowId, setFocusFlowId] = useState<string | null>(null);
  const [focusFlowIdStatus, setFocusFlowIdStatus] = useState<'active' | 'revoked' | null>(null);
  const [isProvisioningFocusFlowId, setIsProvisioningFocusFlowId] = useState<boolean>(false);
  const [pendingFocusFlowIdOnboarding, setPendingFocusFlowIdOnboarding] = useState<string | null>(null);
  const provisionedFocusFlowUidRef = useRef<string | null>(null);
  const [guestModeEntered, setGuestModeEntered] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return (
        new URLSearchParams(window.location.search).get('guest') === '1' ||
        sessionStorage.getItem('ff_guest_mode_entered') === '1'
      );
    } catch {
      return false;
    }
  });
  const dismissFocusFlowIdOnboarding = useCallback(() => {
    setPendingFocusFlowIdOnboarding(null);
  }, []);
  const enterGuestMode = useCallback(() => {
    try {
      sessionStorage.setItem('ff_guest_mode_entered', '1');
    } catch {}
    setGuestModeEntered(true);
  }, []);
  const exitGuestModeToLogin = useCallback(() => {
    try {
      sessionStorage.removeItem('ff_guest_mode_entered');
    } catch {}
    setGuestModeEntered(false);
  }, []);

  // Google Sheets Sync state
  const [googleSpreadsheetId, setGoogleSpreadsheetId] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncQueueCount, setSyncQueueCount] = useState<number>(0);

  // Tasks and Habits cache for linking timer & study view
  const [tasks, setTasks] = useState<Task[]>([]);
  const [habits, setHabits] = useState<Habit[]>([]);
  const [activeTaskId, setActiveTaskId] = useState<string | null>(() => loadInitialTimerState().activeTaskId);
  const [activeStudySubjectCode, setActiveStudySubjectCode] = useState<string | null>(
    () => loadInitialTimerState().activeStudySubjectCode
  );
  const [activeStudyTopicId, setActiveStudyTopicId] = useState<string | null>(
    () => loadInitialTimerState().activeStudyTopicId
  );
  const [activeStudyActivityType, setActiveStudyActivityType] = useState<
    'study' | 'practice' | 'theory' | 'revision' | null
  >(() => loadInitialTimerState().activeStudyActivityType);

  // Command Center, Full-Screen Focus, Trash, Audio & Offline/Notifications state
  const [commandCenterOpen, setCommandCenterOpen] = useState(false);
  const [fullScreenFocus, setFullScreenFocus] = useState(false);
  const [privacyBlur, setPrivacyBlur] = useState(false);

  const togglePrivacyBlur = useCallback(() => {
    setPrivacyBlur((prev) => {
      const next = !prev;
      if (typeof document !== 'undefined') {
        document.documentElement.classList.toggle('ff-privacy-active', next);
      }
      return next;
    });
  }, []);
  const [trashModalOpen, setTrashModalOpen] = useState(false);
  const [ambientPreset, setAmbientPreset] = useState<AmbientPreset>('off');
  const [ambientVolume, setAmbientVolume] = useState<number>(0.35);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [offlineOutboxCount, setOfflineOutboxCount] = useState<number>(0);
  const [isSyncingOutbox, setIsSyncingOutbox] = useState<boolean>(false);
  const [confirmDialogState, setConfirmDialogState] = useState<
    (ConfirmDialogOptions & { isOpen: boolean }) | null
  >(null);
  const confirmResolverRef = useRef<((confirmed: boolean) => void) | null>(null);
  const [syncLastError, setSyncLastError] = useState<string | null>(null);

  useEffect(() => {
    syncCoordinator.setCredentials(googleSpreadsheetId, googleAccessToken);
  }, [googleSpreadsheetId, googleAccessToken]);

  useEffect(() => {
    const unsub = syncCoordinator.subscribe((state) => {
      const mapped: SyncStatus = state.status === 'failed' ? 'error' : state.status;
      setSyncStatus(mapped);
      setSyncQueueCount(state.pendingCount);
      if (state.lastSyncedAt) {
        setLastSyncedAt(state.lastSyncedAt);
      } else if (state.status === 'idle') {
        setLastSyncedAt(null);
      }
      setSyncLastError(state.lastError);
    });
    return unsub;
  }, []);
  const [notifications, setNotifications] = useState<AppNotificationItem[]>([]);
  const [readNotificationIds, setReadNotificationIds] = useState<string[]>(() => {
    try {
      const stored = localStorage.getItem('focusflow_read_notifications');
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  });
  const [dismissedNotificationIds, setDismissedNotificationIds] = useState<string[]>(() => {
    try {
      const stored = localStorage.getItem('focusflow_dismissed_notifications');
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  });
  const [snoozedNotifications, setSnoozedNotifications] = useState<Record<string, number>>(() => {
    try {
      const stored = localStorage.getItem('focusflow_snoozed_notifications');
      return stored ? (JSON.parse(stored) as Record<string, number>) : {};
    } catch {
      return {};
    }
  });

  const snoozeNotification = useCallback((id: string, minutes = 30) => {
    const safeMinutes = Math.max(1, Math.min(1440, Math.round(minutes)));
    const until = Date.now() + safeMinutes * 60_000;
    setSnoozedNotifications((prev) => {
      const next = { ...prev, [id]: until };
      try {
        localStorage.setItem('focusflow_snoozed_notifications', JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  const markNotificationAsRead = useCallback((id: string) => {
    setReadNotificationIds((prev) => {
      if (prev.includes(id)) return prev;
      const next = [...prev, id];
      try {
        localStorage.setItem('focusflow_read_notifications', JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  const markAllNotificationsAsRead = useCallback(() => {
    setReadNotificationIds((prev) => {
      const allIds = Array.from(new Set([...prev, ...notifications.map((n) => n.id)]));
      try {
        localStorage.setItem('focusflow_read_notifications', JSON.stringify(allIds));
      } catch {}
      return allIds;
    });
  }, [notifications]);

  const clearNotifications = useCallback(() => {
    setDismissedNotificationIds((prev) => {
      const allIds = Array.from(new Set([...prev, ...notifications.map((n) => n.id)]));
      try {
        localStorage.setItem('focusflow_dismissed_notifications', JSON.stringify(allIds));
      } catch {}
      return allIds;
    });
  }, [notifications]);

  const activeNotifications = useMemo<AppNotificationItem[]>(() => {
    const nowMs = Date.now();
    return notifications.filter((n: AppNotificationItem) => {
      if (dismissedNotificationIds.includes(n.id)) return false;
      const snoozedUntil = snoozedNotifications[n.id];
      if (typeof snoozedUntil === 'number' && snoozedUntil > nowMs) return false;
      return true;
    });
  }, [notifications, dismissedNotificationIds, snoozedNotifications]);

  const unreadNotificationCount = useMemo<number>(() => {
    return activeNotifications.filter((n: AppNotificationItem) => !readNotificationIds.includes(n.id)).length;
  }, [activeNotifications, readNotificationIds]);

  // Timer state (with Sleep/Wake, Refresh Resilience, and Cross-Tab sync)
  const initialTimer = useMemo(() => loadInitialTimerState(), []);
  const [timerEngine, setTimerEngineState] = useState<TimerEngineMode>(initialTimer.timerEngine);
  const [timerMode, setTimerMode] = useState<TimerMode>(initialTimer.timerMode);
  const [timeLeft, setTimeLeft] = useState<number>(initialTimer.timeLeft);
  const [totalDuration, setTotalDuration] = useState<number>(initialTimer.totalDuration);
  const [stopwatchElapsed, setStopwatchElapsed] = useState<number>(initialTimer.stopwatchElapsed);
  const [isRunning, setIsRunning] = useState<boolean>(initialTimer.isRunning);

  // Keep external timerStore synchronized before first paint for non-tick state transitions
  useIsomorphicLayoutEffect(() => {
    timerStore.setState({
      timerEngine,
      timerMode,
      timeLeft,
      totalDuration,
      stopwatchElapsed,
      isRunning,
    });
  }, [timerEngine, timerMode, timeLeft, totalDuration, stopwatchElapsed, isRunning]);
  const [completedCycleCount, setCompletedCycleCount] = useState<number>(0);
  const completedCycleCountRef = useRef<number>(0);
  completedCycleCountRef.current = completedCycleCount;
  const guestInitialRecoveryDoneRef = useRef<boolean>(false);
  const [pomodoroSettings, setPomodoroSettings] = useState<PomodoroSettings>(DEFAULT_APP_POMODORO_SETTINGS);
  const pomodoroSettingsRef = useRef<PomodoroSettings>(pomodoroSettings);
  pomodoroSettingsRef.current = pomodoroSettings;
  const pauseCountRef = useRef<number>(0);
  const pauseStartedMsRef = useRef<number | null>(null);
  const totalPauseSecsRef = useRef<number>(0);
  const sessionStartTimeRef = useRef<string | null>(initialTimer.sessionStartTime);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const autoSwitchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const targetEndTimeMsRef = useRef<number | null>(initialTimer.targetEndTimeMs);
  const stopwatchStartMsRef = useRef<number | null>(initialTimer.stopwatchStartMs);
  const stopwatchElapsedRef = useRef<number>(initialTimer.stopwatchElapsed);
  const completionHandledRef = useRef<boolean>(false);
  const timerModifiedByUserRef = useRef<boolean>(initialTimer.isRunning || initialTimer.timeLeft !== 25 * 60);
  const timeLeftRef = useRef<number>(timeLeft);
  const totalDurationRef = useRef<number>(totalDuration);
  timeLeftRef.current = timeLeft;
  totalDurationRef.current = totalDuration;
  stopwatchElapsedRef.current = stopwatchElapsed;
  const [timerSyncVersion, setTimerSyncVersion] = useState<number>(0);

  const [activePresetId, setActivePresetId] = useState<string | null>(initialTimer.activePresetId);
  const activePresetIdRef = useRef<string | null>(initialTimer.activePresetId);
  activePresetIdRef.current = activePresetId;

  const [activeSessionId, setActiveSessionIdState] = useState<string | null>(initialTimer.activeSessionId);
  const activeSessionIdRef = useRef<string | null>(initialTimer.activeSessionId);
  activeSessionIdRef.current = activeSessionId;
  const pendingSessionCreationRef = useRef<{ [sessionId: string]: Promise<FocusSession> }>({});

  const clearUserScopedState = useCallback(() => {
    authGenerationRef.current += 1;
    if (intervalRef.current !== null) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    if (autoSwitchTimeoutRef.current !== null) {
      clearTimeout(autoSwitchTimeoutRef.current);
      autoSwitchTimeoutRef.current = null;
    }
    targetEndTimeMsRef.current = null;
    stopwatchStartMsRef.current = null;
    sessionStartTimeRef.current = null;
    completionHandledRef.current = false;
    setIsRunning(false);
    setTimerMode('work');
    setTimerEngineState('pomodoro');
    setTimeLeft(25 * 60);
    timeLeftRef.current = 25 * 60;
    setTotalDuration(25 * 60);
    totalDurationRef.current = 25 * 60;
    setCompletedCycleCount(0);
    completedCycleCountRef.current = 0;
    setStopwatchElapsed(0);
    stopwatchElapsedRef.current = 0;
    pauseCountRef.current = 0;
    pauseStartedMsRef.current = null;
    totalPauseSecsRef.current = 0;

    setUser(null);
    setFirebaseUser(null);
    setGoogleAccessToken(null);
    setGoogleSpreadsheetId(null);
    setLastSyncedAt(null);
    setSyncStatus('idle');
    setSyncLastError(null);
    setSyncQueueCount(0);
    setOfflineOutboxCount(0);
    setTasks([]);
    setHabits([]);
    setNotifications([]);
    setPomodoroSettings(DEFAULT_APP_POMODORO_SETTINGS);
    pomodoroSettingsRef.current = DEFAULT_APP_POMODORO_SETTINGS;
    setSavedThemes([]);
    setActiveSavedThemeId(null);
    setPreviewThemeConfig(null);
    setThemeConfig({ ...DEFAULT_THEME_CONFIG });
    setSettings(null);
    try {
      localStorage.removeItem(THEME_CACHE_KEY);
    } catch {}
    setActiveTaskId(null);
    activeSessionIdRef.current = null;
    setActiveSessionIdState(null);
    activePresetIdRef.current = null;
    setActivePresetId(null);
    setActiveStudySubjectCode(null);
    setActiveStudyTopicId(null);
    setActiveStudyActivityType(null);
    clientDataCache.setActiveUser(null);
    clientDataCache.clear();
    googleSheetsService.resetForUserSwitch();
    setNotifications([]);
    setReadNotificationIds([]);
    setDismissedNotificationIds([]);
    setSnoozedNotifications({});
    setSyncLastError(null);
    try {
      localStorage.removeItem('focusflow_read_notifications');
      localStorage.removeItem('focusflow_dismissed_notifications');
      localStorage.removeItem('focusflow_snoozed_notifications');
      sessionStorage.removeItem('focusflow_study_initial_subtab');
    } catch {}
    restoredFirebaseUidRef.current = null;
    setThemeSyncState('local');
    setAuthError(null);
    setFocusFlowId(null);
    setFocusFlowIdStatus(null);
    setIsProvisioningFocusFlowId(false);
    setPendingFocusFlowIdOnboarding(null);
    provisionedFocusFlowUidRef.current = null;
  }, []);

  const isFullAppPreview = previewThemeConfig !== null;
  const effectiveThemeConfig = previewThemeConfig ?? themeConfig;
  const resolvedThemeMode: 'light' | 'dark' =
    effectiveThemeConfig.colorMode === 'system'
      ? systemColorMode
      : effectiveThemeConfig.colorMode;

  const triggerRefresh = useCallback(() => {
    setRefreshKey((k) => k + 1);
    setSyncQueueCount(googleSheetsService.getQueueLength());
    void googleSheetsService.refreshQueueCount();
  }, []);

  const showToast = useCallback((message: string, type: 'success' | 'error' | 'info' = 'info') => {
    const id = `toast_${Date.now()}_${Math.random()}`;
    setToasts((prev) => [...prev, { id, message, type }]);
    if (type === 'error') {
      const currentSettings = settingsRef.current;
      playErrorSound(currentSettings?.soundEnabled ?? true, currentSettings?.soundVolume);
    }
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const resolveConfirmDialog = useCallback((confirmed: boolean) => {
    const resolver = confirmResolverRef.current;
    confirmResolverRef.current = null;
    setConfirmDialogState(null);
    if (resolver) resolver(confirmed);
  }, []);

  const confirmAction = useCallback((options: ConfirmDialogOptions): Promise<boolean> => {
    if (confirmResolverRef.current) {
      confirmResolverRef.current(false);
      confirmResolverRef.current = null;
    }
    return new Promise<boolean>((resolve) => {
      confirmResolverRef.current = resolve;
      setConfirmDialogState({ ...options, isOpen: true });
    });
  }, []);

  const reconcileOutboxNow = useCallback(async () => {
    const uid = firebaseUser?.uid;
    if (!uid) return { reconciled: 0, failed: 0 };
    setIsSyncingOutbox(true);
    try {
      const result = await api.reconcileOfflineOutbox(uid);
      if (result.reconciled > 0) {
        showToast(
          `Reconciled ${result.reconciled} queued offline operation${result.reconciled > 1 ? 's' : ''} to Firestore.`,
          'success'
        );
        triggerRefresh();
      } else if (result.failed > 0) {
        showToast(
          `${result.failed} queued offline write${result.failed > 1 ? 's' : ''} still awaiting Firestore connectivity.`,
          'info'
        );
      }
      return result;
    } finally {
      setIsSyncingOutbox(false);
    }
  }, [firebaseUser?.uid, showToast, triggerRefresh]);

  // Listen to OS prefers-color-scheme changes
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (e: MediaQueryListEvent) => {
      setSystemColorMode(e.matches ? 'dark' : 'light');
    };
    setSystemColorMode(mq.matches ? 'dark' : 'light');
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  // Sync theme changes across browser tabs via localStorage storage events (scoped by UID)
  useEffect(() => {
    const currentUid = firebaseUser?.uid ?? null;
    const onStorage = (e: StorageEvent) => {
      if (e.key === THEME_CACHE_KEY && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue);
          const payloadUid = typeof parsed?.uid === 'string' ? parsed.uid : null;
          if (payloadUid !== currentUid) return;
          if (parsed?.config) {
            setThemeConfig(sanitizeThemeConfig(parsed.config));
          }
        } catch {
          // ignore
        }
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [firebaseUser?.uid]);

  // Apply effective theme tokens to document root
  useEffect(() => {
    applyThemeToDocument(
      effectiveThemeConfig,
      resolvedThemeMode,
      !isFullAppPreview,
      firebaseUser?.uid ?? null
    );
  }, [effectiveThemeConfig, resolvedThemeMode, isFullAppPreview, firebaseUser?.uid]);

  // Persist theme payload helper (local API + Firestore)
  const persistThemeState = useCallback(
    async (
      nextConfig: ThemeConfig,
      nextSavedThemes: SavedCustomTheme[],
      nextActiveSavedId: string | null,
      targetFbUser: FirebaseUser | null
    ) => {
      const seq = ++themePersistSeqRef.current;
      const payload: Partial<UserSettings> = {
        theme: nextConfig.colorMode,
        themeConfig: nextConfig,
        savedThemes: nextSavedThemes,
        activeSavedThemeId: nextActiveSavedId,
      };

      try {
        const res = await api.updateSettings(payload);
        if (seq === themePersistSeqRef.current) {
          setSettings(res.settings);
        }
      } catch (err) {
        console.error('Failed to persist theme to local API:', err);
      }

      if (targetFbUser && auth.currentUser?.uid === targetFbUser.uid) {
        if (seq === themePersistSeqRef.current) setThemeSyncState('syncing');
        try {
          await firestoreService.saveSettings(targetFbUser.uid, payload);
          if (seq === themePersistSeqRef.current) setThemeSyncState('cloud-synced');
        } catch (err) {
          console.warn('Firestore theme sync deferred/offline:', err);
          if (seq === themePersistSeqRef.current) setThemeSyncState('offline');
        }
      } else {
        if (seq === themePersistSeqRef.current) setThemeSyncState('local');
      }
    },
    []
  );

  const applyThemeConfig = useCallback(
    async (
      nextConfig: ThemeConfig,
      savedThemeId: string | null = null,
      silentToast = false
    ) => {
      const sanitized = sanitizeThemeConfig(nextConfig);
      setPreviewThemeConfig(null);
      setThemeConfig(sanitized);
      setActiveSavedThemeId(savedThemeId);
      await persistThemeState(sanitized, savedThemes, savedThemeId, firebaseUser);
      if (!silentToast) {
        showToast('Theme applied', 'success');
      }
    },
    [savedThemes, firebaseUser, persistThemeState, showToast]
  );

  const startFullAppPreview = useCallback((config: ThemeConfig) => {
    setPreviewThemeConfig(sanitizeThemeConfig(config));
  }, []);

  const stopFullAppPreview = useCallback(() => {
    setPreviewThemeConfig(null);
  }, []);

  const saveCustomTheme = useCallback(
    async (name: string, config: ThemeConfig, description?: string): Promise<SavedCustomTheme> => {
      const trimmedName = name.trim() || 'Custom Theme';
      const now = new Date().toISOString();
      const sanitized = sanitizeThemeConfig(config);
      const newTheme: SavedCustomTheme = {
        id: `thm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name: trimmedName,
        description: description?.trim() || undefined,
        config: sanitized,
        createdAt: now,
        updatedAt: now,
      };
      const nextList = [newTheme, ...savedThemes];
      setSavedThemes(nextList);
      setPreviewThemeConfig(null);
      setThemeConfig(sanitized);
      setActiveSavedThemeId(newTheme.id);
      await persistThemeState(sanitized, nextList, newTheme.id, firebaseUser);
      showToast(`Saved custom theme "${trimmedName}"`, 'success');
      return newTheme;
    },
    [savedThemes, firebaseUser, persistThemeState, showToast]
  );

  const applySavedTheme = useCallback(
    async (themeId: string) => {
      const found = savedThemes.find((t) => t.id === themeId);
      if (!found) return;
      const sanitized = sanitizeThemeConfig(found.config);
      setPreviewThemeConfig(null);
      setThemeConfig(sanitized);
      setActiveSavedThemeId(found.id);
      await persistThemeState(sanitized, savedThemes, found.id, firebaseUser);
      showToast(`Applied "${found.name}"`, 'success');
    },
    [savedThemes, firebaseUser, persistThemeState, showToast]
  );

  const deleteSavedTheme = useCallback(
    async (themeId: string) => {
      const target = savedThemes.find((t) => t.id === themeId);
      const nextList = savedThemes.filter((t) => t.id !== themeId);
      const nextActiveId = activeSavedThemeId === themeId ? null : activeSavedThemeId;
      setSavedThemes(nextList);
      setActiveSavedThemeId(nextActiveId);
      await persistThemeState(themeConfig, nextList, nextActiveId, firebaseUser);
      if (target) {
        showToast(`Deleted "${target.name}"`, 'info');
      }
    },
    [savedThemes, activeSavedThemeId, themeConfig, firebaseUser, persistThemeState, showToast]
  );

  const resetThemeToDefault = useCallback(async () => {
    const freshDefault: ThemeConfig = { ...DEFAULT_THEME_CONFIG };
    setPreviewThemeConfig(null);
    setThemeConfig(freshDefault);
    setActiveSavedThemeId(null);
    await persistThemeState(freshDefault, savedThemes, null, firebaseUser);
    showToast('Theme reset to default', 'info');
  }, [savedThemes, firebaseUser, persistThemeState, showToast]);

  const duplicateSavedTheme = useCallback(
    async (themeId: string): Promise<SavedCustomTheme | null> => {
      const source = savedThemes.find((t) => t.id === themeId);
      if (!source) return null;
      return saveCustomTheme(
        `${source.name} (Copy)`,
        sanitizeThemeConfig(source.config),
        source.description
      );
    },
    [savedThemes, saveCustomTheme]
  );

  const renameCustomTheme = useCallback(
    async (themeId: string, newName: string) => {
      const trimmed = newName.trim();
      if (!trimmed) return;
      const nextList = savedThemes.map((t) =>
        t.id === themeId ? { ...t, name: trimmed, updatedAt: new Date().toISOString() } : t
      );
      setSavedThemes(nextList);
      await persistThemeState(themeConfig, nextList, activeSavedThemeId, firebaseUser);
      showToast(`Renamed theme to "${trimmed}"`, 'success');
    },
    [savedThemes, activeSavedThemeId, themeConfig, firebaseUser, persistThemeState, showToast]
  );

  const toggleFavoriteStyle = useCallback(
    async (styleId: string) => {
      const current = settings?.favoriteStyleIds || [];
      const next = current.includes(styleId)
        ? current.filter((id) => id !== styleId)
        : [...current, styleId];
      try {
        const res = await api.updateSettings({ favoriteStyleIds: next });
        setSettings(res.settings);
      } catch (err) {
        console.warn('Failed to toggle favorite style:', err);
      }
    },
    [settings]
  );

  const toggleFavoriteTheme = useCallback(
    async (themeId: string) => {
      const current = settings?.favoriteThemeIds || [];
      const next = current.includes(themeId)
        ? current.filter((id) => id !== themeId)
        : [...current, themeId];
      try {
        const res = await api.updateSettings({ favoriteThemeIds: next });
        setSettings(res.settings);
      } catch (err) {
        console.warn('Failed to toggle favorite theme:', err);
      }
    },
    [settings]
  );

  const setAmbientSound = useCallback(
    async (preset: AmbientPreset, volume?: number) => {
      const nextVol = volume !== undefined ? volume : ambientVolume;
      if (volume !== undefined) setAmbientVolume(nextVol);
      if (preset === 'off') {
        stopSoundscape();
        setAmbientPreset('off');
        return;
      }
      if (preset === ambientPreset && volume !== undefined) {
        setSoundscapeVolume(nextVol);
        return;
      }
      const started = await startSoundscape(preset, nextVol);
      setAmbientPreset(started);
    },
    [ambientPreset, ambientVolume]
  );

  const reconcileRef = useRef(reconcileOutboxNow);
  reconcileRef.current = reconcileOutboxNow;

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      void reconcileRef.current();
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      stopSoundscape();
    };
  }, []);

  // Subscribe to real durable Google Sheets sync queue length & per-user offline outbox count
  useEffect(() => {
    const unsubQueue = googleSheetsService.subscribeQueue(setSyncQueueCount);
    void googleSheetsService.refreshQueueCount();
    return () => unsubQueue();
  }, [firebaseUser?.uid]);

  useEffect(() => {
    if (!firebaseUser?.uid) {
      setOfflineOutboxCount(0);
      return;
    }
    return offlineOutbox.subscribe(firebaseUser.uid, setOfflineOutboxCount);
  }, [firebaseUser?.uid]);

  const toggleTheme = useCallback(() => {
    const nextColorMode: 'light' | 'dark' = resolvedThemeMode === 'dark' ? 'light' : 'dark';
    const nextConfig: ThemeConfig = {
      ...themeConfig,
      colorMode: nextColorMode,
    };
    void applyThemeConfig(nextConfig, activeSavedThemeId, true);
  }, [resolvedThemeMode, themeConfig, activeSavedThemeId, applyThemeConfig]);

  // Run Firebase connection health check once on mount (not on every refreshKey bump)
  useEffect(() => {
    testConnection().catch(console.error);
  }, []);

  // Keep refs in sync for async callbacks
  useEffect(() => {
    isRunningRef.current = isRunning;
    timerModeRef.current = timerMode;
  }, [isRunning, timerMode]);

  // Load user & settings from API on mount and auth user change (decoupled from refreshKey)
  useEffect(() => {
    let cancelled = false;
    const gen = authGenerationRef.current;
    api
      .getMe()
      .then(({ user: u, settings: s }) => {
        if (cancelled || authGenerationRef.current !== gen) return;
        setUser((prev) => prev || u);
        setSettings(s);

        if (!initialThemeLoadedRef.current) {
          initialThemeLoadedRef.current = true;
          if (s.themeConfig) {
            setThemeConfig(sanitizeThemeConfig(s.themeConfig));
          } else if (s.theme === 'light' || s.theme === 'dark' || s.theme === 'system') {
            setThemeConfig((prev) => ({ ...prev, colorMode: s.theme }));
          }
          if (Array.isArray(s.savedThemes)) {
            setSavedThemes(s.savedThemes);
          }
          if (s.activeSavedThemeId !== undefined) {
            setActiveSavedThemeId(s.activeSavedThemeId ?? null);
          }
        }

        if (s.googleSpreadsheetId) {
          setGoogleSpreadsheetId(s.googleSpreadsheetId);
        }
        if (s.lastSyncedAt) {
          setLastSyncedAt(s.lastSyncedAt);
        }
        const rawWorkMin = Number(s.pomodoroWorkDuration);
        const safeWorkMin =
          Number.isFinite(rawWorkMin) && rawWorkMin >= 1 ? Math.min(180, Math.round(rawWorkMin)) : 25;
        const initialSecs = safeWorkMin * 60;
        if (!isRunningRef.current && !timerModifiedByUserRef.current && timerModeRef.current === 'work') {
          setTimeLeft(initialSecs);
          timeLeftRef.current = initialSecs;
          setTotalDuration(initialSecs);
          totalDurationRef.current = initialSecs;
        }
      })
      .catch((err) => {
        if (!cancelled) console.error('Failed to load user info:', err);
      });
    return () => {
      cancelled = true;
    };
  }, [firebaseUser?.uid]);

  // Listen to Firebase Auth state & restore user's last selected theme on login
  useEffect(() => {
    const unsubscribe = initAuthListener(
      async (fbUser, token) => {
        authGenerationRef.current += 1;
        const gen = authGenerationRef.current;
        setFirebaseUser(fbUser);
        setAuthStatus('authenticated');
        clientDataCache.setActiveUser(fbUser.uid);
        if (token) setGoogleAccessToken(token);

        setUser({
          id: fbUser.uid,
          email: fbUser.email || 'user@gmail.com',
          name: fbUser.displayName || 'Focus User',
          avatarUrl: fbUser.photoURL || '',
          createdAt: new Date().toISOString(),
        });

        if (provisionedFocusFlowUidRef.current !== fbUser.uid) {
          provisionedFocusFlowUidRef.current = fbUser.uid;
          setIsProvisioningFocusFlowId(true);
          api
            .provisionFocusFlowId()
            .then((res) => {
              if (authGenerationRef.current !== gen) return;
              setFocusFlowId(res.focusFlowId);
              setFocusFlowIdStatus(res.status);
              setUser((prev) =>
                prev
                  ? { ...prev, focusFlowId: res.focusFlowId, focusFlowIdStatus: res.status }
                  : prev
              );
              if (res.created) {
                setPendingFocusFlowIdOnboarding(res.focusFlowId);
              }
            })
            .catch((err) => {
              if (authGenerationRef.current === gen && provisionedFocusFlowUidRef.current === fbUser.uid) {
                provisionedFocusFlowUidRef.current = null;
              }
              console.warn('[FocusFlow ID] Provisioning skipped/failed:', err);
            })
            .finally(() => {
              if (authGenerationRef.current === gen) {
                setIsProvisioningFocusFlowId(false);
              }
            });
        }

        api
          .getPomodoroSettings()
          .then((pSet) => {
            if (authGenerationRef.current !== gen) return;
            if (pSet) {
              setPomodoroSettings(pSet);
              pomodoroSettingsRef.current = pSet;
              if (pSet.ambientPreset && pSet.ambientPreset !== 'off') {
                startSoundscape(pSet.ambientPreset as AmbientPreset, pSet.ambientVolume ?? 0.35);
              }
            }
          })
          .catch(console.warn);

        // Restore user-partitioned timer state on login
        try {
          const userTimer = loadInitialTimerState(
            typeof window !== 'undefined' ? window.localStorage : null,
            Date.now(),
            fbUser.uid
          );
          const hasSavedAssociations = Boolean(
            userTimer.activeTaskId ||
              userTimer.activeStudySubjectCode ||
              userTimer.activeStudyTopicId ||
              userTimer.activeStudyActivityType ||
              userTimer.activePresetId ||
              userTimer.activeSessionId
          );
          if (userTimer.isExpired && userTimer.timerMode === 'work' && userTimer.sessionStartTime) {
            finalizeExpiredSessionRef.current?.(userTimer, fbUser.uid);
          } else if (userTimer.isRunning || userTimer.timerMode !== 'work' || userTimer.timeLeft !== 25 * 60) {
            setTimerEngineState(userTimer.timerEngine);
            setTimerMode(userTimer.timerMode);
            setTimeLeft(userTimer.timeLeft);
            timeLeftRef.current = userTimer.timeLeft;
            setTotalDuration(userTimer.totalDuration);
            totalDurationRef.current = userTimer.totalDuration;
            targetEndTimeMsRef.current = userTimer.targetEndTimeMs;
            stopwatchStartMsRef.current = userTimer.stopwatchStartMs;
            stopwatchElapsedRef.current = userTimer.stopwatchElapsed;
            setStopwatchElapsed(userTimer.stopwatchElapsed);
            sessionStartTimeRef.current = userTimer.sessionStartTime;
            setIsRunning(userTimer.isRunning);
            setActiveTaskId(userTimer.activeTaskId);
            setActiveStudySubjectCode(userTimer.activeStudySubjectCode);
            setActiveStudyTopicId(userTimer.activeStudyTopicId);
            setActiveStudyActivityType(userTimer.activeStudyActivityType);
            activeSessionIdRef.current = userTimer.activeSessionId;
            setActiveSessionIdState(userTimer.activeSessionId);
            activePresetIdRef.current = userTimer.activePresetId;
            setActivePresetId(userTimer.activePresetId);
            if (userTimer.isRunning) {
              setTimerSyncVersion((v) => v + 1);
            }
          } else if (hasSavedAssociations) {
            setActiveTaskId(userTimer.activeTaskId);
            setActiveStudySubjectCode(userTimer.activeStudySubjectCode);
            setActiveStudyTopicId(userTimer.activeStudyTopicId);
            setActiveStudyActivityType(userTimer.activeStudyActivityType);
            activeSessionIdRef.current = userTimer.activeSessionId;
            setActiveSessionIdState(userTimer.activeSessionId);
            activePresetIdRef.current = userTimer.activePresetId;
            setActivePresetId(userTimer.activePresetId);
          }
        } catch {
          // Ignore timer restore errors
        }

        if (restoredFirebaseUidRef.current !== fbUser.uid) {
          restoredFirebaseUidRef.current = fbUser.uid;
          setThemeSyncState('syncing');
          try {
            if (auth.currentUser?.uid !== fbUser.uid) return;
            const remoteSettings = await firestoreService.getSettings(fbUser.uid);
            if (auth.currentUser?.uid !== fbUser.uid) return;

            if (remoteSettings && (remoteSettings.themeConfig || remoteSettings.savedThemes || remoteSettings.theme)) {
              const restoredConfig = remoteSettings.themeConfig
                ? sanitizeThemeConfig(remoteSettings.themeConfig)
                : sanitizeThemeConfig({
                    ...DEFAULT_THEME_CONFIG,
                    colorMode: remoteSettings.theme || 'dark',
                  });

              const restoredSaved = Array.isArray(remoteSettings.savedThemes)
                ? remoteSettings.savedThemes
                : [];
              const restoredActiveId = remoteSettings.activeSavedThemeId ?? null;

              setThemeConfig(restoredConfig);
              setSavedThemes(restoredSaved);
              setActiveSavedThemeId(restoredActiveId);
              setSettings((prev) =>
                prev
                  ? {
                      ...prev,
                      theme: restoredConfig.colorMode,
                      themeConfig: restoredConfig,
                      savedThemes: restoredSaved,
                      activeSavedThemeId: restoredActiveId,
                    }
                  : prev
              );
              setThemeSyncState('cloud-synced');
            } else {
              // First login for this user: back up current active theme config to Firestore
              const current = readCachedThemeConfig();
              await firestoreService.saveSettings(fbUser.uid, {
                userId: fbUser.uid,
                theme: current.colorMode,
                themeConfig: current,
                savedThemes,
                activeSavedThemeId,
              });
              setThemeSyncState('cloud-synced');
            }
          } catch (err) {
            console.warn('Could not restore theme from Firestore (offline or unavailable):', err);
            setThemeSyncState('offline');
          }
          if (auth.currentUser?.uid === fbUser.uid && offlineOutbox.count(fbUser.uid) > 0) {
            const recResult = await api.reconcileOfflineOutbox(fbUser.uid).catch(() => ({
              reconciled: 0,
              failed: 0,
            }));
            if (recResult.reconciled > 0) {
              showToast(
                `Synced ${recResult.reconciled} pending offline record${recResult.reconciled > 1 ? 's' : ''} to Firestore.`,
                'success'
              );
            }
          }
          triggerRefresh();
        }
      },
      () => {
        const hadFbUser = restoredFirebaseUidRef.current !== null;
        if (hadFbUser) {
          clearUserScopedState();
          triggerRefresh();
        }
        setAuthStatus('guest');
      }
    );

    return () => unsubscribe();
  }, [clearUserScopedState]);

  // Load tasks & evaluate deterministic notifications (ignore theme-only settings changes)
  const notifSettingsKey = `${settings?.currency || ''}|${settings?.timezone || ''}|${settings?.dailyFocusGoalMinutes || ''}`;
  useEffect(() => {
    const gen = authGenerationRef.current;
    Promise.all([
      api.getTasks().catch(() => [] as Task[]),
      api.getBills().catch(() => []),
      api.getDashboard().catch(() => null),
      api.getFinanceSummary().catch(() => null),
      api.getSavingsGoals().catch(() => []),
      api.getExpenses().catch(() => []),
      api.getHabits().catch(() => [] as Habit[]),
    ])
      .then(([taskList, billList, dashData, finSummary, goalList, expenseList, habitList]) => {
        if (authGenerationRef.current !== gen) return;
        setTasks(taskList);
        setHabits(habitList);
        const items = evaluateDeterministicNotifications({
          settings,
          tasks: taskList,
          bills: billList,
          dashboard: dashData,
          financeSummary: finSummary,
          savingsGoals: goalList,
          expenses: expenseList,
          syncLastError,
          habits: habitList,
        });
        setNotifications(items);
      })
      .catch(console.error);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey, notifSettingsKey, syncLastError]);

  const activeTask = tasks.find((t) => t.id === activeTaskId) || null;
  const liveSessionStartRef = useRef<string | null>(null);

  // Global Live "Studying Now" presence heartbeat (runs across all tabs so Leaderboard / 3D Study Room stay in sync)
  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (!uid) return;

    const isActivelyStudying =
      isRunning && (timerEngine === 'stopwatch' || timerEngine === 'countdown' || timerMode === 'work');
    const isShortPauseOrBreak =
      (!isRunning && Boolean(activeSessionId)) ||
      timerMode === 'short_break' ||
      timerMode === 'long_break';

    if (!isActivelyStudying) {
      if (liveSessionStartRef.current || isShortPauseOrBreak) {
        liveSessionStartRef.current = null;
        void updateLiveStudyPresence({ uid, isStudyingNow: false });
      }
      if (isShortPauseOrBreak) {
        void updateStudyRoomActivity({ uid, activity: 'break' });
      }
      return;
    }

    if (!liveSessionStartRef.current) {
      liveSessionStartRef.current = new Date().toISOString();
    }
    const activeSubject =
      activeStudySubjectCode || activeTask?.title || 'Deep Focus';
    const sessionStartedAt = liveSessionStartRef.current;

    void updateStudyRoomActivity({ uid, activity: 'studying' });
    void updateLiveStudyPresence({
      uid,
      isStudyingNow: true,
      activeSubject,
      sessionStartedAt,
    });

    const heartbeatId = window.setInterval(() => {
      void updateLiveStudyPresence({
        uid,
        isStudyingNow: true,
        activeSubject,
        sessionStartedAt,
      });
    }, 120_000);

    return () => {
      window.clearInterval(heartbeatId);
    };
  }, [firebaseUser?.uid, isRunning, timerEngine, timerMode, activeSessionId, activeStudySubjectCode, activeTask?.title]);

  const updateSettings = async (
    newSettings: Partial<UserSettings>,
    options?: { silent?: boolean; skipRefresh?: boolean }
  ) => {
    try {
      const res = await api.updateSettings(newSettings);
      setSettings(res.settings);
      if (newSettings.themeConfig) {
        setThemeConfig(sanitizeThemeConfig(newSettings.themeConfig));
      } else if (newSettings.theme) {
        setThemeConfig((prev) => ({ ...prev, colorMode: newSettings.theme! }));
      }
      if (newSettings.googleSpreadsheetId) setGoogleSpreadsheetId(newSettings.googleSpreadsheetId);
      if (newSettings.lastSyncedAt) setLastSyncedAt(newSettings.lastSyncedAt);

      if (!options?.silent) {
        showToast('Settings saved successfully', 'success');
      }
      if (!options?.skipRefresh && !options?.silent) {
        triggerRefresh();
      }
    } catch {
      if (!options?.silent) {
        showToast('Failed to update settings', 'error');
      }
    }
  };

  const updatePomodoroSettings = useCallback(
    async (patch: Partial<PomodoroSettings>) => {
      setPomodoroSettings((prev) => {
        const merged: PomodoroSettings = {
          ...prev,
          ...patch,
          updatedAt: new Date().toISOString(),
        };
        pomodoroSettingsRef.current = merged;
        return merged;
      });

      try {
        const saved = await api.savePomodoroSettings(patch);
        if (saved) {
          setPomodoroSettings(saved);
          pomodoroSettingsRef.current = saved;
        }
        showToast('Timer preferences saved', 'success');
      } catch (err) {
        console.warn('Failed to save Pomodoro settings:', err);
      }
    },
    [showToast]
  );

  const applyPomodoroPreset = useCallback(
    (preset: PomodoroPreset) => {
      const focusMins = preset.workDuration || preset.focusDuration || 25;
      setActivePresetId(preset.id);
      activePresetIdRef.current = preset.id;
      setPomodoroSettings((prev) => ({
        ...prev,
        focusDuration: focusMins,
        shortBreakDuration: preset.shortBreakDuration,
        longBreakDuration: preset.longBreakDuration,
        longBreakInterval: preset.longBreakInterval,
        autoStartBreaks: preset.autoStartBreaks ?? prev.autoStartBreaks,
        autoStartFocus: preset.autoStartFocus ?? prev.autoStartFocus,
      }));

      if (!isRunning && timerEngine === 'pomodoro') {
        const mins =
          timerMode === 'work'
            ? focusMins
            : timerMode === 'short_break'
            ? preset.shortBreakDuration
            : preset.longBreakDuration;
        const durSec = Math.max(60, Math.round(mins * 60));
        setTimeLeft(durSec);
        timeLeftRef.current = durSec;
        setTotalDuration(durSec);
        totalDurationRef.current = durSec;
      }

      saveTimerState(
        {
          activePresetId: preset.id,
        },
        typeof window !== 'undefined' ? window.localStorage : null,
        firebaseUser?.uid
      );
      void api
        .savePomodoroSettings({
          focusDuration: focusMins,
          shortBreakDuration: preset.shortBreakDuration,
          longBreakDuration: preset.longBreakDuration,
          longBreakInterval: preset.longBreakInterval,
          autoStartBreaks: preset.autoStartBreaks ?? pomodoroSettingsRef.current.autoStartBreaks,
          autoStartFocus: preset.autoStartFocus ?? pomodoroSettingsRef.current.autoStartFocus,
        })
        .catch(() => {});
      showToast(`Applied preset: ${preset.name}`, 'info');
    },
    [isRunning, timerEngine, timerMode, firebaseUser?.uid, showToast]
  );

  // Expired Timer Recovery helper (Tab reopen or sleep/wake completion)
  const finalizeExpiredSession = useCallback(
    (timerState: InitialTimerStateResult, targetUserId?: string | null) => {
      if (!timerState.isExpired || timerState.timerMode !== 'work' || !timerState.sessionStartTime) {
        return;
      }
      const startedAt = timerState.sessionStartTime;
      const endedAt = timerState.targetEndTimeMs
        ? new Date(timerState.targetEndTimeMs).toISOString()
        : new Date().toISOString();
      const safeDurationSecs = Math.max(60, Math.round(timerState.totalDuration || 1500));
      const durationMin = Math.max(1, Math.round(safeDurationSecs / 60));

      const completionKey = `comp_expired_${timerState.activeSessionId || startedAt}_${durationMin}`;
      const storage = typeof window !== 'undefined' ? window.localStorage : null;
      const isLeader = acquireCompletionLock(completionKey, storage);
      if (!isLeader) {
        clearTimerState(storage, targetUserId);
        return;
      }

      const fallbackCreatePayload = {
        ...(timerState.activeSessionId ? { id: timerState.activeSessionId } : {}),
        mode: 'work' as const,
        durationMinutes: durationMin,
        durationSeconds: safeDurationSecs,
        actualDurationSeconds: safeDurationSecs,
        completed: true,
        status: 'completed' as const,
        endReason: 'completed' as const,
        startedAt,
        endedAt,
        taskId: timerState.activeTaskId || undefined,
        subjectCode: timerState.activeStudySubjectCode || undefined,
        topicId: timerState.activeStudyTopicId || undefined,
        activityType:
          timerState.activeStudyActivityType ||
          (timerState.activeStudySubjectCode || timerState.activeStudyTopicId ? 'study' : undefined),
      };

      const persistPromise: Promise<FocusSession> = timerState.activeSessionId
        ? api
            .updateFocusSession(timerState.activeSessionId, {
              mode: 'work',
              durationMinutes: durationMin,
              durationSeconds: safeDurationSecs,
              startedAt,
              completed: true,
              status: 'completed',
              actualDurationSeconds: safeDurationSecs,
              endedAt,
              endReason: 'completed',
              taskId: timerState.activeTaskId || undefined,
              subjectCode: timerState.activeStudySubjectCode || undefined,
              topicId: timerState.activeStudyTopicId || undefined,
              activityType: fallbackCreatePayload.activityType,
            })
            .catch(() => api.createFocusSession(fallbackCreatePayload))
        : api.createFocusSession(fallbackCreatePayload);

      void persistPromise
        .then(async (savedSession: FocusSession) => {
          clearTimerState(storage, targetUserId);

          if (timerState.activeStudyTopicId && timerState.activeStudyActivityType === 'practice') {
            void patchAndDispatchTopicFlag({
              uid: targetUserId || auth.currentUser?.uid,
              topicId: timerState.activeStudyTopicId,
              flag: 'practice',
              timezone: settingsRef.current?.timezone,
            }).catch(console.warn);
          } else if (timerState.activeStudyTopicId && timerState.activeStudyActivityType === 'theory') {
            void patchAndDispatchTopicFlag({
              uid: targetUserId || auth.currentUser?.uid,
              topicId: timerState.activeStudyTopicId,
              flag: 'theory',
              timezone: settingsRef.current?.timezone,
            }).catch(console.warn);
          }

          const syncUid = targetUserId || auth.currentUser?.uid;
          if (syncUid) {
            void api
              .getFocusSessions()
              .then((allSessions) =>
                syncUserLeaderboardStats({
                  uid: syncUid,
                  displayName: auth.currentUser?.displayName || undefined,
                  sessions: Array.isArray(allSessions) ? allSessions : [savedSession],
                  timezone: settingsRef.current?.timezone,
                  onlyIfExists: true,
                })
              )
              .catch(() => {});
          }

          if (savedSession?.id) {
            notifyHunterVerifiedFocusCompletion({
              uid: syncUid || null,
              session: savedSession,
              source: 'expired_recovery',
              label: savedSession.taskTitle || savedSession.subjectCode || 'Focus Dungeon',
              timezone: settingsRef.current?.timezone,
            });
          }

          if (durationMin >= 5 && savedSession?.id) {
            void api
              .awardXP({
                eventId: `focus_${savedSession.id}`,
                source: 'focus_session',
                sourceId: savedSession.id,
              })
              .catch(() => {});
          }

          triggerRefresh();
          showToast(`Recovered & saved ${durationMin} min focus session!`, 'success');

          try {
            await syncCoordinator.syncMutation(
              'Focus_Sessions',
              [
                savedSession.id,
                formatDateInTimezone(savedSession.startedAt, settings?.timezone),
                'WORK',
                savedSession.durationMinutes,
                savedSession.taskTitle ||
                  (savedSession.subjectCode
                    ? `Study: ${savedSession.subjectCode}${savedSession.activityType ? ` (${savedSession.activityType})` : ''}`
                    : 'Focus Session'),
                'YES',
                savedSession.startedAt,
                savedSession.endedAt,
              ],
              'append',
              `Focus_Sessions_append_${savedSession.id}`
            );
          } catch (syncErr) {
            console.warn('[Focus] Sheets sync deferred after expired session recovery:', syncErr);
          }
        })
      return () => {
        // placeholder
      };
    },
    [triggerRefresh, showToast]
  );

  useEffect(() => {
    finalizeExpiredSessionRef.current = finalizeExpiredSession;
  }, [finalizeExpiredSession]);

  // Expired Timer Recovery (Tab reopen or sleep/wake completion for initial guest/fallback timer)
  useEffect(() => {
    if (guestInitialRecoveryDoneRef.current) return;
    guestInitialRecoveryDoneRef.current = true;
    if (initialTimer.isExpired) {
      finalizeExpiredSession(initialTimer, null);
    }
  }, [finalizeExpiredSession, initialTimer]);

  const reseedData = async () => {
    try {
      await api.reseed();
      showToast('Database reset to premium demo state', 'success');
      triggerRefresh();
    } catch {
      showToast('Failed to reset data', 'error');
    }
  };

  const clearAllData = async () => {
    try {
      await api.clearWorkspace();
      showToast('All workspace records cleared successfully', 'success');
      triggerRefresh();
    } catch {
      showToast('Failed to clear workspace data', 'error');
    }
  };

  // Google Sign-In, Incremental Sheets Auth & Sign-Out handlers
  const signInWithGoogle = async () => {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      const { user: fbUser, accessToken } = await fbSignInWithGoogle();
      setFirebaseUser(fbUser);
      if (accessToken) {
        setGoogleAccessToken(accessToken);
      }
      showToast(`Welcome back, ${fbUser.displayName || 'User'}!`, 'success');
      triggerRefresh();
    } catch (err: unknown) {
      console.error('Sign in failed:', err);
      const diagnostic = classifyFirebaseAuthError(err, {
        scopeMode: 'basic',
        userEmail: firebaseUser?.email,
      });
      setAuthError(diagnostic);
      showToast(`${diagnostic.title} (${diagnostic.code})`, 'error');
    } finally {
      setIsSigningIn(false);
    }
  };

  const signInWithEmail = async (email: string, password: string) => {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      const { user: fbUser } = await fbSignInWithEmail(email, password);
      setFirebaseUser(fbUser);
      showToast(`Welcome back, ${fbUser.displayName || fbUser.email || 'User'}!`, 'success');
      triggerRefresh();
    } catch (err: unknown) {
      console.error('Email sign in failed:', err);
      const diagnostic = classifyFirebaseAuthError(err, {
        scopeMode: 'basic',
        userEmail: email,
      });
      setAuthError(diagnostic);
      showToast(`${diagnostic.title} (${diagnostic.code})`, 'error');
      throw err;
    } finally {
      setIsSigningIn(false);
    }
  };

  const signUpWithEmail = async (email: string, password: string) => {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      const { user: fbUser } = await fbSignUpWithEmail(email, password);
      setFirebaseUser(fbUser);
      showToast(`Account created! Welcome, ${fbUser.displayName || fbUser.email || 'User'}!`, 'success');
      triggerRefresh();
    } catch (err: unknown) {
      console.error('Email sign up failed:', err);
      const diagnostic = classifyFirebaseAuthError(err, {
        scopeMode: 'basic',
        userEmail: email,
      });
      setAuthError(diagnostic);
      showToast(`${diagnostic.title} (${diagnostic.code})`, 'error');
      throw err;
    } finally {
      setIsSigningIn(false);
    }
  };

  const signInWithFocusFlowId = async (rawId: string) => {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      const { customToken } = await api.loginWithFocusFlowId(rawId);
      const { user: fbUser } = await fbSignInWithFocusFlowToken(customToken);
      setFirebaseUser(fbUser);
      showToast(`Welcome back, ${fbUser.displayName || fbUser.email || 'User'}!`, 'success');
      triggerRefresh();
    } catch (err: unknown) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Unable to sign in. Please try again.';
      throw new Error(message);
    } finally {
      setIsSigningIn(false);
    }
  };

  const authorizeGoogleSheets = async (): Promise<string | null> => {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      const { user: fbUser, accessToken } = await fbAuthorizeGoogleSheets(firebaseUser?.email);
      setFirebaseUser(fbUser);
      setGoogleAccessToken(accessToken);
      showToast('Google Sheets permissions granted!', 'success');
      triggerRefresh();
      return accessToken;
    } catch (err: unknown) {
      console.error('Google Sheets authorization failed:', err);
      const diagnostic = classifyFirebaseAuthError(err, {
        scopeMode: 'sheets',
        userEmail: firebaseUser?.email,
      });
      setAuthError(diagnostic);
      showToast(`${diagnostic.title} (${diagnostic.code})`, 'error');
      return null;
    } finally {
      setIsSigningIn(false);
    }
  };

  const authorizeSheetHubReadOnly = async (): Promise<string | null> => {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      const { user: fbUser, accessToken } = await fbAuthorizeSheetHubReadOnly(firebaseUser?.email);
      setFirebaseUser(fbUser);
      showToast('Google Sheets read-only permissions granted!', 'success');
      triggerRefresh();
      return accessToken;
    } catch (err: unknown) {
      console.error('Google Sheets read-only authorization failed:', err);
      const diagnostic = classifyFirebaseAuthError(err, {
        scopeMode: 'sheet_hub_readonly',
        userEmail: firebaseUser?.email,
      });
      setAuthError(diagnostic);
      showToast(`${diagnostic.title} (${diagnostic.code})`, 'error');
      return null;
    } finally {
      setIsSigningIn(false);
    }
  };

  const authorizeSheetHubWrite = async (): Promise<string | null> => {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      const { user: fbUser, accessToken } = await fbAuthorizeSheetHubWrite(firebaseUser?.email);
      setFirebaseUser(fbUser);
      showToast('Google Sheets edit permissions granted!', 'success');
      triggerRefresh();
      return accessToken;
    } catch (err: unknown) {
      console.error('Google Sheets write authorization failed:', err);
      const diagnostic = classifyFirebaseAuthError(err, {
        scopeMode: 'sheets',
        userEmail: firebaseUser?.email,
      });
      setAuthError(diagnostic);
      showToast(`${diagnostic.title} (${diagnostic.code})`, 'error');
      return null;
    } finally {
      setIsSigningIn(false);
    }
  };

  const authorizeSheetHubDualCopy = async (): Promise<string | null> => {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      // First attempt Google Identity Services Token Client with focus-flow-by-atif OAuth Client ID
      const accessToken = await requestGoogleDriveToken({
        loginHint: firebaseUser?.email || null,
      });
      if (accessToken) {
        setSheetHubWriteAccessToken(accessToken);
        showToast('Google Drive & Sheets permissions granted via FocusFlow OAuth!', 'success');
        triggerRefresh();
        return accessToken;
      }
      return null;
    } catch (err: unknown) {
      console.error('Google Drive & Sheets authorization failed:', err);
      const diagnostic = classifyFirebaseAuthError(err, {
        scopeMode: 'sheets',
        userEmail: firebaseUser?.email,
      });
      setAuthError(diagnostic);
      showToast(`${diagnostic.title} (${diagnostic.code})`, 'error');
      return null;
    } finally {
      setIsSigningIn(false);
    }
  };

  const signOutGoogle = async () => {
    try {
      await fbSignOut();
      clearUserScopedState();
      showToast('Signed out of Google account', 'info');
      triggerRefresh();
    } catch {
      showToast('Sign out failed', 'error');
    }
  };

  const handleSheetsSyncError = (err: unknown, fallbackLabel: string): string => {
    setSyncStatus('error');
    const msg = err instanceof Error ? err.message : fallbackLabel;
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    const status =
      err && typeof err === 'object' && 'status' in err
        ? Number((err as { status?: unknown }).status || 0)
        : 0;

    setSyncLastError(msg);

    if (
      code === 'SHEETS_AUTH_REQUIRED' ||
      status === 401 ||
      /\b401\b|UNAUTHENTICATED|invalid authentication credentials|Invalid Credentials|insufficient authentication scopes/i.test(
        msg
      )
    ) {
      fbSetAccessToken(null);
      setGoogleAccessToken(null);
      setAuthError(
        classifyFirebaseAuthError(
          { code: 'auth/access-denied', message: msg },
          { scopeMode: 'sheets', userEmail: firebaseUser?.email }
        )
      );
    }

    return msg;
  };

  // Google Sheets Workbook Management
  const createOrConnectSpreadsheet = async (): Promise<string> => {
    const confirmed = await confirmAction({
      title: 'Create 23-Tab Master Google Sheet',
      message:
        'This will create a new "FocusFlow & Finance" spreadsheet in your Google Drive with 23 formatted worksheets, live formulas, and charts, then sync your current FocusFlow records into it.',
      confirmLabel: 'Create & Sync Workbook',
      cancelLabel: 'Cancel',
      tone: 'primary',
    });
    if (!confirmed) {
      return '';
    }

    let token: string | null = googleAccessToken;
    if (!token) {
      token = await getAccessToken();
    }
    if (!token) {
      token = await authorizeGoogleSheets();
    }
    if (!token) {
      return '';
    }

    setSyncStatus('syncing');
    setSyncLastError(null);
    try {
      showToast('Creating executive master workbook with 23 styled worksheets, charts & live formulas...', 'info');
      const spreadsheetId = await googleSheetsService.createMasterWorkbook(token);
      setGoogleSpreadsheetId(spreadsheetId);

      await updateSettings({
        googleSpreadsheetId: spreadsheetId,
        lastSyncedAt: new Date().toISOString(),
      });

      await syncNowToGoogleSheets(spreadsheetId, token);

      showToast('Executive Google Sheets workbook initialized with all 23 worksheets!', 'success');
      setSyncStatus('synced');
      return spreadsheetId;
    } catch (err: unknown) {
      const msg = handleSheetsSyncError(err, 'Spreadsheet setup failed');
      showToast(msg, 'error');
      throw err;
    }
  };

  const syncNowToGoogleSheets = async (targetSheetId?: string, overrideToken?: string) => {
    const sId = targetSheetId || googleSpreadsheetId;
    if (!sId) {
      showToast('Please initialize your Google Sheets master workbook first', 'info');
      return;
    }

    if (!overrideToken) {
      const confirmed = await confirmAction({
        title: 'Sync Data to Google Sheets',
        message:
          'This will update synced data ranges across all 23 worksheets in your connected Google Spreadsheet using your latest FocusFlow & Finance records.',
        itemLabel: `Spreadsheet ID: ${sId}`,
        confirmLabel: 'Sync Now',
        cancelLabel: 'Cancel',
        tone: 'primary',
      });
      if (!confirmed) {
        return;
      }
    }

    let token: string | null = overrideToken || googleAccessToken;

    if (!token) {
      token = await getAccessToken();
    }
    if (!token) {
      token = await authorizeGoogleSheets();
    }
    if (!token) {
      return;
    }

    setSyncStatus('syncing');
    setSyncLastError(null);
    try {
      const [
        sessions,
        focusStats,
        incomes,
        recurring,
        expenses,
        bills,
        paymentHistory,
        financeSummary,
        tasks,
        envelopes,
        savingsGoals,
        syncQueue,
      ] = await Promise.all([
        api.getFocusSessions(),
        api.getFocusStats(),
        api.getIncomes(),
        api.getRecurringExpenses(),
        api.getExpenses(),
        api.getBills(),
        api.getPaymentHistory(),
        api.getFinanceSummary(),
        api.getTasks(),
        api.getEnvelopes(),
        api.getSavingsGoals(),
        api.getSyncQueue().catch(() => []),
      ]);

      await googleSheetsService.syncAllData(sId, token, {
        sessions,
        focusStats,
        incomes,
        recurring,
        expenses,
        bills,
        paymentHistory,
        financeSummary,
        tasks,
        envelopes,
        savingsGoals,
        syncQueue,
        userSettings: settings,
      });

      const flushed = await googleSheetsService.flushQueue(sId, token);
      if (flushed > 0) {
        console.log(`[Sync] Flushed ${flushed} pending durable sync operations.`);
      }

      const nowIso = new Date().toISOString();
      setLastSyncedAt(nowIso);
      setSyncStatus('synced');
      const activeOps = (await api.getSyncQueue().catch(() => [])).filter((o) => o.status !== 'completed');
      setSyncQueueCount(activeOps.length);
      setSyncLastError(googleSheetsService.getLastError());
      await updateSettings({ lastSyncedAt: nowIso }, { silent: true });
      showToast('Executive Google Sheets workbook synchronized successfully!', 'success');
    } catch (err: unknown) {
      const msg = handleSheetsSyncError(err, 'Sync failed');
      showToast(`Sync failed: ${msg}`, 'error');
    }
  };

  const historicalResyncToGoogleSheets = async () => {
    if (!googleSpreadsheetId) {
      showToast('Please initialize your Google Sheets master workbook first', 'info');
      return;
    }
    let token: string | null = googleAccessToken;
    if (!token) {
      token = await getAccessToken();
    }
    if (!token) {
      token = await authorizeGoogleSheets();
    }
    if (!token) {
      return;
    }

    const confirmed = await confirmAction({
      title: 'Confirm Historical Resync',
      message:
        'This verifies your spreadsheet metadata, dynamically clears synced ledger ranges while preserving your charts, formatting, formulas, and column widths, and rebuilds all 23 worksheets from Firestore.',
      itemLabel: `Spreadsheet ID: ${googleSpreadsheetId}`,
      confirmLabel: 'Yes, Run Historical Resync',
      cancelLabel: 'Cancel',
      tone: 'warning',
    });
    if (!confirmed) return;

    setSyncStatus('syncing');
    try {
      const [
        sessions,
        focusStats,
        incomes,
        recurring,
        expenses,
        bills,
        paymentHistory,
        financeSummary,
        tasks,
        envelopes,
        savingsGoals,
        syncQueue,
      ] = await Promise.all([
        api.getFocusSessions(),
        api.getFocusStats(),
        api.getIncomes(),
        api.getRecurringExpenses(),
        api.getExpenses(),
        api.getBills(),
        api.getPaymentHistory(),
        api.getFinanceSummary(),
        api.getTasks(),
        api.getEnvelopes(),
        api.getSavingsGoals(),
        api.getSyncQueue().catch(() => []),
      ]);

      await googleSheetsService.historicalResync(
        googleSpreadsheetId,
        token,
        {
          sessions,
          focusStats,
          incomes,
          recurring,
          expenses,
          bills,
          paymentHistory,
          financeSummary,
          tasks,
          envelopes,
          savingsGoals,
          syncQueue,
          userSettings: settings,
        },
        true
      );

      const nowIso = new Date().toISOString();
      setLastSyncedAt(nowIso);
      setSyncStatus('synced');
      const activeOps = (await api.getSyncQueue().catch(() => [])).filter((o) => o.status !== 'completed');
      setSyncQueueCount(activeOps.length);
      setSyncLastError(googleSheetsService.getLastError());
      await updateSettings({ lastSyncedAt: nowIso }, { silent: true });
      showToast('Historical resync completed — all 23 worksheets rebuilt safely!', 'success');
    } catch (err: unknown) {
      const msg = handleSheetsSyncError(err, 'Resync failed');
      showToast(`Historical resync failed: ${msg}`, 'error');
    }
  };

  const reapplySheetFormatting = async () => {
    if (!googleSpreadsheetId) {
      showToast('Please initialize your Google Sheets master workbook first', 'info');
      return;
    }
    const confirmed = await confirmAction({
      title: 'Re-apply Google Sheet Formatting',
      message:
        'This will update header styles, number formats, filters, conditional formatting, and column widths across your connected 23-tab Google Spreadsheet.',
      itemLabel: `Spreadsheet ID: ${googleSpreadsheetId}`,
      confirmLabel: 'Apply Formatting',
      cancelLabel: 'Cancel',
      tone: 'warning',
    });
    if (!confirmed) {
      return;
    }

    let token: string | null = googleAccessToken;
    if (!token) {
      token = await getAccessToken();
    }
    if (!token) {
      token = await authorizeGoogleSheets();
    }
    if (!token) {
      return;
    }
    setSyncStatus('syncing');
    setSyncLastError(null);
    try {
      await googleSheetsService.applyFormatting(googleSpreadsheetId, token, true);
      setSyncStatus('synced');
      showToast('Worksheet styling, number formats, and column widths re-applied.', 'success');
    } catch (err: unknown) {
      const msg = handleSheetsSyncError(err, 'Failed to apply formatting');
      showToast(`Formatting update failed: ${msg}`, 'error');
    }
  };

  const clearTimerHandles = useCallback(() => {
    if (intervalRef.current !== null) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    if (autoSwitchTimeoutRef.current !== null) {
      clearTimeout(autoSwitchTimeoutRef.current);
      autoSwitchTimeoutRef.current = null;
    }
  }, []);

  // Cleanup active timer handles on unmount
  useEffect(() => {
    return () => clearTimerHandles();
  }, [clearTimerHandles]);

  const finalizeInterruptedWorkSession = useCallback(
    (reason: 'reset' | 'skipped' | 'abandoned') => {
      const sessId = activeSessionIdRef.current;
      const startedAt = sessionStartTimeRef.current;
      if (
        (timerEngine === 'pomodoro' || timerEngine === 'countdown') &&
        timerMode === 'work' &&
        startedAt &&
        sessId
      ) {
        const liveRemaining =
          targetEndTimeMsRef.current !== null
            ? Math.max(0, Math.ceil((targetEndTimeMsRef.current - Date.now()) / 1000))
            : timeLeftRef.current;
        const plannedSecs = Math.max(1, Math.floor(totalDurationRef.current) || 60);
        const elapsedActiveSecs = Math.max(0, Math.min(plannedSecs, Math.round(plannedSecs - liveRemaining)));
        const qualifiesPartialCredit =
          (reason === 'skipped' || reason === 'reset') && elapsedActiveSecs >= 300;
        const updatePayload = {
          mode: 'work' as const,
          durationMinutes: qualifiesPartialCredit
            ? Math.max(1, Math.round(elapsedActiveSecs / 60))
            : Math.max(1, Math.round(plannedSecs / 60)),
          durationSeconds: plannedSecs,
          startedAt,
          status: (qualifiesPartialCredit ? 'completed' : 'interrupted') as 'completed' | 'interrupted',
          completed: qualifiesPartialCredit,
          actualDurationSeconds: elapsedActiveSecs,
          endedAt: new Date().toISOString(),
          endReason: reason,
          interrupted: !qualifiesPartialCredit,
          pauseCount: pauseCountRef.current,
          totalPauseSeconds: totalPauseSecsRef.current,
        };
        const pendingCreation = pendingSessionCreationRef.current[sessId];
        const persistInterrupted = pendingCreation
          ? pendingCreation
              .then(() => api.updateFocusSession(sessId, updatePayload))
              .catch(() => api.updateFocusSession(sessId, updatePayload))
          : api.updateFocusSession(sessId, updatePayload);
        persistInterrupted
          .then(() => {
            if (qualifiesPartialCredit && firebaseUser?.uid) {
              void api
                .getFocusSessions()
                .then((allSessions) =>
                  syncUserLeaderboardStats({
                    uid: firebaseUser.uid,
                    displayName: firebaseUser.displayName || undefined,
                    sessions: Array.isArray(allSessions) ? allSessions : [],
                    timezone: settingsRef.current?.timezone,
                    onlyIfExists: true,
                  })
                )
                .catch(() => {});
            }
            triggerRefresh();
          })
          .catch(console.warn);
      }
      activeSessionIdRef.current = null;
      setActiveSessionIdState(null);
      sessionStartTimeRef.current = null;
      pauseCountRef.current = 0;
      pauseStartedMsRef.current = null;
      totalPauseSecsRef.current = 0;
    },
    [timerEngine, timerMode, triggerRefresh, firebaseUser]
  );

  // Timer controls
  const switchTimerMode = useCallback(
    (mode: TimerMode, durationMinutes?: number) => {
      clearTimerHandles();
      finalizeInterruptedWorkSession('abandoned');
      targetEndTimeMsRef.current = null;
      completionHandledRef.current = false;
      timerModifiedByUserRef.current = true;
      setIsRunning(false);
      setTimerMode(mode);

      let rawMinutes = 25;
      const curPom = pomodoroSettingsRef.current;
      if (durationMinutes !== undefined) {
        rawMinutes = durationMinutes;
      } else if (curPom) {
        if (mode === 'work') rawMinutes = curPom.focusDuration || 25;
        else if (mode === 'short_break') rawMinutes = curPom.shortBreakDuration || 5;
        else if (mode === 'long_break') rawMinutes = curPom.longBreakDuration || 15;
      } else if (settings) {
        if (mode === 'work') rawMinutes = settings.pomodoroWorkDuration || 25;
        else if (mode === 'short_break') rawMinutes = settings.shortBreakDuration || 5;
        else if (mode === 'long_break') rawMinutes = settings.longBreakDuration || 15;
      } else {
        if (mode === 'work') rawMinutes = 25;
        else if (mode === 'short_break') rawMinutes = 5;
        else if (mode === 'long_break') rawMinutes = 15;
      }

      const clampedMinutes = Number.isFinite(rawMinutes)
        ? Math.max(1, Math.min(180, Math.round(rawMinutes)))
        : mode === 'work'
        ? 25
        : mode === 'short_break'
        ? 5
        : 15;

      const totalSec = clampedMinutes * 60;
      timeLeftRef.current = totalSec;
      totalDurationRef.current = totalSec;
      setTimeLeft(totalSec);
      setTotalDuration(totalSec);

      saveTimerState(
        {
          timerEngine,
          timerMode: mode,
          isRunning: false,
          timeLeft: totalSec,
          totalDuration: totalSec,
          targetEndTimeMs: null,
          stopwatchStartMs: null,
          sessionStartTime: null,
          activeSessionId: null,
        },
        typeof window !== 'undefined' ? window.localStorage : null,
        firebaseUser?.uid
      );
      broadcastTimerEvent({
        type: 'TIMER_SYNC_MODE',
        payload: { mode, durationSecs: totalSec },
      });
    },
    [settings, clearTimerHandles, finalizeInterruptedWorkSession, timerEngine, firebaseUser?.uid]
  );

  const setCustomDuration = useCallback(
    (minutes: number) => {
      clearTimerHandles();
      finalizeInterruptedWorkSession('abandoned');
      targetEndTimeMsRef.current = null;
      completionHandledRef.current = false;
      timerModifiedByUserRef.current = true;
      setIsRunning(false);
      const safeMinutes = Number.isFinite(minutes)
        ? Math.max(1, Math.min(180, Math.round(minutes)))
        : 25;
      const secs = safeMinutes * 60;
      timeLeftRef.current = secs;
      totalDurationRef.current = secs;
      setTimeLeft(secs);
      setTotalDuration(secs);

      saveTimerState(
        {
          isRunning: false,
          timeLeft: secs,
          totalDuration: secs,
          targetEndTimeMs: null,
          sessionStartTime: null,
          activeSessionId: null,
        },
        typeof window !== 'undefined' ? window.localStorage : null,
        firebaseUser?.uid
      );
      broadcastTimerEvent({
        type: 'TIMER_SYNC_MODE',
        payload: { mode: timerMode, durationSecs: secs },
      });
    },
    [clearTimerHandles, finalizeInterruptedWorkSession, timerMode, firebaseUser?.uid]
  );

  const setTimerEngine = useCallback(
    (engine: TimerEngineMode) => {
      clearTimerHandles();
      finalizeInterruptedWorkSession('abandoned');
      targetEndTimeMsRef.current = null;
      stopwatchStartMsRef.current = null;
      completionHandledRef.current = false;
      setIsRunning(false);
      setTimerEngineState(engine);
      if (engine === 'stopwatch') {
        stopwatchElapsedRef.current = 0;
        setStopwatchElapsed(0);
        saveTimerState(
          {
            timerEngine: 'stopwatch',
            isRunning: false,
            stopwatchElapsed: 0,
            stopwatchStartMs: null,
            sessionStartTime: null,
            activeSessionId: null,
          },
          typeof window !== 'undefined' ? window.localStorage : null,
          firebaseUser?.uid
        );
      } else if (engine === 'countdown') {
        const secs = 15 * 60;
        setTimerMode('work');
        timeLeftRef.current = secs;
        totalDurationRef.current = secs;
        setTimeLeft(secs);
        setTotalDuration(secs);
        saveTimerState(
          {
            timerEngine: 'countdown',
            isRunning: false,
            timeLeft: secs,
            totalDuration: secs,
            targetEndTimeMs: null,
            sessionStartTime: null,
            activeSessionId: null,
          },
          typeof window !== 'undefined' ? window.localStorage : null,
          firebaseUser?.uid
        );
      } else {
        const rawFocusMins = pomodoroSettingsRef.current?.focusDuration || settings?.pomodoroWorkDuration || 25;
        const workMins = Math.max(1, Math.min(180, Math.round(rawFocusMins)));
        const secs = workMins * 60;
        setTimerMode('work');
        timeLeftRef.current = secs;
        totalDurationRef.current = secs;
        setTimeLeft(secs);
        setTotalDuration(secs);
        saveTimerState(
          {
            timerEngine: 'pomodoro',
            timerMode: 'work',
            isRunning: false,
            timeLeft: secs,
            totalDuration: secs,
            targetEndTimeMs: null,
            sessionStartTime: null,
            activeSessionId: null,
          },
          typeof window !== 'undefined' ? window.localStorage : null,
          firebaseUser?.uid
        );
      }
      broadcastTimerEvent({
        type: 'TIMER_SYNC_ENGINE',
        payload: { engine },
      });
    },
    [clearTimerHandles, finalizeInterruptedWorkSession, settings, firebaseUser?.uid]
  );

  const startTimer = useCallback(() => {
    clearTimerHandles();
    unlockAudioContext();
    timerModifiedByUserRef.current = true;
    completionHandledRef.current = false;

    if (pauseStartedMsRef.current !== null) {
      totalPauseSecsRef.current += Math.max(0, Math.round((Date.now() - pauseStartedMsRef.current) / 1000));
      pauseStartedMsRef.current = null;
      if (activeSessionIdRef.current) {
        api
          .recordInterruption(activeSessionIdRef.current, {
            eventType: 'resume',
            reason: 'user_resumed',
          })
          .catch(console.warn);
      }
    }

    if (timerEngine === 'stopwatch') {
      const now = Date.now();
      const startMs = now - stopwatchElapsedRef.current * 1000;
      stopwatchStartMsRef.current = startMs;
      if (!sessionStartTimeRef.current) {
        sessionStartTimeRef.current = new Date().toISOString();
      }
      setIsRunning(true);
      playTimerStartSound(settings?.soundEnabled ?? true, settings?.soundVolume);
      saveTimerState(
        {
          timerEngine: 'stopwatch',
          isRunning: true,
          stopwatchStartMs: startMs,
          sessionStartTime: sessionStartTimeRef.current,
          activeTaskId,
          activeStudySubjectCode,
          activeStudyTopicId,
          activeStudyActivityType,
        },
        typeof window !== 'undefined' ? window.localStorage : null,
        firebaseUser?.uid
      );
      broadcastTimerEvent({
        type: 'TIMER_SYNC_START',
        payload: {
          targetEndTimeMs: null,
          stopwatchStartMs: startMs,
          totalDuration: totalDurationRef.current,
          timerMode,
          timerEngine: 'stopwatch',
          sessionStartTime: sessionStartTimeRef.current,
          activeTaskId,
          activeStudySubjectCode,
          activeStudyTopicId,
          activeStudyActivityType,
        },
      });
      return;
    }

    const currentRemaining = Math.max(0, Math.floor(timeLeftRef.current));
    const effectiveSecs =
      currentRemaining > 0 ? currentRemaining : Math.max(60, Math.floor(totalDurationRef.current) || 1500);
    if (currentRemaining <= 0) {
      timeLeftRef.current = effectiveSecs;
      setTimeLeft(effectiveSecs);
    }
    const targetEnd = Date.now() + effectiveSecs * 1000;
    targetEndTimeMsRef.current = targetEnd;

    if (!sessionStartTimeRef.current) {
      sessionStartTimeRef.current = new Date().toISOString();
    }

    if (timerMode === 'work' && !activeSessionIdRef.current) {
      const sessionId = `foc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      activeSessionIdRef.current = sessionId;
      setActiveSessionIdState(sessionId);
      const creationPromise = api.createFocusSession({
        id: sessionId,
        mode: 'work',
        durationMinutes: Math.max(1, Math.round(effectiveSecs / 60)),
        durationSeconds: effectiveSecs,
        actualDurationSeconds: 0,
        completed: false,
        status: 'in_progress',
        presetId: activePresetIdRef.current || undefined,
        taskId: activeTaskId || undefined,
        subjectCode: activeStudySubjectCode || undefined,
        topicId: activeStudyTopicId || undefined,
        activityType: activeStudyActivityType || (activeStudySubjectCode || activeStudyTopicId ? 'study' : undefined),
        startedAt: sessionStartTimeRef.current || new Date().toISOString(),
        endedAt: null,
      });
      pendingSessionCreationRef.current[sessionId] = creationPromise;
      creationPromise
        .catch(console.warn)
        .finally(() => {
          delete pendingSessionCreationRef.current[sessionId];
        });
    }

    setIsRunning(true);
    setTimerSyncVersion((v) => v + 1);
    playTimerStartSound(settings?.soundEnabled ?? true, settings?.soundVolume);

    saveTimerState(
      {
        timerEngine,
        timerMode,
        isRunning: true,
        timeLeft: effectiveSecs,
        totalDuration: totalDurationRef.current,
        targetEndTimeMs: targetEnd,
        stopwatchStartMs: null,
        sessionStartTime: sessionStartTimeRef.current,
        activeSessionId: activeSessionIdRef.current,
        activePresetId: activePresetIdRef.current,
        activeTaskId,
        activeStudySubjectCode,
        activeStudyTopicId,
        activeStudyActivityType,
      },
      typeof window !== 'undefined' ? window.localStorage : null,
      firebaseUser?.uid
    );
    broadcastTimerEvent({
      type: 'TIMER_SYNC_START',
      payload: {
        targetEndTimeMs: targetEnd,
        stopwatchStartMs: null,
        totalDuration: totalDurationRef.current,
        timerMode,
        timerEngine,
        sessionStartTime: sessionStartTimeRef.current,
        activeSessionId: activeSessionIdRef.current,
        activePresetId: activePresetIdRef.current,
        activeTaskId,
        activeStudySubjectCode,
        activeStudyTopicId,
        activeStudyActivityType,
      },
    });
  }, [
    settings,
    clearTimerHandles,
    timerEngine,
    timerMode,
    activeTaskId,
    activeStudySubjectCode,
    activeStudyTopicId,
    activeStudyActivityType,
    firebaseUser?.uid,
  ]);

  const pauseTimer = useCallback(() => {
    clearTimerHandles();
    unlockAudioContext();
    timerModifiedByUserRef.current = true;
    pauseCountRef.current += 1;
    pauseStartedMsRef.current = Date.now();

    if (activeSessionIdRef.current) {
      api
        .recordInterruption(activeSessionIdRef.current, {
          eventType: 'pause',
          reason: 'user_paused',
        })
        .catch(console.warn);
    }

    if (timerEngine === 'stopwatch' && stopwatchStartMsRef.current !== null) {
      const elapsed = Math.max(0, Math.floor((Date.now() - stopwatchStartMsRef.current) / 1000));
      stopwatchElapsedRef.current = elapsed;
      setStopwatchElapsed(elapsed);
      stopwatchStartMsRef.current = null;
      saveTimerState(
        { isRunning: false, stopwatchElapsed: elapsed, stopwatchStartMs: null },
        typeof window !== 'undefined' ? window.localStorage : null,
        firebaseUser?.uid
      );
      broadcastTimerEvent({
        type: 'TIMER_SYNC_PAUSE',
        payload: {
          timeLeft: 0,
          stopwatchElapsed: elapsed,
          timerEngine,
          activeSessionId: activeSessionIdRef.current,
        },
      });
    } else if (targetEndTimeMsRef.current !== null) {
      const remaining = Math.max(0, Math.ceil((targetEndTimeMsRef.current - Date.now()) / 1000));
      timeLeftRef.current = remaining;
      setTimeLeft(remaining);
      targetEndTimeMsRef.current = null;
      saveTimerState(
        { isRunning: false, timeLeft: remaining, targetEndTimeMs: null },
        typeof window !== 'undefined' ? window.localStorage : null,
        firebaseUser?.uid
      );
      broadcastTimerEvent({
        type: 'TIMER_SYNC_PAUSE',
        payload: {
          timeLeft: remaining,
          stopwatchElapsed: 0,
          timerEngine,
          activeSessionId: activeSessionIdRef.current,
        },
      });
    }
    setIsRunning(false);
    stopPomodoroRing();
    playTimerPauseSound(settings?.soundEnabled ?? true, settings?.soundVolume);
  }, [settings, clearTimerHandles, timerEngine, firebaseUser?.uid]);

  const resetTimer = useCallback(() => {
    clearTimerHandles();
    stopPomodoroRing();
    unlockAudioContext();
    finalizeInterruptedWorkSession('reset');
    targetEndTimeMsRef.current = null;
    stopwatchStartMsRef.current = null;
    completionHandledRef.current = false;
    timerModifiedByUserRef.current = true;
    setIsRunning(false);
    let safeTotal = 1500;
    if (timerEngine === 'stopwatch') {
      stopwatchElapsedRef.current = 0;
      setStopwatchElapsed(0);
    } else {
      safeTotal = Math.max(60, Math.floor(totalDurationRef.current) || 1500);
      timeLeftRef.current = safeTotal;
      setTimeLeft(safeTotal);
    }

    playClickSound(settings?.soundEnabled ?? true, settings?.soundVolume);
    saveTimerState(
      {
        isRunning: false,
        timeLeft: safeTotal,
        stopwatchElapsed: 0,
        targetEndTimeMs: null,
        stopwatchStartMs: null,
        sessionStartTime: null,
        activeSessionId: null,
      },
      typeof window !== 'undefined' ? window.localStorage : null,
      firebaseUser?.uid
    );
    broadcastTimerEvent({
      type: 'TIMER_SYNC_RESET',
      payload: { totalDuration: safeTotal, timerEngine, timerMode, activeSessionId: null },
    });
  }, [settings, clearTimerHandles, finalizeInterruptedWorkSession, timerEngine, timerMode, firebaseUser?.uid]);

  const skipInterval = useCallback(() => {
    clearTimerHandles();
    unlockAudioContext();
    completionHandledRef.current = false;
    timerModifiedByUserRef.current = true;
    setIsRunning(false);

    if (timerEngine === 'stopwatch') {
      resetTimer();
      return;
    }

    finalizeInterruptedWorkSession('skipped');
    targetEndTimeMsRef.current = null;

    if (timerMode === 'work') {
      const currentCycles = (completedCycleCountRef.current || 0) + 1;
      completedCycleCountRef.current = currentCycles;
      setCompletedCycleCount(currentCycles);
      const interval = pomodoroSettingsRef.current?.longBreakInterval || 4;
      const nextMode: TimerMode = currentCycles % interval === 0 ? 'long_break' : 'short_break';
      switchTimerMode(nextMode);
      showToast(`Skipped to ${nextMode === 'long_break' ? 'Long Break' : 'Short Break'}`, 'info');
    } else {
      switchTimerMode('work');
      showToast('Skipped to Focus session', 'info');
    }
  }, [
    clearTimerHandles,
    finalizeInterruptedWorkSession,
    timerEngine,
    timerMode,
    resetTimer,
    switchTimerMode,
    showToast,
  ]);

  const saveStopwatchSession = useCallback(async () => {
    const secs = Math.max(0, Math.floor(stopwatchElapsedRef.current));
    if (secs < 30) {
      showToast('Record at least 30 seconds before saving a stopwatch focus session', 'info');
      return;
    }
    const mins = Math.max(1, Math.round(secs / 60));
    const startedAt = sessionStartTimeRef.current || new Date(Date.now() - secs * 1000).toISOString();
    const endedAt = new Date().toISOString();

    try {
      const created = await api.createFocusSession({
        taskId: activeTaskId,
        mode: 'work',
        durationMinutes: mins,
        durationSeconds: secs,
        actualDurationSeconds: secs,
        completed: true,
        status: 'completed',
        endReason: 'completed',
        startedAt,
        endedAt,
        subjectCode: activeStudySubjectCode || undefined,
        topicId: activeStudyTopicId || undefined,
        activityType:
          activeStudyActivityType || (activeStudySubjectCode || activeStudyTopicId ? 'study' : undefined),
      });

      if (activeStudyTopicId && activeStudyActivityType === 'practice') {
        void patchAndDispatchTopicFlag({
          uid: firebaseUser?.uid || user?.id,
          topicId: activeStudyTopicId,
          flag: 'practice',
          timezone: settings?.timezone,
        }).catch(console.error);
      } else if (activeStudyTopicId && activeStudyActivityType === 'theory') {
        void patchAndDispatchTopicFlag({
          uid: firebaseUser?.uid || user?.id,
          topicId: activeStudyTopicId,
          flag: 'theory',
          timezone: settings?.timezone,
        }).catch(console.error);
      }

      if (firebaseUser?.uid) {
        void api.getFocusSessions().then((allSessions) =>
          syncUserLeaderboardStats({
            uid: firebaseUser.uid,
            displayName: firebaseUser.displayName || undefined,
            sessions: Array.isArray(allSessions) ? allSessions : [created],
            timezone: settings?.timezone,
            onlyIfExists: true,
          })
        ).catch(() => {});
      }

      resetTimer();
      triggerRefresh();
      showToast(`Logged ${mins} min stopwatch focus session!`, 'success');

      if (mins >= 5 && created?.id) {
        notifyHunterVerifiedFocusCompletion({
          uid: firebaseUser?.uid,
          session: created,
          source: 'stopwatch',
          label: created.taskTitle || activeStudySubjectCode || 'Stopwatch Focus',
          timezone: settings?.timezone,
        });
        void api
          .awardXP({
            eventId: `focus_${created.id}`,
            source: 'focus_session',
            sourceId: created.id,
          })
          .then((xpRes) => {
            if (xpRes?.awarded && xpRes.xpAdded > 0) {
              showToast(
                xpRes.leveledUp
                  ? `+${xpRes.xpAdded} XP · Level Up to Lv.${xpRes.newLevel}! 🎉`
                  : `+${xpRes.xpAdded} XP earned!`,
                'success'
              );
            }
          })
          .catch(() => {});
      }

      try {
        await syncCoordinator.syncMutation(
          'Focus_Sessions',
          [
            created.id,
            formatDateInTimezone(created.startedAt, settings?.timezone),
            'WORK',
            created.durationMinutes,
            created.taskTitle ||
              (created.subjectCode
                ? `Study: ${created.subjectCode}${created.activityType ? ` (${created.activityType})` : ''}`
                : 'Stopwatch Focus'),
            'YES',
            created.startedAt,
            created.endedAt,
          ],
          'append',
          `Focus_Sessions_append_${created.id}`
        );
      } catch (syncErr) {
        console.warn('[Focus] Sheets sync deferred after stopwatch save:', syncErr);
      }
    } catch {
      showToast('Failed to log stopwatch session', 'error');
    }
  }, [
    activeTaskId,
    activeStudySubjectCode,
    activeStudyTopicId,
    activeStudyActivityType,
    firebaseUser,
    settings?.timezone,
    googleSpreadsheetId,
    googleAccessToken,
    resetTimer,
    showToast,
    triggerRefresh,
  ]);

  const latestTimerDepsRef = useRef({
    timerMode,
    totalDuration,
    activeTaskId,
    activeStudySubjectCode,
    activeStudyTopicId,
    activeStudyActivityType,
    settings,
    firebaseUser,
    googleSpreadsheetId,
    googleAccessToken,
    showToast,
    switchTimerMode,
    triggerRefresh,
  });
  latestTimerDepsRef.current = {
    timerMode,
    totalDuration,
    activeTaskId,
    activeStudySubjectCode,
    activeStudyTopicId,
    activeStudyActivityType,
    settings,
    firebaseUser,
    googleSpreadsheetId,
    googleAccessToken,
    showToast,
    switchTimerMode,
    triggerRefresh,
  };

  // Timestamp-based countdown / stopwatch loop (drift-free across background tabs)
  useEffect(() => {
    if (!isRunning) {
      if (intervalRef.current !== null) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      return;
    }

    if (timerEngine === 'stopwatch') {
      if (stopwatchStartMsRef.current === null) {
        stopwatchStartMsRef.current = Date.now() - stopwatchElapsedRef.current * 1000;
      }
      const syncStopwatch = () => {
        if (stopwatchStartMsRef.current === null) return;
        const elapsed = Math.max(0, Math.floor((Date.now() - stopwatchStartMsRef.current) / 1000));
        stopwatchElapsedRef.current = elapsed;
        timerStore.setState({ stopwatchElapsed: elapsed });
      };
      syncStopwatch();
      intervalRef.current = setInterval(syncStopwatch, 250);
      document.addEventListener('visibilitychange', syncStopwatch);
      return () => {
        if (intervalRef.current !== null) {
          clearInterval(intervalRef.current);
          intervalRef.current = null;
        }
        document.removeEventListener('visibilitychange', syncStopwatch);
      };
    }

    if (targetEndTimeMsRef.current === null) {
      const baseSecs = Math.max(1, Math.floor(timeLeftRef.current) || 1);
      targetEndTimeMsRef.current = Date.now() + baseSecs * 1000;
    }

    const handleCompletion = () => {
      if (completionHandledRef.current) return;
      completionHandledRef.current = true;
      clearTimerHandles();
      targetEndTimeMsRef.current = null;
      setIsRunning(false);

      const {
        timerMode: modeNow,
        totalDuration: durationNow,
        activeTaskId: taskNow,
        activeStudySubjectCode: studySubjectNow,
        activeStudyTopicId: studyTopicNow,
        activeStudyActivityType: studyActivityNow,
        settings: settingsNow,
        firebaseUser: fbUserNow,
        googleSpreadsheetId: sheetIdNow,
        googleAccessToken: tokenNow,
        showToast: toastNow,
        switchTimerMode: switchModeNow,
        triggerRefresh: refreshNow,
      } = latestTimerDepsRef.current;

      const startedAt = sessionStartTimeRef.current || new Date().toISOString();
      const endedAt = new Date().toISOString();
      const safeDurationSecs = Math.max(60, Math.round(durationNow || 1500));
      const durationMin = Math.max(1, Math.round(safeDurationSecs / 60));

      const completionKey = `comp_${modeNow}_${startedAt}_${durationMin}`;
      const isLeader = acquireCompletionLock(completionKey);

      saveTimerState(
        {
          isRunning: false,
          targetEndTimeMs: null,
          timeLeft: 0,
          sessionStartTime: null,
          activeSessionId: null,
        },
        typeof window !== 'undefined' ? window.localStorage : null,
        fbUserNow?.uid
      );

      const currentPom = pomodoroSettingsRef.current;
      const isSound = settingsNow?.soundEnabled ?? true;
      const soundVol = currentPom?.soundVolume ?? settingsNow?.soundVolume ?? 70;

      if (modeNow === 'work') {
        const tone = currentPom?.alertTone || 'chime';
        startPomodoroRing(tone, isSound, soundVol, 12_000);
        toastNow('Focus session complete! Great work!', 'success');

        const currentCycles = (completedCycleCountRef.current || 0) + 1;
        completedCycleCountRef.current = currentCycles;
        setCompletedCycleCount(currentCycles);
        const interval = currentPom?.longBreakInterval || 4;
        const nextMode: TimerMode = currentCycles % interval === 0 ? 'long_break' : 'short_break';
        const breakMinutes =
          nextMode === 'long_break'
            ? Math.max(1, Math.min(90, Math.round(currentPom?.longBreakDuration || settingsNow?.longBreakDuration || 15)))
            : Math.max(1, Math.min(60, Math.round(currentPom?.shortBreakDuration || settingsNow?.shortBreakDuration || 5)));
        const nextDurationSecs = breakMinutes * 60;

        broadcastTimerEvent({
          type: 'TIMER_SYNC_COMPLETED',
          payload: {
            completionKey,
            completedAt: endedAt,
            nextMode,
            nextDurationSecs,
            completedCycleCount: currentCycles,
            activeSessionId: null,
          },
        });

        if (currentPom?.desktopNotifications) {
          sendPomodoroNotification({
            title: '🎯 Focus Session Complete!',
            body: `Great work! Time for a ${nextMode === 'long_break' ? '15-min long' : '5-min short'} break.`,
            tag: 'focusflow-pomodoro-work',
          });
        }

        const wasInterrupted = pauseCountRef.current > 0;
        const pCount = pauseCountRef.current;
        const pSecs = totalPauseSecsRef.current;
        // In countdown mode, the timer counts down active focus time; paused duration does not consume timer seconds.
        // Therefore, when the timer completes, active focus time equals the planned duration.
        const actualSecs = Math.max(0, safeDurationSecs);
        const activeSessId = activeSessionIdRef.current;
        activeSessionIdRef.current = null;
        setActiveSessionIdState(null);
        sessionStartTimeRef.current = null;
        pauseCountRef.current = 0;
        pauseStartedMsRef.current = null;
        totalPauseSecsRef.current = 0;

        if (isLeader) {
          const pendingCreate = activeSessId ? pendingSessionCreationRef.current[activeSessId] : undefined;
          const waitPendingCreate = pendingCreate ? pendingCreate.catch(() => null) : Promise.resolve(null);

          const savePromise = activeSessId
            ? waitPendingCreate.then(() =>
                api
                  .updateFocusSession(activeSessId, {
                    taskId: taskNow,
                    mode: 'work',
                    durationMinutes: durationMin,
                    durationSeconds: safeDurationSecs,
                    startedAt,
                    completed: true,
                    status: 'completed',
                    actualDurationSeconds: actualSecs,
                    endedAt,
                    endReason: 'completed',
                    interrupted: wasInterrupted,
                    pauseCount: pCount,
                    totalPauseSeconds: pSecs,
                    presetId: activePresetIdRef.current || undefined,
                    subjectCode: studySubjectNow || undefined,
                    topicId: studyTopicNow || undefined,
                    activityType: studyActivityNow || (studySubjectNow || studyTopicNow ? 'study' : undefined),
                  })
                  .catch(() =>
                    api.createFocusSession({
                      id: activeSessId,
                      taskId: taskNow,
                      mode: 'work',
                      durationMinutes: durationMin,
                      durationSeconds: safeDurationSecs,
                      actualDurationSeconds: actualSecs,
                      completed: true,
                      status: 'completed',
                      endReason: 'completed',
                      interrupted: wasInterrupted,
                      pauseCount: pCount,
                      totalPauseSeconds: pSecs,
                      startedAt,
                      endedAt,
                      presetId: activePresetIdRef.current || undefined,
                      subjectCode: studySubjectNow || undefined,
                      topicId: studyTopicNow || undefined,
                      activityType: studyActivityNow || (studySubjectNow || studyTopicNow ? 'study' : undefined),
                    })
                  )
              )
            : api.createFocusSession({
                taskId: taskNow,
                mode: 'work',
                durationMinutes: durationMin,
                durationSeconds: safeDurationSecs,
                actualDurationSeconds: actualSecs,
                completed: true,
                status: 'completed',
                endReason: 'completed',
                interrupted: wasInterrupted,
                pauseCount: pCount,
                totalPauseSeconds: pSecs,
                startedAt,
                endedAt,
                presetId: activePresetIdRef.current || undefined,
                subjectCode: studySubjectNow || undefined,
                topicId: studyTopicNow || undefined,
                activityType: studyActivityNow || (studySubjectNow || studyTopicNow ? 'study' : undefined),
              });

          savePromise
            .then(async (newSession: FocusSession) => {
              if (studyTopicNow && studyActivityNow === 'practice') {
                void patchAndDispatchTopicFlag({
                  uid: fbUserNow?.uid,
                  topicId: studyTopicNow,
                  flag: 'practice',
                  timezone: settingsNow?.timezone,
                }).catch(console.error);
              } else if (studyTopicNow && studyActivityNow === 'theory') {
                void patchAndDispatchTopicFlag({
                  uid: fbUserNow?.uid,
                  topicId: studyTopicNow,
                  flag: 'theory',
                  timezone: settingsNow?.timezone,
                }).catch(console.error);
              }

              if (fbUserNow?.uid) {
                void api.getFocusSessions().then((allSessions) => {
                  const base = Array.isArray(allSessions) ? allSessions : [];
                  const mergedSessions = [newSession, ...base.filter((s) => s.id !== newSession.id)];
                  return syncUserLeaderboardStats({
                    uid: fbUserNow.uid,
                    displayName: fbUserNow.displayName || undefined,
                    dailyGoalMinutes: settingsNow?.dailyFocusGoalMinutes || 120,
                    sessions: mergedSessions,
                    timezone: settingsNow?.timezone,
                    onlyIfExists: true,
                  });
                }).catch(() => {});
              }

              // Authoritative verified focus completion for Hunter System
              if (newSession?.id) {
                notifyHunterVerifiedFocusCompletion({
                  uid: fbUserNow?.uid,
                  session: newSession,
                  source: 'live_timer',
                  label: newSession.taskTitle || studySubjectNow || 'Focus Dungeon',
                  timezone: settingsNow?.timezone,
                });
              }

              // Refresh UI immediately once session is saved in Firestore/local DB
              refreshNow();

              if ((newSession.durationMinutes || durationMin) >= 5 && newSession?.id) {
                void api
                  .awardXP({
                    eventId: `focus_${newSession.id}`,
                    source: 'focus_session',
                    sourceId: newSession.id,
                  })
                  .then((xpRes) => {
                    if (xpRes?.awarded && xpRes.xpAdded > 0) {
                      toastNow(
                        xpRes.leveledUp
                          ? `+${xpRes.xpAdded} XP · Level Up to Lv.${xpRes.newLevel}! 🎉`
                          : `+${xpRes.xpAdded} XP earned!`,
                        'success'
                      );
                    }
                  })
                  .catch(() => {});
              }

              try {
                await syncCoordinator.syncMutation(
                  'Focus_Sessions',
                  [
                    newSession.id,
                    formatDateInTimezone(newSession.startedAt, settings?.timezone),
                    'WORK',
                    newSession.durationMinutes,
                    newSession.taskTitle ||
                      (newSession.subjectCode
                        ? `Study: ${newSession.subjectCode}${newSession.activityType ? ` (${newSession.activityType})` : ''}`
                        : 'Focus Session'),
                    'YES',
                    newSession.startedAt,
                    newSession.endedAt,
                  ],
                  'append',
                  `Focus_Sessions_append_${newSession.id}`
                );
                if (sheetIdNow && syncCoordinator.getState().status === 'auth_required') {
                  toastNow('Session saved! Re-authorize Google Sheets in Settings to sync to your sheet.', 'info');
                }
              } catch (syncErr) {
                console.warn('[Focus] Sheets sync deferred after session save:', syncErr);
              }
            })
            .catch((err) => {
              console.error('[Focus] Failed to persist completed focus session:', err);
              toastNow('Focus session finished, but failed to save. Please check your connection.', 'error');
            });
        }

        switchModeNow(nextMode);
        const shouldAutoStartBreak = currentPom?.autoStartBreaks ?? settingsNow?.autoSwitchSessions ?? false;
        if (shouldAutoStartBreak) {
          const breakMinutes =
            nextMode === 'long_break'
              ? Math.max(1, Math.min(90, Math.round(currentPom?.longBreakDuration || settingsNow?.longBreakDuration || 15)))
              : Math.max(1, Math.min(60, Math.round(currentPom?.shortBreakDuration || settingsNow?.shortBreakDuration || 5)));
          autoSwitchTimeoutRef.current = setTimeout(() => {
            autoSwitchTimeoutRef.current = null;
            completionHandledRef.current = false;
            const breakSecs = breakMinutes * 60;
            const targetEnd = Date.now() + breakSecs * 1000;
            const startIso = new Date().toISOString();
            targetEndTimeMsRef.current = targetEnd;
            sessionStartTimeRef.current = startIso;
            totalDurationRef.current = breakSecs;
            timeLeftRef.current = breakSecs;

            saveTimerState(
              {
                timerEngine,
                timerMode: nextMode,
                isRunning: true,
                timeLeft: breakSecs,
                totalDuration: breakSecs,
                targetEndTimeMs: targetEnd,
                stopwatchStartMs: null,
                sessionStartTime: startIso,
                activeSessionId: null,
                activePresetId: activePresetIdRef.current,
                activeTaskId: taskNow,
                activeStudySubjectCode: studySubjectNow,
                activeStudyTopicId: studyTopicNow,
                activeStudyActivityType: studyActivityNow,
              },
              typeof window !== 'undefined' ? window.localStorage : null,
              fbUserNow?.uid
            );
            broadcastTimerEvent({
              type: 'TIMER_SYNC_START',
              payload: {
                targetEndTimeMs: targetEnd,
                stopwatchStartMs: null,
                totalDuration: breakSecs,
                timerMode: nextMode,
                timerEngine,
                sessionStartTime: startIso,
                activeSessionId: null,
                activePresetId: activePresetIdRef.current,
                activeTaskId: taskNow,
                activeStudySubjectCode: studySubjectNow,
                activeStudyTopicId: studyTopicNow,
                activeStudyActivityType: studyActivityNow,
              },
            });
            setTimerSyncVersion((v) => v + 1);
            setIsRunning(true);
          }, 1000);
        }
      } else {
        startPomodoroRing('break', isSound, soundVol, 12_000);
        toastNow('Break finished! Ready to focus?', 'info');

        if (currentPom?.desktopNotifications) {
          sendPomodoroNotification({
            title: '☕ Break Finished!',
            body: 'Break is over. Ready to start your next focus session?',
            tag: 'focusflow-pomodoro-break',
          });
        }

        switchModeNow('work');
        const workMinutes = Math.max(
          1,
          Math.min(180, Math.round(currentPom?.focusDuration || settingsNow?.pomodoroWorkDuration || 25))
        );
        const nextDurationSecs = workMinutes * 60;

        broadcastTimerEvent({
          type: 'TIMER_SYNC_COMPLETED',
          payload: {
            completionKey,
            completedAt: endedAt,
            nextMode: 'work',
            nextDurationSecs,
            completedCycleCount: completedCycleCountRef.current || 0,
            activeSessionId: null,
          },
        });

        const shouldAutoStartFocus = currentPom?.autoStartFocus ?? settingsNow?.autoSwitchSessions ?? false;
        if (shouldAutoStartFocus) {
          autoSwitchTimeoutRef.current = setTimeout(() => {
            autoSwitchTimeoutRef.current = null;
            completionHandledRef.current = false;
            const workSecs = workMinutes * 60;
            const targetEnd = Date.now() + workSecs * 1000;
            const startIso = new Date().toISOString();
            targetEndTimeMsRef.current = targetEnd;
            sessionStartTimeRef.current = startIso;
            totalDurationRef.current = workSecs;
            timeLeftRef.current = workSecs;

            const newSessId = `foc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            activeSessionIdRef.current = newSessId;
            setActiveSessionIdState(newSessId);
            const createPromise = api.createFocusSession({
              id: newSessId,
              mode: 'work',
              durationMinutes: workMinutes,
              durationSeconds: workSecs,
              actualDurationSeconds: 0,
              completed: false,
              status: 'in_progress',
              presetId: activePresetIdRef.current || undefined,
              taskId: taskNow || undefined,
              subjectCode: studySubjectNow || undefined,
              topicId: studyTopicNow || undefined,
              activityType: studyActivityNow || (studySubjectNow || studyTopicNow ? 'study' : undefined),
              startedAt: startIso,
              endedAt: null,
            });
            pendingSessionCreationRef.current[newSessId] = createPromise;
            createPromise
              .catch(console.warn)
              .finally(() => {
                delete pendingSessionCreationRef.current[newSessId];
              });

            saveTimerState(
              {
                timerEngine,
                timerMode: 'work',
                isRunning: true,
                timeLeft: workSecs,
                totalDuration: workSecs,
                targetEndTimeMs: targetEnd,
                stopwatchStartMs: null,
                sessionStartTime: startIso,
                activeSessionId: newSessId,
                activePresetId: activePresetIdRef.current,
                activeTaskId: taskNow,
                activeStudySubjectCode: studySubjectNow,
                activeStudyTopicId: studyTopicNow,
                activeStudyActivityType: studyActivityNow,
              },
              typeof window !== 'undefined' ? window.localStorage : null,
              fbUserNow?.uid
            );
            broadcastTimerEvent({
              type: 'TIMER_SYNC_START',
              payload: {
                targetEndTimeMs: targetEnd,
                stopwatchStartMs: null,
                totalDuration: workSecs,
                timerMode: 'work',
                timerEngine,
                sessionStartTime: startIso,
                activeSessionId: newSessId,
                activePresetId: activePresetIdRef.current,
                activeTaskId: taskNow,
                activeStudySubjectCode: studySubjectNow,
                activeStudyTopicId: studyTopicNow,
                activeStudyActivityType: studyActivityNow,
              },
            });
            setTimerSyncVersion((v) => v + 1);
            setIsRunning(true);
          }, 1000);
        }
      }
    };

    const syncClock = () => {
      if (targetEndTimeMsRef.current === null) return;
      const remaining = Math.max(0, Math.ceil((targetEndTimeMsRef.current - Date.now()) / 1000));
      timeLeftRef.current = remaining;
      timerStore.setState({ timeLeft: remaining });
      if (remaining <= 0) {
        handleCompletion();
      }
    };

    syncClock();
    intervalRef.current = setInterval(syncClock, 250);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        syncClock();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      if (intervalRef.current !== null) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isRunning, timerEngine, timerSyncVersion, clearTimerHandles]);

  // Cross-tab timer event synchronization
  useEffect(() => {
    if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return;
    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel(TIMER_BROADCAST_CHANNEL);
      channel.onmessage = (event: MessageEvent<TimerBroadcastMessage>) => {
        const msg = event.data;
        if (!msg || !msg.type) return;

        // Strict same-tab echo suppression: ignore broadcasts dispatched by this tab
        if (msg.senderId && msg.senderId === TIMER_CLIENT_ID) {
          return;
        }

        // Monotonic timestamp check: reject stale/out-of-order broadcasts
        if (typeof msg.timestamp === 'number') {
          if (msg.timestamp < lastTimerMsgTimestampRef.current - 2000) {
            return;
          }
          lastTimerMsgTimestampRef.current = Math.max(lastTimerMsgTimestampRef.current, msg.timestamp);
        }

        switch (msg.type) {
          case 'TIMER_SYNC_START': {
            targetEndTimeMsRef.current = msg.payload.targetEndTimeMs;
            stopwatchStartMsRef.current = msg.payload.stopwatchStartMs;
            sessionStartTimeRef.current = msg.payload.sessionStartTime;
            if (msg.payload.activeSessionId !== undefined) {
              activeSessionIdRef.current = msg.payload.activeSessionId;
              setActiveSessionIdState(msg.payload.activeSessionId);
            }
            if (msg.payload.activePresetId !== undefined) {
              activePresetIdRef.current = msg.payload.activePresetId;
              setActivePresetId(msg.payload.activePresetId);
            }
            completionHandledRef.current = false;
            setTimerMode(msg.payload.timerMode);
            setTimerEngineState(msg.payload.timerEngine);
            setTotalDuration(msg.payload.totalDuration);
            totalDurationRef.current = msg.payload.totalDuration;
            const syncedLeft = msg.payload.targetEndTimeMs
              ? Math.max(0, Math.ceil((msg.payload.targetEndTimeMs - Date.now()) / 1000))
              : msg.payload.totalDuration;
            setTimeLeft(syncedLeft);
            timeLeftRef.current = syncedLeft;
            if (msg.payload.activeTaskId !== undefined) {
              setActiveTaskId(msg.payload.activeTaskId);
            }
            if (msg.payload.activeStudySubjectCode !== undefined) {
              setActiveStudySubjectCode(msg.payload.activeStudySubjectCode);
            }
            if (msg.payload.activeStudyTopicId !== undefined) {
              setActiveStudyTopicId(msg.payload.activeStudyTopicId);
            }
            if (msg.payload.activeStudyActivityType !== undefined) {
              setActiveStudyActivityType(msg.payload.activeStudyActivityType);
            }
            setIsRunning(true);
            setTimerSyncVersion((v) => v + 1);
            break;
          }
          case 'TIMER_SYNC_PAUSE': {
            clearTimerHandles();
            targetEndTimeMsRef.current = null;
            stopwatchStartMsRef.current = null;
            setIsRunning(false);
            if (msg.payload.activeSessionId !== undefined) {
              activeSessionIdRef.current = msg.payload.activeSessionId;
              setActiveSessionIdState(msg.payload.activeSessionId);
            }
            if (msg.payload.timerEngine === 'stopwatch') {
              stopwatchElapsedRef.current = msg.payload.stopwatchElapsed;
              setStopwatchElapsed(msg.payload.stopwatchElapsed);
            } else {
              timeLeftRef.current = msg.payload.timeLeft;
              setTimeLeft(msg.payload.timeLeft);
            }
            break;
          }
          case 'TIMER_SYNC_RESET': {
            clearTimerHandles();
            targetEndTimeMsRef.current = null;
            stopwatchStartMsRef.current = null;
            completionHandledRef.current = false;
            sessionStartTimeRef.current = null;
            activeSessionIdRef.current = null;
            setActiveSessionIdState(null);
            setIsRunning(false);
            setTimerEngineState(msg.payload.timerEngine);
            setTimerMode(msg.payload.timerMode);
            totalDurationRef.current = msg.payload.totalDuration;
            setTotalDuration(msg.payload.totalDuration);
            timeLeftRef.current = msg.payload.totalDuration;
            setTimeLeft(msg.payload.totalDuration);
            stopwatchElapsedRef.current = 0;
            setStopwatchElapsed(0);
            break;
          }
          case 'TIMER_SYNC_MODE': {
            setTimerMode(msg.payload.mode);
            totalDurationRef.current = msg.payload.durationSecs;
            setTotalDuration(msg.payload.durationSecs);
            timeLeftRef.current = msg.payload.durationSecs;
            setTimeLeft(msg.payload.durationSecs);
            break;
          }
          case 'TIMER_SYNC_ENGINE': {
            setTimerEngineState(msg.payload.engine);
            break;
          }
          case 'TIMER_SYNC_COMPLETED': {
            completionHandledRef.current = true;
            clearTimerHandles();
            targetEndTimeMsRef.current = null;
            stopwatchStartMsRef.current = null;
            sessionStartTimeRef.current = null;
            activeSessionIdRef.current = null;
            setActiveSessionIdState(null);
            setIsRunning(false);
            if (typeof msg.payload.completedCycleCount === 'number') {
              completedCycleCountRef.current = msg.payload.completedCycleCount;
              setCompletedCycleCount(msg.payload.completedCycleCount);
            }
            if (msg.payload.nextMode) {
              setTimerMode(msg.payload.nextMode);
            }
            if (typeof msg.payload.nextDurationSecs === 'number') {
              timeLeftRef.current = msg.payload.nextDurationSecs;
              setTimeLeft(msg.payload.nextDurationSecs);
              totalDurationRef.current = msg.payload.nextDurationSecs;
              setTotalDuration(msg.payload.nextDurationSecs);
            }
            break;
          }
        }
      };
    } catch {
      // safe fallback
    }

    return () => {
      if (channel) {
        channel.close();
      }
    };
  }, [clearTimerHandles]);

  // Dynamic Route & Timer Browser Tab Title in document.title
  useEffect(() => {
    if (typeof document === 'undefined') return;

    const tabTitles: Record<NavTab, string> = {
      dashboard: 'Executive Dashboard',
      daily_missions: 'Daily Mission Control',
      calendar: 'Master Calendar',
      timeblocks: 'Daily Time Blocks',
      focus: 'Pomodoro Timer & Focus Lab',
      wellbeing: 'Digital Wellbeing 2.0',
      clock: 'Real Clock',
      habits: 'Habit Tracker',
      fitness: 'Fitness & Health',
      diary: 'Personal Diary OS',
      environment_studio: 'Personal Environment Studio',
      opportunity_os: 'Opportunity OS',
      mistake_memory: 'Mistake Memory OS',
      personal_memory: 'Personal Memory OS',
      ai_command: 'AI Command',
      son_gemini: 'Son Gemini AI',
      tasks: 'Task Manager',
      study: 'Study Management System',
      leaderboard: 'Study Leaderboard',
      gamification: 'Study RPG & XP',
      hunter_system: 'Hunter System (Solo Leveling)',
      achievement_passport: 'Achievement Passport QR',
      social: 'Social & Squads',
      planner: 'Smart Study Planner',
      my_home: 'My Home (3D Virtual Life)',
      avatar_studio: '3D Avatar Studio',
      avatar_qa: 'Avatar Visual QA (Dev)',
      finance: 'Finance Overview',
      allowance: 'Monthly Allowance',
      transactions: 'Transactions Ledger',
      bills: 'Bills & Subscriptions',
      envelopes: 'Cash Envelope Allocator',
      subscriptions: 'Subscription Manager',
      vaults: 'Couple Shared Vaults',
      analytics: 'Analytics & Reports',
      exports: 'Export Center',
      recovery: 'Data Recovery Center',
      settings: 'Settings & Preferences',
      sheet_hub: 'Universal Sheet Sync Hub',
      career: 'Career OS & DSA Tracker',
    };
    const routeTitle = tabTitles[currentTab] || 'Executive OS';

    if (!isRunning) {
      document.title = `${routeTitle} | FocusFlow & Finance`;
      return;
    }

    if (timerEngine === 'stopwatch') {
      const mins = Math.floor(stopwatchElapsed / 60);
      const secs = stopwatchElapsed % 60;
      const timeStr = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
      document.title = `(${timeStr}) Stopwatch · ${routeTitle} | FocusFlow`;
    } else {
      const mins = Math.floor(timeLeft / 60);
      const secs = timeLeft % 60;
      const timeStr = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
      const modeLabel =
        timerMode === 'work' ? 'Focus' : timerMode === 'short_break' ? 'Break' : 'Long Break';
      document.title = `(${timeStr}) ${modeLabel} · ${routeTitle} | FocusFlow`;
    }
  }, [isRunning, timeLeft, stopwatchElapsed, timerEngine, timerMode, currentTab]);

  const currency = settings?.currency || 'INR';

  // Ensure initial resolved mode resolves cleanly even on SSR/test
  void resolveColorMode;

  return (
    <AppContext.Provider
      value={{
        currentTab,
        setCurrentTab,
        user,
        settings,
        currency,
        updateSettings,
        theme: resolvedThemeMode,
        toggleTheme,
        reseedData,
        clearAllData,

        // Theme Studio
        themeConfig,
        effectiveThemeConfig,
        previewThemeConfig,
        isFullAppPreview,
        resolvedThemeMode,
        systemColorMode,
        savedThemes,
        activeSavedThemeId,
        themeSyncState,
        applyThemeConfig,
        startFullAppPreview,
        stopFullAppPreview,
        saveCustomTheme,
        applySavedTheme,
        duplicateSavedTheme,
        renameCustomTheme,
        deleteSavedTheme,
        resetThemeToDefault,
        toggleFavoriteStyle,
        toggleFavoriteTheme,

        // Workspace UX & Focus Extras
        commandCenterOpen,
        setCommandCenterOpen,
        fullScreenFocus,
        setFullScreenFocus,
        privacyBlur,
        togglePrivacyBlur,
        trashModalOpen,
        setTrashModalOpen,
        ambientPreset,
        ambientVolume,
        setAmbientSound,
        isOnline,
        offlineOutboxCount,
        isSyncingOutbox,
        reconcileOutboxNow,
        syncLastError,
        notifications,
        activeNotifications,
        readNotificationIds,
        unreadNotificationCount,
        markNotificationAsRead,
        markAllNotificationsAsRead,
        snoozeNotification,
        clearNotifications,

        // Smart Navigation & Shortcuts
        recentTabs,
        favoriteTabs,
        toggleFavoriteTab,
        keyboardShortcutsGuideOpen,
        setKeyboardShortcutsGuideOpen,
        quickActionInitialType,
        setQuickActionInitialType,

        // In-app Confirmation Modal
        confirmAction,
        confirmDialogState,
        resolveConfirmDialog,

        // Firebase Auth
        firebaseUser,
        authStatus,
        isAuthenticated: !!firebaseUser,
        isSigningIn,
        authError,
        clearAuthError,
        googleAccessToken,
        focusFlowId,
        focusFlowIdStatus,
        isProvisioningFocusFlowId,
        pendingFocusFlowIdOnboarding,
        dismissFocusFlowIdOnboarding,
        signInWithGoogle,
        signInWithFocusFlowId,
        signInWithEmail,
        signUpWithEmail,
        guestModeEntered,
        enterGuestMode,
        exitGuestModeToLogin,
        authorizeGoogleSheets,
        authorizeSheetHubReadOnly,
        authorizeSheetHubWrite,
        authorizeSheetHubDualCopy,
        signOutGoogle,

        // Google Sheets
        googleSpreadsheetId,
        syncStatus,
        lastSyncedAt,
        syncQueueCount,
        createOrConnectSpreadsheet,
        syncNowToGoogleSheets,
        historicalResyncToGoogleSheets,
        reapplySheetFormatting,

        // Timer
        timerEngine,
        setTimerEngine,
        timerMode,
        timeLeft,
        totalDuration,
        stopwatchElapsed,
        isRunning,
        completedCycleCount,
        activeTaskId,
        activeTask,
        startTimer,
        pauseTimer,
        resetTimer,
        skipInterval,
        saveStopwatchSession,
        switchTimerMode,
        setActiveTaskId,
        setCustomDuration,
        pomodoroSettings,
        updatePomodoroSettings,
        activePresetId,
        applyPomodoroPreset,
        activeSessionId,

        // Study Topic Linkage
        activeStudySubjectCode,
        setActiveStudySubjectCode,
        activeStudyTopicId,
        setActiveStudyTopicId,
        activeStudyActivityType,
        setActiveStudyActivityType,

        // Refresh
        refreshKey,
        triggerRefresh,

        // Habits
        habits,

        // Toasts
        toasts,
        showToast,
        removeToast,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};
