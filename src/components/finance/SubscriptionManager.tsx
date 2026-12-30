import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useApp } from '../../context/AppContext.tsx';
import { api } from '../../lib/api.ts';
import { SubscriptionPlan, ExpenseCategory, ExpenseTransaction } from '../../types/index.ts';
import { detectPriceHikes } from '../../lib/priceHikeDetector.ts';
import { DEFAULT_TIMEZONE, getTodayDateString } from '../../lib/dateTime.ts';
import { formatCurrency, toPaise, toMajorCurrency } from '../../lib/currency.ts';
import { useUidScopedState } from '../../lib/useUidScopedState.ts';
import { ThemeCard, ThemeButton, ThemeInput, ThemeBadge } from '../ui/ThemePrimitives.tsx';
import { AnimatedNumber, MotionStaggerGrid, MotionStaggerItem, SkeletonList, useMotionPreferences } from '../ui/MotionPrimitives.tsx';
import { getSpringTransition, MOTION_DURATION } from '../../theme/motionTokens.ts';
import {
  CreditCard,
  Plus,
  Trash2,
  Edit2,
  Calendar,
  ExternalLink,
  PauseCircle,
  PlayCircle,
  AlertCircle,
  TrendingUp,
  AlertTriangle,
  RotateCcw,
  FileSpreadsheet,
} from 'lucide-react';
import { UniversalSheetImportModal } from '../common/UniversalSheetImportModal.tsx';

export function findTrialBombSubscriptions(subs: SubscriptionPlan[], todayStr: string): SubscriptionPlan[] {
  const todayMs = new Date(`${todayStr}T12:00:00Z`).getTime();
  return subs.filter((s) => {
    if (s.deletedAt || s.status !== 'active' || !s.autoRenew) return false;
    const diffDays = Math.round((new Date(`${s.nextRenewalDate}T12:00:00Z`).getTime() - todayMs) / 86400000);
    const isTrialText = /trial|free|promo/i.test(`${s.name} ${s.notes || ''}`);
    return diffDays <= 2 && (isTrialText || diffDays >= 0);
  });
}

