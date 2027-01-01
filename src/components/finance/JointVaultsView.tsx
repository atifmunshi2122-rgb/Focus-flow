import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useApp } from '../../context/AppContext.tsx';
import { api } from '../../lib/api.ts';
import { formatCurrency, toPaise as parseCurrencyInput } from '../../lib/currency.ts';
import { getTodayDateString } from '../../lib/dateTime.ts';
import {
  clearPendingWithdrawAttempt,
  hasConfirmedWithdrawalRequest,
  isDefinitiveWithdrawalRejection,
  loadPendingWithdrawAttempt,
  savePendingWithdrawAttempt,
} from '../../lib/vaultWithdrawalRetry.ts';
import {
  JointVault,
  VaultMember,
  VaultInvitation,
  VaultContribution,
  VaultExpense,
  VaultSettlement,
  VaultWithdrawalRequest,
  VaultSummary,
  VaultActivity,
  ExpenseSplitMode,
} from '../../types/vault.ts';
import { ThemeCard, ThemeButton, ThemeBadge, ThemeInput, ThemeModal, ThemeSelect } from '../ui/ThemePrimitives.tsx';
import {
  AnimatedNumber,
  AnimatedProgressBar,
  MotionStaggerGrid,
  MotionStaggerItem,
  EmptyStateIllustration,
  SkeletonDashboard,
  useMotionPreferences,
} from '../ui/MotionPrimitives.tsx';
import {
  Heart,
  Users,
  Plus,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  TrendingUp,
  Wallet,
  Calendar,
  Share2,
  Copy,
  Check,
  Scale,
  Receipt,
  Sparkles,
  Clock,
  ArrowRight,
  Archive,
  LogOut,
  Info,
  DollarSign,
  ShieldCheck,
  AlertCircle,
  ArrowDownToLine,
  XCircle,
} from 'lucide-react';

interface CreateJointVaultModalProps {
  isOpen: boolean;
  isCreating?: boolean;
  createError?: string | null;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
  currency: string;
  createName: string;
  setCreateName: (value: string) => void;
  createTarget: string;
  setCreateTarget: (value: string) => void;
  createMonthly: string;
  setCreateMonthly: (value: string) => void;
  createDesc: string;
  setCreateDesc: (value: string) => void;
}

const CreateJointVaultModal: React.FC<CreateJointVaultModalProps> = ({
  isOpen,
  isCreating = false,
  createError = null,
  onClose,
  onSubmit,
  currency,
  createName,
  setCreateName,
  createTarget,
  setCreateTarget,
  createMonthly,
  setCreateMonthly,
  createDesc,
  setCreateDesc,
}) => (
  <ThemeModal isOpen={isOpen} onClose={onClose} title="Create Couple Joint Vault">
    <form onSubmit={onSubmit} className="space-y-4">
      {createError && (
        <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-400">
          {createError}
        </div>
      )}
      <div>
        <label className="text-xs font-semibold text-[var(--ff-text-secondary)] block mb-1">Vault Name *</label>
        <ThemeInput
          required
          placeholder="e.g. Dream House Downpayment, Euro Trip"
          value={createName}
          onChange={(e) => setCreateName(e.target.value)}
        />
      </div>
      <div>
        <label className="text-xs font-semibold text-[var(--ff-text-secondary)] block mb-1">Savings Goal ({currency}) *</label>
        <ThemeInput
          required
          type="number"
          min="1"
          step="any"
          placeholder="e.g. 50000"
          value={createTarget}
          onChange={(e) => setCreateTarget(e.target.value)}
        />
      </div>
      <div>
        <label className="text-xs font-semibold text-[var(--ff-text-secondary)] block mb-1">Monthly Target ({currency}) (Optional)</label>
        <ThemeInput
          type="number"
          min="0"
          step="any"
          placeholder="e.g. 5000"
          value={createMonthly}
          onChange={(e) => setCreateMonthly(e.target.value)}
        />
      </div>
      <div>
        <label className="text-xs font-semibold text-[var(--ff-text-secondary)] block mb-1">Description (Optional)</label>
        <ThemeInput
          placeholder="What are you both saving towards?"
          value={createDesc}
          onChange={(e) => setCreateDesc(e.target.value)}
        />
      </div>
      <div className="pt-2 flex justify-end gap-2">
        <ThemeButton variant="secondary" size="sm" type="button" disabled={isCreating} onClick={onClose}>
          Cancel
        </ThemeButton>
        <ThemeButton variant="primary" size="sm" type="submit" disabled={isCreating}>
          {isCreating ? 'Creating Vault...' : 'Create Vault'}
        </ThemeButton>
      </div>
    </form>
  </ThemeModal>
);

interface JoinJointVaultModalProps {
  isOpen: boolean;
  isJoining: boolean;
  joinCode: string;
  joinError: string | null;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
  onCodeChange: (value: string) => void;
}

const JoinJointVaultModal: React.FC<JoinJointVaultModalProps> = ({
  isOpen,
  isJoining,
  joinCode,
  joinError,
  onClose,
  onSubmit,
  onCodeChange,
}) => (
  <ThemeModal isOpen={isOpen} onClose={onClose} title="Join Partner's Vault">
    <form onSubmit={onSubmit} className="space-y-4">
      {joinError && (
        <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 text-xs flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="font-semibold">Unable to Join Vault</p>
            <p className="mt-0.5">{joinError}</p>
          </div>
        </div>
      )}
      <div>
        <label className="text-xs font-semibold text-[var(--ff-text-secondary)] block mb-1">
          Enter 10-12 Character Invite Code *
        </label>
        <ThemeInput
          required
          disabled={isJoining}
          placeholder="e.g. ABC123XYZ"
          value={joinCode}
          onChange={(e) => onCodeChange(e.target.value.toUpperCase())}
        />
        <span className="text-[11px] text-[var(--ff-text-muted)] mt-1 block">
          Ask your partner to generate a single-use invite code from their vault.
        </span>
      </div>
      <div className="pt-2 flex justify-end gap-2">
        <ThemeButton variant="secondary" size="sm" type="button" disabled={isJoining} onClick={onClose}>
          Cancel
        </ThemeButton>
        <ThemeButton variant="primary" size="sm" type="submit" disabled={isJoining || !joinCode.trim()}>
          {isJoining ? 'Joining Vault...' : 'Join Vault'}
        </ThemeButton>
      </div>
    </form>
  </ThemeModal>
);

export interface JointVaultsViewProps {
  initialVaults?: VaultSummary[];
  initialTab?: 'overview' | 'contributions' | 'expenses' | 'withdrawals' | 'activity';
  initialExtraActivity?: VaultActivity[];
  userOverride?: { id?: string; name?: string } | null;
}

