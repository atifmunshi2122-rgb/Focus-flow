import React, { useEffect, useState } from 'react';
import { AlertTriangle, Check, RefreshCw } from 'lucide-react';
import { ThemeBadge, ThemeButton, ThemeCard } from '../ui/ThemePrimitives.tsx';
import { sheetHubStore } from '../../lib/sheetHub/sheetHubStore.ts';
import type { SheetConflict } from '../../types/sheetHub.ts';

interface SheetConflictModalProps {
  userId: string;
  connectionId?: string;
  isOpen: boolean;
  onClose: () => void;
  onResolved?: () => void;
}

export const SheetConflictModal: React.FC<SheetConflictModalProps> = ({
  userId,
  connectionId,
  isOpen,
  onClose,
  onResolved,
}) => {
  const [conflicts, setConflicts] = useState<SheetConflict[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadConflicts = async () => {
    setLoading(true);
    setError(null);
    try {
      if (connectionId) {
        const open = await sheetHubStore.listOpenConflicts(userId, connectionId);
        setConflicts(open);
      } else {
        const connections = await sheetHubStore.listConnections(userId);
        const allOpen: SheetConflict[] = [];
        for (const conn of connections) {
          const list = await sheetHubStore.listOpenConflicts(userId, conn.id);
          allOpen.push(...list);
        }
        setConflicts(allOpen);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load conflicts.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && userId) {
      void loadConflicts();
    }
  }, [isOpen, userId, connectionId]);

  if (!isOpen) return null;

  const handleResolve = async (
    conflict: SheetConflict,
    resolution: 'keep_app' | 'keep_sheet'
  ) => {
    setBusyId(conflict.id);
    try {
      await sheetHubStore.resolveConflict(
        userId,
        conflict.id,
        conflict.connectionId,
        resolution
      );
      setConflicts((prev) => prev.filter((c) => c.id !== conflict.id));
      onResolved?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to resolve conflict.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Resolve Google Sheets Sync Conflicts"
      className="fixed inset-0 z-[150] flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
    >
      <ThemeCard className="w-full max-w-2xl max-h-[85vh] overflow-y-auto p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-[var(--ff-text-primary)] inline-flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400" />
              <span>Resolve Two-Way Sync Conflicts ({conflicts.length})</span>
            </h3>
            <p className="text-xs text-[var(--ff-text-muted)] mt-0.5">
              No conflicting edit or deletion is ever applied automatically. Choose which version to keep for each record.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <ThemeButton size="sm" variant="secondary" onClick={() => void loadConflicts()} disabled={loading}>
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </ThemeButton>
            <ThemeButton size="sm" variant="secondary" onClick={onClose}>
              Close
            </ThemeButton>
          </div>
        </div>

        {error && (
          <div className="p-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 text-xs text-rose-300">
            {error}
          </div>
        )}

        {loading && conflicts.length === 0 ? (
          <div className="text-xs text-[var(--ff-text-muted)] py-6 text-center">Loading conflicts...</div>
        ) : conflicts.length === 0 ? (
          <div className="text-xs text-emerald-400 py-6 text-center inline-flex items-center justify-center gap-1.5 w-full">
            <Check className="w-4 h-4" /> All records are synchronized with zero open conflicts.
          </div>
        ) : (
          <div className="space-y-3">
            {conflicts.map((c) => (
              <div
                key={c.id}
                className="p-3.5 rounded-xl border border-amber-500/30 bg-[var(--ff-surface-subtle)] space-y-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-[var(--ff-text-primary)]">
                    Record: {c.rowUid} · Field: {c.fieldLabel || c.fieldKey}
                  </span>
                  <ThemeBadge tone="warning">
                    {c.fieldKey === '__row__' ? 'deletion_conflict' : 'value_mismatch'}
                  </ThemeBadge>
                </div>
                <div className="grid sm:grid-cols-2 gap-2">
                  <div className="p-2.5 rounded-lg bg-[var(--ff-surface-elevated)] border border-[var(--ff-border-color)]">
                    <div className="text-[10px] uppercase tracking-wider text-[var(--ff-text-muted)]">
                      FocusFlow Value
                    </div>
                    <div className="font-mono font-bold text-[var(--ff-text-primary)] mt-0.5 break-all">
                      {c.localValue === null || c.localValue === undefined ? '(missing / deleted)' : String(c.localValue)}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[var(--ff-surface-elevated)] border border-[var(--ff-border-color)]">
                    <div className="text-[10px] uppercase tracking-wider text-[var(--ff-text-muted)]">
                      Google Sheets Value
                    </div>
                    <div className="font-mono font-bold text-[var(--ff-text-primary)] mt-0.5 break-all">
                      {c.remoteValue === null || c.remoteValue === undefined ? '(missing / deleted)' : String(c.remoteValue)}
                    </div>
                  </div>
                </div>
                {c.detectedAt && (
                  <div className="text-[10px] text-[var(--ff-text-muted)]">
                    Detected: {c.detectedAt.slice(0, 19).replace('T', ' ')} UTC
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  <ThemeButton
                    size="sm"
                    variant="primary"
                    disabled={busyId === c.id}
                    onClick={() => void handleResolve(c, 'keep_app')}
                  >
                    Keep FocusFlow Value
                  </ThemeButton>
                  <ThemeButton
                    size="sm"
                    variant="secondary"
                    disabled={busyId === c.id}
                    onClick={() => void handleResolve(c, 'keep_sheet')}
                  >
                    Keep Google Sheets Value
                  </ThemeButton>
                </div>
              </div>
            ))}
          </div>
        )}
      </ThemeCard>
    </div>
  );
};