export const SubscriptionManager: React.FC = () => {
  const { user, firebaseUser, currency, settings, showToast, refreshKey, triggerRefresh, confirmAction } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';
  const { intensity, isDisabled } = useMotionPreferences();
  const tz = settings?.timezone || DEFAULT_TIMEZONE;
  const todayStr = useMemo(() => getTodayDateString(tz), [tz]);

  const [subscriptions, setSubscriptions] = useState<SubscriptionPlan[]>([]);
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);
  const [expenses, setExpenses] = useState<ExpenseTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [sheetImportOpen, setSheetImportOpen] = useState(false);
  const [editingSub, setEditingSub] = useState<SubscriptionPlan | null>(null);
  const [formName, setFormName] = useState('');
  const [formAmount, setFormAmount] = useState('');
  const [formCategoryId, setFormCategoryId] = useState('');
  const [formCycle, setFormCycle] = useState<'monthly' | 'quarterly' | 'yearly'>('monthly');
  const [formNextRenewal, setFormNextRenewal] = useState(todayStr);
  const [formReminderDays, setFormReminderDays] = useState('3');
  const [formAutoRenew, setFormAutoRenew] = useState(true);
  const [formStatus, setFormStatus] = useState<'active' | 'paused' | 'cancelled'>('active');
  const [formUrl, setFormUrl] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [unusedSubIds, setUnusedSubIds] = useUidScopedState<string[]>(
    'ff_sub_audit_unused_v1_',
    uid,
    () => []
  );

  const toggleUnusedFlag = (id: string) => {
    setUnusedSubIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const fetchSubscriptions = useCallback(() => {
    let isMounted = true;
    setLoading(true);
    setLoadError(null);

    Promise.all([api.getSubscriptions(), api.getCategories(), api.getExpenses()])
      .then(([subs, cats, exps]) => {
        if (!isMounted) return;
        setSubscriptions(Array.isArray(subs) ? subs : []);
        setCategories(Array.isArray(cats) ? cats : []);
        setExpenses(Array.isArray(exps) ? exps : []);
      })
      .catch((err) => {
        if (!isMounted) return;
        console.error('Failed to load subscriptions:', err);
        setLoadError('Failed to load subscriptions. Please check connection and retry.');
        showToast('Failed to load subscriptions', 'error');
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [showToast]);

  useEffect(() => {
    return fetchSubscriptions();
  }, [fetchSubscriptions, refreshKey]);

  const openCreateModal = () => {
    setEditingSub(null);
    setFormName('');
    setFormAmount('');
    setFormCategoryId(categories[0]?.id || 'cat_subscriptions');
    setFormCycle('monthly');
    setFormNextRenewal(todayStr);
    setFormReminderDays('3');
    setFormAutoRenew(true);
    setFormStatus('active');
    setFormUrl('');
    setFormNotes('');
    setIsModalOpen(true);
  };

  const openEditModal = (sub: SubscriptionPlan) => {
    setEditingSub(sub);
    setFormName(sub.name);
    setFormAmount(String(toMajorCurrency(sub.amountPaise)));
    setFormCategoryId(sub.categoryId);
    setFormCycle(sub.billingCycle);
    setFormNextRenewal(sub.nextRenewalDate);
    setFormReminderDays(String(sub.reminderDays));
    setFormAutoRenew(sub.autoRenew);
    setFormStatus(sub.status);
    setFormUrl(sub.websiteUrl || '');
    setFormNotes(sub.notes || '');
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!formName.trim()) {
      showToast('Please enter a subscription name', 'error');
      return;
    }

    const amountPaise = toPaise(formAmount);
    if (amountPaise <= 0) {
      showToast('Please enter a positive subscription fee', 'error');
      return;
    }

    const parsedReminderRaw = formReminderDays.trim() === '' ? NaN : Number(formReminderDays);
    const parsedReminderDays = Number.isFinite(parsedReminderRaw)
      ? Math.max(0, Math.floor(parsedReminderRaw))
      : 3;

    setSaving(true);
    try {
      if (editingSub) {
        await api.updateSubscription(editingSub.id, {
          name: formName.trim(),
          amountPaise,
          categoryId: formCategoryId,
          billingCycle: formCycle,
          nextRenewalDate: formNextRenewal,
          reminderDays: parsedReminderDays,
          autoRenew: formAutoRenew,
          status: formStatus,
          websiteUrl: formUrl.trim(),
          notes: formNotes.trim(),
        });
        showToast('Subscription updated', 'success');
      } else {
        await api.createSubscription({
          name: formName.trim(),
          amountPaise,
          categoryId: formCategoryId,
          billingCycle: formCycle,
          nextRenewalDate: formNextRenewal,
          reminderDays: parsedReminderDays,
          autoRenew: formAutoRenew,
          status: formStatus,
          websiteUrl: formUrl.trim(),
          notes: formNotes.trim(),
        });
        showToast('Subscription plan tracked', 'success');
      }
      setIsModalOpen(false);
      triggerRefresh();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to save subscription';
      showToast(msg, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (sub: SubscriptionPlan) => {
    const nextStatus = sub.status === 'active' ? 'paused' : 'active';
    try {
      await api.updateSubscription(sub.id, { status: nextStatus });
      showToast(`Subscription ${nextStatus === 'active' ? 'resumed' : 'paused'}`, 'info');
      triggerRefresh();
    } catch {
      showToast('Failed to update subscription status', 'error');
    }
  };

  const handleDelete = async (sub: SubscriptionPlan) => {
    const confirmed = await confirmAction({
      title: 'Delete Subscription Plan',
      message: 'Move this tracked subscription to Trash? You can restore it later from the Trash Bin.',
      itemLabel: `${sub.name} · ${formatCurrency(sub.amountPaise, currency)}/${sub.billingCycle}`,
      confirmLabel: 'Move to Trash',
      tone: 'danger',
    });
    if (!confirmed) return;
    try {
      await api.deleteSubscription(sub.id);
      showToast('Subscription moved to trash', 'info');
      triggerRefresh();
    } catch {
      showToast('Failed to delete subscription', 'error');
    }
  };

  // Cost projections
  const activeSubs = subscriptions.filter((s) => !s.deletedAt && s.status === 'active');
  const monthlyProjectedPaise = activeSubs.reduce((sum, s) => {
    if (s.billingCycle === 'monthly') return sum + s.amountPaise;
    if (s.billingCycle === 'quarterly') return sum + Math.round(s.amountPaise / 3);
    if (s.billingCycle === 'yearly') return sum + Math.round(s.amountPaise / 12);
    return sum;
  }, 0);

  const annualProjectedPaise = monthlyProjectedPaise * 12;

  const trialBombs = useMemo(() => findTrialBombSubscriptions(activeSubs, todayStr), [activeSubs, todayStr]);
  const priceHikeAlerts = useMemo(
    () => detectPriceHikes(activeSubs, expenses, todayStr, 10),
    [activeSubs, expenses, todayStr]
  );
  const unusedActiveSubs = useMemo(
    () => activeSubs.filter((s) => unusedSubIds.includes(s.id) || /unused|rarely/i.test(s.notes || '')),
    [activeSubs, unusedSubIds]
  );
  const unusedAnnualSavingsPaise = useMemo(
    () =>
      unusedActiveSubs.reduce((sum, s) => {
        if (s.billingCycle === 'monthly') return sum + s.amountPaise * 12;
        if (s.billingCycle === 'quarterly') return sum + s.amountPaise * 4;
        return sum + s.amountPaise;
      }, 0),
    [unusedActiveSubs]
  );

  // Upcoming & overdue renewals respecting each subscription's configured reminderDays
  const renewalsNear = activeSubs.filter((s) => {
    const diffDays = Math.round(
      (new Date(`${s.nextRenewalDate}T12:00:00Z`).getTime() - new Date(`${todayStr}T12:00:00Z`).getTime()) /
        86400000
    );
    const reminderWindow = Math.max(0, Number(s.reminderDays ?? 7));
    return diffDays <= reminderWindow;
  });

  return (
    <div className="flex flex-col gap-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div
            className="w-10 h-10 flex items-center justify-center rounded-xl"
            style={{ backgroundColor: 'var(--ff-accent-soft)', color: 'var(--ff-accent-text)' }}
          >
            <CreditCard className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-[var(--ff-text-primary)]">
              Subscription Manager
            </h1>
            <p className="text-xs text-[var(--ff-text-muted)]">
              Track recurring software subscriptions, renewals, notice windows and annual commitments
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <ThemeButton variant="secondary" size="sm" onClick={() => setSheetImportOpen(true)} title="Import subscriptions from Google Sheet or CSV">
            <FileSpreadsheet className="w-4 h-4 mr-1.5 text-emerald-500" />
            Import Sheet
          </ThemeButton>
          <ThemeButton variant="primary" size="sm" onClick={openCreateModal}>
            <Plus className="w-4 h-4 mr-1.5" />
            Add Subscription
          </ThemeButton>
        </div>
      </div>

      {/* Financial Projections Banner */}
      <MotionStaggerGrid className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <MotionStaggerItem className="p-4 rounded-xl bg-[var(--ff-card-bg)] border ff-divider flex items-center justify-between">
          <div>
            <span className="text-xs text-[var(--ff-text-muted)] uppercase font-semibold">Active Subscriptions</span>
            <p className="text-lg font-bold font-mono text-[var(--ff-text-primary)] mt-0.5">
              <AnimatedNumber value={activeSubs.length} /> of {subscriptions.length}
            </p>
          </div>
          <ThemeBadge tone="neutral">{subscriptions.filter((s) => s.status === 'paused').length} Paused</ThemeBadge>
        </MotionStaggerItem>

        <MotionStaggerItem className="p-4 rounded-xl bg-[var(--ff-card-bg)] border ff-divider flex items-center justify-between">
          <div>
            <span className="text-xs text-[var(--ff-text-muted)] uppercase font-semibold">Monthly Outflow</span>
            <p className="text-lg font-bold font-mono text-[var(--ff-text-primary)] mt-0.5">
              <AnimatedNumber
                value={monthlyProjectedPaise / 100}
                format={(v) => `${formatCurrency(Math.round(v * 100), currency)}/mo`}
              />
            </p>
          </div>
          {activeSubs.length > 0 ? (
            <ThemeBadge tone="neutral">Normalized</ThemeBadge>
          ) : (
            <ThemeBadge tone="neutral">0 Active</ThemeBadge>
          )}
        </MotionStaggerItem>

        <MotionStaggerItem className="p-4 rounded-xl bg-[var(--ff-card-bg)] border ff-divider flex items-center justify-between">
          <div>
            <span className="text-xs text-[var(--ff-text-muted)] uppercase font-semibold">Annual Projected Cost</span>
            <p className="text-lg font-bold font-mono text-[var(--ff-accent-text)] mt-0.5">
              <AnimatedNumber
                value={annualProjectedPaise / 100}
                format={(v) => `${formatCurrency(Math.round(v * 100), currency)}/yr`}
              />
            </p>
          </div>
          <TrendingUp className="w-5 h-5 text-[var(--ff-accent)]" />
        </MotionStaggerItem>
      </MotionStaggerGrid>

      {/* 48-Hour Free-Trial Bomb, Price-Hike & Subscription Audit Alert */}
      {(trialBombs.length > 0 || priceHikeAlerts.length > 0 || unusedActiveSubs.length > 0) && (
        <div className="space-y-2.5">
          {priceHikeAlerts.length > 0 && (
            <div className="p-4 rounded-xl border border-amber-500/45 bg-amber-500/12 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <div className="text-xs space-y-1">
                <p className="font-bold text-amber-300">
                  Price-Hike Detector ({priceHikeAlerts.length} subscription{priceHikeAlerts.length === 1 ? '' : 's'} up &gt;10% vs 3-mo avg)
                </p>
                <div className="space-y-0.5 text-amber-200/90">
                  {priceHikeAlerts.map((hike) => (
                    <p key={hike.id}>
                      <strong className="text-white">{hike.name}</strong>: avg{' '}
                      <span className="font-mono">{formatCurrency(hike.previousAvgPaise, currency)}</span> →{' '}
                      <span className="font-mono text-amber-300">{formatCurrency(hike.currentAmountPaise, currency)}</span>{' '}
                      (+{hike.increasePct}%, +{formatCurrency(hike.annualizedExtraPaise, currency)}/yr)
                    </p>
                  ))}
                </div>
              </div>
            </div>
          )}
          {trialBombs.length > 0 && (
            <div className="p-4 rounded-xl border border-rose-500/50 bg-rose-500/12 flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
              <div className="text-xs space-y-0.5">
                <p className="font-bold text-rose-300">
                  48-Hour Auto-Debit / Free-Trial Bomb Alert ({trialBombs.length})
                </p>
                <p className="text-rose-200/90">
                  Cancel before auto-charge:{' '}
                  <strong className="text-white">
                    {trialBombs.map((b) => `${b.name} (${formatCurrency(b.amountPaise, currency)})`).join(', ')}
                  </strong>
                </p>
              </div>
            </div>
          )}
          {unusedActiveSubs.length > 0 && (
            <div className="p-3.5 rounded-xl border border-indigo-500/35 bg-indigo-500/10 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-indigo-200">
                <strong>Subscription Audit:</strong> {unusedActiveSubs.length} flagged as unused/rarely used — cancelling saves{' '}
                <strong className="font-mono text-emerald-400">
                  {formatCurrency(unusedAnnualSavingsPaise, currency)}/yr
                </strong>
              </span>
            </div>
          )}
        </div>
      )}

      {/* Near Renewal Alert */}
      <AnimatePresence>
        {renewalsNear.length > 0 && (
          <motion.div
            key="renewals-near-alert"
            initial={isDisabled ? false : { opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={isDisabled ? undefined : { opacity: 0, y: -6 }}
            transition={getSpringTransition(intensity, isDisabled)}
            className="p-4 rounded-xl border border-amber-500/40 bg-amber-500/10 flex items-center gap-3"
          >
            <AlertCircle className="w-5 h-5 text-amber-500 shrink-0" />
            <div className="flex-1 text-xs">
              <span className="font-bold text-amber-600 dark:text-amber-400">
                {renewalsNear.length} Subscription{renewalsNear.length > 1 ? 's' : ''} Upcoming or Due for Renewal:
              </span>{' '}
              <span className="text-[var(--ff-text-secondary)]">
                {renewalsNear.map((s) => `${s.name} (${s.nextRenewalDate})`).join(', ')}
              </span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Subscriptions Grid */}
      {loading && subscriptions.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <SkeletonList rows={3} />
          <SkeletonList rows={3} />
          <SkeletonList rows={3} />
        </div>
      ) : loadError && subscriptions.length === 0 ? (
        <ThemeCard className="p-8 text-center my-6">
          <div className="max-w-md mx-auto flex flex-col items-center">
            <div className="w-12 h-12 rounded-full bg-red-500/10 text-red-500 flex items-center justify-center mb-4">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h3 className="text-base font-semibold text-[var(--ff-text-primary)] mb-1">
              Unable to Load Subscriptions
            </h3>
            <p className="text-sm text-[var(--ff-text-muted)] mb-5">{loadError}</p>
            <ThemeButton variant="primary" size="sm" onClick={() => fetchSubscriptions()}>
              <RotateCcw className="w-4 h-4 mr-2" />
              <span>Retry Connection</span>
            </ThemeButton>
          </div>
        </ThemeCard>
      ) : subscriptions.length === 0 ? (
        <ThemeCard className="text-center py-12">
          <CreditCard className="w-10 h-10 mx-auto text-[var(--ff-text-muted)] mb-3" />
          <h3 className="text-base font-bold text-[var(--ff-text-primary)]">No Active Subscriptions Tracked</h3>
          <p className="text-xs text-[var(--ff-text-muted)] max-w-md mx-auto mt-1 mb-4">
            Add recurring services like Netflix, GitHub, AWS, Spotify, or Google One with their billing cycle and next renewal date to catch upcoming charges early.
          </p>
          <ThemeButton variant="primary" size="sm" onClick={openCreateModal}>
            <Plus className="w-4 h-4 mr-1.5" /> Add Your First Subscription
          </ThemeButton>
        </ThemeCard>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {subscriptions.map((sub) => {
            const isPaused = sub.status === 'paused';
            const isCancelled = sub.status === 'cancelled';
            const diffDays = Math.round(
              (new Date(`${sub.nextRenewalDate}T12:00:00Z`).getTime() - new Date(`${todayStr}T12:00:00Z`).getTime()) /
                86400000
            );

            return (
              <motion.div
                key={sub.id}
                layout
                transition={getSpringTransition(intensity, isDisabled)}
                whileHover={isDisabled ? undefined : { y: -2 }}
                className={`flex flex-col justify-between p-5 rounded-2xl bg-[var(--ff-card-bg)] border transition-all ${
                  isPaused || isCancelled ? 'opacity-60 border-[var(--ff-border)]' : 'hover:shadow-md border-[var(--ff-border)]'
                }`}
              >
                {/* Header */}
                <div className="flex items-start justify-between gap-3 mb-2">
                  <div>
                    <h3 className="text-base font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
                      {sub.name}
                      {sub.websiteUrl && (
                        <a
                          href={sub.websiteUrl.startsWith('http') ? sub.websiteUrl : `https://${sub.websiteUrl}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[var(--ff-text-muted)] hover:text-[var(--ff-accent)]"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </h3>
                    <span className="text-[11px] text-[var(--ff-text-muted)] capitalize">
                      {sub.billingCycle} Cycle • Auto-renew: {sub.autoRenew ? 'On' : 'Off'}
                    </span>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleToggleStatus(sub)}
                      className="p-1 rounded-md text-[var(--ff-text-muted)] hover:text-[var(--ff-accent)]"
                      title={
                        isCancelled
                          ? 'Reactivate subscription'
                          : isPaused
                          ? 'Resume subscription'
                          : 'Pause subscription'
                      }
                      aria-label={`${
                        isCancelled ? 'Reactivate' : isPaused ? 'Resume' : 'Pause'
                      } ${sub.name}`}
                    >
                      {isPaused || isCancelled ? (
                        <PlayCircle className="w-3.5 h-3.5" />
                      ) : (
                        <PauseCircle className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(sub)}
                      className="p-1 rounded-md text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)]"
                      title="Edit subscription"
                      aria-label={`Edit ${sub.name}`}
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(sub)}
                      className="p-1 rounded-md text-[var(--ff-text-muted)] hover:text-[var(--ff-danger)]"
                      title="Delete subscription"
                      aria-label={`Delete ${sub.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Amount */}
                <div className="my-2">
                  <span className="text-xl font-bold font-mono text-[var(--ff-text-primary)]">
                    {formatCurrency(sub.amountPaise, currency)}
                  </span>
                  <span className="text-xs text-[var(--ff-text-muted)] ml-1">
                    /{sub.billingCycle === 'monthly' ? 'mo' : sub.billingCycle === 'quarterly' ? 'quarter' : 'yr'}
                  </span>
                </div>

                {/* Renewal Date Footer */}
                <div className="flex items-center justify-between pt-3 mt-1 border-t ff-divider text-xs">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => toggleUnusedFlag(sub.id)}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border transition cursor-pointer ${
                        unusedSubIds.includes(sub.id)
                          ? 'bg-rose-500/15 border-rose-400/40 text-rose-300'
                          : 'border-[var(--ff-border-color)] text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)]'
                      }`}
                      title="Flag as unused in Subscription Audit"
                    >
                      {unusedSubIds.includes(sub.id) ? 'Unused' : 'Audit'}
                    </button>
                    <Calendar className="w-3.5 h-3.5 text-[var(--ff-text-muted)]" />
                    <span className="text-[var(--ff-text-muted)] font-mono">{sub.nextRenewalDate}</span>
                  </div>

                  <ThemeBadge
                    tone={
                      isCancelled || isPaused
                        ? 'neutral'
                        : diffDays <= 3
                        ? 'danger'
                        : 'accent'
                    }
                  >
                    {isCancelled
                      ? 'Cancelled'
                      : isPaused
                      ? 'Paused'
                      : diffDays < 0
                      ? 'Due Now'
                      : diffDays === 0
                      ? 'Renews Today'
                      : `In ${diffDays} day${diffDays > 1 ? 's' : ''}`}
                  </ThemeBadge>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Subscription Modal */}
      <AnimatePresence>
        {isModalOpen && (
          <motion.div
            key="sub-modal-backdrop"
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
              onSubmit={handleSave}
              className="w-full max-w-md bg-[var(--ff-card-bg)] border ff-divider rounded-2xl shadow-xl flex flex-col overflow-hidden"
              initial={isDisabled ? false : { opacity: 0, scale: 0.95, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={isDisabled ? undefined : { opacity: 0, scale: 0.95, y: 12 }}
              transition={getSpringTransition(intensity, isDisabled)}
            >
            <div className="flex items-center justify-between px-6 py-4 border-b ff-divider">
              <h3 className="text-base font-bold text-[var(--ff-text-primary)]">
                {editingSub ? 'Edit Subscription' : 'New Subscription Plan'}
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
                  Service / Tool Name
                </label>
                <ThemeInput
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. GitHub Copilot, Netflix, Google One"
                  required
                  autoFocus
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[var(--ff-text-secondary)] mb-1">
                    Fee Amount ({currency})
                  </label>
                  <ThemeInput
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={formAmount}
                    onChange={(e) => setFormAmount(e.target.value)}
                    placeholder="0.00"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[var(--ff-text-secondary)] mb-1">
                    Billing Cycle
                  </label>
                  <select
                    value={formCycle}
                    onChange={(e) => setFormCycle(e.target.value as any)}
                    className="ff-input w-full text-xs py-2 px-3 rounded-lg"
                    style={{
                      backgroundColor: 'var(--ff-card-bg)',
                      borderColor: 'var(--ff-border)',
                      color: 'var(--ff-text-primary)',
                    }}
                  >
                    <option value="monthly">Monthly</option>
                    <option value="quarterly">Quarterly</option>
                    <option value="yearly">Yearly</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[var(--ff-text-secondary)] mb-1">
                    Next Renewal Date
                  </label>
                  <ThemeInput
                    type="date"
                    value={formNextRenewal}
                    onChange={(e) => setFormNextRenewal(e.target.value)}
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[var(--ff-text-secondary)] mb-1">
                    Alert Days Prior
                  </label>
                  <ThemeInput
                    type="number"
                    min="0"
                    max="30"
                    value={formReminderDays}
                    onChange={(e) => setFormReminderDays(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[var(--ff-text-secondary)] mb-1">
                    Category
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
                    {categories.length === 0 && <option value="cat_subs">Subscriptions</option>}
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[var(--ff-text-secondary)] mb-1">
                    Status
                  </label>
                  <select
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as 'active' | 'paused' | 'cancelled')}
                    className="ff-input w-full text-xs py-2 px-3 rounded-lg"
                    style={{
                      backgroundColor: 'var(--ff-card-bg)',
                      borderColor: 'var(--ff-border)',
                      color: 'var(--ff-text-primary)',
                    }}
                  >
                    <option value="active">Active</option>
                    <option value="paused">Paused</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--ff-text-secondary)] mb-1">
                  Website / Management URL (Optional)
                </label>
                <ThemeInput
                  type="text"
                  value={formUrl}
                  onChange={(e) => setFormUrl(e.target.value)}
                  placeholder="https://..."
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--ff-text-secondary)] mb-1">
                  Notes (Optional)
                </label>
                <ThemeInput
                  type="text"
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="Account email, seat info, cancellation notes..."
                />
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="sub-auto-renew"
                  checked={formAutoRenew}
                  onChange={(e) => setFormAutoRenew(e.target.checked)}
                  className="rounded"
                />
                <label htmlFor="sub-auto-renew" className="text-xs text-[var(--ff-text-secondary)]">
                  Automatic Renewal Active
                </label>
              </div>
            </div>

            <div className="p-4 border-t ff-divider flex items-center justify-end gap-2">
              <ThemeButton type="button" variant="ghost" size="sm" onClick={() => setIsModalOpen(false)} disabled={saving}>
                Cancel
              </ThemeButton>
              <ThemeButton type="submit" variant="primary" size="sm" loading={saving} loadingText="Saving...">
                {editingSub ? 'Save Changes' : 'Track Subscription'}
              </ThemeButton>
            </div>
          </motion.form>
        </motion.div>
      )}
    </AnimatePresence>

      <UniversalSheetImportModal
        isOpen={sheetImportOpen}
        onClose={() => setSheetImportOpen(false)}
        target="subscriptions"
        onImported={() => fetchSubscriptions()}
      />
    </div>
  );
};
