import React, { useState, useEffect, useMemo, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useApp } from '../../context/AppContext.tsx';
import { api } from '../../lib/api.ts';
import { clientDataCache } from '../../lib/dataCache.ts';
import { FinanceSummaryData } from '../../types/index.ts';
import { formatCurrency } from '../../lib/currency.ts';
import { getOrdinarySpendingPaise } from '../../lib/loanClassificationEngine.ts';
import {
  computeAllTimeLiquidBalancePaise,
  loadUnifiedFinanceSnapshot,
} from '../../lib/unifiedFinanceLedger.ts';
import { AnalyticsCharts } from './AnalyticsCharts.tsx';
import { IncomeManager } from './IncomeManager.tsx';
import { ExpenseManager } from './ExpenseManager.tsx';
import { BudgetSavingsManager } from './BudgetSavingsManager.tsx';
import { DailyExpenseTracker } from './DailyExpenseTracker.tsx';
import { FinancialCalendarView } from './FinancialCalendarView.tsx';
import { SmartSpendingInsightsCard } from './SmartSpendingInsightsCard.tsx';
import { FinancialReportsView } from './FinancialReportsView.tsx';
import { JointVaultsView } from './JointVaultsView.tsx';
import { WhatIfFinancialSandbox } from './WhatIfFinancialSandbox.tsx';
import { InflationGoalCalculator } from './InflationGoalCalculator.tsx';
import { EmergencyAssetSummary } from './EmergencyAssetSummary.tsx';
import { CsvExpenseImporterModal } from './CsvExpenseImporterModal.tsx';
import { CashflowForecastCard } from './CashflowForecastCard.tsx';
import { NoSpendAndRunwayCard } from './NoSpendAndRunwayCard.tsx';
import { FinancePowerPackCard } from './FinancePowerPackCard.tsx';
import { getTodayDateString } from '../../lib/dateTime.ts';
import { DebtPayoffAndSplitLedger } from './DebtPayoffAndSplitLedger.tsx';
import { ImpulseCoolingWishlistCard } from './ImpulseCoolingWishlistCard.tsx';
import { GadgetWarrantyCard } from './GadgetWarrantyCard.tsx';
import { RefundIouTrackerCard } from './RefundIouTrackerCard.tsx';
import { MultiAccountWalletCard } from './MultiAccountWalletCard.tsx';
import { SipStepUpCalculatorCard } from './SipStepUpCalculatorCard.tsx';
import { LocalRuleAutomationsCard } from '../settings/LocalRuleAutomationsCard.tsx';
import { StudentBudgetManagerView } from './StudentBudgetManagerView.tsx';
import type { Bill, ExpenseCategory, ExpenseTransaction, IncomeTransaction, SubscriptionPlan } from '../../types/index.ts';
import {
  ThemeButton,
  ThemeCard,
  ThemeInput,
  ThemeModal,
  ThemeSegmentedControl,
} from '../ui/ThemePrimitives.tsx';
import {
  AnimatedNumber,
  MotionStaggerGrid,
  MotionStaggerItem,
  SkeletonDashboard,
  ValidationMessage,
  useMotionPreferences,
} from '../ui/MotionPrimitives.tsx';
import { MOTION_DURATION, MOTION_EASING, getIntensityFactor } from '../../theme/motionTokens.ts';
import {
  TrendingUp,
  TrendingDown,
  Scale,
  Clock,
  Plus,
  Trash2,
  Edit2,
  Calendar,
  Receipt,
  CreditCard,
  PieChart,
  ArrowRight,
  ChevronRight,
  AlertTriangle,
  RotateCcw,
  Upload,
} from 'lucide-react';

interface FinanceOverviewProps {
  onOpenQuickAction: (initialType?: 'expense' | 'income', initialDate?: string) => void;
}

type FinanceSubTab =
  | 'overview'
  | 'daily'
  | 'calendar'
  | 'income'
  | 'expenses'
  | 'savings'
  | 'debt_splits'
  | 'vaults'
  | 'reports'
  | 'sandbox'
  | 'inflation'
  | 'emergency'
  | 'student_budgets';

