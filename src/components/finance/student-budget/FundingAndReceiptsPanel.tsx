import React, { useMemo, useState } from 'react';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput } from '../../ui/ThemePrimitives.tsx';
import { formatCurrency } from '../../../lib/currency.ts';
import { allocateReceiptToPeriods } from '../../../lib/studentBudgetEngine.ts';
import type { CurrencyCode } from '../../../types/index.ts';
import type {
  FundingPlan,
  FundingReceipt,
  OneTimeExpenseItem,
  StudentAllocationMode,
  StudentFixedCommitment,
  StudentFundingCadence,
} from '../../../types/studentBudget.ts';

interface Props {
  studentId: string;
  currencyCode: CurrencyCode;
  activePlan: FundingPlan | null;
  receipts: FundingReceipt[];
  commitments?: StudentFixedCommitment[];
  defaultMonthKey: string;
  defaultDate: string;
  onCreatePlan: (payload: {
    cadence: StudentFundingCadence;
    coverageMonths: number;
    plannedMonthlyAmountMinor: number;
    currencyCode: CurrencyCode;
    effectiveFromMonth: string;
    expectedNextReceiptDate?: string | null;
    allocationMode: StudentAllocationMode;
  }) => Promise<void>;
  onRecordReceipt: (payload: {
    planId?: string | null;
    receivedAmountMinor: number;
    oneTimeExpensesMinor?: number;
    oneTimeItems?: OneTimeExpenseItem[];
    currencyCode: CurrencyCode;
    receivedDate: string;
    coverageStartMonth: string;
    coverageMonths: number;
    allocationMode: StudentAllocationMode;
    allocations?: Array<{ monthKey: string; amountMinor: number }>;
    sourceLabel?: string;
    note?: string;
  }) => Promise<void>;
  onReverseReceipt?: (receiptId: string, reason: string) => Promise<void>;
  onCreateCommitment?: (payload: {
    title: string;
    categoryName: string;
    amountMinor: number;
    currencyCode: CurrencyCode;
    kind: 'one_time' | 'recurring';
    dueDate: string;
  }) => Promise<void>;
  onPayCommitment?: (commitmentId: string, paidDate: string) => Promise<void>;
  onDeleteCommitment?: (commitmentId: string, scope?: 'single' | 'series') => Promise<void>;
}

const CADENCE_DEFAULT_MONTHS: Record<Exclude<StudentFundingCadence, 'custom'>, number> = {
  monthly: 1,
  quarterly: 3,
  half_yearly: 6,
  yearly: 12,
};

