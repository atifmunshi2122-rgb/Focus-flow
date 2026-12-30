import type { NavTab } from '../context/AppContext.tsx';
import { isTabVisibleInWorkspaceMode, type WorkspaceModeId } from './workspaceModes.ts';

const prefetchedTabs = new Set<NavTab>();
const readyTabs = new Set<NavTab>();
const inFlightPrefetches = new Map<NavTab, Promise<void>>();

interface RouteSwitchMetric {
  tab: NavTab;
  startedAt: number;
  durationMs: number | null;
  wasPrefetched: boolean;
}

let activeSwitch: { tab: NavTab; startedAt: number; wasPrefetched: boolean } | null = null;
const recentSwitchMetrics: RouteSwitchMetric[] = [];
const MAX_SWITCH_METRICS = 30;

export function shouldSkipIdlePrefetch(): boolean {
  if (typeof navigator === 'undefined') return false;
  const conn = (navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
  }).connection;
  if (!conn) return false;
  if (conn.saveData) return true;
  if (conn.effectiveType === '2g' || conn.effectiveType === 'slow-2g') return true;
  return false;
}

export function isRouteChunkReady(tab: NavTab): boolean {
  return readyTabs.has(tab);
}

export function markRouteSwitchStart(tab: NavTab): void {
  if (typeof performance === 'undefined') return;
  activeSwitch = {
    tab,
    startedAt: performance.now(),
    wasPrefetched: readyTabs.has(tab),
  };
}

export function markRouteSwitchComplete(tab: NavTab): void {
  if (typeof performance === 'undefined' || !activeSwitch || activeSwitch.tab !== tab) return;
  const durationMs = Math.max(0, Math.round((performance.now() - activeSwitch.startedAt) * 100) / 100);
  recentSwitchMetrics.push({
    tab,
    startedAt: activeSwitch.startedAt,
    durationMs,
    wasPrefetched: activeSwitch.wasPrefetched,
  });
  if (recentSwitchMetrics.length > MAX_SWITCH_METRICS) {
    recentSwitchMetrics.shift();
  }
  activeSwitch = null;
}

export function getRouteSwitchMetrics(): RouteSwitchMetric[] {
  return [...recentSwitchMetrics];
}

export const ROUTE_PREFETCHERS: Partial<Record<NavTab, () => Promise<unknown>>> = {
  daily_missions: () => import('../features/dailyMissionEngine/components/DailyMissionBoard.tsx'),
  planner: () => import('../components/planner/SmartPlannerHubView.tsx'),
  calendar: () => import('../components/calendar/ProductivityCalendar.tsx'),
  timeblocks: () => import('../components/focus/DailyTimeBlockPlanner.tsx'),
  tasks: () => import('../components/tasks/TaskManager.tsx'),
  focus: () => import('../components/focus/FocusAnalytics.tsx'),
  clock: () => import('../components/focus/RealClock.tsx'),
  wellbeing: () => import('../components/focus/DigitalWellbeingModuleView.tsx'),
  habits: () => import('../components/focus/HabitTrackerView.tsx'),
  fitness: () => import('../components/fitness/FitnessHubView.tsx'),
  environment_studio: () => import('../components/environment-studio/PersonalEnvironmentStudio.tsx'),
  study: () => import('../components/study/StudyView.tsx'),
  career: () => import('../components/career/CareerOsView.tsx'),
  opportunity_os: () => import('../components/opportunity/OpportunityOSView.tsx'),
  mistake_memory: () => import('../components/mistake-memory/MistakeMemoryView.tsx'),
  diary: () => import('../components/diary/PersonalDiaryView.tsx'),
  personal_memory: () => import('../features/personal-memory/components/PersonalMemoryOSView.tsx'),
  gamification: () => import('../components/gamification/GamificationHubView.tsx'),
  hunter_system: () => import('../components/gamification/HunterSystemView.tsx'),
  leaderboard: () => import('../components/study/StudyLeaderboardView.tsx'),
  achievement_passport: () => import('../components/gamification/AchievementPassportModuleView.tsx'),
  social: () => import('../components/social/SocialHubView.tsx'),
  my_home: () => import('../components/home/MyHomeView.tsx'),
  avatar_studio: () => import('../components/avatar/AvatarStudioView.tsx'),
  finance: () => import('../components/finance/FinanceOverview.tsx'),
  allowance: () => import('../components/finance/MonthlyAllowanceView.tsx'),
  transactions: () => import('../components/finance/TransactionsLedger.tsx'),
  bills: () => import('../components/finance/BillsTracker.tsx'),
  envelopes: () => import('../components/finance/EnvelopeBudgetManager.tsx'),
  subscriptions: () => import('../components/finance/SubscriptionManager.tsx'),
  vaults: () => import('../components/finance/JointVaultsView.tsx'),
  analytics: () => import('../components/analytics/AnalyticsReportsView.tsx'),
  sheet_hub: () => import('../components/sheets-hub/SheetHubView.tsx'),
  exports: () => import('../components/export/ExportCenterView.tsx'),
  recovery: () => import('../components/settings/DataRecoveryCenter.tsx'),
  settings: () => import('../components/settings/SettingsView.tsx'),
};

export function hasRoutePrefetcher(tab: NavTab): boolean {
  return Boolean(ROUTE_PREFETCHERS[tab]);
}

export function prefetchRouteChunk(tab: NavTab): Promise<void> {
  if (readyTabs.has(tab)) return Promise.resolve();
  const existing = inFlightPrefetches.get(tab);
  if (existing) return existing;
  if (prefetchedTabs.has(tab)) return Promise.resolve();
  const loader = ROUTE_PREFETCHERS[tab];
  if (!loader) return Promise.resolve();

  prefetchedTabs.add(tab);
  const promise = loader()
    .then(() => {
      readyTabs.add(tab);
    })
    .catch(() => {
      prefetchedTabs.delete(tab);
    })
    .finally(() => {
      inFlightPrefetches.delete(tab);
    });
  inFlightPrefetches.set(tab, promise);
  return promise;
}

export function prefetchCoreRoutesOnIdle(
  extraTabs: NavTab[] = [],
  workspaceMode: WorkspaceModeId = 'all'
): () => void {
  if (typeof window === 'undefined' || shouldSkipIdlePrefetch()) return () => {};
  const candidateTargets: NavTab[] = Array.from(
    new Set<NavTab>(['tasks', 'focus', 'finance', 'study', 'planner', ...extraTabs])
  )
    .filter((tab) => isTabVisibleInWorkspaceMode(tab, workspaceMode))
    .slice(0, 5); // Include planner alongside top 4 core routes without eager-loading the full app

  let cancelled = false;
  const runPrefetch = async () => {
    for (const tab of candidateTargets) {
      if (cancelled) break;
      await prefetchRouteChunk(tab);
    }
  };

  const w = window as unknown as {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };

  if (typeof w.requestIdleCallback === 'function') {
    const idleId = w.requestIdleCallback(() => {
      void runPrefetch();
    }, { timeout: 2500 });
    return () => {
      cancelled = true;
      w.cancelIdleCallback?.(idleId);
    };
  }

  const timer = window.setTimeout(() => {
    void runPrefetch();
  }, 1200);
  return () => {
    cancelled = true;
    window.clearTimeout(timer);
  };
}