export const JointVaultsView: React.FC<JointVaultsViewProps> = ({
  initialVaults,
  initialTab,
  initialExtraActivity,
  userOverride,
} = {}) => {
  const { user: appUser, currency, showToast, refreshKey, confirmAction } = useApp();
  const user = userOverride !== undefined ? userOverride : appUser;
  const [reversalTargetId, setReversalTargetId] = useState<string | null>(null);
  const [reversalReason, setReversalReason] = useState('');
  const [isReversing, setIsReversing] = useState(false);
  const { isDisabled } = useMotionPreferences();

  const [vaults, setVaults] = useState<VaultSummary[]>(initialVaults || []);
  const [selectedVaultId, setSelectedVaultId] = useState<string | null>(
    initialVaults && initialVaults.length > 0 ? initialVaults[0].vault.id : null
  );
  const [activeTab, setActiveTab] = useState<'overview' | 'contributions' | 'expenses' | 'withdrawals' | 'activity'>(
    initialTab || 'overview'
  );
  const [loading, setLoading] = useState(initialVaults ? false : true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Modals
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isCreatingVault, setIsCreatingVault] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [isJoinModalOpen, setIsJoinModalOpen] = useState(false);
  const [isJoining, setIsJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [isInviteModalOpen, setIsInviteModalOpen] = useState(false);
  const [isContributeModalOpen, setIsContributeModalOpen] = useState(false);
  const [isExpenseModalOpen, setIsExpenseModalOpen] = useState(false);
  const [isSettleModalOpen, setIsSettleModalOpen] = useState(false);
  const [isSubmittingSettlement, setIsSubmittingSettlement] = useState(false);
  const [pendingSettlementRequestId, setPendingSettlementRequestId] = useState<string | null>(null);
  const [isRatioModalOpen, setIsRatioModalOpen] = useState(false);

  // Paginated ledger state (extends beyond initial 30 recentActivity items)
  const [extraActivity, setExtraActivity] = useState<VaultActivity[]>(initialExtraActivity || []);
  const [activityCursor, setActivityCursor] = useState<{ timestamp: string; id: string } | null>(null);
  const [hasMoreActivity, setHasMoreActivity] = useState(false);
  const [isLoadingMoreActivity, setIsLoadingMoreActivity] = useState(false);

  // Form states
  const [createName, setCreateName] = useState('');
  const [createDesc, setCreateDesc] = useState('');
  const [createTarget, setCreateTarget] = useState('');
  const [createMonthly, setCreateMonthly] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [activeInvite, setActiveInvite] = useState<VaultInvitation | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  // Contribution Form
  const [contribAmount, setContribAmount] = useState('');
  const [contribDate, setContribDate] = useState(() => getTodayDateString());
  const [contribDesc, setContribDesc] = useState('');

  // Expense Form
  const [expAmount, setExpAmount] = useState('');
  const [expDesc, setExpDesc] = useState('');
  const [expDate, setExpDate] = useState(() => getTodayDateString());
  const [expSplitMode, setExpSplitMode] = useState<ExpenseSplitMode>('equal');

  // Settlement Form
  const [settleAmount, setSettleAmount] = useState('');
  const [settleNotes, setSettleNotes] = useState('');

  // Withdrawal Request & Approval State
  const [isWithdrawModalOpen, setIsWithdrawModalOpen] = useState(false);
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [withdrawReason, setWithdrawReason] = useState('');
  const [isSubmittingWithdrawal, setIsSubmittingWithdrawal] = useState(false);
  const [pendingWithdrawRequestId, setPendingWithdrawRequestId] = useState<string | null>(null);
  const [activeWithdrawalActionId, setActiveWithdrawalActionId] = useState<string | null>(null);
  const [rejectTargetId, setRejectTargetId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [isRejectingWithdrawal, setIsRejectingWithdrawal] = useState(false);
  const seenWithdrawalStatusesRef = React.useRef<Record<string, string>>({});
  const approvalRetryKeysRef = React.useRef<Record<string, string>>({});

  // Ratio Form
  const [ratioPreset, setRatioPreset] = useState<'50/50' | '60/40' | '70/30' | 'custom'>('50/50');
  const [customRatioA, setCustomRatioA] = useState(50);
  const [customRatioB, setCustomRatioB] = useState(50);

  // Load vaults
  const loadVaults = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await api.getJointVaults();
      const safeData = Array.isArray(data) ? data : [];
      setVaults(safeData);
      if (safeData.length > 0 && !selectedVaultId) {
        setSelectedVaultId(safeData[0].vault.id);
      }
    } catch (err: any) {
      console.error('Failed to load joint vaults:', err);
      const code = err?.code || '';
      const status = err?.status;
      const msg = String(err?.message || '');
      if (
        code === 'permission-denied' ||
        msg.includes('permission-denied') ||
        msg.includes('Permission denied') ||
        msg.includes('Missing or insufficient permissions')
      ) {
        setLoadError('Access to joint vaults was denied by security rules. Please verify your account permissions.');
      } else if (
        status === 401 ||
        code === 'AUTH_REQUIRED' ||
        code === 'unauthenticated' ||
        msg.includes('unauthenticated') ||
        msg.includes('Authentication required')
      ) {
        setLoadError('Please sign in with Google to access Couple Shared Vaults.');
      } else if (code === 'unavailable' || msg.includes('unavailable') || msg.includes('Failed to fetch') || msg.includes('network')) {
        setLoadError('Network connection issue. Please check your internet connection and retry.');
      } else {
        setLoadError('Failed to load joint vaults. Please check connection and retry.');
      }
    } finally {
      setLoading(false);
    }
  }, [selectedVaultId]);

  useEffect(() => {
    loadVaults();
  }, [loadVaults, refreshKey]);

  // Active vault summary
  const currentSummary = useMemo(() => {
    return vaults.find((v) => v.vault.id === selectedVaultId) || (vaults.length > 0 ? vaults[0] : null);
  }, [vaults, selectedVaultId]);

  useEffect(() => {
    setExtraActivity([]);
    setActivityCursor(null);
    setHasMoreActivity((currentSummary?.recentActivity?.length || 0) >= 30);
  }, [currentSummary?.vault.id]);

  const allActivity = useMemo(() => {
    const base = currentSummary?.recentActivity || [];
    if (extraActivity.length === 0) return base;
    const seen = new Set<string>();
    const merged: VaultActivity[] = [];
    for (const item of [...base, ...extraActivity]) {
      if (!item || !item.id || seen.has(item.id)) continue;
      seen.add(item.id);
      merged.push(item);
    }
    return merged;
  }, [currentSummary?.recentActivity, extraActivity]);

  const handleLoadMoreActivity = useCallback(async () => {
    if (!currentSummary || isLoadingMoreActivity) return;
    const base = currentSummary.recentActivity || [];
    const fallbackLast = base[base.length - 1];
    const cursor = activityCursor || (fallbackLast ? { timestamp: fallbackLast.timestamp, id: fallbackLast.id } : undefined);
    if (!cursor) {
      setHasMoreActivity(false);
      return;
    }
    setIsLoadingMoreActivity(true);
    try {
      const page = await api.getVaultActivityPage(currentSummary.vault.id, 30, cursor);
      setExtraActivity((prev) => [...prev, ...page.items]);
      setActivityCursor(page.nextCursor);
      setHasMoreActivity(Boolean(page.nextCursor));
    } catch (err) {
      console.warn('[JointVaults] Failed to load older ledger entries:', err);
      showToast('Failed to load older ledger entries', 'error');
    } finally {
      setIsLoadingMoreActivity(false);
    }
  }, [currentSummary, activityCursor, isLoadingMoreActivity, showToast]);

  // Real-time subscription to active vault
  useEffect(() => {
    if (!currentSummary) return;
    const subscribedId = currentSummary.vault.id;
    const myUid = user?.id || 'guest_user';

    // Seed known statuses before listening so initial snapshot does not spam toasts
    for (const w of currentSummary.withdrawalRequests || []) {
      if (w?.id) seenWithdrawalStatusesRef.current[w.id] = w.status;
    }

    const unsub = api.subscribeToVault(
      subscribedId,
      (updated) => {
        if (updated) {
          for (const w of updated.withdrawalRequests || []) {
            if (!w?.id) continue;
            const prevStatus = seenWithdrawalStatusesRef.current[w.id];
            if (prevStatus !== w.status) {
              seenWithdrawalStatusesRef.current[w.id] = w.status;
              if (w.status === 'pending' && w.requestedByUid !== myUid && prevStatus === undefined) {
                showToast(
                  `${w.requestedByName} requested a withdrawal of ${formatCurrency(w.amountPaise, w.currency)} — review to approve or reject.`,
                  'info'
                );
              } else if (prevStatus === 'pending' && w.requestedByUid === myUid) {
                if (w.status === 'approved') {
                  showToast(
                    `${w.approvedByName || 'Your partner'} approved your withdrawal of ${formatCurrency(w.amountPaise, w.currency)}.`,
                    'success'
                  );
                } else if (w.status === 'rejected') {
                  showToast(
                    `${w.rejectedByName || 'Your partner'} rejected your withdrawal request.`,
                    'info'
                  );
                }
              }
            }
          }
          setVaults((prev) => prev.map((v) => (v.vault.id === updated.vault.id ? updated : v)));
        } else {
          // Vault deleted or current user removed from vault -> remove from active list & clear selection
          setVaults((prev) => prev.filter((v) => v.vault.id !== subscribedId));
          setSelectedVaultId((prevId) => (prevId === subscribedId ? null : prevId));
        }
      },
      (err) => {
        console.warn('[JointVaults] Realtime sync listener error:', err);
      }
    );
    return () => unsub();
  }, [currentSummary?.vault.id, user?.id, showToast]);

  // Handlers
  const handleCreateVault = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isCreatingVault) return;
    setCreateError(null);
    const trimmedName = createName.trim();
    if (!trimmedName) {
      setCreateError('Please enter a valid vault name.');
      showToast('Please enter a valid vault name', 'error');
      return;
    }
    const targetPaise = parseCurrencyInput(createTarget);
    if (targetPaise <= 0) {
      setCreateError('Please enter a valid savings target amount.');
      showToast('Please enter a valid savings target amount', 'error');
      return;
    }
    const monthlyPaise = createMonthly ? Math.max(0, parseCurrencyInput(createMonthly)) : Math.round(targetPaise / 10);

    setIsCreatingVault(true);
    try {
      const created = await api.createJointVault({
        name: trimmedName,
        description: createDesc.trim(),
        targetPaise,
        monthlyTargetPaise: monthlyPaise,
        currency,
      });
      showToast(`Created vault "${created.name}"`, 'success');
      setIsCreateModalOpen(false);
      setCreateName('');
      setCreateDesc('');
      setCreateTarget('');
      setCreateMonthly('');
      setCreateError(null);
      setSelectedVaultId(created.id);
      loadVaults();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create vault';
      setCreateError(msg);
      showToast(msg, 'error');
    } finally {
      setIsCreatingVault(false);
    }
  };

  const handleJoinVault = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim() || isJoining) return;

    setIsJoining(true);
    setJoinError(null);

    try {
      const result = await api.acceptVaultInvitation(joinCode.trim());
      showToast(`Joined vault "${result.vault.name}"!`, 'success');
      setIsJoinModalOpen(false);
      setJoinCode('');
      setJoinError(null);
      setSelectedVaultId(result.vault.id);
      await loadVaults();
    } catch (err: any) {
      const msg = String(err?.message || '');
      const status = err?.status;
      const code = String(err?.code || '');

      let friendlyMsg = 'Failed to join vault. Please verify the code and retry.';
      if (code === 'permission-denied' || msg.toLowerCase().includes('missing or insufficient permissions')) {
        friendlyMsg = 'This invitation code is invalid, expired, revoked, sent to a different email, or has already been used.';
      } else if (status === 503 || code === 'FIREBASE_ADMIN_NOT_CONFIGURED') {
        friendlyMsg = 'Joint Vault service is temporarily unavailable. Please retry in a moment.';
      } else if (status === 404 || code === 'NOT_FOUND' || msg.includes('404')) {
        friendlyMsg = 'Joint Vault invitation service is temporarily unreachable (404). Please retry.';
      } else if (status === 401 || code === 'UNAUTHORIZED' || msg.includes('Unauthorized') || msg.includes('Authentication failed')) {
        friendlyMsg = 'Your authentication session has expired. Please sign in again to join this vault.';
      } else if (msg.toLowerCase().includes('different email')) {
        friendlyMsg = 'This invitation was sent to a different email address than your current signed-in account.';
      } else if (msg.toLowerCase().includes('already processed') || msg.toLowerCase().includes('already accepted') || msg.toLowerCase().includes('already used')) {
        friendlyMsg = 'This invitation code has already been used and is no longer valid.';
      } else if (msg.toLowerCase().includes('expired')) {
        friendlyMsg = 'This invitation code has expired. Please ask your partner to generate a new one.';
      } else if (msg.toLowerCase().includes('maximum') || msg.toLowerCase().includes('full') || msg.toLowerCase().includes('2 active members')) {
        friendlyMsg = 'This vault already has the maximum of 2 active partners.';
      } else if (msg.toLowerCase().includes('already a member')) {
        friendlyMsg = 'You are already an active member of this vault.';
      } else if (msg.toLowerCase().includes('network') || msg.toLowerCase().includes('offline') || msg.toLowerCase().includes('failed to fetch')) {
        friendlyMsg = 'Network connection interrupted. Please check your internet connection and retry.';
      } else if (msg) {
        friendlyMsg = msg;
      }

      setJoinError(friendlyMsg);
      showToast(friendlyMsg, 'error');
    } finally {
      setIsJoining(false);
    }
  };

  const handleGenerateInvite = async () => {
    if (!currentSummary) return;
    try {
      const invite = await api.createVaultInvitation(currentSummary.vault.id);
      setActiveInvite(invite);
      setIsInviteModalOpen(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to generate invitation', 'error');
    }
  };

  const handleCopyCode = () => {
    if (!activeInvite) return;
    navigator.clipboard.writeText(activeInvite.inviteCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
    showToast('Single-use invite code copied to clipboard!', 'success');
  };

  const handleAddContribution = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentSummary) return;
    const amountPaise = parseCurrencyInput(contribAmount);
    if (amountPaise <= 0) {
      showToast('Please enter a valid contribution amount', 'error');
      return;
    }

    try {
      await api.addVaultContribution(currentSummary.vault.id, {
        amountPaise,
        date: contribDate,
        description: contribDesc || 'Shared savings contribution',
      });
      showToast('Contribution recorded successfully!', 'success');
      setIsContributeModalOpen(false);
      setContribAmount('');
      setContribDesc('');
      loadVaults();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to record contribution', 'error');
    }
  };

  const applySummaryUpdate = (updatedSummary?: VaultSummary | null) => {
    if (updatedSummary) {
      if (effectiveUserId) {
        const persisted = loadPendingWithdrawAttempt(effectiveUserId, updatedSummary.vault.id);
        const candidateReqId = pendingWithdrawRequestId || persisted?.requestId;
        if (hasConfirmedWithdrawalRequest(updatedSummary.withdrawalRequests, candidateReqId)) {
          clearPendingWithdrawAttempt(effectiveUserId, updatedSummary.vault.id);
          if (pendingWithdrawRequestId && pendingWithdrawRequestId === candidateReqId) {
            setPendingWithdrawRequestId(null);
          }
        }
      }
      setVaults((prev) => prev.map((v) => (v.vault.id === updatedSummary.vault.id ? updatedSummary : v)));
    } else {
      loadVaults();
    }
  };

  const openWithdrawModalForVault = (targetVault: JointVault, summaryReqs: readonly VaultWithdrawalRequest[]) => {
    const saved = effectiveUserId ? loadPendingWithdrawAttempt(effectiveUserId, targetVault.id) : null;
    if (saved) {
      if (hasConfirmedWithdrawalRequest(summaryReqs, saved.requestId)) {
        clearPendingWithdrawAttempt(effectiveUserId, targetVault.id);
      } else {
        setPendingWithdrawRequestId(saved.requestId);
        setWithdrawAmount(saved.amountInput);
        setWithdrawReason(saved.reason);
        setIsWithdrawModalOpen(true);
        api
          .getJointVaults()
          .then((summaries) => {
            const freshSummary = summaries.find((s) => s.vault.id === targetVault.id);
            if (!freshSummary) return;
            applySummaryUpdate(freshSummary);
            if (hasConfirmedWithdrawalRequest(freshSummary.withdrawalRequests, saved.requestId)) {
              showToast('Your previous withdrawal request was already received by the server.', 'info');
              setIsWithdrawModalOpen(false);
            }
          })
          .catch(() => {
            // Keep persisted pendingWithdrawRequestId when verification cannot reach server
          });
        return;
      }
    }
    setWithdrawAmount('');
    setWithdrawReason('');
    setPendingWithdrawRequestId(null);
    setIsWithdrawModalOpen(true);
  };

  const handleCreateWithdrawalRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentSummary || isSubmittingWithdrawal) return;
    const amountPaise = parseCurrencyInput(withdrawAmount);
    const availablePaise =
      currentSummary.availableForWithdrawalPaise ??
      currentSummary.currentBalancePaise ??
      currentSummary.totalContributedPaise;

    if (amountPaise <= 0) {
      showToast('Withdrawal amount must be greater than zero', 'error');
      return;
    }
    if (amountPaise > availablePaise) {
      showToast(
        `Amount exceeds available balance (${formatCurrency(availablePaise, currentSummary.vault.currency)})`,
        'error'
      );
      return;
    }

    const reqId = pendingWithdrawRequestId || `wdr_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    if (!pendingWithdrawRequestId) setPendingWithdrawRequestId(reqId);
    if (effectiveUserId) {
      savePendingWithdrawAttempt(effectiveUserId, currentSummary.vault.id, {
        requestId: reqId,
        amountInput: withdrawAmount,
        reason: withdrawReason,
        updatedAt: new Date().toISOString(),
      });
    }

    setIsSubmittingWithdrawal(true);
    try {
      const res = await api.createVaultWithdrawalRequest(currentSummary.vault.id, {
        amountPaise,
        reason: withdrawReason.trim() || undefined,
        requestId: reqId,
      });
      if (effectiveUserId) {
        clearPendingWithdrawAttempt(effectiveUserId, currentSummary.vault.id);
      }
      showToast('Withdrawal request sent for partner approval!', 'success');
      setIsWithdrawModalOpen(false);
      setWithdrawAmount('');
      setWithdrawReason('');
      setPendingWithdrawRequestId(null);
      applySummaryUpdate(res.summary);
    } catch (err) {
      if (isDefinitiveWithdrawalRejection(err)) {
        if (effectiveUserId) {
          clearPendingWithdrawAttempt(effectiveUserId, currentSummary.vault.id);
        }
        setPendingWithdrawRequestId(null);
      }
      showToast(err instanceof Error ? err.message : 'Failed to submit withdrawal request', 'error');
    } finally {
      setIsSubmittingWithdrawal(false);
    }
  };

  const handleApproveWithdrawal = async (req: VaultWithdrawalRequest) => {
    if (!currentSummary || activeWithdrawalActionId) return;
    setActiveWithdrawalActionId(req.id);
    if (!approvalRetryKeysRef.current[req.id]) {
      approvalRetryKeysRef.current[req.id] = `approve_${req.id}_${Date.now()}`;
    }
    const stableRequestId = approvalRetryKeysRef.current[req.id];
    try {
      const res = await api.approveVaultWithdrawalRequest(currentSummary.vault.id, req.id, {
        requestId: stableRequestId,
      });
      delete approvalRetryKeysRef.current[req.id];
      showToast(
        `Approved withdrawal of ${formatCurrency(req.amountPaise, currentSummary.vault.currency)}`,
        'success'
      );
      applySummaryUpdate(res.summary);
    } catch (err: any) {
      const status = err?.status;
      if (status === 403 || status === 404 || status === 409) {
        delete approvalRetryKeysRef.current[req.id];
      }
      showToast(err instanceof Error ? err.message : 'Failed to approve withdrawal', 'error');
    } finally {
      setActiveWithdrawalActionId(null);
    }
  };

  const handleConfirmRejectWithdrawal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentSummary || !rejectTargetId || isRejectingWithdrawal) return;
    setIsRejectingWithdrawal(true);
    try {
      const res = await api.rejectVaultWithdrawalRequest(currentSummary.vault.id, rejectTargetId, {
        reason: rejectReason.trim() || undefined,
      });
      showToast('Withdrawal request rejected. Vault balance unchanged.', 'info');
      setRejectTargetId(null);
      setRejectReason('');
      applySummaryUpdate(res.summary);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to reject withdrawal', 'error');
    } finally {
      setIsRejectingWithdrawal(false);
    }
  };

  const handleCancelWithdrawal = async (req: VaultWithdrawalRequest) => {
    if (!currentSummary || activeWithdrawalActionId) return;
    setActiveWithdrawalActionId(req.id);
    try {
      const res = await api.cancelVaultWithdrawalRequest(currentSummary.vault.id, req.id);
      showToast('Withdrawal request cancelled.', 'info');
      applySummaryUpdate(res.summary);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to cancel withdrawal', 'error');
    } finally {
      setActiveWithdrawalActionId(null);
    }
  };

  const handleReverseContribution = (contribId: string) => {
    if (!currentSummary) return;
    setReversalTargetId(contribId);
    setReversalReason('');
  };

  const handleConfirmReverseContribution = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentSummary || !reversalTargetId) return;
    const reason = reversalReason.trim();
    if (!reason) {
      showToast('Please enter a reason for reversing this contribution.', 'error');
      return;
    }

    setIsReversing(true);
    try {
      await api.reverseVaultContribution(currentSummary.vault.id, reversalTargetId, reason);
      showToast('Contribution reversed successfully', 'success');
      setReversalTargetId(null);
      setReversalReason('');
      loadVaults();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to reverse contribution', 'error');
    } finally {
      setIsReversing(false);
    }
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentSummary) return;
    const amountPaise = parseCurrencyInput(expAmount);
    if (amountPaise <= 0) {
      showToast('Please enter a valid expense amount', 'error');
      return;
    }

    try {
      await api.addVaultExpense(currentSummary.vault.id, {
        amountPaise,
        description: expDesc.trim(),
        date: expDate,
        splitMode: expSplitMode,
      });
      showToast('Shared expense recorded!', 'success');
      setIsExpenseModalOpen(false);
      setExpAmount('');
      setExpDesc('');
      loadVaults();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to record shared expense', 'error');
    }
  };

  const handleRecordSettlement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentSummary || !currentSummary.settlement) return;
    const amountPaise = parseCurrencyInput(settleAmount);
    if (amountPaise <= 0) {
      showToast('Please enter a valid settlement payment amount', 'error');
      return;
    }

    if (isSubmittingSettlement) return;

    if ((currentSummary.settlement.unresolvedExpenseCount || 0) > 0) {
      showToast('Settlement blocked: resolve legacy expenses needing share review first.', 'error');
      return;
    }

    const { debtorUid, creditorUid, debtorName, creditorName, netBalancePaise, settled } =
      currentSummary.settlement;
    if (settled || netBalancePaise === 0) {
      showToast('This vault is already settled', 'error');
      return;
    }
    if (!debtorUid || !creditorUid) return;
    if (!user?.id || user.id !== debtorUid || user.id === creditorUid) {
      showToast(
        `Only ${debtorName || 'the debtor'} can record a settlement payment to ${creditorName || 'the creditor'}`,
        'error'
      );
      return;
    }
    const maxOutstandingPaise = Math.abs(netBalancePaise);
    if (amountPaise > maxOutstandingPaise) {
      showToast(
        `Settlement cannot exceed outstanding debt (${formatCurrency(maxOutstandingPaise, currentSummary.vault.currency)})`,
        'error'
      );
      return;
    }

    const requestId =
      pendingSettlementRequestId ||
      (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `stl_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
    if (!pendingSettlementRequestId) {
      setPendingSettlementRequestId(requestId);
    }

    setIsSubmittingSettlement(true);
    try {
      await api.recordVaultSettlement(currentSummary.vault.id, {
        toUid: creditorUid,
        toName: creditorName || 'Partner',
        amountPaise,
        notes: settleNotes || 'Reimbursement settlement',
        requestId,
      });
      showToast('Settlement payment recorded!', 'success');
      setPendingSettlementRequestId(null);
      setIsSettleModalOpen(false);
      setSettleAmount('');
      setSettleNotes('');
      loadVaults();
    } catch (err) {
      // Preserve pendingSettlementRequestId on failure so retries reuse the same idempotency key
      showToast(err instanceof Error ? err.message : 'Failed to record settlement', 'error');
    } finally {
      setIsSubmittingSettlement(false);
    }
  };

  const handleUpdateRatio = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentSummary) return;
    const memberUids = currentSummary.vault.memberUids;
    if (memberUids.length < 2) return;

    let ratioA = 50;
    let ratioB = 50;
    if (ratioPreset === '60/40') {
      ratioA = 60;
      ratioB = 40;
    } else if (ratioPreset === '70/30') {
      ratioA = 70;
      ratioB = 30;
    } else if (ratioPreset === 'custom') {
      ratioA = customRatioA;
      ratioB = customRatioB;
    }

    if (ratioA + ratioB !== 100) {
      showToast('Ratios must sum to exactly 100%', 'error');
      return;
    }

    try {
      await api.updateVaultRatio(currentSummary.vault.id, {
        [memberUids[0]]: ratioA,
        [memberUids[1]]: ratioB,
      });
      showToast('Target contribution ratio updated!', 'success');
      setIsRatioModalOpen(false);
      loadVaults();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update ratio', 'error');
    }
  };

  const handleLeaveVault = async () => {
    if (!currentSummary) return;
    if (currentSummary.vault.memberUids.length <= 1) {
      showToast('As the only remaining member, you cannot leave the vault. Please archive the vault instead.', 'info');
      return;
    }
    const confirmed = await confirmAction({
      title: 'Leave Joint Vault',
      message: 'Are you sure you want to leave this vault? Your historical contributions will remain recorded in the vault ledger.',
      confirmLabel: 'Leave Vault',
      tone: 'danger',
    });
    if (!confirmed) return;
    try {
      const res = await api.leaveVault(currentSummary.vault.id);
      if (res) {
        showToast('You have left the vault', 'info');
        setSelectedVaultId(null);
        loadVaults();
      } else {
        showToast('Failed to leave vault: server rejected the request', 'error');
      }
    } catch (err: any) {
      if (err?.code === 'LAST_MEMBER_MUST_ARCHIVE' || String(err?.message || '').includes('archive')) {
        showToast('As the only remaining member, you must archive the vault instead of leaving.', 'info');
      } else {
        showToast(err instanceof Error ? err.message : 'Failed to leave vault', 'error');
      }
    }
  };

  const handleArchiveVault = async () => {
    if (!currentSummary) return;
    const confirmed = await confirmAction({
      title: 'Archive Joint Vault',
      message: 'Are you sure you want to archive this vault? It will become read-only.',
      confirmLabel: 'Archive',
      tone: 'warning',
    });
    if (!confirmed) return;
    try {
      await api.archiveVault(currentSummary.vault.id);
      showToast('Vault archived', 'info');
      loadVaults();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to archive vault', 'error');
    }
  };

  if (loading && vaults.length === 0) {
    return <SkeletonDashboard />;
  }

  if (loadError && vaults.length === 0) {
    return (
      <>
        <ThemeCard className="p-8 text-center my-6">
          <div className="max-w-md mx-auto flex flex-col items-center">
            <div className="w-12 h-12 rounded-full bg-red-500/10 text-red-500 flex items-center justify-center mb-4">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h3 className="text-base font-semibold text-[var(--ff-text-primary)] mb-1">
              Unable to Load Joint Vaults
            </h3>
            <p className="text-sm text-[var(--ff-text-muted)] mb-5">{loadError}</p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <ThemeButton variant="primary" size="sm" onClick={loadVaults}>
                <RotateCcw className="w-4 h-4 mr-2" />
                <span>Retry Connection</span>
              </ThemeButton>
              <ThemeButton
                variant="secondary"
                size="sm"
                onClick={() => {
                  setIsCreateModalOpen(true);
                }}
              >
                <Plus className="w-4 h-4 mr-1.5" />
                <span>Create Joint Vault</span>
              </ThemeButton>
              <ThemeButton
                variant="secondary"
                size="sm"
                onClick={() => {
                  setIsJoinModalOpen(true);
                }}
              >
                <Users className="w-4 h-4 mr-1.5" />
                <span>Join with Code</span>
              </ThemeButton>
            </div>
          </div>
        </ThemeCard>
        <CreateJointVaultModal
          isOpen={isCreateModalOpen}
          isCreating={isCreatingVault}
          createError={createError}
          onClose={() => {
            if (!isCreatingVault) {
              setIsCreateModalOpen(false);
              setCreateError(null);
            }
          }}
          onSubmit={handleCreateVault}
          currency={currency}
          createName={createName}
          setCreateName={setCreateName}
          createTarget={createTarget}
          setCreateTarget={setCreateTarget}
          createMonthly={createMonthly}
          setCreateMonthly={setCreateMonthly}
          createDesc={createDesc}
          setCreateDesc={setCreateDesc}
        />
        <JoinJointVaultModal
          isOpen={isJoinModalOpen}
          isJoining={isJoining}
          joinCode={joinCode}
          joinError={joinError}
          onClose={() => {
            if (!isJoining) {
              setIsJoinModalOpen(false);
              setJoinError(null);
            }
          }}
          onSubmit={handleJoinVault}
          onCodeChange={(val) => {
            setJoinCode(val);
            if (joinError) setJoinError(null);
          }}
        />
      </>
    );
  }

  if (vaults.length === 0) {
    return (
      <div className="space-y-6">
        <ThemeCard className="p-10 text-center">
          <EmptyStateIllustration
            icon={<Heart className="w-10 h-10 text-rose-500" />}
            title="Couple Shared Savings (Joint Vaults)"
            description="Create a shared savings vault with your partner, contribute towards mutual goals, record joint expenses, and calculate automatic settlements while keeping your personal finance completely private."
            action={
              <div className="flex flex-wrap items-center justify-center gap-3 mt-4">
                <ThemeButton variant="primary" size="sm" onClick={() => setIsCreateModalOpen(true)}>
                  <Plus className="w-4 h-4 mr-1.5" />
                  <span>Create Joint Vault</span>
                </ThemeButton>
                <ThemeButton variant="secondary" size="sm" onClick={() => setIsJoinModalOpen(true)}>
                  <Users className="w-4 h-4 mr-1.5" />
                  <span>Join with Invite Code</span>
                </ThemeButton>
              </div>
            }
          />
        </ThemeCard>

        {/* Create Modal */}
        <CreateJointVaultModal
          isOpen={isCreateModalOpen}
          isCreating={isCreatingVault}
          createError={createError}
          onClose={() => {
            if (!isCreatingVault) {
              setIsCreateModalOpen(false);
              setCreateError(null);
            }
          }}
          onSubmit={handleCreateVault}
          currency={currency}
          createName={createName}
          setCreateName={setCreateName}
          createTarget={createTarget}
          setCreateTarget={setCreateTarget}
          createMonthly={createMonthly}
          setCreateMonthly={setCreateMonthly}
          createDesc={createDesc}
          setCreateDesc={setCreateDesc}
        />

        {/* Join Modal */}
        <ThemeModal
          isOpen={isJoinModalOpen}
          onClose={() => {
            if (!isJoining) {
              setIsJoinModalOpen(false);
              setJoinError(null);
            }
          }}
          title="Join Partner's Vault"
        >
          <form onSubmit={handleJoinVault} className="space-y-4">
            {joinError && (
              <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="flex-1">
                  <p className="font-semibold">Unable to Join Vault</p>
                  <p className="mt-0.5">{joinError}</p>
                </div>
              </div>
            )}
            <div>
              <label className="text-xs font-semibold text-[var(--ff-text-secondary)] block mb-1">
                Enter 10-12 Character Invite Code *
              </label>
              <ThemeInput
                required
                disabled={isJoining}
                placeholder="e.g. ABC123XYZ"
                value={joinCode}
                onChange={(e) => {
                  setJoinCode(e.target.value.toUpperCase());
                  if (joinError) setJoinError(null);
                }}
              />
              <span className="text-[11px] text-[var(--ff-text-muted)] mt-1 block">
                Ask your partner to generate a single-use invite code from their vault.
              </span>
            </div>
            <div className="pt-2 flex justify-end gap-2">
              <ThemeButton
                variant="secondary"
                size="sm"
                type="button"
                disabled={isJoining}
                onClick={() => {
                  setIsJoinModalOpen(false);
                  setJoinError(null);
                }}
              >
                Cancel
              </ThemeButton>
              <ThemeButton
                variant="primary"
                size="sm"
                type="submit"
                disabled={isJoining || !joinCode.trim()}
              >
                {isJoining ? 'Joining Vault...' : 'Join Vault'}
              </ThemeButton>
            </div>
          </form>
        </ThemeModal>
      </div>
    );
  }

  const {
    vault,
    members,
    totalContributedPaise,
    remainingTargetPaise,
    progressPercentage,
    memberStats,
    settlement,
    milestones,
    recentActivity,
    totalWithdrawnPaise = 0,
    currentBalancePaise = totalContributedPaise,
    pendingWithdrawalPaise = 0,
    availableForWithdrawalPaise = totalContributedPaise,
    withdrawalRequests = [],
  } = currentSummary!;
  const pendingWithdrawals = withdrawalRequests.filter((w) => w.status === 'pending');
  const effectiveUserId = user?.id || 'guest_user';
  const isFull = vault.memberUids.length >= 2;
  const isCreator = vault.createdBy === effectiveUserId;

  return (
    <div className="space-y-6">
      {/* Top Header & Vault Selector */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-[var(--ff-border)]">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-rose-500/10 text-rose-500 flex items-center justify-center shrink-0">
            <Heart className="w-5 h-5 fill-current" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-[var(--ff-text-primary)]">{vault.name}</h2>
              <ThemeBadge tone={vault.status === 'active' ? 'accent' : 'neutral'}>
                {vault.status.toUpperCase()}
              </ThemeBadge>
            </div>
            <p className="text-xs text-[var(--ff-text-muted)]">
              {vault.description || 'Couple Shared Savings & Joint Expense Ledger'}
            </p>
          </div>
        </div>

        {/* Vault Actions */}
        <div className="flex flex-wrap items-center gap-2">
          {vaults.length > 1 && (
            <ThemeSelect
              value={vault.id}
              onChange={(e) => setSelectedVaultId(e.target.value)}
              className="text-xs"
              aria-label="Select active vault"
            >
              {vaults.map((v) => (
                <option key={v.vault.id} value={v.vault.id}>
                  {v.vault.name}
                </option>
              ))}
            </ThemeSelect>
          )}

          {!isFull && vault.status === 'active' && (
            <ThemeButton variant="secondary" size="xs" onClick={handleGenerateInvite}>
              <Share2 className="w-3.5 h-3.5 mr-1 text-rose-500" />
              <span>Invite Partner</span>
            </ThemeButton>
          )}

          {isFull && vault.status === 'active' && (
            <ThemeButton variant="secondary" size="xs" onClick={() => setIsRatioModalOpen(true)}>
              <Scale className="w-3.5 h-3.5 mr-1" />
              <span>Target Ratio</span>
            </ThemeButton>
          )}

          <ThemeButton variant="primary" size="xs" onClick={() => setIsContributeModalOpen(true)}>
            <Plus className="w-3.5 h-3.5 mr-1" />
            <span>Contribute</span>
          </ThemeButton>

          {vault.status === 'active' && (
            <ThemeButton
              variant="secondary"
              size="xs"
              disabled={availableForWithdrawalPaise <= 0}
              onClick={() => openWithdrawModalForVault(vault, withdrawalRequests)}
              title={
                availableForWithdrawalPaise <= 0
                  ? 'No available balance to withdraw'
                  : 'Request a dual-partner approved withdrawal'
              }
            >
              <ArrowDownToLine className="w-3.5 h-3.5 mr-1 text-amber-500" />
              <span>Withdraw</span>
            </ThemeButton>
          )}

          {isFull && (
            <ThemeButton variant="secondary" size="xs" onClick={() => setIsExpenseModalOpen(true)}>
              <Receipt className="w-3.5 h-3.5 mr-1" />
              <span>Joint Expense</span>
            </ThemeButton>
          )}

          <ThemeButton variant="ghost" size="xs" onClick={() => setIsCreateModalOpen(true)} title="Create another vault">
            <Plus className="w-3.5 h-3.5" />
          </ThemeButton>

          <ThemeButton
            variant="secondary"
            size="xs"
            onClick={() => {
              setJoinError(null);
              setIsJoinModalOpen(true);
            }}
            title="Join partner's vault with invite code"
          >
            <Users className="w-3.5 h-3.5 mr-1" />
            <span>Join with Code</span>
          </ThemeButton>
        </div>
      </div>

      {/* KPI Cards Grid */}
      <MotionStaggerGrid className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4" style={{ gap: 'var(--ff-grid-gap)' }}>
        {/* Current Vault Balance */}
        <MotionStaggerItem>
          <ThemeCard variant="3d" className="p-4 space-y-2">
            <div className="flex items-center justify-between text-xs text-[var(--ff-text-muted)]">
              <span className="font-semibold">Vault Balance</span>
              <Wallet className="w-4 h-4 text-emerald-500" />
            </div>
            <div className="text-2xl font-bold font-mono text-[var(--ff-text-primary)]">
              <AnimatedNumber value={currentBalancePaise} format={(p) => formatCurrency(p, vault.currency)} />
            </div>
            <div className="flex items-center justify-between text-[11px] text-[var(--ff-text-muted)]">
              <span>Goal: {formatCurrency(vault.targetPaise, vault.currency)}</span>
              <span className="font-semibold text-emerald-500">{progressPercentage}%</span>
            </div>
            <AnimatedProgressBar value={currentBalancePaise} max={vault.targetPaise} tone="success" heightClass="h-2" />
            {(totalWithdrawnPaise > 0 || pendingWithdrawalPaise > 0) && (
              <div className="text-[10px] text-[var(--ff-text-muted)] flex flex-wrap gap-x-2 gap-y-0.5 pt-0.5">
                <span>Contributed: {formatCurrency(totalContributedPaise, vault.currency)}</span>
                {totalWithdrawnPaise > 0 && <span>· Withdrawn: {formatCurrency(totalWithdrawnPaise, vault.currency)}</span>}
                {pendingWithdrawalPaise > 0 && (
                  <span className="text-amber-400">
                    · Pending: {formatCurrency(pendingWithdrawalPaise, vault.currency)} (Avail:{' '}
                    {formatCurrency(availableForWithdrawalPaise, vault.currency)})
                  </span>
                )}
              </div>
            )}
          </ThemeCard>
        </MotionStaggerItem>

        {/* Remaining to Target */}
        <MotionStaggerItem>
          <ThemeCard variant="3d" className="p-4 space-y-2">
            <div className="flex items-center justify-between text-xs text-[var(--ff-text-muted)]">
              <span className="font-semibold">Remaining Target</span>
              <TrendingUp className="w-4 h-4 text-[var(--ff-accent)]" />
            </div>
            <div className="text-2xl font-bold font-mono text-[var(--ff-text-primary)]">
              <AnimatedNumber value={remainingTargetPaise} format={(p) => formatCurrency(p, vault.currency)} />
            </div>
            <span className="text-[11px] text-[var(--ff-text-muted)] block">
              Monthly target: {formatCurrency(vault.monthlyTargetPaise, vault.currency)}
            </span>
          </ThemeCard>
        </MotionStaggerItem>

        {/* Active Member A Breakdown */}
        {(() => {
          const activeMembers = members.filter(
            (m) => m.status === 'active' || (m.status == null && (!Array.isArray(vault.memberUids) || vault.memberUids.includes(m.uid)))
          );
          const activeA = activeMembers[0];
          const activeB = activeMembers[1];
          return (
            <>
              {activeA && memberStats[activeA.uid] && (
                <MotionStaggerItem>
                  <ThemeCard variant="3d" className="p-4 space-y-2">
                    <div className="flex items-center justify-between text-xs text-[var(--ff-text-muted)]">
                      <span className="font-semibold truncate">{activeA.name}</span>
                      <ThemeBadge tone="accent">{memberStats[activeA.uid].targetRatioPercent}% Target</ThemeBadge>
                    </div>
                    <div className="text-xl font-bold font-mono text-[var(--ff-text-primary)]">
                      {formatCurrency(memberStats[activeA.uid].totalPaise, vault.currency)}
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[var(--ff-text-muted)]">
                      <span>Target: {formatCurrency(memberStats[activeA.uid].targetSharePaise, vault.currency)}</span>
                      <span className="font-semibold">{memberStats[activeA.uid].progressPercent}%</span>
                    </div>
                    <AnimatedProgressBar
                      value={memberStats[activeA.uid].totalPaise}
                      max={memberStats[activeA.uid].targetSharePaise}
                      tone="accent"
                      heightClass="h-1.5"
                    />
                  </ThemeCard>
                </MotionStaggerItem>
              )}

              {/* Active Member B Breakdown or Invite Partner Placeholder */}
              {activeB && memberStats[activeB.uid] ? (
                <MotionStaggerItem>
                  <ThemeCard variant="3d" className="p-4 space-y-2">
                    <div className="flex items-center justify-between text-xs text-[var(--ff-text-muted)]">
                      <span className="font-semibold truncate">{activeB.name}</span>
                      <ThemeBadge tone="accent">{memberStats[activeB.uid].targetRatioPercent}% Target</ThemeBadge>
                    </div>
                    <div className="text-xl font-bold font-mono text-[var(--ff-text-primary)]">
                      {formatCurrency(memberStats[activeB.uid].totalPaise, vault.currency)}
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[var(--ff-text-muted)]">
                      <span>Target: {formatCurrency(memberStats[activeB.uid].targetSharePaise, vault.currency)}</span>
                      <span className="font-semibold">{memberStats[activeB.uid].progressPercent}%</span>
                    </div>
                    <AnimatedProgressBar
                      value={memberStats[activeB.uid].totalPaise}
                      max={memberStats[activeB.uid].targetSharePaise}
                      tone="accent"
                      heightClass="h-1.5"
                    />
                  </ThemeCard>
                </MotionStaggerItem>
              ) : (
                <MotionStaggerItem>
                  <ThemeCard variant="3d" className="p-4 flex flex-col justify-center items-center text-center space-y-2">
                    <Users className="w-6 h-6 text-[var(--ff-text-muted)]" />
                    <span className="text-xs font-semibold text-[var(--ff-text-primary)]">Partner Not Joined</span>
                    <ThemeButton variant="secondary" size="xs" onClick={handleGenerateInvite}>
                      <Share2 className="w-3 h-3 mr-1" />
                      <span>Invite Partner</span>
                    </ThemeButton>
                  </ThemeCard>
                </MotionStaggerItem>
              )}
            </>
          );
        })()}
      </MotionStaggerGrid>

      {/* Net Settlement Banner if shared expenses exist */}
      {settlement && settlement.totalExpensesPaise > 0 && (
        <div
          className={`p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${settlement.settled
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
              : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
            }`}
        >
          <div className="flex items-center gap-3">
            <Scale className="w-5 h-5 shrink-0" />
            <div>
              <h4 className="text-xs font-bold text-[var(--ff-text-primary)]">
                {settlement.settled ? 'Joint Expenses Fully Settled' : 'Outstanding Expense Settlement'}
              </h4>
              <p className="text-xs text-[var(--ff-text-muted)]">
                {settlement.settled
                  ? 'All shared expenses are completely balanced. Neither partner owes reimbursement.'
                  : `${settlement.debtorName} owes ${settlement.creditorName} ${formatCurrency(
                    Math.abs(settlement.netBalancePaise),
                    vault.currency
                  )} to balance shared expenses.`}
              </p>
              {(settlement.unresolvedExpenseCount || 0) > 0 && (
                <p className="text-[11px] font-medium text-amber-600 dark:text-amber-300 mt-1">
                  {settlement.unresolvedExpenseCount} legacy expense(s) require share review (needs_review) and are excluded from settlement until resolved.
                </p>
              )}
            </div>
          </div>

          {!settlement.settled && (
            (settlement.unresolvedExpenseCount || 0) > 0 ? (
              <span className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 shrink-0">
                Settlement blocked until share review is resolved
              </span>
            ) : user?.id && settlement.debtorUid && user.id === settlement.debtorUid && user.id !== settlement.creditorUid ? (
              <ThemeButton variant="primary" size="xs" onClick={() => setIsSettleModalOpen(true)} className="shrink-0">
                <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                <span>Record Settlement</span>
              </ThemeButton>
            ) : (
              <span className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 shrink-0">
                Awaiting payment from {settlement.debtorName}
              </span>
            )
          )}
        </div>
      )}

      {/* Milestones Progress Tracker */}
      <ThemeCard className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-500" />
            <span className="text-xs font-bold text-[var(--ff-text-primary)]">Savings Milestones</span>
            {(() => {
              const contribMonths = new Map<string, Set<string>>();
              for (const act of recentActivity || []) {
                if (act.type === 'contribution_added' && act.timestamp && act.actorUid) {
                  const mk = act.timestamp.slice(0, 7);
                  if (!contribMonths.has(mk)) contribMonths.set(mk, new Set());
                  contribMonths.get(mk)!.add(act.actorUid);
                }
              }
              const dualMonths = Array.from(contribMonths.entries())
                .filter(([, uids]) => uids.size >= Math.min(2, Math.max(1, vault.memberUids.length)))
                .map(([mk]) => mk)
                .sort()
                .reverse();
              let streak = 0;
              const now = new Date();
              for (let i = 0; i < 24; i++) {
                const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
                const mk = d.toISOString().slice(0, 7);
                if (dualMonths.includes(mk)) streak++;
                else if (i > 0) break;
              }
              return (
                <ThemeBadge tone={streak > 0 ? 'success' : 'neutral'}>
                  🔥 {streak}mo Couple Streak
                </ThemeBadge>
              );
            })()}
          </div>
          <span className="text-[11px] text-[var(--ff-text-muted)]">
            {milestones.filter((m) => m.achieved).length} of 4 Milestones Unlocked
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {milestones.map((m) => (
            <div
              key={m.percent}
              className={`p-2.5 rounded-lg border text-center transition-all ${m.achieved
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                  : 'border-[var(--ff-border)] bg-[var(--ff-card-bg)] text-[var(--ff-text-muted)] opacity-60'
                }`}
            >
              <div className="text-xs font-bold">{m.percent}% Target</div>
              <div className="text-[11px] font-mono mt-0.5">{formatCurrency(m.targetPaise, vault.currency, { compact: true })}</div>
              <span className="text-[10px] font-semibold mt-1 block">
                {m.achieved ? '✓ Achieved' : 'Pending'}
              </span>
            </div>
          ))}
        </div>
      </ThemeCard>

      {/* Pending Dual-Partner Withdrawal Requests Banner */}
      {pendingWithdrawals.length > 0 && (
        <div className="space-y-2" data-testid="pending-withdrawals-banner">
          {pendingWithdrawals.map((req) => {
            const isRequester = req.requestedByUid === effectiveUserId;
            const isBusy = activeWithdrawalActionId === req.id;
            return (
              <div
                key={req.id}
                className="p-4 rounded-xl border border-amber-500/35 bg-amber-500/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-3">
                  <ArrowDownToLine className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-xs font-bold text-[var(--ff-text-primary)]">
                        Pending Withdrawal Request: {formatCurrency(req.amountPaise, req.currency)}
                      </h4>
                      <ThemeBadge tone="warning">Pending Partner Approval</ThemeBadge>
                    </div>
                    <p className="text-xs text-[var(--ff-text-secondary)]">
                      Requested by <strong>{req.requestedByName}</strong>
                      {req.reason ? ` — "${req.reason}"` : ''}
                    </p>
                    <p className="text-[11px] text-[var(--ff-text-muted)]">
                      {isRequester
                        ? 'Awaiting your partner’s approval. Vault balance will not change until approved.'
                        : 'Requires your approval before funds are deducted from the shared vault.'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {isRequester ? (
                    <ThemeButton
                      variant="secondary"
                      size="xs"
                      disabled={isBusy}
                      onClick={() => handleCancelWithdrawal(req)}
                    >
                      <XCircle className="w-3.5 h-3.5 mr-1" />
                      <span>{isBusy ? 'Cancelling...' : 'Cancel Request'}</span>
                    </ThemeButton>
                  ) : (
                    <>
                      <ThemeButton
                        variant="secondary"
                        size="xs"
                        disabled={isBusy}
                        onClick={() => {
                          setRejectTargetId(req.id);
                          setRejectReason('');
                        }}
                      >
                        <XCircle className="w-3.5 h-3.5 mr-1 text-rose-400" />
                        <span>Reject Withdrawal</span>
                      </ThemeButton>
                      <ThemeButton
                        variant="primary"
                        size="xs"
                        disabled={isBusy}
                        onClick={() => handleApproveWithdrawal(req)}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                        <span>{isBusy ? 'Approving...' : 'Approve Withdrawal'}</span>
                      </ThemeButton>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Navigation Subtabs: Overview / Contributions / Expenses / Withdrawals / Activity */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--ff-border)] pb-2 text-xs font-semibold">
        {(['overview', 'contributions', 'expenses', 'withdrawals', 'activity'] as const).map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-3 py-1.5 rounded-lg capitalize transition-colors flex items-center gap-1.5 ${activeTab === tab
                ? 'bg-[var(--ff-accent-soft)] text-[var(--ff-accent-text)]'
                : 'text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)]'
              }`}
          >
            <span>{tab}</span>
            {tab === 'withdrawals' && pendingWithdrawals.length > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-amber-500/20 text-amber-400 text-[10px] font-bold">
                {pendingWithdrawals.length}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Subtab 1: Overview & Member Ledger */}
      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <ThemeCard className="p-4 space-y-3">
            <h4 className="text-xs font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[var(--ff-accent)]" />
              <span>Privacy &amp; Data Isolation Invariants</span>
            </h4>
            <ul className="text-xs text-[var(--ff-text-muted)] space-y-2 list-disc pl-4">
              <li>Each partner can only see records specifically belonging to this Joint Vault.</li>
              <li>Your personal Income, Expenses, Bills, Tasks, Habits and Study data remain strictly private.</li>
              <li>Vault currency is locked to <strong>{vault.currency}</strong> and cannot be altered.</li>
              <li>Contributions and reimbursements are stored with minor unit precision (zero penny-drift).</li>
            </ul>
          </ThemeCard>

          <ThemeCard className="p-4 space-y-3">
            <h4 className="text-xs font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
              <Users className="w-4 h-4 text-rose-500" />
              <span>
                Vault Members (
                {
                  members.filter(
                    (m) => m.status === 'active' || (m.status == null && (!Array.isArray(vault.memberUids) || vault.memberUids.includes(m.uid)))
                  ).length
                }
                /2)
              </span>
            </h4>
            <div className="space-y-2">
              {members.map((m) => (
                <div key={m.uid} className="flex items-center justify-between p-2 rounded-lg bg-[var(--ff-surface-subtle)] text-xs">
                  <div>
                    <span className="font-semibold text-[var(--ff-text-primary)]">{m.name}</span>
                    <span className="text-[11px] text-[var(--ff-text-muted)] ml-2">({m.role})</span>
                  </div>
                  <ThemeBadge tone={m.status === 'active' ? 'accent' : 'neutral'}>
                    {m.status}
                  </ThemeBadge>
                </div>
              ))}
            </div>

            <div className="pt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              {vault.memberUids.length > 1 ? (
                <ThemeButton variant="ghost" size="xs" onClick={handleLeaveVault} className="text-rose-400">
                  <LogOut className="w-3.5 h-3.5 mr-1" />
                  <span>Leave Vault</span>
                </ThemeButton>
              ) : (
                <span className="text-[11px] text-[var(--ff-text-muted)] italic">
                  Sole member: archive vault to close
                </span>
              )}
              {(isCreator || vault.memberUids.length <= 1) && (
                <ThemeButton variant="ghost" size="xs" onClick={handleArchiveVault}>
                  <Archive className="w-3.5 h-3.5 mr-1" />
                  <span>Archive Vault</span>
                </ThemeButton>
              )}
            </div>
          </ThemeCard>
        </div>
      )}

      {/* Subtab 2: Contributions Ledger */}
      {activeTab === 'contributions' && (
        <ThemeCard className="p-4 space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-[var(--ff-border)]">
            <h4 className="text-xs font-bold text-[var(--ff-text-primary)]">Contribution Ledger</h4>
            <ThemeButton variant="primary" size="xs" onClick={() => setIsContributeModalOpen(true)}>
              <Plus className="w-3.5 h-3.5 mr-1" />
              <span>Add Contribution</span>
            </ThemeButton>
          </div>

          {allActivity.filter((a) => a.type === 'contribution_added' || a.type === 'contribution_reversed').length === 0 ? (
            <p className="text-xs text-[var(--ff-text-muted)] text-center py-6">No contributions yet.</p>
          ) : (
            <div className="divide-y divide-[var(--ff-border)]">
              {(() => {
                const reversedContributionIds = new Set<string>(currentSummary?.reversedContributionIds || []);
                for (const x of allActivity) {
                  if (x.type === 'contribution_reversed' && typeof x.metadata?.contributionId === 'string') {
                    reversedContributionIds.add(x.metadata.contributionId);
                  }
                }
                return allActivity
                  .filter((a) => a.type === 'contribution_added' || a.type === 'contribution_reversed')
                  .map((a) => {
                    const origId = typeof a.metadata?.contributionId === 'string' ? a.metadata.contributionId : '';
                    const isReversed =
                      a.type === 'contribution_reversed' || (Boolean(origId) && reversedContributionIds.has(origId));
                    return (
                      <div key={a.id} className="py-2.5 flex items-center justify-between text-xs">
                        <div>
                          <div className={`font-semibold flex items-center gap-2 ${isReversed ? 'line-through text-[var(--ff-text-muted)]' : 'text-[var(--ff-text-primary)]'}`}>
                            <span>{a.description}</span>
                            {isReversed && <ThemeBadge tone="warning">Reversed</ThemeBadge>}
                          </div>
                          <div className="text-[11px] text-[var(--ff-text-muted)] flex items-center gap-1.5 mt-0.5">
                            <Calendar className="w-3 h-3" />
                            <span>{new Date(a.timestamp).toLocaleDateString()}</span>
                          </div>
                        </div>
                        <div className="text-right">
                          <span className={`font-mono font-bold ${isReversed ? 'line-through text-[var(--ff-text-muted)]' : 'text-emerald-400'}`}>
                            {isReversed ? '' : '+'}{formatCurrency(a.amountPaise || 0, vault.currency)}
                          </span>
                        </div>
                      </div>
                    );
                  });
              })()}
            </div>
          )}
          {hasMoreActivity && (
            <div className="pt-2 text-center">
              <ThemeButton variant="secondary" size="xs" onClick={handleLoadMoreActivity} disabled={isLoadingMoreActivity}>
                {isLoadingMoreActivity ? 'Loading...' : 'Load older entries'}
              </ThemeButton>
            </div>
          )}
        </ThemeCard>
      )}

      {/* Subtab 3: Shared Expenses Ledger */}
      {activeTab === 'expenses' && (
        <ThemeCard className="p-4 space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-[var(--ff-border)]">
            <h4 className="text-xs font-bold text-[var(--ff-text-primary)]">Shared Expenses Ledger</h4>
            <ThemeButton variant="primary" size="xs" onClick={() => setIsExpenseModalOpen(true)}>
              <Plus className="w-3.5 h-3.5 mr-1" />
              <span>Record Expense</span>
            </ThemeButton>
          </div>

          {allActivity.filter((a) => a.type === 'expense_added' || a.type === 'expense_reversed').length === 0 ? (
            <p className="text-xs text-[var(--ff-text-muted)] text-center py-6">No joint expenses recorded yet.</p>
          ) : (
            <div className="divide-y divide-[var(--ff-border)]">
              {(() => {
                const reversedExpenseIds = new Set<string>(currentSummary?.reversedExpenseIds || []);
                for (const x of allActivity) {
                  if (x.type === 'expense_reversed' && typeof x.metadata?.expenseId === 'string') {
                    reversedExpenseIds.add(x.metadata.expenseId);
                  }
                }
                return allActivity
                  .filter((a) => a.type === 'expense_added' || a.type === 'expense_reversed')
                  .map((a) => {
                    const origId = typeof a.metadata?.expenseId === 'string' ? a.metadata.expenseId : '';
                    const isReversed =
                      a.type === 'expense_reversed' || (Boolean(origId) && reversedExpenseIds.has(origId));
                    return (
                      <div key={a.id} className="py-2.5 flex items-center justify-between text-xs">
                        <div>
                          <div className={`font-semibold flex items-center gap-2 ${isReversed ? 'line-through text-[var(--ff-text-muted)]' : 'text-[var(--ff-text-primary)]'}`}>
                            <span>{a.description}</span>
                            {isReversed && <ThemeBadge tone="warning">Reversed</ThemeBadge>}
                          </div>
                          <div className="text-[11px] text-[var(--ff-text-muted)] flex items-center gap-1.5 mt-0.5">
                            <Calendar className="w-3 h-3" />
                            <span>{new Date(a.timestamp).toLocaleDateString()}</span>
                          </div>
                        </div>
                        <div className="text-right">
                          <span className={`font-mono font-bold ${isReversed ? 'line-through text-[var(--ff-text-muted)]' : 'text-rose-400'}`}>
                            {isReversed ? '' : '-'}{formatCurrency(a.amountPaise || 0, vault.currency)}
                          </span>
                        </div>
                      </div>
                    );
                  });
              })()}
            </div>
          )}
          {hasMoreActivity && (
            <div className="pt-2 text-center">
              <ThemeButton variant="secondary" size="xs" onClick={handleLoadMoreActivity} disabled={isLoadingMoreActivity}>
                {isLoadingMoreActivity ? 'Loading...' : 'Load older entries'}
              </ThemeButton>
            </div>
          )}
        </ThemeCard>
      )}

      {/* Subtab 4: Real-Time Activity Feed */}
      {activeTab === 'activity' && (
        <ThemeCard className="p-4 space-y-3">
          <h4 className="text-xs font-bold text-[var(--ff-text-primary)]">Real-Time Vault Activity</h4>
          <div className="divide-y divide-[var(--ff-border)]">
            {allActivity.map((act) => (
              <div key={act.id} className="py-2.5 flex items-start gap-3 text-xs">
                <div className="w-7 h-7 rounded-lg bg-[var(--ff-accent-soft)] text-[var(--ff-accent)] flex items-center justify-center shrink-0 mt-0.5">
                  <Clock className="w-3.5 h-3.5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-[var(--ff-text-primary)]">{act.title}</div>
                  <p className="text-[11px] text-[var(--ff-text-muted)]">{act.description}</p>
                  <span className="text-[10px] text-[var(--ff-text-muted)] mt-1 block">
                    {new Date(act.timestamp).toLocaleString()}
                  </span>
                </div>
              </div>
            ))}
          </div>
          {hasMoreActivity && (
            <div className="pt-2 text-center">
              <ThemeButton variant="secondary" size="xs" onClick={handleLoadMoreActivity} disabled={isLoadingMoreActivity}>
                {isLoadingMoreActivity ? 'Loading...' : 'Load older entries'}
              </ThemeButton>
            </div>
          )}
        </ThemeCard>
      )}

      {/* MODAL 1: Invite Partner */}
      <ThemeModal isOpen={isInviteModalOpen} onClose={() => setIsInviteModalOpen(false)} title="Invite Partner to Vault">
        <div className="space-y-4">
          <p className="text-xs text-[var(--ff-text-muted)]">
            Share this single-use code with your partner. Once they accept, they will have equal access to contribute and record shared expenses in this vault.
          </p>

          <div className="p-3 rounded-xl border border-[var(--ff-border)] bg-[var(--ff-surface-subtle)] flex items-center justify-between">
            <span className="font-mono font-bold text-sm tracking-widest text-[var(--ff-accent)]">
              {activeInvite?.inviteCode}
            </span>
            <ThemeButton variant="secondary" size="xs" onClick={handleCopyCode}>
              {copiedCode ? <Check className="w-3.5 h-3.5 mr-1 text-emerald-500" /> : <Copy className="w-3.5 h-3.5 mr-1" />}
              <span>{copiedCode ? 'Copied' : 'Copy'}</span>
            </ThemeButton>
          </div>

          <div className="text-[11px] text-[var(--ff-text-muted)] flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5" />
            <span>Expires in 7 days. Can only be accepted once.</span>
          </div>

          <div className="pt-2 flex justify-end">
            <ThemeButton variant="primary" size="sm" onClick={() => setIsInviteModalOpen(false)}>
              Done
            </ThemeButton>
          </div>
        </div>
      </ThemeModal>

      {/* MODAL 2: Add Contribution */}
      <ThemeModal isOpen={isContributeModalOpen} onClose={() => setIsContributeModalOpen(false)} title="Contribute to Vault">
        <form onSubmit={handleAddContribution} className="space-y-4">
          <div>
            <label className="text-xs font-semibold text-[var(--ff-text-secondary)] block mb-1">Contribution Amount ({vault.currency}) *</label>
            <ThemeInput
              required
              type="number"
              min="1"
              step="any"
              placeholder="e.g. 5000"
              value={contribAmount}
              onChange={(e) => setContribAmount(e.target.value)}
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-[var(--ff-text-secondary)] block mb-1">Date</label>
            <ThemeInput
              type="date"
              value={contribDate}
              onChange={(e) => setContribDate(e.target.value)}
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-[var(--ff-text-secondary)] block mb-1">Description</label>
            <ThemeInput
              placeholder="e.g. November monthly savings"
              value={contribDesc}
              onChange={(e) => setContribDesc(e.target.value)}
            />
          </div>
          <div className="pt-2 flex justify-end gap-2">
            <ThemeButton variant="secondary" size="sm" type="button" onClick={() => setIsContributeModalOpen(false)}>
              Cancel
            </ThemeButton>
            <ThemeButton variant="primary" size="sm" type="submit">
              Save Contribution
            </ThemeButton>
          </div>
        </form>
      </ThemeModal>

      {/* MODAL 3: Record Shared Expense */}
      <ThemeModal isOpen={isExpenseModalOpen} onClose={() => setIsExpenseModalOpen(false)} title="Record Joint Expense">
        <form onSubmit={handleAddExpense} className="space-y-4">
          <div>
            <label className="text-xs font-semibold text-[var(--ff-text-secondary)] block mb-1">Expense Description *</label>
            <ThemeInput
              required
              placeholder="e.g. Flight tickets, Hotel booking, Dinner"
              value={expDesc}
              onChange={(e) => setExpDesc(e.target.value)}
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-[var(--ff-text-secondary)] block mb-1">Amount Paid ({vault.currency}) *</label>
            <ThemeInput
              required
              type="number"
              min="1"
              step="any"
              placeholder="e.g. 2500"
              value={expAmount}
              onChange={(e) => setExpAmount(e.target.value)}
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-[var(--ff-text-secondary)] block mb-1">Split Mode</label>
            <ThemeSelect
              value={expSplitMode}
              onChange={(e) => setExpSplitMode(e.target.value as ExpenseSplitMode)}
              className="text-xs"
            >
              <option value="equal">Equal Split (50/50)</option>
              <option value="ratio">According to Vault Target Ratio</option>
            </ThemeSelect>
          </div>
          <div>
            <label className="text-xs font-semibold text-[var(--ff-text-secondary)] block mb-1">Date</label>
            <ThemeInput
              type="date"
              value={expDate}
              onChange={(e) => setExpDate(e.target.value)}
            />
          </div>
          <div className="pt-2 flex justify-end gap-2">
            <ThemeButton variant="secondary" size="sm" type="button" onClick={() => setIsExpenseModalOpen(false)}>
              Cancel
            </ThemeButton>
            <ThemeButton variant="primary" size="sm" type="submit">
              Save Joint Expense
            </ThemeButton>
          </div>
        </form>
      </ThemeModal>

      {/* MODAL 4: Record Settlement */}
      <ThemeModal isOpen={isSettleModalOpen} onClose={() => setIsSettleModalOpen(false)} title="Record Expense Reimbursement">
        <form onSubmit={handleRecordSettlement} className="space-y-4">
          <p className="text-xs text-[var(--ff-text-muted)]">
            Record a reimbursement payment to balance the shared expense ledger.
          </p>
          <div>
            <label className="text-xs font-semibold text-[var(--ff-text-secondary)] block mb-1">Reimbursement Amount ({vault.currency}) *</label>
            <ThemeInput
              required
              type="number"
              min="1"
              step="any"
              placeholder={settlement?.netBalancePaise ? String(Math.abs(settlement.netBalancePaise) / 100) : '0'}
              value={settleAmount}
              onChange={(e) => setSettleAmount(e.target.value)}
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-[var(--ff-text-secondary)] block mb-1">Notes (Optional)</label>
            <ThemeInput
              placeholder="e.g. Paid via UPI / Bank transfer"
              value={settleNotes}
              onChange={(e) => setSettleNotes(e.target.value)}
            />
          </div>
          <div className="pt-2 flex justify-end gap-2">
            <ThemeButton variant="secondary" size="sm" type="button" onClick={() => setIsSettleModalOpen(false)}>
              Cancel
            </ThemeButton>
            <ThemeButton
              variant="primary"
              size="sm"
              type="submit"
              disabled={!user?.id || user.id !== settlement?.debtorUid || user.id === settlement?.creditorUid}
            >
              Confirm Settlement
            </ThemeButton>
          </div>
        </form>
      </ThemeModal>

      {/* MODAL 5: Target Ratio Configuration */}
      <ThemeModal isOpen={isRatioModalOpen} onClose={() => setIsRatioModalOpen(false)} title="Configure Target Contribution Ratio">
        <form onSubmit={handleUpdateRatio} className="space-y-4">
          <p className="text-xs text-[var(--ff-text-muted)]">
            Set expected savings contribution allocations between you and your partner. This updates visual targets without modifying historical contributions.
          </p>

          <div className="grid grid-cols-3 gap-2">
            {(['50/50', '60/40', '70/30'] as const).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setRatioPreset(preset)}
                className={`py-2 px-3 rounded-lg border text-xs font-semibold transition-all ${ratioPreset === preset
                    ? 'border-[var(--ff-accent)] bg-[var(--ff-accent-soft)] text-[var(--ff-accent-text)]'
                    : 'border-[var(--ff-border)] text-[var(--ff-text-secondary)]'
                  }`}
              >
                {preset}
              </button>
            ))}
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <ThemeButton variant="secondary" size="sm" type="button" onClick={() => setIsRatioModalOpen(false)}>
              Cancel
            </ThemeButton>
            <ThemeButton variant="primary" size="sm" type="submit">
              Apply Target Ratio
            </ThemeButton>
          </div>
        </form>
      </ThemeModal>

      {/* MODAL 6 & 7: Join Partner's Vault & Create Couple Joint Vault (Accessible from Active View) */}
      <JoinJointVaultModal
        isOpen={isJoinModalOpen}
        isJoining={isJoining}
        joinCode={joinCode}
        joinError={joinError}
        onClose={() => {
          if (!isJoining) {
            setIsJoinModalOpen(false);
            setJoinError(null);
          }
        }}
        onSubmit={handleJoinVault}
        onCodeChange={(val) => {
          setJoinCode(val);
          if (joinError) setJoinError(null);
        }}
      />
      <CreateJointVaultModal
        isOpen={isCreateModalOpen}
        isCreating={isCreatingVault}
        createError={createError}
        onClose={() => {
          if (!isCreatingVault) {
            setIsCreateModalOpen(false);
            setCreateError(null);
          }
        }}
        onSubmit={handleCreateVault}
        currency={currency}
        createName={createName}
        setCreateName={setCreateName}
        createTarget={createTarget}
        setCreateTarget={setCreateTarget}
        createMonthly={createMonthly}
        setCreateMonthly={setCreateMonthly}
        createDesc={createDesc}
        setCreateDesc={setCreateDesc}
      />

      {/* Subtab: Withdrawals History & Requests */}
      {activeTab === 'withdrawals' && (
        <ThemeCard className="p-4 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h4 className="text-xs font-bold text-[var(--ff-text-primary)]">
                Dual-Partner Withdrawal History
              </h4>
              <p className="text-[11px] text-[var(--ff-text-muted)]">
                Every withdrawal requires explicit approval from the other partner before balance deduction.
              </p>
            </div>
            {vault.status === 'active' && (
              <ThemeButton
                variant="primary"
                size="xs"
                disabled={availableForWithdrawalPaise <= 0}
                onClick={() => openWithdrawModalForVault(vault, withdrawalRequests)}
              >
                <ArrowDownToLine className="w-3.5 h-3.5 mr-1" />
                <span>Request Withdrawal</span>
              </ThemeButton>
            )}
          </div>

          {withdrawalRequests.length === 0 ? (
            <div className="text-center py-8 text-xs text-[var(--ff-text-muted)]">
              No withdrawal requests yet.
            </div>
          ) : (
            <div className="space-y-2">
              {withdrawalRequests.map((req) => {
                const isRequester = req.requestedByUid === effectiveUserId;
                const isBusy = activeWithdrawalActionId === req.id;
                const statusTone =
                  req.status === 'approved'
                    ? 'success'
                    : req.status === 'pending'
                      ? 'warning'
                      : req.status === 'rejected'
                        ? 'danger'
                        : 'neutral';
                return (
                  <div
                    key={req.id}
                    className="p-3 rounded-xl border border-[var(--ff-border)] bg-[var(--ff-surface-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold font-mono text-[var(--ff-text-primary)]">
                          {formatCurrency(req.amountPaise, req.currency)}
                        </span>
                        <ThemeBadge tone={statusTone}>{req.status.toUpperCase()}</ThemeBadge>
                        <span className="text-xs text-[var(--ff-text-muted)]">
                          by <strong>{req.requestedByName}</strong>
                        </span>
                      </div>
                      {req.reason && (
                        <p className="text-xs text-[var(--ff-text-secondary)]">Reason: {req.reason}</p>
                      )}
                      {req.status === 'approved' && req.approvedByName && (
                        <p className="text-[11px] text-emerald-400">
                          Approved by {req.approvedByName}
                          {req.approvedAt ? ` on ${req.approvedAt.slice(0, 10)}` : ''}
                        </p>
                      )}
                      {req.status === 'rejected' && req.rejectedByName && (
                        <p className="text-[11px] text-rose-400">
                          Rejected by {req.rejectedByName}
                          {req.rejectionReason ? `: ${req.rejectionReason}` : ''}
                        </p>
                      )}
                      {req.status === 'cancelled' && (
                        <p className="text-[11px] text-[var(--ff-text-muted)]">
                          Cancelled by requester
                        </p>
                      )}
                    </div>

                    {req.status === 'pending' && (
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {isRequester ? (
                          <ThemeButton
                            variant="secondary"
                            size="xs"
                            disabled={isBusy}
                            onClick={() => handleCancelWithdrawal(req)}
                          >
                            {isBusy ? 'Cancelling...' : 'Cancel Request'}
                          </ThemeButton>
                        ) : (
                          <>
                            <ThemeButton
                              variant="secondary"
                              size="xs"
                              disabled={isBusy}
                              onClick={() => {
                                setRejectTargetId(req.id);
                                setRejectReason('');
                              }}
                            >
                              Reject Withdrawal
                            </ThemeButton>
                            <ThemeButton
                              variant="primary"
                              size="xs"
                              disabled={isBusy}
                              onClick={() => handleApproveWithdrawal(req)}
                            >
                              {isBusy ? 'Approving...' : 'Approve Withdrawal'}
                            </ThemeButton>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </ThemeCard>
      )}

      {/* MODAL 7: Request Couple Vault Withdrawal */}
      <ThemeModal
        isOpen={isWithdrawModalOpen}
        onClose={() => {
          if (!isSubmittingWithdrawal) {
            setIsWithdrawModalOpen(false);
          }
        }}
        title="Request Vault Withdrawal"
        subtitle="Dual-partner approval is required before any funds are deducted."
      >
        <form onSubmit={handleCreateWithdrawalRequest} className="space-y-4">
          <div className="p-3 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border)] space-y-1.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-[var(--ff-text-muted)]">Current Vault Balance</span>
              <span className="font-mono font-bold text-[var(--ff-text-primary)]">
                {formatCurrency(currentBalancePaise, vault.currency)}
              </span>
            </div>
            {pendingWithdrawalPaise > 0 && (
              <div className="flex items-center justify-between text-amber-400">
                <span>Pending Withdrawal Requests</span>
                <span className="font-mono font-semibold">
                  -{formatCurrency(pendingWithdrawalPaise, vault.currency)}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between border-t border-[var(--ff-border)] pt-1.5">
              <span className="text-[var(--ff-text-secondary)] font-semibold">Available for Withdrawal</span>
              <span className="font-mono font-bold text-emerald-400">
                {formatCurrency(availableForWithdrawalPaise, vault.currency)}
              </span>
            </div>
            <div className="flex items-center justify-between text-[11px] text-[var(--ff-text-muted)]">
              <span>Requesting Partner</span>
              <span className="font-semibold text-[var(--ff-text-primary)]">{user?.name || 'You'}</span>
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-[var(--ff-text-secondary)] block mb-1">
              Withdrawal Amount ({vault.currency}) *
            </label>
            <ThemeInput
              required
              type="number"
              min="1"
              step="any"
              disabled={isSubmittingWithdrawal}
              placeholder="e.g. 500"
              value={withdrawAmount}
              onChange={(e) => setWithdrawAmount(e.target.value)}
            />
            {(() => {
              const proposedPaise = parseCurrencyInput(withdrawAmount);
              if (proposedPaise <= 0) return null;
              const remainingAfter = availableForWithdrawalPaise - proposedPaise;
              return (
                <p
                  className={`text-[11px] mt-1 font-medium ${
                    remainingAfter < 0 ? 'text-rose-400' : 'text-[var(--ff-text-muted)]'
                  }`}
                >
                  {remainingAfter < 0
                    ? `Exceeds available balance by ${formatCurrency(Math.abs(remainingAfter), vault.currency)}`
                    : `Remaining available balance after approval: ${formatCurrency(remainingAfter, vault.currency)}`}
                </p>
              );
            })()}
          </div>

          <div>
            <label className="text-xs font-semibold text-[var(--ff-text-secondary)] block mb-1">
              Reason (optional)
            </label>
            <ThemeInput
              disabled={isSubmittingWithdrawal}
              placeholder="e.g. Flight booking deposit"
              value={withdrawReason}
              onChange={(e) => setWithdrawReason(e.target.value)}
            />
          </div>

          <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-300 flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Your partner will be notified to approve or reject this request. Balance is not deducted until approved.
            </span>
          </div>

          {pendingWithdrawRequestId && (
            <div className="p-2.5 rounded-lg bg-sky-500/10 border border-sky-500/25 text-[11px] text-sky-300">
              Unconfirmed previous attempt detected. Retrying safely reuses the same request ID to prevent duplicate withdrawals.
            </div>
          )}

          <div className="pt-2 flex justify-end gap-2">
            <ThemeButton
              variant="secondary"
              size="sm"
              type="button"
              disabled={isSubmittingWithdrawal}
              onClick={() => setIsWithdrawModalOpen(false)}
            >
              Cancel
            </ThemeButton>
            <ThemeButton
              variant="primary"
              size="sm"
              type="submit"
              disabled={
                isSubmittingWithdrawal ||
                parseCurrencyInput(withdrawAmount) <= 0 ||
                parseCurrencyInput(withdrawAmount) > availableForWithdrawalPaise
              }
            >
              {isSubmittingWithdrawal ? 'Submitting...' : 'Submit Withdrawal Request'}
            </ThemeButton>
          </div>
        </form>
      </ThemeModal>

      {/* MODAL 8: Reject Withdrawal Request */}
      <ThemeModal
        isOpen={Boolean(rejectTargetId)}
        onClose={() => {
          if (!isRejectingWithdrawal) {
            setRejectTargetId(null);
            setRejectReason('');
          }
        }}
        title="Reject Withdrawal Request"
        subtitle="The shared vault balance will remain unchanged."
      >
        <form onSubmit={handleConfirmRejectWithdrawal} className="space-y-4">
          <div>
            <label className="text-xs font-semibold text-[var(--ff-text-secondary)] block mb-1">
              Rejection Reason (optional)
            </label>
            <ThemeInput
              autoFocus
              disabled={isRejectingWithdrawal}
              placeholder="e.g. Let's wait until next month"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <ThemeButton
              type="button"
              variant="secondary"
              size="sm"
              disabled={isRejectingWithdrawal}
              onClick={() => {
                setRejectTargetId(null);
                setRejectReason('');
              }}
            >
              Cancel
            </ThemeButton>
            <ThemeButton type="submit" variant="danger" size="sm" disabled={isRejectingWithdrawal}>
              {isRejectingWithdrawal ? 'Rejecting...' : 'Confirm Reject'}
            </ThemeButton>
          </div>
        </form>
      </ThemeModal>

      <ThemeModal
        isOpen={Boolean(reversalTargetId)}
        onClose={() => {
          if (!isReversing) {
            setReversalTargetId(null);
            setReversalReason('');
          }
        }}
        title="Reverse Contribution"
        subtitle="Provide an audit reason for reversing this contribution."
      >
        <form onSubmit={handleConfirmReverseContribution} className="space-y-4">
          <div>
            <label className="text-xs font-semibold text-[var(--ff-text-secondary)] block mb-1">
              Reversal Reason
            </label>
            <ThemeInput
              required
              autoFocus
              placeholder="e.g. Entered duplicate amount by mistake"
              value={reversalReason}
              onChange={(e) => setReversalReason(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <ThemeButton
              type="button"
              variant="secondary"
              size="sm"
              disabled={isReversing}
              onClick={() => {
                setReversalTargetId(null);
                setReversalReason('');
              }}
            >
              Cancel
            </ThemeButton>
            <ThemeButton type="submit" variant="danger" size="sm" disabled={isReversing}>
              {isReversing ? 'Reversing...' : 'Reverse Contribution'}
            </ThemeButton>
          </div>
        </form>
      </ThemeModal>
    </div>
  );
};
