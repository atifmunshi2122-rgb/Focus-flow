import React, { useState, useEffect, useMemo } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useApp } from '../../context/AppContext.tsx';
import { api } from '../../lib/api.ts';
import { BudgetEnvelope, ExpenseCategory } from '../../types/index.ts';
import { DEFAULT_TIMEZONE, getTodayDateString } from '../../lib/dateTime.ts';
import { formatCurrency, toPaise, toMajorCurrency } from '../../lib/currency.ts';
import { ThemeCard, ThemeButton, ThemeInput } from '../ui/ThemePrimitives.tsx';
import { AnimatedProgressBar, SkeletonList, useMotionPreferences } from '../ui/MotionPrimitives.tsx';
import { syncCoordinator } from '../../lib/syncCoordinator.ts';
import { getSpringTransition, MOTION_DURATION } from '../../theme/motionTokens.ts';
import {
  Wallet,
  Plus,
  ArrowRightLeft,
  Trash2,
  Edit2,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  Sparkles,
} from 'lucide-react';
import { UniversalSheetImportModal } from '../common/UniversalSheetImportModal.tsx';

const ENVELOPE_COLORS = [
  '#6366f1', '#0ea5e9', '#10b981', '#f59e0b',
  '#ec4899', '#8b5cf6', '#14b8a6', '#f97316',
];

