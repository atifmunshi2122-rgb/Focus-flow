import type { NavTab } from '../context/AppContext.tsx';
import { isTabVisibleInWorkspaceMode, type WorkspaceModeId } from './workspaceModes.ts';

const prefetchedTabs = new Set<NavTab>();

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
  if (prefetchedTabs.has(tab)) return Promise.resolve();
  const loader = ROUTE_PREFETCHERS[tab];
  if (!loader) return Promise.resolve();
  prefetchedTabs.add(tab);
  return loader()
    .then(() => undefined)
    .catch(() => {
      prefetchedTabs.delete(tab);
    });
}

export function prefetchCoreRoutesOnIdle(
  extraTabs: NavTab[] = [],
  workspaceMode: WorkspaceModeId = 'all'
): () => void {
  if (typeof window === 'undefined') return () => {};
  const candidateTargets: NavTab[] = Array.from(
    new Set<NavTab>(['tasks', 'focus', 'finance', 'study', 'planner', ...extraTabs])
  )
    .filter((tab) => isTabVisibleInWorkspaceMode(tab, workspaceMode))
    .slice(0, 4); // Cap idle prefetch batch to avoid saturating bandwidth on startup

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
