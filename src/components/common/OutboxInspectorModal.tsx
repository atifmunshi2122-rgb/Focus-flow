import React, { useEffect, useState } from 'react';
import { RefreshCw, Trash2, AlertTriangle, CloudOff, CheckCircle2 } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { offlineOutbox, MAX_OUTBOX_RETRY_ATTEMPTS } from '../../lib/offlineOutbox.ts';
import type { OfflineOutboxOperation } from '../../types/index.ts';
import { ThemeButton, ThemeModal, ThemeBadge } from '../ui/ThemePrimitives.tsx';

interface OutboxInspectorModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const OutboxInspectorModal: React.FC<OutboxInspectorModalProps> = ({ isOpen, onClose }) => {
  const { user, firebaseUser, syncNowToGoogleSheets, showToast, triggerRefresh } = useApp();
  const activeUid = firebaseUser?.uid || user?.id || 'usr_guest';
  const [ops, setOps] = useState<OfflineOutboxOperation[]>([]);
  const [retrying, setRetrying] = useState(false);

  const reloadOps = () => {
    setOps(offlineOutbox.list(activeUid));
  };

  useEffect(() => {
    if (!isOpen) return;
    reloadOps();
    return offlineOutbox.subscribe(activeUid, () => {
      reloadOps();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, activeUid]);

  const handleRetryAll = async () => {
    setRetrying(true);
    try {
      await syncNowToGoogleSheets();
      triggerRefresh();
      reloadOps();
      showToast('Triggered outbox & sync flush', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Retry failed', 'error');
    } finally {
      setRetrying(false);
    }
  };

  const handleDiscard = (id: string) => {
    offlineOutbox.remove(activeUid, id);
    reloadOps();
    showToast('Removed pending outbox item', 'info');
  };

  const handleClearAll = () => {
    offlineOutbox.clear(activeUid);
    reloadOps();
    showToast('Cleared all pending outbox items', 'info');
  };

  return (
    <ThemeModal
      isOpen={isOpen}
      onClose={onClose}
      title="Offline Sync Outbox Inspector"
      subtitle="Inspect queued offline mutations, retry sync, or discard stuck items"
      maxWidthClass="max-w-xl"
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <CloudOff className="w-4 h-4 text-amber-400" />
            <span className="font-semibold text-[var(--ff-text-primary)]">
              {ops.length} Pending Mutation{ops.length === 1 ? '' : 's'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {ops.length > 0 && (
              <ThemeButton variant="ghost" size="xs" onClick={handleClearAll}>
                <Trash2 className="w-3.5 h-3.5 mr-1 text-rose-400" />
                Discard All
              </ThemeButton>
            )}
            <ThemeButton
              variant="primary"
              size="xs"
              loading={retrying}
              loadingText="Retrying..."
              onClick={() => void handleRetryAll()}
            >
              <RefreshCw className="w-3.5 h-3.5 mr-1" />
              Retry Sync
            </ThemeButton>
          </div>
        </div>

        {ops.length === 0 ? (
          <div className="p-8 rounded-xl border border-dashed border-[var(--ff-border-color)] text-center space-y-2">
            <CheckCircle2 className="w-8 h-8 mx-auto text-emerald-400" />
            <p className="text-xs font-semibold text-[var(--ff-text-primary)]">
              Outbox is completely empty
            </p>
            <p className="text-[11px] text-[var(--ff-text-muted)]">
              All local changes are synchronized cleanly with cloud storage.
            </p>
          </div>
        ) : (
          <div className="max-h-72 overflow-y-auto rounded-xl border border-[var(--ff-border-color)] divide-y divide-[var(--ff-border-color)]/60">
            {ops.map((op) => {
              const exhausted = (op.attempts || 0) >= MAX_OUTBOX_RETRY_ATTEMPTS;
              return (
                <div
                  key={op.id}
                  className="p-3 bg-[var(--ff-surface-card)] flex items-start justify-between gap-3 text-xs"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono font-bold text-[var(--ff-text-primary)]">
                        {op.operationType}
                      </span>
                      <ThemeBadge tone={exhausted ? 'danger' : 'warning'}>
                        {exhausted ? 'Max Retries' : `Attempts: ${op.attempts || 0}`}
                      </ThemeBadge>
                    </div>
                    <div className="text-[11px] text-[var(--ff-text-muted)] font-mono truncate">
                      Key: {op.dedupeKey} · {new Date(op.createdAt).toLocaleString()}
                    </div>
                    {op.lastError && (
                      <div className="text-[11px] text-rose-400 flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3 shrink-0" />
                        <span className="truncate">{op.lastError}</span>
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDiscard(op.id)}
                    className="p-1.5 rounded-lg text-[var(--ff-text-muted)] hover:text-rose-400 hover:bg-rose-500/10 shrink-0"
                    title="Discard queued mutation"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        <div className="flex justify-end pt-2 border-t border-[var(--ff-border-color)]">
          <ThemeButton variant="secondary" size="sm" onClick={onClose}>
            Close
          </ThemeButton>
        </div>
      </div>
    </ThemeModal>
  );
};
