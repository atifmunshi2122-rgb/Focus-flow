import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  Calendar,
  ChevronRight,
  Clock,
  History,
  Plus,
  ReceiptText,
  Wallet,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { api } from '../../lib/api.ts';
import type { ExpenseTransaction } from '../../types/index.ts';
import {
  ALLOWANCE_TIMEZONE,
  buildAllowanceDashboardView,
  formatINRPaise,
  getKolkataDateString,
  type MonthAccountingSummary,
  type MonthlyAllowanceLedger,
} from '../../lib/monthlyAllowanceEngine.ts';
import {
  loadLocalAllowanceLedger,
  monthlyAllowanceService,
} from '../../lib/monthlyAllowanceService.ts';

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
  const [loading, setLoading] = useState(true);

  // Add Monthly Money Modal state
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [amountRupees, setAmountRupees] = useState('');
  const [depositDate, setDepositDate] = useState(() => getKolkataDateString());
  const [depositNote, setDepositNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [depositIdempotencyKey, setDepositIdempotencyKey] = useState('');

  // Individual Month Details Modal state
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

  // Close modals on Escape key
  useEffect(() => {
    if (!addModalOpen && !selectedMonthKey) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (addModalOpen && !submitting) setAddModalOpen(false);
        else if (selectedMonthKey) setSelectedMonthKey(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [addModalOpen, selectedMonthKey, submitting]);

  const dashboard = useMemo(
    () => buildAllowanceDashboardView({ ledger, expenses }),
    [ledger, expenses]
  );

  const { currentMonth, previousMonth, history } = dashboard;

  const selectedMonth: MonthAccountingSummary | null = useMemo(
    () => (selectedMonthKey ? history.find((m) => m.monthKey === selectedMonthKey) || null : null),
    [history, selectedMonthKey]
  );

  const openAddMoneyModal = () => {
    setAmountRupees('');
    setDepositDate(getKolkataDateString());
    setDepositNote('');
    setFormError(null);
    setDepositIdempotencyKey(
      `dep_req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
    );
    setAddModalOpen(true);
  };

  const handleConfirmAddMoney = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    const cleaned = amountRupees.replace(/,/g, '').trim();
    const numericRupees = Number(cleaned);
    if (!Number.isFinite(numericRupees) || numericRupees <= 0) {
      setFormError('Enter a valid amount greater than ₹0.');
      return;
    }
    const amountPaise = Math.round(numericRupees * 100);
    if (amountPaise > 1_000_000_000_00) {
      setFormError('Amount is too large.');
      return;
    }

    setSubmitting(true);
    setFormError(null);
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
        setFormError(res.error || 'Could not add monthly money.');
        if (res.duplicate) {
          showToast?.(res.error || 'Duplicate deposit prevented.', 'info');
        }
        return;
      }

      setLedger(res.ledger);
      setAddModalOpen(false);
      showToast?.(
        `Added ${formatINRPaise(amountPaise)} to Monthly Allowance.`,
        'success'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const noMoneyAddedYet = currentMonth.depositCount === 0;

  return (
    <div className="min-h-[calc(100dvh-7rem)] rounded-2xl bg-[#090D0A] text-[#F1F5EF] border border-[#1E2B21] p-4 sm:p-6 space-y-6">
      {/* Top Header */}
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#1C2A20]">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-[#B8F36B]">
            <Banknote className="w-3.5 h-3.5" />
            <span>Virus · Monthly Allowance</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#F1F5EF]">
            Monthly Money Tracker
          </h1>
          <p className="text-xs text-[#A5AEA5]">
            Cycle renews on the 1st of every month ({ALLOWANCE_TIMEZONE}) · Zero automatic rollover
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {onOpenQuickAction && (
            <button
              type="button"
              onClick={() => onOpenQuickAction('expense', getKolkataDateString())}
              className="cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold bg-[#121B15] hover:bg-[#18261D] text-[#F1F5EF] border border-[#243629] transition-colors"
            >
              <ReceiptText className="w-3.5 h-3.5 text-[#42C98A]" />
              <span>Log Expense</span>
            </button>
          )}
          <button
            type="button"
            onClick={openAddMoneyModal}
            className="cursor-pointer inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-[#B8F36B] hover:bg-[#A6E854] text-[#090D0A] transition-colors shadow-sm"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>+ Add Monthly Money</span>
          </button>
        </div>
      </header>

      {/* Main Dashboard Grid: Previous Month's Unused Money + Current Month */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* 1. Previous Month's Unused Money (Main Historical Highlight) */}
        <section
          aria-label="Previous Month Unused Money"
          className="lg:col-span-5 rounded-2xl bg-[#121B15] border border-[#253A2B] p-5 sm:p-6 flex flex-col justify-between gap-5"
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#A5AEA5]">
                  Previous Month&apos;s Unused Money
                </div>
                <h2 className="text-base font-semibold text-[#F1F5EF] mt-0.5 flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-[#42C98A]" />
                  <span>{previousMonth.label}</span>
                </h2>
              </div>
              <span className="px-2.5 py-1 rounded-full text-[10px] font-semibold bg-[#151D17] text-[#A5AEA5] border border-[#243629]">
                Closed Period
              </span>
            </div>

            {/* Highlighted Unused Amount */}
            <div className="rounded-xl bg-[#090D0A] border border-[#243629] p-4 sm:p-5">
              <div className="text-xs text-[#A5AEA5]">Unused / Remaining at Month End</div>
              {loading ? (
                <div className="h-10 w-44 mt-2 rounded-lg bg-[#151D17] animate-pulse" />
              ) : (
                <div
                  className={`mt-1.5 text-3xl sm:text-4xl font-bold font-mono tracking-tight tabular-nums ${
                    previousMonth.unusedPaise >= 0 ? 'text-[#B8F36B]' : 'text-rose-400'
                  }`}
                >
                  {formatINRPaise(previousMonth.unusedPaise)}
                </div>
              )}
              <p className="mt-2 text-[11px] text-[#A5AEA5]">
                Saved for historical reference — never carried into {currentMonth.label}&apos;s balance.
              </p>
            </div>
          </div>

          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl bg-[#151D17] border border-[#203025] p-3">
                <div className="text-[#A5AEA5]">Total Received</div>
                <div className="mt-1 text-sm sm:text-base font-bold font-mono text-[#42C98A] tabular-nums">
                  {formatINRPaise(previousMonth.totalReceivedPaise)}
                </div>
              </div>
              <div className="rounded-xl bg-[#151D17] border border-[#203025] p-3">
                <div className="text-[#A5AEA5]">Total Spent</div>
                <div className="mt-1 text-sm sm:text-base font-bold font-mono text-[#F1F5EF] tabular-nums">
                  {formatINRPaise(previousMonth.totalSpentPaise)}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setSelectedMonthKey(previousMonth.monthKey)}
              className="cursor-pointer w-full py-2 px-3 rounded-xl bg-[#151D17] hover:bg-[#1B271F] border border-[#243629] text-xs font-medium text-[#A5AEA5] hover:text-[#F1F5EF] flex items-center justify-between transition-colors"
            >
              <span>
                Inspect {previousMonth.label} ({previousMonth.transactionCount}{' '}
                {previousMonth.transactionCount === 1 ? 'transaction' : 'transactions'})
              </span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </section>

        {/* 2. Current Month Dashboard */}
        <section
          aria-label="Current Month Allowance"
          className="lg:col-span-7 rounded-2xl bg-[#151D17] border border-[#243629] p-5 sm:p-6 flex flex-col justify-between gap-5"
        >
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#42C98A]">
                  Current Month
                </div>
                <h2 className="text-lg font-bold text-[#F1F5EF] mt-0.5 flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-[#B8F36B]" />
                  <span>{currentMonth.label}</span>
                </h2>
              </div>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#42C98A]/15 text-[#42C98A] border border-[#42C98A]/30">
                <Clock className="w-3 h-3" />
                Active Cycle
              </span>
            </div>

            {/* Available Balance Hero */}
            <div className="rounded-xl bg-[#090D0A] border border-[#243629] p-5">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <div className="text-xs text-[#A5AEA5]">Available Balance</div>
                  {loading ? (
                    <div className="h-10 w-48 mt-2 rounded-lg bg-[#151D17] animate-pulse" />
                  ) : (
                    <div
                      className={`mt-1.5 text-3xl sm:text-4xl font-bold font-mono tracking-tight tabular-nums ${
                        currentMonth.unusedPaise < 0
                          ? 'text-rose-400'
                          : noMoneyAddedYet
                            ? 'text-[#F1F5EF]'
                            : 'text-[#42C98A]'
                      }`}
                    >
                      {formatINRPaise(currentMonth.unusedPaise)}
                    </div>
                  )}
                </div>

                {!noMoneyAddedYet && (
                  <button
                    type="button"
                    onClick={openAddMoneyModal}
                    className="cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-[#B8F36B] hover:bg-[#A6E854] text-[#090D0A] transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                    <span>+ Add Monthly Money</span>
                  </button>
                )}
              </div>

              {/* Explicit Empty State when new month has no deposits yet */}
              {noMoneyAddedYet && !loading && (
                <div className="mt-4 pt-4 border-t border-[#1C2A20] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <p className="text-xs sm:text-sm text-[#A5AEA5]">
                    No money added yet. Add your monthly allowance to get started.
                  </p>
                  <button
                    type="button"
                    onClick={openAddMoneyModal}
                    className="cursor-pointer inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-[#B8F36B] hover:bg-[#A6E854] text-[#090D0A] transition-colors shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                    <span>+ Add Monthly Money</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* 3-Tile Current Month Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="rounded-xl bg-[#121B15] border border-[#203025] p-3.5">
              <div className="text-[#A5AEA5] flex items-center gap-1">
                <ArrowDownLeft className="w-3.5 h-3.5 text-[#B8F36B]" />
                <span>Total Money Added</span>
              </div>
              <div className="mt-1.5 text-lg font-bold font-mono text-[#B8F36B] tabular-nums">
                {formatINRPaise(currentMonth.totalReceivedPaise)}
              </div>
              <div className="mt-0.5 text-[11px] text-[#A5AEA5]">
                {currentMonth.depositCount} {currentMonth.depositCount === 1 ? 'deposit' : 'deposits'}
              </div>
            </div>

            <div className="rounded-xl bg-[#121B15] border border-[#203025] p-3.5">
              <div className="text-[#A5AEA5] flex items-center gap-1">
                <ArrowUpRight className="w-3.5 h-3.5 text-[#42C98A]" />
                <span>Total Money Spent</span>
              </div>
              <div className="mt-1.5 text-lg font-bold font-mono text-[#F1F5EF] tabular-nums">
                {formatINRPaise(currentMonth.totalSpentPaise)}
              </div>
              <div className="mt-0.5 text-[11px] text-[#A5AEA5]">
                {currentMonth.expenseCount} {currentMonth.expenseCount === 1 ? 'expense' : 'expenses'}
              </div>
            </div>

            <div className="rounded-xl bg-[#121B15] border border-[#203025] p-3.5">
              <div className="text-[#A5AEA5] flex items-center gap-1">
                <ReceiptText className="w-3.5 h-3.5 text-[#A5AEA5]" />
                <span>Monthly Activity</span>
              </div>
              <div className="mt-1.5 text-lg font-bold font-mono text-[#F1F5EF] tabular-nums">
                {currentMonth.transactionCount}
              </div>
              <div className="mt-0.5 text-[11px] text-[#A5AEA5]">
                total transactions
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Current Month Expenses & Deposits */}
      <section
        aria-label="Current Month Transactions"
        className="rounded-2xl bg-[#151D17] border border-[#243629] p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm sm:text-base font-semibold text-[#F1F5EF]">
              {currentMonth.label} — Allowance &amp; Expenses
            </h2>
            <p className="text-xs text-[#A5AEA5]">
              Automatically synced with your existing Virus expense records
            </p>
          </div>
          {onOpenQuickAction && (
            <button
              type="button"
              onClick={() => onOpenQuickAction('expense', getKolkataDateString())}
              className="cursor-pointer text-xs font-semibold text-[#B8F36B] hover:underline"
            >
              + Add Expense
            </button>
          )}
        </div>

        {currentMonth.deposits.length === 0 && currentMonth.expenses.length === 0 ? (
          <div className="rounded-xl bg-[#121B15] border border-[#203025] p-8 text-center space-y-1.5">
            <ReceiptText className="w-6 h-6 text-[#A5AEA5] mx-auto" />
            <p className="text-sm font-medium text-[#F1F5EF]">No transactions recorded in {currentMonth.label}</p>
            <p className="text-xs text-[#A5AEA5]">
              Add your monthly allowance or log an expense to see live activity here.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Deposits Column */}
            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#B8F36B] px-1">
                Money Added ({currentMonth.deposits.length})
              </div>
              {currentMonth.deposits.length === 0 ? (
                <div className="rounded-xl bg-[#121B15] border border-[#203025] p-4 text-xs text-[#A5AEA5]">
                  No deposits added yet this month.
                </div>
              ) : (
                <div className="space-y-2">
                  {currentMonth.deposits.map((dep) => (
                    <div
                      key={dep.id}
                      className="rounded-xl bg-[#121B15] border border-[#203025] px-3.5 py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-medium text-[#F1F5EF] truncate">
                          {dep.note}
                        </div>
                        <div className="text-[11px] text-[#A5AEA5] font-mono">{dep.date}</div>
                      </div>
                      <span className="font-mono text-xs sm:text-sm font-bold text-[#B8F36B] shrink-0 tabular-nums">
                        +{formatINRPaise(dep.amountPaise)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Expenses Column */}
            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#42C98A] px-1">
                Monthly Expenses ({currentMonth.expenses.length})
              </div>
              {currentMonth.expenses.length === 0 ? (
                <div className="rounded-xl bg-[#121B15] border border-[#203025] p-4 text-xs text-[#A5AEA5]">
                  No expenses logged in {currentMonth.label} yet.
                </div>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                  {currentMonth.expenses.map((exp) => (
                    <div
                      key={exp.id}
                      className="rounded-xl bg-[#121B15] border border-[#203025] px-3.5 py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-medium text-[#F1F5EF] truncate">
                          {exp.description}
                        </div>
                        <div className="text-[11px] text-[#A5AEA5] flex items-center gap-1.5">
                          <span className="font-mono">{exp.date}</span>
                          {exp.categoryName && (
                            <>
                              <span>·</span>
                              <span className="truncate">{exp.categoryName}</span>
                            </>
                          )}
                        </div>
                      </div>
                      <span className="font-mono text-xs sm:text-sm font-bold text-[#F1F5EF] shrink-0 tabular-nums">
                        -{formatINRPaise(exp.amountPaise)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Monthly History */}
      <section
        aria-label="Monthly Allowance History"
        className="rounded-2xl bg-[#151D17] border border-[#243629] p-5 space-y-4"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm sm:text-base font-semibold text-[#F1F5EF] flex items-center gap-2">
              <History className="w-4 h-4 text-[#B8F36B]" />
              <span>Monthly History</span>
            </h2>
            <p className="text-xs text-[#A5AEA5]">
              Select any month to view its complete deposits and expenses
            </p>
          </div>
          <span className="text-xs font-mono text-[#A5AEA5]">{history.length} months</span>
        </div>

        <div className="space-y-2">
          {history.map((m) => (
            <button
              key={m.monthKey}
              type="button"
              onClick={() => setSelectedMonthKey(m.monthKey)}
              className="cursor-pointer w-full text-left rounded-xl bg-[#121B15] hover:bg-[#19261D] border border-[#203025] hover:border-[#2F4736] p-3.5 sm:p-4 transition-colors grid grid-cols-2 sm:grid-cols-12 gap-3 items-center"
            >
              <div className="col-span-2 sm:col-span-3 flex items-center gap-2 min-w-0">
                <span className="text-sm font-semibold text-[#F1F5EF] truncate">{m.label}</span>
                {m.isCurrent && (
                  <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-[#B8F36B]/15 text-[#B8F36B] border border-[#B8F36B]/30 shrink-0">
                    Current
                  </span>
                )}
              </div>

              <div className="sm:col-span-2 text-xs">
                <div className="text-[10px] text-[#A5AEA5]">Received</div>
                <div className="font-mono font-semibold text-[#42C98A] tabular-nums">
                  {formatINRPaise(m.totalReceivedPaise)}
                </div>
              </div>

              <div className="sm:col-span-2 text-xs">
                <div className="text-[10px] text-[#A5AEA5]">Expenses</div>
                <div className="font-mono font-semibold text-[#F1F5EF] tabular-nums">
                  {formatINRPaise(m.totalSpentPaise)}
                </div>
              </div>

              <div className="sm:col-span-3 text-xs">
                <div className="text-[10px] text-[#A5AEA5]">Unused Money</div>
                <div
                  className={`font-mono font-bold tabular-nums ${
                    m.unusedPaise >= 0 ? 'text-[#B8F36B]' : 'text-rose-400'
                  }`}
                >
                  {formatINRPaise(m.unusedPaise)}
                </div>
              </div>

              <div className="sm:col-span-2 flex items-center justify-end gap-2 text-xs text-[#A5AEA5]">
                <span className="font-mono tabular-nums">{m.transactionCount} txns</span>
                <ChevronRight className="w-4 h-4 shrink-0" />
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Add Monthly Money Modal */}
      {addModalOpen && (
        <div
          className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-[#090D0A]/85 backdrop-blur-xs"
          onClick={() => {
            if (!submitting) setAddModalOpen(false);
          }}
          role="dialog"
          aria-modal="true"
          aria-label="Add Monthly Money"
        >
          <div
            className="w-full max-w-md rounded-2xl bg-[#151D17] border border-[#2A3F30] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[#203025] flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#F1F5EF]">Add Monthly Money</h2>
                <p className="text-xs text-[#A5AEA5] mt-0.5">
                  Record pocket money or allowance after receiving it
                </p>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setAddModalOpen(false)}
                className="cursor-pointer p-1.5 rounded-lg text-[#A5AEA5] hover:text-[#F1F5EF] hover:bg-[#121B15]"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmAddMoney} className="p-5 space-y-4">
              {formError && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                  {formError}
                </div>
              )}

              <div className="space-y-1.5">
                <label
                  htmlFor="allowance-amount"
                  className="block text-xs font-semibold text-[#F1F5EF]"
                >
                  Amount (₹) <span className="text-[#B8F36B]">*</span>
                </label>
                <input
                  id="allowance-amount"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="1"
                  required
                  autoFocus
                  value={amountRupees}
                  onChange={(e) => setAmountRupees(e.target.value)}
                  placeholder="11000"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#090D0A] border border-[#243629] text-base font-mono font-bold text-[#F1F5EF] placeholder:text-[#A5AEA5]/40 focus:outline-none focus:border-[#B8F36B]"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="allowance-date"
                  className="block text-xs font-semibold text-[#F1F5EF]"
                >
                  Date
                </label>
                <input
                  id="allowance-date"
                  type="date"
                  required
                  value={depositDate}
                  onChange={(e) => setDepositDate(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#090D0A] border border-[#243629] text-sm font-mono text-[#F1F5EF] focus:outline-none focus:border-[#B8F36B]"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="allowance-note"
                  className="block text-xs font-semibold text-[#F1F5EF]"
                >
                  Note <span className="text-[#A5AEA5] font-normal">(optional)</span>
                </label>
                <input
                  id="allowance-note"
                  type="text"
                  maxLength={200}
                  value={depositNote}
                  onChange={(e) => setDepositNote(e.target.value)}
                  placeholder={`${currentMonth.label} allowance`}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#090D0A] border border-[#243629] text-sm text-[#F1F5EF] placeholder:text-[#A5AEA5]/45 focus:outline-none focus:border-[#B8F36B]"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setAddModalOpen(false)}
                  className="cursor-pointer px-4 py-2 rounded-xl text-xs font-semibold bg-[#121B15] text-[#A5AEA5] hover:text-[#F1F5EF] border border-[#243629]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="cursor-pointer px-5 py-2 rounded-xl text-xs font-bold bg-[#B8F36B] hover:bg-[#A6E854] text-[#090D0A] disabled:opacity-50 transition-colors"
                >
                  {submitting ? 'Saving...' : 'Confirm & Add Money'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Individual Month Details Modal */}
      {selectedMonth && (
        <div
          className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-[#090D0A]/85 backdrop-blur-xs"
          onClick={() => setSelectedMonthKey(null)}
          role="dialog"
          aria-modal="true"
          aria-label={`${selectedMonth.label} details`}
        >
          <div
            className="w-full max-w-2xl rounded-2xl bg-[#151D17] border border-[#2A3F30] shadow-2xl max-h-[86vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[#203025] flex items-center justify-between gap-3 shrink-0">
              <div>
                <h2 className="text-base font-bold text-[#F1F5EF]">{selectedMonth.label}</h2>
                <p className="text-xs text-[#A5AEA5] mt-0.5">
                  {selectedMonth.isCurrent ? 'Active Month' : 'Closed Accounting Period'} ·{' '}
                  {selectedMonth.transactionCount} total transactions
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedMonthKey(null)}
                className="cursor-pointer p-1.5 rounded-lg text-[#A5AEA5] hover:text-[#F1F5EF] hover:bg-[#121B15]"
                aria-label="Close month details"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5">
              <div className="grid grid-cols-3 gap-3 text-xs">
                <div className="rounded-xl bg-[#121B15] border border-[#203025] p-3">
                  <div className="text-[#A5AEA5]">Total Received</div>
                  <div className="mt-1 text-base font-bold font-mono text-[#42C98A] tabular-nums">
                    {formatINRPaise(selectedMonth.totalReceivedPaise)}
                  </div>
                </div>
                <div className="rounded-xl bg-[#121B15] border border-[#203025] p-3">
                  <div className="text-[#A5AEA5]">Total Expenses</div>
                  <div className="mt-1 text-base font-bold font-mono text-[#F1F5EF] tabular-nums">
                    {formatINRPaise(selectedMonth.totalSpentPaise)}
                  </div>
                </div>
                <div className="rounded-xl bg-[#090D0A] border border-[#243629] p-3">
                  <div className="text-[#A5AEA5]">Unused Money</div>
                  <div
                    className={`mt-1 text-base font-bold font-mono tabular-nums ${
                      selectedMonth.unusedPaise >= 0 ? 'text-[#B8F36B]' : 'text-rose-400'
                    }`}
                  >
                    {formatINRPaise(selectedMonth.unusedPaise)}
                  </div>
                </div>
              </div>

              {/* Month Deposits */}
              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#B8F36B]">
                  Allowance Deposits ({selectedMonth.deposits.length})
                </h3>
                {selectedMonth.deposits.length === 0 ? (
                  <p className="text-xs text-[#A5AEA5] rounded-xl bg-[#121B15] border border-[#203025] p-3">
                    No allowance deposits recorded for {selectedMonth.label}.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {selectedMonth.deposits.map((dep) => (
                      <div
                        key={dep.id}
                        className="rounded-xl bg-[#121B15] border border-[#203025] px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-[#F1F5EF] truncate">{dep.note}</div>
                          <div className="text-[11px] font-mono text-[#A5AEA5]">{dep.date}</div>
                        </div>
                        <span className="font-mono font-bold text-[#B8F36B] shrink-0 tabular-nums">
                          +{formatINRPaise(dep.amountPaise)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Month Expenses */}
              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#42C98A]">
                  Expenses ({selectedMonth.expenses.length})
                </h3>
                {selectedMonth.expenses.length === 0 ? (
                  <p className="text-xs text-[#A5AEA5] rounded-xl bg-[#121B15] border border-[#203025] p-3">
                    No expenses recorded for {selectedMonth.label}.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {selectedMonth.expenses.map((exp) => (
                      <div
                        key={exp.id}
                        className="rounded-xl bg-[#121B15] border border-[#203025] px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-[#F1F5EF] truncate">{exp.description}</div>
                          <div className="text-[11px] text-[#A5AEA5] flex items-center gap-1.5">
                            <span className="font-mono">{exp.date}</span>
                            {exp.categoryName && (
                              <>
                                <span>·</span>
                                <span className="truncate">{exp.categoryName}</span>
                              </>
                            )}
                          </div>
                        </div>
                        <span className="font-mono font-bold text-[#F1F5EF] shrink-0 tabular-nums">
                          -{formatINRPaise(exp.amountPaise)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default MonthlyAllowanceView;
