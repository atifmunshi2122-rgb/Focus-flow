import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Clock,
  Compass,
  History,
  PiggyBank,
  Plus,
  ReceiptText,
  Settings2,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingDown,
  Wallet,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { api } from '../../lib/api.ts';
import type { ExpenseTransaction } from '../../types/index.ts';
import {
  ALLOWANCE_TIMEZONE,
  buildSmartAllowanceDashboard,
  formatINRPaise,
  formatMonthLabel,
  getKolkataDateString,
  getKolkataMonthKey,
  isValidCalendarDate,
  type DistributionMode,
  type MonthAccountingSummary,
  type MonthlyAllowanceLedger,
  type OverspendingMode,
} from '../../lib/monthlyAllowanceEngine.ts';
import {
  loadLocalAllowanceLedger,
  monthlyAllowanceService,
} from '../../lib/monthlyAllowanceService.ts';
import { studentBudgetApi, type StudentFullReport } from '../../lib/studentBudgetApi.ts';
import {
  buildSyncedAllowanceOverlay,
  deriveAllowanceConnectionState,
  flushAllowanceSyncQueue,
  getAllowanceSyncQueueStatus,
  reconcileCrossModuleLedgers,
  runIntegrationConsistencyCheck,
  setLocalAllowanceLinkFlag,
} from '../../lib/studentBudgetAllowanceAdapter.ts';
import type { StudentAllowanceLink } from '../../types/studentBudget.ts';

interface MonthlyAllowanceViewProps {
  onOpenQuickAction?: (type: 'expense', date?: string) => void;
}

