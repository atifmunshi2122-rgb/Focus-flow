import React from 'react';
import { AlertTriangle, ShieldCheck } from 'lucide-react';
import type { BackupDiffSummary } from '../../lib/backupDiffEngine.ts';
import { ThemeBadge, ThemeButton, ThemeModal } from '../ui/ThemePrimitives.tsx';

interface PreRestoreDiffModalProps {
  isOpen: boolean;
  onClose: () => void;
  sourceLabel: string;
  diff: BackupDiffSummary | null;
  onConfirm: () => void;
  confirming?: boolean;
}

export const PreRestoreDiffModal: React.FC<PreRestoreDiffModalProps> = ({
  isOpen,
  onClose,
  sourceLabel,
  diff,
  onConfirm,
  confirming = false,
}) => {
  return (
    <ThemeModal
      isOpen={isOpen}
      onClose={onClose}
      title="Pre-Restore / Pre-Sync Diff Preview"
      subtitle={`Review exact changes from ${sourceLabel} before overwriting local data.`}
      maxWidthClass="max-w-lg"
    >
      <div className="space-y-4">
        {!diff ? (
          <p className="text-xs text-[var(--ff-text-muted)]">No diff data available.</p>
        ) : (
          <>
            {/* Totals strip */}
            <div className="grid grid-cols-3 gap-2.5 text-center font-mono">
              <div className="p-2.5 rounded-xl bg-emerald-500/12 border border-emerald-500/30">
                <div className="text-lg font-bold text-emerald-700 dark:text-emerald-300">+{diff.totalAdded}</div>
                <div className="text-[10px] uppercase text-emerald-700 dark:text-emerald-300">Added</div>
              </div>
              <div className="p-2.5 rounded-xl bg-amber-500/12 border border-amber-500/30">
                <div className="text-lg font-bold text-amber-700 dark:text-amber-300">~{diff.totalEdited}</div>
                <div className="text-[10px] uppercase text-amber-700 dark:text-amber-300">Edited</div>
              </div>
              <div className="p-2.5 rounded-xl bg-rose-500/12 border border-rose-500/30">
                <div className="text-lg font-bold text-rose-700 dark:text-rose-300">-{diff.totalRemoved}</div>
                <div className="text-[10px] uppercase text-rose-700 dark:text-rose-300">Removed</div>
              </div>
            </div>

            {diff.totalRemoved > 0 && (
              <div className="p-3 rounded-xl border border-rose-500/40 bg-rose-500/10 flex items-start gap-2 text-xs text-rose-200">
                <AlertTriangle className="w-4 h-4 text-rose-700 dark:text-rose-300 shrink-0 mt-0.5" />
                <span>
                  This operation will remove <strong>{diff.totalRemoved}</strong> local item
                  {diff.totalRemoved === 1 ? '' : 's'} not present in {sourceLabel}.
                </span>
              </div>
            )}

            {/* Per-collection breakdown */}
            <div className="max-h-60 overflow-y-auto divide-y divide-[var(--ff-border-color)]/60 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/30">
              {diff.collections.map((c) => (
                <div key={c.collection} className="p-2.5 flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[var(--ff-text-primary)] truncate">
                    {c.collection}
                  </span>
                  <div className="flex items-center gap-1.5 font-mono text-[11px] shrink-0">
                    {c.added > 0 && <ThemeBadge tone="success">+{c.added}</ThemeBadge>}
                    {c.edited > 0 && <ThemeBadge tone="warning">~{c.edited}</ThemeBadge>}
                    {c.removed > 0 && <ThemeBadge tone="danger">-{c.removed}</ThemeBadge>}
                    {c.added === 0 && c.edited === 0 && c.removed === 0 && (
                      <ThemeBadge tone="neutral">No change</ThemeBadge>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--ff-border-color)]">
          <ThemeButton variant="secondary" size="sm" onClick={onClose}>
            Cancel
          </ThemeButton>
          <ThemeButton variant="primary" size="sm" onClick={onConfirm} disabled={confirming}>
            <ShieldCheck className="w-4 h-4" />
            <span>{confirming ? 'Applying...' : 'Confirm & Apply'}</span>
          </ThemeButton>
        </div>
      </div>
    </ThemeModal>
  );
};