export const EnvelopeBudgetManager: React.FC = () => {
  const { currency, settings, showToast, refreshKey, triggerRefresh, confirmAction } = useApp();
  const { intensity, isDisabled } = useMotionPreferences();
  const tz = settings?.timezone || DEFAULT_TIMEZONE;
  const todayStr = useMemo(() => getTodayDateString(tz), [tz]);
  const currentMonthKey = useMemo(() => todayStr.slice(0, 7), [todayStr]);

  const [selectedMonth, setSelectedMonth] = useState(currentMonthKey);
  const [envelopes, setEnvelopes] = useState<BudgetEnvelope[]>([]);
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);
  const [loading, setLoading] = useState(true);

  // Modal states
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [sheetImportOpen, setSheetImportOpen] = useState(false);
  const [editingEnvelope, setEditingEnvelope] = useState<BudgetEnvelope | null>(null);
  const [formName, setFormName] = useState('');
  const [formCategoryId, setFormCategoryId] = useState('');
  const [formAllocated, setFormAllocated] = useState('');
  const [formColor, setFormColor] = useState(ENVELOPE_COLORS[0]);

  // Transfer modal state
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [transferFromId, setTransferFromId] = useState('');
  const [transferToId, setTransferToId] = useState('');
  const [transferAmount, setTransferAmount] = useState('');
  const [savingEnvelope, setSavingEnvelope] = useState(false);
  const [transferring, setTransferring] = useState(false);

  // Allowance Auto-Split Blueprint modal state (50 / 30 / 20 default)
  const [blueprintOpen, setBlueprintOpen] = useState(false);
  const [blueprintAmount, setBlueprintAmount] = useState('10000');
  const [needsPct, setNeedsPct] = useState(50);
  const [wantsPct, setWantsPct] = useState(30);
  const [savingsPct, setSavingsPct] = useState(20);
  const [applyingBlueprint, setApplyingBlueprint] = useState(false);

  const handleApplyBlueprint = async (e: React.FormEvent) => {
    e.preventDefault();
    const totalRupees = Number(blueprintAmount);
    if (!Number.isFinite(totalRupees) || totalRupees <= 0) {
      showToast('Enter a valid allowance / income amount', 'error');
      return;
    }
    const pctSum = needsPct + wantsPct + savingsPct;
    if (pctSum !== 100) {
      showToast(`Blueprint ratios must add up to 100% (currently ${pctSum}%)`, 'error');
      return;
    }
    setApplyingBlueprint(true);
    try {
      const totalPaise = toPaise(totalRupees);
      const needsPaise = Math.round((totalPaise * needsPct) / 100);
      const wantsPaise = Math.round((totalPaise * wantsPct) / 100);
      const savingsPaise = Math.max(0, totalPaise - needsPaise - wantsPaise);

      const upsertEnvelope = async (name: string, allocatedPaise: number, color: string) => {
        if (allocatedPaise <= 0) return;
        const existing = envelopes.find((env) => env.name.toLowerCase() === name.toLowerCase());
        if (existing) {
          await api.updateEnvelope(existing.id, {
            allocatedPaise: existing.allocatedPaise + allocatedPaise,
          });
        } else {
          await api.createEnvelope({
            name,
            allocatedPaise,
            monthKey: selectedMonth,
            color,
          });
        }
      };

      await Promise.all([
        upsertEnvelope('Needs (Essentials)', needsPaise, '#0ea5e9'),
        upsertEnvelope('Wants (Lifestyle)', wantsPaise, '#f59e0b'),
      ]);

      if (savingsPaise > 0) {
        const goals = await api.getSavingsGoals().catch(() => []);
        const vaultGoal = goals.find((g) => /vault|emergency|blueprint/i.test(g.title));
        if (vaultGoal) {
          await api.updateSavingsGoal(vaultGoal.id, {
            savedPaise: vaultGoal.savedPaise + savingsPaise,
          });
        } else {
          await api.createSavingsGoal({
            title: 'Vault & Emergency Blueprint',
            targetPaise: Math.max(savingsPaise * 5, toPaise(50000)),
            savedPaise: savingsPaise,
            targetDate: `${selectedMonth}-28`,
            color: '#10b981',
          });
        }
      }

      setBlueprintOpen(false);
      triggerRefresh();
      showToast(
        `Applied ${needsPct}/${wantsPct}/${savingsPct} Blueprint for ${formatCurrency(totalPaise, currency)}`,
        'success'
      );
    } catch {
      showToast('Could not apply Auto-Split Blueprint right now', 'error');
    } finally {
      setApplyingBlueprint(false);
    }
  };

  useEffect(() => {
    let isMounted = true;
    setLoading(true);

    Promise.all([api.getEnvelopes(selectedMonth), api.getCategories()])
      .then(([envs, cats]) => {
        if (!isMounted) return;
        setEnvelopes(envs);
        setCategories(cats);
      })
      .catch((err) => {
        if (isMounted) showToast('Failed to load envelope budgets', 'error');
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [selectedMonth, refreshKey, showToast]);

  const openCreateModal = () => {
    setEditingEnvelope(null);
    setFormName('');
    setFormCategoryId('');
    setFormAllocated('');
    setFormColor(ENVELOPE_COLORS[Math.floor(Math.random() * ENVELOPE_COLORS.length)]);
    setIsModalOpen(true);
  };

  const openEditModal = (env: BudgetEnvelope) => {
    setEditingEnvelope(env);
    setFormName(env.name);
    setFormCategoryId(env.categoryId || '');
    setFormAllocated(String(toMajorCurrency(env.allocatedPaise)));
    setFormColor(env.color || ENVELOPE_COLORS[0]);
    setIsModalOpen(true);
  };

  const openTransferModal = (fromEnvelopeId?: string) => {
    setTransferFromId(fromEnvelopeId || (envelopes[0]?.id || ''));
    setTransferToId(envelopes.find((e) => e.id !== fromEnvelopeId)?.id || '');
    setTransferAmount('');
    setIsTransferModalOpen(true);
  };

  const buildBudgetSheetRow = (env: BudgetEnvelope) => {
    const spent = env.spentPaise || 0;
    const rem = env.allocatedPaise - spent;
    const pct = env.allocatedPaise > 0 ? Math.round((spent / env.allocatedPaise) * 100) : 0;
    const health = spent > env.allocatedPaise ? 'OVERSPENT' : pct >= 85 ? 'WARNING' : 'ON_TRACK';
    return [
      env.id,
      env.name,
      env.allocatedPaise / 100,
      spent / 100,
      rem / 100,
      pct,
      health,
    ];
  };

  const handleSaveEnvelope = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingEnvelope) return;
    if (!formName.trim()) {
      showToast('Please enter an envelope name', 'error');
      return;
    }

    const rawAlloc = Number(formAllocated);
    if (!Number.isFinite(rawAlloc) || rawAlloc < 0 || String(formAllocated).trim() === '') {
      showToast('Allocated budget must be a valid non-negative number', 'error');
      return;
    }
    const allocatedPaise = toPaise(rawAlloc);

    setSavingEnvelope(true);
    try {
      if (editingEnvelope) {
        const updated = await api.updateEnvelope(editingEnvelope.id, {
          name: formName.trim(),
          categoryId: formCategoryId || null,
          allocatedPaise,
          color: formColor,
          monthKey: selectedMonth,
        });
        void syncCoordinator
          .syncMutation('Budgets', buildBudgetSheetRow(updated), 'update', `Budgets_update_${updated.id}`)
          .catch(() => {});
        showToast('Envelope budget updated', 'success');
      } else {
        const created = await api.createEnvelope({
          name: formName.trim(),
          categoryId: formCategoryId || null,
          allocatedPaise,
          color: formColor,
          monthKey: selectedMonth,
        });
        void syncCoordinator
          .syncMutation('Budgets', buildBudgetSheetRow(created), 'append', `Budgets_append_${created.id}`)
          .catch(() => {});
        showToast('New budget envelope created', 'success');
      }
      setIsModalOpen(false);
      triggerRefresh();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to save envelope';
      showToast(msg, 'error');
    } finally {
      setSavingEnvelope(false);
    }
  };

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (transferring) return;
    if (!transferFromId || !transferToId) {
      showToast('Please select source and destination envelopes', 'error');
      return;
    }
    if (transferFromId === transferToId) {
      showToast('Cannot transfer to the same envelope', 'error');
      return;
    }

    const amountPaise = toPaise(transferAmount);
    if (amountPaise <= 0) {
      showToast('Please enter a valid positive transfer amount', 'error');
      return;
    }

    const source = envelopes.find((e) => e.id === transferFromId);
    const dest = envelopes.find((e) => e.id === transferToId);
    const availablePaise = source
      ? Math.max(0, source.allocatedPaise - Math.max(0, source.spentPaise || 0))
      : 0;
    if (!source || availablePaise < amountPaise) {
      showToast('Source envelope has insufficient available funds', 'error');
      return;
    }

    setTransferring(true);
    try {
      await api.transferEnvelopeFunds(transferFromId, transferToId, amountPaise);
      const updatedSource: BudgetEnvelope = { ...source, allocatedPaise: source.allocatedPaise - amountPaise };
      void syncCoordinator
        .syncMutation('Budgets', buildBudgetSheetRow(updatedSource), 'update', `Budgets_update_${updatedSource.id}_${Date.now()}`)
        .catch(() => {});
      if (dest) {
        const updatedDest: BudgetEnvelope = { ...dest, allocatedPaise: dest.allocatedPaise + amountPaise };
        void syncCoordinator
          .syncMutation('Budgets', buildBudgetSheetRow(updatedDest), 'update', `Budgets_update_${updatedDest.id}_${Date.now()}`)
          .catch(() => {});
      }
      showToast(
        `Transferred ${formatCurrency(amountPaise, currency)} between envelopes`,
        'success'
      );
      setIsTransferModalOpen(false);
      triggerRefresh();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Transfer failed';
      showToast(msg, 'error');
    } finally {
      setTransferring(false);
    }
  };

  const handleDelete = async (env: BudgetEnvelope) => {
    const confirmed = await confirmAction({
      title: 'Delete Budget Envelope',
      message: 'Move this budget envelope to Trash? You can restore it later from the Trash Bin.',
      itemLabel: `${env.name} · ${formatCurrency(env.allocatedPaise, currency)} (${env.monthKey})`,
      confirmLabel: 'Move to Trash',
      tone: 'danger',
    });
    if (!confirmed) return;
    try {
      await api.deleteEnvelope(env.id);
      void syncCoordinator
        .syncMutation('Budgets', [env.id], 'delete', `Budgets_delete_${env.id}`)
        .catch(() => {});
      showToast('Envelope moved to trash', 'info');
      triggerRefresh();
    } catch {
      showToast('Failed to delete envelope', 'error');
    }
  };

  // Month navigation
  const handlePrevMonth = () => {
    const [yStr, mStr] = selectedMonth.split('-');
    let y = parseInt(yStr, 10);
    let m = parseInt(mStr, 10) - 1;
    if (m === 0) {
      m = 12;
      y -= 1;
    }
    setSelectedMonth(`${y}-${String(m).padStart(2, '0')}`);
  };

  const handleNextMonth = () => {
    const [yStr, mStr] = selectedMonth.split('-');
    let y = parseInt(yStr, 10);
    let m = parseInt(mStr, 10) + 1;
    if (m === 13) {
      m = 1;
      y += 1;
    }
    setSelectedMonth(`${y}-${String(m).padStart(2, '0')}`);
  };

  // Totals
  const totalAllocatedPaise = envelopes.reduce((sum, e) => sum + e.allocatedPaise, 0);
  const totalSpentPaise = envelopes.reduce((sum, e) => sum + (e.spentPaise || 0), 0);
  const totalRemainingPaise = totalAllocatedPaise - totalSpentPaise;
  const overallPercentage =
    totalAllocatedPaise > 0 ? Math.min(100, Math.round((totalSpentPaise / totalAllocatedPaise) * 100)) : 0;

  return (
    <div className="flex flex-col gap-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div
            className="w-10 h-10 flex items-center justify-center rounded-xl"
            style={{ backgroundColor: 'var(--ff-accent-soft)', color: 'var(--ff-accent-text)' }}
          >
            <Wallet className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-[var(--ff-text-primary)]">
              Envelope Budgeting
            </h1>
            <p className="text-xs text-[var(--ff-text-muted)]">
              Zero-based budgeting envelopes with real-time spend limits and reallocations
            </p>
          </div>
        </div>

        {/* Month Navigation & Action Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center bg-[var(--ff-card-bg)] border ff-divider rounded-lg p-1">
            <ThemeButton variant="ghost" size="sm" onClick={handlePrevMonth} aria-label="Previous month" className="p-1.5">
              <ChevronLeft className="w-4 h-4" />
            </ThemeButton>
            <span className="text-xs font-bold font-mono px-3 min-w-[90px] text-center text-[var(--ff-text-primary)]">
              {selectedMonth}
            </span>
            <ThemeButton variant="ghost" size="sm" onClick={handleNextMonth} aria-label="Next month" className="p-1.5">
              <ChevronRight className="w-4 h-4" />
            </ThemeButton>
          </div>

          <ThemeButton
            variant="secondary"
            size="sm"
            onClick={() => setSelectedMonth(currentMonthKey)}
            disabled={selectedMonth === currentMonthKey}
          >
            Current Month
          </ThemeButton>

          {envelopes.length >= 2 && (
            <ThemeButton variant="secondary" size="sm" onClick={() => openTransferModal()}>
              <ArrowRightLeft className="w-4 h-4 mr-1.5" />
              Transfer Funds
            </ThemeButton>
          )}

          <ThemeButton variant="secondary" size="sm" onClick={() => setBlueprintOpen(true)} title="Auto-split allowance across Needs, Wants & Vaults">
            <Sparkles className="w-4 h-4 mr-1.5 text-amber-400" />
            Auto-Split
          </ThemeButton>

          <ThemeButton variant="secondary" size="sm" onClick={() => setSheetImportOpen(true)} title="Import envelope budgets from Google Sheet or CSV">
            <FileSpreadsheet className="w-4 h-4 mr-1.5 text-emerald-500" />
            Import Sheet
          </ThemeButton>

          <ThemeButton variant="primary" size="sm" onClick={openCreateModal}>
            <Plus className="w-4 h-4 mr-1.5" />
            New Envelope
          </ThemeButton>
        </div>
      </div>

      {/* Aggregate Budget Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl bg-[var(--ff-card-bg)] border ff-divider">
          <span className="text-xs text-[var(--ff-text-muted)] uppercase font-semibold">Allocated Budget</span>
          <p className="text-lg font-bold font-mono text-[var(--ff-text-primary)] mt-0.5">
            {formatCurrency(totalAllocatedPaise, currency)}
          </p>
        </div>

        <div className="p-4 rounded-xl bg-[var(--ff-card-bg)] border ff-divider">
          <span className="text-xs text-[var(--ff-text-muted)] uppercase font-semibold">Total Spent</span>
          <p className="text-lg font-bold font-mono text-[var(--ff-danger)] mt-0.5">
            {formatCurrency(totalSpentPaise, currency)}
          </p>
        </div>

        <div className="p-4 rounded-xl bg-[var(--ff-card-bg)] border ff-divider">
          <span className="text-xs text-[var(--ff-text-muted)] uppercase font-semibold">Remaining Funds</span>
          <p
            className="text-lg font-bold font-mono mt-0.5"
            style={{ color: totalRemainingPaise >= 0 ? 'var(--ff-success)' : 'var(--ff-danger)' }}
          >
            {formatCurrency(totalRemainingPaise, currency)}
          </p>
        </div>

        <div className="p-4 rounded-xl bg-[var(--ff-card-bg)] border ff-divider">
          <div className="flex items-center justify-between">
            <span className="text-xs text-[var(--ff-text-muted)] uppercase font-semibold">Utilization</span>
            <span className="text-xs font-mono font-bold text-[var(--ff-text-primary)]">{overallPercentage}%</span>
          </div>
          <div className="mt-2">
            <AnimatedProgressBar
              value={overallPercentage}
              tone={overallPercentage > 95 ? 'danger' : 'accent'}
              pulsing={overallPercentage >= 85}
              heightClass="h-2.5"
            />
          </div>
        </div>
      </div>

      {/* Envelopes Grid */}
      {loading && envelopes.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <SkeletonList rows={3} />
          <SkeletonList rows={3} />
          <SkeletonList rows={3} />
        </div>
      ) : envelopes.length === 0 ? (
        <ThemeCard className="text-center py-12">
          <Wallet className="w-10 h-10 mx-auto text-[var(--ff-text-muted)] mb-3" />
          <h3 className="text-base font-bold text-[var(--ff-text-primary)]">No Envelopes Created Yet</h3>
          <p className="text-xs text-[var(--ff-text-muted)] max-w-md mx-auto mt-1 mb-4">
            Create an envelope for Groceries, Rent, Utilities, or Study Supplies. Matching category expenses automatically roll up so you can see remaining budget in real time.
          </p>
          <ThemeButton variant="primary" size="sm" onClick={openCreateModal}>
            <Plus className="w-4 h-4 mr-1.5" /> Create Your First Envelope
          </ThemeButton>
        </ThemeCard>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {envelopes.map((env) => {
            const spent = env.spentPaise || 0;
            const remaining = env.allocatedPaise - spent;
            const percent = env.allocatedPaise > 0 ? Math.round((spent / env.allocatedPaise) * 100) : 0;
            const isOverspent = spent > env.allocatedPaise;
            const categoryObj = categories.find((c) => c.id === env.categoryId);

            return (
              <motion.div
                key={env.id}
                layout
                transition={getSpringTransition(intensity, isDisabled)}
                whileHover={isDisabled ? undefined : { y: -2 }}
                className="flex flex-col justify-between p-5 rounded-2xl bg-[var(--ff-card-bg)] border transition-all duration-150 hover:shadow-md"
                style={{
                  borderTopWidth: '5px',
                  borderTopColor: env.color || '#6366f1',
                }}
              >
                {/* Header */}
                <div className="flex items-start justify-between gap-3 mb-3">
                  <div>
                    <h3 className="text-base font-bold text-[var(--ff-text-primary)]">{env.name}</h3>
                    {categoryObj && (
                      <span className="text-[11px] text-[var(--ff-text-muted)]">
                        Linked Category: <strong className="text-[var(--ff-text-secondary)]">{categoryObj.name}</strong>
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {envelopes.length >= 2 && (
                      <button
                        type="button"
                        onClick={() => openTransferModal(env.id)}
                        className="p-1 rounded-md text-[var(--ff-text-muted)] hover:text-[var(--ff-accent)]"
                        title="Transfer funds out"
                        aria-label={`Transfer funds from ${env.name}`}
                      >
                        <ArrowRightLeft className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditModal(env)}
                      className="p-1 rounded-md text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)]"
                      title="Edit envelope"
                      aria-label={`Edit ${env.name}`}
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(env)}
                      className="p-1 rounded-md text-[var(--ff-text-muted)] hover:text-[var(--ff-danger)]"
                      title="Delete envelope"
                      aria-label={`Delete ${env.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Progress Bar & Percent */}
                <div className="my-2">
                  <div className="flex items-center justify-between text-xs font-mono mb-1">
                    <span className="text-[var(--ff-text-muted)]">
                      Spent: <strong className="text-[var(--ff-text-primary)]">{formatCurrency(spent, currency)}</strong>
                    </span>
                    <span
                      className="font-bold"
                      style={{ color: isOverspent ? 'var(--ff-danger)' : 'var(--ff-text-primary)' }}
                    >
                      {percent}%
                    </span>
                  </div>

                  <AnimatedProgressBar
                    value={percent}
                    tone={isOverspent ? 'danger' : undefined}
                    customColor={isOverspent ? undefined : env.color || '#6366f1'}
                    pulsing={percent >= 85}
                    heightClass="h-2"
                  />
                </div>

                {/* Footer Balance */}
                <div className="flex items-center justify-between pt-3 mt-1 border-t ff-divider text-xs">
                  <span className="text-[var(--ff-text-muted)]">Remaining:</span>
                  <div className="flex items-center gap-1.5 font-mono font-bold text-sm">
                    {isOverspent && <AlertTriangle className="w-4 h-4 text-[var(--ff-danger)] shrink-0" />}
                    <span style={{ color: isOverspent ? 'var(--ff-danger)' : 'var(--ff-success)' }}>
                      {formatCurrency(remaining, currency)}
                    </span>
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Envelope Modal */}
      <AnimatePresence>
        {isModalOpen && (
          <motion.div
            key="envelope-modal-backdrop"
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
            initial={isDisabled ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={isDisabled ? undefined : { opacity: 0 }}
            transition={{ duration: MOTION_DURATION.overlay }}
            onClick={(e) => {
              if (e.target === e.currentTarget) setIsModalOpen(false);
            }}
          >
            <motion.form
              onSubmit={handleSaveEnvelope}
              className="w-full max-w-md bg-[var(--ff-card-bg)] border ff-divider rounded-2xl shadow-xl flex flex-col overflow-hidden"
              initial={isDisabled ? false : { opacity: 0, scale: 0.95, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={isDisabled ? undefined : { opacity: 0, scale: 0.95, y: 12 }}
              transition={getSpringTransition(intensity, isDisabled)}
            >
            <div className="flex items-center justify-between px-6 py-4 border-b ff-divider">
              <h3 className="text-base font-bold text-[var(--ff-text-primary)]">
                {editingEnvelope ? 'Edit Budget Envelope' : 'New Budget Envelope'}
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1 rounded-lg text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)]"
              >
                ✕
              </button>
            </div>

            <div className="p-6 flex flex-col gap-4">
              <div>
                <label className="block text-xs font-semibold text-[var(--ff-text-secondary)] mb-1">
                  Envelope Name
                </label>
                <ThemeInput
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. Groceries & Essentials"
                  required
                  autoFocus
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--ff-text-secondary)] mb-1">
                  Allocated Monthly Budget ({currency})
                </label>
                <ThemeInput
                  type="number"
                  step="0.01"
                  min="0"
                  value={formAllocated}
                  onChange={(e) => setFormAllocated(e.target.value)}
                  placeholder="0.00"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--ff-text-secondary)] mb-1">
                  Link Expense Category (Optional)
                </label>
                <select
                  value={formCategoryId}
                  onChange={(e) => setFormCategoryId(e.target.value)}
                  className="ff-input w-full text-xs py-2 px-3 rounded-lg"
                  style={{
                    backgroundColor: 'var(--ff-card-bg)',
                    borderColor: 'var(--ff-border)',
                    color: 'var(--ff-text-primary)',
                  }}
                >
                  <option value="">-- No Direct Link --</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.type})
                    </option>
                  ))}
                </select>
                <span className="text-[10px] text-[var(--ff-text-muted)] mt-1 block">
                  Transactions logged to this category automatically count against this envelope.
                </span>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--ff-text-secondary)] mb-2">
                  Accent Color
                </label>
                <div className="flex items-center gap-2">
                  {ENVELOPE_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setFormColor(c)}
                      className={`w-7 h-7 rounded-full transition-transform ${
                        formColor === c ? 'scale-125 ring-2 ring-offset-2 ring-[var(--ff-accent)]' : 'hover:scale-110'
                      }`}
                      style={{ backgroundColor: c }}
                      aria-label={`Select color ${c}`}
                    />
                  ))}
                </div>
              </div>
            </div>

            <div className="p-4 border-t ff-divider flex items-center justify-end gap-2">
              <ThemeButton type="button" variant="ghost" size="sm" onClick={() => setIsModalOpen(false)} disabled={savingEnvelope}>
                Cancel
              </ThemeButton>
              <ThemeButton type="submit" variant="primary" size="sm" loading={savingEnvelope} loadingText="Saving...">
                {editingEnvelope ? 'Save Changes' : 'Create Envelope'}
              </ThemeButton>
            </div>
          </motion.form>
        </motion.div>
      )}
    </AnimatePresence>

      {/* Fund Transfer Modal */}
      <AnimatePresence>
        {isTransferModalOpen && (
          <motion.div
            key="transfer-modal-backdrop"
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
            initial={isDisabled ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={isDisabled ? undefined : { opacity: 0 }}
            transition={{ duration: MOTION_DURATION.overlay }}
            onClick={(e) => {
              if (e.target === e.currentTarget) setIsTransferModalOpen(false);
            }}
          >
            <motion.form
              onSubmit={handleTransfer}
              className="w-full max-w-md bg-[var(--ff-card-bg)] border ff-divider rounded-2xl shadow-xl flex flex-col overflow-hidden"
              initial={isDisabled ? false : { opacity: 0, scale: 0.95, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={isDisabled ? undefined : { opacity: 0, scale: 0.95, y: 12 }}
              transition={getSpringTransition(intensity, isDisabled)}
            >
            <div className="flex items-center justify-between px-6 py-4 border-b ff-divider">
              <h3 className="text-base font-bold text-[var(--ff-text-primary)]">
                Reallocate Envelope Funds
              </h3>
              <button
                type="button"
                onClick={() => setIsTransferModalOpen(false)}
                className="p-1 rounded-lg text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)]"
              >
                ✕
              </button>
            </div>

            <div className="p-6 flex flex-col gap-4">
              <div>
                <label className="block text-xs font-semibold text-[var(--ff-text-secondary)] mb-1">
                  From Envelope (Source)
                </label>
                <select
                  value={transferFromId}
                  onChange={(e) => {
                    const nextFrom = e.target.value;
                    setTransferFromId(nextFrom);
                    if (nextFrom === transferToId) {
                      const fallbackTo = envelopes.find((env) => env.id !== nextFrom)?.id || '';
                      setTransferToId(fallbackTo);
                    }
                  }}
                  className="ff-input w-full text-xs py-2 px-3 rounded-lg"
                  style={{
                    backgroundColor: 'var(--ff-card-bg)',
                    borderColor: 'var(--ff-border)',
                    color: 'var(--ff-text-primary)',
                  }}
                  required
                >
                  {envelopes.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name} (Available: {formatCurrency(Math.max(0, e.allocatedPaise - (e.spentPaise || 0)), currency)})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--ff-text-secondary)] mb-1">
                  To Envelope (Destination)
                </label>
                <select
                  value={transferToId}
                  onChange={(e) => setTransferToId(e.target.value)}
                  className="ff-input w-full text-xs py-2 px-3 rounded-lg"
                  style={{
                    backgroundColor: 'var(--ff-card-bg)',
                    borderColor: 'var(--ff-border)',
                    color: 'var(--ff-text-primary)',
                  }}
                  required
                >
                  {envelopes
                    .filter((e) => e.id !== transferFromId)
                    .map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.name}
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--ff-text-secondary)] mb-1">
                  Transfer Amount ({currency})
                </label>
                <ThemeInput
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={transferAmount}
                  onChange={(e) => setTransferAmount(e.target.value)}
                  placeholder="0.00"
                  required
                  autoFocus
                />
              </div>
            </div>

            <div className="p-4 border-t ff-divider flex items-center justify-end gap-2">
              <ThemeButton type="button" variant="ghost" size="sm" onClick={() => setIsTransferModalOpen(false)} disabled={transferring}>
                Cancel
              </ThemeButton>
              <ThemeButton type="submit" variant="primary" size="sm" loading={transferring} loadingText="Transferring...">
                Transfer Funds
              </ThemeButton>
            </div>
          </motion.form>
        </motion.div>
      )}
    </AnimatePresence>

      <UniversalSheetImportModal
        isOpen={sheetImportOpen}
        onClose={() => setSheetImportOpen(false)}
        target="envelopes"
      />

      {blueprintOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <form
            onSubmit={handleApplyBlueprint}
            className="w-full max-w-md rounded-2xl bg-[var(--ff-card-bg)] border ff-divider shadow-2xl overflow-hidden"
          >
            <div className="p-4 border-b ff-divider flex items-center justify-between">
              <h2 className="text-base font-bold text-[var(--ff-text-primary)] flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-amber-400" />
                Allowance Auto-Split Blueprint
              </h2>
              <button
                type="button"
                onClick={() => setBlueprintOpen(false)}
                className="text-xs text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)] cursor-pointer"
              >
                Close
              </button>
            </div>
            <div className="p-4 space-y-3">
              <p className="text-xs text-[var(--ff-text-muted)]">
                Automatically allocate monthly allowance or income into <strong>Needs</strong> &amp; <strong>Wants</strong> envelopes for <span className="font-mono">{selectedMonth}</span> plus your <strong>Vault / Emergency</strong> goal.
              </p>
              <div>
                <label className="block text-xs font-semibold text-[var(--ff-text-secondary)] mb-1">
                  Allowance / Income Amount ({currency})
                </label>
                <ThemeInput
                  type="number"
                  min="1"
                  step="1"
                  value={blueprintAmount}
                  onChange={(e) => setBlueprintAmount(e.target.value)}
                  required
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] font-semibold text-sky-400 mb-1">Needs (%)</label>
                  <ThemeInput type="number" min="0" max="100" value={needsPct} onChange={(e) => setNeedsPct(Number(e.target.value) || 0)} />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-amber-400 mb-1">Wants (%)</label>
                  <ThemeInput type="number" min="0" max="100" value={wantsPct} onChange={(e) => setWantsPct(Number(e.target.value) || 0)} />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-emerald-400 mb-1">Vault (%)</label>
                  <ThemeInput type="number" min="0" max="100" value={savingsPct} onChange={(e) => setSavingsPct(Number(e.target.value) || 0)} />
                </div>
              </div>
              <div className="flex items-center justify-between text-[11px] text-[var(--ff-text-muted)] pt-1">
                <span>Total: <strong className={needsPct + wantsPct + savingsPct === 100 ? 'text-emerald-400' : 'text-rose-400'}>{needsPct + wantsPct + savingsPct}%</strong></span>
                <button
                  type="button"
                  onClick={() => { setNeedsPct(50); setWantsPct(30); setSavingsPct(20); }}
                  className="text-[var(--ff-accent-text)] hover:underline cursor-pointer"
                >
                  Reset 50/30/20
                </button>
              </div>
            </div>
            <div className="p-4 border-t ff-divider flex justify-end gap-2">
              <ThemeButton type="button" variant="ghost" size="sm" onClick={() => setBlueprintOpen(false)} disabled={applyingBlueprint}>
                Cancel
              </ThemeButton>
              <ThemeButton type="submit" variant="primary" size="sm" loading={applyingBlueprint} loadingText="Allocating...">
                Apply Blueprint
              </ThemeButton>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