export const MonthlyAllowanceView: React.FC<MonthlyAllowanceViewProps> = ({
  onOpenQuickAction,
}) => {
  const { user, firebaseUser, refreshKey, showToast } = useApp();
  const currentUserId = firebaseUser?.uid || user?.id || 'usr_guest';
  const isFirebaseSignedIn = Boolean(firebaseUser?.uid);

  const [ledger, setLedger] = useState<MonthlyAllowanceLedger>(() =>
    loadLocalAllowanceLedger(currentUserId)
  );
  const [expenses, setExpenses] = useState<ExpenseTransaction[]>([]);
  const [allowanceLink, setAllowanceLink] = useState<StudentAllowanceLink | null>(null);
  const [syncedReport, setSyncedReport] = useState<StudentFullReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [clockTick, setClockTick] = useState(0);

  // Add Monthly Money Modal
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [amountRupees, setAmountRupees] = useState('');
  const [depositDate, setDepositDate] = useState(() => getKolkataDateString());
  const [depositNote, setDepositNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [depositIdempotencyKey, setDepositIdempotencyKey] = useState('');

  // Budget & Distribution Config Modal / Panel
  const [budgetModalOpen, setBudgetModalOpen] = useState(false);
  const [dailyBudgetInput, setDailyBudgetInput] = useState('');
  const [modeInput, setModeInput] = useState<DistributionMode>('fixed');
  const [overspendingModeInput, setOverspendingModeInput] = useState<OverspendingMode>('smart_auto_adjust');
  const [excludeFixedInput, setExcludeFixedInput] = useState(true);
  const [reservedBillsInput, setReservedBillsInput] = useState('');
  const [savingBudget, setSavingBudget] = useState(false);
  const [budgetConfigError, setBudgetConfigError] = useState<string | null>(null);

  // Savings Vault Deposit / Withdraw / Goal Modal
  const [savingsModalMode, setSavingsModalMode] = useState<'manual_deposit' | 'withdrawal' | 'goal' | null>(null);
  const [savingsAmountInput, setSavingsAmountInput] = useState('');
  const [savingsNoteInput, setSavingsNoteInput] = useState('');
  const [goalTitleInput, setGoalTitleInput] = useState('');
  const [savingsIdempotencyKey, setSavingsIdempotencyKey] = useState('');
  const [savingsError, setSavingsError] = useState<string | null>(null);
  const [savingVaultTx, setSavingVaultTx] = useState(false);
  const [pendingWithdrawalConfirm, setPendingWithdrawalConfirm] = useState<{
    amountPaise: number;
    note: string;
    idempotencyKey: string;
  } | null>(null);

  // Individual Month Details Modal
  const [selectedMonthKey, setSelectedMonthKey] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const fetchedExpenses = await api.getExpenses().catch(() => [] as ExpenseTransaction[]);
      const cleanExpenses = Array.isArray(fetchedExpenses)
        ? fetchedExpenses.filter((e) => !e.deletedAt)
        : [];
      setExpenses(cleanExpenses);

      const { ledger: reconciledLedger, newlyClosedMonths } =
        await monthlyAllowanceService.loadAndReconcile({
          userId: currentUserId,
          isFirebaseSignedIn,
          expenses: cleanExpenses,
        });
      setLedger(reconciledLedger);

      // Fetch current account's link first so we never flush another account's pending queue
      const linkRes = await studentBudgetApi.getAllowanceLink().catch(() => ({ link: null }));
      setAllowanceLink(linkRes.link);
      setLocalAllowanceLinkFlag(
        Boolean(linkRes.link?.connected),
        linkRes.link?.currencyCode,
        currentUserId,
        linkRes.link?.studentId ?? null
      );
      if (linkRes.link?.connected) {
        await flushAllowanceSyncQueue(currentUserId, linkRes.link.studentId).catch(() => 0);
        const rep = await studentBudgetApi.getReport(linkRes.link.studentId).catch(() => null);
        setSyncedReport(rep);
      } else {
        setSyncedReport(null);
      }

      if (newlyClosedMonths.length > 0) {
        showToast?.(
          `Closed ${newlyClosedMonths.length} previous month${
            newlyClosedMonths.length > 1 ? 's' : ''
          } and started ${reconciledLedger.activeMonthKey} at ₹0.00.`,
          'info'
        );
      }
    } finally {
      setLoading(false);
    }
  }, [currentUserId, isFirebaseSignedIn, refreshKey, showToast]);

  useEffect(() => {
    setLedger(loadLocalAllowanceLedger(currentUserId));
    void loadData();
  }, [currentUserId, loadData]);

  // Auto-detect midnight / 1st-of-month rollover if page stays open
  useEffect(() => {
    let lastDay = getKolkataDateString();
    const checkRollover = () => {
      const nowDay = getKolkataDateString();
      if (nowDay !== lastDay) {
        lastDay = nowDay;
        setClockTick((t) => t + 1);
        void loadData();
      }
    };
    const interval = window.setInterval(checkRollover, 60_000);
    const onVis = () => {
      if (document.visibilityState === 'visible') checkRollover();
    };
    document.addEventListener('visibilitychange', onVis);
    const onOnline = () => {
      void flushAllowanceSyncQueue(currentUserId, allowanceLink?.studentId).then((flushed) => {
        if (flushed > 0) void loadData();
      });
    };
    window.addEventListener('online', onOnline);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('online', onOnline);
    };
  }, [loadData, currentUserId, allowanceLink?.studentId]);

  // Close modals on Escape key
  useEffect(() => {
    if (!addModalOpen && !selectedMonthKey && !budgetModalOpen && !savingsModalMode && !pendingWithdrawalConfirm) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (pendingWithdrawalConfirm && !savingVaultTx) setPendingWithdrawalConfirm(null);
        else if (addModalOpen && !submitting) setAddModalOpen(false);
        else if (budgetModalOpen && !savingBudget) setBudgetModalOpen(false);
        else if (savingsModalMode && !savingVaultTx) setSavingsModalMode(null);
        else if (selectedMonthKey) setSelectedMonthKey(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [addModalOpen, selectedMonthKey, budgetModalOpen, savingsModalMode, pendingWithdrawalConfirm, submitting, savingBudget, savingVaultTx]);

  const syncedOverlay = useMemo(() => {
    const activeReceipt = syncedReport?.receipts.find((r) => !r.reversedAt);
    return buildSyncedAllowanceOverlay({
      link: allowanceLink,
      summary: syncedReport?.summary ?? null,
      currentPeriod: syncedReport?.summary.currentPeriod ?? null,
      studentExpenses: syncedReport?.expenses ?? [],
      commitments: syncedReport?.commitments ?? [],
      planningMetrics: syncedReport?.planningMetrics ?? null,
      fundingSource: activeReceipt?.sourceLabel || 'Student Budget Manager',
      baseLedger: ledger,
      baseExpenses: expenses,
    });
  }, [allowanceLink, syncedReport, ledger, expenses]);

  const syncedConsistency = useMemo(() => {
    if (!syncedReport) return null;
    const queueStatus = getAllowanceSyncQueueStatus(currentUserId);
    return runIntegrationConsistencyCheck({
      link: allowanceLink,
      summary: syncedReport.summary,
      studentExpenses: syncedReport.expenses,
      maExpenses: expenses,
      pendingQueueCount: queueStatus.pendingCount,
    });
  }, [allowanceLink, syncedReport, expenses, currentUserId]);

  const syncedConnectionStatus = useMemo(() => {
    const queueStatus = getAllowanceSyncQueueStatus(currentUserId);
    return deriveAllowanceConnectionState({
      link: allowanceLink,
      pendingCount: queueStatus.pendingCount,
      quarantinedCount: queueStatus.quarantinedCount,
      consistency: syncedConsistency,
    });
  }, [allowanceLink, syncedConsistency, currentUserId]);

  const dashboard = useMemo(() => {
    void clockTick;
    return buildSmartAllowanceDashboard({
      ledger: syncedOverlay.effectiveLedger,
      expenses: syncedOverlay.effectiveExpenses,
    });
  }, [syncedOverlay, clockTick]);

  const { currentMonth, previousMonth, history } = dashboard;

  const crossModuleReconciliation = useMemo(() => {
    if (!syncedReport || !allowanceLink?.connected) return null;
    return reconcileCrossModuleLedgers({
      monthKey: currentMonth.monthKey,
      period: syncedReport.summary.currentPeriod ?? null,
      studentExpenses: syncedReport.expenses,
      commitments: syncedReport.commitments,
      allowanceContext: syncedOverlay.context,
      allowanceExpenses: syncedOverlay.effectiveExpenses,
      financeOverviewExpenses: expenses,
    });
  }, [syncedReport, allowanceLink, currentMonth.monthKey, syncedOverlay, expenses]);

  const selectedMonth: MonthAccountingSummary | null = useMemo(
    () => (selectedMonthKey ? history.find((m) => m.monthKey === selectedMonthKey) || null : null),
    [history, selectedMonthKey]
  );

  const openAddMoneyModal = () => {
    setAmountRupees('');
    setDepositDate(getKolkataDateString());
    setDepositNote('');
    setFormError(null);
    setDepositIdempotencyKey(`ui_dep_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
    setAddModalOpen(true);
  };

  const openBudgetModal = () => {
    setDailyBudgetInput(
      dashboard.configuredDailyBudgetPaise > 0
        ? String(Math.round(dashboard.configuredDailyBudgetPaise / 100))
        : ''
    );
    setModeInput(dashboard.budgetConfig.mode);
    setOverspendingModeInput(dashboard.overspendingMode);
    setExcludeFixedInput(dashboard.budgetConfig.excludeFixedAndBillsFromDailyLimit !== false);
    setReservedBillsInput(
      dashboard.budgetConfig.reservedBillsPaise > 0
        ? String(Math.round(dashboard.budgetConfig.reservedBillsPaise / 100))
        : ''
    );
    setBudgetModalOpen(true);
  };

  const openSavingsModal = (mode: 'manual_deposit' | 'withdrawal' | 'goal') => {
    setSavingsModalMode(mode);
    setSavingsAmountInput(
      mode === 'goal' && dashboard.savingsGoalPaise > 0
        ? String(Math.round(dashboard.savingsGoalPaise / 100))
        : ''
    );
    setSavingsNoteInput('');
    setGoalTitleInput(dashboard.savingsGoalTitle || 'Smart Savings Vault');
    setSavingsError(null);
    setSavingsIdempotencyKey(`ui_sav_${mode}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
  };

  const handleDepositSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setFormError(null);

    const parsedRupees = Number(amountRupees);
    if (!Number.isFinite(parsedRupees) || parsedRupees <= 0) {
      setFormError('Enter a valid amount greater than ₹0.');
      return;
    }
    if (!isValidCalendarDate(depositDate)) {
      setFormError('Please select a valid calendar date.');
      return;
    }

    const amountPaise = Math.round(parsedRupees * 100);
    setSubmitting(true);
    try {
      const res = await monthlyAllowanceService.addDeposit({
        userId: currentUserId,
        isFirebaseSignedIn,
        amountPaise,
        date: depositDate,
        note: depositNote,
        idempotencyKey: depositIdempotencyKey,
        expenses,
      });

      if (!res.ok) {
        setFormError(res.error || 'Could not record deposit.');
        return;
      }

      setLedger(res.ledger);
      setAddModalOpen(false);
      const depMonth = depositDate.slice(0, 7);
      if (depMonth !== dashboard.currentMonthKey) {
        showToast?.(
          `Added ${formatINRPaise(amountPaise)} to ${formatMonthLabel(depMonth)} (current month balance unchanged).${res.pendingSync ? ' Saved offline — will sync when online.' : ''}`,
          'info'
        );
      } else {
        showToast?.(
          `Added ${formatINRPaise(amountPaise)} to ${formatMonthLabel(depMonth)}.${res.pendingSync ? ' Saved offline — will sync when online.' : ''}`,
          'success'
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveBudgetConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingBudget) return;
    setBudgetConfigError(null);
    const dailyRupees = Number(dailyBudgetInput || 0);
    const reservedRupees = Number(reservedBillsInput || 0);
    if (!Number.isFinite(dailyRupees) || dailyRupees < 0) {
      setBudgetConfigError('Daily budget must be zero or a positive amount.');
      return;
    }
    if (!Number.isFinite(reservedRupees) || reservedRupees < 0) {
      setBudgetConfigError('Reserved bills buffer must be zero or a positive amount.');
      return;
    }

    const dailyPaise = Math.round(dailyRupees * 100);
    const reservedPaise = Math.round(reservedRupees * 100);
    const availableAfterReserved = Math.max(
      0,
      dashboard.spendableMonthlyPaise + dashboard.reservedBillsPaise - reservedPaise
    );
    if (dailyPaise > 0 && dailyPaise > availableAfterReserved) {
      setBudgetConfigError(
        `Daily budget (${formatINRPaise(dailyPaise)}) cannot exceed remaining spendable monthly allowance (${formatINRPaise(availableAfterReserved)}).`
      );
      return;
    }

    setSavingBudget(true);
    try {
      const res = await monthlyAllowanceService.updateBudgetConfig({
        userId: currentUserId,
        isFirebaseSignedIn,
        patch: {
          mode: modeInput,
          fixedDailyBudgetPaise: dailyPaise,
          overspendingMode: overspendingModeInput,
          deductOverspendingFromNextDay: overspendingModeInput === 'next_day_adjustment',
          excludeFixedAndBillsFromDailyLimit: excludeFixedInput,
          reservedBillsPaise: reservedPaise,
        },
        expenses,
      });
      if (res.ok) {
        setLedger(res.ledger);
        setBudgetModalOpen(false);
        showToast?.('Smart Daily Budget settings saved.', 'success');
      }
    } finally {
      setSavingBudget(false);
    }
  };

  const handleApplySmartSuggestion = async () => {
    if (dashboard.smartSuggestedDailyBudgetPaise <= 0) return;
    const res = await monthlyAllowanceService.updateBudgetConfig({
      userId: currentUserId,
      isFirebaseSignedIn,
      patch: {
        mode: 'smart',
        fixedDailyBudgetPaise: dashboard.smartSuggestedDailyBudgetPaise,
      },
      expenses,
    });
    if (res.ok) {
      setLedger(res.ledger);
      showToast?.(
        `Applied Smart Daily Budget: ${formatINRPaise(dashboard.smartSuggestedDailyBudgetPaise)}/day.`,
        'success'
      );
    }
  };

  const handleSavingsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingVaultTx || !savingsModalMode) return;
    setSavingsError(null);

    const parsedRupees = Number(savingsAmountInput);
    if (savingsModalMode === 'goal') {
      if (!Number.isFinite(parsedRupees) || parsedRupees < 0) {
        setSavingsError('Enter a valid savings goal amount.');
        return;
      }
      setSavingVaultTx(true);
      try {
        const res = await monthlyAllowanceService.updateSavingsGoal({
          userId: currentUserId,
          isFirebaseSignedIn,
          goalPaise: Math.round(parsedRupees * 100),
          goalTitle: goalTitleInput,
        });
        setLedger(res.ledger);
        setSavingsModalMode(null);
        showToast?.('Savings Vault goal updated.', 'success');
      } finally {
        setSavingVaultTx(false);
      }
      return;
    }

    if (!Number.isFinite(parsedRupees) || parsedRupees <= 0) {
      setSavingsError('Enter a valid amount greater than ₹0.');
      return;
    }

    const amountPaise = Math.round(parsedRupees * 100);
    if (savingsModalMode === 'withdrawal') {
      if (amountPaise > dashboard.savingsVaultBalancePaise) {
        setSavingsError(
          `Insufficient Savings Vault balance (${formatINRPaise(dashboard.savingsVaultBalancePaise)} available).`
        );
        return;
      }
      setSavingsError(null);
      setPendingWithdrawalConfirm({
        amountPaise,
        note: savingsNoteInput,
        idempotencyKey: savingsIdempotencyKey,
      });
      setSavingsModalMode(null);
      return;
    }

    setSavingVaultTx(true);
    try {
      const res = await monthlyAllowanceService.recordSavingsTransaction({
        userId: currentUserId,
        isFirebaseSignedIn,
        type: 'manual_deposit',
        amountPaise,
        note: savingsNoteInput,
        idempotencyKey: savingsIdempotencyKey,
        expenses,
      });
      if (!res.ok) {
        setSavingsError(res.error || 'Could not record savings transaction.');
        return;
      }
      setLedger(res.ledger);
      setSavingsModalMode(null);
      showToast?.(`Deposited ${formatINRPaise(amountPaise)} into Savings Vault.`, 'success');
    } finally {
      setSavingVaultTx(false);
    }
  };

  const executeVaultWithdrawal = async (creditToMonthlyAllowance: boolean) => {
    if (savingVaultTx || !pendingWithdrawalConfirm) return;
    setSavingsError(null);
    setSavingVaultTx(true);
    try {
      const { amountPaise, note, idempotencyKey } = pendingWithdrawalConfirm;
      const res = await monthlyAllowanceService.recordSavingsTransaction({
        userId: currentUserId,
        isFirebaseSignedIn,
        type: 'withdrawal',
        amountPaise,
        note,
        creditToMonthlyAllowance,
        idempotencyKey,
        expenses,
      });
      if (!res.ok) {
        setSavingsError(res.error || 'Could not record withdrawal.');
        return;
      }
      setLedger(res.ledger);
      setPendingWithdrawalConfirm(null);
      showToast?.(
        creditToMonthlyAllowance
          ? `Withdrew ${formatINRPaise(amountPaise)} from Auto Savings Vault and added to Monthly Allowance.`
          : `Withdrew ${formatINRPaise(amountPaise)} from Auto Savings Vault (not added to Monthly Allowance).`,
        'success'
      );
    } finally {
      setSavingVaultTx(false);
    }
  };

  const isNegativeBalance = dashboard.unallocatedMonthlyPaise < 0;
  const savingsGoalPct =
    dashboard.savingsGoalPaise > 0
      ? Math.min(100, Math.round((dashboard.savingsVaultBalancePaise / dashboard.savingsGoalPaise) * 100))
      : 0;
  const depositMonthKey = isValidCalendarDate(depositDate) ? depositDate.slice(0, 7) : dashboard.currentMonthKey;
  const isNonCurrentDepositMonth = depositMonthKey !== dashboard.currentMonthKey;

  return (
    <div className="space-y-6 pb-20 text-[#F1F5EF]">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-[#121B15] border border-[#243328] text-[11px] font-medium text-[#B8F36B] mb-2">
            <Clock className="w-3.5 h-3.5" />
            <span>{ALLOWANCE_TIMEZONE} · Auto-renews 1st of every month</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#F1F5EF]">
            Smart Daily Allowance &amp; Vault
          </h1>
          <p className="text-xs sm:text-sm text-[#A5AEA5] mt-1">
            Real-time Money Runway, automatic daily budget allocation, overspending guard, and Auto Savings Vault.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={openBudgetModal}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-[#151D17] hover:bg-[#1C271F] border border-[#243328] text-xs font-semibold text-[#F1F5EF] transition-colors cursor-pointer"
          >
            <Settings2 className="w-4 h-4 text-[#B8F36B]" />
            Daily Budget ({dashboard.configuredDailyBudgetPaise > 0 ? formatINRPaise(dashboard.configuredDailyBudgetPaise) : 'Set'})
          </button>
          {onOpenQuickAction && (
            <button
              type="button"
              onClick={() => onOpenQuickAction('expense', dashboard.todayKey)}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-[#151D17] hover:bg-[#1C271F] border border-[#243328] text-xs font-semibold text-[#F1F5EF] transition-colors cursor-pointer"
            >
              <ReceiptText className="w-4 h-4 text-[#42C98A]" />
              Quick Expense
            </button>
          )}
          <button
            type="button"
            onClick={openAddMoneyModal}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#B8F36B] hover:bg-[#A6E358] text-[#090D0A] text-xs sm:text-sm font-bold shadow-lg shadow-[#B8F36B]/10 transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add Allowance
          </button>
        </div>
      </div>

      {/* Connected Student Budget Manager Banner */}
      {syncedOverlay.context && (
        <div className="p-3.5 rounded-2xl bg-[#121B15] border border-[#42C98A]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-[#B8F36B]">
              <ShieldCheck className="w-4 h-4 text-[#42C98A]" />
              <span>Connected to Student Budget Manager: {syncedOverlay.context.studentName}</span>
              <span className="px-2 py-0.5 rounded bg-[#1A261E] text-[#A5AEA5] font-medium">
                Source: {syncedOverlay.context.fundingSource}
              </span>
              <span
                className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                  syncedConnectionStatus.state === 'connected'
                    ? 'bg-[#42C98A]/15 text-[#42C98A]'
                    : syncedConnectionStatus.state === 'connection_error'
                      ? 'bg-rose-500/15 text-rose-300'
                      : 'bg-amber-500/15 text-amber-300'
                }`}
              >
                {syncedConnectionStatus.label}
              </span>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#A5AEA5]">
              <span>
                Base Monthly: <strong className="text-[#F1F5EF]">{formatINRPaise(syncedOverlay.context.baseMonthlyBudgetMinor)}</strong>
              </span>
              <span>
                Carry-Forward: <strong className="text-[#42C98A]">+{formatINRPaise(syncedOverlay.context.carryForwardMinor)}</strong>
              </span>
              <span>
                Total Available: <strong className="text-[#B8F36B]">{formatINRPaise(syncedOverlay.context.availableMonthlyBudgetMinor)}</strong>
              </span>
              {syncedOverlay.context.unpaidCommitmentReserveMinor > 0 && (
                <span>
                  Commitments Reserved: <strong className="text-amber-300">-{formatINRPaise(syncedOverlay.context.unpaidCommitmentReserveMinor)}</strong>
                </span>
              )}
              <span>
                Flexible Available: <strong className="text-cyan-300">{formatINRPaise(syncedOverlay.context.flexibleSpendingAvailableMinor)}</strong>
              </span>
              {syncedOverlay.context.emergencyReserveMinor > 0 && (
                <span>
                  Emergency Reserve: <strong className="text-amber-300">{formatINRPaise(syncedOverlay.context.emergencyReserveMinor)}</strong>
                </span>
              )}
              <span>
                Sync:{' '}
                <strong className={syncedConnectionStatus.state === 'connected' ? 'text-[#42C98A]' : 'text-amber-300'}>
                  {getAllowanceSyncQueueStatus(currentUserId).pendingCount > 0
                    ? `${getAllowanceSyncQueueStatus(currentUserId).pendingCount} pending`
                    : syncedConsistency && syncedConsistency.maActiveCount > 0
                      ? `${syncedConsistency.syncedCount}/${syncedConsistency.maActiveCount} synced`
                      : allowanceLink?.lastSyncedAt
                        ? `Synced ${allowanceLink.lastSyncedAt.slice(11, 16)} UTC`
                        : 'Active'}
                </strong>
              </span>
            </div>
            {((syncedConsistency && syncedConsistency.issues.length > 0) ||
              (crossModuleReconciliation && crossModuleReconciliation.diffs.length > 0)) && (
              <div className="text-[11px] text-amber-300">
                {syncedConsistency?.issues[0] || crossModuleReconciliation?.diffs[0]?.reason}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={async () => {
              await studentBudgetApi.disconnectAllowanceLink();
              setLocalAllowanceLinkFlag(false, null, currentUserId, null);
              setAllowanceLink((prev) => (prev ? { ...prev, connected: false } : null));
              setSyncedReport(null);
              showToast?.('Disconnected from Student Budget Manager. Historical transactions preserved.', 'info');
            }}
            className="px-3 py-1.5 rounded-xl bg-[#1A261E] hover:bg-[#243328] border border-[#243328] text-xs font-semibold text-[#F1F5EF] cursor-pointer shrink-0"
          >
            Disconnect
          </button>
        </div>
      )}

      {/* Smart Warnings Banner */}
      {dashboard.warnings.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {dashboard.warnings.slice(0, 4).map((w) => {
            const tone =
              w.severity === 'danger'
                ? 'bg-rose-500/10 border-rose-500/30 text-rose-200'
                : w.severity === 'warning'
                  ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                  : w.severity === 'success'
                    ? 'bg-[#42C98A]/10 border-[#42C98A]/30 text-[#B8F36B]'
                    : 'bg-[#121B15] border-[#243328] text-[#A5AEA5]';
            return (
              <div
                key={w.id}
                className={`flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl border text-xs ${tone}`}
              >
                {w.severity === 'danger' || w.severity === 'warning' ? (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                ) : w.severity === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#42C98A]" />
                ) : (
                  <Sparkles className="w-4 h-4 shrink-0 mt-0.5 text-[#B8F36B]" />
                )}
                <span>{w.message}</span>
              </div>
            );
          })}
        </div>
      )}

      {/* Visual Priority 1 & 2: Remaining Monthly Allowance + Money Runway */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Monthly Allowance Hero */}
        <div className="lg:col-span-7 relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#121B15] via-[#151D17] to-[#0E1510] border border-[#243328] p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#B8F36B]">
                {currentMonth.label} · Monthly Allowance
              </span>
              <div className="mt-2 flex items-baseline gap-3 flex-wrap">
                <span
                  className={`text-3xl sm:text-4xl font-extrabold font-mono tabular-nums tracking-tight ${
                    isNegativeBalance ? 'text-rose-400' : 'text-[#F1F5EF]'
                  }`}
                >
                  {loading ? '—' : formatINRPaise(dashboard.spendableMonthlyPaise)}
                </span>
                <span className="text-xs text-[#A5AEA5]">spendable remaining</span>
              </div>
            </div>

            <div className="px-3 py-1.5 rounded-xl bg-[#090D0A]/80 border border-[#243328] text-right">
              <div className="text-[10px] uppercase tracking-wider text-[#A5AEA5]">Days Left in Cycle</div>
              <div className="text-sm font-bold font-mono text-[#F1F5EF]">
                {dashboard.daysRemainingInMonth} / {dashboard.daysInMonth} days
              </div>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-[#243328]">
            <div>
              <div className="text-[11px] text-[#A5AEA5]">Money Received</div>
              <div className="text-sm font-bold font-mono text-[#42C98A] mt-0.5">
                {formatINRPaise(dashboard.totalReceivedPaise)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[#A5AEA5]">Total Expenses</div>
              <div className="text-sm font-bold font-mono text-rose-400 mt-0.5">
                {formatINRPaise(dashboard.totalSpentPaise)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[#A5AEA5]">Unallocated Pool</div>
              <div
                className={`text-sm font-bold font-mono mt-0.5 ${
                  dashboard.unallocatedMonthlyPaise < 0 ? 'text-rose-400' : 'text-[#F1F5EF]'
                }`}
              >
                {formatINRPaise(dashboard.unallocatedMonthlyPaise)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[#A5AEA5]">Swept to Vault</div>
              <div className="text-sm font-bold font-mono text-[#B8F36B] mt-0.5">
                {formatINRPaise(dashboard.totalSweptSavingsInMonthPaise)}
              </div>
            </div>
          </div>

          {dashboard.reservedBillsPaise > 0 && (
            <div className="mt-3 text-[11px] text-[#A5AEA5] flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#42C98A]" />
              <span>
                Reserved Bills ({formatINRPaise(dashboard.reservedBillsPaise)}) excluded from spendable runway.
              </span>
            </div>
          )}
        </div>

        {/* Money Runway Card */}
        <div className="lg:col-span-5 rounded-2xl bg-[#151D17] border border-[#243328] p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#42C98A]">
                <Compass className="w-4 h-4" />
                <span>Current Monthly Allowance Runway</span>
              </div>
              {dashboard.willExhaustBeforeMonthEnd && dashboard.totalReceivedPaise > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-[10px] font-semibold text-amber-300">
                  May run out early
                </span>
              )}
            </div>
            <p className="mt-1 text-[11px] text-[#A5AEA5]">
              Uses only this month&apos;s remaining spendable allowance ({formatINRPaise(dashboard.spendableMonthlyPaise)}) after reserved bills.
            </p>

            <div className="mt-3 text-lg sm:text-xl font-bold text-[#F1F5EF] leading-snug">
              {dashboard.configuredDailyBudgetPaise > 0 ? (
                <>
                  Your money can last approximately{' '}
                  <span className="text-[#B8F36B] font-mono">{dashboard.budgetCoverageDays}</span>{' '}
                  more {dashboard.budgetCoverageDays === 1 ? 'day' : 'days'}.
                </>
              ) : (
                <span className="text-sm text-[#A5AEA5] font-normal">
                  Set a daily budget to compute your exact budget coverage runway.
                </span>
              )}
            </div>
          </div>

          <div className="mt-4 space-y-2.5 pt-4 border-t border-[#243328] text-xs">
            <div className="flex items-center justify-between">
              <span className="text-[#A5AEA5]">Budget Coverage (at daily limit)</span>
              <span className="font-mono font-bold text-[#F1F5EF]">
                {dashboard.configuredDailyBudgetPaise > 0 ? `${dashboard.budgetCoverageDays} days` : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#A5AEA5]">
                Actual Spend Estimate ({formatINRPaise(dashboard.avgDailySpendPaise)}/day avg)
              </span>
              <span
                className={`font-mono font-bold ${
                  dashboard.actualRunwayDays !== null &&
                  dashboard.actualRunwayDays < dashboard.daysRemainingInMonth
                    ? 'text-amber-400'
                    : 'text-[#42C98A]'
                }`}
              >
                {dashboard.actualRunwayDays !== null
                  ? !dashboard.hasSufficientRunwayHistory && dashboard.spendableMonthlyPaise > 0
                    ? `${dashboard.actualRunwayDays} days (low history: ${dashboard.runwayHistoryDays}/7d)`
                    : `${dashboard.actualRunwayDays} days`
                  : 'No spend yet'}
              </span>
            </div>
            {dashboard.smartSuggestedDailyBudgetPaise > 0 &&
              dashboard.smartSuggestedDailyBudgetPaise !== dashboard.configuredDailyBudgetPaise && (
                <div className="mt-2 p-2.5 rounded-xl bg-[#090D0A]/70 border border-[#243328] flex items-center justify-between gap-2">
                  <div className="text-[11px] text-[#A5AEA5]">
                    Smart Distribution suggests{' '}
                    <strong className="text-[#B8F36B] font-mono">
                      {formatINRPaise(dashboard.smartSuggestedDailyBudgetPaise)}/day
                    </strong>
                  </div>
                  <button
                    type="button"
                    onClick={handleApplySmartSuggestion}
                    className="px-2.5 py-1 rounded-lg bg-[#B8F36B]/15 hover:bg-[#B8F36B]/25 border border-[#B8F36B]/35 text-[11px] font-semibold text-[#B8F36B] transition-colors cursor-pointer shrink-0"
                  >
                    Apply
                  </button>
                </div>
              )}
          </div>
        </div>
      </div>

      {/* Visual Priority 3 & 4: Today's Daily Budget + Auto Savings Vault */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Today's Daily Budget Wallet */}
        <div className="lg:col-span-6 rounded-2xl bg-[#151D17] border border-[#243328] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#B8F36B]">
                <Wallet className="w-4 h-4" />
                <span>Today&apos;s Daily Budget ({dashboard.todayKey})</span>
              </div>
              <p className="text-[11px] text-[#A5AEA5] mt-0.5">
                Mode: {dashboard.budgetConfig.mode === 'smart' ? 'Smart Distribution' : 'Fixed Daily Budget'}
                {dashboard.budgetConfig.deductOverspendingFromNextDay ? ' · Overspend Carryover ON' : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={openBudgetModal}
              className="text-xs font-semibold text-[#B8F36B] hover:underline cursor-pointer"
            >
              Configure
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 rounded-xl bg-[#090D0A]/60 border border-[#243328]">
              <div className="text-[10px] uppercase tracking-wider text-[#A5AEA5]">Allocated</div>
              <div className="text-base font-bold font-mono text-[#F1F5EF] mt-1">
                {formatINRPaise(dashboard.todayAllocatedPaise)}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-[#090D0A]/60 border border-[#243328]">
              <div className="text-[10px] uppercase tracking-wider text-[#A5AEA5]">Spent Today</div>
              <div className="text-base font-bold font-mono text-rose-400 mt-1">
                {formatINRPaise(dashboard.todaySpentPaise)}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-[#090D0A]/60 border border-[#243328]">
              <div className="text-[10px] uppercase tracking-wider text-[#A5AEA5]">Remaining</div>
              <div className="text-base font-bold font-mono text-[#42C98A] mt-1">
                {formatINRPaise(dashboard.todayRemainingPaise)}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-[#090D0A]/60 border border-[#243328]">
              <div className="text-[10px] uppercase tracking-wider text-[#A5AEA5]">
                {dashboard.todayOverspendPaise > 0 ? 'Overspent' : "Today's Savings"}
              </div>
              <div
                className={`text-base font-bold font-mono mt-1 ${
                  dashboard.todayOverspendPaise > 0 ? 'text-rose-400' : 'text-[#B8F36B]'
                }`}
              >
                {dashboard.todayOverspendPaise > 0
                  ? `+${formatINRPaise(dashboard.todayOverspendPaise)}`
                  : formatINRPaise(dashboard.todayProjectedSavingsPaise)}
              </div>
            </div>
          </div>

          {/* Progress Bar */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-[#A5AEA5]">
              <span>Daily Spending Progress</span>
              <span className="font-mono font-semibold text-[#F1F5EF]">
                {dashboard.todayAllocatedPaise > 0 ? `${dashboard.dailyProgressPct}% used` : 'No allocation yet'}
              </span>
            </div>
            <div className="h-2.5 rounded-full bg-[#090D0A] border border-[#243328] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  dashboard.todayOverspendPaise > 0
                    ? 'bg-rose-500'
                    : dashboard.dailyProgressPct > 80
                      ? 'bg-amber-400'
                      : 'bg-gradient-to-r from-[#42C98A] to-[#B8F36B]'
                }`}
                style={{ width: `${Math.min(100, dashboard.dailyProgressPct)}%` }}
              />
            </div>
            <p className="text-[11px] text-[#A5AEA5]">
              {dashboard.todayOverspendPaise > 0
                ? `Extra ${formatINRPaise(dashboard.todayOverspendPaise)} is drawn from your unallocated monthly pool (Savings Vault untouched).`
                : dashboard.todayAllocatedPaise > 0
                  ? `Unused daily budget (${formatINRPaise(dashboard.todayProjectedSavingsPaise)}) automatically sweeps into your Savings Vault at day end.`
                  : 'Monthly Allowance sync is connected, but no daily spending budget is configured yet. Set a daily budget to activate daily wallet allocation.'}
            </p>
            {dashboard.configuredDailyBudgetPaise <= 0 && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setBudgetConfigError(null);
                    setBudgetModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#B8F36B] text-[#090D0A] text-xs font-bold hover:bg-[#c6f882] transition-colors cursor-pointer"
                >
                  <Settings2 className="w-3.5 h-3.5" />
                  <span>Set Daily Budget</span>
                </button>
              </div>
            )}
            {dashboard.todayFixedSpentPaise > 0 && (
              <p className="text-[11px] text-[#42C98A]">
                Fixed/subscription bills today ({formatINRPaise(dashboard.todayFixedSpentPaise)}) are drawn from your monthly pool without exceeding your daily limit.
              </p>
            )}
          </div>
        </div>

        {/* Auto Savings Vault */}
        <div className="lg:col-span-6 rounded-2xl bg-[#151D17] border border-[#243328] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#42C98A]">
                <PiggyBank className="w-4 h-4" />
                <span>Auto Savings Vault (Persistent)</span>
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-2xl font-extrabold font-mono text-[#B8F36B]">
                  {formatINRPaise(dashboard.savingsVaultBalancePaise)}
                </span>
                <span className="text-[11px] text-[#A5AEA5]">locked away safely</span>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => openSavingsModal('manual_deposit')}
                className="px-3 py-1.5 rounded-xl bg-[#B8F36B] hover:bg-[#A6E358] text-[#090D0A] text-xs font-bold transition-colors cursor-pointer"
              >
                + Deposit
              </button>
              <button
                type="button"
                onClick={() => openSavingsModal('withdrawal')}
                disabled={dashboard.savingsVaultBalancePaise <= 0}
                className="px-3 py-1.5 rounded-xl bg-[#090D0A] hover:bg-[#121B15] border border-[#243328] text-xs font-semibold text-[#F1F5EF] disabled:opacity-40 transition-colors cursor-pointer"
              >
                Withdraw
              </button>
              <button
                type="button"
                onClick={() => openSavingsModal('goal')}
                title="Set savings goal"
                className="p-1.5 rounded-xl bg-[#090D0A] hover:bg-[#121B15] border border-[#243328] text-[#A5AEA5] hover:text-[#B8F36B] transition-colors cursor-pointer"
              >
                <Target className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="p-2.5 rounded-xl bg-[#090D0A]/60 border border-[#243328]">
              <div className="text-[10px] text-[#A5AEA5]">Today</div>
              <div className="text-xs font-bold font-mono text-[#F1F5EF] mt-0.5">
                {formatINRPaise(dashboard.todaySavingsPaise)}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-[#090D0A]/60 border border-[#243328]">
              <div className="text-[10px] text-[#A5AEA5]">This Week</div>
              <div className="text-xs font-bold font-mono text-[#F1F5EF] mt-0.5">
                {formatINRPaise(dashboard.weekSavingsPaise)}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-[#090D0A]/60 border border-[#243328]">
              <div className="text-[10px] text-[#A5AEA5]">This Month</div>
              <div className="text-xs font-bold font-mono text-[#42C98A] mt-0.5">
                {formatINRPaise(dashboard.monthSavingsPaise)}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-[#090D0A]/60 border border-[#243328]">
              <div className="text-[10px] text-[#A5AEA5]">Previous Months</div>
              <div className="text-xs font-bold font-mono text-[#B8F36B] mt-0.5">
                {formatINRPaise(dashboard.previousMonthsSavingsPaise)}
              </div>
            </div>
          </div>

          {dashboard.savingsGoalPaise > 0 && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-[#A5AEA5]">
                <span>Goal: {dashboard.savingsGoalTitle}</span>
                <span className="font-mono text-[#F1F5EF]">
                  {formatINRPaise(dashboard.savingsVaultBalancePaise)} / {formatINRPaise(dashboard.savingsGoalPaise)} ({savingsGoalPct}%)
                </span>
              </div>
              <div className="h-2 rounded-full bg-[#090D0A] border border-[#243328] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#42C98A] transition-all duration-500"
                  style={{ width: `${savingsGoalPct}%` }}
                />
              </div>
            </div>
          )}

          {/* Recent Savings Origin History */}
          <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
            {dashboard.savingsHistory.length === 0 ? (
              <div className="text-[11px] text-[#A5AEA5] py-2">
                No savings transfers yet. Unused daily budget sweeps here automatically at day end.
              </div>
            ) : (
              dashboard.savingsHistory.slice(0, 6).map((tx) => (
                <div
                  key={tx.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#090D0A]/50 border border-[#243328] text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-[#F1F5EF] truncate">{tx.note}</div>
                    <div className="text-[10px] text-[#A5AEA5]">
                      {tx.date} ·{' '}
                      {tx.type === 'daily_auto_sweep'
                        ? 'Auto Daily Sweep'
                        : tx.type === 'manual_deposit'
                          ? 'Manual Deposit'
                          : 'Withdrawal'}
                    </div>
                  </div>
                  <span
                    className={`font-mono font-bold shrink-0 ${
                      tx.type === 'withdrawal' ? 'text-amber-400' : 'text-[#42C98A]'
                    }`}
                  >
                    {tx.type === 'withdrawal' ? '-' : '+'}
                    {formatINRPaise(tx.amountPaise)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Smart Overspending Management Dashboard */}
      <div className="rounded-2xl bg-[#121B15] border border-[#243328] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrendingDown
              className={`w-4 h-4 ${dashboard.todayOverspendPaise > 0 ? 'text-[#FF4568]' : 'text-[#42C98A]'}`}
            />
            <h2 className="text-sm sm:text-base font-bold text-[#F1F5EF]">
              Smart Overspending Management
            </h2>
            <span className="px-2 py-0.5 rounded-full bg-[#090D0A] border border-[#243328] text-[10px] font-semibold text-[#B8F36B]">
              {dashboard.overspendingMode === 'smart_auto_adjust'
                ? 'Mode A: Smart Auto Adjust'
                : dashboard.overspendingMode === 'next_day_adjustment'
                  ? 'Mode B: Next Day Adjustment'
                  : 'Mode C: Fixed Daily Budget'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#42C98A]/10 border border-[#42C98A]/30 text-[10px] font-semibold text-[#42C98A]">
              <ShieldCheck className="w-3.5 h-3.5" />
              Savings &amp; Emergency Reserve Protected
            </span>
            <button
              type="button"
              onClick={openBudgetModal}
              className="text-xs font-semibold text-[#B8F36B] hover:underline cursor-pointer"
            >
              Switch Mode
            </button>
          </div>
        </div>

        {dashboard.todayOverspendPaise > 0 && (
          <div className="px-4 py-3 rounded-xl bg-[#FF4568]/10 border border-[#FF4568]/35 text-xs text-[#F1F5EF] space-y-1">
            <div className="font-bold text-[#FF4568] flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4" />
              <span>You exceeded today&apos;s budget by {formatINRPaise(dashboard.todayOverspendPaise)}.</span>
            </div>
            {dashboard.overspendGuidanceMessage && (
              <p className="text-[#F1F5EF]/90">{dashboard.overspendGuidanceMessage}</p>
            )}
          </div>
        )}

        {dashboard.unallocatedMonthlyPaise < 0 && (
          <div className="px-4 py-3 rounded-xl bg-[#FF4568]/15 border border-[#FF4568]/45 text-xs text-[#F1F5EF]">
            <strong className="text-[#FF4568]">Insufficient Unallocated Funds:</strong> You are short by{' '}
            <span className="font-mono font-bold">{formatINRPaise(Math.abs(dashboard.unallocatedMonthlyPaise))}</span>.
            Add allowance or explicitly withdraw from your Savings Vault to cover expenses.
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 text-xs">
          <div className="p-3 rounded-xl bg-[#090D0A]/60 border border-[#243328]">
            <div className="text-[10px] text-[#A5AEA5]">Today&apos;s Budget</div>
            <div className="font-mono font-bold text-[#F1F5EF] mt-1">
              {formatINRPaise(dashboard.todayAllocatedPaise)}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-[#090D0A]/60 border border-[#243328]">
            <div className="text-[10px] text-[#A5AEA5]">Today&apos;s Spend</div>
            <div className="font-mono font-bold text-[#F1F5EF] mt-1">
              {formatINRPaise(dashboard.todaySpentPaise)}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-[#090D0A]/60 border border-[#243328]">
            <div className="text-[10px] text-[#A5AEA5]">Overspending</div>
            <div
              className={`font-mono font-bold mt-1 ${
                dashboard.todayOverspendPaise > 0 ? 'text-[#FF4568]' : 'text-[#42C98A]'
              }`}
            >
              {formatINRPaise(dashboard.todayOverspendPaise)}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-[#090D0A]/60 border border-[#243328]">
            <div className="text-[10px] text-[#A5AEA5]">Unallocated Left</div>
            <div
              className={`font-mono font-bold mt-1 ${
                dashboard.unallocatedMonthlyPaise < 0 ? 'text-[#FF4568]' : 'text-[#F1F5EF]'
              }`}
            >
              {formatINRPaise(dashboard.unallocatedMonthlyPaise)}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-[#090D0A]/60 border border-[#243328]">
            <div className="text-[10px] text-[#A5AEA5]">Days After Today</div>
            <div className="font-mono font-bold text-[#F1F5EF] mt-1">
              {dashboard.daysRemainingAfterToday} days
            </div>
          </div>
          <div className="p-3 rounded-xl bg-[#090D0A]/60 border border-[#243328]">
            <div className="text-[10px] text-[#A5AEA5]">Updated Daily Rec.</div>
            <div className="font-mono font-bold text-[#B8F36B] mt-1">
              {formatINRPaise(dashboard.adjustedDailyRecommendationPaise)}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-[#090D0A]/60 border border-[#243328]">
            <div className="text-[10px] text-[#A5AEA5]">Money Runway</div>
            <div className="font-mono font-bold text-[#42C98A] mt-1">
              {dashboard.configuredDailyBudgetPaise > 0 ? `${dashboard.budgetCoverageDays} days` : '—'}
            </div>
          </div>
        </div>
      </div>

      {/* Previous Month Summary + Current Month Ledger */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Previous Month Highlight */}
        <div className="lg:col-span-4 rounded-2xl bg-[#121B15] border border-[#243328] p-5 flex flex-col justify-between">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-[#A5AEA5]">
              Previous Month ({previousMonth.label})
            </div>
            <div className="mt-2 text-2xl font-bold font-mono text-[#F1F5EF]">
              {formatINRPaise(previousMonth.unusedPaise)}
            </div>
            <p className="text-[11px] text-[#A5AEA5] mt-1">
              Left at month-end · Not rolled over into {currentMonth.label}
            </p>
          </div>
          <div className="mt-4 space-y-1.5 pt-3 border-t border-[#243328] text-xs">
            <div className="flex justify-between">
              <span className="text-[#A5AEA5]">Received</span>
              <span className="font-mono text-[#42C98A]">{formatINRPaise(previousMonth.totalReceivedPaise)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#A5AEA5]">Spent</span>
              <span className="font-mono text-rose-400">{formatINRPaise(previousMonth.totalSpentPaise)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#A5AEA5]">Daily Auto-Savings</span>
              <span className="font-mono text-[#B8F36B]">{formatINRPaise(previousMonth.totalDailySavingsPaise)}</span>
            </div>
          </div>
        </div>

        {/* Current Month Activity Feed */}
        <div className="lg:col-span-8 rounded-2xl bg-[#151D17] border border-[#243328] p-5">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#F1F5EF]">
              <ReceiptText className="w-4 h-4 text-[#B8F36B]" />
              <span>{currentMonth.label} Activity</span>
            </div>
            <span className="text-xs text-[#A5AEA5]">
              {currentMonth.depositCount} deposits · {currentMonth.expenseCount} expenses
            </span>
          </div>

          {currentMonth.deposits.length === 0 && currentMonth.expenses.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#A5AEA5]">
              No deposits or expenses recorded in {currentMonth.label} yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-60 overflow-y-auto pr-1">
              {currentMonth.deposits.map((d) => (
                <div
                  key={d.id}
                  className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-[#090D0A]/60 border border-[#243328] text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <ArrowDownLeft className="w-4 h-4 text-[#42C98A] shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium text-[#F1F5EF] truncate">{d.note}</div>
                      <div className="text-[10px] text-[#A5AEA5]">{d.date} · Deposit</div>
                    </div>
                  </div>
                  <span className="font-mono font-bold text-[#42C98A] shrink-0">
                    +{formatINRPaise(d.amountPaise)}
                  </span>
                </div>
              ))}
              {currentMonth.expenses.map((ex) => (
                <div
                  key={ex.id}
                  className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-[#090D0A]/60 border border-[#243328] text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <ArrowUpRight className="w-4 h-4 text-rose-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium text-[#F1F5EF] truncate">{ex.description || 'Expense'}</div>
                      <div className="text-[10px] text-[#A5AEA5]">{ex.date} · Expense</div>
                    </div>
                  </div>
                  <span className="font-mono font-bold text-rose-400 shrink-0">
                    -{formatINRPaise(ex.amountPaise)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Monthly History & Reports */}
      <div className="rounded-2xl bg-[#151D17] border border-[#243328] p-5">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-[#B8F36B]" />
            <h2 className="text-sm sm:text-base font-bold text-[#F1F5EF]">
              Monthly History &amp; Financial Reports
            </h2>
          </div>
          <span className="text-[11px] text-[#A5AEA5]">Click any month for detailed transactions</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#243328] text-[10px] uppercase tracking-wider text-[#A5AEA5]">
                <th className="py-2.5 pr-3">Month</th>
                <th className="py-2.5 px-3">Received</th>
                <th className="py-2.5 px-3">Spent</th>
                <th className="py-2.5 px-3">Daily Savings</th>
                <th className="py-2.5 px-3">Manual / Wd</th>
                <th className="py-2.5 px-3">Avg / Day</th>
                <th className="py-2.5 px-3">Adherence</th>
                <th className="py-2.5 pl-3 text-right">Month-End Left</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#243328]/60">
              {history.map((m) => (
                <tr
                  key={m.monthKey}
                  onClick={() => setSelectedMonthKey(m.monthKey)}
                  className="hover:bg-[#121B15] transition-colors cursor-pointer"
                >
                  <td className="py-3 pr-3 font-semibold text-[#F1F5EF] whitespace-nowrap">
                    <div className="flex items-center gap-1.5">
                      <span>{m.label}</span>
                      {m.isCurrent && (
                        <span className="px-1.5 py-0.5 rounded bg-[#B8F36B]/15 text-[#B8F36B] text-[9px] font-bold">
                          ACTIVE
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="py-3 px-3 font-mono text-[#42C98A]">{formatINRPaise(m.totalReceivedPaise)}</td>
                  <td className="py-3 px-3 font-mono text-rose-400">{formatINRPaise(m.totalSpentPaise)}</td>
                  <td className="py-3 px-3 font-mono text-[#B8F36B]">{formatINRPaise(m.totalDailySavingsPaise)}</td>
                  <td className="py-3 px-3 font-mono text-[#A5AEA5]">
                    +{formatINRPaise(m.totalManualSavingsPaise)} / -{formatINRPaise(m.totalWithdrawalsPaise)}
                  </td>
                  <td className="py-3 px-3 font-mono text-[#F1F5EF]">{formatINRPaise(m.avgDailySpendPaise)}</td>
                  <td className="py-3 px-3 font-mono text-[#F1F5EF]">{m.budgetAdherencePct}%</td>
                  <td className="py-3 pl-3 text-right font-mono font-bold text-[#F1F5EF]">
                    <span className="inline-flex items-center gap-1">
                      {formatINRPaise(m.unusedPaise)}
                      <ChevronRight className="w-3.5 h-3.5 text-[#A5AEA5]" />
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Monthly Money Modal */}
      {addModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#151D17] border border-[#243328] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-base font-bold text-[#F1F5EF]">
                <Banknote className="w-5 h-5 text-[#B8F36B]" />
                <span>Add Monthly Allowance</span>
              </div>
              <button
                type="button"
                onClick={() => !submitting && setAddModalOpen(false)}
                className="p-1 text-[#A5AEA5] hover:text-[#F1F5EF] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleDepositSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-[#A5AEA5] mb-1">Amount (₹)</label>
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  required
                  value={amountRupees}
                  onChange={(e) => setAmountRupees(e.target.value)}
                  placeholder="6000"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#090D0A] border border-[#243328] text-sm font-mono text-[#F1F5EF] focus:outline-none focus:border-[#B8F36B]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#A5AEA5] mb-1">Date (Asia/Kolkata)</label>
                <div className="relative">
                  <Calendar className="w-4 h-4 text-[#A5AEA5] absolute left-3 top-3" />
                  <input
                    type="date"
                    required
                    value={depositDate}
                    onChange={(e) => setDepositDate(e.target.value)}
                    className="w-full pl-9 pr-3.5 py-2.5 rounded-xl bg-[#090D0A] border border-[#243328] text-sm text-[#F1F5EF] focus:outline-none focus:border-[#B8F36B]"
                  />
                </div>
                {isNonCurrentDepositMonth && (
                  <p className="mt-1.5 text-[11px] text-amber-300">
                    Note: This date belongs to {formatMonthLabel(depositMonthKey)}, so {currentMonth.label}&apos;s spendable balance will not change.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-[#A5AEA5] mb-1">Source / Note (Optional)</label>
                <input
                  type="text"
                  maxLength={200}
                  value={depositNote}
                  onChange={(e) => setDepositNote(e.target.value)}
                  placeholder="Family pocket money"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#090D0A] border border-[#243328] text-sm text-[#F1F5EF] focus:outline-none focus:border-[#B8F36B]"
                />
              </div>

              {formError && (
                <div className="px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                  {formError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setAddModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-[#090D0A] border border-[#243328] text-xs font-semibold text-[#A5AEA5] hover:text-[#F1F5EF] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 rounded-xl bg-[#B8F36B] hover:bg-[#A6E358] text-[#090D0A] text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {submitting ? 'Recording...' : 'Record Allowance'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Daily Budget & Distribution Mode Modal */}
      {budgetModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#151D17] border border-[#243328] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-base font-bold text-[#F1F5EF]">
                <Settings2 className="w-5 h-5 text-[#B8F36B]" />
                <span>Smart Daily Budget Settings</span>
              </div>
              <button
                type="button"
                onClick={() => !savingBudget && setBudgetModalOpen(false)}
                className="p-1 text-[#A5AEA5] hover:text-[#F1F5EF] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveBudgetConfig} className="space-y-4">
              {budgetConfigError && (
                <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-400">
                  {budgetConfigError}
                </div>
              )}
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: 'fixed', title: 'Mode A: Fixed Daily', desc: 'Spend up to fixed limit daily' },
                    { id: 'smart', title: 'Mode B: Smart Split', desc: 'Suggests Balance / Days Left' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setModeInput(m.id);
                      if (m.id === 'smart' && dashboard.smartSuggestedDailyBudgetPaise > 0) {
                        setDailyBudgetInput(String(Math.round(dashboard.smartSuggestedDailyBudgetPaise / 100)));
                      }
                    }}
                    className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                      modeInput === m.id
                        ? 'bg-[#B8F36B]/15 border-[#B8F36B] text-[#F1F5EF]'
                        : 'bg-[#090D0A] border-[#243328] text-[#A5AEA5]'
                    }`}
                  >
                    <div className="text-xs font-bold">{m.title}</div>
                    <div className="text-[10px] mt-0.5 opacity-80">{m.desc}</div>
                  </button>
                ))}
              </div>

              <div>
                <label className="block text-xs font-medium text-[#A5AEA5] mb-1">
                  Daily Spending Budget (₹)
                </label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={dailyBudgetInput}
                  onChange={(e) => setDailyBudgetInput(e.target.value)}
                  placeholder="200"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#090D0A] border border-[#243328] text-sm font-mono text-[#F1F5EF] focus:outline-none focus:border-[#B8F36B]"
                />
                {dashboard.smartSuggestedDailyBudgetPaise > 0 && (
                  <p className="mt-1 text-[11px] text-[#42C98A]">
                    Smart suggestion for {dashboard.daysRemainingInMonth} remaining days:{' '}
                    {formatINRPaise(dashboard.smartSuggestedDailyBudgetPaise)}/day
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-[#A5AEA5] mb-1">
                  Reserved Bills Buffer (₹, excluded from runway)
                </label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={reservedBillsInput}
                  onChange={(e) => setReservedBillsInput(e.target.value)}
                  placeholder="0"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#090D0A] border border-[#243328] text-sm font-mono text-[#F1F5EF] focus:outline-none focus:border-[#B8F36B]"
                />
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#090D0A]/60 border border-[#243328] cursor-pointer">
                <input
                  type="checkbox"
                  checked={excludeFixedInput}
                  onChange={(e) => setExcludeFixedInput(e.target.checked)}
                  className="mt-0.5 accent-[#B8F36B]"
                />
                <span className="text-xs text-[#A5AEA5]">
                  <strong className="text-[#F1F5EF] block">Exclude Subscriptions &amp; Fixed Bills from Daily Limit</strong>
                  Recommended: Room rent or recurring bills deduct from your monthly pool without blowing up today&apos;s daily budget.
                </span>
              </label>

              <div className="space-y-2">
                <div className="text-xs font-medium text-[#A5AEA5]">Overspending Management Mode</div>
                <div className="space-y-2">
                  {(
                    [
                      {
                        id: 'smart_auto_adjust',
                        title: 'Mode A: Smart Auto Adjust (Recommended Default)',
                        desc: 'Deducts extra spend from unallocated monthly funds and recalculates remaining daily capacity.',
                        example: 'Ex: ₹250 spent on ₹200 budget → ₹5,750 ÷ 29 days = ₹198.28/day',
                      },
                      {
                        id: 'next_day_adjustment',
                        title: 'Mode B: Next Day Adjustment',
                        desc: 'Reduces upcoming daily budgets by the overspent amount (carries forward without negative limits).',
                        example: 'Ex: ₹250 spent on ₹200 budget → Tomorrow’s budget becomes ₹150',
                      },
                      {
                        id: 'fixed_daily_budget',
                        title: 'Mode C: Fixed Daily Budget',
                        desc: 'Keeps daily limits unchanged at ₹200 while absorbing extra spend from unallocated monthly funds.',
                        example: 'Ex: ₹50 drawn from monthly pool; runway updates immediately',
                      },
                    ] as const
                  ).map((om) => (
                    <button
                      key={om.id}
                      type="button"
                      onClick={() => setOverspendingModeInput(om.id)}
                      className={`w-full p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                        overspendingModeInput === om.id
                          ? 'bg-[#B8F36B]/15 border-[#B8F36B] text-[#F1F5EF]'
                          : 'bg-[#090D0A] border-[#243328] text-[#A5AEA5]'
                      }`}
                    >
                      <div className="text-xs font-bold text-[#F1F5EF]">{om.title}</div>
                      <div className="text-[11px] mt-0.5">{om.desc}</div>
                      <div className="text-[10px] mt-1 font-mono text-[#42C98A]">{om.example}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={savingBudget}
                  onClick={() => setBudgetModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-[#090D0A] border border-[#243328] text-xs font-semibold text-[#A5AEA5] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingBudget}
                  className="px-4 py-2 rounded-xl bg-[#B8F36B] hover:bg-[#A6E358] text-[#090D0A] text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {savingBudget ? 'Saving...' : 'Save Budget Settings'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Savings Vault Deposit / Withdrawal / Goal Modal */}
      {savingsModalMode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#151D17] border border-[#243328] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-base font-bold text-[#F1F5EF]">
                <PiggyBank className="w-5 h-5 text-[#42C98A]" />
                <span>
                  {savingsModalMode === 'manual_deposit'
                    ? 'Manual Savings Deposit'
                    : savingsModalMode === 'withdrawal'
                      ? 'Withdraw from Savings Vault'
                      : 'Savings Vault Goal'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => !savingVaultTx && setSavingsModalMode(null)}
                className="p-1 text-[#A5AEA5] hover:text-[#F1F5EF] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSavingsSubmit} className="space-y-3.5">
              {savingsModalMode === 'goal' && (
                <div>
                  <label className="block text-xs font-medium text-[#A5AEA5] mb-1">Goal Title</label>
                  <input
                    type="text"
                    maxLength={80}
                    value={goalTitleInput}
                    onChange={(e) => setGoalTitleInput(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#090D0A] border border-[#243328] text-sm text-[#F1F5EF] focus:outline-none focus:border-[#B8F36B]"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[#A5AEA5] mb-1">
                  {savingsModalMode === 'goal' ? 'Target Amount (₹)' : 'Amount (₹)'}
                </label>
                <input
                  type="number"
                  min={savingsModalMode === 'goal' ? '0' : '1'}
                  step="0.01"
                  required
                  value={savingsAmountInput}
                  onChange={(e) => setSavingsAmountInput(e.target.value)}
                  placeholder="500"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#090D0A] border border-[#243328] text-sm font-mono text-[#F1F5EF] focus:outline-none focus:border-[#B8F36B]"
                />
                {savingsModalMode === 'withdrawal' && (
                  <p className="mt-1 text-[11px] text-[#A5AEA5]">
                    Available in Auto Savings Vault: {formatINRPaise(dashboard.savingsVaultBalancePaise)}. Next, you will confirm whether to add this withdrawal to Monthly Allowance.
                  </p>
                )}
              </div>

              {savingsModalMode !== 'goal' && (
                <div>
                  <label className="block text-xs font-medium text-[#A5AEA5] mb-1">Note (Optional)</label>
                  <input
                    type="text"
                    maxLength={200}
                    value={savingsNoteInput}
                    onChange={(e) => setSavingsNoteInput(e.target.value)}
                    placeholder={
                      savingsModalMode === 'manual_deposit' ? 'Extra pocket money saved' : 'Emergency cash needed'
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#090D0A] border border-[#243328] text-sm text-[#F1F5EF] focus:outline-none focus:border-[#B8F36B]"
                  />
                </div>
              )}

              {savingsError && (
                <div className="px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                  {savingsError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={savingVaultTx}
                  onClick={() => setSavingsModalMode(null)}
                  className="px-4 py-2 rounded-xl bg-[#090D0A] border border-[#243328] text-xs font-semibold text-[#A5AEA5] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingVaultTx}
                  className="px-4 py-2 rounded-xl bg-[#B8F36B] hover:bg-[#A6E358] text-[#090D0A] text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {savingVaultTx ? 'Processing...' : savingsModalMode === 'withdrawal' ? 'Continue' : 'Confirm'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Explicit Permission-Based Withdrawal Confirmation Dialog */}
      {pendingWithdrawalConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="withdrawal-confirm-title"
        >
          <div className="w-full max-w-md rounded-2xl bg-[#111813] border border-[#243328] p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 id="withdrawal-confirm-title" className="text-base font-bold text-[#F1F5EF]">
                Withdrawal Confirmation
              </h3>
              <button
                type="button"
                aria-label="Close withdrawal confirmation"
                disabled={savingVaultTx}
                onClick={() => setPendingWithdrawalConfirm(null)}
                className="p-1.5 rounded-lg text-[#A5AEA5] hover:text-[#F1F5EF] hover:bg-[#1B261F] cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 rounded-xl bg-[#090D0A] border border-[#243328] space-y-2">
              <div className="text-xs text-[#A5AEA5]">Source: Auto Savings Vault</div>
              <div className="text-2xl font-bold font-mono text-[#B8F36B]">
                {formatINRPaise(pendingWithdrawalConfirm.amountPaise)}
              </div>
              <p className="text-xs text-[#F1F5EF]">
                You are withdrawing <strong>{formatINRPaise(pendingWithdrawalConfirm.amountPaise)}</strong> from Auto Savings Vault.
              </p>
              <p className="text-xs text-[#A5AEA5]">
                Would you like to add this withdrawn amount to your Monthly Allowance?
              </p>
            </div>

            {savingsError && (
              <div className="px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                {savingsError}
              </div>
            )}

            <div className="flex flex-col gap-2 pt-1">
              <button
                type="button"
                disabled={savingVaultTx}
                onClick={() => void executeVaultWithdrawal(true)}
                className="w-full px-4 py-2.5 rounded-xl bg-[#B8F36B] hover:bg-[#A6E358] text-[#090D0A] text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {savingVaultTx ? 'Processing...' : 'Yes, Add to Monthly Allowance'}
              </button>
              <button
                type="button"
                disabled={savingVaultTx}
                onClick={() => void executeVaultWithdrawal(false)}
                className="w-full px-4 py-2.5 rounded-xl bg-[#151D17] hover:bg-[#1C271F] border border-[#243328] text-xs font-semibold text-[#F1F5EF] cursor-pointer disabled:opacity-50"
              >
                {savingVaultTx ? 'Processing...' : 'No, Withdraw Without Adding'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Selected Month Details Modal */}
      {selectedMonth && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-2xl rounded-2xl bg-[#151D17] border border-[#243328] p-6 space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-[#F1F5EF]">{selectedMonth.label} Report</h3>
                <p className="text-xs text-[#A5AEA5]">
                  Adherence: {selectedMonth.budgetAdherencePct}% · Avg Daily Spend:{' '}
                  {formatINRPaise(selectedMonth.avgDailySpendPaise)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedMonthKey(null)}
                className="p-1 text-[#A5AEA5] hover:text-[#F1F5EF] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-[#090D0A] border border-[#243328]">
                <div className="text-[#A5AEA5]">Received</div>
                <div className="font-mono font-bold text-[#42C98A] mt-1">
                  {formatINRPaise(selectedMonth.totalReceivedPaise)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[#090D0A] border border-[#243328]">
                <div className="text-[#A5AEA5]">Spent</div>
                <div className="font-mono font-bold text-rose-400 mt-1">
                  {formatINRPaise(selectedMonth.totalSpentPaise)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[#090D0A] border border-[#243328]">
                <div className="text-[#A5AEA5]">Daily Savings</div>
                <div className="font-mono font-bold text-[#B8F36B] mt-1">
                  {formatINRPaise(selectedMonth.totalDailySavingsPaise)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[#090D0A] border border-[#243328]">
                <div className="text-[#A5AEA5]">Month-End Left</div>
                <div className="font-mono font-bold text-[#F1F5EF] mt-1">
                  {formatINRPaise(selectedMonth.unusedPaise)}
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-[#A5AEA5]">
                Deposits ({selectedMonth.deposits.length}) &amp; Expenses ({selectedMonth.expenses.length})
              </h4>
              {selectedMonth.deposits.map((d) => (
                <div
                  key={d.id}
                  className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#090D0A]/60 border border-[#243328] text-xs"
                >
                  <span>
                    {d.date} · {d.note}
                  </span>
                  <span className="font-mono font-bold text-[#42C98A]">+{formatINRPaise(d.amountPaise)}</span>
                </div>
              ))}
              {selectedMonth.expenses.map((ex) => (
                <div
                  key={ex.id}
                  className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#090D0A]/60 border border-[#243328] text-xs"
                >
                  <span>
                    {ex.date} · {ex.description || 'Expense'}
                  </span>
                  <span className="font-mono font-bold text-rose-400">-{formatINRPaise(ex.amountPaise)}</span>
                </div>
              ))}
              {selectedMonth.deposits.length === 0 && selectedMonth.expenses.length === 0 && (
                <div className="text-xs text-[#A5AEA5] py-4 text-center">No transactions in this month.</div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default MonthlyAllowanceView;