export const FinanceOverview: React.FC<FinanceOverviewProps> = ({ onOpenQuickAction }) => {
  const { currency, settings, refreshKey, triggerRefresh, setTrashModalOpen, setCurrentTab, confirmAction, showToast } = useApp();
  const [subTab, setSubTab] = useState<FinanceSubTab>(() => {
    try {
      const requested = sessionStorage.getItem('focusflow_finance_initial_subtab');
      if (
        requested === 'debt_splits' ||
        requested === 'daily' ||
        requested === 'calendar' ||
        requested === 'income' ||
        requested === 'expenses' ||
        requested === 'savings' ||
        requested === 'vaults' ||
        requested === 'reports' ||
        requested === 'student_budgets'
      ) {
        sessionStorage.removeItem('focusflow_finance_initial_subtab');
        return requested;
      }
    } catch {
      // ignore storage errors
    }
    return 'overview';
  });
  const { isDisabled, intensity } = useMotionPreferences();
  const factor = getIntensityFactor(intensity);
  const cachedExpenses = clientDataCache.getExpenses();
  const cachedIncomes = clientDataCache.getIncomes();
  const hasCachedFinance = Boolean(cachedExpenses || cachedIncomes);

  const [summary, setSummary] = useState<FinanceSummaryData | null>(null);
  const [allExpenses, setAllExpenses] = useState<ExpenseTransaction[]>(() => cachedExpenses || []);
  const [allIncomes, setAllIncomes] = useState<IncomeTransaction[]>(() => cachedIncomes || []);
  const [allBills, setAllBills] = useState<Bill[]>(() => clientDataCache.getBills() || []);
  const [allSubscriptions, setAllSubscriptions] = useState<SubscriptionPlan[]>(() => clientDataCache.getSubscriptions() || []);
  const [categories, setCategories] = useState<ExpenseCategory[]>(() => clientDataCache.getCategories() || []);
  const [csvModalOpen, setCsvModalOpen] = useState(false);
  const [loading, setLoading] = useState(!hasCachedFinance);
  const [customLoading, setCustomLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isStale, setIsStale] = useState<boolean>(false);
  const [filter, setFilter] = useState<string>('this_month');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [showCustomRange, setShowCustomRange] = useState(false);
  const [rangeError, setRangeError] = useState<string | null>(null);
  const [breakdownModal, setBreakdownModal] = useState<'expense' | 'income' | null>(null);

  const fetchSeqRef = useRef(0);
  const inFlightKeyRef = useRef<string | null>(null);
  const summaryRef = useRef<FinanceSummaryData | null>(null);
  summaryRef.current = summary;

  // Filtered transactions for the active period
  const filteredExpenses = useMemo(() => {
    if (!summary?.startDate || !summary?.endDate) return allExpenses.filter((e) => !e.deletedAt);
    return allExpenses
      .filter((e) => !e.deletedAt && e.date >= summary.startDate && e.date <= summary.endDate)
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  }, [allExpenses, summary]);

  const filteredIncomes = useMemo(() => {
    if (!summary?.startDate || !summary?.endDate) return allIncomes.filter((i) => !i.deletedAt);
    return allIncomes
      .filter((i) => !i.deletedAt && i.date >= summary.startDate && i.date <= summary.endDate)
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  }, [allIncomes, summary]);

  // Breakdown by category / source
  const expenseCategoryBreakdown = useMemo(() => {
    const map = new Map<string, number>();
    for (const exp of filteredExpenses) {
      const spendPaise = getOrdinarySpendingPaise(exp);
      if (spendPaise <= 0) continue;
      const cat = exp.categoryName || exp.categoryId || 'General';
      map.set(cat, (map.get(cat) || 0) + spendPaise);
    }
    const ordinaryTotal = Array.from(map.values()).reduce((sum, v) => sum + v, 0) || 1;
    return Array.from(map.entries())
      .map(([name, amountPaise]) => ({
        name,
        amountPaise,
        percentage: Math.round((amountPaise / ordinaryTotal) * 100),
      }))
      .sort((a, b) => b.amountPaise - a.amountPaise);
  }, [filteredExpenses]);

  const incomeCategoryBreakdown = useMemo(() => {
    const map = new Map<string, number>();
    for (const inc of filteredIncomes) {
      const cat = inc.category || 'Salary';
      map.set(cat, (map.get(cat) || 0) + inc.amountPaise);
    }
    const total = summary?.totalIncomePaise || 1;
    return Array.from(map.entries())
      .map(([name, amountPaise]) => ({
        name,
        amountPaise,
        percentage: Math.round((amountPaise / total) * 100),
      }))
      .sort((a, b) => b.amountPaise - a.amountPaise);
  }, [filteredIncomes, summary]);

  const fetchSummary = (f = filter, start?: string, end?: string, forceRefresh = false) => {
    if (f === 'custom') {
      if (!start || !end) {
        setRangeError('Please choose both start and end dates.');
        return;
      }
      if (start > end) {
        setRangeError('Start date must be before or equal to end date.');
        return;
      }
    }

    const requestKey = `${f}|${start || ''}|${end || ''}|${refreshKey}`;
    if (!forceRefresh && inFlightKeyRef.current === requestKey) {
      return;
    }

    const seq = ++fetchSeqRef.current;
    inFlightKeyRef.current = requestKey;

    if (!hasCachedFinance && !summaryRef.current) {
      setLoading(true);
    } else if (summaryRef.current) {
      setIsStale(true);
    }
    if (f === 'custom') {
      setCustomLoading(true);
    }
    setLoadError(null);

    loadUnifiedFinanceSnapshot({
      filter: f,
      startDate: start,
      endDate: end,
      timezone: settings?.timezone,
      currency,
    })
      .then((snap) => {
        // Discard out-of-order responses when user switched filters rapidly
        if (seq !== fetchSeqRef.current) return;

        setAllBills(snap.ledger.bills);
        setAllSubscriptions(snap.subscriptions);
        setCategories(snap.categories);
        setSummary(snap.summary);
        setIsStale(false);
        setAllExpenses(snap.ledger.expenses);
        setAllIncomes(snap.ledger.incomes);
      })
      .catch((err) => {
        if (seq !== fetchSeqRef.current) return;
        console.error('Failed to load finance overview:', err);
        if (!summaryRef.current) {
          setLoadError('Failed to load financial data. Please check your network connection.');
        } else {
          setIsStale(true);
        }
      })
      .finally(() => {
        if (seq !== fetchSeqRef.current) return;
        inFlightKeyRef.current = null;
        setLoading(false);
        setCustomLoading(false);
      });
  };

  useEffect(() => {
    if (filter === 'custom' && (!customStart || !customEnd || customStart > customEnd)) {
      return;
    }
    fetchSummary(filter, customStart, customEnd);
  }, [filter, refreshKey]);

  const handleFilterChange = (newFilter: string) => {
    setFilter(newFilter);
    setRangeError(null);
    if (newFilter === 'custom') {
      setShowCustomRange(true);
    } else {
      setShowCustomRange(false);
    }
  };

  const handleApplyCustom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customStart || !customEnd) {
      setRangeError('Please choose both start and end dates.');
      return;
    }
    if (customStart > customEnd) {
      setRangeError('Start date must be before or equal to end date.');
      return;
    }
    setRangeError(null);
    fetchSummary('custom', customStart, customEnd, true);
  };

  const [moreFinanceOpen, setMoreFinanceOpen] = useState(false);
  const [moreMenuAlign, setMoreMenuAlign] = useState<'left' | 'right'>('left');
  const moreFinanceRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!moreFinanceOpen) return;
    const triggerRect = moreFinanceRef.current?.getBoundingClientRect();
    if (triggerRect) {
      const menuWidth = 192; // w-48
      const viewportWidth = window.innerWidth;
      const overflowsRight = triggerRect.left + menuWidth > viewportWidth - 12;
      const fitsOnLeft = triggerRect.right - menuWidth >= 12;
      setMoreMenuAlign(overflowsRight && fitsOnLeft ? 'right' : 'left');
    } else {
      setMoreMenuAlign('left');
    }
    const onPointerDown = (e: PointerEvent) => {
      if (moreFinanceRef.current && !moreFinanceRef.current.contains(e.target as Node)) {
        setMoreFinanceOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMoreFinanceOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [moreFinanceOpen]);

  const allTimeAvailableBalancePaise = useMemo(
    () => computeAllTimeLiquidBalancePaise(allExpenses, allIncomes),
    [allExpenses, allIncomes]
  );

  return (
    <div className="flex flex-col" style={{ gap: 'var(--ff-section-gap)' }}>
      {/* Finance Workspace Sub-Navigation */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <ThemeSegmentedControl<FinanceSubTab>
            ariaLabel="Finance sections"
            value={subTab}
            onChange={(next) => {
              setSubTab(next);
              setMoreFinanceOpen(false);
            }}
            wrap
            options={[
              { id: 'overview', label: 'Overview & Budgets' },
              { id: 'daily', label: 'Daily Tracker' },
              { id: 'income', label: 'Income' },
              { id: 'expenses', label: 'Expenses' },
              { id: 'savings', label: 'Savings Goals' },
              { id: 'debt_splits', label: 'Debt & Splits' },
            ]}
          />
          <div className="relative" ref={moreFinanceRef}>
            <ThemeButton
              variant={(['calendar', 'vaults', 'sandbox', 'inflation', 'emergency', 'reports', 'student_budgets'] as FinanceSubTab[]).includes(subTab) ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setMoreFinanceOpen((v) => !v)}
              aria-expanded={moreFinanceOpen}
            >
              <span>More</span>
            </ThemeButton>
            {moreFinanceOpen && (
              <div
                className={`absolute ${
                  moreMenuAlign === 'right' ? 'right-0 left-auto' : 'left-0 right-auto'
                } top-full mt-1.5 w-48 max-w-[calc(100vw-24px)] rounded-xl bg-[var(--ff-surface-elevated)] border border-[var(--ff-border-color)] shadow-xl p-1.5 z-40 space-y-1`}
              >
                {(
                  [
                    { id: 'calendar', label: 'Calendar' },
                    { id: 'vaults', label: 'Joint Vaults' },
                    { id: 'sandbox', label: 'What-If Sandbox' },
                    { id: 'inflation', label: 'Inflation Goals' },
                    { id: 'emergency', label: 'Emergency Sheet' },
                    { id: 'reports', label: 'Reports' },
                    { id: 'student_budgets', label: 'Student Budget Manager' },
                  ] as Array<{ id: FinanceSubTab; label: string }>
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => { setSubTab(item.id); setMoreFinanceOpen(false); }}
                    className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs font-semibold ${
                      subTab === item.id ? 'bg-[var(--ff-accent-soft)] text-[var(--ff-accent-text)]' : 'text-[var(--ff-text-primary)] hover:bg-[var(--ff-surface-hover)]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <ThemeButton
            variant={subTab === 'calendar' ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => {
              setSubTab('calendar');
              setMoreFinanceOpen(false);
            }}
            className="whitespace-nowrap"
          >
            <Calendar className="w-3.5 h-3.5 shrink-0" /> Financial Calendar
          </ThemeButton>
          <ThemeButton variant="secondary" size="sm" onClick={() => setTrashModalOpen(true)} className="whitespace-nowrap">
            <Trash2 className="w-3.5 h-3.5 shrink-0" /> Trash Bin
          </ThemeButton>
        </div>
      </div>

      {subTab === 'daily' ? (
        <DailyExpenseTracker onOpenQuickAction={(type, date) => onOpenQuickAction(type || 'expense', date)} />
      ) : subTab === 'calendar' ? (
        <FinancialCalendarView onOpenQuickAction={() => onOpenQuickAction('expense')} />
      ) : subTab === 'income' ? (
        <IncomeManager />
      ) : subTab === 'expenses' ? (
        <ExpenseManager />
      ) : subTab === 'savings' ? (
        <BudgetSavingsManager showBudgets={false} showSavings={true} />
      ) : subTab === 'debt_splits' ? (
        <div className="space-y-6">
          <MultiAccountWalletCard />
          <DebtPayoffAndSplitLedger />
          <RefundIouTrackerCard />
          <SipStepUpCalculatorCard />
          <LocalRuleAutomationsCard />
          <ImpulseCoolingWishlistCard />
          <GadgetWarrantyCard />
        </div>
      ) : subTab === 'vaults' ? (
        <JointVaultsView />
      ) : subTab === 'sandbox' ? (
        <WhatIfFinancialSandbox />
      ) : subTab === 'inflation' ? (
        <InflationGoalCalculator />
      ) : subTab === 'emergency' ? (
        <EmergencyAssetSummary />
      ) : subTab === 'reports' ? (
        <FinancialReportsView />
      ) : subTab === 'student_budgets' ? (
        <StudentBudgetManagerView />
      ) : (
        <>
          {/* Top Filter Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0">
            <ThemeSegmentedControl<string>
          ariaLabel="Financial date range filter"
          value={filter}
          onChange={handleFilterChange}
          wrap
          options={[
            { id: 'today', label: 'Today' },
            { id: 'this_week', label: 'This Week' },
            { id: 'this_month', label: 'This Month' },
            { id: 'last_month', label: 'Last Month' },
            { id: 'custom', label: 'Custom' },
          ]}
        />

        <div className="flex items-center gap-2 shrink-0">
          <ThemeButton variant="secondary" size="sm" onClick={() => setCsvModalOpen(true)}>
            <Upload className="w-3.5 h-3.5" />
            <span>Import CSV</span>
          </ThemeButton>
          <ThemeButton variant="secondary" size="sm" onClick={() => onOpenQuickAction('expense')}>
            <Plus className="w-3.5 h-3.5" />
            <span>Add Transaction</span>
          </ThemeButton>
        </div>
      </div>

      {/* Stale Cache Notice */}
      {isStale && (
        <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-500 text-xs font-medium">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Cached financial metrics: Displaying previously saved records while reconnecting.</span>
          </div>
          <button
            onClick={() => fetchSummary()}
            className="flex items-center gap-1 px-2.5 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 transition-colors text-xs font-semibold shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Refresh</span>
          </button>
        </div>
      )}

      {/* Custom Date Range Picker */}
      <AnimatePresence initial={false}>
        {showCustomRange && (
          <motion.div
            key="custom-range-panel"
            initial={isDisabled ? false : { opacity: 0, height: 0, y: -6 }}
            animate={{ opacity: 1, height: 'auto', y: 0 }}
            exit={isDisabled ? { opacity: 0 } : { opacity: 0, height: 0, y: -6 }}
            transition={{
              duration: MOTION_DURATION.card * Math.max(0.55, factor || 0.01),
              ease: MOTION_EASING.decelerate,
            }}
            className="overflow-hidden"
          >
            <ThemeCard className="p-4">
              <form onSubmit={handleApplyCustom} noValidate className="space-y-2">
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <div className="flex items-center gap-2">
                    <label htmlFor="custom-range-from" className="text-[var(--ff-text-muted)]">
                      From:
                    </label>
                    <ThemeInput
                      id="custom-range-from"
                      type="date"
                      required
                      value={customStart}
                      onChange={(e) => {
                        setCustomStart(e.target.value);
                        if (rangeError) setRangeError(null);
                      }}
                      className="w-auto px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <label htmlFor="custom-range-to" className="text-[var(--ff-text-muted)]">
                      To:
                    </label>
                    <ThemeInput
                      id="custom-range-to"
                      type="date"
                      required
                      value={customEnd}
                      onChange={(e) => {
                        setCustomEnd(e.target.value);
                        if (rangeError) setRangeError(null);
                      }}
                      className="w-auto px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <ThemeButton type="submit" variant="primary" size="sm" loading={customLoading}>
                    Apply Range
                  </ThemeButton>
                </div>
                <ValidationMessage message={rangeError} tone="error" />
              </form>
            </ThemeCard>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 4 Core Financial KPI Cards */}
      {summary && (
        <MotionStaggerGrid
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4"
          style={{ gap: 'var(--ff-grid-gap)' }}
        >
          {/* Total Income */}
          <MotionStaggerItem>
            <ThemeCard
              variant="3d"
              className="h-full cursor-pointer hover:border-[var(--ff-success)]/60 hover:shadow-md transition-all group"
              onClick={() => setBreakdownModal('income')}
              role="button"
              tabIndex={0}
              aria-label="View Total Income breakdown"
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setBreakdownModal('income');
                }
              }}
            >
              <div className="flex items-center justify-between text-[var(--ff-text-muted)] mb-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-medium group-hover:text-[var(--ff-text-primary)] transition-colors">
                    Total Income
                  </span>
                  <span className="text-[10px] text-[var(--ff-success)] font-bold opacity-0 group-hover:opacity-100 transition-opacity flex items-center">
                    Breakdown <ChevronRight className="w-3 h-3" />
                  </span>
                </div>
                <div
                  className="w-7 h-7 flex items-center justify-center shrink-0"
                  style={{
                    borderRadius: 'var(--ff-radius-badge)',
                    background: 'var(--ff-success-soft)',
                    color: 'var(--ff-success)',
                  }}
                >
                  <TrendingUp className="w-4 h-4" />
                </div>
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-[var(--ff-text-primary)]">
                <AnimatedNumber
                  value={summary.totalIncomePaise}
                  format={(paise) => formatCurrency(Math.round(paise), currency)}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] text-[var(--ff-text-muted)] mt-1">
                <span>Salary, freelance &amp; investments</span>
                <span className="text-[10px] font-semibold text-[var(--ff-accent-text)] whitespace-nowrap shrink-0">Click to inspect</span>
              </div>
            </ThemeCard>
          </MotionStaggerItem>

          {/* Total Expenses */}
          <MotionStaggerItem>
            <ThemeCard
              variant="3d"
              className="h-full cursor-pointer hover:border-[var(--ff-danger)]/60 hover:shadow-md transition-all group"
              onClick={() => setBreakdownModal('expense')}
              role="button"
              tabIndex={0}
              aria-label="View Total Expenses breakdown"
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setBreakdownModal('expense');
                }
              }}
            >
              <div className="flex items-center justify-between text-[var(--ff-text-muted)] mb-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-medium group-hover:text-[var(--ff-text-primary)] transition-colors">
                    Total Expenses
                  </span>
                  <span className="text-[10px] text-[var(--ff-danger)] font-bold opacity-0 group-hover:opacity-100 transition-opacity flex items-center">
                    Breakdown <ChevronRight className="w-3 h-3" />
                  </span>
                </div>
                <div
                  className="w-7 h-7 flex items-center justify-center shrink-0"
                  style={{
                    borderRadius: 'var(--ff-radius-badge)',
                    background: 'var(--ff-danger-soft)',
                    color: 'var(--ff-danger)',
                  }}
                >
                  <TrendingDown className="w-4 h-4" />
                </div>
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-[var(--ff-text-primary)]">
                <AnimatedNumber
                  value={summary.totalExpensePaise}
                  format={(paise) => formatCurrency(Math.round(paise), currency)}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 mt-1 text-[11px] text-[var(--ff-text-muted)]">
                <div className="flex flex-wrap items-center gap-x-1.5 whitespace-nowrap">
                  <span>
                    Fixed: {formatCurrency(summary.fixedExpensesPaise, currency, { compact: true })}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Var: {formatCurrency(summary.variableExpensesPaise, currency, { compact: true })}
                  </span>
                </div>
                <span className="text-[10px] font-semibold text-[var(--ff-accent-text)] whitespace-nowrap shrink-0">Click to inspect</span>
              </div>
            </ThemeCard>
          </MotionStaggerItem>

          {/* Net Balance / Cashflow */}
          <MotionStaggerItem>
            <ThemeCard variant="3d" className="h-full">
              <div className="flex items-center justify-between text-[var(--ff-text-muted)] mb-2">
                <span className="text-xs font-medium">Net Cashflow (Period)</span>
                <div
                  className="w-7 h-7 flex items-center justify-center"
                  style={{
                    borderRadius: 'var(--ff-radius-badge)',
                    background:
                      summary.remainingBalancePaise >= 0
                        ? 'var(--ff-accent-soft)'
                        : 'var(--ff-danger-soft)',
                    color:
                      summary.remainingBalancePaise >= 0
                        ? 'var(--ff-accent-text)'
                        : 'var(--ff-danger)',
                  }}
                >
                  <Scale className="w-4 h-4" />
                </div>
              </div>
              <div
                className="text-2xl font-bold font-mono tabular-nums"
                style={{
                  color:
                    summary.remainingBalancePaise >= 0
                      ? 'var(--ff-text-primary)'
                      : 'var(--ff-danger)',
                }}
              >
                <AnimatedNumber
                  value={summary.remainingBalancePaise}
                  format={(paise) => formatCurrency(Math.round(paise), currency)}
                />
              </div>
              <span className="text-[11px] text-[var(--ff-text-muted)] mt-1 block">
                Net cash movement (incl. loans)
              </span>
            </ThemeCard>
          </MotionStaggerItem>

          {/* Bills Status Summary */}
          <MotionStaggerItem>
            <ThemeCard variant="3d" className="h-full">
              <div className="flex items-center justify-between text-[var(--ff-text-muted)] mb-2">
                <span className="text-xs font-medium">Bill Commitments</span>
                <div
                  className="w-7 h-7 flex items-center justify-center"
                  style={{
                    borderRadius: 'var(--ff-radius-badge)',
                    background: 'var(--ff-warning-soft)',
                    color: 'var(--ff-warning)',
                  }}
                >
                  <Clock className="w-4 h-4" />
                </div>
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-[var(--ff-text-primary)]">
                <AnimatedNumber
                  value={summary.totalUnpaidAmountPaise}
                  format={(paise) => formatCurrency(Math.round(paise), currency)}
                />
              </div>
              <div className="flex items-center gap-2 mt-1 text-[11px]">
                <span className="font-semibold" style={{ color: 'var(--ff-warning)' }}>
                  {summary.unpaidBillsCount} Pending
                </span>
                <span aria-hidden="true" className="text-[var(--ff-text-muted)]">
                  ·
                </span>
                <span className="font-semibold" style={{ color: 'var(--ff-success)' }}>
                  {summary.paidBillsCount} Paid (
                  {formatCurrency(summary.totalPaidAmountPaise, currency, { compact: true })})
                </span>
              </div>
            </ThemeCard>
          </MotionStaggerItem>
        </MotionStaggerGrid>
      )}

      {/* Analytics Charts Submodule + Monthly Budgets */}
      {loading && !summary ? (
        <SkeletonDashboard />
      ) : loadError && !summary ? (
        <ThemeCard className="p-8 text-center my-6">
          <div className="max-w-md mx-auto flex flex-col items-center">
            <div className="w-12 h-12 rounded-full bg-red-500/10 text-red-500 flex items-center justify-center mb-4">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h3 className="text-base font-semibold text-[var(--ff-text-primary)] mb-1">
              Unable to Load Financial Overview
            </h3>
            <p className="text-sm text-[var(--ff-text-muted)] mb-5">
              {loadError}
            </p>
            <ThemeButton variant="primary" size="sm" onClick={() => fetchSummary()}>
              <RotateCcw className="w-4 h-4 mr-2" />
              <span>Retry Connection</span>
            </ThemeButton>
          </div>
        </ThemeCard>
      ) : summary ? (
        <>
          {summary.integrationMeta &&
            (summary.integrationMeta.sourceHealth === 'partial' ||
              summary.integrationMeta.sourceHealth === 'failed' ||
              summary.integrationMeta.sourceHealth === 'stale' ||
              summary.integrationMeta.excludedMultiCurrencyProfiles.length > 0 ||
              (summary.integrationMeta.potentialDuplicateReceiptsCount ?? 0) > 0) && (
              <div className="p-3 rounded-xl border border-amber-500/30 bg-amber-500/10 text-xs text-amber-200 space-y-1">
                {summary.integrationMeta.sourceHealth === 'stale' && (
                  <div>
                    <strong>Cached Finance Data:</strong> Showing cached local records because live refresh failed ({[
                      summary.integrationMeta.financeExpensesHealth === 'stale' ? 'Expenses' : null,
                      summary.integrationMeta.financeIncomesHealth === 'stale' ? 'Income' : null,
                      summary.integrationMeta.financeBillsHealth === 'stale' ? 'Bills' : null,
                    ].filter(Boolean).join(', ')}).
                  </div>
                )}
                {summary.integrationMeta.sourceHealth === 'failed' && (
                  <div>
                    <strong>Incomplete Finance Data:</strong>{' '}
                    {summary.integrationMeta.studentBudgetHealth === 'failed'
                      ? `Student Budget data could not be loaded (${summary.integrationMeta.studentBudgetLoadError || 'unavailable'}). `
                      : ''}
                    {[
                      summary.integrationMeta.financeExpensesHealth === 'failed' ? 'Expenses' : null,
                      summary.integrationMeta.financeIncomesHealth === 'failed' ? 'Income' : null,
                      summary.integrationMeta.financeBillsHealth === 'failed' ? 'Bills' : null,
                    ].filter(Boolean).length > 0
                      ? `Failed Finance OS source(s): ${[
                          summary.integrationMeta.financeExpensesHealth === 'failed' ? 'Expenses' : null,
                          summary.integrationMeta.financeIncomesHealth === 'failed' ? 'Income' : null,
                          summary.integrationMeta.financeBillsHealth === 'failed' ? 'Bills' : null,
                        ].filter(Boolean).join(', ')}.`
                      : ''}
                  </div>
                )}
                {summary.integrationMeta.sourceHealth === 'partial' && (
                  <div>
                    <strong>Partial Student Budget Data:</strong> Failed to load profile(s):{' '}
                    {summary.integrationMeta.failedStudentProfiles?.join(', ') || 'Unknown'}. Totals may be incomplete.
                  </div>
                )}
                {summary.integrationMeta.excludedMultiCurrencyProfiles.length > 0 && (
                  <div>
                    <strong>Multi-Currency Profiles Excluded:</strong>{' '}
                    {summary.integrationMeta.excludedMultiCurrencyProfiles.join(', ')} use a different currency than {currency} and are managed separately in Student Budget Manager.
                  </div>
                )}
                {(summary.integrationMeta.potentialDuplicateReceiptsCount ?? 0) > 0 && (
                  <div>
                    <strong>Potential Duplicate Funding Inflow:</strong>{' '}
                    {summary.integrationMeta.potentialDuplicateReceiptsCount} Student Budget funding receipt(s) match a Finance OS income with the same date, amount, and source. Please review to avoid double-counting.
                  </div>
                )}
              </div>
            )}
          <SmartSpendingInsightsCard expenses={allExpenses} incomes={allIncomes} />
          <CashflowForecastCard expenses={allExpenses} bills={allBills} subscriptions={allSubscriptions} />
          <NoSpendAndRunwayCard
            availableBalancePaise={allTimeAvailableBalancePaise}
            expenses={allExpenses}
            bills={allBills}
            subscriptions={allSubscriptions}
          />
          <FinancePowerPackCard
            expenses={allExpenses}
            subscriptions={allSubscriptions}
            todayStr={getTodayDateString()}
            currency={currency}
          />
          <BudgetSavingsManager
            showBudgets={true}
            showSavings={false}
            summaryOverride={filter === 'this_month' ? summary : undefined}
          />
          <AnalyticsCharts data={summary} />
        </>
      ) : null}
        </>
      )}

      {/* Modal: Interactive Breakdown for Total Expenses & Total Income */}
      <ThemeModal
        isOpen={breakdownModal !== null}
        onClose={() => setBreakdownModal(null)}
        title={
          breakdownModal === 'expense'
            ? 'Total Expenses Breakdown & Where Spent'
            : 'Total Income Breakdown & Sources'
        }
        maxWidthClass="max-w-2xl"
      >
        <div className="space-y-4">
          {breakdownModal === 'expense' && (
            <>
              {/* Header card with summary & Add Expense button */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-[var(--ff-danger-soft)] border border-[var(--ff-danger)]/20">
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--ff-danger)] uppercase tracking-wide">
                    <Receipt className="w-4 h-4" />
                    <span>Total Expenses ({filter.replace('_', ' ')})</span>
                  </div>
                  <div className="text-2xl font-mono font-bold text-[var(--ff-danger)] mt-0.5">
                    {formatCurrency(summary?.totalExpensePaise || 0, currency)}
                  </div>
                  <div className="text-[11px] text-[var(--ff-text-muted)] mt-0.5">
                    {filteredExpenses.length} expense item{filteredExpenses.length === 1 ? '' : 's'} recorded between {summary?.startDate || 'start'} and {summary?.endDate || 'end'}
                  </div>
                </div>

                <ThemeButton
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    setBreakdownModal(null);
                    onOpenQuickAction('expense');
                  }}
                  className="shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>+ Add Expense</span>
                </ThemeButton>
              </div>

              {/* Where money was spent: Category Breakdown */}
              {expenseCategoryBreakdown.length > 0 && (
                <div className="space-y-2 p-3 rounded-xl bg-[var(--ff-surface-muted)]/50 border border-[var(--ff-border-color)]">
                  <span className="text-xs font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
                    <PieChart className="w-3.5 h-3.5 text-[var(--ff-accent-text)]" />
                    <span>Where Money Was Spent (By Category)</span>
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                    {expenseCategoryBreakdown.map((item) => (
                      <div
                        key={item.name}
                        className="flex items-center justify-between p-2 rounded-lg bg-[var(--ff-surface-card)] text-xs border border-[var(--ff-border-color)]/60"
                      >
                        <div className="truncate pr-2">
                          <span className="font-semibold text-[var(--ff-text-primary)] block truncate">{item.name}</span>
                          <span className="text-[10px] text-[var(--ff-text-muted)] font-mono">{item.percentage}% of total</span>
                        </div>
                        <span className="font-mono font-bold text-[var(--ff-danger)] shrink-0">
                          {formatCurrency(item.amountPaise, currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Itemized Activity List */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[var(--ff-text-primary)]">
                    Itemized Expenses ({filteredExpenses.length})
                  </span>
                  <span className="text-[11px] text-[var(--ff-text-muted)]">
                    Chronological order
                  </span>
                </div>

                {filteredExpenses.length === 0 ? (
                  <div className="p-8 text-center rounded-xl border border-dashed border-[var(--ff-border-color)] space-y-2">
                    <Receipt className="w-8 h-8 mx-auto text-[var(--ff-text-muted)] opacity-60" />
                    <p className="text-xs font-medium text-[var(--ff-text-muted)]">No expenses recorded for this timeframe.</p>
                    <ThemeButton
                      variant="primary"
                      size="sm"
                      onClick={() => {
                        setBreakdownModal(null);
                        onOpenQuickAction('expense');
                      }}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Log First Expense</span>
                    </ThemeButton>
                  </div>
                ) : (
                  <div className="max-h-60 overflow-y-auto scrollbar-thin divide-y divide-[var(--ff-border-color)]/50 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-card)]">
                    {filteredExpenses.map((exp) => (
                      <div
                        key={exp.id}
                        className="p-2.5 flex items-center justify-between gap-3 text-xs hover:bg-[var(--ff-surface-muted)]/40 transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-[var(--ff-text-primary)] truncate">
                              {exp.description}
                            </span>
                            {exp.sourceModule === 'student_budget' && (
                              <span className="text-[10px] px-1.5 py-0.2 rounded bg-cyan-500/15 text-cyan-300 font-semibold shrink-0">
                                Student Budget
                              </span>
                            )}
                            <span className="text-[10px] px-1.5 py-0.2 rounded bg-[var(--ff-surface-muted)] text-[var(--ff-text-muted)] uppercase shrink-0">
                              {exp.paymentMethod.replace('_', ' ')}
                            </span>
                          </div>
                          <div className="text-[11px] text-[var(--ff-text-muted)] flex items-center gap-2 mt-0.5 font-mono">
                            <span>{exp.date}</span>
                            <span aria-hidden="true">·</span>
                            <span className="text-[var(--ff-text-secondary)]">
                              {exp.categoryName || exp.categoryId || 'General'}
                            </span>
                            {exp.notes && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="truncate italic max-w-[140px]">{exp.notes}</span>
                              </>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono font-bold text-[var(--ff-danger)]">
                            -{formatCurrency(exp.amountPaise, currency)}
                          </span>
                          {exp.sourceModule === 'student_budget' ? (
                            <button
                              type="button"
                              onClick={() => {
                                setBreakdownModal(null);
                                setSubTab('student_budgets');
                              }}
                              className="px-2 py-0.5 rounded bg-cyan-500/15 hover:bg-cyan-500/25 text-[10px] font-semibold text-cyan-300 transition-colors cursor-pointer"
                              title="Edit or reverse in Student Budget Manager"
                            >
                              Manage
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setBreakdownModal(null);
                                  setSubTab('expenses');
                                }}
                                className="p-1 rounded-md text-[var(--ff-text-muted)] hover:text-[var(--ff-accent-text)] transition-colors cursor-pointer"
                                title="Edit in Expenses"
                                aria-label={`Edit ${exp.description}`}
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  const ok = await confirmAction({
                                    title: 'Delete Expense?',
                                    message: 'This expense will be moved to Trash and excluded from totals.',
                                    itemLabel: `${exp.description} · -${formatCurrency(exp.amountPaise, currency)}`,
                                    confirmLabel: 'Delete',
                                    tone: 'danger',
                                  });
                                  if (!ok) return;
                                  try {
                                    await api.deleteExpense(exp.id);
                                    showToast('Expense moved to Trash', 'info');
                                    triggerRefresh();
                                  } catch {
                                    showToast('Failed to delete expense', 'error');
                                  }
                                }}
                                className="p-1 rounded-md text-[var(--ff-text-muted)] hover:text-[var(--ff-danger)] transition-colors cursor-pointer"
                                title="Delete expense"
                                aria-label={`Delete ${exp.description}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {breakdownModal === 'income' && (
            <>
              {/* Header card with summary & Add Income button */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-[var(--ff-success-soft)] border border-[var(--ff-success)]/20">
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--ff-success)] uppercase tracking-wide">
                    <CreditCard className="w-4 h-4" />
                    <span>Total Income ({filter.replace('_', ' ')})</span>
                  </div>
                  <div className="text-2xl font-mono font-bold text-[var(--ff-success)] mt-0.5">
                    +{formatCurrency(summary?.totalIncomePaise || 0, currency)}
                  </div>
                  <div className="text-[11px] text-[var(--ff-text-muted)] mt-0.5">
                    {filteredIncomes.length} income credit{filteredIncomes.length === 1 ? '' : 's'} recorded between {summary?.startDate || 'start'} and {summary?.endDate || 'end'}
                  </div>
                </div>

                <ThemeButton
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    setBreakdownModal(null);
                    onOpenQuickAction('income');
                  }}
                  className="shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>+ Add Income</span>
                </ThemeButton>
              </div>

              {/* Where income came from: Category Breakdown */}
              {incomeCategoryBreakdown.length > 0 && (
                <div className="space-y-2 p-3 rounded-xl bg-[var(--ff-surface-muted)]/50 border border-[var(--ff-border-color)]">
                  <span className="text-xs font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
                    <PieChart className="w-3.5 h-3.5 text-[var(--ff-accent-text)]" />
                    <span>Income Sources / Categories</span>
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                    {incomeCategoryBreakdown.map((item) => (
                      <div
                        key={item.name}
                        className="flex items-center justify-between p-2 rounded-lg bg-[var(--ff-surface-card)] text-xs border border-[var(--ff-border-color)]/60"
                      >
                        <div className="truncate pr-2">
                          <span className="font-semibold text-[var(--ff-text-primary)] block truncate">{item.name}</span>
                          <span className="text-[10px] text-[var(--ff-text-muted)] font-mono">{item.percentage}% of total</span>
                        </div>
                        <span className="font-mono font-bold text-[var(--ff-success)] shrink-0">
                          +{formatCurrency(item.amountPaise, currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Itemized Activity List */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[var(--ff-text-primary)]">
                    Itemized Income Records ({filteredIncomes.length})
                  </span>
                  <span className="text-[11px] text-[var(--ff-text-muted)]">
                    Chronological order
                  </span>
                </div>

                {filteredIncomes.length === 0 ? (
                  <div className="p-8 text-center rounded-xl border border-dashed border-[var(--ff-border-color)] space-y-2">
                    <CreditCard className="w-8 h-8 mx-auto text-[var(--ff-text-muted)] opacity-60" />
                    <p className="text-xs font-medium text-[var(--ff-text-muted)]">No income recorded for this timeframe.</p>
                    <ThemeButton
                      variant="primary"
                      size="sm"
                      onClick={() => {
                        setBreakdownModal(null);
                        onOpenQuickAction('income');
                      }}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Record First Income</span>
                    </ThemeButton>
                  </div>
                ) : (
                  <div className="max-h-60 overflow-y-auto scrollbar-thin divide-y divide-[var(--ff-border-color)]/50 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-card)]">
                    {filteredIncomes.map((inc) => (
                      <div
                        key={inc.id}
                        className="p-2.5 flex items-center justify-between gap-3 text-xs hover:bg-[var(--ff-surface-muted)]/40 transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-[var(--ff-text-primary)] truncate">
                              {inc.source}
                            </span>
                            {inc.sourceModule === 'student_budget' && (
                              <span className="text-[10px] px-1.5 py-0.2 rounded bg-cyan-500/15 text-cyan-300 font-semibold shrink-0">
                                Student Budget
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[var(--ff-text-muted)] flex items-center gap-2 mt-0.5 font-mono">
                            <span>{inc.date}</span>
                            <span aria-hidden="true">·</span>
                            <span className="text-[var(--ff-text-secondary)]">{inc.category}</span>
                            {inc.notes && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="truncate italic max-w-[140px]">{inc.notes}</span>
                              </>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono font-bold text-[var(--ff-success)]">
                            +{formatCurrency(inc.amountPaise, currency)}
                          </span>
                          {inc.sourceModule === 'student_budget' ? (
                            <button
                              type="button"
                              onClick={() => {
                                setBreakdownModal(null);
                                setSubTab('student_budgets');
                              }}
                              className="px-2 py-0.5 rounded bg-cyan-500/15 hover:bg-cyan-500/25 text-[10px] font-semibold text-cyan-300 transition-colors cursor-pointer"
                              title="Manage in Student Budget Manager"
                            >
                              Manage
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setBreakdownModal(null);
                                  setSubTab('income');
                                }}
                                className="p-1 rounded-md text-[var(--ff-text-muted)] hover:text-[var(--ff-accent-text)] transition-colors cursor-pointer"
                                title="Edit in Income"
                                aria-label={`Edit ${inc.source}`}
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  const ok = await confirmAction({
                                    title: 'Delete Income?',
                                    message: 'This income record will be moved to Trash and excluded from totals.',
                                    itemLabel: `${inc.source} · +${formatCurrency(inc.amountPaise, currency)}`,
                                    confirmLabel: 'Delete',
                                    tone: 'danger',
                                  });
                                  if (!ok) return;
                                  try {
                                    await api.deleteIncome(inc.id);
                                    showToast('Income moved to Trash', 'info');
                                    triggerRefresh();
                                  } catch {
                                    showToast('Failed to delete income', 'error');
                                  }
                                }}
                                className="p-1 rounded-md text-[var(--ff-text-muted)] hover:text-[var(--ff-danger)] transition-colors cursor-pointer"
                                title="Delete income"
                                aria-label={`Delete ${inc.source}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {/* Modal Footer */}
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--ff-border-color)]">
            <div className="flex items-center gap-2">
              <ThemeButton variant="secondary" size="sm" onClick={() => setBreakdownModal(null)}>
                Close
              </ThemeButton>
              <ThemeButton
                variant="secondary"
                size="sm"
                onClick={() => {
                  const targetTab = breakdownModal === 'income' ? 'income' : 'expenses';
                  setBreakdownModal(null);
                  setSubTab(targetTab);
                }}
              >
                Manage All {breakdownModal === 'income' ? 'Income' : 'Expenses'}
              </ThemeButton>
            </div>
            <ThemeButton
              variant="primary"
              size="sm"
              onClick={() => {
                const target = breakdownModal || 'expense';
                setBreakdownModal(null);
                onOpenQuickAction(target);
              }}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{breakdownModal === 'expense' ? '+ Add Another Expense' : '+ Record Another Income'}</span>
            </ThemeButton>
          </div>
        </div>
      </ThemeModal>

      <CsvExpenseImporterModal
        isOpen={csvModalOpen}
        onClose={() => setCsvModalOpen(false)}
        categories={categories}
        existingExpenses={allExpenses}
        onImported={() => {
          triggerRefresh();
          fetchSummary(filter, customStart, customEnd);
        }}
      />
    </div>
  );
};
