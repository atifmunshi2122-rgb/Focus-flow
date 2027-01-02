import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useApp } from '../../context/AppContext.tsx';
import { api } from '../../lib/api.ts';
import { CurrencyCode, NotificationPreferences } from '../../types/index.ts';
import { ThemeStudio } from './ThemeStudio.tsx';
import { DataRecoveryCenter } from './DataRecoveryCenter.tsx';
import { GoogleCalendarSettings } from './GoogleCalendarSettings.tsx';
import { PushNotificationSettings } from './PushNotificationSettings.tsx';
import { AI_FEATURES_ENABLED } from '../../config/aiFeatureFlag.ts';
import { SonGeminiControlCenter } from '../../features/son-gemini/components/SonGeminiControlCenter.tsx';
import { getTodayDateString } from '../../lib/dateTime.ts';
import { detectEmbeddedIframe, getCurrentAppUrl } from '../../lib/authDiagnostics.ts';
import {
  ThemeBadge,
  ThemeButton,
  ThemeCard,
  ThemeInput,
  ThemeSelect,
} from '../ui/ThemePrimitives.tsx';
import { useMotionPreferences } from '../ui/MotionPrimitives.tsx';
import {
  applyAccessibilityPrefsToDom,
  loadAccessibilityPrefs,
  saveAccessibilityPrefs,
  type AccessibilityPreferences,
} from '../../lib/accessibilityPreferences.ts';
import { MOTION_DURATION, getIntensityFactor } from '../../theme/motionTokens.ts';
import {
  playClickSound,
  playSaveSuccessSound,
  playTaskCompleteSound,
  unlockAudioContext,
} from '../../lib/sound.ts';
import {
  Bell,
  Check,
  CheckSquare,
  ChevronRight,
  Copy,
  Database,
  DollarSign,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  Info,
  KeyRound,
  Keyboard,
  LayoutDashboard,
  Moon,
  Palette,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sun,
  Target,
  Timer,
  Trash2,
  User,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { SettingsCategory, CategoryMeta } from './settingsCategories.ts';
import { SETTINGS_CATEGORIES } from './settingsCategories.ts';
import { AboutArchitecturePanel } from './AboutArchitecturePanel.tsx';
import { PrivacySecurityCenter } from './PrivacySecurityCenter.tsx';
import { PersonalizationStudioPanel } from './PersonalizationStudioPanel.tsx';
import {
  INITIAL_SIGNUP_CONSENT_STATE,
  SignupConsentPanel,
  type SignupConsentState,
} from '../auth/SignupConsentPanel.tsx';

export type { SettingsCategory, CategoryMeta };
export { SETTINGS_CATEGORIES };

export interface SearchIndexItem {
  id: string;
  categoryId: SettingsCategory;
  categoryLabel: string;
  title: string;
  description: string;
  keywords: string[];
}

export const SEARCH_INDEX: SearchIndexItem[] = [
  {
    id: 'profile_info',
    categoryId: 'account',
    categoryLabel: 'Account & Profile',
    title: 'User Profile Identity',
    description: 'Display name, email address, avatar, and authentication provider.',
    keywords: ['profile', 'user', 'name', 'email', 'avatar', 'account', 'identity'],
  },
  {
    id: 'focusflow_id',
    categoryId: 'account',
    categoryLabel: 'Account & Profile',
    title: 'Your FocusFlow ID',
    description: 'View and copy your permanent 6-character FocusFlow quick-login ID.',
    keywords: ['focusflow id', 'id', 'login id', '6-character', 'quick login', 'code', 'account'],
  },
  ...(AI_FEATURES_ENABLED
    ? [
        {
          id: 'son_gemini_control',
          categoryId: 'security' as const,
          categoryLabel: 'Privacy & Security',
          title: 'Son Gemini AI Control Center',
          description: 'Activate/deactivate Son Gemini AI, Firebase 6-digit verification, and module CRUD permissions.',
          keywords: ['son gemini', 'gemini', 'ai', 'agent', 'activation', 'code', 'deactivate'],
        },
      ]
    : []),
  {
    id: 'google_auth',
    categoryId: 'account',
    categoryLabel: 'Account & Profile',
    title: 'Google OAuth & Authentication',
    description: 'Sign in, switch account, Google Drive permissions, and token status.',
    keywords: ['google', 'oauth', 'auth', 'sign in', 'login', 'token', 'switch account'],
  },
  {
    id: 'theme_studio',
    categoryId: 'appearance',
    categoryLabel: 'Appearance & Themes',
    title: 'Theme Studio & Design Styles',
    description: 'Switch between 19 design systems (Glassmorphism, Claymorphism, Brutalism, Cyberpunk, OLED).',
    keywords: ['theme', 'style', 'glassmorphism', 'claymorphism', 'brutalism', 'cyberpunk', 'oled', 'aurora', 'minimalism'],
  },
  {
    id: 'color_palettes',
    categoryId: 'appearance',
    categoryLabel: 'Appearance & Themes',
    title: '100 Curated Color Palettes',
    description: 'Browse 100 color palettes across 20 aesthetic categories with live preview.',
    keywords: ['color', 'colour', 'palette', 'accent', 'swatch', 'hue', 'curated'],
  },
  {
    id: 'style_fusion',
    categoryId: 'appearance',
    categoryLabel: 'Appearance & Themes',
    title: 'Style Fusion Mixer',
    description: 'Blend two design systems together with custom translucency and border specularity.',
    keywords: ['fusion', 'mixer', 'blend', 'hybrid', 'glazed clay', 'cyber glass', 'soft glass'],
  },
  {
    id: 'dashboard_presets',
    categoryId: 'personalization',
    categoryLabel: 'Personalization & Layout',
    title: 'Dashboard Layout Presets',
    description: 'Executive Balanced, Focus First, Finance Pulse, and Minimal Brief layouts.',
    keywords: ['dashboard', 'layout', 'preset', 'widgets', 'reorder', 'customize'],
  },
  {
    id: 'interface_density',
    categoryId: 'personalization',
    categoryLabel: 'Personalization & Layout',
    title: 'Interface Density',
    description: 'Compact, Comfortable, and Spacious padding and card spacing scales.',
    keywords: ['density', 'compact', 'comfortable', 'spacious', 'padding', 'spacing'],
  },
  {
    id: 'pomodoro_intervals',
    categoryId: 'focus',
    categoryLabel: 'Focus & Productivity',
    title: 'Pomodoro & Break Intervals',
    description: 'Configure work session (default 25m), short break (5m), and long break (15m).',
    keywords: ['pomodoro', 'work', 'break', 'timer', 'duration', 'interval', 'minutes'],
  },
  {
    id: 'audio_alerts',
    categoryId: 'focus',
    categoryLabel: 'Focus & Productivity',
    title: 'Synthesized Audio Alerts',
    description: 'Web Audio API focus completion, break chimes, and cash sound effects.',
    keywords: ['sound', 'audio', 'chime', 'bell', 'alert', 'beep', 'music'],
  },
  {
    id: 'productivity_goals',
    categoryId: 'focus',
    categoryLabel: 'Focus & Productivity',
    title: 'Daily & Weekly Focus Goals',
    description: 'Set daily focus minute targets and weekly deep work milestones.',
    keywords: ['goal', 'target', 'daily focus', 'weekly focus', 'streak', 'milestone'],
  },
  {
    id: 'global_shortcuts',
    categoryId: 'focus',
    categoryLabel: 'Focus & Productivity',
    title: 'Keyboard Navigation Shortcuts',
    description: 'Enable Cmd/Ctrl+K for Command Center and Alt+1..8 for direct tab routing.',
    keywords: ['keyboard', 'shortcut', 'cmd+k', 'hotkey', 'navigation', 'quick command'],
  },
  {
    id: 'task_defaults',
    categoryId: 'tasks',
    categoryLabel: 'Tasks & Planning',
    title: 'Task Defaults & Priorities',
    description: 'Default priority levels, pomodoro estimates, and category defaults.',
    keywords: ['task', 'priority', 'checklist', 'subtask', 'planning', 'todo'],
  },
  {
    id: 'currency_standard',
    categoryId: 'finance',
    categoryLabel: 'Finance Preferences',
    title: 'Currency Standard (INR / USD / EUR / GBP)',
    description: 'Set primary active currency; all math strictly runs in integer paise/cents.',
    keywords: ['currency', 'inr', 'rupee', 'usd', 'dollar', 'eur', 'euro', 'gbp', 'paise', 'money'],
  },
  {
    id: 'budget_thresholds',
    categoryId: 'finance',
    categoryLabel: 'Finance Preferences',
    title: 'Envelope Budget Warnings',
    description: 'Set budget capacity alerts (50% to 100%) and fixed vs variable classifications.',
    keywords: ['budget', 'envelope', 'warning', 'threshold', 'capacity', 'expense cap'],
  },
  {
    id: 'notifications_rules',
    categoryId: 'notifications',
    categoryLabel: 'Notifications & Rules',
    title: 'Rule-Based Notification Triggers',
    description: 'Task deadlines, overdue bills, daily focus milestone, and sync error notices.',
    keywords: ['notification', 'alert', 'reminder', 'bill reminder', 'lead days', 'rules'],
  },
  {
    id: 'sheets_sync',
    categoryId: 'sync',
    categoryLabel: 'Data & Google Sheets',
    title: 'Google Sheets 23-Worksheet Sync',
    description: 'Synchronize 23 master worksheets, native charts, and durable backoff queue.',
    keywords: ['google sheets', 'sheets', 'sync', 'spreadsheet', 'drive', 'export', 're-apply'],
  },
  {
    id: 'security_protection',
    categoryId: 'security',
    categoryLabel: 'Privacy & Security',
    title: 'Rate Limiting & Token Validation',
    description: 'RSA-SHA256 JWT validation, 300 req/min rate limiter, and log sanitizer.',
    keywords: ['security', 'privacy', 'rate limit', 'jwt', 'sanitizer', 'pii', 'protection'],
  },
  {
    id: 'backup_json',
    categoryId: 'backup',
    categoryLabel: 'Backup & Recovery',
    title: 'One-Click JSON Workspace Backup',
    description: 'Export an encrypted offline JSON archive or restore full workspace state.',
    keywords: ['backup', 'export', 'restore', 'json', 'download', 'archive', 'recovery'],
  },
  {
    id: 'trash_restore',
    categoryId: 'backup',
    categoryLabel: 'Backup & Recovery',
    title: 'Soft-Deleted Trash Bin',
    description: 'Recover tasks, expenses, bills, and goals within the 30-day retention window.',
    keywords: ['trash', 'deleted', 'recover', 'restore', 'recycle bin'],
  },
  {
    id: 'accessibility_motion',
    categoryId: 'accessibility',
    categoryLabel: 'Accessibility & Motion',
    title: 'Reduced Motion & Animation Scaling',
    description: 'Configure motion intensity (none, subtle, standard, expressive) and font scale.',
    keywords: ['accessibility', 'a11y', 'motion', 'reduced motion', 'font scale', 'contrast'],
  },
  {
    id: 'about_release',
    categoryId: 'about',
    categoryLabel: 'About & Architecture',
    title: `Release Version v${typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'unknown'} & Documentation`,
    description: 'Inspect production release baseline, technical manuals, and architecture guides.',
    keywords: ['version', 'release', 'docs', 'manual', 'architecture', 'readme'],
  },
];

export const SettingsView: React.FC = () => {
  const {
    user,
    settings,
    updateSettings,
    theme,
    toggleTheme,
    reseedData,
    clearAllData,
    firebaseUser,
    isAuthenticated,
    focusFlowId,
    focusFlowIdStatus,
    isProvisioningFocusFlowId,
    isSigningIn,
    googleAccessToken,
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    authorizeGoogleSheets,
    signOutGoogle,
    googleSpreadsheetId,
    syncStatus,
    syncQueueCount,
    syncLastError,
    lastSyncedAt,
    createOrConnectSpreadsheet,
    syncNowToGoogleSheets,
    historicalResyncToGoogleSheets,
    reapplySheetFormatting,
    offlineOutboxCount,
    reconcileOutboxNow,
    setTrashModalOpen,
    showToast,
    confirmAction,
  } = useApp();

  const [activeCategory, setActiveCategory] = useState<SettingsCategory>('appearance');
  const [searchQuery, setSearchQuery] = useState('');

  // Form states
  const [currency, setCurrency] = useState<CurrencyCode>(settings?.currency || 'INR');
  const [hourlyRate, setHourlyRate] = useState<string>(String(settings?.hourlyEarningRate || 250));
  const [timeVsMoney, setTimeVsMoney] = useState<boolean>(settings?.timeVsMoneyEnabled ?? true);
  const [workDuration, setWorkDuration] = useState(String(settings?.pomodoroWorkDuration || 25));
  const [shortBreak, setShortBreak] = useState(String(settings?.shortBreakDuration || 5));
  const [longBreak, setLongBreak] = useState(String(settings?.longBreakDuration || 15));
  const [dailyGoalMin, setDailyGoalMin] = useState(String(settings?.dailyFocusGoalMinutes || 100));
  const [weeklyGoalMin, setWeeklyGoalMin] = useState(String(settings?.weeklyFocusGoalMinutes || 500));
  const [shortcutsEnabled, setShortcutsEnabled] = useState(settings?.keyboardShortcutsEnabled ?? true);
  const [autoSwitch, setAutoSwitch] = useState(settings?.autoSwitchSessions || false);
  const [sound, setSound] = useState(settings?.soundEnabled ?? true);
  const [soundVolume, setSoundVolume] = useState(settings?.soundVolume ?? 70);
  const [notifPrefs, setNotifPrefs] = useState<NotificationPreferences>(
    settings?.notificationPrefs || {
      enabled: true,
      taskDeadlines: true,
      upcomingBills: true,
      billLeadDays: 3,
      overdueBills: true,
      focusCompletion: true,
      dailyFocusGoal: true,
      budgetWarnings: true,
      budgetWarningPercent: 80,
      syncFailures: true,
    }
  );

  const [saving, setSaving] = useState(false);
  const [copiedFocusFlowId, setCopiedFocusFlowId] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [isInitializingSheets, setIsInitializingSheets] = useState(false);

  // Email/Password Authentication state
  const [showEmailAuth, setShowEmailAuth] = useState(false);
  const [emailAuthMode, setEmailAuthMode] = useState<'signin' | 'signup'>('signin');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [signupConsent, setSignupConsent] = useState<SignupConsentState>(INITIAL_SIGNUP_CONSENT_STATE);
  const [emailAuthLoading, setEmailAuthLoading] = useState(false);
  const [emailAuthError, setEmailAuthError] = useState<string | null>(null);

  const handleEmailAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailInput || !passwordInput) return;
    if (emailAuthMode === 'signup') {
      if (!signupConsent.dateOfBirth) {
        setEmailAuthError('Date of birth is required for age determination and DPDP child safety.');
        return;
      }
      if (!signupConsent.termsAccepted || !signupConsent.privacyNoticeAcknowledged || !signupConsent.coreServiceConsent) {
        setEmailAuthError('Please explicitly accept the Terms, Privacy Notice, and Core Service consent.');
        return;
      }
    }
    setEmailAuthLoading(true);
    setEmailAuthError(null);
    try {
      if (emailAuthMode === 'signup') {
        await signUpWithEmail(emailInput, passwordInput);
        try {
          const { getFirebaseIdToken } = await import('../../lib/firebase.ts');
          const idToken = await getFirebaseIdToken();
          if (idToken) {
            await fetch('/api/compliance/age/determine', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
              body: JSON.stringify({
                dateOfBirth: signupConsent.dateOfBirth,
                guardianEmail: signupConsent.guardianEmail || undefined,
              }),
            });
            await fetch('/api/compliance/consents', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
              body: JSON.stringify({
                termsAccepted: signupConsent.termsAccepted,
                privacyNoticeAcknowledged: signupConsent.privacyNoticeAcknowledged,
                coreServiceConsent: signupConsent.coreServiceConsent,
                marketingEmailOptIn: signupConsent.marketingEmailOptIn,
                marketingWhatsAppOptIn: signupConsent.marketingWhatsAppOptIn,
              }),
            });
          }
        } catch {
          // Non-blocking fallback; user can review/manage consents in Privacy & Data Rights Center
        }
      } else {
        await signInWithEmail(emailInput, passwordInput);
      }
      setShowEmailAuth(false);
      setEmailInput('');
      setPasswordInput('');
      setSignupConsent(INITIAL_SIGNUP_CONSENT_STATE);
    } catch (err: unknown) {
      setEmailAuthError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setEmailAuthLoading(false);
    }
  };

  const { isDisabled, intensity, profile, osReduced } = useMotionPreferences();
  const [a11yPrefs, setA11yPrefs] = useState<AccessibilityPreferences>(() => {
    const loaded = loadAccessibilityPrefs();
    applyAccessibilityPrefsToDom(loaded);
    return loaded;
  });

  const updateA11yPrefs = (patch: Partial<AccessibilityPreferences>) => {
    const next: AccessibilityPreferences = { ...a11yPrefs, ...patch };
    setA11yPrefs(next);
    saveAccessibilityPrefs(next);
    void updateSettings({ accessibilityPrefs: next as unknown as Record<string, unknown> }).catch(() => {});
  };

  const toggleA11yPref = (key: 'reducedMotionOverride' | 'highContrastMode' | 'touchFriendlyTargets' | 'enhancedFocusRings' | 'dyslexiaFont' | 'nonColorIndicators' | 'hapticsEnabled') => {
    updateA11yPrefs({ [key]: !a11yPrefs[key] });
  };
  const factor = getIntensityFactor(intensity);

  // Sync state from settings prop
  useEffect(() => {
    if (settings) {
      setCurrency(settings.currency || 'INR');
      setHourlyRate(String(settings.hourlyEarningRate || 250));
      setTimeVsMoney(settings.timeVsMoneyEnabled ?? true);
      setWorkDuration(String(settings.pomodoroWorkDuration || 25));
      setShortBreak(String(settings.shortBreakDuration || 5));
      setLongBreak(String(settings.longBreakDuration || 15));
      setDailyGoalMin(String(settings.dailyFocusGoalMinutes || 100));
      setWeeklyGoalMin(String(settings.weeklyFocusGoalMinutes || 500));
      setShortcutsEnabled(settings.keyboardShortcutsEnabled ?? true);
      if (settings.notificationPrefs) setNotifPrefs(settings.notificationPrefs);
      setAutoSwitch(Boolean(settings.autoSwitchSessions));
      setSound(settings.soundEnabled ?? true);
      setSoundVolume(settings.soundVolume ?? 70);
    }
  }, [settings]);

  const clampInt = (raw: string, fallback: number, min: number, max: number) => {
    const n = Number(raw);
    if (!raw.trim() || !Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.round(n)));
  };

  const handleSavePreferences = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setSaving(true);
    setSaveSuccess(false);
    try {
      const nextWork = clampInt(workDuration, 25, 1, 120);
      const nextShort = clampInt(shortBreak, 5, 1, 30);
      const nextLong = clampInt(longBreak, 15, 1, 60);
      const nextDaily = clampInt(dailyGoalMin, 100, 5, 720);
      const nextWeekly = clampInt(weeklyGoalMin, 500, 15, 5000);
      setWorkDuration(String(nextWork));
      setShortBreak(String(nextShort));
      setLongBreak(String(nextLong));
      setDailyGoalMin(String(nextDaily));
      setWeeklyGoalMin(String(nextWeekly));
      await updateSettings({
        currency,
        hourlyEarningRate: parseInt(hourlyRate, 10) || 250,
        timeVsMoneyEnabled: timeVsMoney,
        pomodoroWorkDuration: nextWork,
        shortBreakDuration: nextShort,
        longBreakDuration: nextLong,
        dailyFocusGoalMinutes: nextDaily,
        weeklyFocusGoalMinutes: nextWeekly,
        keyboardShortcutsEnabled: shortcutsEnabled,
        notificationPrefs: notifPrefs,
        autoSwitchSessions: autoSwitch,
        soundEnabled: sound,
        soundVolume: soundVolume,
      });
      setSaveSuccess(true);
      playSaveSuccessSound(sound, soundVolume);
      showToast('Settings saved and synchronized', 'success');
      setTimeout(() => setSaveSuccess(false), 1600);
    } finally {
      setSaving(false);
    }
  };

  const handleCreateWorkbook = async () => {
    setIsInitializingSheets(true);
    try {
      await createOrConnectSpreadsheet();
    } finally {
      setIsInitializingSheets(false);
    }
  };

  const handleReseed = async () => {
    const confirmed = await confirmAction({
      title: 'Load Sample Starter Data',
      message:
        'Reset database to initial pristine seed data? This will restore sample transactions, bills, and focus sessions.',
      confirmLabel: 'Load Sample Data',
      tone: 'warning',
    });
    if (confirmed) {
      await reseedData();
      showToast('Sample starter data loaded', 'success');
    }
  };

  const handleClearAllWorkspace = async () => {
    const confirmed = await confirmAction({
      title: 'Wipe Entire Workspace',
      message:
        'Delete ALL transactions, tasks, bills, time blocks, and subscriptions to start completely clean? This action cannot be undone.',
      confirmLabel: 'Wipe All Data',
      tone: 'danger',
    });
    if (confirmed) {
      await clearAllData();
      showToast('Workspace wiped successfully', 'info');
    }
  };

  // Search filtering
  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return SEARCH_INDEX.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.categoryLabel.toLowerCase().includes(q) ||
        item.keywords.some((k) => k.toLowerCase().includes(q))
    );
  }, [searchQuery]);

  const activeCategoryMeta = useMemo(
    () => SETTINGS_CATEGORIES.find((c) => c.id === activeCategory) || SETTINGS_CATEGORIES[0],
    [activeCategory]
  );

  return (
    <div className="space-y-6 w-full max-w-[1920px] mx-auto pb-12">
      {/* Settings Center Header & Universal Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[var(--ff-border-color)]">
        <div>
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ff-text-muted)] mb-0.5">
            <span>Settings</span>
            <ChevronRight className="w-3.5 h-3.5" />
            <span style={{ color: 'var(--ff-accent-text)' }}>{activeCategoryMeta.label}</span>
          </div>
          <h1 className="ff-heading text-lg sm:text-xl font-extrabold text-[var(--ff-text-primary)]">
            Settings &amp; Preferences Center
          </h1>
          <p className="text-xs text-[var(--ff-text-muted)] mt-0.5">
            Manage your profile, 19 design systems, focus timers, Google Sheets synchronization, and data safety.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {/* Quick theme mode toggle */}
          <ThemeButton
            variant="secondary"
            size="sm"
            onClick={(e) => {
              e.currentTarget.blur();
              toggleTheme();
            }}
            aria-label="Toggle Dark or Light Mode"
          >
            {theme === 'dark' ? (
              <>
                <Sun className="w-3.5 h-3.5" style={{ color: 'var(--ff-warning)' }} />
                <span className="hidden sm:inline">Light</span>
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Dark</span>
              </>
            )}
          </ThemeButton>

          {/* Master Save Button */}
          <ThemeButton
            variant="primary"
            size="sm"
            onClick={() => void handleSavePreferences()}
            loading={saving}
            success={saveSuccess}
            loadingText="Saving..."
          >
            {saveSuccess ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>Saved!</span>
              </>
            ) : (
              <span>Save Preferences</span>
            )}
          </ThemeButton>
        </div>
      </div>

      {/* Settings Search Bar */}
      <div className="relative">
        <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--ff-text-muted)]" />
        <ThemeInput
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search settings (e.g., Theme, Pomodoro, Currency, Google Sheets, Backup, Sound)..."
          className="pl-10 pr-9 py-2.5 text-xs rounded-xl shadow-xs"
          aria-label="Search settings"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)] p-0.5"
            aria-label="Clear settings search"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Live Search Results Dropdown/Banner */}
      {searchQuery.trim().length > 0 && (
        <ThemeCard className="p-4 space-y-2 border-2 border-[var(--ff-accent-border)]">
          <div className="flex items-center justify-between text-xs font-bold text-[var(--ff-text-primary)]">
            <span>Search Results ({searchResults.length})</span>
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="text-xs text-[var(--ff-accent-text)] hover:underline"
            >
              Dismiss Search
            </button>
          </div>
          {searchResults.length === 0 ? (
            <p className="text-xs text-[var(--ff-text-muted)] py-2">
              No settings match &quot;{searchQuery}&quot;. Try searching for <em>theme</em>, <em>currency</em>, <em>pomodoro</em>, <em>sync</em>, or <em>backup</em>.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              {searchResults.map((result) => (
                <button
                  key={result.id}
                  type="button"
                  onClick={() => {
                    setActiveCategory(result.categoryId);
                    setSearchQuery('');
                  }}
                  className="ff-row-hover p-2.5 rounded-lg border border-[var(--ff-border-color)] text-left flex items-start justify-between gap-3 transition-colors"
                >
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--ff-accent-text)] block">
                      {result.categoryLabel}
                    </span>
                    <span className="text-xs font-semibold text-[var(--ff-text-primary)] block">
                      {result.title}
                    </span>
                    <span className="text-[11px] text-[var(--ff-text-muted)] block line-clamp-1">
                      {result.description}
                    </span>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[var(--ff-text-muted)] shrink-0 mt-1" />
                </button>
              ))}
            </div>
          )}
        </ThemeCard>
      )}

      {/* Mobile Category Selector (Scrollable Horizontal Pill Navigation) */}
      <div className="lg:hidden overflow-x-auto pb-1 no-scrollbar max-w-full">
        <div className="flex items-center gap-1.5 min-w-max">
          {SETTINGS_CATEGORIES.map((cat) => {
            const Icon = cat.icon;
            const isActive = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCategory(cat.id)}
                className={`relative flex items-center gap-2 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                  isActive
                    ? 'text-[var(--ff-accent-contrast)] border-transparent'
                    : 'bg-[var(--ff-surface-subtle)] border-[var(--ff-border-color)] text-[var(--ff-text-secondary)] hover:text-[var(--ff-text-primary)]'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="settings-mobile-pill"
                    transition={profile.spring}
                    className="absolute inset-0 rounded-lg bg-[var(--ff-accent)] shadow-xs pointer-events-none"
                  />
                )}
                <Icon className="relative z-10 w-3.5 h-3.5 shrink-0" />
                <span className="relative z-10">{cat.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Settings Grid: Left Navigation (Desktop) + Right Content Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left-Side Settings Navigation Sidebar (Desktop: wide column & no nested scrollbar trap) */}
        <nav
          aria-label="Settings Categories"
          className="hidden lg:block lg:col-span-4 xl:col-span-4 sticky top-24 space-y-1 bg-[var(--ff-surface-subtle)] p-2.5 rounded-2xl border border-[var(--ff-border-color)]"
        >
          <div className="px-3 py-2 text-[11px] font-bold uppercase tracking-wider text-[var(--ff-text-muted)]">
            Settings Directory
          </div>
          {SETTINGS_CATEGORIES.map((cat) => {
            const Icon = cat.icon;
            const isActive = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCategory(cat.id)}
                className={`relative w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-xs font-semibold text-left transition-colors ${
                  isActive
                    ? 'text-[var(--ff-accent-contrast)]'
                    : 'text-[var(--ff-text-secondary)] hover:text-[var(--ff-text-primary)] hover:bg-[var(--ff-surface-hover)]'
                }`}
              >
                {isActive && (
                  <motion.div
                    layoutId="settings-nav-pill"
                    transition={profile.spring}
                    className="absolute inset-0 rounded-xl bg-[var(--ff-accent)] shadow-xs pointer-events-none"
                  />
                )}
                <div className="relative z-10 flex items-center gap-2.5 min-w-0 pr-1">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="leading-snug">{cat.label}</span>
                </div>
                {cat.badge && (
                  <span
                    className={`relative z-10 px-1.5 py-0.5 rounded text-[10px] font-mono shrink-0 whitespace-nowrap font-bold ${
                      isActive
                        ? 'bg-black/20 text-white'
                        : 'bg-[var(--ff-surface-card)] text-[var(--ff-text-muted)] border border-[var(--ff-border-color)]'
                    }`}
                  >
                    {cat.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Main Content Area */}
        <div className="lg:col-span-8 xl:col-span-8 min-w-0">
          <AnimatePresence mode="popLayout" initial={false}>
            {/* CATEGORY A: ACCOUNT & PROFILE */}
            {activeCategory === 'account' && (
              <motion.div
                key="cat-account"
                initial={isDisabled ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={isDisabled ? { opacity: 0 } : { opacity: 0, y: -6 }}
                transition={{ duration: MOTION_DURATION.card * Math.max(0.5, factor || 0.01) }}
                className="space-y-6"
              >
                <ThemeCard className="space-y-4">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--ff-text-muted)]">
                    <User className="w-4 h-4 text-[var(--ff-accent-text)]" />
                    <span>User Profile Identity</span>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                    <div
                      className="w-16 h-16 rounded-2xl font-bold text-xl flex items-center justify-center overflow-hidden shrink-0 shadow-md"
                      style={{
                        background: 'linear-gradient(135deg, var(--ff-accent), var(--ff-accent-secondary))',
                        color: 'var(--ff-accent-contrast)',
                      }}
                    >
                      {firebaseUser?.photoURL ? (
                        <img
                          src={firebaseUser.photoURL}
                          alt={user?.name || 'User'}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span>{user?.name ? user.name.slice(0, 2).toUpperCase() : 'AM'}</span>
                      )}
                    </div>
                    <div className="space-y-0.5">
                      <h2 className="text-base font-bold text-[var(--ff-text-primary)]">
                        {firebaseUser?.displayName || user?.name || 'Operator'}
                      </h2>
                      <p className="text-xs text-[var(--ff-text-muted)]">
                        {firebaseUser?.email || user?.email || 'user@focusflow.local'}
                      </p>
                      <div className="flex items-center gap-1.5 pt-1 text-[11px] font-medium text-[var(--ff-success)]">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>Cloud Firestore Database Active &amp; Isolated</span>
                      </div>
                    </div>
                  </div>
                </ThemeCard>

                {isAuthenticated && (
                  <ThemeCard className="space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--ff-text-muted)]">
                        <KeyRound className="w-4 h-4 text-[var(--ff-accent-text)]" />
                        <span>Your FocusFlow ID</span>
                      </div>
                      {focusFlowId && (
                        <ThemeBadge tone={focusFlowIdStatus === 'revoked' ? 'danger' : 'success'}>
                          {focusFlowIdStatus === 'revoked' ? 'Revoked' : 'Active'}
                        </ThemeBadge>
                      )}
                    </div>

                    <p className="text-xs text-[var(--ff-text-muted)] leading-relaxed">
                      Use this permanent 6-character ID to sign back into your exact FocusFlow account without a password.
                    </p>

                    <div className="p-4 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ff-text-muted)] block">
                          Personal Login ID (Read-Only)
                        </span>
                        {isProvisioningFocusFlowId && !focusFlowId ? (
                          <div className="h-7 w-32 rounded-md bg-[var(--ff-surface-muted)] animate-pulse" />
                        ) : focusFlowId ? (
                          <div
                            className="font-mono text-xl sm:text-2xl font-extrabold tracking-[0.28em] text-[var(--ff-text-primary)] select-all"
                            aria-label="Your FocusFlow ID"
                          >
                            {focusFlowId}
                          </div>
                        ) : (
                          <span className="text-xs text-[var(--ff-text-muted)]">
                            Not yet provisioned for this session.
                          </span>
                        )}
                      </div>

                      {focusFlowId && (
                        <ThemeButton
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(focusFlowId);
                              setCopiedFocusFlowId(true);
                              showToast('FocusFlow ID copied to clipboard', 'success');
                              setTimeout(() => setCopiedFocusFlowId(false), 2200);
                            } catch {
                              showToast('Unable to copy automatically — select the ID to copy', 'info');
                            }
                          }}
                        >
                          {copiedFocusFlowId ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-[var(--ff-success)]" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Copy ID</span>
                            </>
                          )}
                        </ThemeButton>
                      )}
                    </div>

                    <p className="text-[11px] text-[var(--ff-text-muted)] leading-relaxed">
                      Treat your FocusFlow ID like a private access key. Do not share it publicly — anyone with this ID can sign in to your account.
                    </p>
                  </ThemeCard>
                )}

                <ThemeCard className="space-y-3">
                  <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">
                    Authentication &amp; Session Management
                  </h3>
                  <p className="text-xs text-[var(--ff-text-muted)]">
                    Sign in with Google for Firebase &amp; Firestore cloud sync. Google Sheets &amp; Drive permissions are requested separately only when you initialize or sync a spreadsheet.
                  </p>
                  <div className="p-3.5 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div>
                      <span className="font-semibold text-[var(--ff-text-primary)] block">
                        Account Status: {isAuthenticated ? 'Signed In (Firebase)' : 'Guest / Local Session'}
                      </span>
                      <span className="text-[var(--ff-text-muted)] text-[11px] block">
                        {isAuthenticated
                          ? `Signed in as ${firebaseUser?.displayName || firebaseUser?.email}`
                          : 'You are currently using local storage and Firestore in guest mode.'}
                      </span>
                      <span className="text-[var(--ff-text-muted)] text-[11px] block mt-0.5">
                        Sheets OAuth Token: {googleAccessToken ? 'Granted for this session' : 'Requested on Sheets sync'}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {!isAuthenticated ? (
                        <>
                          <ThemeButton
                            variant="primary"
                            size="sm"
                            loading={isSigningIn}
                            loadingText="Signing in..."
                            onClick={signInWithGoogle}
                          >
                            Sign in with Google
                          </ThemeButton>
                          <ThemeButton
                            variant="secondary"
                            size="sm"
                            onClick={() => setShowEmailAuth(!showEmailAuth)}
                          >
                            {showEmailAuth ? 'Hide Email Form' : 'Email & Password'}
                          </ThemeButton>
                        </>
                      ) : (
                        <>
                          {!googleAccessToken && (
                            <ThemeButton
                              variant="secondary"
                              size="sm"
                              loading={isSigningIn}
                              loadingText="Authorizing..."
                              onClick={() => void authorizeGoogleSheets()}
                            >
                              Authorize Google Sheets
                            </ThemeButton>
                          )}
                          <ThemeButton variant="secondary" size="sm" onClick={signOutGoogle}>
                            Switch Account / Sign Out
                          </ThemeButton>
                        </>
                      )}
                    </div>
                  </div>

                  {!isAuthenticated && showEmailAuth && (
                    <form
                      onSubmit={handleEmailAuthSubmit}
                      className="p-4 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] flex flex-col gap-3 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-[var(--ff-text-primary)]">
                          {emailAuthMode === 'signup' ? 'Create an Account' : 'Sign in with Email'}
                        </span>
                        <button
                          type="button"
                          className="text-xs text-[var(--ff-accent-primary)] hover:underline font-medium"
                          onClick={() => {
                            setEmailAuthMode(emailAuthMode === 'signup' ? 'signin' : 'signup');
                            setEmailAuthError(null);
                          }}
                        >
                          {emailAuthMode === 'signup'
                            ? 'Already have an account? Sign in'
                            : "Don't have an account? Sign up"}
                        </button>
                      </div>

                      {emailAuthError && (
                        <div className="p-2 rounded bg-red-500/10 border border-red-500/30 text-red-400 text-xs">
                          {emailAuthError}
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-medium text-[var(--ff-text-muted)] mb-1">
                            Email address
                          </label>
                          <input
                            type="email"
                            required
                            value={emailInput}
                            onChange={(e) => setEmailInput(e.target.value)}
                            placeholder="name@example.com"
                            className="w-full px-3 py-1.5 rounded-lg border border-[var(--ff-border-color)] bg-[var(--ff-surface)] text-[var(--ff-text-primary)] text-xs focus:outline-none focus:ring-1 focus:ring-[var(--ff-accent-primary)]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-[var(--ff-text-muted)] mb-1">
                            Password
                          </label>
                          <input
                            type="password"
                            required
                            minLength={6}
                            value={passwordInput}
                            onChange={(e) => setPasswordInput(e.target.value)}
                            placeholder="Minimum 6 characters"
                            className="w-full px-3 py-1.5 rounded-lg border border-[var(--ff-border-color)] bg-[var(--ff-surface)] text-[var(--ff-text-primary)] text-xs focus:outline-none focus:ring-1 focus:ring-[var(--ff-accent-primary)]"
                          />
                        </div>
                      </div>

                      {emailAuthMode === 'signup' && (
                        <SignupConsentPanel
                          value={signupConsent}
                          onChange={setSignupConsent}
                          isLightMode={theme === 'light'}
                        />
                      )}

                      <div className="flex justify-end gap-2 mt-1">
                        <ThemeButton
                          type="submit"
                          variant="primary"
                          size="sm"
                          loading={emailAuthLoading}
                          loadingText={emailAuthMode === 'signup' ? 'Creating...' : 'Signing in...'}
                        >
                          {emailAuthMode === 'signup' ? 'Create Account' : 'Sign In'}
                        </ThemeButton>
                      </div>
                    </form>
                  )}
                  {detectEmbeddedIframe() && !isAuthenticated && (
                    <div
                      className="p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                      style={{
                        background: 'var(--ff-warning-soft)',
                        borderColor: 'color-mix(in oklab, var(--ff-warning) 35%, transparent)',
                      }}
                    >
                      <span className="text-[var(--ff-text-secondary)]">
                        Running inside an embedded preview frame. If the Google Sign-In popup closes immediately or is blocked, open FocusFlow in a dedicated tab:
                      </span>
                      <a
                        href={getCurrentAppUrl() || '#'}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="ff-btn ff-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5 shrink-0"
                      >
                        <span>Open in New Tab</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  )}
                </ThemeCard>
              </motion.div>
            )}

            {/* CATEGORY B: APPEARANCE & THEMES (Direct embedded ThemeStudio) */}
            {activeCategory === 'appearance' && (
              <motion.div
                key="cat-appearance"
                initial={isDisabled ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={isDisabled ? { opacity: 0 } : { opacity: 0, y: -6 }}
                transition={{ duration: MOTION_DURATION.card * Math.max(0.5, factor || 0.01) }}
              >
                <ThemeStudio />
              </motion.div>
            )}

            {/* CATEGORY C: PERSONALIZATION & LAYOUT */}
            {activeCategory === 'personalization' && (
              <motion.div
                key="cat-personalization"
                initial={isDisabled ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={isDisabled ? { opacity: 0 } : { opacity: 0, y: -6 }}
                transition={{ duration: MOTION_DURATION.card * Math.max(0.5, factor || 0.01) }}
                className="space-y-6"
              >
                <PersonalizationStudioPanel onOpenThemeStudio={() => setActiveCategory('appearance')} />
              </motion.div>
            )}

            {/* CATEGORY D: FOCUS & PRODUCTIVITY */}
            {activeCategory === 'focus' && (
              <motion.div
                key="cat-focus"
                initial={isDisabled ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={isDisabled ? { opacity: 0 } : { opacity: 0, y: -6 }}
                transition={{ duration: MOTION_DURATION.card * Math.max(0.5, factor || 0.01) }}
                className="space-y-6"
              >
                <ThemeCard className="space-y-4">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--ff-text-muted)]">
                    <Timer className="w-4 h-4 text-[var(--ff-accent-text)]" />
                    <span>Pomodoro Interval Preferences</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label htmlFor="pref-work" className="block text-xs font-semibold text-[var(--ff-text-secondary)] mb-1">
                        Work Session (min)
                      </label>
                      <ThemeInput
                        id="pref-work"
                        type="number"
                        min="1"
                        max="120"
                        value={workDuration}
                        onChange={(e) => setWorkDuration(e.target.value)}
                        className="font-mono tabular-nums"
                      />
                    </div>
                    <div>
                      <label htmlFor="pref-short" className="block text-xs font-semibold text-[var(--ff-text-secondary)] mb-1">
                        Short Break (min)
                      </label>
                      <ThemeInput
                        id="pref-short"
                        type="number"
                        min="1"
                        max="30"
                        value={shortBreak}
                        onChange={(e) => setShortBreak(e.target.value)}
                        className="font-mono tabular-nums"
                      />
                    </div>
                    <div>
                      <label htmlFor="pref-long" className="block text-xs font-semibold text-[var(--ff-text-secondary)] mb-1">
                        Long Break (min)
                      </label>
                      <ThemeInput
                        id="pref-long"
                        type="number"
                        min="1"
                        max="60"
                        value={longBreak}
                        onChange={(e) => setLongBreak(e.target.value)}
                        className="font-mono tabular-nums"
                      />
                    </div>
                  </div>

                  <div className="pt-4 border-t border-[var(--ff-border-color)] space-y-3">
                    <label className="flex items-center gap-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={autoSwitch}
                        onChange={(e) => setAutoSwitch(e.target.checked)}
                        className="w-4 h-4 rounded"
                      />
                      <span className="text-xs text-[var(--ff-text-secondary)] font-medium">
                        Auto-switch sessions (automatically start break after work interval ends)
                      </span>
                    </label>

                    <div className="space-y-3 pt-1">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <label className="flex items-center gap-3 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={sound}
                            onChange={(e) => {
                              const next = e.target.checked;
                              setSound(next);
                              if (next) {
                                unlockAudioContext();
                                playClickSound(true, soundVolume);
                              }
                            }}
                            className="w-4 h-4 rounded"
                          />
                          <div className="flex items-center gap-2">
                            {sound ? (
                              <Volume2 className="w-4 h-4 text-[var(--ff-accent-text)]" />
                            ) : (
                              <VolumeX className="w-4 h-4 text-[var(--ff-text-muted)]" />
                            )}
                            <span className="text-xs text-[var(--ff-text-secondary)] font-medium">
                              Synthesized UI Audio Alerts &amp; Sound Effects
                            </span>
                          </div>
                        </label>

                        <ThemeButton
                          variant="ghost"
                          size="xs"
                          disabled={!sound}
                          onClick={() => {
                            unlockAudioContext();
                            playTaskCompleteSound(true, soundVolume);
                          }}
                          className="text-[11px] font-semibold self-start sm:self-center"
                          title="Preview sound at current volume"
                        >
                          Test Sound
                        </ThemeButton>
                      </div>

                      {sound && (
                        <div className="pt-2 pl-7 flex items-center gap-4">
                          <div className="flex-1 max-w-sm">
                            <div className="flex justify-between text-[11px] text-[var(--ff-text-muted)] mb-1">
                              <span>Alert Volume</span>
                              <span className="font-mono font-bold text-[var(--ff-text-primary)]">
                                {soundVolume}%
                              </span>
                            </div>
                            <input
                              type="range"
                              min="0"
                              max="100"
                              step="5"
                              value={soundVolume}
                              onChange={(e) => setSoundVolume(Number(e.target.value))}
                              className="w-full accent-[var(--ff-accent)] h-1.5 bg-[var(--ff-surface-muted)] rounded-lg cursor-pointer"
                              aria-label="Sound effects volume"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </ThemeCard>

                <ThemeCard className="space-y-4">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--ff-text-muted)]">
                    <Target className="w-4 h-4 text-[var(--ff-accent-text)]" />
                    <span>Productivity Targets &amp; Navigation Shortcuts</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-[var(--ff-text-secondary)] mb-1">
                        Daily Focus Goal (minutes)
                      </label>
                      <ThemeInput
                        type="number"
                        min="5"
                        max="720"
                        value={dailyGoalMin}
                        onChange={(e) => setDailyGoalMin(e.target.value)}
                        className="font-mono tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[var(--ff-text-secondary)] mb-1">
                        Weekly Focus Goal (minutes)
                      </label>
                      <ThemeInput
                        type="number"
                        min="15"
                        max="5000"
                        value={weeklyGoalMin}
                        onChange={(e) => setWeeklyGoalMin(e.target.value)}
                        className="font-mono tabular-nums"
                      />
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[var(--ff-border-color)]">
                    <label className="flex items-center gap-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={shortcutsEnabled}
                        onChange={(e) => setShortcutsEnabled(e.target.checked)}
                        className="w-4 h-4 rounded"
                      />
                      <span className="text-xs text-[var(--ff-text-secondary)] font-medium flex items-center gap-1.5">
                        <Keyboard className="w-3.5 h-3.5" /> Enable Global Shortcuts (Cmd/Ctrl+K, Alt+1..8)
                      </span>
                    </label>
                  </div>
                </ThemeCard>
              </motion.div>
            )}

            {/* CATEGORY E: TASKS & PLANNING */}
            {activeCategory === 'tasks' && (
              <motion.div
                key="cat-tasks"
                initial={isDisabled ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={isDisabled ? { opacity: 0 } : { opacity: 0, y: -6 }}
                transition={{ duration: MOTION_DURATION.card * Math.max(0.5, factor || 0.01) }}
                className="space-y-6"
              >
                <ThemeCard className="space-y-4">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--ff-text-muted)]">
                    <CheckSquare className="w-4 h-4 text-[var(--ff-accent-text)]" />
                    <span>Task Execution &amp; Planning Rules</span>
                  </div>
                  <p className="text-xs text-[var(--ff-text-secondary)]">
                    Configure checklist behavior, recurrence idempotency keys, and default pomodoro interval estimates.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="p-3 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] space-y-1">
                      <span className="font-bold text-[var(--ff-text-primary)] block">Idempotent Recurrence</span>
                      <span className="text-[11px] text-[var(--ff-text-muted)] block">
                        Prevents duplicate task creation across daily, weekly, and monthly recurrence boundaries.
                      </span>
                    </div>
                    <div className="p-3 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] space-y-1">
                      <span className="font-bold text-[var(--ff-text-primary)] block">30-Day Trash Soft-Delete</span>
                      <span className="text-[11px] text-[var(--ff-text-muted)] block">
                        Deleted tasks remain safely restorable for 30 days before permanent purging.
                      </span>
                    </div>
                  </div>
                </ThemeCard>
              </motion.div>
            )}

            {/* CATEGORY F: FINANCE PREFERENCES */}
            {activeCategory === 'finance' && (
              <motion.div
                key="cat-finance"
                initial={isDisabled ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={isDisabled ? { opacity: 0 } : { opacity: 0, y: -6 }}
                transition={{ duration: MOTION_DURATION.card * Math.max(0.5, factor || 0.01) }}
                className="space-y-6"
              >
                <ThemeCard className="space-y-4">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--ff-text-muted)]">
                    <DollarSign className="w-4 h-4 text-[var(--ff-success)]" />
                    <span>Currency Standard &amp; Arithmetic Engine</span>
                  </div>

                  <div className="max-w-sm space-y-2">
                    <label htmlFor="pref-currency" className="block text-xs font-semibold text-[var(--ff-text-secondary)]">
                      Active Currency Standard
                    </label>
                    <ThemeSelect
                      id="pref-currency"
                      value={currency}
                      onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                    >
                      <option value="INR">INR (₹) - Indian Rupee</option>
                      <option value="USD">USD ($) - US Dollar</option>
                      <option value="EUR">EUR (€) - Euro</option>
                      <option value="GBP">GBP (£) - British Pound</option>
                    </ThemeSelect>
                    <span className="text-[11px] text-[var(--ff-text-muted)] block">
                      All calculations use exact integer paise arithmetic ($1.00 = 100 units / cents / paise) with 0.00 drift across 10,000 chained operations.
                    </span>
                  </div>

                  <div className="pt-3 border-t border-[var(--ff-border-color)] space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <label htmlFor="pref-time-vs-money" className="block text-xs font-semibold text-[var(--ff-text-secondary)]">
                          Time-vs-Money True Cost Conversion
                        </label>
                        <span className="text-[11px] text-[var(--ff-text-muted)] block">
                          Automatically converts transaction amounts into equivalent hours of work across financial ledgers.
                        </span>
                      </div>
                      <input
                        id="pref-time-vs-money"
                        type="checkbox"
                        checked={timeVsMoney}
                        onChange={(e) => setTimeVsMoney(e.target.checked)}
                        className="rounded text-[var(--ff-accent)] w-4 h-4 cursor-pointer"
                      />
                    </div>

                    {timeVsMoney && (
                      <div>
                        <label htmlFor="pref-hourly-rate" className="block text-xs font-semibold text-[var(--ff-text-secondary)] mb-1">
                          Configured Hourly Earning Rate ({currency})
                        </label>
                        <ThemeInput
                          id="pref-hourly-rate"
                          type="number"
                          min="1"
                          max="100000"
                          value={hourlyRate}
                          onChange={(e) => setHourlyRate(e.target.value)}
                        />
                        <span className="text-[11px] text-[var(--ff-text-muted)] block mt-1">
                          Example: An expense of ₹3,000 at ₹250/hr represents approximately 12 hours of labor.
                        </span>
                      </div>
                    )}
                  </div>
                </ThemeCard>
              </motion.div>
            )}

            {/* CATEGORY G: NOTIFICATIONS & RULES */}
            {activeCategory === 'notifications' && (
              <motion.div
                key="cat-notifications"
                initial={isDisabled ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={isDisabled ? { opacity: 0 } : { opacity: 0, y: -6 }}
                transition={{ duration: MOTION_DURATION.card * Math.max(0.5, factor || 0.01) }}
                className="space-y-6"
              >
                <PushNotificationSettings
                  notificationPrefs={notifPrefs}
                  onUpdatePrefs={(updated) => setNotifPrefs((prev) => ({ ...prev, ...updated }))}
                />
                <ThemeCard className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--ff-text-muted)]">
                      <Bell className="w-4 h-4 text-[var(--ff-warning)]" />
                      <span>Deterministic Notification Rules</span>
                    </div>
                    <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={notifPrefs.enabled}
                        onChange={(e) => setNotifPrefs((p) => ({ ...p, enabled: e.target.checked }))}
                        className="w-4 h-4 rounded"
                      />
                      <span>Active</span>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-1">
                    {(
                      [
                        ['taskDeadlines', 'Task due & overdue alerts'],
                        ['upcomingBills', 'Upcoming bill due reminders'],
                        ['overdueBills', 'Overdue bill urgent warnings'],
                        ['dailyFocusGoal', 'Daily focus goal milestone notice'],
                        ['budgetWarnings', 'Budget threshold capacity alerts'],
                        ['syncFailures', 'Google Sheets sync error alerts'],
                      ] as const
                    ).map(([key, label]) => (
                      <label key={key} className="flex items-center gap-2.5 cursor-pointer p-2.5 rounded-lg bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)]">
                        <input
                          type="checkbox"
                          checked={Boolean(notifPrefs[key])}
                          onChange={(e) => setNotifPrefs((p) => ({ ...p, [key]: e.target.checked }))}
                          className="w-4 h-4 rounded"
                        />
                        <span className="text-[var(--ff-text-secondary)] font-medium">{label}</span>
                      </label>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-[var(--ff-border-color)]">
                    <div>
                      <label className="block text-[11px] font-semibold text-[var(--ff-text-muted)] mb-1">
                        Bill Reminder Lead Days (1–14)
                      </label>
                      <ThemeInput
                        type="number"
                        min="1"
                        max="14"
                        value={String(notifPrefs.billLeadDays)}
                        onChange={(e) =>
                          setNotifPrefs((p) => ({
                            ...p,
                            billLeadDays: Math.min(14, Math.max(1, Number(e.target.value) || 3)),
                          }))
                        }
                        className="font-mono tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[var(--ff-text-muted)] mb-1">
                        Budget Warning Percent (50–100%)
                      </label>
                      <ThemeInput
                        type="number"
                        min="50"
                        max="100"
                        value={String(notifPrefs.budgetWarningPercent)}
                        onChange={(e) =>
                          setNotifPrefs((p) => ({
                            ...p,
                            budgetWarningPercent: Math.min(100, Math.max(50, Number(e.target.value) || 80)),
                          }))
                        }
                        className="font-mono tabular-nums"
                      />
                    </div>
                  </div>
                </ThemeCard>
              </motion.div>
            )}

            {/* CATEGORY H: DATA & GOOGLE SHEETS */}
            {activeCategory === 'sync' && (
              <motion.div
                key="cat-sync"
                initial={isDisabled ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={isDisabled ? { opacity: 0 } : { opacity: 0, y: -6 }}
                transition={{ duration: MOTION_DURATION.card * Math.max(0.5, factor || 0.01) }}
                className="space-y-6"
              >
                <GoogleCalendarSettings />
                <ThemeCard className="space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <div
                        className="w-9 h-9 rounded-xl flex items-center justify-center font-bold shrink-0 shadow-xs"
                        style={{ background: 'var(--ff-success)', color: '#ffffff' }}
                      >
                        <FileSpreadsheet className="w-4 h-4" />
                      </div>
                      <div>
                        <h2 className="text-sm font-bold text-[var(--ff-text-primary)]">
                          Google Sheets Executive Synchronization
                        </h2>
                        <p className="text-xs text-[var(--ff-text-muted)]">
                          23 master worksheets, 5 native interactive charts, INR currency formatting, and decoupled cell styling.
                        </p>
                      </div>
                    </div>
                    <ThemeBadge tone={googleSpreadsheetId ? 'success' : 'neutral'}>
                      {googleSpreadsheetId ? 'Connected' : 'Not Connected'}
                    </ThemeBadge>
                  </div>

                  {googleSpreadsheetId ? (
                    <ThemeCard
                      variant="inset"
                      className="p-4 space-y-3"
                      style={{
                        background: 'var(--ff-success-soft)',
                        borderColor: 'color-mix(in oklab, var(--ff-success) 35%, transparent)',
                      }}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-bold block" style={{ color: 'var(--ff-success)' }}>
                              Master Ledger Active in Google Drive
                            </span>
                            {syncStatus === 'syncing' ? (
                              <ThemeBadge tone="neutral" className="animate-pulse">Syncing...</ThemeBadge>
                            ) : syncStatus === 'synced' ? (
                              <ThemeBadge tone="success">Synced successfully</ThemeBadge>
                            ) : syncStatus === 'pending' ? (
                              <ThemeBadge tone="warning">Sync pending ({syncQueueCount})</ThemeBadge>
                            ) : syncStatus === 'auth_required' ? (
                              <ThemeBadge tone="warning">Auth required</ThemeBadge>
                            ) : syncStatus === 'permission_denied' ? (
                              <ThemeBadge tone="danger">Permission denied</ThemeBadge>
                            ) : syncStatus === 'error' ? (
                              <ThemeBadge tone="danger">Sync failed</ThemeBadge>
                            ) : null}
                            {syncQueueCount > 0 && syncStatus !== 'pending' && (
                              <ThemeBadge tone="warning">
                                {syncQueueCount} queued {syncQueueCount === 1 ? 'op' : 'ops'}
                              </ThemeBadge>
                            )}
                            {offlineOutboxCount > 0 && (
                              <ThemeBadge tone="danger">{offlineOutboxCount} offline pending</ThemeBadge>
                            )}
                          </div>
                          <span className="text-[11px] font-mono text-[var(--ff-text-secondary)] block mt-0.5 truncate max-w-md">
                            Sheet ID: {googleSpreadsheetId}
                          </span>
                          {lastSyncedAt && (
                            <span className="text-[11px] text-[var(--ff-text-muted)] block mt-1">
                              Last synchronized: {new Date(lastSyncedAt).toLocaleString()}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <a
                            href={`https://docs.google.com/spreadsheets/d/${googleSpreadsheetId}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="ff-btn ff-btn-secondary px-3.5 py-2 text-xs"
                          >
                            <span>Open in Sheets</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>

                          <ThemeButton
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => void reapplySheetFormatting()}
                            disabled={syncStatus === 'syncing'}
                            title="Re-apply header styling, filters, conditional formatting, and column sizing"
                          >
                            <Palette className="w-3.5 h-3.5" />
                            <span>Re-apply Formatting</span>
                          </ThemeButton>

                          <ThemeButton
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => void historicalResyncToGoogleSheets()}
                            disabled={syncStatus === 'syncing'}
                            title="Safely verify, clear dynamic ranges, and perform full historical rebuild"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Historical Resync</span>
                          </ThemeButton>

                          <ThemeButton
                            type="button"
                            variant="success"
                            size="sm"
                            onClick={() => void syncNowToGoogleSheets()}
                            disabled={syncStatus === 'syncing'}
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`} />
                            <span>{syncStatus === 'syncing' ? 'Syncing...' : 'Sync Now'}</span>
                          </ThemeButton>
                        </div>
                      </div>

                      {offlineOutboxCount > 0 && (
                        <div className="pt-2 border-t border-[var(--ff-border-color)] flex items-center justify-between gap-2 text-xs">
                          <span className="text-[var(--ff-text-secondary)]">
                            {offlineOutboxCount} offline write{offlineOutboxCount === 1 ? '' : 's'} waiting to reconcile to Firestore.
                          </span>
                          <ThemeButton type="button" variant="secondary" size="xs" onClick={() => void reconcileOutboxNow()}>
                            Reconcile Outbox
                          </ThemeButton>
                        </div>
                      )}
                    </ThemeCard>
                  ) : (
                    <ThemeCard variant="inset" className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <span className="text-xs font-bold text-[var(--ff-text-primary)] block">
                          Initialize Executive Master Spreadsheet
                        </span>
                        <span className="text-[11px] text-[var(--ff-text-muted)] block mt-0.5">
                          Automatically generate all 23 formatted worksheets with executive dashboards, frozen headers, INR currency styling, and live formulas.
                        </span>
                      </div>
                      <ThemeButton
                        variant="success"
                        size="sm"
                        onClick={handleCreateWorkbook}
                        loading={isInitializingSheets}
                        loadingText="Creating 23 Tabs..."
                        className="shrink-0"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                        <span>Create Master Workbook</span>
                      </ThemeButton>
                    </ThemeCard>
                  )}

                  {syncLastError && (
                    <div
                      className="p-3.5 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                      style={{
                        background: 'var(--ff-danger-soft)',
                        borderColor: 'color-mix(in oklab, var(--ff-danger) 35%, transparent)',
                        color: 'var(--ff-danger)',
                      }}
                    >
                      <div className="space-y-0.5 min-w-0">
                        <span className="font-bold block">Google Sheets Sync Notice</span>
                        <span className="text-[11px] block leading-relaxed opacity-95">{syncLastError}</span>
                      </div>
                      <ThemeButton
                        type="button"
                        variant="secondary"
                        size="xs"
                        onClick={() => void authorizeGoogleSheets()}
                        className="shrink-0"
                      >
                        Re-authorize Sheets
                      </ThemeButton>
                    </div>
                  )}

                  {/* 23 Worksheets Catalog Grid */}
                  <div className="pt-2">
                    <span className="text-[11px] font-semibold text-[var(--ff-text-muted)] uppercase tracking-wider block mb-2">
                      The 23 Master Worksheets Architecture
                    </span>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 text-[11px] text-[var(--ff-text-secondary)] font-mono">
                      {[
                        '1. Executive_Dashboard ★',
                        '2. Finance_Dashboard',
                        '3. Productivity_Dashboard',
                        '4. Focus_Sessions',
                        '5. Focus_Daily',
                        '6. Focus_Weekly',
                        '7. Focus_Monthly',
                        '8. Tasks',
                        '9. Task_Analytics',
                        '10. Productivity_Goals',
                        '11. Income',
                        '12. Fixed_Expenses',
                        '13. Variable_Expenses',
                        '14. Bills_Payments',
                        '15. Budgets',
                        '16. Savings_Goals',
                        '17. Finance_Daily',
                        '18. Finance_Weekly',
                        '19. Finance_Monthly',
                        '20. Sync_Control',
                        '21. Sync_Error_Log',
                        '22. Data_Dictionary',
                        '23. Settings',
                      ].map((sheet) => (
                        <span
                          key={sheet}
                          className={`p-1.5 rounded-md border truncate ${
                            sheet.includes('★')
                              ? 'bg-[var(--ff-accent-soft)] border-[var(--ff-accent-text)] text-[var(--ff-accent-text)] font-bold'
                              : 'bg-[var(--ff-surface-inset)] border-[var(--ff-border-color)]'
                          }`}
                        >
                          {sheet}
                        </span>
                      ))}
                    </div>
                  </div>
                </ThemeCard>
              </motion.div>
            )}

            {/* CATEGORY I: PRIVACY & SECURITY */}
            {activeCategory === 'security' && (
              <motion.div
                key="cat-security"
                initial={isDisabled ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={isDisabled ? { opacity: 0 } : { opacity: 0, y: -6 }}
                transition={{ duration: MOTION_DURATION.card * Math.max(0.5, factor || 0.01) }}
                className="space-y-6"
              >
                <PrivacySecurityCenter onOpenDataExport={() => setActiveCategory('backup')} />
                {AI_FEATURES_ENABLED && <SonGeminiControlCenter />}
              </motion.div>
            )}

            {/* CATEGORY J: BACKUP & RECOVERY */}
            {activeCategory === 'backup' && (
              <motion.div
                key="cat-backup"
                initial={isDisabled ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={isDisabled ? { opacity: 0 } : { opacity: 0, y: -6 }}
                transition={{ duration: MOTION_DURATION.card * Math.max(0.5, factor || 0.01) }}
                className="space-y-6"
              >
                <ThemeCard className="space-y-4">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--ff-text-muted)]">
                    <Database className="w-4 h-4 text-[var(--ff-accent-text)]" />
                    <span>Workspace Data Safety, Backups &amp; Trash</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <ThemeButton
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => setTrashModalOpen(true)}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Open Trash Bin (30-day restore)</span>
                    </ThemeButton>

                    <ThemeButton
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={async () => {
                        try {
                          const [tasks, sessions, incomes, expenses, bills, goals] = await Promise.all([
                            api.getTasks(),
                            api.getFocusSessions(),
                            api.getIncomes(),
                            api.getExpenses(),
                            api.getBills(),
                            api.getSavingsGoals(),
                          ]);
                          const payload = JSON.stringify(
                            { exportedAt: new Date().toISOString(), settings, tasks, sessions, incomes, expenses, bills, savingsGoals: goals },
                            null,
                            2
                          );
                          const blob = new Blob([payload], { type: 'application/json' });
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement('a');
                          a.href = url;
                          a.download = `focusflow-backup-${getTodayDateString()}.json`;
                          a.click();
                          setTimeout(() => URL.revokeObjectURL(url), 1000);
                          showToast('Workspace JSON backup downloaded', 'success');
                        } catch {
                          showToast('Failed to create JSON backup', 'error');
                        }
                      }}
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Export JSON Backup</span>
                    </ThemeButton>
                  </div>
                </ThemeCard>

                {/* Embedded Live Data Recovery Center */}
                <DataRecoveryCenter />

                {/* Danger Zone */}
                <ThemeCard className="space-y-3 border border-[var(--ff-danger)]/40 bg-[var(--ff-danger-soft)]/20">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--ff-danger)]">
                    <ShieldAlert className="w-4 h-4" />
                    <span>Danger Zone &amp; Workspace Reset</span>
                  </div>
                  <p className="text-xs text-[var(--ff-text-secondary)]">
                    Wipe your workspace data or load initial sample data. These actions are guarded by confirmation modals.
                  </p>
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <ThemeButton
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={handleClearAllWorkspace}
                      style={{ color: 'var(--ff-danger)' }}
                      title="Wipe all data and start with an empty workspace"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Wipe All Data</span>
                    </ThemeButton>

                    <ThemeButton
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={handleReseed}
                      style={{ color: 'var(--ff-text-muted)' }}
                      title="Load sample starter data"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Load Sample Data</span>
                    </ThemeButton>
                  </div>
                </ThemeCard>
              </motion.div>
            )}

            {/* CATEGORY K: ACCESSIBILITY & MOTION */}
            {activeCategory === 'accessibility' && (
              <motion.div
                key="cat-accessibility"
                initial={isDisabled ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={isDisabled ? { opacity: 0 } : { opacity: 0, y: -6 }}
                transition={{ duration: MOTION_DURATION.card * Math.max(0.5, factor || 0.01) }}
                className="space-y-6"
              >
                <ThemeCard className="space-y-4">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--ff-text-muted)]">
                    <Eye className="w-4 h-4 text-[var(--ff-accent-text)]" />
                    <span>Accessibility &amp; Motor Ergonomics</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    {(
                      [
                        {
                          key: 'reducedMotionOverride',
                          title: 'Reduced-Motion Mode',
                          desc: `Disables transforms & spring physics (OS prefers-reduced-motion: ${osReduced ? 'ON' : 'OFF'}).`,
                        },
                        {
                          key: 'highContrastMode',
                          title: 'High Contrast Mode',
                          desc: 'Boosts border visibility, text contrast, and surface separation across Dark & Light themes.',
                        },
                        {
                          key: 'touchFriendlyTargets',
                          title: 'Touch-Friendly Target Density',
                          desc: 'Enforces >= 44x44px interactive hit targets and extra spacing across controls.',
                        },
                        {
                          key: 'enhancedFocusRings',
                          title: 'High-Contrast Focus Rings',
                          desc: 'Always-visible dual-ring :focus-visible outlines for keyboard-only navigation.',
                        },
                        {
                          key: 'dyslexiaFont',
                          title: 'Dyslexia-Friendly Typography',
                          desc: 'Enables wider letter/word spacing and accessible sans-serif letterforms.',
                        },
                        {
                          key: 'nonColorIndicators',
                          title: 'Non-Color Status Indicators',
                          desc: 'Adds crisp symbol cues (✓ / ! / ×) alongside color badges.',
                        },
                        {
                          key: 'hapticsEnabled',
                          title: 'Haptic Feedback',
                          desc: 'Subtle vibration cues on supported mobile browsers (auto-muted under reduced motion).',
                        },
                      ] as Array<{
                        key: 'reducedMotionOverride' | 'highContrastMode' | 'touchFriendlyTargets' | 'enhancedFocusRings' | 'dyslexiaFont' | 'nonColorIndicators' | 'hapticsEnabled';
                        title: string;
                        desc: string;
                      }>
                    ).map((item) => {
                      const enabled = Boolean(a11yPrefs[item.key]);
                      return (
                        <button
                          key={item.key}
                          type="button"
                          role="switch"
                          aria-checked={enabled}
                          onClick={() => toggleA11yPref(item.key)}
                          className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer flex items-start justify-between gap-3 min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ff-accent)] ${
                            enabled
                              ? 'border-[var(--ff-accent-border)] bg-[var(--ff-accent-soft)]/50'
                              : 'border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] hover:bg-[var(--ff-surface-hover)]'
                          }`}
                        >
                          <div className="space-y-1">
                            <span className="font-bold text-[var(--ff-text-primary)] block">{item.title}</span>
                            <span className="text-[11px] text-[var(--ff-text-muted)] block">{item.desc}</span>
                          </div>
                          <span
                            aria-hidden="true"
                            className={`shrink-0 mt-0.5 w-10 h-6 rounded-full p-0.5 transition-colors flex items-center ${
                              enabled ? 'bg-[var(--ff-accent)] justify-end' : 'bg-[var(--ff-border-strong)] justify-start'
                            }`}
                          >
                            <span className="w-5 h-5 rounded-full bg-white shadow-xs" />
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Text Scaling, Color-Blind Mode, One-Handed Mode & Live Preview */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 text-xs">
                    <label className="p-3 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] space-y-1.5 block">
                      <span className="font-semibold text-[var(--ff-text-primary)] block">
                        Font Scale ({Math.round(a11yPrefs.fontScale * 100)}%)
                      </span>
                      <input
                        type="range"
                        min={0.9}
                        max={1.35}
                        step={0.05}
                        value={a11yPrefs.fontScale}
                        onChange={(e) => updateA11yPrefs({ fontScale: Number(e.target.value) })}
                        className="w-full"
                      />
                    </label>
                    <label className="p-3 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] space-y-1.5 block">
                      <span className="font-semibold text-[var(--ff-text-primary)] block">
                        Line Spacing ({a11yPrefs.lineHeightScale.toFixed(2)}×)
                      </span>
                      <input
                        type="range"
                        min={1.0}
                        max={1.5}
                        step={0.05}
                        value={a11yPrefs.lineHeightScale}
                        onChange={(e) => updateA11yPrefs({ lineHeightScale: Number(e.target.value) })}
                        className="w-full"
                      />
                    </label>
                    <label className="p-3 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] space-y-1.5 block">
                      <span className="font-semibold text-[var(--ff-text-primary)] block">Color-Blind Mode</span>
                      <select
                        value={a11yPrefs.colorBlindMode}
                        onChange={(e) => updateA11yPrefs({ colorBlindMode: e.target.value as AccessibilityPreferences['colorBlindMode'] })}
                        className="w-full rounded-lg border border-[var(--ff-border-color)] bg-[var(--ff-surface)] px-2 py-1.5"
                      >
                        <option value="none">Default Palette</option>
                        <option value="protanopia">Protanopia Friendly</option>
                        <option value="deuteranopia">Deuteranopia Friendly</option>
                        <option value="tritanopia">Tritanopia Friendly</option>
                      </select>
                    </label>
                    <label className="p-3 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] space-y-1.5 block">
                      <span className="font-semibold text-[var(--ff-text-primary)] block">One-Handed Mode</span>
                      <select
                        value={a11yPrefs.oneHandedMode}
                        onChange={(e) => updateA11yPrefs({ oneHandedMode: e.target.value as AccessibilityPreferences['oneHandedMode'] })}
                        className="w-full rounded-lg border border-[var(--ff-border-color)] bg-[var(--ff-surface)] px-2 py-1.5"
                      >
                        <option value="off">Off (Full Width)</option>
                        <option value="left">Left-Handed Reach</option>
                        <option value="right">Right-Handed Reach</option>
                      </select>
                    </label>
                  </div>

                  <div className="p-3.5 rounded-xl border border-[var(--ff-accent-border)] bg-[var(--ff-surface-elevated)] space-y-1">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--ff-accent)]">
                      Live Accessibility Preview
                    </div>
                    <p style={{ fontSize: `${Math.round(a11yPrefs.fontScale * 14)}px`, lineHeight: 1.45 * a11yPrefs.lineHeightScale }}>
                      FocusFlow stays clear, readable, and effortless to navigate across keyboard, touch, and screen readers.
                    </p>
                  </div>
                </ThemeCard>
              </motion.div>
            )}

            {/* CATEGORY L: ABOUT & SUPPORT */}
            {activeCategory === 'about' && (
              <motion.div
                key="cat-about"
                initial={isDisabled ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={isDisabled ? { opacity: 0 } : { opacity: 0, y: -6 }}
                transition={{ duration: MOTION_DURATION.card * Math.max(0.5, factor || 0.01) }}
                className="space-y-6"
              >
                <AboutArchitecturePanel />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
};
