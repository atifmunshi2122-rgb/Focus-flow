import type { NavTab } from '../context/AppContext.tsx';

const prefetchedTabs = new Set<NavTab>();

const ROUTE_PREFETCHERS: Partial<Record<NavTab, () => Promise<unknown>>> = {
  tasks: () => import('../components/tasks/TaskManager.tsx'),
  focus: () => import('../components/focus/FocusAnalytics.tsx'),
  finance: () => import('../components/finance/FinanceOverview.tsx'),
  study: () => import('../components/study/StudyView.tsx'),
  career: () => import('../components/career/CareerOsView.tsx'),
  allowance: () => import('../components/finance/MonthlyAllowanceView.tsx'),
  transactions: () => import('../components/finance/TransactionsLedger.tsx'),
  bills: () => import('../components/finance/BillsTracker.tsx'),
  envelopes: () => import('../components/finance/EnvelopeBudgetManager.tsx'),
  vaults: () => import('../components/finance/JointVaultsView.tsx'),
  calendar: () => import('../components/calendar/ProductivityCalendar.tsx'),
  timeblocks: () => import('../components/focus/DailyTimeBlockPlanner.tsx'),
  habits: () => import('../components/focus/HabitTrackerView.tsx'),
  settings: () => import('../components/settings/SettingsView.tsx'),
};

export function prefetchRouteChunk(tab: NavTab): void {
  if (prefetchedTabs.has(tab)) return;
  const loader = ROUTE_PREFETCHERS[tab];
  if (!loader) return;
  prefetchedTabs.add(tab);
  void loader().catch(() => {
    prefetchedTabs.delete(tab);
  });
}

export function prefetchCoreRoutesOnIdle(extraTabs: NavTab[] = []): () => void {
  if (typeof window === 'undefined') return () => {};
  const targets: NavTab[] = Array.from(new Set<NavTab>(['tasks', 'focus', 'finance', 'study', ...extraTabs]));

  const runPrefetch = () => {
    for (const tab of targets) {
      prefetchRouteChunk(tab);
    }
  };

  const w = window as unknown as {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };

  if (typeof w.requestIdleCallback === 'function') {
    const idleId = w.requestIdleCallback(runPrefetch, { timeout: 2500 });
    return () => w.cancelIdleCallback?.(idleId);
  }

  const timer = window.setTimeout(runPrefetch, 1200);
  return () => window.clearTimeout(timer);
}