export const FundingAndReceiptsPanel: React.FC<Props> = ({
  currencyCode,
  activePlan,
  receipts,
  commitments = [],
  defaultMonthKey,
  defaultDate,
  onCreatePlan,
  onRecordReceipt,
  onReverseReceipt,
  onCreateCommitment,
  onPayCommitment,
  onDeleteCommitment,
}) => {
  const [cmtTitle, setCmtTitle] = useState('');
  const [cmtCategory, setCmtCategory] = useState('College Fees');
  const [cmtAmount, setCmtAmount] = useState('');
  const [cmtKind, setCmtKind] = useState<'one_time' | 'recurring'>('one_time');
  const [cmtDueDate, setCmtDueDate] = useState(defaultDate);
  const [savingCmt, setSavingCmt] = useState(false);
  const [cadence, setCadence] = useState<StudentFundingCadence>(activePlan?.cadence ?? 'quarterly');
  const [customMonths, setCustomMonths] = useState<number>(activePlan?.coverageMonths ?? 3);
  const [plannedMonthlyRupees, setPlannedMonthlyRupees] = useState<string>(
    activePlan ? String(activePlan.plannedMonthlyAmountMinor / 100) : '10000'
  );
  const [expectedDate, setExpectedDate] = useState<string>(activePlan?.expectedNextReceiptDate ?? defaultDate);
  const [savingPlan, setSavingPlan] = useState(false);

  const [rcptAmount, setRcptAmount] = useState<string>(
    activePlan ? String((activePlan.plannedMonthlyAmountMinor * activePlan.coverageMonths) / 100) : '99200'
  );
  const [rcptDate, setRcptDate] = useState<string>(defaultDate);
  const [rcptStartMonth, setRcptStartMonth] = useState<string>(defaultMonthKey);
  const [rcptMonths, setRcptMonths] = useState<number>(activePlan?.coverageMonths ?? 3);
  const [rcptSource, setRcptSource] = useState<string>('Family');
  const [rcptNote, setRcptNote] = useState<string>('');
  const [oneTimeDrafts, setOneTimeDrafts] = useState<Array<{ categoryName: string; description: string; amountRupees: string }>>([]);
  const [savingRcpt, setSavingRcpt] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const coverageMonths = cadence === 'custom' ? Math.max(1, Math.min(24, customMonths)) : CADENCE_DEFAULT_MONTHS[cadence];

  const parsedOneTimeItems = useMemo<OneTimeExpenseItem[]>(() => {
    return oneTimeDrafts
      .map((row) => ({
        categoryName: row.categoryName.trim() || 'One-Time Fee',
        description: row.description.trim() || row.categoryName.trim() || 'One-time deduction',
        amountMinor: Math.round(Number(row.amountRupees) * 100),
      }))
      .filter((item) => Number.isSafeInteger(item.amountMinor) && item.amountMinor > 0);
  }, [oneTimeDrafts]);

  const oneTimeTotalMinor = useMemo(
    () => parsedOneTimeItems.reduce((sum, item) => sum + item.amountMinor, 0),
    [parsedOneTimeItems]
  );

  const preview = useMemo(() => {
    const minor = Math.round(Number(rcptAmount) * 100);
    if (!Number.isFinite(minor) || minor <= 0 || oneTimeTotalMinor > minor) return null;
    try {
      return allocateReceiptToPeriods({
        receivedAmountMinor: minor,
        oneTimeExpensesMinor: oneTimeTotalMinor,
        coverageStartMonth: rcptStartMonth,
        coverageMonths: rcptMonths,
        allocationMode: 'equal',
      });
    } catch {
      return null;
    }
  }, [rcptAmount, oneTimeTotalMinor, rcptStartMonth, rcptMonths]);

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg(null);
    const minor = Math.round(Number(plannedMonthlyRupees) * 100);
    if (!Number.isSafeInteger(minor) || minor <= 0) {
      setErrMsg('Planned monthly amount must be positive.');
      return;
    }
    setSavingPlan(true);
    try {
      await onCreatePlan({
        cadence,
        coverageMonths,
        plannedMonthlyAmountMinor: minor,
        currencyCode,
        effectiveFromMonth: defaultMonthKey,
        expectedNextReceiptDate: expectedDate || null,
        allocationMode: 'equal',
      });
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to save funding plan');
    } finally {
      setSavingPlan(false);
    }
  };

  const handleSaveReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg(null);
    const minor = Math.round(Number(rcptAmount) * 100);
    if (!Number.isSafeInteger(minor) || minor <= 0) {
      setErrMsg('Received amount must be positive.');
      return;
    }
    if (oneTimeTotalMinor > minor) {
      setErrMsg('One-time expenses cannot exceed total money received.');
      return;
    }
    setSavingRcpt(true);
    try {
      await onRecordReceipt({
        planId: activePlan?.id ?? null,
        receivedAmountMinor: minor,
        oneTimeExpensesMinor: oneTimeTotalMinor,
        oneTimeItems: parsedOneTimeItems.length > 0 ? parsedOneTimeItems : undefined,
        currencyCode,
        receivedDate: rcptDate,
        coverageStartMonth: rcptStartMonth,
        coverageMonths: rcptMonths,
        allocationMode: 'equal',
        sourceLabel: rcptSource.trim() || undefined,
        note: rcptNote.trim() || undefined,
      });
      setRcptNote('');
      setOneTimeDrafts([]);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to record receipt');
    } finally {
      setSavingRcpt(false);
    }
  };

  return (
    <div className="space-y-4">
      {errMsg && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-400">
          {errMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ThemeCard className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">Funding Plan (Forecast Only)</h4>
            <ThemeBadge tone="neutral">Expected schedule ≠ cash</ThemeBadge>
          </div>
          <form onSubmit={handleSavePlan} className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-[var(--ff-text-secondary)]">
                Cadence
                <select
                  value={cadence}
                  onChange={(e) => {
                    const next = e.target.value as StudentFundingCadence;
                    setCadence(next);
                    if (next !== 'custom') setRcptMonths(CADENCE_DEFAULT_MONTHS[next]);
                  }}
                  className="mt-1 w-full rounded-lg bg-[var(--ff-surface-input)] border border-[var(--ff-border-color)] px-2.5 py-2 text-xs text-[var(--ff-text-primary)]"
                >
                  <option value="monthly">Monthly (1 mo)</option>
                  <option value="quarterly">Quarterly (3 mo)</option>
                  <option value="half_yearly">Half-Yearly (6 mo)</option>
                  <option value="yearly">Yearly (12 mo)</option>
                  <option value="custom">Custom Months</option>
                </select>
              </label>
              {cadence === 'custom' && (
                <label className="text-xs text-[var(--ff-text-secondary)]">
                  Months (1–24)
                  <ThemeInput
                    type="number"
                    min={1}
                    max={24}
                    value={customMonths}
                    onChange={(e) => setCustomMonths(Number(e.target.value))}
                  />
                </label>
              )}
              <label className="text-xs text-[var(--ff-text-secondary)]">
                Planned Monthly ({currencyCode})
                <ThemeInput
                  type="number"
                  step="0.01"
                  value={plannedMonthlyRupees}
                  onChange={(e) => setPlannedMonthlyRupees(e.target.value)}
                />
              </label>
              <label className="text-xs text-[var(--ff-text-secondary)]">
                Expected Next Receipt Date
                <ThemeInput
                  type="date"
                  value={expectedDate}
                  onChange={(e) => setExpectedDate(e.target.value)}
                />
              </label>
            </div>
            <ThemeButton type="submit" variant="secondary" size="sm" disabled={savingPlan}>
              {savingPlan ? 'Saving Plan...' : 'Save Funding Plan'}
            </ThemeButton>
          </form>
        </ThemeCard>

        <ThemeCard className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">Record Money Received</h4>
            <ThemeBadge tone="accent">Actual Cash Receipt</ThemeBadge>
          </div>
          <form onSubmit={handleSaveReceipt} className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-[var(--ff-text-secondary)]">
                Received Amount ({currencyCode})
                <ThemeInput
                  type="number"
                  step="0.01"
                  value={rcptAmount}
                  onChange={(e) => setRcptAmount(e.target.value)}
                />
              </label>
              <label className="text-xs text-[var(--ff-text-secondary)]">
                Received Date
                <ThemeInput
                  type="date"
                  value={rcptDate}
                  onChange={(e) => setRcptDate(e.target.value)}
                />
              </label>
              <label className="text-xs text-[var(--ff-text-secondary)]">
                Coverage Start Month
                <ThemeInput
                  type="month"
                  value={rcptStartMonth}
                  onChange={(e) => setRcptStartMonth(e.target.value)}
                />
              </label>
              <label className="text-xs text-[var(--ff-text-secondary)]">
                Coverage Months
                <ThemeInput
                  type="number"
                  min={1}
                  max={24}
                  value={rcptMonths}
                  onChange={(e) => setRcptMonths(Number(e.target.value))}
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-[var(--ff-text-secondary)]">
                Funding Source
                <select
                  value={rcptSource}
                  onChange={(e) => setRcptSource(e.target.value)}
                  className="mt-1 w-full rounded-lg bg-[var(--ff-surface-input)] border border-[var(--ff-border-color)] px-2.5 py-2 text-xs text-[var(--ff-text-primary)]"
                >
                  <option value="Family">Family</option>
                  <option value="Scholarship">Scholarship</option>
                  <option value="Personal Income">Personal Income</option>
                  <option value="Other">Other</option>
                </select>
              </label>
              <label className="text-xs text-[var(--ff-text-secondary)]">
                Optional Note
                <ThemeInput
                  placeholder="Optional note"
                  value={rcptNote}
                  onChange={(e) => setRcptNote(e.target.value)}
                />
              </label>
            </div>

            <div className="space-y-2 pt-1 border-t border-[var(--ff-border-color)]">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--ff-text-primary)]">
                  One-Time Expenses (Deducted Before Monthly Split)
                </span>
                <ThemeButton
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    setOneTimeDrafts((prev) => [
                      ...prev,
                      { categoryName: 'College fee', description: 'College fee', amountRupees: '' },
                    ])
                  }
                >
                  + Add One-Time Fee
                </ThemeButton>
              </div>
              {oneTimeDrafts.map((row, idx) => (
                <div key={idx} className="grid grid-cols-3 gap-2 items-center">
                  <ThemeInput
                    placeholder="Category (e.g. College fee)"
                    value={row.categoryName}
                    onChange={(e) =>
                      setOneTimeDrafts((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, categoryName: e.target.value, description: e.target.value } : r))
                      )
                    }
                  />
                  <ThemeInput
                    type="number"
                    step="0.01"
                    placeholder={`Amount (${currencyCode})`}
                    value={row.amountRupees}
                    onChange={(e) =>
                      setOneTimeDrafts((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, amountRupees: e.target.value } : r))
                      )
                    }
                  />
                  <ThemeButton
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => setOneTimeDrafts((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    Remove
                  </ThemeButton>
                </div>
              ))}
            </div>

            {preview && (
              <div className="p-2.5 rounded-xl bg-[var(--ff-surface-elevated)] border border-[var(--ff-border-color)] text-xs space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-[var(--ff-text-primary)]">
                  <span>
                    Available Budget: {formatCurrency(preview.availableBudgetMinor, currencyCode)}
                    {oneTimeTotalMinor > 0 ? ` (after ${formatCurrency(oneTimeTotalMinor, currencyCode)} one-time)` : ''}
                  </span>
                  <span className="text-cyan-400">
                    Auto Monthly: {formatCurrency(preview.allocations[0]?.amountMinor ?? 0, currencyCode)}/mo × {preview.allocations.length}m
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {preview.allocations.map((a, idx) => (
                    <span
                      key={a.monthKey}
                      className="px-2 py-0.5 rounded bg-[var(--ff-surface-base)] border border-[var(--ff-border-color)]"
                    >
                      {a.monthKey}: {formatCurrency(a.amountMinor, currencyCode)}{' '}
                      {idx === 0 ? '(Start)' : '(Auto)'}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <ThemeButton type="submit" variant="primary" size="sm" disabled={savingRcpt}>
              {savingRcpt ? 'Recording...' : 'Confirm & Auto-Generate Monthly Budget'}
            </ThemeButton>
          </form>
        </ThemeCard>
      </div>

      <ThemeCard className="p-4 space-y-2">
        <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">Recorded Actual Receipts ({receipts.length})</h4>
        {receipts.length === 0 ? (
          <p className="text-xs text-[var(--ff-text-muted)]">No actual receipts recorded yet.</p>
        ) : (
          <div className="space-y-1.5">
            {receipts.map((r) => (
              <div
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-[var(--ff-surface-elevated)] text-xs"
              >
                <div className={r.reversedAt ? 'line-through opacity-60' : ''}>
                  <span className="font-semibold text-[var(--ff-text-primary)]">
                    {formatCurrency(r.receivedAmountMinor, r.currencyCode)}
                  </span>{' '}
                  on {r.receivedDate} · covers {r.coverageStartMonth} ({r.coverageMonths}m)
                  {r.sourceLabel ? ` · ${r.sourceLabel}` : ''}
                  {(r.oneTimeExpensesMinor ?? 0) > 0
                    ? ` · One-time: ${formatCurrency(r.oneTimeExpensesMinor ?? 0, r.currencyCode)} · Available: ${formatCurrency(r.availableBudgetMinor ?? r.receivedAmountMinor, r.currencyCode)}`
                    : ''}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="text-[var(--ff-text-secondary)]">
                    {r.allocations.map((a) => `${a.monthKey}: ${formatCurrency(a.amountMinor, r.currencyCode)}`).join(' · ')}
                  </div>
                  {r.reversedAt ? (
                    <ThemeBadge tone="neutral">Reversed</ThemeBadge>
                  ) : (
                    onReverseReceipt && (
                      <ThemeButton
                        size="xs"
                        variant="ghost"
                        onClick={() => void onReverseReceipt(r.id, 'Owner reversal')}
                      >
                        Reverse
                      </ThemeButton>
                    )
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </ThemeCard>

      {onCreateCommitment && (
        <ThemeCard className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
                Fixed Commitments (Fees, Hostel, Tuition &amp; Bills)
              </h4>
              <p className="text-xs text-[var(--ff-text-secondary)]">
                Unpaid commitments reserve funds from your discretionary balance without counting as already spent until marked paid.
              </p>
            </div>
            <ThemeBadge tone="warning">
              Unpaid: {formatCurrency(commitments.filter((c) => c.status === 'unpaid').reduce((s, c) => s + c.amountMinor, 0), currencyCode)}
            </ThemeBadge>
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setErrMsg(null);
              const minor = Math.round(Number(cmtAmount) * 100);
              if (!cmtTitle.trim() || !Number.isSafeInteger(minor) || minor <= 0) {
                setErrMsg('Commitment title and positive amount are required.');
                return;
              }
              setSavingCmt(true);
              try {
                await onCreateCommitment({
                  title: cmtTitle.trim(),
                  categoryName: cmtCategory,
                  amountMinor: minor,
                  currencyCode,
                  kind: cmtKind,
                  dueDate: cmtDueDate,
                });
                setCmtTitle('');
                setCmtAmount('');
              } catch (err) {
                setErrMsg(err instanceof Error ? err.message : 'Failed to add commitment');
              } finally {
                setSavingCmt(false);
              }
            }}
            className="grid grid-cols-1 sm:grid-cols-6 gap-2"
          >
            <ThemeInput
              placeholder="Title (e.g. Hostel Fee)"
              value={cmtTitle}
              onChange={(e) => setCmtTitle(e.target.value)}
            />
            <select
              value={cmtCategory}
              onChange={(e) => setCmtCategory(e.target.value)}
              className="rounded-lg bg-[var(--ff-surface-input)] border border-[var(--ff-border-color)] px-2.5 py-2 text-xs text-[var(--ff-text-primary)]"
            >
              <option value="College Fees">College Fees</option>
              <option value="Hostel & Rent">Hostel &amp; Rent</option>
              <option value="Tuition">Tuition</option>
              <option value="Utilities">Electricity / Water</option>
              <option value="Internet & Mobile">Internet &amp; Mobile</option>
              <option value="Other">Other</option>
            </select>
            <ThemeInput
              type="number"
              step="0.01"
              placeholder={`Amount (${currencyCode})`}
              value={cmtAmount}
              onChange={(e) => setCmtAmount(e.target.value)}
            />
            <select
              value={cmtKind}
              onChange={(e) => setCmtKind(e.target.value as 'one_time' | 'recurring')}
              className="rounded-lg bg-[var(--ff-surface-input)] border border-[var(--ff-border-color)] px-2.5 py-2 text-xs text-[var(--ff-text-primary)]"
            >
              <option value="one_time">One-Time</option>
              <option value="recurring">Recurring</option>
            </select>
            <ThemeInput type="date" value={cmtDueDate} onChange={(e) => setCmtDueDate(e.target.value)} />
            <ThemeButton type="submit" variant="primary" size="sm" disabled={savingCmt}>
              {savingCmt ? 'Adding...' : 'Add Commitment'}
            </ThemeButton>
          </form>

          {commitments.length === 0 ? (
            <div className="text-xs text-[var(--ff-text-secondary)]">No fixed commitments added yet.</div>
          ) : (
            <div className="space-y-1.5">
              {commitments.map((c) => (
                <div
                  key={c.id}
                  className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-[var(--ff-surface-elevated)] text-xs"
                >
                  <div>
                    <span className="font-semibold text-[var(--ff-text-primary)]">{c.title}</span>{' '}
                    ({c.categoryName}) · {formatCurrency(c.amountMinor, c.currencyCode)} · Due {c.dueDate}{' '}
                    <ThemeBadge tone={c.status === 'paid' ? 'success' : 'warning'}>{c.status}</ThemeBadge>
                  </div>
                  {c.status === 'unpaid' && (
                    <div className="flex gap-1.5">
                      {onPayCommitment && (
                        <ThemeButton
                          size="sm"
                          variant="primary"
                          onClick={() => void onPayCommitment(c.id, defaultDate)}
                        >
                          Mark Paid
                        </ThemeButton>
                      )}
                      {onDeleteCommitment && c.kind === 'recurring' ? (
                        <>
                          <ThemeButton
                            size="sm"
                            variant="secondary"
                            onClick={() => void onDeleteCommitment(c.id, 'single')}
                          >
                            Remove this month
                          </ThemeButton>
                          <ThemeButton
                            size="sm"
                            variant="secondary"
                            onClick={() => void onDeleteCommitment(c.id, 'series')}
                          >
                            Stop series
                          </ThemeButton>
                        </>
                      ) : onDeleteCommitment ? (
                        <ThemeButton
                          size="sm"
                          variant="secondary"
                          onClick={() => void onDeleteCommitment(c.id, 'single')}
                        >
                          Remove
                        </ThemeButton>
                      ) : null}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </ThemeCard>
      )}
    </div>
  );
};
